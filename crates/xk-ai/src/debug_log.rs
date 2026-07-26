use std::fs::{create_dir_all, metadata, rename, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};

use chrono::Utc;
use serde_json::{json, Value};
use tracing::warn;

pub const DEFAULT_MAX_LOG_BYTES: u64 = 64 * 1024;

#[derive(Clone, Debug)]
pub struct AiDebugLogger {
    path: PathBuf,
    max_bytes: u64,
}

impl AiDebugLogger {
    pub fn new(path: PathBuf) -> Self {
        Self::new_with_max_bytes(path, DEFAULT_MAX_LOG_BYTES)
    }

    pub fn new_with_max_bytes(path: PathBuf, max_bytes: u64) -> Self {
        Self {
            path,
            max_bytes: max_bytes.max(1024),
        }
    }


    pub fn path(&self) -> &Path {
        &self.path
    }

    pub fn write_json(&self, event: &str, payload: Value) {
        let Some(parent) = self.path.parent() else {
            return;
        };

        if let Err(error) = create_dir_all(parent) {
            warn!(path = %self.path.display(), %error, "failed to create ai debug log directory");
            return;
        }

        if let Err(error) = self.rotate_if_needed() {
            warn!(path = %self.path.display(), %error, "failed to rotate ai debug log");
        }

        let record = json!({
            "ts": Utc::now().to_rfc3339(),
            "event": event,
            "payload": redact_value(payload),
        });

        match OpenOptions::new()
            .create(true)
            .append(true)
            .open(&self.path)
        {
            Ok(mut file) => {
                if let Err(error) = writeln!(file, "{}", record) {
                    warn!(path = %self.path.display(), %error, "failed to append ai debug log");
                }
            }
            Err(error) => {
                warn!(path = %self.path.display(), %error, "failed to open ai debug log");
            }
        }
    }

    fn rotate_if_needed(&self) -> std::io::Result<()> {
        let Ok(meta) = metadata(&self.path) else {
            return Ok(());
        };

        if meta.len() < self.max_bytes {
            return Ok(());
        }


        let rotated_path = rotated_log_path(&self.path);
        if rotated_path.exists() {
            std::fs::remove_file(&rotated_path)?;
        }

        rename(&self.path, rotated_path)
    }
}

fn rotated_log_path(path: &Path) -> PathBuf {
    let file_name = path
        .file_name()
        .map(|name| name.to_string_lossy().into_owned())
        .unwrap_or_else(|| "ai-debug.log".into());
    path.with_file_name(format!("{file_name}.1"))
}

pub fn redact_value(value: Value) -> Value {
    match value {
        Value::Object(map) => Value::Object(
            map.into_iter()
                .map(|(key, value)| {
                    let redacted = if is_sensitive_key(&key) {
                        Value::String("[REDACTED]".into())
                    } else {
                        redact_value(value)
                    };
                    (key, redacted)
                })
                .collect(),
        ),
        Value::Array(values) => Value::Array(values.into_iter().map(redact_value).collect()),
        Value::String(text) => Value::String(redact_text(&text)),
        other => other,
    }
}

fn is_sensitive_key(key: &str) -> bool {
    let lower = key.to_ascii_lowercase();
    [
        "authorization",
        "api_key",
        "apikey",
        "password",
        "passwd",
        "secret",
        "token",
        "cookie",
        "set-cookie",
        "private_key",
        "private-key",
    ]
    .iter()
    .any(|needle| lower.contains(needle))
}

fn redact_text(text: &str) -> String {
    let mut current = text.to_string();
    for pattern in [
        "authorization",
        "api_key",
        "apikey",
        "password",
        "passwd",
        "secret",
        "token",
        "cookie",
        "set-cookie",
        "private_key",
        "private-key",
    ] {
        current = redact_key_value_pairs(&current, pattern);
    }

    redact_bearer_tokens(&current)
}

fn redact_key_value_pairs(input: &str, key: &str) -> String {
    let lower = input.to_ascii_lowercase();
    let mut result = String::with_capacity(input.len());
    let mut cursor = 0;

    while let Some(found) = lower[cursor..].find(key) {
        let start = cursor + found;
        let after_key = start + key.len();
        let Some(separator_offset) = input[after_key..].find(['=', ':']) else {
            result.push_str(&input[cursor..]);
            return result;
        };
        let separator_index = after_key + separator_offset;
        result.push_str(&input[cursor..=separator_index]);

        let mut value_start = separator_index + 1;
        while let Some(ch) = input[value_start..].chars().next() {
            if ch.is_whitespace() && ch != '\n' && ch != '\r' {
                result.push(ch);
                value_start += ch.len_utf8();
            } else {
                break;
            }
        }

        result.push_str("[REDACTED]");

        let rest = &input[value_start..];
        let line_end = rest.find(['\n', '\r', ';', ',']).unwrap_or(rest.len());
        cursor = value_start + line_end;

    }

    result.push_str(&input[cursor..]);
    result
}

fn redact_bearer_tokens(input: &str) -> String {
    let lower = input.to_ascii_lowercase();
    let mut result = String::with_capacity(input.len());
    let mut cursor = 0;

    while let Some(found) = lower[cursor..].find("bearer ") {
        let start = cursor + found;
        let token_start = start + "bearer ".len();
        result.push_str(&input[cursor..token_start]);
        result.push_str("[REDACTED]");

        let rest = &input[token_start..];
        let token_end = rest.find(['\n', '\r', ';', ',', ' ']).unwrap_or(rest.len());
        cursor = token_start + token_end;
    }

    result.push_str(&input[cursor..]);
    result
}

#[cfg(test)]
mod tests {
    use std::fs;

    use serde_json::json;
    use tempfile::TempDir;

    use super::{redact_text, redact_value, AiDebugLogger};


    #[test]
    fn redact_text_masks_sensitive_pairs_and_keeps_normal_content() {
        let input = "Authorization: Bearer abc\npassword=hunter2\nnormal=value\ntoken=xyz";
        let output = redact_text(input);

        assert!(output.contains("Authorization: [REDACTED]"));
        assert!(output.contains("password=[REDACTED]"));
        assert!(output.contains("token=[REDACTED]"));
        assert!(output.contains("normal=value"));
        assert!(!output.contains("hunter2"));
        assert!(!output.contains("abc"));
        assert!(!output.contains("xyz"));
    }

    #[test]
    fn redact_value_masks_nested_sensitive_keys() {
        let value = json!({
            "headers": {
                "Authorization": "Bearer abc",
                "X-Test": "ok"
            },
            "messages": [
                { "content": "password=hunter2" }
            ]
        });

        let output = redact_value(value);
        assert_eq!(output["headers"]["Authorization"], "[REDACTED]");
        assert_eq!(output["headers"]["X-Test"], "ok");
        assert_eq!(output["messages"][0]["content"], "password=[REDACTED]");
    }

    #[test]
    fn logger_respects_custom_rotation_threshold() {
        let tmp = TempDir::new().expect("temp dir");
        let log_path = tmp.path().join("ai-debug.log");
        fs::write(&log_path, "x".repeat(2200)).expect("seed oversized log");

        let logger = AiDebugLogger::new_with_max_bytes(log_path.clone(), 2048);
        logger.write_json("ai.request", json!({ "message": "hello" }));

        assert!(tmp.path().join("ai-debug.log.1").exists(), "custom threshold should trigger rotation");
    }
}


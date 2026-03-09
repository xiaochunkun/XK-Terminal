//! 密钥存储抽象与平台密钥链实现
//!
//! - Windows: WindowsSecretStore（Windows Credential Manager via keyring）
//! - 其他平台 / 开发回退: PlainTextSecretStore（密码存 JSON 文件）

use std::collections::HashMap;
use std::path::PathBuf;

use xk_protocol::XkError;

/// 密钥存储 trait
pub trait SecretStore: Send + Sync {
    fn get(&self, key: String) -> Result<Option<String>, XkError>;
    fn set(&self, key: String, value: String) -> Result<(), XkError>;
    fn delete(&self, key: String) -> Result<(), XkError>;
}

/// M1 明文占位实现（密码存 JSON 文件）
pub struct PlainTextSecretStore {
    path: PathBuf,
}

impl PlainTextSecretStore {
    pub fn new(config_dir: &PathBuf) -> Self {
        Self {
            path: config_dir.join("secrets.json"),
        }
    }

    fn load_map(&self) -> Result<HashMap<String, String>, XkError> {
        if !self.path.exists() {
            return Ok(HashMap::new());
        }
        let data = std::fs::read_to_string(&self.path)
            .map_err(|e| XkError::Storage(format!("read secrets: {e}")))?;
        serde_json::from_str(&data)
            .map_err(|e| XkError::Storage(format!("parse secrets: {e}")))
    }

    fn save_map(&self, map: &HashMap<String, String>) -> Result<(), XkError> {
        if let Some(parent) = self.path.parent() {
            std::fs::create_dir_all(parent)
                .map_err(|e| XkError::Storage(format!("create dir: {e}")))?;
        }
        let data = serde_json::to_string_pretty(map)
            .map_err(|e| XkError::Storage(format!("serialize secrets: {e}")))?;
        std::fs::write(&self.path, data)
            .map_err(|e| XkError::Storage(format!("write secrets: {e}")))
    }
}

impl SecretStore for PlainTextSecretStore {
    fn get(&self, key: String) -> Result<Option<String>, XkError> {
        let map = self.load_map()?;
        Ok(map.get(&key).cloned())
    }

    fn set(&self, key: String, value: String) -> Result<(), XkError> {
        let mut map = self.load_map()?;
        map.insert(key, value);
        self.save_map(&map)
    }

    fn delete(&self, key: String) -> Result<(), XkError> {
        let mut map = self.load_map()?;
        map.remove(&key);
        self.save_map(&map)
    }
}

// ── Windows Credential Manager 实现 ──

#[cfg(windows)]
pub struct WindowsSecretStore {
    service: String,
}

#[cfg(windows)]
impl WindowsSecretStore {
    pub fn new() -> Self {
        Self {
            service: "xk-terminal".to_string(),
        }
    }
}

#[cfg(windows)]
impl SecretStore for WindowsSecretStore {
    fn get(&self, key: String) -> Result<Option<String>, XkError> {
        let entry = keyring::Entry::new(&self.service, &key)
            .map_err(|e| XkError::SecretStoreError {
                reason: format!("create entry: {e}"),
            })?;
        match entry.get_password() {
            Ok(val) => Ok(Some(val)),
            Err(keyring::Error::NoEntry) => Ok(None),
            Err(e) => Err(XkError::SecretStoreError {
                reason: format!("get: {e}"),
            }),
        }
    }

    fn set(&self, key: String, value: String) -> Result<(), XkError> {
        let entry = keyring::Entry::new(&self.service, &key)
            .map_err(|e| XkError::SecretStoreError {
                reason: format!("create entry: {e}"),
            })?;
        entry.set_password(&value).map_err(|e| XkError::SecretStoreError {
            reason: format!("set: {e}"),
        })
    }

    fn delete(&self, key: String) -> Result<(), XkError> {
        let entry = keyring::Entry::new(&self.service, &key)
            .map_err(|e| XkError::SecretStoreError {
                reason: format!("create entry: {e}"),
            })?;
        match entry.delete_credential() {
            Ok(()) => Ok(()),
            Err(keyring::Error::NoEntry) => Ok(()), // 不存在时忽略
            Err(e) => Err(XkError::SecretStoreError {
                reason: format!("delete: {e}"),
            }),
        }
    }
}

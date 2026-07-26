//! AiService — 调用 OpenAI 兼容 API 的核心服务

use std::path::PathBuf;

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tracing::{debug, warn};

use xk_protocol::{AiConfig, AppSettings, ChatMessage, Role, ToolCall, XkError};


use crate::debug_log::AiDebugLogger;
use crate::prompt;
use crate::tools::ToolDefinition;


/// AI API 响应
#[derive(Debug, Clone, Serialize)]
pub struct AiResponse {
    pub content: Option<String>,
    pub reasoning_content: Option<String>,
    pub tool_calls: Option<Vec<ToolCall>>,
    pub finish_reason: String,
}

/// OpenAI 兼容 API 响应结构（内部反序列化用）
#[derive(Deserialize)]
struct ApiResponse {
    choices: Option<Vec<ApiChoice>>,
    error: Option<ApiError>,
}

#[derive(Deserialize)]
struct ApiChoice {
    message: ApiMessage,
    finish_reason: Option<String>,
}

#[derive(Deserialize)]
struct ApiMessage {
    content: Option<String>,
    reasoning_content: Option<String>,
    tool_calls: Option<Vec<ToolCall>>,
}

#[derive(Deserialize)]
struct ApiError {
    message: Option<String>,
}

/// AI 服务（无状态，持有 reqwest::Client 复用连接池，可廉价 Clone）
#[derive(Clone)]
pub struct AiService {
    client: reqwest::Client,
    debug_logger: Option<AiDebugLogger>,
}

impl AiService {
    pub fn new() -> Self {
        Self::new_with_settings(&AppSettings::default())
    }

    pub fn new_with_settings(settings: &AppSettings) -> Self {
        Self::new_with_debug_log(debug_logger_from_settings(settings))
    }

    pub fn new_with_debug_log(debug_logger: Option<AiDebugLogger>) -> Self {
        let client = reqwest::Client::builder()
            .timeout(std::time::Duration::from_secs(60))
            .gzip(true)
            .build()
            .unwrap_or_default();
        Self {
            client,
            debug_logger,
        }
    }



    /// 调用 AI Chat API
    ///
    /// - `config`: AI 配置（endpoint / model / max_tokens / temperature）
    /// - `api_key`: 明文 API Key
    /// - `messages`: 对话消息数组
    /// - `tools`: 可选工具定义列表
    pub async fn chat(
        &self,
        config: &AiConfig,
        api_key: &str,
        messages: Vec<ChatMessage>,
        tools: Option<Vec<ToolDefinition>>,
    ) -> xk_protocol::Result<AiResponse> {
        if api_key.is_empty() {
            return Err(XkError::Other("AI API Key 未配置，请在设置中填写".into()));
        }

        // 构造完整消息列表：system prompt + 用户消息
        let mut full_messages = vec![ChatMessage {
            role: Role::System,
            content: Some(prompt::system_prompt().to_string()),
            reasoning_content: None,
            tool_calls: None,
            tool_call_id: None,
        }];
        full_messages.extend(messages);

        // 构造请求体
        let url = format!(
            "{}/chat/completions",
            config.endpoint.trim_end_matches('/')
        );

        let mut body = serde_json::json!({
            "model": config.model,
            "messages": full_messages,
            "max_tokens": config.max_tokens,
            "temperature": config.temperature,
            "stream": false,
        });

        if let Some(ref tool_defs) = tools {
            if !tool_defs.is_empty() {
                body["tools"] = serde_json::to_value(tool_defs)
                    .map_err(|e| XkError::Other(format!("serialize tools: {}", e)))?;
            }
        }

        debug!(url = %url, model = %config.model, "sending AI chat request");
        self.log_debug(
            "ai.request",
            json!({
                "url": url,
                "model": config.model,
                "request": body,
            }),
        );

        // 发送 HTTP 请求
        let resp = self
            .client
            .post(&url)
            .header("Content-Type", "application/json")
            .header("Authorization", format!("Bearer {}", api_key))
            .json(&body)
            .send()
            .await
            .map_err(|e| {
                warn!(error = %e, "AI API request failed");
                self.log_debug(
                    "ai.request.error",
                    json!({
                        "url": url,
                        "error": e.to_string(),
                    }),
                );
                if e.is_timeout() {
                    XkError::Other("AI API 请求超时（60s），请检查网络连接".into())
                } else {
                    XkError::Other(format!("AI API 请求失败: {}", e))
                }
            })?;

        let status = resp.status();
        let resp_text = resp.text().await.map_err(|e| {
            self.log_debug(
                "ai.response.read_error",
                json!({
                    "url": url,
                    "error": e.to_string(),
                }),
            );
            XkError::Other(format!("读取 AI API 响应失败: {}", e))
        })?;

        self.log_debug(
            "ai.response",
            json!({
                "url": url,
                "status": status.as_u16(),
                "status_text": status.to_string(),
                "body": resp_text,
            }),
        );

        if !status.is_success() {
            warn!(status = %status, body = %resp_text, "AI API returned error");
            self.log_debug(
                "ai.response.error",
                json!({
                    "url": url,
                    "status": status.as_u16(),
                    "status_text": status.to_string(),
                    "body": resp_text,
                }),
            );
            return Err(XkError::Other(format!(
                "AI API 返回错误 ({}): {}",
                status, resp_text
            )));
        }

        // 解析响应
        let api_resp: ApiResponse = serde_json::from_str(&resp_text).map_err(|e| {
            self.log_debug(
                "ai.response.parse_error",
                json!({
                    "url": url,
                    "error": e.to_string(),
                    "body": resp_text,
                }),
            );
            XkError::Other(format!("解析 AI API 响应失败: {} — body: {}", e, resp_text))
        })?;


        // 检查 API 层面的错误
        if let Some(err) = api_resp.error {
            return Err(XkError::Other(format!(
                "AI API 错误: {}",
                err.message.unwrap_or_else(|| "未知错误".into())
            )));
        }

        // 提取 choices[0]
        let choice = api_resp
            .choices
            .and_then(|mut c| if c.is_empty() { None } else { Some(c.remove(0)) })
            .ok_or_else(|| XkError::Other("AI API 响应中无 choices".into()))?;

        let result = AiResponse {
            content: choice.message.content,
            reasoning_content: choice.message.reasoning_content,
            tool_calls: choice.message.tool_calls,
            finish_reason: choice.finish_reason.unwrap_or_else(|| "stop".into()),
        };

        self.log_debug(
            "ai.response.parsed",
            json!({
                "url": url,
                "content": result.content,
                "reasoning_content": result.reasoning_content,
                "tool_calls": result.tool_calls,
                "finish_reason": result.finish_reason,
            }),
        );

        Ok(result)
    }

    pub fn log_event(&self, event: &str, payload: Value) {
        self.log_debug(event, payload);
    }

    fn log_debug(&self, event: &str, payload: Value) {
        if let Some(logger) = &self.debug_logger {
            logger.write_json(event, payload);
        }
    }
}

fn debug_logger_from_settings(settings: &AppSettings) -> Option<AiDebugLogger> {
    if !settings.ai_debug_log_enabled {
        return None;
    }

    default_debug_log_path().map(|path| {
        AiDebugLogger::new_with_max_bytes(path, u64::from(settings.ai_debug_log_max_kb.max(1)) * 1024)
    })
}

fn default_debug_log_path() -> Option<PathBuf> {
    dirs::config_dir().map(|dir| dir.join("xk-terminal").join("logs").join("ai-debug.log"))
}



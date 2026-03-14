//! Tauri command 处理器：AI 聊天 + 远程命令执行

use std::sync::Arc;

use serde::Serialize;
use tauri::State;
use tokio::sync::Mutex;

use xk_core::{builtin_tools, SessionManager};
use xk_protocol::{AiConfig, ChatMessage, SessionId, ToolCall};

/// AI 聊天响应（前端可序列化）
#[derive(Serialize)]
pub struct AiChatResponse {
    pub content: Option<String>,
    pub reasoning_content: Option<String>,
    pub tool_calls: Option<Vec<ToolCall>>,
    pub finish_reason: String,
}

/// 远程命令执行结果（前端可序列化）
#[derive(Serialize)]
pub struct ExecResultPayload {
    pub stdout: String,
    pub stderr: String,
    pub exit_code: i32,
    pub duration_ms: u64,
}

/// AI 聊天命令
#[tauri::command]
pub async fn ai_chat(
    state: State<'_, Arc<Mutex<SessionManager>>>,
    config: AiConfig,
    api_key: String,
    messages: Vec<ChatMessage>,
    use_tools: bool,
) -> Result<AiChatResponse, String> {
    let mgr = state.lock().await;
    let tools = if use_tools {
        Some(builtin_tools())
    } else {
        None
    };
    let resp = mgr
        .ai_chat(&config, &api_key, messages, tools)
        .await
        .map_err(|e| e.to_string())?;
    Ok(AiChatResponse {
        content: resp.content,
        reasoning_content: resp.reasoning_content,
        tool_calls: resp.tool_calls,
        finish_reason: resp.finish_reason,
    })
}

/// 在远程 SSH 会话上执行命令
#[tauri::command]
pub async fn session_exec(
    state: State<'_, Arc<Mutex<SessionManager>>>,
    id: SessionId,
    command: String,
) -> Result<ExecResultPayload, String> {
    let mgr = state.lock().await;
    let result = mgr.exec(&id, &command).await.map_err(|e| e.to_string())?;
    Ok(ExecResultPayload {
        stdout: result.stdout,
        stderr: result.stderr,
        exit_code: result.exit_code,
        duration_ms: result.duration_ms,
    })
}

//! Tauri command 处理器：AI 聊天 + 远程命令执行

use std::sync::Arc;

use serde::Serialize;
use tauri::State;
use tokio::sync::Mutex;

use xk_core::{builtin_tools, exec_via_channel, SessionManager};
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
    conversation_id: Option<String>,
) -> Result<AiChatResponse, String> {
    let tools = if use_tools {
        Some(builtin_tools())
    } else {
        None
    };
    // 短暂持锁记录日志并克隆 AI 服务，HTTP 请求在锁外进行（可长达 60s）
    let ai = {
        let mgr = state.lock().await;
        mgr.ai_log_event(
            "ai.chat.invoke",
            serde_json::json!({
                "conversation_id": conversation_id,
                "use_tools": use_tools,
                "message_count": messages.len(),
            }),
        );
        mgr.ai_service()
    };
    let resp = ai
        .chat(&config, &api_key, messages, tools)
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
    conversation_id: Option<String>,
    round: Option<u16>,
    tool_call_id: Option<String>,
) -> Result<ExecResultPayload, String> {
    let conversation_id_ref = conversation_id.as_deref();
    // 短暂持锁记录日志并取出命令通道，命令执行在锁外进行（可长达 EXEC 超时）
    let cmd_tx = {
        let mgr = state.lock().await;
        mgr.ai_log_event(
            "ai.exec.invoke",
            serde_json::json!({
                "conversation_id": conversation_id,
                "round": round,
                "tool_call_id": tool_call_id,
                "session_id": id,
                "command": command,
            }),
        );
        if let (Some(round), Some(tool_call_id)) = (round, tool_call_id.as_ref()) {
            let tool_call = ToolCall {
                id: tool_call_id.clone(),
                r#type: "function".into(),
                function: xk_protocol::FunctionCall {
                    name: "session_exec".into(),
                    arguments: serde_json::json!({ "command": command }).to_string(),
                },
            };
            mgr.log_ai_tool_round_start(conversation_id_ref, round, std::slice::from_ref(&tool_call));
            mgr.log_ai_tool_call(conversation_id_ref, round, &tool_call);
        }
        mgr.exec_channel(&id).map_err(|e| e.to_string())?
    };
    let result = exec_via_channel(cmd_tx, &command).await.map_err(|e| e.to_string())?;
    {
        let mgr = state.lock().await;
        mgr.ai_log_event(
            "ai.exec.result",
            serde_json::json!({
                "conversation_id": conversation_id_ref,
                "round": round,
                "tool_call_id": tool_call_id,
                "session_id": id,
                "command": command,
                "stdout": result.stdout,
                "stderr": result.stderr,
                "exit_code": result.exit_code,
                "duration_ms": result.duration_ms,
            }),
        );
        if let (Some(round), Some(tool_call_id)) = (round, tool_call_id.as_deref()) {
            mgr.log_ai_tool_result(
                conversation_id_ref,
                round,
                tool_call_id,
                &command,
                Some(&result),
                &result.stdout,
            );
        }
    }
    Ok(ExecResultPayload {
        stdout: result.stdout,
        stderr: result.stderr,
        exit_code: result.exit_code,
        duration_ms: result.duration_ms,
    })
}

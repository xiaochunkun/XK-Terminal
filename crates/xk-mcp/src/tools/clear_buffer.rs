use anyhow::{anyhow, Result};
use serde::Deserialize;
use serde::Serialize;

use crate::{
    state::McpState,
    tools::{resolve_session_id, text_result, ToolDefinition},
};

pub fn definition() -> ToolDefinition {
    ToolDefinition {
        name: "clear_terminal_buffer",
        description: "清空指定会话的 MCP 输出缓冲区。",
        input_schema: serde_json::json!({
            "type": "object",
            "properties": {
                "session_id": {
                    "type": "string",
                    "description": "可选。未提供时默认清空当前激活会话。"
                }
            },
            "additionalProperties": false
        }),
    }
}

#[derive(Deserialize, Default)]
struct ClearBufferArgs {
    session_id: Option<String>,
}

#[derive(Serialize)]
struct ClearBufferResult {
    session_id: String,
    cleared: bool,
}

pub async fn call(state: McpState, arguments: serde_json::Value) -> Result<serde_json::Value> {
    let args: ClearBufferArgs = if arguments.is_null() {
        ClearBufferArgs::default()
    } else {
        serde_json::from_value(arguments)?
    };

    let mut inner = state.lock().await;
    let session_id = resolve_session_id(&inner, args.session_id.as_deref())?;
    let buffer = inner
        .buffers
        .get_mut(&session_id)
        .ok_or_else(|| anyhow!("no terminal buffer for session: {session_id}"))?;
    buffer.clear();

    text_result(&ClearBufferResult {
        session_id,
        cleared: true,
    })
}

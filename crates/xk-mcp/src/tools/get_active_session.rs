use anyhow::{anyhow, Result};
use serde::Serialize;

use crate::{state::McpState, tools::text_result};

use super::ToolDefinition;

pub fn definition() -> ToolDefinition {
    ToolDefinition {
        name: "get_active_session",
        description: "返回当前前端聚焦的终端会话。",
        input_schema: serde_json::json!({
            "type": "object",
            "properties": {},
            "additionalProperties": false
        }),
    }
}

#[derive(Serialize)]
struct ActiveSessionResult {
    session_id: String,
    name: String,
    protocol: String,
}

pub async fn call(state: McpState) -> Result<serde_json::Value> {
    let inner = state.lock().await;
    let session_id = inner
        .active_session_id
        .clone()
        .ok_or_else(|| anyhow!("no active session"))?;
    let meta = inner
        .sessions
        .get(&session_id)
        .ok_or_else(|| anyhow!("active session not found"))?;

    text_result(&ActiveSessionResult {
        session_id,
        name: meta.name.clone(),
        protocol: meta.protocol.clone(),
    })
}

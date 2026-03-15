use anyhow::Result;
use serde::Serialize;

use crate::{
    state::McpState,
    tools::{text_result, ToolDefinition},
};

pub fn definition() -> ToolDefinition {
    ToolDefinition {
        name: "list_sessions",
        description: "列出当前可供 MCP 操作的终端会话。",
        input_schema: serde_json::json!({
            "type": "object",
            "properties": {},
            "additionalProperties": false
        }),
    }
}

#[derive(Serialize)]
struct SessionEntry {
    session_id: String,
    name: String,
    protocol: String,
    state: String,
}

#[derive(Serialize)]
struct ListSessionsResult {
    sessions: Vec<SessionEntry>,
}

pub async fn call(state: McpState) -> Result<serde_json::Value> {
    let inner = state.lock().await;
    let mut sessions = inner
        .sessions
        .iter()
        .map(|(session_id, meta)| SessionEntry {
            session_id: session_id.clone(),
            name: meta.name.clone(),
            protocol: meta.protocol.clone(),
            state: meta.state.clone(),
        })
        .collect::<Vec<_>>();
    sessions.sort_by(|left, right| {
        left.name
            .cmp(&right.name)
            .then(left.session_id.cmp(&right.session_id))
    });

    text_result(&ListSessionsResult { sessions })
}

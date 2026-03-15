mod clear_buffer;
mod execute_command;
mod get_active_session;
mod get_terminal_output;
mod list_sessions;

use anyhow::{anyhow, Result};
use serde::Serialize;
use serde_json::{json, Value};

use crate::state::{McpState, McpStateInner};

#[derive(Clone, Serialize)]
pub struct ToolDefinition {
    pub name: &'static str,
    pub description: &'static str,
    #[serde(rename = "inputSchema")]
    pub input_schema: Value,
}

pub fn tool_definitions() -> Vec<ToolDefinition> {
    vec![
        list_sessions::definition(),
        get_active_session::definition(),
        get_terminal_output::definition(),
        execute_command::definition(),
        clear_buffer::definition(),
    ]
}

pub async fn call_tool(state: McpState, name: &str, arguments: Value) -> Result<Value> {
    match name {
        "list_sessions" => list_sessions::call(state).await,
        "get_active_session" => get_active_session::call(state).await,
        "get_terminal_output" => get_terminal_output::call(state, arguments).await,
        "execute_command" => execute_command::call(state, arguments).await,
        "clear_terminal_buffer" => clear_buffer::call(state, arguments).await,
        _ => Err(anyhow!("unknown tool: {name}")),
    }
}

pub fn text_result<T>(value: &T) -> Result<Value>
where
    T: Serialize,
{
    let text = serde_json::to_string_pretty(value)?;
    Ok(json!({
        "content": [
            {
                "type": "text",
                "text": text
            }
        ]
    }))
}

pub fn resolve_session_id(inner: &McpStateInner, requested: Option<&str>) -> Result<String> {
    match requested {
        Some(session_id) => {
            if inner.sessions.contains_key(session_id) {
                Ok(session_id.to_string())
            } else {
                Err(anyhow!("session not found: {session_id}"))
            }
        }
        None => {
            let session_id = inner
                .active_session_id
                .clone()
                .ok_or_else(|| anyhow!("no active session"))?;
            if inner.sessions.contains_key(&session_id) {
                Ok(session_id)
            } else {
                Err(anyhow!("active session not found"))
            }
        }
    }
}

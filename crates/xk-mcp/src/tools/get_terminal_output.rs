use anyhow::{anyhow, Result};
use serde::Deserialize;
use serde::Serialize;

use crate::{
    state::McpState,
    tools::{resolve_session_id, text_result, ToolDefinition},
};

const DEFAULT_BYTES: usize = 8 * 1024;
const MAX_BYTES: usize = 100 * 1024;

pub fn definition() -> ToolDefinition {
    ToolDefinition {
        name: "get_terminal_output",
        description: "读取指定会话最近的纯文本终端输出。",
        input_schema: serde_json::json!({
            "type": "object",
            "properties": {
                "session_id": {
                    "type": "string",
                    "description": "可选。未提供时默认读取当前激活会话。"
                },
                "bytes": {
                    "type": "integer",
                    "description": "可选。返回的最大字节数，默认 8192，最大 102400。",
                    "minimum": 1,
                    "maximum": MAX_BYTES,
                    "default": DEFAULT_BYTES
                }
            },
            "additionalProperties": false
        }),
    }
}

#[derive(Deserialize, Default)]
struct GetTerminalOutputArgs {
    session_id: Option<String>,
    bytes: Option<usize>,
}

#[derive(Serialize)]
struct GetTerminalOutputResult {
    session_id: String,
    bytes: usize,
    output: String,
}

pub async fn call(state: McpState, arguments: serde_json::Value) -> Result<serde_json::Value> {
    let args: GetTerminalOutputArgs = if arguments.is_null() {
        GetTerminalOutputArgs::default()
    } else {
        serde_json::from_value(arguments)?
    };

    let inner = state.lock().await;
    let session_id = resolve_session_id(&inner, args.session_id.as_deref())?;
    let bytes = normalize_bytes(args.bytes)?;
    let buffer = inner
        .buffers
        .get(&session_id)
        .ok_or_else(|| anyhow!("no terminal buffer for session: {session_id}"))?;

    text_result(&GetTerminalOutputResult {
        session_id,
        bytes,
        output: buffer.tail(bytes),
    })
}

fn normalize_bytes(bytes: Option<usize>) -> Result<usize> {
    match bytes.unwrap_or(DEFAULT_BYTES) {
        0 => Err(anyhow!("bytes must be greater than 0")),
        value if value > MAX_BYTES => Ok(MAX_BYTES),
        value => Ok(value),
    }
}

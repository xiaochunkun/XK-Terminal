use std::time::Duration;

use anyhow::{anyhow, Result};
use serde::Deserialize;
use serde::Serialize;
use tokio::time::{sleep, Instant};
use xk_protocol::SessionCommand;

use crate::{
    state::McpState,
    tools::{resolve_session_id, text_result, ToolDefinition},
};

const POLL_INTERVAL_MS: u64 = 100;
const WAIT_TIMEOUT_SECS: u64 = 5;
const COMMAND_OUTPUT_LIMIT: usize = 16 * 1024;

pub fn definition() -> ToolDefinition {
    ToolDefinition {
        name: "execute_command",
        description: "向终端会话写入单行命令并返回新增输出。",
        input_schema: serde_json::json!({
            "type": "object",
            "properties": {
                "session_id": {
                    "type": "string",
                    "description": "可选。未提供时默认写入当前激活会话。"
                },
                "command": {
                    "type": "string",
                    "description": "要写入终端的单行命令。"
                }
            },
            "required": ["command"],
            "additionalProperties": false
        }),
    }
}

#[derive(Deserialize)]
struct ExecuteCommandArgs {
    session_id: Option<String>,
    command: String,
}

#[derive(Serialize)]
struct ExecuteCommandResult {
    session_id: String,
    command: String,
    output: String,
}

pub async fn call(state: McpState, arguments: serde_json::Value) -> Result<serde_json::Value> {
    let args: ExecuteCommandArgs = serde_json::from_value(arguments)?;
    if args.command.contains('\n') || args.command.contains('\r') {
        return Err(anyhow!("command must be a single line"));
    }

    let (session_id, cursor, cmd_tx) = {
        let inner = state.lock().await;
        let session_id = resolve_session_id(&inner, args.session_id.as_deref())?;
        let buffer = inner
            .buffers
            .get(&session_id)
            .ok_or_else(|| anyhow!("no terminal buffer for session: {session_id}"))?;
        let meta = inner
            .sessions
            .get(&session_id)
            .ok_or_else(|| anyhow!("session not found: {session_id}"))?;
        (session_id, buffer.cursor(), meta.cmd_tx.clone())
    };

    // Use \r (CR) as line ending — on Windows ConPTY, \r simulates the Enter
    // key while \n is a line-feed that triggers shell continuation mode (>>).
    // On POSIX PTYs, \r is translated to \n by the terminal driver (ICRNL),
    // so this is safe cross-platform.
    cmd_tx
        .send(SessionCommand::Write(
            format!("{}\r", args.command).into_bytes(),
        ))
        .await
        .map_err(|_| anyhow!("session command channel closed"))?;

    let deadline = Instant::now() + Duration::from_secs(WAIT_TIMEOUT_SECS);
    let output = loop {
        let next_output = {
            let inner = state.lock().await;
            let buffer = inner
                .buffers
                .get(&session_id)
                .ok_or_else(|| anyhow!("no terminal buffer for session: {session_id}"))?;
            buffer.since(cursor, COMMAND_OUTPUT_LIMIT)
        };

        if !next_output.is_empty() || Instant::now() >= deadline {
            break next_output;
        }

        sleep(Duration::from_millis(POLL_INTERVAL_MS)).await;
    };

    text_result(&ExecuteCommandResult {
        session_id,
        command: args.command,
        output,
    })
}

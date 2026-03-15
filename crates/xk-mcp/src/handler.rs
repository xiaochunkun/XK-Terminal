use axum::{
    extract::State,
    http::StatusCode,
    response::{IntoResponse, Response},
    Json,
};
use serde::Deserialize;
use serde_json::{json, Value};
use tracing::warn;

use crate::{state::McpState, tools};

const JSONRPC_VERSION: &str = "2.0";
const MCP_PROTOCOL_VERSION: &str = "2024-11-05";

#[derive(Debug, Deserialize)]
struct JsonRpcRequest {
    jsonrpc: Option<String>,
    id: Option<Value>,
    method: String,
    params: Option<Value>,
}

pub async fn handle_post(State(state): State<McpState>, Json(payload): Json<Value>) -> Response {
    match payload {
        Value::Array(items) => handle_batch(state, items).await,
        other => handle_single(state, other).await,
    }
}

async fn handle_batch(state: McpState, items: Vec<Value>) -> Response {
    let mut responses = Vec::new();

    for item in items {
        if let Some(response) = dispatch_request(state.clone(), item).await {
            responses.push(response);
        }
    }

    if responses.is_empty() {
        StatusCode::NO_CONTENT.into_response()
    } else {
        Json(Value::Array(responses)).into_response()
    }
}

async fn handle_single(state: McpState, payload: Value) -> Response {
    match dispatch_request(state, payload).await {
        Some(response) => Json(response).into_response(),
        None => StatusCode::NO_CONTENT.into_response(),
    }
}

async fn dispatch_request(state: McpState, payload: Value) -> Option<Value> {
    let request = match serde_json::from_value::<JsonRpcRequest>(payload) {
        Ok(request) => request,
        Err(err) => {
            warn!(error = %err, "invalid JSON-RPC request");
            return Some(error_response(
                None,
                -32600,
                format!("invalid request: {err}"),
            ));
        }
    };

    if request.jsonrpc.as_deref() != Some(JSONRPC_VERSION) {
        return Some(error_response(
            request.id,
            -32600,
            "invalid jsonrpc version".to_string(),
        ));
    }

    let request_id = request.id.clone();
    let response = match request.method.as_str() {
        "initialize" => ok_response(
            request_id,
            json!({
                "protocolVersion": MCP_PROTOCOL_VERSION,
                "capabilities": {
                    "tools": {}
                },
                "serverInfo": {
                    "name": "xk-terminal-mcp",
                    "version": env!("CARGO_PKG_VERSION")
                }
            }),
        ),
        "tools/list" => ok_response(
            request_id,
            json!({
                "tools": tools::tool_definitions()
            }),
        ),
        "tools/call" => {
            let params = request.params.unwrap_or_else(|| json!({}));
            match parse_tool_call_params(params) {
                Ok((name, arguments)) => match tools::call_tool(state, &name, arguments).await {
                    Ok(result) => ok_response(request_id, result),
                    Err(err) => error_response(request_id, -32000, err.to_string()),
                },
                Err(err) => error_response(request_id, -32602, err),
            }
        }
        "notifications/initialized" => return None,
        _ => error_response(
            request_id,
            -32601,
            format!("method not found: {}", request.method),
        ),
    };

    Some(response)
}

fn parse_tool_call_params(params: Value) -> Result<(String, Value), String> {
    let name = params
        .get("name")
        .and_then(Value::as_str)
        .ok_or_else(|| "missing tool name".to_string())?;
    let arguments = params
        .get("arguments")
        .cloned()
        .unwrap_or_else(|| json!({}));
    Ok((name.to_string(), arguments))
}

fn ok_response(id: Option<Value>, result: Value) -> Value {
    json!({
        "jsonrpc": JSONRPC_VERSION,
        "id": id.unwrap_or(Value::Null),
        "result": result
    })
}

fn error_response(id: Option<Value>, code: i64, message: String) -> Value {
    json!({
        "jsonrpc": JSONRPC_VERSION,
        "id": id.unwrap_or(Value::Null),
        "error": {
            "code": code,
            "message": message
        }
    })
}

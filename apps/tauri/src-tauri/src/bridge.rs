//! 事件桥接：将 Rust 核心的 SessionEvent 转发为 Tauri 前端事件
//!
//! 后台 task 持续监听 event_rx，将每个事件序列化后通过 Tauri emit 发送到 WebView。

use std::sync::Arc;

use tauri::{AppHandle, Emitter};
use tokio::sync::{mpsc, Mutex};
use tracing::{debug, error};

use xk_core::SessionManager;
use xk_mcp::McpState;
use xk_protocol::{SessionEvent, SessionState};

/// 启动事件桥接后台任务
///
/// 从 `event_rx` 接收 SessionEvent，转发为 Tauri 前端事件：
/// - `session:data`   → payload: (session_id, Vec<u8>)
/// - `session:state`  → payload: (session_id, state_string)
/// - `session:closed` → payload: session_id
pub fn spawn_event_bridge(
    app: AppHandle,
    mut event_rx: mpsc::Receiver<SessionEvent>,
    mcp_state: McpState,
    manager: Arc<Mutex<SessionManager>>,
) {
    tauri::async_runtime::spawn(async move {
        while let Some(event) = event_rx.recv().await {
            {
                let mut mcp = mcp_state.lock().await;
                match &event {
                    SessionEvent::Data(id, data) => mcp.handle_data(id, data),
                    SessionEvent::StateChanged(id, state) => mcp.handle_state(id, state),
                    SessionEvent::Closed(id) => mcp.handle_closed(id),
                    _ => {}
                }
            }

            match event {
                SessionEvent::Data(id, data) => {
                    if let Err(e) = app.emit("session:data", (&id, &data)) {
                        error!(session_id = %id, error = %e, "emit session:data failed");
                    }
                }
                SessionEvent::StateChanged(id, state) => {
                    let state_str = match &state {
                        SessionState::Connecting => "connecting",
                        SessionState::Connected => "connected",
                        SessionState::Disconnecting => "disconnecting",
                        SessionState::Disconnected { .. } => "disconnected",
                        SessionState::Error(_) => "error",
                    };
                    debug!(session_id = %id, state = state_str, "session state changed");
                    if let Err(e) = app.emit("session:state", (&id, state_str)) {
                        error!(session_id = %id, error = %e, "emit session:state failed");
                    }
                }
                SessionEvent::Closed(id) => {
                    debug!(session_id = %id, "session closed");
                    // 远端关闭时清理 SessionManager 中残留的会话句柄。
                    // 用独立任务等锁，避免 connect 长持锁时阻塞事件转发。
                    {
                        let manager = manager.clone();
                        let session_id = id.clone();
                        tauri::async_runtime::spawn(async move {
                            let mut mgr = manager.lock().await;
                            mgr.remove_closed(&session_id);
                        });
                    }
                    if let Err(e) = app.emit("session:closed", &id) {
                        error!(session_id = %id, error = %e, "emit session:closed failed");
                    }
                }
                SessionEvent::TransferProgress {
                    session_id,
                    transfer_id,
                    file_name,
                    files_done,
                    files_total,
                    bytes_done,
                    bytes_total,
                } => {
                    let payload = serde_json::json!({
                        "session_id": session_id,
                        "transfer_id": transfer_id,
                        "file_name": file_name,
                        "files_done": files_done,
                        "files_total": files_total,
                        "bytes_done": bytes_done,
                        "bytes_total": bytes_total,
                    });
                    let _ = app.emit("transfer:progress", &payload);
                }
                SessionEvent::HostKeyVerify {
                    session_id,
                    host,
                    port,
                    key_type,
                    fingerprint,
                    is_new,
                    old_fingerprint,
                } => {
                    debug!(
                        session_id = %session_id,
                        host = %host,
                        is_new,
                        "host key verify request"
                    );
                    let payload = serde_json::json!({
                        "session_id": session_id,
                        "host": host,
                        "port": port,
                        "key_type": key_type,
                        "fingerprint": fingerprint,
                        "is_new": is_new,
                        "old_fingerprint": old_fingerprint,
                    });
                    if let Err(e) = app.emit("host_key:verify", &payload) {
                        error!(session_id = %session_id, error = %e, "emit host_key:verify failed");
                    }
                }
            }
        }
    });
}

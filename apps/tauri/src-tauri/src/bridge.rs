//! 事件桥接：将 Rust 核心的 SessionEvent 转发为 Tauri 前端事件
//!
//! 后台 task 持续监听 event_rx，将每个事件序列化后通过 Tauri emit 发送到 WebView。

use tauri::{AppHandle, Emitter};
use tokio::sync::mpsc;
use tracing::{debug, error};

use xk_protocol::{SessionEvent, SessionState};

/// 启动事件桥接后台任务
///
/// 从 `event_rx` 接收 SessionEvent，转发为 Tauri 前端事件：
/// - `session:data`   → payload: (session_id, Vec<u8>)
/// - `session:state`  → payload: (session_id, state_string)
/// - `session:closed` → payload: session_id
pub fn spawn_event_bridge(app: AppHandle, mut event_rx: mpsc::Receiver<SessionEvent>) {
    tauri::async_runtime::spawn(async move {
        while let Some(event) = event_rx.recv().await {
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
                    if let Err(e) = app.emit("session:closed", &id) {
                        error!(session_id = %id, error = %e, "emit session:closed failed");
                    }
                }
            }
        }
    });
}

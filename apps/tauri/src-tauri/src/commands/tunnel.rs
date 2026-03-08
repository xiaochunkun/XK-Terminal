//! Tauri command 处理器：端口转发隧道管理

use std::sync::Arc;

use serde::Serialize;
use tauri::State;
use tokio::sync::Mutex;

use xk_core::SessionManager;
use xk_protocol::PortForwardRule;

/// 隧道运行时信息（前端可序列化）
#[derive(Serialize)]
pub struct TunnelInfo {
    pub id: String,
    pub rule: PortForwardRule,
    pub state: String,
}

/// 启动端口转发隧道
#[tauri::command]
pub async fn tunnel_start(
    state: State<'_, Arc<Mutex<SessionManager>>>,
    rule: PortForwardRule,
) -> Result<String, String> {
    let mut mgr = state.lock().await;
    mgr.start_tunnel(&rule).await.map_err(|e| e.to_string())
}

/// 停止端口转发隧道
#[tauri::command]
pub async fn tunnel_stop(
    state: State<'_, Arc<Mutex<SessionManager>>>,
    id: String,
) -> Result<(), String> {
    let mut mgr = state.lock().await;
    mgr.stop_tunnel(&id).await.map_err(|e| e.to_string())
}

/// 列出所有运行中的隧道
#[tauri::command]
pub async fn tunnel_list(
    state: State<'_, Arc<Mutex<SessionManager>>>,
) -> Result<Vec<TunnelInfo>, String> {
    let mgr = state.lock().await;
    let tunnels = mgr.list_tunnels();
    Ok(tunnels
        .into_iter()
        .map(|(id, rule, state)| {
            let state_str = match &state {
                xk_protocol::TunnelState::Starting => "starting".to_string(),
                xk_protocol::TunnelState::Active { .. } => "active".to_string(),
                xk_protocol::TunnelState::Stopped => "stopped".to_string(),
                xk_protocol::TunnelState::Error(msg) => format!("error: {}", msg),
            };
            TunnelInfo {
                id,
                rule,
                state: state_str,
            }
        })
        .collect())
}

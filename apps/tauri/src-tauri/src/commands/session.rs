//! Tauri command 处理器：前端 invoke 调用 → SessionManager 操作

use std::sync::Arc;

use tauri::State;
use tokio::sync::Mutex;

use xk_core::SessionManager;
use xk_protocol::{ConnectionConfig, Protocol, SessionId};

/// 创建本地终端会话
#[tauri::command]
pub async fn local_connect(
    state: State<'_, Arc<Mutex<SessionManager>>>,
) -> Result<SessionId, String> {
    let config = ConnectionConfig {
        id: String::new(), // SessionManager 会生成
        name: "本地终端".into(),
        protocol: Protocol::Local,
        host: String::new(),
        port: 0,
        username: String::new(),
        auth_ref: String::new(),
        group_id: None,
        tag_color: None,
        jump_host: None,
        tunnels: vec![],
        forward_agent: false,
        use_tls: false,
        created_at: 0,
        updated_at: 0,
    };

    let mut mgr = state.lock().await;
    mgr.connect(config).await.map_err(|e| e.to_string())
}

/// 向会话写入数据（用户键盘输入）
#[tauri::command]
pub async fn session_write(
    state: State<'_, Arc<Mutex<SessionManager>>>,
    id: SessionId,
    data: Vec<u8>,
) -> Result<(), String> {
    let mgr = state.lock().await;
    mgr.write(&id, data).await.map_err(|e| e.to_string())
}

/// 调整终端尺寸
#[tauri::command]
pub async fn session_resize(
    state: State<'_, Arc<Mutex<SessionManager>>>,
    id: SessionId,
    cols: u16,
    rows: u16,
) -> Result<(), String> {
    let mgr = state.lock().await;
    mgr.resize(&id, cols, rows).await.map_err(|e| e.to_string())
}

/// 断开会话
#[tauri::command]
pub async fn session_disconnect(
    state: State<'_, Arc<Mutex<SessionManager>>>,
    id: SessionId,
) -> Result<(), String> {
    let mut mgr = state.lock().await;
    mgr.disconnect(&id).await.map_err(|e| e.to_string())
}

/// 创建 SSH 终端会话
#[tauri::command]
pub async fn ssh_connect(
    state: State<'_, Arc<Mutex<SessionManager>>>,
    config: ConnectionConfig,
) -> Result<SessionId, String> {
    let mut mgr = state.lock().await;
    mgr.connect(config).await.map_err(|e| e.to_string())
}

/// 创建 FTP 文件会话
#[tauri::command]
pub async fn ftp_connect(
    state: State<'_, Arc<Mutex<SessionManager>>>,
    config: ConnectionConfig,
) -> Result<SessionId, String> {
    let mut mgr = state.lock().await;
    mgr.connect(config).await.map_err(|e| e.to_string())
}

/// 创建 Telnet 终端会话
#[tauri::command]
pub async fn telnet_connect(
    state: State<'_, Arc<Mutex<SessionManager>>>,
    config: ConnectionConfig,
) -> Result<SessionId, String> {
    let mut mgr = state.lock().await;
    mgr.connect(config).await.map_err(|e| e.to_string())
}

/// 测试连接是否可达（连接 → 认证 → 立即断开）
#[tauri::command]
pub async fn test_connection(
    state: State<'_, Arc<Mutex<SessionManager>>>,
    config: ConnectionConfig,
) -> Result<String, String> {
    let mut mgr = state.lock().await;
    match mgr.connect(config).await {
        Ok(session_id) => {
            let _ = mgr.disconnect(&session_id).await;
            Ok("连接成功".into())
        }
        Err(e) => Err(e.to_string()),
    }
}

/// 响应主机密钥验证请求（前端弹窗确认后调用）
#[tauri::command]
pub async fn host_key_respond(
    state: State<'_, Arc<Mutex<SessionManager>>>,
    session_id: String,
    accept: bool,
) -> Result<(), String> {
    let mgr = state.lock().await;
    let pending = &mgr.host_key_pending;
    let mut map = pending.lock().await;
    if let Some(tx) = map.remove(&session_id) {
        let _ = tx.send(accept);
        Ok(())
    } else {
        Err(format!("no pending host key verify for session: {session_id}"))
    }
}

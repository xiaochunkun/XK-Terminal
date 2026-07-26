//! Tauri command 处理器：前端 invoke 调用 → SessionManager 操作

use std::sync::Arc;

use tauri::State;
use tokio::sync::Mutex;

use xk_core::SessionManager;
use xk_mcp::{McpState, SessionMeta};
use xk_protocol::{ConnectionConfig, Protocol, SessionId};
use xk_ssh::HostKeyPendingMap;

/// 创建本地终端会话
#[tauri::command]
pub async fn local_connect(
    state: State<'_, Arc<Mutex<SessionManager>>>,
    mcp_state: State<'_, McpState>,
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

    let name = config.name.clone();
    let protocol = protocol_label(&config.protocol).to_string();
    let mut mgr = state.lock().await;
    let session_id = mgr.connect(config).await.map_err(|e| e.to_string())?;
    let cmd_tx = mgr
        .session_cmd_tx(&session_id)
        .ok_or_else(|| format!("会话命令通道不存在: {session_id}"))?;
    drop(mgr);

    let mut mcp = mcp_state.lock().await;
    mcp.add_session(
        session_id.clone(),
        SessionMeta {
            name,
            protocol,
            state: "connected".into(),
            cmd_tx,
        },
    );
    Ok(session_id)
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
    mcp_state: State<'_, McpState>,
    id: SessionId,
) -> Result<(), String> {
    let result = {
        let mut mgr = state.lock().await;
        mgr.disconnect(&id).await.map_err(|e| e.to_string())
    };
    // 主动断开时 SSH/Telnet 会话不发 Closed 事件，
    // 这里显式清理 MCP 会话表与输出缓冲，避免泄漏
    {
        let mut mcp = mcp_state.lock().await;
        mcp.handle_closed(&id);
    }
    result
}

/// 创建 SSH 终端会话
#[tauri::command]
pub async fn ssh_connect(
    state: State<'_, Arc<Mutex<SessionManager>>>,
    mcp_state: State<'_, McpState>,
    config: ConnectionConfig,
) -> Result<SessionId, String> {
    let name = config.name.clone();
    let protocol = protocol_label(&config.protocol).to_string();
    let mut mgr = state.lock().await;
    let session_id = mgr.connect(config).await.map_err(|e| e.to_string())?;
    let cmd_tx = mgr
        .session_cmd_tx(&session_id)
        .ok_or_else(|| format!("会话命令通道不存在: {session_id}"))?;
    drop(mgr);

    let mut mcp = mcp_state.lock().await;
    mcp.add_session(
        session_id.clone(),
        SessionMeta {
            name,
            protocol,
            state: "connected".into(),
            cmd_tx,
        },
    );
    Ok(session_id)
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
    mcp_state: State<'_, McpState>,
    config: ConnectionConfig,
) -> Result<SessionId, String> {
    let name = config.name.clone();
    let protocol = protocol_label(&config.protocol).to_string();
    let mut mgr = state.lock().await;
    let session_id = mgr.connect(config).await.map_err(|e| e.to_string())?;
    let cmd_tx = mgr
        .session_cmd_tx(&session_id)
        .ok_or_else(|| format!("会话命令通道不存在: {session_id}"))?;
    drop(mgr);

    let mut mcp = mcp_state.lock().await;
    mcp.add_session(
        session_id.clone(),
        SessionMeta {
            name,
            protocol,
            state: "connected".into(),
            cmd_tx,
        },
    );
    Ok(session_id)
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
    pending: State<'_, HostKeyPendingMap>,
    session_id: String,
    accept: bool,
) -> Result<(), String> {
    let mut map = pending.lock().await;
    if let Some(tx) = map.remove(&session_id) {
        let _ = tx.send(accept);
        Ok(())
    } else {
        Err(format!(
            "no pending host key verify for session: {session_id}"
        ))
    }
}

fn protocol_label(protocol: &Protocol) -> &'static str {
    match protocol {
        Protocol::Ssh => "ssh",
        Protocol::Telnet => "telnet",
        Protocol::Local => "local",
        Protocol::Rdp => "rdp",
        Protocol::Vnc => "vnc",
        Protocol::Ftp => "ftp",
    }
}

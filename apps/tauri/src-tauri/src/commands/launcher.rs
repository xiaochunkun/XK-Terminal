//! Tauri command 处理器：RDP / VNC 外部程序启动

use xk_protocol::ConnectionConfig;

/// 启动 RDP 远程桌面（调用 mstsc.exe）
#[tauri::command]
pub async fn rdp_launch(config: ConnectionConfig) -> Result<(), String> {
    xk_launcher::launch_rdp(&config).map_err(|e| e.to_string())
}

/// 启动 VNC 远程桌面（调用外部 VNC 客户端）
#[tauri::command]
pub async fn vnc_launch(config: ConnectionConfig) -> Result<(), String> {
    xk_launcher::launch_vnc(&config).map_err(|e| e.to_string())
}

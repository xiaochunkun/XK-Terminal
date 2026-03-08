//! VNC 外部启动器 — 尝试常见 VNC 客户端路径

use std::path::Path;
use std::process::Command;

use xk_protocol::error::{Result, XkError};
use xk_protocol::types::ConnectionConfig;

/// 已知的 Windows VNC 客户端路径
const VNC_VIEWERS: &[&str] = &[
    r"C:\Program Files\RealVNC\VNC Viewer\vncviewer.exe",
    r"C:\Program Files\TightVNC\tvnviewer.exe",
    r"C:\Program Files (x86)\TightVNC\tvnviewer.exe",
    r"C:\Program Files\TigerVNC\vncviewer.exe",
];

/// 启动 VNC 连接：查找并调用已安装的 VNC 客户端
pub fn launch_vnc(config: &ConnectionConfig) -> Result<()> {
    let port = if config.port == 0 { 5900 } else { config.port };
    let host_port = format!("{}:{}", config.host, port);

    for viewer_path in VNC_VIEWERS {
        if Path::new(viewer_path).exists() {
            tracing::info!("launching VNC viewer: {} {}", viewer_path, host_port);

            Command::new(viewer_path)
                .arg(&host_port)
                .spawn()
                .map_err(|e| {
                    XkError::Other(format!("failed to launch VNC viewer: {e}"))
                })?;

            return Ok(());
        }
    }

    Err(XkError::Other(
        "未找到 VNC 客户端，请安装 RealVNC、TightVNC 或 TigerVNC".into(),
    ))
}

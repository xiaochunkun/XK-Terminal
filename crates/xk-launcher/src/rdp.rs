//! RDP 外部启动器 — 生成临时 .rdp 文件并调用 mstsc.exe

use std::fs;
use std::process::Command;

use xk_protocol::error::{Result, XkError};
use xk_protocol::types::ConnectionConfig;

/// 启动 RDP 连接：写入临时 .rdp 文件 → 调用 mstsc.exe
pub fn launch_rdp(config: &ConnectionConfig) -> Result<()> {
    let port = if config.port == 0 { 3389 } else { config.port };

    let mut lines = vec![
        format!("full address:s:{}:{}", config.host, port),
    ];

    if !config.username.is_empty() {
        lines.push(format!("username:s:{}", config.username));
    }

    lines.extend([
        "screen mode id:i:2".into(),
        "desktopwidth:i:1920".into(),
        "desktopheight:i:1080".into(),
        "session bpp:i:32".into(),
        "compression:i:1".into(),
        "connection type:i:7".into(),
        "networkautodetect:i:1".into(),
        "bandwidthautodetect:i:1".into(),
        "displayconnectionbar:i:1".into(),
        "autoreconnection enabled:i:1".into(),
        "authentication level:i:2".into(),
        "prompt for credentials:i:1".into(),
    ]);

    let content = lines.join("\r\n");
    // id 来自前端传入，只保留字母数字与连字符，防止构造出目录穿越的文件名
    let safe_id: String = config
        .id
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '-')
        .collect();
    let file_id = if safe_id.is_empty() { "session".into() } else { safe_id };
    let tmp_file = std::env::temp_dir().join(format!("xk-rdp-{file_id}.rdp"));

    fs::write(&tmp_file, &content).map_err(|e| {
        XkError::Other(format!("failed to write .rdp file: {e}"))
    })?;

    tracing::info!("launching mstsc with {:?}", tmp_file);

    Command::new("mstsc")
        .arg(&tmp_file)
        .spawn()
        .map_err(|e| XkError::Other(format!("failed to launch mstsc.exe: {e}")))?;

    // .rdp 文件含内网主机与用户名，mstsc 读取后延迟删除，避免临时目录堆积泄漏
    std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_secs(60));
        let _ = fs::remove_file(&tmp_file);
    });

    Ok(())
}

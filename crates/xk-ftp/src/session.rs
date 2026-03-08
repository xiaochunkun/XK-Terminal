//! FTP 连接生命周期 Actor
//!
//! FTP 不需要 PTY 终端，核心价值是 FileManager。
//! Actor 仅用于接收 Disconnect 命令，管理连接生命周期。

use std::sync::Arc;

use tokio::sync::mpsc;
use tracing::info;

use xk_protocol::*;

use crate::FtpFileManager;

/// FTP 会话（工厂类型）
pub struct FtpSession;

impl FtpSession {
    /// 连接 FTP 服务器
    ///
    /// 返回 (cmd_tx, file_manager)
    /// - cmd_tx: 仅用于接收 Disconnect 命令
    /// - file_manager: FTP 文件管理器，连接后即可用
    pub async fn connect(
        config: &ConnectionConfig,
        event_tx: mpsc::Sender<SessionEvent>,
    ) -> Result<(mpsc::Sender<SessionCommand>, Arc<dyn FileManager>)> {
        let session_id = config.id.clone();
        let addr = format!("{}:{}", config.host, config.port);

        info!(session_id = %session_id, addr = %addr, "connecting FTP");

        // 1. 建立 FTP 连接
        let mut ftp = suppaftp::AsyncFtpStream::connect(&addr)
            .await
            .map_err(|e| XkError::FtpError {
                reason: format!("connect {addr}: {e}"),
            })?;

        // 2. 登录认证
        let (username, password) = Self::resolve_auth(config);
        ftp.login(&username, &password)
            .await
            .map_err(|e| XkError::AuthFailed {
                reason: format!("FTP login: {e}"),
            })?;

        // 3. 设置二进制传输模式
        ftp.transfer_type(suppaftp::types::FileType::Binary)
            .await
            .map_err(|e| XkError::FtpError {
                reason: format!("set binary mode: {e}"),
            })?;

        info!(session_id = %session_id, "FTP authenticated and ready");

        // 4. 创建 FileManager
        let file_manager: Arc<dyn FileManager> = Arc::new(FtpFileManager::new(ftp));

        // 5. 创建命令通道 + 启动轻量 Actor
        let (cmd_tx, mut cmd_rx) = mpsc::channel::<SessionCommand>(16);

        let _ = event_tx
            .send(SessionEvent::StateChanged(
                session_id.clone(),
                SessionState::Connected,
            ))
            .await;

        tokio::spawn(async move {
            while let Some(cmd) = cmd_rx.recv().await {
                if matches!(cmd, SessionCommand::Disconnect) {
                    break;
                }
            }
            let _ = event_tx.send(SessionEvent::Closed(session_id)).await;
        });

        Ok((cmd_tx, file_manager))
    }

    /// 从 config 解析 FTP 用户名和密码
    fn resolve_auth(config: &ConnectionConfig) -> (String, String) {
        let username = if config.username.is_empty() {
            "anonymous".into()
        } else {
            config.username.clone()
        };
        let password = if config.auth_ref.starts_with("password:") {
            config
                .auth_ref
                .strip_prefix("password:")
                .unwrap_or("")
                .to_string()
        } else {
            String::new()
        };
        (username, password)
    }
}

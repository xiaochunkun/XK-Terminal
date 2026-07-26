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

        // 4. 创建 FileManager（Actor 另持一份具体类型，用于断开时发送 QUIT）
        let ftp_manager = Arc::new(FtpFileManager::new(ftp));
        let file_manager: Arc<dyn FileManager> = ftp_manager.clone();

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
            // 退出前发送 QUIT，避免服务端连接槽位等到空闲超时才回收
            ftp_manager.close().await;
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

#[cfg(test)]
mod tests {
    use super::*;

    use std::sync::Mutex as StdMutex;

    use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
    use tokio::net::TcpListener;
    use tokio::time::{timeout, Duration};

    fn test_config(port: u16) -> ConnectionConfig {
        ConnectionConfig {
            id: "ftp-session".into(),
            name: "Test FTP".into(),
            protocol: Protocol::Ftp,
            host: "127.0.0.1".into(),
            port,
            username: "tester".into(),
            auth_ref: "password:secret".into(),
            group_id: None,
            tag_color: None,
            jump_host: None,
            tunnels: vec![],
            forward_agent: false,
            use_tls: false,
            created_at: 0,
            updated_at: 0,
        }
    }

    /// 最小 FTP 服务端桩：记录收到的命令动词，对每条命令回一个成功响应
    async fn mock_ftp_server(listener: TcpListener, commands: Arc<StdMutex<Vec<String>>>) {
        let (stream, _) = listener.accept().await.expect("accept");
        let (read_half, mut write_half) = stream.into_split();
        let mut lines = BufReader::new(read_half).lines();

        write_half
            .write_all(b"220 mock ftp ready\r\n")
            .await
            .expect("send greeting");

        while let Ok(Some(line)) = lines.next_line().await {
            let verb = line
                .split_whitespace()
                .next()
                .unwrap_or_default()
                .to_uppercase();
            commands.lock().expect("lock commands").push(verb.clone());

            // USER 直接回 230 跳过 PASS；QUIT 回 221 Closing
            let reply: &[u8] = match verb.as_str() {
                "USER" => b"230 logged in\r\n",
                "QUIT" => b"221 bye\r\n",
                _ => b"200 ok\r\n",
            };
            if write_half.write_all(reply).await.is_err() {
                break;
            }
            if verb == "QUIT" {
                break;
            }
        }
    }

    /// 回归测试：断开 FTP 会话时必须发送 QUIT，而不是直接关 socket。
    #[tokio::test]
    async fn disconnect_sends_ftp_quit() {
        let listener = TcpListener::bind("127.0.0.1:0").await.expect("bind listener");
        let addr = listener.local_addr().expect("local addr");
        let commands = Arc::new(StdMutex::new(Vec::new()));
        let server = tokio::spawn(mock_ftp_server(listener, commands.clone()));

        let (event_tx, mut event_rx) = mpsc::channel(16);
        let (cmd_tx, _file_manager) = FtpSession::connect(&test_config(addr.port()), event_tx)
            .await
            .expect("ftp connect should succeed");

        cmd_tx
            .send(SessionCommand::Disconnect)
            .await
            .expect("disconnect command should be accepted");

        // 等 Closed，说明 Actor 已经跑完 close()
        let got_closed = timeout(Duration::from_secs(5), async {
            while let Some(event) = event_rx.recv().await {
                if matches!(event, SessionEvent::Closed(_)) {
                    return true;
                }
            }
            false
        })
        .await
        .expect("should receive Closed before timeout");
        assert!(got_closed, "断开时应上报 Closed 事件");

        // 轮询等待 QUIT 抵达服务端
        let saw_quit = timeout(Duration::from_secs(5), async {
            loop {
                if commands
                    .lock()
                    .expect("lock commands")
                    .iter()
                    .any(|verb| verb == "QUIT")
                {
                    return true;
                }
                tokio::time::sleep(Duration::from_millis(20)).await;
            }
        })
        .await
        .unwrap_or(false);

        let received = commands.lock().expect("lock commands").clone();
        assert!(
            saw_quit,
            "断开时应向服务端发送 QUIT，实际收到的命令: {received:?}"
        );

        server.abort();
    }
}

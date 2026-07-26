//! Telnet 会话 Actor：基于 tokio TCP Socket 的交互式终端
//!
//! 连接到远程 Telnet 服务器，通过 SessionCommand/SessionEvent 体系与 UI 通信。
//! 支持自动登录检测（login:/password: 提示符）。

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;

use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpStream;
use tokio::sync::{mpsc, oneshot};
use tokio::time::{timeout, Duration};
use tracing::{debug, error, info};

use xk_protocol::{
    ConnectionConfig, Result, SessionCommand, SessionEvent, SessionState, XkError,
};

/// Telnet 会话（Actor 模式，无实例状态，通过 channel 通信）
pub struct TelnetSession;

impl TelnetSession {
    /// 连接到 Telnet 服务器，返回命令发送通道
    ///
    /// 内部启动读取/写入两个 tokio task，通过 `event_tx` 将数据推送给 UI，
    /// 通过返回的 `cmd_tx` 接收来自 UI 的输入。
    pub async fn connect(
        config: &ConnectionConfig,
        event_tx: mpsc::Sender<SessionEvent>,
    ) -> Result<mpsc::Sender<SessionCommand>> {
        let session_id = config.id.clone();
        let addr = format!("{}:{}", config.host, config.port);

        info!(session_id = %session_id, addr = %addr, "connecting telnet");

        // 发送 Connecting 状态
        let _ = event_tx
            .send(SessionEvent::StateChanged(
                session_id.clone(),
                SessionState::Connecting,
            ))
            .await;

        // 10 秒超时建立 TCP 连接
        let stream = timeout(Duration::from_secs(10), TcpStream::connect(&addr))
            .await
            .map_err(|_| XkError::ConnectionTimeout {
                host: config.host.clone(),
                port: config.port,
            })?
            .map_err(|e| {
                XkError::Other(format!(
                    "telnet connection to {}:{} failed: {}",
                    config.host, config.port, e
                ))
            })?;

        info!(session_id = %session_id, "telnet TCP connected");

        // 发送 Connected 状态
        let _ = event_tx
            .send(SessionEvent::StateChanged(
                session_id.clone(),
                SessionState::Connected,
            ))
            .await;

        let (reader, writer) = stream.into_split();

        // 命令通道（UI → write_loop）
        let (cmd_tx, cmd_rx) = mpsc::channel::<SessionCommand>(256);

        // 内部通道：read_loop 检测到登录提示 → write_loop 发送凭据
        let (auto_tx, auto_rx) = mpsc::channel::<Vec<u8>>(8);

        // 关闭信号：write_loop 退出时通知 read_loop 一起退出。
        // TCP 半关闭不会让读半边解除阻塞，缺这个信号 read_loop 会永久挂在 read() 上。
        let (shutdown_tx, shutdown_rx) = oneshot::channel::<()>();

        // 关闭事件门控：读写两个 task 都可能先结束，保证 Closed 只上报一次
        let close_gate = Arc::new(AtomicBool::new(false));

        // 提取自动登录凭据
        let auto_login = AutoLoginCredentials::from_config(config);

        // 启动读取 task
        tokio::spawn(Self::read_loop(
            session_id.clone(),
            reader,
            event_tx.clone(),
            auto_login,
            auto_tx,
            shutdown_rx,
            close_gate.clone(),
        ));

        // 启动写入 task
        tokio::spawn(Self::write_loop(
            session_id.clone(),
            writer,
            cmd_rx,
            auto_rx,
            event_tx,
            shutdown_tx,
            close_gate,
        ));

        Ok(cmd_tx)
    }

    /// 读取 task：从 TCP 流读取数据 → 发送 SessionEvent::Data
    /// 同时检测自动登录提示符，通过 auto_tx 通知 write_loop 发送凭据
    async fn read_loop(
        session_id: String,
        mut reader: tokio::net::tcp::OwnedReadHalf,
        event_tx: mpsc::Sender<SessionEvent>,
        mut auto_login: AutoLoginCredentials,
        auto_tx: mpsc::Sender<Vec<u8>>,
        mut shutdown_rx: oneshot::Receiver<()>,
        close_gate: Arc<AtomicBool>,
    ) {
        let mut buf = [0u8; 4096];
        let mut login_buf = String::new();

        loop {
            // read 是取消安全的，被 select 中断不会丢数据
            let read_result = tokio::select! {
                result = reader.read(&mut buf) => result,
                _ = &mut shutdown_rx => {
                    debug!(session_id = %session_id, "telnet read loop stopped by shutdown signal");
                    // Closed 由 write_loop 统一上报
                    break;
                }
            };

            match read_result {
                Ok(0) => {
                    info!(session_id = %session_id, "telnet connection closed by remote");
                    emit_closed_once(&close_gate, &event_tx, &session_id).await;
                    break;
                }
                Ok(n) => {
                    let data = buf[..n].to_vec();

                    // 发送数据到前端
                    let _ = event_tx
                        .send(SessionEvent::Data(session_id.clone(), data.clone()))
                        .await;

                    // 自动登录检测：累积文本，检测提示符
                    if auto_login.pending() {
                        if let Ok(text) = std::str::from_utf8(&data) {
                            login_buf.push_str(text);

                            if let Some(response) = auto_login.check(&login_buf) {
                                debug!(session_id = %session_id, "auto-login: sending credentials");
                                let _ = auto_tx.send(response.into_bytes()).await;
                                // 重置累积缓冲（等待下一个提示符）
                                login_buf.clear();
                            }
                        }
                    }
                }
                Err(e) => {
                    error!(session_id = %session_id, error = %e, "telnet read error");
                    let _ = event_tx
                        .send(SessionEvent::StateChanged(
                            session_id.clone(),
                            SessionState::Error(e.to_string()),
                        ))
                        .await;
                    emit_closed_once(&close_gate, &event_tx, &session_id).await;
                    break;
                }
            }
        }
    }

    /// 写入 task：接收 SessionCommand 和自动登录数据 → 写入 TCP 流
    async fn write_loop(
        session_id: String,
        mut writer: tokio::net::tcp::OwnedWriteHalf,
        mut cmd_rx: mpsc::Receiver<SessionCommand>,
        mut auto_rx: mpsc::Receiver<Vec<u8>>,
        event_tx: mpsc::Sender<SessionEvent>,
        shutdown_tx: oneshot::Sender<()>,
        close_gate: Arc<AtomicBool>,
    ) {
        loop {
            tokio::select! {
                // 用户输入 / 外部命令
                cmd = cmd_rx.recv() => {
                    match cmd {
                        Some(SessionCommand::Write(data)) => {
                            if let Err(e) = writer.write_all(&data).await {
                                error!(session_id = %session_id, error = %e, "telnet write error");
                                break;
                            }
                        }
                        Some(SessionCommand::Disconnect) => {
                            info!(session_id = %session_id, "telnet disconnect requested");
                            let _ = writer.shutdown().await;
                            break;
                        }
                        Some(SessionCommand::Resize { .. }) => {
                            debug!(session_id = %session_id, "telnet ignoring resize command");
                        }
                        Some(SessionCommand::Exec(_, reply)) => {
                            let _ = reply.send(xk_protocol::ExecResult {
                                stdout: String::new(),
                                stderr: "exec not supported for telnet".into(),
                                exit_code: -1,
                                duration_ms: 0,
                            });
                        }
                        None => {
                            // cmd_tx 已关闭
                            info!(session_id = %session_id, "telnet cmd channel closed");
                            let _ = writer.shutdown().await;
                            break;
                        }
                    }
                }
                // 自动登录数据
                data = auto_rx.recv() => {
                    if let Some(data) = data {
                        if let Err(e) = writer.write_all(&data).await {
                            error!(session_id = %session_id, error = %e, "telnet auto-login write error");
                            break;
                        }
                    }
                }
            }
        }

        // 唤醒 read_loop 并上报关闭，覆盖主动断开 / 写失败 / 命令通道关闭三条退出路径
        let _ = shutdown_tx.send(());
        emit_closed_once(&close_gate, &event_tx, &session_id).await;
    }
}

/// 上报会话关闭（门控确保同一会话只上报一次）
async fn emit_closed_once(
    close_gate: &AtomicBool,
    event_tx: &mpsc::Sender<SessionEvent>,
    session_id: &str,
) {
    if close_gate.swap(true, Ordering::AcqRel) {
        return;
    }
    let _ = event_tx
        .send(SessionEvent::Closed(session_id.to_string()))
        .await;
}

#[cfg(test)]
mod tests {
    use super::*;

    use tokio::net::TcpListener;
    use xk_protocol::Protocol;

    fn test_config(port: u16) -> ConnectionConfig {
        ConnectionConfig {
            id: "telnet-session".into(),
            name: "Test Telnet".into(),
            protocol: Protocol::Telnet,
            host: "127.0.0.1".into(),
            port,
            // 留空以跳过自动登录，避免干扰事件断言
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
        }
    }

    /// 回归测试：对端不主动关闭连接时，主动断开也必须上报 Closed 且 read_loop 要退出。
    ///
    /// 修复前：Disconnect 分支只 shutdown 写半边，既不发 Closed，
    /// read_loop 也会永久阻塞在 read() 上（对应网络设备等不主动断连的服务端）。
    #[tokio::test]
    async fn disconnect_emits_closed_and_stops_read_loop() {
        // 模拟只 accept、不主动关闭连接的服务端
        let listener = TcpListener::bind("127.0.0.1:0").await.expect("bind listener");
        let addr = listener.local_addr().expect("local addr");
        let (send_now_tx, send_now_rx) = oneshot::channel::<()>();

        let server = tokio::spawn(async move {
            let (mut stream, _) = listener.accept().await.expect("accept");
            // 等测试放行后再写数据：此时客户端已断开，read_loop 应该早已退出
            let _ = send_now_rx.await;
            let _ = stream.write_all(b"late output").await;
            tokio::time::sleep(Duration::from_secs(10)).await;
        });

        let (event_tx, mut event_rx) = mpsc::channel(32);
        let cmd_tx = TelnetSession::connect(&test_config(addr.port()), event_tx)
            .await
            .expect("telnet connect should succeed");

        cmd_tx
            .send(SessionCommand::Disconnect)
            .await
            .expect("disconnect command should be accepted");

        // 主动断开必须上报 Closed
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
        assert!(got_closed, "主动断开应上报 Closed 事件");

        // read_loop 应已退出：服务端此后再写数据也不应产生 Data 事件。
        // 两个 task 都退出后 event_tx 全部 drop，recv() 返回 None。
        send_now_tx.send(()).expect("trigger server write");
        let stray_data = timeout(Duration::from_millis(500), async {
            while let Some(event) = event_rx.recv().await {
                if matches!(event, SessionEvent::Data(_, _)) {
                    return true;
                }
            }
            false
        })
        .await;
        assert!(
            !matches!(stray_data, Ok(true)),
            "read_loop 未退出，仍在转发已断开会话的数据"
        );

        server.abort();
    }
}

/// 自动登录凭据 + 状态
struct AutoLoginCredentials {
    username: Option<String>,
    password: Option<String>,
    state: AutoLoginState,
}

#[derive(PartialEq)]
enum AutoLoginState {
    WaitingForLogin,
    WaitingForPassword,
    Done,
}

impl AutoLoginCredentials {
    fn from_config(config: &ConnectionConfig) -> Self {
        let username = if config.username.is_empty() {
            None
        } else {
            Some(config.username.clone())
        };

        let password = Self::extract_password(&config.auth_ref);

        let has_username = username.is_some();
        Self {
            username,
            password,
            state: if has_username {
                AutoLoginState::WaitingForLogin
            } else {
                AutoLoginState::Done
            },
        }
    }

    /// 从 auth_ref 中提取密码（格式: "password:xxx"）
    fn extract_password(auth_ref: &str) -> Option<String> {
        if let Some(pw) = auth_ref.strip_prefix("password:") {
            if !pw.is_empty() {
                return Some(pw.to_string());
            }
        }
        None
    }

    /// 是否还在等待自动登录
    fn pending(&self) -> bool {
        self.state != AutoLoginState::Done
    }

    /// 检查累积文本中是否出现登录提示符，返回需要发送的响应
    fn check(&mut self, text: &str) -> Option<String> {
        let lower = text.to_lowercase();

        match self.state {
            AutoLoginState::WaitingForLogin => {
                if lower.contains("login:") || lower.contains("username:") {
                    if let Some(ref user) = self.username {
                        let response = format!("{}\r\n", user);
                        self.state = if self.password.is_some() {
                            AutoLoginState::WaitingForPassword
                        } else {
                            AutoLoginState::Done
                        };
                        return Some(response);
                    }
                }
                None
            }
            AutoLoginState::WaitingForPassword => {
                if lower.contains("password:") {
                    if let Some(ref pw) = self.password {
                        let response = format!("{}\r\n", pw);
                        self.state = AutoLoginState::Done;
                        return Some(response);
                    }
                }
                None
            }
            AutoLoginState::Done => None,
        }
    }
}

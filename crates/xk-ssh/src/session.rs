//! SSH 终端会话 Actor 实现（russh）
//!
//! 每个 SshSession 建立一条 SSH 连接，打开 PTY channel，
//! 通过 Actor 模型（mpsc channel）接收 UI 命令，输出通过 event_tx 上报。

use std::sync::Arc;

use async_trait::async_trait;
use russh::client;
use tokio::sync::mpsc;
use tracing::{debug, error, info, warn};

use xk_protocol::{
    AuthMethod, ConnectionConfig, ExecResult, Protocol, Result, SessionCommand,
    SessionEvent, SessionId, SessionState, TerminalSession, XkError,
};

use crate::auth;
use crate::host_key::SshClientHandler;

/// SSH 客户端句柄包装（供外部按需初始化 SFTP / 端口转发）
pub struct SshClientRef {
    pub handle: Arc<client::Handle<SshClientHandler>>,
}

impl Clone for SshClientRef {
    fn clone(&self) -> Self {
        Self {
            handle: Arc::clone(&self.handle),
        }
    }
}

impl SshClientRef {
    /// 打开 direct-tcpip 通道（用于 LocalForward / Dynamic 隧道）
    ///
    /// 返回实现 AsyncRead + AsyncWrite 的 stream，调用方可与本地 TCP socket 双向 pipe。
    pub async fn open_direct_tcpip(
        &self,
        remote_host: &str,
        remote_port: u32,
        originator: &str,
        originator_port: u32,
    ) -> Result<impl tokio::io::AsyncRead + tokio::io::AsyncWrite + Unpin + Send> {
        let channel = self
            .handle
            .channel_open_direct_tcpip(remote_host, remote_port, originator, originator_port)
            .await
            .map_err(|e| XkError::ChannelError {
                reason: format!("direct-tcpip: {e}"),
            })?;
        Ok(channel.into_stream())
    }
}

/// SSH 连接超时（秒）
const CONNECT_TIMEOUT_SECS: u64 = 15;

/// SSH 终端会话（工厂类型，实际会话生命周期由 Actor task 管理）
pub struct SshSession;

impl SshSession {
    /// 内部连接实现，返回 (cmd_tx, client_ref)
    async fn connect_impl(
        config: &ConnectionConfig,
        event_tx: mpsc::Sender<SessionEvent>,
    ) -> Result<(mpsc::Sender<SessionCommand>, SshClientRef)> {
        let session_id: SessionId = config.id.clone();
        let host = config.host.clone();
        let port = config.port;
        let username = config.username.clone();

        info!(session_id = %session_id, host = %host, port, "starting SSH connection");

        // ── 1. 通知 Connecting 状态 ──
        let _ = event_tx
            .send(SessionEvent::StateChanged(
                session_id.clone(),
                SessionState::Connecting,
            ))
            .await;

        // ── 2. 建立 TCP + SSH 握手 ──
        let ssh_config = Arc::new(client::Config {
            ..Default::default()
        });

        let handler = SshClientHandler {
            session_id: session_id.clone(),
            event_tx: event_tx.clone(),
        };

        let connect_fut = client::connect(ssh_config, (host.as_str(), port), handler);

        let mut handle = match tokio::time::timeout(
            std::time::Duration::from_secs(CONNECT_TIMEOUT_SECS),
            connect_fut,
        )
        .await
        {
            Ok(Ok(h)) => h,
            Ok(Err(e)) => {
                let err = if e.to_string().contains("refused") {
                    XkError::ConnectionRefused {
                        host: host.clone(),
                        port,
                    }
                } else {
                    XkError::Other(format!("SSH connect error: {e}"))
                };
                let _ = event_tx
                    .send(SessionEvent::StateChanged(
                        session_id.clone(),
                        SessionState::Error(err.to_string()),
                    ))
                    .await;
                return Err(err);
            }
            Err(_) => {
                let err = XkError::ConnectionTimeout {
                    host: host.clone(),
                    port,
                };
                let _ = event_tx
                    .send(SessionEvent::StateChanged(
                        session_id.clone(),
                        SessionState::Error(err.to_string()),
                    ))
                    .await;
                return Err(err);
            }
        };

        // ── 3. 认证 ──
        let auth_method = resolve_auth_from_config(config);

        if let Err(e) = auth::authenticate(&mut handle, &username, &auth_method).await {
            let _ = event_tx
                .send(SessionEvent::StateChanged(
                    session_id.clone(),
                    SessionState::Error(e.to_string()),
                ))
                .await;
            return Err(e);
        }

        info!(session_id = %session_id, "SSH authenticated successfully");

        // ── 3.5 包装 client handle 供外部 SFTP 初始化使用 ──
        let client_handle = Arc::new(handle);
        let client_ref = SshClientRef {
            handle: Arc::clone(&client_handle),
        };

        // ── 4. 打开 channel + 请求 PTY + Shell ──
        let channel = client_handle
            .channel_open_session()
            .await
            .map_err(|e| XkError::ChannelError {
                reason: format!("open session channel: {e}"),
            })?;

        let _channel_id = channel.id();

        channel
            .request_pty(
                false,
                "xterm-256color",
                80,  // cols — 会在首次 Resize 命令后调整
                24,  // rows
                0,
                0,
                &[],
            )
            .await
            .map_err(|e| XkError::ChannelError {
                reason: format!("request pty: {e}"),
            })?;

        channel
            .request_shell(false)
            .await
            .map_err(|e| XkError::ChannelError {
                reason: format!("request shell: {e}"),
            })?;

        // ── 5. 通知 Connected ──
        let _ = event_tx
            .send(SessionEvent::StateChanged(
                session_id.clone(),
                SessionState::Connected,
            ))
            .await;

        // ── 6. 创建命令通道 ──
        let (cmd_tx, cmd_rx) = mpsc::channel::<SessionCommand>(256);

        // ── 7. 启动 Actor task：处理命令 + 监听 channel 关闭 ──
        let actor_sid = session_id.clone();
        let actor_event_tx = event_tx.clone();
        tokio::spawn(async move {
            command_loop(cmd_rx, channel, client_handle, actor_event_tx, actor_sid).await;
        });

        Ok((cmd_tx, client_ref))
    }

    /// 建立 SSH 连接并返回命令通道 + 客户端句柄引用（供 SFTP 初始化）
    pub async fn connect_with_ref(
        config: &ConnectionConfig,
        event_tx: mpsc::Sender<SessionEvent>,
    ) -> Result<(mpsc::Sender<SessionCommand>, SshClientRef)> {
        Self::connect_impl(config, event_tx).await
    }

    /// 仅建立已认证的 SSH 连接，不打开 PTY/Shell（用于端口转发隧道）
    ///
    /// 返回 `SshClientRef` 供隧道调用 `open_direct_tcpip` 等方法。
    pub async fn connect_handle_only(
        config: &ConnectionConfig,
        label: &str,
    ) -> Result<SshClientRef> {
        let host = config.host.clone();
        let port = config.port;
        let username = config.username.clone();

        info!(label = %label, host = %host, port, "starting handle-only SSH connection for tunnel");

        let ssh_config = Arc::new(client::Config::default());

        // 创建 dummy event channel（隧道专用连接不需要终端事件）
        let (dummy_tx, _dummy_rx) = mpsc::channel(16);
        let handler = SshClientHandler {
            session_id: label.to_string(),
            event_tx: dummy_tx,
        };

        let connect_fut = client::connect(ssh_config, (host.as_str(), port), handler);
        let mut handle = match tokio::time::timeout(
            std::time::Duration::from_secs(CONNECT_TIMEOUT_SECS),
            connect_fut,
        )
        .await
        {
            Ok(Ok(h)) => h,
            Ok(Err(e)) => {
                return Err(XkError::Other(format!(
                    "tunnel SSH connect error: {e}"
                )));
            }
            Err(_) => {
                return Err(XkError::ConnectionTimeout { host, port });
            }
        };

        let auth_method = resolve_auth_from_config(config);
        auth::authenticate(&mut handle, &username, &auth_method).await?;

        info!(label = %label, "tunnel SSH handle authenticated");

        Ok(SshClientRef {
            handle: Arc::new(handle),
        })
    }
}

#[async_trait]
impl TerminalSession for SshSession {
    async fn connect(
        config: &ConnectionConfig,
        event_tx: mpsc::Sender<SessionEvent>,
    ) -> Result<mpsc::Sender<SessionCommand>>
    where
        Self: Sized,
    {
        let (cmd_tx, _) = Self::connect_impl(config, event_tx).await?;
        Ok(cmd_tx)
    }

    fn protocol(&self) -> Protocol {
        Protocol::Ssh
    }
}

/// 从 ConnectionConfig 解析认证方式
///
/// ConnectionConfig 持久化时密码字段仅存 auth_ref（密钥链引用），
/// 实际使用时 SessionManager 会在调用 connect 前将真实密码/密钥路径
/// 写入临时的 AuthMethod 字段。
///
/// 为了不破坏持久化类型，这里约定：
/// - auth_ref 格式 "password:<actual_password>" → Password
/// - auth_ref 格式 "key:<path>[:<passphrase>]" → Key
/// - 其他 → None
pub(crate) fn resolve_auth_from_config(config: &ConnectionConfig) -> AuthMethod {
    let ref_str = &config.auth_ref;

    if let Some(pwd) = ref_str.strip_prefix("password:") {
        AuthMethod::Password {
            password: pwd.to_string(),
        }
    } else if let Some(rest) = ref_str.strip_prefix("key:") {
        let mut parts = rest.splitn(2, ':');
        let path = parts.next().unwrap_or("").to_string();
        let passphrase = parts.next().map(|s| s.to_string());
        AuthMethod::Key {
            private_key_path: path,
            passphrase,
        }
    } else {
        AuthMethod::None
    }
}

/// SSH 命令处理循环（async task）
async fn command_loop(
    mut cmd_rx: mpsc::Receiver<SessionCommand>,
    channel: russh::Channel<client::Msg>,
    handle: Arc<client::Handle<SshClientHandler>>,
    event_tx: mpsc::Sender<SessionEvent>,
    session_id: SessionId,
) {
    while let Some(cmd) = cmd_rx.recv().await {
        match cmd {
            SessionCommand::Write(data) => {
                if let Err(e) = channel.data(&data[..]).await {
                    error!(session_id = %session_id, error = %e, "SSH channel write error");
                    break;
                }
            }
            SessionCommand::Resize { cols, rows } => {
                debug!(session_id = %session_id, cols, rows, "resize SSH pty");
                // russh window_change: want_reply, term_width, term_height, pix_width, pix_height
                if let Err(e) = channel
                    .window_change(cols as u32, rows as u32, 0, 0)
                    .await
                {
                    warn!(session_id = %session_id, error = %e, "SSH window change failed");
                }
            }
            SessionCommand::Exec(cmd_str, resp) => {
                // 对于交互式 SSH 会话，exec 通过打开新 channel 执行
                let result = exec_command(&handle, &cmd_str).await;
                let _ = resp.send(result);
            }
            SessionCommand::Disconnect => {
                info!(session_id = %session_id, "disconnecting SSH session");
                let _ = channel.eof().await;
                let _ = handle
                    .disconnect(russh::Disconnect::ByApplication, "user disconnect", "")
                    .await;
                let _ = event_tx
                    .send(SessionEvent::StateChanged(
                        session_id.clone(),
                        SessionState::Disconnected {
                            reason: Some("user disconnected".into()),
                        },
                    ))
                    .await;
                break;
            }
        }
    }

    // 通知会话关闭
    let _ = event_tx
        .send(SessionEvent::Closed(session_id.clone()))
        .await;
    debug!(session_id = %session_id, "SSH command loop ended");
}

/// 通过独立 channel 执行远程命令（非交互式）
async fn exec_command(
    handle: &client::Handle<SshClientHandler>,
    cmd: &str,
) -> ExecResult {
    let channel = match handle.channel_open_session().await {
        Ok(ch) => ch,
        Err(e) => {
            return ExecResult {
                stdout: String::new(),
                stderr: format!("open exec channel: {e}"),
                exit_code: -1,
            };
        }
    };

    if let Err(e) = channel.exec(true, cmd).await {
        return ExecResult {
            stdout: String::new(),
            stderr: format!("exec: {e}"),
            exit_code: -1,
        };
    }

    // 收集输出
    let mut stdout = Vec::new();
    let mut stderr = Vec::new();
    let exit_code: i32 = -1;

    let mut stream = channel.into_stream();
    use tokio::io::AsyncReadExt;

    let mut buf = [0u8; 4096];
    loop {
        match stream.read(&mut buf).await {
            Ok(0) => break,
            Ok(n) => {
                stdout.extend_from_slice(&buf[..n]);
            }
            Err(e) => {
                stderr.extend_from_slice(format!("read error: {e}").as_bytes());
                break;
            }
        }
    }

    ExecResult {
        stdout: String::from_utf8_lossy(&stdout).to_string(),
        stderr: String::from_utf8_lossy(&stderr).to_string(),
        exit_code,
    }
}

//! SSH 终端会话 Actor 实现（russh）
//!
//! 每个 SshSession 建立一条 SSH 连接，打开 PTY channel，
//! 通过 Actor 模型（mpsc channel）接收 UI 命令，输出通过 event_tx 上报。

use std::path::PathBuf;
use std::sync::Arc;

use async_trait::async_trait;
use russh::client;
use tokio::sync::{mpsc, Mutex};
use tracing::{debug, error, info, warn};

use xk_protocol::{
    AuthMethod, ConnectionConfig, ExecResult, JumpHost, Protocol, Result, SessionCommand,
    SessionEvent, SessionId, SessionState, TerminalSession, XkError,
};

use std::sync::atomic::{AtomicU32, Ordering};

use crate::auth;
use crate::host_key::{
    CloseEventGate, DisconnectKind, HostKeyPendingMap, RemoteForwardMap, SshClientHandler,
    new_remote_forward_map, normalize_disconnect_reason, PTY_CHANNEL_UNSET,
};



/// SSH 客户端句柄包装（供外部按需初始化 SFTP / 端口转发）
pub struct SshClientRef {
    pub handle: Arc<Mutex<client::Handle<SshClientHandler>>>,
    /// 跳板机 SSH handle — 保持存活以维持 direct-tcpip 通道
    _jump_handle: Option<Arc<Mutex<client::Handle<SshClientHandler>>>>,
    /// RemoteForward 映射（与 handler 共享）
    pub remote_forwards: RemoteForwardMap,
}

impl Clone for SshClientRef {
    fn clone(&self) -> Self {
        Self {
            handle: Arc::clone(&self.handle),
            _jump_handle: self._jump_handle.as_ref().map(Arc::clone),
            remote_forwards: Arc::clone(&self.remote_forwards),
        }
    }
}

impl SshClientRef {
    /// 请求远端 TCP 端口转发（RemoteForward -R）
    pub async fn tcpip_forward(&self, addr: &str, port: u32) -> Result<u32> {
        let mut handle = self.handle.lock().await;
        handle
            .tcpip_forward(addr, port)
            .await
            .map_err(|e| XkError::Other(format!("tcpip_forward: {e}")))
    }

    /// 取消远端 TCP 端口转发
    pub async fn cancel_tcpip_forward(&self, addr: &str, port: u32) -> Result<()> {
        let handle = self.handle.lock().await;
        handle
            .cancel_tcpip_forward(addr, port)
            .await
            .map_err(|e| XkError::Other(format!("cancel_tcpip_forward: {e}")))
    }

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
        let handle = self.handle.lock().await;
        let channel = handle
            .channel_open_direct_tcpip(remote_host, remote_port, originator, originator_port)
            .await
            .map_err(|e| XkError::ChannelError {
                reason: format!("direct-tcpip: {e}"),
            })?;
        Ok(channel.into_stream())
    }
}

/// TCP 连接超时（秒）
const CONNECT_TIMEOUT_SECS: u64 = 15;

/// SSH 握手超时（秒）— 包含主机密钥用户确认等待时间
/// 必须 >= host_key.rs 中 request_user_confirmation 的 60s 超时
const HANDSHAKE_TIMEOUT_SECS: u64 = 75;

/// 跳板机链路握手超时（秒）— 跳板机与目标机可能各需一次 60s 的主机密钥确认
const JUMP_HANDSHAKE_TIMEOUT_SECS: u64 = 150;

/// 空闲保活间隔（秒）
const KEEPALIVE_INTERVAL_SECS: u64 = 30;

/// 连续多少次保活无响应后判定连接失活
const KEEPALIVE_MAX_MISSES: usize = 3;


/// SSH 终端会话（工厂类型，实际会话生命周期由 Actor task 管理）
pub struct SshSession;

pub(crate) fn build_ssh_client_config() -> client::Config {
    client::Config {
        keepalive_interval: Some(std::time::Duration::from_secs(KEEPALIVE_INTERVAL_SECS)),
        keepalive_max: KEEPALIVE_MAX_MISSES,
        ..Default::default()
    }
}

fn log_connection_failure(
    session_id: &str,
    host: &str,
    port: u16,
    username: &str,
    kind: DisconnectKind,
    source: &'static str,
    reason: &str,
) {
    warn!(
        session_id = %session_id,
        host = %host,
        port,
        username = %username,
        disconnect_kind = kind.as_str(),
        source,
        user_initiated = false,
        reason = %normalize_disconnect_reason(reason),
        "SSH connection stage failed"
    );
}

fn log_jump_host_failure(
    jump: &JumpHost,
    target_host: &str,
    target_port: u16,
    username: &str,
    kind: DisconnectKind,
    source: &'static str,
    reason: &str,
) {
    warn!(
        jump_host = %jump.host,
        jump_port = jump.port,
        target_host = %target_host,
        target_port,
        username = %username,
        disconnect_kind = kind.as_str(),
        source,
        user_initiated = false,
        reason = %normalize_disconnect_reason(reason),
        "SSH jump-host stage failed"
    );
}


impl SshSession {

    /// 内部连接实现，返回 (cmd_tx, client_ref)
    async fn connect_impl(
        config: &ConnectionConfig,
        event_tx: mpsc::Sender<SessionEvent>,
        known_hosts_path: Option<PathBuf>,
        host_key_pending: Option<HostKeyPendingMap>,
    ) -> Result<(mpsc::Sender<SessionCommand>, SshClientRef)> {
        let session_id: SessionId = config.id.clone();
        let host = config.host.clone();
        let port = config.port;
        let username = config.username.clone();

        info!(
            session_id = %session_id,
            host = %host,
            port,
            username = %username,
            disconnect_kind = DisconnectKind::CommandChannelClosed.as_str(),
            source = "ssh_connect_start",
            user_initiated = false,
            reason = "connection_start",
            "starting SSH connection"
        );


        // ── 1. 通知 Connecting 状态 ──
        let _ = event_tx
            .send(SessionEvent::StateChanged(
                session_id.clone(),
                SessionState::Connecting,
            ))
            .await;

        // ── 2. 建立 TCP + SSH 握手（支持跳板机）──
        let ssh_config = Arc::new(build_ssh_client_config());


        let remote_fwd_map = new_remote_forward_map();
        let pty_channel_id = Arc::new(AtomicU32::new(PTY_CHANNEL_UNSET));
        let close_event_gate = Arc::new(CloseEventGate::default());
        let handler = SshClientHandler {

            session_id: session_id.clone(),
            event_tx: event_tx.clone(),
            host: host.clone(),
            port,
            known_hosts_path: known_hosts_path.clone(),
            host_key_pending: host_key_pending.clone(),
            remote_forwards: remote_fwd_map.clone(),
            pty_channel_id: Arc::clone(&pty_channel_id),
            close_event_gate: Arc::clone(&close_event_gate),
            forward_terminal_data: true,
        };


        let (mut handle, jump_handle) = if let Some(ref jump) = config.jump_host {
            // 通过跳板机连接：可能需要主机密钥用户确认时使用更长的超时
            let jump_timeout_secs = if host_key_pending.is_some() {
                JUMP_HANDSHAKE_TIMEOUT_SECS
            } else {
                CONNECT_TIMEOUT_SECS * 2
            };
            match tokio::time::timeout(
                std::time::Duration::from_secs(jump_timeout_secs),
                connect_via_jump_host(
                    jump,
                    &host,
                    port,
                    ssh_config,
                    handler,
                    event_tx.clone(),
                    known_hosts_path.clone(),
                    host_key_pending.clone(),
                ),
            )
            .await
            {
                Ok(Ok((h, jh))) => (h, Some(jh)),
                Ok(Err(e)) => {
                    log_connection_failure(
                        &session_id,
                        &host,
                        port,
                        &username,
                        DisconnectKind::JumpHostConnectFailed,
                        "ssh_connect_via_jump_host",
                        &e.to_string(),
                    );
                    let _ = event_tx
                        .send(SessionEvent::StateChanged(
                            session_id.clone(),
                            SessionState::Error(e.to_string()),
                        ))
                        .await;
                    return Err(e);
                }
                Err(_) => {
                    let err = XkError::ConnectionTimeout {
                        host: host.clone(),
                        port,
                    };
                    log_connection_failure(
                        &session_id,
                        &host,
                        port,
                        &username,
                        DisconnectKind::ConnectTimedOut,
                        "ssh_connect_via_jump_host_timeout",
                        &err.to_string(),
                    );
                    let _ = event_tx
                        .send(SessionEvent::StateChanged(
                            session_id.clone(),
                            SessionState::Error(err.to_string()),
                        ))
                        .await;
                    return Err(err);
                }

            }
        } else {
            // 直连：可能需要主机密钥用户确认时使用更长的超时
            let timeout_secs = if host_key_pending.is_some() {
                HANDSHAKE_TIMEOUT_SECS
            } else {
                CONNECT_TIMEOUT_SECS
            };
            let connect_fut = client::connect(ssh_config, (host.as_str(), port), handler);
            let h = match tokio::time::timeout(
                std::time::Duration::from_secs(timeout_secs),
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
                    log_connection_failure(
                        &session_id,
                        &host,
                        port,
                        &username,
                        DisconnectKind::ConnectFailed,
                        "ssh_connect_direct",
                        &err.to_string(),
                    );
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
                    log_connection_failure(
                        &session_id,
                        &host,
                        port,
                        &username,
                        DisconnectKind::ConnectTimedOut,
                        "ssh_connect_direct_timeout",
                        &err.to_string(),
                    );
                    let _ = event_tx
                        .send(SessionEvent::StateChanged(
                            session_id.clone(),
                            SessionState::Error(err.to_string()),
                        ))
                        .await;
                    return Err(err);
                }

            };
            (h, None)
        };

        info!(
            session_id = %session_id,
            host = %host,
            port,
            username = %username,
            disconnect_kind = DisconnectKind::HostKeyAccepted.as_str(),
            source = "ssh_connect_transport_ready",
            user_initiated = false,
            reason = "ssh transport established",
            "SSH transport established"
        );
        // ── 3. 认证 ──

        let auth_method = resolve_auth_from_config(config);

        if let Err(e) = auth::authenticate(&mut handle, &username, &auth_method).await {
            log_connection_failure(
                &session_id,
                &host,
                port,
                &username,
                DisconnectKind::AuthFailed,
                "ssh_authenticate",
                &e.to_string(),
            );
            let _ = event_tx
                .send(SessionEvent::StateChanged(
                    session_id.clone(),
                    SessionState::Error(e.to_string()),
                ))
                .await;
            return Err(e);
        }


        info!(
            session_id = %session_id,
            host = %host,
            port,
            username = %username,
            disconnect_kind = DisconnectKind::HostKeyAccepted.as_str(),
            source = "ssh_authenticate_success",
            user_initiated = false,
            reason = match auth_method {
                AuthMethod::Password { .. } => "password authentication succeeded",
                AuthMethod::Key { .. } => "key authentication succeeded",
                AuthMethod::None => "authentication succeeded without explicit auth method",
            },
            "SSH authenticated successfully"
        );



        // ── 3.5 包装 client handle 供外部 SFTP 初始化使用 ──
        let client_handle = Arc::new(Mutex::new(handle));
        let client_ref = SshClientRef {
            handle: Arc::clone(&client_handle),
            _jump_handle: jump_handle.map(|jh| Arc::new(Mutex::new(jh))),
            remote_forwards: remote_fwd_map,
        };

        // ── 4. 打开 channel + 请求 PTY + Shell ──
        let channel = client_handle.lock().await
            .channel_open_session()
            .await
            .map_err(|e| {
                let err = XkError::ChannelError {
                    reason: format!("open session channel: {e}"),
                };
                log_connection_failure(
                    &session_id,
                    &host,
                    port,
                    &username,
                    DisconnectKind::ChannelOpenFailed,
                    "ssh_channel_open_session",
                    &err.to_string(),
                );
                err
            })?;
        info!(
            session_id = %session_id,
            host = %host,
            port,
            username = %username,
            disconnect_kind = DisconnectKind::ChannelOpenFailed.as_str(),
            source = "ssh_channel_open_session_success",
            user_initiated = false,
            reason = "session channel opened",
            "SSH session channel opened"
        );

        // 记录 PTY channel ID，使 handler 的 data 回调只转发该 channel 的数据

        pty_channel_id.store(u32::from(channel.id()), Ordering::Relaxed);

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
            .map_err(|e| {
                let err = XkError::ChannelError {
                    reason: format!("request pty: {e}"),
                };
                log_connection_failure(
                    &session_id,
                    &host,
                    port,
                    &username,
                    DisconnectKind::PtyRequestFailed,
                    "ssh_request_pty",
                    &err.to_string(),
                );
                err
            })?;
        info!(
            session_id = %session_id,
            host = %host,
            port,
            username = %username,
            disconnect_kind = DisconnectKind::PtyRequestFailed.as_str(),
            source = "ssh_request_pty_success",
            user_initiated = false,
            reason = "pty request succeeded",
            "SSH PTY requested successfully"
        );


        // ── 4.5 Agent 转发（可选）──

        if config.forward_agent {
            if let Err(e) = channel.agent_forward(false).await {
                warn!(session_id = %session_id, error = %e, "agent forwarding request failed (non-fatal)");
            } else {
                debug!(session_id = %session_id, "SSH agent forwarding enabled");
            }
        }

        channel
            .request_shell(false)
            .await
            .map_err(|e| {
                let err = XkError::ChannelError {
                    reason: format!("request shell: {e}"),
                };
                log_connection_failure(
                    &session_id,
                    &host,
                    port,
                    &username,
                    DisconnectKind::ShellRequestFailed,
                    "ssh_request_shell",
                    &err.to_string(),
                );
                err
            })?;
        info!(
            session_id = %session_id,
            host = %host,
            port,
            username = %username,
            disconnect_kind = DisconnectKind::ShellRequestFailed.as_str(),
            source = "ssh_request_shell_success",
            user_initiated = false,
            reason = "shell request succeeded",
            "SSH shell requested successfully"
        );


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
            command_loop(
                cmd_rx,
                channel,
                client_handle,
                actor_event_tx,
                actor_sid,
                close_event_gate,
            )
            .await;
        });


        Ok((cmd_tx, client_ref))
    }

    /// 建立 SSH 连接并返回命令通道 + 客户端句柄引用（供 SFTP 初始化）
    pub async fn connect_with_ref(
        config: &ConnectionConfig,
        event_tx: mpsc::Sender<SessionEvent>,
        known_hosts_path: Option<PathBuf>,
        host_key_pending: Option<HostKeyPendingMap>,
    ) -> Result<(mpsc::Sender<SessionCommand>, SshClientRef)> {
        Self::connect_impl(config, event_tx, known_hosts_path, host_key_pending).await
    }

    /// 仅建立已认证的 SSH 连接，不打开 PTY/Shell（用于端口转发隧道）
    ///
    /// 返回 `SshClientRef` 供隧道调用 `open_direct_tcpip` 等方法。
    ///
    /// `event_tx` 传 `Some` 时用真实事件通道，未知/变更的主机密钥确认请求才能到达前端；
    /// 传 `None` 时退回内部 dummy 通道（事件被丢弃，主机密钥确认将等待超时后判定拒绝）。
    pub async fn connect_handle_only(
        config: &ConnectionConfig,
        label: &str,
        event_tx: Option<mpsc::Sender<SessionEvent>>,
        known_hosts_path: Option<PathBuf>,
        host_key_pending: Option<HostKeyPendingMap>,
    ) -> Result<SshClientRef> {
        let host = config.host.clone();
        let port = config.port;
        let username = config.username.clone();

        info!(label = %label, host = %host, port, "starting handle-only SSH connection for tunnel");

        let ssh_config = Arc::new(build_ssh_client_config());


        // 未提供事件通道时创建 dummy（隧道连接本身不需要终端事件）。
        // 接收端要在整个连接过程中保持存活，否则 handler 的 send 会直接失败。
        let (event_tx, _dummy_rx) = match event_tx {
            Some(tx) => (tx, None),
            None => {
                let (tx, rx) = mpsc::channel(16);
                (tx, Some(rx))
            }
        };

        let remote_fwd_map = new_remote_forward_map();
        let handler = SshClientHandler {
            session_id: label.to_string(),
            event_tx: event_tx.clone(),
            host: host.clone(),
            port,
            known_hosts_path: known_hosts_path.clone(),
            host_key_pending: host_key_pending.clone(),
            remote_forwards: remote_fwd_map.clone(),
            pty_channel_id: Arc::new(AtomicU32::new(PTY_CHANNEL_UNSET)),
            close_event_gate: Arc::new(CloseEventGate::default()),
            forward_terminal_data: false,
        };


        let (mut handle, jump_handle) = if let Some(ref jump) = config.jump_host {
            let jump_timeout_secs = if host_key_pending.is_some() {
                JUMP_HANDSHAKE_TIMEOUT_SECS
            } else {
                CONNECT_TIMEOUT_SECS * 2
            };
            match tokio::time::timeout(
                std::time::Duration::from_secs(jump_timeout_secs),
                connect_via_jump_host(
                    jump,
                    &host,
                    port,
                    ssh_config,
                    handler,
                    event_tx,
                    known_hosts_path.clone(),
                    host_key_pending.clone(),
                ),
            )
            .await
            {
                Ok(Ok((h, jh))) => (h, Some(jh)),
                Ok(Err(e)) => {
                    log_connection_failure(
                        label,
                        &host,
                        port,
                        &username,
                        DisconnectKind::JumpHostConnectFailed,
                        "ssh_tunnel_connect_via_jump_host",
                        &e.to_string(),
                    );
                    return Err(e);
                }
                Err(_) => {
                    let err = XkError::ConnectionTimeout {
                        host: host.clone(),
                        port,
                    };
                    log_connection_failure(
                        label,
                        &host,
                        port,
                        &username,
                        DisconnectKind::ConnectTimedOut,
                        "ssh_tunnel_connect_via_jump_host_timeout",
                        &err.to_string(),
                    );
                    return Err(err);
                }

            }

        } else {
            let timeout_secs = if host_key_pending.is_some() {
                HANDSHAKE_TIMEOUT_SECS
            } else {
                CONNECT_TIMEOUT_SECS
            };
            let connect_fut = client::connect(ssh_config, (host.as_str(), port), handler);
            let h = match tokio::time::timeout(
                std::time::Duration::from_secs(timeout_secs),
                connect_fut,
            )
            .await
            {
                Ok(Ok(h)) => h,
                Ok(Err(e)) => {
                    let err = XkError::Other(format!(
                        "tunnel SSH connect error: {e}"
                    ));
                    log_connection_failure(
                        label,
                        &host,
                        port,
                        &username,
                        DisconnectKind::ConnectFailed,
                        "ssh_tunnel_connect_direct",
                        &err.to_string(),
                    );
                    return Err(err);
                }
                Err(_) => {
                    let err = XkError::ConnectionTimeout {
                        host: host.clone(),
                        port,
                    };
                    log_connection_failure(
                        label,
                        &host,
                        port,
                        &username,
                        DisconnectKind::ConnectTimedOut,
                        "ssh_tunnel_connect_direct_timeout",
                        &err.to_string(),
                    );
                    return Err(err);
                }
            };

            (h, None)
        };

        let auth_method = resolve_auth_from_config(config);
        if let Err(e) = auth::authenticate(&mut handle, &username, &auth_method).await {
            log_connection_failure(
                label,
                &host,
                port,
                &username,
                DisconnectKind::AuthFailed,
                "ssh_tunnel_authenticate",
                &e.to_string(),
            );
            return Err(e);
        }


        info!(label = %label, "tunnel SSH handle authenticated");

        Ok(SshClientRef {
            handle: Arc::new(Mutex::new(handle)),
            _jump_handle: jump_handle.map(|jh| Arc::new(Mutex::new(jh))),
            remote_forwards: remote_fwd_map,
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
        let (cmd_tx, _) = Self::connect_impl(config, event_tx, None, None).await?;
        Ok(cmd_tx)
    }

    fn protocol(&self) -> Protocol {
        Protocol::Ssh
    }
}

/// 通过跳板机建立 SSH 连接
///
/// 流程：连接跳板机 → 认证 → channel_open_direct_tcpip(目标) → 在 channel 上建立目标 SSH
/// 返回 (目标 handle, 跳板机 handle)
async fn connect_via_jump_host(
    jump: &JumpHost,
    target_host: &str,
    target_port: u16,
    target_config: Arc<client::Config>,
    target_handler: SshClientHandler,
    event_tx: mpsc::Sender<SessionEvent>,
    known_hosts_path: Option<PathBuf>,
    host_key_pending: Option<HostKeyPendingMap>,
) -> Result<(
    client::Handle<SshClientHandler>,
    client::Handle<SshClientHandler>,
)> {
    info!(
        jump_host = %jump.host,
        jump_port = jump.port,
        target = format!("{target_host}:{target_port}"),
        "connecting via jump host"
    );

    // ── 1. 连接跳板机 ──
    let jump_config = Arc::new(client::Config::default());
    let jump_handler = SshClientHandler {
        // 跳板机用独立的 session_id 做密钥确认，前端按事件里的 session_id 回应即可
        session_id: format!("jump-{}", jump.host),
        event_tx,
        host: jump.host.clone(),
        port: jump.port,
        known_hosts_path,
        host_key_pending,
        remote_forwards: new_remote_forward_map(),
        pty_channel_id: Arc::new(AtomicU32::new(PTY_CHANNEL_UNSET)),
        close_event_gate: Arc::new(CloseEventGate::default()),
        // 跳板机通道里跑的是目标机的 SSH 流量，不是终端输出
        forward_terminal_data: false,
    };


    let mut jump_handle = client::connect(
        jump_config,
        (jump.host.as_str(), jump.port),
        jump_handler,
    )
    .await
    .map_err(|e| {
        let err = XkError::Other(format!("jump host SSH connect error: {e}"));
        log_jump_host_failure(
            jump,
            target_host,
            target_port,
            &jump.username,
            DisconnectKind::JumpHostConnectFailed,
            "ssh_jump_host_connect",
            &err.to_string(),
        );
        err
    })?;

    // ── 2. 认证跳板机 ──
    auth::authenticate(&mut jump_handle, &jump.username, &jump.auth)
        .await
        .map_err(|e| {
            log_jump_host_failure(
                jump,
                target_host,
                target_port,
                &jump.username,
                DisconnectKind::JumpHostAuthFailed,
                "ssh_jump_host_authenticate",
                &e.to_string(),
            );
            e
        })?;
    info!(jump_host = %jump.host, "jump host authenticated");

    // ── 3. 打开 direct-tcpip 到目标 ──
    let channel = jump_handle
        .channel_open_direct_tcpip(target_host, target_port as u32, "127.0.0.1", 0)
        .await
        .map_err(|e| {
            let err = XkError::ChannelError {
                reason: format!("jump host direct-tcpip to {target_host}:{target_port}: {e}"),
            };
            log_jump_host_failure(
                jump,
                target_host,
                target_port,
                &jump.username,
                DisconnectKind::JumpHostChannelOpenFailed,
                "ssh_jump_host_channel_open_direct_tcpip",
                &err.to_string(),
            );
            err
        })?;

    let stream = channel.into_stream();

    // ── 4. 在 channel stream 上建立目标 SSH ──
    let target_handle = client::connect_stream(target_config, stream, target_handler)
        .await
        .map_err(|e| {
            let err = XkError::Other(format!("target SSH over jump host: {e}"));
            log_jump_host_failure(
                jump,
                target_host,
                target_port,
                &jump.username,
                DisconnectKind::ConnectFailed,
                "ssh_jump_host_target_connect_stream",
                &err.to_string(),
            );
            err
        })?;


    info!(target = format!("{target_host}:{target_port}"), "target SSH established via jump host");
    Ok((target_handle, jump_handle))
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
    handle: Arc<Mutex<client::Handle<SshClientHandler>>>,
    event_tx: mpsc::Sender<SessionEvent>,
    session_id: SessionId,
    close_event_gate: Arc<CloseEventGate>,
) {
    while let Some(cmd) = cmd_rx.recv().await {
        match cmd {
            SessionCommand::Write(data) => {
                if let Err(e) = channel.data(&data[..]).await {
                    let reason = normalize_disconnect_reason(&e.to_string());
                    error!(
                        session_id = %session_id,
                        disconnect_kind = DisconnectKind::ChannelWriteFailed.as_str(),
                        source = "ssh_command_write",
                        user_initiated = false,
                        reason = %reason,
                        "SSH disconnected"
                    );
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
                let result = exec_command(&*handle.lock().await, &cmd_str).await;
                let _ = resp.send(result);
            }
            SessionCommand::Disconnect => {
                info!(
                    session_id = %session_id,
                    disconnect_kind = DisconnectKind::UserRequested.as_str(),
                    source = "ssh_command_disconnect",
                    user_initiated = true,
                    reason = "user disconnect",
                    "SSH disconnect requested"
                );
                close_event_gate.mark_user_disconnect_requested();
                let _ = event_tx
                    .send(SessionEvent::StateChanged(
                        session_id.clone(),
                        SessionState::Disconnecting,
                    ))
                    .await;
                let _ = channel.eof().await;
                let _ = handle
                    .lock()
                    .await
                    .disconnect(russh::Disconnect::ByApplication, "user disconnect", "")
                    .await;
                break;
            }

        }
    }

    if !close_event_gate.is_user_disconnect_requested() && close_event_gate.take_closed_event_slot() {
        info!(
            session_id = %session_id,
            disconnect_kind = DisconnectKind::CommandChannelClosed.as_str(),
            source = "ssh_command_loop_end",
            user_initiated = false,
            reason = "command loop ended",
            "SSH disconnected"
        );
        let _ = event_tx
            .send(SessionEvent::Closed(session_id.clone()))
            .await;
    }
    debug!(
        session_id = %session_id,
        user_disconnect = close_event_gate.is_user_disconnect_requested(),
        "SSH command loop ended"
    );

}



/// exec 单个流（stdout / stderr）的最大累积字节数
///
/// 防止 `cat 大文件` 之类的命令把整个文件读进内存。
pub(crate) const EXEC_OUTPUT_LIMIT: usize = 1024 * 1024;

/// 输出被截断时追加的提示
pub(crate) const EXEC_TRUNCATED_NOTICE: &str = "\n[输出已截断]";

/// 向缓冲区追加数据，累积到 `EXEC_OUTPUT_LIMIT` 后停止累积并置位 `truncated`
pub(crate) fn append_capped(buf: &mut Vec<u8>, data: &[u8], truncated: &mut bool) {
    if *truncated {
        return;
    }
    let remaining = EXEC_OUTPUT_LIMIT.saturating_sub(buf.len());
    if data.len() > remaining {
        buf.extend_from_slice(&data[..remaining]);
        *truncated = true;
    } else {
        buf.extend_from_slice(data);
    }
}

/// 通过独立 channel 执行远程命令（非交互式）
async fn exec_command(
    handle: &client::Handle<SshClientHandler>,
    cmd: &str,
) -> ExecResult {
    let started = std::time::Instant::now();

    let mut channel = match handle.channel_open_session().await {
        Ok(ch) => ch,
        Err(e) => {
            return ExecResult {
                stdout: String::new(),
                stderr: format!("open exec channel: {e}"),
                exit_code: -1,
                duration_ms: started.elapsed().as_millis() as u64,
            };
        }
    };

    if let Err(e) = channel.exec(true, cmd).await {
        return ExecResult {
            stdout: String::new(),
            stderr: format!("exec: {e}"),
            exit_code: -1,
            duration_ms: started.elapsed().as_millis() as u64,
        };
    }

    // 通过 ChannelMsg 收集 stdout / stderr / exit_status
    // 达到上限后只停止累积、继续排空 channel，否则拿不到 ExitStatus 也无法正常收尾
    let mut stdout = Vec::new();
    let mut stderr = Vec::new();
    let mut stdout_truncated = false;
    let mut stderr_truncated = false;
    let mut exit_code: i32 = -1;

    loop {
        let Some(msg) = channel.wait().await else {
            break;
        };
        match msg {
            russh::ChannelMsg::Data { ref data } => {
                append_capped(&mut stdout, data, &mut stdout_truncated);
            }
            russh::ChannelMsg::ExtendedData { ref data, ext } => {
                // ext == 1 是 SSH 协议定义的 stderr
                if ext == 1 {
                    append_capped(&mut stderr, data, &mut stderr_truncated);
                }
            }
            russh::ChannelMsg::ExitStatus { exit_status } => {
                exit_code = exit_status as i32;
            }
            _ => {}
        }
    }

    if stdout_truncated || stderr_truncated {
        warn!(
            command = %cmd,
            limit_bytes = EXEC_OUTPUT_LIMIT,
            stdout_truncated,
            stderr_truncated,
            "exec output reached size limit, remaining output discarded"
        );
    }

    let mut stdout_text = String::from_utf8_lossy(&stdout).to_string();
    if stdout_truncated {
        stdout_text.push_str(EXEC_TRUNCATED_NOTICE);
    }
    let mut stderr_text = String::from_utf8_lossy(&stderr).to_string();
    if stderr_truncated {
        stderr_text.push_str(EXEC_TRUNCATED_NOTICE);
    }

    ExecResult {
        stdout: stdout_text,
        stderr: stderr_text,
        exit_code,
        duration_ms: started.elapsed().as_millis() as u64,
    }
}

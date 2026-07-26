//! SSH 主机密钥验证
//!
//! V1.1：集成 known_hosts 校验，替代 M2 的 accept-all 策略。
//! - 首次连接：通过 event_tx 请求前端确认
//! - 密钥匹配：静默通过
//! - 密钥变更：通过 event_tx 发出警告，等待前端确认

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};


use async_trait::async_trait;
use russh::client;
use russh::keys::ssh_key::PublicKey;
use russh::client::DisconnectReason;
use russh::ChannelId;


use tokio::sync::{mpsc, oneshot, Mutex};
use tracing::{debug, info, warn};

use xk_protocol::{SessionEvent, SessionId, SessionState};
use xk_storage::{lookup_host_key, add_host_key, HostKeyLookup};

/// PTY channel ID 尚未设置时的哨兵值
pub const PTY_CHANNEL_UNSET: u32 = u32::MAX;

/// 等待前端主机密钥确认响应的共享 Map
pub type HostKeyPendingMap = Arc<Mutex<HashMap<String, oneshot::Sender<bool>>>>;

/// 创建新的 pending map
pub fn new_host_key_pending_map() -> HostKeyPendingMap {
    Arc::new(Mutex::new(HashMap::new()))
}

/// RemoteForward 映射：远端端口 → (本地主机, 本地端口)
pub type RemoteForwardMap = Arc<Mutex<HashMap<u32, (String, u16)>>>;

/// 创建空的 RemoteForward 映射
pub fn new_remote_forward_map() -> RemoteForwardMap {
    Arc::new(Mutex::new(HashMap::new()))
}

/// 结构化 SSH 断线分类，便于日志检索与归因。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DisconnectKind {
    UserRequested,
    RemoteDisconnected,
    ChannelWriteFailed,
    CommandChannelClosed,
    ConnectFailed,
    ConnectTimedOut,
    AuthFailed,
    AuthPasswordRejected,
    AuthPasswordError,
    AuthKeyRejected,
    AuthKeyError,
    AuthKeyFileMissing,
    AuthKeyLoadFailed,
    AuthKeyDecryptFailed,
    HostKeyLookupFailed,
    HostKeyUnknown,
    HostKeyMismatch,
    HostKeyRejected,
    HostKeyAccepted,
    HostKeySaveFailed,
    HostKeyAutoAccepted,
    HostKeyConfirmTimedOut,
    HostKeyConfirmChannelDropped,
    JumpHostConnectFailed,
    JumpHostAuthFailed,
    JumpHostChannelOpenFailed,
    ChannelOpenFailed,
    PtyRequestFailed,
    ShellRequestFailed,
}


impl DisconnectKind {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::UserRequested => "user_requested",
            Self::RemoteDisconnected => "remote_disconnected",
            Self::ChannelWriteFailed => "channel_write_failed",
            Self::CommandChannelClosed => "command_channel_closed",
            Self::ConnectFailed => "connect_failed",
            Self::ConnectTimedOut => "connect_timed_out",
            Self::AuthFailed => "auth_failed",
            Self::AuthPasswordRejected => "auth_password_rejected",
            Self::AuthPasswordError => "auth_password_error",
            Self::AuthKeyRejected => "auth_key_rejected",
            Self::AuthKeyError => "auth_key_error",
            Self::AuthKeyFileMissing => "auth_key_file_missing",
            Self::AuthKeyLoadFailed => "auth_key_load_failed",
            Self::AuthKeyDecryptFailed => "auth_key_decrypt_failed",
            Self::HostKeyLookupFailed => "host_key_lookup_failed",
            Self::HostKeyUnknown => "host_key_unknown",
            Self::HostKeyMismatch => "host_key_mismatch",
            Self::HostKeyRejected => "host_key_rejected",
            Self::HostKeyAccepted => "host_key_accepted",
            Self::HostKeySaveFailed => "host_key_save_failed",
            Self::HostKeyAutoAccepted => "host_key_auto_accepted",
            Self::HostKeyConfirmTimedOut => "host_key_confirm_timed_out",
            Self::HostKeyConfirmChannelDropped => "host_key_confirm_channel_dropped",
            Self::JumpHostConnectFailed => "jump_host_connect_failed",
            Self::JumpHostAuthFailed => "jump_host_auth_failed",
            Self::JumpHostChannelOpenFailed => "jump_host_channel_open_failed",
            Self::ChannelOpenFailed => "channel_open_failed",
            Self::PtyRequestFailed => "pty_request_failed",
            Self::ShellRequestFailed => "shell_request_failed",
        }

    }
}

fn log_host_key_event(
    session_id: &str,
    host: &str,
    port: u16,
    kind: DisconnectKind,
    source: &'static str,
    reason: &str,
) {
    let level_is_warn = matches!(
        kind,
        DisconnectKind::HostKeyLookupFailed
            | DisconnectKind::HostKeyUnknown
            | DisconnectKind::HostKeyMismatch
            | DisconnectKind::HostKeyRejected
            | DisconnectKind::HostKeySaveFailed
            | DisconnectKind::HostKeyConfirmTimedOut
            | DisconnectKind::HostKeyConfirmChannelDropped
    );

    if level_is_warn {
        warn!(
            session_id = %session_id,
            host = %host,
            port,
            disconnect_kind = kind.as_str(),
            source,
            user_initiated = false,
            reason = %normalize_disconnect_reason(reason),
            "SSH host key event"
        );
    } else {
        info!(
            session_id = %session_id,
            host = %host,
            port,
            disconnect_kind = kind.as_str(),
            source,
            user_initiated = false,
            reason = %normalize_disconnect_reason(reason),
            "SSH host key event"
        );
    }
}



pub fn normalize_disconnect_reason(reason: &str) -> String {
    let normalized = reason
        .lines()
        .map(|line| line.split_whitespace().collect::<Vec<_>>().join(" "))
        .filter(|line| !line.is_empty())
        .collect::<Vec<_>>()
        .join(" | ");

    if normalized.is_empty() {
        "unknown".to_string()
    } else {
        normalized
    }
}

pub fn log_host_key_failure(
    session_id: &str,
    host: &str,
    port: u16,
    kind: DisconnectKind,
    source: &'static str,
    reason: &str,
) {
    warn!(
        session_id = %session_id,
        host = %host,
        port,
        disconnect_kind = kind.as_str(),
        source,
        user_initiated = false,
        reason = %normalize_disconnect_reason(reason),
        "SSH host key verification failed"
    );
}



/// 关闭事件门控：避免同一 SSH 会话重复发送 Closed，
/// 同时区分用户主动断开与远端异常断开。
#[derive(Debug, Default)]
pub struct CloseEventGate {
    closed_emitted: AtomicBool,
    user_disconnect_requested: AtomicBool,
}


impl CloseEventGate {
    pub fn take_closed_event_slot(&self) -> bool {
        !self.closed_emitted.swap(true, Ordering::AcqRel)
    }

    pub fn mark_user_disconnect_requested(&self) {
        self.user_disconnect_requested.store(true, Ordering::Release);
    }

    pub fn is_user_disconnect_requested(&self) -> bool {
        self.user_disconnect_requested.load(Ordering::Acquire)
    }
}

/// russh client handler — 处理主机密钥验证和通道数据回调
pub struct SshClientHandler {

    pub session_id: SessionId,
    pub event_tx: mpsc::Sender<SessionEvent>,
    /// 目标主机（用于 known_hosts 查询）
    pub host: String,
    /// 目标端口
    pub port: u16,
    /// known_hosts 文件路径
    pub known_hosts_path: Option<PathBuf>,
    /// 前端确认等待 map（与 Tauri State 共享）
    pub host_key_pending: Option<HostKeyPendingMap>,
    /// RemoteForward 映射（与 TunnelManager 共享）
    pub remote_forwards: RemoteForwardMap,
    /// PTY/Shell channel ID（用于过滤非终端数据，如 SFTP）
    pub pty_channel_id: Arc<AtomicU32>,
    /// 关闭事件门控（避免重复 Closed / 区分主动断开）
    pub close_event_gate: Arc<CloseEventGate>,
    /// 是否把通道数据当终端输出上报。
    /// 跳板机 / 隧道连接没有终端，其通道承载的是被转发的流量，必须置 false，
    /// 否则会被 pty_channel_id 的 UNSET（全部转发）语义当成终端输出发给前端。
    pub forward_terminal_data: bool,
}


#[async_trait]
impl client::Handler for SshClientHandler {
    type Error = russh::Error;

    /// 主机密钥验证回调（V1.1: known_hosts 校验）
    async fn check_server_key(
        &mut self,
        server_public_key: &PublicKey,
    ) -> Result<bool, Self::Error> {
        // 计算指纹
        let fingerprint = format!("{}", server_public_key.fingerprint(Default::default()));
        let key_type = server_public_key.algorithm().to_string();

        debug!(
            session_id = %self.session_id,
            host = %self.host,
            port = self.port,
            fingerprint = %fingerprint,
            key_type = %key_type,
            "checking host key"
        );

        // 如果没有 known_hosts 路径（如 jump host 的 dummy handler），accept-all
        let kh_path = match &self.known_hosts_path {
            Some(p) => p.clone(),
            None => {
                debug!(session_id = %self.session_id, "no known_hosts path, accepting key");
                return Ok(true);
            }
        };

        // 查询 known_hosts
        let lookup = match lookup_host_key(&kh_path, &self.host, self.port, &fingerprint) {
            Ok(lookup) => lookup,
            Err(error) => {
                log_host_key_event(
                    &self.session_id,
                    &self.host,
                    self.port,
                    DisconnectKind::HostKeyLookupFailed,
                    "ssh_host_key_lookup_failed",
                    &format!("known_hosts lookup failed: {error}"),
                );
                HostKeyLookup::Unknown
            }
        };

        match lookup {
            HostKeyLookup::Matched => {
                log_host_key_event(
                    &self.session_id,
                    &self.host,
                    self.port,
                    DisconnectKind::HostKeyAccepted,
                    "ssh_host_key_lookup_matched",
                    &format!("host key matched known_hosts: {key_type} {fingerprint}"),
                );
                debug!(session_id = %self.session_id, "host key matched known_hosts");
                Ok(true)
            }
            HostKeyLookup::Unknown => {
                log_host_key_event(
                    &self.session_id,
                    &self.host,
                    self.port,
                    DisconnectKind::HostKeyUnknown,
                    "ssh_host_key_lookup_unknown",
                    &format!("unknown host key: {key_type} {fingerprint}"),
                );
                info!(session_id = %self.session_id, "unknown host key, requesting user confirmation");
                let accepted = self.request_user_confirmation(
                    &key_type, &fingerprint, true, None,
                ).await;
                if accepted {
                    if let Err(error) = add_host_key(&kh_path, &self.host, self.port, &key_type, &fingerprint) {
                        log_host_key_event(
                            &self.session_id,
                            &self.host,
                            self.port,
                            DisconnectKind::HostKeySaveFailed,
                            "ssh_host_key_save_unknown_failed",
                            &format!("accepted unknown host key but failed to save: {error}"),
                        );
                    } else {
                        log_host_key_event(
                            &self.session_id,
                            &self.host,
                            self.port,
                            DisconnectKind::HostKeyAccepted,
                            "ssh_host_key_save_unknown_success",
                            &format!("accepted unknown host key and saved: {key_type} {fingerprint}"),
                        );
                        info!(session_id = %self.session_id, "host key accepted and saved");
                    }
                } else {
                    log_host_key_event(
                        &self.session_id,
                        &self.host,
                        self.port,
                        DisconnectKind::HostKeyRejected,
                        "ssh_host_key_user_rejected_unknown",
                        &format!("user rejected unknown host key: {key_type} {fingerprint}"),
                    );
                }
                Ok(accepted)
            }
            HostKeyLookup::Mismatch { expected_fingerprint, expected_key_type: _ } => {
                log_host_key_event(
                    &self.session_id,
                    &self.host,
                    self.port,
                    DisconnectKind::HostKeyMismatch,
                    "ssh_host_key_lookup_mismatch",
                    &format!("expected {expected_fingerprint}, actual {fingerprint}"),
                );
                warn!(
                    session_id = %self.session_id,
                    host = %self.host,
                    expected = %expected_fingerprint,
                    actual = %fingerprint,
                    "HOST KEY MISMATCH — possible MITM attack"
                );
                let accepted = self.request_user_confirmation(
                    &key_type, &fingerprint, false, Some(expected_fingerprint.clone()),
                ).await;
                if accepted {
                    if let Err(error) = add_host_key(&kh_path, &self.host, self.port, &key_type, &fingerprint) {
                        log_host_key_event(
                            &self.session_id,
                            &self.host,
                            self.port,
                            DisconnectKind::HostKeySaveFailed,
                            "ssh_host_key_save_mismatch_failed",
                            &format!("accepted mismatched host key but failed to update: {error}"),
                        );
                    } else {
                        log_host_key_event(
                            &self.session_id,
                            &self.host,
                            self.port,
                            DisconnectKind::HostKeyAccepted,
                            "ssh_host_key_save_mismatch_success",
                            &format!("accepted mismatched host key and updated known_hosts: expected {expected_fingerprint}, actual {fingerprint}"),
                        );
                        warn!(session_id = %self.session_id, "mismatched host key accepted by user and updated");
                    }
                } else {
                    log_host_key_event(
                        &self.session_id,
                        &self.host,
                        self.port,
                        DisconnectKind::HostKeyRejected,
                        "ssh_host_key_user_rejected_mismatch",
                        &format!("user rejected mismatched host key: expected {expected_fingerprint}, actual {fingerprint}"),
                    );
                }
                Ok(accepted)
            }

        }

    }

    /// 通道收到数据（仅转发 PTY channel 的数据，忽略 SFTP / exec 等其他 channel）
    async fn data(
        &mut self,
        channel: ChannelId,
        data: &[u8],
        _session: &mut client::Session,
    ) -> Result<(), Self::Error> {
        if !self.forward_terminal_data {
            return Ok(());
        }
        let pty_id = self.pty_channel_id.load(Ordering::Relaxed);
        if pty_id == PTY_CHANNEL_UNSET || u32::from(channel) == pty_id {
            let _ = self
                .event_tx
                .send(SessionEvent::Data(
                    self.session_id.clone(),
                    data.to_vec(),
                ))
                .await;
        }
        Ok(())
    }

    /// 通道收到扩展数据（stderr，仅 PTY channel）
    async fn extended_data(
        &mut self,
        channel: ChannelId,
        _ext: u32,
        data: &[u8],
        _session: &mut client::Session,
    ) -> Result<(), Self::Error> {
        if !self.forward_terminal_data {
            return Ok(());
        }
        let pty_id = self.pty_channel_id.load(Ordering::Relaxed);
        if pty_id == PTY_CHANNEL_UNSET || u32::from(channel) == pty_id {
            let _ = self
                .event_tx
                .send(SessionEvent::Data(
                    self.session_id.clone(),
                    data.to_vec(),
                ))
                .await;
        }
        Ok(())
    }

    /// 服务端打开 forwarded-tcpip 通道（RemoteForward 回调）
    async fn server_channel_open_forwarded_tcpip(
        &mut self,
        channel: russh::Channel<client::Msg>,
        connected_address: &str,
        connected_port: u32,
        originator_address: &str,
        originator_port: u32,
        _session: &mut client::Session,
    ) -> Result<(), Self::Error> {
        let map = self.remote_forwards.lock().await;
        if let Some((local_host, local_port)) = map.get(&connected_port) {
            let local_host = local_host.clone();
            let local_port = *local_port;
            drop(map);

            info!(
                session_id = %self.session_id,
                remote = format!("{connected_address}:{connected_port}"),
                originator = format!("{originator_address}:{originator_port}"),
                local = format!("{local_host}:{local_port}"),
                "RemoteForward: accepted forwarded-tcpip channel"
            );

            let sid = self.session_id.clone();
            tokio::spawn(async move {
                if let Err(e) = handle_remote_forward(channel, &local_host, local_port, &sid).await {
                    warn!(session_id = %sid, error = %e, "RemoteForward pipe error");
                }
            });
        } else {
            warn!(
                session_id = %self.session_id,
                port = connected_port,
                "no RemoteForward mapping for port, dropping channel"
            );
        }
        Ok(())
    }

    /// 服务端断开连接
    async fn disconnected(
        &mut self,
        reason: DisconnectReason<Self::Error>,
    ) -> Result<(), Self::Error> {
        let description = normalize_disconnect_reason(&format!("{reason:?}"));
        warn!(
            session_id = %self.session_id,
            host = %self.host,
            port = self.port,
            disconnect_kind = DisconnectKind::RemoteDisconnected.as_str(),
            source = "ssh_handler_disconnected",
            user_initiated = self.close_event_gate.is_user_disconnect_requested(),
            reason = %description,
            "SSH disconnected"
        );

        if self.close_event_gate.is_user_disconnect_requested() {
            debug!(session_id = %self.session_id, "ignore remote disconnected callback after user disconnect request");
            return Ok(());
        }

        let _ = self
            .event_tx
            .send(SessionEvent::StateChanged(
                self.session_id.clone(),
                SessionState::Disconnected {
                    reason: Some(description),
                },
            ))
            .await;

        if self.close_event_gate.take_closed_event_slot() {
            let _ = self
                .event_tx
                .send(SessionEvent::Closed(self.session_id.clone()))
                .await;
        }
        Ok(())
    }
}


/// RemoteForward: 接收 forwarded-tcpip channel → 连接本地目标 → 双向 pipe
async fn handle_remote_forward(
    channel: russh::Channel<client::Msg>,
    local_host: &str,
    local_port: u16,
    session_id: &str,
) -> std::result::Result<(), Box<dyn std::error::Error + Send + Sync>> {
    let mut local = tokio::net::TcpStream::connect(format!("{local_host}:{local_port}")).await?;
    let mut stream = channel.into_stream();
    match tokio::io::copy_bidirectional(&mut local, &mut stream).await {
        Ok((c2s, s2c)) => {
            info!(session_id = %session_id, c2s, s2c, "RemoteForward pipe closed");
        }
        Err(e) => {
            warn!(session_id = %session_id, error = %e, "RemoteForward pipe error");
        }
    }
    Ok(())
}

impl SshClientHandler {
    /// 请求前端用户确认主机密钥
    ///
    /// 发送 HostKeyVerify 事件 → 在 pending map 注册 oneshot → 等待前端响应（60s 超时）
    async fn request_user_confirmation(
        &self,
        key_type: &str,
        fingerprint: &str,
        is_new: bool,
        old_fingerprint: Option<String>,
    ) -> bool {
        // 发送验证请求事件到前端
        let _ = self
            .event_tx
            .send(SessionEvent::HostKeyVerify {
                session_id: self.session_id.clone(),
                host: self.host.clone(),
                port: self.port,
                key_type: key_type.to_string(),
                fingerprint: fingerprint.to_string(),
                is_new,
                old_fingerprint: old_fingerprint.clone(),
            })
            .await;

        // 如果没有 pending map（如隧道专用连接），默认接受
        let pending = match &self.host_key_pending {
            Some(p) => p.clone(),
            None => {
                log_host_key_event(
                    &self.session_id,
                    &self.host,
                    self.port,
                    DisconnectKind::HostKeyAutoAccepted,
                    "ssh_host_key_auto_accept_without_pending_map",
                    &format!("auto accepted host key without pending map: {key_type} {fingerprint}"),
                );
                debug!(session_id = %self.session_id, "no pending map, auto-accepting host key");
                return true;
            }
        };

        // 创建 oneshot channel 并注册到 pending map
        let (tx, rx) = oneshot::channel();
        {
            let mut map = pending.lock().await;
            map.insert(self.session_id.clone(), tx);
        }

        // 等待前端响应（60 秒超时）
        match tokio::time::timeout(std::time::Duration::from_secs(60), rx).await {
            Ok(Ok(accepted)) => accepted,
            Ok(Err(_)) => {
                log_host_key_event(
                    &self.session_id,
                    &self.host,
                    self.port,
                    DisconnectKind::HostKeyConfirmChannelDropped,
                    "ssh_host_key_confirm_channel_dropped",
                    &format!("host key confirm channel dropped: {key_type} {fingerprint}"),
                );
                warn!(session_id = %self.session_id, "host key confirm channel dropped");
                false
            }
            Err(_) => {
                log_host_key_event(
                    &self.session_id,
                    &self.host,
                    self.port,
                    DisconnectKind::HostKeyConfirmTimedOut,
                    "ssh_host_key_confirm_timed_out",
                    &format!("host key confirm timed out after 60s: {key_type} {fingerprint}"),
                );
                warn!(session_id = %self.session_id, "host key confirm timed out (60s)");
                // 超时清理
                let mut map = pending.lock().await;
                map.remove(&self.session_id);
                false
            }
        }

    }
}

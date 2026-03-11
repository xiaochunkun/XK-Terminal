//! SSH 主机密钥验证
//!
//! V1.1：集成 known_hosts 校验，替代 M2 的 accept-all 策略。
//! - 首次连接：通过 event_tx 请求前端确认
//! - 密钥匹配：静默通过
//! - 密钥变更：通过 event_tx 发出警告，等待前端确认

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Arc;

use async_trait::async_trait;
use russh::client;
use russh::keys::ssh_key::PublicKey;
use russh::client::DisconnectReason;
use russh::ChannelId;
use std::sync::atomic::{AtomicU32, Ordering};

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
        let lookup = lookup_host_key(&kh_path, &self.host, self.port, &fingerprint)
            .unwrap_or(HostKeyLookup::Unknown);

        match lookup {
            HostKeyLookup::Matched => {
                debug!(session_id = %self.session_id, "host key matched known_hosts");
                Ok(true)
            }
            HostKeyLookup::Unknown => {
                info!(session_id = %self.session_id, "unknown host key, requesting user confirmation");
                let accepted = self.request_user_confirmation(
                    &key_type, &fingerprint, true, None,
                ).await;
                if accepted {
                    // 用户确认后记录到 known_hosts
                    let _ = add_host_key(&kh_path, &self.host, self.port, &key_type, &fingerprint);
                    info!(session_id = %self.session_id, "host key accepted and saved");
                }
                Ok(accepted)
            }
            HostKeyLookup::Mismatch { expected_fingerprint, expected_key_type: _ } => {
                warn!(
                    session_id = %self.session_id,
                    host = %self.host,
                    expected = %expected_fingerprint,
                    actual = %fingerprint,
                    "HOST KEY MISMATCH — possible MITM attack"
                );
                let accepted = self.request_user_confirmation(
                    &key_type, &fingerprint, false, Some(expected_fingerprint),
                ).await;
                if accepted {
                    // 用户确认后更新 known_hosts
                    let _ = add_host_key(&kh_path, &self.host, self.port, &key_type, &fingerprint);
                    warn!(session_id = %self.session_id, "mismatched host key accepted by user and updated");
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
        let description = format!("{reason:?}");
        warn!(
            session_id = %self.session_id,
            reason = %description,
            "server disconnected"
        );
        let _ = self
            .event_tx
            .send(SessionEvent::StateChanged(
                self.session_id.clone(),
                SessionState::Disconnected {
                    reason: Some(description),
                },
            ))
            .await;
        let _ = self
            .event_tx
            .send(SessionEvent::Closed(self.session_id.clone()))
            .await;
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
                warn!(session_id = %self.session_id, "host key confirm channel dropped");
                false
            }
            Err(_) => {
                warn!(session_id = %self.session_id, "host key confirm timed out (60s)");
                // 超时清理
                let mut map = pending.lock().await;
                map.remove(&self.session_id);
                false
            }
        }
    }
}

//! 端口转发隧道管理
//!
//! 支持三种方向：
//! - LocalForward (-L)：本地监听 → SSH direct-tcpip → 远程目标
//! - RemoteForward (-R)：远程监听 → 本地连接（M5 完善）
//! - Dynamic (-D, SOCKS5)：本地 SOCKS5 代理 → SSH direct-tcpip → 动态目标

use std::collections::HashMap;

use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};
use tokio::sync::mpsc;
use tracing::{error, info, warn};
use uuid::Uuid;

use xk_protocol::{
    AuthMethod, ConnectionConfig, PortForwardRule, Protocol, Result, TunnelDirection,
    TunnelState, TunnelTransport, XkError,
};
use xk_ssh::{SshClientRef, SshSession};

pub type TunnelId = String;

/// 单个运行中隧道的句柄
struct TunnelHandle {
    pub rule: PortForwardRule,
    pub state: TunnelState,
    shutdown_tx: mpsc::Sender<()>,
}

/// 隧道运行时管理器
pub struct TunnelManager {
    tunnels: HashMap<TunnelId, TunnelHandle>,
}

impl TunnelManager {
    pub fn new() -> Self {
        Self {
            tunnels: HashMap::new(),
        }
    }

    /// 启动一条隧道，返回运行时 TunnelId
    pub async fn start(
        &mut self,
        rule: &PortForwardRule,
        ssh_ref: SshClientRef,
    ) -> Result<TunnelId> {
        let tunnel_id = Uuid::new_v4().to_string();
        let (shutdown_tx, shutdown_rx) = mpsc::channel::<()>(1);

        match rule.direction {
            TunnelDirection::LocalForward => {
                self.start_local_forward(&tunnel_id, rule, ssh_ref, shutdown_rx)
                    .await?;
            }
            TunnelDirection::Dynamic => {
                self.start_dynamic(&tunnel_id, rule, ssh_ref, shutdown_rx)
                    .await?;
            }
            TunnelDirection::RemoteForward => {
                self.start_remote_forward(&tunnel_id, rule, ssh_ref, shutdown_rx)
                    .await?;
            }
        }

        self.tunnels.insert(
            tunnel_id.clone(),
            TunnelHandle {
                rule: rule.clone(),
                state: TunnelState::Active {
                    connected_since: chrono::Utc::now().timestamp(),
                },
                shutdown_tx,
            },
        );

        info!(tunnel_id = %tunnel_id, name = %rule.name, "tunnel started");
        Ok(tunnel_id)
    }

    /// 停止隧道
    pub async fn stop(&mut self, id: &str) -> Result<()> {
        let handle = self
            .tunnels
            .remove(id)
            .ok_or_else(|| XkError::Other(format!("tunnel not found: {id}")))?;
        // 发送 shutdown 信号，listener task 会退出
        let _ = handle.shutdown_tx.send(()).await;
        info!(tunnel_id = %id, "tunnel stopped");
        Ok(())
    }

    /// 列出所有运行中的隧道
    pub fn list(&self) -> Vec<(TunnelId, PortForwardRule, TunnelState)> {
        self.tunnels
            .iter()
            .map(|(id, h)| (id.clone(), h.rule.clone(), h.state.clone()))
            .collect()
    }

    // ── RemoteForward (-R) ──

    async fn start_remote_forward(
        &self,
        tunnel_id: &str,
        rule: &PortForwardRule,
        ssh_ref: SshClientRef,
        mut shutdown_rx: mpsc::Receiver<()>,
    ) -> Result<()> {
        let remote_port = rule.remote_port;
        let local_host = if rule.remote_host.is_empty() {
            "127.0.0.1".to_string()
        } else {
            rule.remote_host.clone()
        };
        let local_port = rule.local_port;

        // 注册 RemoteForward 映射（handler 回调中使用）
        {
            let mut map = ssh_ref.remote_forwards.lock().await;
            map.insert(remote_port as u32, (local_host.clone(), local_port));
        }

        // 请求远端监听
        ssh_ref
            .tcpip_forward("0.0.0.0", remote_port as u32)
            .await
            .map_err(|e| {
                XkError::Other(format!(
                    "tcpip_forward remote port {}: {e}",
                    remote_port
                ))
            })?;

        let tid = tunnel_id.to_string();
        let ssh = ssh_ref.clone();
        let rp = remote_port;

        // 后台 task 等待 shutdown 信号
        tokio::spawn(async move {
            info!(tunnel_id = %tid, remote_port = rp, "RemoteForward active, waiting for shutdown");
            let _ = shutdown_rx.recv().await;
            // 取消远端监听
            if let Err(e) = ssh.cancel_tcpip_forward("0.0.0.0", rp as u32).await {
                warn!(tunnel_id = %tid, error = %e, "cancel_tcpip_forward failed");
            }
            // 清理映射
            let mut map = ssh.remote_forwards.lock().await;
            map.remove(&(rp as u32));
            info!(tunnel_id = %tid, "RemoteForward stopped");
        });

        Ok(())
    }

    // ── LocalForward (-L) ──

    async fn start_local_forward(
        &self,
        tunnel_id: &str,
        rule: &PortForwardRule,
        ssh_ref: SshClientRef,
        mut shutdown_rx: mpsc::Receiver<()>,
    ) -> Result<()> {
        let listener = TcpListener::bind(format!("127.0.0.1:{}", rule.local_port))
            .await
            .map_err(|e| {
                XkError::Other(format!(
                    "bind local port {}: {e}",
                    rule.local_port
                ))
            })?;

        let remote_host = rule.remote_host.clone();
        let remote_port = rule.remote_port;
        let tid = tunnel_id.to_string();
        let listener_addr = listener
            .local_addr()
            .map(|addr| addr.to_string())
            .unwrap_or_else(|_| format!("127.0.0.1:{}", rule.local_port));

        tokio::spawn(async move {
            info!(tunnel_id = %tid, "LocalForward listener started on {}", listener_addr);
            loop {
                tokio::select! {
                    accept = listener.accept() => {
                        match accept {
                            Ok((stream, addr)) => {
                                info!(tunnel_id = %tid, peer = %addr, "accepted local connection");
                                let ssh = ssh_ref.clone();
                                let rh = remote_host.clone();
                                let rp = remote_port;
                                let t = tid.clone();
                                tokio::spawn(async move {
                                    if let Err(e) = handle_local_forward(stream, &ssh, &rh, rp, &t).await {
                                        warn!(tunnel_id = %t, error = %e, "local forward connection error");
                                    }
                                });
                            }
                            Err(e) => {
                                error!(tunnel_id = %tid, error = %e, "accept error");
                                break;
                            }
                        }
                    }
                    _ = shutdown_rx.recv() => {
                        info!(tunnel_id = %tid, "LocalForward shutdown signal received");
                        break;
                    }
                }
            }
        });

        Ok(())
    }

    // ── Dynamic (-D, SOCKS5) ──

    async fn start_dynamic(
        &self,
        tunnel_id: &str,
        rule: &PortForwardRule,
        ssh_ref: SshClientRef,
        mut shutdown_rx: mpsc::Receiver<()>,
    ) -> Result<()> {
        let listener = TcpListener::bind(format!("127.0.0.1:{}", rule.local_port))
            .await
            .map_err(|e| {
                XkError::Other(format!(
                    "bind SOCKS5 port {}: {e}",
                    rule.local_port
                ))
            })?;

        let tid = tunnel_id.to_string();
        let listener_addr = listener
            .local_addr()
            .map(|addr| addr.to_string())
            .unwrap_or_else(|_| format!("127.0.0.1:{}", rule.local_port));

        tokio::spawn(async move {
            info!(tunnel_id = %tid, "SOCKS5 Dynamic listener started on {}", listener_addr);
            loop {
                tokio::select! {
                    accept = listener.accept() => {
                        match accept {
                            Ok((stream, addr)) => {
                                info!(tunnel_id = %tid, peer = %addr, "accepted SOCKS5 connection");
                                let ssh = ssh_ref.clone();
                                let t = tid.clone();
                                tokio::spawn(async move {
                                    if let Err(e) = handle_socks5(stream, &ssh, &t).await {
                                        warn!(tunnel_id = %t, error = %e, "SOCKS5 connection error");
                                    }
                                });
                            }
                            Err(e) => {
                                error!(tunnel_id = %tid, error = %e, "SOCKS5 accept error");
                                break;
                            }
                        }
                    }
                    _ = shutdown_rx.recv() => {
                        info!(tunnel_id = %tid, "SOCKS5 Dynamic shutdown signal received");
                        break;
                    }
                }
            }
        });

        Ok(())
    }
}

// ── 连接处理函数 ──

/// LocalForward: 本地 socket ↔ SSH direct-tcpip channel 双向 pipe
async fn handle_local_forward(
    mut local: TcpStream,
    ssh_ref: &SshClientRef,
    remote_host: &str,
    remote_port: u16,
    tunnel_id: &str,
) -> Result<()> {
    let mut channel_stream = ssh_ref
        .open_direct_tcpip(remote_host, remote_port as u32, "127.0.0.1", 0)
        .await?;

    match tokio::io::copy_bidirectional(&mut local, &mut channel_stream).await {
        Ok((c2s, s2c)) => {
            info!(tunnel_id = %tunnel_id, client_to_server = c2s, server_to_client = s2c, "local forward pipe closed");
        }
        Err(e) => {
            // 连接正常关闭也会产生 error，仅 debug 级别
            warn!(tunnel_id = %tunnel_id, error = %e, "local forward pipe error");
        }
    }
    Ok(())
}

/// SOCKS5 握手 + SSH direct-tcpip + 双向 pipe
async fn handle_socks5(
    mut stream: TcpStream,
    ssh_ref: &SshClientRef,
    tunnel_id: &str,
) -> Result<()> {
    // ── 1. 版本协商 ──
    let mut buf = [0u8; 258];
    let n = stream.read(&mut buf).await.map_err(|e| {
        XkError::Other(format!("SOCKS5 read greeting: {e}"))
    })?;
    if n < 2 || buf[0] != 0x05 {
        return Err(XkError::Other("invalid SOCKS5 greeting".into()));
    }
    // 回复：无认证
    stream.write_all(&[0x05, 0x00]).await.map_err(|e| {
        XkError::Other(format!("SOCKS5 write auth reply: {e}"))
    })?;

    // ── 2. 解析 CONNECT 请求 ──
    let n = stream.read(&mut buf).await.map_err(|e| {
        XkError::Other(format!("SOCKS5 read request: {e}"))
    })?;
    if n < 7 || buf[0] != 0x05 || buf[1] != 0x01 {
        return Err(XkError::Other("unsupported SOCKS5 command (only CONNECT)".into()));
    }

    let atyp = buf[3];
    let (target_host, target_port, _consumed) = match atyp {
        0x01 => {
            // IPv4
            if n < 10 {
                return Err(XkError::Other("SOCKS5 IPv4 request too short".into()));
            }
            let host = format!("{}.{}.{}.{}", buf[4], buf[5], buf[6], buf[7]);
            let port = u16::from_be_bytes([buf[8], buf[9]]);
            (host, port, 10)
        }
        0x03 => {
            // Domain name
            let domain_len = buf[4] as usize;
            if n < 5 + domain_len + 2 {
                return Err(XkError::Other("SOCKS5 domain request too short".into()));
            }
            let host = String::from_utf8_lossy(&buf[5..5 + domain_len]).to_string();
            let port = u16::from_be_bytes([buf[5 + domain_len], buf[6 + domain_len]]);
            (host, port, 7 + domain_len)
        }
        0x04 => {
            // IPv6
            if n < 22 {
                return Err(XkError::Other("SOCKS5 IPv6 request too short".into()));
            }
            let mut segments = [0u16; 8];
            for i in 0..8 {
                segments[i] = u16::from_be_bytes([buf[4 + i * 2], buf[5 + i * 2]]);
            }
            let host = format!(
                "{:x}:{:x}:{:x}:{:x}:{:x}:{:x}:{:x}:{:x}",
                segments[0], segments[1], segments[2], segments[3],
                segments[4], segments[5], segments[6], segments[7]
            );
            let port = u16::from_be_bytes([buf[20], buf[21]]);
            (host, port, 22)
        }
        _ => {
            return Err(XkError::Other(format!("unsupported SOCKS5 ATYP: {atyp}")));
        }
    };

    info!(
        tunnel_id = %tunnel_id,
        target = format!("{target_host}:{target_port}"),
        "SOCKS5 CONNECT"
    );

    // ── 3. 打开 SSH direct-tcpip ──
    let mut channel_stream = ssh_ref
        .open_direct_tcpip(&target_host, target_port as u32, "127.0.0.1", 0)
        .await?;

    // ── 4. 回复 SOCKS5 成功 ──
    let reply = [0x05, 0x00, 0x00, 0x01, 0, 0, 0, 0, 0, 0];
    stream.write_all(&reply).await.map_err(|e| {
        XkError::Other(format!("SOCKS5 write reply: {e}"))
    })?;

    // ── 5. 双向 pipe ──
    match tokio::io::copy_bidirectional(&mut stream, &mut channel_stream).await {
        Ok((c2s, s2c)) => {
            info!(tunnel_id = %tunnel_id, c2s, s2c, "SOCKS5 pipe closed");
        }
        Err(e) => {
            warn!(tunnel_id = %tunnel_id, error = %e, "SOCKS5 pipe error");
        }
    }
    Ok(())
}

// ── 辅助：获取 SSH 客户端引用 ──

/// 根据 TunnelTransport 获取（或创建）SSH 客户端引用
pub async fn resolve_ssh_ref(
    transport: &TunnelTransport,
    storage: &xk_storage::StorageService,
    secrets: &dyn xk_storage::SecretStore,
) -> Result<SshClientRef> {
    match transport {
        TunnelTransport::ExistingConnection { connection_id } => {
            let mut config = storage
                .load_connections()?
                .into_iter()
                .find(|conn| conn.id == *connection_id)
                .ok_or_else(|| {
                    XkError::Other(format!(
                        "saved SSH connection not found for connection_id: {connection_id}"
                    ))
                })?;

            if config.protocol != Protocol::Ssh {
                return Err(XkError::Other(format!(
                    "connection {connection_id} is not SSH (protocol: {:?})",
                    config.protocol
                )));
            }

            resolve_tunnel_ssh_auth(&mut config, secrets)?;
            resolve_tunnel_jump_host_auth(&mut config, secrets)?;

            let label = format!("tunnel-existing-{connection_id}");
            SshSession::connect_handle_only(&config, &label, None, None).await
        }
        TunnelTransport::Standalone {
            host,
            port,
            username,
            auth_ref,
            jump_host,
        } => {
            // 构造临时 ConnectionConfig 并建立独立 SSH 连接
            let mut config = ConnectionConfig {
                id: String::new(),
                name: "tunnel-standalone".into(),
                protocol: Protocol::Ssh,
                host: host.clone(),
                port: *port,
                username: username.clone(),
                auth_ref: auth_ref.clone(),
                group_id: None,
                tag_color: None,
                jump_host: jump_host.clone(),
                tunnels: vec![],
                forward_agent: false,
                use_tls: false,
                created_at: 0,
                updated_at: 0,
            };

            // 解析认证凭据（从 SecretStore）
            resolve_tunnel_ssh_auth(&mut config, secrets)?;
            resolve_tunnel_jump_host_auth(&mut config, secrets)?;

            let label = format!("tunnel-standalone-{host}:{port}");
            SshSession::connect_handle_only(&config, &label, None, None).await
        }
    }
}

/// 解析隧道 SSH 认证凭据
fn resolve_tunnel_ssh_auth(
    config: &mut ConnectionConfig,
    secrets: &dyn xk_storage::SecretStore,
) -> Result<()> {
    let auth_ref = &config.auth_ref;
    if auth_ref.is_empty()
        || auth_ref.starts_with("password:")
        || auth_ref.starts_with("key:")
    {
        return Ok(());
    }
    let is_key_auth = auth_ref.ends_with("_key");

    match secrets.get(auth_ref.to_string())? {
        Some(secret_value) => {
            if is_key_auth {
                if let Ok(parsed) = serde_json::from_str::<serde_json::Value>(&secret_value) {
                    let path = parsed["private_key_path"]
                        .as_str()
                        .unwrap_or("")
                        .to_string();
                    let passphrase = parsed["passphrase"].as_str();
                    config.auth_ref = match passphrase {
                        Some(pp) => format!("key:{}:{}", path, pp),
                        None => format!("key:{}", path),
                    };
                } else {
                    config.auth_ref = format!("key:{}", secret_value);
                }
            } else {
                config.auth_ref = format!("password:{}", secret_value);
            }
            Ok(())
        }
        None => Err(XkError::SecretStoreError {
            reason: format!("credential not found for tunnel auth key: {}", auth_ref),
        }),
    }
}

/// 解析隧道跳板机认证凭据
fn resolve_tunnel_jump_host_auth(
    config: &mut ConnectionConfig,
    secrets: &dyn xk_storage::SecretStore,
) -> Result<()> {
    let jump = match config.jump_host.as_mut() {
        Some(jump) => jump,
        None => return Ok(()),
    };

    let auth_ref = &jump.auth_ref;
    if auth_ref.is_empty() {
        return Ok(());
    }
    if matches!(&jump.auth, AuthMethod::Password { .. } | AuthMethod::Key { .. }) {
        return Ok(());
    }

    let is_key_auth = auth_ref.ends_with("_key");

    match secrets.get(auth_ref.to_string())? {
        Some(secret_value) => {
            if is_key_auth {
                if let Ok(parsed) = serde_json::from_str::<serde_json::Value>(&secret_value) {
                    let path = parsed["private_key_path"]
                        .as_str()
                        .unwrap_or("")
                        .to_string();
                    let passphrase = parsed["passphrase"].as_str().map(|s| s.to_string());
                    jump.auth = AuthMethod::Key {
                        private_key_path: path,
                        passphrase,
                    };
                } else {
                    jump.auth = AuthMethod::Key {
                        private_key_path: secret_value,
                        passphrase: None,
                    };
                }
            } else {
                jump.auth = AuthMethod::Password {
                    password: secret_value,
                };
            }
            Ok(())
        }
        None => Err(XkError::SecretStoreError {
            reason: format!("jump host credential not found for tunnel auth key: {}", auth_ref),
        }),
    }
}

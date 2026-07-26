//! 会话管理器：统一管理所有协议的终端会话
//!
//! SessionManager 持有所有活跃会话的命令通道，负责创建、写入、调整大小、断开会话。
//! M1 阶段仅支持 Local 协议，后续里程碑扩展 SSH / Telnet 等。

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use tokio::sync::mpsc;
use tracing::info;
use uuid::Uuid;

use xk_protocol::{
    AuthMethod, ConnectionConfig, FileEntry, FileManager, Protocol, Result, SessionCommand,
    SessionEvent, SessionId, TransferControl, XkError,
};
use xk_storage::{SecretStore, StorageService};

use xk_ftp::FtpSession;
#[cfg(all(not(target_os = "android"), not(target_env = "ohos")))]
use xk_local::LocalSession;
use xk_protocol::TerminalSession;
use xk_ssh::{
    new_host_key_pending_map, HostKeyPendingMap, SftpFileManager, SshClientRef, SshSession,
};
use xk_telnet::TelnetSession;

use serde_json::json;
use xk_ai::{AiService, ToolDefinition};
use xk_protocol::{AiConfig, AppSettings, ChatMessage, ExecResult, PortForwardRule, ToolCall, TunnelState};

use crate::tunnel::{self, TunnelId, TunnelManager};

/// 快照采集项（key + 标签 + 数据）
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct SnapshotSection {
    pub key: String,
    pub label: String,
    pub data: String,
}

/// 单个会话的句柄
struct SessionHandle {
    cmd_tx: mpsc::Sender<SessionCommand>,
    protocol: Protocol,
    /// 文件管理器（SFTP / FTP），按需初始化
    file_manager: Option<Arc<dyn FileManager>>,
    /// SSH 专用：底层 client handle，用于按需初始化 SFTP
    ssh_client_ref: Option<SshClientRef>,
}

#[cfg(test)]
mod manager_disconnect_tests {
    use super::*;

    #[tokio::test]
    async fn test_disconnect_removes_session_after_command_sent() {
        let (event_tx, _event_rx) = mpsc::channel(8);
        let storage_root = tempfile::tempdir().expect("failed to create temp dir");
        let storage = Arc::new(StorageService::new(storage_root.path().to_path_buf()));
        let secrets: Arc<dyn SecretStore> =
            Arc::new(xk_storage::PlainTextSecretStore::new(&storage_root.path().to_path_buf()));
        let mut manager = SessionManager::new(event_tx, storage, secrets);
        let (cmd_tx, mut cmd_rx) = mpsc::channel(1);

        manager.sessions.insert(
            "session-1".into(),
            SessionHandle {
                cmd_tx,
                protocol: Protocol::Ssh,
                file_manager: None,
                ssh_client_ref: None,
            },
        );

        manager
            .disconnect("session-1")
            .await
            .expect("disconnect should succeed");

        assert!(matches!(cmd_rx.recv().await, Some(SessionCommand::Disconnect)));
        assert!(!manager.has_session("session-1"));
    }
}

/// 会话管理器
pub struct SessionManager {
    sessions: HashMap<SessionId, SessionHandle>,
    event_tx: mpsc::Sender<SessionEvent>,
    storage: Arc<StorageService>,
    secrets: Arc<dyn SecretStore>,
    ai: AiService,
    tunnel_manager: TunnelManager,
    known_hosts_path: PathBuf,
    pub host_key_pending: HostKeyPendingMap,
}

impl SessionManager {
    pub fn new(
        event_tx: mpsc::Sender<SessionEvent>,
        storage: Arc<StorageService>,
        secrets: Arc<dyn SecretStore>,
    ) -> Self {
        let known_hosts_path = storage.config_dir().join("known_hosts.json");
        let settings = storage.load_settings().unwrap_or_else(|_| AppSettings::default());
        Self {
            sessions: HashMap::new(),
            event_tx,
            storage,
            secrets,
            ai: AiService::new_with_settings(&settings),
            tunnel_manager: TunnelManager::new(),
            known_hosts_path,
            host_key_pending: new_host_key_pending_map(),
        }
    }

    /// 创建新会话，返回 SessionId
    pub async fn connect(&mut self, mut config: ConnectionConfig) -> Result<SessionId> {
        // 生成唯一 ID
        let session_id = Uuid::new_v4().to_string();
        config.id = session_id.clone();

        info!(
            session_id = %session_id,
            protocol = ?config.protocol,
            name = %config.name,
            "creating session"
        );

        match config.protocol {
            #[cfg(all(not(target_os = "android"), not(target_env = "ohos")))]
            Protocol::Local => {
                let cmd_tx = LocalSession::connect(&config, self.event_tx.clone()).await?;
                self.sessions.insert(
                    session_id.clone(),
                    SessionHandle {
                        cmd_tx,
                        protocol: config.protocol.clone(),
                        file_manager: None,
                        ssh_client_ref: None,
                    },
                );
            }
            Protocol::Ssh => {
                // 从 SecretStore 解析凭据，注入到 config.auth_ref
                self.resolve_ssh_auth(&mut config)?;
                self.resolve_jump_host_auth(&mut config)?;
                let (cmd_tx, client_ref) = SshSession::connect_with_ref(
                    &config,
                    self.event_tx.clone(),
                    Some(self.known_hosts_path.clone()),
                    Some(self.host_key_pending.clone()),
                )
                .await?;
                self.sessions.insert(
                    session_id.clone(),
                    SessionHandle {
                        cmd_tx,
                        protocol: config.protocol.clone(),
                        file_manager: None,
                        ssh_client_ref: Some(client_ref),
                    },
                );
            }
            Protocol::Ftp => {
                self.resolve_ftp_auth(&mut config)?;
                let (cmd_tx, file_manager) =
                    FtpSession::connect(&config, self.event_tx.clone()).await?;
                self.sessions.insert(
                    session_id.clone(),
                    SessionHandle {
                        cmd_tx,
                        protocol: config.protocol.clone(),
                        file_manager: Some(file_manager),
                        ssh_client_ref: None,
                    },
                );
            }
            Protocol::Telnet => {
                self.resolve_telnet_auth(&mut config)?;
                let cmd_tx = TelnetSession::connect(&config, self.event_tx.clone()).await?;
                self.sessions.insert(
                    session_id.clone(),
                    SessionHandle {
                        cmd_tx,
                        protocol: config.protocol.clone(),
                        file_manager: None,
                        ssh_client_ref: None,
                    },
                );
            }
            _ => {
                return Err(XkError::Other(format!(
                    "protocol {:?} not yet supported",
                    config.protocol
                )));
            }
        };

        Ok(session_id)
    }

    /// 测试连接是否可达（连接 → 认证 → 立即断开）。
    /// 全程使用独立事件通道且不进入会话表：不向前端派发任何 session 事件，
    /// 不写入 known_hosts，也不弹出主机密钥确认框。
    pub async fn test_connection(&self, mut config: ConnectionConfig) -> Result<()> {
        config.id = format!("test-{}", Uuid::new_v4());

        // 独立通道：接收端由后台任务排空并在连接关闭后自然结束
        let (event_tx, mut event_rx) = mpsc::channel::<SessionEvent>(64);
        let drain = tokio::spawn(async move { while event_rx.recv().await.is_some() {} });

        let result = match config.protocol {
            Protocol::Ssh => {
                self.resolve_ssh_auth(&mut config)?;
                self.resolve_jump_host_auth(&mut config)?;
                // known_hosts / pending 传 None：仅验证可达性与认证，不做密钥记录
                let (cmd_tx, _client_ref) =
                    SshSession::connect_with_ref(&config, event_tx, None, None).await?;
                let _ = cmd_tx.send(SessionCommand::Disconnect).await;
                Ok(())
            }
            Protocol::Telnet => {
                self.resolve_telnet_auth(&mut config)?;
                let cmd_tx = TelnetSession::connect(&config, event_tx).await?;
                let _ = cmd_tx.send(SessionCommand::Disconnect).await;
                Ok(())
            }
            Protocol::Ftp => {
                self.resolve_ftp_auth(&mut config)?;
                let (cmd_tx, _file_manager) = FtpSession::connect(&config, event_tx).await?;
                let _ = cmd_tx.send(SessionCommand::Disconnect).await;
                Ok(())
            }
            _ => Err(XkError::Other(format!(
                "该协议不支持连接测试: {:?}",
                config.protocol
            ))),
        };

        drain.abort();
        result
    }

    /// 向会话写入数据（用户键盘输入）
    pub async fn write(&self, id: &str, data: Vec<u8>) -> Result<()> {
        let handle = self
            .sessions
            .get(id)
            .ok_or_else(|| XkError::SessionNotFound(id.to_string()))?;

        handle
            .cmd_tx
            .send(SessionCommand::Write(data))
            .await
            .map_err(|_| XkError::Other("session command channel closed".into()))
    }

    /// 调整终端尺寸
    pub async fn resize(&self, id: &str, cols: u16, rows: u16) -> Result<()> {
        let handle = self
            .sessions
            .get(id)
            .ok_or_else(|| XkError::SessionNotFound(id.to_string()))?;

        handle
            .cmd_tx
            .send(SessionCommand::Resize { cols, rows })
            .await
            .map_err(|_| XkError::Other("session command channel closed".into()))
    }

    /// 断开会话
    pub async fn disconnect(&mut self, id: &str) -> Result<()> {
        let cmd_tx = self
            .sessions
            .get(id)
            .ok_or_else(|| XkError::SessionNotFound(id.to_string()))?
            .cmd_tx
            .clone();

        info!(
            session_id = %id,
            disconnect_kind = "user_requested",
            source = "session_manager_disconnect",
            user_initiated = true,
            reason = "user requested session disconnect",
            "disconnecting session"
        );

        let _ = cmd_tx.send(SessionCommand::Disconnect).await;
        self.sessions.remove(id);
        Ok(())
    }

    /// 移除已关闭会话的句柄（远端关闭时由事件桥调用，避免句柄泄漏）
    pub fn remove_closed(&mut self, id: &str) {
        self.sessions.remove(id);
    }

    /// 返回活跃会话数
    pub fn session_count(&self) -> usize {
        self.sessions.len()
    }

    /// 检查会话是否存在
    pub fn has_session(&self, id: &str) -> bool {
        self.sessions.contains_key(id)
    }

    /// 克隆指定会话的命令发送通道，供外部只读接入使用。
    pub fn session_cmd_tx(&self, id: &str) -> Option<mpsc::Sender<SessionCommand>> {
        self.sessions.get(id).map(|handle| handle.cmd_tx.clone())
    }

    // ── 文件管理（SFTP / FTP）──

    /// 为已有的 SSH 会话初始化 SFTP 子系统
    /// 前端在用户切换到 SFTP 视图时调用
    pub async fn init_sftp(&mut self, id: &str) -> Result<()> {
        let handle = self
            .sessions
            .get_mut(id)
            .ok_or_else(|| XkError::SessionNotFound(id.to_string()))?;

        if handle.file_manager.is_some() {
            return Ok(()); // 已初始化
        }
        if handle.protocol != Protocol::Ssh {
            return Err(XkError::Other(
                "SFTP only available for SSH sessions".into(),
            ));
        }
        let client_ref = handle
            .ssh_client_ref
            .as_ref()
            .ok_or_else(|| XkError::SftpError {
                reason: "SSH client handle not available".into(),
            })?;
        let sftp = SftpFileManager::from_ssh(client_ref).await?;
        handle.file_manager = Some(Arc::new(sftp));
        info!(session_id = %id, "SFTP initialized for SSH session");
        Ok(())
    }

    /// 获取会话的文件管理器
    /// 提取传输上下文（文件管理器 + 事件通道）。
    /// 调用方可在短暂持有 SessionManager 锁期间获取上下文，
    /// 随后在锁外执行耗时传输，避免阻塞键盘输入等其他命令。
    pub fn transfer_ctx(&self, id: &str) -> Result<TransferCtx> {
        Ok(TransferCtx {
            session_id: id.to_string(),
            fm: self.get_file_manager(id)?,
            event_tx: self.event_tx.clone(),
        })
    }

    fn get_file_manager(&self, id: &str) -> Result<Arc<dyn FileManager>> {
        let handle = self
            .sessions
            .get(id)
            .ok_or_else(|| XkError::SessionNotFound(id.to_string()))?;
        handle
            .file_manager
            .clone()
            .ok_or_else(|| XkError::FileManagerNotReady {
                session_id: id.to_string(),
            })
    }

    pub async fn file_list(&self, id: &str, path: &str) -> Result<Vec<FileEntry>> {
        self.get_file_manager(id)?.list(path).await
    }

    pub async fn file_mkdir(&self, id: &str, path: &str) -> Result<()> {
        self.get_file_manager(id)?.mkdir(path).await
    }

    pub async fn file_delete(&self, id: &str, path: &str, is_dir: bool) -> Result<()> {
        self.get_file_manager(id)?.delete(path, is_dir).await
    }

    pub async fn file_rename(&self, id: &str, old: &str, new: &str) -> Result<()> {
        self.get_file_manager(id)?.rename(old, new).await
    }

    pub async fn file_upload(
        &self,
        id: &str,
        local: &Path,
        remote: &str,
        control: Arc<TransferControl>,
        transfer_id: Option<String>,
    ) -> Result<()> {
        self.transfer_ctx(id)?
            .upload(local, remote, control, transfer_id)
            .await
    }

    pub async fn file_download(
        &self,
        id: &str,
        remote: &str,
        local: &Path,
        control: Arc<TransferControl>,
        transfer_id: Option<String>,
    ) -> Result<()> {
        self.transfer_ctx(id)?
            .download(remote, local, control, transfer_id)
            .await
    }

    pub async fn file_read(&self, id: &str, path: &str) -> Result<String> {
        self.get_file_manager(id)?.read_file(path).await
    }

    pub async fn file_write(&self, id: &str, path: &str, content: &str) -> Result<()> {
        self.get_file_manager(id)?.write_file(path, content).await
    }

    pub async fn file_chmod(&self, id: &str, path: &str, mode: u32) -> Result<()> {
        let cmd = format!("chmod {:o} '{}'", mode, path.replace('\'', "'\\''"));
        let result = self.exec(id, &cmd).await?;
        if result.exit_code != 0 && !result.stderr.is_empty() {
            return Err(XkError::Other(format!("chmod failed: {}", result.stderr)));
        }
        Ok(())
    }

    /// 递归下载远程目录到本地
    pub async fn file_download_dir(
        &self,
        id: &str,
        remote_dir: &str,
        local_dir: &Path,
        control: Arc<TransferControl>,
        transfer_id: Option<String>,
    ) -> Result<()> {
        self.transfer_ctx(id)?
            .download_dir(remote_dir, local_dir, control, transfer_id)
            .await
    }

    /// 递归上传本地目录到远程
    pub async fn file_upload_dir(
        &self,
        id: &str,
        local_dir: &Path,
        remote_dir: &str,
        control: Arc<TransferControl>,
        transfer_id: Option<String>,
    ) -> Result<()> {
        self.transfer_ctx(id)?
            .upload_dir(local_dir, remote_dir, control, transfer_id)
            .await
    }

    /// 跨服务器传输（源会话 → 目标会话）
    pub async fn file_transfer(
        &self,
        src_id: &str,
        dst_id: &str,
        src_path: &str,
        dst_dir: &str,
    ) -> Result<()> {
        let src_fm = self.get_file_manager(src_id)?;
        let dst_fm = self.get_file_manager(dst_id)?;
        let content = src_fm.read_file(src_path).await?;
        let file_name = src_path.rsplit('/').next().unwrap_or(src_path);
        let dst_path = if dst_dir.ends_with('/') {
            format!("{}{}", dst_dir, file_name)
        } else {
            format!("{}/{}", dst_dir, file_name)
        };
        dst_fm.write_file(&dst_path, &content).await
    }

    // ── 认证解析 ──

    /// 解析 FTP 认证凭据（复用 SSH 密码认证逻辑）
    fn resolve_ftp_auth(&self, config: &mut ConnectionConfig) -> Result<()> {
        let auth_ref = &config.auth_ref;

        // 空值或已含前缀 → 跳过
        if auth_ref.is_empty() || auth_ref.starts_with("password:") {
            return Ok(());
        }

        // FTP 只支持密码认证
        match self.secrets.get(auth_ref.to_string())? {
            Some(secret_value) => {
                info!(auth_ref = %auth_ref, "resolved FTP auth from secret store");
                config.auth_ref = format!("password:{}", secret_value);
                Ok(())
            }
            None => Err(XkError::SecretStoreError {
                reason: format!("credential not found for key: {}", auth_ref),
            }),
        }
    }

    /// 解析 SSH 认证凭据
    ///
    /// `ConnectionConfig.auth_ref` 持久化时是 SecretStore 中的 key 名称（如 "conn/{id}/auth"），
    /// 该方法从 SecretStore 读取实际凭据值并回写到 `config.auth_ref`，
    /// 供 `SshSession::resolve_auth_from_config()` 解析。
    ///
    /// 约定的 SecretStore 值格式：
    /// - `"password:<actual_password>"` → 密码认证
    /// - `"key:<path>[:<passphrase>]"` → 密钥认证
    ///
    /// 如果 `auth_ref` 为空或已经是上述前缀格式，则跳过解析。
    fn resolve_ssh_auth(&self, config: &mut ConnectionConfig) -> Result<()> {
        let auth_ref = &config.auth_ref;

        // 空值 → 无认证；已含前缀 → 已解析（如 test_connection 直传场景）
        if auth_ref.is_empty() || auth_ref.starts_with("password:") || auth_ref.starts_with("key:")
        {
            return Ok(());
        }

        // 从 auth_ref 后缀推断认证类型
        let is_key_auth = auth_ref.ends_with("_key");

        // auth_ref 是 SecretStore key，查询实际凭据
        match self.secrets.get(auth_ref.to_string())? {
            Some(secret_value) => {
                info!(auth_ref = %auth_ref, "resolved SSH auth from secret store");
                if is_key_auth {
                    // 前端存储格式: JSON {"private_key_path":"...","passphrase":"..."|null}
                    // 转换为 key:<path>[:<passphrase>]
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
                        // fallback: treat raw value as key path
                        config.auth_ref = format!("key:{}", secret_value);
                    }
                } else {
                    // 密码认证：前端存储格式为原始密码字符串
                    config.auth_ref = format!("password:{}", secret_value);
                }
                Ok(())
            }
            None => Err(XkError::SecretStoreError {
                reason: format!("credential not found for key: {}", auth_ref),
            }),
        }
    }

    /// 解析跳板机认证凭据
    ///
    /// 从 SecretStore 读取跳板机的实际密码/密钥，填入 `jump_host.auth` 字段。
    /// 逻辑与 `resolve_ssh_auth` 一致，key 命名约定：`{conn_id}_jump_pwd` / `{conn_id}_jump_key`
    fn resolve_jump_host_auth(&self, config: &mut ConnectionConfig) -> Result<()> {
        let jump = match config.jump_host.as_mut() {
            Some(j) => j,
            None => return Ok(()),
        };

        let auth_ref = &jump.auth_ref;

        // 空值或已解析 → 跳过
        if auth_ref.is_empty() {
            return Ok(());
        }
        // 已经是直传格式（test_connection 场景）
        if matches!(
            &jump.auth,
            AuthMethod::Password { .. } | AuthMethod::Key { .. }
        ) {
            return Ok(());
        }

        let is_key_auth = auth_ref.ends_with("_key");

        match self.secrets.get(auth_ref.to_string())? {
            Some(secret_value) => {
                info!(auth_ref = %auth_ref, "resolved jump host auth from secret store");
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
                reason: format!("jump host credential not found for key: {}", auth_ref),
            }),
        }
    }

    /// 解析 Telnet 认证凭据（与 FTP 逻辑相同：从 SecretStore 取密码注入 auth_ref）
    fn resolve_telnet_auth(&self, config: &mut ConnectionConfig) -> Result<()> {
        let auth_ref = &config.auth_ref;

        if auth_ref.is_empty() || auth_ref.starts_with("password:") {
            return Ok(());
        }

        match self.secrets.get(auth_ref.to_string())? {
            Some(secret_value) => {
                info!(auth_ref = %auth_ref, "resolved Telnet auth from secret store");
                config.auth_ref = format!("password:{}", secret_value);
                Ok(())
            }
            None => Err(XkError::SecretStoreError {
                reason: format!("credential not found for key: {}", auth_ref),
            }),
        }
    }

    // ── AI + Exec ──

    /// 在远程 SSH 会话上执行命令，返回 stdout/stderr/exit_code
    pub async fn exec(&self, id: &str, cmd: &str) -> Result<ExecResult> {
        let cmd_tx = self.exec_channel(id)?;
        exec_via_channel(cmd_tx, cmd).await
    }

    /// 获取 SSH 会话的命令通道。
    /// 命令层可在短暂持锁期间取出通道，随后在锁外调用
    /// [`exec_via_channel`]，避免长命令阻塞其他操作。
    pub fn exec_channel(&self, id: &str) -> Result<mpsc::Sender<SessionCommand>> {
        let handle = self
            .sessions
            .get(id)
            .ok_or_else(|| XkError::SessionNotFound(id.to_string()))?;
        if handle.protocol != Protocol::Ssh {
            return Err(XkError::Other(
                "exec only supported for SSH sessions".into(),
            ));
        }
        Ok(handle.cmd_tx.clone())
    }

    /// 调用 AI Chat API（转发到 AiService）
    pub async fn ai_chat(
        &self,
        config: &AiConfig,
        api_key: &str,
        messages: Vec<ChatMessage>,
        tools: Option<Vec<ToolDefinition>>,
    ) -> Result<xk_ai::AiResponse> {
        self.ai.chat(config, api_key, messages, tools).await
    }

    pub fn ai_log_event(&self, event: &str, payload: serde_json::Value) {
        self.ai.log_event(event, payload);
    }

    pub fn log_ai_tool_round_start(&self, conversation_id: Option<&str>, round: u16, tool_calls: &[ToolCall]) {
        self.ai.log_event(
            "ai.tool.round.start",
            json!({
                "conversation_id": conversation_id,
                "round": round,
                "tool_calls": tool_calls,
            }),
        );
    }

    pub fn log_ai_tool_call(&self, conversation_id: Option<&str>, round: u16, tool_call: &ToolCall) {
        self.ai.log_event(
            "ai.tool.call",
            json!({
                "conversation_id": conversation_id,
                "round": round,
                "tool_call": tool_call,
            }),
        );
    }

    pub fn log_ai_tool_result(
        &self,
        conversation_id: Option<&str>,
        round: u16,
        tool_call_id: &str,
        command: &str,
        exec_result: Option<&ExecResult>,
        result_content: &str,
    ) {
        self.ai.log_event(
            "ai.tool.result",
            json!({
                "conversation_id": conversation_id,
                "round": round,
                "tool_call_id": tool_call_id,
                "command": command,
                "exec_result": exec_result,
                "result_content": result_content,
            }),
        );
    }

    pub fn reload_ai_service(&mut self) {
        let settings = self.storage.load_settings().unwrap_or_else(|_| AppSettings::default());
        self.ai = AiService::new_with_settings(&settings);
    }

    /// 克隆 AI 服务句柄（命令层短暂持锁取出后，在锁外发起耗时的 HTTP 请求）
    pub fn ai_service(&self) -> AiService {
        self.ai.clone()
    }

    // ── 端口转发隧道 ──

    /// 启动端口转发隧道
    pub async fn start_tunnel(&mut self, rule: &PortForwardRule) -> Result<TunnelId> {
        let ssh_ref = tunnel::resolve_ssh_ref(
            &rule.transport,
            self.storage.as_ref(),
            self.secrets.as_ref(),
            Some(self.event_tx.clone()),
            Some(self.known_hosts_path.clone()),
            Some(self.host_key_pending.clone()),
        )
        .await?;
        self.tunnel_manager.start(rule, ssh_ref).await
    }

    /// 停止端口转发隧道
    pub async fn stop_tunnel(&mut self, id: &str) -> Result<()> {
        self.tunnel_manager.stop(id).await
    }

    /// 列出所有运行中的隧道
    pub fn list_tunnels(&self) -> Vec<(TunnelId, PortForwardRule, TunnelState)> {
        self.tunnel_manager.list()
    }

    // ── Monitor / Batch / Snapshot ──

    /// 采集系统指标（SSH exec 组合命令 → 解析）
    pub async fn monitor_collect(&self, id: &str) -> Result<xk_monitor::SystemMetrics> {
        let cmd = xk_monitor::collect_command();
        let exec_result = self.exec(id, cmd).await?;
        xk_monitor::parse_metrics(&exec_result.stdout)
            .ok_or_else(|| XkError::Other("failed to parse monitor metrics".into()))
    }

    /// 批量执行命令（并发 exec，按输入顺序收集结果）
    pub async fn batch_exec(&self, ids: &[String], cmd: &str) -> Vec<(String, Result<ExecResult>)> {
        let mut slots: Vec<Option<(String, Result<ExecResult>)>> =
            ids.iter().map(|_| None).collect();
        let mut set = tokio::task::JoinSet::new();
        for (idx, id) in ids.iter().enumerate() {
            match self.exec_channel(id) {
                Ok(cmd_tx) => {
                    let id = id.clone();
                    let cmd = cmd.to_string();
                    set.spawn(async move { (idx, id, exec_via_channel(cmd_tx, &cmd).await) });
                }
                Err(e) => slots[idx] = Some((id.clone(), Err(e))),
            }
        }
        while let Some(joined) = set.join_next().await {
            if let Ok((idx, id, result)) = joined {
                slots[idx] = Some((id, result));
            }
        }
        slots.into_iter().flatten().collect()
    }

    /// 快照采集：10 项系统信息
    pub async fn snapshot_capture(&self, id: &str) -> Result<Vec<SnapshotSection>> {
        let cmd_tx = self.exec_channel(id)?;
        snapshot_capture_via(cmd_tx).await
    }

    /// 获取 StorageService 引用
    pub fn storage(&self) -> &StorageService {
        &self.storage
    }

    /// 获取 SecretStore 引用
    pub fn secrets(&self) -> &dyn SecretStore {
        self.secrets.as_ref()
    }

}

// ---------------------------------------------------------------------------
// 锁外命令执行
// ---------------------------------------------------------------------------

/// 单条远程命令执行超时（秒）。防止不返回的命令（如交互式命令、tail -f）
/// 永久占用调用方；持有 SessionManager 锁的调用方超时后即可释放锁。
const EXEC_TIMEOUT_SECS: u64 = 120;

/// 通过会话命令通道执行命令。不借用 SessionManager，
/// 命令层可先短暂持锁取出通道（[`SessionManager::exec_channel`]），再在锁外调用。
pub async fn exec_via_channel(
    cmd_tx: mpsc::Sender<SessionCommand>,
    cmd: &str,
) -> Result<ExecResult> {
    let (reply_tx, reply_rx) = tokio::sync::oneshot::channel();
    cmd_tx
        .send(SessionCommand::Exec(cmd.to_string(), reply_tx))
        .await
        .map_err(|_| XkError::Other("session command channel closed".into()))?;
    match tokio::time::timeout(std::time::Duration::from_secs(EXEC_TIMEOUT_SECS), reply_rx).await {
        Ok(Ok(result)) => Ok(result),
        Ok(Err(_)) => Err(XkError::Other("exec reply dropped".into())),
        Err(_) => Err(XkError::Other(format!(
            "exec 超时（超过 {EXEC_TIMEOUT_SECS} 秒未返回），命令可能未退出"
        ))),
    }
}

/// 快照采集实现：通过命令通道逐项执行，可在 SessionManager 锁外调用
pub async fn snapshot_capture_via(
    cmd_tx: mpsc::Sender<SessionCommand>,
) -> Result<Vec<SnapshotSection>> {
    let sections = vec![
        ("system", "系统信息", "uname -a && uptime"),
        ("resources", "资源使用", "free -h && echo '---' && df -h"),
        ("packages", "软件包", "dpkg -l 2>/dev/null | tail -20 || rpm -qa 2>/dev/null | tail -20 || echo 'N/A'"),
        ("ports", "监听端口", "ss -tlnp 2>/dev/null || netstat -tlnp 2>/dev/null || echo 'N/A'"),
        ("crontab", "定时任务", "crontab -l 2>/dev/null || echo '无定时任务'"),
        ("services", "服务状态", "systemctl list-units --type=service --state=running 2>/dev/null | head -30 || echo 'N/A'"),
        ("confighash", "配置哈希", "md5sum /etc/passwd /etc/shadow /etc/ssh/sshd_config 2>/dev/null || echo 'N/A'"),
        ("users", "用户列表", "cat /etc/passwd | grep -v nologin | grep -v false"),
        ("firewall", "防火墙", "iptables -L -n 2>/dev/null || ufw status 2>/dev/null || firewall-cmd --list-all 2>/dev/null || echo '未检测到防火墙'"),
        ("docker", "Docker", "docker ps -a 2>/dev/null || echo 'Docker 未安装'"),
    ];

    let mut result = Vec::with_capacity(sections.len());
    for (key, label, cmd) in sections {
        let data = match exec_via_channel(cmd_tx.clone(), cmd).await {
            Ok(exec) => exec.stdout,
            Err(e) => format!("采集失败: {}", e),
        };
        result.push(SnapshotSection {
            key: key.to_string(),
            label: label.to_string(),
            data,
        });
    }
    Ok(result)
}

// ---------------------------------------------------------------------------
// TransferCtx：脱离 SessionManager 锁执行文件传输
// ---------------------------------------------------------------------------

/// 文件传输上下文。
///
/// 通过 [`SessionManager::transfer_ctx`] 在短暂持锁期间提取，
/// 之后的传输过程完全不占用 SessionManager 锁，
/// 保证传输期间键盘输入、终端 resize 等命令不被阻塞。
pub struct TransferCtx {
    session_id: String,
    fm: Arc<dyn FileManager>,
    event_tx: mpsc::Sender<SessionEvent>,
}

impl TransferCtx {
    /// 上传单个本地文件到远程
    pub async fn upload(
        &self,
        local: &Path,
        remote: &str,
        control: Arc<TransferControl>,
        transfer_id: Option<String>,
    ) -> Result<()> {
        let file_name = local
            .file_name()
            .map(|n| n.to_string_lossy().to_string())
            .unwrap_or_default();

        // 读取本地文件
        let data = tokio::fs::read(local)
            .await
            .map_err(|e| XkError::Io(format!("read local {}: {e}", local.display())))?;
        let bytes_total = data.len() as u64;

        // 发送开始事件
        let _ = self
            .event_tx
            .send(SessionEvent::TransferProgress {
                session_id: self.session_id.clone(),
                transfer_id: transfer_id.clone(),
                file_name: file_name.clone(),
                files_done: 0,
                files_total: 1,
                bytes_done: 0,
                bytes_total,
            })
            .await;

        // 进度中继通道：上传实现产生 (bytes_done, bytes_total) → relay 任务转发为 SessionEvent
        let (progress_tx, mut progress_rx) = mpsc::channel::<(u64, u64)>(64);
        let event_tx = self.event_tx.clone();
        let sid = self.session_id.clone();
        let tid = transfer_id.clone();
        let fname = file_name.clone();
        let relay = tokio::spawn(async move {
            while let Some((done, total)) = progress_rx.recv().await {
                let _ = event_tx
                    .send(SessionEvent::TransferProgress {
                        session_id: sid.clone(),
                        transfer_id: tid.clone(),
                        file_name: fname.clone(),
                        files_done: 0,
                        files_total: 1,
                        bytes_done: done,
                        bytes_total: total,
                    })
                    .await;
            }
        });

        let result = self
            .fm
            .upload_bytes_with_control(&data, remote, control.clone(), progress_tx)
            .await;

        // 等待 relay 任务排干剩余事件
        let _ = relay.await;

        // 若取消，不发完成事件
        if !control.is_cancelled() {
            let _ = self
                .event_tx
                .send(SessionEvent::TransferProgress {
                    session_id: self.session_id.clone(),
                    transfer_id,
                    file_name,
                    files_done: 1,
                    files_total: 1,
                    bytes_done: bytes_total,
                    bytes_total,
                })
                .await;
        }

        result
    }

    /// 下载远程文件到本地
    pub async fn download(
        &self,
        remote: &str,
        local: &Path,
        control: Arc<TransferControl>,
        transfer_id: Option<String>,
    ) -> Result<()> {
        let file_name = remote.rsplit('/').next().unwrap_or(remote).to_string();

        // 下载到 .part 临时文件，完成后改名
        let temp_path = PathBuf::from(format!("{}.part", local.display()));

        // 发送开始事件
        let _ = self
            .event_tx
            .send(SessionEvent::TransferProgress {
                session_id: self.session_id.clone(),
                transfer_id: transfer_id.clone(),
                file_name: file_name.clone(),
                files_done: 0,
                files_total: 1,
                bytes_done: 0,
                bytes_total: 0,
            })
            .await;

        // 进度中继通道：下载实现产生 (bytes_done, bytes_total) → relay 任务转发为 SessionEvent
        let (progress_tx, mut progress_rx) = mpsc::channel::<(u64, u64)>(64);
        let event_tx = self.event_tx.clone();
        let sid = self.session_id.clone();
        let tid = transfer_id.clone();
        let fname = file_name.clone();
        let relay = tokio::spawn(async move {
            while let Some((done, total)) = progress_rx.recv().await {
                let _ = event_tx
                    .send(SessionEvent::TransferProgress {
                        session_id: sid.clone(),
                        transfer_id: tid.clone(),
                        file_name: fname.clone(),
                        files_done: 0,
                        files_total: 1,
                        bytes_done: done,
                        bytes_total: total,
                    })
                    .await;
            }
        });

        let result = self
            .fm
            .download_with_control(remote, &temp_path, control.clone(), progress_tx)
            .await;

        // 等待 relay 任务排干剩余事件
        let _ = relay.await;

        match &result {
            Ok(()) if !control.is_cancelled() => {
                // 成功：删除旧文件（Windows rename 不会自动覆盖）后改名
                let _ = tokio::fs::remove_file(local).await;
                tokio::fs::rename(&temp_path, local)
                    .await
                    .map_err(|e| XkError::Io(format!("rename temp file: {e}")))?;

                let done_bytes = tokio::fs::metadata(local)
                    .await
                    .map(|m| m.len())
                    .unwrap_or(0);
                let _ = self
                    .event_tx
                    .send(SessionEvent::TransferProgress {
                        session_id: self.session_id.clone(),
                        transfer_id,
                        file_name,
                        files_done: 1,
                        files_total: 1,
                        bytes_done: done_bytes,
                        bytes_total: done_bytes,
                    })
                    .await;
            }
            _ if control.is_cancelled() => {
                // 取消：删除临时文件
                let _ = tokio::fs::remove_file(&temp_path).await;
            }
            _ => {
                // 出错：保留 .part 文件（可作为将来续传基础）
                info!(path = %temp_path.display(), "keeping .part file for potential resume");
            }
        }

        result
    }

    /// 递归下载远程目录到本地（每个文件之间响应暂停/取消）
    pub async fn download_dir(
        &self,
        remote_dir: &str,
        local_dir: &Path,
        control: Arc<TransferControl>,
        transfer_id: Option<String>,
    ) -> Result<()> {
        let fm = &self.fm;

        // 收集所有文件列表
        let mut file_list: Vec<(String, u64)> = Vec::new();
        let mut dirs_to_scan = vec![remote_dir.to_string()];
        while let Some(dir) = dirs_to_scan.pop() {
            let entries = fm.list(&dir).await?;
            for entry in entries {
                if entry.is_dir {
                    dirs_to_scan.push(entry.path.clone());
                } else {
                    file_list.push((entry.path.clone(), entry.size));
                }
            }
        }

        let files_total = file_list.len();
        let bytes_total: u64 = file_list.iter().map(|(_, s)| *s).sum();
        let mut files_done = 0usize;
        let mut bytes_done = 0u64;

        // 创建本地根目录
        tokio::fs::create_dir_all(local_dir)
            .await
            .map_err(|e| XkError::Io(format!("create local dir: {e}")))?;

        let remote_prefix = remote_dir.trim_end_matches('/');
        let prefix_len = remote_prefix.len();

        for (remote_path, size) in &file_list {
            // 暂停时在此等待，取消则直接中止（不发完成事件）
            if control.check_point().await {
                return Ok(());
            }
            // 计算相对路径
            let rel = &remote_path[prefix_len..];
            let local_path = local_dir.join(rel.trim_start_matches('/'));

            // 创建父目录
            if let Some(parent) = local_path.parent() {
                tokio::fs::create_dir_all(parent)
                    .await
                    .map_err(|e| XkError::Io(format!("create dir: {e}")))?;
            }

            // 下载文件
            fm.download(remote_path, &local_path).await?;
            files_done += 1;
            bytes_done += size;

            // 发送进度
            let file_name = remote_path
                .rsplit('/')
                .next()
                .unwrap_or(remote_path)
                .to_string();
            let _ = self
                .event_tx
                .send(SessionEvent::TransferProgress {
                    session_id: self.session_id.clone(),
                    transfer_id: transfer_id.clone(),
                    file_name,
                    files_done,
                    files_total,
                    bytes_done,
                    bytes_total,
                })
                .await;
        }

        Ok(())
    }

    /// 递归上传本地目录到远程（每个文件之间响应暂停/取消）
    pub async fn upload_dir(
        &self,
        local_dir: &Path,
        remote_dir: &str,
        control: Arc<TransferControl>,
        transfer_id: Option<String>,
    ) -> Result<()> {
        let fm = &self.fm;

        // 收集所有本地文件
        let mut file_list: Vec<(std::path::PathBuf, u64)> = Vec::new();
        let mut dirs_to_scan = vec![local_dir.to_path_buf()];
        while let Some(dir) = dirs_to_scan.pop() {
            let mut read_dir = tokio::fs::read_dir(&dir)
                .await
                .map_err(|e| XkError::Io(format!("read local dir: {e}")))?;
            while let Ok(Some(entry)) = read_dir.next_entry().await {
                let ft = entry
                    .file_type()
                    .await
                    .map_err(|e| XkError::Io(e.to_string()))?;
                if ft.is_dir() {
                    dirs_to_scan.push(entry.path());
                } else {
                    let meta = entry
                        .metadata()
                        .await
                        .map_err(|e| XkError::Io(e.to_string()))?;
                    file_list.push((entry.path(), meta.len()));
                }
            }
        }

        let files_total = file_list.len();
        let bytes_total: u64 = file_list.iter().map(|(_, s)| *s).sum();
        let mut files_done = 0usize;
        let mut bytes_done = 0u64;

        // 创建远程根目录
        let _ = fm.mkdir(remote_dir).await;

        let local_prefix = local_dir.to_string_lossy();

        for (local_path, size) in &file_list {
            // 暂停时在此等待，取消则直接中止（不发完成事件）
            if control.check_point().await {
                return Ok(());
            }
            let local_str = local_path.to_string_lossy();
            let rel = local_str
                .strip_prefix(local_prefix.as_ref())
                .unwrap_or(&local_str);
            let rel_unix = rel.replace('\\', "/");
            let remote_path = if remote_dir.ends_with('/') {
                format!("{}{}", remote_dir.trim_end_matches('/'), rel_unix)
            } else {
                format!("{}{}", remote_dir, rel_unix)
            };

            // 创建远程父目录
            if let Some(parent) = remote_path.rsplit_once('/') {
                let _ = fm.mkdir(parent.0).await;
            }

            // 上传文件
            fm.upload(local_path, &remote_path).await?;
            files_done += 1;
            bytes_done += size;

            // 发送进度
            let file_name = local_path
                .file_name()
                .map(|n| n.to_string_lossy().to_string())
                .unwrap_or_default();
            let _ = self
                .event_tx
                .send(SessionEvent::TransferProgress {
                    session_id: self.session_id.clone(),
                    transfer_id: transfer_id.clone(),
                    file_name,
                    files_done,
                    files_total,
                    bytes_done,
                    bytes_total,
                })
                .await;
        }

        Ok(())
    }
}

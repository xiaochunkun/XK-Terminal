//! UniFFI 导出层 — Android/Kotlin 绑定入口
//!
//! 所有需要暴露给移动端的类型和函数集中在此模块定义，
//! 避免 UniFFI 0.28 多 crate namespace 冲突。

use uniffi;

// ── 错误类型 ──

/// 移动端统一错误（flat enum，Kotlin 侧只看 variant 名 + message 字符串）
#[derive(Debug, Clone, uniffi::Error, thiserror::Error)]
#[uniffi(flat_error)]
pub enum MobileError {
    #[error("{msg}")]
    Connection { msg: String },
    #[error("{msg}")]
    Auth { msg: String },
    #[error("{msg}")]
    Session { msg: String },
    #[error("{msg}")]
    Storage { msg: String },
    #[error("{msg}")]
    Io { msg: String },
    #[error("{msg}")]
    Other { msg: String },
}

impl From<xk_protocol::XkError> for MobileError {
    fn from(e: xk_protocol::XkError) -> Self {
        use xk_protocol::XkError::*;
        match e {
            ConnectionTimeout { .. } | ConnectionRefused { .. } | HostKeyVerifyFailed { .. } => {
                MobileError::Connection { msg: e.to_string() }
            }
            AuthFailed { .. } => MobileError::Auth { msg: e.to_string() },
            SessionNotFound(_) | ChannelError { .. } => {
                MobileError::Session { msg: e.to_string() }
            }
            Storage(_) | SecretStoreError { .. } => MobileError::Storage { msg: e.to_string() },
            Io(_) | FileNotFound { .. } | PermissionDenied { .. } => {
                MobileError::Io { msg: e.to_string() }
            }
            _ => MobileError::Other { msg: e.to_string() },
        }
    }
}

// ── SecretStore 回调接口 ──

/// 移动端密钥存储回调（Kotlin 实现 → Rust 调用）
#[uniffi::export(callback_interface)]
pub trait MobileSecretStore: Send + Sync {
    fn get(&self, key: String) -> Result<Option<String>, MobileError>;
    fn set(&self, key: String, value: String) -> Result<(), MobileError>;
    fn delete(&self, key: String) -> Result<(), MobileError>;
}

/// 适配器：将 MobileSecretStore 包装为 xk_storage::SecretStore
pub(crate) struct SecretStoreAdapter {
    inner: Box<dyn MobileSecretStore>,
}

impl SecretStoreAdapter {
    pub fn new(store: Box<dyn MobileSecretStore>) -> Self {
        Self { inner: store }
    }
}

impl xk_storage::SecretStore for SecretStoreAdapter {
    fn get(&self, key: String) -> Result<Option<String>, xk_protocol::XkError> {
        self.inner.get(key).map_err(|e| xk_protocol::XkError::SecretStoreError {
            reason: e.to_string(),
        })
    }

    fn set(&self, key: String, value: String) -> Result<(), xk_protocol::XkError> {
        self.inner.set(key, value).map_err(|e| xk_protocol::XkError::SecretStoreError {
            reason: e.to_string(),
        })
    }

    fn delete(&self, key: String) -> Result<(), xk_protocol::XkError> {
        self.inner.delete(key).map_err(|e| xk_protocol::XkError::SecretStoreError {
            reason: e.to_string(),
        })
    }
}

// ── 协议/认证/连接配置 ──

/// 移动端支持的协议
#[derive(Debug, Clone, uniffi::Enum)]
pub enum MobileProtocol {
    Ssh,
    Telnet,
    Ftp,
}

impl From<MobileProtocol> for xk_protocol::Protocol {
    fn from(p: MobileProtocol) -> Self {
        match p {
            MobileProtocol::Ssh => xk_protocol::Protocol::Ssh,
            MobileProtocol::Telnet => xk_protocol::Protocol::Telnet,
            MobileProtocol::Ftp => xk_protocol::Protocol::Ftp,
        }
    }
}

/// 认证方式
#[derive(Debug, Clone, uniffi::Enum)]
pub enum MobileAuthMethod {
    Password { password: String },
    Key { private_key_path: String, passphrase: Option<String> },
    None,
}

/// 简化的连接配置（Kotlin → Rust）
#[derive(Debug, Clone, uniffi::Record)]
pub struct MobileConnectionConfig {
    pub name: String,
    pub protocol: MobileProtocol,
    pub host: String,
    pub port: u16,
    pub username: String,
    pub auth: MobileAuthMethod,
    pub use_tls: bool,
}

impl MobileConnectionConfig {
    fn to_internal(&self) -> xk_protocol::ConnectionConfig {
        let auth_ref = match &self.auth {
            MobileAuthMethod::Password { password } => format!("password:{}", password),
            MobileAuthMethod::Key { private_key_path, passphrase } => {
                match passphrase {
                    Some(pp) => format!("key:{}:{}", private_key_path, pp),
                    None => format!("key:{}", private_key_path),
                }
            }
            MobileAuthMethod::None => String::new(),
        };
        xk_protocol::ConnectionConfig {
            id: String::new(),
            name: self.name.clone(),
            protocol: self.protocol.clone().into(),
            host: self.host.clone(),
            port: self.port,
            username: self.username.clone(),
            auth_ref,
            group_id: None,
            tag_color: None,
            jump_host: None,
            tunnels: Vec::new(),
            forward_agent: false,
            use_tls: self.use_tls,
            created_at: 0,
            updated_at: 0,
        }
    }
}

// ── 会话事件回调 ──

/// 会话事件回调（Rust → Kotlin）
#[uniffi::export(callback_interface)]
pub trait MobileSessionCallback: Send + Sync {
    fn on_data(&self, session_id: String, data: Vec<u8>);
    fn on_state_changed(&self, session_id: String, state: String);
    fn on_closed(&self, session_id: String);
}

// ── SessionManager 包装 ──

use std::sync::Arc;
use tokio::sync::Mutex;

/// 移动端 SessionManager（UniFFI Object）
#[derive(uniffi::Object)]
pub struct MobileSessionManager {
    inner: Mutex<crate::SessionManager>,
    runtime: tokio::runtime::Runtime,
    callback: Arc<Box<dyn MobileSessionCallback>>,
}

#[uniffi::export]
impl MobileSessionManager {
    /// 创建 SessionManager
    ///
    /// - config_dir: 应用数据目录路径（Android: context.filesDir）
    /// - secret_store: Kotlin 实现的密钥存储
    /// - callback: 会话事件回调
    #[uniffi::constructor]
    pub fn new(
        config_dir: String,
        secret_store: Box<dyn MobileSecretStore>,
        callback: Box<dyn MobileSessionCallback>,
    ) -> Arc<Self> {
        let runtime = tokio::runtime::Builder::new_multi_thread()
            .worker_threads(2)
            .enable_all()
            .build()
            .expect("failed to create tokio runtime");

        let storage = Arc::new(xk_storage::StorageService::new(
            std::path::PathBuf::from(&config_dir),
        ));
        let secrets: Arc<dyn xk_storage::SecretStore> =
            Arc::new(SecretStoreAdapter::new(secret_store));

        let callback = Arc::new(callback);
        let cb = callback.clone();

        // 创建事件通道
        let (event_tx, mut event_rx) = tokio::sync::mpsc::channel(256);

        let manager = crate::SessionManager::new(event_tx, storage, secrets);

        // 后台 task：转发事件到回调
        runtime.spawn(async move {
            while let Some(event) = event_rx.recv().await {
                match event {
                    xk_protocol::SessionEvent::Data(id, data) => {
                        cb.on_data(id, data);
                    }
                    xk_protocol::SessionEvent::StateChanged(id, state) => {
                        let s = format!("{:?}", state);
                        cb.on_state_changed(id, s);
                    }
                    xk_protocol::SessionEvent::Closed(id) => {
                        cb.on_closed(id);
                    }
                    _ => {} // TransferProgress, HostKeyVerify 暂不转发
                }
            }
        });

        Arc::new(Self {
            inner: Mutex::new(manager),
            runtime,
            callback,
        })
    }

    /// 创建新连接，返回 session_id
    pub async fn connect(&self, config: MobileConnectionConfig) -> Result<String, MobileError> {
        let internal_config = config.to_internal();
        let mut mgr = self.inner.lock().await;
        mgr.connect(internal_config).await.map_err(MobileError::from)
    }

    /// 向会话写入数据
    pub async fn write(&self, session_id: String, data: Vec<u8>) -> Result<(), MobileError> {
        let mgr = self.inner.lock().await;
        mgr.write(&session_id, data).await.map_err(MobileError::from)
    }

    /// 调整终端大小
    pub async fn resize(
        &self,
        session_id: String,
        cols: u16,
        rows: u16,
    ) -> Result<(), MobileError> {
        let mgr = self.inner.lock().await;
        mgr.resize(&session_id, cols, rows).await.map_err(MobileError::from)
    }

    /// 断开会话
    pub async fn disconnect(&self, session_id: String) -> Result<(), MobileError> {
        let mut mgr = self.inner.lock().await;
        mgr.disconnect(&session_id).await.map_err(MobileError::from)
    }

    /// 活跃会话数
    pub async fn session_count(&self) -> u32 {
        let mgr = self.inner.lock().await;
        mgr.session_count() as u32
    }

    // ── 连接 CRUD ──

    /// 列出所有保存的连接
    pub fn list_connections(&self) -> Result<Vec<MobileSavedConnection>, MobileError> {
        let mgr = self.runtime.block_on(self.inner.lock());
        let conns = mgr.storage().load_connections().map_err(MobileError::from)?;
        Ok(conns.into_iter().map(MobileSavedConnection::from).collect())
    }

    /// 保存连接配置（新建或更新）
    pub fn save_connection(&self, conn: MobileSavedConnection, password: Option<String>) -> Result<(), MobileError> {
        let mgr = self.runtime.block_on(self.inner.lock());
        let now = chrono::Utc::now().timestamp();
        let existing = mgr
            .storage()
            .load_connections()
            .map_err(MobileError::from)?
            .into_iter()
            .find(|saved| saved.id == conn.id);

        let auth_ref = if let Some(pwd) = password.as_ref().filter(|pwd| !pwd.is_empty()) {
            let key = format!("{}_pwd", conn.id);
            mgr.secrets()
                .set(key.clone(), pwd.clone())
                .map_err(MobileError::from)?;
            key
        } else {
            existing
                .as_ref()
                .map(|saved| saved.auth_ref.clone())
                .unwrap_or_default()
        };

        let internal = xk_protocol::ConnectionConfig {
            id: conn.id.clone(),
            name: conn.name.clone(),
            protocol: conn.protocol.clone().into(),
            host: conn.host.clone(),
            port: conn.port,
            username: conn.username.clone(),
            auth_ref,
            group_id: conn.group_id.clone(),
            tag_color: conn.tag_color,
            jump_host: None,
            tunnels: Vec::new(),
            forward_agent: false,
            use_tls: false,
            created_at: existing.as_ref().map(|saved| saved.created_at).unwrap_or(now),
            updated_at: now,
        };

        mgr.storage().save_connection(internal).map_err(MobileError::from)
    }

    /// 删除连接
    pub fn delete_connection(&self, id: String) -> Result<(), MobileError> {
        let mgr = self.runtime.block_on(self.inner.lock());
        let existing = mgr
            .storage()
            .load_connections()
            .map_err(MobileError::from)?
            .into_iter()
            .find(|saved| saved.id == id);
        if let Some(saved) = existing {
            if !saved.auth_ref.is_empty() {
                mgr.secrets()
                    .delete(saved.auth_ref)
                    .map_err(MobileError::from)?;
            }
        }
        mgr.storage().delete_connection(&id).map_err(MobileError::from)
    }

    /// 使用保存的连接配置创建会话
    pub async fn connect_saved(&self, id: String, password: String) -> Result<String, MobileError> {
        let mut mgr = self.inner.lock().await;
        let conns = mgr.storage().load_connections().map_err(MobileError::from)?;
        let saved = conns.iter().find(|c| c.id == id)
            .ok_or_else(|| MobileError::Other { msg: format!("connection not found: {}", id) })?;

        let mut config = saved.clone();
        // 注入密码到 auth_ref（直传格式）
        if !password.is_empty() {
            config.auth_ref = format!("password:{}", password);
        }

        mgr.connect(config).await.map_err(MobileError::from)
    }

    // ── SFTP 文件管理 ──

    /// 初始化 SSH 会话的 SFTP 子系统
    pub async fn init_sftp(&self, session_id: String) -> Result<(), MobileError> {
        let mut mgr = self.inner.lock().await;
        mgr.init_sftp(&session_id).await.map_err(MobileError::from)
    }

    /// 列出目录内容
    pub async fn file_list(&self, session_id: String, path: String) -> Result<Vec<MobileFileEntry>, MobileError> {
        let mgr = self.inner.lock().await;
        let entries = mgr.file_list(&session_id, &path).await.map_err(MobileError::from)?;
        Ok(entries.into_iter().map(MobileFileEntry::from).collect())
    }

    /// 创建目录
    pub async fn file_mkdir(&self, session_id: String, path: String) -> Result<(), MobileError> {
        let mgr = self.inner.lock().await;
        mgr.file_mkdir(&session_id, &path).await.map_err(MobileError::from)
    }

    /// 删除文件/目录
    pub async fn file_delete(&self, session_id: String, path: String, is_dir: bool) -> Result<(), MobileError> {
        let mgr = self.inner.lock().await;
        mgr.file_delete(&session_id, &path, is_dir).await.map_err(MobileError::from)
    }

    /// 重命名
    pub async fn file_rename(&self, session_id: String, old_path: String, new_path: String) -> Result<(), MobileError> {
        let mgr = self.inner.lock().await;
        mgr.file_rename(&session_id, &old_path, &new_path).await.map_err(MobileError::from)
    }

    /// 读取文本文件
    pub async fn file_read(&self, session_id: String, path: String) -> Result<String, MobileError> {
        let mgr = self.inner.lock().await;
        mgr.file_read(&session_id, &path).await.map_err(MobileError::from)
    }

    /// 写入文本文件
    pub async fn file_write(&self, session_id: String, path: String, content: String) -> Result<(), MobileError> {
        let mgr = self.inner.lock().await;
        mgr.file_write(&session_id, &path, &content).await.map_err(MobileError::from)
    }

    /// 上传文件（本地路径 → 远程路径）
    pub async fn file_upload(&self, session_id: String, local_path: String, remote_path: String) -> Result<(), MobileError> {
        let mgr = self.inner.lock().await;
        let control = std::sync::Arc::new(xk_protocol::TransferControl::new());
        mgr.file_upload(&session_id, std::path::Path::new(&local_path), &remote_path, control, None).await.map_err(MobileError::from)
    }

    /// 下载文件（远程路径 → 本地路径）
    pub async fn file_download(&self, session_id: String, remote_path: String, local_path: String) -> Result<(), MobileError> {
        let mgr = self.inner.lock().await;
        let control = std::sync::Arc::new(xk_protocol::TransferControl::new());
        mgr.file_download(&session_id, &remote_path, std::path::Path::new(&local_path), control, None).await.map_err(MobileError::from)
    }
}

// ── 连接记录（展示用） ──

/// 保存的连接配置（Kotlin 侧展示 + CRUD）
#[derive(Debug, Clone, uniffi::Record)]
pub struct MobileSavedConnection {
    pub id: String,
    pub name: String,
    pub protocol: MobileProtocol,
    pub host: String,
    pub port: u16,
    pub username: String,
    pub group_id: Option<String>,
    pub tag_color: Option<u8>,
}

impl From<xk_protocol::ConnectionConfig> for MobileSavedConnection {
    fn from(c: xk_protocol::ConnectionConfig) -> Self {
        let protocol = match c.protocol {
            xk_protocol::Protocol::Ssh => MobileProtocol::Ssh,
            xk_protocol::Protocol::Telnet => MobileProtocol::Telnet,
            xk_protocol::Protocol::Ftp => MobileProtocol::Ftp,
            _ => MobileProtocol::Ssh,
        };
        Self {
            id: c.id,
            name: c.name,
            protocol,
            host: c.host,
            port: c.port,
            username: c.username,
            group_id: c.group_id,
            tag_color: c.tag_color,
        }
    }
}

// ── 文件条目 ──

/// SFTP/FTP 文件条目
#[derive(Debug, Clone, uniffi::Record)]
pub struct MobileFileEntry {
    pub name: String,
    pub path: String,
    pub is_dir: bool,
    pub size: u64,
    pub permissions: Option<String>,
    pub modified: Option<i64>,
}

impl From<xk_protocol::FileEntry> for MobileFileEntry {
    fn from(e: xk_protocol::FileEntry) -> Self {
        Self {
            name: e.name,
            path: e.path,
            is_dir: e.is_dir,
            size: e.size,
            permissions: e.permissions,
            modified: e.modified,
        }
    }
}

// ── AI 聊天 ──

/// AI 聊天消息
#[derive(Debug, Clone, uniffi::Record)]
pub struct MobileChatMessage {
    pub role: String,     // "system" | "user" | "assistant" | "tool"
    pub content: String,
}

/// AI 配置
#[derive(Debug, Clone, uniffi::Record)]
pub struct MobileAiConfig {
    pub endpoint: String,
    pub model: String,
    pub api_key: String,
    pub max_tokens: u32,
    pub temperature: f32,
}

/// AI 响应
#[derive(Debug, Clone, uniffi::Record)]
pub struct MobileAiResponse {
    pub content: String,
    pub tool_calls_json: Option<String>,  // JSON 序列化的 tool_calls
}

// AI 方法添加到 MobileSessionManager
#[uniffi::export]
impl MobileSessionManager {
    /// AI 聊天（简化版：不含 Tool Use）
    pub async fn ai_chat(
        &self,
        config: MobileAiConfig,
        messages: Vec<MobileChatMessage>,
    ) -> Result<MobileAiResponse, MobileError> {
        let mgr = self.inner.lock().await;

        let ai_config = xk_protocol::AiConfig {
            endpoint: config.endpoint,
            model: config.model,
            api_key_ref: String::new(),
            max_tokens: config.max_tokens,
            temperature: config.temperature,
        };

        let msgs: Vec<xk_protocol::ChatMessage> = messages.iter().map(|m| {
            let role = match m.role.as_str() {
                "system" => xk_protocol::Role::System,
                "assistant" => xk_protocol::Role::Assistant,
                "tool" => xk_protocol::Role::Tool,
                _ => xk_protocol::Role::User,
            };
            xk_protocol::ChatMessage {
                role,
                content: Some(m.content.clone()),
                reasoning_content: None,
                tool_calls: None,
                tool_call_id: None,
            }
        }).collect();

        let resp = mgr.ai_chat(&ai_config, &config.api_key, msgs, None)
            .await.map_err(MobileError::from)?;

        let tool_calls_json = resp.tool_calls.as_ref().map(|tc| {
            serde_json::to_string(tc).unwrap_or_default()
        });

        Ok(MobileAiResponse {
            content: resp.content.unwrap_or_default(),
            tool_calls_json,
        })
    }

    /// 在 SSH 会话上执行命令（AI Tool Use 用）
    pub async fn exec(&self, session_id: String, command: String) -> Result<String, MobileError> {
        let mgr = self.inner.lock().await;
        let result = mgr.exec(&session_id, &command).await.map_err(MobileError::from)?;
        Ok(format!("{}\n{}", result.stdout, result.stderr).trim().to_string())
    }
}

// ── 验证函数 ──

/// 最小验证：返回 Rust 核心版本字符串
#[uniffi::export]
pub fn xk_core_version() -> String {
    env!("CARGO_PKG_VERSION").to_string()
}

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
}

// ── 验证函数 ──

/// 最小验证：返回 Rust 核心版本字符串
#[uniffi::export]
pub fn xk_core_version() -> String {
    env!("CARGO_PKG_VERSION").to_string()
}

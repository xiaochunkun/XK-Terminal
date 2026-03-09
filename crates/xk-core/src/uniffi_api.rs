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

// ── 验证函数 ──

/// 最小验证：返回 Rust 核心版本字符串
#[uniffi::export]
pub fn xk_core_version() -> String {
    env!("CARGO_PKG_VERSION").to_string()
}

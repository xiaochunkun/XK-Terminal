//! XK-Terminal 统一错误类型

use thiserror::Error;

/// 全局错误类型
#[derive(Error, Debug, Clone)]
pub enum XkError {
    // ── 连接错误 ──

    #[error("connection timeout: {host}:{port}")]
    ConnectionTimeout { host: String, port: u16 },

    #[error("connection refused: {host}:{port}")]
    ConnectionRefused { host: String, port: u16 },

    #[error("host key verification failed: {host}")]
    HostKeyVerifyFailed { host: String },

    // ── 认证错误 ──

    #[error("auth failed: {reason}")]
    AuthFailed { reason: String },

    // ── 会话错误 ──

    #[error("session not found: {0}")]
    SessionNotFound(String),

    #[error("channel error: {reason}")]
    ChannelError { reason: String },

    // ── 存储/密钥链错误 ──

    #[error("storage error: {0}")]
    Storage(String),

    #[error("secret store error: {reason}")]
    SecretStoreError { reason: String },

    // ── 文件错误 ──

    #[error("file not found: {path}")]
    FileNotFound { path: String },

    #[error("io error: {0}")]
    Io(String),

    // ── 文件管理器错误（SFTP / FTP）──

    #[error("sftp error: {reason}")]
    SftpError { reason: String },

    #[error("ftp error: {reason}")]
    FtpError { reason: String },

    #[error("file manager not initialized for session {session_id}")]
    FileManagerNotReady { session_id: String },

    #[error("remote path not found: {path}")]
    RemotePathNotFound { path: String },

    #[error("permission denied: {path}")]
    PermissionDenied { path: String },

    #[error("transfer failed: {reason}")]
    TransferFailed { reason: String },

    #[error("transfer cancelled")]
    TransferCancelled,

    // ── 其他 ──

    #[error("{0}")]
    Other(String),
}

impl From<std::io::Error> for XkError {
    fn from(e: std::io::Error) -> Self {
        XkError::Io(e.to_string())
    }
}

/// 便捷 Result 别名
pub type Result<T> = std::result::Result<T, XkError>;

//! 错误类型转换：XkError → napi::Error

use napi::Status;

/// 将 xk_protocol::XkError 转换为 napi::Error
/// 错误码通过 reason 字段前缀区分类别，ArkTS 侧可解析
pub fn to_napi_error(e: xk_protocol::XkError) -> napi::Error {
    use xk_protocol::XkError::*;

    let (code, msg) = match &e {
        ConnectionTimeout { .. } | ConnectionRefused { .. } | HostKeyVerifyFailed { .. } => {
            ("CONNECTION", e.to_string())
        }
        AuthFailed { .. } => ("AUTH", e.to_string()),
        SessionNotFound(_) | ChannelError { .. } => ("SESSION", e.to_string()),
        Storage(_) | SecretStoreError { .. } => ("STORAGE", e.to_string()),
        Io(_) | FileNotFound { .. } | PermissionDenied { .. } => ("IO", e.to_string()),
        SftpError { .. } | FileManagerNotReady { .. } => ("SFTP", e.to_string()),
        _ => ("OTHER", e.to_string()),
    };

    napi::Error::new(Status::GenericFailure, format!("[{}] {}", code, msg))
}

/// 便捷 trait：为 Result<T, XkError> 添加 .to_napi() 转换
pub trait IntoNapiResult<T> {
    fn to_napi(self) -> napi::Result<T>;
}

impl<T> IntoNapiResult<T> for std::result::Result<T, xk_protocol::XkError> {
    fn to_napi(self) -> napi::Result<T> {
        self.map_err(to_napi_error)
    }
}

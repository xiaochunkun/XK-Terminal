//! SSH 认证辅助函数（密码 / 密钥）

use std::path::Path;
use std::sync::Arc;

use russh::keys::load_secret_key;
use tracing::{debug, warn};

use xk_protocol::{AuthMethod, XkError};

use crate::host_key::{DisconnectKind, normalize_disconnect_reason};


fn classify_auth_error(auth: &AuthMethod, error: &XkError) -> DisconnectKind {

    match (auth, error) {
        (AuthMethod::Password { .. }, XkError::AuthFailed { reason }) => {
            let lower = reason.to_ascii_lowercase();
            if lower.contains("incorrect password") || lower.contains("username") {
                DisconnectKind::AuthPasswordRejected
            } else {
                DisconnectKind::AuthPasswordError
            }
        }
        (AuthMethod::Key { .. }, XkError::FileNotFound { .. }) => DisconnectKind::AuthKeyFileMissing,
        (AuthMethod::Key { .. }, XkError::AuthFailed { reason }) => {
            let lower = reason.to_ascii_lowercase();
            if lower.contains("decrypt") || lower.contains("passphrase") {
                DisconnectKind::AuthKeyDecryptFailed
            } else if lower.contains("load private key") {
                DisconnectKind::AuthKeyLoadFailed
            } else if lower.contains("rejected the key") {
                DisconnectKind::AuthKeyRejected
            } else {
                DisconnectKind::AuthKeyError
            }
        }
        _ => DisconnectKind::AuthFailed,
    }
}

fn log_auth_failure(username: &str, auth: &AuthMethod, error: &XkError) {
    warn!(
        username = %username,
        disconnect_kind = classify_auth_error(auth, error).as_str(),
        source = "ssh_authenticate",
        user_initiated = false,
        reason = %normalize_disconnect_reason(&error.to_string()),
        auth_method = match auth {
            AuthMethod::Password { .. } => "password",
            AuthMethod::Key { .. } => "key",
            AuthMethod::None => "none",
        },
        "SSH authentication failed"
    );
}




/// 从 AuthMethod 执行认证，返回是否成功

pub async fn authenticate(
    session: &mut russh::client::Handle<super::host_key::SshClientHandler>,
    username: &str,
    auth: &AuthMethod,
) -> xk_protocol::Result<()> {
    let result = match auth {
        AuthMethod::Password { password } => {
            authenticate_password(session, username, password).await
        }
        AuthMethod::Key {
            private_key_path,
            passphrase,
        } => {
            authenticate_key(session, username, private_key_path, passphrase.as_deref()).await
        }
        AuthMethod::None => Err(XkError::AuthFailed {
            reason: "no auth method specified".into(),
        }),
    };

    if let Err(error) = &result {
        log_auth_failure(username, auth, error);
    }



    result
}


/// 密码认证
pub async fn authenticate_password(
    session: &mut russh::client::Handle<super::host_key::SshClientHandler>,
    username: &str,
    password: &str,
) -> xk_protocol::Result<()> {
    debug!(username = %username, auth_method = "password", source = "ssh_authenticate_password_start", "authenticating with password");



    let auth_ok = session
        .authenticate_password(username, password)
        .await
        .map_err(|e| XkError::AuthFailed {
            reason: format!("password auth error: {e}"),
        })?;

    if !auth_ok {
        return Err(XkError::AuthFailed {
            reason: "incorrect password or username".into(),
        });
    }

    Ok(())
}

/// 密钥认证
pub async fn authenticate_key(
    session: &mut russh::client::Handle<super::host_key::SshClientHandler>,
    username: &str,
    private_key_path: &str,
    passphrase: Option<&str>,
) -> xk_protocol::Result<()> {
    debug!(username = %username, auth_method = "key", key = %private_key_path, source = "ssh_authenticate_key_start", "authenticating with key");



    let path = Path::new(private_key_path);
    if !path.exists() {
        return Err(XkError::FileNotFound {
            path: private_key_path.to_string(),
        });
    }

    let key = load_private_key(private_key_path, passphrase)?;

    let auth_ok = session
        .authenticate_publickey(username, Arc::new(key))
        .await
        .map_err(|e| XkError::AuthFailed {
            reason: format!("key auth error: {e}"),
        })?;

    if !auth_ok {
        return Err(XkError::AuthFailed {
            reason: "server rejected the key".into(),
        });
    }

    Ok(())
}

/// 加载私钥文件（支持加密密钥 + 口令解密）
fn load_private_key(
    path: &str,
    passphrase: Option<&str>,
) -> xk_protocol::Result<russh::keys::PrivateKey> {
    let secret = load_secret_key(path, passphrase).map_err(|e| {
        if e.to_string().contains("decrypt") || e.to_string().contains("passphrase") {
            XkError::AuthFailed {
                reason: format!("failed to decrypt private key (wrong passphrase?): {e}"),
            }
        } else {
            XkError::AuthFailed {
                reason: format!("failed to load private key: {e}"),
            }
        }
    })?;

    Ok(secret)
}

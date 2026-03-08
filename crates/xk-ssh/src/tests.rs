//! xk-ssh 单元测试与集成测试

#[cfg(test)]
mod tests {
    use tokio::sync::mpsc;
    use xk_protocol::{AuthMethod, ConnectionConfig, Protocol, SessionEvent};

    use crate::session::SshSession;

    /// 构建测试用 ConnectionConfig
    fn test_config(auth_ref: &str) -> ConnectionConfig {
        ConnectionConfig {
            id: "test-session-1".into(),
            name: "Test SSH".into(),
            protocol: Protocol::Ssh,
            host: "127.0.0.1".into(),
            port: 2222,
            username: "testuser".into(),
            auth_ref: auth_ref.into(),
            group_id: None,
            tag_color: None,
            jump_host: None,
            tunnels: vec![],
            created_at: 0,
            updated_at: 0,
        }
    }

    #[test]
    fn test_resolve_auth_password() {
        let config = test_config("password:secret123");
        let auth = crate::session::resolve_auth_from_config(&config);
        match auth {
            AuthMethod::Password { password } => assert_eq!(password, "secret123"),
            _ => panic!("expected Password auth"),
        }
    }

    #[test]
    fn test_resolve_auth_key() {
        let config = test_config("key:/home/user/.ssh/id_rsa:mypass");
        let auth = crate::session::resolve_auth_from_config(&config);
        match auth {
            AuthMethod::Key {
                private_key_path,
                passphrase,
            } => {
                assert_eq!(private_key_path, "/home/user/.ssh/id_rsa");
                assert_eq!(passphrase, Some("mypass".to_string()));
            }
            _ => panic!("expected Key auth"),
        }
    }

    #[test]
    fn test_resolve_auth_key_no_passphrase() {
        let config = test_config("key:/home/user/.ssh/id_ed25519");
        let auth = crate::session::resolve_auth_from_config(&config);
        match auth {
            AuthMethod::Key {
                private_key_path,
                passphrase,
            } => {
                assert_eq!(private_key_path, "/home/user/.ssh/id_ed25519");
                assert_eq!(passphrase, None);
            }
            _ => panic!("expected Key auth"),
        }
    }

    #[test]
    fn test_resolve_auth_none() {
        let config = test_config("some_ref_id");
        let auth = crate::session::resolve_auth_from_config(&config);
        matches!(auth, AuthMethod::None);
    }

    /// 集成测试：SSH 密码认证连接（需要可访问的 SSH 服务器）
    #[tokio::test]
    #[ignore]
    async fn test_ssh_password_connect() {
        use xk_protocol::TerminalSession;

        let (event_tx, mut event_rx) = mpsc::channel::<SessionEvent>(100);
        let config = test_config("password:password123");

        let cmd_tx = SshSession::connect(&config, event_tx).await.unwrap();

        // 验证收到 Connected 状态
        while let Some(event) = event_rx.recv().await {
            match event {
                SessionEvent::StateChanged(_, xk_protocol::SessionState::Connected) => break,
                SessionEvent::StateChanged(_, xk_protocol::SessionState::Error(e)) => {
                    panic!("connection error: {e}");
                }
                _ => {}
            }
        }

        // 发送 whoami 命令
        cmd_tx
            .send(xk_protocol::SessionCommand::Write(b"whoami\n".to_vec()))
            .await
            .unwrap();

        // 断开
        cmd_tx
            .send(xk_protocol::SessionCommand::Disconnect)
            .await
            .unwrap();
    }
}

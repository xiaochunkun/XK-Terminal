//! xk-ssh 单元测试与集成测试

#[cfg(test)]
mod tests {
    use tokio::sync::mpsc;
    use std::time::Duration;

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
            forward_agent: false,
            use_tls: false,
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

    #[test]
    fn test_build_ssh_client_config_enables_keepalive() {
        let config = crate::session::build_ssh_client_config();
        assert_eq!(config.keepalive_interval, Some(Duration::from_secs(30)));
        assert_eq!(config.keepalive_max, 3);
    }

    #[test]
    fn test_close_event_gate_only_emits_closed_once() {
        let gate = crate::host_key::CloseEventGate::default();

        assert!(gate.take_closed_event_slot());
        assert!(!gate.take_closed_event_slot());
    }

    #[test]
    fn test_disconnect_kind_strings_are_stable() {
        use crate::host_key::DisconnectKind;

        assert_eq!(DisconnectKind::UserRequested.as_str(), "user_requested");
        assert_eq!(DisconnectKind::RemoteDisconnected.as_str(), "remote_disconnected");
        assert_eq!(DisconnectKind::ChannelWriteFailed.as_str(), "channel_write_failed");
        assert_eq!(DisconnectKind::CommandChannelClosed.as_str(), "command_channel_closed");
        assert_eq!(DisconnectKind::ConnectFailed.as_str(), "connect_failed");
        assert_eq!(DisconnectKind::ConnectTimedOut.as_str(), "connect_timed_out");
        assert_eq!(DisconnectKind::AuthFailed.as_str(), "auth_failed");
        assert_eq!(DisconnectKind::AuthPasswordRejected.as_str(), "auth_password_rejected");
        assert_eq!(DisconnectKind::AuthPasswordError.as_str(), "auth_password_error");
        assert_eq!(DisconnectKind::AuthKeyRejected.as_str(), "auth_key_rejected");
        assert_eq!(DisconnectKind::AuthKeyError.as_str(), "auth_key_error");
        assert_eq!(DisconnectKind::AuthKeyFileMissing.as_str(), "auth_key_file_missing");
        assert_eq!(DisconnectKind::AuthKeyLoadFailed.as_str(), "auth_key_load_failed");
        assert_eq!(DisconnectKind::AuthKeyDecryptFailed.as_str(), "auth_key_decrypt_failed");
        assert_eq!(DisconnectKind::HostKeyUnknown.as_str(), "host_key_unknown");
        assert_eq!(DisconnectKind::HostKeyMismatch.as_str(), "host_key_mismatch");
        assert_eq!(DisconnectKind::HostKeyRejected.as_str(), "host_key_rejected");
        assert_eq!(DisconnectKind::HostKeyConfirmTimedOut.as_str(), "host_key_confirm_timed_out");
        assert_eq!(DisconnectKind::HostKeyConfirmChannelDropped.as_str(), "host_key_confirm_channel_dropped");
        assert_eq!(DisconnectKind::JumpHostConnectFailed.as_str(), "jump_host_connect_failed");
        assert_eq!(DisconnectKind::JumpHostAuthFailed.as_str(), "jump_host_auth_failed");
        assert_eq!(DisconnectKind::JumpHostChannelOpenFailed.as_str(), "jump_host_channel_open_failed");
        assert_eq!(DisconnectKind::ChannelOpenFailed.as_str(), "channel_open_failed");
        assert_eq!(DisconnectKind::PtyRequestFailed.as_str(), "pty_request_failed");
        assert_eq!(DisconnectKind::ShellRequestFailed.as_str(), "shell_request_failed");
    }

    #[test]
    fn test_normalize_disconnect_reason_trims_and_flattens_whitespace() {
        let reason = crate::host_key::normalize_disconnect_reason(
            "  channel write failed\nconnection reset by peer\t ",
        );

        assert_eq!(reason, "channel write failed | connection reset by peer");
    }

    #[test]
    fn test_append_capped_accumulates_below_limit() {
        use crate::session::append_capped;

        let mut buf = Vec::new();
        let mut truncated = false;

        append_capped(&mut buf, b"hello ", &mut truncated);
        append_capped(&mut buf, b"world", &mut truncated);

        assert_eq!(buf, b"hello world");
        assert!(!truncated);
    }

    #[test]
    fn test_append_capped_stops_at_limit() {
        use crate::session::{append_capped, EXEC_OUTPUT_LIMIT};

        let mut buf = Vec::new();
        let mut truncated = false;

        // 单块就超过上限：只保留到上限并置位截断标记
        append_capped(&mut buf, &vec![b'x'; EXEC_OUTPUT_LIMIT + 4096], &mut truncated);

        assert_eq!(buf.len(), EXEC_OUTPUT_LIMIT);
        assert!(truncated);
    }

    #[test]
    fn test_append_capped_ignores_data_after_truncation() {
        use crate::session::{append_capped, EXEC_OUTPUT_LIMIT};

        let mut buf = Vec::new();
        let mut truncated = false;

        // 分多块累积到超限，之后的数据必须全部丢弃且长度不再增长
        append_capped(&mut buf, &vec![b'a'; EXEC_OUTPUT_LIMIT - 1], &mut truncated);
        assert!(!truncated);

        append_capped(&mut buf, b"bb", &mut truncated);
        assert_eq!(buf.len(), EXEC_OUTPUT_LIMIT);
        assert!(truncated);

        append_capped(&mut buf, &vec![b'c'; 8192], &mut truncated);
        assert_eq!(buf.len(), EXEC_OUTPUT_LIMIT);
        assert!(!buf.contains(&b'c'));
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

//! xk-core 单元测试
//!
//! 测试 SessionManager 的核心逻辑，不依赖真实网络连接。
//! 使用临时目录 + PlainTextSecretStore 验证状态机行为。

#[cfg(test)]
mod manager_tests {
    use std::sync::Arc;

    use tempfile::TempDir;
    use tokio::sync::mpsc;
    use xk_protocol::{ConnectionConfig, Protocol, SessionEvent, XkError};


    use xk_storage::{PlainTextSecretStore, StorageService};

    // ─── 辅助函数 ───────────────────────────────────────────────────────────

    fn make_manager() -> (
        crate::manager::SessionManager,
        mpsc::Receiver<SessionEvent>,
        TempDir, // 保持 TempDir 存活，防止临时目录被删除
    ) {
        let tmp = TempDir::new().expect("failed to create temp dir");
        let (event_tx, event_rx) = mpsc::channel(64);
        let storage = Arc::new(StorageService::new(tmp.path().to_path_buf()));
        let secrets: Arc<dyn xk_storage::SecretStore> =
            Arc::new(PlainTextSecretStore::new(&tmp.path().to_path_buf()));
        let manager = crate::manager::SessionManager::new(event_tx, storage, secrets);
        (manager, event_rx, tmp)
    }

    fn rdp_config() -> ConnectionConfig {
        ConnectionConfig {
            id: String::new(),
            name: "test-rdp".into(),
            protocol: Protocol::Rdp,
            host: "192.168.1.1".into(),
            port: 3389,
            username: "admin".into(),
            auth_ref: String::new(),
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

    fn vnc_config() -> ConnectionConfig {
        ConnectionConfig {
            id: String::new(),
            name: "test-vnc".into(),
            protocol: Protocol::Vnc,
            host: "192.168.1.2".into(),
            port: 5900,
            username: String::new(),
            auth_ref: String::new(),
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

    // ─── 测试：初始状态 ─────────────────────────────────────────────────────

    #[test]
    fn test_initial_session_count_is_zero() {
        let (manager, _rx, _tmp) = make_manager();
        assert_eq!(manager.session_count(), 0);
    }

    #[test]
    fn test_has_session_returns_false_for_unknown_id() {
        let (manager, _rx, _tmp) = make_manager();
        assert!(!manager.has_session("nonexistent-session-id"));
    }

    #[test]
    fn test_session_cmd_tx_returns_none_for_unknown() {
        let (manager, _rx, _tmp) = make_manager();
        assert!(manager.session_cmd_tx("no-such-id").is_none());
    }

    // ─── 测试：write/resize/disconnect 对不存在会话返回 SessionNotFound ──────

    #[tokio::test]
    async fn test_write_to_nonexistent_session_returns_error() {
        let (manager, _rx, _tmp) = make_manager();
        let result = manager.write("ghost-id", b"hello".to_vec()).await;
        assert!(
            matches!(result, Err(XkError::SessionNotFound(_))),
            "expected SessionNotFound, got: {:?}",
            result
        );
    }

    #[tokio::test]
    async fn test_resize_nonexistent_session_returns_error() {
        let (manager, _rx, _tmp) = make_manager();
        let result = manager.resize("ghost-id", 80, 24).await;
        assert!(
            matches!(result, Err(XkError::SessionNotFound(_))),
            "expected SessionNotFound, got: {:?}",
            result
        );
    }

    #[tokio::test]
    async fn test_disconnect_nonexistent_session_returns_error() {
        let (mut manager, _rx, _tmp) = make_manager();
        let result = manager.disconnect("ghost-id").await;
        assert!(
            matches!(result, Err(XkError::SessionNotFound(_))),
            "expected SessionNotFound, got: {:?}",
            result
        );
    }

    // ─── 测试：file_list 对不存在的 session 返回 SessionNotFound ─────────────



    #[tokio::test]
    async fn test_file_list_nonexistent_session_returns_error() {
        let (manager, _rx, _tmp) = make_manager();
        let result = manager.file_list("fake-id", "/").await;
        assert!(
            matches!(result, Err(XkError::SessionNotFound(_))),
            "expected SessionNotFound, got: {:?}",
            result
        );
    }

    // ─── 测试：connect 不支持协议返回 Other 错误 ─────────────────────────────

    #[tokio::test]
    async fn test_connect_rdp_returns_unsupported_error() {
        let (mut manager, _rx, _tmp) = make_manager();
        let result = manager.connect(rdp_config()).await;
        assert!(
            matches!(result, Err(XkError::Other(_))),
            "RDP should be unsupported, got: {:?}",
            result
        );
        // 会话不应被创建
        assert_eq!(manager.session_count(), 0);
    }

    #[tokio::test]
    async fn test_connect_vnc_returns_unsupported_error() {
        let (mut manager, _rx, _tmp) = make_manager();
        let result = manager.connect(vnc_config()).await;
        assert!(
            matches!(result, Err(XkError::Other(_))),
            "VNC should be unsupported, got: {:?}",
            result
        );
        assert_eq!(manager.session_count(), 0);
    }

    // ─── 测试：init_sftp 对不存在的 session 返回 SessionNotFound ─────────────

    #[tokio::test]
    async fn test_init_sftp_nonexistent_session() {
        let (mut manager, _rx, _tmp) = make_manager();
        let result = manager.init_sftp("no-session").await;
        assert!(
            matches!(result, Err(XkError::SessionNotFound(_))),
            "expected SessionNotFound, got: {:?}",
            result
        );
    }
}

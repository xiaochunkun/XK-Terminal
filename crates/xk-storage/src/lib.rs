//! XK-Terminal 数据持久化（配置/连接/密钥链）

pub mod config;
pub mod known_hosts;
pub mod secret;

pub use config::StorageService;
pub use known_hosts::{KnownHostsStore, HostKeyLookup, lookup_host_key, add_host_key};
pub use secret::{PlainTextSecretStore, SecretStore};
#[cfg(windows)]
pub use secret::WindowsSecretStore;

#[cfg(test)]
mod tests {
    use std::collections::HashMap;

    use super::*;
    use tempfile::TempDir;
    use xk_protocol::{
        AppConfig, AppSettings, AiConfig, ConnectionConfig,
        Group, Protocol,
    };

    fn make_test_service() -> (StorageService, TempDir) {
        let tmp = TempDir::new().unwrap();
        let svc = StorageService::new(tmp.path().to_path_buf());
        (svc, tmp)
    }

    #[test]
    fn load_default_when_missing() {
        let (svc, _tmp) = make_test_service();
        let cfg = svc.load_config().unwrap();
        assert!(cfg.connections.is_empty());
        assert!(cfg.groups.is_empty());
        assert!(cfg.tunnels.is_empty());
    }

    #[test]
    fn save_and_load_config_roundtrip() {
        let (svc, _tmp) = make_test_service();

        let mut cfg = AppConfig::default();
        cfg.connections.push(ConnectionConfig {
            id: "conn1".into(),
            name: "Test SSH".into(),
            protocol: Protocol::Ssh,
            host: "192.168.1.1".into(),
            port: 22,
            username: "root".into(),
            auth_ref: "conn1_pwd".into(),
            group_id: None,
            tag_color: Some(1),
            jump_host: None,
            forward_agent: false,
            use_tls: false,
            tunnels: vec![],
            created_at: 1000,
            updated_at: 1000,
        });
        cfg.groups.push(Group {
            id: "g1".into(),
            name: "Production".into(),
            collapsed: false,
        });

        svc.save_config(&cfg).unwrap();
        let loaded = svc.load_config().unwrap();

        assert_eq!(loaded.connections.len(), 1);
        assert_eq!(loaded.connections[0].name, "Test SSH");
        assert_eq!(loaded.groups.len(), 1);
        assert_eq!(loaded.groups[0].name, "Production");
    }

    #[test]
    fn save_and_delete_connection() {
        let (svc, _tmp) = make_test_service();

        let conn = ConnectionConfig {
            id: "c1".into(),
            name: "Server A".into(),
            protocol: Protocol::Local,
            host: String::new(),
            port: 0,
            username: String::new(),
            auth_ref: String::new(),
            group_id: None,
            tag_color: None,
            jump_host: None,
            forward_agent: false,
            use_tls: false,
            tunnels: vec![],
            created_at: 0,
            updated_at: 0,
        };
        svc.save_connection(conn).unwrap();
        assert_eq!(svc.load_connections().unwrap().len(), 1);

        svc.delete_connection("c1").unwrap();
        assert_eq!(svc.load_connections().unwrap().len(), 0);
    }

    #[test]
    fn update_existing_connection() {
        let (svc, _tmp) = make_test_service();

        let conn = ConnectionConfig {
            id: "c1".into(),
            name: "Old Name".into(),
            protocol: Protocol::Ssh,
            host: "1.2.3.4".into(),
            port: 22,
            username: "user".into(),
            auth_ref: String::new(),
            group_id: None,
            tag_color: None,
            jump_host: None,
            forward_agent: false,
            use_tls: false,
            tunnels: vec![],
            created_at: 0,
            updated_at: 0,
        };
        svc.save_connection(conn).unwrap();

        let updated = ConnectionConfig {
            id: "c1".into(),
            name: "New Name".into(),
            protocol: Protocol::Ssh,
            host: "1.2.3.4".into(),
            port: 22,
            username: "user".into(),
            auth_ref: String::new(),
            group_id: None,
            tag_color: None,
            jump_host: None,
            forward_agent: false,
            use_tls: false,
            tunnels: vec![],
            created_at: 0,
            updated_at: 100,
        };
        svc.save_connection(updated).unwrap();

        let conns = svc.load_connections().unwrap();
        assert_eq!(conns.len(), 1);
        assert_eq!(conns[0].name, "New Name");
    }

    #[test]
    fn save_and_load_settings() {
        let (svc, _tmp) = make_test_service();

        let settings = AppSettings {
            ai: AiConfig {
                endpoint: "https://custom.api".into(),
                model: "gpt-4".into(),
                api_key_ref: "my_key".into(),
                max_tokens: 2048,
                temperature: 0.5,
            },
            never_ask_shortcut: true,
            font_size: 14,
            terminal_font_size: 14,
            ai_debug_log_enabled: true,
            ai_debug_log_max_kb: 128,
            ai_tool_max_rounds: 18,
            ai_tool_permission_mode: "allow_all".into(),

            ai_tool_approval_denylist: vec!["rm *".into(), "curl *".into()],
            shortcut_overrides: HashMap::from([
                ("open_settings".into(), Some("Ctrl+,".into())),
                ("copy_terminal_selection".into(), None),
            ]),
        };
        svc.save_settings(settings).unwrap();

        let loaded = svc.load_settings().unwrap();
        assert_eq!(loaded.ai.endpoint, "https://custom.api");
        assert!(loaded.never_ask_shortcut);
        assert_eq!(loaded.font_size, 14);
        assert_eq!(loaded.terminal_font_size, 14);
        assert!(loaded.ai_debug_log_enabled);
        assert_eq!(loaded.ai_debug_log_max_kb, 128);
        assert_eq!(loaded.ai_tool_max_rounds, 18);

        assert_eq!(loaded.ai_tool_permission_mode, "allow_all");
        assert_eq!(loaded.ai_tool_approval_denylist.len(), 2);
        assert_eq!(
            loaded.shortcut_overrides.get("open_settings").and_then(|value| value.clone()),
            Some("Ctrl+,".into())
        );
        assert!(loaded
            .shortcut_overrides
            .get("copy_terminal_selection")
            .is_some_and(|value| value.is_none()));
    }

    #[test]
    fn secret_store_crud() {
        let tmp = TempDir::new().unwrap();
        let store = PlainTextSecretStore::new(
            &tmp.path().to_path_buf(),
        );

        // 初始为空
        assert_eq!(store.get("key1".into()).unwrap(), None);

        // set + get
        store.set("key1".into(), "password123".into()).unwrap();
        assert_eq!(
            store.get("key1".into()).unwrap(),
            Some("password123".into()),
        );

        // 覆盖
        store.set("key1".into(), "newpass".into()).unwrap();
        assert_eq!(
            store.get("key1".into()).unwrap(),
            Some("newpass".into()),
        );

        // delete
        store.delete("key1".into()).unwrap();
        assert_eq!(store.get("key1".into()).unwrap(), None);
    }

    #[test]
    fn save_and_load_groups() {
        let (svc, _tmp) = make_test_service();

        let groups = vec![
            Group { id: "g1".into(), name: "Dev".into(), collapsed: false },
            Group { id: "g2".into(), name: "Prod".into(), collapsed: true },
        ];
        svc.save_groups(groups).unwrap();

        let loaded = svc.load_groups().unwrap();
        assert_eq!(loaded.len(), 2);
        assert_eq!(loaded[1].name, "Prod");
        assert!(loaded[1].collapsed);
    }

    #[cfg(windows)]
    mod windows_secret_tests {
        use super::*;

        fn make_win_store() -> WindowsSecretStore {
            WindowsSecretStore::new()
        }

        #[test]
        fn win_secret_set_get_delete() {
            let store = make_win_store();
            let key = "xk_test_secret_crud";

            // 清理可能残留的测试数据
            let _ = store.delete(key.into());

            // 初始为空
            assert_eq!(store.get(key.into()).unwrap(), None);

            // set + get
            store.set(key.into(), "test_password_123".into()).unwrap();
            assert_eq!(
                store.get(key.into()).unwrap(),
                Some("test_password_123".into()),
            );

            // 覆盖
            store.set(key.into(), "updated_pw".into()).unwrap();
            assert_eq!(
                store.get(key.into()).unwrap(),
                Some("updated_pw".into()),
            );

            // delete + 确认消失
            store.delete(key.into()).unwrap();
            assert_eq!(store.get(key.into()).unwrap(), None);
        }

        #[test]
        fn win_secret_delete_nonexistent() {
            let store = make_win_store();
            // 删除不存在的 key 不应报错
            assert!(store.delete("xk_test_nonexistent_key_xyz".into()).is_ok());
        }

        #[test]
        fn win_secret_get_nonexistent() {
            let store = make_win_store();
            assert_eq!(store.get("xk_test_nonexistent_key_xyz".into()).unwrap(), None);
        }
    }
}

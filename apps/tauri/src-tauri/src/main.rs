#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod bridge;
mod commands;

use std::sync::Arc;
use tauri::Manager;

use tokio::sync::{mpsc, Mutex};
use xk_core::SessionManager;
use xk_mcp::{new_mcp_state, McpHttpServer, McpState};
use xk_protocol::new_transfer_control_map;
use xk_ssh::HostKeyPendingMap;
#[cfg(not(windows))]
use xk_storage::PlainTextSecretStore;
use xk_storage::StorageService;
#[cfg(windows)]
use xk_storage::WindowsSecretStore;

fn main() {
    // 初始化 tracing 日志
    tracing_subscriber::fmt()
        .with_env_filter("xk=debug,tauri=info")
        .init();

    // 事件通道：Rust 核心 → Tauri 前端
    let (event_tx, event_rx) = mpsc::channel(1024);
    let mcp_state: McpState = new_mcp_state();

    // 存储服务
    let config_dir = StorageService::default_config_dir().unwrap_or_else(|| {
        std::env::current_dir()
            .unwrap_or_else(|_| std::env::temp_dir())
            .join(".xk-terminal")
    });
    let storage = Arc::new(StorageService::new(config_dir.clone()));
    // 首次启动时写入默认配置
    if let Err(e) = storage.ensure_default_config() {
        tracing::warn!("failed to ensure default config: {e}");
    }
    let secrets: Arc<dyn xk_storage::SecretStore> = {
        #[cfg(windows)]
        {
            Arc::new(WindowsSecretStore::new())
        }
        #[cfg(not(windows))]
        {
            Arc::new(PlainTextSecretStore::new(&config_dir))
        }
    };

    // SessionManager（Tauri managed state）
    let manager = Arc::new(Mutex::new(SessionManager::new(
        event_tx,
        storage.clone(),
        secrets.clone(),
    )));

    // 提取 host_key_pending 为独立 State，避免 host_key_respond 与 connect 死锁
    let host_key_pending: HostKeyPendingMap = {
        let mgr = manager.blocking_lock();
        mgr.host_key_pending.clone()
    };

    // 传输控制表（独立于 SessionManager 锁，避免死锁）
    let transfer_control_map = new_transfer_control_map();
    let mcp_state_for_setup = mcp_state.clone();
    let manager_for_bridge = manager.clone();

    tauri::Builder::default()
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_dialog::init())
        .manage(manager)
        .manage(mcp_state.clone())
        .manage(host_key_pending) // HostKeyPendingMap — 独立于 SessionManager 锁
        .manage(transfer_control_map) // TransferControlMap — 传输暂停/取消
        .manage(storage) // Arc<StorageService> — 存储命令使用
        .manage(secrets) // Arc<dyn SecretStore> — 密钥命令使用
        .invoke_handler(tauri::generate_handler![
            commands::session::local_connect,
            commands::session::session_write,
            commands::session::session_resize,
            commands::session::session_disconnect,
            commands::session::ssh_connect,
            commands::session::ftp_connect,
            commands::session::telnet_connect,
            commands::session::test_connection,
            commands::session::host_key_respond,
            commands::storage::get_connections,
            commands::storage::save_connection,
            commands::storage::delete_connection,
            commands::storage::get_groups,
            commands::storage::save_groups,
            commands::storage::set_secret,
            commands::storage::get_secret,
            commands::storage::delete_secret,
            commands::file::init_sftp,
            commands::file::file_list,
            commands::file::file_mkdir,
            commands::file::file_delete,
            commands::file::file_rename,
            commands::file::file_upload,
            commands::file::file_download,
            commands::file::file_read,
            commands::file::file_write,
            commands::file::file_chmod,
            commands::file::file_transfer,
            commands::file::file_download_dir,
            commands::file::file_upload_dir,
            commands::file::transfer_pause,
            commands::file::transfer_resume,
            commands::file::transfer_cancel,
            commands::ai::ai_chat,
            commands::ai::session_exec,
            commands::launcher::rdp_launch,
            commands::launcher::vnc_launch,
            commands::tunnel::tunnel_start,
            commands::tunnel::tunnel_stop,
            commands::tunnel::tunnel_list,
            commands::storage::get_settings,
            commands::storage::save_settings,
            commands::storage::export_connections,
            commands::storage::import_connections,
            commands::storage::get_tunnels,
            commands::storage::save_tunnels,
            commands::monitor::monitor_collect,
            commands::monitor::batch_exec,
            commands::monitor::snapshot_capture,
            commands::mcp::mcp_set_active_session,
            commands::mcp::set_autostart,
            commands::mcp::get_autostart,
        ])
        .setup(move |app| {
            // 启动事件桥接
            bridge::spawn_event_bridge(
                app.handle().clone(),
                event_rx,
                mcp_state_for_setup.clone(),
                manager_for_bridge.clone(),
            );

            let mcp_state_clone = mcp_state_for_setup.clone();
            tauri::async_runtime::spawn(async move {
                if let Err(err) = McpHttpServer::start(mcp_state_clone).await {
                    tracing::error!(error = %err, "failed to start embedded MCP HTTP server");
                }
            });

            // Splashscreen → main 切换
            let handle = app.handle().clone();
            std::thread::spawn(move || {
                std::thread::sleep(std::time::Duration::from_millis(1800));
                if let Some(splash) = handle.get_webview_window("splashscreen") {
                    let _ = splash.close();
                }
                if let Some(main) = handle.get_webview_window("main") {
                    let _ = main.show();
                    let _ = main.set_focus();
                }
            });

            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

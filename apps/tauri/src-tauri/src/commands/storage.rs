//! Tauri command 处理器：存储层 CRUD（连接/分组/密钥/导入导出）

use std::sync::Arc;

use serde::{Deserialize, Serialize};
use tauri::State;
use tokio::sync::Mutex;

use xk_core::SessionManager;
use xk_protocol::{AppSettings, ConnectionConfig, Group, PortForwardRule};
use xk_storage::{SecretStore, StorageService};


/// 导出数据结构
#[derive(Serialize, Deserialize)]
struct ExportData {
    version: u32,
    connections: Vec<ConnectionConfig>,
    groups: Vec<Group>,
}

// ── 连接 CRUD ──

#[tauri::command]
pub async fn get_connections(
    storage: State<'_, Arc<StorageService>>,
) -> Result<Vec<ConnectionConfig>, String> {
    storage.load_connections().map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn save_connection(
    storage: State<'_, Arc<StorageService>>,
    conn: ConnectionConfig,
) -> Result<(), String> {
    storage.save_connection(conn).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn delete_connection(
    storage: State<'_, Arc<StorageService>>,
    id: String,
) -> Result<(), String> {
    storage.delete_connection(&id).map_err(|e| e.to_string())
}
// ── 分组 CRUD ──

#[tauri::command]
pub async fn get_groups(
    storage: State<'_, Arc<StorageService>>,
) -> Result<Vec<Group>, String> {
    storage.load_groups().map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn save_groups(
    storage: State<'_, Arc<StorageService>>,
    groups: Vec<Group>,
) -> Result<(), String> {
    storage.save_groups(groups).map_err(|e| e.to_string())
}

// ── 密钥操作 ──

#[tauri::command]
pub async fn set_secret(
    secrets: State<'_, Arc<dyn SecretStore>>,
    key: String,
    value: String,
) -> Result<(), String> {
    secrets.set(key, value).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn get_secret(
    secrets: State<'_, Arc<dyn SecretStore>>,
    key: String,
) -> Result<Option<String>, String> {
    secrets.get(key).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn delete_secret(
    secrets: State<'_, Arc<dyn SecretStore>>,
    key: String,
) -> Result<(), String> {
    secrets.delete(key).map_err(|e| e.to_string())
}

// ── 设置 CRUD ──

#[tauri::command]
pub async fn get_settings(
    storage: State<'_, Arc<StorageService>>,
) -> Result<AppSettings, String> {
    storage.load_settings().map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn save_settings(
    storage: State<'_, Arc<StorageService>>,
    manager: State<'_, Arc<Mutex<SessionManager>>>,
    settings: AppSettings,
) -> Result<(), String> {
    storage.save_settings(settings).map_err(|e| e.to_string())?;
    manager.lock().await.reload_ai_service();
    Ok(())
}


// ── 导入/导出 ──

#[tauri::command]
pub async fn export_connections(
    storage: State<'_, Arc<StorageService>>,
    file_path: String,
) -> Result<(), String> {
    let connections = storage.load_connections().map_err(|e| e.to_string())?;
    let groups = storage.load_groups().map_err(|e| e.to_string())?;
    // 导出时清除 auth_ref（密码不导出）
    let clean_conns: Vec<ConnectionConfig> = connections
        .into_iter()
        .map(|mut c| {
            c.auth_ref = String::new();
            if let Some(ref mut jh) = c.jump_host {
                jh.auth_ref = String::new();
                jh.auth = xk_protocol::AuthMethod::None;
            }
            c
        })
        .collect();
    let data = ExportData {
        version: 1,
        connections: clean_conns,
        groups,
    };
    let json = serde_json::to_string_pretty(&data)
        .map_err(|e| format!("serialize: {e}"))?;
    std::fs::write(&file_path, json)
        .map_err(|e| format!("write file: {e}"))
}

#[tauri::command]
pub async fn import_connections(
    storage: State<'_, Arc<StorageService>>,
    file_path: String,
) -> Result<u32, String> {
    let json = std::fs::read_to_string(&file_path)
        .map_err(|e| format!("read file: {e}"))?;
    let data: ExportData = serde_json::from_str(&json)
        .map_err(|e| format!("parse: {e}"))?;

    let existing = storage.load_connections().map_err(|e| e.to_string())?;
    let existing_ids: std::collections::HashSet<String> =
        existing.iter().map(|c| c.id.clone()).collect();

    let mut imported = 0u32;
    for conn in data.connections {
        if existing_ids.contains(&conn.id) {
            continue; // 跳过重复 ID
        }
        storage.save_connection(conn).map_err(|e| e.to_string())?;
        imported += 1;
    }

    // 合并分组（跳过同名分组）
    let existing_groups = storage.load_groups().map_err(|e| e.to_string())?;
    let existing_gnames: std::collections::HashSet<String> =
        existing_groups.iter().map(|g| g.name.clone()).collect();
    let mut merged_groups = existing_groups;
    for g in data.groups {
        if !existing_gnames.contains(&g.name) {
            merged_groups.push(g);
        }
    }
    storage.save_groups(merged_groups).map_err(|e| e.to_string())?;

    Ok(imported)
}

// ── 隧道规则 CRUD ──

#[tauri::command]
pub async fn get_tunnels(
    storage: State<'_, Arc<StorageService>>,
) -> Result<Vec<PortForwardRule>, String> {
    storage.load_tunnels().map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn save_tunnels(
    storage: State<'_, Arc<StorageService>>,
    tunnels: Vec<PortForwardRule>,
) -> Result<(), String> {
    storage.save_tunnels(tunnels).map_err(|e| e.to_string())
}

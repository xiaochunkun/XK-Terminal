//! Tauri command 处理器：存储层 CRUD（连接/分组/密钥）

use std::sync::Arc;

use tauri::State;

use xk_protocol::{AppSettings, ConnectionConfig, Group, PortForwardRule};
use xk_storage::{SecretStore, StorageService};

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
    secrets.set(&key, &value).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn get_secret(
    secrets: State<'_, Arc<dyn SecretStore>>,
    key: String,
) -> Result<Option<String>, String> {
    secrets.get(&key).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn delete_secret(
    secrets: State<'_, Arc<dyn SecretStore>>,
    key: String,
) -> Result<(), String> {
    secrets.delete(&key).map_err(|e| e.to_string())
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
    settings: AppSettings,
) -> Result<(), String> {
    storage.save_settings(settings).map_err(|e| e.to_string())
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

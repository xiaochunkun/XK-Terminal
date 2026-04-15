//! Tauri command 处理器：监控 / 批量执行 / 快照采集

use std::sync::Arc;

use serde::Serialize;
use tauri::State;
use tokio::sync::Mutex;

use xk_core::{SessionManager, SnapshotSection, SystemMetrics};

// ── Monitor ──

#[derive(Debug, Clone, Serialize)]
pub struct TopProcessPayload {
    pub pid: u32,
    pub name: String,
    pub value: f64,
    pub memory_mb: f64,
}

#[derive(Debug, Clone, Serialize)]
pub struct MetricsPayload {
    pub timestamp: String,
    pub cpu_percent: f64,
    pub mem_percent: f64,
    pub mem_used_mb: f64,
    pub mem_total_mb: f64,
    pub disk_percent: f64,
    pub load_avg: String,
    pub uptime: String,
    pub net_rx_bytes: u64,
    pub net_tx_bytes: u64,
    pub top_cpu_processes: Vec<TopProcessPayload>,
    pub top_mem_processes: Vec<TopProcessPayload>,
}

impl From<SystemMetrics> for MetricsPayload {
    fn from(m: SystemMetrics) -> Self {
        Self {
            timestamp: m.timestamp.to_rfc3339(),
            cpu_percent: m.cpu_percent,
            mem_percent: m.mem_percent,
            mem_used_mb: m.mem_used_mb,
            mem_total_mb: m.mem_total_mb,
            disk_percent: m.disk_percent,
            load_avg: m.load_avg,
            uptime: m.uptime,
            net_rx_bytes: m.net_rx_bytes,
            net_tx_bytes: m.net_tx_bytes,
            top_cpu_processes: m
                .top_cpu_processes
                .into_iter()
                .map(|item| TopProcessPayload {
                    pid: item.pid,
                    name: item.name,
                    value: item.value,
                    memory_mb: item.memory_mb,
                })
                .collect(),
            top_mem_processes: m
                .top_mem_processes
                .into_iter()
                .map(|item| TopProcessPayload {
                    pid: item.pid,
                    name: item.name,
                    value: item.value,
                    memory_mb: item.memory_mb,
                })
                .collect(),
        }
    }
}

#[tauri::command]
pub async fn monitor_collect(
    state: State<'_, Arc<Mutex<SessionManager>>>,
    id: String,
) -> Result<MetricsPayload, String> {
    let mgr = state.lock().await;
    let metrics = mgr.monitor_collect(&id).await.map_err(|e| e.to_string())?;
    Ok(MetricsPayload::from(metrics))
}

// ── Batch Exec ──

#[derive(Debug, Clone, Serialize)]
pub struct BatchExecResult {
    pub id: String,
    pub success: bool,
    pub stdout: String,
    pub stderr: String,
    pub exit_code: i32,
    pub error: Option<String>,
}

#[tauri::command]
pub async fn batch_exec(
    state: State<'_, Arc<Mutex<SessionManager>>>,
    ids: Vec<String>,
    command: String,
) -> Result<Vec<BatchExecResult>, String> {
    let mgr = state.lock().await;
    let results = mgr.batch_exec(&ids, &command).await;
    Ok(results
        .into_iter()
        .map(|(id, result)| match result {
            Ok(exec) => BatchExecResult {
                id,
                success: exec.exit_code == 0,
                stdout: exec.stdout,
                stderr: exec.stderr,
                exit_code: exec.exit_code,
                error: None,
            },
            Err(e) => BatchExecResult {
                id,
                success: false,
                stdout: String::new(),
                stderr: String::new(),
                exit_code: -1,
                error: Some(e.to_string()),
            },
        })
        .collect())
}

// ── Snapshot Capture ──

#[derive(Debug, Clone, Serialize)]
pub struct SnapshotSectionPayload {
    pub key: String,
    pub label: String,
    pub data: String,
}

impl From<SnapshotSection> for SnapshotSectionPayload {
    fn from(s: SnapshotSection) -> Self {
        Self {
            key: s.key,
            label: s.label,
            data: s.data,
        }
    }
}

#[tauri::command]
pub async fn snapshot_capture(
    state: State<'_, Arc<Mutex<SessionManager>>>,
    id: String,
) -> Result<Vec<SnapshotSectionPayload>, String> {
    let mgr = state.lock().await;
    let sections = mgr.snapshot_capture(&id).await.map_err(|e| e.to_string())?;
    Ok(sections.into_iter().map(SnapshotSectionPayload::from).collect())
}

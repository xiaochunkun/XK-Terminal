//! Tauri command 处理器：监控 / 批量执行 / 快照采集

use std::sync::Arc;

use serde::Serialize;
use tauri::State;
use tokio::sync::Mutex;

use xk_core::manager::snapshot_capture_via;
use xk_core::{exec_via_channel, SessionManager, SnapshotSection, SystemMetrics};
use xk_core::xk_monitor;
use xk_protocol::XkError;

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
    // 短暂持锁取出命令通道，采集在锁外执行，避免阻塞键盘输入
    let cmd_tx = {
        let mgr = state.lock().await;
        mgr.exec_channel(&id).map_err(|e| e.to_string())?
    };
    let exec_result = exec_via_channel(cmd_tx, xk_monitor::collect_command())
        .await
        .map_err(|e| e.to_string())?;
    let metrics = xk_monitor::parse_metrics(&exec_result.stdout)
        .ok_or_else(|| XkError::Other("failed to parse monitor metrics".into()).to_string())?;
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
    // 短暂持锁取出所有会话通道，批量执行在锁外并发进行
    let channels: Vec<(String, Result<_, String>)> = {
        let mgr = state.lock().await;
        ids.iter()
            .map(|id| (id.clone(), mgr.exec_channel(id).map_err(|e| e.to_string())))
            .collect()
    };
    let mut set = tokio::task::JoinSet::new();
    let mut slots: Vec<Option<(String, Result<xk_protocol::ExecResult, String>)>> =
        channels.iter().map(|_| None).collect();
    for (idx, (id, channel)) in channels.into_iter().enumerate() {
        match channel {
            Ok(cmd_tx) => {
                let cmd = command.clone();
                set.spawn(async move {
                    (idx, id, exec_via_channel(cmd_tx, &cmd).await.map_err(|e| e.to_string()))
                });
            }
            Err(e) => slots[idx] = Some((id, Err(e))),
        }
    }
    while let Some(joined) = set.join_next().await {
        if let Ok((idx, id, result)) = joined {
            slots[idx] = Some((id, result));
        }
    }
    let results: Vec<(String, Result<xk_protocol::ExecResult, String>)> =
        slots.into_iter().flatten().collect();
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
    // 短暂持锁取出命令通道，10 项采集在锁外串行执行
    let cmd_tx = {
        let mgr = state.lock().await;
        mgr.exec_channel(&id).map_err(|e| e.to_string())?
    };
    let sections = snapshot_capture_via(cmd_tx).await.map_err(|e| e.to_string())?;
    Ok(sections.into_iter().map(SnapshotSectionPayload::from).collect())
}

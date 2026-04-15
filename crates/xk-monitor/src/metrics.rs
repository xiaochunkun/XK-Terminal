//! 系统指标数据模型

use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TopProcess {
    pub pid: u32,
    pub name: String,
    pub value: f64,
    pub memory_mb: f64,
}

/// 单次系统指标采集结果
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SystemMetrics {
    /// 采集时间
    pub timestamp: DateTime<Utc>,
    /// CPU 使用率 (0-100)
    pub cpu_percent: f64,
    /// 内存使用率 (0-100)
    pub mem_percent: f64,
    /// 已用内存 (MB)
    pub mem_used_mb: f64,
    /// 总内存 (MB)
    pub mem_total_mb: f64,
    /// 磁盘使用率 (0-100)
    pub disk_percent: f64,
    /// 系统负载 (1/5/15 分钟平均)
    pub load_avg: String,
    /// 运行时间摘要
    pub uptime: String,
    /// 网络接收字节数 (累计)
    pub net_rx_bytes: u64,
    /// 网络发送字节数 (累计)
    pub net_tx_bytes: u64,
    /// CPU 占用 Top 进程
    pub top_cpu_processes: Vec<TopProcess>,
    /// 内存占用 Top 进程
    pub top_mem_processes: Vec<TopProcess>,
}

/// 指标快照缓冲区，保留最近 N 个数据点
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MetricsSnapshot {
    max_points: usize,
    points: Vec<SystemMetrics>,
}

impl MetricsSnapshot {
    /// 创建新的快照缓冲区
    pub fn new(max_points: usize) -> Self {
        Self {
            max_points,
            points: Vec::with_capacity(max_points),
        }
    }

    /// 推入新数据点，超过上限时淘汰最旧的
    pub fn push(&mut self, metrics: SystemMetrics) {
        if self.points.len() >= self.max_points {
            self.points.remove(0);
        }
        self.points.push(metrics);
    }

    /// 获取所有数据点
    pub fn points(&self) -> &[SystemMetrics] {
        &self.points
    }

    /// 数据点数量
    pub fn len(&self) -> usize {
        self.points.len()
    }

    /// 是否为空
    pub fn is_empty(&self) -> bool {
        self.points.is_empty()
    }
}

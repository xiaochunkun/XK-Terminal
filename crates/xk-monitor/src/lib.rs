//! XK-Terminal 系统资源监控

pub mod collector;
pub mod metrics;

pub use collector::{collect_command, parse_metrics};
pub use metrics::{MetricsSnapshot, SystemMetrics};

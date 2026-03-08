//! XK-Terminal 核心门面 crate
//!
//! 统一 re-export 所有子 crate，上层（Tauri/Android/HarmonyOS）只需依赖此 crate。

pub mod manager;
pub mod tunnel;

pub use xk_protocol;
pub use xk_ssh;
pub use xk_telnet;
pub use xk_local;
pub use xk_ftp;
pub use xk_launcher;
pub use xk_ai;
pub use xk_storage;
pub use xk_monitor;

pub use manager::{SessionManager, SnapshotSection};
pub use xk_ai::{builtin_tools, AiResponse, AiService, ToolDefinition};
pub use xk_monitor::SystemMetrics;

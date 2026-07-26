//! XK-Terminal 核心门面 crate
//!
//! 统一 re-export 所有子 crate，上层（Tauri/Android/HarmonyOS）只需依赖此 crate。

#[cfg(feature = "uniffi")]
uniffi::setup_scaffolding!();

#[cfg(feature = "uniffi")]
pub mod uniffi_api;

pub mod manager;
pub mod tunnel;

#[cfg(test)]
mod tests;

pub use xk_protocol;
pub use xk_ssh;
pub use xk_telnet;
#[cfg(all(not(target_os = "android"), not(target_env = "ohos")))]
pub use xk_local;
pub use xk_ftp;
#[cfg(all(not(target_os = "android"), not(target_env = "ohos")))]
pub use xk_launcher;
pub use xk_ai;
pub use xk_storage;
pub use xk_monitor;

pub use manager::{exec_via_channel, SessionManager, SnapshotSection, TransferCtx};
pub use xk_ai::{builtin_tools, AiResponse, AiService, ToolDefinition};
pub use xk_monitor::SystemMetrics;

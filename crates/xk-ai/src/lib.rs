//! XK-Terminal AI 助手模块

pub mod prompt;
pub mod service;
pub mod tools;

pub use service::{AiResponse, AiService};
pub use tools::{builtin_tools, FunctionDefinition, ToolDefinition};

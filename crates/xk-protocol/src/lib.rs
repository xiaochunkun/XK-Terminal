//! XK-Terminal 协议抽象层与共享类型

pub mod error;
pub mod session;
pub mod transfer;
pub mod types;

// Re-export 常用类型，方便上层使用
pub use error::{Result, XkError};
pub use session::{
    ExecResult, FileManager, SessionCommand, SessionEvent, SessionState, TerminalSession,
};
pub use transfer::{TransferControl, TransferControlMap, new_transfer_control_map};
pub use types::{
    AiConfig, AppConfig, AppSettings, AuthMethod, ChatMessage, ConnectionConfig, FileEntry,
    FunctionCall, Group, JumpHost, PortForwardRule, Protocol, Role, SessionId, ToolCall,
    TransferProgress, Tunnel, TunnelDirection, TunnelTransport, TunnelState,
};

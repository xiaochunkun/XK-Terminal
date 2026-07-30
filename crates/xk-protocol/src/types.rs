//! XK-Terminal 共享数据类型定义

use std::collections::HashMap;

use serde::{Deserialize, Serialize};

/// 会话唯一标识
pub type SessionId = String;

/// 连接协议类型
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq, Hash)]
#[serde(rename_all = "lowercase")]
pub enum Protocol {
    Ssh,
    Telnet,
    Local,
    Rdp,
    Vnc,
    Ftp,
}

/// 认证方式
#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(tag = "type")]
pub enum AuthMethod {
    Password { password: String },
    Key {
        private_key_path: String,
        passphrase: Option<String>,
    },
    None,
}

/// 跳板机配置
#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct JumpHost {
    pub host: String,
    pub port: u16,
    pub username: String,
    pub auth: AuthMethod,
    /// 密钥链引用（持久化用，格式同 ConnectionConfig.auth_ref）
    #[serde(default)]
    pub auth_ref: String,
}

/// SSH 隧道配置（附属于连接）
#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct Tunnel {
    pub local_port: u16,
    pub remote_host: String,
    pub remote_port: u16,
    pub direction: TunnelDirection,
}

/// 隧道方向
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub enum TunnelDirection {
    LocalForward,
    RemoteForward,
    Dynamic,
}

/// 连接配置（持久化到 JSON，密码字段仅存引用 ID）
#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct ConnectionConfig {
    pub id: String,
    pub name: String,
    pub protocol: Protocol,
    pub host: String,
    pub port: u16,
    pub username: String,
    pub auth_ref: String,
    pub group_id: Option<String>,
    pub tag_color: Option<u8>,
    pub jump_host: Option<JumpHost>,
    pub tunnels: Vec<Tunnel>,
    /// SSH Agent 转发开关
    #[serde(default)]
    pub forward_agent: bool,
    /// FTP TLS 加密开关
    #[serde(default)]
    pub use_tls: bool,
    pub created_at: i64,
    pub updated_at: i64,
}

/// 端口转发规则
#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct PortForwardRule {
    pub id: String,
    pub name: String,
    pub direction: TunnelDirection,
    pub local_port: u16,
    pub remote_host: String,
    pub remote_port: u16,
    pub transport: TunnelTransport,
    pub auto_start: bool,
    pub enabled: bool,
}

/// 隧道的 SSH 传输来源
#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(tag = "type")]
pub enum TunnelTransport {
    ExistingConnection { connection_id: String },
    Standalone {
        host: String,
        port: u16,
        username: String,
        auth_ref: String,
        jump_host: Option<JumpHost>,
    },
}

/// 隧道运行状态
#[derive(Debug, Clone, Serialize, Deserialize)]
pub enum TunnelState {
    Starting,
    Active { connected_since: i64 },
    Error(String),
    Stopped,
}

/// 统一文件条目（SFTP 和 FTP 共用）
#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct FileEntry {
    pub name: String,
    pub path: String,
    pub is_dir: bool,
    pub size: u64,
    pub permissions: Option<String>,
    pub modified: Option<i64>,
    pub owner: Option<String>,
    #[serde(default)]
    pub is_symlink: bool,
    #[serde(default)]
    pub link_target: Option<String>,
}

/// 文件传输进度
#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct TransferProgress {
    pub bytes_transferred: u64,
    pub total_bytes: u64,
    pub file_name: String,
}

/// AI 角色
#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "lowercase")]
pub enum Role {
    System,
    User,
    Assistant,
    Tool,
}

/// AI 聊天消息
#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct ChatMessage {
    pub role: Role,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub content: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub reasoning_content: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tool_calls: Option<Vec<ToolCall>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tool_call_id: Option<String>,
}

/// AI 工具调用
#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct ToolCall {
    pub id: String,
    pub r#type: String,
    pub function: FunctionCall,
}

/// AI 函数调用详情
#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct FunctionCall {
    pub name: String,
    pub arguments: String,
}

/// AI 配置
#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct AiConfig {
    pub endpoint: String,
    pub model: String,
    pub api_key_ref: String,
    pub max_tokens: u32,
    pub temperature: f32,
}

impl Default for AiConfig {
    fn default() -> Self {
        Self {
            endpoint: "https://api.openai.com/v1".into(),
            model: "gpt-4o".into(),
            api_key_ref: String::new(),
            max_tokens: 4096,
            temperature: 0.7,
        }
    }
}

/// 服务器快照
#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct ServerSnapshot {
    pub id: String,
    pub connection_id: String,
    pub server_name: String,
    pub timestamp: i64,
    pub metrics: SnapshotMetrics,
}

/// 快照指标
#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct SnapshotMetrics {
    pub os_info: String,
    pub uptime: String,
    pub cpu_usage: String,
    pub memory: String,
    pub disk: String,
    pub load_average: String,
    pub network: String,
    pub processes: String,
    pub docker_status: String,
    pub top_processes: String,
}

/// 连接分组
#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct Group {
    pub id: String,
    pub name: String,
    pub collapsed: bool,
}

/// 应用设置
#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct AppSettings {
    pub ai: AiConfig,
    pub never_ask_shortcut: bool,
    /// 全局界面字体大小（px），默认 14，影响整体 UI 密度
    #[serde(default = "default_font_size")]
    pub font_size: u16,
    /// 终端专用字体大小（px），默认 14，仅影响 xterm 终端区域
    #[serde(default = "default_terminal_font_size")]
    pub terminal_font_size: u16,
    /// 是否启用独立 AI 调试日志
    #[serde(default = "default_ai_debug_log_enabled")]
    pub ai_debug_log_enabled: bool,
    /// 独立 AI 调试日志单文件最大大小（KB）
    #[serde(default = "default_ai_debug_log_max_kb")]
    pub ai_debug_log_max_kb: u32,
    /// AI 工具调用最大轮次，默认 12
    #[serde(default = "default_ai_tool_max_rounds")]
    pub ai_tool_max_rounds: u16,
    /// AI 工具执行权限模式：ask / allow_all / deny_all
    #[serde(default = "default_ai_tool_permission_mode")]
    pub ai_tool_permission_mode: String,
    /// AI 工具审批名单（正则表达式）
    #[serde(default = "default_ai_tool_approval_denylist")]
    pub ai_tool_approval_denylist: Vec<String>,
    /// 快捷键覆盖配置：key 为动作 ID，value 为快捷键字符串；null 表示禁用默认绑定
    #[serde(default = "default_shortcut_overrides")]
    pub shortcut_overrides: HashMap<String, Option<String>>,
}


fn default_font_size() -> u16 {
    14
}

fn default_terminal_font_size() -> u16 {
    14
}

fn default_ai_debug_log_enabled() -> bool {
    true
}

fn default_ai_debug_log_max_kb() -> u32 {
    64
}

fn default_ai_tool_max_rounds() -> u16 {
    12
}


fn default_ai_tool_permission_mode() -> String {
    "ask".into()
}

fn default_ai_tool_approval_denylist() -> Vec<String> {
    vec![
        r"rm(\s.*)?".into(),
        r"telnet(\s.*)?".into(),
        r"rsync(\s.*)?".into(),
        r"scp(\s.*)?".into(),
        r"ssh(\s.*)?".into(),
        r"host(\s.*)?".into(),
        r"nslookup(\s.*)?".into(),
        r"dig(\s.*)?".into(),
        r"wget(\s.*)?".into(),
        r"source(\s.*)?".into(),
        r"exec(\s.*)?".into(),
        r"eval(\s.*)?".into(),
        r"curl(\s.*)?".into(),
        r"zsh(\s.*)?".into(),
        r"sh(\s.*)?".into(),
        r"pwsh(\s.*)?".into(),
        r"fish(\s.*)?".into(),
        r"bash(\s.*)?".into(),
    ]
}

fn default_shortcut_overrides() -> HashMap<String, Option<String>> {
    HashMap::new()
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            ai: AiConfig::default(),
            never_ask_shortcut: false,
            font_size: default_font_size(),
            terminal_font_size: default_terminal_font_size(),
            ai_debug_log_enabled: default_ai_debug_log_enabled(),
            ai_debug_log_max_kb: default_ai_debug_log_max_kb(),
            ai_tool_max_rounds: default_ai_tool_max_rounds(),
            ai_tool_permission_mode: default_ai_tool_permission_mode(),

            ai_tool_approval_denylist: default_ai_tool_approval_denylist(),
            shortcut_overrides: default_shortcut_overrides(),
        }
    }
}

/// 应用全局配置（持久化到 JSON）
#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct AppConfig {
    pub connections: Vec<ConnectionConfig>,
    pub groups: Vec<Group>,
    pub tunnels: Vec<PortForwardRule>,
    pub settings: AppSettings,
}

impl Default for AppConfig {
    fn default() -> Self {
        Self {
            connections: Vec::new(),
            groups: Vec::new(),
            tunnels: Vec::new(),
            settings: AppSettings::default(),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::{ChatMessage, Role};

    #[test]
    fn chat_message_omits_none_fields_when_serializing() {
        let msg = ChatMessage {
            role: Role::Assistant,
            content: None,
            reasoning_content: None,
            tool_calls: None,
            tool_call_id: None,
        };

        let value = serde_json::to_value(&msg).expect("serialize chat message");
        assert!(value.get("content").is_none());
        assert!(value.get("reasoning_content").is_none());
        assert!(value.get("tool_calls").is_none());
        assert!(value.get("tool_call_id").is_none());
    }

    #[test]
    fn chat_message_serializes_reasoning_content_when_present() {
        let msg = ChatMessage {
            role: Role::Assistant,
            content: Some("工具调用结果如下".into()),
            reasoning_content: Some("先分析远程状态，再决定是否调用工具".into()),
            tool_calls: None,
            tool_call_id: None,
        };

        let value = serde_json::to_value(&msg).expect("serialize chat message");
        assert_eq!(
            value["reasoning_content"].as_str(),
            Some("先分析远程状态，再决定是否调用工具")
        );
    }
}

//! NAPI 导出数据类型
//!
//! 与 uniffi_api.rs 中的 Mobile* 类型一一对应，
//! 使用 napi-derive 宏标注，自动生成 ArkTS 类型声明。

use napi_derive::napi;

// ── 协议/认证/连接配置 ──

/// 鸿蒙端支持的协议
#[napi(string_enum)]
pub enum NapiProtocol {
    Ssh,
    Telnet,
    Ftp,
}

impl From<NapiProtocol> for xk_protocol::Protocol {
    fn from(p: NapiProtocol) -> Self {
        match p {
            NapiProtocol::Ssh => xk_protocol::Protocol::Ssh,
            NapiProtocol::Telnet => xk_protocol::Protocol::Telnet,
            NapiProtocol::Ftp => xk_protocol::Protocol::Ftp,
        }
    }
}

impl From<xk_protocol::Protocol> for NapiProtocol {
    fn from(p: xk_protocol::Protocol) -> Self {
        match p {
            xk_protocol::Protocol::Ssh => NapiProtocol::Ssh,
            xk_protocol::Protocol::Telnet => NapiProtocol::Telnet,
            xk_protocol::Protocol::Ftp => NapiProtocol::Ftp,
            _ => NapiProtocol::Ssh,
        }
    }
}

/// 认证方式
#[napi(object)]
pub struct NapiAuthMethod {
    /// "password" | "key" | "none"
    pub auth_type: String,
    /// 密码（auth_type == "password" 时使用）
    pub password: Option<String>,
    /// 私钥路径（auth_type == "key" 时使用）
    pub private_key_path: Option<String>,
    /// 私钥口令
    pub passphrase: Option<String>,
}

/// 连接配置（ArkTS → Rust）
#[napi(object)]
pub struct NapiConnectionConfig {
    pub name: String,
    pub protocol: String,
    pub host: String,
    pub port: u16,
    pub username: String,
    pub auth: NapiAuthMethod,
    pub use_tls: bool,
}

impl NapiConnectionConfig {
    pub fn to_internal(&self) -> xk_protocol::ConnectionConfig {
        let auth_ref = match self.auth.auth_type.as_str() {
            "password" => {
                format!("password:{}", self.auth.password.as_deref().unwrap_or(""))
            }
            "key" => {
                let path = self.auth.private_key_path.as_deref().unwrap_or("");
                match &self.auth.passphrase {
                    Some(pp) => format!("key:{}:{}", path, pp),
                    None => format!("key:{}", path),
                }
            }
            _ => String::new(),
        };

        let protocol = match self.protocol.as_str() {
            "Ssh" | "ssh" => xk_protocol::Protocol::Ssh,
            "Telnet" | "telnet" => xk_protocol::Protocol::Telnet,
            "Ftp" | "ftp" => xk_protocol::Protocol::Ftp,
            _ => xk_protocol::Protocol::Ssh,
        };

        xk_protocol::ConnectionConfig {
            id: String::new(),
            name: self.name.clone(),
            protocol,
            host: self.host.clone(),
            port: self.port,
            username: self.username.clone(),
            auth_ref,
            group_id: None,
            tag_color: None,
            jump_host: None,
            tunnels: Vec::new(),
            forward_agent: false,
            use_tls: self.use_tls,
            created_at: 0,
            updated_at: 0,
        }
    }
}

// ── 保存的连接（展示 + CRUD）──

/// 保存的连接配置
#[napi(object)]
pub struct NapiSavedConnection {
    pub id: String,
    pub name: String,
    pub protocol: String,
    pub host: String,
    pub port: u16,
    pub username: String,
    pub group_id: Option<String>,
    pub tag_color: Option<u32>,
}

impl From<xk_protocol::ConnectionConfig> for NapiSavedConnection {
    fn from(c: xk_protocol::ConnectionConfig) -> Self {
        Self {
            id: c.id,
            name: c.name,
            protocol: format!("{:?}", c.protocol),
            host: c.host,
            port: c.port,
            username: c.username,
            group_id: c.group_id,
            tag_color: c.tag_color.map(|v| v as u32),
        }
    }
}

// ── 文件条目 ──

/// SFTP/FTP 文件条目
#[napi(object)]
pub struct NapiFileEntry {
    pub name: String,
    pub path: String,
    pub is_dir: bool,
    pub size: f64,
    pub permissions: Option<String>,
    pub modified: Option<f64>,
}

impl From<xk_protocol::FileEntry> for NapiFileEntry {
    fn from(e: xk_protocol::FileEntry) -> Self {
        Self {
            name: e.name,
            path: e.path,
            is_dir: e.is_dir,
            size: e.size as f64,
            permissions: e.permissions,
            modified: e.modified.map(|v| v as f64),
        }
    }
}

// ── AI 类型 ──

/// AI 配置
#[napi(object)]
pub struct NapiAiConfig {
    pub endpoint: String,
    pub model: String,
    pub api_key: String,
    pub max_tokens: u32,
    pub temperature: f64,
}

/// AI 聊天消息
#[napi(object)]
pub struct NapiChatMessage {
    /// "system" | "user" | "assistant" | "tool"
    pub role: String,
    pub content: String,
}

/// AI 响应
#[napi(object)]
pub struct NapiAiResponse {
    pub content: String,
    /// JSON 序列化的 tool_calls（可选）
    pub tool_calls_json: Option<String>,
}

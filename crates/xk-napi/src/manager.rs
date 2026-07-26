//! NAPI SessionManager 包装
//!
//! 对应 uniffi_api.rs 中的 MobileSessionManager，
//! 通过 napi-derive 导出为 ArkTS 可调用的 class。

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Arc;

use napi::bindgen_prelude::Buffer;
use napi::threadsafe_function::{
    ErrorStrategy, ThreadsafeFunction, ThreadsafeFunctionCallMode,
};
use napi_derive::napi;
use tokio::sync::Mutex;

use xk_protocol::SessionEvent;
use xk_storage::StorageService;

use crate::error::IntoNapiResult;
use crate::types::*;

// ── 内存密钥存储 ──

/// 内存中的密钥存储，ArkTS 侧通过 setSecret/deleteSecret 管理
/// Rust 侧连接时从此处读取凭据
struct InMemorySecretStore {
    secrets: std::sync::Mutex<HashMap<String, String>>,
}

impl InMemorySecretStore {
    fn new() -> Self {
        Self {
            secrets: std::sync::Mutex::new(HashMap::new()),
        }
    }
}

impl xk_storage::SecretStore for InMemorySecretStore {
    fn get(&self, key: String) -> Result<Option<String>, xk_protocol::XkError> {
        let map = self.secrets.lock().map_err(|e| {
            xk_protocol::XkError::SecretStoreError {
                reason: e.to_string(),
            }
        })?;
        Ok(map.get(&key).cloned())
    }

    fn set(&self, key: String, value: String) -> Result<(), xk_protocol::XkError> {
        let mut map = self.secrets.lock().map_err(|e| {
            xk_protocol::XkError::SecretStoreError {
                reason: e.to_string(),
            }
        })?;
        map.insert(key, value);
        Ok(())
    }

    fn delete(&self, key: String) -> Result<(), xk_protocol::XkError> {
        let mut map = self.secrets.lock().map_err(|e| {
            xk_protocol::XkError::SecretStoreError {
                reason: e.to_string(),
            }
        })?;
        map.remove(&key);
        Ok(())
    }
}

// ── 会话事件回调参数 ──

/// 事件类型枚举（传给 ArkTS 的 JSON）
#[napi(object)]
pub struct NapiSessionEvent {
    /// "data" | "state_changed" | "closed"
    pub event_type: String,
    pub session_id: String,
    /// data 事件的二进制负载（Base64）
    pub data: Option<Buffer>,
    /// state_changed 事件的状态字符串
    pub state: Option<String>,
}

// ── NapiSessionManager ──

#[napi]
pub struct NapiSessionManager {
    inner: Arc<Mutex<xk_core::SessionManager>>,
    _runtime: Arc<tokio::runtime::Runtime>,
    secrets: Arc<InMemorySecretStore>,
}

#[napi]
impl NapiSessionManager {
    /// 创建 SessionManager
    ///
    /// @param configDir - 应用数据目录（鸿蒙: context.filesDir）
    /// @param onEvent - 会话事件回调函数 (event: NapiSessionEvent) => void
    #[napi(constructor)]
    pub fn new(
        config_dir: String,
        on_event: ThreadsafeFunction<NapiSessionEvent, ErrorStrategy::Fatal>,
    ) -> napi::Result<Self> {
        let runtime = tokio::runtime::Builder::new_multi_thread()
            .worker_threads(2)
            .enable_all()
            .build()
            .map_err(|e| napi::Error::from_reason(format!("tokio runtime: {}", e)))?;

        let storage = Arc::new(StorageService::new(PathBuf::from(&config_dir)));
        let secrets = Arc::new(InMemorySecretStore::new());
        let secrets_store: Arc<dyn xk_storage::SecretStore> = secrets.clone();

        let (event_tx, mut event_rx) = tokio::sync::mpsc::channel(256);

        let manager = xk_core::SessionManager::new(event_tx, storage, secrets_store);

        // 后台 task：转发事件到 ArkTS 回调
        let on_event_clone = on_event.clone();
        runtime.spawn(async move {
            while let Some(event) = event_rx.recv().await {
                let napi_event = match event {
                    SessionEvent::Data(id, data) => NapiSessionEvent {
                        event_type: "data".to_string(),
                        session_id: id,
                        data: Some(Buffer::from(data)),
                        state: None,
                    },
                    SessionEvent::StateChanged(id, state) => NapiSessionEvent {
                        event_type: "state_changed".to_string(),
                        session_id: id,
                        data: None,
                        state: Some(format!("{:?}", state)),
                    },
                    SessionEvent::Closed(id) => NapiSessionEvent {
                        event_type: "closed".to_string(),
                        session_id: id,
                        data: None,
                        state: None,
                    },
                    _ => continue,
                };
                on_event_clone.call(napi_event, ThreadsafeFunctionCallMode::NonBlocking);
            }
        });

        Ok(Self {
            inner: Arc::new(Mutex::new(manager)),
            _runtime: Arc::new(runtime),
            secrets,
        })
    }

    // ── 密钥管理（ArkTS 侧调用 HUKS 后推送到 Rust）──

    /// 设置密钥（ArkTS 从 HUKS 读取后调用此方法注入）
    #[napi]
    pub fn set_secret(&self, key: String, value: String) -> napi::Result<()> {
        xk_storage::SecretStore::set(self.secrets.as_ref(), key, value).to_napi()
    }

    /// 删除密钥
    #[napi]
    pub fn delete_secret(&self, key: String) -> napi::Result<()> {
        xk_storage::SecretStore::delete(self.secrets.as_ref(), key).to_napi()
    }

    // ── 连接管理 ──

    /// 创建新连接，返回 session_id
    #[napi]
    pub async fn connect(&self, config: NapiConnectionConfig) -> napi::Result<String> {
        let internal = config.to_internal();
        let mut mgr = self.inner.lock().await;
        mgr.connect(internal).await.to_napi()
    }

    /// 向会话写入数据（用户键入）
    #[napi]
    pub async fn write(&self, session_id: String, data: Buffer) -> napi::Result<()> {
        let mgr = self.inner.lock().await;
        mgr.write(&session_id, data.to_vec()).await.to_napi()
    }

    /// 调整终端大小
    #[napi]
    pub async fn resize(
        &self,
        session_id: String,
        cols: u16,
        rows: u16,
    ) -> napi::Result<()> {
        let mgr = self.inner.lock().await;
        mgr.resize(&session_id, cols, rows).await.to_napi()
    }

    /// 断开会话
    #[napi]
    pub async fn disconnect(&self, session_id: String) -> napi::Result<()> {
        let mut mgr = self.inner.lock().await;
        mgr.disconnect(&session_id).await.to_napi()
    }

    /// 活跃会话数
    #[napi]
    pub async fn session_count(&self) -> u32 {
        let mgr = self.inner.lock().await;
        mgr.session_count() as u32
    }

    // ── 连接 CRUD ──

    /// 列出所有保存的连接
    #[napi]
    pub async fn list_connections(&self) -> napi::Result<Vec<NapiSavedConnection>> {
        let mgr = self.inner.lock().await;
        let conns = mgr.storage().load_connections().to_napi()?;
        Ok(conns.into_iter().map(NapiSavedConnection::from).collect())
    }

    /// 保存连接配置
    #[napi]
    pub async fn save_connection(&self, conn: NapiSavedConnection) -> napi::Result<()> {
        let mgr = self.inner.lock().await;
        let now = chrono::Utc::now().timestamp();

        let protocol = match conn.protocol.as_str() {
            "Ssh" | "ssh" => xk_protocol::Protocol::Ssh,
            "Telnet" | "telnet" => xk_protocol::Protocol::Telnet,
            "Ftp" | "ftp" => xk_protocol::Protocol::Ftp,
            _ => xk_protocol::Protocol::Ssh,
        };

        let internal = xk_protocol::ConnectionConfig {
            id: conn.id,
            name: conn.name,
            protocol,
            host: conn.host,
            port: conn.port,
            username: conn.username,
            auth_ref: String::new(),
            group_id: conn.group_id,
            tag_color: conn.tag_color.map(|v| v as u8),
            jump_host: None,
            tunnels: Vec::new(),
            forward_agent: false,
            use_tls: false,
            created_at: now,
            updated_at: now,
        };

        mgr.storage().save_connection(internal).to_napi()
    }

    /// 删除连接
    #[napi]
    pub async fn delete_connection(&self, id: String) -> napi::Result<()> {
        let mgr = self.inner.lock().await;
        mgr.storage().delete_connection(&id).to_napi()
    }

    /// 使用保存的连接创建会话
    #[napi]
    pub async fn connect_saved(
        &self,
        id: String,
        password: String,
    ) -> napi::Result<String> {
        let mut mgr = self.inner.lock().await;
        let conns = mgr.storage().load_connections().to_napi()?;
        let saved = conns
            .iter()
            .find(|c| c.id == id)
            .ok_or_else(|| {
                napi::Error::from_reason(format!("connection not found: {}", id))
            })?;

        let mut config = saved.clone();
        if !password.is_empty() {
            config.auth_ref = format!("password:{}", password);
        }

        mgr.connect(config).await.to_napi()
    }

    // ── SFTP 文件管理 ──

    /// 初始化 SFTP 子系统
    #[napi]
    pub async fn init_sftp(&self, session_id: String) -> napi::Result<()> {
        let mut mgr = self.inner.lock().await;
        mgr.init_sftp(&session_id).await.to_napi()
    }

    /// 列出目录
    #[napi]
    pub async fn file_list(
        &self,
        session_id: String,
        path: String,
    ) -> napi::Result<Vec<NapiFileEntry>> {
        let mgr = self.inner.lock().await;
        let entries = mgr.file_list(&session_id, &path).await.to_napi()?;
        Ok(entries.into_iter().map(NapiFileEntry::from).collect())
    }

    /// 创建目录
    #[napi]
    pub async fn file_mkdir(
        &self,
        session_id: String,
        path: String,
    ) -> napi::Result<()> {
        let mgr = self.inner.lock().await;
        mgr.file_mkdir(&session_id, &path).await.to_napi()
    }

    /// 删除文件/目录
    #[napi]
    pub async fn file_delete(
        &self,
        session_id: String,
        path: String,
        is_dir: bool,
    ) -> napi::Result<()> {
        let mgr = self.inner.lock().await;
        mgr.file_delete(&session_id, &path, is_dir).await.to_napi()
    }

    /// 重命名
    #[napi]
    pub async fn file_rename(
        &self,
        session_id: String,
        old_path: String,
        new_path: String,
    ) -> napi::Result<()> {
        let mgr = self.inner.lock().await;
        mgr.file_rename(&session_id, &old_path, &new_path)
            .await
            .to_napi()
    }

    /// 读取文本文件
    #[napi]
    pub async fn file_read(
        &self,
        session_id: String,
        path: String,
    ) -> napi::Result<String> {
        let mgr = self.inner.lock().await;
        mgr.file_read(&session_id, &path).await.to_napi()
    }

    /// 写入文本文件
    #[napi]
    pub async fn file_write(
        &self,
        session_id: String,
        path: String,
        content: String,
    ) -> napi::Result<()> {
        let mgr = self.inner.lock().await;
        mgr.file_write(&session_id, &path, &content).await.to_napi()
    }

    /// 上传文件
    #[napi]
    pub async fn file_upload(
        &self,
        session_id: String,
        local_path: String,
        remote_path: String,
    ) -> napi::Result<()> {
        let mgr = self.inner.lock().await;
        let control = std::sync::Arc::new(xk_protocol::TransferControl::new());
        mgr.file_upload(
            &session_id,
            std::path::Path::new(&local_path),
            &remote_path,
            control,
            None,
        )
        .await
        .to_napi()
    }

    /// 下载文件
    #[napi]
    pub async fn file_download(
        &self,
        session_id: String,
        remote_path: String,
        local_path: String,
    ) -> napi::Result<()> {
        let mgr = self.inner.lock().await;
        let control = std::sync::Arc::new(xk_protocol::TransferControl::new());
        mgr.file_download(
            &session_id,
            &remote_path,
            std::path::Path::new(&local_path),
            control,
            None,
        )
        .await
        .to_napi()
    }

    // ── AI ──

    /// AI 聊天
    #[napi]
    pub async fn ai_chat(
        &self,
        config: NapiAiConfig,
        messages: Vec<NapiChatMessage>,
    ) -> napi::Result<NapiAiResponse> {
        let mgr = self.inner.lock().await;

        let ai_config = xk_protocol::AiConfig {
            endpoint: config.endpoint,
            model: config.model,
            api_key_ref: String::new(),
            max_tokens: config.max_tokens,
            temperature: config.temperature as f32,
        };

        let msgs: Vec<xk_protocol::ChatMessage> = messages
            .iter()
            .map(|m| {
                let role = match m.role.as_str() {
                    "system" => xk_protocol::Role::System,
                    "assistant" => xk_protocol::Role::Assistant,
                    "tool" => xk_protocol::Role::Tool,
                    _ => xk_protocol::Role::User,
                };
                xk_protocol::ChatMessage {
                    role,
                    content: Some(m.content.clone()),
                    reasoning_content: None,
                    tool_calls: None,
                    tool_call_id: None,
                }
            })
            .collect();

        let resp = mgr
            .ai_chat(&ai_config, &config.api_key, msgs, None)
            .await
            .to_napi()?;

        let tool_calls_json = resp
            .tool_calls
            .as_ref()
            .map(|tc| serde_json::to_string(tc).unwrap_or_default());

        Ok(NapiAiResponse {
            content: resp.content.unwrap_or_default(),
            tool_calls_json,
        })
    }

    /// 在 SSH 会话上执行命令
    #[napi]
    pub async fn exec(
        &self,
        session_id: String,
        command: String,
    ) -> napi::Result<String> {
        let mgr = self.inner.lock().await;
        let result = mgr.exec(&session_id, &command).await.to_napi()?;
        Ok(format!("{}\n{}", result.stdout, result.stderr)
            .trim()
            .to_string())
    }

    // ── 端口转发 ──

    /// 启动端口转发
    #[napi]
    pub async fn start_tunnel(
        &self,
        rule_json: String,
    ) -> napi::Result<String> {
        let rule: xk_protocol::PortForwardRule = serde_json::from_str(&rule_json)
            .map_err(|e| napi::Error::from_reason(format!("invalid rule JSON: {}", e)))?;
        let mut mgr = self.inner.lock().await;
        mgr.start_tunnel(&rule).await.to_napi()
    }

    /// 停止端口转发
    #[napi]
    pub async fn stop_tunnel(&self, id: String) -> napi::Result<()> {
        let mut mgr = self.inner.lock().await;
        mgr.stop_tunnel(&id).await.to_napi()
    }

    /// 列出隧道（返回 JSON）
    #[napi]
    pub async fn list_tunnels(&self) -> napi::Result<String> {
        let mgr = self.inner.lock().await;
        let tunnels = mgr.list_tunnels();
        let json = serde_json::to_string(&tunnels)
            .map_err(|e| napi::Error::from_reason(e.to_string()))?;
        Ok(json)
    }

    // ── 监控/批量/快照 ──

    /// 采集系统指标（返回 JSON）
    #[napi]
    pub async fn monitor_collect(&self, session_id: String) -> napi::Result<String> {
        let mgr = self.inner.lock().await;
        let metrics = mgr.monitor_collect(&session_id).await.to_napi()?;
        serde_json::to_string(&metrics)
            .map_err(|e| napi::Error::from_reason(e.to_string()))
    }

    /// 快照采集（返回 JSON）
    #[napi]
    pub async fn snapshot_capture(&self, session_id: String) -> napi::Result<String> {
        let mgr = self.inner.lock().await;
        let sections = mgr.snapshot_capture(&session_id).await.to_napi()?;
        serde_json::to_string(&sections)
            .map_err(|e| napi::Error::from_reason(e.to_string()))
    }
}

//! 会话抽象层：TerminalSession trait + 命令/事件定义

use async_trait::async_trait;
use tokio::sync::{mpsc, oneshot};

use std::path::Path;
use std::sync::Arc;

use crate::error::Result;
use crate::transfer::TransferControl;
use crate::types::{ConnectionConfig, FileEntry, Protocol, SessionId};

/// 会话运行状态
#[derive(Debug, Clone)]
pub enum SessionState {
    Connecting,
    Connected,
    Disconnecting,
    Disconnected { reason: Option<String> },
    Error(String),
}

/// Actor 命令（UI → 会话）
pub enum SessionCommand {
    Write(Vec<u8>),
    Resize { cols: u16, rows: u16 },
    Exec(String, oneshot::Sender<ExecResult>),
    Disconnect,
}

/// 远程命令执行结果
#[derive(Debug, Clone, serde::Serialize)]
pub struct ExecResult {
    pub stdout: String,
    pub stderr: String,
    pub exit_code: i32,
    /// 命令执行耗时（毫秒）
    pub duration_ms: u64,
}

#[cfg(test)]
mod tests {
    use super::ExecResult;

    #[test]
    fn exec_result_serialization_includes_all_fields() {
        let result = ExecResult {
            stdout: "ok".into(),
            stderr: String::new(),
            exit_code: 0,
            duration_ms: 18,
        };

        let value = serde_json::to_value(&result).expect("serialize exec result");
        assert_eq!(value["stdout"], "ok");
        assert_eq!(value["stderr"], "");
        assert_eq!(value["exit_code"], 0);
        assert_eq!(value["duration_ms"], 18);
    }
}

/// Actor 事件（会话 → UI）
pub enum SessionEvent {
    Data(SessionId, Vec<u8>),
    StateChanged(SessionId, SessionState),
    Closed(SessionId),
    /// 文件传输进度
    TransferProgress {
        session_id: SessionId,
        /// 前端发起传输时生成的任务 ID，用于进度归属（旧调用方可为 None）
        transfer_id: Option<String>,
        file_name: String,
        files_done: usize,
        files_total: usize,
        bytes_done: u64,
        bytes_total: u64,
    },
    /// 主机密钥验证请求（首次连接 / 密钥变更）
    HostKeyVerify {
        session_id: SessionId,
        host: String,
        port: u16,
        key_type: String,
        fingerprint: String,
        /// true = 首次连接（unknown），false = 密钥变更（mismatch）
        is_new: bool,
        /// 密钥变更时，旧指纹
        old_fingerprint: Option<String>,
    },
}

/// 终端会话 trait（SSH / Telnet / Local 都实现）
#[async_trait]
pub trait TerminalSession: Send + Sync + 'static {
    async fn connect(
        config: &ConnectionConfig,
        event_tx: mpsc::Sender<SessionEvent>,
    ) -> Result<mpsc::Sender<SessionCommand>>
    where
        Self: Sized;

    fn protocol(&self) -> Protocol;
}

/// 文件管理器 trait（SFTP 和 FTP 共用接口）
#[async_trait]
pub trait FileManager: Send + Sync {
    async fn list(&self, path: &str) -> Result<Vec<FileEntry>>;
    async fn mkdir(&self, path: &str) -> Result<()>;
    async fn delete(&self, path: &str, is_dir: bool) -> Result<()>;
    async fn rename(&self, old: &str, new: &str) -> Result<()>;
    async fn download(&self, remote: &str, local: &Path) -> Result<()>;
    async fn upload(&self, local: &Path, remote: &str) -> Result<()>;
    /// 上传内存中的数据到远程路径（避免重复读取本地文件）
    async fn upload_bytes(&self, data: &[u8], remote: &str) -> Result<()>;
    /// 分块上传（支持暂停/取消控制 + 进度回调）
    /// 默认实现忽略 control，直接调用 upload_bytes
    async fn upload_bytes_with_control(
        &self,
        data: &[u8],
        remote: &str,
        _control: Arc<TransferControl>,
        _progress: mpsc::Sender<(u64, u64)>,
    ) -> Result<()> {
        self.upload_bytes(data, remote).await
    }
    /// 分块下载（支持暂停/取消控制 + 进度回调）
    /// 默认实现忽略 control，直接调用 download
    async fn download_with_control(
        &self,
        remote: &str,
        local: &Path,
        _control: Arc<TransferControl>,
        _progress: mpsc::Sender<(u64, u64)>,
    ) -> Result<()> {
        self.download(remote, local).await
    }
    async fn read_file(&self, path: &str) -> Result<String>;
    async fn write_file(&self, path: &str, content: &str) -> Result<()>;
    async fn chmod(&self, path: &str, mode: u32) -> Result<()>;
}

//! SFTP 文件管理器实现（基于 russh-sftp）
//!
//! 通过已有 SSH 连接的 SFTP 子系统实现 `FileManager` trait。

use std::path::Path;
use std::sync::Arc;

use async_trait::async_trait;
use russh_sftp::client::SftpSession;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::sync::{mpsc, Mutex};
use tracing::debug;

use xk_protocol::{FileEntry, FileManager, Result, TransferControl, XkError};

use crate::session::SshClientRef;

/// 分块传输的块大小（256 KB）
///
/// SFTP 每次 read/write 都是一次协议往返，块过小会显著拖慢大文件传输。
const CHUNK_SIZE: usize = 256 * 1024;

/// 在线编辑（read_file）的文件大小上限（10 MB）
const READ_FILE_LIMIT: u64 = 10 * 1024 * 1024;

/// 基于 russh-sftp 的文件管理器
pub struct SftpFileManager {
    sftp: Arc<Mutex<SftpSession>>,
}

impl SftpFileManager {
    /// 从已有 SSH 连接初始化 SFTP 子系统
    pub async fn from_ssh(client_ref: &SshClientRef) -> Result<Self> {
        let channel = client_ref
            .handle
            .lock()
            .await
            .channel_open_session()
            .await
            .map_err(|e| XkError::SftpError {
                reason: format!("open SFTP channel: {e}"),
            })?;

        channel
            .request_subsystem(false, "sftp")
            .await
            .map_err(|e| XkError::SftpError {
                reason: format!("request sftp subsystem: {e}"),
            })?;

        let sftp = SftpSession::new(channel.into_stream())
            .await
            .map_err(|e| XkError::SftpError {
                reason: format!("init sftp session: {e}"),
            })?;

        debug!("SFTP session initialized");
        Ok(Self {
            sftp: Arc::new(Mutex::new(sftp)),
        })
    }

    /// 递归删除目录（调用时需已持有 sftp 锁）
    async fn remove_dir_recursive(sftp: &SftpSession, path: &str) -> Result<()> {
        let entries = sftp.read_dir(path).await.map_err(|e| XkError::SftpError {
            reason: format!("read_dir {path}: {e}"),
        })?;

        for entry in entries {
            let name = entry.file_name();
            if name == "." || name == ".." {
                continue;
            }
            let child_path = if path.ends_with('/') {
                format!("{path}{name}")
            } else {
                format!("{path}/{name}")
            };
            if entry.file_type().is_dir() {
                Box::pin(Self::remove_dir_recursive(sftp, &child_path)).await?;
            } else {
                sftp.remove_file(&child_path).await.map_err(|e| XkError::SftpError {
                    reason: format!("rm {child_path}: {e}"),
                })?;
            }
        }

        sftp.remove_dir(path).await.map_err(|e| XkError::SftpError {
            reason: format!("rmdir {path}: {e}"),
        })
    }
}

#[async_trait]
impl FileManager for SftpFileManager {
    async fn list(&self, path: &str) -> Result<Vec<FileEntry>> {
        let sftp = self.sftp.lock().await;
        let entries = sftp
            .read_dir(path)
            .await
            .map_err(|e| XkError::SftpError {
                reason: format!("read_dir {path}: {e}"),
            })?;

        let mut result: Vec<FileEntry> = entries
            .into_iter()
            .filter(|e| {
                let name = e.file_name();
                name != "." && name != ".."
            })
            .map(|e| {
                let name = e.file_name().to_string();
                let full_path = if path.ends_with('/') {
                    format!("{path}{name}")
                } else {
                    format!("{path}/{name}")
                };
                let is_dir = e.file_type().is_dir();
                let metadata = e.metadata();
                let size = metadata.size.unwrap_or(0);
                let modified = metadata.modified().ok().and_then(|t| {
                    t.duration_since(std::time::UNIX_EPOCH)
                        .ok()
                        .map(|d| d.as_secs() as i64)
                });
                let permissions = metadata.permissions.map(|p| format!("{:o}", p));
                let owner = metadata.uid.map(|u| u.to_string());

                let is_symlink = e.file_type().is_symlink();
                let link_target = if is_symlink {
                    // readlink 需要异步调用，这里先标记，后续批量解析
                    None
                } else {
                    None
                };

                FileEntry {
                    name,
                    path: full_path,
                    is_dir,
                    size,
                    permissions,
                    modified,
                    owner,
                    is_symlink,
                    link_target,
                }
            })
            .collect();

        // 目录在前，按名称排序
        result.sort_by(|a, b| {
            b.is_dir
                .cmp(&a.is_dir)
                .then(a.name.to_lowercase().cmp(&b.name.to_lowercase()))
        });

        Ok(result)
    }

    async fn mkdir(&self, path: &str) -> Result<()> {
        let sftp = self.sftp.lock().await;
        sftp.create_dir(path)
            .await
            .map_err(|e| XkError::SftpError {
                reason: format!("mkdir {path}: {e}"),
            })
    }

    async fn delete(&self, path: &str, is_dir: bool) -> Result<()> {
        let sftp = self.sftp.lock().await;
        if is_dir {
            Self::remove_dir_recursive(&sftp, path).await
        } else {
            sftp.remove_file(path)
                .await
                .map_err(|e| XkError::SftpError {
                    reason: format!("rm {path}: {e}"),
                })
        }
    }

    async fn rename(&self, old: &str, new: &str) -> Result<()> {
        let sftp = self.sftp.lock().await;
        sftp.rename(old, new)
            .await
            .map_err(|e| XkError::SftpError {
                reason: format!("rename {old} -> {new}: {e}"),
            })
    }

    async fn download(&self, remote: &str, local: &Path) -> Result<()> {
        let sftp = self.sftp.lock().await;
        let mut remote_file = sftp.open(remote).await.map_err(|e| XkError::SftpError {
            reason: format!("open remote {remote}: {e}"),
        })?;

        // 释放 sftp 锁（File 内部持有独立 channel，不需要锁）
        drop(sftp);

        let mut local_file = tokio::fs::File::create(local)
            .await
            .map_err(|e| XkError::Io(format!("create local {}: {e}", local.display())))?;

        // 分块边读边写，避免把整个文件读进内存
        let mut buf = vec![0u8; CHUNK_SIZE];
        loop {
            let n = remote_file
                .read(&mut buf)
                .await
                .map_err(|e| XkError::SftpError {
                    reason: format!("read remote {remote}: {e}"),
                })?;
            if n == 0 {
                break;
            }
            local_file.write_all(&buf[..n]).await.map_err(|e| {
                XkError::Io(format!("write local {}: {e}", local.display()))
            })?;
        }

        local_file
            .flush()
            .await
            .map_err(|e| XkError::Io(format!("flush local {}: {e}", local.display())))?;
        Ok(())
    }

    async fn upload(&self, local: &Path, remote: &str) -> Result<()> {
        let mut local_file = tokio::fs::File::open(local)
            .await
            .map_err(|e| XkError::Io(format!("open local {}: {e}", local.display())))?;

        let sftp = self.sftp.lock().await;
        let mut remote_file = sftp.create(remote).await.map_err(|e| XkError::SftpError {
            reason: format!("create remote {remote}: {e}"),
        })?;

        // 分块边读边写，避免把整个文件读进内存
        let mut buf = vec![0u8; CHUNK_SIZE];
        loop {
            let n = local_file.read(&mut buf).await.map_err(|e| {
                XkError::Io(format!("read local {}: {e}", local.display()))
            })?;
            if n == 0 {
                break;
            }
            remote_file
                .write_all(&buf[..n])
                .await
                .map_err(|e| XkError::SftpError {
                    reason: format!("write remote {remote}: {e}"),
                })?;
        }

        remote_file
            .flush()
            .await
            .map_err(|e| XkError::SftpError {
                reason: format!("flush remote {remote}: {e}"),
            })?;
        Ok(())
    }

    async fn upload_bytes(&self, data: &[u8], remote: &str) -> Result<()> {
        let sftp = self.sftp.lock().await;
        let mut file = sftp.create(remote)
            .await
            .map_err(|e| XkError::SftpError {
                reason: format!("create remote {remote}: {e}"),
            })?;
        file.write_all(data)
            .await
            .map_err(|e| XkError::SftpError {
                reason: format!("write remote {remote}: {e}"),
            })?;
        file.flush()
            .await
            .map_err(|e| XkError::SftpError {
                reason: format!("flush remote {remote}: {e}"),
            })?;
        Ok(())
    }

    async fn upload_bytes_with_control(
        &self,
        data: &[u8],
        remote: &str,
        control: Arc<TransferControl>,
        progress: mpsc::Sender<(u64, u64)>,
    ) -> Result<()> {
        let total = data.len() as u64;

        let sftp = self.sftp.lock().await;
        let mut file = sftp.create(remote)
            .await
            .map_err(|e| XkError::SftpError {
                reason: format!("create remote {remote}: {e}"),
            })?;

        let mut offset: usize = 0;
        while offset < data.len() {
            // 每块前检查暂停/取消
            if control.check_point().await {
                return Err(XkError::TransferCancelled);
            }

            let end = (offset + CHUNK_SIZE).min(data.len());
            file.write_all(&data[offset..end])
                .await
                .map_err(|e| XkError::SftpError {
                    reason: format!("write remote {remote}: {e}"),
                })?;
            offset = end;
            let _ = progress.try_send((offset as u64, total));
        }

        file.flush()
            .await
            .map_err(|e| XkError::SftpError {
                reason: format!("flush remote {remote}: {e}"),
            })?;
        Ok(())
    }

    async fn download_with_control(
        &self,
        remote: &str,
        local: &Path,
        control: Arc<TransferControl>,
        progress: mpsc::Sender<(u64, u64)>,
    ) -> Result<()> {
        let sftp = self.sftp.lock().await;

        // 获取文件大小
        let total = sftp
            .metadata(remote)
            .await
            .ok()
            .and_then(|m| m.size)
            .unwrap_or(0);

        // 打开远程文件
        let mut remote_file = sftp.open(remote).await.map_err(|e| XkError::SftpError {
            reason: format!("open remote {remote}: {e}"),
        })?;

        // 释放 sftp 锁（File 内部持有独立 channel，不需要锁）
        drop(sftp);

        // 创建本地文件
        let mut local_file = tokio::fs::File::create(local)
            .await
            .map_err(|e| XkError::Io(format!("create local {}: {e}", local.display())))?;

        let mut buf = vec![0u8; CHUNK_SIZE];
        let mut offset: u64 = 0;

        loop {
            if control.check_point().await {
                return Err(XkError::TransferCancelled);
            }

            let n = remote_file.read(&mut buf).await.map_err(|e| XkError::SftpError {
                reason: format!("read remote {remote}: {e}"),
            })?;
            if n == 0 {
                break;
            }

            local_file.write_all(&buf[..n]).await.map_err(|e| {
                XkError::Io(format!("write local {}: {e}", local.display()))
            })?;
            offset += n as u64;
            let _ = progress.try_send((offset, total));
        }

        local_file.flush().await.map_err(|e| {
            XkError::Io(format!("flush local {}: {e}", local.display()))
        })?;

        Ok(())
    }

    async fn read_file(&self, path: &str) -> Result<String> {
        let sftp = self.sftp.lock().await;

        // 内容要整个读进 String，先按大小拦截，避免打开大日志时吃满内存。
        // 取不到大小时（服务端不支持 stat）按 0 处理，不阻断正常编辑。
        let size = sftp
            .metadata(path)
            .await
            .ok()
            .and_then(|m| m.size)
            .unwrap_or(0);
        if size > READ_FILE_LIMIT {
            return Err(XkError::SftpError {
                reason: format!(
                    "文件过大：{:.1} MB（{} 字节），超过在线编辑上限 {} MB。请改用命令行查看，或先下载到本地再处理",
                    size as f64 / (1024.0 * 1024.0),
                    size,
                    READ_FILE_LIMIT / (1024 * 1024)
                ),
            });
        }

        let data = sftp.read(path).await.map_err(|e| XkError::SftpError {
            reason: format!("read {path}: {e}"),
        })?;
        Ok(String::from_utf8_lossy(&data).to_string())
    }

    async fn write_file(&self, path: &str, content: &str) -> Result<()> {
        let sftp = self.sftp.lock().await;
        let mut file = sftp.create(path)
            .await
            .map_err(|e| XkError::SftpError {
                reason: format!("create {path}: {e}"),
            })?;
        file.write_all(content.as_bytes())
            .await
            .map_err(|e| XkError::SftpError {
                reason: format!("write {path}: {e}"),
            })?;
        Ok(())
    }

    async fn chmod(&self, _path: &str, _mode: u32) -> Result<()> {
        // SFTP setstat 对权限支持有限，实际 chmod 通过 SessionManager 的 SSH exec 实现
        Err(XkError::SftpError {
            reason: "use SSH exec for chmod".into(),
        })
    }
}

//! FTP 文件管理器实现（基于 suppaftp）
//!
//! 基于 suppaftp 的异步 FTP 客户端实现 `FileManager` trait。

use std::path::Path;
use std::sync::Arc;
use std::time::SystemTime;

use async_trait::async_trait;
use futures_lite::io::{AsyncReadExt, AsyncWriteExt};
use suppaftp::AsyncFtpStream;
use tokio::sync::{mpsc, Mutex};
use tracing::debug;

use xk_protocol::{FileEntry, FileManager, Result, TransferControl, XkError};

/// 在线编辑（read_file）的文件大小上限（10 MB）
const READ_FILE_LIMIT: u64 = 10 * 1024 * 1024;

/// 基于 suppaftp 的 FTP 文件管理器
pub struct FtpFileManager {
    ftp: Arc<Mutex<AsyncFtpStream>>,
}

impl FtpFileManager {
    /// 从已有的 FTP 连接创建文件管理器
    pub fn new(ftp: AsyncFtpStream) -> Self {
        Self {
            ftp: Arc::new(Mutex::new(ftp)),
        }
    }

    /// 关闭 FTP 连接（发送 QUIT，让服务端及时释放连接槽位）
    ///
    /// 仅靠 drop 关闭 socket 会让服务端等到空闲超时才回收，频繁开关会撞连接数上限。
    pub async fn close(&self) {
        let mut ftp = self.ftp.lock().await;
        if let Err(e) = ftp.quit().await {
            debug!(error = %e, "FTP quit failed");
        }
    }

    /// 递归删除目录（调用时需已持有 ftp 锁）
    async fn remove_dir_recursive(ftp: &mut AsyncFtpStream, path: &str) -> Result<()> {
        // 尝试用 MLSD 列出目录内容，失败则回退到 LIST
        ftp.cwd(path).await.map_err(|e| XkError::FtpError {
            reason: format!("cwd {path}: {e}"),
        })?;

        let entries = match ftp.mlsd(None).await {
            Ok(lines) => parse_mlsd_lines(&lines, path),
            Err(_) => {
                let lines = ftp.list(None).await.map_err(|e| XkError::FtpError {
                    reason: format!("list {path}: {e}"),
                })?;
                parse_list_lines(&lines, path)
            }
        };

        for entry in entries {
            if entry.is_dir {
                Box::pin(Self::remove_dir_recursive(ftp, &entry.path)).await?;
            } else {
                ftp.rm(&entry.path).await.map_err(|e| XkError::FtpError {
                    reason: format!("rm {}: {e}", entry.path),
                })?;
            }
        }

        // 回到父目录再删除
        let parent = if let Some(pos) = path.rfind('/') {
            if pos == 0 { "/" } else { &path[..pos] }
        } else {
            "/"
        };
        ftp.cwd(parent).await.map_err(|e| XkError::FtpError {
            reason: format!("cwd {parent}: {e}"),
        })?;
        ftp.rmdir(path).await.map_err(|e| XkError::FtpError {
            reason: format!("rmdir {path}: {e}"),
        })?;
        Ok(())
    }
}

#[async_trait]
impl FileManager for FtpFileManager {
    async fn list(&self, path: &str) -> Result<Vec<FileEntry>> {
        let mut ftp = self.ftp.lock().await;

        // 切换到目标目录
        ftp.cwd(path).await.map_err(|e| XkError::FtpError {
            reason: format!("cwd {path}: {e}"),
        })?;

        // 优先使用 MLSD（结构化目录列表）
        let mlsd_result = ftp.mlsd(None).await;

        let mut result = match mlsd_result {
            Ok(lines) => {
                debug!(count = lines.len(), "FTP MLSD listing");
                parse_mlsd_lines(&lines, path)
            }
            Err(_) => {
                // MLSD 不支持，回退到 LIST + suppaftp::list::File 解析
                debug!("MLSD not supported, falling back to LIST");
                let lines = ftp.list(None).await.map_err(|e| XkError::FtpError {
                    reason: format!("list {path}: {e}"),
                })?;
                parse_list_lines(&lines, path)
            }
        };

        // 目录在前，按名称排序
        result.sort_by(|a, b| {
            b.is_dir
                .cmp(&a.is_dir)
                .then(a.name.to_lowercase().cmp(&b.name.to_lowercase()))
        });

        Ok(result)
    }

    async fn mkdir(&self, path: &str) -> Result<()> {
        let mut ftp = self.ftp.lock().await;
        ftp.mkdir(path).await.map_err(|e| XkError::FtpError {
            reason: format!("mkdir {path}: {e}"),
        })?;
        Ok(())
    }

    async fn delete(&self, path: &str, is_dir: bool) -> Result<()> {
        let mut ftp = self.ftp.lock().await;
        if is_dir {
            Self::remove_dir_recursive(&mut ftp, path).await?;
        } else {
            ftp.rm(path).await.map_err(|e| XkError::FtpError {
                reason: format!("rm {path}: {e}"),
            })?;
        }
        Ok(())
    }

    async fn rename(&self, old: &str, new: &str) -> Result<()> {
        let mut ftp = self.ftp.lock().await;
        ftp.rename(old, new).await.map_err(|e| XkError::FtpError {
            reason: format!("rename {old} -> {new}: {e}"),
        })?;
        Ok(())
    }

    async fn download(&self, remote: &str, local: &Path) -> Result<()> {
        let data = self.read_remote_bytes(remote).await?;
        tokio::fs::write(local, &data)
            .await
            .map_err(|e| XkError::Io(format!("write local {}: {e}", local.display())))?;
        Ok(())
    }

    async fn upload(&self, local: &Path, remote: &str) -> Result<()> {
        let data = tokio::fs::read(local)
            .await
            .map_err(|e| XkError::Io(format!("read local {}: {e}", local.display())))?;
        self.write_remote_bytes(remote, &data).await
    }

    async fn upload_bytes(&self, data: &[u8], remote: &str) -> Result<()> {
        self.write_remote_bytes(remote, data).await
    }

    async fn upload_bytes_with_control(
        &self,
        data: &[u8],
        remote: &str,
        control: Arc<TransferControl>,
        progress: mpsc::Sender<(u64, u64)>,
    ) -> Result<()> {
        const CHUNK_SIZE: usize = 256 * 1024;
        let total = data.len() as u64;

        let mut ftp = self.ftp.lock().await;
        let mut stream = ftp
            .put_with_stream(remote)
            .await
            .map_err(|e| XkError::FtpError {
                reason: format!("put {remote}: {e}"),
            })?;

        let mut offset: usize = 0;
        while offset < data.len() {
            if control.check_point().await {
                // 取消：尝试关闭流
                let _ = ftp.finalize_put_stream(stream).await;
                return Err(XkError::TransferCancelled);
            }

            let end = (offset + CHUNK_SIZE).min(data.len());
            stream
                .write_all(&data[offset..end])
                .await
                .map_err(|e| XkError::Io(format!("write stream {remote}: {e}")))?;
            offset = end;
            let _ = progress.try_send((offset as u64, total));
        }

        ftp.finalize_put_stream(stream)
            .await
            .map_err(|e| XkError::FtpError {
                reason: format!("finalize put {remote}: {e}"),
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
        const CHUNK_SIZE: usize = 256 * 1024;

        let mut ftp = self.ftp.lock().await;
        let total = ftp.size(remote).await.map(|s| s as u64).unwrap_or(0);
        let mut stream = ftp
            .retr_as_stream(remote)
            .await
            .map_err(|e| XkError::FtpError {
                reason: format!("retr {remote}: {e}"),
            })?;

        let mut local_file = tokio::fs::File::create(local)
            .await
            .map_err(|e| XkError::Io(format!("create local {}: {e}", local.display())))?;

        let mut buf = vec![0u8; CHUNK_SIZE];
        let mut offset: u64 = 0;

        loop {
            if control.check_point().await {
                let _ = ftp.finalize_retr_stream(stream).await;
                return Err(XkError::TransferCancelled);
            }

            let n = stream
                .read(&mut buf)
                .await
                .map_err(|e| XkError::Io(format!("read stream {remote}: {e}")))?;
            if n == 0 {
                break;
            }

            tokio::io::AsyncWriteExt::write_all(&mut local_file, &buf[..n])
                .await
                .map_err(|e| XkError::Io(format!("write local {}: {e}", local.display())))?;
            offset += n as u64;
            let _ = progress.try_send((offset, total));
        }

        ftp.finalize_retr_stream(stream)
            .await
            .map_err(|e| XkError::FtpError {
                reason: format!("finalize retr {remote}: {e}"),
            })?;
        tokio::io::AsyncWriteExt::flush(&mut local_file)
            .await
            .map_err(|e| XkError::Io(format!("flush local {}: {e}", local.display())))?;

        Ok(())
    }

    async fn read_file(&self, path: &str) -> Result<String> {
        // 内容要整个读进 String，先按大小拦截，避免打开大日志时吃满内存。
        // 单独作用域取大小：read_remote_bytes 会再次加锁，锁不可重入。
        // SIZE 命令失败时按 0 处理，不阻断正常编辑。
        let size = {
            let mut ftp = self.ftp.lock().await;
            ftp.size(path).await.map(|s| s as u64).unwrap_or(0)
        };
        if size > READ_FILE_LIMIT {
            return Err(XkError::FtpError {
                reason: format!(
                    "文件过大：{:.1} MB（{} 字节），超过在线编辑上限 {} MB。请改用命令行查看，或先下载到本地再处理",
                    size as f64 / (1024.0 * 1024.0),
                    size,
                    READ_FILE_LIMIT / (1024 * 1024)
                ),
            });
        }

        let data = self.read_remote_bytes(path).await?;
        Ok(String::from_utf8_lossy(&data).to_string())
    }

    async fn write_file(&self, path: &str, content: &str) -> Result<()> {
        self.write_remote_bytes(path, content.as_bytes()).await
    }

    async fn chmod(&self, _path: &str, _mode: u32) -> Result<()> {
        Err(XkError::FtpError {
            reason: "chmod not supported over FTP".into(),
        })
    }
}

impl FtpFileManager {
    /// 从 FTP 服务器读取文件全部字节
    async fn read_remote_bytes(&self, remote: &str) -> Result<Vec<u8>> {
        let mut ftp = self.ftp.lock().await;
        let mut stream = ftp
            .retr_as_stream(remote)
            .await
            .map_err(|e| XkError::FtpError {
                reason: format!("retr {remote}: {e}"),
            })?;
        let mut buf = Vec::new();
        stream
            .read_to_end(&mut buf)
            .await
            .map_err(|e| XkError::Io(format!("read stream {remote}: {e}")))?;
        ftp.finalize_retr_stream(stream)
            .await
            .map_err(|e| XkError::FtpError {
                reason: format!("finalize retr {remote}: {e}"),
            })?;
        Ok(buf)
    }

    /// 向 FTP 服务器写入文件全部字节
    async fn write_remote_bytes(&self, remote: &str, data: &[u8]) -> Result<()> {
        let mut ftp = self.ftp.lock().await;
        let mut stream = ftp
            .put_with_stream(remote)
            .await
            .map_err(|e| XkError::FtpError {
                reason: format!("put {remote}: {e}"),
            })?;
        stream
            .write_all(data)
            .await
            .map_err(|e| XkError::Io(format!("write stream {remote}: {e}")))?;
        ftp.finalize_put_stream(stream)
            .await
            .map_err(|e| XkError::FtpError {
                reason: format!("finalize put {remote}: {e}"),
            })?;
        Ok(())
    }
}

/// 将 SystemTime 转换为 Unix 时间戳
fn system_time_to_timestamp(st: SystemTime) -> Option<i64> {
    st.duration_since(SystemTime::UNIX_EPOCH)
        .ok()
        .map(|d| d.as_secs() as i64)
}

/// 解析 MLSD 输出行为 FileEntry
fn parse_mlsd_lines(lines: &[String], base_path: &str) -> Vec<FileEntry> {
    lines
        .iter()
        .filter_map(|line| {
            let f = suppaftp::list::File::from_mlsx_line(line).ok()?;
            let name = f.name().to_string();
            if name == "." || name == ".." {
                return None;
            }
            let full_path = if base_path.ends_with('/') {
                format!("{base_path}{name}")
            } else {
                format!("{base_path}/{name}")
            };
            Some(FileEntry {
                name,
                path: full_path,
                is_dir: f.is_directory(),
                size: f.size() as u64,
                permissions: None,
                modified: system_time_to_timestamp(f.modified()),
                owner: f.uid().map(|u| u.to_string()),
                is_symlink: false,
                link_target: None,
            })
        })
        .collect()
}

/// 解析 LIST 输出行为 FileEntry（使用 suppaftp::list::File 解析器）
fn parse_list_lines(lines: &[String], base_path: &str) -> Vec<FileEntry> {
    lines
        .iter()
        .filter_map(|line| {
            let f = suppaftp::list::File::try_from(line).ok()?;
            let name = f.name().to_string();
            if name == "." || name == ".." {
                return None;
            }
            let full_path = if base_path.ends_with('/') {
                format!("{base_path}{name}")
            } else {
                format!("{base_path}/{name}")
            };
            Some(FileEntry {
                name,
                path: full_path,
                is_dir: f.is_directory(),
                size: f.size() as u64,
                permissions: None,
                modified: system_time_to_timestamp(f.modified()),
                owner: f.uid().map(|u| u.to_string()),
                is_symlink: false,
                link_target: None,
            })
        })
        .collect()
}

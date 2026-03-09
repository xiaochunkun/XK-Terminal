//! known_hosts 主机密钥管理
//!
//! 使用 JSON 文件存储已知主机密钥指纹，提供 lookup / add / remove 操作。
//! 文件路径：`{config_dir}/known_hosts.json`

use std::collections::HashMap;
use std::path::PathBuf;

use serde::{Deserialize, Serialize};

use xk_protocol::XkError;

/// 单条 known_hosts 记录
#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct KnownHostEntry {
    pub key_type: String,
    pub fingerprint: String,
    pub added_at: i64,
}

/// known_hosts 查询结果
#[derive(Debug)]
pub enum HostKeyLookup {
    /// 指纹匹配
    Matched,
    /// 未知主机（首次连接）
    Unknown,
    /// 指纹不匹配（可能的中间人攻击）
    Mismatch {
        expected_fingerprint: String,
        expected_key_type: String,
    },
}

/// known_hosts 存储管理器
pub struct KnownHostsStore {
    path: PathBuf,
}

impl KnownHostsStore {
    pub fn new(config_dir: &PathBuf) -> Self {
        Self {
            path: config_dir.join("known_hosts.json"),
        }
    }

    /// 获取文件路径（供外部传递给 SshClientHandler）
    pub fn path(&self) -> &PathBuf {
        &self.path
    }

    /// 查询主机密钥
    pub fn lookup(&self, host: &str, port: u16, fingerprint: &str) -> Result<HostKeyLookup, XkError> {
        let map = self.load_map()?;
        let key = format_host_key(host, port);

        match map.get(&key) {
            None => Ok(HostKeyLookup::Unknown),
            Some(entry) => {
                if entry.fingerprint == fingerprint {
                    Ok(HostKeyLookup::Matched)
                } else {
                    Ok(HostKeyLookup::Mismatch {
                        expected_fingerprint: entry.fingerprint.clone(),
                        expected_key_type: entry.key_type.clone(),
                    })
                }
            }
        }
    }

    /// 添加/更新主机密钥记录
    pub fn add(&self, host: &str, port: u16, key_type: &str, fingerprint: &str) -> Result<(), XkError> {
        let mut map = self.load_map()?;
        let key = format_host_key(host, port);
        map.insert(
            key,
            KnownHostEntry {
                key_type: key_type.to_string(),
                fingerprint: fingerprint.to_string(),
                added_at: chrono::Utc::now().timestamp(),
            },
        );
        self.save_map(&map)
    }

    /// 删除主机密钥记录
    pub fn remove(&self, host: &str, port: u16) -> Result<(), XkError> {
        let mut map = self.load_map()?;
        let key = format_host_key(host, port);
        map.remove(&key);
        self.save_map(&map)
    }

    fn load_map(&self) -> Result<HashMap<String, KnownHostEntry>, XkError> {
        if !self.path.exists() {
            return Ok(HashMap::new());
        }
        let data = std::fs::read_to_string(&self.path)
            .map_err(|e| XkError::Storage(format!("read known_hosts: {e}")))?;
        serde_json::from_str(&data)
            .map_err(|e| XkError::Storage(format!("parse known_hosts: {e}")))
    }

    fn save_map(&self, map: &HashMap<String, KnownHostEntry>) -> Result<(), XkError> {
        if let Some(parent) = self.path.parent() {
            std::fs::create_dir_all(parent)
                .map_err(|e| XkError::Storage(format!("create dir: {e}")))?;
        }
        let data = serde_json::to_string_pretty(map)
            .map_err(|e| XkError::Storage(format!("serialize known_hosts: {e}")))?;
        std::fs::write(&self.path, data)
            .map_err(|e| XkError::Storage(format!("write known_hosts: {e}")))
    }
}

/// 独立函数版本（供 SshClientHandler 使用，不依赖 &self）
pub fn lookup_host_key(
    known_hosts_path: &std::path::Path,
    host: &str,
    port: u16,
    fingerprint: &str,
) -> Result<HostKeyLookup, XkError> {
    let map = load_map_from_path(known_hosts_path)?;
    let key = format_host_key(host, port);

    match map.get(&key) {
        None => Ok(HostKeyLookup::Unknown),
        Some(entry) => {
            if entry.fingerprint == fingerprint {
                Ok(HostKeyLookup::Matched)
            } else {
                Ok(HostKeyLookup::Mismatch {
                    expected_fingerprint: entry.fingerprint.clone(),
                    expected_key_type: entry.key_type.clone(),
                })
            }
        }
    }
}

/// 独立函数版本：添加主机密钥
pub fn add_host_key(
    known_hosts_path: &std::path::Path,
    host: &str,
    port: u16,
    key_type: &str,
    fingerprint: &str,
) -> Result<(), XkError> {
    let mut map = load_map_from_path(known_hosts_path)?;
    let key = format_host_key(host, port);
    map.insert(
        key,
        KnownHostEntry {
            key_type: key_type.to_string(),
            fingerprint: fingerprint.to_string(),
            added_at: chrono::Utc::now().timestamp(),
        },
    );
    save_map_to_path(known_hosts_path, &map)
}

fn load_map_from_path(path: &std::path::Path) -> Result<HashMap<String, KnownHostEntry>, XkError> {
    if !path.exists() {
        return Ok(HashMap::new());
    }
    let data = std::fs::read_to_string(path)
        .map_err(|e| XkError::Storage(format!("read known_hosts: {e}")))?;
    serde_json::from_str(&data)
        .map_err(|e| XkError::Storage(format!("parse known_hosts: {e}")))
}

fn save_map_to_path(
    path: &std::path::Path,
    map: &HashMap<String, KnownHostEntry>,
) -> Result<(), XkError> {
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent)
            .map_err(|e| XkError::Storage(format!("create dir: {e}")))?;
    }
    let data = serde_json::to_string_pretty(map)
        .map_err(|e| XkError::Storage(format!("serialize known_hosts: {e}")))?;
    std::fs::write(path, data)
        .map_err(|e| XkError::Storage(format!("write known_hosts: {e}")))
}

fn format_host_key(host: &str, port: u16) -> String {
    if port == 22 {
        host.to_string()
    } else {
        format!("[{host}]:{port}")
    }
}

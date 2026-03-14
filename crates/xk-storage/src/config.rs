//! 配置文件读写服务
//!
//! 管理 AppConfig（连接列表、分组、隧道、设置）的 JSON 持久化。

use std::path::PathBuf;

use tracing::{debug, warn};
use xk_protocol::{
    AppConfig, AppSettings, ConnectionConfig, Group, PortForwardRule, XkError,
};

/// 配置存储服务
pub struct StorageService {
    config_dir: PathBuf,
}

impl StorageService {
    pub fn new(config_dir: PathBuf) -> Self {
        Self { config_dir }
    }

    /// 获取默认配置目录（平台相关）
    pub fn default_config_dir() -> Option<PathBuf> {
        dirs::config_dir().map(|d| d.join("xk-terminal"))
    }

    /// 获取配置目录路径
    pub fn config_dir(&self) -> &PathBuf {
        &self.config_dir
    }

    fn config_path(&self) -> PathBuf {
        self.config_dir.join("config.json")
    }

    fn ensure_dir(&self) -> Result<(), XkError> {
        std::fs::create_dir_all(&self.config_dir)
            .map_err(|e| XkError::Storage(
                format!("create config dir: {e}"),
            ))
    }

    /// 若配置文件不存在，写入一份默认配置到磁盘
    pub fn ensure_default_config(&self) -> Result<(), XkError> {
        let path = self.config_path();
        if !path.exists() {
            debug!("config.json not found, saving default config");
            self.save_config(&AppConfig::default())?;
        }
        Ok(())
    }

    // ── AppConfig 整体读写 ──

    pub fn load_config(&self) -> Result<AppConfig, XkError> {
        let path = self.config_path();
        if !path.exists() {
            debug!("config.json not found, returning defaults");
            return Ok(AppConfig::default());
        }
        let data = std::fs::read_to_string(&path)
            .map_err(|e| XkError::Storage(
                format!("read config: {e}"),
            ))?;
        serde_json::from_str(&data).map_err(|e| {
            warn!("config.json parse error: {e}, returning defaults");
            XkError::Storage(format!("parse config: {e}"))
        })
    }

    pub fn save_config(&self, config: &AppConfig)
        -> Result<(), XkError>
    {
        self.ensure_dir()?;
        let data = serde_json::to_string_pretty(config)
            .map_err(|e| XkError::Storage(
                format!("serialize config: {e}"),
            ))?;
        std::fs::write(self.config_path(), data)
            .map_err(|e| XkError::Storage(
                format!("write config: {e}"),
            ))
    }

    // ── Connections ──

    pub fn load_connections(&self)
        -> Result<Vec<ConnectionConfig>, XkError>
    {
        Ok(self.load_config()?.connections)
    }

    pub fn save_connection(&self, conn: ConnectionConfig)
        -> Result<(), XkError>
    {
        let mut cfg = self.load_config()?;
        if let Some(pos) = cfg.connections
            .iter().position(|c| c.id == conn.id)
        {
            cfg.connections[pos] = conn;
        } else {
            cfg.connections.push(conn);
        }
        self.save_config(&cfg)
    }

    pub fn delete_connection(&self, id: &str)
        -> Result<(), XkError>
    {
        let mut cfg = self.load_config()?;
        cfg.connections.retain(|c| c.id != id);
        self.save_config(&cfg)
    }

    // ── Groups ──

    pub fn load_groups(&self)
        -> Result<Vec<Group>, XkError>
    {
        Ok(self.load_config()?.groups)
    }

    pub fn save_groups(&self, groups: Vec<Group>)
        -> Result<(), XkError>
    {
        let mut cfg = self.load_config()?;
        cfg.groups = groups;
        self.save_config(&cfg)
    }

    // ── Settings ──

    pub fn load_settings(&self)
        -> Result<AppSettings, XkError>
    {
        Ok(self.load_config()?.settings)
    }

    pub fn save_settings(&self, settings: AppSettings)
        -> Result<(), XkError>
    {
        let mut cfg = self.load_config()?;
        cfg.settings = settings;
        self.save_config(&cfg)
    }

    // ── Tunnels ──

    pub fn load_tunnels(&self)
        -> Result<Vec<PortForwardRule>, XkError>
    {
        Ok(self.load_config()?.tunnels)
    }

    pub fn save_tunnels(&self, tunnels: Vec<PortForwardRule>)
        -> Result<(), XkError>
    {
        let mut cfg = self.load_config()?;
        cfg.tunnels = tunnels;
        self.save_config(&cfg)
    }
}

//! 传输控制：暂停 / 恢复 / 取消

use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};

use tokio::sync::Notify;

/// 单个传输任务的控制句柄
pub struct TransferControl {
    paused: AtomicBool,
    cancelled: AtomicBool,
    notify: Notify,
}

impl TransferControl {
    pub fn new() -> Self {
        Self {
            paused: AtomicBool::new(false),
            cancelled: AtomicBool::new(false),
            notify: Notify::new(),
        }
    }

    /// 暂停传输
    pub fn pause(&self) {
        self.paused.store(true, Ordering::SeqCst);
    }

    /// 恢复传输
    pub fn resume(&self) {
        self.paused.store(false, Ordering::SeqCst);
        self.notify.notify_waiters();
    }

    /// 取消传输
    pub fn cancel(&self) {
        self.cancelled.store(true, Ordering::SeqCst);
        // 如果正在暂停等待，也需要唤醒以便退出
        self.paused.store(false, Ordering::SeqCst);
        self.notify.notify_waiters();
    }

    /// 检查点：在每个 chunk 之间调用。
    /// 若已暂停，阻塞直到恢复或取消。
    /// 返回 `true` 表示已取消，应立即中止传输。
    pub async fn check_point(&self) -> bool {
        if self.cancelled.load(Ordering::SeqCst) {
            return true;
        }
        while self.paused.load(Ordering::SeqCst) {
            self.notify.notified().await;
            if self.cancelled.load(Ordering::SeqCst) {
                return true;
            }
        }
        false
    }

    pub fn is_cancelled(&self) -> bool {
        self.cancelled.load(Ordering::SeqCst)
    }
}

/// 全局传输控制表：transfer_id → TransferControl
pub type TransferControlMap = Arc<Mutex<HashMap<String, Arc<TransferControl>>>>;

pub fn new_transfer_control_map() -> TransferControlMap {
    Arc::new(Mutex::new(HashMap::new()))
}

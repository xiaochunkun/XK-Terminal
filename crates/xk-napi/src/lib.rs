//! XK-Terminal NAPI-RS 导出层 — 鸿蒙 NEXT / ArkTS 绑定入口
//!
//! 通过 napi-rs 将 xk-core 的核心功能导出为 N-API 兼容的 .so，
//! 鸿蒙 ArkTS 通过 `import napiModule from 'libxk_napi.so'` 加载使用。
//!
//! 设计原则：
//! - 类型映射与 uniffi_api.rs 保持一致，确保三端行为统一
//! - 异步函数 → ArkTS Promise
//! - 会话事件通过 ThreadsafeFunction 回调推送
//! - 密钥存储采用 push 模式：ArkTS 从 HUKS 读取后通过 setSecret 注入 Rust

pub mod error;
pub mod types;
pub mod manager;

use napi_derive::napi;

/// 返回 Rust 核心版本字符串（最小验证用）
#[napi]
pub fn xk_core_version() -> String {
    env!("CARGO_PKG_VERSION").to_string()
}

//! Tauri command 处理器：文件管理操作（SFTP / FTP）

use std::path::PathBuf;
use std::sync::Arc;

use tauri::State;
use tokio::sync::Mutex;

use xk_core::SessionManager;
use xk_protocol::{FileEntry, SessionId, TransferControl, TransferControlMap};

/// 为 SSH 会话初始化 SFTP 子系统
#[tauri::command]
pub async fn init_sftp(
    state: State<'_, Arc<Mutex<SessionManager>>>,
    id: SessionId,
) -> Result<(), String> {
    let mut mgr = state.lock().await;
    mgr.init_sftp(&id).await.map_err(|e| e.to_string())
}

/// 列出远程目录内容
#[tauri::command]
pub async fn file_list(
    state: State<'_, Arc<Mutex<SessionManager>>>,
    id: SessionId,
    path: String,
) -> Result<Vec<FileEntry>, String> {
    let mgr = state.lock().await;
    mgr.file_list(&id, &path).await.map_err(|e| e.to_string())
}

/// 创建远程目录
#[tauri::command]
pub async fn file_mkdir(
    state: State<'_, Arc<Mutex<SessionManager>>>,
    id: SessionId,
    path: String,
) -> Result<(), String> {
    let mgr = state.lock().await;
    mgr.file_mkdir(&id, &path).await.map_err(|e| e.to_string())
}

/// 删除远程文件或目录
#[tauri::command]
pub async fn file_delete(
    state: State<'_, Arc<Mutex<SessionManager>>>,
    id: SessionId,
    path: String,
    is_dir: bool,
) -> Result<(), String> {
    let mgr = state.lock().await;
    mgr.file_delete(&id, &path, is_dir)
        .await
        .map_err(|e| e.to_string())
}

/// 重命名远程文件或目录
#[tauri::command]
pub async fn file_rename(
    state: State<'_, Arc<Mutex<SessionManager>>>,
    id: SessionId,
    old_path: String,
    new_path: String,
) -> Result<(), String> {
    let mgr = state.lock().await;
    mgr.file_rename(&id, &old_path, &new_path)
        .await
        .map_err(|e| e.to_string())
}

/// 上传本地文件到远程
#[tauri::command]
pub async fn file_upload(
    state: State<'_, Arc<Mutex<SessionManager>>>,
    control_map: State<'_, TransferControlMap>,
    id: SessionId,
    local_path: String,
    remote_path: String,
    transfer_id: String,
) -> Result<(), String> {
    let control = Arc::new(TransferControl::new());
    {
        let mut map = control_map.lock().map_err(|e| e.to_string())?;
        map.insert(transfer_id.clone(), control.clone());
    }
    let local = PathBuf::from(&local_path);
    // 短暂持锁提取传输上下文，传输过程不占用 SessionManager 锁，
    // 避免大文件传输阻塞键盘输入等其他命令
    let ctx = {
        let mgr = state.lock().await;
        mgr.transfer_ctx(&id).map_err(|e| e.to_string())?
    };
    let result = ctx
        .upload(&local, &remote_path, control, Some(transfer_id.clone()))
        .await
        .map_err(|e| e.to_string());
    // 清理控制句柄
    {
        let mut map = control_map.lock().map_err(|e| e.to_string())?;
        map.remove(&transfer_id);
    }
    result
}

/// 暂停传输
#[tauri::command]
pub async fn transfer_pause(
    control_map: State<'_, TransferControlMap>,
    transfer_id: String,
) -> Result<(), String> {
    let map = control_map.lock().map_err(|e| e.to_string())?;
    match map.get(&transfer_id) {
        Some(ctrl) => { ctrl.pause(); Ok(()) }
        None => Err("transfer not found".into()),
    }
}

/// 恢复传输
#[tauri::command]
pub async fn transfer_resume(
    control_map: State<'_, TransferControlMap>,
    transfer_id: String,
) -> Result<(), String> {
    let map = control_map.lock().map_err(|e| e.to_string())?;
    match map.get(&transfer_id) {
        Some(ctrl) => { ctrl.resume(); Ok(()) }
        None => Err("transfer not found".into()),
    }
}

/// 取消传输
#[tauri::command]
pub async fn transfer_cancel(
    control_map: State<'_, TransferControlMap>,
    transfer_id: String,
) -> Result<(), String> {
    let map = control_map.lock().map_err(|e| e.to_string())?;
    match map.get(&transfer_id) {
        Some(ctrl) => { ctrl.cancel(); Ok(()) }
        None => Err("transfer not found".into()),
    }
}

/// 下载远程文件到本地
#[tauri::command]
pub async fn file_download(
    state: State<'_, Arc<Mutex<SessionManager>>>,
    control_map: State<'_, TransferControlMap>,
    id: SessionId,
    remote_path: String,
    local_path: String,
    transfer_id: String,
) -> Result<(), String> {
    let control = Arc::new(TransferControl::new());
    {
        let mut map = control_map.lock().map_err(|e| e.to_string())?;
        map.insert(transfer_id.clone(), control.clone());
    }
    let local = PathBuf::from(&local_path);
    // 短暂持锁提取传输上下文，传输过程不占用 SessionManager 锁
    let ctx = {
        let mgr = state.lock().await;
        mgr.transfer_ctx(&id).map_err(|e| e.to_string())?
    };
    let result = ctx
        .download(&remote_path, &local, control, Some(transfer_id.clone()))
        .await
        .map_err(|e| e.to_string());
    // 清理控制句柄
    {
        let mut map = control_map.lock().map_err(|e| e.to_string())?;
        map.remove(&transfer_id);
    }
    result
}

/// 读取远程文件内容（文本）
#[tauri::command]
pub async fn file_read(
    state: State<'_, Arc<Mutex<SessionManager>>>,
    id: SessionId,
    path: String,
) -> Result<String, String> {
    let mgr = state.lock().await;
    mgr.file_read(&id, &path).await.map_err(|e| e.to_string())
}

/// 写入远程文件内容（文本）
#[tauri::command]
pub async fn file_write(
    state: State<'_, Arc<Mutex<SessionManager>>>,
    id: SessionId,
    path: String,
    content: String,
) -> Result<(), String> {
    let mgr = state.lock().await;
    mgr.file_write(&id, &path, &content)
        .await
        .map_err(|e| e.to_string())
}

/// 修改远程文件权限
#[tauri::command]
pub async fn file_chmod(
    state: State<'_, Arc<Mutex<SessionManager>>>,
    id: SessionId,
    path: String,
    mode: u32,
) -> Result<(), String> {
    let mgr = state.lock().await;
    mgr.file_chmod(&id, &path, mode)
        .await
        .map_err(|e| e.to_string())
}

/// 递归下载远程目录到本地
#[tauri::command]
pub async fn file_download_dir(
    state: State<'_, Arc<Mutex<SessionManager>>>,
    control_map: State<'_, TransferControlMap>,
    id: SessionId,
    remote_dir: String,
    local_dir: String,
    transfer_id: Option<String>,
) -> Result<(), String> {
    let local = PathBuf::from(&local_dir);
    // 注册传输控制句柄，支持暂停/取消
    let control = Arc::new(TransferControl::new());
    if let Some(tid) = &transfer_id {
        let mut map = control_map.lock().map_err(|e| e.to_string())?;
        map.insert(tid.clone(), control.clone());
    }
    // 短暂持锁提取传输上下文，传输过程不占用 SessionManager 锁
    let ctx = {
        let mgr = state.lock().await;
        mgr.transfer_ctx(&id).map_err(|e| e.to_string())?
    };
    let result = ctx
        .download_dir(&remote_dir, &local, control, transfer_id.clone())
        .await
        .map_err(|e| e.to_string());
    if let Some(tid) = &transfer_id {
        let mut map = control_map.lock().map_err(|e| e.to_string())?;
        map.remove(tid);
    }
    result
}

/// 递归上传本地目录到远程
#[tauri::command]
pub async fn file_upload_dir(
    state: State<'_, Arc<Mutex<SessionManager>>>,
    control_map: State<'_, TransferControlMap>,
    id: SessionId,
    local_dir: String,
    remote_dir: String,
    transfer_id: Option<String>,
) -> Result<(), String> {
    let local = PathBuf::from(&local_dir);
    // 注册传输控制句柄，支持暂停/取消
    let control = Arc::new(TransferControl::new());
    if let Some(tid) = &transfer_id {
        let mut map = control_map.lock().map_err(|e| e.to_string())?;
        map.insert(tid.clone(), control.clone());
    }
    // 短暂持锁提取传输上下文，传输过程不占用 SessionManager 锁
    let ctx = {
        let mgr = state.lock().await;
        mgr.transfer_ctx(&id).map_err(|e| e.to_string())?
    };
    let result = ctx
        .upload_dir(&local, &remote_dir, control, transfer_id.clone())
        .await
        .map_err(|e| e.to_string());
    if let Some(tid) = &transfer_id {
        let mut map = control_map.lock().map_err(|e| e.to_string())?;
        map.remove(tid);
    }
    result
}

/// 跨服务器传输文件
#[tauri::command]
pub async fn file_transfer(
    state: State<'_, Arc<Mutex<SessionManager>>>,
    src_id: SessionId,
    dst_id: SessionId,
    src_path: String,
    dst_dir: String,
) -> Result<(), String> {
    let mgr = state.lock().await;
    mgr.file_transfer(&src_id, &dst_id, &src_path, &dst_dir)
        .await
        .map_err(|e| e.to_string())
}

use tauri::State;

use xk_mcp::McpState;

#[cfg(windows)]
use winreg::{enums::HKEY_CURRENT_USER, RegKey};

const AUTOSTART_REG_PATH: &str = r"Software\Microsoft\Windows\CurrentVersion\Run";
const AUTOSTART_VALUE_NAME: &str = "XkTerminal";

#[tauri::command]
pub async fn mcp_set_active_session(
    state: State<'_, McpState>,
    session_id: Option<String>,
) -> Result<(), String> {
    let mut inner = state.lock().await;
    inner.active_session_id = session_id;
    Ok(())
}

#[tauri::command]
pub fn set_autostart(enabled: bool) -> Result<(), String> {
    #[cfg(windows)]
    {
        let hkcu = RegKey::predef(HKEY_CURRENT_USER);
        let (key, _) = hkcu
            .create_subkey(AUTOSTART_REG_PATH)
            .map_err(|err| format!("打开启动项注册表失败: {err}"))?;

        if enabled {
            let exe_path =
                std::env::current_exe().map_err(|err| format!("读取当前程序路径失败: {err}"))?;
            let value = format!("\"{}\"", exe_path.display());
            key.set_value(AUTOSTART_VALUE_NAME, &value)
                .map_err(|err| format!("写入启动项失败: {err}"))?;
        } else if let Err(err) = key.delete_value(AUTOSTART_VALUE_NAME) {
            if err.kind() != std::io::ErrorKind::NotFound {
                return Err(format!("移除启动项失败: {err}"));
            }
        }
    }

    #[cfg(not(windows))]
    {
        let _ = enabled;
    }

    Ok(())
}

#[tauri::command]
pub fn get_autostart() -> bool {
    #[cfg(windows)]
    {
        let hkcu = RegKey::predef(HKEY_CURRENT_USER);
        hkcu.open_subkey(AUTOSTART_REG_PATH)
            .ok()
            .and_then(|key| key.get_value::<String, _>(AUTOSTART_VALUE_NAME).ok())
            .map(|value| !value.trim().is_empty())
            .unwrap_or(false)
    }

    #[cfg(not(windows))]
    {
        false
    }
}

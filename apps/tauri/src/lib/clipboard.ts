import { readText, writeText } from '@tauri-apps/plugin-clipboard-manager';

/**
 * 统一走 Tauri 原生剪贴板能力，避免触发浏览器权限弹窗。
 */
export async function readClipboardText(): Promise<string> {
  return readText();
}

/**
 * 写入系统剪贴板文本。
 */
export async function writeClipboardText(text: string): Promise<void> {
  await writeText(text);
}

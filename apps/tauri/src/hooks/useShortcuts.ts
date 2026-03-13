/**
 * useShortcuts hook
 *
 * 全局键盘快捷键绑定，在 App 顶层调用一次。
 *
 * - Ctrl+N  — 新建 SSH 连接（打开 ConnectionForm）
 * - Ctrl+T  — 新建本地终端
 * - Ctrl+W  — 关闭当前标签页
 * - Ctrl+Tab / Ctrl+Shift+Tab — 切换标签页
 * - Ctrl+I  — 切换 AI 面板
 * - Ctrl+K  — 打开命令面板
 *
 * 同时禁用 Tauri WebView 中不需要的浏览器默认行为：
 * - 右键菜单、另存为、打印、刷新、查看源码、搜索等
 */

import { useEffect } from 'react';
import { useSessionStore } from '../stores/sessionStore';
import { useUiStore } from '../stores/uiStore';
import { api } from '../lib/tauri';
import { openLocalTerminal } from '../lib/sessionActions';

/** 需要屏蔽的 Ctrl 组合键（浏览器默认行为） */
const BLOCKED_CTRL_KEYS = new Set([
  's', // 另存为
  'p', // 打印
  'r', // 刷新
  'u', // 查看源码
  'g', // 查找下一个
  'f', // 页面搜索
  'j', // 下载页
]);

/** 需要屏蔽的功能键 */
const BLOCKED_F_KEYS = new Set([
  'F5',  // 刷新
  'F7',  // 光标浏览
]);

export function useShortcuts() {
  useEffect(() => {
    // ── 禁用浏览器右键菜单 ──
    const blockContextMenu = (e: MouseEvent) => e.preventDefault();
    window.addEventListener('contextmenu', blockContextMenu);

    // ── 禁用拖拽文件到窗口（防止 WebView 导航到文件） ──
    const blockDragOver = (e: DragEvent) => e.preventDefault();
    const blockDrop = (e: DragEvent) => e.preventDefault();
    window.addEventListener('dragover', blockDragOver);
    window.addEventListener('drop', blockDrop);

    const handler = (e: KeyboardEvent) => {
      // ── 屏蔽功能键 ──
      if (BLOCKED_F_KEYS.has(e.key)) {
        e.preventDefault();
        return;
      }

      const ctrl = e.ctrlKey || e.metaKey;
      if (!ctrl) return;

      // ── 屏蔽浏览器默认 Ctrl 快捷键 ──
      if (BLOCKED_CTRL_KEYS.has(e.key.toLowerCase())) {
        e.preventDefault();
        return;
      }

      // Ctrl+Shift+I — 屏蔽开发者工具（生产环境）
      if (e.shiftKey && e.key.toLowerCase() === 'i') {
        e.preventDefault();
        return;
      }

      // Ctrl+W — 关闭当前标签页
      if (e.key === 'w') {
        e.preventDefault();
        const { activeSessionId, removeSession } = useSessionStore.getState();
        if (activeSessionId) {
          api.sessionDisconnect(activeSessionId).catch(() => {});
          removeSession(activeSessionId);
        }
        return;
      }

      // Ctrl+N — 新建 SSH 连接（打开 ConnectionForm）
      if (e.key === 'n') {
        e.preventDefault();
        useUiStore.getState().setShowConnectionForm(true);
        return;
      }

      // Ctrl+Tab / Ctrl+Shift+Tab — 切换标签页
      if (e.key === 'Tab') {
        e.preventDefault();
        const { tabOrder, activeSessionId, setActiveSession } =
          useSessionStore.getState();
        if (tabOrder.length > 1 && activeSessionId) {
          const idx = tabOrder.indexOf(activeSessionId);
          const nextIdx = e.shiftKey
            ? (idx - 1 + tabOrder.length) % tabOrder.length
            : (idx + 1) % tabOrder.length;
          setActiveSession(tabOrder[nextIdx]);
        }
        return;
      }

      // Ctrl+I — 切换 AI 面板
      if (e.key === 'i') {
        e.preventDefault();
        useUiStore.getState().togglePanel('ai');
        return;
      }

      // Ctrl+K — 打开命令面板
      if (e.key === 'k') {
        e.preventDefault();
        useUiStore.getState().setCommandPaletteOpen(true);
        return;
      }

      // Ctrl+B — 切换广播模式
      if (e.key === 'b') {
        e.preventDefault();
        useSessionStore.getState().toggleBroadcast();
        return;
      }

      // Ctrl+T — 新建本地终端
      if (e.key === 't') {
        e.preventDefault();
        void openLocalTerminal();
        return;
      }
    };

    window.addEventListener('keydown', handler);
    return () => {
      window.removeEventListener('keydown', handler);
      window.removeEventListener('contextmenu', blockContextMenu);
      window.removeEventListener('dragover', blockDragOver);
      window.removeEventListener('drop', blockDrop);
    };
  }, []);
}

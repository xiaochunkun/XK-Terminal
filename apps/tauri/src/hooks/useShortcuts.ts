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
 */

import { useEffect } from 'react';
import { useSessionStore } from '../stores/sessionStore';
import { useUiStore } from '../stores/uiStore';
import { api } from '../lib/tauri';
import { openLocalTerminal } from '../lib/sessionActions';

export function useShortcuts() {
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      const ctrl = e.ctrlKey || e.metaKey;
      if (!ctrl) return;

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
    return () => window.removeEventListener('keydown', handler);
  }, []);
}

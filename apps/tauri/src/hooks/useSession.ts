/**
 * useSessionEvents hook
 *
 * 在 App 顶层调用一次，全局监听 Tauri 事件桥接发来的会话事件，
 * 将数据分发到对应的 xterm.js 终端实例和 sessionStore。
 */

import { useEffect } from 'react';
import { useSessionStore } from '../stores/sessionStore';
import { onSessionData, onSessionState, onSessionClosed } from '../lib/tauri';
import { terminalActionRegistry, terminalRegistry } from './useTerminal';

/**
 * 全局会话事件监听 — 在 App 根组件调用一次
 */
export function useSessionEvents() {
  const removeSession = useSessionStore((s) => s.removeSession);
  const updateSession = useSessionStore((s) => s.updateSession);

  useEffect(() => {
    // PTY 输出 → xterm.js 写入
    const unlistenData = onSessionData((id, data) => {
      const term = terminalRegistry.get(id);
      if (term) {
        term.write(data);
      }
    });

    // 会话状态变更 → store 更新
    const unlistenState = onSessionState((id, state) => {
      updateSession(id, {
        state: state as 'connecting' | 'connected' | 'disconnected' | 'error',
      });
    });

    // 会话关闭 → 移除标签页（本地终端直接移除，SSH 保留 disconnected 状态由用户手动关闭）
    const unlistenClosed = onSessionClosed((id) => {
      terminalRegistry.delete(id);
      terminalActionRegistry.delete(id);
      const session = useSessionStore.getState().sessions[id];
      if (session?.protocol === 'ssh') {
        updateSession(id, { state: 'disconnected' });
      } else {
        removeSession(id);
      }
    });

    return () => {
      unlistenData.then((fn) => fn());
      unlistenState.then((fn) => fn());
      unlistenClosed.then((fn) => fn());
    };
  }, [removeSession, updateSession]);
}

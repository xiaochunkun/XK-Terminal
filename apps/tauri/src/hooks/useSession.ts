/**
 * useSessionEvents hook
 *
 * 在 App 顶层调用一次，全局监听 Tauri 事件桥接发来的会话事件，
 * 将数据分发到对应的 xterm.js 终端实例和 sessionStore。
 */

import { useEffect } from 'react';
import { useSessionStore } from '../stores/sessionStore';
import { onSessionData, onSessionState, onSessionClosed } from '../lib/tauri';
import { cancelSessionReconnect, scheduleSessionReconnect } from '../lib/sessionActions';
import { bufferPendingOutput, clearPendingOutput, terminalRegistry } from './useTerminal';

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
      } else {
        // 终端尚未挂载（连接刚建立），先缓冲，注册时回放
        bufferPendingOutput(id, data);
      }
    });

    // 会话状态变更 → store 更新
    const unlistenState = onSessionState((id, state) => {
      updateSession(id, {
        state: state as 'connecting' | 'connected' | 'disconnected' | 'error',
      });
    });

    // 会话关闭 → 本地终端直接移除；SSH 保留标签并尝试自动重连
    const unlistenClosed = onSessionClosed((id) => {
      // 不在此处删除 terminalRegistry / terminalActionRegistry：
      // 手动断开的 SSH 标签会保留，删除后无法再复制/全选终端历史内容；
      // 注册表清理统一由 TerminalPane 卸载时的 cleanup 完成
      clearPendingOutput(id);
      const session = useSessionStore.getState().sessions[id];
      if (session?.protocol === 'ssh') {
        if (session.reconnectOnClose !== false) {
          scheduleSessionReconnect(id);
          return;
        }
        if (session.state === 'connected' || session.state === 'connecting' || session.state === 'reconnecting') {
          updateSession(id, { state: 'disconnected' });
        }
      } else {
        cancelSessionReconnect(id);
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

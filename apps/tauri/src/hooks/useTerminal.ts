/**
 * 终端实例注册表 + useTerminal hook
 *
 * xterm.js Terminal 实例不适合放在 React state 中（大量可变状态），
 * 因此使用一个全局 Map 管理，hook 负责注册/注销。
 */

import { useEffect, type MutableRefObject } from 'react';
import type { Terminal } from '@xterm/xterm';

// ---------------------------------------------------------------------------
// 全局终端注册表
// ---------------------------------------------------------------------------

/** sessionId → Terminal 实例 */
export const terminalRegistry = new Map<string, Terminal>();
export const terminalActionRegistry = new Map<string, { refit: () => void }>();

// ---------------------------------------------------------------------------
// useTerminal hook
// ---------------------------------------------------------------------------

/**
 * 将 xterm.js Terminal 实例注册到全局 registry，
 * 供 useSessionEvents 中收到 session:data 时写入对应终端。
 */
export function useTerminal(
  sessionId: string,
  termRef: MutableRefObject<Terminal | null>,
) {
  useEffect(() => {
    // 延迟注册：等 Terminal 实例就绪
    const timer = setTimeout(() => {
      if (termRef.current) {
        terminalRegistry.set(sessionId, termRef.current);
      }
    }, 0);

    return () => {
      clearTimeout(timer);
      terminalRegistry.delete(sessionId);
    };
  }, [sessionId, termRef]);
}

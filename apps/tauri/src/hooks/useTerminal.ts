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

/**
 * session:data 到达但对应终端尚未挂载时的暂存缓冲。
 * 连接建立后 PTY 输出（如 MOTD）可能早于 TerminalPane 注册到达，
 * 先缓存，终端注册时回放，避免丢失早期输出。
 */
const pendingOutput = new Map<string, Uint8Array[]>();
const MAX_PENDING_CHUNKS = 1024;

/** 终端未就绪时缓存输出数据（超出上限丢弃最旧数据） */
export function bufferPendingOutput(sessionId: string, data: Uint8Array) {
  const buf = pendingOutput.get(sessionId) ?? [];
  if (buf.length >= MAX_PENDING_CHUNKS) buf.shift();
  buf.push(data);
  pendingOutput.set(sessionId, buf);
}

/** 会话关闭时清理暂存缓冲 */
export function clearPendingOutput(sessionId: string) {
  pendingOutput.delete(sessionId);
}

// ---------------------------------------------------------------------------
// useTerminal hook
// ---------------------------------------------------------------------------

/**
 * 将 xterm.js Terminal 实例注册到全局 registry，
 * 供 useSessionEvents 中收到 session:data 时写入对应终端。
 * 注册时回放缓冲的早期输出。
 */
export function useTerminal(
  sessionId: string,
  termRef: MutableRefObject<Terminal | null>,
) {
  useEffect(() => {
    // 延迟注册：等 Terminal 实例就绪
    const timer = setTimeout(() => {
      const term = termRef.current;
      if (term) {
        terminalRegistry.set(sessionId, term);
        const buf = pendingOutput.get(sessionId);
        if (buf) {
          pendingOutput.delete(sessionId);
          for (const chunk of buf) {
            term.write(chunk);
          }
        }
      }
    }, 0);

    return () => {
      clearTimeout(timer);
      terminalRegistry.delete(sessionId);
    };
  }, [sessionId, termRef]);
}

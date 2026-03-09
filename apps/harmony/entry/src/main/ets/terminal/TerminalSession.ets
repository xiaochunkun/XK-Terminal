/**
 * 终端会话包装器
 *
 * 连接 NAPI SessionManager ↔ TerminalBuffer 的数据流：
 * - SessionManager.onEvent → 解码 → TerminalBuffer.feed()
 * - 用户键入 → SessionManager.write()
 * - 终端大小变化 → SessionManager.resize()
 */

import { TerminalBuffer } from './TerminalBuffer';
import { util } from '@kit.ArkTS';
import { hilog } from '@kit.PerformanceAnalysisKit';

const TAG = 'TerminalSession';
const DOMAIN = 0x0000;

/** 会话状态 */
export enum SessionState {
  Disconnected,
  Connecting,
  Connected,
  Error,
}

/** 终端会话 — 关联一个 TerminalBuffer 和一个 NAPI session */
export class TerminalSession {
  id: string = '';
  name: string = '';
  buffer: TerminalBuffer;
  state: SessionState = SessionState.Disconnected;
  errorMessage: string = '';

  private textDecoder: util.TextDecoder;

  constructor(cols: number, rows: number) {
    this.buffer = new TerminalBuffer(cols, rows);
    this.textDecoder = util.TextDecoder.create('utf-8');
  }

  /** 处理来自 NAPI 的会话事件 */
  handleEvent(eventType: string, sessionId: string, data?: ArrayBuffer, stateStr?: string): void {
    if (sessionId !== this.id) return;

    switch (eventType) {
      case 'data':
        if (data) {
          this.onData(data);
        }
        break;
      case 'state_changed':
        this.onStateChanged(stateStr || '');
        break;
      case 'closed':
        this.state = SessionState.Disconnected;
        hilog.info(DOMAIN, TAG, 'Session closed: %{public}s', this.id);
        break;
    }
  }

  /** 接收终端数据 → 解码 → feed 到 buffer */
  private onData(data: ArrayBuffer): void {
    try {
      const text = this.textDecoder.decodeToString(new Uint8Array(data));
      this.buffer.feed(text);
    } catch (err) {
      hilog.error(DOMAIN, TAG, 'Decode error: %{public}s', JSON.stringify(err));
    }
  }

  /** 状态变更处理 */
  private onStateChanged(stateStr: string): void {
    hilog.info(DOMAIN, TAG, 'State changed: %{public}s → %{public}s', this.id, stateStr);
    if (stateStr.includes('Connected')) {
      this.state = SessionState.Connected;
    } else if (stateStr.includes('Error')) {
      this.state = SessionState.Error;
      this.errorMessage = stateStr;
    }
  }

  /** 编码用户输入为 ArrayBuffer（供 manager.write 使用）*/
  static encodeInput(text: string): ArrayBuffer {
    const encoder = new util.TextEncoder();
    const arr = encoder.encodeInto(text);
    return arr.buffer as ArrayBuffer;
  }

  /** 调整终端大小 */
  resize(cols: number, rows: number): void {
    this.buffer.resize(cols, rows);
  }
}

/**
 * 终端会话管理器（ArkTS 侧）
 *
 * 管理多个 TerminalSession 实例，处理标签页切换。
 * 注意：这是 ArkTS 层的会话管理，底层通过 NAPI 调用 Rust SessionManager。
 */
export class TerminalSessionStore {
  sessions: TerminalSession[] = [];
  activeIndex: number = -1;

  get activeSession(): TerminalSession | null {
    if (this.activeIndex >= 0 && this.activeIndex < this.sessions.length) {
      return this.sessions[this.activeIndex];
    }
    return null;
  }

  /** 添加新会话 */
  addSession(session: TerminalSession): number {
    this.sessions.push(session);
    this.activeIndex = this.sessions.length - 1;
    return this.activeIndex;
  }

  /** 移除会话 */
  removeSession(sessionId: string): void {
    const idx = this.sessions.findIndex(s => s.id === sessionId);
    if (idx >= 0) {
      this.sessions.splice(idx, 1);
      if (this.activeIndex >= this.sessions.length) {
        this.activeIndex = this.sessions.length - 1;
      }
    }
  }

  /** 切换活跃标签页 */
  switchTo(index: number): void {
    if (index >= 0 && index < this.sessions.length) {
      this.activeIndex = index;
    }
  }

  /** 路由 NAPI 事件到对应 session */
  dispatchEvent(eventType: string, sessionId: string, data?: ArrayBuffer, state?: string): void {
    const session = this.sessions.find(s => s.id === sessionId);
    if (session) {
      session.handleEvent(eventType, sessionId, data, state);
    }
  }
}

import { create } from 'zustand';
import { api } from '../lib/tauri';

export type ViewMode = 'terminal' | 'sftp';
export type SessionState = 'connecting' | 'connected' | 'reconnecting' | 'disconnected' | 'error';

export const DEFAULT_RECONNECT_BACKOFF_MS = [1000, 2000, 5000] as const;
export const DEFAULT_MAX_RECONNECT_ATTEMPTS = DEFAULT_RECONNECT_BACKOFF_MS.length;

export interface SessionInfo {
  id: string;
  name: string;
  protocol: string;
  state: SessionState;
  connectionId?: string;
  viewMode: ViewMode;
  reconnectOnClose?: boolean;
  reconnectAttempts?: number;
  maxReconnectAttempts?: number;
  reconnectBackoffMs?: readonly number[];
  disconnectReason?: 'manual' | 'remote';
}

interface SessionStore {
  sessions: Record<string, SessionInfo>;
  activeSessionId: string | null;
  tabOrder: string[];
  broadcastMode: boolean;
  pinnedSessionIds: string[];

  addSession: (id: string, info: SessionInfo) => void;
  removeSession: (id: string) => void;
  setActiveSession: (id: string | null) => void;
  updateSession: (id: string, patch: Partial<SessionInfo>) => void;
  reorderTabs: (fromId: string, toIndex: number) => void;
  setViewMode: (id: string, mode: ViewMode) => void;
  toggleViewMode: (id: string) => void;
  toggleBroadcast: () => void;
  togglePinSession: (id: string) => void;
  closeOtherSessions: (keepId: string) => string[];
  closeRightSessions: (fromId: string) => string[];
}

export const useSessionStore = create<SessionStore>((set, get) => ({
  sessions: {},
  activeSessionId: null,
  tabOrder: [],
  broadcastMode: false,
  pinnedSessionIds: [],

  toggleBroadcast: () => set((s) => ({ broadcastMode: !s.broadcastMode })),

  togglePinSession: (id) =>
    set((s) => {
      if (!s.sessions[id]) return s;
      const exists = s.pinnedSessionIds.includes(id);
      const pinnedSessionIds = exists
        ? s.pinnedSessionIds.filter((item) => item !== id)
        : [...s.pinnedSessionIds, id];
      // 固定标签移到 tabOrder 前部，保证显示顺序与存储顺序一致
      // （拖拽排序、关闭右侧等操作都基于 tabOrder 下标）
      const pinnedSet = new Set(pinnedSessionIds);
      const tabOrder = [
        ...s.tabOrder.filter((t) => pinnedSet.has(t)),
        ...s.tabOrder.filter((t) => !pinnedSet.has(t)),
      ];
      return { pinnedSessionIds, tabOrder };
    }),

  addSession: (id, info) =>
    set((s) => ({
      sessions: {
        ...s.sessions,
        [id]: {
          reconnectOnClose: info.protocol === 'ssh',
          reconnectAttempts: 0,
          maxReconnectAttempts: DEFAULT_MAX_RECONNECT_ATTEMPTS,
          reconnectBackoffMs: DEFAULT_RECONNECT_BACKOFF_MS,
          ...info,
        },
      },
      tabOrder: [...s.tabOrder, id],
      activeSessionId: id,
    })),

  removeSession: (id) =>
    set((s) => {
      const { [id]: _, ...rest } = s.sessions;
      const newOrder = s.tabOrder.filter((t) => t !== id);
      const newPinned = s.pinnedSessionIds.filter((t) => t !== id);
      let newActive = s.activeSessionId;
      if (newActive === id) {
        const idx = s.tabOrder.indexOf(id);
        newActive = newOrder[Math.min(idx, newOrder.length - 1)] ?? null;
      }
      api.mcpSetActiveSession(newActive).catch(() => {});
      return {
        sessions: rest,
        tabOrder: newOrder,
        activeSessionId: newActive,
        pinnedSessionIds: newPinned,
      };
    }),

  setActiveSession: (id) => {
    set({ activeSessionId: id });
    api.mcpSetActiveSession(id).catch(() => {});
  },

  updateSession: (id, patch) =>
    set((s) => {
      if (!s.sessions[id]) return s;
      return {
        sessions: {
          ...s.sessions,
          [id]: { ...s.sessions[id], ...patch },
        },
      };
    }),

  reorderTabs: (fromId, toIndex) =>
    set((s) => {
      const newOrder = s.tabOrder.filter((id) => id !== fromId);
      newOrder.splice(toIndex, 0, fromId);
      return { tabOrder: newOrder };
    }),

  setViewMode: (id, mode) =>
    set((s) => {
      if (!s.sessions[id]) return s;
      return {
        sessions: {
          ...s.sessions,
          [id]: { ...s.sessions[id], viewMode: mode },
        },
      };
    }),

  toggleViewMode: (id) =>
    set((s) => {
      const info = s.sessions[id];
      // 仅 SSH 支持终端/文件双视图切换；FTP 固定 sftp，其余（local/telnet）固定 terminal
      if (!info || info.protocol !== 'ssh') return s;
      return {
        sessions: {
          ...s.sessions,
          [id]: { ...s.sessions[id], viewMode: info.viewMode === 'terminal' ? 'sftp' : 'terminal' },
        },
      };
    }),

  closeOtherSessions: (keepId) => {
    if (!get().sessions[keepId]) return [];
    const toClose = get().tabOrder.filter((id: string) => id !== keepId);
    set((s) => {
      const sessions = { [keepId]: s.sessions[keepId] };
      return {
        sessions,
        tabOrder: [keepId],
        activeSessionId: keepId,
        pinnedSessionIds: s.pinnedSessionIds.filter((id) => id === keepId),
      };
    });
    return toClose;
  },

  closeRightSessions: (fromId) => {
    const idx = get().tabOrder.indexOf(fromId);
    if (idx === -1) return [];
    const toClose: string[] = get().tabOrder.slice(idx + 1);
    set((s) => {
      const keepIds = s.tabOrder.slice(0, idx + 1);
      const sessions: Record<string, SessionInfo> = {};
      for (const id of keepIds) {
        if (s.sessions[id]) sessions[id] = s.sessions[id];
      }
      const newActive =
        keepIds.includes(s.activeSessionId ?? '') ? s.activeSessionId : fromId;
      return {
        sessions,
        tabOrder: keepIds,
        activeSessionId: newActive,
        pinnedSessionIds: s.pinnedSessionIds.filter((id) => keepIds.includes(id)),
      };
    });
    return toClose;
  },
}));


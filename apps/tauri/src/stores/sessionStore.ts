import { create } from 'zustand';
import { api } from '../lib/tauri';

export type ViewMode = 'terminal' | 'sftp';

export interface SessionInfo {
  id: string;
  name: string;
  protocol: string;
  state: 'connecting' | 'connected' | 'disconnected' | 'error';
  connectionId?: string;
  viewMode: ViewMode;
}

interface SessionStore {
  sessions: Record<string, SessionInfo>;
  activeSessionId: string | null;
  tabOrder: string[];
  broadcastMode: boolean;

  addSession: (id: string, info: SessionInfo) => void;
  removeSession: (id: string) => void;
  setActiveSession: (id: string | null) => void;
  updateSession: (id: string, patch: Partial<SessionInfo>) => void;
  reorderTabs: (fromId: string, toIndex: number) => void;
  setViewMode: (id: string, mode: ViewMode) => void;
  toggleViewMode: (id: string) => void;
  toggleBroadcast: () => void;
  closeOtherSessions: (keepId: string) => string[];
  closeRightSessions: (fromId: string) => string[];
}

export const useSessionStore = create<SessionStore>((set, get) => ({
  sessions: {},
  activeSessionId: null,
  tabOrder: [],
  broadcastMode: false,

  toggleBroadcast: () => set((s) => ({ broadcastMode: !s.broadcastMode })),

  addSession: (id, info) =>
    set((s) => ({
      sessions: { ...s.sessions, [id]: info },
      tabOrder: [...s.tabOrder, id],
      activeSessionId: id,
    })),

  removeSession: (id) =>
    set((s) => {
      const { [id]: _, ...rest } = s.sessions;
      const newOrder = s.tabOrder.filter((t) => t !== id);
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
    const toClose = get().tabOrder.filter((id: string) => id !== keepId);
    set((s) => {
      const sessions = { [keepId]: s.sessions[keepId] };
      return {
        sessions,
        tabOrder: [keepId],
        activeSessionId: keepId,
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
      return { sessions, tabOrder: keepIds, activeSessionId: newActive };
    });
    return toClose;
  },
}));

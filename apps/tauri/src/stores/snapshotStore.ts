import { create } from 'zustand';
import { api, type ServerSnapshot } from '../lib/tauri';
import { useSessionStore } from './sessionStore';

interface SnapshotStore {
  snapshots: ServerSnapshot[];
  capturing: boolean;
  captureProgress: number;

  loadSnapshots: () => void;
  captureSnapshot: (sessionId: string) => Promise<void>;
  deleteSnapshot: (id: string) => void;
}

const MAX_SNAPSHOTS = 50;

export const useSnapshotStore = create<SnapshotStore>((set) => ({
  snapshots: [],
  capturing: false,
  captureProgress: 0,

  loadSnapshots: () => {
    // 快照存储在本地 store 中（内存），可扩展为持久化
  },

  captureSnapshot: async (sessionId: string) => {
    set({ capturing: true, captureProgress: 0 });
    try {
      const sections = await api.snapshotCapture(sessionId);
      const session = useSessionStore.getState().sessions[sessionId];
      const snapshot: ServerSnapshot = {
        id: crypto.randomUUID(),
        time: Date.now(),
        host: session?.name ?? sessionId,
        hostAddr: '',
        sections,
      };

      set((s) => {
        const updated = [snapshot, ...s.snapshots];
        if (updated.length > MAX_SNAPSHOTS) updated.length = MAX_SNAPSHOTS;
        return { snapshots: updated, capturing: false, captureProgress: 10 };
      });
    } catch {
      set({ capturing: false });
    }
  },

  deleteSnapshot: (id: string) => {
    set((s) => ({
      snapshots: s.snapshots.filter((snap) => snap.id !== id),
    }));
  },
}));

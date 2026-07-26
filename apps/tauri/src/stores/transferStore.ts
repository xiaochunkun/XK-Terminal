import { create } from 'zustand';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type TransferStatus = 'active' | 'paused' | 'done' | 'error';
export type TransferDirection = 'upload' | 'download';

export interface TransferItem {
  id: string;
  direction: TransferDirection;
  fileName: string;
  status: TransferStatus;
  error?: string;
  /** 目录传输：已完成文件数 */
  filesDone?: number;
  /** 目录传输：文件总数 */
  filesTotal?: number;
  /** 已传输字节 */
  bytesDone?: number;
  /** 总字节 */
  bytesTotal?: number;
  startedAt: number;
  completedAt?: number;
}

interface TransferStore {
  /** sessionId → transfer items */
  transfers: Record<string, TransferItem[]>;

  addTransfer: (sessionId: string, item: TransferItem) => void;
  updateTransfer: (sessionId: string, id: string, update: Partial<TransferItem>) => void;
  removeTransfer: (sessionId: string, id: string) => void;
  clearCompleted: (sessionId: string) => void;
  clearAll: (sessionId: string) => void;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

let _counter = 0;

/** 生成唯一传输 ID */
export function createTransferId(): string {
  return `t_${Date.now()}_${++_counter}`;
}

// ---------------------------------------------------------------------------
// Store
// ---------------------------------------------------------------------------

export const useTransferStore = create<TransferStore>((set) => ({
  transfers: {},

  addTransfer: (sessionId, item) => {
    set((s) => {
      const list = s.transfers[sessionId] ?? [];
      return { transfers: { ...s.transfers, [sessionId]: [...list, item] } };
    });
  },

  updateTransfer: (sessionId, id, update) => {
    set((s) => {
      const list = s.transfers[sessionId];
      if (!list) return s;
      return {
        transfers: {
          ...s.transfers,
          [sessionId]: list.map((t) => (t.id === id ? { ...t, ...update } : t)),
        },
      };
    });
  },

  removeTransfer: (sessionId, id) => {
    set((s) => {
      const list = s.transfers[sessionId];
      if (!list) return s;
      return {
        transfers: {
          ...s.transfers,
          [sessionId]: list.filter((t) => t.id !== id),
        },
      };
    });
  },

  clearCompleted: (sessionId) => {
    set((s) => {
      const list = s.transfers[sessionId];
      if (!list) return s;
      return {
        transfers: {
          ...s.transfers,
          [sessionId]: list.filter((t) => t.status === 'active' || t.status === 'paused'),
        },
      };
    });
  },

  clearAll: (sessionId) => {
    set((s) => {
      if (!(sessionId in s.transfers)) return s;
      const { [sessionId]: _, ...rest } = s.transfers;
      return { transfers: rest };
    });
  },
}));

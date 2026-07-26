import { create } from 'zustand';
import { api, type SystemMetrics } from '../lib/tauri';

interface MonitorStore {
  metricsHistory: Record<string, SystemMetrics[]>;
  polling: boolean;
  pollTimer: ReturnType<typeof setInterval> | null;
  pollSessionId: string | null;

  startPolling: (sessionId: string) => void;
  stopPolling: () => void;
  getHistory: (sessionId: string) => SystemMetrics[];
  clearHistory: (sessionId: string) => void;
}

const MAX_POINTS = 60;

export const useMonitorStore = create<MonitorStore>((set, get) => ({
  metricsHistory: {},
  polling: false,
  pollTimer: null,
  pollSessionId: null,

  startPolling: (sessionId: string) => {
    const state = get();
    // 如果已经在轮询同一个会话，跳过
    if (state.polling && state.pollSessionId === sessionId) return;
    // 先停止旧的
    if (state.pollTimer) clearInterval(state.pollTimer);

    const doCollect = async () => {
      try {
        const metrics = await api.monitorCollect(sessionId);
        set((s) => {
          const history = s.metricsHistory[sessionId] ?? [];
          const updated = [...history, metrics];
          if (updated.length > MAX_POINTS) updated.splice(0, updated.length - MAX_POINTS);
          return {
            metricsHistory: { ...s.metricsHistory, [sessionId]: updated },
          };
        });
      } catch {
        // 采集失败忽略（会话可能已断开）
      }
    };

    // 立即采集一次
    doCollect();

    const timer = setInterval(doCollect, 5000);
    set({ polling: true, pollTimer: timer, pollSessionId: sessionId });
  },

  stopPolling: () => {
    const { pollTimer } = get();
    if (pollTimer) clearInterval(pollTimer);
    set({ polling: false, pollTimer: null, pollSessionId: null });
  },

  getHistory: (sessionId: string) => {
    return get().metricsHistory[sessionId] ?? [];
  },

  clearHistory: (sessionId: string) => {
    const state = get();
    // 被清理的会话正在轮询时一并停止
    if (state.pollSessionId === sessionId) {
      state.stopPolling();
    }
    set((s) => {
      if (!(sessionId in s.metricsHistory)) return s;
      const { [sessionId]: _, ...rest } = s.metricsHistory;
      return { metricsHistory: rest };
    });
  },
}));

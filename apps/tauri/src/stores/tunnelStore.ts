import { create } from 'zustand';
import { api, type PortForwardRule, type TunnelInfo } from '../lib/tauri';
import { useToastStore } from './toastStore';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface TunnelStore {
  rules: PortForwardRule[];
  runtimeState: Record<string, TunnelInfo>; // tunnelId → 运行时信息
  loading: boolean;

  loadRules: () => Promise<void>;
  saveRule: (rule: PortForwardRule) => Promise<void>;
  deleteRule: (id: string) => Promise<void>;
  startTunnel: (ruleId: string) => Promise<void>;
  stopTunnel: (tunnelId: string) => Promise<void>;
  refreshStatus: () => Promise<void>;
  autoStartTunnels: () => Promise<void>;
  activeCount: () => number;
}

// ---------------------------------------------------------------------------
// Store
// ---------------------------------------------------------------------------

export const useTunnelStore = create<TunnelStore>((set, get) => ({
  rules: [],
  runtimeState: {},
  loading: false,

  loadRules: async () => {
    set({ loading: true });
    try {
      const rules = await api.getTunnels();
      set({ rules });
    } catch (err) {
      console.error('Failed to load tunnel rules:', err);
    } finally {
      set({ loading: false });
    }
  },

  saveRule: async (rule) => {
    const { rules } = get();
    const exists = rules.findIndex((r) => r.id === rule.id);
    let newRules: PortForwardRule[];
    if (exists >= 0) {
      newRules = rules.map((r) => (r.id === rule.id ? rule : r));
    } else {
      newRules = [...rules, rule];
    }
    await api.saveTunnels(newRules);
    set({ rules: newRules });
  },

  deleteRule: async (id) => {
    const { rules, runtimeState } = get();
    // 如果隧道正在运行，先停止
    const runningEntry = Object.entries(runtimeState).find(
      ([, info]) => info.rule.id === id,
    );
    if (runningEntry) {
      try {
        await api.tunnelStop(runningEntry[0]);
      } catch {
        // best-effort
      }
    }
    const newRules = rules.filter((r) => r.id !== id);
    await api.saveTunnels(newRules);
    set({ rules: newRules });
    await get().refreshStatus();
  },

  startTunnel: async (ruleId) => {
    const rule = get().rules.find((r) => r.id === ruleId);
    if (!rule) return;
    try {
      await api.tunnelStart(rule);
      await get().refreshStatus();
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      useToastStore.getState().show({ type: 'error', message: `启动隧道失败: ${message}` });
    }
  },

  stopTunnel: async (tunnelId) => {
    try {
      await api.tunnelStop(tunnelId);
      await get().refreshStatus();
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      useToastStore.getState().show({ type: 'error', message: `停止隧道失败: ${message}` });
    }
  },

  refreshStatus: async () => {
    try {
      const list = await api.tunnelList();
      const runtimeState: Record<string, TunnelInfo> = {};
      for (const info of list) {
        runtimeState[info.id] = info;
      }
      set({ runtimeState });
    } catch {
      // silent
    }
  },

  autoStartTunnels: async () => {
    const { rules } = get();
    const showToast = useToastStore.getState().show;
    for (const rule of rules) {
      if (rule.auto_start && rule.enabled) {
        try {
          await api.tunnelStart(rule);
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          showToast({ type: 'error', message: `自动启动隧道「${rule.name}」失败: ${message}` });
        }
      }
    }
    await get().refreshStatus();
  },

  activeCount: () => {
    const { runtimeState } = get();
    return Object.values(runtimeState).filter(
      (info) => info.state === 'active',
    ).length;
  },
}));

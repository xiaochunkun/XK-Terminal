import { create } from 'zustand';
import { DEFAULT_AI_TOOL_APPROVAL_DENYLIST } from '../lib/aiToolPolicy';
import { api, type AiConfig, type AppSettings } from '../lib/tauri';
import { useToastStore } from './toastStore';

// ---------------------------------------------------------------------------
// Default values
// ---------------------------------------------------------------------------

const DEFAULT_AI_CONFIG: AiConfig = {
  endpoint: 'https://api.deepseek.com/v1',
  model: 'deepseek-chat',
  api_key_ref: 'ai_api_key',
  max_tokens: 4096,
  temperature: 0.7,
};

const DEFAULT_SETTINGS: AppSettings = {
  ai: DEFAULT_AI_CONFIG,
  never_ask_shortcut: false,
  font_size: 14,
  terminal_font_size: 14,
  ai_debug_log_enabled: true,
  ai_debug_log_max_kb: 64,
  ai_tool_max_rounds: 12,
  ai_tool_permission_mode: 'ask',
  ai_tool_approval_denylist: DEFAULT_AI_TOOL_APPROVAL_DENYLIST,
  shortcut_overrides: {},
};

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface SettingsStore {
  settings: AppSettings;
  loading: boolean;
  apiKey: string | null;

  loadSettings: () => Promise<void>;
  saveSettings: (settings: AppSettings) => Promise<boolean>;
  updateAiConfig: (config: Partial<AiConfig>) => Promise<void>;
  updateFontSize: (size: number) => Promise<void>;
  saveApiKey: (key: string) => Promise<void>;
  loadApiKey: () => Promise<void>;
  saveAll: () => Promise<void>;
}

// ---------------------------------------------------------------------------
// Store
// ---------------------------------------------------------------------------

export const useSettingsStore = create<SettingsStore>((set, get) => ({
  settings: DEFAULT_SETTINGS,
  loading: false,
  apiKey: null,

  loadSettings: async () => {
    set({ loading: true });
    try {
      const raw = await api.getSettings();
      if (raw) {
        // 深度合并，防止后端缺少新增字段导致前端崩溃
        const merged: AppSettings = {
          ...DEFAULT_SETTINGS,
          ...raw,
          ai: { ...DEFAULT_AI_CONFIG, ...raw.ai },
          shortcut_overrides: raw.shortcut_overrides ?? {},
          ai_debug_log_enabled: raw.ai_debug_log_enabled ?? DEFAULT_SETTINGS.ai_debug_log_enabled,
          ai_debug_log_max_kb: raw.ai_debug_log_max_kb ?? DEFAULT_SETTINGS.ai_debug_log_max_kb,
          ai_tool_approval_denylist: raw.ai_tool_approval_denylist ?? DEFAULT_AI_TOOL_APPROVAL_DENYLIST,
        };
        set({ settings: merged });
      }
    } catch {
      // use default settings
    }
    // Also load API key
    try {
      const key = await api.getSecret('ai_api_key');
      set({ apiKey: key });
    } catch {
      // noop
    }
    set({ loading: false });
  },

  saveSettings: async (settings) => {
    try {
      await api.saveSettings(settings);
      set({ settings });
      return true;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      useToastStore.getState().show({ type: 'error', message: `保存设置失败: ${message}` });
      return false;
    }
  },

  updateAiConfig: async (patch) => {
    const { settings } = get();
    const newSettings: AppSettings = {
      ...settings,
      ai: { ...settings.ai, ...patch },
    };
    await get().saveSettings(newSettings);
  },

  updateFontSize: async (size) => {
    const clamped = Math.max(10, Math.min(32, Math.round(size)));
    const { settings } = get();
    const newSettings: AppSettings = { ...settings, font_size: clamped };
    await get().saveSettings(newSettings);
  },

  saveApiKey: async (key) => {
    try {
      await api.setSecret('ai_api_key', key);
      set({ apiKey: key });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      useToastStore.getState().show({ type: 'error', message: `保存 API Key 失败: ${message}` });
    }
  },

  loadApiKey: async () => {
    try {
      const key = await api.getSecret('ai_api_key');
      set({ apiKey: key });
    } catch {
      // noop
    }
  },

  saveAll: async () => {
    const { settings } = get();
    const ok = await get().saveSettings(settings);
    if (ok) {
      useToastStore.getState().show({ type: 'success', message: '设置已保存' });
    }
  },
}));

import { create } from 'zustand';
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
};

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface SettingsStore {
  settings: AppSettings;
  loading: boolean;
  apiKey: string | null;

  loadSettings: () => Promise<void>;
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
      const settings = await api.getSettings();
      if (settings) {
        set({ settings });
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

  updateAiConfig: async (patch) => {
    const { settings } = get();
    const newSettings: AppSettings = {
      ...settings,
      ai: { ...settings.ai, ...patch },
    };
    try {
      await api.saveSettings(newSettings);
      set({ settings: newSettings });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      useToastStore.getState().show({ type: 'error', message: `保存设置失败: ${message}` });
    }
  },

  updateFontSize: async (size) => {
    const clamped = Math.max(10, Math.min(32, Math.round(size)));
    const { settings } = get();
    const newSettings: AppSettings = { ...settings, font_size: clamped };
    try {
      await api.saveSettings(newSettings);
      set({ settings: newSettings });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      useToastStore.getState().show({ type: 'error', message: `保存字体大小失败: ${message}` });
    }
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
    try {
      await api.saveSettings(settings);
      useToastStore.getState().show({ type: 'success', message: '设置已保存' });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      useToastStore.getState().show({ type: 'error', message: `保存设置失败: ${message}` });
    }
  },
}));

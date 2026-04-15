import { create } from 'zustand';

export type PanelId = 'connections' | 'ai' | 'docker' | 'snippets' | 'monitor' | 'snapshots' | 'tunnels' | 'settings';
export type SettingsSectionId = 'overview' | 'terminal' | 'shortcuts' | 'ai-provider' | 'ai-tools' | 'general' | 'about';

interface UiStore {
  activePanel: PanelId;
  settingsSection: SettingsSectionId;
  sidebarWidth: number;
  sidebarVisible: boolean;
  sidebarAnimating: boolean;
  showConnectionForm: boolean;
  commandPaletteOpen: boolean;
  setActivePanel: (panel: PanelId) => void;
  setSettingsSection: (section: SettingsSectionId) => void;
  setSidebarWidth: (width: number) => void;
  setSidebarAnimating: (animating: boolean) => void;
  toggleSidebar: () => void;
  togglePanel: (panel: PanelId) => void;
  setShowConnectionForm: (show: boolean) => void;
  setCommandPaletteOpen: (open: boolean) => void;
}

export const useUiStore = create<UiStore>((set, get) => ({
  activePanel: 'connections',
  settingsSection: 'overview',
  sidebarWidth: 350,
  sidebarVisible: true,
  sidebarAnimating: false,
  showConnectionForm: false,
  commandPaletteOpen: false,

  setActivePanel: (panel) => set({ activePanel: panel }),
  setSettingsSection: (section) => set({ settingsSection: section }),

  setSidebarWidth: (width) =>
    set({ sidebarWidth: Math.max(200, Math.min(420, width)) }),

  setSidebarAnimating: (animating) => set({ sidebarAnimating: animating }),

  toggleSidebar: () =>
    set((s) => ({ sidebarVisible: !s.sidebarVisible, sidebarAnimating: true })),

  togglePanel: (panel) => {
    const state = get();
    if (state.activePanel === panel && state.sidebarVisible) {
      set({ sidebarVisible: false });
    } else {
      set({ activePanel: panel, sidebarVisible: true });
    }
  },

  setShowConnectionForm: (show) => set({ showConnectionForm: show }),

  setCommandPaletteOpen: (open) => set({ commandPaletteOpen: open }),
}));

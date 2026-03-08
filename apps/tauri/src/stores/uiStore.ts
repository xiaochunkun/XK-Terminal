import { create } from 'zustand';

export type PanelId = 'connections' | 'terminal' | 'ai' | 'docker' | 'snippets' | 'batch' | 'monitor' | 'snapshots' | 'tunnels' | 'settings';

interface UiStore {
  activePanel: PanelId;
  sidebarWidth: number;
  sidebarVisible: boolean;
  showConnectionForm: boolean;
  commandPaletteOpen: boolean;
  setActivePanel: (panel: PanelId) => void;
  setSidebarWidth: (width: number) => void;
  toggleSidebar: () => void;
  togglePanel: (panel: PanelId) => void;
  setShowConnectionForm: (show: boolean) => void;
  setCommandPaletteOpen: (open: boolean) => void;
}

export const useUiStore = create<UiStore>((set, get) => ({
  activePanel: 'terminal',
  sidebarWidth: 280,
  sidebarVisible: true,
  showConnectionForm: false,
  commandPaletteOpen: false,

  setActivePanel: (panel) => set({ activePanel: panel }),

  setSidebarWidth: (width) =>
    set({ sidebarWidth: Math.max(200, Math.min(420, width)) }),

  toggleSidebar: () =>
    set((s) => ({ sidebarVisible: !s.sidebarVisible })),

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

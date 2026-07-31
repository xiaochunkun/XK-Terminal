import { create } from 'zustand';
import { api, type FileEntry } from '../lib/tauri';
import { useToastStore } from './toastStore';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type SortField = 'name' | 'size' | 'modified';

export type ClipboardMode = 'copy' | 'cut';

export interface ClipboardState {
  /** 被复制/剪切的源路径 */
  paths: string[];
  /** 复制 or 剪切 */
  mode: ClipboardMode;
  /** 来源 sessionId */
  sessionId: string;
  /** 来源浏览器实例 id（用于粘贴时查源条目） */
  browserId: string;
}

export interface BrowserState {
  currentPath: string;
  entries: FileEntry[];
  selectedPaths: Set<string>;
  sortField: SortField;
  sortAsc: boolean;
  loading: boolean;
  error: string | null;
  history: string[];
  historyIndex: number;
  /** 所属会话 id（API 调用目标；一个会话可有多个浏览器实例） */
  sessionId: string;
}

interface SftpStore {
  browsers: Record<string, BrowserState>;
  /** 文件剪贴板（跨 session 共享，用于复制/剪切后粘贴） */
  clipboard: ClipboardState | null;

  initBrowser: (browserId: string, sessionId?: string) => void;
  navigate: (browserId: string, path: string) => Promise<void>;
  refresh: (browserId: string) => Promise<void>;
  goUp: (browserId: string) => void;
  goBack: (browserId: string) => void;
  goForward: (browserId: string) => void;
  selectItem: (browserId: string, path: string, mode: 'single' | 'ctrl' | 'shift') => void;
  selectAll: (browserId: string) => void;
  clearSelection: (browserId: string) => void;
  setSort: (browserId: string, field: SortField, asc: boolean) => void;
  removeBrowser: (browserId: string) => void;
  /** 设置剪贴板（复制或剪切） */
  setClipboard: (sessionId: string, browserId: string, paths: string[], mode: ClipboardMode) => void;
  /** 清空剪贴板 */
  clearClipboard: () => void;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const DEFAULT_BROWSER: Omit<BrowserState, 'sessionId'> = {
  currentPath: '/',
  entries: [],
  selectedPaths: new Set(),
  sortField: 'name',
  sortAsc: true,
  loading: false,
  error: null,
  history: ['/'],
  historyIndex: 0,
};

/** 排序：目录在前，然后按 field 排序 */
function sortEntries(entries: FileEntry[], field: SortField, asc: boolean): FileEntry[] {
  return [...entries].sort((a, b) => {
    // 目录始终排在前面
    if (a.is_dir !== b.is_dir) return a.is_dir ? -1 : 1;

    let cmp = 0;
    switch (field) {
      case 'name':
        cmp = a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
        break;
      case 'size':
        cmp = a.size - b.size;
        break;
      case 'modified':
        cmp = (a.modified ?? 0) - (b.modified ?? 0);
        break;
    }
    return asc ? cmp : -cmp;
  });
}

/** 获取父目录路径 */
function parentPath(p: string): string {
  if (p === '/') return '/';
  const parts = p.replace(/\/$/, '').split('/');
  parts.pop();
  return parts.join('/') || '/';
}

// ---------------------------------------------------------------------------
// Store
// ---------------------------------------------------------------------------

export const useSftpStore = create<SftpStore>((set, get) => ({
  browsers: {},
  clipboard: null,

  initBrowser: (browserId, sessionId) => {
    set((s) => {
      if (s.browsers[browserId]) return s;
      return {
        browsers: {
          ...s.browsers,
          [browserId]: { ...DEFAULT_BROWSER, sessionId: sessionId ?? browserId, selectedPaths: new Set() },
        },
      };
    });
  },

  navigate: async (browserId, path) => {
    const store = get();
    const browser = store.browsers[browserId];
    if (!browser) return;

    // 设置 loading
    set((s) => ({
      browsers: {
        ...s.browsers,
        [browserId]: { ...s.browsers[browserId], loading: true, error: null },
      },
    }));

    try {
      const rawEntries = await api.fileList(browser.sessionId, path);
      const sorted = sortEntries(rawEntries, browser.sortField, browser.sortAsc);

      set((s) => {
        const prev = s.browsers[browserId];
        if (!prev) return s;

        // 维护历史：截断当前位置之后的历史，追加新路径
        const newHistory = [...prev.history.slice(0, prev.historyIndex + 1), path];
        return {
          browsers: {
            ...s.browsers,
            [browserId]: {
              ...prev,
              currentPath: path,
              entries: sorted,
              selectedPaths: new Set(),
              loading: false,
              error: null,
              history: newHistory,
              historyIndex: newHistory.length - 1,
            },
          },
        };
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      set((s) => {
        const prev = s.browsers[browserId];
        if (!prev) return s;
        return {
          browsers: {
            ...s.browsers,
            [browserId]: { ...prev, loading: false, error: message },
          },
        };
      });
      useToastStore.getState().show({ type: 'error', message: `加载目录失败: ${message}` });
    }
  },

  refresh: async (browserId) => {
    const browser = get().browsers[browserId];
    if (!browser) return;

    set((s) => ({
      browsers: {
        ...s.browsers,
        [browserId]: { ...s.browsers[browserId], loading: true, error: null },
      },
    }));

    try {
      const rawEntries = await api.fileList(browser.sessionId, browser.currentPath);
      const sorted = sortEntries(rawEntries, browser.sortField, browser.sortAsc);

      set((s) => {
        const prev = s.browsers[browserId];
        if (!prev) return s;
        return {
          browsers: {
            ...s.browsers,
            [browserId]: { ...prev, entries: sorted, loading: false, error: null },
          },
        };
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      set((s) => {
        const prev = s.browsers[browserId];
        if (!prev) return s;
        return {
          browsers: {
            ...s.browsers,
            [browserId]: { ...prev, loading: false, error: message },
          },
        };
      });
      useToastStore.getState().show({ type: 'error', message: `刷新失败: ${message}` });
    }
  },

  goUp: (browserId) => {
    const browser = get().browsers[browserId];
    if (!browser || browser.currentPath === '/') return;
    get().navigate(browserId, parentPath(browser.currentPath));
  },

  goBack: (browserId) => {
    const browser = get().browsers[browserId];
    if (!browser || browser.historyIndex <= 0) return;
    const newIndex = browser.historyIndex - 1;
    const targetPath = browser.history[newIndex];

    // 直接加载，不追加历史
    set((s) => ({
      browsers: {
        ...s.browsers,
        [browserId]: { ...s.browsers[browserId], loading: true, error: null },
      },
    }));

    api.fileList(browser.sessionId, targetPath).then((rawEntries) => {
      set((s) => {
        const prev = s.browsers[browserId];
        if (!prev) return s;
        const sorted = sortEntries(rawEntries, prev.sortField, prev.sortAsc);
        return {
          browsers: {
            ...s.browsers,
            [browserId]: {
              ...prev,
              currentPath: targetPath,
              entries: sorted,
              selectedPaths: new Set(),
              loading: false,
              error: null,
              historyIndex: newIndex,
            },
          },
        };
      });
    }).catch((err) => {
      const message = err instanceof Error ? err.message : String(err);
      set((s) => {
        const prev = s.browsers[browserId];
        if (!prev) return s;
        return {
          browsers: {
            ...s.browsers,
            [browserId]: { ...prev, loading: false, error: message },
          },
        };
      });
    });
  },

  goForward: (browserId) => {
    const browser = get().browsers[browserId];
    if (!browser || browser.historyIndex >= browser.history.length - 1) return;
    const newIndex = browser.historyIndex + 1;
    const targetPath = browser.history[newIndex];

    set((s) => ({
      browsers: {
        ...s.browsers,
        [browserId]: { ...s.browsers[browserId], loading: true, error: null },
      },
    }));

    api.fileList(browser.sessionId, targetPath).then((rawEntries) => {
      set((s) => {
        const prev = s.browsers[browserId];
        if (!prev) return s;
        const sorted = sortEntries(rawEntries, prev.sortField, prev.sortAsc);
        return {
          browsers: {
            ...s.browsers,
            [browserId]: {
              ...prev,
              currentPath: targetPath,
              entries: sorted,
              selectedPaths: new Set(),
              loading: false,
              error: null,
              historyIndex: newIndex,
            },
          },
        };
      });
    }).catch((err) => {
      const message = err instanceof Error ? err.message : String(err);
      set((s) => {
        const prev = s.browsers[browserId];
        if (!prev) return s;
        return {
          browsers: {
            ...s.browsers,
            [browserId]: { ...prev, loading: false, error: message },
          },
        };
      });
    });
  },

  selectItem: (browserId, path, mode) => {
    set((s) => {
      const browser = s.browsers[browserId];
      if (!browser) return s;

      const newSelected = new Set(browser.selectedPaths);

      switch (mode) {
        case 'single':
          newSelected.clear();
          newSelected.add(path);
          break;
        case 'ctrl':
          if (newSelected.has(path)) {
            newSelected.delete(path);
          } else {
            newSelected.add(path);
          }
          break;
        case 'shift': {
          // 范围选中：从最后选中项到当前项之间的所有项
          const paths = browser.entries.map((e) => e.path);
          const lastSelected = [...browser.selectedPaths].pop();
          const lastIdx = lastSelected ? paths.indexOf(lastSelected) : 0;
          const curIdx = paths.indexOf(path);
          if (lastIdx !== -1 && curIdx !== -1) {
            const [start, end] = lastIdx < curIdx ? [lastIdx, curIdx] : [curIdx, lastIdx];
            for (let i = start; i <= end; i++) {
              newSelected.add(paths[i]);
            }
          }
          break;
        }
      }

      return {
        browsers: {
          ...s.browsers,
          [browserId]: { ...browser, selectedPaths: newSelected },
        },
      };
    });
  },

  selectAll: (browserId) => {
    set((s) => {
      const browser = s.browsers[browserId];
      if (!browser) return s;
      return {
        browsers: {
          ...s.browsers,
          [browserId]: {
            ...browser,
            selectedPaths: new Set(browser.entries.map((e) => e.path)),
          },
        },
      };
    });
  },

  clearSelection: (browserId) => {
    set((s) => {
      const browser = s.browsers[browserId];
      if (!browser) return s;
      return {
        browsers: {
          ...s.browsers,
          [browserId]: { ...browser, selectedPaths: new Set() },
        },
      };
    });
  },

  setSort: (browserId, field, asc) => {
    set((s) => {
      const browser = s.browsers[browserId];
      if (!browser) return s;
      const sorted = sortEntries(browser.entries, field, asc);
      return {
        browsers: {
          ...s.browsers,
          [browserId]: { ...browser, entries: sorted, sortField: field, sortAsc: asc },
        },
      };
    });
  },

  removeBrowser: (browserId) => {
    set((s) => {
      const { [browserId]: _, ...rest } = s.browsers;
      // 如果剪贴板属于被移除的浏览器实例，清空它
      const clipboard = s.clipboard?.browserId === browserId ? null : s.clipboard;
      return { browsers: rest, clipboard };
    });
  },

  setClipboard: (sessionId, browserId, paths, mode) => {
    if (paths.length === 0) return;
    set({ clipboard: { paths, mode, sessionId, browserId } });
  },

  clearClipboard: () => {
    set({ clipboard: null });
  },
}));

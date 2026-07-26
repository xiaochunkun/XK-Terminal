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
}

interface SftpStore {
  browsers: Record<string, BrowserState>;
  /** 文件剪贴板（跨 session 共享，用于复制/剪切后粘贴） */
  clipboard: ClipboardState | null;

  initBrowser: (sessionId: string) => void;
  navigate: (sessionId: string, path: string) => Promise<void>;
  refresh: (sessionId: string) => Promise<void>;
  goUp: (sessionId: string) => void;
  goBack: (sessionId: string) => void;
  goForward: (sessionId: string) => void;
  selectItem: (sessionId: string, path: string, mode: 'single' | 'ctrl' | 'shift') => void;
  selectAll: (sessionId: string) => void;
  clearSelection: (sessionId: string) => void;
  setSort: (sessionId: string, field: SortField, asc: boolean) => void;
  removeBrowser: (sessionId: string) => void;
  /** 设置剪贴板（复制或剪切） */
  setClipboard: (sessionId: string, paths: string[], mode: ClipboardMode) => void;
  /** 清空剪贴板 */
  clearClipboard: () => void;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const DEFAULT_BROWSER: BrowserState = {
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

  initBrowser: (sessionId) => {
    set((s) => {
      if (s.browsers[sessionId]) return s;
      return {
        browsers: { ...s.browsers, [sessionId]: { ...DEFAULT_BROWSER, selectedPaths: new Set() } },
      };
    });
  },

  navigate: async (sessionId, path) => {
    const store = get();
    const browser = store.browsers[sessionId];
    if (!browser) return;

    // 设置 loading
    set((s) => ({
      browsers: {
        ...s.browsers,
        [sessionId]: { ...s.browsers[sessionId], loading: true, error: null },
      },
    }));

    try {
      const rawEntries = await api.fileList(sessionId, path);
      const sorted = sortEntries(rawEntries, browser.sortField, browser.sortAsc);

      set((s) => {
        const prev = s.browsers[sessionId];
        if (!prev) return s;

        // 维护历史：截断当前位置之后的历史，追加新路径
        const newHistory = [...prev.history.slice(0, prev.historyIndex + 1), path];
        return {
          browsers: {
            ...s.browsers,
            [sessionId]: {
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
        const prev = s.browsers[sessionId];
        if (!prev) return s;
        return {
          browsers: {
            ...s.browsers,
            [sessionId]: { ...prev, loading: false, error: message },
          },
        };
      });
      useToastStore.getState().show({ type: 'error', message: `加载目录失败: ${message}` });
    }
  },

  refresh: async (sessionId) => {
    const browser = get().browsers[sessionId];
    if (!browser) return;

    set((s) => ({
      browsers: {
        ...s.browsers,
        [sessionId]: { ...s.browsers[sessionId], loading: true, error: null },
      },
    }));

    try {
      const rawEntries = await api.fileList(sessionId, browser.currentPath);
      const sorted = sortEntries(rawEntries, browser.sortField, browser.sortAsc);

      set((s) => {
        const prev = s.browsers[sessionId];
        if (!prev) return s;
        return {
          browsers: {
            ...s.browsers,
            [sessionId]: { ...prev, entries: sorted, loading: false, error: null },
          },
        };
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      set((s) => {
        const prev = s.browsers[sessionId];
        if (!prev) return s;
        return {
          browsers: {
            ...s.browsers,
            [sessionId]: { ...prev, loading: false, error: message },
          },
        };
      });
      useToastStore.getState().show({ type: 'error', message: `刷新失败: ${message}` });
    }
  },

  goUp: (sessionId) => {
    const browser = get().browsers[sessionId];
    if (!browser || browser.currentPath === '/') return;
    get().navigate(sessionId, parentPath(browser.currentPath));
  },

  goBack: (sessionId) => {
    const browser = get().browsers[sessionId];
    if (!browser || browser.historyIndex <= 0) return;
    const newIndex = browser.historyIndex - 1;
    const targetPath = browser.history[newIndex];

    // 直接加载，不追加历史
    set((s) => ({
      browsers: {
        ...s.browsers,
        [sessionId]: { ...s.browsers[sessionId], loading: true, error: null },
      },
    }));

    api.fileList(sessionId, targetPath).then((rawEntries) => {
      set((s) => {
        const prev = s.browsers[sessionId];
        if (!prev) return s;
        const sorted = sortEntries(rawEntries, prev.sortField, prev.sortAsc);
        return {
          browsers: {
            ...s.browsers,
            [sessionId]: {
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
        const prev = s.browsers[sessionId];
        if (!prev) return s;
        return {
          browsers: {
            ...s.browsers,
            [sessionId]: { ...prev, loading: false, error: message },
          },
        };
      });
    });
  },

  goForward: (sessionId) => {
    const browser = get().browsers[sessionId];
    if (!browser || browser.historyIndex >= browser.history.length - 1) return;
    const newIndex = browser.historyIndex + 1;
    const targetPath = browser.history[newIndex];

    set((s) => ({
      browsers: {
        ...s.browsers,
        [sessionId]: { ...s.browsers[sessionId], loading: true, error: null },
      },
    }));

    api.fileList(sessionId, targetPath).then((rawEntries) => {
      set((s) => {
        const prev = s.browsers[sessionId];
        if (!prev) return s;
        const sorted = sortEntries(rawEntries, prev.sortField, prev.sortAsc);
        return {
          browsers: {
            ...s.browsers,
            [sessionId]: {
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
        const prev = s.browsers[sessionId];
        if (!prev) return s;
        return {
          browsers: {
            ...s.browsers,
            [sessionId]: { ...prev, loading: false, error: message },
          },
        };
      });
    });
  },

  selectItem: (sessionId, path, mode) => {
    set((s) => {
      const browser = s.browsers[sessionId];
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
          [sessionId]: { ...browser, selectedPaths: newSelected },
        },
      };
    });
  },

  selectAll: (sessionId) => {
    set((s) => {
      const browser = s.browsers[sessionId];
      if (!browser) return s;
      return {
        browsers: {
          ...s.browsers,
          [sessionId]: {
            ...browser,
            selectedPaths: new Set(browser.entries.map((e) => e.path)),
          },
        },
      };
    });
  },

  clearSelection: (sessionId) => {
    set((s) => {
      const browser = s.browsers[sessionId];
      if (!browser) return s;
      return {
        browsers: {
          ...s.browsers,
          [sessionId]: { ...browser, selectedPaths: new Set() },
        },
      };
    });
  },

  setSort: (sessionId, field, asc) => {
    set((s) => {
      const browser = s.browsers[sessionId];
      if (!browser) return s;
      const sorted = sortEntries(browser.entries, field, asc);
      return {
        browsers: {
          ...s.browsers,
          [sessionId]: { ...browser, entries: sorted, sortField: field, sortAsc: asc },
        },
      };
    });
  },

  removeBrowser: (sessionId) => {
    set((s) => {
      const { [sessionId]: _, ...rest } = s.browsers;
      // 如果剪贴板属于被移除的 session，清空它
      const clipboard = s.clipboard?.sessionId === sessionId ? null : s.clipboard;
      return { browsers: rest, clipboard };
    });
  },

  setClipboard: (sessionId, paths, mode) => {
    if (paths.length === 0) return;
    set({ clipboard: { paths, mode, sessionId } });
  },

  clearClipboard: () => {
    set({ clipboard: null });
  },
}));

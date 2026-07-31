import { useEffect, useState, useCallback } from 'react';
import { useSessionStore } from '../../stores/sessionStore';
import { useSftpStore } from '../../stores/sftpStore';
import { useTransferStore } from '../../stores/transferStore';
import { useMonitorStore } from '../../stores/monitorStore';
import { useUiStore } from '../../stores/uiStore';
import { useSettingsStore } from '../../stores/settingsStore';
import TerminalPane from '../terminal/TerminalPane';
import FileExplorer from '../sftp/FileExplorer';
import FileEditor from '../sftp/FileEditor';
import WelcomePage from '../shared/WelcomePage';
import ConfirmDialog from '../shared/ConfirmDialog';
import { IconTerminal, IconFolder, IconX } from '../../lib/icons';
import type { FileEntry } from '../../lib/tauri';
import SettingsWorkspace from '../settings/SettingsWorkspace';
import { getDisplayShortcut, resolveShortcutBindings } from '../../lib/shortcuts';

/** 工作区标签：编辑文件 或 额外文件列表 */
type WorkTab =
  | { kind: 'file'; path: string; name: string }
  | { kind: 'list'; browserId: string; name: string };

/** 标签唯一 id：file 用 path，list 用 browserId */
function workTabId(t: WorkTab): string {
  return t.kind === 'file' ? t.path : t.browserId;
}

/** 单个会话的多标签编辑状态 */
interface SessionEditState {
  tabs: WorkTab[];
  /** 激活标签 id；null 表示默认文件列表 */
  activeId: string | null;
  /** 有未保存修改的文件路径集合 */
  modified: Set<string>;
}

let listSeq = 0;

export default function ContentArea() {
  const { sessions, activeSessionId, tabOrder, toggleViewMode } = useSessionStore();
  const activePanel = useUiStore((s) => s.activePanel);
  const shortcutOverrides = useSettingsStore((s) => s.settings.shortcut_overrides);
  const shortcutLabel = getDisplayShortcut(resolveShortcutBindings(shortcutOverrides).toggle_view_mode);

  // 每个会话的多文件编辑状态（sessionId → SessionEditState）
  const [editState, setEditState] = useState<Record<string, SessionEditState>>({});
  // 关闭未保存标签的确认弹窗
  const [closeConfirm, setCloseConfirm] = useState<{ sessionId: string; path: string; name: string } | null>(null);

  const handleOpenFile = useCallback((sessionId: string, entry: FileEntry) => {
    if (entry.is_dir) return;
    setEditState((prev) => {
      const cur = prev[sessionId] ?? { tabs: [], activeId: null, modified: new Set<string>() };
      const exists = cur.tabs.some((t) => t.kind === 'file' && t.path === entry.path);
      return {
        ...prev,
        [sessionId]: {
          ...cur,
          tabs: exists ? cur.tabs : [...cur.tabs, { kind: 'file', path: entry.path, name: entry.name }],
          activeId: entry.path,
        },
      };
    });
  }, []);

  const handleOpenDirList = useCallback((sessionId: string, entry: FileEntry) => {
    const browserId = `${sessionId}::list-${++listSeq}`;
    const sftp = useSftpStore.getState();
    sftp.initBrowser(browserId, sessionId);
    void sftp.navigate(browserId, entry.path);
    setEditState((prev) => {
      const cur = prev[sessionId] ?? { tabs: [], activeId: null, modified: new Set<string>() };
      return {
        ...prev,
        [sessionId]: {
          ...cur,
          tabs: [...cur.tabs, { kind: 'list', browserId, name: entry.name }],
          activeId: browserId,
        },
      };
    });
  }, []);

  const closeTab = useCallback((sessionId: string, id: string) => {
    setEditState((prev) => {
      const cur = prev[sessionId];
      if (!cur) return prev;
      const idx = cur.tabs.findIndex((t) => workTabId(t) === id);
      if (idx === -1) return prev;
      const closing = cur.tabs[idx];
      if (closing.kind === 'list') {
        useSftpStore.getState().removeBrowser(closing.browserId);
      }
      const tabs = cur.tabs.filter((t) => workTabId(t) !== id);
      const modified = new Set(cur.modified);
      modified.delete(id);
      const activeId = cur.activeId === id
        ? (tabs[Math.min(Math.max(idx, 0), tabs.length - 1)] ? workTabId(tabs[Math.min(Math.max(idx, 0), tabs.length - 1)]) : null)
        : cur.activeId;
      return { ...prev, [sessionId]: { tabs, activeId, modified } };
    });
  }, []);

  const requestCloseTab = useCallback((sessionId: string, tab: WorkTab) => {
    const id = workTabId(tab);
    if (tab.kind === 'file' && editState[sessionId]?.modified.has(tab.path)) {
      setCloseConfirm({ sessionId, path: tab.path, name: tab.name });
    } else {
      closeTab(sessionId, id);
    }
  }, [editState, closeTab]);

  const handleModifiedChange = useCallback((sessionId: string, path: string, isModified: boolean) => {
    setEditState((prev) => {
      const cur = prev[sessionId];
      if (!cur || cur.modified.has(path) === isModified) return prev;
      const modified = new Set(cur.modified);
      if (isModified) modified.add(path); else modified.delete(path);
      return { ...prev, [sessionId]: { ...cur, modified } };
    });
  }, []);

  const activateTab = useCallback((sessionId: string, id: string | null) => {
    setEditState((prev) => {
      const cur = prev[sessionId];
      if (!cur || cur.activeId === id) return prev;
      return { ...prev, [sessionId]: { ...cur, activeId: id } };
    });
  }, []);

  // 会话关闭时清理各关联 store（sftp 浏览器 / 传输记录 / 监控历史）
  const removeBrowser = useSftpStore((s) => s.removeBrowser);
  useEffect(() => {
    const currentIds = new Set(tabOrder);
    const browsers = useSftpStore.getState().browsers;
    for (const [bid, b] of Object.entries(browsers)) {
      if (!currentIds.has(b.sessionId)) removeBrowser(bid);
    }
    const transfers = useTransferStore.getState();
    for (const id of Object.keys(transfers.transfers)) {
      if (!currentIds.has(id)) transfers.clearAll(id);
    }
    const monitor = useMonitorStore.getState();
    for (const id of Object.keys(monitor.metricsHistory)) {
      if (!currentIds.has(id)) monitor.clearHistory(id);
    }
  }, [tabOrder, removeBrowser]);

  const showSettings = activePanel === 'settings';
  const hasSessions = tabOrder.length > 0;

  // 始终保持终端 DOM 挂载，通过 CSS display 切换可见性。
  // 避免 xterm.js 实例被卸载导致终端历史内容丢失。
  return (
    <div className="flex-1 bg-bg overflow-hidden relative flex flex-col">
      {/* 设置界面（单独的层，独立于标签页体系） */}
      {showSettings && <SettingsWorkspace />}

      {/* 无会话时的欢迎页 */}
      {!showSettings && !hasSessions && <WelcomePage />}

      {/* 标签页内容：即使被 settings 遮挡也保持挂载 */}
      {hasSessions && (
        <div
          className="absolute inset-0 flex flex-col"
          style={{ display: showSettings ? 'none' : 'flex' }}
        >
          {tabOrder.map((id) => {
            const info = sessions[id];
            if (!info) return null;
            const isActive = id === activeSessionId;
            const isFtp = info.protocol === 'ftp';
            const hasTerminal = !isFtp; // SSH, local, telnet all have terminal
            const hasSftp = info.protocol === 'ssh' || isFtp; // only SSH + FTP have file view
            const viewMode = info.viewMode ?? 'terminal';
            const showTerminal = hasTerminal && viewMode === 'terminal';
            const showSftp = hasSftp && (isFtp || viewMode === 'sftp');
            const edit = editState[id] ?? null;
            const workTabs = edit?.tabs ?? [];

            return (
              <div
                key={id}
                className="absolute inset-0 flex flex-col"
                style={{ display: isActive ? 'flex' : 'none' }}
              >
                {/* SSH 会话的视图切换按钮（仅 SSH 有终端+文件双视图） */}
                {info.protocol === 'ssh' && (
                  <ViewSwitcher
                    viewMode={viewMode}
                    onSwitch={() => toggleViewMode(id)}
                    shortcutLabel={shortcutLabel}
                  />
                )}

                {/* 终端视图（SSH / local / telnet） */}
                {hasTerminal && (
                  <div
                    className="flex-1 min-h-0"
                    style={{ display: showTerminal ? 'block' : 'none' }}
                  >
                    <TerminalPane sessionId={id} active={isActive && showTerminal} />
                  </div>
                )}

                {/* SFTP/文件视图（SSH + FTP） */}
                {showSftp && (
                  <div className="flex-1 min-h-0 flex flex-col">
                    {/* 标签栏：有打开标签时显示 */}
                    {workTabs.length > 0 && (
                      <div className="flex items-center h-8 bg-bg-deep border-b border-border shrink-0 overflow-x-auto">
                        <button
                          onClick={() => activateTab(id, null)}
                          title="返回文件列表"
                          className={`flex items-center gap-1 px-3 h-full text-xs border-r border-border shrink-0 transition-colors cursor-pointer
                            ${edit?.activeId === null ? 'bg-bg text-text' : 'text-text3 hover:text-text hover:bg-bg-hover'}`}
                        >
                          <IconFolder size={12} />
                          文件列表
                        </button>
                        {workTabs.map((t) => {
                          const tid = workTabId(t);
                          const isActiveTab = tid === edit?.activeId;
                          const isModified = t.kind === 'file' && (edit?.modified.has(t.path) ?? false);
                          return (
                            <div
                              key={tid}
                              onClick={() => activateTab(id, tid)}
                              title={t.kind === 'file' ? t.path : `文件列表：${t.name}`}
                              className={`flex items-center gap-1.5 px-3 h-full text-xs cursor-pointer border-r border-border shrink-0 transition-colors
                                ${isActiveTab ? 'bg-bg text-text' : 'text-text3 hover:text-text hover:bg-bg-hover'}`}
                            >
                              {t.kind === 'list' && <IconFolder size={11} className="shrink-0" />}
                              <span className="truncate max-w-40">{t.name}</span>
                              {isModified && <span className="text-warning">●</span>}
                              <button
                                onClick={(e) => { e.stopPropagation(); requestCloseTab(id, t); }}
                                className="p-0.5 rounded-xs hover:bg-bg-hover text-text3 hover:text-text"
                                title="关闭"
                              >
                                <IconX size={11} />
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    )}
                    {/* 编辑器全部挂载，display 切换，避免切标签丢失未保存内容 */}
                    {workTabs.filter((t): t is Extract<WorkTab, { kind: 'file' }> => t.kind === 'file').map((f) => (
                      <div
                        key={f.path}
                        className="flex-1 min-h-0 flex-col"
                        style={{ display: f.path === edit?.activeId ? 'flex' : 'none' }}
                      >
                        <FileEditor
                          sessionId={id}
                          filePath={f.path}
                          fileName={f.name}
                          onClose={() => closeTab(id, f.path)}
                          onModifiedChange={(m) => handleModifiedChange(id, f.path, m)}
                        />
                      </div>
                    ))}
                    {/* 额外文件列表标签：仅渲染激活的那个（状态在 sftpStore，卸载不丢） */}
                    {workTabs.filter((t): t is Extract<WorkTab, { kind: 'list' }> => t.kind === 'list' && t.browserId === edit?.activeId).map((l) => (
                      <FileExplorer
                        key={l.browserId}
                        sessionId={id}
                        browserId={l.browserId}
                        onOpenFile={(entry) => handleOpenFile(id, entry)}
                        onOpenDirInNewTab={(entry) => handleOpenDirList(id, entry)}
                      />
                    ))}
                    {/* 默认文件列表：无激活标签时显示 */}
                    {(edit?.activeId ?? null) === null && (
                      <FileExplorer
                        sessionId={id}
                        onOpenFile={(entry) => handleOpenFile(id, entry)}
                        onOpenDirInNewTab={(entry) => handleOpenDirList(id, entry)}
                      />
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* 关闭未保存文件确认 */}
      {closeConfirm && (
        <ConfirmDialog
          title="关闭文件"
          message={`「${closeConfirm.name}」有未保存的修改，确定关闭吗？`}
          confirmLabel="关闭"
          onConfirm={() => {
            const c = closeConfirm;
            setCloseConfirm(null);
            closeTab(c.sessionId, c.path);
          }}
          onCancel={() => setCloseConfirm(null)}
        />
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// ViewSwitcher - 终端 / 文件 切换按钮组
// ---------------------------------------------------------------------------

function ViewSwitcher({
  viewMode,
  onSwitch,
  shortcutLabel,
}: {
  viewMode: string;
  onSwitch: () => void;
  shortcutLabel: string;
}) {
  return (
    <div className="flex items-center h-7 px-2 bg-bg-deep border-b border-border gap-1 shrink-0">
      <button
        onClick={viewMode !== 'terminal' ? onSwitch : undefined}
        className={`flex items-center gap-1 px-2 py-0.5 rounded-sm text-xs transition-colors
          ${viewMode === 'terminal'
            ? 'bg-bg text-text'
            : 'text-text3 hover:text-text hover:bg-bg-hover cursor-pointer'
          }`}
      >
        <IconTerminal size={12} />
        终端
      </button>
      <button
        onClick={viewMode !== 'sftp' ? onSwitch : undefined}
        className={`flex items-center gap-1 px-2 py-0.5 rounded-sm text-xs transition-colors
          ${viewMode === 'sftp'
            ? 'bg-bg text-text'
            : 'text-text3 hover:text-text hover:bg-bg-hover cursor-pointer'
          }`}
      >
        <IconFolder size={12} />
        文件
      </button>
      <span className="ml-auto text-xs text-text3 opacity-60">{shortcutLabel}</span>
    </div>
  );
}

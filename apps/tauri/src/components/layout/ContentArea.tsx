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

/** 正在编辑的文件信息 */
interface EditingFile {
  path: string;
  name: string;
}

/** 单个会话的多文件编辑状态 */
interface SessionEditState {
  files: EditingFile[];
  /** 当前激活的文件路径；null 表示显示文件列表（标签仍保留） */
  activePath: string | null;
  /** 有未保存修改的文件路径集合 */
  modified: Set<string>;
}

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
      const cur = prev[sessionId] ?? { files: [], activePath: null, modified: new Set<string>() };
      const exists = cur.files.some((f) => f.path === entry.path);
      return {
        ...prev,
        [sessionId]: {
          ...cur,
          files: exists ? cur.files : [...cur.files, { path: entry.path, name: entry.name }],
          activePath: entry.path,
        },
      };
    });
  }, []);

  const closeFile = useCallback((sessionId: string, path: string) => {
    setEditState((prev) => {
      const cur = prev[sessionId];
      if (!cur) return prev;
      const idx = cur.files.findIndex((f) => f.path === path);
      const files = cur.files.filter((f) => f.path !== path);
      const modified = new Set(cur.modified);
      modified.delete(path);
      const activePath = cur.activePath === path
        ? files[Math.min(Math.max(idx, 0), files.length - 1)]?.path ?? null
        : cur.activePath;
      return { ...prev, [sessionId]: { files, activePath, modified } };
    });
  }, []);

  const requestCloseFile = useCallback((sessionId: string, path: string, name: string) => {
    if (editState[sessionId]?.modified.has(path)) {
      setCloseConfirm({ sessionId, path, name });
    } else {
      closeFile(sessionId, path);
    }
  }, [editState, closeFile]);

  const handleModifiedChange = useCallback((sessionId: string, path: string, isModified: boolean) => {
    setEditState((prev) => {
      const cur = prev[sessionId];
      if (!cur || cur.modified.has(path) === isModified) return prev;
      const modified = new Set(cur.modified);
      if (isModified) modified.add(path); else modified.delete(path);
      return { ...prev, [sessionId]: { ...cur, modified } };
    });
  }, []);

  const activateFile = useCallback((sessionId: string, path: string | null) => {
    setEditState((prev) => {
      const cur = prev[sessionId];
      if (!cur || cur.activePath === path) return prev;
      return { ...prev, [sessionId]: { ...cur, activePath: path } };
    });
  }, []);

  // 会话关闭时清理各关联 store（sftp 浏览器 / 传输记录 / 监控历史）
  const removeBrowser = useSftpStore((s) => s.removeBrowser);
  useEffect(() => {
    const currentIds = new Set(tabOrder);
    const browsers = useSftpStore.getState().browsers;
    for (const id of Object.keys(browsers)) {
      if (!currentIds.has(id)) removeBrowser(id);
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
            const editFiles = edit?.files ?? [];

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
                    {/* 编辑器标签栏：有打开文件时显示 */}
                    {editFiles.length > 0 && (
                      <div className="flex items-center h-8 bg-bg-deep border-b border-border shrink-0 overflow-x-auto">
                        <button
                          onClick={() => activateFile(id, null)}
                          title="返回文件列表"
                          className={`flex items-center gap-1 px-3 h-full text-xs border-r border-border shrink-0 transition-colors cursor-pointer
                            ${edit?.activePath === null ? 'bg-bg text-text' : 'text-text3 hover:text-text hover:bg-bg-hover'}`}
                        >
                          <IconFolder size={12} />
                          文件列表
                        </button>
                        {editFiles.map((f) => {
                          const isActiveTab = f.path === edit?.activePath;
                          const isModified = edit?.modified.has(f.path) ?? false;
                          return (
                            <div
                              key={f.path}
                              onClick={() => activateFile(id, f.path)}
                              title={f.path}
                              className={`flex items-center gap-1.5 px-3 h-full text-xs cursor-pointer border-r border-border shrink-0 transition-colors
                                ${isActiveTab ? 'bg-bg text-text' : 'text-text3 hover:text-text hover:bg-bg-hover'}`}
                            >
                              <span className="truncate max-w-40">{f.name}</span>
                              {isModified && <span className="text-warning">●</span>}
                              <button
                                onClick={(e) => { e.stopPropagation(); requestCloseFile(id, f.path, f.name); }}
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
                    {/* 所有编辑器保持挂载，display 切换，避免切标签丢失未保存内容 */}
                    {editFiles.map((f) => (
                      <div
                        key={f.path}
                        className="flex-1 min-h-0 flex-col"
                        style={{ display: f.path === edit?.activePath ? 'flex' : 'none' }}
                      >
                        <FileEditor
                          sessionId={id}
                          filePath={f.path}
                          fileName={f.name}
                          onClose={() => closeFile(id, f.path)}
                          onModifiedChange={(m) => handleModifiedChange(id, f.path, m)}
                        />
                      </div>
                    ))}
                    {/* 文件列表：无激活编辑文件时显示 */}
                    {(edit?.activePath ?? null) === null && (
                      <FileExplorer
                        sessionId={id}
                        onOpenFile={(entry) => handleOpenFile(id, entry)}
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
            closeFile(c.sessionId, c.path);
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

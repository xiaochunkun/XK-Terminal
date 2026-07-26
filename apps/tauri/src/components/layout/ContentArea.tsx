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
import { IconTerminal, IconFolder } from '../../lib/icons';
import type { FileEntry } from '../../lib/tauri';
import SettingsWorkspace from '../settings/SettingsWorkspace';
import { getDisplayShortcut, resolveShortcutBindings } from '../../lib/shortcuts';

/** 正在编辑的文件信息 */
interface EditingFile {
  path: string;
  name: string;
}

export default function ContentArea() {
  const { sessions, activeSessionId, tabOrder, toggleViewMode } = useSessionStore();
  const activePanel = useUiStore((s) => s.activePanel);
  const shortcutOverrides = useSettingsStore((s) => s.settings.shortcut_overrides);
  const shortcutLabel = getDisplayShortcut(resolveShortcutBindings(shortcutOverrides).toggle_view_mode);

  // 每个会话的当前编辑文件（sessionId → EditingFile | null）
  const [editingFiles, setEditingFiles] = useState<Record<string, EditingFile | null>>({});

  const handleOpenFile = useCallback((sessionId: string, entry: FileEntry) => {
    if (entry.is_dir) return;
    setEditingFiles((prev) => ({ ...prev, [sessionId]: { path: entry.path, name: entry.name } }));
  }, []);

  const handleCloseEditor = useCallback((sessionId: string) => {
    setEditingFiles((prev) => ({ ...prev, [sessionId]: null }));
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
            const editing = editingFiles[id] ?? null;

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
                    {editing ? (
                      <FileEditor
                        sessionId={id}
                        filePath={editing.path}
                        fileName={editing.name}
                        onClose={() => handleCloseEditor(id)}
                      />
                    ) : (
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

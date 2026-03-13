import { useEffect, useState, useCallback } from 'react';
import { useSessionStore } from '../../stores/sessionStore';
import { useSftpStore } from '../../stores/sftpStore';
import { useUiStore } from '../../stores/uiStore';
import TerminalPane from '../terminal/TerminalPane';
import FileExplorer from '../sftp/FileExplorer';
import FileEditor from '../sftp/FileEditor';
import WelcomePage from '../shared/WelcomePage';
import { IconTerminal, IconFolder } from '../../lib/icons';
import type { FileEntry } from '../../lib/tauri';
import SettingsWorkspace from '../settings/SettingsWorkspace';

/** 正在编辑的文件信息 */
interface EditingFile {
  path: string;
  name: string;
}

export default function ContentArea() {
  const { sessions, activeSessionId, tabOrder, toggleViewMode } = useSessionStore();
  const activePanel = useUiStore((s) => s.activePanel);

  // 每个会话的当前编辑文件（sessionId → EditingFile | null）
  const [editingFiles, setEditingFiles] = useState<Record<string, EditingFile | null>>({});

  const handleOpenFile = useCallback((sessionId: string, entry: FileEntry) => {
    if (entry.is_dir) return;
    setEditingFiles((prev) => ({ ...prev, [sessionId]: { path: entry.path, name: entry.name } }));
  }, []);

  const handleCloseEditor = useCallback((sessionId: string) => {
    setEditingFiles((prev) => ({ ...prev, [sessionId]: null }));
  }, []);

  // Ctrl+Shift+E 快捷键切换视图模式
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key === 'E') {
        e.preventDefault();
        if (activeSessionId) toggleViewMode(activeSessionId);
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [activeSessionId, toggleViewMode]);

  // 会话关闭时清理 sftpStore
  const removeBrowser = useSftpStore((s) => s.removeBrowser);
  useEffect(() => {
    const currentIds = new Set(tabOrder);
    const browsers = useSftpStore.getState().browsers;
    for (const id of Object.keys(browsers)) {
      if (!currentIds.has(id)) removeBrowser(id);
    }
  }, [tabOrder, removeBrowser]);

  if (activePanel === 'settings') {
    return <SettingsWorkspace />;
  }

  if (tabOrder.length === 0) {
    return <WelcomePage />;
  }

  return (
    <div className="flex-1 bg-bg overflow-hidden relative flex flex-col">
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
  );
}

// ---------------------------------------------------------------------------
// ViewSwitcher - 终端 / 文件 切换按钮组
// ---------------------------------------------------------------------------

function ViewSwitcher({
  viewMode,
  onSwitch,
}: {
  viewMode: string;
  onSwitch: () => void;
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
      <span className="ml-auto text-xs text-text3 opacity-60">Ctrl+Shift+E</span>
    </div>
  );
}

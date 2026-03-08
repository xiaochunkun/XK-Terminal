import { useCallback, useEffect, useRef, useState } from 'react';
import { useUiStore } from '../../stores/uiStore';
import { useSessionStore } from '../../stores/sessionStore';
import { useConnectionStore } from '../../stores/connectionStore';
import { useToastStore } from '../../stores/toastStore';
import { api, type ConnectionConfig } from '../../lib/tauri';
import { IconPlus, IconFolderPlus } from '../../lib/icons';
import ConnectionForm from '../connection/ConnectionForm';
import ConnectionList from '../connection/ConnectionList';
import AiPanel from '../ai/AiPanel';
import DockerPanel from '../docker/DockerPanel';
import SnippetPanel from '../snippet/SnippetPanel';
import BatchExecPanel from '../batch/BatchExecPanel';
import MonitorPanel from '../monitor/MonitorPanel';
import SnapshotPanel from '../snapshot/SnapshotPanel';
import TunnelPanel from '../tunnel/TunnelPanel';
import SettingsPanel from '../settings/SettingsPanel';

export default function Sidebar() {
  const { activePanel, sidebarWidth, setSidebarWidth } = useUiStore();
  const dragging = useRef(false);
  const startX = useRef(0);
  const startWidth = useRef(0);

  const onMouseDown = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault();
      dragging.current = true;
      startX.current = e.clientX;
      startWidth.current = sidebarWidth;
      document.body.style.cursor = 'col-resize';
      document.body.style.userSelect = 'none';
    },
    [sidebarWidth],
  );

  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      if (!dragging.current) return;
      const delta = e.clientX - startX.current;
      setSidebarWidth(startWidth.current + delta);
    };
    const onUp = () => {
      if (!dragging.current) return;
      dragging.current = false;
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
  }, [setSidebarWidth]);

  return (
    <aside
      className="relative flex flex-col shrink-0 bg-bg-surface border-r border-border overflow-hidden"
      style={{ width: sidebarWidth }}
    >
      {/* Panel Header */}
      <div className="flex items-center justify-between px-4 h-9 shrink-0 border-b border-border">
        <span className="text-text2 text-sm font-medium uppercase tracking-wider">
          {panelTitle(activePanel)}
        </span>
      </div>

      {/* Panel Content */}
      <div className="flex-1 overflow-y-auto p-3">
        <SidebarContent panel={activePanel} />
      </div>

      {/* Resize Handle */}
      <div
        onMouseDown={onMouseDown}
        className="absolute right-0 top-0 bottom-0 w-1 cursor-col-resize hover:bg-primary/40 transition-colors"
      />
    </aside>
  );
}

function panelTitle(panel: string): string {
  switch (panel) {
    case 'connections': return '连接';
    case 'terminal':    return '终端';
    case 'ai':          return 'AI 助手';
    case 'docker':      return 'Docker';
    case 'snippets':    return '命令片段';
    case 'batch':       return '批量执行';
    case 'monitor':     return '实时监控';
    case 'snapshots':   return '快照对比';
    case 'tunnels':     return '端口转发';
    case 'settings':    return '设置';
    default:            return panel;
  }
}

function SidebarContent({ panel }: { panel: string }) {
  switch (panel) {
    case 'connections':
      return <ConnectionPanel />;
    case 'terminal':
      return <TerminalPanel />;
    case 'ai':
      return <AiPanel />;
    case 'docker':
      return <DockerPanel />;
    case 'snippets':
      return <SnippetPanel />;
    case 'batch':
      return <BatchExecPanel />;
    case 'monitor':
      return <MonitorPanel />;
    case 'snapshots':
      return <SnapshotPanel />;
    case 'tunnels':
      return <TunnelPanel />;
    case 'settings':
      return <SettingsPanel />;
    default:
      return null;
  }
}

function TerminalPanel() {
  const addSession = useSessionStore((s) => s.addSession);
  const showToast = useToastStore((s) => s.show);

  async function handleNewLocalTerminal() {
    try {
      const sessionId = await api.localConnect();
      addSession(sessionId, {
        id: sessionId,
        name: '本地终端',
        protocol: 'local',
        state: 'connected',
        viewMode: 'terminal',
      });
    } catch (err) {
      showToast({ type: 'error', message: `创建终端失败: ${err}` });
    }
  }

  return (
    <div className="space-y-2">
      <button
        onClick={handleNewLocalTerminal}
        className="w-full flex items-center gap-2 px-3 py-2 rounded-md text-sm
          bg-bg-hover/50 hover:bg-bg-hover text-text2 hover:text-text
          transition-colors duration-fast"
      >
        <IconPlus size={14} />
        <span>新建本地终端</span>
      </button>
    </div>
  );
}

function ConnectionPanel() {
  const [showForm, setShowForm] = useState(false);
  const [editingConn, setEditingConn] = useState<ConnectionConfig | null>(null);
  const [connectingIds, setConnectingIds] = useState<Set<string>>(new Set());
  const { removeConnection, updateConnection, addGroup } = useConnectionStore();
  const { addSession, removeSession, sessions } = useSessionStore();
  const showToast = useToastStore((s) => s.show);

  async function handleConnect(conn: ConnectionConfig) {
    // RDP / VNC → 启动外部程序，不创建标签页
    if (conn.protocol === 'rdp') {
      try {
        await api.rdpLaunch(conn);
        showToast({ type: 'success', message: `RDP 已启动: ${conn.name}` });
        await updateConnection({ ...conn, updated_at: Date.now() }).catch(() => {});
      } catch (err) {
        showToast({ type: 'error', message: `启动 RDP 失败: ${err}` });
      }
      return;
    }
    if (conn.protocol === 'vnc') {
      try {
        await api.vncLaunch(conn);
        showToast({ type: 'success', message: `VNC 已启动: ${conn.name}` });
        await updateConnection({ ...conn, updated_at: Date.now() }).catch(() => {});
      } catch (err) {
        showToast({ type: 'error', message: `启动 VNC 失败: ${err}` });
      }
      return;
    }

    // 防抖：如果该连接正在连接中，忽略
    if (connectingIds.has(conn.id)) return;

    // 如果该连接已有活跃会话，切换到该标签页
    const existingSession = Object.values(sessions).find(
      (s) => s.connectionId === conn.id && (s.state === 'connecting' || s.state === 'connected'),
    );
    if (existingSession) {
      useSessionStore.getState().setActiveSession(existingSession.id);
      return;
    }

    // 创建 "connecting" 占位标签页
    const isFtp = conn.protocol === 'ftp';
    const viewMode = isFtp ? 'sftp' as const : 'terminal' as const;
    const tempId = crypto.randomUUID();
    setConnectingIds((prev) => new Set(prev).add(conn.id));
    addSession(tempId, {
      id: tempId,
      name: conn.name,
      protocol: conn.protocol,
      state: 'connecting',
      connectionId: conn.id,
      viewMode,
    });

    try {
      // 根据协议分发到不同的后端命令
      let sessionId: string;
      if (isFtp) {
        sessionId = await api.ftpConnect(conn);
      } else if (conn.protocol === 'telnet') {
        sessionId = await api.telnetConnect(conn);
      } else {
        sessionId = await api.sshConnect(conn);
      }
      // 替换临时 ID 为真实 sessionId
      removeSession(tempId);
      addSession(sessionId, {
        id: sessionId,
        name: conn.name,
        protocol: conn.protocol,
        state: 'connected',
        connectionId: conn.id,
        viewMode,
      });
      // 更新 updated_at 以刷新最近连接
      await updateConnection({ ...conn, updated_at: Date.now() }).catch(() => {});
    } catch (err) {
      removeSession(tempId);
      showToast({ type: 'error', message: `连接 ${conn.name} 失败: ${err}` });
    } finally {
      setConnectingIds((prev) => {
        const next = new Set(prev);
        next.delete(conn.id);
        return next;
      });
    }
  }

  function handleEdit(conn: ConnectionConfig) {
    setEditingConn(conn);
    setShowForm(true);
  }

  async function handleDelete(conn: ConnectionConfig) {
    if (!window.confirm(`确定删除连接「${conn.name}」？`)) return;
    try {
      await removeConnection(conn.id);
      showToast({ type: 'info', message: `已删除「${conn.name}」` });
    } catch (err) {
      showToast({ type: 'error', message: `删除失败: ${err}` });
    }
  }

  function handleSave() {
    setShowForm(false);
    setEditingConn(null);
  }

  async function handleNewGroup() {
    const name = window.prompt('输入分组名称');
    if (!name?.trim()) return;
    try {
      await addGroup({ id: crypto.randomUUID(), name: name.trim(), collapsed: false });
    } catch (err) {
      showToast({ type: 'error', message: `创建分组失败: ${err}` });
    }
  }

  return (
    <div className="space-y-2">
      {/* Action buttons */}
      <div className="flex items-center gap-1">
        <button
          onClick={() => { setEditingConn(null); setShowForm(true); }}
          className="flex-1 flex items-center justify-center gap-1.5 px-2 py-1.5 rounded-md text-xs
            bg-primary/10 hover:bg-primary/20 text-primary transition-colors"
        >
          <IconPlus size={13} />
          新建连接
        </button>
        <button
          onClick={handleNewGroup}
          className="p-1.5 rounded-md text-text3 hover:text-text2 hover:bg-bg-hover transition-colors"
          title="新建分组"
        >
          <IconFolderPlus size={15} />
        </button>
      </div>

      {/* Connection list */}
      <ConnectionList
        onConnect={handleConnect}
        onEdit={handleEdit}
        onDelete={handleDelete}
      />

      {/* Connection form dialog */}
      {showForm && (
        <ConnectionForm
          mode={editingConn ? 'edit' : 'create'}
          initial={editingConn}
          onSave={handleSave}
          onCancel={() => { setShowForm(false); setEditingConn(null); }}
        />
      )}
    </div>
  );
}


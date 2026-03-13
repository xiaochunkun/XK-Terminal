import { useCallback, useEffect, useRef, useState } from 'react';
import { useUiStore } from '../../stores/uiStore';
import { useConnectionStore } from '../../stores/connectionStore';
import { useToastStore } from '../../stores/toastStore';
import { type ConnectionConfig, type PortForwardRule } from '../../lib/tauri';
import { openConnectionSession } from '../../lib/sessionActions';
import { useTunnelStore } from '../../stores/tunnelStore';
import { IconPlus, IconFolderPlus, IconBatch, IconRefresh, IconX } from '../../lib/icons';
import ConnectionForm from '../connection/ConnectionForm';
import ConnectionList from '../connection/ConnectionList';
import TunnelForm from '../tunnel/TunnelForm';
import AiPanel from '../ai/AiPanel';
import DockerPanel from '../docker/DockerPanel';
import SnippetPanel from '../snippet/SnippetPanel';
import BatchExecPanel from '../batch/BatchExecPanel';
import MonitorPanel from '../monitor/MonitorPanel';
import SnapshotPanel from '../snapshot/SnapshotPanel';
import TunnelPanel from '../tunnel/TunnelPanel';
import SettingsPanel from '../settings/SettingsPanel';
import ConfirmDialog from '../shared/ConfirmDialog';

export default function Sidebar() {
  const { activePanel, sidebarWidth, setSidebarWidth } = useUiStore();
  const dragging = useRef(false);
  const startX = useRef(0);
  const startWidth = useRef(0);

  // 连接表单 & 批量执行弹窗状态（提升到 Sidebar 层级）
  const [showConnForm, setShowConnForm] = useState(false);
  const [editingConn, setEditingConn] = useState<ConnectionConfig | null>(null);
  const [showBatchDialog, setShowBatchDialog] = useState(false);
  const [showNewGroupDialog, setShowNewGroupDialog] = useState(false);

  // 端口转发表单状态
  const [showTunnelForm, setShowTunnelForm] = useState(false);
  const [editingTunnelRule, setEditingTunnelRule] = useState<PortForwardRule | null>(null);
  const tunnelLoading = useTunnelStore((s) => s.loading);
  const refreshTunnelStatus = useTunnelStore((s) => s.refreshStatus);

  const handleNewTunnelRule = useCallback(() => {
    setEditingTunnelRule(null);
    setShowTunnelForm(true);
  }, []);

  const handleEditTunnelRule = useCallback((rule: PortForwardRule) => {
    setEditingTunnelRule(rule);
    setShowTunnelForm(true);
  }, []);

  const handleTunnelFormClose = useCallback(() => {
    setShowTunnelForm(false);
    setEditingTunnelRule(null);
  }, []);

  const handleNewConnection = useCallback(() => {
    setEditingConn(null);
    setShowConnForm(true);
  }, []);

  const handleEditConnection = useCallback((conn: ConnectionConfig) => {
    setEditingConn(conn);
    setShowConnForm(true);
  }, []);

  const handleFormClose = useCallback(() => {
    setShowConnForm(false);
    setEditingConn(null);
  }, []);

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
        {activePanel === 'connections' && (
          <div className="flex items-center gap-0.5">
            <button
              onClick={() => setShowNewGroupDialog(true)}
              className="p-1 rounded-md text-text3 hover:text-text2 hover:bg-bg-hover transition-colors"
              title="新建分组"
            >
              <IconFolderPlus size={15} />
            </button>
            <button
              onClick={() => setShowBatchDialog(true)}
              className="p-1 rounded-md text-text3 hover:text-text2 hover:bg-bg-hover transition-colors"
              title="批量执行"
            >
              <IconBatch size={15} />
            </button>
            <button
              onClick={handleNewConnection}
              className="p-1 rounded-md text-text3 hover:text-text2 hover:bg-bg-hover transition-colors"
              title="新建连接"
            >
              <IconPlus size={15} />
            </button>
          </div>
        )}
        {activePanel === 'tunnels' && (
          <div className="flex items-center gap-0.5">
            <button
              onClick={handleNewTunnelRule}
              className="p-1 rounded-md text-text3 hover:text-text2 hover:bg-bg-hover transition-colors"
              title="新建规则"
            >
              <IconPlus size={15} />
            </button>
            <button
              onClick={() => refreshTunnelStatus()}
              className="p-1 rounded-md text-text3 hover:text-text2 hover:bg-bg-hover transition-colors"
              title="刷新状态"
              disabled={tunnelLoading}
            >
              <IconRefresh size={15} className={tunnelLoading ? 'animate-spin' : ''} />
            </button>
          </div>
        )}
      </div>

      {/* Panel Content */}
      <div className="flex-1 overflow-y-auto p-3">
        <SidebarContent panel={activePanel} onEditConnection={handleEditConnection} onEditTunnelRule={handleEditTunnelRule} />
      </div>

      {/* Resize Handle */}
      <div
        onMouseDown={onMouseDown}
        className="absolute right-0 top-0 bottom-0 w-1 cursor-col-resize hover:bg-primary/40 transition-colors"
      />

      {/* 新建/编辑连接表单 */}
      {showConnForm && (
        <ConnectionForm
          mode={editingConn ? 'edit' : 'create'}
          initial={editingConn}
          onSave={handleFormClose}
          onCancel={handleFormClose}
        />
      )}

      {/* 批量执行弹窗 */}
      {showBatchDialog && (
        <BatchExecDialog onClose={() => setShowBatchDialog(false)} />
      )}

      {/* 新建分组弹窗 */}
      {showNewGroupDialog && (
        <NewGroupDialog onClose={() => setShowNewGroupDialog(false)} />
      )}

      {/* 端口转发规则表单 */}
      {showTunnelForm && (
        <TunnelForm
          initial={editingTunnelRule}
          onSave={handleTunnelFormClose}
          onCancel={handleTunnelFormClose}
        />
      )}
    </aside>
  );
}

function panelTitle(panel: string): string {
  switch (panel) {
    case 'connections': return '连接管理';
    case 'ai':          return 'AI 助手';
    case 'docker':      return 'Docker';
    case 'snippets':    return '命令片段';
    case 'monitor':     return '实时监控';
    case 'snapshots':   return '快照对比';
    case 'tunnels':     return '端口转发';
    case 'settings':    return '设置';
    default:            return panel;
  }
}

function SidebarContent({ panel, onEditConnection, onEditTunnelRule }: { panel: string; onEditConnection: (conn: ConnectionConfig) => void; onEditTunnelRule: (rule: PortForwardRule) => void }) {
  switch (panel) {
    case 'connections':
      return <ConnectionPanel onEditConnection={onEditConnection} />;
    case 'ai':
      return <AiPanel />;
    case 'docker':
      return <DockerPanel />;
    case 'snippets':
      return <SnippetPanel />;
    case 'monitor':
      return <MonitorPanel />;
    case 'snapshots':
      return <SnapshotPanel />;
    case 'tunnels':
      return <TunnelPanel onEditRule={onEditTunnelRule} />;
    case 'settings':
      return <SettingsPanel />;
    default:
      return null;
  }
}

function ConnectionPanel({ onEditConnection }: { onEditConnection: (conn: ConnectionConfig) => void }) {
  const { removeConnection } = useConnectionStore();
  const showToast = useToastStore((s) => s.show);
  const [pendingDeleteConn, setPendingDeleteConn] = useState<ConnectionConfig | null>(null);

  async function handleConnect(conn: ConnectionConfig) {
    await openConnectionSession(conn);
  }

  async function handleDelete(conn: ConnectionConfig) {
    setPendingDeleteConn(conn);
  }

  async function confirmDelete(conn: ConnectionConfig) {
    try {
      await removeConnection(conn.id);
      showToast({ type: 'info', message: `已删除「${conn.name}」` });
    } catch (err) {
      showToast({ type: 'error', message: `删除失败: ${err}` });
    }
  }

  return (
    <>
      <ConnectionList
        onConnect={handleConnect}
        onEdit={onEditConnection}
        onDelete={handleDelete}
      />
      {pendingDeleteConn && (
        <ConfirmDialog
          title="删除连接"
          message={`确定删除连接「${pendingDeleteConn.name}」？`}
          confirmLabel="删除"
          danger
          onConfirm={() => {
            const conn = pendingDeleteConn;
            setPendingDeleteConn(null);
            void confirmDelete(conn);
          }}
          onCancel={() => setPendingDeleteConn(null)}
        />
      )}
    </>
  );
}

// ---------------------------------------------------------------------------
// NewGroupDialog — 新建分组弹窗
// ---------------------------------------------------------------------------

function NewGroupDialog({ onClose }: { onClose: () => void }) {
  const [name, setName] = useState('');
  const addGroup = useConnectionStore((s) => s.addGroup);
  const showToast = useToastStore((s) => s.show);

  async function handleSubmit() {
    if (!name.trim()) return;
    try {
      await addGroup({ id: crypto.randomUUID(), name: name.trim(), collapsed: false });
      onClose();
    } catch (err) {
      showToast({ type: 'error', message: `创建分组失败: ${err}` });
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50"
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div
        className="bg-bg-surface border border-border rounded-lg w-[360px] flex flex-col overflow-hidden"
        style={{ boxShadow: 'var(--shadow-modal)' }}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-border shrink-0">
          <h2 className="text-sm font-medium text-text">新建分组</h2>
          <button
            onClick={onClose}
            className="p-1 rounded-md hover:bg-bg-hover text-text3 hover:text-text transition-colors"
          >
            <IconX size={16} />
          </button>
        </div>
        {/* Body */}
        <div className="p-5 space-y-4">
          <div>
            <label className="block text-xs text-text2 mb-1.5">分组名称</label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') handleSubmit(); }}
              placeholder="输入分组名称..."
              className="form-input py-1.5 text-xs w-full"
              autoFocus
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              onClick={onClose}
              className="px-3 py-1.5 text-xs rounded-md text-text2 hover:bg-bg-hover transition-colors"
            >
              取消
            </button>
            <button
              onClick={handleSubmit}
              disabled={!name.trim()}
              className="px-3 py-1.5 text-xs rounded-md bg-primary text-white hover:bg-primary-hover
                disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
            >
              创建
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// BatchExecDialog — 将批量执行以弹窗形式展示
// ---------------------------------------------------------------------------

function BatchExecDialog({ onClose }: { onClose: () => void }) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50"
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div
        className="bg-bg-surface border border-border rounded-lg w-[500px] max-h-[80vh] flex flex-col overflow-hidden"
        style={{ boxShadow: 'var(--shadow-modal)' }}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-border shrink-0">
          <h2 className="text-sm font-medium text-text">批量执行</h2>
          <button
            onClick={onClose}
            className="p-1 rounded-md hover:bg-bg-hover text-text3 hover:text-text transition-colors"
          >
            <IconX size={16} />
          </button>
        </div>
        {/* Body */}
        <div className="flex-1 overflow-y-auto p-3">
          <BatchExecPanel />
        </div>
      </div>
    </div>
  );
}

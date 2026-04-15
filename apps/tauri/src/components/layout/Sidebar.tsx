import { useCallback, useEffect, useRef, useState } from 'react';
import { useUiStore } from '../../stores/uiStore';
import { useConnectionStore } from '../../stores/connectionStore';
import { useToastStore } from '../../stores/toastStore';
import { type ConnectionConfig, type PortForwardRule } from '../../lib/tauri';
import { openConnectionSession } from '../../lib/sessionActions';
import { useTunnelStore } from '../../stores/tunnelStore';
import { IconPlus, IconFolderPlus, IconBatch, IconRefresh } from '../../lib/icons';
import Modal from '../ui/Modal';
import Button from '../ui/Button';
import Input from '../ui/Input';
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

const headerActionClass =
  'inline-flex h-7 w-7 items-center justify-center rounded-md text-text3 transition-colors hover:bg-bg-hover hover:text-text2 disabled:cursor-not-allowed disabled:opacity-50';
const primaryHeaderActionClass =
  'inline-flex h-7 w-7 items-center justify-center rounded-md bg-primary/10 text-primary transition-colors hover:bg-primary/15';

export default function Sidebar() {
  const { activePanel, sidebarWidth, setSidebarWidth } = useUiStore();
  const sidebarVisible = useUiStore((s) => s.sidebarVisible);
  const sidebarAnimating = useUiStore((s) => s.sidebarAnimating);
  const dragging = useRef(false);
  const startX = useRef(0);
  const startWidth = useRef(0);

  // 连接表单 & 批量执行弹窗状态（提升到 Sidebar 层级）
  const [showConnForm, setShowConnForm] = useState(false);
  const [editingConn, setEditingConn] = useState<ConnectionConfig | null>(null);
  const [defaultGroupId, setDefaultGroupId] = useState<string | null>(null);
  const [showBatchDialog, setShowBatchDialog] = useState(false);
  const [showNewGroupDialog, setShowNewGroupDialog] = useState(false);
  const [editingGroupId, setEditingGroupId] = useState<string | null>(null);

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

  const handleNewConnection = useCallback((groupId: string | null = null) => {
    setEditingConn(null);
    setDefaultGroupId(groupId);
    setShowConnForm(true);
  }, []);

  const handleEditConnection = useCallback((conn: ConnectionConfig) => {
    setEditingConn(conn);
    setDefaultGroupId(null);
    setShowConnForm(true);
  }, []);

  const handleFormClose = useCallback(() => {
    setShowConnForm(false);
    setEditingConn(null);
    setDefaultGroupId(null);
  }, []);

  const handleGroupDialogClose = useCallback(() => {
    setShowNewGroupDialog(false);
    setEditingGroupId(null);
  }, []);

  const handleOpenRenameGroup = useCallback((groupId: string) => {
    setEditingGroupId(groupId);
    setShowNewGroupDialog(true);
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

  if (!sidebarVisible && !sidebarAnimating) {
    return null;
  }

  return (
    <aside
      className={`
        relative flex flex-col shrink-0 bg-bg-surface border-r border-border overflow-hidden
        ${sidebarAnimating && !sidebarVisible ? 'animate-sidebar-out' : ''}
        ${sidebarAnimating && sidebarVisible ? 'animate-sidebar-in' : ''}
      `}
      style={{
        width: sidebarWidth,
        minWidth: sidebarAnimating && !sidebarVisible ? 0 : sidebarWidth,
      }}
      onAnimationEnd={() => {
        useUiStore.getState().setSidebarAnimating(false);
      }}
    >
      {/* Panel Header */}
      <div className="flex items-center justify-between px-4 h-9 shrink-0 border-b border-border">
        <span className="text-text2 text-sm font-medium uppercase tracking-wider">
          {panelTitle(activePanel)}
        </span>
        {activePanel === 'connections' && (
          <div className="flex items-center gap-1">
            <button
              onClick={() => {
                setEditingGroupId(null);
                setShowNewGroupDialog(true);
              }}
              className={headerActionClass}
              title="新建分组"
              aria-label="新建分组"
            >
              <IconFolderPlus size={15} />
            </button>
            <button
              onClick={() => setShowBatchDialog(true)}
              className={headerActionClass}
              title="批量执行"
              aria-label="批量执行"
            >
              <IconBatch size={15} />
            </button>
            <button
              onClick={() => handleNewConnection()}
              className={primaryHeaderActionClass}
              title="新建终端"
              aria-label="新建终端"
            >
              <IconPlus size={15} />
            </button>
          </div>
        )}
        {activePanel === 'tunnels' && (
          <div className="flex items-center gap-1">
            <button
              onClick={handleNewTunnelRule}
              className={headerActionClass}
              title="新建规则"
              aria-label="新建规则"
            >
              <IconPlus size={15} />
            </button>
            <button
              onClick={() => refreshTunnelStatus()}
              className={headerActionClass}
              title="刷新状态"
              aria-label="刷新状态"
              disabled={tunnelLoading}
            >
              <IconRefresh size={15} className={tunnelLoading ? 'animate-spin' : ''} />
            </button>
          </div>
        )}
      </div>

      {/* Panel Content */}
      <div className="flex-1 overflow-y-auto p-3">
        <SidebarContent
          panel={activePanel}
          onEditConnection={handleEditConnection}
          onEditTunnelRule={handleEditTunnelRule}
          onCreateConnection={handleNewConnection}
          onRenameGroup={handleOpenRenameGroup}
        />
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
          initialGroupId={defaultGroupId}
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
        <NewGroupDialog groupId={editingGroupId} onClose={handleGroupDialogClose} />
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

function SidebarContent({ panel, onEditConnection, onEditTunnelRule, onCreateConnection, onRenameGroup }: { panel: string; onEditConnection: (conn: ConnectionConfig) => void; onEditTunnelRule: (rule: PortForwardRule) => void; onCreateConnection: (groupId?: string | null) => void; onRenameGroup: (groupId: string) => void }) {
  switch (panel) {
    case 'connections':
      return <ConnectionPanel onEditConnection={onEditConnection} onCreateConnection={onCreateConnection} onRenameGroup={onRenameGroup} />;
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

function ConnectionPanel({ onEditConnection, onCreateConnection, onRenameGroup }: { onEditConnection: (conn: ConnectionConfig) => void; onCreateConnection: (groupId?: string | null) => void; onRenameGroup: (groupId: string) => void }) {
  const { removeConnection, groups, removeGroup } = useConnectionStore();
  const showToast = useToastStore((s) => s.show);
  const [pendingDeleteConn, setPendingDeleteConn] = useState<ConnectionConfig | null>(null);
  const [pendingDeleteGroupId, setPendingDeleteGroupId] = useState<string | null>(null);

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

  async function confirmDeleteGroup(groupId: string) {
    const group = groups.find((item) => item.id === groupId);
    if (!group) return;
    try {
      await removeGroup(groupId);
      showToast({ type: 'info', message: `已删除分组「${group.name}」` });
    } catch (err) {
      showToast({ type: 'error', message: `删除分组失败: ${err}` });
    }
  }

  return (
    <>
      <ConnectionList
        onConnect={handleConnect}
        onEdit={onEditConnection}
        onDelete={handleDelete}
        onCreateInGroup={(groupId) => {
          setPendingDeleteConn(null);
          setPendingDeleteGroupId(null);
          onCreateConnection(groupId);
        }}
        onDeleteGroup={(groupId) => {
          setPendingDeleteConn(null);
          setPendingDeleteGroupId(groupId);
        }}
        onRenameGroup={(groupId) => {
          setPendingDeleteConn(null);
          setPendingDeleteGroupId(null);
          onRenameGroup(groupId);
        }}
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
      {pendingDeleteGroupId && (
        <ConfirmDialog
          title="删除分组"
          message={`确定删除分组「${groups.find((group) => group.id === pendingDeleteGroupId)?.name ?? ''}」？该分组下的连接将移动到未分组。`}
          confirmLabel="删除"
          danger
          onConfirm={() => {
            const groupId = pendingDeleteGroupId;
            setPendingDeleteGroupId(null);
            void confirmDeleteGroup(groupId);
          }}
          onCancel={() => setPendingDeleteGroupId(null)}
        />
      )}
    </>
  );
}

// ---------------------------------------------------------------------------
// NewGroupDialog — 新建分组弹窗
// ---------------------------------------------------------------------------

function NewGroupDialog({ groupId, onClose }: { groupId?: string | null; onClose: () => void }) {
  const groups = useConnectionStore((s) => s.groups);
  const addGroup = useConnectionStore((s) => s.addGroup);
  const updateGroup = useConnectionStore((s) => s.updateGroup);
  const showToast = useToastStore((s) => s.show);
  const editingGroup = groupId ? groups.find((group) => group.id === groupId) ?? null : null;
  const [name, setName] = useState(editingGroup?.name ?? '');

  async function handleSubmit() {
    const trimmedName = name.trim();
    if (!trimmedName) return;

    try {
      if (editingGroup) {
        await updateGroup(editingGroup.id, { name: trimmedName });
      } else {
        await addGroup({ id: crypto.randomUUID(), name: trimmedName, collapsed: false });
      }
      onClose();
    } catch (err) {
      showToast({
        type: 'error',
        message: `${editingGroup ? '更新' : '创建'}分组失败: ${err}`,
      });
    }
  }

  return (
    <Modal
      open
      title={editingGroup ? '重命名分组' : '新建分组'}
      width="sm"
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" size="sm" onClick={onClose}>取消</Button>
          <Button variant="primary" size="sm" onClick={handleSubmit} disabled={!name.trim()}>
            {editingGroup ? '保存' : '创建'}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div>
          <label className="block text-xs text-text2 mb-1.5">分组名称</label>
          <Input
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') handleSubmit(); }}
            placeholder="输入分组名称..."
            className="text-xs py-1.5"
            autoFocus
          />
        </div>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// BatchExecDialog — 将批量执行以弹窗形式展示
// ---------------------------------------------------------------------------

function BatchExecDialog({ onClose }: { onClose: () => void }) {
  return (
    <Modal
      open
      title="批量执行"
      width="lg"
      onClose={onClose}
    >
      <BatchExecPanel />
    </Modal>
  );
}

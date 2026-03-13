import { useState, useMemo, useCallback, useRef, useEffect } from 'react';
import { useConnectionStore } from '../../stores/connectionStore';
import { useSessionStore } from '../../stores/sessionStore';
import { useToastStore } from '../../stores/toastStore';
import { api, type ConnectionConfig } from '../../lib/tauri';
import { open as openDialog, save as saveDialog } from '@tauri-apps/plugin-dialog';
import {
  IconChevronDown,
  IconConnSSH,
  IconConnFTP,
  IconConnLocal,
  IconConnTelnet,
  IconConnRDP,
  IconConnVNC,
  IconSearch,
  IconEdit,
  IconTrash,
  IconPlay,
  IconDownload,
  IconUpload,
  type IconProps,
} from '../../lib/icons';

const UNGROUPED_DROP_ID = '__ungrouped__';

const protocolIcon: Record<string, React.ComponentType<IconProps>> = {
  ssh: IconConnSSH,
  ftp: IconConnFTP,
  local: IconConnLocal,
  telnet: IconConnTelnet,
  rdp: IconConnRDP,
  vnc: IconConnVNC,
};

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface ConnectionListProps {
  onConnect: (conn: ConnectionConfig) => void;
  onEdit: (conn: ConnectionConfig) => void;
  onDelete: (conn: ConnectionConfig) => void;
}

const TAG_COLORS = [
  'var(--primary)',
  'var(--success)',
  'var(--warning)',
  'var(--danger)',
  'var(--purple)',
  'var(--pink)',
  'var(--teal)',
  'var(--text2)',
];

// ---------------------------------------------------------------------------
// ConnectionList
// ---------------------------------------------------------------------------

export default function ConnectionList({
  onConnect,
  onEdit,
  onDelete,
}: ConnectionListProps) {
  const connections = useConnectionStore((s) => s.connections);
  const groups = useConnectionStore((s) => s.groups);
  const toggleGroupCollapse = useConnectionStore((s) => s.toggleGroupCollapse);
  const moveConnectionToGroup = useConnectionStore((s) => s.moveConnectionToGroup);
  const sessions = useSessionStore((s) => s.sessions);

  const [search, setSearch] = useState('');
  const [draggingConnId, setDraggingConnId] = useState<string | null>(null);
  const [dragOverGroupId, setDragOverGroupId] = useState<string | null | undefined>(undefined);
  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    conn: ConnectionConfig;
  } | null>(null);
  const pointerDragRef = useRef<{
    connId: string;
    startX: number;
    startY: number;
    dragging: boolean;
  } | null>(null);

  // Filter connections by search
  const filtered = useMemo(() => {
    if (!search.trim()) return connections;
    const q = search.toLowerCase();
    return connections.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.host.toLowerCase().includes(q) ||
        c.username.toLowerCase().includes(q),
    );
  }, [connections, search]);

  // Group connections
  const grouped = useMemo(() => {
    const map = new Map<string | null, ConnectionConfig[]>();
    for (const conn of filtered) {
      const gid = conn.group_id;
      if (!map.has(gid)) map.set(gid, []);
      map.get(gid)!.push(conn);
    }
    return map;
  }, [filtered]);

  // Check if a connection has an active session
  const hasActiveSession = useCallback(
    (connId: string) => {
      return Object.values(sessions).some(
        (s) =>
          (s as any).connectionId === connId &&
          (s.state === 'connecting' || s.state === 'connected'),
      );
    },
    [sessions],
  );

  const handleContextMenu = useCallback(
    (e: React.MouseEvent, conn: ConnectionConfig) => {
      e.preventDefault();
      setContextMenu({ x: e.clientX, y: e.clientY, conn });
    },
    [],
  );

  const closeContextMenu = useCallback(() => setContextMenu(null), []);
  const showToast = useToastStore((s) => s.show);
  const loadAll = useConnectionStore((s) => s.loadAll);
  const isDragging = draggingConnId !== null;

  const resolveGroupIdFromPoint = useCallback((clientX: number, clientY: number) => {
    const target = document.elementFromPoint(clientX, clientY);
    if (!(target instanceof HTMLElement)) return undefined;
    const dropZone = target.closest('[data-connection-group-id]') as HTMLElement | null;
    if (!dropZone) return undefined;
    const rawGroupId = dropZone.dataset.connectionGroupId;
    if (!rawGroupId) return undefined;
    return rawGroupId === UNGROUPED_DROP_ID ? null : rawGroupId;
  }, []);

  const clearPointerDrag = useCallback(() => {
    pointerDragRef.current = null;
    setDraggingConnId(null);
    setDragOverGroupId(undefined);
    document.body.style.cursor = '';
    document.body.style.userSelect = '';
  }, []);

  const handlePointerDown = useCallback(
    (e: React.PointerEvent, conn: ConnectionConfig) => {
      if (e.button !== 0) return;
      pointerDragRef.current = {
        connId: conn.id,
        startX: e.clientX,
        startY: e.clientY,
        dragging: false,
      };
    },
    [],
  );

  useEffect(() => {
    const handlePointerMove = (e: PointerEvent) => {
      const state = pointerDragRef.current;
      if (!state) return;

      if (!state.dragging) {
        const deltaX = e.clientX - state.startX;
        const deltaY = e.clientY - state.startY;
        if (Math.hypot(deltaX, deltaY) < 4) return;
        state.dragging = true;
        setDraggingConnId(state.connId);
        document.body.style.cursor = 'grabbing';
        document.body.style.userSelect = 'none';
      }

      setDragOverGroupId(resolveGroupIdFromPoint(e.clientX, e.clientY));
    };

    const handlePointerUp = (e: PointerEvent) => {
      const state = pointerDragRef.current;
      if (!state) return;

      const targetGroupId = state.dragging
        ? resolveGroupIdFromPoint(e.clientX, e.clientY)
        : undefined;
      const connId = state.connId;
      const didDrag = state.dragging;

      clearPointerDrag();

      if (!didDrag || targetGroupId === undefined) return;
      void moveConnectionToGroup(connId, targetGroupId).catch((err) => {
        showToast({ type: 'error', message: `移动失败: ${err}` });
      });
    };

    const handlePointerCancel = () => {
      clearPointerDrag();
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', handlePointerCancel);
    window.addEventListener('blur', handlePointerCancel);

    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerCancel);
      window.removeEventListener('blur', handlePointerCancel);
    };
  }, [clearPointerDrag, moveConnectionToGroup, resolveGroupIdFromPoint, showToast]);

  const handleExport = useCallback(async () => {
    try {
      const filePath = await saveDialog({
        defaultPath: 'xk-terminal-connections.json',
        title: '导出连接配置',
        filters: [{ name: 'JSON', extensions: ['json'] }],
      });
      if (!filePath) return;
      await api.exportConnections(filePath);
      showToast({ type: 'success', message: '连接配置已导出' });
    } catch (err) {
      showToast({ type: 'error', message: `导出失败: ${err}` });
    }
  }, [showToast]);

  const handleImport = useCallback(async () => {
    try {
      const filePath = await openDialog({
        title: '导入连接配置',
        filters: [{ name: 'JSON', extensions: ['json'] }],
      });
      if (!filePath) return;
      const count = await api.importConnections(filePath as string);
      showToast({ type: 'success', message: `已导入 ${count} 个连接` });
      await loadAll();
    } catch (err) {
      showToast({ type: 'error', message: `导入失败: ${err}` });
    }
  }, [showToast, loadAll]);

  return (
    <div className="flex flex-col gap-2" onClick={closeContextMenu}>
      {/* Search + Import/Export */}
      <div className="flex gap-1.5 items-center">
        <div className="relative flex-1">
          <IconSearch
            size={13}
            className="absolute left-2.5 top-1/2 -translate-y-1/2 text-text3"
          />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="搜索连接..."
            className="form-input pl-8 py-1 text-xs"
          />
        </div>
        <button
          onClick={handleImport}
          title="导入连接"
          className="p-1.5 rounded-md text-text3 hover:text-text2 hover:bg-bg-hover transition-colors"
        >
          <IconDownload size={14} />
        </button>
        <button
          onClick={handleExport}
          title="导出连接"
          className="p-1.5 rounded-md text-text3 hover:text-text2 hover:bg-bg-hover transition-colors"
        >
          <IconUpload size={14} />
        </button>
      </div>

      {/* Connection groups */}
      <div className="space-y-0.5">
        {/* Named groups */}
        {groups.map((group) => {
          const conns = grouped.get(group.id);
          if (!conns || conns.length === 0) {
            // Show empty group only if not searching
            if (search.trim()) return null;
          }
          return (
            <GroupSection
              key={group.id}
              groupId={group.id}
              name={group.name}
              collapsed={group.collapsed}
              onToggle={() => toggleGroupCollapse(group.id)}
              count={conns?.length ?? 0}
              dragActive={isDragging}
              isDragOver={dragOverGroupId === group.id}
            >
              {conns?.map((conn) => (
                <ConnectionItem
                  key={conn.id}
                  conn={conn}
                  active={hasActiveSession(conn.id)}
                  dragging={draggingConnId === conn.id}
                  onConnect={() => onConnect(conn)}
                  onContextMenu={(e) => handleContextMenu(e, conn)}
                  onPointerDown={(e) => handlePointerDown(e, conn)}
                />
              ))}
            </GroupSection>
          );
        })}

        {/* Ungrouped */}
        {(() => {
          const ungrouped = grouped.get(null) ?? [];
          if (ungrouped.length === 0) return null;
          return (
            <GroupSection
              groupId={null}
              name="未分组"
              collapsed={false}
              count={ungrouped.length}
              dragActive={isDragging}
              isDragOver={dragOverGroupId === null}
            >
              {ungrouped.map((conn) => (
                <ConnectionItem
                  key={conn.id}
                  conn={conn}
                  active={hasActiveSession(conn.id)}
                  dragging={draggingConnId === conn.id}
                  onConnect={() => onConnect(conn)}
                  onContextMenu={(e) => handleContextMenu(e, conn)}
                  onPointerDown={(e) => handlePointerDown(e, conn)}
                />
              ))}
            </GroupSection>
          );
        })()}

        {/* Empty state */}
        {filtered.length === 0 && (
          <p className="text-text3 text-xs text-center py-6">
            {search.trim() ? '无匹配结果' : '暂无连接'}
          </p>
        )}
      </div>

      {/* Context Menu */}
      {contextMenu && (
        <ContextMenuPopup
          x={contextMenu.x}
          y={contextMenu.y}
          conn={contextMenu.conn}
          onConnect={() => {
            onConnect(contextMenu.conn);
            closeContextMenu();
          }}
          onEdit={() => {
            onEdit(contextMenu.conn);
            closeContextMenu();
          }}
          onDelete={() => {
            onDelete(contextMenu.conn);
            closeContextMenu();
          }}
          onClose={closeContextMenu}
        />
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// GroupSection
// ---------------------------------------------------------------------------

function GroupSection({
  groupId,
  name,
  collapsed,
  onToggle,
  count,
  dragActive,
  isDragOver,
  children,
}: {
  groupId: string | null;
  name: string;
  collapsed: boolean;
  onToggle?: () => void;
  count: number;
  dragActive?: boolean;
  isDragOver?: boolean;
  children?: React.ReactNode;
}) {
  return (
    <div
      data-connection-group-id={groupId ?? UNGROUPED_DROP_ID}
      className={`relative rounded-md transition-colors ${
        isDragOver ? 'bg-primary/10 ring-1 ring-primary/30' : ''
      }`}
    >
      <button
        onClick={onToggle}
        className="w-full flex items-center gap-1.5 px-1.5 py-1 rounded-sm
          text-text3 hover:text-text2 hover:bg-bg-hover/50 transition-colors
          disabled:pointer-events-none"
        disabled={dragActive}
      >
        <IconChevronDown
          size={12}
          className={`transition-transform duration-fast shrink-0 ${
            collapsed ? '-rotate-90' : ''
          }`}
        />
        <span className="text-xs font-medium truncate">{name}</span>
        <span className="text-[10px] opacity-60 ml-auto">{count}</span>
      </button>
      {!collapsed && (
        <div className={`ml-2 ${dragActive ? 'pointer-events-none' : ''}`}>
          {children}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// ConnectionItem
// ---------------------------------------------------------------------------

function ConnectionItem({
  conn,
  active,
  dragging,
  onConnect,
  onContextMenu,
  onPointerDown,
}: {
  conn: ConnectionConfig;
  active: boolean;
  dragging?: boolean;
  onConnect: () => void;
  onContextMenu: (e: React.MouseEvent) => void;
  onPointerDown?: (e: React.PointerEvent) => void;
}) {
  const color = TAG_COLORS[conn.tag_color ?? 0];

  return (
    <div
      onPointerDown={onPointerDown}
      onDoubleClick={onConnect}
      onContextMenu={onContextMenu}
      className="group flex items-center gap-2 px-2 py-1.5 rounded-md
        cursor-grab active:cursor-grabbing hover:bg-bg-hover/70 transition-colors"
      style={{ opacity: dragging ? 0.45 : 1 }}
    >
      {/* Tag color dot */}
      <span
        className="w-2 h-2 rounded-full shrink-0"
        style={{ backgroundColor: color }}
      />

      {/* Icon */}
      {(() => { const Icon = protocolIcon[conn.protocol] ?? IconConnSSH; return <Icon size={14} className="shrink-0 text-text3" />; })()}

      {/* Name + host */}
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-1.5">
          <span className="text-xs text-text truncate">{conn.name}</span>
          {active && (
            <span className="w-1.5 h-1.5 rounded-full bg-success shrink-0" />
          )}
        </div>
        <div className="text-[10px] text-text3 truncate">
          {conn.protocol === 'local'
            ? '本地终端'
            : `${conn.username ? `${conn.username}@` : ''}${conn.host}:${conn.port}`}
        </div>
      </div>

      {/* Quick connect button (visible on hover) */}
      <button
        onClick={(e) => {
          e.stopPropagation();
          onConnect();
        }}
        onPointerDown={(e) => e.stopPropagation()}
        className="shrink-0 p-1 rounded-sm opacity-0 group-hover:opacity-100
          text-text3 hover:text-primary hover:bg-primary/10 transition-all"
        title="连接"
      >
        <IconPlay size={12} />
      </button>
    </div>
  );
}

// ---------------------------------------------------------------------------
// ContextMenuPopup
// ---------------------------------------------------------------------------

function ContextMenuPopup({
  x,
  y,
  conn: _conn,
  onConnect,
  onEdit,
  onDelete,
  onClose,
}: {
  x: number;
  y: number;
  conn: ConnectionConfig;
  onConnect: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onClose: () => void;
}) {
  return (
    <>
      {/* Backdrop */}
      <div className="fixed inset-0 z-50" onClick={onClose} />

      {/* Menu */}
      <div
        className="fixed z-50 min-w-[160px] py-1 rounded-md border border-border
          bg-bg-surface"
        style={{
          left: x,
          top: y,
          boxShadow: 'var(--shadow-context)',
        }}
      >
        <MenuItem
          icon={<IconPlay size={13} />}
          label="连接"
          onClick={onConnect}
        />
        <MenuItem
          icon={<IconEdit size={13} />}
          label="编辑"
          onClick={onEdit}
        />
        <div className="h-px bg-border my-1 mx-2" />
        <MenuItem
          icon={<IconTrash size={13} />}
          label="删除"
          danger
          onClick={onDelete}
        />
      </div>
    </>
  );
}

function MenuItem({
  icon,
  label,
  danger,
  onClick,
}: {
  icon: React.ReactNode;
  label: string;
  danger?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      className={`w-full flex items-center gap-2 px-3 py-1.5 text-xs transition-colors ${
        danger
          ? 'text-danger hover:bg-danger/10'
          : 'text-text2 hover:text-text hover:bg-bg-hover'
      }`}
    >
      {icon}
      {label}
    </button>
  );
}

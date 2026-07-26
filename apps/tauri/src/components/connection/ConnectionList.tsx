import { useState, useMemo, useCallback, useRef, useEffect } from 'react';
import { useConnectionStore } from '../../stores/connectionStore';
import { useSessionStore } from '../../stores/sessionStore';
import { useToastStore } from '../../stores/toastStore';
import { api, type ConnectionConfig } from '../../lib/tauri';
import { writeClipboardText } from '../../lib/clipboard';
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
  IconPlus,
  IconCopy,
  type IconProps,
} from '../../lib/icons';

import ContextMenu, { type ContextMenuItem } from '../shared/ContextMenu';

const UNGROUPED_DROP_ID = '__ungrouped__';
const GROUP_LONG_PRESS_DELAY = 220;
const noop = () => {};

const controlButtonClass =
  'inline-flex h-7 w-7 items-center justify-center rounded-md text-text3 transition-colors hover:bg-bg-hover hover:text-text2';
const groupContainerBaseClass = 'relative rounded-md transition-all';
const groupHeaderBaseClass =
  'flex items-center gap-1 rounded-sm px-1.5 py-1 text-text3 transition-colors';

const connectionItemBaseClass =
  'group flex items-center gap-2 rounded-md px-2 py-1.5 transition-colors';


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
  onCreateInGroup: (groupId: string | null) => void;
  onDeleteGroup: (groupId: string) => void;
  onRenameGroup: (groupId: string) => void;
}

type GroupContextMenuState = {
  x: number;
  y: number;
  groupId: string | null;
  groupName: string;
};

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
  onCreateInGroup,
  onDeleteGroup,
  onRenameGroup,
}: ConnectionListProps) {
  const connections = useConnectionStore((s) => s.connections);
  const groups = useConnectionStore((s) => s.groups);
  const toggleGroupCollapse = useConnectionStore((s) => s.toggleGroupCollapse);
  const moveConnectionToGroup = useConnectionStore((s) => s.moveConnectionToGroup);
  const reorderGroups = useConnectionStore((s) => s.reorderGroups);
  const sessions = useSessionStore((s) => s.sessions);

  const [search, setSearch] = useState('');
  const [draggingConnId, setDraggingConnId] = useState<string | null>(null);
  const [dragOverGroupId, setDragOverGroupId] = useState<string | null | undefined>(undefined);
  const [draggingGroupId, setDraggingGroupId] = useState<string | null>(null);
  const [dragOverReorderGroupId, setDragOverReorderGroupId] = useState<string | null>(null);
  const [dragOverReorderPosition, setDragOverReorderPosition] = useState<'before' | 'after' | null>(null);

  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    conn: ConnectionConfig;
  } | null>(null);
  const [groupContextMenu, setGroupContextMenu] = useState<GroupContextMenuState | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const groupListRef = useRef<HTMLDivElement | null>(null);

  const pointerDragRef = useRef<{
    connId: string;
    startX: number;
    startY: number;
    dragging: boolean;
  } | null>(null);
  const groupPointerDragRef = useRef<{
    groupId: string;
    startX: number;
    startY: number;
    dragging: boolean;
    longPressReady: boolean;
    longPressTimer: number | null;
  } | null>(null);


  const showToast = useToastStore((s) => s.show);
  const loadAll = useConnectionStore((s) => s.loadAll);
  const isDraggingConnection = draggingConnId !== null;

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

  const grouped = useMemo(() => {
    const map = new Map<string | null, ConnectionConfig[]>();
    for (const conn of filtered) {
      const gid = conn.group_id;
      if (!map.has(gid)) map.set(gid, []);
      map.get(gid)!.push(conn);
    }
    return map;
  }, [filtered]);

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
      e.stopPropagation();
      setGroupContextMenu(null);
      setContextMenu({ x: e.clientX, y: e.clientY, conn });
    },
    [],
  );

  const handleGroupContextMenu = useCallback(
    (e: React.MouseEvent, groupId: string | null, groupName: string) => {
      e.preventDefault();
      e.stopPropagation();
      setContextMenu(null);
      setGroupContextMenu({ x: e.clientX, y: e.clientY, groupId, groupName });
    },
    [],
  );

  const closeContextMenu = useCallback(() => {
    setContextMenu(null);
    setGroupContextMenu(null);
  }, []);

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

  const clearGroupPointerDrag = useCallback(() => {
    const state = groupPointerDragRef.current;
    if (state?.longPressTimer) {
      window.clearTimeout(state.longPressTimer);
    }
    groupPointerDragRef.current = null;
    setDraggingGroupId(null);
    setDragOverReorderGroupId(null);
    setDragOverReorderPosition(null);
    document.body.style.cursor = '';
    document.body.style.userSelect = '';
  }, []);


  const handlePointerDown = useCallback(
    (e: React.PointerEvent, conn: ConnectionConfig) => {
      if (e.button !== 0 || draggingGroupId) return;
      pointerDragRef.current = {
        connId: conn.id,
        startX: e.clientX,
        startY: e.clientY,
        dragging: false,
      };
    },
    [draggingGroupId],
  );

  const resolveGroupSortTargetFromPoint = useCallback((clientX: number, clientY: number) => {
    const target = document.elementFromPoint(clientX, clientY);
    if (!(target instanceof HTMLElement)) return null;
    const container = target.closest('[data-group-sort-id]') as HTMLElement | null;
    if (container) {
      const groupId = container.dataset.groupSortId;
      if (!groupId) return null;

      const rect = container.getBoundingClientRect();
      const midpointY = rect.top + rect.height / 2;
      return {
        groupId,
        position: clientY >= midpointY ? 'after' : 'before' as 'before' | 'after',
      };
    }

    const listElement = groupListRef.current;
    const rootElement = rootRef.current;
    if (!listElement || !rootElement) return null;

    const sortableGroups = Array.from(
      listElement.querySelectorAll<HTMLElement>('[data-group-sort-id]'),
    );
    const lastGroup = sortableGroups[sortableGroups.length - 1];

    if (!lastGroup) return null;

    const listRect = listElement.getBoundingClientRect();
    const rootRect = rootElement.getBoundingClientRect();
    const scrollBoundaryElement = rootElement.parentElement;
    const scrollBoundaryRect = scrollBoundaryElement?.getBoundingClientRect();
    const lastGroupRect = lastGroup.getBoundingClientRect();
    const tailZoneBottom = Math.max(
      listRect.bottom,
      rootRect.bottom,
      scrollBoundaryRect?.bottom ?? Number.NEGATIVE_INFINITY,
    );
    const withinTailZone = clientY >= lastGroupRect.bottom && clientY <= tailZoneBottom;
    const horizontalLeft = Math.min(listRect.left, rootRect.left);
    const horizontalRight = Math.max(listRect.right, rootRect.right);
    const withinHorizontalBounds = clientX >= horizontalLeft && clientX <= horizontalRight;
    const isInsideInteractiveBoundary = Boolean(

      rootElement.contains(target) ||
      target === rootElement ||
      scrollBoundaryElement?.contains(target) ||
      target === scrollBoundaryElement,
    );

    if (withinTailZone && withinHorizontalBounds && isInsideInteractiveBoundary) {
      const groupId = lastGroup.dataset.groupSortId;
      if (!groupId) return null;
      return { groupId, position: 'after' as const };
    }


    return null;
  }, []);



  const handleGroupPointerDown = useCallback(
    (e: React.PointerEvent, groupId: string) => {
      if (e.button !== 0 || search.trim() || draggingConnId) return;

      const nextState = {
        groupId,
        startX: e.clientX,
        startY: e.clientY,
        dragging: false,
        longPressReady: false,
        longPressTimer: null as number | null,
      };

      nextState.longPressTimer = window.setTimeout(() => {
        if (groupPointerDragRef.current?.groupId !== groupId) return;
        groupPointerDragRef.current = {
          ...nextState,
          longPressReady: true,
          longPressTimer: null,
        };
      }, GROUP_LONG_PRESS_DELAY);

      groupPointerDragRef.current = nextState;
    },
    [draggingConnId, search],
  );


  useEffect(() => {
    const handlePointerMove = (e: PointerEvent) => {
      const connState = pointerDragRef.current;
      if (connState) {
        if (!connState.dragging) {
          const deltaX = e.clientX - connState.startX;
          const deltaY = e.clientY - connState.startY;
          if (Math.hypot(deltaX, deltaY) >= 4) {
            connState.dragging = true;
            setDraggingConnId(connState.connId);
            document.body.style.cursor = 'grabbing';
            document.body.style.userSelect = 'none';
          }
        }

        if (connState.dragging) {
          setDragOverGroupId(resolveGroupIdFromPoint(e.clientX, e.clientY));
        }
      }

      const groupState = groupPointerDragRef.current;
      if (!groupState) return;

      if (!groupState.dragging) {
        const deltaX = e.clientX - groupState.startX;
        const deltaY = e.clientY - groupState.startY;
        if (!groupState.longPressReady || Math.hypot(deltaX, deltaY) < 4) return;
        groupState.dragging = true;
        if (groupState.longPressTimer) {
          window.clearTimeout(groupState.longPressTimer);
          groupState.longPressTimer = null;
        }
        setDraggingGroupId(groupState.groupId);
        document.body.style.cursor = 'grabbing';
        document.body.style.userSelect = 'none';
      }

      const target = resolveGroupSortTargetFromPoint(e.clientX, e.clientY);
      if (!target || target.groupId === groupState.groupId) {
        setDragOverReorderGroupId(null);
        setDragOverReorderPosition(null);
        return;
      }

      setDragOverReorderGroupId(target.groupId);
      setDragOverReorderPosition(target.position);
    };

    const handlePointerUp = (e: PointerEvent) => {
      const connState = pointerDragRef.current;
      if (connState) {
        const targetGroupId = connState.dragging
          ? resolveGroupIdFromPoint(e.clientX, e.clientY)
          : undefined;
        const connId = connState.connId;
        const didDrag = connState.dragging;

        clearPointerDrag();

        if (didDrag && targetGroupId !== undefined) {
          void moveConnectionToGroup(connId, targetGroupId).catch((err) => {
            showToast({ type: 'error', message: `移动失败: ${err}` });
          });
        }
      }

      const groupState = groupPointerDragRef.current;
      if (!groupState) return;

      const target = groupState.dragging
        ? resolveGroupSortTargetFromPoint(e.clientX, e.clientY)
        : null;
      const sourceGroupId = groupState.groupId;
      const didDrag = groupState.dragging;
      const shouldToggleGroup = !didDrag && !groupState.longPressReady;

      clearGroupPointerDrag();

      if (shouldToggleGroup) {
        toggleGroupCollapse(sourceGroupId);
        return;
      }

      if (!didDrag || !target || target.groupId === sourceGroupId) return;
      void reorderGroups(sourceGroupId, target.groupId, target.position).catch((err) => {
        showToast({ type: 'error', message: `分组排序失败: ${err}` });
      });
    };

    const handlePointerCancel = () => {
      clearPointerDrag();
      clearGroupPointerDrag();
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
  }, [
    clearGroupPointerDrag,
    clearPointerDrag,
    moveConnectionToGroup,
    reorderGroups,
    resolveGroupIdFromPoint,
    resolveGroupSortTargetFromPoint,
    showToast,
    toggleGroupCollapse,
  ]);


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



  const groupMenuItems = useMemo<ContextMenuItem[]>(() => {
    if (!groupContextMenu) return [];

    const items: ContextMenuItem[] = [
      {
        label: groupContextMenu.groupId ? '在当前分组新建终端' : '新建未分组终端',
        icon: IconPlus,
        onClick: () => onCreateInGroup(groupContextMenu.groupId),
      },
    ];

    const groupId = groupContextMenu.groupId;

    if (groupId) {
      items.push(
        {
          label: '重命名分组',
          icon: IconEdit,
          onClick: () => onRenameGroup(groupId),
        },
        { separator: true, label: '', onClick: noop },
        {
          label: '删除分组',
          icon: IconTrash,
          danger: true,
          onClick: () => onDeleteGroup(groupId),
        },
      );

    }


    return items;
  }, [groupContextMenu, onCreateInGroup, onDeleteGroup, onRenameGroup]);

  const connectionMenuItems = useMemo<ContextMenuItem[]>(() => {
    if (!contextMenu) return [];

    return [
      {
        label: '连接',
        icon: IconPlay,
        onClick: () => onConnect(contextMenu.conn),
      },
      ...(contextMenu.conn.protocol !== 'local' && contextMenu.conn.host
        ? [
            {
              label: '复制主机地址',
              icon: IconCopy,
              onClick: () => {
                const hostText = contextMenu.conn.host;
                if (!hostText) return;
                writeClipboardText(hostText)
                  .then(() => showToast({ type: 'success', message: '主机地址已复制到剪贴板' }))
                  .catch(() => showToast({ type: 'error', message: '复制主机地址失败' }));
              },
            } satisfies ContextMenuItem,
          ]
        : []),
      {
        label: '编辑',
        icon: IconEdit,
        onClick: () => onEdit(contextMenu.conn),
      },
      { separator: true, label: '', onClick: noop },
      {
        label: '删除',
        icon: IconTrash,
        danger: true,
        onClick: () => onDelete(contextMenu.conn),
      },

    ];
  }, [contextMenu, onConnect, onDelete, onEdit, showToast]);

  return (
    <div ref={rootRef} className="flex h-full min-h-0 flex-col gap-2" onClick={closeContextMenu}>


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
          aria-label="导入连接"
          className={controlButtonClass}
        >
          <IconDownload size={14} />
        </button>
        <button
          onClick={handleExport}
          title="导出连接"
          aria-label="导出连接"
          className={controlButtonClass}
        >
          <IconUpload size={14} />
        </button>

      </div>

      <div ref={groupListRef} className="min-h-0 flex-1 space-y-0.5 pb-6">


        {groups.map((group) => {
          const conns = grouped.get(group.id);
          if (!conns || conns.length === 0) {
            if (search.trim()) return null;
          }
          return (
            <GroupSection
              key={group.id}
              groupId={group.id}
              name={group.name}
              collapsed={group.collapsed}
              onToggle={() => toggleGroupCollapse(group.id)}
              onContextMenu={(e) => handleGroupContextMenu(e, group.id, group.name)}
              count={conns?.length ?? 0}
              dragActive={isDraggingConnection}
              isDragOver={dragOverGroupId === group.id}
              draggable={!search.trim()}
              draggingGroup={draggingGroupId === group.id}
              reorderTarget={dragOverReorderGroupId === group.id && draggingGroupId !== group.id}
              reorderPosition={dragOverReorderGroupId === group.id ? dragOverReorderPosition : null}
              onPointerDown={(e) => handleGroupPointerDown(e, group.id)}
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

        {(() => {
          const ungrouped = grouped.get(null) ?? [];
          if (ungrouped.length === 0) return null;
          return (
            <GroupSection
              groupId={null}
              name="未分组"
              collapsed={false}
              onContextMenu={(e) => handleGroupContextMenu(e, null, '未分组')}
              count={ungrouped.length}
              dragActive={isDraggingConnection}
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

        {filtered.length === 0 && (
          <p className="text-text3 text-xs text-center py-6">
            {search.trim() ? '无匹配结果' : '暂无连接'}
          </p>
        )}
      </div>

      {contextMenu && (
        <ContextMenu
          x={contextMenu.x}
          y={contextMenu.y}
          items={connectionMenuItems}
          onClose={closeContextMenu}
        />
      )}

      {groupContextMenu && (
        <ContextMenu
          x={groupContextMenu.x}
          y={groupContextMenu.y}
          items={groupMenuItems}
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
  onContextMenu,
  count,
  dragActive,
  isDragOver,
  draggable,
  draggingGroup,
  reorderTarget,
  reorderPosition,
  onPointerDown,
  children,
}: {
  groupId: string | null;
  name: string;
  collapsed: boolean;
  onToggle?: () => void;
  onContextMenu?: (e: React.MouseEvent<HTMLDivElement>) => void;
  count: number;
  dragActive?: boolean;
  isDragOver?: boolean;
  draggable?: boolean;
  draggingGroup?: boolean;
  reorderTarget?: boolean;
  reorderPosition?: 'before' | 'after' | null;
  onPointerDown?: (e: React.PointerEvent<HTMLDivElement>) => void;
  children?: React.ReactNode;
}) {
  const interactive = Boolean(groupId && draggable);
  const showGroupDropHighlight = Boolean(isDragOver);
  const showReorderHighlight = Boolean(reorderTarget);
  const groupContainerClass = `${groupContainerBaseClass}${showGroupDropHighlight ? ' bg-primary/10 ring-1 ring-primary/30' : ''}${showReorderHighlight ? ' bg-primary/5' : ''}`;
  const groupHeaderClass = `${groupHeaderBaseClass}${interactive ? ' cursor-default hover:bg-bg-hover/60' : ' cursor-default'}${draggingGroup ? ' opacity-55' : ''}`;

  return (
    <div
      data-connection-group-id={groupId ?? UNGROUPED_DROP_ID}
      data-group-sort-id={groupId ?? undefined}
      onContextMenu={onContextMenu}
      className={groupContainerClass}
      style={{ opacity: draggingGroup ? 0.55 : 1 }}
    >
      {showReorderHighlight && reorderPosition === 'before' && (
        <div className="pointer-events-none absolute inset-x-0 top-0 h-0.5 rounded-full bg-primary" />
      )}
      {showReorderHighlight && reorderPosition === 'after' && (
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-0.5 rounded-full bg-primary" />
      )}
      <div
        onPointerDown={interactive ? onPointerDown : undefined}
        className={groupHeaderClass}
        title={groupId ? (draggable ? '点击展开，长按拖动排序' : '搜索中暂不支持分组排序') : undefined}
      >
        <button
          onClick={(e) => {
            e.stopPropagation();
            onToggle?.();
          }}
          onPointerDown={(e) => e.stopPropagation()}
          className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-sm text-text3 transition-colors hover:bg-bg-hover hover:text-text2 disabled:pointer-events-none"
          disabled={dragActive || !onToggle}
          aria-label={collapsed ? `展开分组 ${name}` : `折叠分组 ${name}`}
        >
          <IconChevronDown
            size={12}
            className={`transition-transform duration-fast shrink-0 ${
              collapsed ? '-rotate-90' : ''
            }`}
          />
        </button>
        <div className="flex min-w-0 flex-1 items-center gap-1.5">
          <span className="text-xs font-medium truncate">{name}</span>
          <span className="ml-auto text-[10px] opacity-60">{count}</span>
        </div>
      </div>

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

  const connectionItemClass = `${connectionItemBaseClass} cursor-grab active:cursor-grabbing hover:bg-bg-hover/70${dragging ? ' opacity-45' : ''}`;

  return (
    <div
      onPointerDown={onPointerDown}
      onDoubleClick={onConnect}
      onContextMenu={onContextMenu}
      className={connectionItemClass}
    >

      <span
        className="w-2 h-2 rounded-full shrink-0"
        style={{ backgroundColor: color }}
      />

      {(() => {
        const Icon = protocolIcon[conn.protocol] ?? IconConnSSH;
        return <Icon size={14} className="shrink-0 text-text3" />;
      })()}

      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-1.5">
          <span className="text-xs text-text truncate">{conn.name}</span>
          {active && <span className="w-1.5 h-1.5 rounded-full bg-success shrink-0" />}
        </div>
        <div className="text-[10px] text-text3 truncate">
          {conn.protocol === 'local'
            ? '本地终端'
            : `${conn.username ? `${conn.username}@` : ''}${conn.host}:${conn.port}`}
        </div>
      </div>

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

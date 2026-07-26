import { useState, useCallback, useRef } from 'react';
import { useSessionStore } from '../../stores/sessionStore';
import { useConnectionStore } from '../../stores/connectionStore';
import { useToastStore } from '../../stores/toastStore';
import { useUiStore } from '../../stores/uiStore';
import { useSettingsStore } from '../../stores/settingsStore';
import {
  closeSession,
  markSessionDisconnectIntent,
  openConnectionSession,
  reconnectSession,
} from '../../lib/sessionActions';
import { writeClipboardText } from '../../lib/clipboard';
import {
  IconClose,
  IconConnLocal,
  IconConnSSH,
  IconConnFTP,
  IconConnTelnet,
  IconConnRDP,
  IconConnVNC,
  IconLoader,
  IconCopy,
  IconRefresh,
  IconRepeat,
  IconPin,
  IconChevronDown,
  type IconProps,
} from '../../lib/icons';
import ContextMenu, { type ContextMenuItem } from '../shared/ContextMenu';
import { getSettingsSection } from '../settings/settingsSections';
import { getDisplayShortcut, resolveShortcutBindings } from '../../lib/shortcuts';

const protocolIcon: Record<string, React.ComponentType<IconProps>> = {
  local: IconConnLocal,
  ssh: IconConnSSH,
  ftp: IconConnFTP,
  telnet: IconConnTelnet,
  rdp: IconConnRDP,
  vnc: IconConnVNC,
};

const MAX_VISIBLE_TABS = 8;

export default function TabBar() {
  const activePanel = useUiStore((s) => s.activePanel);
  const settingsSection = useUiStore((s) => s.settingsSection);
  const shortcutOverrides = useSettingsStore((s) => s.settings.shortcut_overrides);
  const {
    sessions,
    tabOrder,
    activeSessionId,
    broadcastMode,
    pinnedSessionIds,
    setActiveSession,
    removeSession,
    reorderTabs,
    toggleBroadcast,
    togglePinSession,
    closeOtherSessions,
    closeRightSessions,
  } = useSessionStore();

  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number; id: string } | null>(null);
  const [overflowMenu, setOverflowMenu] = useState<{ x: number; y: number } | null>(null);
  const [dragOverIdx, setDragOverIdx] = useState<number | null>(null);
  const dragSrcId = useRef<string | null>(null);
  const showToast = useToastStore((s) => s.show);
  const connections = useConnectionStore((s) => s.connections);
  const broadcastShortcut = getDisplayShortcut(resolveShortcutBindings(shortcutOverrides).toggle_broadcast);

  const handleClose = useCallback(
    (id: string) => {
      void closeSession(id);
      removeSession(id);
    },
    [removeSession],
  );

  const handleCloseOthers = useCallback(
    (keepId: string) => {
      // 先标记断开意图（取消待执行的重连定时器），再从 store 移除
      const { tabOrder: order } = useSessionStore.getState();
      for (const id of order) {
        if (id !== keepId) markSessionDisconnectIntent(id);
      }
      const closed = closeOtherSessions(keepId);
      for (const id of closed) {
        void closeSession(id);
      }
    },
    [closeOtherSessions],
  );

  const handleCloseRight = useCallback(
    (fromId: string) => {
      const { tabOrder: order } = useSessionStore.getState();
      const idx = order.indexOf(fromId);
      const rightIds = idx === -1 ? [] : order.slice(idx + 1);
      for (const id of rightIds) {
        markSessionDisconnectIntent(id);
      }
      const closed = closeRightSessions(fromId);
      for (const id of closed) {
        void closeSession(id);
      }
    },
    [closeRightSessions],
  );

  const handleReconnect = useCallback(
    async (id: string) => {
      const ok = await reconnectSession(id);
      if (!ok) {
        showToast({ type: 'error', message: '重新连接未完成，请检查连接配置或日志' });
      }
    },
    [showToast],
  );

  const handleContextMenu = useCallback(
    (e: React.MouseEvent, id: string) => {
      e.preventDefault();
      setCtxMenu({ x: e.clientX, y: e.clientY, id });
    },
    [],
  );

  // --- Drag & Drop ---
  const handleDragStart = useCallback((e: React.DragEvent, id: string) => {
    dragSrcId.current = id;
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', id);
  }, []);

  const handleDragOver = useCallback(
    (e: React.DragEvent, idx: number) => {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      setDragOverIdx(idx);
    },
    [],
  );

  const handleDrop = useCallback(
    (e: React.DragEvent, targetIdx: number) => {
      e.preventDefault();
      const fromId = dragSrcId.current;
      if (fromId) {
        reorderTabs(fromId, targetIdx);
      }
      dragSrcId.current = null;
      setDragOverIdx(null);
    },
    [reorderTabs],
  );

  const handleDragEnd = useCallback(() => {
    dragSrcId.current = null;
    setDragOverIdx(null);
  }, []);

  // 固定标签由 togglePinSession 直接维护在 tabOrder 前部，
  // 显示顺序与存储顺序一致，拖拽/关闭右侧的下标才不会错位
  const orderedTabs = tabOrder;

  const visibleTabs = orderedTabs.slice(0, MAX_VISIBLE_TABS);
  const overflowTabs = orderedTabs.slice(MAX_VISIBLE_TABS);

  if (activePanel === 'settings') {
    const section = getSettingsSection(settingsSection);
    const SectionIcon = section.icon;

    return (
      <div
        className="flex items-center justify-between shrink-0 bg-bg-deep border-b border-border px-4"
        style={{ height: 'var(--titlebar-height)' }}
      >
        <div className="flex items-center gap-2">
          <SectionIcon size={14} className="text-text2" />
          <span className="text-sm font-medium text-text">{section.label}</span>
        </div>
        <span className="text-[11px] text-text3">主工作区正在显示详细设置内容</span>
      </div>
    );
  }

  if (tabOrder.length === 0) return null;

  // Build context menu items
  const ctxItems: ContextMenuItem[] = ctxMenu
    ? (() => {
        const info = sessions[ctxMenu.id];
        const idx = orderedTabs.indexOf(ctxMenu.id);
        const hasRight = idx < orderedTabs.length - 1;
        const hasOthers = orderedTabs.length > 1;
        const isPinned = pinnedSessionIds.includes(ctxMenu.id);
        const connConfig = info?.connectionId
          ? connections.find((item) => item.id === info.connectionId) ?? null
          : null;
        const hostText = connConfig?.host ?? null;
        const canDuplicate =
          !!connConfig && ['ssh', 'telnet', 'ftp', 'local'].includes(info?.protocol ?? '');
        const canReconnect =
          !!info &&
          !!info.connectionId &&
          ['ssh', 'telnet', 'ftp'].includes(info.protocol) &&
          (info.state === 'disconnected' || info.state === 'error');

        return [
          {
            label: '关闭标签页',
            icon: IconClose,
            onClick: () => handleClose(ctxMenu.id),
          },
          {
            label: '关闭其他标签页',
            onClick: () => handleCloseOthers(ctxMenu.id),
            disabled: !hasOthers,
            separator: false,
          },
          {
            label: '关闭右侧标签页',
            onClick: () => handleCloseRight(ctxMenu.id),
            disabled: !hasRight,
            separator: false,
          },
          { label: '', onClick: () => {}, separator: true },
          ...(canDuplicate
            ? [
                {
                  label: '复制标签页（再开一个）',
                  icon: IconCopy,
                  onClick: () => {
                    if (connConfig) void openConnectionSession(connConfig);
                  },
                },
              ]
            : []),
          {
            label: isPinned ? '取消固定标签' : '固定标签',
            icon: IconPin,
            onClick: () => togglePinSession(ctxMenu.id),
          },
          {
            label: '复制会话名称',
            icon: IconCopy,
            onClick: () => {
              if (info) writeClipboardText(info.name).catch(() => {});
            },
          },
          ...(hostText
            ? [
                {
                  label: '复制主机地址',
                  icon: IconCopy,
                  onClick: () => {
                    writeClipboardText(hostText)
                      .then(() => showToast({ type: 'success', message: '主机地址已复制到剪贴板' }))
                      .catch(() => showToast({ type: 'error', message: '复制主机地址失败' }));
                  },
                },
              ]
            : []),
          ...(canReconnect
            ? [
                {
                  label: '重新连接',
                  icon: IconRefresh,
                  onClick: () => {
                    void handleReconnect(ctxMenu.id);
                  },
                },
              ]
            : []),
        ];
      })()
    : [];

  const overflowItems: ContextMenuItem[] = overflowTabs.map((id) => ({
    label: `${pinnedSessionIds.includes(id) ? '📌 ' : ''}${sessions[id]?.name ?? id}`,
    icon: protocolIcon[sessions[id]?.protocol ?? ''] ?? IconConnLocal,
    onClick: () => setActiveSession(id),
  }));

  return (
    <>
      <div
        className="flex items-center shrink-0 bg-bg-deep border-b border-border overflow-x-auto"
        style={{ height: 'var(--titlebar-height)' }}
      >
        {/* 广播模式按钮 */}
        {tabOrder.length > 1 && (
          <button
            onClick={toggleBroadcast}
            title={broadcastMode ? `关闭广播模式 (${broadcastShortcut})` : `开启广播模式 (${broadcastShortcut})`}
            className={`shrink-0 px-2 h-full flex items-center border-r border-border transition-colors
              ${broadcastMode
                ? 'bg-primary/15 text-primary'
                : 'text-text3 hover:text-text2 hover:bg-bg-surface'
              }`}
          >
            <IconRepeat size={14} />
          </button>
        )}

        {visibleTabs.map((id, idx) => {
          const info = sessions[id];
          if (!info) return null;
          const active = id === activeSessionId;
          const isConnecting = info.state === 'connecting' || info.state === 'reconnecting';
          const isDisconnected = info.state === 'disconnected' || info.state === 'error';
          const isPinned = pinnedSessionIds.includes(id);
          const ProtoIcon = protocolIcon[info.protocol] ?? IconConnLocal;
          const showDropIndicator = dragOverIdx === idx && dragSrcId.current !== id;

          return (
            <div
              key={id}
              draggable
              onClick={() => setActiveSession(id)}
              onContextMenu={(e) => handleContextMenu(e, id)}
              onDragStart={(e) => handleDragStart(e, id)}
              onDragOver={(e) => handleDragOver(e, idx)}
              onDrop={(e) => handleDrop(e, idx)}
              onDragEnd={handleDragEnd}
              className={`
                group relative flex items-center gap-1.5 px-3 h-full min-w-[120px] max-w-[180px]
                cursor-pointer select-none shrink-0 border-r border-border
                transition-colors duration-fast
                ${active ? 'bg-bg text-text' : 'bg-bg-deep text-text3 hover:text-text2 hover:bg-bg-surface'}
              `}
            >
              {showDropIndicator && (
                <span className="absolute left-0 top-1 bottom-1 w-[2px] bg-primary rounded-full" />
              )}

              {active && (
                <span className="absolute top-0 left-0 right-0 h-[2px] bg-primary" />
              )}

              {isPinned && (
                <span className="absolute right-1.5 top-1.5 text-primary/80 opacity-70 group-hover:opacity-100">
                  <IconPin size={10} />
                </span>
              )}

              {isConnecting ? (
                <IconLoader size={14} className="shrink-0 animate-spin" />
              ) : (
                <ProtoIcon
                  size={14}
                  className={`shrink-0 ${isDisconnected ? 'opacity-40' : ''}`}
                />
              )}

              <span className={`text-sm truncate flex-1 ${isDisconnected ? 'opacity-50' : ''}`}>
                {info.name}
                {info.state === 'reconnecting' && ' (重连中)'}
                {info.state !== 'reconnecting' && isDisconnected && ' (断开)'}
              </span>

              <button
                onClick={(e) => {
                  e.stopPropagation();
                  handleClose(id);
                }}
                className="shrink-0 p-0.5 rounded-xs opacity-0 group-hover:opacity-100
                  hover:bg-bg-hover transition-opacity duration-fast"
                aria-label="Close tab"
              >
                <IconClose size={10} />
              </button>
            </div>
          );
        })}

        {overflowTabs.length > 0 && (
          <button
            onClick={(e) => setOverflowMenu({ x: e.clientX, y: e.clientY })}
            className="shrink-0 px-3 h-full flex items-center gap-1.5 border-l border-border text-text3
              hover:text-text2 hover:bg-bg-surface transition-colors"
            title={`还有 ${overflowTabs.length} 个标签已收纳`}
          >
            <span className="text-xs">+{overflowTabs.length}</span>
            <IconChevronDown size={12} />
          </button>
        )}
      </div>

      {/* Tab context menu */}
      {ctxMenu && (
        <ContextMenu
          x={ctxMenu.x}
          y={ctxMenu.y}
          items={ctxItems}
          onClose={() => setCtxMenu(null)}
        />
      )}

      {overflowMenu && (
        <ContextMenu
          x={overflowMenu.x}
          y={overflowMenu.y}
          items={overflowItems}
          onClose={() => setOverflowMenu(null)}
        />
      )}
    </>
  );
}

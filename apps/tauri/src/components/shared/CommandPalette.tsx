import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useUiStore } from '../../stores/uiStore';
import { useConnectionStore } from '../../stores/connectionStore';
import { useSessionStore } from '../../stores/sessionStore';
import { useToastStore } from '../../stores/toastStore';
import { api, type ConnectionConfig } from '../../lib/tauri';
import {
  IconSearch,
  IconConnSSH,
  IconConnFTP,
  IconConnTelnet,
  IconConnRDP,
  IconConnVNC,
  IconPlus,
  IconTerminal,
  IconGear,
  IconAi,
  IconTunnel,
  IconCode,
} from '../../lib/icons';
import type { IconProps } from '../../lib/icons';
import { SNIPPETS } from '../../data/snippetData';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface PaletteItem {
  id: string;
  label: string;
  description?: string;
  category: 'connection' | 'action' | 'snippet';
  icon: React.ComponentType<IconProps>;
  action: () => void | Promise<void>;
}

// ---------------------------------------------------------------------------
// Fuzzy match
// ---------------------------------------------------------------------------

function fuzzyMatch(query: string, text: string): boolean {
  const q = query.toLowerCase();
  const t = text.toLowerCase();
  let qi = 0;
  for (let ti = 0; ti < t.length && qi < q.length; ti++) {
    if (t[ti] === q[qi]) qi++;
  }
  return qi === q.length;
}

// ---------------------------------------------------------------------------
// Protocol icon helper
// ---------------------------------------------------------------------------

function protocolIcon(protocol: string): React.ComponentType<IconProps> {
  switch (protocol) {
    case 'ssh': return IconConnSSH;
    case 'ftp': return IconConnFTP;
    case 'telnet': return IconConnTelnet;
    case 'rdp': return IconConnRDP;
    case 'vnc': return IconConnVNC;
    default: return IconTerminal;
  }
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export default function CommandPalette() {
  const open = useUiStore((s) => s.commandPaletteOpen);
  const setOpen = useUiStore((s) => s.setCommandPaletteOpen);
  const connections = useConnectionStore((s) => s.connections);
  const { addSession, removeSession, sessions } = useSessionStore();
  const { updateConnection } = useConnectionStore();
  const showToast = useToastStore((s) => s.show);
  const togglePanel = useUiStore((s) => s.togglePanel);
  const setShowConnectionForm = useUiStore((s) => s.setShowConnectionForm);

  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  // Reset state when opening
  useEffect(() => {
    if (open) {
      setQuery('');
      setSelectedIndex(0);
      // Focus after paint
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  }, [open]);

  // ── Build connection items ──
  const handleConnect = useCallback(async (conn: ConnectionConfig) => {
    setOpen(false);

    // RDP / VNC → launch external
    if (conn.protocol === 'rdp') {
      try {
        await api.rdpLaunch(conn);
        showToast({ type: 'success', message: `RDP 已启动: ${conn.name}` });
      } catch (err) {
        showToast({ type: 'error', message: `启动 RDP 失败: ${err}` });
      }
      return;
    }
    if (conn.protocol === 'vnc') {
      try {
        await api.vncLaunch(conn);
        showToast({ type: 'success', message: `VNC 已启动: ${conn.name}` });
      } catch (err) {
        showToast({ type: 'error', message: `启动 VNC 失败: ${err}` });
      }
      return;
    }

    // Check for existing active session
    const existingSession = Object.values(sessions).find(
      (s) => s.connectionId === conn.id && (s.state === 'connecting' || s.state === 'connected'),
    );
    if (existingSession) {
      useSessionStore.getState().setActiveSession(existingSession.id);
      return;
    }

    const isFtp = conn.protocol === 'ftp';
    const viewMode = isFtp ? 'sftp' as const : 'terminal' as const;
    const tempId = crypto.randomUUID();
    addSession(tempId, {
      id: tempId,
      name: conn.name,
      protocol: conn.protocol,
      state: 'connecting',
      connectionId: conn.id,
      viewMode,
    });

    try {
      let sessionId: string;
      if (isFtp) {
        sessionId = await api.ftpConnect(conn);
      } else if (conn.protocol === 'telnet') {
        sessionId = await api.telnetConnect(conn);
      } else {
        sessionId = await api.sshConnect(conn);
      }
      removeSession(tempId);
      addSession(sessionId, {
        id: sessionId,
        name: conn.name,
        protocol: conn.protocol,
        state: 'connected',
        connectionId: conn.id,
        viewMode,
      });
      await updateConnection({ ...conn, updated_at: Date.now() }).catch(() => {});
    } catch (err) {
      removeSession(tempId);
      showToast({ type: 'error', message: `连接 ${conn.name} 失败: ${err}` });
    }
  }, [sessions, addSession, removeSession, updateConnection, showToast, setOpen]);

  // ── Build all items ──
  const allItems = useMemo<PaletteItem[]>(() => {
    const items: PaletteItem[] = [];

    // Connection items
    for (const conn of connections) {
      items.push({
        id: `conn-${conn.id}`,
        label: conn.name,
        description: `${conn.protocol.toUpperCase()} · ${conn.host}:${conn.port}`,
        category: 'connection',
        icon: protocolIcon(conn.protocol),
        action: () => handleConnect(conn),
      });
    }

    // Action items
    items.push({
      id: 'action-new-connection',
      label: '新建连接',
      category: 'action',
      icon: IconPlus,
      action: () => { setOpen(false); setShowConnectionForm(true); },
    });
    items.push({
      id: 'action-local-terminal',
      label: '打开本地终端',
      category: 'action',
      icon: IconTerminal,
      action: async () => {
        setOpen(false);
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
      },
    });
    items.push({
      id: 'action-settings',
      label: '打开设置',
      category: 'action',
      icon: IconGear,
      action: () => { setOpen(false); togglePanel('settings'); },
    });
    items.push({
      id: 'action-ai',
      label: '打开 AI 面板',
      category: 'action',
      icon: IconAi,
      action: () => { setOpen(false); togglePanel('ai'); },
    });
    items.push({
      id: 'action-tunnels',
      label: '打开端口转发',
      category: 'action',
      icon: IconTunnel,
      action: () => { setOpen(false); togglePanel('tunnels'); },
    });

    return items;
  }, [connections, handleConnect, setOpen, setShowConnectionForm, togglePanel, addSession, showToast]);

  // ── 片段搜索项（仅查询非空时） ──
  const snippetItems = useMemo<PaletteItem[]>(() => {
    if (!query.trim()) return [];
    const q = query.toLowerCase();
    return SNIPPETS
      .filter((s) => {
        const text = `${s.label} ${s.cmd} ${s.desc}`;
        return text.toLowerCase().includes(q);
      })
      .slice(0, 10)
      .map((s, i) => ({
        id: `snippet-${i}`,
        label: s.label,
        description: s.cmd,
        category: 'snippet' as const,
        icon: IconCode,
        action: () => {
          setOpen(false);
          const { activeSessionId } = useSessionStore.getState();
          if (activeSessionId) {
            const bytes = Array.from(new TextEncoder().encode(s.cmd + '\n'));
            api.sessionWrite(activeSessionId, bytes).catch(console.error);
          }
        },
      }));
  }, [query, setOpen]);

  // ── Filter ──
  const filtered = useMemo(() => {
    if (!query.trim()) return allItems;
    const base = allItems.filter((item) => {
      const searchText = `${item.label} ${item.description ?? ''}`;
      return fuzzyMatch(query, searchText);
    });
    return [...base, ...snippetItems];
  }, [allItems, snippetItems, query]);

  // Group by category
  const connectionItems = filtered.filter((i) => i.category === 'connection');
  const actionItems = filtered.filter((i) => i.category === 'action');
  const snippetResults = filtered.filter((i) => i.category === 'snippet');

  // Clamp selected index
  useEffect(() => {
    if (selectedIndex >= filtered.length) {
      setSelectedIndex(Math.max(0, filtered.length - 1));
    }
  }, [filtered.length, selectedIndex]);

  // Scroll selected into view
  useEffect(() => {
    const el = listRef.current;
    if (!el) return;
    const selected = el.querySelector('[data-selected="true"]') as HTMLElement | null;
    selected?.scrollIntoView({ block: 'nearest' });
  }, [selectedIndex]);

  const execute = useCallback((index: number) => {
    const item = filtered[index];
    if (item) item.action();
  }, [filtered]);

  const handleKeyDown = useCallback((e: React.KeyboardEvent) => {
    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        setSelectedIndex((i) => Math.min(i + 1, filtered.length - 1));
        break;
      case 'ArrowUp':
        e.preventDefault();
        setSelectedIndex((i) => Math.max(i - 1, 0));
        break;
      case 'Enter':
        e.preventDefault();
        execute(selectedIndex);
        break;
      case 'Escape':
        e.preventDefault();
        setOpen(false);
        break;
    }
  }, [filtered.length, selectedIndex, execute, setOpen]);

  if (!open) return null;

  // Compute flat index for each item across groups
  let flatIndex = 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-[15vh]"
      onClick={() => setOpen(false)}
    >
      {/* Backdrop */}
      <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" />

      {/* Palette */}
      <div
        className="relative w-full max-w-lg mx-4 bg-bg-surface border border-border rounded-xl shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={handleKeyDown}
      >
        {/* Search input */}
        <div className="flex items-center gap-2 px-4 py-3 border-b border-border">
          <IconSearch size={16} className="text-text3 shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => { setQuery(e.target.value); setSelectedIndex(0); }}
            placeholder="搜索连接或操作..."
            className="flex-1 bg-transparent text-sm text-text placeholder:text-text3
              outline-none"
          />
          <kbd className="shrink-0 px-1.5 py-0.5 rounded bg-bg-hover border border-border
            text-[10px] font-mono text-text3">
            ESC
          </kbd>
        </div>

        {/* Results */}
        <div ref={listRef} className="max-h-80 overflow-y-auto py-1">
          {filtered.length === 0 ? (
            <p className="text-sm text-text3 text-center py-6">无匹配结果</p>
          ) : (
            <>
              {connectionItems.length > 0 && (
                <ResultGroup label="连接">
                  {connectionItems.map((item) => {
                    const idx = flatIndex++;
                    return (
                      <ResultItem
                        key={item.id}
                        item={item}
                        selected={idx === selectedIndex}
                        onSelect={() => execute(idx)}
                        onHover={() => setSelectedIndex(idx)}
                      />
                    );
                  })}
                </ResultGroup>
              )}
              {actionItems.length > 0 && (
                <ResultGroup label="操作">
                  {actionItems.map((item) => {
                    const idx = flatIndex++;
                    return (
                      <ResultItem
                        key={item.id}
                        item={item}
                        selected={idx === selectedIndex}
                        onSelect={() => execute(idx)}
                        onHover={() => setSelectedIndex(idx)}
                      />
                    );
                  })}
                </ResultGroup>
              )}
              {snippetResults.length > 0 && (
                <ResultGroup label="命令片段">
                  {snippetResults.map((item) => {
                    const idx = flatIndex++;
                    return (
                      <ResultItem
                        key={item.id}
                        item={item}
                        selected={idx === selectedIndex}
                        onSelect={() => execute(idx)}
                        onHover={() => setSelectedIndex(idx)}
                      />
                    );
                  })}
                </ResultGroup>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Sub-components
// ---------------------------------------------------------------------------

function ResultGroup({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="px-4 py-1.5 text-[10px] font-semibold text-text3 uppercase tracking-wider">
        {label}
      </div>
      {children}
    </div>
  );
}

function ResultItem({
  item,
  selected,
  onSelect,
  onHover,
}: {
  item: PaletteItem;
  selected: boolean;
  onSelect: () => void;
  onHover: () => void;
}) {
  const Icon = item.icon;
  return (
    <div
      data-selected={selected}
      className={`flex items-center gap-3 px-4 py-2 cursor-pointer transition-colors
        ${selected ? 'bg-primary/10 text-text' : 'text-text2 hover:bg-bg-hover/60'}`}
      onClick={onSelect}
      onMouseEnter={onHover}
    >
      <Icon size={16} className={selected ? 'text-primary' : 'text-text3'} />
      <div className="flex-1 min-w-0">
        <span className="text-sm truncate block">{item.label}</span>
        {item.description && (
          <span className="text-[11px] text-text3 truncate block">{item.description}</span>
        )}
      </div>
      {selected && (
        <kbd className="shrink-0 px-1.5 py-0.5 rounded bg-bg-hover border border-border
          text-[10px] font-mono text-text3">
          ↵
        </kbd>
      )}
    </div>
  );
}

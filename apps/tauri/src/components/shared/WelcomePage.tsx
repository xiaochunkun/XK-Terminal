import { useMemo } from 'react';
import { useConnectionStore } from '../../stores/connectionStore';
import { useSettingsStore } from '../../stores/settingsStore';
import { useUiStore } from '../../stores/uiStore';
import { type ConnectionConfig } from '../../lib/tauri';
import { openConnectionSession } from '../../lib/sessionActions';
import {
  IconAi,
  IconCode,
  IconConnections,
  IconConnFTP,
  IconConnLocal,
  IconConnRDP,
  IconConnSSH,
  IconConnTelnet,
  IconConnVNC,
  IconPlay,
  IconTunnel,
  type IconProps,
} from '../../lib/icons';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface QuickAction {
  icon: React.ComponentType<IconProps>;
  label: string;
  desc: string;
  color: string;
  enabled: boolean;
  onClick?: () => void;
}

interface ShortcutHint {
  key: string;
  label: string;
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

const SHORTCUTS: ShortcutHint[] = [
  { key: 'Ctrl+N', label: '新建连接' },
  { key: 'Ctrl+W', label: '关闭标签' },
  { key: 'Ctrl+K', label: '命令面板' },
  { key: 'Ctrl+I', label: 'AI 助手' },
];

const WELCOME_BASE_FONT_SIZE = 20;

// ---------------------------------------------------------------------------
// Relative time helper
// ---------------------------------------------------------------------------

function relativeTime(ts: number): string {
  const diff = Date.now() - ts;
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return '刚刚';
  if (mins < 60) return `${mins} 分钟前`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours} 小时前`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days} 天前`;
  return new Date(ts).toLocaleDateString();
}

// ---------------------------------------------------------------------------
// WelcomePage
// ---------------------------------------------------------------------------

export default function WelcomePage() {
  const getRecentConnections = useConnectionStore((s) => s.getRecentConnections);
  const fontSize = useSettingsStore((s) => s.settings.font_size);
  const activePanel = useUiStore((s) => s.activePanel);
  const sidebarVisible = useUiStore((s) => s.sidebarVisible);
  const togglePanel = useUiStore((s) => s.togglePanel);
  const setShowConnectionForm = useUiStore((s) => s.setShowConnectionForm);

  const recentConnections = useMemo(() => getRecentConnections(5), [getRecentConnections]);
  const welcomeScale = useMemo(
    () => (fontSize || WELCOME_BASE_FONT_SIZE) / WELCOME_BASE_FONT_SIZE,
    [fontSize],
  );
  const size = useMemo(() => {
    const scalePx = (value: number) => Math.max(1, Math.round(value * welcomeScale));
    return {
      title: scalePx(32),
      subtitle: scalePx(14),
      description: scalePx(12),
      version: scalePx(12),
      cardWidth: scalePx(184),
      cardMinHeight: scalePx(126),
      cardPaddingX: scalePx(16),
      cardPaddingY: scalePx(16),
      cardGap: scalePx(16),
      iconBox: scalePx(40),
      iconSize: scalePx(17),
      cardTitle: scalePx(16),
      cardDesc: scalePx(12),
      cardDescWidth: scalePx(150),
      shortcutKey: scalePx(10),
      shortcutText: scalePx(12),
      recentMaxWidth: scalePx(720),
      recentTitle: scalePx(10),
    };
  }, [welcomeScale]);

  function openPanel(panel: 'ai' | 'snippets' | 'tunnels') {
    if (sidebarVisible && activePanel === panel) {
      return;
    }
    togglePanel(panel);
  }

  async function handleConnect(conn: ConnectionConfig) {
    await openConnectionSession(conn);
  }

  const actions: QuickAction[] = [
    {
      icon: IconConnections,
      label: '多协议连接',
      desc: '本地终端、SSH、Telnet、FTP、RDP、VNC 统一添加',
      color: 'var(--primary)',
      enabled: true,
      onClick: () => setShowConnectionForm(true),
    },
    {
      icon: IconAi,
      label: 'AI 助手',
      desc: '诊断、问答、命令协助与运维分析',
      color: 'var(--purple)',
      enabled: true,
      onClick: () => openPanel('ai'),
    },
    {
      icon: IconCode,
      label: '命令片段',
      desc: '常用命令模板管理，检索后直发终端',
      color: 'var(--success)',
      enabled: true,
      onClick: () => openPanel('snippets'),
    },
    {
      icon: IconTunnel,
      label: '端口转发',
      desc: '本地转发、远程转发与 SOCKS5 代理',
      color: 'var(--warning)',
      enabled: true,
      onClick: () => openPanel('tunnels'),
    },
  ];

  return (
    <div className="relative flex-1 overflow-auto bg-bg select-none">
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        <div
          className="absolute left-1/2 top-16 h-64 w-64 -translate-x-1/2 rounded-full blur-[96px]"
          style={{ background: 'rgba(137, 180, 250, 0.16)' }}
        />
        <div
          className="absolute right-[18%] top-24 h-56 w-56 rounded-full blur-[104px]"
          style={{ background: 'rgba(203, 166, 247, 0.12)' }}
        />
      </div>

      <div className="relative mx-auto flex min-h-full w-full max-w-[980px] flex-col items-center px-8 py-10">
        {/* 标题区域 */}
        <div className="max-w-[620px] text-center">
          <div
            className="font-bold leading-none bg-clip-text text-transparent"
            style={{ fontSize: size.title, backgroundImage: 'var(--gradient-title-text)' }}
          >
            XK-Terminal
          </div>
          <p className="mt-3 text-text" style={{ fontSize: size.subtitle }}>
            多协议终端、AI 助手与运维工具的统一工作台
          </p>
          <p className="mt-1 leading-5 text-text2" style={{ fontSize: size.description }}>
            从一个入口创建连接，围绕终端、命令片段和端口转发完成日常操作。
          </p>
          <p className="mt-2 font-medium text-primary" style={{ fontSize: size.version }}>
            v0.1.0
          </p>
        </div>

        {/* 快捷能力卡片 */}
        <div className="mt-8 flex w-full flex-wrap justify-center" style={{ gap: size.cardGap }}>
          {actions.map((a) => (
            <button
              key={a.label}
              disabled={!a.enabled}
              onClick={a.onClick}
              className={`
                group rounded-2xl border text-center transition-all duration-200
                ${a.enabled
                  ? 'cursor-pointer border-border bg-bg-surface/78 hover:-translate-y-0.5 hover:border-primary/40 hover:bg-bg-hover/70'
                  : 'cursor-not-allowed border-border/50 bg-bg-surface/40 opacity-45'}
              `}
              style={{
                width: size.cardWidth,
                minHeight: size.cardMinHeight,
                padding: `${size.cardPaddingY}px ${size.cardPaddingX}px`,
                boxShadow: a.enabled ? '0 18px 48px rgba(0, 0, 0, 0.22)' : undefined,
                backdropFilter: 'blur(10px)',
              }}
            >
              <div
                className="mx-auto flex items-center justify-center rounded-xl border"
                style={{
                  width: size.iconBox,
                  height: size.iconBox,
                  color: a.color,
                  background: `color-mix(in srgb, ${a.color} 14%, transparent)`,
                  borderColor: `color-mix(in srgb, ${a.color} 24%, transparent)`,
                  boxShadow: `0 12px 30px color-mix(in srgb, ${a.color} 10%, transparent)`,
                }}
              >
                <a.icon size={size.iconSize} />
              </div>

              <div className="mt-3.5 leading-none text-text" style={{ fontSize: size.cardTitle }}>
                {a.label}
              </div>
              <p
                className="mx-auto mt-2 leading-5 text-text2"
                style={{ maxWidth: size.cardDescWidth, fontSize: size.cardDesc }}
              >
                {a.desc}
              </p>
            </button>
          ))}
        </div>

        {/* 快捷键提示 */}
        <div className="mt-6 flex flex-wrap items-center justify-center gap-2">
          {SHORTCUTS.map((item) => (
            <div
              key={item.key}
              className="flex items-center gap-1.5 rounded-full border border-border bg-bg-surface/80 px-2.5 py-1"
              style={{ backdropFilter: 'blur(8px)' }}
            >
              <kbd
                className="rounded-md border border-border bg-bg-deep px-2 py-0.5 font-semibold text-text"
                style={{ fontSize: size.shortcutKey }}
              >
                {item.key}
              </kbd>
              <span className="text-text2" style={{ fontSize: size.shortcutText }}>
                {item.label}
              </span>
            </div>
          ))}
        </div>

        {/* 最近连接 */}
        {recentConnections.length > 0 && (
          <div className="mt-8 w-full" style={{ maxWidth: size.recentMaxWidth }}>
            <div
              className="mb-2.5 text-center font-semibold uppercase tracking-[0.16em] text-text3"
              style={{ fontSize: size.recentTitle }}
            >
              最近连接
            </div>
            <div className="grid gap-2 md:grid-cols-2">
              {recentConnections.map((conn) => (
                <RecentConnectionItem
                  key={conn.id}
                  connection={conn}
                  onConnect={() => handleConnect(conn)}
                />
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// RecentConnectionItem
// ---------------------------------------------------------------------------

function RecentConnectionItem({
  connection,
  onConnect,
}: {
  connection: ConnectionConfig;
  onConnect: () => void;
}) {
  const color = TAG_COLORS[connection.tag_color ?? 0];
  const Icon = protocolIcon(connection.protocol);

  return (
    <div
      onClick={onConnect}
      className="group flex items-center gap-3 rounded-xl border border-border bg-bg-surface/72 px-4 py-3
        cursor-pointer transition-all hover:border-primary/35 hover:bg-bg-hover/60"
      style={{ backdropFilter: 'blur(8px)' }}
    >
      {/* Tag color dot */}
      <span
        className="h-2.5 w-2.5 rounded-full shrink-0"
        style={{ backgroundColor: color }}
      />

      {/* Protocol icon */}
      <Icon size={14} className="shrink-0 text-text3" />

      {/* Name + host */}
      <div className="flex-1 min-w-0">
        <div className="text-sm text-text truncate">{connection.name}</div>
        <div className="mt-0.5 text-xs text-text2 truncate">
          {connectionSummary(connection)}
        </div>
      </div>

      {/* Relative time */}
      <span className="text-xs text-text3 shrink-0 group-hover:hidden">
        {relativeTime(connection.updated_at)}
      </span>

      {/* Quick connect (visible on hover) */}
      <button
        onClick={(e) => { e.stopPropagation(); onConnect(); }}
        className="shrink-0 rounded-md border border-border bg-bg-deep/80 p-1.5 hidden group-hover:block
          text-text3 hover:text-primary transition-colors"
        title="连接"
      >
        <IconPlay size={12} />
      </button>
    </div>
  );
}

function protocolIcon(protocol: ConnectionConfig['protocol']): React.ComponentType<IconProps> {
  switch (protocol) {
    case 'local':
      return IconConnLocal;
    case 'ftp':
      return IconConnFTP;
    case 'telnet':
      return IconConnTelnet;
    case 'rdp':
      return IconConnRDP;
    case 'vnc':
      return IconConnVNC;
    case 'ssh':
    default:
      return IconConnSSH;
  }
}

function connectionSummary(connection: ConnectionConfig): string {
  const host = connection.host ? `${connection.host}:${connection.port}` : '';
  const login = connection.username ? `${connection.username}@${host}` : host;

  switch (connection.protocol) {
    case 'local':
      return '本地终端';
    case 'ssh':
      return `SSH · ${login}`;
    case 'telnet':
      return `Telnet · ${host}`;
    case 'ftp':
      return `FTP · ${login}`;
    case 'rdp':
      return `RDP · ${host}`;
    case 'vnc':
      return `VNC · ${host}`;
    default:
      return host;
  }
}

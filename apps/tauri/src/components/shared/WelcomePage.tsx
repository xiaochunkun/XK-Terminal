import { useState, useMemo } from 'react';
import { useConnectionStore } from '../../stores/connectionStore';
import { useUiStore } from '../../stores/uiStore';
import { type ConnectionConfig } from '../../lib/tauri';
import { openConnectionSession, openLocalTerminal } from '../../lib/sessionActions';
import {
  IconConnLocal,
  IconConnSSH,
  IconFolder,
  IconBrain,
  IconPlay,
  type IconProps,
} from '../../lib/icons';
import ConnectionForm from '../connection/ConnectionForm';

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
  const togglePanel = useUiStore((s) => s.togglePanel);
  const [showForm, setShowForm] = useState(false);

  const recentConnections = useMemo(() => getRecentConnections(5), [getRecentConnections]);

  async function handleNewLocalTerminal() {
    await openLocalTerminal();
  }

  async function handleConnect(conn: ConnectionConfig) {
    await openConnectionSession(conn);
  }

  const actions: QuickAction[] = [
    {
      icon: IconConnLocal,
      label: '打开本地终端',
      desc: '启动 PowerShell / CMD',
      color: 'var(--success)',
      enabled: true,
      onClick: handleNewLocalTerminal,
    },
    {
      icon: IconConnSSH,
      label: '新建 SSH 连接',
      desc: '连接远程服务器',
      color: 'var(--primary)',
      enabled: true,
      onClick: () => setShowForm(true),
    },
    {
      icon: IconFolder,
      label: 'SFTP 文件管理',
      desc: '浏览远程文件系统',
      color: 'var(--warning)',
      enabled: true,
      onClick: () => setShowForm(true),
    },
    {
      icon: IconBrain,
      label: 'AI 助手',
      desc: '智能运维助手',
      color: 'var(--purple)',
      enabled: true,
      onClick: () => togglePanel('ai'),
    },
  ];

  return (
    <div className="flex-1 flex flex-col items-center justify-center bg-bg gap-8 select-none">
      {/* Logo + 版本 */}
      <div className="flex flex-col items-center gap-2">
        <div
          className="text-4xl font-bold bg-clip-text text-transparent"
          style={{ backgroundImage: 'var(--gradient-title-text)' }}
        >
          XK-Terminal
        </div>
        <p className="text-text3 text-xs">v0.1.0</p>
      </div>

      {/* 快捷操作网格 */}
      <div className="grid grid-cols-2 gap-3 w-[380px]">
        {actions.map((a) => (
          <button
            key={a.label}
            disabled={!a.enabled}
            onClick={a.onClick}
            className={`
              flex items-center gap-3 px-4 py-3.5 rounded-lg text-left
              border border-border transition-all
              ${a.enabled
                ? 'bg-bg-surface hover:bg-bg-hover hover:border-primary/40 cursor-pointer'
                : 'bg-bg-surface/50 opacity-45 cursor-not-allowed'}
            `}
          >
            <a.icon size={22} style={{ color: a.color, flexShrink: 0 }} />
            <div className="min-w-0">
              <div className="text-sm text-text truncate">{a.label}</div>
              <div className="text-xs text-text3 truncate">{a.desc}</div>
            </div>
          </button>
        ))}
      </div>

      {/* 最近连接 */}
      <div className="w-[380px]">
        <h3 className="text-text3 text-xs mb-2 uppercase tracking-wider">最近连接</h3>
        {recentConnections.length === 0 ? (
          <p className="text-text3 text-xs text-center py-4">暂无记录</p>
        ) : (
          <div className="space-y-1">
            {recentConnections.map((conn) => (
              <RecentConnectionItem
                key={conn.id}
                connection={conn}
                onConnect={() => handleConnect(conn)}
              />
            ))}
          </div>
        )}
      </div>

      {/* ConnectionForm 对话框 */}
      {showForm && (
        <ConnectionForm
          mode="create"
          initial={null}
          onSave={() => setShowForm(false)}
          onCancel={() => setShowForm(false)}
        />
      )}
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

  return (
    <div
      onClick={onConnect}
      className="group flex items-center gap-2.5 px-3 py-2 rounded-md cursor-pointer
        hover:bg-bg-surface transition-colors"
    >
      {/* Tag color dot */}
      <span
        className="w-2 h-2 rounded-full shrink-0"
        style={{ backgroundColor: color }}
      />

      {/* Protocol icon */}
      <IconConnSSH size={14} className="shrink-0 text-text3" />

      {/* Name + host */}
      <div className="flex-1 min-w-0">
        <div className="text-xs text-text truncate">{connection.name}</div>
        <div className="text-[10px] text-text3 truncate">
          {connection.username}@{connection.host}:{connection.port}
        </div>
      </div>

      {/* Relative time */}
      <span className="text-[10px] text-text3 shrink-0 group-hover:hidden">
        {relativeTime(connection.updated_at)}
      </span>

      {/* Quick connect (visible on hover) */}
      <button
        onClick={(e) => { e.stopPropagation(); onConnect(); }}
        className="shrink-0 p-1 rounded-sm hidden group-hover:block
          text-text3 hover:text-primary transition-colors"
        title="连接"
      >
        <IconPlay size={12} />
      </button>
    </div>
  );
}

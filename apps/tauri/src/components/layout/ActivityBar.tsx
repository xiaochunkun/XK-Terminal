import {
  IconConnections, IconAi, IconDocker, IconCode,
  IconMonitor, IconCamera, IconTunnel, IconGear,
} from '../../lib/icons';
import { useUiStore, type PanelId } from '../../stores/uiStore';
import { useTunnelStore } from '../../stores/tunnelStore';
import type { IconProps } from '../../lib/icons';

interface NavItem {
  id: PanelId;
  icon: React.ComponentType<IconProps>;
  label: string;
  position: 'top' | 'bottom';
  group?: string;
  shortcut?: string;
  badge?: () => number;
}

const navItems: NavItem[] = [
  // 主功能区
  { id: 'connections', icon: IconConnections, label: '连接管理', position: 'top', group: 'primary', shortcut: 'Ctrl+1' },
  { id: 'ai',          icon: IconAi,       label: 'AI 助手',    position: 'top', group: 'primary', shortcut: 'Ctrl+I' },
  { id: 'docker',      icon: IconDocker,   label: 'Docker',     position: 'top', group: 'primary' },
  { id: 'snippets',    icon: IconCode,     label: '命令片段',   position: 'top', group: 'primary' },
  // 辅助功能区
  { id: 'monitor',     icon: IconMonitor,  label: '实时监控',   position: 'top', group: 'secondary' },
  { id: 'snapshots',   icon: IconCamera,   label: '快照对比',   position: 'top', group: 'secondary' },
  { id: 'tunnels',     icon: IconTunnel,   label: '端口转发',   position: 'top', group: 'secondary',
    badge: () => useTunnelStore.getState().activeCount() },
  // 底部
  { id: 'settings',    icon: IconGear,     label: '设置',       position: 'bottom', group: 'bottom', shortcut: 'Ctrl+,' },
];

export default function ActivityBar() {
  const { activePanel, sidebarVisible, togglePanel } = useUiStore();

  const topItems = navItems.filter((n) => n.position === 'top');
  const bottomItems = navItems.filter((n) => n.position === 'bottom');
  const primaryItems = topItems.filter((n) => n.group !== 'secondary');
  const secondaryItems = topItems.filter((n) => n.group === 'secondary');

  return (
    <nav
      className="flex flex-col justify-between shrink-0 bg-bg-deep border-r border-border"
      style={{ width: 'var(--activitybar-width)' }}
    >
      <div className="flex flex-col items-center pt-1">
        {primaryItems.map((item) => (
          <ActivityBarItem
            key={item.id}
            item={item}
            active={activePanel === item.id && sidebarVisible}
            onClick={() => togglePanel(item.id)}
          />
        ))}
        {/* 分隔间距 */}
        <div className="my-2 w-6 border-t border-border" />
        {secondaryItems.map((item) => (
          <ActivityBarItem
            key={item.id}
            item={item}
            active={activePanel === item.id && sidebarVisible}
            onClick={() => togglePanel(item.id)}
          />
        ))}
      </div>
      <div className="flex flex-col items-center pb-1">
        {bottomItems.map((item) => (
          <ActivityBarItem
            key={item.id}
            item={item}
            active={activePanel === item.id && sidebarVisible}
            onClick={() => togglePanel(item.id)}
          />
        ))}
      </div>
    </nav>
  );
}

function ActivityBarItem({
  item,
  active,
  onClick,
}: {
  item: NavItem;
  active: boolean;
  onClick: () => void;
}) {
  const runtimeState = useTunnelStore((s) => s.runtimeState);
  const badgeCount = item.badge ? item.badge() : 0;
  // subscribe to runtimeState so badge re-renders
  void runtimeState;

  return (
    <button
      onClick={onClick}
      className={`
        relative w-full flex items-center justify-center py-3
        transition-colors duration-fast
        ${active ? 'text-text' : 'text-text3 hover:text-text2'}
      `}
      title={item.shortcut ? `${item.label} (${item.shortcut})` : item.label}
    >
      {active && (
        <span className="absolute left-0 top-1/2 -translate-y-1/2 w-[2px] h-5 bg-primary rounded-r" />
      )}
      <item.icon size={22} />
      {badgeCount > 0 && (
        <span className="absolute top-1.5 right-1.5 min-w-[14px] h-[14px] flex items-center justify-center
          rounded-full bg-green-500 text-[9px] font-bold text-white leading-none px-0.5">
          {badgeCount}
        </span>
      )}
    </button>
  );
}

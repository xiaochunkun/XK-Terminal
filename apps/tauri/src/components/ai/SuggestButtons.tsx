import { IconServer, IconDatabase, IconDocker, IconGlobe, IconAlertCircle } from '../../lib/icons';
import type { IconProps } from '../../lib/icons';

interface SuggestButtonsProps {
  onSelect: (text: string) => void;
  disabled?: boolean;
}

interface Suggestion {
  icon: React.ComponentType<IconProps>;
  label: string;
  prompt: string;
}

const suggestions: Suggestion[] = [
  {
    icon: IconServer,
    label: '检查系统资源',
    prompt: '请检查当前服务器的 CPU、内存和负载情况，给出分析建议。',
  },
  {
    icon: IconDatabase,
    label: '查看磁盘使用',
    prompt: '请检查磁盘使用情况，列出各分区占用率，标记超过 80% 的分区。',
  },
  {
    icon: IconDocker,
    label: '查看 Docker 状态',
    prompt: '请查看 Docker 运行状态，列出所有容器及资源占用情况。',
  },
  {
    icon: IconGlobe,
    label: '检查网络连接',
    prompt: '请检查网络连接状态，包括监听端口、DNS 解析和对外连通性。',
  },
  {
    icon: IconAlertCircle,
    label: '查看错误日志',
    prompt: '请查看系统最近的错误日志和内核警告信息，分析是否有潜在问题。',
  },
];

export default function SuggestButtons({ onSelect, disabled }: SuggestButtonsProps) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {suggestions.map((s) => (
        <button
          key={s.label}
          onClick={() => onSelect(s.prompt)}
          disabled={disabled}
          className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs
            border border-border bg-bg-hover/40 hover:bg-bg-hover
            text-text2 hover:text-text transition-colors
            disabled:opacity-40 disabled:cursor-not-allowed"
        >
          <s.icon size={13} />
          <span>{s.label}</span>
        </button>
      ))}
    </div>
  );
}

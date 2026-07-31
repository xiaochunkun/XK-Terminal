import { useState } from 'react';
import { IconPlay, IconStop, IconRefresh, IconTerminal, IconFileText, IconTrash } from '../../lib/icons';
import DockerLogDialog from './DockerLogDialog';

export interface ContainerInfo {
  id: string;
  name: string;
  image: string;
  status: string;
  ports: string;
  state: string;
}

interface ContainerCardProps {
  container: ContainerInfo;
  onAction: (action: string, containerId: string) => Promise<void>;
  onLogs: (name: string) => Promise<string>;
  onExec: (name: string) => void;
}

export default function ContainerCard({ container, onAction, onLogs, onExec }: ContainerCardProps) {
  const [logOpen, setLogOpen] = useState(false);
  const [logContent, setLogContent] = useState('');
  const [acting, setActing] = useState(false);

  const isRunning = container.state === 'running';
  const statusColor = isRunning ? 'bg-green-400' : 'bg-red-400';

  const handleAction = async (action: string) => {
    setActing(true);
    await onAction(action, container.id);
    setActing(false);
  };

  const handleLogs = async () => {
    const content = await onLogs(container.name);
    setLogContent(content);
    setLogOpen(true);
  };

  return (
    <>
      <div className="rounded-lg border border-border bg-bg-surface/50 p-3 space-y-2">
        {/* Header */}
        <div className="flex items-center gap-2">
          <span className={`w-2 h-2 rounded-full shrink-0 ${statusColor}`} />
          <span className="text-sm font-medium text-text truncate flex-1">{container.name}</span>
          <span className="text-[10px] text-text3 font-mono">{container.id.slice(0, 12)}</span>
        </div>

        {/* Info */}
        <div className="text-[11px] text-text3 space-y-0.5">
          <div className="truncate">镜像: {container.image}</div>
          <div className="truncate">状态: {container.status}</div>
          {container.ports && (
            <div className="break-all" title={container.ports}>
              端口: {formatPorts(container.ports)}
            </div>
          )}
        </div>

        {/* Actions */}
        <div className="flex items-center gap-1 pt-1">
          {isRunning ? (
            <>
              <ActionBtn
                icon={<IconStop size={12} />}
                label="停止"
                onClick={() => handleAction('stop')}
                disabled={acting}
              />
              <ActionBtn
                icon={<IconRefresh size={12} />}
                label="重启"
                onClick={() => handleAction('restart')}
                disabled={acting}
              />
              <ActionBtn
                icon={<IconFileText size={12} />}
                label="日志"
                onClick={handleLogs}
              />
              <ActionBtn
                icon={<IconTerminal size={12} />}
                label="终端"
                onClick={() => onExec(container.name)}
              />
            </>
          ) : (
            <>
              <ActionBtn
                icon={<IconPlay size={12} />}
                label="启动"
                onClick={() => handleAction('start')}
                disabled={acting}
              />
              <ActionBtn
                icon={<IconFileText size={12} />}
                label="日志"
                onClick={handleLogs}
              />
              <ActionBtn
                icon={<IconTrash size={12} />}
                label="删除"
                onClick={() => handleAction('rm')}
                disabled={acting}
                danger
              />
            </>
          )}
        </div>
      </div>

      <DockerLogDialog
        open={logOpen}
        onClose={() => setLogOpen(false)}
        containerName={container.name}
        content={logContent}
      />
    </>
  );
}

function formatPorts(ports: string): string {
  const parts = ports.split(',').map((p) => p.trim()).filter(Boolean);
  const normalized = parts.map((p) => p.replace(/^(0\.0\.0\.0|\[::\]):/, ''));
  return [...new Set(normalized)].join(', ');
}

function ActionBtn({
  icon,
  label,
  onClick,
  disabled,
  danger,
}: {
  icon: React.ReactNode;
  label: string;
  onClick: () => void;
  disabled?: boolean;
  danger?: boolean;
}) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      title={label}
      className={`flex items-center gap-1 px-2 py-1 rounded text-[10px] font-medium
        border border-border transition-colors
        disabled:opacity-40 disabled:cursor-not-allowed
        ${danger
          ? 'text-red-400 hover:bg-red-400/10'
          : 'text-text2 hover:bg-bg-hover hover:text-text'
        }`}
    >
      {icon}
      {label}
    </button>
  );
}

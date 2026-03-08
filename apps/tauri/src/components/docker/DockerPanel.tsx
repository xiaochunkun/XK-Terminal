import { useState, useEffect, useCallback } from 'react';
import { useSessionStore } from '../../stores/sessionStore';
import { useToastStore } from '../../stores/toastStore';
import { api } from '../../lib/tauri';
import { IconRefresh, IconDocker } from '../../lib/icons';
import ContainerCard, { type ContainerInfo } from './ContainerCard';

const DOCKER_PS_CMD =
  "docker ps -a --format '{{.ID}}|{{.Names}}|{{.Image}}|{{.Status}}|{{.Ports}}|{{.State}}'";

function parseContainers(stdout: string): ContainerInfo[] {
  return stdout
    .trim()
    .split('\n')
    .filter((line) => line.includes('|'))
    .map((line) => {
      const [id, name, image, status, ports, state] = line.split('|');
      return { id, name, image, status, ports, state };
    });
}

export default function DockerPanel() {
  const activeSessionId = useSessionStore((s) => s.activeSessionId);
  const sessions = useSessionStore((s) => s.sessions);
  const showToast = useToastStore((s) => s.show);

  const [containers, setContainers] = useState<ContainerInfo[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const activeSession = activeSessionId ? sessions[activeSessionId] : null;
  const isSsh = activeSession?.protocol === 'ssh' && activeSession?.state === 'connected';

  const refresh = useCallback(async () => {
    if (!activeSessionId || !isSsh) return;
    setLoading(true);
    setError(null);
    try {
      const result = await api.sessionExec(activeSessionId, DOCKER_PS_CMD);
      if (result.exit_code !== 0) {
        setError('未检测到 Docker');
        setContainers([]);
      } else {
        setContainers(parseContainers(result.stdout));
      }
    } catch (err) {
      setError(String(err));
    } finally {
      setLoading(false);
    }
  }, [activeSessionId, isSsh]);

  useEffect(() => {
    if (isSsh) refresh();
    else {
      setContainers([]);
      setError(null);
    }
  }, [activeSessionId, isSsh, refresh]);

  const handleAction = useCallback(
    async (action: string, containerId: string) => {
      if (!activeSessionId) return;
      try {
        await api.sessionExec(activeSessionId, `docker ${action} ${containerId}`);
        showToast({ type: 'success', message: `${action} 成功` });
        refresh();
      } catch (err) {
        showToast({ type: 'error', message: `${action} 失败: ${err}` });
      }
    },
    [activeSessionId, refresh, showToast],
  );

  const handleLogs = useCallback(
    async (name: string): Promise<string> => {
      if (!activeSessionId) return '';
      try {
        const result = await api.sessionExec(
          activeSessionId,
          `docker logs --tail 100 "${name}" 2>&1`,
        );
        return result.stdout || result.stderr;
      } catch (err) {
        return String(err);
      }
    },
    [activeSessionId],
  );

  const handleExec = useCallback(
    (name: string) => {
      if (!activeSessionId) return;
      const cmd = `docker exec -it ${name} /bin/sh -c "[ -x /bin/bash ] && exec /bin/bash || exec /bin/sh"\n`;
      const bytes = Array.from(new TextEncoder().encode(cmd));
      api.sessionWrite(activeSessionId, bytes).catch(console.error);
    },
    [activeSessionId],
  );

  return (
    <div className="flex flex-col h-full -mx-3 -mt-3">
      {/* Header */}
      <div className="flex items-center justify-between px-3 pt-3 pb-2 border-b border-border">
        <h3 className="text-xs font-semibold text-text2 uppercase tracking-wider">
          Docker 管理
        </h3>
        {isSsh && (
          <button
            onClick={refresh}
            disabled={loading}
            className="p-1 rounded hover:bg-bg-hover text-text3 hover:text-text transition-colors"
          >
            <IconRefresh size={14} className={loading ? 'animate-spin' : ''} />
          </button>
        )}
      </div>

      {/* Content */}
      <div className="flex-1 overflow-y-auto py-2 px-3">
        {!isSsh ? (
          <EmptyState icon={<IconDocker size={32} className="text-text3" />} text="请先连接 SSH 会话" />
        ) : error ? (
          <EmptyState icon={<IconDocker size={32} className="text-text3" />} text={error} />
        ) : containers.length === 0 && !loading ? (
          <EmptyState icon={<IconDocker size={32} className="text-text3" />} text="无容器" />
        ) : (
          <div className="space-y-2">
            {containers.map((c) => (
              <ContainerCard
                key={c.id}
                container={c}
                onAction={handleAction}
                onLogs={handleLogs}
                onExec={handleExec}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function EmptyState({ icon, text }: { icon: React.ReactNode; text: string }) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 py-12">
      {icon}
      <p className="text-xs text-text3">{text}</p>
    </div>
  );
}

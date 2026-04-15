import { useSessionStore } from '../../stores/sessionStore';
import Badge from '../ui/Badge';

export default function StatusBar() {
  const activeSessionId = useSessionStore((s) => s.activeSessionId);
  const sessions = useSessionStore((s) => s.sessions);
  const broadcastMode = useSessionStore((s) => s.broadcastMode);
  const activeSession = activeSessionId ? sessions[activeSessionId] : null;

  const stateColor: Record<string, string> = {
    connected: 'bg-success',
    connecting: 'bg-warning',
    reconnecting: 'bg-warning',
    disconnected: 'bg-text3',
    error: 'bg-danger',
  };

  return (
    <footer
      className="flex items-center h-[var(--statusbar-height)] bg-bg-deep border-t border-border
        px-3 text-[11px] text-text3 select-none shrink-0 gap-3"
    >
      {/* 左侧：连接状态 */}
      {activeSession && (
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-1.5">
            <span
              className={`w-1.5 h-1.5 rounded-full ${stateColor[activeSession.state] ?? 'bg-text3'}
                ${activeSession.state === 'connecting' || activeSession.state === 'reconnecting' ? 'animate-pulse' : ''}`}
            />
            <span>{activeSession.protocol.toUpperCase()}</span>
          </div>
          <span className="text-text2 truncate max-w-[160px]">{activeSession.name}</span>
          {activeSession.state === 'reconnecting' && <Badge variant="warning" size="sm">重连中</Badge>}
          {broadcastMode && <Badge variant="warning" size="sm">广播</Badge>}
        </div>
      )}

      {/* 右侧：系统信息 */}
      <div className="flex-1" />
      <span>UTF-8</span>
      <span className="text-text3/60">LF</span>
    </footer>
  );
}

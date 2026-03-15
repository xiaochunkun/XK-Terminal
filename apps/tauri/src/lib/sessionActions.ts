import { api, type ConnectionConfig } from './tauri';
import { useConnectionStore } from '../stores/connectionStore';
import { useSessionStore } from '../stores/sessionStore';
import { useToastStore } from '../stores/toastStore';

function getViewMode(protocol: string) {
  return protocol === 'ftp' ? 'sftp' as const : 'terminal' as const;
}

export async function openLocalTerminal(options?: {
  name?: string;
  connectionId?: string;
}) {
  try {
    const sessionId = await api.localConnect();
    useSessionStore.getState().addSession(sessionId, {
      id: sessionId,
      name: options?.name || '本地终端',
      protocol: 'local',
      state: 'connected',
      viewMode: 'terminal',
      connectionId: options?.connectionId,
    });
    useSessionStore.getState().setActiveSession(sessionId);
    return true;
  } catch (err) {
    useToastStore.getState().show({ type: 'error', message: `创建终端失败: ${err}` });
    return false;
  }
}

export async function openConnectionSession(conn: ConnectionConfig) {
  const sessionStore = useSessionStore.getState();
  const { updateConnection } = useConnectionStore.getState();
  const showToast = useToastStore.getState().show;

  if (conn.protocol === 'local') {
    const opened = await openLocalTerminal({
      name: conn.name,
      connectionId: conn.id,
    });
    if (!opened) return;
    await updateConnection({ ...conn, updated_at: Date.now() }).catch(() => {});
    return;
  }

  if (conn.protocol === 'rdp') {
    try {
      await api.rdpLaunch(conn);
      showToast({ type: 'success', message: `RDP 已启动: ${conn.name}` });
      await updateConnection({ ...conn, updated_at: Date.now() }).catch(() => {});
    } catch (err) {
      showToast({ type: 'error', message: `启动 RDP 失败: ${err}` });
    }
    return;
  }

  if (conn.protocol === 'vnc') {
    try {
      await api.vncLaunch(conn);
      showToast({ type: 'success', message: `VNC 已启动: ${conn.name}` });
      await updateConnection({ ...conn, updated_at: Date.now() }).catch(() => {});
    } catch (err) {
      showToast({ type: 'error', message: `启动 VNC 失败: ${err}` });
    }
    return;
  }

  const existingSession = Object.values(sessionStore.sessions).find(
    (session) => session.connectionId === conn.id && (session.state === 'connecting' || session.state === 'connected'),
  );
  if (existingSession) {
    sessionStore.setActiveSession(existingSession.id);
    return;
  }

  const viewMode = getViewMode(conn.protocol);
  const tempId = crypto.randomUUID();
  sessionStore.addSession(tempId, {
    id: tempId,
    name: conn.name,
    protocol: conn.protocol,
    state: 'connecting',
    connectionId: conn.id,
    viewMode,
  });

  try {
    let sessionId: string;
    if (conn.protocol === 'ftp') {
      sessionId = await api.ftpConnect(conn);
    } else if (conn.protocol === 'telnet') {
      sessionId = await api.telnetConnect(conn);
    } else {
      sessionId = await api.sshConnect(conn);
    }
    sessionStore.removeSession(tempId);
    sessionStore.addSession(sessionId, {
      id: sessionId,
      name: conn.name,
      protocol: conn.protocol,
      state: 'connected',
      connectionId: conn.id,
      viewMode,
    });
    sessionStore.setActiveSession(sessionId);
    await updateConnection({ ...conn, updated_at: Date.now() }).catch(() => {});
  } catch (err) {
    sessionStore.removeSession(tempId);
    showToast({ type: 'error', message: `连接 ${conn.name} 失败: ${err}` });
  }
}

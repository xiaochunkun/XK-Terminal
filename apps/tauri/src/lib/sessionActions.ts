import { api, type ConnectionConfig } from './tauri';
import {
  useSessionStore,
  DEFAULT_MAX_RECONNECT_ATTEMPTS,
  DEFAULT_RECONNECT_BACKOFF_MS,
  type SessionInfo,
} from '../stores/sessionStore';
import { useConnectionStore } from '../stores/connectionStore';
import { useToastStore } from '../stores/toastStore';

function getViewMode(protocol: string) {
  return protocol === 'ftp' ? 'sftp' as const : 'terminal' as const;
}

const reconnectTimers = new Map<string, ReturnType<typeof setTimeout>>();

function clearReconnectTimer(sessionId: string) {
  const timer = reconnectTimers.get(sessionId);
  if (timer) {
    clearTimeout(timer);
    reconnectTimers.delete(sessionId);
  }
}

function resetReconnectMeta(session: SessionInfo): Partial<SessionInfo> {
  return {
    state: 'connected',
    reconnectAttempts: 0,
    reconnectOnClose: session.protocol === 'ssh',
    maxReconnectAttempts: session.maxReconnectAttempts ?? DEFAULT_MAX_RECONNECT_ATTEMPTS,
    reconnectBackoffMs: session.reconnectBackoffMs ?? DEFAULT_RECONNECT_BACKOFF_MS,
    disconnectReason: undefined,
  };
}

function buildReconnectedSessionInfo(nextSessionId: string, conn: ConnectionConfig, latestInfo: SessionInfo): SessionInfo {
  const resetMeta = resetReconnectMeta(latestInfo);
  return {
    id: nextSessionId,
    name: latestInfo.name || conn.name,
    protocol: conn.protocol,
    connectionId: conn.id,
    viewMode: getViewMode(conn.protocol),
    state: resetMeta.state ?? 'connected',
    reconnectAttempts: resetMeta.reconnectAttempts ?? 0,
    reconnectOnClose: latestInfo.reconnectOnClose ?? conn.protocol === 'ssh',
    maxReconnectAttempts: latestInfo.maxReconnectAttempts ?? DEFAULT_MAX_RECONNECT_ATTEMPTS,
    reconnectBackoffMs: latestInfo.reconnectBackoffMs ?? DEFAULT_RECONNECT_BACKOFF_MS,
    disconnectReason: resetMeta.disconnectReason,
  };
}

export function markSessionDisconnectIntent(sessionId: string) {
  const sessionStore = useSessionStore.getState();
  const session = sessionStore.sessions[sessionId];
  if (!session) return false;

  clearReconnectTimer(sessionId);
  sessionStore.updateSession(sessionId, {
    reconnectOnClose: false,
    disconnectReason: 'manual',
  });
  return true;
}

export async function closeSession(sessionId: string) {
  markSessionDisconnectIntent(sessionId);
  try {
    await api.sessionDisconnect(sessionId);
  } catch {
    return false;
  }
  return true;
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

export async function reconnectSession(sessionId: string) {
  const sessionStore = useSessionStore.getState();
  const { updateConnection } = useConnectionStore.getState();
  const showToast = useToastStore.getState().show;
  const info = sessionStore.sessions[sessionId];

  if (!info?.connectionId) {
    showToast({ type: 'error', message: '未找到对应的保存连接，无法重连' });
    return false;
  }

  clearReconnectTimer(sessionId);
  sessionStore.updateSession(sessionId, { state: 'connecting', disconnectReason: undefined });

  try {
    const conn = (await api.getConnections()).find((item) => item.id === info.connectionId);
    if (!conn) {
      throw new Error(`连接配置不存在: ${info.connectionId}`);
    }

    let nextSessionId: string;
    if (conn.protocol === 'ftp') {
      nextSessionId = await api.ftpConnect(conn);
    } else if (conn.protocol === 'telnet') {
      nextSessionId = await api.telnetConnect(conn);
    } else if (conn.protocol === 'ssh') {
      nextSessionId = await api.sshConnect(conn);
    } else {
      throw new Error(`当前协议不支持重连: ${conn.protocol}`);
    }

    const latest = useSessionStore.getState();
    const latestInfo = latest.sessions[sessionId];
    // 等待期间用户已关闭该标签：不复活标签，断开刚建立的连接
    if (!latestInfo) {
      await api.sessionDisconnect(nextSessionId).catch(() => {});
      return false;
    }
    const targetIndex = latest.tabOrder.indexOf(sessionId);
    latest.removeSession(sessionId);
    latest.addSession(nextSessionId, buildReconnectedSessionInfo(nextSessionId, conn, latestInfo));
    latest.setActiveSession(nextSessionId);
    if (targetIndex >= 0) {
      latest.reorderTabs(nextSessionId, targetIndex);
    }
    await updateConnection({ ...conn, updated_at: Date.now() }).catch(() => {});
    return true;
  } catch (err) {
    // 连接失败：继续按退避排程下一次重连，直到达到最大次数
    useSessionStore.getState().updateSession(sessionId, { state: 'disconnected', disconnectReason: 'remote' });
    if (!scheduleSessionReconnect(sessionId)) {
      useSessionStore.getState().updateSession(sessionId, { state: 'error' });
      showToast({ type: 'error', message: `重新连接失败: ${err}` });
    }
    return false;
  }
}

export function scheduleSessionReconnect(sessionId: string) {
  const sessionStore = useSessionStore.getState();
  const showToast = useToastStore.getState().show;
  const session = sessionStore.sessions[sessionId];

  if (
    !session ||
    session.protocol !== 'ssh' ||
    !session.connectionId ||
    session.reconnectOnClose === false ||
    session.disconnectReason === 'manual'
  ) {
    return false;
  }

  const backoffMs = session.reconnectBackoffMs ?? DEFAULT_RECONNECT_BACKOFF_MS;
  const maxAttempts = session.maxReconnectAttempts ?? backoffMs.length ?? DEFAULT_MAX_RECONNECT_ATTEMPTS;
  const nextAttempt = (session.reconnectAttempts ?? 0) + 1;

  if (nextAttempt > maxAttempts) {
    clearReconnectTimer(sessionId);
    sessionStore.updateSession(sessionId, { state: 'error', disconnectReason: 'remote' });
    showToast({ type: 'error', message: `${session.name} 已达到最大自动重连次数` });
    return false;
  }

  clearReconnectTimer(sessionId);

  const delay = backoffMs[Math.min(nextAttempt - 1, backoffMs.length - 1)] ?? 1000;
  sessionStore.updateSession(sessionId, {
    state: 'reconnecting',
    reconnectAttempts: nextAttempt,
    maxReconnectAttempts: maxAttempts,
    reconnectBackoffMs: backoffMs,
    disconnectReason: 'remote',
  });

  const timer = setTimeout(() => {
    reconnectTimers.delete(sessionId);
    void reconnectSession(sessionId);
  }, delay);
  reconnectTimers.set(sessionId, timer);
  return true;
}

export function cancelSessionReconnect(sessionId: string) {
  clearReconnectTimer(sessionId);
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

  const viewMode = getViewMode(conn.protocol);
  // 同一连接多开时，标签名追加序号便于区分
  const dupCount = Object.values(sessionStore.sessions).filter(
    (session) => session.connectionId === conn.id,
  ).length;
  const sessionName = dupCount > 0 ? `${conn.name} (${dupCount + 1})` : conn.name;
  const tempId = crypto.randomUUID();
  sessionStore.addSession(tempId, {
    id: tempId,
    name: sessionName,
    protocol: conn.protocol,
    state: 'connecting',
    connectionId: conn.id,
    viewMode,
    reconnectOnClose: conn.protocol === 'ssh',
    disconnectReason: undefined,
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
      name: sessionName,
      protocol: conn.protocol,
      state: 'connected',
      connectionId: conn.id,
      viewMode,
      reconnectOnClose: conn.protocol === 'ssh',
      disconnectReason: undefined,
    });
    sessionStore.setActiveSession(sessionId);
    await updateConnection({ ...conn, updated_at: Date.now() }).catch(() => {});
  } catch (err) {
    sessionStore.removeSession(tempId);
    showToast({ type: 'error', message: `连接 ${conn.name} 失败: ${err}` });
  }
}

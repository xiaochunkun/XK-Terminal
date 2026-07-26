import { beforeEach, describe, expect, it, vi, afterEach } from 'vitest';
import { act } from '@testing-library/react';
import { useSessionStore, type SessionInfo } from '../stores/sessionStore';

const mockSshConnect = vi.fn();
const mockGetConnections = vi.fn();
const mockShowToast = vi.fn();
const mockUpdateConnection = vi.fn();
const mockSessionDisconnect = vi.fn();

vi.mock('./tauri', () => ({
  api: {
    sshConnect: (...args: unknown[]) => mockSshConnect(...args),
    ftpConnect: vi.fn(),
    telnetConnect: vi.fn(),
    getConnections: (...args: unknown[]) => mockGetConnections(...args),
    mcpSetActiveSession: vi.fn().mockResolvedValue(undefined),
    sessionDisconnect: (...args: unknown[]) => mockSessionDisconnect(...args),
  },
}));

vi.mock('../stores/toastStore', () => ({
  useToastStore: {
    getState: () => ({
      show: mockShowToast,
    }),
  },
}));

vi.mock('../stores/connectionStore', () => ({
  useConnectionStore: {
    getState: () => ({
      updateConnection: mockUpdateConnection,
    }),
  },
}));

import { scheduleSessionReconnect, markSessionDisconnectIntent } from './sessionActions';

function resetSessionStore() {
  useSessionStore.setState({
    sessions: {},
    activeSessionId: null,
    tabOrder: [],
    broadcastMode: false,
    pinnedSessionIds: [],
  });
}

function addSshSession(overrides: Partial<SessionInfo> = {}) {
  const base: SessionInfo = {
    id: 'ssh-old',
    name: 'Prod SSH',
    protocol: 'ssh',
    state: 'connected',
    connectionId: 'conn-1',
    viewMode: 'terminal',
    reconnectOnClose: true,
    reconnectAttempts: 0,
    maxReconnectAttempts: 3,
    reconnectBackoffMs: [1000, 2000, 5000],
  };

  useSessionStore.getState().addSession(base.id, { ...base, ...overrides });
}

describe('sessionActions reconnectSession', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(globalThis.crypto, 'randomUUID').mockReturnValue('00000000-0000-0000-0000-000000000000');
    resetSessionStore();
    mockSshConnect.mockReset();
    mockGetConnections.mockReset();
    mockShowToast.mockReset();
    mockUpdateConnection.mockReset();
    mockSessionDisconnect.mockReset();
    mockSessionDisconnect.mockResolvedValue(undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('SSH 异常断线后会按退避时间自动重连并替换旧会话', async () => {
    addSshSession({ state: 'connected' });
    mockGetConnections.mockResolvedValue([
      {
        id: 'conn-1',
        name: 'Prod SSH',
        protocol: 'ssh',
        host: '127.0.0.1',
        port: 22,
        username: 'root',
        auth_ref: 'auth-1',
        group_id: null,
        tag_color: null,
        jump_host: null,
        tunnels: [],
        forward_agent: false,
        use_tls: false,
        created_at: 1,
        updated_at: 1,
      },
    ]);
    mockSshConnect.mockResolvedValue('ssh-new');

    await act(async () => {
      scheduleSessionReconnect('ssh-old');
    });

    expect(useSessionStore.getState().sessions['ssh-old']?.state).toBe('reconnecting');
    expect(useSessionStore.getState().sessions['ssh-old']?.reconnectAttempts).toBe(1);
    expect(mockSshConnect).not.toHaveBeenCalled();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });

    expect(mockSshConnect).toHaveBeenCalledTimes(1);
    expect(useSessionStore.getState().sessions['ssh-old']).toBeUndefined();


    expect(useSessionStore.getState().sessions['ssh-new']).toMatchObject({
      id: 'ssh-new',
      protocol: 'ssh',
      state: 'connected',
      connectionId: 'conn-1',
      reconnectAttempts: 0,
    });
  });



  it('用户主动断开后不会再触发自动重连', async () => {
    addSshSession({ state: 'connected' });

    markSessionDisconnectIntent('ssh-old');
    scheduleSessionReconnect('ssh-old');

    expect(useSessionStore.getState().sessions['ssh-old']).toMatchObject({
      state: 'connected',
      reconnectOnClose: false,
      reconnectAttempts: 0,
    });
    expect(mockSshConnect).not.toHaveBeenCalled();
  });


  it('单次重连失败后会继续按退避排程下一次重试', async () => {
    addSshSession({ state: 'connected' });
    mockGetConnections.mockResolvedValue([
      {
        id: 'conn-1',
        name: 'Prod SSH',
        protocol: 'ssh',
        host: '127.0.0.1',
        port: 22,
        username: 'root',
        auth_ref: 'auth-1',
        group_id: null,
        tag_color: null,
        jump_host: null,
        tunnels: [],
        forward_agent: false,
        use_tls: false,
        created_at: 1,
        updated_at: 1,
      },
    ]);
    mockSshConnect.mockRejectedValueOnce(new Error('server not ready')).mockResolvedValue('ssh-new');

    await act(async () => {
      scheduleSessionReconnect('ssh-old');
    });

    // 第 1 次重试（1s 后）失败
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(mockSshConnect).toHaveBeenCalledTimes(1);
    // 失败后仍处于重连流程，attempts 递增到 2
    expect(useSessionStore.getState().sessions['ssh-old']).toMatchObject({
      state: 'reconnecting',
      reconnectAttempts: 2,
    });

    // 第 2 次重试（2s 后）成功
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000);
    });
    expect(mockSshConnect).toHaveBeenCalledTimes(2);
    expect(useSessionStore.getState().sessions['ssh-new']).toMatchObject({
      state: 'connected',
      reconnectAttempts: 0,
    });
  });

  it('重连等待期间关闭标签不会复活标签，并断开新建的连接', async () => {
    addSshSession({ state: 'connected' });
    mockGetConnections.mockResolvedValue([
      {
        id: 'conn-1',
        name: 'Prod SSH',
        protocol: 'ssh',
        host: '127.0.0.1',
        port: 22,
        username: 'root',
        auth_ref: 'auth-1',
        group_id: null,
        tag_color: null,
        jump_host: null,
        tunnels: [],
        forward_agent: false,
        use_tls: false,
        created_at: 1,
        updated_at: 1,
      },
    ]);

    // sshConnect 挂起，等我们手动放行
    let resolveConnect: (id: string) => void = () => {};
    mockSshConnect.mockImplementation(
      () => new Promise<string>((resolve) => { resolveConnect = resolve; }),
    );

    await act(async () => {
      scheduleSessionReconnect('ssh-old');
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(mockSshConnect).toHaveBeenCalledTimes(1);

    // 等待期间用户关闭标签
    act(() => {
      markSessionDisconnectIntent('ssh-old');
      useSessionStore.getState().removeSession('ssh-old');
    });

    // 连接此时才建立成功
    await act(async () => {
      resolveConnect('ssh-new');
      await vi.runOnlyPendingTimersAsync();
    });

    // 标签不复活，且刚建立的连接被断开
    expect(useSessionStore.getState().sessions['ssh-new']).toBeUndefined();
    expect(mockSessionDisconnect).toHaveBeenCalledWith('ssh-new');
  });

  it('达到最大重试次数后停止自动重连并标记错误', async () => {
    addSshSession({ state: 'connected', reconnectAttempts: 3, maxReconnectAttempts: 3 });

    await act(async () => {
      scheduleSessionReconnect('ssh-old');
    });

    expect(useSessionStore.getState().sessions['ssh-old']).toMatchObject({
      state: 'error',
      reconnectAttempts: 3,
    });
    expect(mockSshConnect).not.toHaveBeenCalled();
    expect(mockShowToast).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'error', message: expect.stringContaining('已达到最大自动重连次数') }),
    );
  });
});

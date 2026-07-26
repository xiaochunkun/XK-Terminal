import { describe, expect, it, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import TabBar from './TabBar';

const writeClipboardText = vi.fn<(text: string) => Promise<void>>(() => Promise.resolve());


const mockSessionState = {
  sessions: {
    'session-1': {
      id: 'session-1',
      name: '生产 SSH',
      protocol: 'ssh',
      state: 'connected',
      connectionId: 'conn-1',
      viewMode: 'terminal',
    },
  },
  tabOrder: ['session-1'],
  activeSessionId: 'session-1',
  broadcastMode: false,
  pinnedSessionIds: [],
  setActiveSession: vi.fn(),
  removeSession: vi.fn(),
  reorderTabs: vi.fn(),
  toggleBroadcast: vi.fn(),
  togglePinSession: vi.fn(),
  closeOtherSessions: vi.fn(() => []),
  closeRightSessions: vi.fn(() => []),
};

const mockUiState = {
  activePanel: 'connections',
  settingsSection: 'overview',
};

const mockSettingsState = {
  settings: {
    shortcut_overrides: {},
  },
};

const mockConnectionState = {
  connections: [
    {
      id: 'conn-1',
      name: '生产 SSH',
      protocol: 'ssh',
      host: '192.168.10.8',
      port: 22,
      username: 'root',
      auth_ref: 'secret-1',
      group_id: null,
      tag_color: null,
      jump_host: null,
      tunnels: [],
      forward_agent: false,
      use_tls: false,
      created_at: 0,
      updated_at: 0,
    },
  ],
};

vi.mock('../../stores/sessionStore', () => ({
  useSessionStore: (selector?: (state: typeof mockSessionState) => unknown) =>
    selector ? selector(mockSessionState) : mockSessionState,
}));

vi.mock('../../stores/uiStore', () => ({
  useUiStore: (selector: (state: typeof mockUiState) => unknown) => selector(mockUiState),
}));

vi.mock('../../stores/settingsStore', () => ({
  useSettingsStore: (selector: (state: typeof mockSettingsState) => unknown) => selector(mockSettingsState),
}));

vi.mock('../../stores/toastStore', () => ({
  useToastStore: (selector: (state: { show: () => void }) => unknown) => selector({ show: vi.fn() }),
}));

vi.mock('../../stores/connectionStore', () => ({
  useConnectionStore: (selector: (state: typeof mockConnectionState) => unknown) => selector(mockConnectionState),
}));

vi.mock('../../lib/sessionActions', () => ({
  closeSession: vi.fn(() => Promise.resolve(true)),
  reconnectSession: vi.fn(() => Promise.resolve(true)),
  markSessionDisconnectIntent: vi.fn(() => true),
  openConnectionSession: vi.fn(() => Promise.resolve()),
}));

vi.mock('../../lib/clipboard', () => ({
  writeClipboardText: (text: string) => writeClipboardText(text),
}));

vi.mock('../../lib/shortcuts', () => ({
  getDisplayShortcut: () => 'Ctrl+Shift+B',
  resolveShortcutBindings: () => ({ toggle_broadcast: 'Ctrl+Shift+B' }),
}));

vi.mock('../settings/settingsSections', () => ({
  getSettingsSection: () => ({ label: '总览', icon: () => null }),
}));

describe('TabBar copy host action', () => {
  beforeEach(() => {
    writeClipboardText.mockClear();
  });

  it('标签页右键菜单可以复制当前连接主机地址', async () => {
    render(<TabBar />);

    fireEvent.contextMenu(screen.getByText('生产 SSH'));
    fireEvent.click(screen.getByText('复制主机地址'));

    expect(writeClipboardText).toHaveBeenCalledWith('192.168.10.8');
  });
});

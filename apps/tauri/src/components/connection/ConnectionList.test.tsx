import { describe, expect, it, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

import ConnectionList from './ConnectionList';

const writeClipboardText = vi.fn<(text: string) => Promise<void>>(() => Promise.resolve());


const mockConnections = [
  {
    id: 'conn-1',
    name: '生产 SSH',
    protocol: 'ssh',
    host: '192.168.10.8',
    port: 22,
    username: 'root',
    auth_ref: 'secret-1',
    group_id: 'group-1',
    tag_color: null,
    jump_host: null,
    tunnels: [],
    forward_agent: false,
    use_tls: false,
    created_at: 0,
    updated_at: 0,
  },
];

const mockConnectionState = {
  connections: mockConnections,
  groups: [
    { id: 'group-1', name: '生产环境', collapsed: false },
    { id: 'group-2', name: '预发布', collapsed: false },
  ],
  toggleGroupCollapse: vi.fn(),
  moveConnectionToGroup: vi.fn(() => Promise.resolve()),
  reorderGroups: vi.fn(() => Promise.resolve()),
  loadAll: vi.fn(() => Promise.resolve()),
};


const mockSessionState = {
  sessions: {},
};

vi.mock('../../stores/connectionStore', () => ({
  useConnectionStore: (selector: (state: typeof mockConnectionState) => unknown) => selector(mockConnectionState),
}));

vi.mock('../../stores/sessionStore', () => ({
  useSessionStore: (selector: (state: typeof mockSessionState) => unknown) => selector(mockSessionState),
}));

vi.mock('../../stores/toastStore', () => ({
  useToastStore: (selector: (state: { show: () => void }) => unknown) => selector({ show: vi.fn() }),
}));

vi.mock('../../lib/tauri', () => ({
  api: {
    exportConnections: vi.fn(() => Promise.resolve()),
    importConnections: vi.fn(() => Promise.resolve(0)),
  },
}));

vi.mock('../../lib/clipboard', () => ({
  writeClipboardText: (text: string) => writeClipboardText(text),
}));

vi.mock('@tauri-apps/plugin-dialog', () => ({
  open: vi.fn(),
  save: vi.fn(),
}));

describe('ConnectionList menus', () => {
  beforeEach(() => {
    writeClipboardText.mockClear();
    mockConnectionState.toggleGroupCollapse.mockClear();
    mockConnectionState.moveConnectionToGroup.mockClear();
    mockConnectionState.reorderGroups.mockClear();
  });

  it('连接项右键菜单可以复制主机地址', async () => {
    render(
      <ConnectionList
        onConnect={vi.fn()}
        onEdit={vi.fn()}
        onDelete={vi.fn()}
        onCreateInGroup={vi.fn()}
        onDeleteGroup={vi.fn()}
        onRenameGroup={vi.fn()}
      />,
    );

    fireEvent.contextMenu(screen.getByText('生产 SSH'));
    fireEvent.click(screen.getByText('复制主机地址'));

    expect(writeClipboardText).toHaveBeenCalledWith('192.168.10.8');
  });

  it('分组右键菜单按稳定顺序展示新建终端、重命名和删除', () => {
    const onCreateInGroup = vi.fn();
    const onDeleteGroup = vi.fn();
    const onRenameGroup = vi.fn();

    render(
      <ConnectionList
        onConnect={vi.fn()}
        onEdit={vi.fn()}
        onDelete={vi.fn()}
        onCreateInGroup={onCreateInGroup}
        onDeleteGroup={onDeleteGroup}
        onRenameGroup={onRenameGroup}
      />,
    );

    fireEvent.contextMenu(screen.getByText('生产环境'));
    const items = screen
      .getAllByRole('button', { name: /在当前分组新建终端|重命名分组|删除分组/ })
      .map((item) => item.textContent?.replace(/\s+/g, ' ').trim());

    expect(items).toEqual(['在当前分组新建终端', '重命名分组', '删除分组']);

    fireEvent.click(screen.getByText('在当前分组新建终端'));
    expect(onCreateInGroup).toHaveBeenCalledWith('group-1');

    fireEvent.contextMenu(screen.getByText('生产环境'));
    fireEvent.click(screen.getByText('重命名分组'));
    expect(onRenameGroup).toHaveBeenCalledWith('group-1');

    fireEvent.contextMenu(screen.getByText('生产环境'));
    fireEvent.click(screen.getByText('删除分组'));
    expect(onDeleteGroup).toHaveBeenCalledWith('group-1');
  });


  it('拖动分组头可以调整分组顺序', async () => {
    const originalElementFromPoint = document.elementFromPoint;
    const sourceLabel = '生产环境';
    const targetLabel = '预发布';

    render(
      <ConnectionList
        onConnect={vi.fn()}
        onEdit={vi.fn()}
        onDelete={vi.fn()}
        onCreateInGroup={vi.fn()}
        onDeleteGroup={vi.fn()}
        onRenameGroup={vi.fn()}
      />,
    );

    const sourceButton = screen.getByRole('button', { name: new RegExp(sourceLabel) });
    const targetButton = screen.getByRole('button', { name: new RegExp(targetLabel) });
    const targetGroup = targetButton.closest('[data-group-sort-id="group-2"]') as HTMLElement;

    expect(targetGroup).toBeTruthy();

    targetGroup.getBoundingClientRect = vi.fn(() => ({
      x: 0,
      y: 80,
      width: 240,
      height: 40,
      top: 80,
      left: 0,
      right: 240,
      bottom: 120,
      toJSON: () => ({}),
    }));

    document.elementFromPoint = vi.fn(() => targetButton);

    fireEvent.pointerDown(sourceButton, { button: 0, clientX: 10, clientY: 10 });
    fireEvent.pointerMove(window, { clientX: 10, clientY: 24 });
    fireEvent.pointerUp(window, { clientX: 10, clientY: 110 });

    await waitFor(() => {
      expect(mockConnectionState.reorderGroups).toHaveBeenCalledWith('group-1', 'group-2', 'after');
    });

    document.elementFromPoint = originalElementFromPoint;
  });
});



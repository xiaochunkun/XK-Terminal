import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { fireEvent, render, screen, act } from '@testing-library/react';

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
    vi.useFakeTimers();
    writeClipboardText.mockClear();
    mockConnectionState.toggleGroupCollapse.mockClear();
    mockConnectionState.moveConnectionToGroup.mockClear();
    mockConnectionState.reorderGroups.mockClear();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  const mockGroupRect = (element: HTMLElement, top: number, height = 40) => {
    element.getBoundingClientRect = vi.fn(() => ({
      x: 0,
      y: top,
      width: 240,
      height,
      top,
      left: 0,
      right: 240,
      bottom: top + height,
      toJSON: () => ({}),
    }));
  };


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


  it('单击整个分组栏会展开或折叠', () => {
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

    const header = screen.getByText('生产环境').closest('[data-group-sort-id="group-1"]')?.firstElementChild as HTMLElement;

    fireEvent.pointerDown(header, { button: 0, clientX: 10, clientY: 10 });
    fireEvent.pointerUp(window, { clientX: 10, clientY: 10 });

    expect(mockConnectionState.toggleGroupCollapse).toHaveBeenCalledWith('group-1');
    expect(mockConnectionState.reorderGroups).not.toHaveBeenCalled();
  });

  it('长按整个分组栏后拖动可以调整分组顺序', async () => {
    const originalElementFromPoint = document.elementFromPoint;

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

    const sourceGroup = screen.getByText('生产环境').closest('[data-group-sort-id="group-1"]') as HTMLElement;
    const targetGroup = screen.getByText('预发布').closest('[data-group-sort-id="group-2"]') as HTMLElement;
    const sourceHeader = sourceGroup.firstElementChild as HTMLElement;
    const targetHeader = targetGroup.firstElementChild as HTMLElement;

    mockGroupRect(targetGroup, 80);
    document.elementFromPoint = vi.fn(() => targetHeader);

    fireEvent.pointerDown(sourceHeader, { button: 0, clientX: 10, clientY: 10 });
    await act(async () => {
      vi.advanceTimersByTime(260);
    });

    fireEvent.pointerMove(window, { clientX: 10, clientY: 24 });
    fireEvent.pointerUp(window, { clientX: 10, clientY: 110 });

    expect(mockConnectionState.reorderGroups).toHaveBeenCalledWith('group-1', 'group-2', 'after');
    expect(mockConnectionState.toggleGroupCollapse).not.toHaveBeenCalled();

    document.elementFromPoint = originalElementFromPoint;
  });

  it('分组头不再渲染三横拖拽图标', () => {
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

    expect(screen.queryByLabelText('拖动分组')).toBeNull();

  });

  it('拖到底部空白区域时会把分组放到最后', async () => {
    const originalElementFromPoint = document.elementFromPoint;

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

    const sourceGroup = screen.getByText('生产环境').closest('[data-group-sort-id="group-1"]') as HTMLElement;
    const targetGroup = screen.getByText('预发布').closest('[data-group-sort-id="group-2"]') as HTMLElement;
    const sourceHeader = sourceGroup.firstElementChild as HTMLElement;
    const listContainer = targetGroup.parentElement as HTMLElement;

    mockGroupRect(targetGroup, 80);

    listContainer.getBoundingClientRect = vi.fn(() => ({
      x: 0,
      y: 0,
      width: 240,
      height: 200,
      top: 0,
      left: 0,
      right: 240,
      bottom: 200,
      toJSON: () => ({}),
    }));

    document.elementFromPoint = vi.fn(() => listContainer);

    fireEvent.pointerDown(sourceHeader, { button: 0, clientX: 10, clientY: 10 });
    await act(async () => {
      vi.advanceTimersByTime(260);
    });
    fireEvent.pointerMove(window, { clientX: 10, clientY: 24 });

    fireEvent.pointerUp(window, { clientX: 10, clientY: 180 });

    expect(mockConnectionState.reorderGroups).toHaveBeenCalledWith('group-1', 'group-2', 'after');

    document.elementFromPoint = originalElementFromPoint;
  });

  it('拖到分组列表外但仍在侧边栏底部空白区时会放到最后', async () => {
    const originalElementFromPoint = document.elementFromPoint;

    render(
      <div style={{ height: 320 }}>
        <ConnectionList
          onConnect={vi.fn()}
          onEdit={vi.fn()}
          onDelete={vi.fn()}
          onCreateInGroup={vi.fn()}
          onDeleteGroup={vi.fn()}
          onRenameGroup={vi.fn()}
        />
      </div>,
    );

    const sourceGroup = screen.getByText('生产环境').closest('[data-group-sort-id="group-1"]') as HTMLElement;
    const targetGroup = screen.getByText('预发布').closest('[data-group-sort-id="group-2"]') as HTMLElement;
    const sourceHeader = sourceGroup.firstElementChild as HTMLElement;
    const componentRoot = sourceGroup.closest('.flex.flex-col.gap-2') as HTMLElement;

    mockGroupRect(targetGroup, 80);
    componentRoot.getBoundingClientRect = vi.fn(() => ({
      x: 0,
      y: 0,
      width: 240,
      height: 320,
      top: 0,
      left: 0,
      right: 240,
      bottom: 320,
      toJSON: () => ({}),
    }));
    const scrollBoundary = componentRoot.parentElement as HTMLElement;
    scrollBoundary.getBoundingClientRect = vi.fn(() => ({
      x: 0,
      y: 0,
      width: 240,
      height: 320,
      top: 0,
      left: 0,
      right: 240,
      bottom: 320,
      toJSON: () => ({}),
    }));

    document.elementFromPoint = vi.fn(() => componentRoot);

    fireEvent.pointerDown(sourceHeader, { button: 0, clientX: 10, clientY: 10 });
    await act(async () => {
      vi.advanceTimersByTime(260);
    });
    fireEvent.pointerMove(window, { clientX: 10, clientY: 24 });
    fireEvent.pointerUp(window, { clientX: 10, clientY: 280 });

    expect(mockConnectionState.reorderGroups).toHaveBeenCalledWith('group-1', 'group-2', 'after');

    document.elementFromPoint = originalElementFromPoint;
  });

  it('搜索态下不会触发分组排序', async () => {

    const originalElementFromPoint = document.elementFromPoint;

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

    fireEvent.change(screen.getByPlaceholderText('搜索连接...'), {
      target: { value: '生产' },
    });

    const sourceButton = screen.getByRole('button', { name: /生产环境/ });
    document.elementFromPoint = vi.fn(() => sourceButton);

    fireEvent.pointerDown(sourceButton, { button: 0, clientX: 10, clientY: 10 });
    await act(async () => {
      vi.advanceTimersByTime(260);
    });
    fireEvent.pointerMove(window, { clientX: 10, clientY: 24 });
    fireEvent.pointerUp(window, { clientX: 10, clientY: 110 });

    expect(mockConnectionState.reorderGroups).not.toHaveBeenCalled();

    document.elementFromPoint = originalElementFromPoint;
  });
});




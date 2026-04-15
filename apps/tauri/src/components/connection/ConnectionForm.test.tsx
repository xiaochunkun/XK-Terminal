import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import ConnectionForm from './ConnectionForm';

vi.mock('../../stores/connectionStore', () => ({
  useConnectionStore: (selector: (state: { groups: never[]; addConnection: () => Promise<void>; updateConnection: () => Promise<void> }) => unknown) =>
    selector({
      groups: [],
      addConnection: async () => {},
      updateConnection: async () => {},
    }),
}));

vi.mock('../../stores/toastStore', () => ({
  useToastStore: (selector: (state: { show: () => void }) => unknown) =>
    selector({
      show: () => {},
    }),
}));

vi.mock('../../lib/sessionActions', () => ({
  openLocalTerminal: async () => false,
}));

vi.mock('../../lib/tauri', () => ({
  api: {
    testConnection: async () => {},
  },
}));

describe('ConnectionForm backdrop interaction', () => {
  it('在遮罩层正常点击时会关闭表单', () => {
    const onCancel = vi.fn();

    render(
      <ConnectionForm
        mode="create"
        initial={null}
        onSave={() => {}}
        onCancel={onCancel}
      />,
    );

    const backdrop = screen.getByTestId('connection-form-backdrop');
    fireEvent.mouseDown(backdrop);
    fireEvent.mouseUp(backdrop);

    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it('从输入框拖拽选择文字到遮罩层时不会关闭表单', () => {
    const onCancel = vi.fn();

    render(
      <ConnectionForm
        mode="create"
        initial={null}
        onSave={() => {}}
        onCancel={onCancel}
      />,
    );

    const backdrop = screen.getByTestId('connection-form-backdrop');
    const hostInput = document.querySelector<HTMLInputElement>('input[placeholder="192.168.1.1 或 example.com"]');

    expect(hostInput).not.toBeNull();
    fireEvent.mouseDown(hostInput!);


    fireEvent.mouseUp(backdrop);

    expect(onCancel).not.toHaveBeenCalled();
  });
});

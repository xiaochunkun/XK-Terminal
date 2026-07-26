import { beforeEach, describe, expect, it, vi } from 'vitest';

const {
  mockAiChat,
  mockSessionExec,
  mockShowToast,
  mockOpenRequest,
  mockReject,
} = vi.hoisted(() => ({
  mockAiChat: vi.fn(),
  mockSessionExec: vi.fn(),
  mockShowToast: vi.fn(),
  mockOpenRequest: vi.fn(),
  mockReject: vi.fn(),
}));

const settingsState = {

  settings: {
    ai_tool_max_rounds: 12,
    ai_tool_permission_mode: 'allow_all',
    ai_tool_approval_denylist: [],
  },
};

const sessionState = {
  sessions: {
    'ssh-1': { name: '生产服务器' },
  },
};

const permissionState = {
  openRequest: mockOpenRequest,
  reject: mockReject,
};

const toastState = {
  show: mockShowToast,
};

vi.mock('../lib/tauri', () => ({
  api: {
    aiChat: mockAiChat,
    sessionExec: mockSessionExec,
  },
}));

vi.mock('./settingsStore', () => ({
  useSettingsStore: Object.assign(
    (selector: (state: typeof settingsState) => unknown) => selector(settingsState),
    { getState: () => settingsState },
  ),
}));

vi.mock('./sessionStore', () => ({
  useSessionStore: Object.assign(
    (selector: (state: typeof sessionState) => unknown) => selector(sessionState),
    { getState: () => sessionState },
  ),
}));

vi.mock('./aiPermissionStore', () => ({
  useAiPermissionStore: Object.assign(
    (selector: (state: typeof permissionState) => unknown) => selector(permissionState),
    { getState: () => permissionState },
  ),
}));

vi.mock('./toastStore', () => ({
  useToastStore: Object.assign(
    (selector: (state: typeof toastState) => unknown) => selector(toastState),
    { getState: () => toastState },
  ),
}));

import { useAiStore } from './aiStore';

describe('aiStore tool tracing', () => {
  beforeEach(() => {
    mockAiChat.mockReset();
    mockSessionExec.mockReset();
    mockShowToast.mockReset();
    mockOpenRequest.mockReset();
    mockReject.mockReset();

    useAiStore.setState({
      conversations: [
        {
          id: 'conv-test',
          title: '新对话',
          messages: [],
          updatedAt: 0,
          boundSessionId: 'ssh-1',
        },
      ],
      activeConversationId: 'conv-test',
      loading: false,
      executingCommand: null,
      currentRunId: null,
    });
  });

  it('会在工具调用轮次里透传 conversationId、round 和 toolCallId', async () => {
    mockAiChat
      .mockResolvedValueOnce({
        content: '',
        reasoning_content: null,
        tool_calls: [
          {
            id: 'tool-1',
            type: 'function',
            function: {
              name: 'session_exec',
              arguments: JSON.stringify({ command: 'uname -a' }),
            },
          },
        ],
        finish_reason: 'tool_calls',
      })
      .mockResolvedValueOnce({
        content: '分析完成',
        reasoning_content: null,
        tool_calls: null,
        finish_reason: 'stop',
      });

    mockSessionExec.mockResolvedValue({
      stdout: 'Linux host 6.8.0',
      stderr: '',
      exit_code: 0,
      duration_ms: 18,
    });

    await useAiStore.getState().sendMessage(
      '帮我检查系统信息',
      {
        endpoint: 'https://example.com/v1',
        model: 'deepseek-chat',
        api_key_ref: 'ai_api_key',
        max_tokens: 512,
        temperature: 0.3,
      },
      'sk-test',
    );

    expect(mockSessionExec).toHaveBeenCalledWith('ssh-1', 'uname -a', 'conv-test', 1, 'tool-1');
    expect(mockAiChat).toHaveBeenNthCalledWith(
      2,
      expect.anything(),
      'sk-test',
      expect.any(Array),
      true,
      'conv-test',
    );
  });
});

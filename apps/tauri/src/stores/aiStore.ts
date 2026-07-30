import { create } from 'zustand';
import {
  api,
  type AiChatResponse,
  type AiConfig,
  type AppSettings,
  type ChatMessage,
  type ExecResult,
  type Role,
  type ToolCall,
} from '../lib/tauri';
import { evaluateCommandPolicy } from '../lib/aiToolPolicy';
import { useAiPermissionStore } from './aiPermissionStore';
import { useSessionStore } from './sessionStore';
import { useSettingsStore } from './settingsStore';
import { useToastStore } from './toastStore';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface UiChatMessage {
  id: string;
  role: Role;
  content: string;
  reasoningContent?: string;
  toolCommand?: string;
  toolCalls?: ToolCall[];
  toolCallId?: string;
  execResult?: ExecResult;
  timestamp: number;
  isError?: boolean;
}

export interface AiConversation {
  id: string;
  title: string;
  messages: UiChatMessage[];
  updatedAt: number;
  boundSessionId: string | null;
}

interface AiStore {
  conversations: AiConversation[];
  activeConversationId: string | null;
  loading: boolean;
  executingCommand: string | null;
  currentRunId: number | null;

  createConversation: () => string;
  switchConversation: (id: string) => void;
  deleteConversation: (id: string) => void;
  clearConversation: (id?: string) => void;
  setConversationSessionId: (id: string, sessionId: string | null) => void;
  sendMessage: (content: string, config: AiConfig, apiKey: string) => Promise<void>;
  handleToolCalls: (
    conversationId: string,
    toolCalls: ToolCall[],
    config: AiConfig,
    apiKey: string,
    runId: number,
  ) => Promise<void>;
  stopConversation: () => void;
  runInspection: (config: AiConfig, apiKey: string) => Promise<void>;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

let msgSeq = 0;
let runSeq = 0;
let convSeq = 0;

function nextMsgId(): string {
  return `msg-${Date.now()}-${++msgSeq}`;
}

function nextConversationId(): string {
  return `conv-${Date.now()}-${++convSeq}`;
}

function getMaxToolRounds(): number {
  const configured = useSettingsStore.getState().settings.ai_tool_max_rounds;
  if (!Number.isFinite(configured)) return 12;
  return Math.max(1, Math.min(50, Math.round(configured)));
}

function getPermissionSettings(): Pick<
  AppSettings,
  'ai_tool_permission_mode' | 'ai_tool_approval_denylist'
> {
  const settings = useSettingsStore.getState().settings;
  return {
    ai_tool_permission_mode: settings.ai_tool_permission_mode,
    ai_tool_approval_denylist: settings.ai_tool_approval_denylist,
  };
}

function buildDeniedResult(reason: string): ExecResult {
  return {
    stdout: '',
    stderr: reason,
    exit_code: -2,
    duration_ms: 0,
  };
}

function buildConversationTitle(messages: UiChatMessage[]): string {
  const firstUser = messages.find((m) => m.role === 'user' && m.content.trim());
  if (!firstUser) return '新对话';
  return firstUser.content.trim().slice(0, 30) || '新对话';
}

function createEmptyConversation(): AiConversation {
  const now = Date.now();
  return {
    id: nextConversationId(),
    title: '新对话',
    messages: [],
    updatedAt: now,
    boundSessionId: null,
  };
}

function ensureConversationExists(conversations: AiConversation[]): AiConversation[] {
  return conversations.length > 0 ? conversations : [createEmptyConversation()];
}

function limitRecentConversations(conversations: AiConversation[]): AiConversation[] {
  return [...conversations]
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, 8);
}

function updateConversation(
  conversations: AiConversation[],
  id: string,
  updater: (conversation: AiConversation) => AiConversation,
): AiConversation[] {
  return conversations.map((conversation) => (
    conversation.id === id ? updater(conversation) : conversation
  ));
}

function getConversationById(
  conversations: AiConversation[],
  id: string | null,
): AiConversation | null {
  if (!id) return null;
  return conversations.find((conversation) => conversation.id === id) ?? null;
}

function getActiveConversation(
  state: Pick<AiStore, 'conversations' | 'activeConversationId'>,
): AiConversation | null {
  return getConversationById(state.conversations, state.activeConversationId);
}

function appendMessagesToConversation(
  conversations: AiConversation[],
  id: string,
  nextMessages: UiChatMessage[],
): AiConversation[] {
  return updateConversation(conversations, id, (conversation) => {
    const messages = [...conversation.messages, ...nextMessages];
    return {
      ...conversation,
      messages,
      title: buildConversationTitle(messages),
      updatedAt: Date.now(),
    };
  });
}

/** Convert store UiChatMessages to API ChatMessages for the request */
function toApiMessages(messages: UiChatMessage[]): ChatMessage[] {
  return messages
    .filter((m) => !m.isError)
    .map((m) => {
      const msg: ChatMessage = { role: m.role, content: m.content ?? '' };
      if (m.toolCalls) msg.tool_calls = m.toolCalls;
      if (m.toolCallId) msg.tool_call_id = m.toolCallId;
      return msg;
    });
}

const initialConversation = createEmptyConversation();

// ---------------------------------------------------------------------------
// Store
// ---------------------------------------------------------------------------

export const useAiStore = create<AiStore>((set, get) => ({
  conversations: [initialConversation],
  activeConversationId: initialConversation.id,
  loading: false,
  executingCommand: null,
  currentRunId: null,

  createConversation: () => {
    const conversation = createEmptyConversation();
    set((state) => ({
      conversations: limitRecentConversations([conversation, ...state.conversations]),
      activeConversationId: conversation.id,
    }));
    return conversation.id;
  },

  switchConversation: (id) => set((state) => ({
    activeConversationId: state.conversations.some((conversation) => conversation.id === id)
      ? id
      : state.activeConversationId,
  })),

  deleteConversation: (id) => set((state) => {
    const filtered = state.conversations.filter((conversation) => conversation.id !== id);
    const ensured = ensureConversationExists(filtered);
    const sorted = limitRecentConversations(ensured);
    const activeConversationId = state.activeConversationId === id
      ? sorted[0]?.id ?? null
      : getConversationById(sorted, state.activeConversationId)?.id ?? sorted[0]?.id ?? null;

    return {
      conversations: sorted,
      activeConversationId,
    };
  }),

  clearConversation: (id) => set((state) => {
    const targetId = id ?? state.activeConversationId;
    if (!targetId) return state;

    return {
      conversations: updateConversation(state.conversations, targetId, (conversation) => ({
        ...conversation,
        messages: [],
        title: '新对话',
        updatedAt: Date.now(),
      })),
    };
  }),

  setConversationSessionId: (id, sessionId) => set((state) => ({
    conversations: updateConversation(state.conversations, id, (conversation) => ({
      ...conversation,
      boundSessionId: sessionId,
      updatedAt: conversation.updatedAt,
    })),
  })),

  stopConversation: () => {
    const { currentRunId, loading } = get();
    if (currentRunId === null && !loading) return;

    useAiPermissionStore.getState().reject();
    set({ currentRunId: null, loading: false, executingCommand: null });
    useToastStore.getState().show({ type: 'info', message: '已停止本轮 AI 对话' });
  },

  sendMessage: async (content, config, apiKey) => {
    const state = get();
    const activeConversation = getActiveConversation(state);
    if (!activeConversation) return;

    const runId = ++runSeq;
    const conversationId = activeConversation.id;
    const userMsg: UiChatMessage = {
      id: nextMsgId(),
      role: 'user',
      content,
      timestamp: Date.now(),
    };

    set((current) => ({
      conversations: appendMessagesToConversation(current.conversations, conversationId, [userMsg]),
      loading: true,
      currentRunId: runId,
    }));

    try {
      const latestConversation = getConversationById(get().conversations, conversationId);
      const apiMessages = toApiMessages(latestConversation?.messages ?? []);
      const useTools = (latestConversation?.boundSessionId ?? null) !== null;

      const resp: AiChatResponse = await api.aiChat(config, apiKey, apiMessages, useTools, conversationId);
      if (get().currentRunId !== runId) return;

      const assistantMsg: UiChatMessage = {
        id: nextMsgId(),
        role: 'assistant',
        content: resp.content ?? '',
        reasoningContent: resp.reasoning_content ?? undefined,
        toolCalls: resp.tool_calls ?? undefined,
        timestamp: Date.now(),
      };

      set((current) => ({
        conversations: appendMessagesToConversation(current.conversations, conversationId, [assistantMsg]),
      }));

      if (resp.tool_calls && resp.tool_calls.length > 0) {
        await get().handleToolCalls(conversationId, resp.tool_calls, config, apiKey, runId);
      } else if (get().currentRunId === runId) {
        set({ loading: false, currentRunId: null });
      }
    } catch (err) {
      if (get().currentRunId === runId) {
        set({ loading: false, currentRunId: null });
      }
      const message = err instanceof Error ? err.message : String(err);
      const errorMsg: UiChatMessage = {
        id: nextMsgId(),
        role: 'assistant',
        content: `AI 请求失败：${message}`,
        isError: true,
        timestamp: Date.now(),
      };
      set((current) => ({
        conversations: appendMessagesToConversation(current.conversations, conversationId, [errorMsg]),
      }));
      useToastStore.getState().show({ type: 'error', message: 'AI 请求失败，详情见对话消息' });
    }
  },

  handleToolCalls: async (conversationId, toolCalls, config, apiKey, runId) => {
    const conversation = getConversationById(get().conversations, conversationId);
    const sessionId = conversation?.boundSessionId ?? null;
    if (!sessionId) {
      if (get().currentRunId === runId) {
        set({ loading: false, currentRunId: null });
      }
      useToastStore.getState().show({ type: 'error', message: '未关联 SSH 会话，无法执行命令' });
      return;
    }

    const isRunActive = () => get().currentRunId === runId;
    let round = 0;
    let currentToolCalls: ToolCall[] = toolCalls;
    const maxToolRounds = getMaxToolRounds();

    while (isRunActive() && currentToolCalls.length > 0 && round < maxToolRounds) {
      round++;

      for (const tc of currentToolCalls) {
        if (!isRunActive()) return;

        let execResult: ExecResult | undefined;
        let resultContent = '';
        let toolCommand = '';

        try {
          const args = JSON.parse(tc.function.arguments);
          const command: string = args.command ?? '';
          toolCommand = command;
          const permissionSettings = getPermissionSettings();
          const policy = evaluateCommandPolicy(
            permissionSettings.ai_tool_permission_mode,
            command,
            permissionSettings.ai_tool_approval_denylist,
          );

          if (policy.decision === 'deny') {
            const denyReason = `权限拒绝：${policy.reason}`;
            execResult = buildDeniedResult(denyReason);
            resultContent = denyReason;
          } else {
            if (policy.decision === 'ask') {
              const sessionName = useSessionStore.getState().sessions[sessionId]?.name ?? sessionId;
              const approved = await useAiPermissionStore.getState().openRequest({
                id: tc.id,
                sessionId,
                sessionName,
                command,
                reason: policy.reason,
                matchedPattern: policy.matchedPattern,
              });
              if (!isRunActive()) return;

              if (!approved) {
                const denyReason = '权限拒绝：你已拒绝本次命令执行。';
                execResult = buildDeniedResult(denyReason);
                resultContent = denyReason;
              }
            }

            if (!execResult) {
              set({ executingCommand: command });
              execResult = await api.sessionExec(sessionId, command, conversationId, round, tc.id);
              if (!isRunActive()) return;
              resultContent = execResult.stdout;
              if (execResult.stderr) {
                resultContent += (resultContent ? '\n' : '') + execResult.stderr;
              }
              if (execResult.exit_code !== 0) {
                resultContent += `\n[exit code: ${execResult.exit_code}]`;
              }
            }
          }
        } catch (err) {
          const errMsg = err instanceof Error ? err.message : String(err);
          resultContent = `Error: ${errMsg}`;
        } finally {
          set({ executingCommand: null });
        }

        const toolMsg: UiChatMessage = {
          id: nextMsgId(),
          role: 'tool',
          content: resultContent,
          toolCommand: toolCommand || undefined,
          toolCallId: tc.id,
          execResult,
          timestamp: Date.now(),
        };

        set((state) => ({
          conversations: appendMessagesToConversation(state.conversations, conversationId, [toolMsg]),
        }));
      }

      if (!isRunActive()) return;

      try {
        const latestConversation = getConversationById(get().conversations, conversationId);
        const apiMessages = toApiMessages(latestConversation?.messages ?? []);
        const resp: AiChatResponse = await api.aiChat(config, apiKey, apiMessages, true, conversationId);
        if (!isRunActive()) return;

        const assistantMsg: UiChatMessage = {
          id: nextMsgId(),
          role: 'assistant',
          content: resp.content ?? '',
          reasoningContent: resp.reasoning_content ?? undefined,
          toolCalls: resp.tool_calls ?? undefined,
          timestamp: Date.now(),
        };

        set((state) => ({
          conversations: appendMessagesToConversation(state.conversations, conversationId, [assistantMsg]),
        }));

        currentToolCalls = resp.tool_calls ?? [];
      } catch (err) {
        if (!isRunActive()) return;
        const message = err instanceof Error ? err.message : String(err);
        const errorMsg: UiChatMessage = {
          id: nextMsgId(),
          role: 'assistant',
          content: `AI 请求失败：${message}`,
          isError: true,
          timestamp: Date.now(),
        };
        set((state) => ({
          conversations: appendMessagesToConversation(state.conversations, conversationId, [errorMsg]),
        }));
        useToastStore.getState().show({ type: 'error', message: 'AI 请求失败，详情见对话消息' });
        break;
      }
    }

    if (isRunActive() && currentToolCalls.length > 0 && round >= maxToolRounds) {
      const maxRoundMessage: UiChatMessage = {
        id: nextMsgId(),
        role: 'assistant',
        content: `本次分析在 ${maxToolRounds} 轮工具调用后被中止，AI 还没来得及输出最终结论。你可以继续追问“基于上面的结果给出总结和建议”，或在设置里调大工具调用轮次上限。`,
        timestamp: Date.now(),
      };

      set((state) => ({
        conversations: appendMessagesToConversation(state.conversations, conversationId, [maxRoundMessage]),
      }));

      useToastStore.getState().show({
        type: 'error',
        message: `AI 已达到最多 ${maxToolRounds} 轮工具调用，最终总结可能未完成`,
      });
    }

    if (isRunActive()) {
      set({ loading: false, executingCommand: null, currentRunId: null });
    }
  },

  runInspection: async (config, apiKey) => {
    const activeConversation = getActiveConversation(get());
    if (!activeConversation?.boundSessionId) {
      useToastStore.getState().show({ type: 'error', message: '请先关联 SSH 会话' });
      return;
    }

    const inspectionPrompt = [
      '请对当前服务器进行全面智能巡检，依次执行以下命令并综合分析：',
      '1. `uname -a` — 系统内核信息',
      '2. `uptime` — 运行时间和负载',
      '3. `free -h` — 内存使用情况',
      '4. `df -h` — 磁盘使用情况',
      '5. `top -bn1 | head -20` — CPU/进程概况',
      '6. `ss -tlnp` — 监听端口',
      '7. `docker ps 2>/dev/null || echo "Docker 未安装或未运行"` — Docker 状态',
      '8. `cat /etc/os-release` — 操作系统版本',
      '9. `last -5` — 最近登录记录',
      '10. `dmesg --level=err,warn -T 2>/dev/null | tail -10 || dmesg | tail -10` — 内核错误/警告',
      '',
      '执行完所有命令后，请综合分析生成巡检报告，包括：系统概况、资源使用评估、潜在风险、优化建议。',
    ].join('\n');

    await get().sendMessage(inspectionPrompt, config, apiKey);
  },
}));

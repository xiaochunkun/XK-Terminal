import { create } from 'zustand';
import {
  api,
  type AiConfig,
  type AppSettings,
  type AiChatResponse,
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
}

interface AiStore {
  messages: UiChatMessage[];
  loading: boolean;
  sessionId: string | null;
  executingCommand: string | null;
  currentRunId: number | null;

  setSessionId: (id: string | null) => void;
  sendMessage: (content: string, config: AiConfig, apiKey: string) => Promise<void>;
  handleToolCalls: (
    toolCalls: ToolCall[],
    config: AiConfig,
    apiKey: string,
    runId: number,
  ) => Promise<void>;
  stopConversation: () => void;
  clearMessages: () => void;
  runInspection: (config: AiConfig, apiKey: string) => Promise<void>;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

let msgSeq = 0;
let runSeq = 0;

function nextMsgId(): string {
  return `msg-${Date.now()}-${++msgSeq}`;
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

/** Convert store UiChatMessages to API ChatMessages for the request */
function toApiMessages(messages: UiChatMessage[]): ChatMessage[] {
  return messages.map((m) => {
    const msg: ChatMessage = { role: m.role, content: m.content || null };
    if (m.reasoningContent !== undefined) msg.reasoning_content = m.reasoningContent;
    if (m.toolCalls) msg.tool_calls = m.toolCalls;
    if (m.toolCallId) msg.tool_call_id = m.toolCallId;
    return msg;
  });
}

// ---------------------------------------------------------------------------
// Store
// ---------------------------------------------------------------------------

export const useAiStore = create<AiStore>((set, get) => ({
  messages: [],
  loading: false,
  sessionId: null,
  executingCommand: null,
  currentRunId: null,

  setSessionId: (id) => set({ sessionId: id }),

  clearMessages: () => set({ messages: [] }),

  stopConversation: () => {
    const { currentRunId, loading } = get();
    if (currentRunId === null && !loading) return;

    useAiPermissionStore.getState().reject();
    set({ currentRunId: null, loading: false, executingCommand: null });
    useToastStore.getState().show({ type: 'info', message: '已停止本轮 AI 对话' });
  },

  sendMessage: async (content, config, apiKey) => {
    const { messages, sessionId } = get();
    const runId = ++runSeq;

    // Append user message
    const userMsg: UiChatMessage = {
      id: nextMsgId(),
      role: 'user',
      content,
      timestamp: Date.now(),
    };
    set({ messages: [...messages, userMsg], loading: true, currentRunId: runId });

    try {
      const apiMessages = toApiMessages([...get().messages]);
      const useTools = sessionId !== null;

      const resp: AiChatResponse = await api.aiChat(config, apiKey, apiMessages, useTools);
      if (get().currentRunId !== runId) return;

      // Append assistant message
      const assistantMsg: UiChatMessage = {
        id: nextMsgId(),
        role: 'assistant',
        content: resp.content ?? '',
        reasoningContent: resp.reasoning_content ?? undefined,
        toolCalls: resp.tool_calls ?? undefined,
        timestamp: Date.now(),
      };
      set((s) => ({ messages: [...s.messages, assistantMsg] }));

      // If there are tool calls, handle them
      if (resp.tool_calls && resp.tool_calls.length > 0) {
        await get().handleToolCalls(resp.tool_calls, config, apiKey, runId);
      } else {
        if (get().currentRunId === runId) {
          set({ loading: false, currentRunId: null });
        }
      }
    } catch (err) {
      if (get().currentRunId === runId) {
        set({ loading: false, currentRunId: null });
      }
      const message = err instanceof Error ? err.message : String(err);
      useToastStore.getState().show({ type: 'error', message: `AI 请求失败: ${message}` });
    }
  },

  handleToolCalls: async (toolCalls, config, apiKey, runId) => {
    const { sessionId } = get();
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

      // Execute each tool call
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
              const sessionName =
                useSessionStore.getState().sessions[sessionId]?.name ?? sessionId;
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
                const denyReason = `权限拒绝：你已拒绝本次命令执行。`;
                execResult = buildDeniedResult(denyReason);
                resultContent = denyReason;
              }
            }

            if (!execResult) {
              set({ executingCommand: command });
              execResult = await api.sessionExec(sessionId, command);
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

        // Append tool result message
        const toolMsg: UiChatMessage = {
          id: nextMsgId(),
          role: 'tool',
          content: resultContent,
          toolCommand: toolCommand || undefined,
          toolCallId: tc.id,
          execResult,
          timestamp: Date.now(),
        };
        set((s) => ({ messages: [...s.messages, toolMsg] }));
      }

      if (!isRunActive()) return;

      // Send updated conversation back to AI
      try {
        const apiMessages = toApiMessages(get().messages);
        const resp: AiChatResponse = await api.aiChat(config, apiKey, apiMessages, true);
        if (!isRunActive()) return;

        const assistantMsg: UiChatMessage = {
          id: nextMsgId(),
          role: 'assistant',
          content: resp.content ?? '',
          reasoningContent: resp.reasoning_content ?? undefined,
          toolCalls: resp.tool_calls ?? undefined,
          timestamp: Date.now(),
        };
        set((s) => ({ messages: [...s.messages, assistantMsg] }));

        // Check if AI wants more tool calls
        currentToolCalls = resp.tool_calls ?? [];
      } catch (err) {
        if (!isRunActive()) return;
        const message = err instanceof Error ? err.message : String(err);
        useToastStore.getState().show({ type: 'error', message: `AI 请求失败: ${message}` });
        break;
      }
    }

    if (isRunActive() && currentToolCalls.length > 0 && round >= maxToolRounds) {
      set((s) => ({
        messages: [
          ...s.messages,
          {
            id: nextMsgId(),
            role: 'assistant',
            content: `本次分析在 ${maxToolRounds} 轮工具调用后被中止，AI 还没来得及输出最终结论。你可以继续追问“基于上面的结果给出总结和建议”，或在设置里调大工具调用轮次上限。`,
            timestamp: Date.now(),
          },
        ],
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

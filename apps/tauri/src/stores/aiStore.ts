import { create } from 'zustand';
import {
  api,
  type AiConfig,
  type AiChatResponse,
  type ChatMessage,
  type ExecResult,
  type Role,
  type ToolCall,
} from '../lib/tauri';
import { useToastStore } from './toastStore';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface UiChatMessage {
  id: string;
  role: Role;
  content: string;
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

  setSessionId: (id: string | null) => void;
  sendMessage: (content: string, config: AiConfig, apiKey: string) => Promise<void>;
  handleToolCalls: (
    toolCalls: ToolCall[],
    config: AiConfig,
    apiKey: string,
  ) => Promise<void>;
  clearMessages: () => void;
  runInspection: (config: AiConfig, apiKey: string) => Promise<void>;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

let msgSeq = 0;
function nextMsgId(): string {
  return `msg-${Date.now()}-${++msgSeq}`;
}

const MAX_TOOL_ROUNDS = 5;

/** Convert store UiChatMessages to API ChatMessages for the request */
function toApiMessages(messages: UiChatMessage[]): ChatMessage[] {
  return messages.map((m) => {
    const msg: ChatMessage = { role: m.role, content: m.content || null };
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

  setSessionId: (id) => set({ sessionId: id }),

  clearMessages: () => set({ messages: [] }),

  sendMessage: async (content, config, apiKey) => {
    const { messages, sessionId } = get();

    // Append user message
    const userMsg: UiChatMessage = {
      id: nextMsgId(),
      role: 'user',
      content,
      timestamp: Date.now(),
    };
    set({ messages: [...messages, userMsg], loading: true });

    try {
      const apiMessages = toApiMessages([...get().messages]);
      const useTools = sessionId !== null;

      const resp: AiChatResponse = await api.aiChat(config, apiKey, apiMessages, useTools);

      // Append assistant message
      const assistantMsg: UiChatMessage = {
        id: nextMsgId(),
        role: 'assistant',
        content: resp.content ?? '',
        toolCalls: resp.tool_calls ?? undefined,
        timestamp: Date.now(),
      };
      set((s) => ({ messages: [...s.messages, assistantMsg] }));

      // If there are tool calls, handle them
      if (resp.tool_calls && resp.tool_calls.length > 0) {
        await get().handleToolCalls(resp.tool_calls, config, apiKey);
      } else {
        set({ loading: false });
      }
    } catch (err) {
      set({ loading: false });
      const message = err instanceof Error ? err.message : String(err);
      useToastStore.getState().show({ type: 'error', message: `AI 请求失败: ${message}` });
    }
  },

  handleToolCalls: async (toolCalls, config, apiKey) => {
    const { sessionId } = get();
    if (!sessionId) {
      set({ loading: false });
      useToastStore.getState().show({ type: 'error', message: '未关联 SSH 会话，无法执行命令' });
      return;
    }

    let round = 0;
    let currentToolCalls: ToolCall[] = toolCalls;

    while (currentToolCalls.length > 0 && round < MAX_TOOL_ROUNDS) {
      round++;

      // Execute each tool call
      for (const tc of currentToolCalls) {
        let execResult: ExecResult | undefined;
        let resultContent: string;

        try {
          const args = JSON.parse(tc.function.arguments);
          const command: string = args.command ?? '';
          set({ executingCommand: command });

          // Write command echo to terminal
          try {
            const encoder = new TextEncoder();
            const echo = encoder.encode(`\r\n# AI: ${command}\r\n`);
            await api.sessionWrite(sessionId, Array.from(echo));
          } catch {
            // Terminal echo is best-effort
          }

          execResult = await api.sessionExec(sessionId, command);
          resultContent = execResult.stdout;
          if (execResult.stderr) {
            resultContent += (resultContent ? '\n' : '') + execResult.stderr;
          }
          if (execResult.exit_code !== 0) {
            resultContent += `\n[exit code: ${execResult.exit_code}]`;
          }
        } catch (err) {
          const errMsg = err instanceof Error ? err.message : String(err);
          resultContent = `Error: ${errMsg}`;
        }

        // Append tool result message
        const toolMsg: UiChatMessage = {
          id: nextMsgId(),
          role: 'tool',
          content: resultContent,
          toolCallId: tc.id,
          execResult,
          timestamp: Date.now(),
        };
        set((s) => ({ messages: [...s.messages, toolMsg] }));
      }

      // Send updated conversation back to AI
      try {
        const apiMessages = toApiMessages(get().messages);
        const resp: AiChatResponse = await api.aiChat(config, apiKey, apiMessages, true);

        const assistantMsg: UiChatMessage = {
          id: nextMsgId(),
          role: 'assistant',
          content: resp.content ?? '',
          toolCalls: resp.tool_calls ?? undefined,
          timestamp: Date.now(),
        };
        set((s) => ({ messages: [...s.messages, assistantMsg] }));

        // Check if AI wants more tool calls
        currentToolCalls = resp.tool_calls ?? [];
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        useToastStore.getState().show({ type: 'error', message: `AI 请求失败: ${message}` });
        break;
      }
    }

    set({ loading: false, executingCommand: null });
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

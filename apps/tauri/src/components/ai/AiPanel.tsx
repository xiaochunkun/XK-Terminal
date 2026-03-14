import { useCallback, useEffect, useRef, useState } from 'react';
import { useAiStore } from '../../stores/aiStore';
import { useSessionStore } from '../../stores/sessionStore';
import { useToastStore } from '../../stores/toastStore';
import { api, type AiConfig } from '../../lib/tauri';
import { IconSend, IconStop, IconTrash, IconLoader, IconRocket } from '../../lib/icons';
import ChatMessage, { ToolCallGroup } from './ChatMessage';
import SuggestButtons from './SuggestButtons';
import type { UiChatMessage } from '../../stores/aiStore';

// ---------------------------------------------------------------------------
// Message grouping: merge assistant(toolCalls) + following tool messages
// ---------------------------------------------------------------------------

type MessageGroup =
  | { kind: 'single'; message: UiChatMessage }
  | { kind: 'tool-group'; id: string; assistant: UiChatMessage; tools: UiChatMessage[] };

function groupMessages(messages: UiChatMessage[]): MessageGroup[] {
  const result: MessageGroup[] = [];
  let i = 0;
  while (i < messages.length) {
    const msg = messages[i];
    if (msg.role === 'assistant' && msg.toolCalls && msg.toolCalls.length > 0) {
      const tools: UiChatMessage[] = [];
      let j = i + 1;
      while (j < messages.length && messages[j].role === 'tool') {
        tools.push(messages[j]);
        j++;
      }
      result.push({ kind: 'tool-group', id: msg.id, assistant: msg, tools });
      i = j;
    } else {
      result.push({ kind: 'single', message: msg });
      i++;
    }
  }
  return result;
}

// Default AI config (used when settings not yet loaded)
const DEFAULT_AI_CONFIG: AiConfig = {
  endpoint: 'https://api.deepseek.com/v1',
  model: 'deepseek-chat',
  api_key_ref: 'ai_api_key',
  max_tokens: 4096,
  temperature: 0.7,
};

export default function AiPanel() {
  const messages = useAiStore((s) => s.messages);
  const loading = useAiStore((s) => s.loading);
  const executingCommand = useAiStore((s) => s.executingCommand);
  const sessionId = useAiStore((s) => s.sessionId);
  const setSessionId = useAiStore((s) => s.setSessionId);
  const sendMessage = useAiStore((s) => s.sendMessage);
  const stopConversation = useAiStore((s) => s.stopConversation);
  const clearMessages = useAiStore((s) => s.clearMessages);
  const runInspection = useAiStore((s) => s.runInspection);

  const sessions = useSessionStore((s) => s.sessions);
  const showToast = useToastStore((s) => s.show);

  const [input, setInput] = useState('');
  const [aiConfig, setAiConfig] = useState<AiConfig>(DEFAULT_AI_CONFIG);
  const [apiKey, setApiKey] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  // 可供 AI 工具使用的 SSH 会话
  const sshSessions = Object.values(sessions).filter(
    (s) => s.protocol === 'ssh' && s.state === 'connected',
  );
  const hasSelectableSession = sshSessions.length > 0;
  const selectedSessionValue =
    (sessionId && sshSessions.some((s) => s.id === sessionId) ? sessionId : sshSessions[0]?.id) ?? '';

  // 初始化设置和 API Key
  useEffect(() => {
    (async () => {
      try {
        const settings = await api.getSettings();
        if (settings?.ai) setAiConfig(settings.ai);
      } catch { /* use default */ }
      try {
        const key = await api.getSecret('ai_api_key');
        setApiKey(key);
      } catch { /* noop */ }
    })();
  }, []);

  // 只要存在可选 SSH 会话，就始终保持绑定到一个有效项
  useEffect(() => {
    if (sshSessions.length === 0) {
      if (sessionId !== null) {
        setSessionId(null);
      }
      return;
    }

    if (!sessionId || !sshSessions.some((s) => s.id === sessionId)) {
      setSessionId(sshSessions[0].id);
    }
  }, [sessionId, sshSessions, setSessionId]);

  // 新消息出现时自动滚动到底部
  useEffect(() => {
    const el = scrollRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [messages, loading]);

  const handleSend = useCallback(async (text?: string) => {
    const content = text ?? input.trim();
    if (!content || loading) return;

    if (!apiKey) {
      showToast({ type: 'error', message: '请先在设置中配置 AI API Key' });
      return;
    }

    if (!text) setInput('');
    await sendMessage(content, aiConfig, apiKey);
  }, [input, loading, apiKey, aiConfig, sendMessage, showToast]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  const handleInspection = async () => {
    if (!apiKey) {
      showToast({ type: 'error', message: '请先在设置中配置 AI API Key' });
      return;
    }
    if (!sessionId) {
      showToast({ type: 'error', message: '请先关联 SSH 会话' });
      return;
    }
    await runInspection(aiConfig, apiKey);
  };

  return (
    <div className="flex flex-col h-full -m-3">
      {/* ── Toolbar ── */}
      <div className="flex items-center gap-2 px-3 py-2 border-b border-border shrink-0">
        {/* Session selector */}
        <select
          value={selectedSessionValue}
          onChange={(e) => setSessionId(e.target.value || null)}
          className="flex-1 min-w-0 text-xs bg-bg-hover border border-border rounded px-2 py-1
            text-text2 focus:outline-none focus:border-primary truncate"
          title="关联 SSH 会话（用于执行命令）"
        >
          {!hasSelectableSession && <option value="">未关联会话</option>}
          {sshSessions.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>

        {/* Inspection button */}
        <button
          onClick={handleInspection}
          disabled={loading || !sessionId || !apiKey}
          className="p-1.5 rounded text-text3 hover:text-primary hover:bg-primary/10
            transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
          title="智能巡检"
        >
          <IconRocket size={15} />
        </button>

        {/* Clear button */}
        <button
          onClick={clearMessages}
          disabled={loading || messages.length === 0}
          className="p-1.5 rounded text-text3 hover:text-red-400 hover:bg-red-400/10
            transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
          title="清空对话"
        >
          <IconTrash size={14} />
        </button>
      </div>

      {/* ── Messages area ── */}
      <div ref={scrollRef} className="flex-1 overflow-y-auto px-3 py-3 min-h-0">
        {messages.length === 0 ? (
          <EmptyState
            onSuggest={handleSend}
            disabled={loading || !apiKey}
            hasSession={!!sessionId}
          />
        ) : (
          <>
            {groupMessages(messages).map((group) =>
              group.kind === 'single'
                ? <ChatMessage key={group.message.id} message={group.message} />
                : <ToolCallGroup key={group.id} assistant={group.assistant} tools={group.tools} />,
            )}
            {loading && <TypingIndicator executingCommand={executingCommand} />}
          </>
        )}
      </div>

      {/* ── Input area ── */}
      <div className="shrink-0 px-3 pb-3 pt-1">
        <div className="flex items-end gap-2 bg-bg-hover/60 border border-border rounded-xl px-3 py-2
          focus-within:border-primary/60 transition-colors">
          <textarea
            ref={inputRef}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={apiKey ? '输入消息... (Shift+Enter 换行)' : '请先在设置中配置 API Key'}
            disabled={loading || !apiKey}
            rows={1}
            className="flex-1 bg-transparent text-sm text-text placeholder:text-text3
              resize-none outline-none max-h-32 min-h-[1.5rem] leading-relaxed
              disabled:opacity-50"
            style={{ fieldSizing: 'content' } as React.CSSProperties}
          />
          <button
            onClick={() => {
              if (loading) {
                stopConversation();
              } else {
                handleSend();
              }
            }}
            disabled={(!loading && !input.trim()) || !apiKey}
            className={`shrink-0 p-1.5 rounded-lg transition-colors disabled:opacity-30 disabled:cursor-not-allowed ${
              loading
                ? 'text-warning hover:bg-warning/10'
                : 'text-primary hover:bg-primary/10'
            }
            `}
            title={loading ? '停止本轮对话' : '发送 (Enter)'}
          >
            {loading ? (
              <IconStop size={16} />
            ) : (
              <IconSend size={16} />
            )}
          </button>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Sub-components
// ---------------------------------------------------------------------------

function EmptyState({
  onSuggest,
  disabled,
  hasSession,
}: {
  onSuggest: (text: string) => void;
  disabled: boolean;
  hasSession: boolean;
}) {
  return (
    <div className="flex flex-col items-center justify-center h-full gap-4 text-center px-2">
      <div className="text-4xl opacity-60">✨</div>
      <div>
        <p className="text-sm text-text2 font-medium mb-1">AI 运维助手</p>
        <p className="text-xs text-text3 leading-relaxed">
          {hasSession
            ? '已关联 SSH 会话，AI 可以在服务器上执行命令'
            : '关联 SSH 会话后，AI 可以在服务器上执行命令'}
        </p>
      </div>
      <div className="w-full">
        <p className="text-xs text-text3 mb-2">快捷提问：</p>
        <SuggestButtons onSelect={onSuggest} disabled={disabled} />
      </div>
    </div>
  );
}

function TypingIndicator({ executingCommand }: { executingCommand: string | null }) {
  return (
    <div className="flex justify-start mb-3">
      <div className="px-3.5 py-2.5 rounded-xl rounded-tl-sm bg-bg-hover/60 max-w-[90%]">
        {executingCommand ? (
          <div className="flex items-center gap-2 text-xs text-text2">
            <IconLoader size={13} className="animate-spin shrink-0 text-primary" />
            <span className="truncate">
              正在执行: <code className="px-1 py-0.5 rounded bg-[#0d1117] text-primary text-[0.85em]">{executingCommand}</code>
            </span>
          </div>
        ) : (
          <div className="flex gap-1 items-center">
            <span className="w-1.5 h-1.5 rounded-full bg-text3 animate-bounce" style={{ animationDelay: '0ms' }} />
            <span className="w-1.5 h-1.5 rounded-full bg-text3 animate-bounce" style={{ animationDelay: '150ms' }} />
            <span className="w-1.5 h-1.5 rounded-full bg-text3 animate-bounce" style={{ animationDelay: '300ms' }} />
          </div>
        )}
      </div>
    </div>
  );
}

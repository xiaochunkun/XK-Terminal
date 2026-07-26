import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAiStore } from '../../stores/aiStore';
import { useSessionStore } from '../../stores/sessionStore';
import { useToastStore } from '../../stores/toastStore';
import { api, type AiConfig } from '../../lib/tauri';
import {
  IconChevronDown,
  IconLoader,
  IconPlus,
  IconRocket,
  IconSend,
  IconServer,
  IconStop,
  IconTrash,
  IconX,
} from '../../lib/icons';
import ChatMessage, { ToolCallGroup } from './ChatMessage';
import SuggestButtons from './SuggestButtons';
import type { AiConversation, UiChatMessage } from '../../stores/aiStore';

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

const DEFAULT_AI_CONFIG: AiConfig = {
  endpoint: 'https://api.deepseek.com/v1',
  model: 'deepseek-chat',
  api_key_ref: 'ai_api_key',
  max_tokens: 4096,
  temperature: 0.7,
};

export default function AiPanel() {
  const conversations = useAiStore((s) => s.conversations);
  const activeConversationId = useAiStore((s) => s.activeConversationId);
  const loading = useAiStore((s) => s.loading);
  const executingCommand = useAiStore((s) => s.executingCommand);
  const createConversation = useAiStore((s) => s.createConversation);
  const switchConversation = useAiStore((s) => s.switchConversation);
  const deleteConversation = useAiStore((s) => s.deleteConversation);
  const clearConversation = useAiStore((s) => s.clearConversation);
  const setConversationSessionId = useAiStore((s) => s.setConversationSessionId);
  const sendMessage = useAiStore((s) => s.sendMessage);
  const stopConversation = useAiStore((s) => s.stopConversation);
  const runInspection = useAiStore((s) => s.runInspection);

  const sessions = useSessionStore((s) => s.sessions);
  const showToast = useToastStore((s) => s.show);

  const [input, setInput] = useState('');
  const [aiConfig, setAiConfig] = useState<AiConfig>(DEFAULT_AI_CONFIG);
  const [apiKey, setApiKey] = useState<string | null>(null);
  const [conversationMenuOpen, setConversationMenuOpen] = useState(false);
  const [actionsOpen, setActionsOpen] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const conversationMenuRef = useRef<HTMLDivElement>(null);
  const actionsMenuRef = useRef<HTMLDivElement>(null);

  const activeConversation = useMemo(
    () => conversations.find((item) => item.id === activeConversationId) ?? conversations[0] ?? null,
    [conversations, activeConversationId],
  );
  const messages = activeConversation?.messages ?? [];
  const sessionId = activeConversation?.boundSessionId ?? null;

  const sshSessions = useMemo(
    () => Object.values(sessions).filter((s) => s.protocol === 'ssh' && s.state === 'connected'),
    [sessions],
  );
  const hasSelectableSession = sshSessions.length > 0;
  const selectedSessionValue =
    (sessionId && sshSessions.some((s) => s.id === sessionId) ? sessionId : sshSessions[0]?.id) ?? '';

  useEffect(() => {
    (async () => {
      try {
        const settings = await api.getSettings();
        if (settings?.ai) setAiConfig(settings.ai);
      } catch {
        // use default
      }
      try {
        const key = await api.getSecret('ai_api_key');
        setApiKey(key);
      } catch {
        // noop
      }
    })();
  }, []);

  useEffect(() => {
    if (!activeConversation) return;

    const bound = activeConversation.boundSessionId;
    // 已绑定：仅当会话从 store 中彻底移除时才解绑；
    // 临时断线/重连中不改绑，避免命令被静默发到另一台服务器
    if (bound) {
      if (!sessions[bound]) {
        setConversationSessionId(activeConversation.id, null);
        showToast({ type: 'info', message: '绑定的会话已关闭，请重新选择目标服务器' });
      }
      return;
    }

    // 未绑定：自动绑到第一个已连接的 SSH 会话
    if (sshSessions.length > 0) {
      setConversationSessionId(activeConversation.id, sshSessions[0].id);
    }
  }, [activeConversation, sessions, sshSessions, setConversationSessionId, showToast]);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [messages, loading]);

  useEffect(() => {
    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (conversationMenuRef.current && !conversationMenuRef.current.contains(target)) {
        setConversationMenuOpen(false);
      }
      if (actionsMenuRef.current && !actionsMenuRef.current.contains(target)) {
        setActionsOpen(false);
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    return () => document.removeEventListener('mousedown', handlePointerDown);
  }, []);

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

  const handleDeleteConversation = () => {
    if (!activeConversation) return;
    deleteConversation(activeConversation.id);
    setActionsOpen(false);
  };

  const handleClearConversation = () => {
    if (!activeConversation) return;
    clearConversation(activeConversation.id);
    setActionsOpen(false);
  };

  const handleCreateConversation = () => {
    createConversation();
    setConversationMenuOpen(false);
    setActionsOpen(false);
    setInput('');
    requestAnimationFrame(() => inputRef.current?.focus());
  };

  return (
    <div className="flex flex-col h-full -m-3">
      <div className="flex items-center gap-2 px-3 py-2 border-b border-border shrink-0">
        <div className="relative min-w-0 flex-1" ref={conversationMenuRef}>
          <button
            type="button"
            onClick={() => {
              setConversationMenuOpen((v) => !v);
              setActionsOpen(false);
            }}
            className="w-full flex items-center gap-2 rounded-lg border border-border bg-bg-hover/60 px-3 py-1.5 text-left text-xs text-text2 hover:bg-bg-hover transition-colors"
            title="最近会话"
          >
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm text-text font-medium">
                {activeConversation?.title ?? '新对话'}
              </span>
              <span className="block truncate text-[11px] text-text3">
                {sessionId ? `已绑定：${sessions[sessionId]?.name ?? 'SSH 会话'}` : '当前为纯文本问答模式'}
              </span>
            </span>
            <IconChevronDown size={14} className={`shrink-0 transition-transform ${conversationMenuOpen ? 'rotate-180' : ''}`} />
          </button>

          {conversationMenuOpen && (
            <ConversationMenu
              conversations={conversations}
              activeConversationId={activeConversation?.id ?? null}
              sessions={sessions}
              onSelect={(id) => {
                switchConversation(id);
                setConversationMenuOpen(false);
              }}
              onCreate={handleCreateConversation}
              onDelete={(id) => {
                deleteConversation(id);
                setConversationMenuOpen(false);
              }}
            />
          )}
        </div>

        <button
          type="button"
          onClick={handleCreateConversation}
          className="p-1.5 rounded-lg text-text3 hover:text-primary hover:bg-primary/10 transition-colors"
          title="新建对话"
        >
          <IconPlus size={15} />
        </button>

        <select
          value={selectedSessionValue}
          onChange={(e) => activeConversation && setConversationSessionId(activeConversation.id, e.target.value || null)}
          className="max-w-[9rem] min-w-0 text-xs bg-bg-hover border border-border rounded-lg px-2 py-1.5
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

        <button
          onClick={handleInspection}
          disabled={loading || !sessionId || !apiKey}
          className="p-1.5 rounded-lg text-text3 hover:text-primary hover:bg-primary/10
            transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
          title="智能巡检"
        >
          <IconRocket size={15} />
        </button>

        <div className="relative" ref={actionsMenuRef}>
          <button
            type="button"
            onClick={() => {
              setActionsOpen((v) => !v);
              setConversationMenuOpen(false);
            }}
            className="px-2 py-1.5 rounded-lg text-xs text-text3 hover:text-text hover:bg-bg-hover transition-colors"
            title="更多操作"
          >
            ···
          </button>

          {actionsOpen && (
            <div className="absolute right-0 top-full mt-1 w-40 rounded-xl border border-border bg-bg shadow-lg p-1 z-30 animate-ctx-menu-in">
              <button
                type="button"
                onClick={handleClearConversation}
                disabled={loading || messages.length === 0}
                className="w-full flex items-center gap-2 rounded-lg px-3 py-2 text-left text-xs text-text2 hover:bg-bg-hover disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <IconTrash size={13} />
                <span>清空当前对话</span>
              </button>
              <button
                type="button"
                onClick={handleDeleteConversation}
                disabled={loading || !activeConversation}
                className="w-full flex items-center gap-2 rounded-lg px-3 py-2 text-left text-xs text-red-400 hover:bg-red-500/10 disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <IconX size={13} />
                <span>删除当前会话</span>
              </button>
            </div>
          )}
        </div>
      </div>

      <div ref={scrollRef} className="flex-1 overflow-y-auto px-3 py-3 min-h-0">
        {messages.length === 0 ? (
          <EmptyState
            onSuggest={handleSend}
            disabled={loading || !apiKey}
            hasSession={!!sessionId}
            hasApiKey={!!apiKey}
            currentSessionName={sessionId ? sessions[sessionId]?.name ?? null : null}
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

      <div className="shrink-0 px-3 pb-3 pt-1">
        <div className="mb-2 flex items-center gap-2 rounded-lg border border-border/60 bg-bg-hover/30 px-3 py-2 text-[11px] text-text3">
          <IconServer size={13} className={sessionId ? 'text-primary' : 'text-text3'} />
          {sessionId ? (
            <span className="truncate">当前上下文：已绑定 {sessions[sessionId]?.name ?? 'SSH 会话'}，允许执行工具</span>
          ) : (
            <span className="truncate">当前上下文：未绑定 SSH，仅进行纯文本问答</span>
          )}
        </div>

        <div className="flex items-end gap-2 bg-bg-hover/60 border border-border rounded-xl px-3 py-2 focus-within:border-primary/60 transition-colors">
          <textarea
            ref={inputRef}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={apiKey ? '输入消息... (Shift+Enter 换行)' : '请先在设置中配置 API Key'}
            disabled={loading || !apiKey}
            rows={1}
            className="flex-1 bg-transparent text-sm text-text placeholder:text-text3 resize-none outline-none max-h-32 min-h-[1.5rem] leading-relaxed disabled:opacity-50"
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
              loading ? 'text-warning hover:bg-warning/10' : 'text-primary hover:bg-primary/10'
            }`}
            title={loading ? '停止本轮对话' : '发送 (Enter)'}
          >
            {loading ? <IconStop size={16} /> : <IconSend size={16} />}
          </button>
        </div>
      </div>
    </div>
  );
}

function ConversationMenu({
  conversations,
  activeConversationId,
  sessions,
  onSelect,
  onCreate,
  onDelete,
}: {
  conversations: AiConversation[];
  activeConversationId: string | null;
  sessions: Record<string, { name: string }>;
  onSelect: (id: string) => void;
  onCreate: () => void;
  onDelete: (id: string) => void;
}) {
  return (
    <div className="absolute top-full left-0 mt-1 w-[18rem] rounded-xl border border-border bg-bg shadow-lg p-1 z-30 animate-ctx-menu-in">
      <button
        type="button"
        onClick={onCreate}
        className="w-full flex items-center gap-2 rounded-lg px-3 py-2 text-left text-sm text-text2 hover:bg-bg-hover"
      >
        <IconPlus size={14} />
        <span>新建对话</span>
      </button>
      <div className="mt-1 max-h-80 overflow-y-auto space-y-1">
        {conversations.map((conversation) => (
          <div
            key={conversation.id}
            className={`group flex items-start gap-1 rounded-lg px-2 py-1.5 ${
              conversation.id === activeConversationId ? 'bg-primary/10' : 'hover:bg-bg-hover'
            }`}
          >
            <button type="button" onClick={() => onSelect(conversation.id)} className="min-w-0 flex-1 text-left">
              <div className="truncate text-sm text-text">{conversation.title}</div>
              <div className="mt-0.5 flex items-center gap-2 text-[11px] text-text3">
                <span>
                  {new Date(conversation.updatedAt).toLocaleTimeString('zh-CN', {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </span>
                {conversation.boundSessionId && (
                  <span className="truncate max-w-[9rem]">
                    {sessions[conversation.boundSessionId]?.name ?? '已绑定 SSH'}
                  </span>
                )}
              </div>
            </button>
            <button
              type="button"
              onClick={() => onDelete(conversation.id)}
              className="mt-0.5 p-1 rounded text-text3 opacity-0 group-hover:opacity-100 hover:text-red-400 hover:bg-red-500/10 transition-all"
              title="删除会话"
            >
              <IconX size={12} />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}

function EmptyState({
  onSuggest,
  disabled,
  hasSession,
  hasApiKey,
  currentSessionName,
}: {
  onSuggest: (text: string) => void;
  disabled: boolean;
  hasSession: boolean;
  hasApiKey: boolean;
  currentSessionName: string | null;
}) {
  return (
    <div className="flex flex-col items-center justify-center h-full gap-4 text-center px-3">
      <div className="text-4xl opacity-60">✨</div>
      <div className="space-y-2 max-w-[22rem]">
        <p className="text-sm text-text font-medium">AI 运维助手</p>
        <p className="text-xs text-text3 leading-relaxed">
          {hasApiKey
            ? hasSession
              ? `已绑定 ${currentSessionName ?? 'SSH 会话'}，可以巡检服务器、执行命令并给出分析建议。`
              : '当前未绑定 SSH，会以纯文本模式回答。绑定 SSH 后可执行命令和巡检。'
            : '请先在设置中配置 API Key，之后可以开始对话或执行巡检。'}
        </p>
      </div>
      <div className="w-full max-w-[24rem] rounded-xl border border-border/60 bg-bg-hover/20 px-3 py-3">
        <div className="flex items-center justify-between gap-2 mb-2">
          <p className="text-xs text-text2 font-medium">你可以直接这样开始：</p>
          <span className="text-[11px] text-text3">IDE 助手模式</span>
        </div>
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

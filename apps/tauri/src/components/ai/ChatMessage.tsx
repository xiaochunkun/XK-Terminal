import { useState } from 'react';
import ReactMarkdown from 'react-markdown';
import rehypeHighlight from 'rehype-highlight';
import remarkGfm from 'remark-gfm';
import 'highlight.js/styles/github-dark.css';
import { IconCopy, IconCheckCircle, IconChevronDown, IconChevronRight, IconTerminal, IconGear } from '../../lib/icons';
import type { UiChatMessage } from '../../stores/aiStore';
import { writeClipboardText } from '../../lib/clipboard';

interface ChatMessageProps {
  message: UiChatMessage;
}

export default function ChatMessage({ message }: ChatMessageProps) {
  if (message.role === 'tool') {
    return <ToolMessage message={message} />;
  }
  if (message.role === 'assistant') {
    return <AssistantMessage message={message} />;
  }
  if (message.role === 'user') {
    return <UserMessage message={message} />;
  }
  return null;
}

// ---------------------------------------------------------------------------
// User Message
// ---------------------------------------------------------------------------

function UserMessage({ message }: { message: UiChatMessage }) {
  return (
    <div className="flex justify-end mb-3">
      <div className="max-w-[85%] px-3.5 py-2 rounded-xl rounded-tr-sm bg-primary/20 text-text text-sm leading-relaxed">
        <p className="whitespace-pre-wrap break-words">{message.content}</p>
        <TimeStamp ts={message.timestamp} />
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Assistant Message (Markdown rendered)
// ---------------------------------------------------------------------------

function AssistantMessage({ message }: { message: UiChatMessage }) {
  if (message.isError) {
    return (
      <div className="flex justify-start mb-3">
        <div className="relative group max-w-[90%] px-3.5 py-2 rounded-xl rounded-tl-sm border border-red-500/30 bg-red-500/5 text-red-400 text-xs leading-relaxed">
          <p className="whitespace-pre-wrap break-all select-text">{message.content}</p>
          <CopyButton getText={() => message.content} />
          <TimeStamp ts={message.timestamp} />
        </div>
      </div>
    );
  }
  return (
    <div className="flex justify-start mb-3">
      <div className="max-w-[90%] px-3.5 py-2 rounded-xl rounded-tl-sm bg-bg-hover/60 text-text text-sm leading-relaxed ai-markdown">
        {message.content ? (
          <ReactMarkdown
            remarkPlugins={[remarkGfm]}
            rehypePlugins={[rehypeHighlight]}
            components={{
              pre: ({ children, ...props }) => (
                <div className="relative group my-2">
                  <pre
                    className="rounded-lg bg-[#0d1117] p-3 overflow-x-auto text-xs leading-5"
                    {...props}
                  >
                    {children}
                  </pre>
                  <CopyButton getText={() => {
                    const el = document.createElement('div');
                    const node = props.node;
                    if (node) {
                      const codeNode = node.children?.[0];
                      if (codeNode && 'children' in codeNode) {
                        return (codeNode.children as Array<{ value?: string }>)
                          .map((c) => c.value ?? '')
                          .join('');
                      }
                    }
                    el.remove();
                    return '';
                  }} />
                </div>
              ),
              code: ({ className, children, ...props }) => {
                const isInline = !className;
                if (isInline) {
                  return (
                    <code className="px-1 py-0.5 rounded bg-bg-hover text-primary text-[0.85em]" {...props}>
                      {children}
                    </code>
                  );
                }
                return (
                  <code className={className} {...props}>
                    {children}
                  </code>
                );
              },
              p: ({ children }) => <p className="mb-2 last:mb-0">{children}</p>,
              ul: ({ children }) => <ul className="list-disc pl-5 mb-2 space-y-0.5">{children}</ul>,
              ol: ({ children }) => <ol className="list-decimal pl-5 mb-2 space-y-0.5">{children}</ol>,
              h1: ({ children }) => <h1 className="text-base font-bold mb-2 mt-3">{children}</h1>,
              h2: ({ children }) => <h2 className="text-sm font-bold mb-1.5 mt-2.5">{children}</h2>,
              h3: ({ children }) => <h3 className="text-sm font-semibold mb-1 mt-2">{children}</h3>,
              blockquote: ({ children }) => (
                <blockquote className="border-l-2 border-primary/50 pl-3 my-2 text-text2 italic">{children}</blockquote>
              ),
              table: ({ children }) => (
                <div className="overflow-x-auto my-2 rounded-lg border border-border">
                  <table className="w-full text-xs border-collapse">{children}</table>
                </div>
              ),
              thead: ({ children }) => <thead className="bg-bg-hover">{children}</thead>,
              tbody: ({ children }) => <tbody className="divide-y divide-border/50">{children}</tbody>,
              tr: ({ children }) => <tr className="even:bg-bg-hover/30">{children}</tr>,
              th: ({ children }) => <th className="px-3 py-1.5 text-left font-semibold text-text border-b border-border">{children}</th>,
              td: ({ children }) => <td className="px-3 py-1.5 text-text2">{children}</td>,
            }}
          >
            {message.content}
          </ReactMarkdown>
        ) : (
          message.toolCalls && message.toolCalls.length > 0 && (
            <span className="text-text3 text-xs italic">
              [调用工具中...]
            </span>
          )
        )}
        <TimeStamp ts={message.timestamp} />
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Tool Message (command execution result)
// ---------------------------------------------------------------------------

function ToolMessage({ message }: { message: UiChatMessage }) {
  const [expanded, setExpanded] = useState(false);
  const hasOutput = message.content && message.content.length > 0;
  const isError = message.execResult && message.execResult.exit_code !== 0;
  const title = message.toolCommand
    ? `${message.toolCommand} · exit ${message.execResult?.exit_code ?? '?'}`
    : (message.execResult ? `exit ${message.execResult.exit_code}` : 'exec');

  return (
    <div className="mb-2 mx-1">
      <button
        onClick={() => setExpanded(!expanded)}
        className={`
          w-full flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs
          transition-colors border
          ${isError
            ? 'border-red-500/30 bg-red-500/5 hover:bg-red-500/10 text-red-400'
            : 'border-green-500/30 bg-green-500/5 hover:bg-green-500/10 text-green-400'
          }
        `}
      >
        <IconTerminal size={13} />
        <span className="font-mono truncate flex-1 text-left">
          {title}
        </span>
        {hasOutput && (
          expanded
            ? <IconChevronDown size={12} />
            : <IconChevronRight size={12} />
        )}
      </button>
      {expanded && hasOutput && (
        <div className="relative mt-1 ml-2 group">
          <pre className="rounded-lg bg-[#0d1117] p-3 overflow-x-auto text-xs text-gray-300 leading-5 max-h-64 overflow-y-auto">
            {message.content}
          </pre>
          <CopyButton getText={() => message.content} />
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function CopyButton({ getText }: { getText: () => string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await writeClipboardText(getText());
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch { /* noop */ }
  };

  return (
    <button
      onClick={handleCopy}
      className="absolute top-2 right-2 p-1 rounded bg-white/10 hover:bg-white/20
        text-gray-400 hover:text-gray-200 opacity-0 group-hover:opacity-100 transition-all"
      title="复制"
    >
      {copied ? <IconCheckCircle size={13} /> : <IconCopy size={13} />}
    </button>
  );
}

// ---------------------------------------------------------------------------
// Tool Call Group (assistant with tool calls + resulting tool messages)
// ---------------------------------------------------------------------------

export function ToolCallGroup({
  assistant,
  tools,
}: {
  assistant: UiChatMessage;
  tools: UiChatMessage[];
}) {
  const [expanded, setExpanded] = useState(false);
  const [expandedToolId, setExpandedToolId] = useState<string | null>(null);

  const expectedCount = assistant.toolCalls?.length ?? 0;
  const isPending = tools.length < expectedCount;
  const hasError = tools.some((t) => t.execResult && t.execResult.exit_code !== 0);

  return (
    <div className="mb-3">
      {/* 若助手同时带有文字内容，先渲染文字气泡 */}
      {assistant.content?.trim() && (
        <div className="flex justify-start mb-2">
          <div className="max-w-[90%] px-3.5 py-2 rounded-xl rounded-tl-sm bg-bg-hover/60 text-text text-sm leading-relaxed">
            <p className="whitespace-pre-wrap break-words">{assistant.content}</p>
          </div>
        </div>
      )}

      {/* 折叠卡片 */}
      <div className="mx-1">
        <button
          type="button"
          onClick={() => !isPending && tools.length > 0 && setExpanded(!expanded)}
          disabled={isPending || tools.length === 0}
          className={`w-full flex items-center gap-2 px-3 py-2 rounded-xl text-xs border transition-all ${
            isPending
              ? 'border-border/40 bg-bg-hover/20 text-text3 cursor-default'
              : hasError
                ? 'border-red-500/30 bg-red-500/5 hover:bg-red-500/10 text-text2'
                : 'border-border/50 bg-bg-hover/25 hover:bg-bg-hover/50 text-text2'
          }`}
        >
          <IconGear
            size={13}
            className={isPending ? 'animate-spin text-primary/70' : 'text-text3'}
          />
          <span className="flex-1 text-left font-medium">
            {isPending
              ? `执行中… (${tools.length} / ${expectedCount})`
              : `执行了 ${tools.length} 条命令`}
          </span>
          {!isPending && (
            hasError
              ? <span className="text-red-400/80 text-[10px]">含错误</span>
              : <span className="text-green-400/60 text-[10px]">全部成功</span>
          )}
          {!isPending && tools.length > 0 && (
            expanded ? <IconChevronDown size={12} /> : <IconChevronRight size={12} />
          )}
          <span className="text-[10px] text-text3 ml-1 shrink-0">
            {new Date(assistant.timestamp).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}
          </span>
        </button>

        {expanded && (
          <div className="mt-1.5 ml-3 space-y-1 border-l border-border/40 pl-3">
            {tools.map((tool) => {
              const isErr = tool.execResult && tool.execResult.exit_code !== 0;
              const hasOutput = Boolean(tool.content?.trim());
              const isToolExpanded = expandedToolId === tool.id;

              return (
                <div key={tool.id}>
                  <button
                    type="button"
                    onClick={() =>
                      hasOutput && setExpandedToolId(isToolExpanded ? null : tool.id)
                    }
                    className={`w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs border transition-colors ${
                      isErr
                        ? 'border-red-500/20 bg-red-500/5 hover:bg-red-500/10 text-red-400'
                        : 'border-border/30 bg-bg-hover/20 hover:bg-bg-hover/40 text-text2'
                    } ${hasOutput ? 'cursor-pointer' : 'cursor-default'}`}
                  >
                    <IconTerminal size={11} className="shrink-0" />
                    <code className="font-mono flex-1 text-left truncate text-[11px]">
                      {tool.toolCommand ?? 'unknown'}
                    </code>
                    {isErr
                      ? <span className="shrink-0 text-[10px] text-red-400 flex items-center gap-1">✗ {formatDuration(tool.execResult?.duration_ms)}</span>
                      : <span className="shrink-0 text-[10px] text-green-400/70 flex items-center gap-1">✓ {formatDuration(tool.execResult?.duration_ms)}</span>
                    }
                    {hasOutput && (
                      isToolExpanded
                        ? <IconChevronDown size={11} className="shrink-0 ml-1" />
                        : <IconChevronRight size={11} className="shrink-0 ml-1" />
                    )}
                  </button>
                  {isToolExpanded && hasOutput && (
                    <div className="relative mt-1 group">
                      <pre className="rounded-lg bg-[#0d1117] p-2.5 overflow-x-auto text-[11px] text-gray-300 leading-5 max-h-48 overflow-y-auto">
                        {tool.content}
                      </pre>
                      <CopyButton getText={() => tool.content} />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

      </div>
    </div>
  );
}

function formatDuration(ms?: number): string {
  if (ms === undefined) return '';
  if (ms < 1000) return `${ms}ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}

function TimeStamp({ ts }: { ts: number }) {
  const time = new Date(ts).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
  return <p className="text-[10px] text-text3 mt-1 text-right">{time}</p>;
}

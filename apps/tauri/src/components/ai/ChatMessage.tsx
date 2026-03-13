import { useState } from 'react';
import ReactMarkdown from 'react-markdown';
import rehypeHighlight from 'rehype-highlight';
import 'highlight.js/styles/github-dark.css';
import { IconCopy, IconCheckCircle, IconChevronDown, IconChevronRight, IconTerminal } from '../../lib/icons';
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
  return (
    <div className="flex justify-start mb-3">
      <div className="max-w-[90%] px-3.5 py-2 rounded-xl rounded-tl-sm bg-bg-hover/60 text-text text-sm leading-relaxed ai-markdown">
        {message.content ? (
          <ReactMarkdown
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
                <div className="overflow-x-auto my-2">
                  <table className="w-full text-xs border-collapse">{children}</table>
                </div>
              ),
              th: ({ children }) => <th className="border border-border px-2 py-1 bg-bg-hover text-left font-medium">{children}</th>,
              td: ({ children }) => <td className="border border-border px-2 py-1">{children}</td>,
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

function TimeStamp({ ts }: { ts: number }) {
  const time = new Date(ts).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
  return <p className="text-[10px] text-text3 mt-1 text-right">{time}</p>;
}

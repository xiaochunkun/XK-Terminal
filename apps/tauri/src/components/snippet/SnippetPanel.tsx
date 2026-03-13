import { useState, useMemo } from 'react';
import { SNIPPETS, SNIPPET_CATEGORIES, type Snippet } from '../../data/snippetData';
import { useSessionStore } from '../../stores/sessionStore';
import { useToastStore } from '../../stores/toastStore';
import { api } from '../../lib/tauri';
import { writeClipboardText } from '../../lib/clipboard';
import {
  IconSearch,
  IconPlay,
  IconChevronDown,
  IconChevronRight,
  Icon,
  type IconName,
} from '../../lib/icons';

const catIconMap: Record<string, IconName> = {
  '系统信息': 'monitor',
  '进程管理': 'gear',
  '网络诊断': 'globe',
  'Docker': 'container',
  'Nginx': 'wrench',
  '安全': 'shield',
  '文件操作': 'folder',
  '服务管理': 'repeat',
  '数据库': 'database',
  '性能调优': 'rocket',
  '快捷操作': 'zap',
};

export default function SnippetPanel() {
  const [query, setQuery] = useState('');
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const activeSessionId = useSessionStore((s) => s.activeSessionId);
  const sessions = useSessionStore((s) => s.sessions);
  const showToast = useToastStore((s) => s.show);

  const activeSession = activeSessionId ? sessions[activeSessionId] : null;
  const canExec = activeSession?.state === 'connected';

  // 过滤
  const filtered = useMemo(() => {
    if (!query.trim()) return SNIPPETS;
    const q = query.toLowerCase();
    return SNIPPETS.filter(
      (s) =>
        s.label.toLowerCase().includes(q) ||
        s.cmd.toLowerCase().includes(q) ||
        s.desc.toLowerCase().includes(q),
    );
  }, [query]);

  // 按分类分组
  const grouped = useMemo(() => {
    const map = new Map<string, Snippet[]>();
    for (const cat of SNIPPET_CATEGORIES) {
      const items = filtered.filter((s) => s.cat === cat);
      if (items.length > 0) map.set(cat, items);
    }
    return map;
  }, [filtered]);

  const toggleCat = (cat: string) => {
    setCollapsed((prev) => ({ ...prev, [cat]: !prev[cat] }));
  };

  const handleExec = (cmd: string) => {
    if (!activeSessionId || !canExec) {
      showToast({ type: 'error', message: '请先连接服务器' });
      return;
    }
    const bytes = Array.from(new TextEncoder().encode(cmd + '\n'));
    api.sessionWrite(activeSessionId, bytes).catch(console.error);
    showToast({ type: 'success', message: '命令已发送' });
  };

  const handleCopy = (cmd: string) => {
    writeClipboardText(cmd).then(() => {
      showToast({ type: 'success', message: '已复制到剪贴板' });
    }).catch(() => {});
  };

  return (
    <div className="flex flex-col h-full -mx-3 -mt-3">
      {/* 标题 + 搜索 */}
      <div className="px-3 pt-3 pb-2 space-y-2 border-b border-border">
        <h3 className="text-xs font-semibold text-text2 uppercase tracking-wider">
          命令片段
        </h3>
        <div className="flex items-center gap-1.5 px-2 py-1.5 bg-bg-hover/50 rounded-md border border-border">
          <IconSearch size={13} className="text-text3 shrink-0" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜索命令..."
            className="flex-1 bg-transparent text-xs text-text placeholder:text-text3 outline-none"
          />
        </div>
      </div>

      {/* 分类列表 */}
      <div className="flex-1 overflow-y-auto py-1">
        {grouped.size === 0 ? (
          <p className="text-xs text-text3 text-center py-6">无匹配结果</p>
        ) : (
          Array.from(grouped.entries()).map(([cat, items]) => {
            const isCollapsed = collapsed[cat];
            const iconName = catIconMap[cat] || 'terminal';
            return (
              <div key={cat}>
                {/* 分类标题 */}
                <button
                  onClick={() => toggleCat(cat)}
                  className="w-full flex items-center gap-2 px-3 py-1.5 text-xs font-medium
                    text-text2 hover:bg-bg-hover/40 transition-colors"
                >
                  {isCollapsed ? (
                    <IconChevronRight size={12} className="text-text3" />
                  ) : (
                    <IconChevronDown size={12} className="text-text3" />
                  )}
                  <Icon name={iconName} size={13} className="text-text3" />
                  <span className="flex-1 text-left">{cat}</span>
                  <span className="text-[10px] text-text3 tabular-nums">{items.length}</span>
                </button>

                {/* 命令项 */}
                {!isCollapsed &&
                  items.map((snippet, i) => (
                    <div
                      key={`${cat}-${i}`}
                      onClick={() => handleCopy(snippet.cmd)}
                      className="flex items-center gap-2 px-3 py-1.5 ml-4 cursor-pointer
                        hover:bg-bg-hover/40 transition-colors group"
                    >
                      <div className="flex-1 min-w-0">
                        <div className="text-xs text-text truncate">{snippet.label}</div>
                        <div className="text-[10px] text-text3 truncate">{snippet.desc}</div>
                      </div>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          handleExec(snippet.cmd);
                        }}
                        title={canExec ? '执行' : '请先连接服务器'}
                        className="shrink-0 p-1 rounded opacity-0 group-hover:opacity-100
                          hover:bg-primary/15 text-text3 hover:text-primary transition-all"
                      >
                        <IconPlay size={12} />
                      </button>
                    </div>
                  ))}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}

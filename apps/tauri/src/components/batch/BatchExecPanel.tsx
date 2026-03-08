import { useState, useMemo } from 'react';
import { useSessionStore } from '../../stores/sessionStore';
import { useToastStore } from '../../stores/toastStore';
import { api, type BatchExecResult } from '../../lib/tauri';
import { IconPlay, IconBatch } from '../../lib/icons';
import BatchResults from './BatchResults';

export default function BatchExecPanel() {
  const sessions = useSessionStore((s) => s.sessions);
  const showToast = useToastStore((s) => s.show);

  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [command, setCommand] = useState('');
  const [results, setResults] = useState<BatchExecResult[] | null>(null);
  const [running, setRunning] = useState(false);

  // 所有已连接的 SSH 会话
  const sshSessions = useMemo(
    () =>
      Object.values(sessions).filter(
        (s) => s.protocol === 'ssh' && s.state === 'connected',
      ),
    [sessions],
  );

  const toggleSelect = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectAll = () => {
    if (selected.size === sshSessions.length) {
      setSelected(new Set());
    } else {
      setSelected(new Set(sshSessions.map((s) => s.id)));
    }
  };

  const handleExec = async () => {
    if (selected.size === 0 || !command.trim()) {
      showToast({ type: 'error', message: '请选择服务器并输入命令' });
      return;
    }
    setRunning(true);
    setResults(null);
    try {
      const res = await api.batchExec(Array.from(selected), command.trim());
      setResults(res);
    } catch (err) {
      showToast({ type: 'error', message: `批量执行失败: ${err}` });
    } finally {
      setRunning(false);
    }
  };

  if (sshSessions.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center gap-3 py-12 -mx-3 -mt-3">
        <IconBatch size={32} className="text-text3" />
        <p className="text-xs text-text3">没有已连接的 SSH 会话</p>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full -mx-3 -mt-3">
      <div className="px-3 pt-3 pb-2 border-b border-border">
        <h3 className="text-xs font-semibold text-text2 uppercase tracking-wider">
          批量执行
        </h3>
      </div>

      <div className="flex-1 overflow-y-auto p-3 space-y-3">
        {/* 服务器列表 */}
        <div className="space-y-1">
          <div className="flex items-center justify-between">
            <span className="text-[10px] text-text3">选择服务器</span>
            <button
              onClick={selectAll}
              className="text-[10px] text-primary hover:underline"
            >
              {selected.size === sshSessions.length ? '取消全选' : '全选'}
            </button>
          </div>
          {sshSessions.map((s) => (
            <label
              key={s.id}
              className="flex items-center gap-2 px-2 py-1.5 rounded-md hover:bg-bg-hover/40
                cursor-pointer transition-colors"
            >
              <input
                type="checkbox"
                checked={selected.has(s.id)}
                onChange={() => toggleSelect(s.id)}
                className="accent-primary"
              />
              <span className="text-xs text-text">{s.name}</span>
              <span className="text-[10px] text-text3 ml-auto">{s.protocol.toUpperCase()}</span>
            </label>
          ))}
        </div>

        {/* 命令输入 */}
        <div>
          <span className="text-[10px] text-text3 block mb-1">命令</span>
          <textarea
            value={command}
            onChange={(e) => setCommand(e.target.value)}
            placeholder="输入要执行的命令..."
            rows={3}
            className="w-full px-2 py-1.5 text-xs text-text bg-bg-hover/50 border border-border
              rounded-md resize-none outline-none focus:border-primary/50 font-mono"
          />
        </div>

        {/* 执行按钮 */}
        <button
          onClick={handleExec}
          disabled={running || selected.size === 0 || !command.trim()}
          className="flex items-center justify-center gap-1.5 w-full px-3 py-2 rounded-md
            text-xs font-medium bg-primary/90 hover:bg-primary text-white
            transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
        >
          <IconPlay size={12} />
          {running ? '执行中...' : `执行 (${selected.size} 台)`}
        </button>

        {/* 结果 */}
        {results && <BatchResults results={results} sessions={sessions} />}
      </div>
    </div>
  );
}

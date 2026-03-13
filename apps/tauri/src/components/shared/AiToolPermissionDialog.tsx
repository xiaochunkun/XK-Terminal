import { useEffect } from 'react';
import { IconAlertCircle, IconShield } from '../../lib/icons';
import { useAiPermissionStore } from '../../stores/aiPermissionStore';

export default function AiToolPermissionDialog() {
  const request = useAiPermissionStore((s) => s.request);
  const approve = useAiPermissionStore((s) => s.approve);
  const reject = useAiPermissionStore((s) => s.reject);

  useEffect(() => {
    if (!request) return undefined;

    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') reject();
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) approve();
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [request, approve, reject]);

  if (!request) return null;

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/60"
      onClick={(e) => { if (e.target === e.currentTarget) reject(); }}
    >
      <div
        className="bg-bg-surface border border-border rounded-lg w-[560px] max-w-[calc(100vw-32px)] overflow-hidden"
        style={{ boxShadow: 'var(--shadow-modal)' }}
      >
        <div className="flex items-center gap-2 px-5 py-3.5 border-b border-border">
          <IconShield size={18} className="text-warning" />
          <h2 className="text-sm font-medium text-text">AI 工具执行审批</h2>
        </div>

        <div className="px-5 py-4 space-y-4 text-xs text-text2">
          <div className="flex items-start gap-2 rounded-lg border border-warning/20 bg-warning/5 px-3 py-2.5">
            <IconAlertCircle size={16} className="text-warning shrink-0 mt-0.5" />
            <div className="space-y-1">
              <p className="text-text leading-relaxed">
                AI 准备在会话 <span className="font-medium">{request.sessionName}</span> 上执行命令。
              </p>
              <p className="leading-relaxed">{request.reason}</p>
              {request.matchedPattern && (
                <p className="text-text3">
                  命中规则：<code className="font-mono text-warning">{request.matchedPattern}</code>
                </p>
              )}
            </div>
          </div>

          <div>
            <div className="text-text3 mb-1.5">待执行命令</div>
            <pre className="rounded-lg bg-[#0d1117] p-3 overflow-x-auto text-xs text-gray-200 leading-5 max-h-64 overflow-y-auto">
              {request.command}
            </pre>
          </div>

          <div className="text-text3 leading-relaxed">
            说明：审批名单使用正则表达式匹配命令字符串，例如 <code>curl(\s.*)?</code>。
          </div>
        </div>

        <div className="flex justify-end gap-2 px-5 py-3 border-t border-border">
          <button
            onClick={reject}
            className="px-4 py-1.5 rounded-md text-xs text-text2 hover:text-text
              bg-bg-hover/50 hover:bg-bg-hover transition-colors"
          >
            拒绝本次
          </button>
          <button
            onClick={approve}
            className="px-4 py-1.5 rounded-md text-xs font-medium text-bg-deep
              bg-primary hover:bg-primary/90 transition-colors"
          >
            允许本次
          </button>
        </div>
      </div>
    </div>
  );
}

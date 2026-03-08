import type { BatchExecResult } from '../../lib/tauri';
import type { SessionInfo } from '../../stores/sessionStore';
import { IconCheckCircle, IconAlertCircle } from '../../lib/icons';

interface BatchResultsProps {
  results: BatchExecResult[];
  sessions: Record<string, SessionInfo>;
}

export default function BatchResults({ results, sessions }: BatchResultsProps) {
  return (
    <div className="space-y-2">
      <div className="text-[10px] text-text3">
        执行结果 ({results.filter((r) => r.success).length}/{results.length} 成功)
      </div>
      {results.map((r) => {
        const session = sessions[r.id];
        const name = session?.name ?? r.id.slice(0, 8);
        return (
          <div
            key={r.id}
            className="rounded-lg border border-border bg-bg-surface/50 p-2.5 space-y-1.5"
          >
            {/* Header */}
            <div className="flex items-center gap-2">
              {r.success ? (
                <IconCheckCircle size={14} className="text-green-400 shrink-0" />
              ) : (
                <IconAlertCircle size={14} className="text-red-400 shrink-0" />
              )}
              <span className="text-xs font-medium text-text truncate">{name}</span>
              {r.exit_code !== 0 && (
                <span className="text-[10px] text-text3 ml-auto">
                  exit: {r.exit_code}
                </span>
              )}
            </div>

            {/* Output */}
            {(r.stdout || r.stderr || r.error) && (
              <pre className="text-[11px] text-text2 font-mono whitespace-pre-wrap break-all
                max-h-32 overflow-y-auto bg-bg-deep/50 rounded p-2 leading-relaxed">
                {r.error || r.stdout || r.stderr}
              </pre>
            )}
          </div>
        );
      })}
    </div>
  );
}

import { useEffect } from 'react';
import { useSessionStore } from '../../stores/sessionStore';
import { useMonitorStore } from '../../stores/monitorStore';
import { IconMonitor } from '../../lib/icons';
import MetricsChart from './MetricsChart';

function colorForPercent(v: number): string {
  if (v > 80) return 'text-red-400';
  if (v > 50) return 'text-yellow-400';
  return 'text-green-400';
}

export default function MonitorPanel() {
  const activeSessionId = useSessionStore((s) => s.activeSessionId);
  const sessions = useSessionStore((s) => s.sessions);
  const startPolling = useMonitorStore((s) => s.startPolling);
  const stopPolling = useMonitorStore((s) => s.stopPolling);
  const getHistory = useMonitorStore((s) => s.getHistory);
  // subscribe to metricsHistory changes so getHistory re-renders
  useMonitorStore((s) => s.metricsHistory);

  const activeSession = activeSessionId ? sessions[activeSessionId] : null;
  const isSsh = activeSession?.protocol === 'ssh' && activeSession?.state === 'connected';
  const history = activeSessionId ? getHistory(activeSessionId) : [];
  const latest = history.length > 0 ? history[history.length - 1] : null;

  useEffect(() => {
    if (isSsh && activeSessionId) {
      startPolling(activeSessionId);
      return () => stopPolling();
    }
  }, [activeSessionId, isSsh, startPolling, stopPolling]);

  if (!isSsh) {
    return (
      <div className="flex flex-col items-center justify-center gap-3 py-12 -mx-3 -mt-3">
        <IconMonitor size={32} className="text-text3" />
        <p className="text-xs text-text3">请先连接 SSH 会话</p>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full -mx-3 -mt-3">
      <div className="px-3 pt-3 pb-2 border-b border-border">
        <h3 className="text-xs font-semibold text-text2 uppercase tracking-wider">
          实时监控
        </h3>
      </div>

      <div className="flex-1 overflow-y-auto p-3 space-y-4">
        {/* 概览卡片 */}
        {latest && (
          <div className="grid grid-cols-2 gap-2">
            <MetricCard label="CPU" value={`${latest.cpu_percent.toFixed(1)}%`} color={colorForPercent(latest.cpu_percent)} />
            <MetricCard label="内存" value={`${latest.mem_percent.toFixed(1)}%`} sub={`${latest.mem_used_mb.toFixed(0)}/${latest.mem_total_mb.toFixed(0)} MB`} color={colorForPercent(latest.mem_percent)} />
            <MetricCard label="磁盘" value={`${latest.disk_percent.toFixed(1)}%`} color={colorForPercent(latest.disk_percent)} />
            <MetricCard label="负载" value={latest.load_avg} color="text-primary" />
          </div>
        )}

        {/* 折线图 */}
        {history.length > 1 && <MetricsChart data={history} />}

        {!latest && (
          <p className="text-xs text-text3 text-center py-6">正在采集数据...</p>
        )}
      </div>
    </div>
  );
}

function MetricCard({ label, value, sub, color }: {
  label: string;
  value: string;
  sub?: string;
  color: string;
}) {
  return (
    <div className="rounded-lg border border-border bg-bg-surface/50 p-2.5">
      <div className="text-[10px] text-text3 mb-0.5">{label}</div>
      <div className={`text-sm font-semibold ${color}`}>{value}</div>
      {sub && <div className="text-[10px] text-text3">{sub}</div>}
    </div>
  );
}

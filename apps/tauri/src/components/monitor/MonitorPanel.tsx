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
  useMonitorStore((s) => s.metricsHistory);

  const activeSession = activeSessionId ? sessions[activeSessionId] : null;
  const isSsh = activeSession?.protocol === 'ssh' && activeSession?.state === 'connected';
  const history = activeSessionId ? getHistory(activeSessionId) : [];
  const latest = history.length > 0 ? history[history.length - 1] : null;
  const refreshedAt = latest ? formatRelativeTime(latest.timestamp) : null;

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
        <div className="flex items-center justify-between gap-3">
          <h3 className="text-xs font-semibold text-text2 uppercase tracking-wider">
            实时监控
          </h3>
          {refreshedAt && (
            <span className="text-[10px] text-text3">最近刷新：{refreshedAt}</span>
          )}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-3 space-y-4">
        {latest && (
          <>
            <div className="grid grid-cols-2 gap-2">
              <MetricCard label="CPU" value={`${latest.cpu_percent.toFixed(1)}%`} color={colorForPercent(latest.cpu_percent)} />
              <MetricCard label="内存" value={`${latest.mem_percent.toFixed(1)}%`} sub={`${latest.mem_used_mb.toFixed(0)}/${latest.mem_total_mb.toFixed(0)} MB`} color={colorForPercent(latest.mem_percent)} />
              <MetricCard label="磁盘" value={`${latest.disk_percent.toFixed(1)}%`} color={colorForPercent(latest.disk_percent)} />
              <MetricCard label="负载" value={latest.load_avg} color="text-primary" />
              <MetricCard label="运行时间" value={latest.uptime || '未知'} color="text-text" />
              <MetricCard label="采样点" value={`${history.length}`} sub="最近 60 个点" color="text-text" />
            </div>

            <ProcessSection
              title="CPU 占用 Top 5"
              metricLabel="CPU"
              metricUnit="%"
              items={latest.top_cpu_processes.map((item) => ({
                pid: item.pid,
                name: item.name,
                primary: `${item.value.toFixed(1)}%`,
                secondary: `PID ${item.pid}`,
              }))}
            />

            <ProcessSection
              title="内存占用 Top 5"
              metricLabel="内存"
              metricUnit="MB"
              items={latest.top_mem_processes.map((item) => ({
                pid: item.pid,
                name: item.name,
                primary: `${item.memory_mb.toFixed(0)} MB`,
                secondary: `${item.value.toFixed(1)}% · PID ${item.pid}`,
              }))}
            />
          </>
        )}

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

function ProcessSection({
  title,
  metricLabel,
  metricUnit: _metricUnit,
  items,
}: {
  title: string;
  metricLabel: string;
  metricUnit: string;
  items: Array<{ pid: number; name: string; primary: string; secondary: string }>;
}) {
  return (
    <section className="rounded-lg border border-border bg-bg-surface/30 p-3 space-y-2">
      <div className="flex items-center justify-between">
        <h4 className="text-[11px] font-semibold text-text2 uppercase tracking-wide">{title}</h4>
        <span className="text-[10px] text-text3">按{metricLabel}排序</span>
      </div>
      {items.length > 0 ? (
        <div className="space-y-1.5">
          {items.map((item, index) => (
            <div key={`${title}-${item.pid}-${index}`} className="flex items-center justify-between gap-3 rounded-md bg-bg/40 px-2.5 py-2">
              <div className="min-w-0">
                <div className="text-xs text-text truncate">{index + 1}. {item.name}</div>
                <div className="text-[10px] text-text3 truncate">{item.secondary}</div>
              </div>
              <div className="text-xs font-mono text-primary shrink-0">{item.primary}</div>
            </div>
          ))}
        </div>
      ) : (
        <div className="text-[11px] text-text3">暂无可用进程数据</div>
      )}
    </section>
  );
}

function formatRelativeTime(timestamp: string): string {
  const diffMs = Math.max(0, Date.now() - new Date(timestamp).getTime());
  const seconds = Math.floor(diffMs / 1000);
  if (seconds < 1) return '刚刚';
  if (seconds < 60) return `${seconds} 秒前`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} 分钟前`;
  const hours = Math.floor(minutes / 60);
  return `${hours} 小时前`;
}

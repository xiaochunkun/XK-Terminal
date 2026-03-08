import type { SystemMetrics } from '../../lib/tauri';

interface MetricsChartProps {
  data: SystemMetrics[];
}

/** 简易 SVG 折线图（无外部依赖版本，后续可升级为 recharts） */
export default function MetricsChart({ data }: MetricsChartProps) {
  if (data.length < 2) return null;

  return (
    <div className="space-y-3">
      <MiniChart
        label="CPU 使用率"
        color="#89b4fa"
        values={data.map((d) => d.cpu_percent)}
        unit="%"
        max={100}
      />
      <MiniChart
        label="内存使用率"
        color="#cba6f7"
        values={data.map((d) => d.mem_percent)}
        unit="%"
        max={100}
      />
      <MiniChart
        label="磁盘使用率"
        color="#f9e2af"
        values={data.map((d) => d.disk_percent)}
        unit="%"
        max={100}
      />
      <NetChart data={data} />
    </div>
  );
}

function MiniChart({
  label,
  color,
  values,
  unit,
  max,
}: {
  label: string;
  color: string;
  values: number[];
  unit: string;
  max: number;
}) {
  const width = 240;
  const height = 60;
  const latest = values[values.length - 1];

  const points = values
    .map((v, i) => {
      const x = (i / (values.length - 1)) * width;
      const y = height - (v / max) * height;
      return `${x},${y}`;
    })
    .join(' ');

  return (
    <div className="rounded-lg border border-border bg-bg-surface/30 p-2">
      <div className="flex items-center justify-between mb-1">
        <span className="text-[10px] text-text3">{label}</span>
        <span className="text-[10px] font-mono" style={{ color }}>
          {latest.toFixed(1)}{unit}
        </span>
      </div>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full"
        style={{ height: 60 }}
        preserveAspectRatio="none"
      >
        {/* Grid lines */}
        <line x1="0" y1={height * 0.5} x2={width} y2={height * 0.5}
          stroke="rgba(255,255,255,0.05)" strokeWidth="1" />
        {/* Area fill */}
        <polygon
          points={`0,${height} ${points} ${width},${height}`}
          fill={color}
          fillOpacity="0.08"
        />
        {/* Line */}
        <polyline
          points={points}
          fill="none"
          stroke={color}
          strokeWidth="1.5"
          strokeLinejoin="round"
        />
      </svg>
    </div>
  );
}

function NetChart({ data }: { data: SystemMetrics[] }) {
  // 计算网络速率 (bytes/s)
  const rates: { rx: number; tx: number }[] = [];
  for (let i = 1; i < data.length; i++) {
    const dt = (new Date(data[i].timestamp).getTime() - new Date(data[i - 1].timestamp).getTime()) / 1000;
    if (dt <= 0) continue;
    rates.push({
      rx: (data[i].net_rx_bytes - data[i - 1].net_rx_bytes) / dt,
      tx: (data[i].net_tx_bytes - data[i - 1].net_tx_bytes) / dt,
    });
  }

  if (rates.length < 2) return null;

  const maxRate = Math.max(...rates.map((r) => Math.max(r.rx, r.tx)), 1);
  const latestRx = rates[rates.length - 1].rx;
  const latestTx = rates[rates.length - 1].tx;

  const width = 240;
  const height = 60;

  const rxPoints = rates.map((r, i) => {
    const x = (i / (rates.length - 1)) * width;
    const y = height - (r.rx / maxRate) * height;
    return `${x},${y}`;
  }).join(' ');

  const txPoints = rates.map((r, i) => {
    const x = (i / (rates.length - 1)) * width;
    const y = height - (r.tx / maxRate) * height;
    return `${x},${y}`;
  }).join(' ');

  return (
    <div className="rounded-lg border border-border bg-bg-surface/30 p-2">
      <div className="flex items-center justify-between mb-1">
        <span className="text-[10px] text-text3">网络流量</span>
        <span className="text-[10px] font-mono text-text3">
          <span style={{ color: '#89b4fa' }}>↓{formatBytes(latestRx)}/s</span>
          {' '}
          <span style={{ color: '#a6e3a1' }}>↑{formatBytes(latestTx)}/s</span>
        </span>
      </div>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full"
        style={{ height: 60 }}
        preserveAspectRatio="none"
      >
        <polyline points={rxPoints} fill="none" stroke="#89b4fa" strokeWidth="1.5" strokeLinejoin="round" />
        <polyline points={txPoints} fill="none" stroke="#a6e3a1" strokeWidth="1.5" strokeLinejoin="round" />
      </svg>
    </div>
  );
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes.toFixed(0)}B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)}KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)}MB`;
}

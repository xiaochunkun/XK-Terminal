import { describe, expect, it } from 'vitest';
import MetricsChart from './MetricsChart';
import { render, screen } from '@testing-library/react';

const basePoint = {
  cpu_percent: 12,
  mem_percent: 33,
  mem_used_mb: 1024,
  mem_total_mb: 4096,
  disk_percent: 41,
  load_avg: '0.12 0.10 0.08',
  uptime: 'up 3 days, 4 hours',
  top_cpu_processes: [],
  top_mem_processes: [],
};

describe('MetricsChart network rate', () => {
  it('会根据相邻采样点展示网络速率', () => {
    render(
      <MetricsChart
        data={[
          {
            ...basePoint,
            timestamp: '2026-04-15T00:00:00.000Z',
            net_rx_bytes: 1000,
            net_tx_bytes: 4000,
          },
          {
            ...basePoint,
            timestamp: '2026-04-15T00:00:05.000Z',
            net_rx_bytes: 6000,
            net_tx_bytes: 9000,
          },
          {
            ...basePoint,
            timestamp: '2026-04-15T00:00:10.000Z',
            net_rx_bytes: 11000,
            net_tx_bytes: 19000,
          },
        ]}
      />,
    );

    expect(screen.getByText('↓1000B/s')).toBeTruthy();
    expect(screen.getByText('↑2.0KB/s')).toBeTruthy();
  });
});

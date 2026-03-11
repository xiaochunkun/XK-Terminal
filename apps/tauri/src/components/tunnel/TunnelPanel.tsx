import { useEffect, useRef } from 'react';
import { useTunnelStore } from '../../stores/tunnelStore';
import TunnelList from './TunnelList';
import type { PortForwardRule } from '../../lib/tauri';

interface TunnelPanelProps {
  onEditRule: (rule: PortForwardRule) => void;
}

export default function TunnelPanel({ onEditRule }: TunnelPanelProps) {
  const loadRules = useTunnelStore((s) => s.loadRules);
  const refreshStatus = useTunnelStore((s) => s.refreshStatus);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    loadRules();
    refreshStatus();

    // 每 5 秒刷新运行状态
    intervalRef.current = setInterval(() => {
      refreshStatus();
    }, 5000);

    return () => {
      if (intervalRef.current) clearInterval(intervalRef.current);
    };
  }, [loadRules, refreshStatus]);

  return (
    <TunnelList onEdit={onEditRule} />
  );
}

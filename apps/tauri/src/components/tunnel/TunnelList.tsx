import { useState } from 'react';
import { useTunnelStore } from '../../stores/tunnelStore';
import { IconEdit, IconTrash } from '../../lib/icons';
import type { PortForwardRule, TunnelInfo } from '../../lib/tauri';
import ConfirmDialog from '../shared/ConfirmDialog';

interface TunnelListProps {
  onEdit: (rule: PortForwardRule) => void;
}

const directionLabel: Record<string, string> = {
  LocalForward: 'L',
  RemoteForward: 'R',
  Dynamic: 'D',
};

const directionColor: Record<string, string> = {
  LocalForward: 'bg-blue-500/20 text-blue-400',
  RemoteForward: 'bg-orange-500/20 text-orange-400',
  Dynamic: 'bg-purple-500/20 text-purple-400',
};

function stateColor(state: string | undefined): string {
  if (!state) return 'bg-text3/40';
  const s = state.toLowerCase();
  if (s === 'active') return 'bg-green-400';
  if (s.startsWith('error')) return 'bg-red-400';
  if (s === 'starting') return 'bg-yellow-400 animate-pulse';
  return 'bg-text3/40';
}

function portMapping(rule: PortForwardRule): string {
  if (rule.direction === 'Dynamic') {
    return `socks5://127.0.0.1:${rule.local_port}`;
  }
  return `${rule.local_port} → ${rule.remote_host}:${rule.remote_port}`;
}

export default function TunnelList({ onEdit }: TunnelListProps) {
  const rules = useTunnelStore((s) => s.rules);
  const runtimeState = useTunnelStore((s) => s.runtimeState);
  const startTunnel = useTunnelStore((s) => s.startTunnel);
  const stopTunnel = useTunnelStore((s) => s.stopTunnel);
  const deleteRule = useTunnelStore((s) => s.deleteRule);
  const [pendingDeleteRule, setPendingDeleteRule] = useState<PortForwardRule | null>(null);

  if (rules.length === 0) {
    return (
      <p className="text-text3 text-sm text-center py-8">
        暂无端口转发规则
      </p>
    );
  }

  // Find runtime info for a rule
  function findRuntime(ruleId: string): TunnelInfo | undefined {
    return Object.values(runtimeState).find((info) => info.rule.id === ruleId);
  }

  function isActive(ruleId: string): boolean {
    const rt = findRuntime(ruleId);
    if (!rt) return false;
    return rt.state.toLowerCase() === 'active';
  }

  async function handleToggle(rule: PortForwardRule) {
    const rt = findRuntime(rule.id);
    if (rt && rt.state.toLowerCase() === 'active') {
      await stopTunnel(rt.id);
    } else {
      await startTunnel(rule.id);
    }
  }

  async function handleDelete(rule: PortForwardRule) {
    setPendingDeleteRule(rule);
  }

  async function confirmDelete(rule: PortForwardRule) {
    await deleteRule(rule.id);
  }

  return (
    <>
      <div className="space-y-1">
        {rules.map((rule) => {
          const rt = findRuntime(rule.id);
          const active = isActive(rule.id);

          return (
            <div
              key={rule.id}
              className="group flex items-center gap-2 px-2 py-2 rounded-md
              hover:bg-bg-hover/60 transition-colors duration-fast"
            >
            {/* Status light */}
            <span
              className={`shrink-0 w-2 h-2 rounded-full ${stateColor(rt?.state)}`}
              title={rt?.state ?? 'stopped'}
            />

            {/* Direction badge */}
            <span
              className={`shrink-0 px-1.5 py-0.5 rounded text-[10px] font-bold leading-none
                ${directionColor[rule.direction] ?? 'bg-text3/20 text-text3'}`}
            >
              {directionLabel[rule.direction] ?? '?'}
            </span>

            {/* Info */}
            <div className="flex-1 min-w-0">
              <div className="text-sm text-text truncate">{rule.name}</div>
              <div className="text-xs text-text3 truncate font-mono">
                {portMapping(rule)}
              </div>
            </div>

            {/* Toggle switch */}
            <button
              onClick={() => handleToggle(rule)}
              className={`shrink-0 w-9 h-5 rounded-full transition-colors duration-200 relative
                ${active ? 'bg-green-500' : 'bg-text3/30'}`}
              title={active ? '停止' : '启动'}
              aria-pressed={active}
            >
              <span
                className={`absolute left-0.5 top-0.5 w-4 h-4 rounded-full bg-white shadow transition-transform duration-200
                  ${active ? 'translate-x-4' : 'translate-x-0'}`}
              />
            </button>

            {/* Action buttons (visible on hover) */}
            <div className="shrink-0 flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity">
              <button
                onClick={() => onEdit(rule)}
                className="p-1 rounded text-text3 hover:text-text2 hover:bg-bg-hover transition-colors"
                title="编辑"
              >
                <IconEdit size={13} />
              </button>
              <button
                onClick={() => handleDelete(rule)}
                className="p-1 rounded text-text3 hover:text-red-400 hover:bg-bg-hover transition-colors"
                title="删除"
              >
                <IconTrash size={13} />
              </button>
            </div>
            </div>
          );
        })}
      </div>
      {pendingDeleteRule && (
        <ConfirmDialog
          title="删除隧道规则"
          message={`确定删除隧道规则「${pendingDeleteRule.name}」？`}
          confirmLabel="删除"
          danger
          onConfirm={() => {
            const rule = pendingDeleteRule;
            setPendingDeleteRule(null);
            void confirmDelete(rule);
          }}
          onCancel={() => setPendingDeleteRule(null)}
        />
      )}
    </>
  );
}

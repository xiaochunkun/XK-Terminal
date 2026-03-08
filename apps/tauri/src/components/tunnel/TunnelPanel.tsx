import { useEffect, useRef, useState } from 'react';
import { useTunnelStore } from '../../stores/tunnelStore';
import { IconPlus, IconRefresh } from '../../lib/icons';
import TunnelList from './TunnelList';
import TunnelForm from './TunnelForm';
import type { PortForwardRule } from '../../lib/tauri';

export default function TunnelPanel() {
  const loadRules = useTunnelStore((s) => s.loadRules);
  const refreshStatus = useTunnelStore((s) => s.refreshStatus);
  const loading = useTunnelStore((s) => s.loading);

  const [showForm, setShowForm] = useState(false);
  const [editingRule, setEditingRule] = useState<PortForwardRule | null>(null);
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

  function handleNew() {
    setEditingRule(null);
    setShowForm(true);
  }

  function handleEdit(rule: PortForwardRule) {
    setEditingRule(rule);
    setShowForm(true);
  }

  function handleFormClose() {
    setShowForm(false);
    setEditingRule(null);
  }

  return (
    <div className="flex flex-col h-full -m-3">
      {/* Toolbar */}
      <div className="flex items-center gap-1 px-3 py-2 border-b border-border">
        <button
          onClick={handleNew}
          className="flex-1 flex items-center justify-center gap-1.5 px-2 py-1.5 rounded-md text-xs
            bg-primary/10 hover:bg-primary/20 text-primary transition-colors"
        >
          <IconPlus size={13} />
          新建规则
        </button>
        <button
          onClick={() => refreshStatus()}
          className="p-1.5 rounded-md text-text3 hover:text-text2 hover:bg-bg-hover transition-colors"
          title="刷新状态"
          disabled={loading}
        >
          <IconRefresh size={14} className={loading ? 'animate-spin' : ''} />
        </button>
      </div>

      {/* List */}
      <div className="flex-1 overflow-y-auto px-3 py-2">
        <TunnelList onEdit={handleEdit} />
      </div>

      {/* Form modal */}
      {showForm && (
        <TunnelForm
          initial={editingRule}
          onSave={handleFormClose}
          onCancel={handleFormClose}
        />
      )}
    </div>
  );
}

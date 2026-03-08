import { useState } from 'react';
import { useSessionStore } from '../../stores/sessionStore';
import { useSnapshotStore } from '../../stores/snapshotStore';
import { useToastStore } from '../../stores/toastStore';
import { IconCamera, IconTrash, IconLoader } from '../../lib/icons';
import SnapshotDiff from './SnapshotDiff';

export default function SnapshotPanel() {
  const activeSessionId = useSessionStore((s) => s.activeSessionId);
  const sessions = useSessionStore((s) => s.sessions);
  const { snapshots, capturing, captureSnapshot, deleteSnapshot } = useSnapshotStore();
  const showToast = useToastStore((s) => s.show);

  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [diffOpen, setDiffOpen] = useState(false);

  const activeSession = activeSessionId ? sessions[activeSessionId] : null;
  const isSsh = activeSession?.protocol === 'ssh' && activeSession?.state === 'connected';

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleCapture = async () => {
    if (!activeSessionId || !isSsh) {
      showToast({ type: 'error', message: '请先连接 SSH 会话' });
      return;
    }
    await captureSnapshot(activeSessionId);
    showToast({ type: 'success', message: '快照采集完成' });
  };

  const selectedSnapshots = snapshots.filter((s) => selectedIds.has(s.id));

  return (
    <div className="flex flex-col h-full -mx-3 -mt-3">
      {/* Header */}
      <div className="flex items-center justify-between px-3 pt-3 pb-2 border-b border-border">
        <h3 className="text-xs font-semibold text-text2 uppercase tracking-wider">
          快照对比
        </h3>
        <button
          onClick={handleCapture}
          disabled={capturing || !isSsh}
          className="flex items-center gap-1 px-2 py-1 rounded text-[10px] font-medium
            bg-primary/90 hover:bg-primary text-white transition-colors
            disabled:opacity-40 disabled:cursor-not-allowed"
        >
          {capturing ? (
            <IconLoader size={11} className="animate-spin" />
          ) : (
            <IconCamera size={11} />
          )}
          拍摄快照
        </button>
      </div>

      {/* Content */}
      <div className="flex-1 overflow-y-auto p-3 space-y-2">
        {snapshots.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-3 py-12">
            <IconCamera size={32} className="text-text3" />
            <p className="text-xs text-text3">
              {isSsh ? '点击「拍摄快照」采集服务器状态' : '请先连接 SSH 会话'}
            </p>
          </div>
        ) : (
          <>
            {snapshots.map((snap) => (
              <div
                key={snap.id}
                className="flex items-center gap-2 rounded-lg border border-border bg-bg-surface/50 p-2.5"
              >
                <input
                  type="checkbox"
                  checked={selectedIds.has(snap.id)}
                  onChange={() => toggleSelect(snap.id)}
                  className="accent-primary shrink-0"
                />
                <div className="flex-1 min-w-0">
                  <div className="text-xs text-text font-medium truncate">{snap.host}</div>
                  <div className="text-[10px] text-text3">
                    {new Date(snap.time).toLocaleString()} · {snap.sections.length} 项
                  </div>
                </div>
                <button
                  onClick={() => {
                    deleteSnapshot(snap.id);
                    setSelectedIds((prev) => {
                      const next = new Set(prev);
                      next.delete(snap.id);
                      return next;
                    });
                  }}
                  className="shrink-0 p-1 rounded hover:bg-bg-hover text-text3 hover:text-red-400
                    transition-colors"
                >
                  <IconTrash size={13} />
                </button>
              </div>
            ))}

            {/* 对比按钮 */}
            {selectedIds.size >= 2 && (
              <button
                onClick={() => setDiffOpen(true)}
                className="w-full px-3 py-2 rounded-md text-xs font-medium
                  bg-primary/90 hover:bg-primary text-white transition-colors"
              >
                对比选中 ({selectedIds.size} 个)
              </button>
            )}
          </>
        )}
      </div>

      {/* Diff dialog */}
      {diffOpen && selectedSnapshots.length >= 2 && (
        <SnapshotDiff
          snapA={selectedSnapshots[0]}
          snapB={selectedSnapshots[1]}
          onClose={() => setDiffOpen(false)}
        />
      )}
    </div>
  );
}

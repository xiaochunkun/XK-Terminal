import { useState, useMemo } from 'react';
import { api } from '../../lib/tauri';
import { useSessionStore } from '../../stores/sessionStore';
import { useToastStore } from '../../stores/toastStore';
import { IconX, IconTransfer, IconLoader } from '../../lib/icons';

interface TransferDialogProps {
  srcSessionId: string;
  srcPath: string;
  srcFileName: string;
  onClose: () => void;
}

export default function TransferDialog({
  srcSessionId,
  srcPath,
  srcFileName,
  onClose,
}: TransferDialogProps) {
  const sessions = useSessionStore((s) => s.sessions);
  const showToast = useToastStore((s) => s.show);

  const [dstSessionId, setDstSessionId] = useState('');
  const [dstDir, setDstDir] = useState('/');
  const [transferring, setTransferring] = useState(false);

  // 列出所有有文件管理能力的活跃会话（排除源会话）
  const availableTargets = useMemo(() => {
    return Object.values(sessions).filter(
      (s) =>
        s.id !== srcSessionId &&
        s.state === 'connected' &&
        (s.protocol === 'ssh' || s.protocol === 'ftp'),
    );
  }, [sessions, srcSessionId]);

  async function handleTransfer() {
    if (!dstSessionId || !dstDir.trim()) return;
    setTransferring(true);
    try {
      // 确保两端的文件管理器已初始化（SSH 需要 initSftp，FTP 自动跳过）
      await api.initSftp(srcSessionId);
      await api.initSftp(dstSessionId);
      await api.fileTransfer(srcSessionId, dstSessionId, srcPath, dstDir.trim());
      showToast({ type: 'success', message: `已传输 ${srcFileName} 到目标服务器` });
      onClose();
    } catch (err) {
      showToast({
        type: 'error',
        message: `传输失败: ${err instanceof Error ? err.message : String(err)}`,
      });
    } finally {
      setTransferring(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="bg-bg-surface border border-border rounded-lg w-[400px]"
        style={{ boxShadow: 'var(--shadow-modal)' }}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-border">
          <h2 className="text-sm font-medium text-text flex items-center gap-2">
            <IconTransfer size={16} className="text-primary" />
            传输到其他服务器
          </h2>
          <button
            onClick={onClose}
            className="p-1 rounded-md hover:bg-bg-hover text-text3 hover:text-text transition-colors"
          >
            <IconX size={16} />
          </button>
        </div>

        {/* Body */}
        <div className="px-5 py-4 space-y-4">
          {/* Source */}
          <div>
            <label className="block text-xs text-text3 mb-1">源文件</label>
            <div className="px-3 py-2 rounded-md bg-bg-hover/50 text-xs text-text2 font-mono truncate">
              {srcPath}
            </div>
          </div>

          {/* Target Session */}
          <div>
            <label className="block text-xs text-text3 mb-1">目标会话</label>
            {availableTargets.length === 0 ? (
              <p className="text-xs text-text3 py-2">
                没有可用的目标会话。请先连接另一个 SSH 或 FTP 服务器。
              </p>
            ) : (
              <select
                value={dstSessionId}
                onChange={(e) => setDstSessionId(e.target.value)}
                className="form-input text-xs"
              >
                <option value="">选择目标会话...</option>
                {availableTargets.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.protocol.toUpperCase()})
                  </option>
                ))}
              </select>
            )}
          </div>

          {/* Target Directory */}
          <div>
            <label className="block text-xs text-text3 mb-1">目标目录</label>
            <input
              type="text"
              value={dstDir}
              onChange={(e) => setDstDir(e.target.value)}
              placeholder="/"
              className="form-input text-xs font-mono"
            />
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2 px-5 py-3 border-t border-border">
          <button
            onClick={onClose}
            className="px-4 py-1.5 rounded-md text-xs text-text2 hover:text-text
              bg-bg-hover/50 hover:bg-bg-hover transition-colors"
          >
            取消
          </button>
          <button
            onClick={handleTransfer}
            disabled={!dstSessionId || !dstDir.trim() || transferring}
            className="px-4 py-1.5 rounded-md text-xs text-bg-deep font-medium
              bg-primary hover:bg-primary/90
              disabled:opacity-40 disabled:cursor-not-allowed transition-colors
              flex items-center gap-1.5"
          >
            {transferring ? (
              <IconLoader size={12} className="animate-spin" />
            ) : (
              <IconTransfer size={12} />
            )}
            {transferring ? '传输中...' : '传输'}
          </button>
        </div>
      </div>
    </div>
  );
}

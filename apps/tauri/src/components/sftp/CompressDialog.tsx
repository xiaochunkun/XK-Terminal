import { useState, useCallback } from 'react';
import { api, type ExecResult } from '../../lib/tauri';
import { useToastStore } from '../../stores/toastStore';
import { IconX, IconFileArchive } from '../../lib/icons';

type CompressFormat = 'tar.gz' | 'zip';

interface CompressDialogProps {
  sessionId: string;
  paths: string[];
  currentDir: string;
  onClose: () => void;
  onDone: () => void;
}

export default function CompressDialog({
  sessionId,
  paths,
  currentDir,
  onClose,
  onDone,
}: CompressDialogProps) {
  const showToast = useToastStore((s) => s.show);
  const [format, setFormat] = useState<CompressFormat>('tar.gz');
  const [archiveName, setArchiveName] = useState(() => {
    if (paths.length === 1) {
      const name = paths[0].split('/').pop() ?? 'archive';
      return name;
    }
    return 'archive';
  });
  const [running, setRunning] = useState(false);

  const fullName = `${archiveName}.${format}`;

  const handleCompress = useCallback(async () => {
    if (!archiveName.trim()) return;
    setRunning(true);
    try {
      const fileArgs = paths
        .map((p) => {
          const name = p.split('/').pop() ?? '';
          return `'${name}'`;
        })
        .join(' ');

      const outputPath = currentDir === '/'
        ? `/${fullName}`
        : `${currentDir}/${fullName}`;

      let cmd: string;
      if (format === 'tar.gz') {
        cmd = `cd '${currentDir}' && tar czf '${outputPath}' ${fileArgs}`;
      } else {
        cmd = `cd '${currentDir}' && zip -r '${outputPath}' ${fileArgs}`;
      }

      const result: ExecResult = await api.sessionExec(sessionId, cmd);
      if (result.stderr && result.exit_code !== 0) {
        showToast({ type: 'error', message: `压缩失败: ${result.stderr}` });
      } else {
        showToast({ type: 'success', message: `已压缩为 ${fullName}` });
        onDone();
      }
    } catch (err) {
      showToast({ type: 'error', message: `压缩失败: ${err}` });
    } finally {
      setRunning(false);
    }
  }, [sessionId, paths, currentDir, format, archiveName, fullName, showToast, onDone]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50"
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div
        className="bg-bg-surface border border-border rounded-lg w-[380px]"
        style={{ boxShadow: 'var(--shadow-modal)' }}
      >
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-border">
          <div className="flex items-center gap-2">
            <IconFileArchive size={16} className="text-primary" />
            <h2 className="text-sm font-medium text-text">压缩文件</h2>
          </div>
          <button
            onClick={onClose}
            className="p-1 rounded-md hover:bg-bg-hover text-text3 hover:text-text transition-colors"
          >
            <IconX size={16} />
          </button>
        </div>

        <div className="px-5 py-4 space-y-3">
          <div className="text-xs text-text3">
            选中 {paths.length} 个项目
          </div>

          <div>
            <label className="block text-xs text-text3 mb-1">压缩格式</label>
            <div className="flex gap-2">
              <button
                onClick={() => setFormat('tar.gz')}
                className={`flex-1 px-3 py-1.5 rounded-md text-xs transition-colors ${
                  format === 'tar.gz'
                    ? 'bg-primary/15 text-primary'
                    : 'text-text3 hover:text-text2 hover:bg-bg-hover'
                }`}
              >
                tar.gz
              </button>
              <button
                onClick={() => setFormat('zip')}
                className={`flex-1 px-3 py-1.5 rounded-md text-xs transition-colors ${
                  format === 'zip'
                    ? 'bg-primary/15 text-primary'
                    : 'text-text3 hover:text-text2 hover:bg-bg-hover'
                }`}
              >
                zip
              </button>
            </div>
          </div>

          <div>
            <label className="block text-xs text-text3 mb-1">
              文件名 <span className="text-text3/50">.{format}</span>
            </label>
            <input
              type="text"
              value={archiveName}
              onChange={(e) => setArchiveName(e.target.value)}
              placeholder="archive"
              className="form-input"
            />
          </div>
        </div>

        <div className="flex justify-end gap-2 px-5 py-3 border-t border-border">
          <button
            onClick={onClose}
            className="px-4 py-1.5 rounded-md text-xs text-text2 hover:text-text bg-bg-hover/50 hover:bg-bg-hover transition-colors"
          >
            取消
          </button>
          <button
            onClick={handleCompress}
            disabled={!archiveName.trim() || running}
            className="px-4 py-1.5 rounded-md text-xs text-bg-deep font-medium bg-primary hover:bg-primary/90 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
          >
            {running ? '压缩中...' : '压缩'}
          </button>
        </div>
      </div>
    </div>
  );
}

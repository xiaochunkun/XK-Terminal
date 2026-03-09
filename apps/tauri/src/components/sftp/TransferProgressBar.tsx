import { useState, useEffect } from 'react';
import { onTransferProgress, type TransferProgressPayload } from '../../lib/tauri';
import { IconX } from '../../lib/icons';

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
}

interface TransferProgressBarProps {
  sessionId: string;
}

export default function TransferProgressBar({ sessionId }: TransferProgressBarProps) {
  const [progress, setProgress] = useState<TransferProgressPayload | null>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const unlisten = onTransferProgress((payload) => {
      if (payload.session_id !== sessionId) return;
      setProgress(payload);
      setVisible(true);
      // 传输完成后 2 秒自动隐藏
      if (payload.files_done >= payload.files_total) {
        setTimeout(() => setVisible(false), 2000);
      }
    });
    return () => { unlisten.then((fn) => fn()); };
  }, [sessionId]);

  if (!visible || !progress) return null;

  const percent = progress.bytes_total > 0
    ? Math.round((progress.bytes_done / progress.bytes_total) * 100)
    : 0;
  const done = progress.files_done >= progress.files_total;

  return (
    <div className="border-t border-border bg-bg-surface px-3 py-2">
      <div className="flex items-center justify-between text-xs mb-1">
        <span className="text-text2 truncate">
          {done
            ? `传输完成 (${progress.files_total} 个文件)`
            : `${progress.file_name} (${progress.files_done}/${progress.files_total})`
          }
        </span>
        <div className="flex items-center gap-2 shrink-0">
          <span className="text-text3 tabular-nums">
            {formatBytes(progress.bytes_done)} / {formatBytes(progress.bytes_total)}
          </span>
          <button
            onClick={() => setVisible(false)}
            className="p-0.5 rounded hover:bg-bg-hover text-text3 hover:text-text"
          >
            <IconX size={12} />
          </button>
        </div>
      </div>
      <div className="h-1.5 bg-bg-hover rounded-full overflow-hidden">
        <div
          className={`h-full rounded-full transition-all duration-300 ${
            done ? 'bg-success' : 'bg-primary'
          }`}
          style={{ width: `${percent}%` }}
        />
      </div>
    </div>
  );
}

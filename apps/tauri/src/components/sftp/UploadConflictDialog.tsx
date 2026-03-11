import { useState } from 'react';
import { IconX, IconUpload } from '../../lib/icons';

export type ConflictAction = 'overwrite' | 'rename' | 'skip';

export interface ConflictRequest {
  fileName: string;
  /** 当前目录中已有文件名列表，用于自动生成不冲突的文件名 */
  existingNames: Set<string>;
  resolve: (action: ConflictAction, newName?: string) => void;
}

interface UploadConflictDialogProps {
  conflict: ConflictRequest;
  remaining: number;
  onApplyAll: (action: ConflictAction) => void;
}

/** 自动生成不冲突的文件名：file.txt → file_1.txt → file_2.txt ... */
function generateRename(original: string, existing: Set<string>): string {
  const dotIdx = original.lastIndexOf('.');
  const base = dotIdx > 0 ? original.slice(0, dotIdx) : original;
  const ext = dotIdx > 0 ? original.slice(dotIdx) : '';
  let i = 1;
  let candidate: string;
  do {
    candidate = `${base}_${i}${ext}`;
    i++;
  } while (existing.has(candidate));
  return candidate;
}

export default function UploadConflictDialog({
  conflict,
  remaining,
  onApplyAll,
}: UploadConflictDialogProps) {
  const [applyAll, setApplyAll] = useState(false);

  const handle = (action: ConflictAction) => {
    if (applyAll) {
      onApplyAll(action);
    }
    if (action === 'rename') {
      const newName = generateRename(conflict.fileName, conflict.existingNames);
      conflict.resolve(action, newName);
    } else {
      conflict.resolve(action);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50"
      onClick={(e) => { if (e.target === e.currentTarget) handle('skip'); }}
    >
      <div
        className="bg-bg-surface border border-border rounded-lg w-[380px]"
        style={{ boxShadow: 'var(--shadow-modal)' }}
      >
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-border">
          <div className="flex items-center gap-2">
            <IconUpload size={16} className="text-warning" />
            <h2 className="text-sm font-medium text-text">文件已存在</h2>
          </div>
          <button
            onClick={() => handle('skip')}
            className="p-1 rounded-md hover:bg-bg-hover text-text3 hover:text-text transition-colors"
          >
            <IconX size={16} />
          </button>
        </div>

        <div className="px-5 py-4 space-y-3">
          <p className="text-xs text-text2">
            远程目录中已存在文件 <span className="font-mono text-warning">"{conflict.fileName}"</span>，如何处理？
          </p>

          {remaining > 0 && (
            <label className="flex items-center gap-2 text-xs text-text3 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={applyAll}
                onChange={(e) => setApplyAll(e.target.checked)}
                className="accent-primary"
              />
              对剩余 {remaining} 个冲突应用相同操作
            </label>
          )}
        </div>

        <div className="flex justify-end gap-2 px-5 py-3 border-t border-border">
          <button
            onClick={() => handle('skip')}
            className="px-4 py-1.5 rounded-md text-xs text-text2 hover:text-text bg-bg-hover/50 hover:bg-bg-hover transition-colors"
          >
            跳过
          </button>
          <button
            onClick={() => handle('rename')}
            className="px-4 py-1.5 rounded-md text-xs text-text2 hover:text-text bg-bg-hover/50 hover:bg-bg-hover transition-colors"
          >
            重命名
          </button>
          <button
            onClick={() => handle('overwrite')}
            className="px-4 py-1.5 rounded-md text-xs text-bg-deep font-medium bg-primary hover:bg-primary/90 transition-colors"
          >
            覆盖
          </button>
        </div>
      </div>
    </div>
  );
}

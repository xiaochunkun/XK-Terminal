import { useState, useCallback } from 'react';
import { api } from '../../lib/tauri';
import { useToastStore } from '../../stores/toastStore';
import { IconX } from '../../lib/icons';

interface ChmodDialogProps {
  sessionId: string;
  path: string;
  currentMode: string | null;
  onClose: () => void;
  onDone: () => void;
}

const PERMS = ['r', 'w', 'x'] as const;
const ROLES = ['Owner', 'Group', 'Other'] as const;

export default function ChmodDialog({
  sessionId,
  path,
  currentMode,
  onClose,
  onDone,
}: ChmodDialogProps) {
  const showToast = useToastStore((s) => s.show);
  const [running, setRunning] = useState(false);

  // 后端 permissions 带文件类型位（目录 "40755"、普通文件 "100644"），
  // 只取低 9 位权限并归一化为 3 位八进制
  const normalizeMode = (mode: string | null): string => {
    const parsed = parseInt(mode ?? '', 8);
    if (isNaN(parsed)) return '644';
    return (parsed & 0o777).toString(8).padStart(3, '0');
  };

  // Parse octal mode string (e.g. "755") into 3x3 boolean matrix
  const parseMode = (mode: string | null): boolean[][] => {
    const octal = parseInt(mode ?? '644', 8);
    return ROLES.map((_, i) => {
      const digit = (octal >> ((2 - i) * 3)) & 7;
      return [!!(digit & 4), !!(digit & 2), !!(digit & 1)];
    });
  };

  const initialMode = normalizeMode(currentMode);
  const [matrix, setMatrix] = useState<boolean[][]>(() => parseMode(initialMode));
  const [octalInput, setOctalInput] = useState(initialMode);

  const matrixToOctal = (m: boolean[][]): string => {
    return m
      .map((row) => (row[0] ? 4 : 0) + (row[1] ? 2 : 0) + (row[2] ? 1 : 0))
      .join('');
  };

  const toggleBit = (role: number, perm: number) => {
    const next = matrix.map((row) => [...row]);
    next[role][perm] = !next[role][perm];
    setMatrix(next);
    setOctalInput(matrixToOctal(next));
  };

  const handleOctalChange = (val: string) => {
    setOctalInput(val);
    if (/^[0-7]{3}$/.test(val)) {
      setMatrix(parseMode(val));
    }
  };

  const handleApply = useCallback(async () => {
    const mode = parseInt(octalInput, 8);
    if (isNaN(mode) || mode < 0 || mode > 0o777) {
      showToast({ type: 'error', message: '无效的权限值' });
      return;
    }
    setRunning(true);
    try {
      await api.fileChmod(sessionId, path, mode);
      showToast({ type: 'success', message: `权限已修改为 ${octalInput}` });
      onDone();
    } catch (err) {
      showToast({ type: 'error', message: `修改权限失败: ${err}` });
    } finally {
      setRunning(false);
    }
  }, [sessionId, path, octalInput, showToast, onDone]);

  const fileName = path.split('/').pop() ?? path;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50"
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div
        className="bg-bg-surface border border-border rounded-lg w-[340px]"
        style={{ boxShadow: 'var(--shadow-modal)' }}
      >
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-border">
          <h2 className="text-sm font-medium text-text">修改权限</h2>
          <button onClick={onClose} className="p-1 rounded-md hover:bg-bg-hover text-text3 hover:text-text">
            <IconX size={16} />
          </button>
        </div>

        <div className="px-5 py-4 space-y-3">
          <div className="text-xs text-text3 truncate">{fileName}</div>

          {/* rwx matrix */}
          <table className="w-full text-xs">
            <thead>
              <tr className="text-text3">
                <th className="text-left font-normal py-1"></th>
                {PERMS.map((p) => (
                  <th key={p} className="text-center font-normal py-1 w-12">{p}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {ROLES.map((role, ri) => (
                <tr key={role}>
                  <td className="text-text2 py-1">{role}</td>
                  {PERMS.map((_, pi) => (
                    <td key={pi} className="text-center py-1">
                      <input
                        type="checkbox"
                        checked={matrix[ri][pi]}
                        onChange={() => toggleBit(ri, pi)}
                      />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>

          {/* Octal input */}
          <div>
            <label className="block text-xs text-text3 mb-1">八进制</label>
            <input
              type="text"
              value={octalInput}
              onChange={(e) => handleOctalChange(e.target.value)}
              maxLength={3}
              className="form-input w-20 font-mono text-center"
            />
          </div>
        </div>

        <div className="flex justify-end gap-2 px-5 py-3 border-t border-border">
          <button onClick={onClose} className="px-4 py-1.5 rounded-md text-xs text-text2 hover:text-text bg-bg-hover/50 hover:bg-bg-hover transition-colors">
            取消
          </button>
          <button
            onClick={handleApply}
            disabled={running || !/^[0-7]{3}$/.test(octalInput)}
            className="px-4 py-1.5 rounded-md text-xs text-bg-deep font-medium bg-primary hover:bg-primary/90 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
          >
            {running ? '修改中...' : '应用'}
          </button>
        </div>
      </div>
    </div>
  );
}

import { useEffect, useState } from 'react';
import { IconEdit, IconX } from '../../lib/icons';

interface TextInputDialogProps {
  title: string;
  label: string;
  placeholder?: string;
  initialValue?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  onConfirm: (value: string) => void;
  onCancel: () => void;
}

export default function TextInputDialog({
  title,
  label,
  placeholder,
  initialValue = '',
  confirmLabel = '确定',
  cancelLabel = '取消',
  onConfirm,
  onCancel,
}: TextInputDialogProps) {
  const [value, setValue] = useState(initialValue);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCancel();
      if (e.key === 'Enter' && value.trim()) {
        onConfirm(value.trim());
      }
    };

    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [onCancel, onConfirm, value]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50"
      onClick={(e) => { if (e.target === e.currentTarget) onCancel(); }}
    >
      <div
        className="bg-bg-surface border border-border rounded-lg w-[380px]"
        style={{ boxShadow: 'var(--shadow-modal)' }}
      >
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-border">
          <div className="flex items-center gap-2">
            <IconEdit size={16} className="text-primary" />
            <h2 className="text-sm font-medium text-text">{title}</h2>
          </div>
          <button
            onClick={onCancel}
            className="p-1 rounded-md hover:bg-bg-hover text-text3 hover:text-text transition-colors"
            title="关闭"
          >
            <IconX size={16} />
          </button>
        </div>
        <div className="p-5 space-y-4">
          <div>
            <label className="block text-xs text-text2 mb-1.5">{label}</label>
            <input
              type="text"
              value={value}
              onChange={(e) => setValue(e.target.value)}
              placeholder={placeholder}
              className="form-input py-1.5 text-xs w-full"
              autoFocus
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              onClick={onCancel}
              className="px-3 py-1.5 text-xs rounded border border-border text-text2 hover:bg-bg-hover transition-colors"
            >
              {cancelLabel}
            </button>
            <button
              onClick={() => onConfirm(value.trim())}
              disabled={!value.trim()}
              className="px-3 py-1.5 text-xs rounded bg-primary text-white hover:bg-primary/80
                disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
            >
              {confirmLabel}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

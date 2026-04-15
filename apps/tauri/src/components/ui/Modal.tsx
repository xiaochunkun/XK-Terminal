import { useEffect, useRef, type ReactNode } from 'react';
import { IconX } from '../../lib/icons';

interface ModalProps {
  open: boolean;
  title: string;
  description?: string;
  width?: 'sm' | 'md' | 'lg';
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  /** Custom header content (replaces default title) */
  headerExtra?: ReactNode;
}

const widthMap = { sm: 'w-[360px]', md: 'w-[440px]', lg: 'w-[560px]' };

export default function Modal({ open, title, description, width = 'md', onClose, children, footer, headerExtra }: ModalProps) {
  const dialogRef = useRef<HTMLDivElement>(null);

  // Escape 关闭
  useEffect(() => {
    if (!open) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [open, onClose]);

  // 焦点陷阱：打开时聚焦到 dialog
  useEffect(() => {
    if (!open) return;
    const timer = setTimeout(() => {
      dialogRef.current?.focus();
    }, 50);
    return () => clearTimeout(timer);
  }, [open]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-modal-backdrop flex items-center justify-center">
      {/* Backdrop */}
      <div
        className="absolute inset-0 bg-black/50 animate-modal-backdrop-in"
        onClick={onClose}
      />
      {/* Dialog */}
      <div
        ref={dialogRef}
        tabIndex={-1}
        className={`
          relative z-modal bg-bg-surface border border-border rounded-lg
          flex flex-col overflow-hidden
          ${widthMap[width]}
        `}
        style={{ boxShadow: 'var(--shadow-modal)', animation: 'modal-in 200ms var(--ease-out) forwards' }}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-border shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            {headerExtra}
            <div className="min-w-0">
              <h2 className="text-sm font-medium text-text truncate">{title}</h2>
              {description && <p className="text-xs text-text3 mt-0.5">{description}</p>}
            </div>
          </div>
          <button
            onClick={onClose}
            className="shrink-0 p-1 rounded-md hover:bg-bg-hover text-text3 hover:text-text transition-colors duration-ui"
            aria-label="关闭"
          >
            <IconX size={16} />
          </button>
        </div>
        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5">
          {children}
        </div>
        {/* Footer */}
        {footer && (
          <div className="flex items-center justify-end gap-2 px-5 py-3 border-t border-border shrink-0">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}

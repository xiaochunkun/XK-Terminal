import { useEffect, useRef } from 'react';
import type { IconProps } from '../../lib/icons';

export interface ContextMenuItem {
  label: string;
  icon?: React.ComponentType<IconProps>;
  onClick: () => void;
  danger?: boolean;
  separator?: boolean;
  disabled?: boolean;
}

interface ContextMenuProps {
  x: number;
  y: number;
  items: ContextMenuItem[];
  onClose: () => void;
}

export default function ContextMenu({ x, y, items, onClose }: ContextMenuProps) {
  const menuRef = useRef<HTMLDivElement>(null);

  // Adjust position to keep menu within viewport
  useEffect(() => {
    const menu = menuRef.current;
    if (!menu) return;
    const rect = menu.getBoundingClientRect();
    if (rect.right > window.innerWidth) {
      menu.style.left = `${window.innerWidth - rect.width - 4}px`;
    }
    if (rect.bottom > window.innerHeight) {
      menu.style.top = `${window.innerHeight - rect.height - 4}px`;
    }
  }, [x, y]);

  // Close on Escape
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [onClose]);

  return (
    <>
      {/* Backdrop */}
      <div className="fixed inset-0 z-50" onClick={onClose} onContextMenu={(e) => { e.preventDefault(); onClose(); }} />

      {/* Menu */}
      <div
        ref={menuRef}
        className="fixed z-50 min-w-[180px] py-1 rounded-md border border-border bg-bg-surface"
        style={{ left: x, top: y, boxShadow: 'var(--shadow-context)' }}
      >
        {items.map((item, i) => {
          if (item.separator) {
            return <div key={i} className="h-px bg-border my-1 mx-2" />;
          }
          const Icon = item.icon;
          return (
            <button
              key={i}
              onClick={() => { item.onClick(); onClose(); }}
              disabled={item.disabled}
              className={`w-full flex items-center gap-2 px-3 py-1.5 text-xs transition-colors
                ${item.disabled ? 'opacity-40 cursor-not-allowed' : ''}
                ${item.danger
                  ? 'text-danger hover:bg-danger/10'
                  : 'text-text2 hover:text-text hover:bg-bg-hover'
                }`}
            >
              {Icon && <Icon size={13} />}
              {item.label}
            </button>
          );
        })}
      </div>
    </>
  );
}

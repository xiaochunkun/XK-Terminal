import { useEffect, useState } from 'react';
import { useToastStore, type Toast } from '../../stores/toastStore';
import { IconCheckCircle, IconAlertCircle, IconInfo, IconClose } from '../../lib/icons';

const iconMap = {
  success: IconCheckCircle,
  error: IconAlertCircle,
  info: IconInfo,
} as const;

const colorMap = {
  success: 'var(--success)',
  error: 'var(--danger)',
  info: 'var(--primary)',
} as const;

function ToastItem({ toast, onDismiss }: { toast: Toast; onDismiss: () => void }) {
  const [visible, setVisible] = useState(false);
  const Icon = iconMap[toast.type];
  const color = colorMap[toast.type];

  useEffect(() => {
    // 触发进入动画
    requestAnimationFrame(() => setVisible(true));
  }, []);

  return (
    <div
      className="flex items-center gap-2.5 px-3 py-2.5 rounded-md text-sm max-w-xs pointer-events-auto
        border border-border backdrop-blur-sm transition-all"
      style={{
        background: 'var(--bg-surface)',
        boxShadow: 'var(--shadow-toast)',
        opacity: visible ? 1 : 0,
        transform: visible ? 'translateX(0)' : 'translateX(24px)',
        transitionDuration: 'var(--anim-smooth)',
      }}
    >
      <Icon size={16} style={{ color, flexShrink: 0 }} />
      <span className="text-text flex-1 leading-snug">{toast.message}</span>
      <button
        onClick={onDismiss}
        className="shrink-0 p-0.5 rounded-xs hover:bg-bg-hover transition-colors"
        aria-label="Dismiss"
      >
        <IconClose size={10} />
      </button>
    </div>
  );
}

export default function ToastContainer() {
  const { toasts, dismiss } = useToastStore();

  if (toasts.length === 0) return null;

  return (
    <div className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 pointer-events-none">
      {toasts.map((toast) => (
        <ToastItem key={toast.id} toast={toast} onDismiss={() => dismiss(toast.id)} />
      ))}
    </div>
  );
}

import type { ReactNode } from 'react';

interface EmptyStateProps {
  icon?: ReactNode;
  title: string;
  description?: string;
  action?: {
    label: string;
    onClick: () => void;
  };
}

export default function EmptyState({ icon, title, description, action }: EmptyStateProps) {
  return (
    <div className="flex flex-col items-center justify-center py-12 px-4 text-center">
      {icon && <div className="text-text3 mb-3">{icon}</div>}
      <p className="text-sm text-text2 font-medium">{title}</p>
      {description && <p className="text-xs text-text3 mt-1 max-w-[240px]">{description}</p>}
      {action && (
        <button
          onClick={action.onClick}
          className="mt-4 px-3 py-1.5 text-xs rounded-md bg-primary text-white
            hover:bg-primary/80 transition-colors duration-ui"
        >
          {action.label}
        </button>
      )}
    </div>
  );
}

import { IconX } from '../../lib/icons';

interface DockerLogDialogProps {
  open: boolean;
  onClose: () => void;
  containerName: string;
  content: string;
}

export default function DockerLogDialog({ open, onClose, containerName, content }: DockerLogDialogProps) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center"
      onClick={onClose}
    >
      <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" />
      <div
        className="relative w-full max-w-2xl mx-4 bg-bg-surface border border-border
          rounded-xl shadow-2xl overflow-hidden max-h-[80vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-border shrink-0">
          <h3 className="text-sm font-medium text-text">
            容器日志 — {containerName}
          </h3>
          <button
            onClick={onClose}
            className="p-1 rounded-md hover:bg-bg-hover text-text3 hover:text-text transition-colors"
          >
            <IconX size={16} />
          </button>
        </div>

        {/* Log content */}
        <div className="flex-1 overflow-auto p-4">
          <pre className="text-xs text-text2 font-mono whitespace-pre-wrap break-all leading-relaxed select-text cursor-text">
            {content || '无日志输出'}
          </pre>
        </div>
      </div>
    </div>
  );
}

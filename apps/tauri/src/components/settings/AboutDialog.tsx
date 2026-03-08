import { IconX, IconTerminal } from '../../lib/icons';

interface AboutDialogProps {
  open: boolean;
  onClose: () => void;
}

export default function AboutDialog({ open, onClose }: AboutDialogProps) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center"
      onClick={onClose}
    >
      {/* Backdrop */}
      <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" />

      {/* Dialog */}
      <div
        className="relative w-full max-w-sm mx-4 bg-bg-surface border border-border
          rounded-xl shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Close button */}
        <button
          onClick={onClose}
          className="absolute top-3 right-3 p-1 rounded-md hover:bg-bg-hover
            text-text3 hover:text-text transition-colors z-10"
        >
          <IconX size={16} />
        </button>

        {/* Content */}
        <div className="flex flex-col items-center gap-4 px-6 py-8">
          {/* Logo */}
          <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-primary/20 to-purple-500/10
            border border-primary/20 flex items-center justify-center">
            <IconTerminal size={32} className="text-primary" />
          </div>

          {/* Title */}
          <div className="text-center">
            <h2 className="text-lg font-bold text-text bg-gradient-to-r from-primary to-purple-400
              bg-clip-text text-transparent">
              XK-Terminal
            </h2>
            <p className="text-xs text-text3 mt-1">v0.1.0</p>
          </div>

          {/* Description */}
          <p className="text-xs text-text2 text-center leading-relaxed">
            智能远程服务器管理终端<br />
            支持 SSH / SFTP / FTP / Telnet / RDP / VNC
          </p>

          {/* Divider */}
          <div className="w-full border-t border-border" />

          {/* Info */}
          <div className="w-full space-y-2 text-xs text-text3">
            <div className="flex justify-between">
              <span>交流群</span>
              <span className="text-text2">请关注官方公告</span>
            </div>
            <div className="flex justify-between">
              <span>技术栈</span>
              <span className="text-text2">Tauri 2 + React + Rust</span>
            </div>
          </div>

          {/* Divider */}
          <div className="w-full border-t border-border" />

          {/* Public welfare statement */}
          <p className="text-[10px] text-text3 text-center leading-relaxed">
            本软件为公益项目，完全免费开源。<br />
            严禁用于任何违法违规用途。
          </p>
        </div>
      </div>
    </div>
  );
}

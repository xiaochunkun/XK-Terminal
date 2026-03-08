import {
  IconUpload,
  IconDownload,
  IconFolderPlus,
  IconFilePlus,
  IconTrash,
  IconRefresh,
  IconChevronLeft,
  IconChevronRight,
  IconCornerUpLeft,
} from '../../lib/icons';

interface FileToolbarProps {
  selectedCount: number;
  totalCount: number;
  canGoBack: boolean;
  canGoForward: boolean;
  canGoUp: boolean;
  onUpload: () => void;
  onDownload: () => void;
  onNewFolder: () => void;
  onNewFile: () => void;
  onDelete: () => void;
  onRefresh: () => void;
  onGoBack: () => void;
  onGoForward: () => void;
  onGoUp: () => void;
}

interface ToolBtnProps {
  icon: React.ComponentType<{ size?: number | string; className?: string }>;
  title: string;
  onClick: () => void;
  disabled?: boolean;
  danger?: boolean;
}

function ToolBtn({ icon: Icon, title, onClick, disabled, danger }: ToolBtnProps) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      title={title}
      className={`p-1.5 rounded-sm transition-colors
        ${disabled
          ? 'opacity-30 cursor-not-allowed'
          : danger
            ? 'text-text3 hover:text-danger hover:bg-danger/10'
            : 'text-text3 hover:text-text hover:bg-bg-hover'
        }`}
    >
      <Icon size={14} />
    </button>
  );
}

export default function FileToolbar({
  selectedCount,
  totalCount,
  canGoBack,
  canGoForward,
  canGoUp,
  onUpload,
  onDownload,
  onNewFolder,
  onNewFile,
  onDelete,
  onRefresh,
  onGoBack,
  onGoForward,
  onGoUp,
}: FileToolbarProps) {
  return (
    <div className="flex items-center h-9 px-1 bg-bg-surface border-b border-border gap-0.5">
      {/* 导航按钮 */}
      <ToolBtn icon={IconChevronLeft} title="后退" onClick={onGoBack} disabled={!canGoBack} />
      <ToolBtn icon={IconChevronRight} title="前进" onClick={onGoForward} disabled={!canGoForward} />
      <ToolBtn icon={IconCornerUpLeft} title="上级目录" onClick={onGoUp} disabled={!canGoUp} />

      <div className="w-px h-4 bg-border mx-1" />

      {/* 操作按钮 */}
      <ToolBtn icon={IconUpload} title="上传" onClick={onUpload} />
      <ToolBtn icon={IconDownload} title="下载" onClick={onDownload} disabled={selectedCount === 0} />

      <div className="w-px h-4 bg-border mx-1" />

      <ToolBtn icon={IconFolderPlus} title="新建文件夹" onClick={onNewFolder} />
      <ToolBtn icon={IconFilePlus} title="新建文件" onClick={onNewFile} />
      <ToolBtn icon={IconTrash} title="删除" onClick={onDelete} disabled={selectedCount === 0} danger />

      <div className="w-px h-4 bg-border mx-1" />

      <ToolBtn icon={IconRefresh} title="刷新" onClick={onRefresh} />

      {/* 右侧信息区 */}
      <div className="flex-1" />
      <span className="text-xs text-text3 px-2 select-none tabular-nums">
        {selectedCount > 0
          ? `已选 ${selectedCount} / ${totalCount} 项`
          : `${totalCount} 项`}
      </span>
    </div>
  );
}

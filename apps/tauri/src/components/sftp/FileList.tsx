import { useState, useCallback, useMemo } from 'react';
import { useSftpStore, type SortField } from '../../stores/sftpStore';
import { useSettingsStore } from '../../stores/settingsStore';
import type { FileEntry } from '../../lib/tauri';
import { writeClipboardText } from '../../lib/clipboard';
import {
  IconFolder,
  IconFileText,
  IconFileCode,
  IconFileImage,
  IconFileArchive,
  IconChevronUp,
  IconChevronDown,
  IconLoader,
  IconDownload,
  IconEdit,
  IconTrash,
  IconCopy,
  IconScissors,
  IconClipboardPaste,
  IconFolderPlus,
  IconFilePlus,
  IconTransfer,
  IconRefresh,
  type IconProps,
} from '../../lib/icons';
import ContextMenu, { type ContextMenuItem } from '../shared/ContextMenu';
import EmptyState from '../ui/EmptyState';

type ContextMenuState =
  | { x: number; y: number; type: 'entry'; entry: FileEntry }
  | { x: number; y: number; type: 'directory' };


// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const CODE_EXTS = new Set([
  'js', 'jsx', 'ts', 'tsx', 'py', 'rs', 'go', 'c', 'cpp', 'h', 'java',
  'rb', 'php', 'sh', 'bash', 'zsh', 'lua', 'json', 'yaml', 'yml', 'toml',
  'xml', 'html', 'css', 'scss', 'sql', 'md', 'conf', 'ini', 'env',
]);
const IMAGE_EXTS = new Set(['png', 'jpg', 'jpeg', 'gif', 'bmp', 'svg', 'webp', 'ico']);
const ARCHIVE_EXTS = new Set(['zip', 'tar', 'gz', 'bz2', 'xz', '7z', 'rar']);

function getFileIcon(entry: FileEntry): React.ComponentType<IconProps> {
  if (entry.is_dir) return IconFolder;
  const ext = entry.name.split('.').pop()?.toLowerCase() ?? '';
  if (CODE_EXTS.has(ext)) return IconFileCode;
  if (IMAGE_EXTS.has(ext)) return IconFileImage;
  if (ARCHIVE_EXTS.has(ext)) return IconFileArchive;
  return IconFileText;
}

function formatSize(bytes: number): string {
  if (bytes < 0) return '-';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
}

function formatTime(ts: number | null): string {
  if (!ts) return '-';
  const d = new Date(ts * 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

// ---------------------------------------------------------------------------
// Props
// ---------------------------------------------------------------------------

interface FileListProps {
  browserId: string;
  onOpenFile?: (entry: FileEntry) => void;
  onOpenDirInNewTab?: (entry: FileEntry) => void;
  onNewFolder?: () => void;
  onNewFile?: () => void;
  onDelete?: (paths: string[]) => void;
  onDownload?: (paths: string[]) => void;
  onTransfer?: (entry: FileEntry) => void;
  onCompress?: (paths: string[]) => void;
  onDecompress?: (entry: FileEntry) => void;
  onChmod?: (entry: FileEntry) => void;
  onRename?: (path: string, currentName: string) => void;
  onCopy?: (paths: string[]) => void;
  onCut?: (paths: string[]) => void;
  onPaste?: () => void;
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export default function FileList({
  browserId,
  onOpenFile,
  onOpenDirInNewTab,
  onNewFolder,
  onNewFile,
  onDelete,
  onDownload,
  onTransfer,
  onCompress,
  onDecompress,
  onChmod,
  onRename,
  onCopy,
  onCut,
  onPaste,
}: FileListProps) {
  const browser = useSftpStore((s) => s.browsers[browserId]);
  const clipboard = useSftpStore((s) => s.clipboard);
  const { selectItem, selectAll, clearSelection, setSort, navigate, refresh } = useSftpStore();

  const [ctxMenu, setCtxMenu] = useState<ContextMenuState | null>(null);


  const fontSz = useSettingsStore((s) => s.settings.font_size);
  const scale = (fontSz || 14) / 14;
  const rowH = Math.round(28 * scale);
  const iconSz = Math.round(14 * scale);
  const smIconSz = Math.round(10 * scale);

  const entries = browser?.entries ?? [];
  const selectedPaths = browser?.selectedPaths ?? new Set<string>();
  const loading = browser?.loading ?? false;
  const sortField = browser?.sortField ?? 'name';
  const sortAsc = browser?.sortAsc ?? true;

  // 排序列头点击
  const handleSort = useCallback(
    (field: SortField) => {
      if (field === sortField) {
        setSort(browserId, field, !sortAsc);
      } else {
        setSort(browserId, field, true);
      }
    },
    [browserId, sortField, sortAsc, setSort],
  );

  // 单击选中
  const handleClick = useCallback(
    (e: React.MouseEvent, entry: FileEntry) => {
      const mode = e.ctrlKey || e.metaKey ? 'ctrl' : e.shiftKey ? 'shift' : 'single';
      selectItem(browserId, entry.path, mode);
    },
    [browserId, selectItem],
  );

  // 双击 → 目录进入 / 文件编辑
  const handleDoubleClick = useCallback(
    (entry: FileEntry) => {
      if (entry.is_dir) {
        navigate(browserId, entry.path);
      } else {
        onOpenFile?.(entry);
      }
    },
    [browserId, navigate, onOpenFile],
  );

  // 文件项右键菜单
  const handleEntryContextMenu = useCallback(
    (e: React.MouseEvent, entry: FileEntry) => {
      e.preventDefault();
      e.stopPropagation();
      // 如果右键的条目不在选中集里，先选中它
      if (!selectedPaths.has(entry.path)) {
        selectItem(browserId, entry.path, 'single');
      }
      setCtxMenu({ x: e.clientX, y: e.clientY, type: 'entry', entry });
    },
    [browserId, selectedPaths, selectItem],
  );

  // 空白区域右键菜单
  const handleDirectoryContextMenu = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      if (e.target !== e.currentTarget) return;
      e.preventDefault();
      clearSelection(browserId);
      setCtxMenu({ x: e.clientX, y: e.clientY, type: 'directory' });
    },
    [browserId, clearSelection],
  );


  // Ctrl+A 全选, Ctrl+C 复制, Ctrl+X 剪切, Ctrl+V 粘贴
  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key === 'a') {
        e.preventDefault();
        selectAll(browserId);
      } else if (mod && e.key === 'c' && onCopy) {
        const sel = [...selectedPaths];
        if (sel.length > 0) {
          e.preventDefault();
          onCopy(sel);
        }
      } else if (mod && e.key === 'x' && onCut) {
        const sel = [...selectedPaths];
        if (sel.length > 0) {
          e.preventDefault();
          onCut(sel);
        }
      } else if (mod && e.key === 'v' && onPaste && clipboard) {
        e.preventDefault();
        onPaste();
      }
    },
    [browserId, selectedPaths, selectAll, onCopy, onCut, onPaste, clipboard],
  );

  // 构建右键菜单项
  const ctxItems: ContextMenuItem[] = useMemo(() => {
    if (!ctxMenu) return [];

    if (ctxMenu.type === 'directory') {
      return [
        ...(onPaste ? [{
          label: clipboard ? `粘贴（${clipboard.paths.length} 个项目）` : '粘贴',
          icon: IconClipboardPaste,
          disabled: !clipboard,
          onClick: () => onPaste(),
        }] : []),
        { label: '', onClick: () => {}, separator: true },
        {
          label: '新建文件夹',
          icon: IconFolderPlus,
          onClick: () => onNewFolder?.(),
        },
        {
          label: '新建文件',
          icon: IconFilePlus,
          onClick: () => onNewFile?.(),
        },
        { label: '', onClick: () => {}, separator: true },
        {
          label: '刷新',
          icon: IconRefresh,
          onClick: () => {
            void refresh(browserId);
          },
        },
      ];
    }

    const entry = ctxMenu.entry;
    const selected = [...selectedPaths];
    return [
      ...(entry.is_dir
        ? [
            {
              label: '打开',
              icon: IconFolder,
              onClick: () => navigate(browserId, entry.path),
            },
            ...(onOpenDirInNewTab ? [{
              label: '在新标签页打开',
              icon: IconFolder,
              onClick: () => onOpenDirInNewTab(entry),
            }] : []),
          ]
        : (() => {
            const allEntries = useSftpStore.getState().browsers[browserId]?.entries ?? [];
            const targets = selected.length > 0
              ? allEntries.filter((en) => selected.includes(en.path) && !en.is_dir)
              : [entry];
            const finalTargets = targets.length > 0 ? targets : [entry];
            return [{
              label: finalTargets.length > 1 ? `编辑 ${finalTargets.length} 个文件` : '编辑',
              icon: IconEdit,
              onClick: () => finalTargets.forEach((en) => onOpenFile?.(en)),
            }];
          })()),
      {
        label: '下载',
        icon: IconDownload,
        onClick: () => onDownload?.(selected.length > 0 ? selected : [entry.path]),
      },
      { label: '', onClick: () => {}, separator: true },
      {
        label: '新建文件夹',
        icon: IconFolderPlus,
        onClick: () => onNewFolder?.(),
      },
      {
        label: '新建文件',
        icon: IconFilePlus,
        onClick: () => onNewFile?.(),
      },
      { label: '', onClick: () => {}, separator: true },
      {
        label: '传输到其他服务器...',
        icon: IconTransfer,
        onClick: () => onTransfer?.(entry),
        disabled: entry.is_dir,
      },
      {
        label: '压缩为...',
        icon: IconFileArchive,
        onClick: () => onCompress?.(selected.length > 0 ? selected : [entry.path]),
      },
      {
        label: '修改权限...',
        icon: IconFileText,
        onClick: () => onChmod?.(entry),
      },
      ...((entry.name.match(/\.(tar\.gz|tgz|tar\.bz2|tar\.xz|tar|zip|gz|bz2|xz|7z|rar)$/i) && !entry.is_dir)
        ? [{
            label: '解压到当前目录',
            icon: IconFileArchive,
            onClick: () => onDecompress?.(entry),
          }]
        : []),
      {
        label: '复制路径',
        icon: IconCopy,
        onClick: () => writeClipboardText(entry.path).catch(() => {}),
      },
      { label: '', onClick: () => {}, separator: true },
      ...(onCopy ? [{
        label: '复制',
        icon: IconCopy,
        onClick: () => onCopy(selected.length > 0 ? selected : [entry.path]),
      }] : []),
      ...(onCut ? [{
        label: '剪切',
        icon: IconScissors,
        onClick: () => onCut(selected.length > 0 ? selected : [entry.path]),
      }] : []),
      ...(onPaste ? [{
        label: clipboard ? `粘贴（${clipboard.paths.length} 个项目）` : '粘贴',
        icon: IconClipboardPaste,
        disabled: !clipboard,
        onClick: () => onPaste(),
      }] : []),
      { label: '', onClick: () => {}, separator: true },
      ...(onRename ? [{
        label: '重命名',
        icon: IconEdit,
        onClick: () => onRename(entry.path, entry.name),
      }] : []),
      {
        label: '删除',
        icon: IconTrash,
        danger: true,
        onClick: () => onDelete?.(selected.length > 0 ? selected : [entry.path]),
      },
    ];
  }, [ctxMenu, selectedPaths, browserId, navigate, refresh, onOpenFile, onOpenDirInNewTab, onDownload, onNewFolder, onNewFile, onDelete, onTransfer, onCompress, onDecompress, onChmod, onRename, onCopy, onCut, onPaste, clipboard]);


  // 排序箭头
  const SortArrow = ({ field }: { field: SortField }) => {
    if (field !== sortField) return null;
    return sortAsc
      ? <IconChevronUp size={smIconSz} className="inline ml-0.5" />
      : <IconChevronDown size={smIconSz} className="inline ml-0.5" />;
  };

  // 空或加载状态
  if (loading) {
    return (
      <div className="flex-1 flex items-center justify-center text-text3">
        <IconLoader size={Math.round(18 * scale)} className="animate-spin mr-2" />
        <span className="text-xs">加载中...</span>
      </div>
    );
  }

  if (entries.length === 0) {
    return (
      <EmptyState
        icon={<IconFolder size={32} />}
        title="此目录为空"
      />
    );
  }

  return (
    <>
      <div
        className="flex-1 overflow-auto focus:outline-none"
        tabIndex={0}
        data-testid="sftp-file-list"
        onKeyDown={handleKeyDown}
        onContextMenu={handleDirectoryContextMenu}
      >

        {/* 表头 */}
        <div className="sticky top-0 z-10 flex items-center bg-bg-surface border-b border-border text-xs text-text3 select-none" style={{ height: rowH }}>
          <button
            onClick={() => handleSort('name')}
            className="flex-1 min-w-0 px-2 text-left hover:text-text transition-colors"
          >
            名称<SortArrow field="name" />
          </button>
          <button
            onClick={() => handleSort('size')}
            className="w-24 shrink-0 px-2 text-right hover:text-text transition-colors"
          >
            大小<SortArrow field="size" />
          </button>
          <button
            onClick={() => handleSort('modified')}
            className="w-36 shrink-0 px-2 text-right hover:text-text transition-colors"
          >
            修改时间<SortArrow field="modified" />
          </button>
          <div className="w-20 shrink-0 px-2 text-right">权限</div>
        </div>

        {/* 文件行 */}
        {entries.map((entry) => {
          const selected = selectedPaths.has(entry.path);
          const FileIcon = getFileIcon(entry);
          return (
            <div
              key={entry.path}
              onClick={(e) => handleClick(e, entry)}
              onDoubleClick={() => handleDoubleClick(entry)}
              onContextMenu={(e) => handleEntryContextMenu(e, entry)}

              style={{ height: rowH, ...(selected ? { backgroundColor: 'rgba(71,134,65,0.72)' } : {}) }}
              className={`flex items-center text-xs cursor-default transition-colors
                ${selected
                  ? 'text-text'
                  : 'text-text2 hover:bg-bg-hover'
                }`}
            >
              <div className="flex-1 min-w-0 flex items-center gap-1.5 px-2 truncate">
                <FileIcon
                  size={iconSz}
                  className={`shrink-0 ${entry.is_dir ? 'text-primary' : 'text-text3'}`}
                />
                <span className="truncate">{entry.name}</span>
                {entry.is_symlink && (
                  <span className="text-text3 shrink-0" style={{ fontSize: Math.round(10 * scale) }} title={entry.link_target ?? ''}>→ {entry.link_target ?? '?'}</span>
                )}
              </div>
              <div className="w-24 shrink-0 px-2 text-right text-text3 tabular-nums">
                {entry.is_dir ? '-' : formatSize(entry.size)}
              </div>
              <div className="w-36 shrink-0 px-2 text-right text-text3 tabular-nums">
                {formatTime(entry.modified)}
              </div>
              <div className="w-20 shrink-0 px-2 text-right text-text3 font-mono">
                {entry.permissions ?? '-'}
              </div>
            </div>
          );
        })}
      </div>

      {/* 右键菜单 */}
      {ctxMenu && (
        <ContextMenu
          x={ctxMenu.x}
          y={ctxMenu.y}
          items={ctxItems}
          onClose={() => setCtxMenu(null)}
        />
      )}
    </>
  );
}

import { useEffect, useCallback, useState, useRef } from 'react';
import { getCurrentWebviewWindow } from '@tauri-apps/api/webviewWindow';
import { open as openDialog } from '@tauri-apps/plugin-dialog';
import { api, pickUploadFiles, pickDownloadPath, type FileEntry } from '../../lib/tauri';
import { useSftpStore } from '../../stores/sftpStore';
import { useSessionStore } from '../../stores/sessionStore';
import { useToastStore } from '../../stores/toastStore';
import PathBreadcrumb from './PathBreadcrumb';
import FileToolbar from './FileToolbar';
import FileList from './FileList';
import TransferDialog from './TransferDialog';
import CompressDialog from './CompressDialog';
import ChmodDialog from './ChmodDialog';
import TransferPanel from './TransferPanel';
import UploadConflictDialog, { type ConflictAction, type ConflictRequest } from './UploadConflictDialog';
import { useTransferStore, createTransferId } from '../../stores/transferStore';
import { IconUpload } from '../../lib/icons';

import ConfirmDialog from '../shared/ConfirmDialog';
import TextInputDialog from '../shared/TextInputDialog';
import Skeleton from '../ui/Skeleton';

interface FileExplorerProps {
  sessionId: string;
  /** 浏览器实例 id；缺省等于 sessionId（默认文件列表） */
  browserId?: string;
  /** 双击文件时的回调（用于在线编辑，任务 17） */
  onOpenFile?: (entry: FileEntry) => void;
  /** 右键文件夹“在新标签页打开”回调 */
  onOpenDirInNewTab?: (entry: FileEntry) => void;
}

export default function FileExplorer({ sessionId, browserId, onOpenFile, onOpenDirInNewTab }: FileExplorerProps) {
  const bid = browserId ?? sessionId;
  const browser = useSftpStore((s) => s.browsers[bid]);
  const protocol = useSessionStore((s) => s.sessions[sessionId]?.protocol ?? 'ssh');
  const { initBrowser, navigate, refresh, goUp, goBack, goForward } = useSftpStore();
  const showToast = useToastStore((s) => s.show);
  const [initializing, setInitializing] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [transferTarget, setTransferTarget] = useState<{ path: string; name: string } | null>(null);
  const [compressPaths, setCompressPaths] = useState<string[] | null>(null);
  const [chmodTarget, setChmodTarget] = useState<{ path: string; mode: string | null } | null>(null);
  const [conflictReq, setConflictReq] = useState<ConflictRequest | null>(null);
  const [conflictRemaining, setConflictRemaining] = useState(0);
  const applyAllRef = useRef<ConflictAction | null>(null);
  const [deleteConfirm, setDeleteConfirm] = useState<string[] | null>(null);
  const [createEntryDialog, setCreateEntryDialog] = useState<{
    kind: 'folder' | 'file';
    title: string;
    label: string;
    confirmLabel: string;
  } | null>(null);
  const [renameTarget, setRenameTarget] = useState<{ path: string; currentName: string } | null>(null);

  // 用 ref 保持最新的 currentPath，避免闭包捕获旧值
  const currentPathRef = useRef(browser?.currentPath ?? '/');
  useEffect(() => {
    currentPathRef.current = browser?.currentPath ?? '/';
  }, [browser?.currentPath]);

  // “解决冲突”工具：弹出对话框并等待用户选择
  const resolveConflict = useCallback(
    (fileName: string, existingNames: Set<string>, remaining: number): Promise<{ action: ConflictAction; newName?: string }> => {
      // 如果用户已勾选“应用到全部”，直接返回
      const saved = applyAllRef.current;
      if (saved) return Promise.resolve({ action: saved });

      return new Promise((resolve) => {
        setConflictRemaining(remaining);
        setConflictReq({
          fileName,
          existingNames,
          resolve: (action, newName) => {
            setConflictReq(null);
            resolve({ action, newName });
          },
        });
      });
    },
    [],
  );

  /** 批量上传文件（拖拽和对话框上传共用） */
  const uploadFiles = useCallback(
    async (localPaths: string[]) => {
      const currentPath = currentPathRef.current;
      const entries = useSftpStore.getState().browsers[bid]?.entries ?? [];
      const existingNames = new Set(entries.map((e) => e.name));
      const { addTransfer, updateTransfer } = useTransferStore.getState();

      let successCount = 0;
      let errorCount = 0;
      let lastError = '';
      applyAllRef.current = null;

      // 预扫描冲突文件数量
      const fileNames = localPaths.map((p) => p.replace(/^\\\\\?\\/, '').split(/[\\/]/).pop() ?? 'file');
      const conflictIndices = fileNames
        .map((name, i) => existingNames.has(name) ? i : -1)
        .filter((i) => i >= 0);
      let conflictsLeft = conflictIndices.length;

      for (let i = 0; i < localPaths.length; i++) {
        const normalizedPath = localPaths[i].replace(/^\\\\\?\\/, '');
        let fileName = fileNames[i];
        let remotePath = currentPath === '/' ? `/${fileName}` : `${currentPath}/${fileName}`;

        // 检查是否冲突
        if (existingNames.has(fileName)) {
          conflictsLeft--;
          const { action, newName } = await resolveConflict(fileName, existingNames, conflictsLeft);
          if (action === 'skip') continue;
          if (action === 'rename' && newName) {
            fileName = newName;
            remotePath = currentPath === '/' ? `/${fileName}` : `${currentPath}/${fileName}`;
            existingNames.add(fileName);
          }
        }

        const tid = createTransferId();
        addTransfer(sessionId, {
          id: tid,
          direction: 'upload',
          fileName,
          status: 'active',
          filesTotal: 1,
          startedAt: Date.now(),
        });

        // 辅助：检查传输是否已被用户取消
        const isCancelled = () =>
          useTransferStore.getState().transfers[sessionId]?.find((t) => t.id === tid)?.status === 'error';

        try {
          await api.fileUpload(sessionId, normalizedPath, remotePath, tid);
          if (!isCancelled()) {
            updateTransfer(sessionId, tid, { status: 'done', completedAt: Date.now() });
            successCount++;
          }
          existingNames.add(fileName);
        } catch (fileErr) {
          if (isCancelled()) continue;
          // 可能是目录，回退尝试目录上传
          try {
            // 目录上传：标记 filesTotal 以便接收 Rust 进度事件
            updateTransfer(sessionId, tid, { filesTotal: 2 });
            await api.fileUploadDir(sessionId, normalizedPath, remotePath, tid);
            if (!isCancelled()) {
              updateTransfer(sessionId, tid, { status: 'done', completedAt: Date.now() });
              successCount++;
            }
          } catch (dirErr) {
            if (isCancelled()) continue;
            const errMsg = fileErr instanceof Error ? fileErr.message : String(fileErr);
            updateTransfer(sessionId, tid, { status: 'error', error: errMsg, completedAt: Date.now() });
            errorCount++;
            lastError = errMsg;
          }
        }
      }

      if (successCount > 0) {
        showToast({ type: 'success', message: `已上传 ${successCount} 个文件` });
      }
      if (errorCount > 0) {
        showToast({ type: 'error', message: `${errorCount} 个文件上传失败${lastError ? ': ' + lastError : ''}` });
      }
      await refresh(bid);
    },
    [sessionId, bid, resolveConflict, refresh, showToast],
  );

  // 拖拽上传：监听 Tauri WebView drag-drop 事件
  useEffect(() => {
    if (!browser) return;

    let dragLeaveTimer: ReturnType<typeof setTimeout> | null = null;

    const unlisten = getCurrentWebviewWindow().onDragDropEvent(async (event) => {
      // 拖拽事件是全窗口级的，每个 FileExplorer 实例都会收到；
      // 只有当前激活标签才处理，否则会同时上传到所有已挂载的会话
      if (useSessionStore.getState().activeSessionId !== sessionId) return;
      const { type } = event.payload;

      if (type === 'enter' || type === 'over') {
        if (dragLeaveTimer) { clearTimeout(dragLeaveTimer); dragLeaveTimer = null; }
        setDragOver(true);
        dragLeaveTimer = setTimeout(() => setDragOver(false), 200);
      }

      if (type === 'drop') {
        if (dragLeaveTimer) { clearTimeout(dragLeaveTimer); dragLeaveTimer = null; }
        setDragOver(false);
        const paths = (event.payload as { paths?: string[] }).paths;
        if (!paths || paths.length === 0) return;
        await uploadFiles(paths);
      }
    });

    return () => {
      if (dragLeaveTimer) clearTimeout(dragLeaveTimer);
      unlisten.then((fn) => fn());
    };
  }, [sessionId, browser, uploadFiles]); // eslint-disable-line react-hooks/exhaustive-deps

  // 初始化 SFTP + 加载根目录
  useEffect(() => {
    let cancelled = false;

    async function init() {
      setInitializing(true);
      try {
        // FTP 会话连接时 file_manager 已初始化，无需调用 initSftp
        if (protocol !== 'ftp') {
          await api.initSftp(sessionId);
        }
        if (cancelled) return;
        initBrowser(bid, sessionId);
        await navigate(bid, '/');
      } catch (err) {
        if (!cancelled) {
          const label = protocol === 'ftp' ? 'FTP' : 'SFTP';
          showToast({
            type: 'error',
            message: `${label} 初始化失败: ${err instanceof Error ? err.message : String(err)}`,
          });
        }
      } finally {
        if (!cancelled) setInitializing(false);
      }
    }

    // 如果 browser 尚未初始化，执行初始化
    if (!browser) {
      init();
    }

    return () => { cancelled = true; };
  }, [sessionId]); // eslint-disable-line react-hooks/exhaustive-deps

  // ----- 操作 handlers -----

  const buildChildPath = useCallback((name: string) => {
    const trimmedName = name.trim();
    const currentPath = browser?.currentPath ?? '/';
    return currentPath === '/'
      ? `/${trimmedName}`
      : `${currentPath}/${trimmedName}`;
  }, [browser?.currentPath]);

  const handleCreateEntry = useCallback(async (kind: 'folder' | 'file', name: string) => {
    const trimmedName = name.trim();
    if (!trimmedName) return;

    const path = buildChildPath(trimmedName);
    try {
      if (kind === 'folder') {
        await api.fileMkdir(sessionId, path);
        showToast({ type: 'success', message: `已创建文件夹: ${trimmedName}` });
      } else {
        await api.fileWrite(sessionId, path, '');
        showToast({ type: 'success', message: `已创建文件: ${trimmedName}` });
      }
      await refresh(bid);
    } catch (err) {
      showToast({ type: 'error', message: `创建失败: ${err instanceof Error ? err.message : String(err)}` });
    }
  }, [buildChildPath, refresh, sessionId, bid, showToast]);

  const handleNewFolder = useCallback(async () => {
    setCreateEntryDialog({
      kind: 'folder',
      title: '新建文件夹',
      label: '文件夹名称',
      confirmLabel: '创建',
    });
  }, []);

  const handleNewFile = useCallback(async () => {
    setCreateEntryDialog({
      kind: 'file',
      title: '新建文件',
      label: '文件名称',
      confirmLabel: '创建',
    });
  }, []);

  const handleDelete = useCallback((paths?: string[]) => {
    const toDelete = paths ?? [...(browser?.selectedPaths ?? [])];
    if (toDelete.length === 0) return;
    setDeleteConfirm(toDelete);
  }, [browser?.selectedPaths]);

  const executeDelete = useCallback(async (toDelete: string[]) => {
    const entries = browser?.entries ?? [];
    let errors = 0;
    for (const p of toDelete) {
      const entry = entries.find((e) => e.path === p);
      try {
        await api.fileDelete(sessionId, p, entry?.is_dir ?? false);
      } catch {
        errors++;
      }
    }

    if (errors > 0) {
      showToast({ type: 'error', message: `${errors} 个项目删除失败` });
    } else {
      showToast({ type: 'success', message: `已删除 ${toDelete.length} 个项目` });
    }
    await refresh(bid);
  }, [sessionId, bid, browser, refresh, showToast]);

  const handleDownload = useCallback(async (paths?: string[]) => {
    const toDownload = paths ?? [...(browser?.selectedPaths ?? [])];
    if (toDownload.length === 0) return;

    const entries = browser?.entries ?? [];
    const { addTransfer, updateTransfer } = useTransferStore.getState();
    let successCount = 0;
    let errorCount = 0;

    for (const p of toDownload) {
      const entry = entries.find((e) => e.path === p);
      if (!entry) continue;

      const tid = createTransferId();

      try {
        if (entry.is_dir) {
          const localDir = await openDialog({ directory: true, title: `下载目录 ${entry.name} 到...` });
          if (!localDir) continue;
          addTransfer(sessionId, {
            id: tid,
            direction: 'download',
            fileName: entry.name,
            status: 'active',
            filesTotal: 2,
            startedAt: Date.now(),
          });
          const targetDir = `${localDir}/${entry.name}`;
          await api.fileDownloadDir(sessionId, entry.path, targetDir, tid);
          // 用户取消时后端正常返回，不能覆盖「已取消」状态
          const cur = useTransferStore.getState().transfers[sessionId]?.find((t) => t.id === tid);
          if (cur?.status !== 'error') {
            updateTransfer(sessionId, tid, { status: 'done', completedAt: Date.now() });
            successCount++;
          }
        } else {
          const localPath = await pickDownloadPath(entry.name);
          if (!localPath) continue;
          addTransfer(sessionId, {
            id: tid,
            direction: 'download',
            fileName: entry.name,
            status: 'active',
            filesTotal: 1,
            bytesTotal: entry.size,
            startedAt: Date.now(),
          });
          await api.fileDownload(sessionId, entry.path, localPath, tid);
          // 检查是否已被用户取消
          const cur = useTransferStore.getState().transfers[sessionId]?.find((t) => t.id === tid);
          if (cur?.status !== 'error') {
            updateTransfer(sessionId, tid, { status: 'done', completedAt: Date.now() });
            successCount++;
          }
        }
      } catch (err) {
        const errMsg = err instanceof Error ? err.message : String(err);
        updateTransfer(sessionId, tid, { status: 'error', error: errMsg, completedAt: Date.now() });
        errorCount++;
      }
    }

    if (successCount > 0) {
      showToast({ type: 'success', message: `已下载 ${successCount} 个项目` });
    }
    if (errorCount > 0) {
      showToast({ type: 'error', message: `${errorCount} 个项目下载失败` });
    }
  }, [sessionId, browser?.selectedPaths, browser?.entries, showToast]);

  const handleUpload = useCallback(async () => {
    const files = await pickUploadFiles();
    if (!files || files.length === 0) return;
    await uploadFiles(files);
  }, [uploadFiles]);

  const handleDecompress = useCallback(async (entry: FileEntry) => {
    const dir = browser?.currentPath ?? '/';
    const name = entry.name;
    let cmd: string;
    if (name.match(/\.(tar\.gz|tgz)$/i)) {
      cmd = `cd '${dir}' && tar xzf '${entry.path}'`;
    } else if (name.match(/\.tar\.bz2$/i)) {
      cmd = `cd '${dir}' && tar xjf '${entry.path}'`;
    } else if (name.match(/\.tar\.xz$/i)) {
      cmd = `cd '${dir}' && tar xJf '${entry.path}'`;
    } else if (name.match(/\.tar$/i)) {
      cmd = `cd '${dir}' && tar xf '${entry.path}'`;
    } else if (name.match(/\.zip$/i)) {
      cmd = `cd '${dir}' && unzip -o '${entry.path}'`;
    } else if (name.match(/\.gz$/i)) {
      cmd = `cd '${dir}' && gunzip -k '${entry.path}'`;
    } else {
      showToast({ type: 'error', message: `不支持的压缩格式: ${name}` });
      return;
    }
    try {
      const result = await api.sessionExec(sessionId, cmd);
      if (result.stderr && result.exit_code !== 0) {
        showToast({ type: 'error', message: `解压失败: ${result.stderr}` });
      } else {
        showToast({ type: 'success', message: `已解压 ${name}` });
      }
      await refresh(bid);
    } catch (err) {
      showToast({ type: 'error', message: `解压失败: ${err}` });
    }
  }, [sessionId, bid, browser?.currentPath, refresh, showToast]);

  const handleRename = useCallback((path: string, currentName: string) => {
    setRenameTarget({ path, currentName });
  }, []);

  const executeRename = useCallback(async (path: string, currentName: string, newName: string) => {
    const trimmed = newName.trim();
    if (!trimmed || trimmed === currentName) return;

    // 获取父目录
    const parts = path.split('/');
    parts.pop();
    const parentDir = parts.join('/') || '/';
    const newPath = parentDir === '/' ? `/${trimmed}` : `${parentDir}/${trimmed}`;

    try {
      await api.fileRename(sessionId, path, newPath);
      showToast({ type: 'success', message: `已重命名: ${currentName} → ${trimmed}` });
      await refresh(bid);
    } catch (err) {
      showToast({ type: 'error', message: `重命名失败: ${err instanceof Error ? err.message : String(err)}` });
    }
  }, [sessionId, bid, refresh, showToast]);

  const handleCopy = useCallback((paths: string[]) => {
    if (paths.length === 0) return;
    const { setClipboard } = useSftpStore.getState();
    setClipboard(sessionId, bid, paths, 'copy');
    showToast({ type: 'success', message: `已复制 ${paths.length} 个项目` });
  }, [sessionId, bid, showToast]);

  const handleCut = useCallback((paths: string[]) => {
    if (paths.length === 0) return;
    const { setClipboard } = useSftpStore.getState();
    setClipboard(sessionId, bid, paths, 'cut');
    showToast({ type: 'success', message: `已剪切 ${paths.length} 个项目` });
  }, [sessionId, bid, showToast]);

  const handlePaste = useCallback(async () => {
    const { clipboard, clearClipboard } = useSftpStore.getState();
    if (!clipboard || clipboard.paths.length === 0) return;

    const targetDir = currentPathRef.current;
    const entries = useSftpStore.getState().browsers[bid]?.entries ?? [];
    const existingNames = new Set(entries.map((e) => e.name));

    let successCount = 0;
    let errorCount = 0;
    let lastError = '';

    for (const srcPath of clipboard.paths) {
      const fileName = srcPath.split('/').pop() ?? '';
      const targetPath = targetDir === '/' ? `/${fileName}` : `${targetDir}/${fileName}`;

      // 如果源和目标完全相同，跳过
      if (srcPath === targetPath) continue;

      try {
        if (clipboard.mode === 'cut') {
          // 剪切 = mv（跨目录 rename）
          await api.fileRename(sessionId, srcPath, targetPath);
        } else {
          // 复制 = cp / cp -r
          // 如果目标已存在，自动生成不冲突的名称
          let finalName = fileName;
          if (existingNames.has(fileName)) {
            const nameWithoutExt = fileName.includes('.')
              ? fileName.substring(0, fileName.lastIndexOf('.'))
              : fileName;
            const ext = fileName.includes('.')
              ? fileName.substring(fileName.lastIndexOf('.'))
              : '';
            let counter = 2;
            finalName = `${nameWithoutExt}_copy${ext}`;
            while (existingNames.has(finalName)) {
              finalName = `${nameWithoutExt}_copy${counter}${ext}`;
              counter++;
            }
          }
          const finalTarget = targetDir === '/' ? `/${finalName}` : `${targetDir}/${finalName}`;
          // 判断是否为目录（从当前 entries 查找，或通过执行 ls 判断）
          const srcEntry = useSftpStore.getState().browsers[clipboard.browserId]?.entries
            ?.find((e) => e.path === srcPath);
          const isDir = srcEntry?.is_dir ?? false;
          const cmd = isDir ? `cp -r '${srcPath}' '${finalTarget}'` : `cp '${srcPath}' '${finalTarget}'`;
          const result = await api.sessionExec(sessionId, cmd);
          if (result.exit_code !== 0) {
            throw new Error(result.stderr || '复制失败');
          }
          existingNames.add(finalName);
        }
        successCount++;
      } catch (err) {
        errorCount++;
        lastError = err instanceof Error ? err.message : String(err);
      }
    }

    // 剪切成功后清空剪贴板（复制不清空，允许多次粘贴）
    if (clipboard.mode === 'cut') {
      clearClipboard();
    }

    if (successCount > 0) {
      const verb = clipboard.mode === 'cut' ? '移动' : '复制';
      showToast({ type: 'success', message: `已${verb} ${successCount} 个项目到当前目录` });
    }
    if (errorCount > 0) {
      showToast({ type: 'error', message: `${errorCount} 个项目操作失败${lastError ? ': ' + lastError : ''}` });
    }
    await refresh(bid);
  }, [sessionId, bid, refresh, showToast]);

  // ----- 渲染 -----

  if (initializing || !browser) {
    return (
      <div className="flex-1 flex flex-col">
        {/* Toolbar skeleton */}
        <div className="h-9 border-b border-border flex items-center px-2 gap-1">
          {Array.from({ length: 9 }).map((_, i) => (
            <Skeleton key={i} className="w-7 h-7 rounded-sm" />
          ))}
        </div>
        {/* Breadcrumb skeleton */}
        <div className="h-8 border-b border-border flex items-center px-2 gap-1">
          <Skeleton className="w-4 h-4 rounded-sm" />
          <Skeleton className="w-24 h-4 rounded-sm" />
          <Skeleton className="w-16 h-4 rounded-sm" />
        </div>
        {/* File list skeleton */}
        {Array.from({ length: 10 }).map((_, i) => (
          <div key={i} className="h-8 border-b border-border/50 flex items-center px-3 gap-3">
            <Skeleton className="w-4 h-4 rounded-sm" />
            <Skeleton className="w-32 h-3 rounded-sm" />
            <div className="flex-1" />
            <Skeleton className="w-16 h-3 rounded-sm" />
            <Skeleton className="w-24 h-3 rounded-sm" />
            <Skeleton className="w-14 h-3 rounded-sm" />
          </div>
        ))}
      </div>
    );
  }

  const canGoBack = browser.historyIndex > 0;
  const canGoForward = browser.historyIndex < browser.history.length - 1;
  const canGoUp = browser.currentPath !== '/';

  return (
    <div className={`flex flex-col h-full relative ${dragOver ? 'ring-2 ring-primary ring-inset' : ''}`}>
      <FileToolbar
        selectedCount={browser.selectedPaths.size}
        totalCount={browser.entries.length}
        canGoBack={canGoBack}
        canGoForward={canGoForward}
        canGoUp={canGoUp}
        onUpload={handleUpload}
        onDownload={() => handleDownload()}
        onNewFolder={handleNewFolder}
        onNewFile={handleNewFile}
        onDelete={() => handleDelete()}
        onRefresh={() => refresh(bid)}
        onGoBack={() => goBack(bid)}
        onGoForward={() => goForward(bid)}
        onGoUp={() => goUp(bid)}
      />
      <PathBreadcrumb
        currentPath={browser.currentPath}
        onNavigate={(path) => navigate(bid, path)}
      />
      <TransferPanel sessionId={sessionId} />
      <FileList
        browserId={bid}
        onOpenFile={onOpenFile}
        onOpenDirInNewTab={onOpenDirInNewTab}
        onNewFolder={handleNewFolder}
        onNewFile={handleNewFile}
        onDelete={handleDelete}
        onDownload={handleDownload}
        onTransfer={(entry) => setTransferTarget({ path: entry.path, name: entry.name })}
        onCompress={(paths) => setCompressPaths(paths)}
        onDecompress={handleDecompress}
        onChmod={(entry) => setChmodTarget({ path: entry.path, mode: entry.permissions })}
        onRename={handleRename}
        onCopy={handleCopy}
        onCut={handleCut}
        onPaste={handlePaste}
      />

      {/* 拖拽上传视觉反馈覆盖层 */}
      {dragOver && (
        <div className="absolute inset-0 z-50 flex items-center justify-center bg-primary/10 border-2 border-dashed border-primary rounded pointer-events-none">
          <div className="flex flex-col items-center gap-2 text-primary">
            <IconUpload size={32} />
            <span className="text-sm font-medium">松开上传文件</span>
          </div>
        </div>
      )}

      {/* chmod 对话框 */}
      {chmodTarget && (
        <ChmodDialog
          sessionId={sessionId}
          path={chmodTarget.path}
          currentMode={chmodTarget.mode}
          onClose={() => setChmodTarget(null)}
          onDone={async () => {
            setChmodTarget(null);
            await refresh(bid);
          }}
        />
      )}

      {/* 压缩对话框 */}
      {compressPaths && (
        <CompressDialog
          sessionId={sessionId}
          paths={compressPaths}
          currentDir={browser.currentPath}
          onClose={() => setCompressPaths(null)}
          onDone={async () => {
            setCompressPaths(null);
            await refresh(bid);
          }}
        />
      )}

      {/* 跨服务器传输对话框 */}
      {transferTarget && (
        <TransferDialog
          srcSessionId={sessionId}
          srcPath={transferTarget.path}
          srcFileName={transferTarget.name}
          onClose={() => setTransferTarget(null)}
        />
      )}

      {/* 上传冲突对话框 */}
      {conflictReq && (
        <UploadConflictDialog
          conflict={conflictReq}
          remaining={conflictRemaining}
          onApplyAll={(action) => { applyAllRef.current = action; }}
        />
      )}

      {/* 删除确认对话框 */}
      {deleteConfirm && (
        <ConfirmDialog
          title="删除确认"
          message={`确定删除 ${deleteConfirm.length} 个项目吗？此操作不可撤销。`}
          confirmLabel="删除"
          danger
          onConfirm={() => {
            const paths = deleteConfirm;
            setDeleteConfirm(null);
            executeDelete(paths);
          }}
          onCancel={() => setDeleteConfirm(null)}
        />
      )}
      {createEntryDialog && (
        <TextInputDialog
          title={createEntryDialog.title}
          label={createEntryDialog.label}
          placeholder={createEntryDialog.kind === 'folder' ? '输入文件夹名称...' : '输入文件名称...'}
          confirmLabel={createEntryDialog.confirmLabel}
          onConfirm={(value) => {
            const dialog = createEntryDialog;
            setCreateEntryDialog(null);
            void handleCreateEntry(dialog.kind, value);
          }}
          onCancel={() => setCreateEntryDialog(null)}
        />
      )}

      {/* 重命名对话框 */}
      {renameTarget && (
        <TextInputDialog
          title="重命名"
          label="新名称"
          placeholder="输入新名称..."
          initialValue={renameTarget.currentName}
          confirmLabel="重命名"
          onConfirm={(value) => {
            const target = renameTarget;
            setRenameTarget(null);
            void executeRename(target.path, target.currentName, value);
          }}
          onCancel={() => setRenameTarget(null)}
        />
      )}

    </div>
  );
}

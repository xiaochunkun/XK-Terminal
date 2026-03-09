import { useEffect, useCallback, useState } from 'react';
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
import TransferProgressBar from './TransferProgressBar';
import { IconLoader, IconUpload } from '../../lib/icons';

interface FileExplorerProps {
  sessionId: string;
  /** 双击文件时的回调（用于在线编辑，任务 17） */
  onOpenFile?: (entry: FileEntry) => void;
}

export default function FileExplorer({ sessionId, onOpenFile }: FileExplorerProps) {
  const browser = useSftpStore((s) => s.browsers[sessionId]);
  const protocol = useSessionStore((s) => s.sessions[sessionId]?.protocol ?? 'ssh');
  const { initBrowser, navigate, refresh, goUp, goBack, goForward } = useSftpStore();
  const showToast = useToastStore((s) => s.show);
  const [initializing, setInitializing] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [transferTarget, setTransferTarget] = useState<{ path: string; name: string } | null>(null);
  const [compressPaths, setCompressPaths] = useState<string[] | null>(null);
  const [chmodTarget, setChmodTarget] = useState<{ path: string; mode: string | null } | null>(null);

  // 拖拽上传：监听 Tauri WebView drag-drop 事件
  useEffect(() => {
    if (!browser) return;

    let dragLeaveTimer: ReturnType<typeof setTimeout> | null = null;

    const unlisten = getCurrentWebviewWindow().onDragDropEvent(async (event) => {
      const { type } = event.payload;

      if (type === 'enter' || type === 'over') {
        if (dragLeaveTimer) { clearTimeout(dragLeaveTimer); dragLeaveTimer = null; }
        setDragOver(true);
        // 'over' 持续触发，设置短超时检测离开
        dragLeaveTimer = setTimeout(() => setDragOver(false), 200);
      }

      if (type === 'drop') {
        if (dragLeaveTimer) { clearTimeout(dragLeaveTimer); dragLeaveTimer = null; }
        setDragOver(false);
        const paths = event.payload.paths;
        if (paths.length === 0) return;

        const currentPath = browser.currentPath;
        let successCount = 0;
        let errorCount = 0;

        for (const localPath of paths) {
          const fileName = localPath.split(/[\\/]/).pop() ?? 'file';
          const remotePath = currentPath === '/'
            ? `/${fileName}`
            : `${currentPath}/${fileName}`;
          try {
            await api.fileUpload(sessionId, localPath, remotePath);
            successCount++;
          } catch {
            errorCount++;
          }
        }

        if (successCount > 0) {
          showToast({ type: 'success', message: `已上传 ${successCount} 个文件` });
        }
        if (errorCount > 0) {
          showToast({ type: 'error', message: `${errorCount} 个文件上传失败` });
        }
        await refresh(sessionId);
      }
    });

    return () => {
      if (dragLeaveTimer) clearTimeout(dragLeaveTimer);
      unlisten.then((fn) => fn());
    };
  }, [sessionId, browser?.currentPath, refresh, showToast]); // eslint-disable-line react-hooks/exhaustive-deps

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
        initBrowser(sessionId);
        await navigate(sessionId, '/');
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

  const handleNewFolder = useCallback(async () => {
    const name = window.prompt('新建文件夹名称：');
    if (!name?.trim()) return;
    const path = browser?.currentPath === '/'
      ? `/${name.trim()}`
      : `${browser?.currentPath}/${name.trim()}`;
    try {
      await api.fileMkdir(sessionId, path);
      showToast({ type: 'success', message: `已创建文件夹: ${name.trim()}` });
      await refresh(sessionId);
    } catch (err) {
      showToast({ type: 'error', message: `创建失败: ${err instanceof Error ? err.message : String(err)}` });
    }
  }, [sessionId, browser?.currentPath, refresh, showToast]);

  const handleNewFile = useCallback(async () => {
    const name = window.prompt('新建文件名称：');
    if (!name?.trim()) return;
    const path = browser?.currentPath === '/'
      ? `/${name.trim()}`
      : `${browser?.currentPath}/${name.trim()}`;
    try {
      await api.fileWrite(sessionId, path, '');
      showToast({ type: 'success', message: `已创建文件: ${name.trim()}` });
      await refresh(sessionId);
    } catch (err) {
      showToast({ type: 'error', message: `创建失败: ${err instanceof Error ? err.message : String(err)}` });
    }
  }, [sessionId, browser?.currentPath, refresh, showToast]);

  const handleDelete = useCallback(async (paths?: string[]) => {
    const toDelete = paths ?? [...(browser?.selectedPaths ?? [])];
    if (toDelete.length === 0) return;

    const confirmed = window.confirm(`确定删除 ${toDelete.length} 个项目吗？`);
    if (!confirmed) return;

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
    await refresh(sessionId);
  }, [sessionId, browser, refresh, showToast]);

  const handleDownload = useCallback(async (paths?: string[]) => {
    const toDownload = paths ?? [...(browser?.selectedPaths ?? [])];
    if (toDownload.length === 0) return;

    const entries = browser?.entries ?? [];
    let successCount = 0;
    let errorCount = 0;

    for (const p of toDownload) {
      const entry = entries.find((e) => e.path === p);
      if (!entry) continue;

      try {
        if (entry.is_dir) {
          // 目录递归下载
          const localDir = await openDialog({ directory: true, title: `下载目录 ${entry.name} 到...` });
          if (!localDir) continue;
          const targetDir = `${localDir}/${entry.name}`;
          await api.fileDownloadDir(sessionId, entry.path, targetDir);
          successCount++;
        } else {
          const localPath = await pickDownloadPath(entry.name);
          if (!localPath) continue;
          await api.fileDownload(sessionId, entry.path, localPath);
          successCount++;
        }
      } catch {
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

    let successCount = 0;
    let errorCount = 0;
    const currentPath = browser?.currentPath ?? '/';

    for (const localPath of files) {
      const fileName = localPath.split(/[\\/]/).pop() ?? 'file';
      const remotePath = currentPath === '/'
        ? `/${fileName}`
        : `${currentPath}/${fileName}`;
      try {
        await api.fileUpload(sessionId, localPath, remotePath);
        successCount++;
      } catch {
        errorCount++;
      }
    }

    if (successCount > 0) {
      showToast({ type: 'success', message: `已上传 ${successCount} 个文件` });
    }
    if (errorCount > 0) {
      showToast({ type: 'error', message: `${errorCount} 个文件上传失败` });
    }
    await refresh(sessionId);
  }, [sessionId, browser?.currentPath, refresh, showToast]);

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
      await refresh(sessionId);
    } catch (err) {
      showToast({ type: 'error', message: `解压失败: ${err}` });
    }
  }, [sessionId, browser?.currentPath, refresh, showToast]);

  // ----- 渲染 -----

  if (initializing || !browser) {
    return (
      <div className="flex-1 flex items-center justify-center text-text3">
        <IconLoader size={20} className="animate-spin mr-2" />
        <span className="text-sm">正在初始化 {protocol === 'ftp' ? 'FTP' : 'SFTP'}...</span>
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
        onRefresh={() => refresh(sessionId)}
        onGoBack={() => goBack(sessionId)}
        onGoForward={() => goForward(sessionId)}
        onGoUp={() => goUp(sessionId)}
      />
      <PathBreadcrumb
        currentPath={browser.currentPath}
        onNavigate={(path) => navigate(sessionId, path)}
      />
      <TransferProgressBar sessionId={sessionId} />
      <FileList
        sessionId={sessionId}
        onOpenFile={onOpenFile}
        onNewFolder={handleNewFolder}
        onNewFile={handleNewFile}
        onDelete={handleDelete}
        onDownload={handleDownload}
        onTransfer={(entry) => setTransferTarget({ path: entry.path, name: entry.name })}
        onCompress={(paths) => setCompressPaths(paths)}
        onDecompress={handleDecompress}
        onChmod={(entry) => setChmodTarget({ path: entry.path, mode: entry.permissions })}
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
            await refresh(sessionId);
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
            await refresh(sessionId);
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
    </div>
  );
}

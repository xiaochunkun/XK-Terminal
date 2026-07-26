import { useState, useEffect, useRef, useCallback } from 'react';
import { onTransferProgress } from '../../lib/tauri';
import { useTransferStore, type TransferItem } from '../../stores/transferStore';
import { api } from '../../lib/tauri';
import {
  IconUpload,
  IconDownload,
  IconCheckCircle,
  IconAlertCircle,
  IconLoader,
  IconX,
  IconStop,
  IconPause,
  IconPlay,
  IconTrash,
  IconChevronDown,
  IconChevronUp,
} from '../../lib/icons';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
}

function formatSpeed(bytesPerSec: number): string {
  if (bytesPerSec < 1024) return `${Math.round(bytesPerSec)} B/s`;
  if (bytesPerSec < 1024 * 1024) return `${(bytesPerSec / 1024).toFixed(1)} KB/s`;
  if (bytesPerSec < 1024 * 1024 * 1024) return `${(bytesPerSec / (1024 * 1024)).toFixed(1)} MB/s`;
  return `${(bytesPerSec / (1024 * 1024 * 1024)).toFixed(1)} GB/s`;
}

function formatTime(ts: number): string {
  const d = new Date(ts);
  return d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

function elapsed(start: number, end?: number): string {
  const ms = (end ?? Date.now()) - start;
  const s = Math.floor(ms / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  return `${m}m ${s % 60}s`;
}

// ---------------------------------------------------------------------------
// Sub-components
// ---------------------------------------------------------------------------

function StatusIcon({ item }: { item: TransferItem }) {
  if (item.status === 'active') return <IconLoader size={14} className="animate-spin text-primary shrink-0" />;
  if (item.status === 'paused') return <IconPause size={14} className="text-warning shrink-0" />;
  if (item.status === 'done') return <IconCheckCircle size={14} className="text-success shrink-0" />;
  return <IconAlertCircle size={14} className="text-danger shrink-0" />;
}

function DirectionIcon({ dir }: { dir: 'upload' | 'download' }) {
  return dir === 'upload'
    ? <IconUpload size={14} className="text-text3 shrink-0" />
    : <IconDownload size={14} className="text-text3 shrink-0" />;
}

function ProgressBar({ pct, indeterminate }: { pct?: number; indeterminate?: boolean }) {
  if (pct != null && pct >= 0) {
    return (
      <div className="flex items-center gap-2 mt-0.5">
        <div className="flex-1 h-1 bg-bg-hover rounded-full overflow-hidden">
          <div className="h-full bg-primary rounded-full transition-all duration-300" style={{ width: `${pct}%` }} />
        </div>
        <span className="text-[10px] text-text3 tabular-nums shrink-0">{pct}%</span>
      </div>
    );
  }

  if (indeterminate) {
    return (
      <div className="mt-0.5 h-1 bg-bg-hover rounded-full overflow-hidden">
        <div className="h-full w-1/3 bg-primary rounded-full animate-indeterminate" />
      </div>
    );
  }

  return null;
}

function TransferRow({
  item,
  sessionId,
}: {
  item: TransferItem;
  sessionId: string;
}) {
  const removeTransfer = useTransferStore((s) => s.removeTransfer);
  const updateTransfer = useTransferStore((s) => s.updateTransfer);

  const hasBytesTotal = !!item.bytesTotal && item.bytesTotal > 0;

  // ── 模拟进度（自适应文件大小，用于 SFTP 缓冲场景） ──
  const [simPct, setSimPct] = useState(0);
  useEffect(() => {
    if (item.status !== 'active' || !hasBytesTotal) return;
    const start = Date.now();
    const estimatedSec = Math.max(2, (item.bytesTotal ?? 0) / (8 * 1024 * 1024));
    const tau = estimatedSec / 3;
    const timer = setInterval(() => {
      const sec = (Date.now() - start) / 1000;
      setSimPct(Math.min(95, Math.round(95 * (1 - Math.exp(-sec / tau)))));
    }, 200);
    return () => clearInterval(timer);
  }, [item.status, item.bytesTotal, hasBytesTotal]);

  // ── 完成闪现 100% ──
  const [flashDone, setFlashDone] = useState(false);
  const prevStatusRef = useRef(item.status);
  useEffect(() => {
    if (prevStatusRef.current === 'active' && item.status === 'done' && hasBytesTotal) {
      setFlashDone(true);
      const t = setTimeout(() => setFlashDone(false), 600);
      prevStatusRef.current = item.status;
      return () => clearTimeout(t);
    }
    prevStatusRef.current = item.status;
  }, [item.status, hasBytesTotal]);

  // ── 有效百分比：优先使用真实进度，无真实进度时回退到模拟值 ──
  const effectivePct = useCallback(() => {
    if (flashDone) return 100;
    if (!hasBytesTotal) return 0;
    const realPct = Math.round((item.bytesDone ?? 0) / (item.bytesTotal ?? 1) * 100);
    const hasGradualProgress = realPct > 0 && realPct < 100;
    return hasGradualProgress ? realPct : simPct;
  }, [flashDone, hasBytesTotal, item.bytesDone, item.bytesTotal, simPct])();

  // ── 速度计算 ──
  const [elapsedNow, setElapsedNow] = useState(Date.now());
  useEffect(() => {
    if (item.status !== 'active') return;
    const t = setInterval(() => setElapsedNow(Date.now()), 500);
    return () => clearInterval(t);
  }, [item.status]);

  const speedStr = (() => {
    const total = item.bytesTotal ?? 0;
    if (total <= 0) return '';
    if (item.status === 'done') {
      const dur = ((item.completedAt ?? elapsedNow) - item.startedAt) / 1000;
      return dur > 0 ? formatSpeed(total / dur) : '';
    }
    if (item.status === 'active') {
      const sec = (elapsedNow - item.startedAt) / 1000;
      if (sec < 0.5) return '';
      const done = (effectivePct / 100) * total;
      return formatSpeed(done / sec);
    }
    return '';
  })();

  const detail = (() => {
    if (item.status === 'error') return item.error ?? '传输失败';
    if (flashDone) {
      return `${formatBytes(item.bytesTotal ?? 0)} / ${formatBytes(item.bytesTotal ?? 0)}`;
    }
    if (item.status === 'done') {
      const parts = [`完成 · ${elapsed(item.startedAt, item.completedAt)}`];
      if (speedStr) parts.push(speedStr);
      if (item.bytesTotal) parts.push(formatBytes(item.bytesTotal));
      return parts.join(' · ');
    }
    if (item.status === 'paused') {
      const parts = ['已暂停'];
      if (hasBytesTotal) parts.push(`${formatBytes(item.bytesDone ?? 0)} / ${formatBytes(item.bytesTotal ?? 0)}`);
      return parts.join(' · ');
    }
    // active
    if (item.filesTotal && item.filesTotal > 1) {
      const byteStr = item.bytesTotal
        ? `${formatBytes(item.bytesDone ?? 0)} / ${formatBytes(item.bytesTotal)}`
        : '';
      return `${item.filesDone ?? 0}/${item.filesTotal} 个文件${byteStr ? ' · ' + byteStr : ''}`;
    }
    // 单文件：用 effectivePct 估算字节数
    if (hasBytesTotal) {
      const estimatedDone = Math.round((effectivePct / 100) * (item.bytesTotal ?? 0));
      const parts = [`${formatBytes(estimatedDone)} / ${formatBytes(item.bytesTotal ?? 0)}`];
      if (speedStr) parts.push(speedStr);
      return parts.join(' · ');
    }
    return elapsed(item.startedAt);
  })();

  // 是否显示进度条
  const showBar = item.status === 'active' || item.status === 'paused' || flashDone;

  return (
    <div className="group flex items-start gap-1.5 px-2 py-1 hover:bg-bg-hover/50 text-xs">
      <DirectionIcon dir={item.direction} />
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-1">
          <StatusIcon item={flashDone ? { ...item, status: 'active' } : item} />
          <span className="truncate text-text" title={item.fileName}>{item.fileName}</span>
        </div>
        <div className="text-text3 text-[10px] truncate" title={detail}>{detail}</div>
        <ProgressBar
          pct={showBar && hasBytesTotal ? effectivePct : undefined}
          indeterminate={showBar && !hasBytesTotal}
        />
      </div>
      <span className="text-[10px] text-text3 shrink-0 tabular-nums">{formatTime(item.startedAt)}</span>
      {(item.status === 'active' || item.status === 'paused') && !flashDone && (
        <div className="flex items-center gap-0.5 shrink-0">
          {item.status === 'active' ? (
            <button
              onClick={() => {
                api.transferPause(item.id).catch(() => {});
                updateTransfer(sessionId, item.id, { status: 'paused' });
              }}
              className="opacity-0 group-hover:opacity-100 p-0.5 rounded hover:bg-bg-hover text-text3 hover:text-warning shrink-0"
              title="暂停传输"
            >
              <IconPause size={12} />
            </button>
          ) : (
            <button
              onClick={() => {
                api.transferResume(item.id).catch(() => {});
                updateTransfer(sessionId, item.id, { status: 'active' });
              }}
              className="opacity-0 group-hover:opacity-100 p-0.5 rounded hover:bg-bg-hover text-text3 hover:text-primary shrink-0"
              title="恢复传输"
            >
              <IconPlay size={12} />
            </button>
          )}
          <button
            onClick={() => {
              api.transferCancel(item.id).catch(() => {});
              updateTransfer(sessionId, item.id, { status: 'error', error: '已取消', completedAt: Date.now() });
            }}
            className="opacity-0 group-hover:opacity-100 p-0.5 rounded hover:bg-bg-hover text-text3 hover:text-danger shrink-0"
            title="取消传输"
          >
            <IconStop size={12} />
          </button>
        </div>
      )}
      {item.status !== 'active' && item.status !== 'paused' && !flashDone && (
        <button
          onClick={() => removeTransfer(sessionId, item.id)}
          className="opacity-0 group-hover:opacity-100 p-0.5 rounded hover:bg-bg-hover text-text3 hover:text-text shrink-0"
          title="移除"
        >
          <IconX size={12} />
        </button>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Main component
// ---------------------------------------------------------------------------

const EMPTY_LIST: TransferItem[] = [];

interface TransferPanelProps {
  sessionId: string;
}

export default function TransferPanel({ sessionId }: TransferPanelProps) {
  const items = useTransferStore((s) => s.transfers[sessionId] ?? EMPTY_LIST);
  const updateTransfer = useTransferStore((s) => s.updateTransfer);
  const clearCompleted = useTransferStore((s) => s.clearCompleted);
  const [expanded, setExpanded] = useState(true);
  const listRef = useRef<HTMLDivElement>(null);

  // 监听 Rust transfer:progress 事件 → 更新传输进度
  useEffect(() => {
    const unlisten = onTransferProgress((payload) => {
      const list = useTransferStore.getState().transfers[sessionId] ?? [];
      if (payload.session_id !== sessionId) return;

      // 匹配逻辑：优先按 transfer_id 精确匹配；
      // 无 transfer_id 的旧事件回退到文件名/目录任务启发式
      const isRunning = (t: TransferItem) => t.status === 'active' || t.status === 'paused';
      const match =
        (payload.transfer_id
          ? list.find((t) => t.id === payload.transfer_id)
          : null) ??
        (payload.files_total === 1
          ? list.find((t) => isRunning(t) && t.fileName === payload.file_name)
          : null) ??
        list.find((t) => isRunning(t) && t.filesTotal && t.filesTotal > 1);
      if (!match) return;

      const done = payload.files_done >= payload.files_total;
      // 单文件传输的完成状态由前端 await 后设置，避免竞态；目录传输由事件设置
      const isDir = payload.files_total > 1;
      updateTransfer(sessionId, match.id, {
        fileName: done ? match.fileName : payload.file_name,
        filesDone: payload.files_done,
        filesTotal: payload.files_total,
        bytesDone: payload.bytes_done,
        // 不用事件的 0 覆盖前端已设置的 bytesTotal（下载时前端从 entry.size 设置）
        ...(payload.bytes_total > 0 ? { bytesTotal: payload.bytes_total } : {}),
        ...(done && isDir ? { status: 'done', completedAt: Date.now() } : {}),
      });
    });
    return () => { unlisten.then((fn) => fn()); };
  }, [sessionId, updateTransfer]);

  // 新传输项加入时自动展开并滚动到底部
  useEffect(() => {
    if (items.some((t) => t.status === 'active' || t.status === 'paused')) {
      setExpanded(true);
    }
    if (listRef.current) {
      listRef.current.scrollTop = listRef.current.scrollHeight;
    }
  }, [items.length]); // eslint-disable-line react-hooks/exhaustive-deps

  if (items.length === 0) return null;

  const activeCount = items.filter((t) => t.status === 'active' || t.status === 'paused').length;
  const doneCount = items.filter((t) => t.status !== 'active' && t.status !== 'paused').length;

  return (
    <div className="border-t border-border bg-bg-surface">
      {/* 标题栏 */}
      <div
        className="flex items-center justify-between px-2 py-1 cursor-pointer select-none hover:bg-bg-hover/50"
        onClick={() => setExpanded(!expanded)}
      >
        <div className="flex items-center gap-1.5 text-xs text-text2">
          {expanded ? <IconChevronDown size={14} /> : <IconChevronUp size={14} />}
          <span>传输列表</span>
          {activeCount > 0 && (
            <span className="px-1.5 py-0.5 rounded-full bg-primary/15 text-primary text-[10px] font-medium">
              {activeCount} 进行中
            </span>
          )}
          {doneCount > 0 && (
            <span className="text-[10px] text-text3">{doneCount} 已完成</span>
          )}
        </div>
        <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
          {doneCount > 0 && (
            <button
              onClick={() => clearCompleted(sessionId)}
              className="p-0.5 rounded hover:bg-bg-hover text-text3 hover:text-text"
              title="清除已完成"
            >
              <IconTrash size={14} />
            </button>
          )}
        </div>
      </div>

      {/* 传输列表 */}
      {expanded && (
        <div ref={listRef} className="max-h-40 overflow-y-auto divide-y divide-border/50">
          {items.map((item) => (
            <TransferRow key={item.id} item={item} sessionId={sessionId} />
          ))}
        </div>
      )}
    </div>
  );
}

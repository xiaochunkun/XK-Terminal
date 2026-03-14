import { useCallback, useEffect, useRef, useState, type MouseEvent } from 'react';
import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import { WebLinksAddon } from '@xterm/addon-web-links';
import '@xterm/xterm/css/xterm.css';
import { api } from '../../lib/tauri';
import { terminalActionRegistry, useTerminal } from '../../hooks/useTerminal';
import { useSessionStore } from '../../stores/sessionStore';
import { useSettingsStore } from '../../stores/settingsStore';
import { useToastStore } from '../../stores/toastStore';
import {
  IconCheckAll,
  IconClipboard,
  IconCopy,
  IconRefresh,
  IconTerminal,
} from '../../lib/icons';
import { readClipboardText, writeClipboardText } from '../../lib/clipboard';
import ContextMenu, { type ContextMenuItem } from '../shared/ContextMenu';

// ---------------------------------------------------------------------------
// Catppuccin Mocha xterm.js theme
// ---------------------------------------------------------------------------

const catppuccinTheme = {
  background: '#1e1e2e',
  foreground: '#cdd6f4',
  cursor: '#f5e0dc',
  cursorAccent: '#1e1e2e',
  selectionBackground: '#585b7066',
  selectionForeground: '#cdd6f4',
  // ANSI Normal
  black: '#45475a',
  red: '#f38ba8',
  green: '#a6e3a1',
  yellow: '#f9e2af',
  blue: '#89b4fa',
  magenta: '#f5c2e7',
  cyan: '#94e2d5',
  white: '#bac2de',
  // ANSI Bright
  brightBlack: '#585b70',
  brightRed: '#f38ba8',
  brightGreen: '#a6e3a1',
  brightYellow: '#f9e2af',
  brightBlue: '#89b4fa',
  brightMagenta: '#f5c2e7',
  brightCyan: '#94e2d5',
  brightWhite: '#a6adc8',
};

// ---------------------------------------------------------------------------
// TerminalPane
// ---------------------------------------------------------------------------

interface TerminalPaneProps {
  sessionId: string;
  /** 当前标签页是否处于活跃（可见）状态 */
  active: boolean;
}

export default function TerminalPane({ sessionId, active }: TerminalPaneProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const termRef = useRef<Terminal | null>(null);
  const fitRef = useRef<FitAddon | null>(null);
  const fontSize = useSettingsStore((s) => s.settings.terminal_font_size);
  const showToast = useToastStore((s) => s.show);
  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number } | null>(null);

  // 注册到全局终端注册表
  useTerminal(sessionId, termRef);

  const writeToTargets = useCallback(
    async (text: string) => {
      const bytes = Array.from(new TextEncoder().encode(text));
      const { broadcastMode, sessions } = useSessionStore.getState();
      const targetIds = new Set<string>([sessionId]);

      if (broadcastMode) {
        for (const [otherId, info] of Object.entries(sessions)) {
          if (otherId !== sessionId && info.state === 'connected') {
            targetIds.add(otherId);
          }
        }
      }

      const results = await Promise.allSettled(
        Array.from(targetIds).map(async (targetId) => {
          await api.sessionWrite(targetId, bytes);
        }),
      );

      const rejected = results.find((result) => result.status === 'rejected');
      if (rejected?.status === 'rejected') {
        throw rejected.reason;
      }
    },
    [sessionId],
  );

  const handleCopySelection = useCallback(async () => {
    const selection = termRef.current?.getSelection() ?? '';
    if (!selection) return;

    try {
      await writeClipboardText(selection);
    } catch {
      showToast({ type: 'error', message: '复制终端选中内容失败' });
    }
  }, [showToast]);

  const handlePaste = useCallback(async () => {
    try {
      const text = await readClipboardText();
      if (!text) return;
      await writeToTargets(text);
      termRef.current?.focus();
    } catch {
      showToast({ type: 'error', message: '读取剪贴板失败，无法粘贴到终端' });
    }
  }, [showToast, writeToTargets]);

  const handleSendControl = useCallback(
    async (control: string, actionName: string) => {
      try {
        await writeToTargets(control);
        termRef.current?.focus();
      } catch {
        showToast({ type: 'error', message: `${actionName} 发送失败` });
      }
    },
    [showToast, writeToTargets],
  );

  const handleRefit = useCallback(() => {
    const term = termRef.current;
    const fit = fitRef.current;
    if (!term || !fit) return;

    fit.fit();
    const { cols, rows } = term;
    api.sessionResize(sessionId, cols, rows).catch(() => {
      showToast({ type: 'error', message: '终端重新适配失败' });
    });
    term.focus();
  }, [sessionId, showToast]);

  const handleContextMenu = useCallback((event: MouseEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    setCtxMenu({ x: event.clientX, y: event.clientY });
  }, []);

  useEffect(() => {
    terminalActionRegistry.set(sessionId, { refit: handleRefit });
    return () => {
      terminalActionRegistry.delete(sessionId);
    };
  }, [handleRefit, sessionId]);

  // 初始化 xterm.js 实例
  useEffect(() => {
    if (!containerRef.current) return;

    const initialFontSize = useSettingsStore.getState().settings.terminal_font_size || 14;
    const term = new Terminal({
      theme: catppuccinTheme,
      fontFamily: "'Cascadia Code', Consolas, 'Courier New', monospace",
      fontSize: initialFontSize,
      lineHeight: 1.2,
      cursorBlink: true,
      cursorStyle: 'bar',
      allowProposedApi: true,
      scrollback: 10000,
    });

    const fitAddon = new FitAddon();
    const webLinksAddon = new WebLinksAddon();

    term.loadAddon(fitAddon);
    term.loadAddon(webLinksAddon);
    term.open(containerRef.current);

    // 初次 fit
    requestAnimationFrame(() => fitAddon.fit());

    termRef.current = term;
    fitRef.current = fitAddon;

    // 用户输入 → 后端（广播模式下同步到所有其他活跃终端）
    const onDataDisposable = term.onData((data) => {
      const bytes = Array.from(new TextEncoder().encode(data));
      api.sessionWrite(sessionId, bytes).catch(console.error);

      // 广播模式：写入所有其他活跃会话
      const { broadcastMode, sessions } = useSessionStore.getState();
      if (broadcastMode) {
        for (const [otherId, info] of Object.entries(sessions)) {
          if (otherId !== sessionId && info.state === 'connected') {
            api.sessionWrite(otherId, bytes).catch(console.error);
          }
        }
      }
    });

    // 容器尺寸变化 → fit → resize 后端
    const resizeObserver = new ResizeObserver(() => {
      if (!fitRef.current) return;
      fitRef.current.fit();
      const { cols, rows } = term;
      api.sessionResize(sessionId, cols, rows).catch(console.error);
    });
    resizeObserver.observe(containerRef.current);

    return () => {
      onDataDisposable.dispose();
      resizeObserver.disconnect();
      term.dispose();
      termRef.current = null;
      fitRef.current = null;
    };
  }, [sessionId]);

  // 字体大小变化时动态更新
  useEffect(() => {
    const term = termRef.current;
    const fit = fitRef.current;
    if (!term || !fit) return;
    term.options.fontSize = fontSize;
    requestAnimationFrame(() => {
      fit.fit();
      const { cols, rows } = term;
      api.sessionResize(sessionId, cols, rows).catch(console.error);
    });
  }, [fontSize, sessionId]);

  // 当标签页切换回来时重新 fit（容器大小可能变了）
  useEffect(() => {
    if (active && fitRef.current) {
      requestAnimationFrame(() => {
        fitRef.current?.fit();
      });
    }
  }, [active]);

  const hasSelection = !!termRef.current?.getSelection();
  const ctxItems: ContextMenuItem[] = ctxMenu
    ? [
        {
          label: '复制选中内容',
          icon: IconCopy,
          onClick: () => {
            void handleCopySelection();
          },
          disabled: !hasSelection,
        },
        {
          label: '粘贴到终端',
          icon: IconClipboard,
          onClick: () => {
            void handlePaste();
          },
        },
        { label: '', onClick: () => {}, separator: true },
        {
          label: '全选终端内容',
          icon: IconCheckAll,
          onClick: () => {
            termRef.current?.selectAll();
            termRef.current?.focus();
          },
        },
        {
          label: '清空选区',
          onClick: () => {
            termRef.current?.clearSelection();
            termRef.current?.focus();
          },
          disabled: !hasSelection,
        },
        { label: '', onClick: () => {}, separator: true },
        {
          label: '发送 Ctrl+C',
          icon: IconTerminal,
          onClick: () => {
            void handleSendControl('\u0003', 'Ctrl+C');
          },
        },
        {
          label: '发送 Ctrl+L（清屏）',
          icon: IconRefresh,
          onClick: () => {
            void handleSendControl('\u000c', 'Ctrl+L');
          },
        },
        {
          label: '重新适配终端',
          icon: IconRefresh,
          onClick: handleRefit,
        },
      ]
    : [];

  return (
    <>
      <div
        ref={containerRef}
        className="w-full h-full"
        style={{ display: active ? 'block' : 'none' }}
        onContextMenu={handleContextMenu}
      />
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

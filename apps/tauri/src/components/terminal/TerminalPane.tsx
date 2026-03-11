import { useEffect, useRef } from 'react';
import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import { WebLinksAddon } from '@xterm/addon-web-links';
import '@xterm/xterm/css/xterm.css';
import { api } from '../../lib/tauri';
import { useTerminal } from '../../hooks/useTerminal';
import { useSessionStore } from '../../stores/sessionStore';
import { useSettingsStore } from '../../stores/settingsStore';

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
  const fontSize = useSettingsStore((s) => s.settings.font_size);

  // 注册到全局终端注册表
  useTerminal(sessionId, termRef);

  // 初始化 xterm.js 实例
  useEffect(() => {
    if (!containerRef.current) return;

    const initialFontSize = useSettingsStore.getState().settings.font_size || 14;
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

  return (
    <div
      ref={containerRef}
      className="w-full h-full"
      style={{ display: active ? 'block' : 'none' }}
    />
  );
}

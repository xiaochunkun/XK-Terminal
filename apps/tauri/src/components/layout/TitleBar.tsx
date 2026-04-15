import { useEffect, useState } from 'react';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { IconMinimize, IconMaximize, IconClose, IconTerminal, IconSearch } from '../../lib/icons';
import { useUiStore } from '../../stores/uiStore';

const appWindow = getCurrentWindow();

function RestoreIcon({ size, className }: { size: number; className?: string }) {
  return (
    <svg viewBox="0 0 12 12" width={size} height={size} className={className} fill="none">
      <rect x="3.5" y="3.5" width="7" height="7" rx="1" stroke="currentColor" strokeWidth={1} />
      <path d="M3.5 8.5h-1a1 1 0 0 1-1-1v-5a1 1 0 0 1 1-1h5a1 1 0 0 1 1 1v1" stroke="currentColor" strokeWidth={1} />
    </svg>
  );
}

export default function TitleBar() {
  const [maximized, setMaximized] = useState(false);
  const setCommandPaletteOpen = useUiStore((s) => s.setCommandPaletteOpen);

  useEffect(() => {
    appWindow.isMaximized().then(setMaximized);
    const unlisten = appWindow.onResized(async () => {
      setMaximized(await appWindow.isMaximized());
    });
    return () => { unlisten.then((fn) => fn()); };
  }, []);

  return (
    <header
      className="flex items-center justify-between shrink-0 bg-bg-deep border-b border-border select-none"
      style={{ height: 'var(--titlebar-height)', WebkitAppRegion: 'drag' } as React.CSSProperties}
    >
      {/* Left: Logo + Title */}
      <div className="flex items-center gap-2 pl-3">
        <IconTerminal size={16} className="text-primary" />
        <span className="text-text2 text-sm font-medium">XK-Terminal</span>
      </div>

      {/* Center spacer (draggable) */}
      <div className="flex-1" />

      {/* Right: Search + Window Controls (no-drag) */}
      <div
        className="flex items-center h-full"
        style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
      >
        {/* Search button */}
        <button
          onClick={() => setCommandPaletteOpen(true)}
          className="h-full px-3 flex items-center gap-1.5 text-text3 hover:text-text2 hover:bg-bg-surface transition-colors duration-ui"
          title="搜索 (Ctrl+K)"
        >
          <IconSearch size={13} />
          <span className="text-[11px] hidden sm:inline">搜索</span>
        </button>

        <button
          onClick={() => appWindow.minimize()}
          className="h-full w-[46px] flex items-center justify-center hover:bg-bg-hover transition-colors duration-fast"
          aria-label="Minimize"
        >
          <IconMinimize size={12} className="text-text2" />
        </button>
        <button
          onClick={() => appWindow.toggleMaximize()}
          className="h-full w-[46px] flex items-center justify-center hover:bg-bg-hover transition-colors duration-fast"
          aria-label={maximized ? 'Restore' : 'Maximize'}
        >
          {maximized
            ? <RestoreIcon size={12} className="text-text2" />
            : <IconMaximize size={12} className="text-text2" />
          }
        </button>
        <button
          onClick={() => appWindow.close()}
          className="h-full w-[46px] flex items-center justify-center hover:bg-danger/80 transition-colors duration-fast"
          aria-label="Close"
        >
          <IconClose size={12} className="text-text2" />
        </button>
      </div>
    </header>
  );
}

import { useEffect } from 'react';

function isBrowserShortcut(event: KeyboardEvent): boolean {
  const key = event.key.toLowerCase();
  const ctrlOrMeta = event.ctrlKey || event.metaKey;

  if (event.key === 'F5' || event.key === 'BrowserBack' || event.key === 'BrowserForward') {
    return true;
  }

  if (event.altKey && !ctrlOrMeta && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
    return true;
  }

  if (!ctrlOrMeta) {
    return false;
  }

  if (key === 'r' || key === 'p' || key === 's' || key === 'o' || key === 'l' || key === 'u') {
    return true;
  }

  if (key === 'f' || key === 'g' || key === 'j' || key === 'h') {
    return true;
  }

  if (key === '=' || key === '+' || key === '-' || key === '0') {
    return true;
  }

  if (event.shiftKey && (key === 'i' || key === 'j' || key === 'c' || key === 'n')) {
    return true;
  }

  return false;
}

/**
 * 全局屏蔽浏览器默认交互，让 WebView 更接近原生工具窗口。
 *
 * 设计原则：
 * - 保留应用自己的快捷键和终端内快捷键。
 * - 保留 F12，方便开发调试。
 * - 仅拦截浏览器级默认行为，例如刷新、打印、缩放、历史导航和默认右键菜单。
 */
export function useBrowserGuard() {
  useEffect(() => {
    const handleContextMenu = (event: MouseEvent) => {
      event.preventDefault();
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'F12') {
        return;
      }

      if (isBrowserShortcut(event)) {
        event.preventDefault();
      }
    };

    const handleWheel = (event: WheelEvent) => {
      if (event.ctrlKey || event.metaKey) {
        event.preventDefault();
      }
    };

    window.addEventListener('contextmenu', handleContextMenu);
    window.addEventListener('keydown', handleKeyDown, true);
    window.addEventListener('wheel', handleWheel, { passive: false });

    return () => {
      window.removeEventListener('contextmenu', handleContextMenu);
      window.removeEventListener('keydown', handleKeyDown, true);
      window.removeEventListener('wheel', handleWheel);
    };
  }, []);
}

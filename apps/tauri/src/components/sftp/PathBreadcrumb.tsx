import { useState, useRef, useEffect, useCallback } from 'react';
import { IconChevronRight, IconHome } from '../../lib/icons';
import { useSettingsStore } from '../../stores/settingsStore';

interface PathBreadcrumbProps {
  currentPath: string;
  onNavigate: (path: string) => void;
}

/** 将路径拆分为 [{ label, fullPath }] 段 */
function splitPath(path: string): { label: string; fullPath: string }[] {
  const segments: { label: string; fullPath: string }[] = [
    { label: '/', fullPath: '/' },
  ];
  if (path === '/' || !path) return segments;

  const parts = path.replace(/^\//, '').replace(/\/$/, '').split('/');
  let acc = '';
  for (const part of parts) {
    acc += '/' + part;
    segments.push({ label: part, fullPath: acc });
  }
  return segments;
}

export default function PathBreadcrumb({ currentPath, onNavigate }: PathBreadcrumbProps) {
  const [editing, setEditing] = useState(false);
  const [inputValue, setInputValue] = useState(currentPath);
  const inputRef = useRef<HTMLInputElement>(null);

  const fontSz = useSettingsStore((s) => s.settings.font_size);
  const scale = (fontSz || 14) / 14;
  const barH = Math.round(32 * scale);
  const homeIconSz = Math.round(12 * scale);
  const chevronSz = Math.round(10 * scale);
  const inputH = Math.round(24 * scale);

  // 同步外部路径变化
  useEffect(() => {
    setInputValue(currentPath);
  }, [currentPath]);

  // 进入编辑模式时自动聚焦并选中
  useEffect(() => {
    if (editing && inputRef.current) {
      inputRef.current.focus();
      inputRef.current.select();
    }
  }, [editing]);

  const handleSubmit = useCallback(() => {
    const trimmed = inputValue.trim();
    if (trimmed && trimmed !== currentPath) {
      onNavigate(trimmed.startsWith('/') ? trimmed : '/' + trimmed);
    }
    setEditing(false);
  }, [inputValue, currentPath, onNavigate]);

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === 'Enter') {
        handleSubmit();
      } else if (e.key === 'Escape') {
        setInputValue(currentPath);
        setEditing(false);
      }
    },
    [handleSubmit, currentPath],
  );

  const segments = splitPath(currentPath);

  if (editing) {
    return (
      <div className="flex items-center px-2 bg-bg-surface border-b border-border" style={{ height: barH }}>
        <input
          ref={inputRef}
          type="text"
          value={inputValue}
          onChange={(e) => setInputValue(e.target.value)}
          onBlur={handleSubmit}
          onKeyDown={handleKeyDown}
          style={{ height: inputH }}
          className="flex-1 px-2 text-xs text-text bg-bg-deep border border-border
            rounded-sm outline-none focus:border-primary/60"
          spellCheck={false}
        />
      </div>
    );
  }

  return (
    <div
      className="flex items-center px-2 bg-bg-surface border-b border-border
        overflow-x-auto cursor-text gap-0.5"
      style={{ height: barH }}
      onClick={(e) => {
        // 点击空白区域进入编辑模式
        if (e.target === e.currentTarget) setEditing(true);
      }}
    >
      {segments.map((seg, i) => {
        const isLast = i === segments.length - 1;
        return (
          <span key={seg.fullPath} className="flex items-center shrink-0">
            <button
              onClick={(e) => {
                e.stopPropagation();
                if (!isLast) onNavigate(seg.fullPath);
              }}
              className={`px-1 py-0.5 rounded-xs text-xs transition-colors
                ${isLast
                  ? 'text-text font-medium cursor-default'
                  : 'text-text3 hover:text-text hover:bg-bg-hover cursor-pointer'
                }`}
            >
              {i === 0 ? <IconHome size={homeIconSz} /> : seg.label}
            </button>
            {!isLast && (
              <IconChevronRight size={chevronSz} className="text-text3 shrink-0 mx-0.5" />
            )}
          </span>
        );
      })}
    </div>
  );
}

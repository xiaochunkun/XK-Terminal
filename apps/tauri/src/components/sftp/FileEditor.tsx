import { useEffect, useState, useCallback, useRef } from 'react';
import Editor, { type OnMount } from '@monaco-editor/react';
import { api } from '../../lib/tauri';
import { useToastStore } from '../../stores/toastStore';
import { useSettingsStore } from '../../stores/settingsStore';
import { IconLoader, IconX } from '../../lib/icons';
import ConfirmDialog from '../shared/ConfirmDialog';

// ---------------------------------------------------------------------------
// Language detection
// ---------------------------------------------------------------------------

const LANG_MAP: Record<string, string> = {
  js: 'javascript',
  jsx: 'javascript',
  ts: 'typescript',
  tsx: 'typescript',
  py: 'python',
  rs: 'rust',
  go: 'go',
  rb: 'ruby',
  php: 'php',
  java: 'java',
  c: 'c',
  cpp: 'cpp',
  h: 'c',
  cs: 'csharp',
  json: 'json',
  yaml: 'yaml',
  yml: 'yaml',
  xml: 'xml',
  html: 'html',
  css: 'css',
  scss: 'scss',
  less: 'less',
  md: 'markdown',
  sql: 'sql',
  sh: 'shell',
  bash: 'shell',
  zsh: 'shell',
  ps1: 'powershell',
  bat: 'bat',
  cmd: 'bat',
  dockerfile: 'dockerfile',
  toml: 'ini',
  ini: 'ini',
  conf: 'ini',
  env: 'ini',
  lua: 'lua',
  swift: 'swift',
  kt: 'kotlin',
  dart: 'dart',
  r: 'r',
};

function detectLanguage(fileName: string): string {
  const lower = fileName.toLowerCase();
  if (lower === 'dockerfile') return 'dockerfile';
  if (lower === 'makefile') return 'makefile';
  const ext = lower.split('.').pop() ?? '';
  return LANG_MAP[ext] ?? 'plaintext';
}

// ---------------------------------------------------------------------------
// Props
// ---------------------------------------------------------------------------

interface FileEditorProps {
  sessionId: string;
  filePath: string;
  fileName: string;
  onClose: () => void;
  /** 未保存状态变化时通知父组件（用于标签栏圆点与关闭确认） */
  onModifiedChange?: (modified: boolean) => void;
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export default function FileEditor({ sessionId, filePath, fileName, onClose, onModifiedChange }: FileEditorProps) {
  const showToast = useToastStore((s) => s.show);
  const [content, setContent] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [modified, setModified] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [closeConfirmOpen, setCloseConfirmOpen] = useState(false);
  const editorRef = useRef<Parameters<OnMount>[0] | null>(null);
  // 用 ref 跟踪 saving 状态，避免 Ctrl+S 回调中的闭包过时问题
  const savingRef = useRef(false);

  // 加载远程文件内容
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);

    api.fileRead(sessionId, filePath)
      .then((text) => {
        if (!cancelled) {
          setContent(text);
          setModified(false);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : String(err));
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => { cancelled = true; };
  }, [sessionId, filePath]);

  // 向父组件同步未保存状态
  useEffect(() => {
    onModifiedChange?.(modified);
  }, [modified, onModifiedChange]);

  // 保存：直接从 Monaco editor 实例读取最新内容，不依赖 React state，
  // 避免 onChange → setContent → re-render 之间的异步延迟导致内容不同步。
  const handleSave = useCallback(async () => {
    if (savingRef.current) return;
    const editorContent = editorRef.current?.getValue();
    if (editorContent === undefined || editorContent === null) return;

    savingRef.current = true;
    setSaving(true);
    try {
      await api.fileWrite(sessionId, filePath, editorContent);
      setContent(editorContent);
      setModified(false);
      showToast({ type: 'success', message: `已保存: ${fileName}` });
    } catch (err) {
      showToast({ type: 'error', message: `保存失败: ${err instanceof Error ? err.message : String(err)}` });
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }, [sessionId, filePath, fileName, showToast]);

  // 关闭前检查
  const handleClose = useCallback(() => {
    if (modified) {
      setCloseConfirmOpen(true);
      return;
    }
    onClose();
  }, [modified, onClose]);

  // Monaco 挂载后注册 Ctrl+S
  // 使用 handleSaveRef 始终指向最新的 handleSave，避免闭包过时
  const handleSaveRef = useRef(handleSave);
  handleSaveRef.current = handleSave;

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const handleEditorMount: OnMount = useCallback((editor: any) => {
    editorRef.current = editor;
    editor.addCommand(
      // Monaco KeyMod.CtrlCmd | Monaco KeyCode.KeyS
      // eslint-disable-next-line no-bitwise
      2048 | 49, // CtrlCmd = 2048, KeyS = 49
      () => { handleSaveRef.current(); },
    );
  }, []); // 空依赖：onMount 只执行一次，通过 ref 获取最新 handleSave

  // ----- 渲染 -----

  if (loading) {
    return (
      <div className="flex-1 flex items-center justify-center text-text3">
        <IconLoader size={20} className="animate-spin mr-2" />
        <span className="text-sm">正在加载文件...</span>
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center text-text3 gap-2">
        <span className="text-sm text-danger">加载失败: {error}</span>
        <button
          onClick={onClose}
          className="text-xs text-text3 hover:text-text underline"
        >
          返回文件列表
        </button>
      </div>
    );
  }

  return (
    <>
      <div className="flex flex-col h-full">
        {/* 标题栏 */}
        <div className="flex items-center h-8 px-2 bg-bg-surface border-b border-border shrink-0 gap-2">
          <span className="text-xs text-text2 truncate flex-1">
            {filePath}
            {modified && <span className="text-warning ml-1">●</span>}
          </span>
          <button
            onClick={handleSave}
            disabled={!modified || saving}
            className={`text-xs px-2 py-0.5 rounded transition-colors
              ${modified && !saving
                ? 'bg-primary text-white hover:bg-primary/80'
                : 'text-text3 cursor-not-allowed'
              }`}
          >
            {saving ? '保存中...' : '保存'}
          </button>
          <button
            onClick={handleClose}
            className="text-text3 hover:text-text transition-colors p-0.5"
            title="关闭编辑器"
          >
            <IconX size={14} />
          </button>
        </div>

        {/* Monaco Editor */}
        <div className="flex-1 min-h-0">
          <Editor
            height="100%"
            defaultLanguage={detectLanguage(fileName)}
            value={content ?? ''}
            onChange={(val: string | undefined) => { setContent(val ?? ''); setModified(true); }}
            onMount={handleEditorMount}
            theme="vs-dark"
            options={{
              fontSize: useSettingsStore.getState().settings.font_size || 14,
              fontFamily: 'Cascadia Code, JetBrains Mono, Consolas, monospace',
              minimap: { enabled: false },
              wordWrap: 'on',
              scrollBeyondLastLine: false,
              automaticLayout: true,
              tabSize: 2,
              renderWhitespace: 'selection',
            }}
          />
        </div>
      </div>
      {closeConfirmOpen && (
        <ConfirmDialog
          title="关闭编辑器"
          message="文件有未保存的修改，确定关闭吗？"
          confirmLabel="关闭"
          onConfirm={() => {
            setCloseConfirmOpen(false);
            onClose();
          }}
          onCancel={() => setCloseConfirmOpen(false)}
        />
      )}
    </>
  );
}

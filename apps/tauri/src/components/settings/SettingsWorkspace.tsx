import { useCallback, useEffect, useMemo, useState, type ComponentType, type Dispatch, type ReactNode, type SetStateAction } from 'react';
import { useSettingsStore } from '../../stores/settingsStore';
import type { AiConfig, AppSettings } from '../../lib/tauri';
import {
  DEFAULT_AI_TOOL_APPROVAL_DENYLIST,
  isValidRegexPattern,
  sanitizeDenylist,
  type AiToolPermissionMode,
} from '../../lib/aiToolPolicy';
import { useToastStore } from '../../stores/toastStore';
import { api } from '../../lib/tauri';
import {
  SHORTCUT_DEFINITIONS,
  getConflictMap,
  getDisplayShortcut,
  getEssentialShortcutHints,
  getShortcutDefinition,
  normalizeShortcutOverrides,
  resolveShortcutBindings,
  shortcutFromEvent,
  type ShortcutActionId,
  type ShortcutOverrideMap,
} from '../../lib/shortcuts';
import {
  IconAlertCircle,
  IconCheckCircle,
  IconChevronRight,
  IconCloud,
  IconInfo,
  IconLoader,
  IconLock,
  IconPlus,
  IconRotateCw,
  IconShield,
  IconTerminal,
  IconTrash,
  type IconProps,
} from '../../lib/icons';
import AboutDialog from './AboutDialog';
import { getSettingsSection, SETTINGS_SECTIONS } from './settingsSections';
import { useUiStore } from '../../stores/uiStore';

const permissionModeLabel: Record<AiToolPermissionMode, string> = {
  ask: '每次询问',
  allow_all: '全部允许',
  deny_all: '全部拒绝',
};

function sameStringArray(left: string[], right: string[]): boolean {
  return left.length === right.length && left.every((item, index) => item === right[index]);
}

function sameShortcutOverrideMap(left: ShortcutOverrideMap, right: ShortcutOverrideMap): boolean {
  const leftKeys = Object.keys(left).sort();
  const rightKeys = Object.keys(right).sort();
  if (leftKeys.length !== rightKeys.length) return false;
  return leftKeys.every((key, index) => key === rightKeys[index] && left[key] === right[key]);
}

export default function SettingsWorkspace() {
  const settings = useSettingsStore((s) => s.settings);
  const apiKey = useSettingsStore((s) => s.apiKey);
  const loading = useSettingsStore((s) => s.loading);
  const loadSettings = useSettingsStore((s) => s.loadSettings);
  const saveSettings = useSettingsStore((s) => s.saveSettings);
  const saveApiKey = useSettingsStore((s) => s.saveApiKey);
  const activeSection = useUiStore((s) => s.settingsSection);
  const setSettingsSection = useUiStore((s) => s.setSettingsSection);
  const showToast = useToastStore((s) => s.show);

  const [endpoint, setEndpoint] = useState('');
  const [model, setModel] = useState('');
  const [key, setKey] = useState('');
  const [maxTokens, setMaxTokens] = useState(4096);
  const [temperature, setTemperature] = useState(0.7);
  const [toolMaxRounds, setToolMaxRounds] = useState(12);
  const [aiDebugLogEnabled, setAiDebugLogEnabled] = useState(true);
  const [aiDebugLogMaxKb, setAiDebugLogMaxKb] = useState(64);
  const [toolPermissionMode, setToolPermissionMode] = useState<AiToolPermissionMode>('ask');

  const [denylistInput, setDenylistInput] = useState('');
  const [denylistPatterns, setDenylistPatterns] = useState<string[]>([]);
  const [fontSizeDraft, setFontSizeDraft] = useState(14);
  const [terminalFontSizeDraft, setTerminalFontSizeDraft] = useState(14);
  const [neverAskShortcut, setNeverAskShortcut] = useState(false);
  const [shortcutOverrides, setShortcutOverrides] = useState<ShortcutOverrideMap>({});
  const [recordingShortcutId, setRecordingShortcutId] = useState<ShortcutActionId | null>(null);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<'success' | 'error' | null>(null);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [autostartEnabled, setAutostartEnabled] = useState(false);
  const [autostartLoading, setAutostartLoading] = useState(true);
  const [autostartSaving, setAutostartSaving] = useState(false);

  useEffect(() => {
    void loadSettings();
  }, [loadSettings]);

  useEffect(() => {
    const ai = settings.ai;
    setEndpoint(ai.endpoint);
    setModel(ai.model);
    setMaxTokens(ai.max_tokens);
    setTemperature(ai.temperature);
    setToolMaxRounds(settings.ai_tool_max_rounds);
    setAiDebugLogEnabled(settings.ai_debug_log_enabled);
    setAiDebugLogMaxKb(settings.ai_debug_log_max_kb);
    setToolPermissionMode(settings.ai_tool_permission_mode as AiToolPermissionMode);

    setDenylistPatterns(settings.ai_tool_approval_denylist);
    setFontSizeDraft(settings.font_size);
    setTerminalFontSizeDraft(settings.terminal_font_size);
    setNeverAskShortcut(settings.never_ask_shortcut);
    setShortcutOverrides(settings.shortcut_overrides ?? {});
    setDenylistInput('');
  }, [settings]);

  useEffect(() => {
    setKey(apiKey ?? '');
  }, [apiKey]);

  useEffect(() => {
    let cancelled = false;

    api.getAutostart()
      .then((enabled) => {
        if (!cancelled) {
          setAutostartEnabled(enabled);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          const message = err instanceof Error ? err.message : String(err);
          showToast({ type: 'error', message: `读取开机自启动状态失败: ${message}` });
        }
      })
      .finally(() => {
        if (!cancelled) {
          setAutostartLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [showToast]);

  const normalizedEndpoint = endpoint.trim();
  const normalizedModel = model.trim();
  const normalizedDenylist = useMemo(() => sanitizeDenylist(denylistPatterns), [denylistPatterns]);
  const normalizedFontSize = Math.max(10, Math.min(32, Math.round(fontSizeDraft)));
  const normalizedTerminalFontSize = Math.max(10, Math.min(32, Math.round(terminalFontSizeDraft)));
  const normalizedToolMaxRounds = Math.max(1, Math.min(50, Math.round(toolMaxRounds)));
  const normalizedAiDebugLogMaxKb = Math.max(1, Math.min(10240, Math.round(aiDebugLogMaxKb)));

  const normalizedShortcutOverrides = useMemo(
    () => normalizeShortcutOverrides(shortcutOverrides),
    [shortcutOverrides],
  );
  const savedShortcutOverrides = useMemo(
    () => normalizeShortcutOverrides(settings.shortcut_overrides),
    [settings.shortcut_overrides],
  );
  const resolvedShortcutBindings = useMemo(
    () => resolveShortcutBindings(normalizedShortcutOverrides),
    [normalizedShortcutOverrides],
  );
  const shortcutConflictMap = useMemo(
    () => getConflictMap(resolvedShortcutBindings),
    [resolvedShortcutBindings],
  );
  const shortcutHints = useMemo(
    () => getEssentialShortcutHints({ shortcut_overrides: normalizedShortcutOverrides }),
    [normalizedShortcutOverrides],
  );
  const hasNewApiKey = key.trim().length > 0 && key !== (apiKey ?? '');
  const canTest = Boolean((key.trim() || apiKey)?.trim());
  const providerConfigured = Boolean(apiKey && settings.ai.model);

  const dirty = normalizedEndpoint !== settings.ai.endpoint
    || normalizedModel !== settings.ai.model
    || maxTokens !== settings.ai.max_tokens
    || temperature !== settings.ai.temperature
    || normalizedToolMaxRounds !== settings.ai_tool_max_rounds
    || aiDebugLogEnabled !== settings.ai_debug_log_enabled
    || normalizedAiDebugLogMaxKb !== settings.ai_debug_log_max_kb
    || toolPermissionMode !== settings.ai_tool_permission_mode

    || !sameStringArray(normalizedDenylist, settings.ai_tool_approval_denylist)
    || normalizedFontSize !== settings.font_size
    || normalizedTerminalFontSize !== settings.terminal_font_size
    || neverAskShortcut !== settings.never_ask_shortcut
    || !sameShortcutOverrideMap(normalizedShortcutOverrides, savedShortcutOverrides)
    || hasNewApiKey;

  const currentSection = getSettingsSection(activeSection);
  const showTestAction = activeSection === 'overview' || activeSection === 'ai-provider' || activeSection === 'ai-tools';

  const clearTestState = useCallback(() => {
    if (testResult !== null) {
      setTestResult(null);
    }
  }, [testResult]);

  useEffect(() => {
    if (!recordingShortcutId) return;

    const handleRecord = (event: KeyboardEvent) => {
      event.preventDefault();
      event.stopPropagation();

      if (event.key === 'Escape') {
        setRecordingShortcutId(null);
        return;
      }

      if (event.key === 'Backspace' || event.key === 'Delete') {
        setShortcutOverrides((prev) => ({ ...prev, [recordingShortcutId]: null }));
        setRecordingShortcutId(null);
        clearTestState();
        return;
      }

      const binding = shortcutFromEvent(event);
      if (!binding) {
        return;
      }

      setShortcutOverrides((prev) => ({ ...prev, [recordingShortcutId]: binding }));
      setRecordingShortcutId(null);
      clearTestState();
    };

    window.addEventListener('keydown', handleRecord, true);
    return () => window.removeEventListener('keydown', handleRecord, true);
  }, [clearTestState, recordingShortcutId]);

  const handleSave = useCallback(async () => {
    if (Object.keys(shortcutConflictMap).length > 0) {
      showToast({ type: 'error', message: '存在快捷键冲突，请先调整后再保存' });
      setSettingsSection('shortcuts');
      return;
    }

    const nextSettings: AppSettings = {
      ...settings,
      ai: {
        ...settings.ai,
        endpoint: normalizedEndpoint,
        model: normalizedModel,
        max_tokens: maxTokens,
        temperature,
      },
      never_ask_shortcut: neverAskShortcut,
      font_size: normalizedFontSize,
      terminal_font_size: normalizedTerminalFontSize,
      ai_debug_log_enabled: aiDebugLogEnabled,
      ai_debug_log_max_kb: normalizedAiDebugLogMaxKb,
      ai_tool_max_rounds: normalizedToolMaxRounds,
      ai_tool_permission_mode: toolPermissionMode,

      ai_tool_approval_denylist: normalizedDenylist,
      shortcut_overrides: normalizedShortcutOverrides,
    };

    const ok = await saveSettings(nextSettings);
    if (!ok) return;
    if (hasNewApiKey) {
      await saveApiKey(key.trim());
    }
    showToast({ type: 'success', message: '设置已保存' });
  }, [
    hasNewApiKey,
    key,
    aiDebugLogEnabled,
    maxTokens,
    neverAskShortcut,
    normalizedDenylist,

    normalizedEndpoint,
    normalizedFontSize,
    normalizedTerminalFontSize,
    normalizedModel,
    normalizedShortcutOverrides,
    normalizedToolMaxRounds,
    normalizedAiDebugLogMaxKb,

    saveApiKey,
    saveSettings,
    settings,
    setSettingsSection,
    shortcutConflictMap,
    showToast,
    temperature,
    toolPermissionMode,
  ]);

  const handleTest = useCallback(async () => {
    const testKey = key.trim() || apiKey;
    if (!testKey) {
      showToast({ type: 'error', message: '请先输入 API Key' });
      return;
    }

    setTesting(true);
    setTestResult(null);
    try {
      const config: AiConfig = {
        endpoint: normalizedEndpoint,
        model: normalizedModel,
        api_key_ref: settings.ai.api_key_ref,
        max_tokens: 64,
        temperature: 0,
      };
      const resp = await api.aiChat(
        config,
        testKey,
        [{ role: 'user', content: 'Hi', tool_calls: undefined, tool_call_id: undefined }],
        false,
      );
      if (resp.content !== null || resp.finish_reason) {
        setTestResult('success');
        showToast({ type: 'success', message: 'API 连接成功' });
      } else {
        setTestResult('error');
        showToast({ type: 'error', message: 'API 返回异常' });
      }
    } catch (err) {
      setTestResult('error');
      const message = err instanceof Error ? err.message : String(err);
      showToast({ type: 'error', message: `测试失败: ${message}` });
    } finally {
      setTesting(false);
    }
  }, [apiKey, key, normalizedEndpoint, normalizedModel, settings.ai.api_key_ref, showToast]);

  const handleAutostartChange = useCallback(async (checked: boolean) => {
    const previous = autostartEnabled;
    setAutostartEnabled(checked);
    setAutostartSaving(true);
    try {
      await api.setAutostart(checked);
      showToast({ type: 'success', message: checked ? '已开启开机自启动' : '已关闭开机自启动' });
    } catch (err) {
      setAutostartEnabled(previous);
      const message = err instanceof Error ? err.message : String(err);
      showToast({ type: 'error', message: `设置开机自启动失败: ${message}` });
    } finally {
      setAutostartSaving(false);
    }
  }, [autostartEnabled, showToast]);

  const addDenylistPattern = useCallback(() => {
    const normalized = denylistInput.trim();
    if (!normalized) return;
    if (!isValidRegexPattern(normalized)) {
      showToast({ type: 'error', message: '审批名单规则不是合法的正则表达式' });
      return;
    }
    setDenylistPatterns((prev) => sanitizeDenylist([...prev, normalized]));
    setDenylistInput('');
    clearTestState();
  }, [clearTestState, denylistInput, showToast]);

  const removeDenylistPattern = useCallback((pattern: string) => {
    setDenylistPatterns((prev) => prev.filter((item) => item !== pattern));
    clearTestState();
  }, [clearTestState]);

  const resetDenylistPatterns = useCallback(() => {
    setDenylistPatterns([...DEFAULT_AI_TOOL_APPROVAL_DENYLIST]);
    setDenylistInput('');
    clearTestState();
  }, [clearTestState]);

  if (loading) {
    return (
      <div className="flex h-full items-center justify-center bg-bg">
        <IconLoader size={20} className="animate-spin text-text3" />
      </div>
    );
  }

  return (
    <div className="relative flex h-full flex-col overflow-hidden bg-bg">
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_top_right,rgba(137,180,250,0.14),transparent_40%),radial-gradient(circle_at_bottom_left,rgba(148,226,213,0.1),transparent_34%)]" />
      <div className="relative flex-1 overflow-y-auto px-6 py-6 lg:px-8">
        <div className="mx-auto flex max-w-6xl flex-col gap-6">
          <header className="rounded-2xl border border-border bg-bg-surface/75 p-6 shadow-[0_18px_56px_rgba(0,0,0,0.24)]">
            <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
              <div className="space-y-2">
                <div className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.24em] text-text3">
                  <span>Settings Workspace</span>
                  <span className="h-1 w-1 rounded-full bg-text3/70" />
                  <span>{currentSection.label}</span>
                </div>
                <h1 className="text-2xl font-semibold text-text">{currentSection.label}</h1>
                <p className="max-w-3xl text-sm leading-relaxed text-text2">{currentSection.description}</p>
              </div>
              <div className="grid gap-3 sm:grid-cols-3">
                <SummaryPill title="分类数量" value={`${SETTINGS_SECTIONS.length - 1} 项`} />
                <SummaryPill title="当前模型" value={normalizedModel || '未设置'} />
                <SummaryPill title="未保存更改" value={dirty ? '存在' : '无'} accent={dirty ? 'primary' : 'default'} />
              </div>
            </div>
          </header>

          {activeSection === 'overview' && renderOverview(normalizedFontSize, normalizedModel, providerConfigured, permissionModeLabel[toolPermissionMode], setSettingsSection)}
          {activeSection === 'terminal' && renderTerminalSection(normalizedFontSize, setFontSizeDraft, normalizedTerminalFontSize, setTerminalFontSizeDraft, clearTestState)}
          {activeSection === 'shortcuts' && renderShortcutSection({
            resolvedShortcutBindings,
            shortcutConflictMap,
            normalizedShortcutOverrides,
            setShortcutOverrides,
            recordingShortcutId,
            setRecordingShortcutId,
            shortcutHints,
            clearTestState,
          })}
          {activeSection === 'ai-provider' && renderProviderSection({
            endpoint,
            setEndpoint,
            model,
            setModel,
            key,
            setKey,
            maxTokens,
            setMaxTokens,
            temperature,
            setTemperature,
            clearTestState,
            providerConfigured,
            normalizedEndpoint,
            normalizedModel,
            testResult,
          })}
          {activeSection === 'ai-tools' && renderToolSection({
            toolMaxRounds,
            setToolMaxRounds,
            aiDebugLogEnabled,
            setAiDebugLogEnabled,
            aiDebugLogMaxKb,
            setAiDebugLogMaxKb,
            toolPermissionMode,
            setToolPermissionMode,
            denylistInput,
            setDenylistInput,
            denylistPatterns,
            addDenylistPattern,
            resetDenylistPatterns,
            removeDenylistPattern,
            clearTestState,
          })}

          {activeSection === 'general' && renderGeneralSection(
            neverAskShortcut,
            setNeverAskShortcut,
            clearTestState,
            autostartEnabled,
            autostartLoading,
            autostartSaving,
            handleAutostartChange,
          )}
          {activeSection === 'about' && renderAboutSection(() => setAboutOpen(true), shortcutHints)}
        </div>
      </div>

      <div className="relative shrink-0 border-t border-border bg-bg-surface/90 px-6 py-3 lg:px-8">
        <div className="mx-auto flex max-w-6xl flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2 text-xs text-text2">
            <span className={`h-2.5 w-2.5 rounded-full ${dirty ? 'bg-primary shadow-[0_0_0_4px_rgba(137,180,250,0.12)]' : 'bg-success/80'}`} />
            <span>{dirty ? '有未保存的设置变更' : '所有设置已同步到本地配置'}</span>
            {testResult === 'success' && <span className="text-success">· 最近一次连通性测试通过</span>}
            {testResult === 'error' && <span className="text-danger">· 最近一次连通性测试失败</span>}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {showTestAction && (
              <button
                type="button"
                onClick={() => void handleTest()}
                disabled={testing || !canTest}
                className="inline-flex items-center gap-1.5 rounded-md border border-border bg-bg-hover px-3 py-1.5 text-xs font-medium text-text2 transition-colors hover:text-text disabled:cursor-not-allowed disabled:opacity-40"
              >
                {testing ? <><IconLoader size={12} className="animate-spin" />测试中…</> : '测试连接'}
              </button>
            )}
            <button
              type="button"
              onClick={() => void handleSave()}
              disabled={!dirty}
              className="inline-flex items-center gap-1.5 rounded-md bg-primary/90 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-primary disabled:cursor-not-allowed disabled:opacity-40"
            >
              保存设置
            </button>
          </div>
        </div>
      </div>

      <AboutDialog open={aboutOpen} onClose={() => setAboutOpen(false)} />
    </div>
  );
}

function renderOverview(
  fontSize: number,
  model: string,
  providerConfigured: boolean,
  permissionLabel: string,
  onOpenSection: (section: typeof SETTINGS_SECTIONS[number]['id']) => void,
) {
  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <SummaryTile title="终端字体" value={`${fontSize}px`} hint="影响终端和文件编辑器字号" />
        <SummaryTile
          title="当前模型"
          value={model || '未配置'}
          hint={providerConfigured ? 'AI 接入已具备可用条件' : '需要补充 API Key 或模型名'}
          accent={providerConfigured ? 'success' : 'warning'}
        />
        <SummaryTile title="工具审批" value={permissionLabel} hint="命中审批名单时会强制二次确认" />
        <SummaryTile title="设置工作台" value="已启用分类布局" hint="左侧导航，右侧详情" accent="primary" />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        {SETTINGS_SECTIONS.filter((section) => section.id !== 'overview').map((section) => {
          const Icon = section.icon;
          return (
            <button
              key={section.id}
              type="button"
              onClick={() => onOpenSection(section.id)}
              className="group rounded-2xl border border-border bg-bg-surface/65 p-5 text-left transition-all hover:-translate-y-0.5 hover:border-primary/35 hover:bg-bg-hover/25"
            >
              <div className="flex items-start gap-4">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-border bg-bg-hover/35 text-text2 transition-colors group-hover:border-primary/30 group-hover:text-primary">
                  <Icon size={18} />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-3">
                    <h3 className="text-base font-semibold text-text">{section.label}</h3>
                    <IconChevronRight size={14} className="shrink-0 text-text3 transition-transform group-hover:translate-x-0.5 group-hover:text-primary" />
                  </div>
                  <p className="mt-2 text-sm leading-relaxed text-text2">{section.description}</p>
                </div>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function renderTerminalSection(
  fontSize: number,
  setFontSizeDraft: Dispatch<SetStateAction<number>>,
  terminalFontSize: number,
  setTerminalFontSizeDraft: Dispatch<SetStateAction<number>>,
  clearTestState: () => void,
) {
  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,420px)_minmax(0,1fr)]">
      <div className="flex flex-col gap-6">
        <SectionCard
          icon={IconTerminal}
          title="终端字体"
          description="仅影响终端区域的字号，不影响 UI 密度。"
        >
          <FieldGroup label={`字体大小：${terminalFontSize}px`}>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => {
                  setTerminalFontSizeDraft((value) => Math.max(10, value - 1));
                  clearTestState();
                }}
                disabled={terminalFontSize <= 10}
                className="flex h-9 w-9 items-center justify-center rounded-md border border-border bg-bg-hover/60 text-lg font-bold text-text2 transition-colors hover:text-text disabled:cursor-not-allowed disabled:opacity-40"
              >
                −
              </button>
              <input
                type="range"
                value={terminalFontSize}
                onChange={(e) => {
                  setTerminalFontSizeDraft(parseInt(e.target.value, 10));
                  clearTestState();
                }}
                min={10}
                max={32}
                step={1}
                className="h-1.5 flex-1 cursor-pointer appearance-none rounded-full bg-bg-hover accent-primary"
              />
              <button
                type="button"
                onClick={() => {
                  setTerminalFontSizeDraft((value) => Math.min(32, value + 1));
                  clearTestState();
                }}
                disabled={terminalFontSize >= 32}
                className="flex h-9 w-9 items-center justify-center rounded-md border border-border bg-bg-hover/60 text-lg font-bold text-text2 transition-colors hover:text-text disabled:cursor-not-allowed disabled:opacity-40"
              >
                +
              </button>
            </div>
            <div className="mt-2 flex justify-between text-[10px] text-text3">
              <span>10px</span>
              <span>32px</span>
            </div>
          </FieldGroup>
        </SectionCard>

        <SectionCard
          icon={IconTerminal}
          title="界面字体"
          description="影响整体 UI 密度（标签栏、侧边栏、编辑器等），不影响终端。"
        >
          <FieldGroup label={`字体大小：${fontSize}px`}>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => {
                  setFontSizeDraft((value) => Math.max(10, value - 1));
                  clearTestState();
                }}
                disabled={fontSize <= 10}
                className="flex h-9 w-9 items-center justify-center rounded-md border border-border bg-bg-hover/60 text-lg font-bold text-text2 transition-colors hover:text-text disabled:cursor-not-allowed disabled:opacity-40"
              >
                −
              </button>
              <input
                type="range"
                value={fontSize}
                onChange={(e) => {
                  setFontSizeDraft(parseInt(e.target.value, 10));
                  clearTestState();
                }}
                min={10}
                max={32}
                step={1}
                className="h-1.5 flex-1 cursor-pointer appearance-none rounded-full bg-bg-hover accent-primary"
              />
              <button
                type="button"
                onClick={() => {
                  setFontSizeDraft((value) => Math.min(32, value + 1));
                  clearTestState();
                }}
                disabled={fontSize >= 32}
                className="flex h-9 w-9 items-center justify-center rounded-md border border-border bg-bg-hover/60 text-lg font-bold text-text2 transition-colors hover:text-text disabled:cursor-not-allowed disabled:opacity-40"
              >
                +
              </button>
            </div>
            <div className="mt-2 flex justify-between text-[10px] text-text3">
              <span>10px</span>
              <span>32px</span>
            </div>
          </FieldGroup>
        </SectionCard>
      </div>

      <SectionCard
        icon={IconTerminal}
        title="终端预览"
        description="直接在主工作区里预览终端字号变化，避免频繁切回真实会话。"
      >
        <TerminalPreview fontSize={terminalFontSize} />
      </SectionCard>
    </div>
  );
}

function renderProviderSection({
  endpoint,
  setEndpoint,
  model,
  setModel,
  key,
  setKey,
  maxTokens,
  setMaxTokens,
  temperature,
  setTemperature,
  clearTestState,
  providerConfigured,
  normalizedEndpoint,
  normalizedModel,
  testResult,
}: {
  endpoint: string;
  setEndpoint: Dispatch<SetStateAction<string>>;
  model: string;
  setModel: Dispatch<SetStateAction<string>>;
  key: string;
  setKey: Dispatch<SetStateAction<string>>;
  maxTokens: number;
  setMaxTokens: Dispatch<SetStateAction<number>>;
  temperature: number;
  setTemperature: Dispatch<SetStateAction<number>>;
  clearTestState: () => void;
  providerConfigured: boolean;
  normalizedEndpoint: string;
  normalizedModel: string;
  testResult: 'success' | 'error' | null;
}) {
  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,1.1fr)_minmax(320px,0.9fr)]">
      <SectionCard
        icon={IconCloud}
        title="模型接入"
        description="兼容 OpenAI / DeepSeek 以及任何 OpenAI-compatible API。"
      >
        <FieldGroup label="API Endpoint">
          <input
            type="text"
            value={endpoint}
            onChange={(e) => {
              setEndpoint(e.target.value);
              clearTestState();
            }}
            placeholder="https://api.deepseek.com/v1"
            className="form-input"
          />
        </FieldGroup>

        <FieldGroup label="Model">
          <input
            type="text"
            value={model}
            onChange={(e) => {
              setModel(e.target.value);
              clearTestState();
            }}
            placeholder="deepseek-chat"
            className="form-input"
          />
        </FieldGroup>

        <FieldGroup label="API Key">
          <div className="flex items-center gap-2">
            <input
              type="password"
              value={key}
              onChange={(e) => {
                setKey(e.target.value);
                clearTestState();
              }}
              placeholder="sk-..."
              className="form-input flex-1"
            />
            {testResult === 'success' && <IconCheckCircle size={16} className="shrink-0 text-success" />}
            {testResult === 'error' && <IconAlertCircle size={16} className="shrink-0 text-danger" />}
          </div>
          <p className="mt-1 text-[11px] leading-relaxed text-text3">
            密钥存储在系统密钥链中；若保留原值，直接保存即可，不需要重复输入。
          </p>
        </FieldGroup>

        <FieldGroup label="Max Tokens">
          <input
            type="number"
            value={maxTokens}
            onChange={(e) => {
              const next = parseInt(e.target.value, 10);
              if (!Number.isNaN(next) && next > 0) {
                setMaxTokens(next);
                clearTestState();
              }
            }}
            min={64}
            max={32768}
            step={256}
            className="form-input max-w-[180px]"
          />
        </FieldGroup>

        <FieldGroup label={`Temperature：${temperature.toFixed(1)}`}>
          <input
            type="range"
            value={temperature}
            onChange={(e) => {
              setTemperature(parseFloat(e.target.value));
              clearTestState();
            }}
            min={0}
            max={1}
            step={0.1}
            className="h-1.5 w-full cursor-pointer appearance-none rounded-full bg-bg-hover accent-primary"
          />
          <div className="mt-2 flex justify-between text-[10px] text-text3">
            <span>精确 0.0</span>
            <span>创造 1.0</span>
          </div>
        </FieldGroup>
      </SectionCard>

      <SectionCard
        icon={IconLock}
        title="连接状态"
        description="这里展示当前 AI 配置的整体状态，便于确认是否已经具备调用条件。"
      >
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-1">
          <SummaryTile
            title="模型状态"
            value={normalizedModel || '未设置'}
            hint={providerConfigured ? '已配置模型与密钥' : '还缺少模型或密钥'}
            accent={providerConfigured ? 'success' : 'warning'}
          />
          <SummaryTile title="API 端点" value={normalizedEndpoint || '未填写'} hint="建议填写完整的 /v1 路径" />
          <SummaryTile title="回复长度" value={`${maxTokens} tokens`} hint="测试连接时会自动缩短到 64 tokens" />
        </div>
      </SectionCard>
    </div>
  );
}

function renderToolSection({
  toolMaxRounds,
  setToolMaxRounds,
  aiDebugLogEnabled,
  setAiDebugLogEnabled,
  aiDebugLogMaxKb,
  setAiDebugLogMaxKb,
  toolPermissionMode,
  setToolPermissionMode,
  denylistInput,
  setDenylistInput,
  denylistPatterns,
  addDenylistPattern,
  resetDenylistPatterns,
  removeDenylistPattern,
  clearTestState,
}: {
  toolMaxRounds: number;
  setToolMaxRounds: Dispatch<SetStateAction<number>>;
  aiDebugLogEnabled: boolean;
  setAiDebugLogEnabled: Dispatch<SetStateAction<boolean>>;
  aiDebugLogMaxKb: number;
  setAiDebugLogMaxKb: Dispatch<SetStateAction<number>>;
  toolPermissionMode: AiToolPermissionMode;
  setToolPermissionMode: Dispatch<SetStateAction<AiToolPermissionMode>>;
  denylistInput: string;
  setDenylistInput: Dispatch<SetStateAction<string>>;
  denylistPatterns: string[];
  addDenylistPattern: () => void;
  resetDenylistPatterns: () => void;
  removeDenylistPattern: (pattern: string) => void;
  clearTestState: () => void;
}) {

  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <SectionCard
        icon={IconShield}
        title="工具权限"
        description="控制 AI 工具调用的轮次上限、默认权限和命中审批名单后的处理方式。"
      >
        <FieldGroup label="工具调用轮次上限">
          <div className="flex items-center gap-3">
            <input
              type="number"
              value={toolMaxRounds}
              onChange={(e) => {
                const next = parseInt(e.target.value, 10);
                if (!Number.isNaN(next)) {
                  setToolMaxRounds(next);
                  clearTestState();
                }
              }}
              min={1}
              max={50}
              step={1}
              className="form-input max-w-[180px]"
            />
            <span className="text-[11px] text-text3">范围 1-50，智能巡检建议至少 10</span>
          </div>
        </FieldGroup>

        <FieldGroup label="工具调用权限">
          <select
            value={toolPermissionMode}
            onChange={(e) => {
              setToolPermissionMode(e.target.value as AiToolPermissionMode);
              clearTestState();
            }}
            className="form-input"
          >
            <option value="ask">每次询问</option>
            <option value="allow_all">全部允许（命中审批名单时仍询问）</option>
            <option value="deny_all">全部拒绝</option>
          </select>
          <p className="mt-1 text-[11px] leading-relaxed text-text3">
            AI 命令会隐形执行，不再回显到当前终端面板。
          </p>
        </FieldGroup>

        <FieldGroup label="AI 调试日志">
          <label className="flex items-center gap-3 rounded-xl border border-border bg-bg-hover/20 px-4 py-3 text-sm text-text">
            <input
              type="checkbox"
              checked={aiDebugLogEnabled}
              onChange={(e) => {
                setAiDebugLogEnabled(e.target.checked);
                clearTestState();
              }}
              className="h-4 w-4 rounded border-border bg-bg"
            />
            <span>启用独立 ai-debug.log（记录请求、响应、工具调用链路，自动脱敏）</span>
          </label>
        </FieldGroup>

        <FieldGroup label="日志轮转大小（KB）">
          <div className="flex items-center gap-3">
            <input
              type="number"
              value={aiDebugLogMaxKb}
              onChange={(e) => {
                const next = parseInt(e.target.value, 10);
                if (!Number.isNaN(next)) {
                  setAiDebugLogMaxKb(next);
                  clearTestState();
                }
              }}
              min={1}
              max={10240}
              step={1}
              disabled={!aiDebugLogEnabled}
              className="form-input max-w-[180px] disabled:cursor-not-allowed disabled:opacity-50"
            />
            <span className="text-[11px] text-text3">范围 1-10240，默认 64，超过后滚转到 ai-debug.log.1</span>
          </div>
        </FieldGroup>
      </SectionCard>


      <SectionCard
        icon={IconShield}
        title="审批名单"
        description="使用 JavaScript 正则表达式匹配高风险命令，命中后即使处于默认允许模式也会强制审批。"
      >
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={denylistInput}
              onChange={(e) => setDenylistInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  addDenylistPattern();
                }
              }}
              placeholder="例如：rm(\\s.*)?、curl(\\s.*)?"
              className="form-input min-w-[240px] flex-1"
            />
            <button
              type="button"
              onClick={addDenylistPattern}
              className="inline-flex items-center gap-1.5 rounded-md border border-border bg-bg-hover px-3 py-1.5 text-xs font-medium text-text2 transition-colors hover:text-text"
            >
              <IconPlus size={12} />
              添加
            </button>
            <button
              type="button"
              onClick={resetDenylistPatterns}
              className="inline-flex items-center gap-1.5 rounded-md border border-border bg-bg-hover px-3 py-1.5 text-xs font-medium text-text2 transition-colors hover:text-text"
            >
              <IconRotateCw size={12} />
              恢复默认
            </button>
          </div>

          <div className="overflow-hidden rounded-xl border border-border bg-bg-hover/20">
            {denylistPatterns.length === 0 ? (
              <div className="px-4 py-4 text-[11px] leading-relaxed text-text3">
                暂无审批名单。填写命令匹配规则后，即可在默认允许模式下保留高风险操作的二次确认。
              </div>
            ) : (
              denylistPatterns.map((pattern) => (
                <div key={pattern} className="flex items-center gap-3 border-b border-border px-4 py-3 last:border-b-0">
                  <code className="flex-1 break-all text-xs text-text">{pattern}</code>
                  <button
                    type="button"
                    onClick={() => removeDenylistPattern(pattern)}
                    className="rounded-md p-1 text-text3 transition-colors hover:bg-danger/10 hover:text-danger"
                    title="移除规则"
                  >
                    <IconTrash size={12} />
                  </button>
                </div>
              ))
            )}
          </div>

          <p className="text-[11px] leading-relaxed text-text3">
            示例：<code>rm(\s.*)?</code> 会匹配任意 rm 命令；<code>curl(\s.*)?</code> 会匹配任意 curl 命令。
          </p>
        </div>
      </SectionCard>
    </div>
  );
}

function renderShortcutSection({
  resolvedShortcutBindings,
  shortcutConflictMap,
  normalizedShortcutOverrides,
  setShortcutOverrides,
  recordingShortcutId,
  setRecordingShortcutId,
  shortcutHints,
  clearTestState,
}: {
  resolvedShortcutBindings: ReturnType<typeof resolveShortcutBindings>;
  shortcutConflictMap: Record<ShortcutActionId, ShortcutActionId[]>;
  normalizedShortcutOverrides: ShortcutOverrideMap;
  setShortcutOverrides: Dispatch<SetStateAction<ShortcutOverrideMap>>;
  recordingShortcutId: ShortcutActionId | null;
  setRecordingShortcutId: Dispatch<SetStateAction<ShortcutActionId | null>>;
  shortcutHints: Array<{ id: ShortcutActionId; label: string; binding: string }>;
  clearTestState: () => void;
}) {
  const grouped = SHORTCUT_DEFINITIONS.reduce<Record<string, Array<typeof SHORTCUT_DEFINITIONS[number]>>>((acc, definition) => {
    const current = acc[definition.category] ?? [];
    acc[definition.category] = [...current, definition];
    return acc;
  }, {});

  const conflictCount = Object.keys(shortcutConflictMap).length;

  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,1.2fr)_minmax(320px,0.8fr)]">
      <SectionCard
        icon={IconInfo}
        title="快捷键映射"
        description="点击“录制快捷键”后直接按键即可。按 Esc 取消录制，按 Delete 或 Backspace 可禁用该动作。"
      >
        <div className="space-y-5">
          {Object.entries(grouped).map(([category, definitions]) => (
            <div key={category} className="space-y-2">
              <div className="text-[10px] font-semibold uppercase tracking-[0.18em] text-text3">{category}</div>
              <div className="overflow-hidden rounded-xl border border-border">
                {definitions.map((definition) => (
                  <ShortcutRow
                    key={definition.id}
                    definition={definition}
                    binding={resolvedShortcutBindings[definition.id]}
                    customized={definition.id in normalizedShortcutOverrides}
                    recording={recordingShortcutId === definition.id}
                    conflictIds={shortcutConflictMap[definition.id] ?? []}
                    onRecord={() => setRecordingShortcutId(definition.id)}
                    onDisable={() => {
                      setShortcutOverrides((prev) => ({ ...prev, [definition.id]: null }));
                      clearTestState();
                    }}
                    onReset={() => {
                      setShortcutOverrides((prev) => {
                        const next = { ...prev };
                        delete next[definition.id];
                        return next;
                      });
                      clearTestState();
                    }}
                  />
                ))}
              </div>
            </div>
          ))}
        </div>
      </SectionCard>

      <SectionCard
        icon={IconInfo}
        title="快捷键建议"
        description="这批是我认为现阶段最值得补上的快捷键，已经一并接入可配置系统。"
      >
        <div className="space-y-3">
          <SummaryTile
            title="新增必要动作"
            value="标签直达、终端控制、设置/转发/片段入口"
            hint="这批都是现有界面已有能力，但此前没有统一的快捷键入口。"
            accent="primary"
          />
          <SummaryTile
            title="冲突状态"
            value={conflictCount > 0 ? `${conflictCount} 项待处理` : '无冲突'}
            hint={conflictCount > 0 ? '同一组合键目前绑定了多个动作，保存前需要先拆开。' : '当前快捷键分配没有重复。'}
            accent={conflictCount > 0 ? 'warning' : 'success'}
          />
          <div className="rounded-xl border border-border bg-bg-hover/20 p-4">
            <p className="text-xs font-medium text-text">推荐保留的高频快捷键</p>
            <div className="mt-3 flex flex-wrap gap-2">
              {shortcutHints.map((item) => (
                <ShortcutChip key={item.id} binding={item.binding} label={item.label} />
              ))}
            </div>
          </div>
        </div>
      </SectionCard>
    </div>
  );
}

function renderGeneralSection(
  neverAskShortcut: boolean,
  setNeverAskShortcut: Dispatch<SetStateAction<boolean>>,
  clearTestState: () => void,
  autostartEnabled: boolean,
  autostartLoading: boolean,
  autostartSaving: boolean,
  onAutostartChange: (checked: boolean) => void,
) {
  const autostartStatus = autostartLoading
    ? '读取中'
    : autostartSaving
      ? '保存中'
      : autostartEnabled
        ? '已启用'
        : '未启用';

  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(320px,0.8fr)]">
      <SectionCard
        icon={IconInfo}
        title="交互偏好"
        description="集中管理全局提示行为和桌面端级别的通用运行选项。"
      >
        <ToggleRow
          checked={autostartEnabled}
          disabled={autostartLoading || autostartSaving}
          onChange={(checked) => {
            void onAutostartChange(checked);
          }}
          title="开机自启动"
          description="Windows 启动时自动运行 XK Terminal（MCP Server 同步启动）"
        />
        <ToggleRow
          checked={neverAskShortcut}
          onChange={(checked) => {
            setNeverAskShortcut(checked);
            clearTestState();
          }}
          title="记住快捷键提示偏好"
          description="保存后会持久化到应用配置，后续快捷键引导和首次提示将复用这个状态。"
        />
      </SectionCard>

      <SectionCard
        icon={IconInfo}
        title="当前状态"
        description="给通用配置留出独立区块，避免和 AI/终端参数混在一起。"
      >
        <SummaryTile
          title="开机自启动"
          value={autostartStatus}
          hint="这个选项独立于应用设置保存，直接写入系统启动项。"
          accent={autostartEnabled ? 'success' : 'default'}
        />
        <SummaryTile
          title="快捷键提示"
          value={neverAskShortcut ? '已记住用户偏好' : '默认显示提示'}
          hint="这一项属于全局交互行为，不影响终端或 AI 能力本身。"
        />
      </SectionCard>
    </div>
  );
}

function renderAboutSection(
  onOpenAbout: () => void,
  shortcutHints: Array<{ id: ShortcutActionId; label: string; binding: string }>,
) {
  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(320px,0.9fr)]">
      <SectionCard
        icon={IconInfo}
        title="产品信息"
        description="查看版本和主能力入口，保持设置区与帮助区在同一工作台内。"
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <SummaryTile title="应用版本" value="v0.1.0" hint="当前桌面端 Tauri 前端版本标识" />
          <SummaryTile title="设计定位" value="智能终端工作台" hint="SSH / Telnet / 本地 / 文件 / AI 一体化" />
        </div>

        <div className="rounded-xl border border-border bg-bg-hover/20 p-4">
          <p className="text-xs font-medium text-text">常用快捷键</p>
          <div className="mt-3 flex flex-wrap gap-2">
            {shortcutHints.map((item) => (
              <ShortcutChip key={item.id} binding={item.binding} label={item.label} />
            ))}
          </div>
        </div>
      </SectionCard>

      <SectionCard
        icon={IconInfo}
        title="更多信息"
        description="需要查看完整说明时，可以直接打开关于弹窗。"
      >
        <p className="text-sm leading-relaxed text-text2">
          右侧工作区适合放结构化设置，关于弹窗则保留品牌、版本和补充说明，避免把所有信息都挤在侧栏里。
        </p>
        <button
          type="button"
          onClick={onOpenAbout}
          className="mt-4 inline-flex items-center gap-2 rounded-md border border-border bg-bg-hover px-3 py-2 text-xs font-medium text-text2 transition-colors hover:text-text"
        >
          打开关于弹窗
          <IconChevronRight size={12} />
        </button>
      </SectionCard>
    </div>
  );
}

function TerminalPreview({ fontSize }: { fontSize: number }) {
  return (
    <div className="overflow-hidden rounded-2xl border border-border bg-[#11111b]">
      <div className="flex items-center gap-2 border-b border-border bg-bg-surface/85 px-4 py-2">
        <span className="h-2.5 w-2.5 rounded-full bg-danger/80" />
        <span className="h-2.5 w-2.5 rounded-full bg-warning/80" />
        <span className="h-2.5 w-2.5 rounded-full bg-success/80" />
        <span className="ml-2 text-xs text-text3">终端预览</span>
      </div>

      <div className="space-y-2 px-4 py-5 font-mono leading-[1.6]" style={{ fontSize }}>
        <div>
          <span className="text-primary">xk@workspace</span>
          <span className="text-text3">:</span>
          <span className="text-teal">~/server</span>
          <span className="text-warning"> $</span>
          <span className="text-text"> ssh admin@prod-node</span>
        </div>
        <div className="text-success">[ok] 已连接 10.0.0.12，延迟 21ms</div>
        <div className="text-text2">Last login: Sat Mar 14 09:26:18 2026 from 10.0.0.5</div>
        <div>
          <span className="text-primary">admin@prod-node</span>
          <span className="text-text3">:</span>
          <span className="text-teal">~</span>
          <span className="text-warning"> $</span>
          <span className="text-text"> docker ps --format "table &#123;&#123;.Names&#125;&#125;\t&#123;&#123;.Status&#125;&#125;"</span>
        </div>
        <div className="text-text2">app-api      Up 2 hours</div>
        <div className="text-text2">redis-cache  Up 2 hours</div>
        <div>
          <span className="text-primary">admin@prod-node</span>
          <span className="text-text3">:</span>
          <span className="text-teal">~</span>
          <span className="text-warning"> $</span>
          <span className="animate-pulse text-text">▋</span>
        </div>
      </div>
    </div>
  );
}

function SectionCard({
  icon: Icon,
  title,
  description,
  children,
}: {
  icon: ComponentType<IconProps>;
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <section className="rounded-2xl border border-border bg-bg-surface/70 p-5 shadow-[0_14px_42px_rgba(0,0,0,0.18)]">
      <div className="mb-5 flex items-start gap-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-border bg-bg-hover/40 text-text2">
          <Icon size={17} />
        </div>
        <div>
          <h2 className="text-base font-semibold text-text">{title}</h2>
          <p className="mt-1 text-sm leading-relaxed text-text2">{description}</p>
        </div>
      </div>
      <div className="space-y-4">{children}</div>
    </section>
  );
}

function FieldGroup({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-xs font-medium text-text2">{label}</span>
      {children}
    </label>
  );
}

function SummaryPill({
  title,
  value,
  accent = 'default',
}: {
  title: string;
  value: string;
  accent?: 'default' | 'primary';
}) {
  return (
    <div className={`rounded-xl border px-4 py-3 ${accent === 'primary' ? 'border-primary/35 bg-primary/10' : 'border-border bg-bg-hover/20'}`}>
      <div className="text-[10px] font-semibold uppercase tracking-[0.16em] text-text3">{title}</div>
      <div className={`mt-1 truncate text-sm font-medium ${accent === 'primary' ? 'text-primary' : 'text-text'}`}>{value}</div>
    </div>
  );
}

function SummaryTile({
  title,
  value,
  hint,
  accent = 'default',
}: {
  title: string;
  value: string;
  hint: string;
  accent?: 'default' | 'success' | 'warning' | 'primary';
}) {
  const accentClass = accent === 'success'
    ? 'text-success'
    : accent === 'warning'
      ? 'text-warning'
      : accent === 'primary'
        ? 'text-primary'
        : 'text-text';

  return (
    <div className="rounded-xl border border-border bg-bg-hover/20 p-4">
      <div className="text-[10px] font-semibold uppercase tracking-[0.16em] text-text3">{title}</div>
      <div className={`mt-2 break-words text-sm font-semibold ${accentClass}`}>{value}</div>
      <p className="mt-2 text-xs leading-relaxed text-text2">{hint}</p>
    </div>
  );
}

function ToggleRow({
  checked,
  disabled = false,
  onChange,
  title,
  description,
}: {
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
  title: string;
  description: string;
}) {
  return (
    <label className={`flex items-start gap-3 rounded-xl border border-border bg-bg-hover/20 p-4 ${disabled ? 'opacity-60' : ''}`}>
      <input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span className="block">
        <span className="block text-sm font-medium text-text">{title}</span>
        <span className="mt-1 block text-xs leading-relaxed text-text2">{description}</span>
      </span>
    </label>
  );
}

function ShortcutRow({
  definition,
  binding,
  customized,
  recording,
  conflictIds,
  onRecord,
  onDisable,
  onReset,
}: {
  definition: typeof SHORTCUT_DEFINITIONS[number];
  binding: string | null;
  customized: boolean;
  recording: boolean;
  conflictIds: ShortcutActionId[];
  onRecord: () => void;
  onDisable: () => void;
  onReset: () => void;
}) {
  const disabled = binding === null;

  return (
    <div className="border-b border-border bg-bg-hover/10 px-4 py-3 last:border-b-0">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className="text-sm font-medium text-text">{definition.label}</span>
            {customized && !disabled && (
              <span className="rounded-full bg-primary/14 px-2 py-0.5 text-[10px] font-medium text-primary">
                已自定义
              </span>
            )}
            {disabled && (
              <span className="rounded-full bg-danger/14 px-2 py-0.5 text-[10px] font-medium text-danger">
                已禁用
              </span>
            )}
            {recording && (
              <span className="rounded-full bg-warning/14 px-2 py-0.5 text-[10px] font-medium text-warning">
                录制中
              </span>
            )}
          </div>
          <p className="mt-1 text-[11px] leading-relaxed text-text2">{definition.description}</p>
          {conflictIds.length > 0 && (
            <p className="mt-2 text-[11px] leading-relaxed text-danger">
              与 {conflictIds.map((id) => getShortcutDefinition(id).label).join('、')} 冲突
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 lg:justify-end">
          <span className={`rounded-full border px-3 py-1 text-xs font-medium ${
            conflictIds.length > 0
              ? 'border-danger/40 bg-danger/10 text-danger'
              : binding
                ? 'border-border bg-bg px-3 py-1 text-text'
                : 'border-border bg-bg-hover/60 text-text3'
          }`}>
            {recording ? '请按下组合键…' : getDisplayShortcut(binding)}
          </span>
          <button
            type="button"
            onClick={onRecord}
            className="rounded-md border border-border bg-bg-hover px-3 py-1.5 text-xs font-medium text-text2 transition-colors hover:text-text"
          >
            {recording ? '重新录制' : '录制快捷键'}
          </button>
          <button
            type="button"
            onClick={disabled ? onReset : onDisable}
            className="rounded-md border border-border bg-bg-hover px-3 py-1.5 text-xs font-medium text-text2 transition-colors hover:text-text"
          >
            {disabled ? '启用' : '禁用'}
          </button>
          <button
            type="button"
            onClick={onReset}
            disabled={!customized || disabled}
            className="rounded-md border border-border bg-bg-hover px-3 py-1.5 text-xs font-medium text-text2 transition-colors hover:text-text disabled:cursor-not-allowed disabled:opacity-40"
          >
            恢复默认
          </button>
        </div>
      </div>
    </div>
  );
}

function ShortcutChip({ binding, label }: { binding: string; label: string }) {
  return (
    <span className="inline-flex items-center gap-2 rounded-full border border-border bg-bg-hover/30 px-3 py-1.5 text-xs text-text2">
      <span className="flex items-center gap-1">
        {binding.split('+').map((key) => (
          <kbd key={key} className="rounded bg-bg px-1.5 py-0.5 font-mono text-[10px] text-text">
            {key}
          </kbd>
        ))}
      </span>
      <span>{label}</span>
    </span>
  );
}

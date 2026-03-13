import { useCallback, useEffect, useState } from 'react';
import { useSettingsStore } from '../../stores/settingsStore';
import type { AppSettings, AiConfig } from '../../lib/tauri';
import {
  DEFAULT_AI_TOOL_APPROVAL_DENYLIST,
  isValidRegexPattern,
  sanitizeDenylist,
  type AiToolPermissionMode,
} from '../../lib/aiToolPolicy';
import { useToastStore } from '../../stores/toastStore';
import { api } from '../../lib/tauri';
import { IconLoader, IconCheckCircle, IconAlertCircle, IconPlus, IconRotateCw, IconTrash } from '../../lib/icons';
import AboutDialog from './AboutDialog';

export default function SettingsPanel() {
  const settings = useSettingsStore((s) => s.settings);
  const apiKey = useSettingsStore((s) => s.apiKey);
  const loading = useSettingsStore((s) => s.loading);
  const loadSettings = useSettingsStore((s) => s.loadSettings);
  const saveSettings = useSettingsStore((s) => s.saveSettings);
  const saveApiKey = useSettingsStore((s) => s.saveApiKey);

  const fontSize = useSettingsStore((s) => s.settings.font_size);
  const updateFontSize = useSettingsStore((s) => s.updateFontSize);
  const showToast = useToastStore((s) => s.show);

  // Local form state
  const [endpoint, setEndpoint] = useState('');
  const [model, setModel] = useState('');
  const [key, setKey] = useState('');
  const [maxTokens, setMaxTokens] = useState(4096);
  const [temperature, setTemperature] = useState(0.7);
  const [toolMaxRounds, setToolMaxRounds] = useState(12);
  const [toolPermissionMode, setToolPermissionMode] = useState<AiToolPermissionMode>('ask');
  const [denylistInput, setDenylistInput] = useState('');
  const [denylistPatterns, setDenylistPatterns] = useState<string[]>([]);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<'success' | 'error' | null>(null);
  const [dirty, setDirty] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);

  // Load settings on mount
  useEffect(() => {
    loadSettings();
  }, [loadSettings]);

  // Sync store → local state
  useEffect(() => {
    const ai = settings.ai;
    setEndpoint(ai.endpoint);
    setModel(ai.model);
    setMaxTokens(ai.max_tokens);
    setTemperature(ai.temperature);
    setToolMaxRounds(settings.ai_tool_max_rounds);
    setToolPermissionMode(settings.ai_tool_permission_mode);
    setDenylistPatterns(settings.ai_tool_approval_denylist);
    setDenylistInput('');
  }, [settings]);

  // Show masked key when loaded
  useEffect(() => {
    if (apiKey) {
      setKey(apiKey);
    }
  }, [apiKey]);

  const handleFontSizeChange = useCallback((size: number) => {
    updateFontSize(size);
  }, [updateFontSize]);

  const markDirty = useCallback(() => {
    setDirty(true);
    setTestResult(null);
  }, []);

  const handleSave = useCallback(async () => {
    const nextSettings: AppSettings = {
      ...settings,
      ai: {
        ...settings.ai,
        endpoint: endpoint.trim(),
        model: model.trim(),
        max_tokens: maxTokens,
        temperature,
      },
      ai_tool_max_rounds: Math.max(1, Math.min(50, Math.round(toolMaxRounds))),
      ai_tool_permission_mode: toolPermissionMode,
      ai_tool_approval_denylist: sanitizeDenylist(denylistPatterns),
    };
    const ok = await saveSettings(nextSettings);
    if (!ok) return;

    // Save API key if changed
    if (key && key !== apiKey) {
      await saveApiKey(key);
    }

    setDirty(false);
    showToast({ type: 'success', message: '设置已保存' });
  }, [endpoint, model, maxTokens, temperature, toolMaxRounds, toolPermissionMode, denylistPatterns, key, apiKey, settings, saveSettings, saveApiKey, showToast]);

  const handleTest = useCallback(async () => {
    const testKey = key || apiKey;
    if (!testKey) {
      showToast({ type: 'error', message: '请先输入 API Key' });
      return;
    }

    setTesting(true);
    setTestResult(null);

    try {
      const config: AiConfig = {
        endpoint: endpoint.trim(),
        model: model.trim(),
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
  }, [key, apiKey, endpoint, model, settings.ai.api_key_ref, showToast]);

  const addDenylistPattern = useCallback(() => {
    const normalized = denylistInput.trim();
    if (!normalized) return;
    if (!isValidRegexPattern(normalized)) {
      showToast({ type: 'error', message: '审批名单规则不是合法的正则表达式' });
      return;
    }
    setDenylistPatterns((prev) => sanitizeDenylist([...prev, normalized]));
    setDenylistInput('');
    markDirty();
  }, [denylistInput, markDirty, showToast]);

  const removeDenylistPattern = useCallback((pattern: string) => {
    setDenylistPatterns((prev) => prev.filter((item) => item !== pattern));
    markDirty();
  }, [markDirty]);

  const resetDenylistPatterns = useCallback(() => {
    setDenylistPatterns([...DEFAULT_AI_TOOL_APPROVAL_DENYLIST]);
    setDenylistInput('');
    markDirty();
  }, [markDirty]);

  if (loading) {
    return (
      <div className="flex items-center justify-center py-12">
        <IconLoader size={20} className="animate-spin text-text3" />
      </div>
    );
  }

  return (
    <div className="space-y-6 -mx-3 -mt-3">
      {/* ── AI API 配置 ── */}
      <section>
        <h3 className="text-xs font-semibold text-text2 uppercase tracking-wider px-3 py-2 bg-bg-hover/30">
          AI API 配置
        </h3>
        <div className="space-y-3 px-3 pt-3">
          {/* Endpoint */}
          <FieldGroup label="API Endpoint">
            <input
              type="text"
              value={endpoint}
              onChange={(e) => { setEndpoint(e.target.value); markDirty(); }}
              placeholder="https://api.deepseek.com/v1"
              className="form-input"
            />
            <p className="text-[10px] text-text3 mt-0.5">
              兼容 OpenAI / DeepSeek / 任何 OpenAI-compatible API
            </p>
          </FieldGroup>

          {/* Model */}
          <FieldGroup label="Model">
            <input
              type="text"
              value={model}
              onChange={(e) => { setModel(e.target.value); markDirty(); }}
              placeholder="deepseek-chat"
              className="form-input"
            />
          </FieldGroup>

          {/* API Key */}
          <FieldGroup label="API Key">
            <div className="flex items-center gap-2">
              <input
                type="password"
                value={key}
                onChange={(e) => { setKey(e.target.value); markDirty(); }}
                placeholder="sk-..."
                className="form-input flex-1"
              />
              {testResult === 'success' && (
                <IconCheckCircle size={16} className="text-green-400 shrink-0" />
              )}
              {testResult === 'error' && (
                <IconAlertCircle size={16} className="text-red-400 shrink-0" />
              )}
            </div>
            <p className="text-[10px] text-text3 mt-0.5">
              密钥安全存储在系统密钥链中
            </p>
          </FieldGroup>

          {/* Max Tokens */}
          <FieldGroup label="Max Tokens">
            <input
              type="number"
              value={maxTokens}
              onChange={(e) => {
                const v = parseInt(e.target.value, 10);
                if (!isNaN(v) && v > 0) { setMaxTokens(v); markDirty(); }
              }}
              min={64}
              max={32768}
              step={256}
              className="form-input w-32"
            />
          </FieldGroup>

          {/* Temperature */}
          <FieldGroup label={`Temperature: ${temperature.toFixed(1)}`}>
            <input
              type="range"
              value={temperature}
              onChange={(e) => { setTemperature(parseFloat(e.target.value)); markDirty(); }}
              min={0}
              max={1}
              step={0.1}
              className="w-full accent-primary h-1.5 bg-bg-hover rounded-full appearance-none
                cursor-pointer [&::-webkit-slider-thumb]:appearance-none
                [&::-webkit-slider-thumb]:w-3.5 [&::-webkit-slider-thumb]:h-3.5
                [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-primary
                [&::-webkit-slider-thumb]:shadow-sm"
            />
            <div className="flex justify-between text-[10px] text-text3 mt-0.5">
              <span>精确 0.0</span>
              <span>创造 1.0</span>
            </div>
          </FieldGroup>

          <FieldGroup label="工具调用轮次上限">
            <div className="flex items-center gap-3">
              <input
                type="number"
                value={toolMaxRounds}
                onChange={(e) => {
                  const v = parseInt(e.target.value, 10);
                  if (!isNaN(v)) {
                    setToolMaxRounds(v);
                    markDirty();
                  }
                }}
                min={1}
                max={50}
                step={1}
                className="form-input w-32"
              />
              <span className="text-[10px] text-text3">
                范围 1-50，智能巡检建议至少 10
              </span>
            </div>
          </FieldGroup>

          <FieldGroup label="工具调用权限">
            <select
              value={toolPermissionMode}
              onChange={(e) => {
                setToolPermissionMode(e.target.value as AiToolPermissionMode);
                markDirty();
              }}
              className="form-input"
            >
              <option value="ask">每次询问</option>
              <option value="allow_all">全部允许（命中审批名单时仍询问）</option>
              <option value="deny_all">全部拒绝</option>
            </select>
            <p className="text-[10px] text-text3 mt-0.5">
              AI 命令现在会隐形执行，不再回显到当前终端面板。
            </p>
          </FieldGroup>

          <FieldGroup label="审批名单（正则）">
            <div className="space-y-2">
              <div className="flex items-center gap-2">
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
                  className="form-input flex-1"
                />
                <button
                  onClick={addDenylistPattern}
                  type="button"
                  className="px-3 py-1.5 rounded-md text-xs font-medium
                    bg-bg-hover hover:bg-bg-hover/80 text-text2 hover:text-text
                    border border-border transition-colors flex items-center gap-1.5"
                >
                  <IconPlus size={12} />
                  添加
                </button>
                <button
                  onClick={resetDenylistPatterns}
                  type="button"
                  className="px-3 py-1.5 rounded-md text-xs font-medium
                    bg-bg-hover hover:bg-bg-hover/80 text-text2 hover:text-text
                    border border-border transition-colors flex items-center gap-1.5"
                  title="恢复默认审批规则"
                >
                  <IconRotateCw size={12} />
                  恢复默认
                </button>
              </div>

              <div className="rounded-lg border border-border overflow-hidden">
                {denylistPatterns.length === 0 ? (
                  <div className="px-3 py-2.5 text-[11px] text-text3">
                    暂无审批名单。这里填写的是 JavaScript 正则表达式，命中后即使在“全部允许”模式下也会弹窗审批。
                  </div>
                ) : (
                  denylistPatterns.map((pattern) => (
                    <div
                      key={pattern}
                      className="flex items-center gap-2 px-3 py-2 border-b border-border last:border-b-0 bg-bg-hover/20"
                    >
                      <code className="flex-1 text-xs text-text font-mono break-all">
                        {pattern}
                      </code>
                      <button
                        onClick={() => removeDenylistPattern(pattern)}
                        type="button"
                        className="p-1 rounded text-text3 hover:text-danger hover:bg-danger/10 transition-colors"
                        title="移除规则"
                      >
                        <IconTrash size={12} />
                      </button>
                    </div>
                  ))
                )}
              </div>

              <p className="text-[10px] text-text3 leading-relaxed">
                说明：<code>rm(\s.*)?</code> 会匹配任意 rm 命令，<code>curl(\s.*)?</code> 会匹配任意 curl 命令。
                在“全部允许”模式下，命中这些正则的命令仍然会弹窗审批。
              </p>
            </div>
          </FieldGroup>

          {/* Actions */}
          <div className="flex items-center gap-2 pt-1">
            <button
              onClick={handleTest}
              disabled={testing || (!key && !apiKey)}
              className="px-3 py-1.5 rounded-md text-xs font-medium
                bg-bg-hover hover:bg-bg-hover/80 text-text2 hover:text-text
                border border-border transition-colors
                disabled:opacity-40 disabled:cursor-not-allowed
                flex items-center gap-1.5"
            >
              {testing ? (
                <>
                  <IconLoader size={12} className="animate-spin" />
                  测试中…
                </>
              ) : (
                '测试连接'
              )}
            </button>
            <button
              onClick={handleSave}
              disabled={!dirty}
              className="px-3 py-1.5 rounded-md text-xs font-medium
                bg-primary/90 hover:bg-primary text-white
                transition-colors
                disabled:opacity-40 disabled:cursor-not-allowed"
            >
              保存设置
            </button>
          </div>
        </div>
      </section>

      {/* ── 终端设置 ── */}
      <section>
        <h3 className="text-xs font-semibold text-text2 uppercase tracking-wider px-3 py-2 bg-bg-hover/30">
          外观
        </h3>
        <div className="space-y-3 px-3 pt-3">
          <FieldGroup label={`字体大小: ${fontSize}px`}>
            <div className="flex items-center gap-2">
              <button
                onClick={() => handleFontSizeChange(fontSize - 1)}
                disabled={fontSize <= 10}
                className="w-7 h-7 rounded-md text-sm font-bold
                  bg-bg-hover hover:bg-bg-hover/80 text-text2 hover:text-text
                  border border-border transition-colors
                  disabled:opacity-40 disabled:cursor-not-allowed
                  flex items-center justify-center"
              >
                −
              </button>
              <input
                type="range"
                value={fontSize}
                onChange={(e) => handleFontSizeChange(parseInt(e.target.value, 10))}
                min={10}
                max={32}
                step={1}
                className="flex-1 accent-primary h-1.5 bg-bg-hover rounded-full appearance-none
                  cursor-pointer [&::-webkit-slider-thumb]:appearance-none
                  [&::-webkit-slider-thumb]:w-3.5 [&::-webkit-slider-thumb]:h-3.5
                  [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-primary
                  [&::-webkit-slider-thumb]:shadow-sm"
              />
              <button
                onClick={() => handleFontSizeChange(fontSize + 1)}
                disabled={fontSize >= 32}
                className="w-7 h-7 rounded-md text-sm font-bold
                  bg-bg-hover hover:bg-bg-hover/80 text-text2 hover:text-text
                  border border-border transition-colors
                  disabled:opacity-40 disabled:cursor-not-allowed
                  flex items-center justify-center"
              >
                +
              </button>
            </div>
            <div className="flex justify-between text-[10px] text-text3 mt-0.5">
              <span>10px</span>
              <span>32px</span>
            </div>
          </FieldGroup>
        </div>
      </section>

      {/* ── 关于 ── */}
      <section>
        <h3 className="text-xs font-semibold text-text2 uppercase tracking-wider px-3 py-2 bg-bg-hover/30">
          关于
        </h3>
        <div className="px-3 pt-3 space-y-2">
          <p className="text-xs text-text3">XK-Terminal v0.1.0</p>
          <p className="text-xs text-text3">
            快捷键: <Kbd>Ctrl+I</Kbd> AI 面板 · <Kbd>Ctrl+K</Kbd> 命令面板 · <Kbd>Ctrl+B</Kbd> 广播
          </p>
          <button
            onClick={() => setAboutOpen(true)}
            className="px-3 py-1.5 rounded-md text-xs font-medium
              bg-bg-hover hover:bg-bg-hover/80 text-text2 hover:text-text
              border border-border transition-colors"
          >
            关于 XK-Terminal
          </button>
        </div>
      </section>

      <AboutDialog open={aboutOpen} onClose={() => setAboutOpen(false)} />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Sub-components
// ---------------------------------------------------------------------------

function FieldGroup({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="text-xs text-text2 font-medium mb-1 block">{label}</span>
      {children}
    </label>
  );
}

function Kbd({ children }: { children: React.ReactNode }) {
  return (
    <kbd className="px-1 py-0.5 rounded bg-bg-hover border border-border text-[10px] font-mono text-text2">
      {children}
    </kbd>
  );
}

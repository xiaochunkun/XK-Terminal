import { useMemo } from 'react';
import { useSettingsStore } from '../../stores/settingsStore';
import { useUiStore, type SettingsSectionId } from '../../stores/uiStore';
import { SETTINGS_SECTIONS } from './settingsSections';

const permissionModeLabel: Record<string, string> = {
  ask: '按次审批',
  allow_all: '默认允许',
  deny_all: '全部拒绝',
};

export default function SettingsPanel() {
  const settings = useSettingsStore((s) => s.settings);
  const apiKey = useSettingsStore((s) => s.apiKey);
  const activeSection = useUiStore((s) => s.settingsSection);
  const setSettingsSection = useUiStore((s) => s.setSettingsSection);

  const sectionSummary = useMemo<Record<SettingsSectionId, string>>(
    () => ({
      overview: '查看所有分类',
      terminal: `终端 ${settings.terminal_font_size}px / 界面 ${settings.font_size}px`,
      shortcuts: Object.keys(settings.shortcut_overrides ?? {}).length > 0
        ? `${Object.keys(settings.shortcut_overrides ?? {}).length} 项自定义`
        : '默认绑定',
      'ai-provider': apiKey ? settings.ai.model : '待配置密钥',
      'ai-tools': permissionModeLabel[settings.ai_tool_permission_mode] ?? '未设置',
      general: settings.never_ask_shortcut ? '已记住偏好' : '使用默认提示',
      about: '版本与快捷键',
    }),
    [apiKey, settings],
  );

  return (
    <div className="flex h-full flex-col -mx-3 -my-3">
      <div className="border-b border-border bg-bg-surface/80 px-4 py-4">
        <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-text3">
          Settings Navigator
        </p>
        <h3 className="mt-2 text-lg font-semibold text-text">分类设置</h3>
        <p className="mt-1 text-xs leading-relaxed text-text2">
          左侧负责切换分类，右侧工作区展示具体设置内容和预览。
        </p>
      </div>

      <div className="flex-1 space-y-2 overflow-y-auto px-3 py-3">
        {SETTINGS_SECTIONS.map((section) => {
          const Icon = section.icon;
          const active = section.id === activeSection;

          return (
            <button
              key={section.id}
              type="button"
              onClick={() => setSettingsSection(section.id)}
              className={`w-full rounded-xl border px-3 py-3 text-left transition-all ${
                active
                  ? 'border-primary/50 bg-primary/10 shadow-[0_0_0_1px_rgba(137,180,250,0.14)]'
                  : 'border-border bg-bg-surface/45 hover:border-primary/25 hover:bg-bg-hover/35'
              }`}
            >
              <div className="flex items-start gap-3">
                <div
                  className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border ${
                    active
                      ? 'border-primary/40 bg-primary/14 text-primary'
                      : 'border-border bg-bg-hover/40 text-text2'
                  }`}
                >
                  <Icon size={16} />
                </div>

                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-sm font-medium text-text">{section.label}</span>
                    <span
                      className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-medium ${
                        active
                          ? 'bg-primary/18 text-primary'
                          : 'bg-bg-hover/70 text-text3'
                      }`}
                    >
                      {sectionSummary[section.id]}
                    </span>
                  </div>
                  <p className="mt-1 text-[11px] leading-relaxed text-text2">
                    {section.description}
                  </p>
                </div>
              </div>
            </button>
          );
        })}
      </div>

      <div className="border-t border-border bg-bg-surface/60 px-4 py-3">
        <p className="text-[11px] leading-relaxed text-text3">
          当前面板只保留分类入口，详细配置会在右侧主工作区展开。
        </p>
      </div>
    </div>
  );
}

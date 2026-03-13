import type { AppSettings } from './tauri';

export interface ShortcutDefinition {
  id: string;
  label: string;
  description: string;
  category: '工作区' | '面板' | '终端';
  defaultBinding: string | null;
  essential?: boolean;
}

export const SHORTCUT_DEFINITIONS = [
  { id: 'new_connection', label: '新建连接', description: '打开新建连接表单。', category: '工作区', defaultBinding: 'Ctrl+N', essential: true },
  { id: 'new_local_terminal', label: '新建本地终端', description: '直接创建一个本地终端标签页。', category: '工作区', defaultBinding: 'Ctrl+T', essential: true },
  { id: 'close_tab', label: '关闭当前标签', description: '关闭当前激活的标签页。', category: '工作区', defaultBinding: 'Ctrl+W', essential: true },
  { id: 'next_tab', label: '切换到下一个标签', description: '在标签页之间向前切换。', category: '工作区', defaultBinding: 'Ctrl+Tab', essential: true },
  { id: 'previous_tab', label: '切换到上一个标签', description: '在标签页之间向后切换。', category: '工作区', defaultBinding: 'Ctrl+Shift+Tab', essential: true },
  { id: 'activate_tab_1', label: '切换到标签 1', description: '直接激活第 1 个标签页。', category: '工作区', defaultBinding: 'Ctrl+1', essential: false },
  { id: 'activate_tab_2', label: '切换到标签 2', description: '直接激活第 2 个标签页。', category: '工作区', defaultBinding: 'Ctrl+2', essential: false },
  { id: 'activate_tab_3', label: '切换到标签 3', description: '直接激活第 3 个标签页。', category: '工作区', defaultBinding: 'Ctrl+3', essential: false },
  { id: 'activate_tab_4', label: '切换到标签 4', description: '直接激活第 4 个标签页。', category: '工作区', defaultBinding: 'Ctrl+4', essential: false },
  { id: 'activate_tab_5', label: '切换到标签 5', description: '直接激活第 5 个标签页。', category: '工作区', defaultBinding: 'Ctrl+5', essential: false },
  { id: 'activate_tab_6', label: '切换到标签 6', description: '直接激活第 6 个标签页。', category: '工作区', defaultBinding: 'Ctrl+6', essential: false },
  { id: 'activate_tab_7', label: '切换到标签 7', description: '直接激活第 7 个标签页。', category: '工作区', defaultBinding: 'Ctrl+7', essential: false },
  { id: 'activate_tab_8', label: '切换到标签 8', description: '直接激活第 8 个标签页。', category: '工作区', defaultBinding: 'Ctrl+8', essential: false },
  { id: 'activate_tab_9', label: '切换到标签 9', description: '直接激活第 9 个标签页。', category: '工作区', defaultBinding: 'Ctrl+9', essential: false },
  { id: 'toggle_view_mode', label: '切换终端 / 文件视图', description: '在 SSH 会话的终端视图和文件视图之间切换。', category: '工作区', defaultBinding: 'Ctrl+Shift+E', essential: true },
  { id: 'open_command_palette', label: '打开命令面板', description: '打开全局命令面板。', category: '面板', defaultBinding: 'Ctrl+K', essential: true },
  { id: 'open_ai_panel', label: '打开 AI 面板', description: '切换左侧 AI 助手面板。', category: '面板', defaultBinding: 'Ctrl+I', essential: true },
  { id: 'open_settings', label: '打开设置', description: '切换到设置面板与设置工作区。', category: '面板', defaultBinding: 'Ctrl+,', essential: true },
  { id: 'open_tunnels', label: '打开端口转发', description: '切换到端口转发面板。', category: '面板', defaultBinding: 'Ctrl+P', essential: true },
  { id: 'open_snippets', label: '打开命令片段', description: '切换到命令片段面板。', category: '面板', defaultBinding: 'Ctrl+Shift+S', essential: false },
  { id: 'toggle_broadcast', label: '切换广播模式', description: '在多标签时同步发送输入到所有已连接会话。', category: '工作区', defaultBinding: 'Ctrl+B', essential: true },
  { id: 'copy_terminal_selection', label: '复制终端选中内容', description: '将当前终端选中的文本复制到剪贴板。', category: '终端', defaultBinding: 'Ctrl+Shift+C', essential: true },
  { id: 'paste_to_terminal', label: '粘贴到终端', description: '将剪贴板文本发送到当前终端会话。', category: '终端', defaultBinding: 'Ctrl+Shift+V', essential: true },
  { id: 'send_terminal_ctrl_c', label: '向终端发送 Ctrl+C', description: '向当前终端发送中断控制字符。', category: '终端', defaultBinding: 'Ctrl+Alt+C', essential: false },
  { id: 'send_terminal_ctrl_l', label: '向终端发送 Ctrl+L', description: '向当前终端发送清屏控制字符。', category: '终端', defaultBinding: 'Ctrl+Alt+L', essential: false },
  { id: 'refit_terminal', label: '重新适配终端', description: '重新测量并同步终端大小到后端会话。', category: '终端', defaultBinding: 'Ctrl+Alt+R', essential: false },
  { id: 'clear_terminal_selection', label: '清空终端选区', description: '取消当前终端内容的选中状态。', category: '终端', defaultBinding: 'Ctrl+Alt+X', essential: false },
  { id: 'select_all_terminal', label: '全选终端内容', description: '选中当前终端缓冲区中的全部内容。', category: '终端', defaultBinding: 'Ctrl+Shift+A', essential: false },
  { id: 'clear_terminal_scrollback', label: '清空终端缓冲区', description: '清除当前终端的滚动缓冲区和可视区域内容。', category: '终端', defaultBinding: 'Ctrl+Shift+L', essential: false },
] as const satisfies readonly ShortcutDefinition[];

export type ShortcutActionId = typeof SHORTCUT_DEFINITIONS[number]['id'];
export type ShortcutOverrideMap = Record<string, string | null>;
export type ResolvedShortcutMap = Record<ShortcutActionId, string | null>;

const modifierOrder = ['Ctrl', 'Alt', 'Shift', 'Meta'] as const;
const modifierAliases: Record<string, typeof modifierOrder[number]> = {
  ctrl: 'Ctrl',
  control: 'Ctrl',
  cmd: 'Meta',
  command: 'Meta',
  meta: 'Meta',
  win: 'Meta',
  super: 'Meta',
  alt: 'Alt',
  option: 'Alt',
  shift: 'Shift',
};

const specialKeyAliases: Record<string, string> = {
  ',': ',',
  comma: ',',
  '.': '.',
  period: '.',
  slash: '/',
  '/': '/',
  space: 'Space',
  spacebar: 'Space',
  tab: 'Tab',
  enter: 'Enter',
  return: 'Enter',
  escape: 'Esc',
  esc: 'Esc',
  up: 'Up',
  arrowup: 'Up',
  down: 'Down',
  arrowdown: 'Down',
  left: 'Left',
  arrowleft: 'Left',
  right: 'Right',
  arrowright: 'Right',
  backspace: 'Backspace',
  delete: 'Delete',
  del: 'Delete',
  home: 'Home',
  end: 'End',
  pageup: 'PageUp',
  pagedown: 'PageDown',
};

function normalizeKeyToken(token: string): string | null {
  const trimmed = token.trim();
  if (!trimmed) return null;
  const lower = trimmed.toLowerCase();
  if (modifierAliases[lower]) return modifierAliases[lower];
  if (specialKeyAliases[lower]) return specialKeyAliases[lower];
  if (/^f([1-9]|1[0-2])$/i.test(trimmed)) return trimmed.toUpperCase();
  if (/^[a-z]$/i.test(trimmed)) return trimmed.toUpperCase();
  if (/^[0-9]$/.test(trimmed)) return trimmed;
  return trimmed.length === 1 ? trimmed.toUpperCase() : trimmed;
}

function isModifierToken(token: string): token is typeof modifierOrder[number] {
  return modifierOrder.includes(token as typeof modifierOrder[number]);
}

function normalizeShortcutTokens(tokens: string[]): string | null {
  const normalized = tokens
    .map((token) => normalizeKeyToken(token))
    .filter((token): token is string => Boolean(token));

  if (normalized.length === 0) return null;

  const modifiers = modifierOrder.filter((modifier) => normalized.includes(modifier));
  const key = normalized.find((token) => !isModifierToken(token));

  if (!key) return null;
  if (modifiers.length === 0 && !/^F([1-9]|1[0-2])$/.test(key)) return null;

  return [...modifiers, key].join('+');
}

export function normalizeShortcut(input: string | null | undefined): string | null {
  if (input == null) return null;
  const compact = input.replace(/\s+/g, '');
  if (!compact) return null;
  return normalizeShortcutTokens(compact.split('+'));
}

export function shortcutFromEvent(event: KeyboardEvent): string | null {
  const key = normalizeKeyToken(event.key);
  if (!key || isModifierToken(key)) return null;

  const modifiers: string[] = [];
  if (event.ctrlKey || event.metaKey) modifiers.push('Ctrl');
  if (event.altKey) modifiers.push('Alt');
  if (event.shiftKey) modifiers.push('Shift');

  return normalizeShortcutTokens([...modifiers, key]);
}

export function resolveShortcutBindings(overrides?: ShortcutOverrideMap): ResolvedShortcutMap {
  return SHORTCUT_DEFINITIONS.reduce((acc, definition) => {
    const override = overrides?.[definition.id];
    acc[definition.id] = override === undefined
      ? definition.defaultBinding
      : normalizeShortcut(override);
    return acc;
  }, {} as ResolvedShortcutMap);
}

export function normalizeShortcutOverrides(overrides?: ShortcutOverrideMap): ShortcutOverrideMap {
  const next: ShortcutOverrideMap = {};
  if (!overrides) return next;

  for (const definition of SHORTCUT_DEFINITIONS) {
    if (!(definition.id in overrides)) continue;
    const normalized = normalizeShortcut(overrides[definition.id]);
    next[definition.id] = normalized;
  }

  return next;
}

export function getShortcutConflicts(bindings: ResolvedShortcutMap): Array<{
  binding: string;
  actionIds: ShortcutActionId[];
}> {
  const buckets = new Map<string, ShortcutActionId[]>();
  for (const definition of SHORTCUT_DEFINITIONS) {
    const binding = bindings[definition.id];
    if (!binding) continue;
    const current = buckets.get(binding) ?? [];
    current.push(definition.id);
    buckets.set(binding, current);
  }

  return Array.from(buckets.entries())
    .filter(([, actionIds]) => actionIds.length > 1)
    .map(([binding, actionIds]) => ({ binding, actionIds }));
}

export function getConflictMap(bindings: ResolvedShortcutMap): Record<ShortcutActionId, ShortcutActionId[]> {
  const conflicts = getShortcutConflicts(bindings);
  const map = {} as Record<ShortcutActionId, ShortcutActionId[]>;
  for (const conflict of conflicts) {
    for (const actionId of conflict.actionIds) {
      map[actionId] = conflict.actionIds.filter((id) => id !== actionId);
    }
  }
  return map;
}

export function eventMatchesShortcut(event: KeyboardEvent, binding: string | null): boolean {
  if (!binding) return false;
  return shortcutFromEvent(event) === binding;
}

export function getShortcutDefinition(actionId: ShortcutActionId): ShortcutDefinition {
  return SHORTCUT_DEFINITIONS.find((definition) => definition.id === actionId) ?? SHORTCUT_DEFINITIONS[0];
}

export function getDisplayShortcut(binding: string | null): string {
  return binding ?? '已禁用';
}

export function getEssentialShortcutHints(settings: Pick<AppSettings, 'shortcut_overrides'>): Array<{
  id: ShortcutActionId;
  label: string;
  binding: string;
}> {
  const bindings = resolveShortcutBindings(settings.shortcut_overrides);
  const hints = SHORTCUT_DEFINITIONS
    .filter((definition) => definition.essential)
    .map((definition) => ({
      id: definition.id,
      label: definition.label,
      binding: bindings[definition.id],
    }));

  return hints
    .filter((item) => Boolean(item.binding))
    .map((item) => ({
      id: item.id,
      label: item.label,
      binding: item.binding as string,
    }))
    .slice(0, 6);
}

/**
 * useShortcuts hook
 *
 * 全局键盘快捷键绑定，在 App 顶层调用一次。
 * 快捷键定义与默认绑定统一由 shortcut registry 管理，并支持用户自定义覆盖。
 */

import { useEffect, useMemo } from 'react';
import { useSessionStore } from '../stores/sessionStore';
import { useUiStore, type PanelId } from '../stores/uiStore';
import { useSettingsStore } from '../stores/settingsStore';
import { api } from '../lib/tauri';
import { closeSession, openLocalTerminal } from '../lib/sessionActions';
import { terminalActionRegistry, terminalRegistry } from './useTerminal';
import { readClipboardText, writeClipboardText } from '../lib/clipboard';
import { getShortcutDefinition, resolveShortcutBindings, SHORTCUT_DEFINITIONS, eventMatchesShortcut, type ShortcutActionId } from '../lib/shortcuts';
import { useToastStore } from '../stores/toastStore';

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const editable = target.closest('input, textarea, select, [contenteditable="true"]');
  return editable instanceof HTMLElement;
}

/** 事件目标是否为 xterm 的键盘输入 textarea（终端聚焦时的实际目标） */
function isXtermInput(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && target.classList.contains('xterm-helper-textarea');
}

/**
 * 终端聚焦时仅放行不与 shell 按键冲突的快捷键：
 * 带 Shift/Alt 修饰的组合，以及 Ctrl+Tab / Ctrl+数字。
 * 纯 Ctrl+字母（如 Ctrl+K/W/P/B）必须透传给终端（readline 常用键）。
 */
function isTerminalSafeBinding(binding: string | null | undefined): boolean {
  if (!binding) return false;
  if (binding.includes('Shift+') || binding.includes('Alt+')) return true;
  return /^Ctrl\+(Tab|[1-9])$/.test(binding);
}

function togglePanelIfNeeded(panel: PanelId) {
  const state = useUiStore.getState();
  if (state.activePanel === panel && state.sidebarVisible) {
    return;
  }
  state.togglePanel(panel);
}

async function copyTerminalSelection() {
  const { activeSessionId } = useSessionStore.getState();
  if (!activeSessionId) return;
  const term = terminalRegistry.get(activeSessionId);
  const selection = term?.getSelection() ?? '';
  if (!selection) return;
  try {
    await writeClipboardText(selection);
  } catch {
    useToastStore.getState().show({ type: 'error', message: '复制终端选中内容失败' });
  }
}

async function writeToShortcutTargets(text: string) {
  const { activeSessionId, broadcastMode, sessions } = useSessionStore.getState();
  if (!activeSessionId) return;

  const bytes = Array.from(new TextEncoder().encode(text));
  const targetIds = new Set<string>([activeSessionId]);

  if (broadcastMode) {
    for (const [sessionId, info] of Object.entries(sessions)) {
      if (sessionId !== activeSessionId && info.state === 'connected') {
        targetIds.add(sessionId);
      }
    }
  }

  await Promise.all(Array.from(targetIds).map(async (sessionId) => {
    await api.sessionWrite(sessionId, bytes);
  }));
}

async function pasteToTerminal() {
  const { activeSessionId } = useSessionStore.getState();
  if (!activeSessionId) return;
  try {
    const text = await readClipboardText();
    if (!text) return;
    await writeToShortcutTargets(text);
    terminalRegistry.get(activeSessionId)?.focus();
  } catch {
    useToastStore.getState().show({ type: 'error', message: '粘贴到终端失败' });
  }
}

function selectAllTerminal() {
  const { activeSessionId } = useSessionStore.getState();
  if (!activeSessionId) return;
  const term = terminalRegistry.get(activeSessionId);
  term?.selectAll();
  term?.focus();
}

function clearTerminalScrollback() {
  const { activeSessionId } = useSessionStore.getState();
  if (!activeSessionId) return;
  const term = terminalRegistry.get(activeSessionId);
  term?.clear();
  term?.focus();
}

function clearTerminalSelection() {
  const { activeSessionId } = useSessionStore.getState();
  if (!activeSessionId) return;
  const term = terminalRegistry.get(activeSessionId);
  term?.clearSelection();
  term?.focus();
}

async function sendTerminalControl(control: string, actionLabel: string) {
  const { activeSessionId } = useSessionStore.getState();
  if (!activeSessionId) return;

  try {
    await writeToShortcutTargets(control);
    terminalRegistry.get(activeSessionId)?.focus();
  } catch {
    useToastStore.getState().show({ type: 'error', message: `${actionLabel} 发送失败` });
  }
}

function refitTerminal() {
  const { activeSessionId } = useSessionStore.getState();
  if (!activeSessionId) return;
  terminalActionRegistry.get(activeSessionId)?.refit();
}

async function executeShortcutAction(actionId: ShortcutActionId) {
  switch (actionId) {
    case 'close_tab': {
      const { activeSessionId, removeSession } = useSessionStore.getState();
      if (activeSessionId) {
        void closeSession(activeSessionId);
        removeSession(activeSessionId);
      }
      return;
    }
    case 'new_connection':
      useUiStore.getState().setShowConnectionForm(true);
      return;
    case 'new_local_terminal':
      await openLocalTerminal();
      return;
    case 'next_tab':
    case 'previous_tab': {
      const { tabOrder, activeSessionId, setActiveSession } = useSessionStore.getState();
      if (tabOrder.length <= 1 || !activeSessionId) return;
      const idx = tabOrder.indexOf(activeSessionId);
      if (idx === -1) return;
      const nextIdx = actionId === 'previous_tab'
        ? (idx - 1 + tabOrder.length) % tabOrder.length
        : (idx + 1) % tabOrder.length;
      setActiveSession(tabOrder[nextIdx]);
      return;
    }
    case 'activate_tab_1':
    case 'activate_tab_2':
    case 'activate_tab_3':
    case 'activate_tab_4':
    case 'activate_tab_5':
    case 'activate_tab_6':
    case 'activate_tab_7':
    case 'activate_tab_8':
    case 'activate_tab_9': {
      const { tabOrder, setActiveSession } = useSessionStore.getState();
      const index = Number(actionId.replace('activate_tab_', '')) - 1;
      if (index >= 0 && index < tabOrder.length) {
        setActiveSession(tabOrder[index]);
      }
      return;
    }
    case 'toggle_view_mode': {
      const { activeSessionId, toggleViewMode } = useSessionStore.getState();
      if (activeSessionId) toggleViewMode(activeSessionId);
      return;
    }
    case 'open_ai_panel':
      togglePanelIfNeeded('ai');
      return;
    case 'open_command_palette':
      useUiStore.getState().setCommandPaletteOpen(true);
      return;
    case 'open_settings':
      togglePanelIfNeeded('settings');
      return;
    case 'open_tunnels':
      togglePanelIfNeeded('tunnels');
      return;
    case 'open_snippets':
      togglePanelIfNeeded('snippets');
      return;
    case 'toggle_broadcast':
      useSessionStore.getState().toggleBroadcast();
      return;
    case 'copy_terminal_selection':
      await copyTerminalSelection();
      return;
    case 'paste_to_terminal':
      await pasteToTerminal();
      return;
    case 'send_terminal_ctrl_c':
      await sendTerminalControl('\u0003', 'Ctrl+C');
      return;
    case 'send_terminal_ctrl_l':
      await sendTerminalControl('\u000c', 'Ctrl+L');
      return;
    case 'refit_terminal':
      refitTerminal();
      return;
    case 'clear_terminal_selection':
      clearTerminalSelection();
      return;
    case 'select_all_terminal':
      selectAllTerminal();
      return;
    case 'clear_terminal_scrollback':
      clearTerminalScrollback();
      return;
    default:
      return;
  }
}

export function useShortcuts() {
  const shortcutOverrides = useSettingsStore((s) => s.settings.shortcut_overrides);
  const resolvedBindings = useMemo(
    () => resolveShortcutBindings(shortcutOverrides),
    [shortcutOverrides],
  );

  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if (event.isComposing) return;
      const inTerminal = isXtermInput(event.target);
      if (!inTerminal && isEditableTarget(event.target)) return;

      for (const definition of SHORTCUT_DEFINITIONS) {
        const binding = resolvedBindings[definition.id];
        if (!eventMatchesShortcut(event, binding)) continue;
        if (inTerminal && !isTerminalSafeBinding(binding)) return;

        event.preventDefault();
        void executeShortcutAction(definition.id);
        return;
      }
    };

    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [resolvedBindings]);
}

export function getShortcutTooltip(actionId: ShortcutActionId, overrides: ReturnType<typeof resolveShortcutBindings>): string {
  const definition = getShortcutDefinition(actionId);
  const binding = overrides[actionId];
  return binding ? `${definition.label} (${binding})` : definition.label;
}

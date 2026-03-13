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
import { openLocalTerminal } from '../lib/sessionActions';
import { terminalRegistry } from './useTerminal';
import { readClipboardText, writeClipboardText } from '../lib/clipboard';
import { getShortcutDefinition, resolveShortcutBindings, SHORTCUT_DEFINITIONS, eventMatchesShortcut, type ShortcutActionId } from '../lib/shortcuts';
import { useToastStore } from '../stores/toastStore';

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

async function pasteToTerminal() {
  const { activeSessionId } = useSessionStore.getState();
  if (!activeSessionId) return;
  try {
    const text = await readClipboardText();
    if (!text) return;
    const bytes = Array.from(new TextEncoder().encode(text));
    await api.sessionWrite(activeSessionId, bytes);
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

async function executeShortcutAction(actionId: ShortcutActionId) {
  switch (actionId) {
    case 'close_tab': {
      const { activeSessionId, removeSession } = useSessionStore.getState();
      if (activeSessionId) {
        api.sessionDisconnect(activeSessionId).catch(() => {});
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
      if (event.defaultPrevented || event.isComposing) return;

      for (const definition of SHORTCUT_DEFINITIONS) {
        const binding = resolvedBindings[definition.id];
        if (!eventMatchesShortcut(event, binding)) continue;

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

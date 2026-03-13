import type { AppSettings } from './tauri';

export type AiToolPermissionMode = AppSettings['ai_tool_permission_mode'];

export interface CommandPolicyResult {
  decision: 'allow' | 'ask' | 'deny';
  reason: string;
  matchedPattern?: string;
}

export const DEFAULT_AI_TOOL_APPROVAL_DENYLIST = [
  'rm(\\s.*)?',
  'telnet(\\s.*)?',
  'rsync(\\s.*)?',
  'scp(\\s.*)?',
  'ssh(\\s.*)?',
  'host(\\s.*)?',
  'nslookup(\\s.*)?',
  'dig(\\s.*)?',
  'wget(\\s.*)?',
  'source(\\s.*)?',
  'exec(\\s.*)?',
  'eval(\\s.*)?',
  'curl(\\s.*)?',
  'zsh(\\s.*)?',
  'sh(\\s.*)?',
  'pwsh(\\s.*)?',
  'fish(\\s.*)?',
  'bash(\\s.*)?',
];

export function isValidRegexPattern(pattern: string): boolean {
  try {
    new RegExp(pattern);
    return true;
  } catch {
    return false;
  }
}

export function matchesCommandPattern(pattern: string, command: string): boolean {
  const normalizedPattern = pattern.trim();
  const normalizedCommand = command.trim();
  if (!normalizedPattern || !normalizedCommand) return false;

  try {
    return new RegExp(normalizedPattern).test(normalizedCommand);
  } catch {
    return false;
  }
}

export function sanitizeDenylist(patterns: string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const pattern of patterns) {
    const normalized = pattern.trim();
    if (!normalized || seen.has(normalized)) continue;
    seen.add(normalized);
    result.push(normalized);
  }
  return result;
}

export function evaluateCommandPolicy(
  mode: AiToolPermissionMode,
  command: string,
  denylist: string[],
): CommandPolicyResult {
  if (mode === 'deny_all') {
    return {
      decision: 'deny',
      reason: '当前策略为“全部拒绝”，AI 工具命令不会自动执行。',
    };
  }

  const matchedPattern = sanitizeDenylist(denylist).find((pattern) =>
    matchesCommandPattern(pattern, command),
  );

  if (mode === 'ask') {
    return {
      decision: 'ask',
      reason: matchedPattern
        ? `当前策略为“每次询问”，且命中了审批名单正则：${matchedPattern}`
        : '当前策略为“每次询问”，执行前需要你的确认。',
      matchedPattern,
    };
  }

  if (matchedPattern) {
    return {
      decision: 'ask',
      reason: `命令命中了审批名单正则：${matchedPattern}`,
      matchedPattern,
    };
  }

  return {
    decision: 'allow',
    reason: '当前策略允许自动执行该命令。',
  };
}

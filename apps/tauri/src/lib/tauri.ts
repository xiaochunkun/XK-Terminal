/**
 * Tauri invoke/listen 封装层
 *
 * 前端组件只通过此模块与 Rust 后端通信，保持单一入口。
 */

import { invoke } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import { open, save } from '@tauri-apps/plugin-dialog';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type SessionId = string;

export type Protocol = 'ssh' | 'telnet' | 'local' | 'rdp' | 'vnc' | 'ftp';

export interface AuthMethod {
  type: 'Password' | 'Key' | 'None';
  password?: string;
  private_key_path?: string;
  passphrase?: string;
}

export interface JumpHost {
  host: string;
  port: number;
  username: string;
  auth: AuthMethod;
  auth_ref: string;
}

export interface Tunnel {
  local_port: number;
  remote_host: string;
  remote_port: number;
  direction: 'LocalForward' | 'RemoteForward' | 'Dynamic';
}

export interface ConnectionConfig {
  id: string;
  name: string;
  protocol: Protocol;
  host: string;
  port: number;
  username: string;
  auth_ref: string;
  group_id: string | null;
  tag_color: number | null;
  jump_host: JumpHost | null;
  tunnels: Tunnel[];
  forward_agent: boolean;
  use_tls: boolean;
  created_at: number;
  updated_at: number;
}

export interface Group {
  id: string;
  name: string;
  collapsed: boolean;
}

/** 统一文件条目（SFTP 和 FTP 共用，与 Rust FileEntry 对齐） */
export interface FileEntry {
  name: string;
  path: string;
  is_dir: boolean;
  size: number;
  permissions: string | null;
  modified: number | null;   // Unix timestamp (seconds)
  owner: string | null;
  is_symlink: boolean;
  link_target: string | null;
}

// ── AI 类型 ──

export interface AiConfig {
  endpoint: string;
  model: string;
  api_key_ref: string;
  max_tokens: number;
  temperature: number;
}

export type Role = 'system' | 'user' | 'assistant' | 'tool';

export interface ToolCall {
  id: string;
  type: string;
  function: { name: string; arguments: string };
}

export interface ChatMessage {
  role: Role;
  content: string | null;
  reasoning_content?: string | null;
  tool_calls?: ToolCall[];
  tool_call_id?: string;
}

export interface AiChatResponse {
  content: string | null;
  reasoning_content: string | null;
  tool_calls: ToolCall[] | null;
  finish_reason: string;
}

export interface ExecResult {
  stdout: string;
  stderr: string;
  exit_code: number;
  duration_ms: number;
}

// ── 监控类型 ──

export interface TopProcess {
  pid: number;
  name: string;
  value: number;
  memory_mb: number;
}

export interface SystemMetrics {
  timestamp: string;
  cpu_percent: number;
  mem_percent: number;
  mem_used_mb: number;
  mem_total_mb: number;
  disk_percent: number;
  load_avg: string;
  uptime: string;
  net_rx_bytes: number;
  net_tx_bytes: number;
  top_cpu_processes: TopProcess[];
  top_mem_processes: TopProcess[];
}

// ── 批量执行类型 ──

export interface BatchExecResult {
  id: string;
  success: boolean;
  stdout: string;
  stderr: string;
  exit_code: number;
  error: string | null;
}

// ── 快照类型 ──

export interface SnapshotSection {
  key: string;
  label: string;
  data: string;
}

export interface ServerSnapshot {
  id: string;
  time: number;
  host: string;
  hostAddr: string;
  sections: SnapshotSection[];
}

// ── 设置类型 ──

export interface AppSettings {
  ai: AiConfig;
  never_ask_shortcut: boolean;
  font_size: number;
  terminal_font_size: number;
  ai_debug_log_enabled: boolean;
  ai_debug_log_max_kb: number;
  ai_tool_max_rounds: number;
  ai_tool_permission_mode: 'ask' | 'allow_all' | 'deny_all';
  ai_tool_approval_denylist: string[];
  shortcut_overrides: Record<string, string | null>;
}

// ── 端口转发类型 ──

export type TunnelTransport =
  | { type: 'ExistingConnection'; connection_id: string }
  | { type: 'Standalone'; host: string; port: number; username: string; auth_ref: string; jump_host?: JumpHost | null };

export interface PortForwardRule {
  id: string;
  name: string;
  direction: 'LocalForward' | 'RemoteForward' | 'Dynamic';
  local_port: number;
  remote_host: string;
  remote_port: number;
  transport: TunnelTransport;
  auto_start: boolean;
  enabled: boolean;
}

export interface TunnelInfo {
  id: string;
  rule: PortForwardRule;
  state: string;
}

// ---------------------------------------------------------------------------
// Commands (invoke wrappers)
// ---------------------------------------------------------------------------

export const api = {
  /** 创建本地终端会话，返回 sessionId */
  localConnect: () => invoke<SessionId>('local_connect'),

  /** 创建 SSH 终端会话，返回 sessionId */
  sshConnect: (config: ConnectionConfig) =>
    invoke<SessionId>('ssh_connect', { config }),

  /** 创建 FTP 文件会话，返回 sessionId */
  ftpConnect: (config: ConnectionConfig) =>
    invoke<SessionId>('ftp_connect', { config }),

  /** 测试连接是否可达 */
  testConnection: (config: ConnectionConfig) =>
    invoke<string>('test_connection', { config }),

  /** 向会话写入数据（用户键盘输入） */
  sessionWrite: (id: SessionId, data: number[]) =>
    invoke<void>('session_write', { id, data }),

  /** 调整终端尺寸 */
  sessionResize: (id: SessionId, cols: number, rows: number) =>
    invoke<void>('session_resize', { id, cols, rows }),

  /** 断开会话 */
  sessionDisconnect: (id: SessionId) =>
    invoke<void>('session_disconnect', { id }),

  /** 同步当前 MCP 激活会话 */
  mcpSetActiveSession: (sessionId: string | null) =>
    invoke<void>('mcp_set_active_session', { sessionId }),

  /** 设置开机自启动 */
  setAutostart: (enabled: boolean) =>
    invoke<void>('set_autostart', { enabled }),

  /** 读取开机自启动状态 */
  getAutostart: () =>
    invoke<boolean>('get_autostart'),

  // ── 存储层 CRUD ──

  /** 获取所有连接配置 */
  getConnections: () => invoke<ConnectionConfig[]>('get_connections'),

  /** 保存/更新连接配置 */
  saveConnection: (conn: ConnectionConfig) =>
    invoke<void>('save_connection', { conn }),

  /** 删除连接配置 */
  deleteConnection: (id: string) =>
    invoke<void>('delete_connection', { id }),

  /** 获取所有分组 */
  getGroups: () => invoke<Group[]>('get_groups'),

  /** 保存分组列表 */
  saveGroups: (groups: Group[]) =>
    invoke<void>('save_groups', { groups }),

  /** 设置密钥 */
  setSecret: (key: string, value: string) =>
    invoke<void>('set_secret', { key, value }),

  /** 获取密钥 */
  getSecret: (key: string) =>
    invoke<string | null>('get_secret', { key }),

  /** 删除密钥 */
  deleteSecret: (key: string) =>
    invoke<void>('delete_secret', { key }),

  /** 导出连接配置到 JSON 文件 */
  exportConnections: (filePath: string) =>
    invoke<void>('export_connections', { filePath }),

  /** 导入连接配置（返回导入数量） */
  importConnections: (filePath: string) =>
    invoke<number>('import_connections', { filePath }),

  // ── 文件管理（SFTP / FTP）──

  /** 为 SSH 会话初始化 SFTP 子系统 */
  initSftp: (id: SessionId) =>
    invoke<void>('init_sftp', { id }),

  /** 列出远程目录 */
  fileList: (id: SessionId, path: string) =>
    invoke<FileEntry[]>('file_list', { id, path }),

  /** 创建远程目录 */
  fileMkdir: (id: SessionId, path: string) =>
    invoke<void>('file_mkdir', { id, path }),

  /** 删除远程文件或目录 */
  fileDelete: (id: SessionId, path: string, isDir: boolean) =>
    invoke<void>('file_delete', { id, path, isDir }),

  /** 重命名远程文件或目录 */
  fileRename: (id: SessionId, oldPath: string, newPath: string) =>
    invoke<void>('file_rename', { id, oldPath, newPath }),

  /** 上传本地文件到远程 */
  fileUpload: (id: SessionId, localPath: string, remotePath: string, transferId: string) =>
    invoke<void>('file_upload', { id, localPath, remotePath, transferId }),

  /** 暂停传输 */
  transferPause: (transferId: string) =>
    invoke<void>('transfer_pause', { transferId }),

  /** 恢复传输 */
  transferResume: (transferId: string) =>
    invoke<void>('transfer_resume', { transferId }),

  /** 取消传输 */
  transferCancel: (transferId: string) =>
    invoke<void>('transfer_cancel', { transferId }),

  /** 下载远程文件到本地 */
  fileDownload: (id: SessionId, remotePath: string, localPath: string, transferId: string) =>
    invoke<void>('file_download', { id, remotePath, localPath, transferId }),

  /** 读取远程文件内容（文本） */
  fileRead: (id: SessionId, path: string) =>
    invoke<string>('file_read', { id, path }),

  /** 写入远程文件内容（文本） */
  fileWrite: (id: SessionId, path: string, content: string) =>
    invoke<void>('file_write', { id, path, content }),

  /** 递归下载远程目录到本地 */
  fileDownloadDir: (id: SessionId, remoteDir: string, localDir: string, transferId?: string) =>
    invoke<void>('file_download_dir', { id, remoteDir, localDir, transferId }),

  /** 修改远程文件权限 */
  fileChmod: (id: SessionId, path: string, mode: number) =>
    invoke<void>('file_chmod', { id, path, mode }),

  /** 递归上传本地目录到远程 */
  fileUploadDir: (id: SessionId, localDir: string, remoteDir: string, transferId?: string) =>
    invoke<void>('file_upload_dir', { id, localDir, remoteDir, transferId }),

  /** 跨服务器传输文件 */
  fileTransfer: (srcId: SessionId, dstId: SessionId, srcPath: string, dstDir: string) =>
    invoke<void>('file_transfer', { srcId, dstId, srcPath, dstDir }),

  // ── AI ──

  /** AI 对话（调用 OpenAI 兼容 API） */
  aiChat: (
    config: AiConfig,
    apiKey: string,
    messages: ChatMessage[],
    useTools: boolean,
    conversationId?: string,
  ) => invoke<AiChatResponse>('ai_chat', { config, apiKey, messages, useTools, conversationId }),

  /** 在 SSH 会话上执行命令并返回结果 */
  sessionExec: (
    id: SessionId,
    command: string,
    conversationId?: string,
    round?: number,
    toolCallId?: string,
  ) => invoke<ExecResult>('session_exec', { id, command, conversationId, round, toolCallId }),

  // ── Telnet ──

  /** 响应主机密钥验证请求 */
  hostKeyRespond: (sessionId: string, accept: boolean) =>
    invoke<void>('host_key_respond', { sessionId, accept }),

  /** 创建 Telnet 终端会话，返回 sessionId */
  telnetConnect: (config: ConnectionConfig) =>
    invoke<SessionId>('telnet_connect', { config }),

  // ── RDP / VNC ──

  /** 启动 RDP 外部程序（mstsc） */
  rdpLaunch: (config: ConnectionConfig) =>
    invoke<void>('rdp_launch', { config }),

  /** 启动 VNC 外部程序 */
  vncLaunch: (config: ConnectionConfig) =>
    invoke<void>('vnc_launch', { config }),

  // ── 端口转发 ──

  /** 启动隧道，返回 tunnelId */
  tunnelStart: (rule: PortForwardRule) =>
    invoke<string>('tunnel_start', { rule }),

  /** 停止隧道 */
  tunnelStop: (id: string) =>
    invoke<void>('tunnel_stop', { id }),

  /** 列出运行中的隧道 */
  tunnelList: () =>
    invoke<TunnelInfo[]>('tunnel_list'),

  /** 获取持久化的隧道规则 */
  getTunnels: () =>
    invoke<PortForwardRule[]>('get_tunnels'),

  /** 保存隧道规则 */
  saveTunnels: (tunnels: PortForwardRule[]) =>
    invoke<void>('save_tunnels', { tunnels }),

  // ── 监控 ──

  /** 采集系统指标 */
  monitorCollect: (id: SessionId) =>
    invoke<SystemMetrics>('monitor_collect', { id }),

  // ── 批量执行 ──

  /** 批量执行命令 */
  batchExec: (ids: string[], command: string) =>
    invoke<BatchExecResult[]>('batch_exec', { ids, command }),

  // ── 快照 ──

  /** 采集服务器快照 */
  snapshotCapture: (id: SessionId) =>
    invoke<SnapshotSection[]>('snapshot_capture', { id }),

  // ── 设置 ──

  /** 获取应用设置 */
  getSettings: () =>
    invoke<AppSettings>('get_settings'),

  /** 保存应用设置 */
  saveSettings: (settings: AppSettings) =>
    invoke<void>('save_settings', { settings }),
};

// ---------------------------------------------------------------------------
// Events (listen wrappers)
// ---------------------------------------------------------------------------

/**
 * 监听会话数据输出（PTY → 前端）
 *
 * bridge.rs 发送 payload 为 (session_id, Vec<u8>) 的元组
 */
export function onSessionData(
  cb: (id: SessionId, data: Uint8Array) => void,
): Promise<UnlistenFn> {
  return listen<[string, number[]]>('session:data', (event) => {
    const [id, raw] = event.payload;
    cb(id, new Uint8Array(raw));
  });
}

/**
 * 监听会话状态变更
 *
 * bridge.rs 发送 payload 为 (session_id, state_string) 的元组
 */
export function onSessionState(
  cb: (id: SessionId, state: string) => void,
): Promise<UnlistenFn> {
  return listen<[string, string]>('session:state', (event) => {
    const [id, state] = event.payload;
    cb(id, state);
  });
}

/**
 * 监听会话关闭
 *
 * bridge.rs 发送 payload 为 session_id 字符串
 */
export function onSessionClosed(
  cb: (id: SessionId) => void,
): Promise<UnlistenFn> {
  return listen<string>('session:closed', (event) => {
    cb(event.payload);
  });
}

/**
 * 监听文件传输进度
 */
export interface TransferProgressPayload {
  session_id: string;
  /** 发起传输时生成的任务 ID（旧事件可能为 null） */
  transfer_id: string | null;
  file_name: string;
  files_done: number;
  files_total: number;
  bytes_done: number;
  bytes_total: number;
}

export function onTransferProgress(
  cb: (payload: TransferProgressPayload) => void,
): Promise<UnlistenFn> {
  return listen<TransferProgressPayload>('transfer:progress', (event) => {
    cb(event.payload);
  });
}

/**
 * 监听主机密钥验证请求
 */
export interface HostKeyVerifyPayload {
  session_id: string;
  host: string;
  port: number;
  key_type: string;
  fingerprint: string;
  is_new: boolean;
  old_fingerprint: string | null;
}

export function onHostKeyVerify(
  cb: (payload: HostKeyVerifyPayload) => void,
): Promise<UnlistenFn> {
  return listen<HostKeyVerifyPayload>('host_key:verify', (event) => {
    cb(event.payload);
  });
}

// ---------------------------------------------------------------------------
// File Dialogs
// ---------------------------------------------------------------------------

/** 打开文件选择对话框（上传用） */
export async function pickUploadFiles(): Promise<string[] | null> {
  const result = await open({ multiple: true, title: '选择要上传的文件' });
  if (!result) return null;
  return Array.isArray(result) ? result : [result];
}

/** 打开保存文件对话框（下载用） */
export async function pickDownloadPath(fileName: string): Promise<string | null> {
  return await save({ defaultPath: fileName, title: '下载到本地' });
}

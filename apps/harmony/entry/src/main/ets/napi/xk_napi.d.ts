/**
 * XK-Terminal NAPI 类型声明
 *
 * 对应 Rust crates/xk-napi 导出的所有函数和类型。
 * 通过 `import xkNapi from 'libxk_napi.so'` 加载。
 */

/** 返回 Rust 核心版本字符串 */
export function xkCoreVersion(): string;

/** 认证方式 */
export interface NapiAuthMethod {
  /** "password" | "key" | "none" */
  authType: string;
  password?: string;
  privateKeyPath?: string;
  passphrase?: string;
}

/** 连接配置 */
export interface NapiConnectionConfig {
  name: string;
  /** "Ssh" | "Telnet" | "Ftp" */
  protocol: string;
  host: string;
  port: number;
  username: string;
  auth: NapiAuthMethod;
  useTls: boolean;
}

/** 保存的连接 */
export interface NapiSavedConnection {
  id: string;
  name: string;
  protocol: string;
  host: string;
  port: number;
  username: string;
  groupId?: string;
  tagColor?: number;
}

/** 文件条目 */
export interface NapiFileEntry {
  name: string;
  path: string;
  isDir: boolean;
  size: number;
  permissions?: string;
  modified?: number;
}

/** AI 配置 */
export interface NapiAiConfig {
  endpoint: string;
  model: string;
  apiKey: string;
  maxTokens: number;
  temperature: number;
}

/** AI 聊天消息 */
export interface NapiChatMessage {
  /** "system" | "user" | "assistant" | "tool" */
  role: string;
  content: string;
}

/** AI 响应 */
export interface NapiAiResponse {
  content: string;
  toolCallsJson?: string;
}

/** 会话事件 */
export interface NapiSessionEvent {
  /** "data" | "state_changed" | "closed" */
  eventType: string;
  sessionId: string;
  data?: ArrayBuffer;
  state?: string;
}

/** 会话事件回调 */
export type SessionEventCallback = (event: NapiSessionEvent) => void;

/** SessionManager — 核心管理器 */
export class NapiSessionManager {
  constructor(configDir: string, onEvent: SessionEventCallback);

  // 密钥管理
  setSecret(key: string, value: string): void;
  deleteSecret(key: string): void;

  // 连接
  connect(config: NapiConnectionConfig): Promise<string>;
  write(sessionId: string, data: ArrayBuffer): Promise<void>;
  resize(sessionId: string, cols: number, rows: number): Promise<void>;
  disconnect(sessionId: string): Promise<void>;
  sessionCount(): Promise<number>;

  // 连接 CRUD
  listConnections(): Promise<NapiSavedConnection[]>;
  saveConnection(conn: NapiSavedConnection): Promise<void>;
  deleteConnection(id: string): Promise<void>;
  connectSaved(id: string, password: string): Promise<string>;

  // SFTP
  initSftp(sessionId: string): Promise<void>;
  fileList(sessionId: string, path: string): Promise<NapiFileEntry[]>;
  fileMkdir(sessionId: string, path: string): Promise<void>;
  fileDelete(sessionId: string, path: string, isDir: boolean): Promise<void>;
  fileRename(sessionId: string, oldPath: string, newPath: string): Promise<void>;
  fileRead(sessionId: string, path: string): Promise<string>;
  fileWrite(sessionId: string, path: string, content: string): Promise<void>;
  fileUpload(sessionId: string, localPath: string, remotePath: string): Promise<void>;
  fileDownload(sessionId: string, remotePath: string, localPath: string): Promise<void>;

  // AI
  aiChat(config: NapiAiConfig, messages: NapiChatMessage[]): Promise<NapiAiResponse>;
  exec(sessionId: string, command: string): Promise<string>;

  // 端口转发
  startTunnel(ruleJson: string): Promise<string>;
  stopTunnel(id: string): Promise<void>;
  listTunnels(): Promise<string>;

  // 监控/快照
  monitorCollect(sessionId: string): Promise<string>;
  snapshotCapture(sessionId: string): Promise<string>;
}

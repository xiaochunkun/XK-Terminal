/**
 * 连接持久化服务
 *
 * 封装 NapiSessionManager 的连接 CRUD 操作，
 * 适配鸿蒙沙箱路径（context.filesDir）。
 *
 * 工作流程：
 *   1. EntryAbility.onCreate → ConnectionService.init(context)
 *   2. 初始化 NapiSessionManager（configDir = context.filesDir）
 *   3. 从 SecretStore 加载密钥 → pushAllToNapi
 *   4. 列表/保存/删除 → 通过 NAPI 调用 Rust StorageService
 */

import { hilog } from '@kit.PerformanceAnalysisKit';
import { Context } from '@kit.AbilityKit';
import { getSecretStore, SecretStore } from './SecretStore';
// import xkNapi from 'libxk_napi.so';

const TAG = 'ConnectionService';
const DOMAIN = 0x0000;

/** 连接配置（与 NapiSavedConnection 对应）*/
export interface SavedConnection {
  id: string;
  name: string;
  protocol: string;
  host: string;
  port: number;
  username: string;
  groupId: string;
  tagColor: number;
}

export class ConnectionService {
  private manager: any = null;  // NapiSessionManager
  private secretStore: SecretStore;
  private configDir: string = '';
  private initialized: boolean = false;

  constructor() {
    this.secretStore = getSecretStore();
  }

  /**
   * 初始化服务
   * @param context 应用上下文
   */
  async init(context: Context): Promise<void> {
    if (this.initialized) return;

    this.configDir = context.filesDir;
    hilog.info(DOMAIN, TAG, 'Config dir: %{public}s', this.configDir);

    // 初始化 SecretStore
    await this.secretStore.init(context);

    // TODO: 取消注释以启用 NAPI
    // this.manager = new xkNapi.NapiSessionManager(
    //   this.configDir,
    //   (event) => this.handleEvent(event)
    // );

    // 将所有密钥推送到 Rust 层
    // await this.secretStore.pushAllToNapi(this.manager);

    this.initialized = true;
    hilog.info(DOMAIN, TAG, 'ConnectionService initialized');
  }

  /** NAPI 事件回调（转发给注册的监听器）*/
  private eventListeners: Array<(eventType: string, sessionId: string, data?: ArrayBuffer, state?: string) => void> = [];

  onEvent(listener: (eventType: string, sessionId: string, data?: ArrayBuffer, state?: string) => void): void {
    this.eventListeners.push(listener);
  }

  private handleEvent(event: any): void {
    for (const listener of this.eventListeners) {
      listener(event.eventType, event.sessionId, event.data?.buffer, event.state);
    }
  }

  // ── 连接 CRUD ──

  /** 列出所有保存的连接 */
  async listConnections(): Promise<SavedConnection[]> {
    this.checkInit();
    try {
      // TODO: 启用 NAPI
      // const conns = await this.manager.listConnections();
      // return conns.map(c => ({
      //   id: c.id, name: c.name, protocol: c.protocol,
      //   host: c.host, port: c.port, username: c.username,
      //   groupId: c.groupId || '', tagColor: c.tagColor || 0
      // }));
      return [];
    } catch (err) {
      hilog.error(DOMAIN, TAG, 'listConnections failed: %{public}s', JSON.stringify(err));
      return [];
    }
  }

  /** 保存连接 + 密码 */
  async saveConnection(conn: SavedConnection, password: string): Promise<void> {
    this.checkInit();
    try {
      // 密码存入 SecretStore
      if (password) {
        const secretKey = `${conn.id}_pwd`;
        await this.secretStore.set(secretKey, password);
        // 推送到 NAPI
        // this.manager.setSecret(secretKey, password);
      }

      // 保存连接配置
      // await this.manager.saveConnection({
      //   id: conn.id, name: conn.name, protocol: conn.protocol,
      //   host: conn.host, port: conn.port, username: conn.username,
      //   groupId: conn.groupId || undefined,
      //   tagColor: conn.tagColor >= 0 ? conn.tagColor : undefined
      // });

      hilog.info(DOMAIN, TAG, 'Connection saved: %{public}s', conn.name);
    } catch (err) {
      hilog.error(DOMAIN, TAG, 'saveConnection failed: %{public}s', JSON.stringify(err));
      throw err;
    }
  }

  /** 删除连接 + 关联密码 */
  async deleteConnection(connId: string): Promise<void> {
    this.checkInit();
    try {
      // 删除密码
      await this.secretStore.delete(`${connId}_pwd`);
      // this.manager.deleteSecret(`${connId}_pwd`);

      // 删除连接
      // await this.manager.deleteConnection(connId);

      hilog.info(DOMAIN, TAG, 'Connection deleted: %{public}s', connId);
    } catch (err) {
      hilog.error(DOMAIN, TAG, 'deleteConnection failed: %{public}s', JSON.stringify(err));
      throw err;
    }
  }

  // ── 会话操作 ──

  /** 使用保存的连接建立会话 */
  async connectSaved(connId: string): Promise<string> {
    this.checkInit();
    // 确保密码已推送
    await this.secretStore.pushToNapi(this.manager, `${connId}_pwd`);
    // return await this.manager.connectSaved(connId, '');
    return '';
  }

  /** 快速连接（不保存） */
  async quickConnect(config: any): Promise<string> {
    this.checkInit();
    // return await this.manager.connect(config);
    return '';
  }

  /** 写入会话数据 */
  async write(sessionId: string, data: ArrayBuffer): Promise<void> {
    // await this.manager.write(sessionId, data);
  }

  /** 调整终端大小 */
  async resize(sessionId: string, cols: number, rows: number): Promise<void> {
    // await this.manager.resize(sessionId, cols, rows);
  }

  /** 断开会话 */
  async disconnect(sessionId: string): Promise<void> {
    // await this.manager.disconnect(sessionId);
  }

  /** 初始化 SFTP */
  async initSftp(sessionId: string): Promise<void> {
    // await this.manager.initSftp(sessionId);
  }

  /** 获取 NAPI manager 引用（供高级功能使用）*/
  getManager(): any {
    return this.manager;
  }

  private checkInit(): void {
    if (!this.initialized) {
      throw new Error('ConnectionService not initialized');
    }
  }
}

/** 全局单例 */
let _instance: ConnectionService | null = null;

export function getConnectionService(): ConnectionService {
  if (!_instance) {
    _instance = new ConnectionService();
  }
  return _instance;
}

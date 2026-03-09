/**
 * 鸿蒙密钥库 SecretStore
 *
 * 使用 @ohos.security.huks 管理 AES 加密密钥，
 * 使用 @ohos.data.preferences 存储加密后的密文。
 *
 * 工作流程：
 *   1. 首次启动时在 HUKS 中生成 AES-256-GCM 密钥
 *   2. set(key, value): 用 HUKS 密钥加密 → 存入 Preferences
 *   3. get(key): 从 Preferences 读密文 → 用 HUKS 密钥解密
 *   4. delete(key): 从 Preferences 删除
 *
 * 通过 NapiSessionManager.setSecret() 将解密后的明文推送给 Rust 层。
 */

import { huks } from '@kit.UniversalKeystoreKit';
import { preferences } from '@kit.ArkData';
import { hilog } from '@kit.PerformanceAnalysisKit';
import { util } from '@kit.ArkTS';
import { Context } from '@kit.AbilityKit';

const TAG = 'SecretStore';
const DOMAIN = 0x0000;

const HUKS_KEY_ALIAS = 'xk_terminal_secret_key';
const PREFS_NAME = 'xk_secrets';

/** HUKS 密钥属性：AES-256-GCM */
function getKeyProperties(): huks.HuksOptions {
  return {
    properties: [
      { tag: huks.HuksTag.HUKS_TAG_ALGORITHM, value: huks.HuksKeyAlg.HUKS_ALG_AES },
      { tag: huks.HuksTag.HUKS_TAG_PURPOSE, value: huks.HuksKeyPurpose.HUKS_KEY_PURPOSE_ENCRYPT | huks.HuksKeyPurpose.HUKS_KEY_PURPOSE_DECRYPT },
      { tag: huks.HuksTag.HUKS_TAG_KEY_SIZE, value: huks.HuksKeySize.HUKS_AES_KEY_SIZE_256 },
      { tag: huks.HuksTag.HUKS_TAG_BLOCK_MODE, value: huks.HuksCipherMode.HUKS_MODE_GCM },
      { tag: huks.HuksTag.HUKS_TAG_PADDING, value: huks.HuksKeyPadding.HUKS_PADDING_NONE },
    ]
  };
}

/** 加密用的 HUKS 参数 */
function getEncryptOptions(nonce: Uint8Array): huks.HuksOptions {
  return {
    properties: [
      { tag: huks.HuksTag.HUKS_TAG_ALGORITHM, value: huks.HuksKeyAlg.HUKS_ALG_AES },
      { tag: huks.HuksTag.HUKS_TAG_PURPOSE, value: huks.HuksKeyPurpose.HUKS_KEY_PURPOSE_ENCRYPT },
      { tag: huks.HuksTag.HUKS_TAG_KEY_SIZE, value: huks.HuksKeySize.HUKS_AES_KEY_SIZE_256 },
      { tag: huks.HuksTag.HUKS_TAG_BLOCK_MODE, value: huks.HuksCipherMode.HUKS_MODE_GCM },
      { tag: huks.HuksTag.HUKS_TAG_PADDING, value: huks.HuksKeyPadding.HUKS_PADDING_NONE },
      { tag: huks.HuksTag.HUKS_TAG_NONCE, value: nonce },
      { tag: huks.HuksTag.HUKS_TAG_ASSOCIATED_DATA, value: stringToUint8Array('xk-terminal') },
    ],
    inData: new Uint8Array(0),
  };
}

/** 解密用的 HUKS 参数 */
function getDecryptOptions(nonce: Uint8Array): huks.HuksOptions {
  return {
    properties: [
      { tag: huks.HuksTag.HUKS_TAG_ALGORITHM, value: huks.HuksKeyAlg.HUKS_ALG_AES },
      { tag: huks.HuksTag.HUKS_TAG_PURPOSE, value: huks.HuksKeyPurpose.HUKS_KEY_PURPOSE_DECRYPT },
      { tag: huks.HuksTag.HUKS_TAG_KEY_SIZE, value: huks.HuksKeySize.HUKS_AES_KEY_SIZE_256 },
      { tag: huks.HuksTag.HUKS_TAG_BLOCK_MODE, value: huks.HuksCipherMode.HUKS_MODE_GCM },
      { tag: huks.HuksTag.HUKS_TAG_PADDING, value: huks.HuksKeyPadding.HUKS_PADDING_NONE },
      { tag: huks.HuksTag.HUKS_TAG_NONCE, value: nonce },
      { tag: huks.HuksTag.HUKS_TAG_ASSOCIATED_DATA, value: stringToUint8Array('xk-terminal') },
    ],
    inData: new Uint8Array(0),
  };
}

function stringToUint8Array(str: string): Uint8Array {
  const encoder = new util.TextEncoder();
  return encoder.encodeInto(str);
}

function uint8ArrayToString(arr: Uint8Array): string {
  const decoder = util.TextDecoder.create('utf-8');
  return decoder.decodeToString(arr);
}

function uint8ArrayToBase64(arr: Uint8Array): string {
  const base64 = new util.Base64Helper();
  return base64.encodeToStringSync(arr);
}

function base64ToUint8Array(str: string): Uint8Array {
  const base64 = new util.Base64Helper();
  return base64.decodeSync(str);
}

function generateNonce(): Uint8Array {
  const nonce = new Uint8Array(12);
  for (let i = 0; i < 12; i++) {
    nonce[i] = Math.floor(Math.random() * 256);
  }
  return nonce;
}

export class SecretStore {
  private prefs: preferences.Preferences | null = null;
  private initialized: boolean = false;

  /**
   * 初始化 SecretStore
   * @param context 应用上下文（用于 Preferences）
   */
  async init(context: Context): Promise<void> {
    if (this.initialized) return;

    // 初始化 Preferences
    this.prefs = await preferences.getPreferences(context, PREFS_NAME);

    // 确保 HUKS 密钥存在
    await this.ensureKeyExists();

    this.initialized = true;
    hilog.info(DOMAIN, TAG, 'SecretStore initialized');
  }

  /** 检查并创建 HUKS 加密密钥 */
  private async ensureKeyExists(): Promise<void> {
    try {
      const exists = await huks.isKeyItemExist(HUKS_KEY_ALIAS, getKeyProperties());
      if (!exists) {
        hilog.info(DOMAIN, TAG, 'Generating HUKS key...');
        await huks.generateKeyItem(HUKS_KEY_ALIAS, getKeyProperties());
        hilog.info(DOMAIN, TAG, 'HUKS key generated');
      }
    } catch (err) {
      hilog.error(DOMAIN, TAG, 'HUKS key check/generate failed: %{public}s', JSON.stringify(err));
      throw err;
    }
  }

  /**
   * 存储密钥
   * @param key 密钥名
   * @param value 明文值
   */
  async set(key: string, value: string): Promise<void> {
    this.checkInit();
    try {
      const plaintext = stringToUint8Array(value);
      const nonce = generateNonce();

      // 三段式加密：init → update → finish
      const encryptOptions = getEncryptOptions(nonce);
      const handle = await huks.initSession(HUKS_KEY_ALIAS, encryptOptions);

      encryptOptions.inData = plaintext;
      const updateResult = await huks.updateSession(handle.handle!, encryptOptions);

      const finishOptions: huks.HuksOptions = {
        properties: encryptOptions.properties,
        inData: new Uint8Array(0),
      };
      const finishResult = await huks.finishSession(handle.handle!, finishOptions);

      // 合并 update + finish 的输出
      const cipherParts: Uint8Array[] = [];
      if (updateResult.outData && updateResult.outData.byteLength > 0) {
        cipherParts.push(new Uint8Array(updateResult.outData));
      }
      if (finishResult.outData && finishResult.outData.byteLength > 0) {
        cipherParts.push(new Uint8Array(finishResult.outData));
      }

      // 计算总长度并合并
      let totalLen = 0;
      cipherParts.forEach(p => totalLen += p.length);
      const ciphertext = new Uint8Array(totalLen);
      let offset = 0;
      cipherParts.forEach(p => {
        ciphertext.set(p, offset);
        offset += p.length;
      });

      // 存储格式：base64(nonce) + ":" + base64(ciphertext)
      const stored = uint8ArrayToBase64(nonce) + ':' + uint8ArrayToBase64(ciphertext);
      await this.prefs!.put(key, stored);
      await this.prefs!.flush();

      hilog.info(DOMAIN, TAG, 'Secret stored: %{public}s', key);
    } catch (err) {
      hilog.error(DOMAIN, TAG, 'Failed to store secret %{public}s: %{public}s', key, JSON.stringify(err));
      throw err;
    }
  }

  /**
   * 获取密钥
   * @param key 密钥名
   * @returns 明文值，不存在返回 null
   */
  async get(key: string): Promise<string | null> {
    this.checkInit();
    try {
      const stored = await this.prefs!.get(key, '') as string;
      if (!stored) return null;

      const parts = stored.split(':');
      if (parts.length !== 2) return null;

      const nonce = base64ToUint8Array(parts[0]);
      const ciphertext = base64ToUint8Array(parts[1]);

      // 三段式解密：init → update → finish
      const decryptOptions = getDecryptOptions(nonce);
      const handle = await huks.initSession(HUKS_KEY_ALIAS, decryptOptions);

      decryptOptions.inData = ciphertext;
      const updateResult = await huks.updateSession(handle.handle!, decryptOptions);

      const finishOptions: huks.HuksOptions = {
        properties: decryptOptions.properties,
        inData: new Uint8Array(0),
      };
      const finishResult = await huks.finishSession(handle.handle!, finishOptions);

      // 合并输出
      const plainParts: Uint8Array[] = [];
      if (updateResult.outData && updateResult.outData.byteLength > 0) {
        plainParts.push(new Uint8Array(updateResult.outData));
      }
      if (finishResult.outData && finishResult.outData.byteLength > 0) {
        plainParts.push(new Uint8Array(finishResult.outData));
      }

      let totalLen = 0;
      plainParts.forEach(p => totalLen += p.length);
      const plaintext = new Uint8Array(totalLen);
      let offset = 0;
      plainParts.forEach(p => {
        plaintext.set(p, offset);
        offset += p.length;
      });

      return uint8ArrayToString(plaintext);
    } catch (err) {
      hilog.error(DOMAIN, TAG, 'Failed to get secret %{public}s: %{public}s', key, JSON.stringify(err));
      return null;
    }
  }

  /**
   * 删除密钥
   * @param key 密钥名
   */
  async delete(key: string): Promise<void> {
    this.checkInit();
    try {
      await this.prefs!.delete(key);
      await this.prefs!.flush();
      hilog.info(DOMAIN, TAG, 'Secret deleted: %{public}s', key);
    } catch (err) {
      hilog.error(DOMAIN, TAG, 'Failed to delete secret %{public}s: %{public}s', key, JSON.stringify(err));
    }
  }

  /**
   * 列出所有已存储的密钥名
   */
  async keys(): Promise<string[]> {
    this.checkInit();
    const all = await this.prefs!.getAll();
    return Object.keys(all);
  }

  /**
   * 将密钥推送到 NAPI SessionManager
   * 在 connect_saved 前调用，确保 Rust 侧能访问凭据
   */
  async pushToNapi(manager: any, key: string): Promise<void> {
    const value = await this.get(key);
    if (value !== null) {
      manager.setSecret(key, value);
    }
  }

  /**
   * 将所有密钥推送到 NAPI SessionManager
   */
  async pushAllToNapi(manager: any): Promise<void> {
    const allKeys = await this.keys();
    for (const key of allKeys) {
      await this.pushToNapi(manager, key);
    }
  }

  private checkInit(): void {
    if (!this.initialized) {
      throw new Error('SecretStore not initialized. Call init() first.');
    }
  }
}

/** 全局单例 */
let _instance: SecretStore | null = null;

export function getSecretStore(): SecretStore {
  if (!_instance) {
    _instance = new SecretStore();
  }
  return _instance;
}

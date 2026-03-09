import { useState, useCallback } from 'react';
import { api, type ConnectionConfig } from '../../lib/tauri';
import { useConnectionStore } from '../../stores/connectionStore';
import { useToastStore } from '../../stores/toastStore';
import {
  IconX,
  IconCheckCircle,
  IconAlertCircle,
  IconLock,
  IconFileKey,
  IconFolder,
  IconConnTelnet,
  IconConnRDP,
  IconConnVNC,
  IconChevronDown,
} from '../../lib/icons';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface ConnectionFormProps {
  mode: 'create' | 'edit';
  initial?: ConnectionConfig | null;
  onSave: (conn: ConnectionConfig) => void;
  onCancel: () => void;
}

type AuthType = 'password' | 'key';
type ProtocolType = 'ssh' | 'ftp' | 'telnet' | 'rdp' | 'vnc';

const DEFAULT_PORTS: Record<ProtocolType, number> = {
  ssh: 22,
  ftp: 21,
  telnet: 23,
  rdp: 3389,
  vnc: 5900,
};

const TAG_COLORS = [
  'var(--primary)',   // 0 蓝
  'var(--success)',   // 1 绿
  'var(--warning)',   // 2 黄
  'var(--danger)',    // 3 红
  'var(--purple)',    // 4 紫
  'var(--pink)',      // 5 粉
  'var(--teal)',      // 6 青
  'var(--text2)',     // 7 灰
];


// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export default function ConnectionForm({
  mode,
  initial,
  onSave,
  onCancel,
}: ConnectionFormProps) {
  const groups = useConnectionStore((s) => s.groups);
  const showToast = useToastStore((s) => s.show);

  // Form state
  const [protocol, setProtocol] = useState<ProtocolType>(
    (['ssh', 'ftp', 'telnet', 'rdp', 'vnc'].includes(initial?.protocol ?? '') 
      ? initial!.protocol as ProtocolType 
      : 'ssh'),
  );
  const [name, setName] = useState(initial?.name ?? '');
  const [host, setHost] = useState(initial?.host ?? '');
  const [port, setPort] = useState(initial?.port ?? DEFAULT_PORTS[protocol]);
  const [username, setUsername] = useState(initial?.username ?? '');
  const [authType, setAuthType] = useState<AuthType>(
    initial?.auth_ref.endsWith('_key') ? 'key' : 'password',
  );
  const [password, setPassword] = useState('');
  const [keyPath, setKeyPath] = useState('');
  const [passphrase, setPassphrase] = useState('');
  const [groupId, setGroupId] = useState<string>(initial?.group_id ?? '');
  const [tagColor, setTagColor] = useState<number>(initial?.tag_color ?? 0);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<'success' | 'error' | null>(null);
  const [saving, setSaving] = useState(false);

  // Jump host state
  const [jumpEnabled, setJumpEnabled] = useState(!!initial?.jump_host);
  const [jumpHost, setJumpHost] = useState(initial?.jump_host?.host ?? '');
  const [jumpPort, setJumpPort] = useState(initial?.jump_host?.port ?? 22);
  const [jumpUsername, setJumpUsername] = useState(initial?.jump_host?.username ?? '');
  const [jumpAuthType, setJumpAuthType] = useState<AuthType>(
    initial?.jump_host?.auth_ref?.endsWith('_key') ? 'key' : 'password',
  );
  const [jumpPassword, setJumpPassword] = useState('');
  const [jumpKeyPath, setJumpKeyPath] = useState('');
  const [jumpPassphrase, setJumpPassphrase] = useState('');
  const [jumpExpanded, setJumpExpanded] = useState(!!initial?.jump_host);
  const [forwardAgent, setForwardAgent] = useState(initial?.forward_agent ?? false);
  const [useTls, setUseTls] = useState(initial?.use_tls ?? false);

  const connId = initial?.id ?? crypto.randomUUID();

  // 切换协议时调整默认端口和认证方式
  const handleProtocolChange = useCallback((p: ProtocolType) => {
    setProtocol(p);
    setPort(DEFAULT_PORTS[p]);
    if (p !== 'ssh') setAuthType('password');
  }, []);

  const buildConfig = useCallback((): ConnectionConfig => {
    const now = Date.now();
    const authSuffix = authType === 'key' ? '_key' : '_pwd';
    const jumpAuthSuffix = jumpAuthType === 'key' ? '_jump_key' : '_jump_pwd';
    return {
      id: connId,
      name: name.trim() || `${username}@${host}`,
      protocol,
      host: host.trim(),
      port,
      username: username.trim(),
      auth_ref: `${connId}${authSuffix}`,
      group_id: groupId || null,
      tag_color: tagColor,
      jump_host: (jumpEnabled && protocol === 'ssh' && jumpHost.trim()) ? {
        host: jumpHost.trim(),
        port: jumpPort,
        username: jumpUsername.trim(),
        auth: { type: 'None' },
        auth_ref: `${connId}${jumpAuthSuffix}`,
      } : null,
      tunnels: [],
      forward_agent: protocol === 'ssh' ? forwardAgent : false,
      use_tls: protocol === 'ftp' ? useTls : false,
      created_at: initial?.created_at ?? now,
      updated_at: now,
    };
  }, [connId, name, host, port, username, authType, groupId, tagColor, initial, protocol, jumpEnabled, jumpHost, jumpPort, jumpUsername, jumpAuthType, forwardAgent, useTls]);

  const getSecretValue = (): string => {
    if (authType === 'password') return password;
    // For key auth, store JSON with path + optional passphrase
    return JSON.stringify({ private_key_path: keyPath, passphrase: passphrase || null });
  };

  const needsUsername = protocol === 'ssh';
  const needsAuth = protocol === 'ssh' || protocol === 'ftp' || protocol === 'telnet';
  const isValid =
    host.trim().length > 0 &&
    port > 0 &&
    port <= 65535 &&
    (!needsUsername || username.trim().length > 0) &&
    (!needsAuth ||
      (authType === 'password'
        ? password.length > 0 || mode === 'edit' || protocol === 'ftp' || protocol === 'telnet'
        : keyPath.trim().length > 0));

  const getJumpSecretValue = (): string => {
    if (jumpAuthType === 'password') return jumpPassword;
    return JSON.stringify({ private_key_path: jumpKeyPath, passphrase: jumpPassphrase || null });
  };

  async function handleTest() {
    if (!isValid) return;
    setTesting(true);
    setTestResult(null);
    try {
      const config = buildConfig();
      // 直接将认证信息编码到 auth_ref（带前缀格式），
      // 后端 resolve_ssh_auth 检测到前缀后跳过 SecretStore 查询
      if (authType === 'password') {
        config.auth_ref = `password:${password}`;
      } else {
        config.auth_ref = passphrase
          ? `key:${keyPath}:${passphrase}`
          : `key:${keyPath}`;
      }
      // 跳板机直传认证信息
      if (config.jump_host) {
        if (jumpAuthType === 'password') {
          config.jump_host.auth = { type: 'Password', password: jumpPassword };
        } else {
          config.jump_host.auth = {
            type: 'Key',
            private_key_path: jumpKeyPath,
            passphrase: jumpPassphrase || undefined,
          };
        }
      }
      await api.testConnection(config);
      setTestResult('success');
      showToast({ type: 'success', message: '连接测试成功' });
    } catch (err) {
      setTestResult('error');
      showToast({ type: 'error', message: `连接测试失败: ${err}` });
    } finally {
      setTesting(false);
    }
  }

  async function handleSave() {
    if (!isValid) return;
    setSaving(true);
    try {
      const config = buildConfig();
      const secret = getSecretValue();
      // Only save secret if user provided a new password/key
      const hasNewSecret =
        authType === 'password' ? password.length > 0 : keyPath.trim().length > 0;

      // Jump host secret
      const jumpSecret = getJumpSecretValue();
      const hasJumpSecret = jumpEnabled && (
        jumpAuthType === 'password' ? jumpPassword.length > 0 : jumpKeyPath.trim().length > 0
      );

      if (mode === 'create') {
        await useConnectionStore.getState().addConnection(config, hasNewSecret ? secret : undefined, hasJumpSecret ? jumpSecret : undefined);
      } else {
        await useConnectionStore.getState().updateConnection(config, hasNewSecret ? secret : undefined, hasJumpSecret ? jumpSecret : undefined);
      }
      showToast({
        type: 'success',
        message: mode === 'create' ? '连接已创建' : '连接已更新',
      });
      onSave(config);
    } catch (err) {
      showToast({ type: 'error', message: `保存失败: ${err}` });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50"
      onClick={(e) => {
        if (e.target === e.currentTarget) onCancel();
      }}
    >
      <div
        className="bg-bg-surface border border-border rounded-lg w-[460px] max-h-[85vh] overflow-y-auto"
        style={{ boxShadow: 'var(--shadow-modal)' }}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-border">
          <h2 className="text-sm font-medium text-text">
            {mode === 'create'
              ? `新建 ${protocol.toUpperCase()} 连接`
              : '编辑连接'}
          </h2>
          <button
            onClick={onCancel}
            className="p-1 rounded-md hover:bg-bg-hover text-text3 hover:text-text transition-colors"
          >
            <IconX size={16} />
          </button>
        </div>

        {/* Form Body */}
        <div className="px-5 py-4 space-y-4">
          {/* Protocol */}
          <Field label="协议">
            <div className="flex gap-1 flex-wrap">
              <AuthTab
                active={protocol === 'ssh'}
                icon={<IconLock size={14} />}
                label="SSH"
                onClick={() => handleProtocolChange('ssh')}
              />
              <AuthTab
                active={protocol === 'ftp'}
                icon={<IconFolder size={14} />}
                label="FTP"
                onClick={() => handleProtocolChange('ftp')}
              />
              <AuthTab
                active={protocol === 'telnet'}
                icon={<IconConnTelnet size={14} />}
                label="Telnet"
                onClick={() => handleProtocolChange('telnet')}
              />
              <AuthTab
                active={protocol === 'rdp'}
                icon={<IconConnRDP size={14} />}
                label="RDP"
                onClick={() => handleProtocolChange('rdp')}
              />
              <AuthTab
                active={protocol === 'vnc'}
                icon={<IconConnVNC size={14} />}
                label="VNC"
                onClick={() => handleProtocolChange('vnc')}
              />
            </div>
          </Field>

          {/* Name */}
          <Field label="连接名称" optional>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="例: 生产服务器"
              className="form-input"
            />
          </Field>

          {/* Host + Port */}
          <div className="flex gap-3">
            <Field label="主机" className="flex-1">
              <input
                type="text"
                value={host}
                onChange={(e) => setHost(e.target.value)}
                placeholder="192.168.1.1 或 example.com"
                className="form-input"
              />
            </Field>
            <Field label="端口" className="w-20">
              <input
                type="number"
                value={port}
                onChange={(e) => setPort(Number(e.target.value) || DEFAULT_PORTS[protocol])}
                min={1}
                max={65535}
                className="form-input"
              />
            </Field>
          </div>

          {/* Username (hidden for VNC) */}
          {protocol !== 'vnc' && (
            <Field label="用户名" optional={protocol !== 'ssh'}>
              <input
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder={
                  protocol === 'ftp' ? '留空则匿名登录'
                    : protocol === 'telnet' ? '自动登录用户名（可选）'
                    : protocol === 'rdp' ? '远程桌面用户名（可选）'
                    : 'root'
                }
                className="form-input"
              />
            </Field>
          )}

          {/* Auth Type Tabs (SSH / FTP / Telnet only) */}
          {needsAuth && (
            <Field label="认证方式">
              <div className="flex gap-1 mb-2">
                <AuthTab
                  active={authType === 'password'}
                  icon={<IconLock size={14} />}
                  label="密码"
                  onClick={() => setAuthType('password')}
                />
                {protocol === 'ssh' && (
                  <AuthTab
                    active={authType === 'key'}
                    icon={<IconFileKey size={14} />}
                    label="密钥"
                    onClick={() => setAuthType('key')}
                  />
                )}
              </div>
              {authType === 'password' ? (
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={
                    mode === 'edit' ? '留空则保持原密码'
                      : protocol === 'ftp' ? '留空则匿名登录'
                      : protocol === 'telnet' ? '自动登录密码（可选）'
                      : '输入密码'
                  }
                  className="form-input"
                />
              ) : (
                <div className="space-y-2">
                  <input
                    type="text"
                    value={keyPath}
                    onChange={(e) => setKeyPath(e.target.value)}
                    placeholder="私钥路径 例: C:\Users\user\.ssh\id_rsa"
                    className="form-input"
                  />
                  <input
                    type="password"
                    value={passphrase}
                    onChange={(e) => setPassphrase(e.target.value)}
                    placeholder="密钥口令（可选）"
                    className="form-input"
                  />
                </div>
              )}
            </Field>
          )}

          {/* FTPS TLS */}
          {protocol === 'ftp' && (
            <label className="flex items-center gap-2 text-xs text-text2 cursor-pointer">
              <input
                type="checkbox"
                checked={useTls}
                onChange={(e) => setUseTls(e.target.checked)}
                className="accent-primary"
              />
              启用 TLS 加密（FTPS）
            </label>
          )}

          {/* SSH Agent Forwarding */}
          {protocol === 'ssh' && (
            <label className="flex items-center gap-2 text-xs text-text2 cursor-pointer">
              <input
                type="checkbox"
                checked={forwardAgent}
                onChange={(e) => setForwardAgent(e.target.checked)}
                className="accent-primary"
              />
              转发 SSH Agent（-A）
            </label>
          )}

          {/* Jump Host (SSH only) */}
          {protocol === 'ssh' && (
            <div className="border border-border rounded-md overflow-hidden">
              <button
                type="button"
                onClick={() => {
                  setJumpExpanded(!jumpExpanded);
                  if (!jumpEnabled) setJumpEnabled(true);
                }}
                className="flex items-center justify-between w-full px-3 py-2 text-xs text-text2 hover:bg-bg-hover/50 transition-colors"
              >
                <div className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={jumpEnabled}
                    onChange={(e) => {
                      e.stopPropagation();
                      setJumpEnabled(e.target.checked);
                      if (e.target.checked) setJumpExpanded(true);
                    }}
                    className="accent-primary"
                  />
                  <span>跳板机（ProxyJump）</span>
                </div>
                <IconChevronDown
                  size={14}
                  className={`transition-transform ${jumpExpanded ? 'rotate-180' : ''}`}
                />
              </button>
              {jumpExpanded && jumpEnabled && (
                <div className="px-3 pb-3 pt-1 space-y-3 border-t border-border">
                  <div className="flex gap-3">
                    <Field label="跳板机主机" className="flex-1">
                      <input
                        type="text"
                        value={jumpHost}
                        onChange={(e) => setJumpHost(e.target.value)}
                        placeholder="jump.example.com"
                        className="form-input"
                      />
                    </Field>
                    <Field label="端口" className="w-20">
                      <input
                        type="number"
                        value={jumpPort}
                        onChange={(e) => setJumpPort(Number(e.target.value) || 22)}
                        min={1}
                        max={65535}
                        className="form-input"
                      />
                    </Field>
                  </div>
                  <Field label="用户名">
                    <input
                      type="text"
                      value={jumpUsername}
                      onChange={(e) => setJumpUsername(e.target.value)}
                      placeholder="root"
                      className="form-input"
                    />
                  </Field>
                  <Field label="认证方式">
                    <div className="flex gap-1 mb-2">
                      <AuthTab
                        active={jumpAuthType === 'password'}
                        icon={<IconLock size={14} />}
                        label="密码"
                        onClick={() => setJumpAuthType('password')}
                      />
                      <AuthTab
                        active={jumpAuthType === 'key'}
                        icon={<IconFileKey size={14} />}
                        label="密钥"
                        onClick={() => setJumpAuthType('key')}
                      />
                    </div>
                    {jumpAuthType === 'password' ? (
                      <input
                        type="password"
                        value={jumpPassword}
                        onChange={(e) => setJumpPassword(e.target.value)}
                        placeholder={mode === 'edit' ? '留空则保持原密码' : '输入密码'}
                        className="form-input"
                      />
                    ) : (
                      <div className="space-y-2">
                        <input
                          type="text"
                          value={jumpKeyPath}
                          onChange={(e) => setJumpKeyPath(e.target.value)}
                          placeholder="私钥路径"
                          className="form-input"
                        />
                        <input
                          type="password"
                          value={jumpPassphrase}
                          onChange={(e) => setJumpPassphrase(e.target.value)}
                          placeholder="密钥口令（可选）"
                          className="form-input"
                        />
                      </div>
                    )}
                  </Field>
                </div>
              )}
            </div>
          )}

          {/* Group */}
          <Field label="分组" optional>
            <select
              value={groupId}
              onChange={(e) => setGroupId(e.target.value)}
              className="form-input"
            >
              <option value="">未分组</option>
              {groups.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </select>
          </Field>

          {/* Tag Color */}
          <Field label="标签色" optional>
            <div className="flex gap-1.5">
              {TAG_COLORS.map((color, idx) => (
                <button
                  key={idx}
                  onClick={() => setTagColor(idx)}
                  className={`w-6 h-6 rounded-full border-2 transition-all ${
                    tagColor === idx
                      ? 'border-text scale-110'
                      : 'border-transparent hover:border-text3'
                  }`}
                  style={{ backgroundColor: color }}
                />
              ))}
            </div>
          </Field>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between px-5 py-3 border-t border-border">
          {/* Test Connection (SSH / FTP only) */}
          {(protocol === 'ssh' || protocol === 'ftp') ? (
            <button
              onClick={handleTest}
              disabled={!isValid || testing}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs
                text-text2 hover:text-text bg-bg-hover/50 hover:bg-bg-hover
                disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
            >
              {testing ? (
                <span className="animate-spin inline-block w-3.5 h-3.5 border-2 border-text3 border-t-primary rounded-full" />
              ) : testResult === 'success' ? (
                <IconCheckCircle size={14} className="text-success" />
              ) : testResult === 'error' ? (
                <IconAlertCircle size={14} className="text-danger" />
              ) : null}
              测试连接
            </button>
          ) : <div />}

          <div className="flex gap-2">
            <button
              onClick={onCancel}
              className="px-4 py-1.5 rounded-md text-xs text-text2 hover:text-text
                bg-bg-hover/50 hover:bg-bg-hover transition-colors"
            >
              取消
            </button>
            <button
              onClick={handleSave}
              disabled={!isValid || saving}
              className="px-4 py-1.5 rounded-md text-xs text-bg-deep font-medium
                bg-primary hover:bg-primary/90
                disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
            >
              {saving ? '保存中...' : mode === 'create' ? '创建' : '保存'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Sub-components
// ---------------------------------------------------------------------------

function Field({
  label,
  optional,
  className,
  children,
}: {
  label: string;
  optional?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div className={className}>
      <label className="block text-xs text-text3 mb-1">
        {label}
        {optional && <span className="ml-1 opacity-50">（可选）</span>}
      </label>
      {children}
    </div>
  );
}

function AuthTab({
  active,
  icon,
  label,
  onClick,
}: {
  active: boolean;
  icon: React.ReactNode;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs transition-colors ${
        active
          ? 'bg-primary/15 text-primary'
          : 'text-text3 hover:text-text2 hover:bg-bg-hover'
      }`}
    >
      {icon}
      {label}
    </button>
  );
}

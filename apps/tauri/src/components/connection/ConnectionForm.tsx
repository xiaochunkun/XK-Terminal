import { useState, useCallback, useRef } from 'react';
import { api, type ConnectionConfig, type Tunnel } from '../../lib/tauri';
import { useConnectionStore } from '../../stores/connectionStore';
import { useToastStore } from '../../stores/toastStore';
import { openLocalTerminal } from '../../lib/sessionActions';
import {
  IconX,
  IconCheckCircle,
  IconAlertCircle,
  IconLock,
  IconFileKey,
  IconConnFTP,
  IconConnSSH,
  IconConnLocal,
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
  initialGroupId?: string | null;
  onSave: (conn: ConnectionConfig) => void;
  onCancel: () => void;
}

type AuthType = 'password' | 'key';
type ProtocolType = 'ssh' | 'telnet' | 'local' | 'rdp' | 'vnc' | 'ftp';

const DEFAULT_PORTS: Record<ProtocolType, number> = {
  ssh: 22,
  telnet: 23,
  local: 0,
  rdp: 3389,
  vnc: 5900,
  ftp: 21,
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
  initialGroupId = null,
  onSave,
  onCancel,
}: ConnectionFormProps) {
  const groups = useConnectionStore((s) => s.groups);
  const showToast = useToastStore((s) => s.show);

  // Form state
  const [protocol, setProtocol] = useState<ProtocolType>(
    (['ssh', 'ftp', 'telnet', 'local', 'rdp', 'vnc'].includes(initial?.protocol ?? '') 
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
  const [groupId, setGroupId] = useState<string>(initial?.group_id ?? initialGroupId ?? '');
  const [tagColor, setTagColor] = useState<number>(initial?.tag_color ?? 0);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<'success' | 'error' | null>(null);
  const [saving, setSaving] = useState(false);

  // Jump host state
  const [jumpHost, setJumpHost] = useState(initial?.jump_host?.host ?? '');
  const [jumpPort, setJumpPort] = useState(initial?.jump_host?.port ?? 22);
  const [jumpUsername, setJumpUsername] = useState(initial?.jump_host?.username ?? '');
  const [jumpPassword, setJumpPassword] = useState('');
  const [jumpExpanded, setJumpExpanded] = useState(!!initial?.jump_host);

  // SSH tunnel state
  const [tunnels, setTunnels] = useState<Tunnel[]>(initial?.tunnels ?? []);
  const [tunnelExpanded, setTunnelExpanded] = useState((initial?.tunnels ?? []).length > 0);

  const [forwardAgent, setForwardAgent] = useState(initial?.forward_agent ?? false);
  const [useTls, setUseTls] = useState(initial?.use_tls ?? false);
  const backdropPressedRef = useRef(false);

  const connId = initial?.id ?? crypto.randomUUID();
  const isLocal = protocol === 'local';

  // 切换协议时调整默认端口和认证方式
  const handleProtocolChange = useCallback((p: ProtocolType) => {
    setProtocol(p);
    setPort(DEFAULT_PORTS[p]);
    if (p !== 'ssh') setAuthType('password');
  }, []);

  const buildConfig = useCallback((): ConnectionConfig => {
    const now = Date.now();
    const authSuffix = authType === 'key' ? '_key' : '_pwd';
    return {
      id: connId,
      name: name.trim() || (protocol === 'local' ? '本地终端' : `${username}@${host}`),
      protocol,
      host: host.trim(),
      port,
      username: username.trim(),
      auth_ref: protocol === 'local' ? '' : `${connId}${authSuffix}`,
      group_id: groupId || null,
      tag_color: tagColor,
      jump_host: (protocol === 'ssh' && jumpHost.trim()) ? {
        host: jumpHost.trim(),
        port: jumpPort,
        username: jumpUsername.trim(),
        auth: { type: 'None' },
        auth_ref: `${connId}_jump_pwd`,
      } : null,
      tunnels: protocol === 'ssh' ? tunnels : [],
      forward_agent: protocol === 'ssh' ? forwardAgent : false,
      use_tls: protocol === 'ftp' ? useTls : false,
      created_at: initial?.created_at ?? now,
      updated_at: now,
    };
  }, [connId, name, host, port, username, authType, groupId, tagColor, initial, protocol, jumpHost, jumpPort, jumpUsername, tunnels, forwardAgent, useTls]);

  const getSecretValue = (): string => {
    if (authType === 'password') return password;
    // For key auth, store JSON with path + optional passphrase
    return JSON.stringify({ private_key_path: keyPath, passphrase: passphrase || null });
  };

  const needsUsername = protocol === 'ssh';
  const needsAuth = protocol === 'ssh' || protocol === 'ftp' || protocol === 'telnet';
  const isValid =
    isLocal ||
    (host.trim().length > 0 &&
    port > 0 &&
    port <= 65535 &&
    (!needsUsername || username.trim().length > 0) &&
    (!needsAuth ||
      (authType === 'password'
        ? password.length > 0 || mode === 'edit' || protocol === 'ftp' || protocol === 'telnet'
        : keyPath.trim().length > 0)));

  const getJumpSecretValue = (): string => jumpPassword;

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
        config.jump_host.auth = { type: 'Password', password: jumpPassword };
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
    const config = buildConfig();
    if (isLocal) {
      setSaving(true);
      try {
        if (mode === 'create') {
          await useConnectionStore.getState().addConnection(config);
        } else {
          await useConnectionStore.getState().updateConnection(config);
        }
        const opened = await openLocalTerminal({
          name: config.name,
          connectionId: config.id,
        });
        if (!opened) {
          showToast({
            type: 'success',
            message: mode === 'create' ? '本地终端已创建' : '本地终端已更新',
          });
          onSave(config);
          return;
        }
        showToast({
          type: 'success',
          message: mode === 'create' ? '本地终端已创建并打开' : '本地终端已更新并打开',
        });
        onSave(config);
      } catch (err) {
        showToast({ type: 'error', message: `保存失败: ${err}` });
      } finally {
        setSaving(false);
      }
      return;
    }
    setSaving(true);
    try {
      const secret = getSecretValue();
      // Only save secret if user provided a new password/key
      const hasNewSecret =
        authType === 'password' ? password.length > 0 : keyPath.trim().length > 0;

      // Jump host secret
      const jumpSecret = getJumpSecretValue();
      const hasJumpSecret = jumpHost.trim().length > 0 && jumpPassword.length > 0;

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
      data-testid="connection-form-backdrop"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50"
      onMouseDown={(e) => {
        backdropPressedRef.current = e.target === e.currentTarget;
      }}
      onMouseUp={(e) => {
        const shouldClose = backdropPressedRef.current && e.target === e.currentTarget;
        backdropPressedRef.current = false;
        if (shouldClose) onCancel();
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
              ? (isLocal ? '新建本地终端' : `新建 ${protocol.toUpperCase()} 连接`)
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
          <Field label="连接类型">
            <div className="grid grid-cols-3 gap-2">
              <ProtocolCard
                active={protocol === 'ssh'}
                icon={<IconConnSSH size={16} />}
                label="SSH"
                onClick={() => handleProtocolChange('ssh')}
              />
              <ProtocolCard
                active={protocol === 'telnet'}
                icon={<IconConnTelnet size={16} />}
                label="Telnet"
                onClick={() => handleProtocolChange('telnet')}
              />
              <ProtocolCard
                active={protocol === 'local'}
                icon={<IconConnLocal size={16} />}
                label="本地终端"
                onClick={() => handleProtocolChange('local')}
              />
              <ProtocolCard
                active={protocol === 'rdp'}
                icon={<IconConnRDP size={16} />}
                label="RDP"
                onClick={() => handleProtocolChange('rdp')}
              />
              <ProtocolCard
                active={protocol === 'vnc'}
                icon={<IconConnVNC size={16} />}
                label="VNC"
                onClick={() => handleProtocolChange('vnc')}
              />
              <ProtocolCard
                active={protocol === 'ftp'}
                icon={<IconConnFTP size={16} />}
                label="FTP"
                onClick={() => handleProtocolChange('ftp')}
              />
            </div>
          </Field>

          {/* Name */}
          <Field label="连接名称" optional>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={isLocal ? '例: 我的终端' : '例: 生产服务器'}
              className="form-input"
            />
          </Field>

          {!isLocal && (
            <>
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
              />
              转发 SSH Agent（-A）
            </label>
          )}

          {/* ▶ 跳板机 (可选) */}
          {protocol === 'ssh' && (
            <div>
              <button
                type="button"
                onClick={() => setJumpExpanded(!jumpExpanded)}
                className="flex items-center gap-1.5 text-xs text-text2 hover:text-text transition-colors"
              >
                <IconChevronDown
                  size={12}
                  className={`transition-transform ${jumpExpanded ? '' : '-rotate-90'}`}
                />
                跳板机 (可选)
              </button>
              {jumpExpanded && (
                <div className="mt-2 border border-border rounded-md px-3 py-3 space-y-3">
                  <div className="flex gap-3">
                    <Field label="跳板机主机" className="flex-1">
                      <input
                        type="text"
                        value={jumpHost}
                        onChange={(e) => setJumpHost(e.target.value)}
                        placeholder="10.0.0.1"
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
                  <Field label="密码">
                    <input
                      type="password"
                      value={jumpPassword}
                      onChange={(e) => setJumpPassword(e.target.value)}
                      placeholder={mode === 'edit' ? '留空则保持原密码' : '跳板机密码'}
                      className="form-input"
                    />
                  </Field>
                </div>
              )}
            </div>
          )}

          {/* ▶ SSH 隧道 (可选) */}
          {protocol === 'ssh' && (
            <div>
              <button
                type="button"
                onClick={() => setTunnelExpanded(!tunnelExpanded)}
                className="flex items-center gap-1.5 text-xs text-text2 hover:text-text transition-colors"
              >
                <IconChevronDown
                  size={12}
                  className={`transition-transform ${tunnelExpanded ? '' : '-rotate-90'}`}
                />
                SSH 隧道 (可选)
              </button>
              {tunnelExpanded && (
                <div className="mt-2 border border-border rounded-md px-3 py-3 space-y-2">
                  {tunnels.map((t, i) => (
                    <div key={i} className="flex items-center gap-1.5">
                      <select
                        value={t.direction}
                        onChange={(e) => {
                          const dir = e.target.value as Tunnel['direction'];
                          setTunnels(tunnels.map((tt, ii) => ii === i ? { ...tt, direction: dir } : tt));
                        }}
                        className="form-input w-16 text-[11px] px-1 py-1"
                      >
                        <option value="LocalForward">本地</option>
                        <option value="RemoteForward">远程</option>
                      </select>
                      <input
                        type="number"
                        value={t.local_port || ''}
                        onChange={(e) => {
                          const v = Number(e.target.value) || 0;
                          setTunnels(tunnels.map((tt, ii) => ii === i ? { ...tt, local_port: v } : tt));
                        }}
                        placeholder="本地端口"
                        min={1}
                        max={65535}
                        className="form-input w-[72px] text-[11px] px-1.5 py-1"
                      />
                      <span className="text-text3 text-xs shrink-0">→</span>
                      <input
                        type="text"
                        value={t.remote_host}
                        onChange={(e) => {
                          setTunnels(tunnels.map((tt, ii) => ii === i ? { ...tt, remote_host: e.target.value } : tt));
                        }}
                        placeholder="127.0.0.1"
                        className="form-input flex-1 min-w-0 text-[11px] px-1.5 py-1"
                      />
                      <input
                        type="number"
                        value={t.remote_port || ''}
                        onChange={(e) => {
                          const v = Number(e.target.value) || 0;
                          setTunnels(tunnels.map((tt, ii) => ii === i ? { ...tt, remote_port: v } : tt));
                        }}
                        placeholder="远程端口"
                        min={1}
                        max={65535}
                        className="form-input w-[72px] text-[11px] px-1.5 py-1"
                      />
                      <button
                        type="button"
                        onClick={() => setTunnels(tunnels.filter((_, ii) => ii !== i))}
                        className="shrink-0 p-0.5 rounded text-danger/60 hover:text-danger hover:bg-danger/10 transition-colors"
                      >
                        <IconX size={13} />
                      </button>
                    </div>
                  ))}
                  <button
                    type="button"
                    onClick={() => setTunnels([...tunnels, { local_port: 0, remote_host: '127.0.0.1', remote_port: 0, direction: 'LocalForward' }])}
                    className="flex items-center gap-1 text-[11px] text-primary hover:text-primary/80 transition-colors mt-1"
                  >
                    + 添加隧道
                  </button>
                </div>
              )}
            </div>
          )}

            </>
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
          {!isLocal && (protocol === 'ssh' || protocol === 'ftp') ? (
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
              {saving ? '保存中...' : isLocal ? (mode === 'create' ? '创建并打开' : '保存并打开') : mode === 'create' ? '创建' : '保存'}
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

function ProtocolCard({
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
      className={`flex min-h-[56px] flex-col items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-xs transition-all ${
        active
          ? 'border-primary bg-primary/15 text-primary'
          : 'border-border bg-bg-deep/70 text-text2 hover:border-primary/30 hover:bg-bg-hover/60 hover:text-text'
      }`}
    >
      <span className="flex items-center justify-center">
        {icon}
      </span>
      <span className="leading-none">{label}</span>
    </button>
  );
}

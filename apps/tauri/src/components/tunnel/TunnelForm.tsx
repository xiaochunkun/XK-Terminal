import { useState, useEffect } from 'react';
import { useTunnelStore } from '../../stores/tunnelStore';
import { useConnectionStore } from '../../stores/connectionStore';
import { IconX } from '../../lib/icons';
import type { PortForwardRule, TunnelTransport } from '../../lib/tauri';

interface TunnelFormProps {
  initial: PortForwardRule | null;
  onSave: () => void;
  onCancel: () => void;
}

type Direction = 'LocalForward' | 'RemoteForward' | 'Dynamic';
type TransportType = 'existing' | 'standalone';

const defaultRule: Omit<PortForwardRule, 'id'> = {
  name: '',
  direction: 'LocalForward',
  local_port: 8080,
  remote_host: '127.0.0.1',
  remote_port: 3306,
  transport: { type: 'ExistingConnection', connection_id: '' },
  auto_start: false,
  enabled: true,
};

export default function TunnelForm({ initial, onSave, onCancel }: TunnelFormProps) {
  const saveRule = useTunnelStore((s) => s.saveRule);
  const connections = useConnectionStore((s) => s.connections);
  const sshConnections = connections.filter((c) => c.protocol === 'ssh');

  const [name, setName] = useState(initial?.name ?? defaultRule.name);
  const [direction, setDirection] = useState<Direction>(initial?.direction ?? defaultRule.direction);
  const [localPort, setLocalPort] = useState(initial?.local_port ?? defaultRule.local_port);
  const [remoteHost, setRemoteHost] = useState(initial?.remote_host ?? defaultRule.remote_host);
  const [remotePort, setRemotePort] = useState(initial?.remote_port ?? defaultRule.remote_port);
  const [autoStart, setAutoStart] = useState(initial?.auto_start ?? defaultRule.auto_start);
  const [enabled, setEnabled] = useState(initial?.enabled ?? defaultRule.enabled);

  // Transport
  const [transportType, setTransportType] = useState<TransportType>(
    initial?.transport.type === 'Standalone' ? 'standalone' : 'existing',
  );
  const [connectionId, setConnectionId] = useState(
    initial?.transport.type === 'ExistingConnection' ? initial.transport.connection_id : (sshConnections[0]?.id ?? ''),
  );
  const [standaloneHost, setStandaloneHost] = useState(
    initial?.transport.type === 'Standalone' ? initial.transport.host : '',
  );
  const [standalonePort, setStandalonePort] = useState(
    initial?.transport.type === 'Standalone' ? initial.transport.port : 22,
  );
  const [standaloneUser, setStandaloneUser] = useState(
    initial?.transport.type === 'Standalone' ? initial.transport.username : '',
  );
  const [standaloneAuth, setStandaloneAuth] = useState(
    initial?.transport.type === 'Standalone' ? initial.transport.auth_ref : '',
  );

  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  // Set default connectionId when ssh connections load
  useEffect(() => {
    if (transportType === 'existing' && !connectionId && sshConnections.length > 0) {
      setConnectionId(sshConnections[0].id);
    }
  }, [sshConnections, transportType, connectionId]);

  function validate(): boolean {
    const errs: Record<string, string> = {};
    if (!name.trim()) errs.name = '请输入规则名称';
    if (localPort < 1 || localPort > 65535) errs.localPort = '端口范围 1-65535';
    if (direction !== 'Dynamic') {
      if (!remoteHost.trim()) errs.remoteHost = '请输入远程主机';
      if (remotePort < 1 || remotePort > 65535) errs.remotePort = '端口范围 1-65535';
    }
    if (transportType === 'existing' && !connectionId) {
      errs.connectionId = '请选择 SSH 连接';
    }
    if (transportType === 'standalone') {
      if (!standaloneHost.trim()) errs.standaloneHost = '请输入主机地址';
      if (!standaloneUser.trim()) errs.standaloneUser = '请输入用户名';
    }
    setErrors(errs);
    return Object.keys(errs).length === 0;
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!validate()) return;

    setSaving(true);
    try {
      const transport: TunnelTransport =
        transportType === 'existing'
          ? { type: 'ExistingConnection', connection_id: connectionId }
          : {
              type: 'Standalone',
              host: standaloneHost,
              port: standalonePort,
              username: standaloneUser,
              auth_ref: standaloneAuth,
            };

      const rule: PortForwardRule = {
        id: initial?.id ?? crypto.randomUUID(),
        name: name.trim(),
        direction,
        local_port: localPort,
        remote_host: direction === 'Dynamic' ? '' : remoteHost.trim(),
        remote_port: direction === 'Dynamic' ? 0 : remotePort,
        transport,
        auto_start: autoStart,
        enabled,
      };

      await saveRule(rule);
      onSave();
    } finally {
      setSaving(false);
    }
  }

  const inputCls =
    'w-full px-2.5 py-1.5 rounded-md bg-bg-deep border border-border text-sm text-text placeholder:text-text3 focus:border-primary focus:outline-none transition-colors';
  const labelCls = 'block text-xs text-text2 mb-1';
  const errorCls = 'text-xs text-red-400 mt-0.5';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50">
      <div className="w-[420px] max-h-[85vh] bg-bg-surface rounded-xl border border-border shadow-2xl flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-border">
          <h2 className="text-sm font-medium text-text">
            {initial ? '编辑端口转发规则' : '新建端口转发规则'}
          </h2>
          <button onClick={onCancel} className="text-text3 hover:text-text transition-colors">
            <IconX size={16} />
          </button>
        </div>

        {/* Form */}
        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto px-4 py-3 space-y-3">
          {/* Name */}
          <div>
            <label className={labelCls}>规则名称</label>
            <input
              className={inputCls}
              placeholder="如：公司内网 MySQL"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
            {errors.name && <p className={errorCls}>{errors.name}</p>}
          </div>

          {/* Direction */}
          <div>
            <label className={labelCls}>转发方向</label>
            <select
              className={inputCls}
              value={direction}
              onChange={(e) => setDirection(e.target.value as Direction)}
            >
              <option value="LocalForward">本地转发 (Local Forward, -L)</option>
              <option value="RemoteForward">远程转发 (Remote Forward, -R)</option>
              <option value="Dynamic">动态代理 (SOCKS5, -D)</option>
            </select>
          </div>

          {/* Local port */}
          <div>
            <label className={labelCls}>本地端口</label>
            <input
              type="number"
              className={inputCls}
              min={1}
              max={65535}
              value={localPort}
              onChange={(e) => setLocalPort(Number(e.target.value))}
            />
            {errors.localPort && <p className={errorCls}>{errors.localPort}</p>}
          </div>

          {/* Remote host + port (hidden for Dynamic) */}
          {direction !== 'Dynamic' && (
            <div className="grid grid-cols-[1fr_100px] gap-2">
              <div>
                <label className={labelCls}>远程主机</label>
                <input
                  className={inputCls}
                  placeholder="如：127.0.0.1 或 mysql.internal"
                  value={remoteHost}
                  onChange={(e) => setRemoteHost(e.target.value)}
                />
                {errors.remoteHost && <p className={errorCls}>{errors.remoteHost}</p>}
              </div>
              <div>
                <label className={labelCls}>远程端口</label>
                <input
                  type="number"
                  className={inputCls}
                  min={1}
                  max={65535}
                  value={remotePort}
                  onChange={(e) => setRemotePort(Number(e.target.value))}
                />
                {errors.remotePort && <p className={errorCls}>{errors.remotePort}</p>}
              </div>
            </div>
          )}

          {/* Transport source */}
          <div>
            <label className={labelCls}>SSH 传输来源</label>
            <div className="flex gap-3 mt-1">
              <label className="flex items-center gap-1.5 text-xs text-text2 cursor-pointer">
                <input
                  type="radio"
                  name="transport"
                  value="existing"
                  checked={transportType === 'existing'}
                  onChange={() => setTransportType('existing')}
                  className="accent-primary"
                />
                复用已有连接
              </label>
              <label className="flex items-center gap-1.5 text-xs text-text2 cursor-pointer">
                <input
                  type="radio"
                  name="transport"
                  value="standalone"
                  checked={transportType === 'standalone'}
                  onChange={() => setTransportType('standalone')}
                  className="accent-primary"
                />
                独立 SSH 配置
              </label>
            </div>
          </div>

          {transportType === 'existing' ? (
            <div>
              <label className={labelCls}>选择 SSH 连接</label>
              <select
                className={inputCls}
                value={connectionId}
                onChange={(e) => setConnectionId(e.target.value)}
              >
                {sshConnections.length === 0 && (
                  <option value="">暂无 SSH 连接配置</option>
                )}
                {sshConnections.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.host}:{c.port})
                  </option>
                ))}
              </select>
              {errors.connectionId && <p className={errorCls}>{errors.connectionId}</p>}
            </div>
          ) : (
            <div className="space-y-2 pl-3 border-l-2 border-border">
              <div className="grid grid-cols-[1fr_80px] gap-2">
                <div>
                  <label className={labelCls}>主机</label>
                  <input
                    className={inputCls}
                    placeholder="host"
                    value={standaloneHost}
                    onChange={(e) => setStandaloneHost(e.target.value)}
                  />
                  {errors.standaloneHost && <p className={errorCls}>{errors.standaloneHost}</p>}
                </div>
                <div>
                  <label className={labelCls}>端口</label>
                  <input
                    type="number"
                    className={inputCls}
                    value={standalonePort}
                    onChange={(e) => setStandalonePort(Number(e.target.value))}
                  />
                </div>
              </div>
              <div>
                <label className={labelCls}>用户名</label>
                <input
                  className={inputCls}
                  placeholder="root"
                  value={standaloneUser}
                  onChange={(e) => setStandaloneUser(e.target.value)}
                />
                {errors.standaloneUser && <p className={errorCls}>{errors.standaloneUser}</p>}
              </div>
              <div>
                <label className={labelCls}>密码 / 密钥引用</label>
                <input
                  className={inputCls}
                  placeholder="auth_ref (如 password:xxx)"
                  value={standaloneAuth}
                  onChange={(e) => setStandaloneAuth(e.target.value)}
                />
              </div>
            </div>
          )}

          {/* Options */}
          <div className="flex items-center gap-4 pt-1">
            <label className="flex items-center gap-1.5 text-xs text-text2 cursor-pointer">
              <input
                type="checkbox"
                checked={autoStart}
                onChange={(e) => setAutoStart(e.target.checked)}
                className="accent-primary"
              />
              应用启动时自动开启
            </label>
            <label className="flex items-center gap-1.5 text-xs text-text2 cursor-pointer">
              <input
                type="checkbox"
                checked={enabled}
                onChange={(e) => setEnabled(e.target.checked)}
                className="accent-primary"
              />
              启用
            </label>
          </div>
        </form>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2 px-4 py-3 border-t border-border">
          <button
            type="button"
            onClick={onCancel}
            className="px-3 py-1.5 rounded-md text-xs text-text2 hover:bg-bg-hover transition-colors"
          >
            取消
          </button>
          <button
            onClick={handleSubmit as unknown as () => void}
            disabled={saving}
            className="px-4 py-1.5 rounded-md text-xs bg-primary text-white hover:bg-primary/90
              disabled:opacity-50 transition-colors"
          >
            {saving ? '保存中...' : initial ? '保存修改' : '创建规则'}
          </button>
        </div>
      </div>
    </div>
  );
}

import { useState, useEffect, useCallback } from 'react';
import { api, onHostKeyVerify, type HostKeyVerifyPayload } from '../../lib/tauri';
import { IconAlertCircle } from '../../lib/icons';

/**
 * 主机密钥验证对话框
 *
 * 监听 `host_key:verify` 事件，弹出确认对话框：
 * - 首次连接：显示指纹，询问是否信任
 * - 密钥变更：警告可能的中间人攻击，显示新旧指纹
 */
export default function HostKeyDialog() {
  // 队列：多个会话同时请求验证时逐个处理，避免后到请求覆盖前一个导致其永久挂起
  const [requests, setRequests] = useState<HostKeyVerifyPayload[]>([]);
  const request = requests[0] ?? null;

  useEffect(() => {
    const unlisten = onHostKeyVerify((payload) => {
      setRequests((prev) => [...prev, payload]);
    });
    return () => {
      unlisten.then((fn) => fn());
    };
  }, []);

  const respond = useCallback(
    async (accept: boolean) => {
      if (!request) return;
      try {
        await api.hostKeyRespond(request.session_id, accept);
      } catch (err) {
        console.error('host_key_respond error:', err);
      }
      setRequests((prev) => prev.slice(1));
    },
    [request],
  );

  if (!request) return null;

  const hostDisplay =
    request.port === 22
      ? request.host
      : `${request.host}:${request.port}`;

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60">
      <div
        className="bg-bg-surface border border-border rounded-lg w-[420px] overflow-hidden"
        style={{ boxShadow: 'var(--shadow-modal)' }}
      >
        {/* Header */}
        <div className="flex items-center gap-2 px-5 py-3.5 border-b border-border">
          <IconAlertCircle
            size={18}
            className={request.is_new ? 'text-warning' : 'text-danger'}
          />
          <h2 className="text-sm font-medium text-text">
            {request.is_new ? '未知主机密钥' : '主机密钥已变更'}
          </h2>
        </div>

        {/* Body */}
        <div className="px-5 py-4 space-y-3 text-xs text-text2">
          {request.is_new ? (
            <p>
              首次连接到 <span className="text-text font-medium">{hostDisplay}</span>，
              无法验证主机真实性。
            </p>
          ) : (
            <div className="space-y-2">
              <p className="text-danger font-medium text-sm">
                警告：主机密钥与已知记录不匹配！
              </p>
              <p>
                服务器 <span className="text-text font-medium">{hostDisplay}</span> 的密钥已发生变化，
                这可能意味着中间人攻击或服务器重装。
              </p>
              {request.old_fingerprint && (
                <div className="bg-danger/10 border border-danger/20 rounded px-3 py-2">
                  <div className="text-text3 mb-1">原指纹：</div>
                  <code className="text-[11px] text-danger break-all">
                    {request.old_fingerprint}
                  </code>
                </div>
              )}
            </div>
          )}

          <div className="bg-bg-hover rounded px-3 py-2.5">
            <div className="text-text3 mb-1">
              {request.key_type} 指纹：
            </div>
            <code className="text-[11px] text-text font-mono break-all">
              {request.fingerprint}
            </code>
          </div>

          <p className="text-text3">
            {request.is_new
              ? '确认后将记录此密钥，后续连接将自动验证。'
              : '如果确认更新，旧密钥将被替换。'}
          </p>
        </div>

        {/* Footer */}
        <div className="flex justify-end gap-2 px-5 py-3 border-t border-border">
          <button
            onClick={() => respond(false)}
            className="px-4 py-1.5 rounded-md text-xs text-text2 hover:text-text
              bg-bg-hover/50 hover:bg-bg-hover transition-colors"
          >
            拒绝
          </button>
          <button
            onClick={() => respond(true)}
            className={`px-4 py-1.5 rounded-md text-xs font-medium transition-colors ${
              request.is_new
                ? 'text-bg-deep bg-primary hover:bg-primary/90'
                : 'text-white bg-danger hover:bg-danger/90'
            }`}
          >
            {request.is_new ? '信任此主机' : '接受新密钥'}
          </button>
        </div>
      </div>
    </div>
  );
}

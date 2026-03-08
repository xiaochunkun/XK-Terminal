//! SSH 主机密钥验证
//!
//! M2 阶段采用 accept-all 策略，后续里程碑增强为 known_hosts 校验。

use async_trait::async_trait;
use russh::client;
use russh::keys::ssh_key::PublicKey;
use russh::client::DisconnectReason;
use russh::ChannelId;
use tokio::sync::mpsc;
use tracing::{debug, warn};

use xk_protocol::{SessionEvent, SessionId, SessionState};

/// russh client handler — 处理主机密钥验证和通道数据回调
pub struct SshClientHandler {
    pub session_id: SessionId,
    pub event_tx: mpsc::Sender<SessionEvent>,
}

#[async_trait]
impl client::Handler for SshClientHandler {
    type Error = russh::Error;

    /// 主机密钥验证回调（M2: accept-all）
    async fn check_server_key(
        &mut self,
        _server_public_key: &PublicKey,
    ) -> Result<bool, Self::Error> {
        debug!(session_id = %self.session_id, "accepting host key (M2: accept-all)");
        Ok(true)
    }

    /// 通道收到数据
    async fn data(
        &mut self,
        _channel: ChannelId,
        data: &[u8],
        _session: &mut client::Session,
    ) -> Result<(), Self::Error> {
        let _ = self
            .event_tx
            .send(SessionEvent::Data(
                self.session_id.clone(),
                data.to_vec(),
            ))
            .await;
        Ok(())
    }

    /// 通道收到扩展数据（stderr）
    async fn extended_data(
        &mut self,
        _channel: ChannelId,
        _ext: u32,
        data: &[u8],
        _session: &mut client::Session,
    ) -> Result<(), Self::Error> {
        // stderr 也作为终端输出发送
        let _ = self
            .event_tx
            .send(SessionEvent::Data(
                self.session_id.clone(),
                data.to_vec(),
            ))
            .await;
        Ok(())
    }

    /// 服务端断开连接
    async fn disconnected(
        &mut self,
        reason: DisconnectReason<Self::Error>,
    ) -> Result<(), Self::Error> {
        let description = format!("{reason:?}");
        warn!(
            session_id = %self.session_id,
            reason = %description,
            "server disconnected"
        );
        let _ = self
            .event_tx
            .send(SessionEvent::StateChanged(
                self.session_id.clone(),
                SessionState::Disconnected {
                    reason: Some(description),
                },
            ))
            .await;
        let _ = self
            .event_tx
            .send(SessionEvent::Closed(self.session_id.clone()))
            .await;
        Ok(())
    }
}

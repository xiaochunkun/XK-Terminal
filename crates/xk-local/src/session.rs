//! 本地终端 Actor 实现（portable-pty）
//!
//! 每个 LocalSession 启动一个 PTY 子进程（PowerShell / bash），
//! 通过 Actor 模型（mpsc channel）接收 UI 命令，输出通过 event_tx 上报。

use std::io::{Read, Write};

use async_trait::async_trait;
use portable_pty::{CommandBuilder, NativePtySystem, PtySize, PtySystem};
use tokio::sync::mpsc;
use tracing::{debug, error, info, warn};

use xk_protocol::{
    ConnectionConfig, ExecResult, Protocol, Result, SessionCommand, SessionEvent, SessionId,
    SessionState, TerminalSession, XkError,
};

/// 本地终端会话（工厂类型，实际会话生命周期由 Actor task 管理）
pub struct LocalSession;

#[async_trait]
impl TerminalSession for LocalSession {
    async fn connect(
        config: &ConnectionConfig,
        event_tx: mpsc::Sender<SessionEvent>,
    ) -> Result<mpsc::Sender<SessionCommand>>
    where
        Self: Sized,
    {
        let session_id: SessionId = config.id.clone();
        info!(session_id = %session_id, "starting local terminal");

        // ── 1. 创建 PTY ──
        let pty_system = NativePtySystem::default();
        let pair = pty_system
            .openpty(PtySize {
                rows: 24,
                cols: 80,
                pixel_width: 0,
                pixel_height: 0,
            })
            .map_err(|e| XkError::Other(format!("open pty: {e}")))?;

        // ── 2. 选择 shell 并启动 ──
        let shell = if cfg!(windows) {
            "powershell.exe"
        } else {
            "/bin/bash"
        };
        let cmd = CommandBuilder::new(shell);
        let child = pair
            .slave
            .spawn_command(cmd)
            .map_err(|e| XkError::Other(format!("spawn shell: {e}")))?;

        // slave 已交给子进程，我们不再需要它
        drop(pair.slave);

        // ── 3. 获取 reader / writer ──
        let reader = pair
            .master
            .try_clone_reader()
            .map_err(|e| XkError::Other(format!("clone pty reader: {e}")))?;
        let writer = pair
            .master
            .take_writer()
            .map_err(|e| XkError::Other(format!("take pty writer: {e}")))?;

        // ── 4. 创建命令通道 ──
        let (cmd_tx, cmd_rx) = mpsc::channel::<SessionCommand>(256);

        // ── 5. 通知已连接 ──
        let _ = event_tx
            .send(SessionEvent::StateChanged(
                session_id.clone(),
                SessionState::Connected,
            ))
            .await;

        // ── 6. 启动读取线程：PTY 输出 → SessionEvent::Data ──
        let read_event_tx = event_tx.clone();
        let read_sid = session_id.clone();
        tokio::task::spawn_blocking(move || {
            read_loop(reader, read_event_tx, read_sid);
        });

        // ── 7. 启动命令线程：SessionCommand → PTY 输入 / resize / disconnect ──
        let cmd_sid = session_id.clone();
        tokio::task::spawn_blocking(move || {
            command_loop(cmd_rx, writer, pair.master, child, event_tx, cmd_sid);
        });

        Ok(cmd_tx)
    }

    fn protocol(&self) -> Protocol {
        Protocol::Local
    }
}

/// PTY 输出读取循环（阻塞线程）
fn read_loop(
    mut reader: Box<dyn Read + Send>,
    event_tx: mpsc::Sender<SessionEvent>,
    session_id: SessionId,
) {
    let mut buf = [0u8; 4096];
    loop {
        match reader.read(&mut buf) {
            Ok(0) => {
                debug!(session_id = %session_id, "pty reader EOF");
                break;
            }
            Ok(n) => {
                let data = buf[..n].to_vec();
                if event_tx
                    .blocking_send(SessionEvent::Data(session_id.clone(), data))
                    .is_err()
                {
                    warn!(session_id = %session_id, "event channel closed, stopping read");
                    break;
                }
            }
            Err(e) => {
                debug!(session_id = %session_id, error = %e, "pty read error");
                break;
            }
        }
    }

    // 通知会话关闭
    let _ = event_tx.blocking_send(SessionEvent::Closed(session_id));
}

/// 命令处理循环（阻塞线程）
fn command_loop(
    mut cmd_rx: mpsc::Receiver<SessionCommand>,
    mut writer: Box<dyn Write + Send>,
    master: Box<dyn portable_pty::MasterPty + Send>,
    mut child: Box<dyn portable_pty::Child + Send + Sync>,
    event_tx: mpsc::Sender<SessionEvent>,
    session_id: SessionId,
) {
    while let Some(cmd) = cmd_rx.blocking_recv() {
        match cmd {
            SessionCommand::Write(data) => {
                if let Err(e) = writer.write_all(&data) {
                    error!(session_id = %session_id, error = %e, "pty write error");
                    break;
                }
            }
            SessionCommand::Resize { cols, rows } => {
                debug!(session_id = %session_id, cols, rows, "resize pty");
                if let Err(e) = master.resize(PtySize {
                    rows,
                    cols,
                    pixel_width: 0,
                    pixel_height: 0,
                }) {
                    warn!(session_id = %session_id, error = %e, "pty resize failed");
                }
            }
            SessionCommand::Exec(_cmd_str, resp) => {
                // 本地终端不支持 exec 命令
                let _ = resp.send(ExecResult {
                    stdout: String::new(),
                    stderr: "exec not supported for local terminal".into(),
                    exit_code: -1,
                    duration_ms: 0,
                });
            }
            SessionCommand::Disconnect => {
                info!(session_id = %session_id, "disconnecting local terminal");
                drop(writer);
                let _ = child.kill();
                let _ = event_tx.blocking_send(SessionEvent::StateChanged(
                    session_id.clone(),
                    SessionState::Disconnected {
                        reason: Some("user disconnected".into()),
                    },
                ));
                break;
            }
        }
    }
}

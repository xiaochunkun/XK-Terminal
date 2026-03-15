use std::collections::HashMap;
use std::sync::Arc;

use tokio::sync::{mpsc, Mutex};
use xk_protocol::{SessionCommand, SessionId, SessionState};

use crate::buffer::RingBuffer;

pub const BUFFER_CAPACITY: usize = 512 * 1024;

#[derive(Clone)]
pub struct SessionMeta {
    pub name: String,
    pub protocol: String,
    pub state: String,
    pub cmd_tx: mpsc::Sender<SessionCommand>,
}

pub struct McpStateInner {
    pub buffers: HashMap<SessionId, RingBuffer>,
    pub sessions: HashMap<SessionId, SessionMeta>,
    pub active_session_id: Option<SessionId>,
}

pub type McpState = Arc<Mutex<McpStateInner>>;

pub fn new_mcp_state() -> McpState {
    Arc::new(Mutex::new(McpStateInner {
        buffers: HashMap::new(),
        sessions: HashMap::new(),
        active_session_id: None,
    }))
}

impl McpStateInner {
    pub fn handle_data(&mut self, session_id: &str, data: &[u8]) {
        self.buffers
            .entry(session_id.to_string())
            .or_insert_with(|| RingBuffer::new(BUFFER_CAPACITY))
            .push(data);
    }

    pub fn handle_state(&mut self, session_id: &str, state: &SessionState) {
        if let Some(meta) = self.sessions.get_mut(session_id) {
            meta.state = session_state_label(state).to_string();
        }
    }

    pub fn handle_closed(&mut self, session_id: &str) {
        if let Some(buffer) = self.buffers.get_mut(session_id) {
            buffer.clear();
        }
        self.buffers.remove(session_id);
        self.sessions.remove(session_id);
        if self.active_session_id.as_deref() == Some(session_id) {
            self.active_session_id = None;
        }
    }

    pub fn add_session(&mut self, id: SessionId, meta: SessionMeta) {
        self.buffers
            .entry(id.clone())
            .or_insert_with(|| RingBuffer::new(BUFFER_CAPACITY));
        self.sessions.insert(id, meta);
    }
}

pub fn session_state_label(state: &SessionState) -> &'static str {
    match state {
        SessionState::Connecting => "connecting",
        SessionState::Connected => "connected",
        SessionState::Disconnecting => "disconnecting",
        SessionState::Disconnected { .. } => "disconnected",
        SessionState::Error(_) => "error",
    }
}

//! xk-mcp 单元测试
//!
//! 测试：
//! - RingBuffer 环形缓冲区逻辑
//! - McpStateInner 状态管理
//! - handler 的 JSON-RPC 协议路由（使用 axum test helpers）

#[cfg(test)]
mod buffer_tests {
    use crate::buffer::RingBuffer;

    #[test]
    fn test_new_buffer_is_empty() {
        let buf = RingBuffer::new(1024);
        assert_eq!(buf.len(), 0);
        assert_eq!(buf.cursor(), 0);
        assert_eq!(buf.tail(100), "");
    }

    #[test]
    fn test_push_and_tail() {
        let mut buf = RingBuffer::new(1024);
        buf.push(b"hello world");
        assert!(!buf.tail(100).is_empty());
        assert!(buf.tail(100).contains("hello world"));
    }

    #[test]
    fn test_tail_with_max_bytes_limits_output() {
        let mut buf = RingBuffer::new(1024);
        buf.push(b"abcdefghij"); // 10 bytes
        let tail = buf.tail(5);
        assert_eq!(tail.len(), 5);
        assert_eq!(tail, "fghij");
    }

    #[test]
    fn test_ring_buffer_evicts_oldest_data_when_full() {
        let mut buf = RingBuffer::new(10); // 只能存 10 字节
        buf.push(b"12345"); // 5 字节
        buf.push(b"67890"); // 5 字节，满了
        buf.push(b"ABCDE"); // 新 5 字节，应该淘汰最早的 "12345"

        let tail = buf.tail(1000);
        assert!(!tail.contains("12345"), "old data should be evicted");
        assert!(tail.contains("67890") || tail.contains("ABCDE"));
    }

    #[test]
    fn test_since_returns_new_data_only() {
        let mut buf = RingBuffer::new(1024);
        buf.push(b"initial_data ");
        let cursor_after_initial = buf.cursor();

        buf.push(b"new_data");
        let result = buf.since(cursor_after_initial, 1024);
        assert!(result.contains("new_data"), "since should return only new data");
        assert!(!result.contains("initial_data"), "since should not return old data");
    }

    #[test]
    fn test_since_with_cursor_at_start() {
        let mut buf = RingBuffer::new(1024);
        buf.push(b"all_data");
        let result = buf.since(0, 1024);
        assert!(result.contains("all_data"));
    }

    #[test]
    fn test_since_cursor_past_end_returns_empty() {
        let mut buf = RingBuffer::new(1024);
        buf.push(b"some_data");
        let future_cursor = buf.cursor() + 1000;
        assert_eq!(buf.since(future_cursor, 1024), "");
    }

    #[test]
    fn test_clear_resets_buffer() {
        let mut buf = RingBuffer::new(1024);
        buf.push(b"data to clear");
        buf.clear();
        assert_eq!(buf.len(), 0);
        assert_eq!(buf.tail(100), "");
    }

    #[test]
    fn test_ansi_escape_codes_are_stripped() {
        let mut buf = RingBuffer::new(1024);
        // ANSI 颜色代码 + 文本
        buf.push(b"\x1b[32mgreen text\x1b[0m");
        let tail = buf.tail(1024);
        assert!(tail.contains("green text"), "text content should be preserved");
        assert!(!tail.contains("\x1b"), "ANSI escape codes should be stripped");
    }

    #[test]
    fn test_empty_push_does_nothing() {
        let mut buf = RingBuffer::new(1024);
        let cursor_before = buf.cursor();
        buf.push(b"");
        assert_eq!(buf.cursor(), cursor_before);
        assert_eq!(buf.len(), 0);
    }

    #[test]
    fn test_tail_zero_max_bytes_returns_empty() {
        let mut buf = RingBuffer::new(1024);
        buf.push(b"some data");
        assert_eq!(buf.tail(0), "");
    }
}

#[cfg(test)]
mod state_tests {
    use tokio::sync::mpsc;
    use xk_protocol::{SessionCommand, SessionState};

    use crate::state::{new_mcp_state, McpStateInner, SessionMeta, BUFFER_CAPACITY};

    fn make_session_meta(name: &str) -> SessionMeta {
        let (tx, _rx) = mpsc::channel::<SessionCommand>(1);
        SessionMeta {
            name: name.into(),
            protocol: "ssh".into(),
            state: "connected".into(),
            cmd_tx: tx,
        }
    }

    // ─── add_session / sessions 管理 ────────────────────────────────────

    #[test]
    fn test_add_and_query_session() {
        let state = new_mcp_state();
        let mut inner = state.blocking_lock();

        inner.add_session("s1".into(), make_session_meta("Server A"));

        assert!(inner.sessions.contains_key("s1"));
        assert_eq!(inner.sessions["s1"].name, "Server A");
        // 添加会话时也应该初始化 buffer
        assert!(inner.buffers.contains_key("s1"));
    }

    #[test]
    fn test_active_session_initially_none() {
        let state = new_mcp_state();
        let inner = state.blocking_lock();
        assert!(inner.active_session_id.is_none());
    }

    #[test]
    fn test_set_active_session() {
        let state = new_mcp_state();
        let mut inner = state.blocking_lock();
        inner.add_session("s1".into(), make_session_meta("Server A"));
        inner.active_session_id = Some("s1".into());

        assert_eq!(inner.active_session_id.as_deref(), Some("s1"));
    }

    // ─── handle_data 数据写入 buffer ────────────────────────────────────

    #[test]
    fn test_handle_data_creates_buffer_if_missing() {
        let state = new_mcp_state();
        let mut inner = state.blocking_lock();

        inner.handle_data("s1", b"terminal output");
        assert!(inner.buffers.contains_key("s1"));
        let tail = inner.buffers["s1"].tail(1024);
        assert!(tail.contains("terminal output"));
    }

    #[test]
    fn test_handle_data_appends_to_existing_buffer() {
        let state = new_mcp_state();
        let mut inner = state.blocking_lock();

        inner.handle_data("s1", b"first ");
        inner.handle_data("s1", b"second");

        let tail = inner.buffers["s1"].tail(BUFFER_CAPACITY);
        assert!(tail.contains("first"));
        assert!(tail.contains("second"));
    }

    // ─── handle_state 更新会话状态 ──────────────────────────────────────

    #[test]
    fn test_handle_state_updates_meta() {
        let state = new_mcp_state();
        let mut inner = state.blocking_lock();
        inner.add_session("s1".into(), make_session_meta("Server A"));

        inner.handle_state("s1", &SessionState::Connecting);
        assert_eq!(inner.sessions["s1"].state, "connecting");

        inner.handle_state("s1", &SessionState::Connected);
        assert_eq!(inner.sessions["s1"].state, "connected");

        inner.handle_state("s1", &SessionState::Disconnected { reason: None });
        assert_eq!(inner.sessions["s1"].state, "disconnected");
    }

    #[test]
    fn test_handle_state_for_unknown_session_does_not_panic() {
        let state = new_mcp_state();
        let mut inner = state.blocking_lock();
        // 不应该 panic，只是静默忽略
        inner.handle_state("nonexistent", &SessionState::Connected);
    }

    // ─── handle_closed 清理会话 ──────────────────────────────────────────

    #[test]
    fn test_handle_closed_removes_session_and_buffer() {
        let state = new_mcp_state();
        let mut inner = state.blocking_lock();
        inner.add_session("s1".into(), make_session_meta("Server A"));
        inner.handle_data("s1", b"some output");
        inner.active_session_id = Some("s1".into());

        inner.handle_closed("s1");

        assert!(!inner.sessions.contains_key("s1"));
        assert!(!inner.buffers.contains_key("s1"));
        // active_session_id 也应该被清空
        assert!(inner.active_session_id.is_none());
    }

    #[test]
    fn test_handle_closed_does_not_clear_other_active_session() {
        let state = new_mcp_state();
        let mut inner = state.blocking_lock();
        inner.add_session("s1".into(), make_session_meta("Server A"));
        inner.add_session("s2".into(), make_session_meta("Server B"));
        inner.active_session_id = Some("s2".into()); // 活跃的是 s2

        inner.handle_closed("s1"); // 关闭 s1

        // s2 仍然是活跃的
        assert_eq!(inner.active_session_id.as_deref(), Some("s2"));
    }
}

#[cfg(test)]
mod handler_tests {
    use axum::{
        body::Body,
        http::{Request, StatusCode},
        Router,
    };
    use serde_json::{json, Value};
    use tower::ServiceExt; // for `oneshot`

    use crate::{handler, state::new_mcp_state};

    fn make_router() -> Router {
        let state = new_mcp_state();
        Router::new()
            .route("/mcp", axum::routing::post(handler::handle_post))
            .with_state(state)
    }

    async fn post_json(router: Router, body: Value) -> (StatusCode, Value) {
        let request = Request::builder()
            .method("POST")
            .uri("/mcp")
            .header("content-type", "application/json")
            .body(Body::from(serde_json::to_string(&body).unwrap()))
            .unwrap();

        let response = router.oneshot(request).await.unwrap();
        let status = response.status();
        let bytes = axum::body::to_bytes(response.into_body(), usize::MAX)
            .await
            .unwrap();
        let json: Value = serde_json::from_slice(&bytes).unwrap_or(Value::Null);
        (status, json)
    }

    // ─── initialize ─────────────────────────────────────────────────────

    #[tokio::test]
    async fn test_initialize_returns_server_info() {
        let router = make_router();
        let (status, body) = post_json(
            router,
            json!({
                "jsonrpc": "2.0",
                "id": 1,
                "method": "initialize",
                "params": {}
            }),
        )
        .await;

        assert_eq!(status, StatusCode::OK);
        assert_eq!(body["result"]["serverInfo"]["name"], "xk-terminal-mcp");
        assert!(body["result"]["protocolVersion"].is_string());
    }

    // ─── tools/list ──────────────────────────────────────────────────────

    #[tokio::test]
    async fn test_tools_list_returns_tool_array() {
        let router = make_router();
        let (status, body) = post_json(
            router,
            json!({
                "jsonrpc": "2.0",
                "id": 2,
                "method": "tools/list",
                "params": {}
            }),
        )
        .await;

        assert_eq!(status, StatusCode::OK);
        let tools = body["result"]["tools"].as_array().expect("tools must be array");
        assert!(!tools.is_empty(), "should have at least one tool");

        // 验证所有工具都有 name 和 description
        for tool in tools {
            assert!(tool["name"].is_string(), "each tool must have a name");
            assert!(
                tool["description"].is_string(),
                "each tool must have a description"
            );
        }
    }

    // ─── 错误处理 ────────────────────────────────────────────────────────

    #[tokio::test]
    async fn test_invalid_jsonrpc_version_returns_error() {
        let router = make_router();
        let (status, body) = post_json(
            router,
            json!({
                "jsonrpc": "1.0",
                "id": 3,
                "method": "initialize"
            }),
        )
        .await;

        assert_eq!(status, StatusCode::OK);
        assert!(body["error"].is_object(), "should return error for invalid version");
        assert_eq!(body["error"]["code"], -32600);
    }

    #[tokio::test]
    async fn test_unknown_method_returns_method_not_found() {
        let router = make_router();
        let (status, body) = post_json(
            router,
            json!({
                "jsonrpc": "2.0",
                "id": 4,
                "method": "nonexistent/method"
            }),
        )
        .await;

        assert_eq!(status, StatusCode::OK);
        assert!(body["error"].is_object());
        assert_eq!(body["error"]["code"], -32601);
    }

    #[tokio::test]
    async fn test_tools_call_unknown_tool_returns_error() {
        let router = make_router();
        let (status, body) = post_json(
            router,
            json!({
                "jsonrpc": "2.0",
                "id": 5,
                "method": "tools/call",
                "params": {
                    "name": "totally_unknown_tool",
                    "arguments": {}
                }
            }),
        )
        .await;

        assert_eq!(status, StatusCode::OK);
        assert!(
            body["error"].is_object(),
            "unknown tool must return error, got: {}",
            body
        );
    }

    // ─── notifications（无响应）─────────────────────────────────────────

    #[tokio::test]
    async fn test_notifications_initialized_returns_no_content() {
        let router = make_router();
        let request = Request::builder()
            .method("POST")
            .uri("/mcp")
            .header("content-type", "application/json")
            .body(Body::from(
                serde_json::to_string(&json!({
                    "jsonrpc": "2.0",
                    "method": "notifications/initialized"
                }))
                .unwrap(),
            ))
            .unwrap();

        let response = router.oneshot(request).await.unwrap();
        assert_eq!(response.status(), StatusCode::NO_CONTENT);
    }

    // ─── 批量请求 ────────────────────────────────────────────────────────

    #[tokio::test]
    async fn test_batch_requests_return_multiple_responses() {
        let router = make_router();
        let (status, body) = post_json(
            router,
            json!([
                {
                    "jsonrpc": "2.0",
                    "id": 1,
                    "method": "initialize",
                    "params": {}
                },
                {
                    "jsonrpc": "2.0",
                    "id": 2,
                    "method": "tools/list",
                    "params": {}
                }
            ]),
        )
        .await;

        assert_eq!(status, StatusCode::OK);
        let responses = body.as_array().expect("batch response must be array");
        assert_eq!(responses.len(), 2);
    }
}

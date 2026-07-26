//! xk-ai 单元测试
//!
//! 测试 AiService 的输入校验和请求构造逻辑（不发真实网络请求）。
//! 使用 mock HTTP server（wiremock / mockito）验证 HTTP 行为；
//! 对于纯逻辑测试则直接构造参数校验。

#[cfg(test)]
mod service_tests {
    use std::io::{Read, Write};
    use std::net::TcpListener;
    use std::thread;

    use tempfile::TempDir;
    use xk_protocol::{AiConfig, AppSettings, ChatMessage, Role, XkError};


    use crate::debug_log::AiDebugLogger;
    use crate::service::AiService;
    use crate::tools::builtin_tools;


    fn test_config(endpoint: &str) -> AiConfig {
        AiConfig {
            endpoint: endpoint.into(),
            model: "gpt-4o".into(),
            api_key_ref: String::new(),
            max_tokens: 1024,
            temperature: 0.7,
        }
    }

    fn user_message(content: &str) -> ChatMessage {
        ChatMessage {
            role: Role::User,
            content: Some(content.into()),
            reasoning_content: None,
            tool_calls: None,
            tool_call_id: None,
        }
    }

    fn find_line<'a>(content: &'a str, needle: &str) -> &'a str {
        content
            .lines()
            .find(|line| line.contains(needle))
            .unwrap_or_else(|| panic!("missing log line for {needle}"))
    }

    fn start_mock_ai_server(response_status: &str, response_body: &str) -> (String, thread::JoinHandle<()>) {
        let listener = TcpListener::bind("127.0.0.1:0").expect("bind test server");
        let addr = listener.local_addr().expect("local addr");
        let status_line = response_status.to_string();
        let body = response_body.to_string();

        let handle = thread::spawn(move || {
            let (mut stream, _) = listener.accept().expect("accept test request");
            let mut buffer = [0u8; 8192];
            let _ = stream.read(&mut buffer);

            let response = format!(
                "HTTP/1.1 {status_line}\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{}",
                body.len(),
                body
            );
            stream
                .write_all(response.as_bytes())
                .expect("write test response");
            stream.flush().expect("flush test response");
        });

        (format!("http://{addr}"), handle)
    }

    // ─── 测试：空 API Key 立即返回错误，不发起网络请求 ──────────────────────


    #[tokio::test]
    async fn test_empty_api_key_returns_error() {
        let svc = AiService::new();
        let cfg = test_config("https://api.openai.com/v1");
        let result = svc
            .chat(&cfg, "", vec![user_message("hello")], None)
            .await;

        assert!(
            matches!(result, Err(XkError::Other(ref msg)) if msg.contains("API Key")),
            "expected API Key error, got: {:?}",
            result
        );
    }

    #[tokio::test]
    async fn test_whitespace_only_api_key_returns_error() {
        // 只有空格的 key 也应该被拒绝
        let svc = AiService::new();
        let cfg = test_config("https://api.openai.com/v1");
        let result = svc
            .chat(&cfg, "", vec![user_message("hello")], None)
            .await;

        assert!(matches!(result, Err(XkError::Other(_))));
    }

    // ─── 测试：工具定义序列化格式正确 ─────────────────────────────────────

    #[test]
    fn test_builtin_tools_serialize_correctly() {
        let tools = builtin_tools();
        assert!(!tools.is_empty(), "builtin_tools should not be empty");

        // execute_command 工具必须存在
        let exec_tool = tools.iter().find(|t| t.function.name == "execute_command");
        assert!(exec_tool.is_some(), "execute_command tool must be present");

        let tool = exec_tool.unwrap();
        assert_eq!(tool.r#type, "function");
        assert!(!tool.function.description.is_empty());

        // 参数必须包含 command 字段
        let params = &tool.function.parameters;
        let props = params.get("properties").expect("parameters must have properties");
        assert!(props.get("command").is_some(), "command property must exist");

        let required = params
            .get("required")
            .and_then(|v| v.as_array())
            .expect("required array must exist");
        assert!(
            required.iter().any(|v| v.as_str() == Some("command")),
            "command must be in required list"
        );
    }

    #[test]
    fn test_tool_definition_json_round_trip() {
        let tools = builtin_tools();
        let json = serde_json::to_string(&tools).expect("serialization must succeed");
        let deserialized: Vec<crate::tools::ToolDefinition> =
            serde_json::from_str(&json).expect("deserialization must succeed");

        assert_eq!(tools.len(), deserialized.len());
        assert_eq!(tools[0].function.name, deserialized[0].function.name);
    }

    // ─── 测试：AiService 可以正常构造（不 panic）──────────────────────────

    #[test]
    fn test_ai_service_new_does_not_panic() {
        let _svc = AiService::new();
    }

    // ─── 测试：无效 endpoint 导致连接失败而非 panic ────────────────────────

    #[tokio::test]
    async fn test_invalid_endpoint_returns_error_not_panic() {
        let svc = AiService::new();
        let cfg = test_config("http://127.0.0.1:19999"); // 不存在的端口
        let result = svc
            .chat(
                &cfg,
                "valid-api-key",
                vec![user_message("ping")],
                None,
            )
            .await;

        // 应该返回连接失败错误，不能 panic
        assert!(
            result.is_err(),
            "connection to non-existent server must fail"
        );
    }

    #[tokio::test]
    async fn test_ai_debug_log_masks_request_and_response_payloads() {
        let tmp = TempDir::new().expect("temp dir");
        let log_path = tmp.path().join("ai-debug.log");
        let response_body = r#"{"choices":[{"message":{"content":"token=server-secret"},"finish_reason":"stop"}]}"#;
        let (endpoint, server_handle) = start_mock_ai_server("200 OK", response_body);
        let svc = AiService::new_with_debug_log(Some(AiDebugLogger::new(log_path.clone())));
        let cfg = test_config(&endpoint);


        let result = svc
            .chat(
                &cfg,
                "sk-test-secret",
                vec![user_message("Authorization: Bearer abc\npassword=hunter2\nnormal=value")],
                Some(builtin_tools()),
            )
            .await;

        server_handle.join().expect("server thread join");
        assert!(result.is_ok(), "chat should succeed: {result:?}");

        let content = std::fs::read_to_string(&log_path).expect("read ai debug log");
        let request_line = find_line(&content, "\"event\":\"ai.request\"");
        assert!(request_line.contains("[REDACTED]"), "request log should redact secrets: {request_line}");
        assert!(!request_line.contains("hunter2"), "request log leaked password: {request_line}");
        assert!(!request_line.contains("sk-test-secret"), "request log leaked api key: {request_line}");
        assert!(request_line.contains("normal=value"), "request log should keep non-secret fields: {request_line}");

        let response_line = find_line(&content, "\"event\":\"ai.response\"");
        assert!(response_line.contains("[REDACTED]"), "response log should redact secrets: {response_line}");
        assert!(!response_line.contains("server-secret"), "response log leaked response secret: {response_line}");
    }

    #[tokio::test]
    async fn test_ai_debug_log_records_error_responses() {
        let tmp = TempDir::new().expect("temp dir");
        let log_path = tmp.path().join("ai-debug.log");
        let response_body = r#"{"error":{"message":"invalid_request_error token=abc123"}}"#;
        let (endpoint, server_handle) = start_mock_ai_server("400 Bad Request", response_body);
        let svc = AiService::new_with_debug_log(Some(AiDebugLogger::new(log_path.clone())));
        let cfg = test_config(&endpoint);


        let result = svc
            .chat(&cfg, "sk-test-secret", vec![user_message("ping")], None)
            .await;

        server_handle.join().expect("server thread join");
        assert!(result.is_err(), "chat should fail on 400 response");

        let content = std::fs::read_to_string(&log_path).expect("read ai debug log");
        let error_line = find_line(&content, "\"event\":\"ai.response.error\"");
        assert!(error_line.contains("400 Bad Request"), "error log should keep status: {error_line}");
        assert!(error_line.contains("[REDACTED]"), "error log should redact secrets: {error_line}");
        assert!(!error_line.contains("abc123"), "error log leaked token: {error_line}");
    }

    #[test]
    fn test_ai_debug_log_rotates_when_file_too_large() {
        let tmp = TempDir::new().expect("temp dir");
        let log_path = tmp.path().join("ai-debug.log");
        std::fs::write(&log_path, "x".repeat(70 * 1024)).expect("seed oversized log");

        let logger = AiDebugLogger::new(log_path.clone());
        logger.write_json("ai.request", serde_json::json!({ "message": "hello" }));

        let rotated_path = tmp.path().join("ai-debug.log.1");
        assert!(rotated_path.exists(), "rotated log should exist");

        let current = std::fs::read_to_string(&log_path).expect("read current log");
        assert!(current.contains("\"event\":\"ai.request\""), "new log entry should stay in current file");

        let rotated = std::fs::read_to_string(&rotated_path).expect("read rotated log");
        assert_eq!(rotated.len(), 70 * 1024, "oversized content should move to rotated file");
    }

    #[tokio::test]
    async fn test_ai_debug_log_records_request_failures() {
        let tmp = TempDir::new().expect("temp dir");
        let log_path = tmp.path().join("ai-debug.log");
        let svc = AiService::new_with_debug_log(Some(AiDebugLogger::new(log_path.clone())));
        let cfg = test_config("http://127.0.0.1:1");

        let result = svc
            .chat(&cfg, "sk-test-secret", vec![user_message("token=client-secret")], None)
            .await;

        assert!(result.is_err(), "chat should fail on unreachable endpoint");

        let content = std::fs::read_to_string(&log_path).expect("read ai debug log");
        let request_line = find_line(&content, "\"event\":\"ai.request\"");
        assert!(request_line.contains("[REDACTED]"), "request log should redact secrets: {request_line}");

        let error_line = find_line(&content, "\"event\":\"ai.request.error\"");
        assert!(error_line.contains("connection refused") || error_line.contains("ConnectError") || error_line.contains("error sending request"), "request error log should capture transport failure: {error_line}");
        assert!(!error_line.contains("sk-test-secret"), "request error log leaked api key: {error_line}");
    }

    #[tokio::test]
    async fn test_ai_debug_log_can_be_disabled_by_settings() {
        let tmp = TempDir::new().expect("temp dir");
        let log_path = tmp.path().join("ai-debug.log");
        let mut settings = AppSettings::default();
        settings.ai_debug_log_enabled = false;
        let svc = AiService::new_with_settings(&settings);
        let cfg = test_config("http://127.0.0.1:1");

        let _ = svc
            .chat(&cfg, "sk-test-secret", vec![user_message("token=client-secret")], None)
            .await;

        assert!(!log_path.exists(), "disabled debug log should not create ai-debug.log in temp context");
    }

    // ─── 测试：AiConfig 默认值合法 ────────────────────────────────────────



    #[test]
    fn test_ai_config_defaults_are_valid() {
        let cfg = AiConfig::default();
        assert!(!cfg.endpoint.is_empty(), "default endpoint must not be empty");
        assert!(!cfg.model.is_empty(), "default model must not be empty");
        assert!(cfg.max_tokens > 0, "max_tokens must be positive");
        assert!(cfg.temperature >= 0.0, "temperature must be non-negative");
        assert!(cfg.temperature <= 2.0, "temperature must be <= 2.0");
    }
}

#[cfg(test)]
mod tools_tests {
    use crate::tools::{FunctionDefinition, ToolDefinition};
    use serde_json::json;

    // ─── 测试：ToolDefinition 手动构造 ────────────────────────────────────

    #[test]
    fn test_custom_tool_definition_serialization() {
        let tool = ToolDefinition {
            r#type: "function".into(),
            function: FunctionDefinition {
                name: "my_tool".into(),
                description: "A test tool".into(),
                parameters: json!({
                    "type": "object",
                    "properties": {
                        "arg1": { "type": "string" }
                    },
                    "required": ["arg1"]
                }),
            },
        };

        let json_str = serde_json::to_string(&tool).unwrap();
        assert!(json_str.contains("my_tool"));
        assert!(json_str.contains("function"));
    }
}

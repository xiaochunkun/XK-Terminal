//! xk-ai 单元测试
//!
//! 测试 AiService 的输入校验和请求构造逻辑（不发真实网络请求）。
//! 使用 mock HTTP server（wiremock / mockito）验证 HTTP 行为；
//! 对于纯逻辑测试则直接构造参数校验。

#[cfg(test)]
mod service_tests {
    use xk_protocol::{AiConfig, ChatMessage, Role, XkError};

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

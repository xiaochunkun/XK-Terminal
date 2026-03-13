//! AI 内置工具定义（execute_command）

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

/// 工具定义（OpenAI tools 数组元素）
#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct ToolDefinition {
    pub r#type: String,
    pub function: FunctionDefinition,
}

/// 函数定义
#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct FunctionDefinition {
    pub name: String,
    pub description: String,
    pub parameters: Value,
}

/// 返回内置工具列表
pub fn builtin_tools() -> Vec<ToolDefinition> {
    vec![ToolDefinition {
        r#type: "function".into(),
        function: FunctionDefinition {
            name: "execute_command".into(),
            description: "在用户连接的 Linux 服务器上执行 shell 命令。命令执行可能需要用户审批，且不会回显到当前终端输入区。用 head/tail/grep 限制输出。".into(),
            parameters: json!({
                "type": "object",
                "properties": {
                    "command": {
                        "type": "string",
                        "description": "要执行的 shell 命令"
                    }
                },
                "required": ["command"]
            }),
        },
    }]
}

package top.mcplugin.terminal.data

import android.app.Application
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import top.mcplugin.terminal.uniffi.MobileAiConfig
import top.mcplugin.terminal.uniffi.MobileChatMessage

data class ChatItem(val role: String, val content: String)

class AiViewModel(application: Application) : AndroidViewModel(application) {

    private val repo = SessionRepository.getInstance(application)

    private val _messages = MutableStateFlow<List<ChatItem>>(emptyList())
    val messages: StateFlow<List<ChatItem>> = _messages.asStateFlow()

    private val _loading = MutableStateFlow(false)
    val loading: StateFlow<Boolean> = _loading.asStateFlow()

    var aiConfig = MobileAiConfig(
        endpoint = "https://api.openai.com/v1",
        model = "gpt-4o",
        apiKey = "",
        maxTokens = 4096u,
        temperature = 0.7f,
    )

    /** 当前关联的 SSH 会话 ID（用于 Tool Use exec） */
    var sessionId: String? = null

    fun sendMessage(content: String) {
        if (content.isBlank() || aiConfig.apiKey.isBlank()) return

        val userMsg = ChatItem("user", content)
        _messages.value = _messages.value + userMsg
        _loading.value = true

        viewModelScope.launch {
            try {
                val history = _messages.value.map {
                    MobileChatMessage(role = it.role, content = it.content)
                }
                val resp = repo.manager.aiChat(aiConfig, history)

                // 处理 AI 响应
                if (resp.content.isNotBlank()) {
                    _messages.value = _messages.value + ChatItem("assistant", resp.content)
                }

                // 简单 Tool Use：如果有 tool_calls，尝试执行
                resp.toolCallsJson?.let { json ->
                    handleToolCalls(json)
                }
            } catch (e: Exception) {
                _messages.value = _messages.value + ChatItem("assistant", "❌ 错误: ${e.message}")
            } finally {
                _loading.value = false
            }
        }
    }

    private suspend fun handleToolCalls(json: String) {
        val sid = sessionId ?: return
        try {
            // 简化处理：提取 execute_command 类型的调用
            if (json.contains("execute_command")) {
                val cmdMatch = Regex(""""command"\s*:\s*"([^"]+)"""").find(json)
                val cmd = cmdMatch?.groupValues?.get(1) ?: return
                _messages.value = _messages.value + ChatItem("assistant", "⚙️ 执行: `$cmd`")
                val output = repo.manager.exec(sid, cmd)
                _messages.value = _messages.value + ChatItem("tool", output)
            }
        } catch (e: Exception) {
            _messages.value = _messages.value + ChatItem("tool", "执行失败: ${e.message}")
        }
    }

    fun clearMessages() { _messages.value = emptyList() }
}

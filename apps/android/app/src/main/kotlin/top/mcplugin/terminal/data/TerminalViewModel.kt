package top.mcplugin.terminal.data

import android.app.Application
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import top.mcplugin.terminal.emulator.TerminalEmulator
import top.mcplugin.terminal.uniffi.MobileAuthMethod
import top.mcplugin.terminal.uniffi.MobileConnectionConfig
import top.mcplugin.terminal.uniffi.MobileProtocol

/**
 * 单个终端标签页的状态
 */
data class TerminalTab(
    val sessionId: String,
    val title: String,
    val emulator: TerminalEmulator,
    val state: String = "Connecting",
)

/**
 * 终端 ViewModel：管理多标签页终端会话。
 *
 * 监听 SessionRepository 事件，将终端数据路由到对应的 TerminalEmulator。
 */
class TerminalViewModel(application: Application) : AndroidViewModel(application) {

    private val repo = SessionRepository.getInstance(application)

    private val _tabs = MutableStateFlow<List<TerminalTab>>(emptyList())
    val tabs: StateFlow<List<TerminalTab>> = _tabs.asStateFlow()

    private val _activeTabIndex = MutableStateFlow(-1)
    val activeTabIndex: StateFlow<Int> = _activeTabIndex.asStateFlow()

    val activeTab: TerminalTab?
        get() {
            val idx = _activeTabIndex.value
            val list = _tabs.value
            return if (idx in list.indices) list[idx] else null
        }

    init {
        // 监听 Rust 回调事件，路由到对应终端
        viewModelScope.launch {
            repo.events.collect { event ->
                when (event) {
                    is SessionEvent.Data -> {
                        findTab(event.sessionId)?.emulator?.process(event.data)
                    }
                    is SessionEvent.StateChanged -> {
                        updateTab(event.sessionId) { it.copy(state = event.state) }
                    }
                    is SessionEvent.Closed -> {
                        updateTab(event.sessionId) { it.copy(state = "Closed") }
                    }
                }
            }
        }
    }

    /** 创建新 SSH 连接并打开终端标签页 */
    fun connectSsh(
        name: String,
        host: String,
        port: Int,
        username: String,
        password: String,
    ) {
        viewModelScope.launch {
            try {
                val config = MobileConnectionConfig(
                    name = name,
                    protocol = MobileProtocol.SSH,
                    host = host,
                    port = port.toUShort(),
                    username = username,
                    auth = MobileAuthMethod.Password(password),
                    useTls = false,
                )
                val sessionId = repo.connect(config)
                val emulator = TerminalEmulator(24, 80)
                val tab = TerminalTab(
                    sessionId = sessionId,
                    title = name.ifEmpty { "$host:$port" },
                    emulator = emulator,
                )
                _tabs.value = _tabs.value + tab
                _activeTabIndex.value = _tabs.value.size - 1
            } catch (e: Exception) {
                // TODO: 暴露错误到 UI
                e.printStackTrace()
            }
        }
    }

    /** 向当前活跃终端写入数据（键盘输入） */
    fun writeToActive(data: ByteArray) {
        val tab = activeTab ?: return
        viewModelScope.launch {
            try {
                repo.write(tab.sessionId, data)
            } catch (e: Exception) {
                e.printStackTrace()
            }
        }
    }

    /** 调整终端大小 */
    fun resizeSession(sessionId: String, cols: Int, rows: Int) {
        viewModelScope.launch {
            try {
                repo.resize(sessionId, cols, rows)
            } catch (e: Exception) {
                e.printStackTrace()
            }
        }
    }

    /** 切换标签页 */
    fun selectTab(index: Int) {
        if (index in _tabs.value.indices) {
            _activeTabIndex.value = index
        }
    }

    /** 关闭标签页 */
    fun closeTab(index: Int) {
        val list = _tabs.value.toMutableList()
        if (index !in list.indices) return
        val tab = list.removeAt(index)
        _tabs.value = list

        viewModelScope.launch {
            try { repo.disconnect(tab.sessionId) } catch (_: Exception) {}
        }

        // 调整活跃索引
        val current = _activeTabIndex.value
        when {
            list.isEmpty() -> _activeTabIndex.value = -1
            index <= current -> _activeTabIndex.value = (current - 1).coerceAtLeast(0)
        }
    }

    private fun findTab(sessionId: String): TerminalTab? =
        _tabs.value.find { it.sessionId == sessionId }

    private fun updateTab(sessionId: String, transform: (TerminalTab) -> TerminalTab) {
        _tabs.value = _tabs.value.map {
            if (it.sessionId == sessionId) transform(it) else it
        }
    }
}

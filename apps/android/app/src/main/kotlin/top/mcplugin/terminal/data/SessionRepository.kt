package top.mcplugin.terminal.data

import android.content.Context
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.asSharedFlow
import top.mcplugin.terminal.bridge.AndroidSecretStore
import top.mcplugin.terminal.uniffi.MobileConnectionConfig
import top.mcplugin.terminal.uniffi.MobileSessionCallback
import top.mcplugin.terminal.uniffi.MobileSessionManager

/**
 * 会话事件（从 Rust 回调转发到 Kotlin Flow）
 */
sealed class SessionEvent {
    data class Data(val sessionId: String, val data: ByteArray) : SessionEvent()
    data class StateChanged(val sessionId: String, val state: String) : SessionEvent()
    data class Closed(val sessionId: String) : SessionEvent()
}

/**
 * 会话仓库：单例，管理 MobileSessionManager 生命周期。
 *
 * 将 Rust 回调转换为 Kotlin SharedFlow，供 ViewModel 消费。
 */
class SessionRepository private constructor(context: Context) {

    private val _events = MutableSharedFlow<SessionEvent>(extraBufferCapacity = 256)
    val events: SharedFlow<SessionEvent> = _events.asSharedFlow()

    val manager: MobileSessionManager

    init {
        val configDir = context.filesDir.absolutePath
        val secretStore = AndroidSecretStore(context)

        val callback = object : MobileSessionCallback {
            override fun onData(sessionId: String, data: ByteArray) {
                _events.tryEmit(SessionEvent.Data(sessionId, data))
            }

            override fun onStateChanged(sessionId: String, state: String) {
                _events.tryEmit(SessionEvent.StateChanged(sessionId, state))
            }

            override fun onClosed(sessionId: String) {
                _events.tryEmit(SessionEvent.Closed(sessionId))
            }
        }

        manager = MobileSessionManager(configDir, secretStore, callback)
    }

    suspend fun connect(config: MobileConnectionConfig): String {
        return manager.connect(config)
    }

    suspend fun connectSaved(connectionId: String, password: String = ""): String {
        return manager.connectSaved(connectionId, password)
    }

    suspend fun write(sessionId: String, data: ByteArray) {
        manager.write(sessionId, data)
    }

    suspend fun resize(sessionId: String, cols: Int, rows: Int) {
        require(cols in 1..65535) { "终端列数必须在 1-65535 之间" }
        require(rows in 1..65535) { "终端行数必须在 1-65535 之间" }
        manager.resize(sessionId, cols.toUShort(), rows.toUShort())
    }

    suspend fun disconnect(sessionId: String) {
        manager.disconnect(sessionId)
    }

    suspend fun sessionCount(): UInt {
        return manager.sessionCount()
    }

    companion object {
        @Volatile
        private var instance: SessionRepository? = null

        fun getInstance(context: Context): SessionRepository {
            return instance ?: synchronized(this) {
                instance ?: SessionRepository(context.applicationContext).also {
                    instance = it
                }
            }
        }
    }
}

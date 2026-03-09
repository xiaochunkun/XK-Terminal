package top.mcplugin.terminal.data

import android.app.Application
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import top.mcplugin.terminal.uniffi.MobileSavedConnection

/**
 * 连接管理 ViewModel：管理保存的连接列表。
 */
class ConnectionViewModel(application: Application) : AndroidViewModel(application) {

    private val repo = SessionRepository.getInstance(application)

    private val _connections = MutableStateFlow<List<MobileSavedConnection>>(emptyList())
    val connections: StateFlow<List<MobileSavedConnection>> = _connections.asStateFlow()

    private val _searchQuery = MutableStateFlow("")
    val searchQuery: StateFlow<String> = _searchQuery.asStateFlow()

    private val _error = MutableStateFlow<String?>(null)
    val error: StateFlow<String?> = _error.asStateFlow()

    init { refresh() }

    fun refresh() {
        viewModelScope.launch(Dispatchers.IO) {
            try {
                val list = repo.manager.listConnections()
                _connections.value = list
                _error.value = null
            } catch (e: Exception) {
                _error.value = e.message
            }
        }
    }

    fun setSearch(query: String) {
        _searchQuery.value = query
    }

    fun filteredConnections(): List<MobileSavedConnection> {
        val q = _searchQuery.value.lowercase()
        if (q.isBlank()) return _connections.value
        return _connections.value.filter {
            it.name.lowercase().contains(q) ||
            it.host.lowercase().contains(q) ||
            it.username.lowercase().contains(q)
        }
    }

    fun deleteConnection(id: String) {
        viewModelScope.launch(Dispatchers.IO) {
            try {
                repo.manager.deleteConnection(id)
                refresh()
            } catch (e: Exception) {
                _error.value = e.message
            }
        }
    }

    fun saveConnection(conn: MobileSavedConnection, password: String?) {
        viewModelScope.launch(Dispatchers.IO) {
            try {
                repo.manager.saveConnection(conn, password)
                // 如果有密码，通过 SecretStore 保存
                if (!password.isNullOrEmpty()) {
                    val store = top.mcplugin.terminal.bridge.AndroidSecretStore(
                        getApplication()
                    )
                    store.set("${conn.id}_pwd", password)
                }
                refresh()
            } catch (e: Exception) {
                _error.value = e.message
            }
        }
    }
}

package top.mcplugin.terminal.data

import android.app.Application
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import top.mcplugin.terminal.uniffi.MobileFileEntry

class FileExplorerViewModel(application: Application) : AndroidViewModel(application) {

    private val repo = SessionRepository.getInstance(application)

    private val _currentPath = MutableStateFlow("/")
    val currentPath: StateFlow<String> = _currentPath.asStateFlow()

    private val _entries = MutableStateFlow<List<MobileFileEntry>>(emptyList())
    val entries: StateFlow<List<MobileFileEntry>> = _entries.asStateFlow()

    private val _loading = MutableStateFlow(false)
    val loading: StateFlow<Boolean> = _loading.asStateFlow()

    private val _error = MutableStateFlow<String?>(null)
    val error: StateFlow<String?> = _error.asStateFlow()

    var sessionId: String = ""

    fun initSftp(sid: String) {
        sessionId = sid
        viewModelScope.launch {
            try {
                repo.manager.initSftp(sid)
                navigate("/")
            } catch (e: Exception) {
                _error.value = "SFTP 初始化失败: ${e.message}"
            }
        }
    }

    fun navigate(path: String) {
        viewModelScope.launch {
            _loading.value = true
            _error.value = null
            try {
                val list = repo.manager.fileList(sessionId, path)
                _entries.value = list.sortedWith(compareByDescending<MobileFileEntry> { it.isDir }.thenBy { it.name })
                _currentPath.value = path
            } catch (e: Exception) {
                _error.value = e.message
            } finally {
                _loading.value = false
            }
        }
    }

    fun refresh() = navigate(_currentPath.value)

    fun goUp() {
        val p = _currentPath.value.trimEnd('/')
        val parent = p.substringBeforeLast('/', "/")
        navigate(parent.ifEmpty { "/" })
    }

    fun mkdir(name: String) {
        val path = "${_currentPath.value.trimEnd('/')}/$name"
        viewModelScope.launch {
            try {
                repo.manager.fileMkdir(sessionId, path)
                refresh()
            } catch (e: Exception) { _error.value = e.message }
        }
    }

    fun delete(entry: MobileFileEntry) {
        viewModelScope.launch {
            try {
                repo.manager.fileDelete(sessionId, entry.path, entry.isDir)
                refresh()
            } catch (e: Exception) { _error.value = e.message }
        }
    }

    fun download(remotePath: String, localPath: String) {
        viewModelScope.launch {
            try {
                repo.manager.fileDownload(sessionId, remotePath, localPath)
            } catch (e: Exception) { _error.value = e.message }
        }
    }

    fun upload(localPath: String, remoteName: String) {
        val remotePath = "${_currentPath.value.trimEnd('/')}/$remoteName"
        viewModelScope.launch {
            try {
                repo.manager.fileUpload(sessionId, localPath, remotePath)
                refresh()
            } catch (e: Exception) { _error.value = e.message }
        }
    }
}

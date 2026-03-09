package top.mcplugin.terminal.bridge

import android.content.Context
import android.content.SharedPreferences
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey
import top.mcplugin.terminal.uniffi.MobileSecretStore

/**
 * Android 密钥存储实现
 *
 * 使用 EncryptedSharedPreferences（AndroidX Security）实现 MobileSecretStore 回调接口，
 * 通过 UniFFI callback interface 传入 Rust 核心层。
 */
class AndroidSecretStore(context: Context) : MobileSecretStore {

    private val prefs: SharedPreferences

    init {
        val masterKey = MasterKey.Builder(context)
            .setKeyScheme(MasterKey.KeyScheme.AES256_GCM)
            .build()
        prefs = EncryptedSharedPreferences.create(
            context,
            "xk_terminal_secrets",
            masterKey,
            EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
            EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM,
        )
    }

    override fun get(key: String): String? {
        return prefs.getString(key, null)
    }

    override fun set(key: String, value: String) {
        prefs.edit().putString(key, value).apply()
    }

    override fun delete(key: String) {
        prefs.edit().remove(key).apply()
    }
}

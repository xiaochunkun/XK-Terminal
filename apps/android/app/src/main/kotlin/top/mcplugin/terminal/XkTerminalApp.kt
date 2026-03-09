package top.mcplugin.terminal

import android.app.Application

class XkTerminalApp : Application() {
    override fun onCreate() {
        super.onCreate()
        // 加载 xk-core native library
        System.loadLibrary("xk_core")
    }
}

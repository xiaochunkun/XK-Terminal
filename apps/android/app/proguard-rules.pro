# UniFFI 生成的 Kotlin 绑定不能被混淆
-keep class top.mcplugin.terminal.uniffi.** { *; }

# JNA 不能被混淆
-keep class com.sun.jna.** { *; }
-keep class * implements com.sun.jna.** { *; }

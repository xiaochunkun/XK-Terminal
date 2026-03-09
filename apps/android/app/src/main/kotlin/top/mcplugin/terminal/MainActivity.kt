package top.mcplugin.terminal

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import top.mcplugin.terminal.ui.theme.XkTerminalTheme
import top.mcplugin.terminal.ui.navigation.AppNavigation

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        setContent {
            XkTerminalTheme {
                AppNavigation()
            }
        }
    }
}

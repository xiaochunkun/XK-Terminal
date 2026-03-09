package top.mcplugin.terminal.ui.theme

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.Typography
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontFamily

// Catppuccin Mocha 色板（与桌面端一致）
private val CatppuccinMocha = darkColorScheme(
    primary = Color(0xFF89B4FA),        // Blue
    onPrimary = Color(0xFF1E1E2E),      // Base
    primaryContainer = Color(0xFF45475A),// Surface1
    secondary = Color(0xFFA6E3A1),      // Green
    onSecondary = Color(0xFF1E1E2E),
    tertiary = Color(0xFFF9E2AF),       // Yellow
    background = Color(0xFF1E1E2E),     // Base
    onBackground = Color(0xFFCDD6F4),   // Text
    surface = Color(0xFF1E1E2E),        // Base
    onSurface = Color(0xFFCDD6F4),      // Text
    surfaceVariant = Color(0xFF313244), // Surface0
    onSurfaceVariant = Color(0xFFBAC2DE),// Subtext1
    outline = Color(0xFF6C7086),        // Overlay0
    error = Color(0xFFF38BA8),          // Red
    onError = Color(0xFF1E1E2E),
)

private val XkTypography = Typography(
    // 使用默认 Material3 字体，后续可换 JetBrains Mono
)

@Composable
fun XkTerminalTheme(content: @Composable () -> Unit) {
    MaterialTheme(
        colorScheme = CatppuccinMocha,
        typography = XkTypography,
        content = content,
    )
}

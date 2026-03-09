package top.mcplugin.terminal.emulator

/**
 * 终端字符样式：前景色 + 背景色 + 属性标志位
 */
data class TextStyle(
    val fg: Int = COLOR_DEFAULT_FG,
    val bg: Int = COLOR_DEFAULT_BG,
    val bold: Boolean = false,
    val italic: Boolean = false,
    val underline: Boolean = false,
    val inverse: Boolean = false,
    val dim: Boolean = false,
    val strikethrough: Boolean = false,
) {
    companion object {
        val DEFAULT = TextStyle()
        const val COLOR_DEFAULT_FG = 0xCDD6F4 or (0xFF shl 24) // Catppuccin Text
        const val COLOR_DEFAULT_BG = 0x1E1E2E or (0xFF shl 24) // Catppuccin Base

        // 标准 8 色 (Catppuccin Mocha)
        val ANSI_NORMAL = intArrayOf(
            0xFF45475A.toInt(), // 0 black   (Surface1)
            0xFFF38BA8.toInt(), // 1 red     (Red)
            0xFFA6E3A1.toInt(), // 2 green   (Green)
            0xFFF9E2AF.toInt(), // 3 yellow  (Yellow)
            0xFF89B4FA.toInt(), // 4 blue    (Blue)
            0xFFCBA6F7.toInt(), // 5 magenta (Mauve)
            0xFF94E2D5.toInt(), // 6 cyan    (Teal)
            0xFFBAC2DE.toInt(), // 7 white   (Subtext1)
        )

        // 亮色 8 色
        val ANSI_BRIGHT = intArrayOf(
            0xFF585B70.toInt(), // 8  bright black   (Surface2)
            0xFFEBA0AC.toInt(), // 9  bright red     (Maroon)
            0xFFA6E3A1.toInt(), // 10 bright green
            0xFFF9E2AF.toInt(), // 11 bright yellow
            0xFF74C7EC.toInt(), // 12 bright blue    (Sapphire)
            0xFFF5C2E7.toInt(), // 13 bright magenta (Pink)
            0xFF89DCEB.toInt(), // 14 bright cyan    (Sky)
            0xFFCDD6F4.toInt(), // 15 bright white   (Text)
        )

        /** 将 ANSI 色号 (0-255) 转为 ARGB */
        fun ansiToColor(index: Int, bright: Boolean = false): Int = when {
            index in 0..7 -> if (bright) ANSI_BRIGHT[index] else ANSI_NORMAL[index]
            index in 8..15 -> ANSI_BRIGHT[index - 8]
            index in 16..231 -> {
                val i = index - 16
                val r = if (i / 36 > 0) (i / 36) * 40 + 55 else 0
                val g = if ((i % 36) / 6 > 0) ((i % 36) / 6) * 40 + 55 else 0
                val b = if (i % 6 > 0) (i % 6) * 40 + 55 else 0
                (0xFF shl 24) or (r shl 16) or (g shl 8) or b
            }
            index in 232..255 -> {
                val v = (index - 232) * 10 + 8
                (0xFF shl 24) or (v shl 16) or (v shl 8) or v
            }
            else -> COLOR_DEFAULT_FG
        }
    }
}

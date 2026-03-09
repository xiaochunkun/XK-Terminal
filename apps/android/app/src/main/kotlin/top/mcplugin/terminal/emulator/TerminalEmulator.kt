package top.mcplugin.terminal.emulator

/**
 * VT100/ANSI 终端模拟器
 *
 * 解析字节流中的控制字符和转义序列，维护屏幕缓冲区和光标状态。
 * 支持 SSH 终端常用的 CSI 序列子集。
 */
class TerminalEmulator(rows: Int, cols: Int) {

    val buffer = TerminalBuffer(rows, cols)

    /** 光标位置 (0-indexed) */
    var cursorRow: Int = 0; private set
    var cursorCol: Int = 0; private set
    var cursorVisible: Boolean = true; private set

    /** 当前文字样式 */
    var currentStyle: TextStyle = TextStyle.DEFAULT; private set

    /** 解析器状态 */
    private var state: ParseState = ParseState.NORMAL
    private val csiParams = StringBuilder()
    private val oscData = StringBuilder()

    /** 保存的光标位置 */
    private var savedCursorRow = 0
    private var savedCursorCol = 0
    private var savedStyle = TextStyle.DEFAULT

    /** 自动换行模式 */
    private var autoWrap = true
    private var pendingWrap = false

    /** 备用屏幕缓冲区 */
    private var altBuffer: TerminalBuffer? = null
    private var isAltScreen = false

    /** 屏幕变化回调 */
    var onScreenChanged: (() -> Unit)? = null
    var onTitleChanged: ((String) -> Unit)? = null
    var onBell: (() -> Unit)? = null

    private enum class ParseState { NORMAL, ESCAPE, CSI, OSC, OSC_ESC }

    /** 处理输入字节数组 */
    fun process(data: ByteArray) {
        val text = data.decodeToString()  // UTF-8
        for (c in text) {
            processChar(c)
        }
        onScreenChanged?.invoke()
    }

    /** 调整终端大小 */
    fun resize(newRows: Int, newCols: Int) {
        buffer.resize(newRows, newCols)
        cursorRow = cursorRow.coerceIn(0, newRows - 1)
        cursorCol = cursorCol.coerceIn(0, newCols - 1)
        onScreenChanged?.invoke()
    }

    private fun processChar(c: Char) {
        when (state) {
            ParseState.NORMAL -> processNormal(c)
            ParseState.ESCAPE -> processEscape(c)
            ParseState.CSI -> processCsi(c)
            ParseState.OSC -> processOsc(c)
            ParseState.OSC_ESC -> {
                if (c == '\\') { handleOscEnd(); state = ParseState.NORMAL }
                else { state = ParseState.NORMAL }
            }
        }
    }

    private fun processNormal(c: Char) {
        when {
            c == '\u001b' -> state = ParseState.ESCAPE
            c == '\n' -> lineFeed()
            c == '\r' -> { cursorCol = 0; pendingWrap = false }
            c == '\b' -> { if (cursorCol > 0) cursorCol--; pendingWrap = false }
            c == '\t' -> {
                val next = ((cursorCol / 8) + 1) * 8
                cursorCol = next.coerceAtMost(buffer.cols - 1)
                pendingWrap = false
            }
            c == '\u0007' -> onBell?.invoke() // BEL
            c.code >= 32 -> putChar(c.code)
        }
    }

    private fun processEscape(c: Char) {
        state = ParseState.NORMAL
        when (c) {
            '[' -> { state = ParseState.CSI; csiParams.clear() }
            ']' -> { state = ParseState.OSC; oscData.clear() }
            '7' -> saveCursor()
            '8' -> restoreCursor()
            'D' -> lineFeed()          // Index (下移)
            'M' -> reverseIndex()      // Reverse Index (上移)
            'E' -> { cursorCol = 0; lineFeed() } // Next Line
            'c' -> reset()             // Full Reset
            '(' -> { /* 忽略字符集选择 G0 */ }
            ')' -> { /* 忽略字符集选择 G1 */ }
            '>' -> { /* 忽略 Normal Keypad */ }
            '=' -> { /* 忽略 Application Keypad */ }
        }
    }

    private fun processCsi(c: Char) {
        if (c in '0'..'9' || c == ';' || c == '?' || c == '>' || c == '!') {
            csiParams.append(c)
            return
        }
        state = ParseState.NORMAL
        val params = parseCsiParams()
        when (c) {
            'A' -> cursorUp(params.getOrElse(0) { 1 })
            'B' -> cursorDown(params.getOrElse(0) { 1 })
            'C' -> cursorForward(params.getOrElse(0) { 1 })
            'D' -> cursorBackward(params.getOrElse(0) { 1 })
            'E' -> { cursorCol = 0; cursorDown(params.getOrElse(0) { 1 }) }
            'F' -> { cursorCol = 0; cursorUp(params.getOrElse(0) { 1 }) }
            'G' -> cursorCol = (params.getOrElse(0) { 1 } - 1).coerceIn(0, buffer.cols - 1)
            'H', 'f' -> setCursorPos(params.getOrElse(0) { 1 }, params.getOrElse(1) { 1 })
            'J' -> eraseDisplay(params.getOrElse(0) { 0 })
            'K' -> eraseLine(params.getOrElse(0) { 0 })
            'L' -> insertLines(params.getOrElse(0) { 1 })
            'M' -> deleteLines(params.getOrElse(0) { 1 })
            'P' -> deleteChars(params.getOrElse(0) { 1 })
            'S' -> repeat(params.getOrElse(0) { 1 }) { buffer.scrollUp() }
            'T' -> repeat(params.getOrElse(0) { 1 }) { buffer.scrollDown() }
            'X' -> eraseChars(params.getOrElse(0) { 1 })
            'd' -> cursorRow = (params.getOrElse(0) { 1 } - 1).coerceIn(0, buffer.rows - 1)
            'h' -> handleMode(params, true)
            'l' -> handleMode(params, false)
            'm' -> handleSgr(params)
            'n' -> handleDeviceStatus(params)
            'r' -> {
                val top = params.getOrElse(0) { 1 } - 1
                val bottom = params.getOrElse(1) { buffer.rows } - 1
                buffer.setScrollRegion(top, bottom)
                cursorRow = 0; cursorCol = 0
            }
            's' -> saveCursor()
            'u' -> restoreCursor()
            '@' -> insertBlanks(params.getOrElse(0) { 1 })
            'c' -> { /* Device Attributes — 忽略 */ }
            't' -> { /* Window manipulation — 忽略 */ }
        }
    }

    private fun processOsc(c: Char) {
        when {
            c == '\u0007' -> { handleOscEnd(); state = ParseState.NORMAL }
            c == '\u001b' -> state = ParseState.OSC_ESC
            else -> oscData.append(c)
        }
    }

    private fun handleOscEnd() {
        val s = oscData.toString()
        val semi = s.indexOf(';')
        if (semi >= 0) {
            val cmd = s.substring(0, semi).toIntOrNull() ?: return
            val arg = s.substring(semi + 1)
            if (cmd == 0 || cmd == 2) onTitleChanged?.invoke(arg)
        }
    }

    // ── 光标移动 ──

    private fun putChar(codePoint: Int) {
        if (pendingWrap && autoWrap) {
            cursorCol = 0
            lineFeed()
            pendingWrap = false
        }
        buffer.setCell(cursorRow, cursorCol, codePoint, currentStyle)
        if (cursorCol < buffer.cols - 1) {
            cursorCol++
        } else {
            pendingWrap = true
        }
    }

    private fun lineFeed() {
        pendingWrap = false
        if (cursorRow == buffer.scrollBottom) {
            buffer.scrollUp()
        } else if (cursorRow < buffer.rows - 1) {
            cursorRow++
        }
    }

    private fun reverseIndex() {
        pendingWrap = false
        if (cursorRow == buffer.scrollTop) {
            buffer.scrollDown()
        } else if (cursorRow > 0) {
            cursorRow--
        }
    }

    private fun cursorUp(n: Int) { cursorRow = (cursorRow - n).coerceAtLeast(0); pendingWrap = false }
    private fun cursorDown(n: Int) { cursorRow = (cursorRow + n).coerceAtMost(buffer.rows - 1); pendingWrap = false }
    private fun cursorForward(n: Int) { cursorCol = (cursorCol + n).coerceAtMost(buffer.cols - 1); pendingWrap = false }
    private fun cursorBackward(n: Int) { cursorCol = (cursorCol - n).coerceAtLeast(0); pendingWrap = false }

    private fun setCursorPos(row: Int, col: Int) {
        cursorRow = (row - 1).coerceIn(0, buffer.rows - 1)
        cursorCol = (col - 1).coerceIn(0, buffer.cols - 1)
        pendingWrap = false
    }

    private fun saveCursor() {
        savedCursorRow = cursorRow; savedCursorCol = cursorCol; savedStyle = currentStyle
    }

    private fun restoreCursor() {
        cursorRow = savedCursorRow; cursorCol = savedCursorCol; currentStyle = savedStyle
        pendingWrap = false
    }

    // ── 擦除操作 ──

    private fun eraseDisplay(mode: Int) {
        when (mode) {
            0 -> { // 从光标到屏幕末尾
                buffer.clearRow(cursorRow, cursorCol)
                for (r in cursorRow + 1 until buffer.rows) buffer.clearRow(r)
            }
            1 -> { // 从屏幕开头到光标
                for (r in 0 until cursorRow) buffer.clearRow(r)
                buffer.clearRow(cursorRow, 0, cursorCol + 1)
            }
            2, 3 -> buffer.clearAll() // 清除整个屏幕
        }
    }

    private fun eraseLine(mode: Int) {
        when (mode) {
            0 -> buffer.clearRow(cursorRow, cursorCol)
            1 -> buffer.clearRow(cursorRow, 0, cursorCol + 1)
            2 -> buffer.clearRow(cursorRow)
        }
    }

    private fun insertLines(n: Int) {
        if (cursorRow !in buffer.scrollTop..buffer.scrollBottom) return
        repeat(n) {
            buffer.setScrollRegion(cursorRow, buffer.scrollBottom)
            buffer.scrollDown()
        }
        buffer.resetScrollRegion()
    }

    private fun deleteLines(n: Int) {
        if (cursorRow !in buffer.scrollTop..buffer.scrollBottom) return
        repeat(n) {
            buffer.setScrollRegion(cursorRow, buffer.scrollBottom)
            buffer.scrollUp()
        }
        buffer.resetScrollRegion()
    }

    private fun deleteChars(n: Int) {
        for (c in cursorCol until buffer.cols) {
            val src = c + n
            if (src < buffer.cols) {
                val cell = buffer.getCell(cursorRow, src)
                buffer.setCell(cursorRow, c, cell.char, cell.style)
            } else {
                buffer.setCell(cursorRow, c, ' '.code, TextStyle.DEFAULT)
            }
        }
    }

    private fun insertBlanks(n: Int) {
        for (c in (buffer.cols - 1) downTo cursorCol) {
            val src = c - n
            if (src >= cursorCol) {
                val cell = buffer.getCell(cursorRow, src)
                buffer.setCell(cursorRow, c, cell.char, cell.style)
            } else {
                buffer.setCell(cursorRow, c, ' '.code, TextStyle.DEFAULT)
            }
        }
    }

    private fun eraseChars(n: Int) {
        for (c in cursorCol until (cursorCol + n).coerceAtMost(buffer.cols)) {
            buffer.setCell(cursorRow, c, ' '.code, currentStyle)
        }
    }

    // ── SGR (Select Graphic Rendition) ──

    private fun handleSgr(params: List<Int>) {
        if (params.isEmpty()) { currentStyle = TextStyle.DEFAULT; return }
        var i = 0
        var s = currentStyle
        while (i < params.size) {
            when (val p = params[i]) {
                0 -> s = TextStyle.DEFAULT
                1 -> s = s.copy(bold = true)
                2 -> s = s.copy(dim = true)
                3 -> s = s.copy(italic = true)
                4 -> s = s.copy(underline = true)
                7 -> s = s.copy(inverse = true)
                9 -> s = s.copy(strikethrough = true)
                22 -> s = s.copy(bold = false, dim = false)
                23 -> s = s.copy(italic = false)
                24 -> s = s.copy(underline = false)
                27 -> s = s.copy(inverse = false)
                29 -> s = s.copy(strikethrough = false)
                in 30..37 -> s = s.copy(fg = TextStyle.ansiToColor(p - 30, s.bold))
                38 -> {
                    i++
                    val color = parse256OrRgb(params, i)
                    if (color != null) { s = s.copy(fg = color.first); i = color.second }
                    continue
                }
                39 -> s = s.copy(fg = TextStyle.COLOR_DEFAULT_FG)
                in 40..47 -> s = s.copy(bg = TextStyle.ansiToColor(p - 40))
                48 -> {
                    i++
                    val color = parse256OrRgb(params, i)
                    if (color != null) { s = s.copy(bg = color.first); i = color.second }
                    continue
                }
                49 -> s = s.copy(bg = TextStyle.COLOR_DEFAULT_BG)
                in 90..97 -> s = s.copy(fg = TextStyle.ansiToColor(p - 90, bright = true))
                in 100..107 -> s = s.copy(bg = TextStyle.ansiToColor(p - 100, bright = true))
            }
            i++
        }
        currentStyle = s
    }

    /** 解析 256 色 (5;n) 或真彩色 (2;r;g;b)，返回 (color, nextIndex) */
    private fun parse256OrRgb(params: List<Int>, startIdx: Int): Pair<Int, Int>? {
        if (startIdx >= params.size) return null
        return when (params[startIdx]) {
            5 -> {
                val idx = params.getOrElse(startIdx + 1) { 0 }
                Pair(TextStyle.ansiToColor(idx), startIdx + 2)
            }
            2 -> {
                val r = params.getOrElse(startIdx + 1) { 0 }.coerceIn(0, 255)
                val g = params.getOrElse(startIdx + 2) { 0 }.coerceIn(0, 255)
                val b = params.getOrElse(startIdx + 3) { 0 }.coerceIn(0, 255)
                Pair((0xFF shl 24) or (r shl 16) or (g shl 8) or b, startIdx + 4)
            }
            else -> null
        }
    }

    // ── 模式设置 ──

    private fun handleMode(params: List<Int>, enable: Boolean) {
        val isPrivate = csiParams.startsWith("?")
        val values = if (isPrivate) {
            csiParams.removePrefix("?").toString().split(';').mapNotNull { it.toIntOrNull() }
        } else params

        for (v in values) {
            if (isPrivate) {
                when (v) {
                    1 -> { /* Application Cursor Keys — 忽略 */ }
                    7 -> autoWrap = enable
                    25 -> cursorVisible = enable
                    1049 -> { // 备用屏幕
                        if (enable && !isAltScreen) {
                            saveCursor()
                            altBuffer = buffer
                            // 创建新的等大 buffer
                            val newBuf = TerminalBuffer(buffer.rows, buffer.cols)
                            // 用反射替换不太好，直接重新赋值字段
                            isAltScreen = true
                        } else if (!enable && isAltScreen) {
                            altBuffer?.let { /* restore */ }
                            isAltScreen = false
                            restoreCursor()
                        }
                    }
                    2004 -> { /* Bracketed paste — 忽略 */ }
                }
            }
        }
    }

    private fun handleDeviceStatus(params: List<Int>) {
        // DSR — 通常需要回写到终端输入，这里忽略
    }

    /** 完全重置 */
    fun reset() {
        buffer.clearAll()
        buffer.resetScrollRegion()
        cursorRow = 0; cursorCol = 0
        cursorVisible = true
        currentStyle = TextStyle.DEFAULT
        pendingWrap = false
        autoWrap = true
        state = ParseState.NORMAL
        csiParams.clear()
        oscData.clear()
        onScreenChanged?.invoke()
    }

    private fun parseCsiParams(): List<Int> {
        val raw = csiParams.toString().removePrefix("?").removePrefix(">").removePrefix("!")
        if (raw.isEmpty()) return emptyList()
        return raw.split(';').map { it.toIntOrNull() ?: 0 }
    }
}

package top.mcplugin.terminal.emulator

/**
 * 终端字符缓冲区：管理 rows × cols 的字符网格 + 回滚历史。
 *
 * 每个单元格存储一个 Unicode 码点 + TextStyle。
 */
class TerminalBuffer(var rows: Int, var cols: Int, private val maxScrollback: Int = 2000) {

    /** 单元格 */
    data class Cell(var char: Int = ' '.code, var style: TextStyle = TextStyle.DEFAULT)

    /** 活跃屏幕行（索引 0 = 屏幕顶行） */
    private var screen: MutableList<Array<Cell>> = MutableList(rows) { newRow() }

    /** 回滚历史（最新在末尾） */
    private val scrollback: MutableList<Array<Cell>> = mutableListOf()

    /** 滚动区域（inclusive, 0-indexed） */
    var scrollTop: Int = 0
        private set
    var scrollBottom: Int = rows - 1
        private set

    fun setScrollRegion(top: Int, bottom: Int) {
        scrollTop = top.coerceIn(0, rows - 1)
        scrollBottom = bottom.coerceIn(scrollTop, rows - 1)
    }

    fun resetScrollRegion() {
        scrollTop = 0
        scrollBottom = rows - 1
    }

    fun getCell(row: Int, col: Int): Cell {
        if (row !in 0 until rows || col !in 0 until cols) return Cell()
        return screen[row][col]
    }

    fun setCell(row: Int, col: Int, char: Int, style: TextStyle) {
        if (row in 0 until rows && col in 0 until cols) {
            screen[row][col] = Cell(char, style)
        }
    }

    /** 向上滚动一行（滚动区域内） */
    fun scrollUp() {
        val removed = screen.removeAt(scrollTop)
        if (scrollTop == 0) {
            if (scrollback.size >= maxScrollback) scrollback.removeAt(0)
            scrollback.add(removed)
        }
        screen.add(scrollBottom, newRow())
    }

    /** 向下滚动一行（滚动区域内） */
    fun scrollDown() {
        screen.removeAt(scrollBottom)
        screen.add(scrollTop, newRow())
    }

    /** 清除整个屏幕 */
    fun clearAll() {
        screen = MutableList(rows) { newRow() }
    }

    /** 清除一行 */
    fun clearRow(row: Int, fromCol: Int = 0, toCol: Int = cols) {
        if (row !in 0 until rows) return
        for (c in fromCol until toCol.coerceAtMost(cols)) {
            screen[row][c] = Cell()
        }
    }

    /** 调整大小 */
    fun resize(newRows: Int, newCols: Int) {
        val newScreen = MutableList(newRows) { r ->
            Array(newCols) { c ->
                if (r < rows && c < cols) screen[r][c] else Cell()
            }
        }
        rows = newRows
        cols = newCols
        screen = newScreen
        resetScrollRegion()
    }

    /** 获取回滚行数 */
    fun scrollbackSize(): Int = scrollback.size

    /** 获取回滚行 */
    fun getScrollbackRow(index: Int): Array<Cell>? =
        scrollback.getOrNull(scrollback.size - 1 - index)

    private fun newRow(): Array<Cell> = Array(cols) { Cell() }
}

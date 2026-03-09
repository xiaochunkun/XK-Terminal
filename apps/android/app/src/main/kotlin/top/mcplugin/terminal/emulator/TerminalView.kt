package top.mcplugin.terminal.emulator

import android.content.Context
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.Rect
import android.graphics.Typeface
import android.util.AttributeSet
import android.view.KeyEvent
import android.view.View
import android.view.inputmethod.BaseInputConnection
import android.view.inputmethod.EditorInfo
import android.view.inputmethod.InputConnection
import kotlin.math.ceil

/**
 * 终端渲染视图：将 TerminalEmulator 的缓冲区绘制到 Canvas。
 *
 * 使用等宽字体，每个字符占固定宽高。支持软键盘输入。
 */
class TerminalView @JvmOverloads constructor(
    context: Context,
    attrs: AttributeSet? = null,
    defStyleAttr: Int = 0,
) : View(context, attrs, defStyleAttr) {

    var emulator: TerminalEmulator? = null
        set(value) {
            field = value
            value?.onScreenChanged = { postInvalidate() }
            requestLayout()
        }

    /** 键盘输入回调：发送字节到会话 */
    var onInput: ((ByteArray) -> Unit)? = null

    private val textPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        typeface = Typeface.MONOSPACE
        textSize = 14f * resources.displayMetrics.density
    }
    private val bgPaint = Paint()
    private val cursorPaint = Paint().apply { color = 0xFF89B4FA.toInt() } // Catppuccin Blue

    /** 单个字符的像素尺寸 */
    var charWidth: Float = 0f; private set
    var charHeight: Float = 0f; private set
    private var charBaseline: Float = 0f

    init {
        isFocusable = true
        isFocusableInTouchMode = true
        measureCharSize()
    }

    private fun measureCharSize() {
        val bounds = Rect()
        textPaint.getTextBounds("M", 0, 1, bounds)
        charWidth = textPaint.measureText("M")
        val fm = textPaint.fontMetrics
        charHeight = ceil(fm.descent - fm.ascent + fm.leading)
        charBaseline = -fm.ascent
    }

    /** 根据视图大小计算可容纳的行列数 */
    fun computeTerminalSize(): Pair<Int, Int> {
        val w = width.coerceAtLeast(1)
        val h = height.coerceAtLeast(1)
        val cols = (w / charWidth).toInt().coerceAtLeast(1)
        val rows = (h / charHeight).toInt().coerceAtLeast(1)
        return Pair(rows, cols)
    }

    override fun onSizeChanged(w: Int, h: Int, oldw: Int, oldh: Int) {
        super.onSizeChanged(w, h, oldw, oldh)
        val (rows, cols) = computeTerminalSize()
        emulator?.resize(rows, cols)
    }

    override fun onDraw(canvas: Canvas) {
        super.onDraw(canvas)
        val emu = emulator ?: return
        val buf = emu.buffer

        // 绘制背景
        canvas.drawColor(TextStyle.COLOR_DEFAULT_BG)

        // 绘制每个单元格
        for (row in 0 until buf.rows) {
            val y = row * charHeight
            for (col in 0 until buf.cols) {
                val cell = buf.getCell(row, col)
                val style = cell.style
                val x = col * charWidth

                // 确定实际前景/背景色（考虑 inverse）
                val fg = if (style.inverse) style.bg else style.fg
                val bg = if (style.inverse) style.fg else style.bg

                // 绘制单元格背景（仅非默认色时绘制）
                if (bg != TextStyle.COLOR_DEFAULT_BG) {
                    bgPaint.color = bg
                    canvas.drawRect(x, y, x + charWidth, y + charHeight, bgPaint)
                }

                // 绘制字符
                val ch = cell.char
                if (ch > 32) {
                    textPaint.color = fg
                    textPaint.isFakeBoldText = style.bold
                    textPaint.textSkewX = if (style.italic) -0.25f else 0f
                    canvas.drawText(
                        String(intArrayOf(ch), 0, 1),
                        x, y + charBaseline, textPaint,
                    )

                    // 下划线
                    if (style.underline) {
                        val lineY = y + charHeight - 2f
                        canvas.drawLine(x, lineY, x + charWidth, lineY, textPaint)
                    }
                }
            }
        }

        // 绘制光标
        if (emu.cursorVisible) {
            val cx = emu.cursorCol * charWidth
            val cy = emu.cursorRow * charHeight
            cursorPaint.alpha = 180
            canvas.drawRect(cx, cy, cx + charWidth, cy + charHeight, cursorPaint)
        }
    }

    // ── 键盘输入 ──

    override fun onCheckIsTextEditor(): Boolean = true

    override fun onCreateInputConnection(outAttrs: EditorInfo): InputConnection {
        outAttrs.inputType = EditorInfo.TYPE_CLASS_TEXT or EditorInfo.TYPE_TEXT_FLAG_NO_SUGGESTIONS
        outAttrs.imeOptions = EditorInfo.IME_FLAG_NO_FULLSCREEN
        return object : BaseInputConnection(this, false) {
            override fun commitText(text: CharSequence?, newCursorPosition: Int): Boolean {
                text?.toString()?.toByteArray()?.let { onInput?.invoke(it) }
                return true
            }

            override fun deleteSurroundingText(beforeLength: Int, afterLength: Int): Boolean {
                if (beforeLength > 0) {
                    onInput?.invoke(byteArrayOf(0x7F)) // DEL
                }
                return true
            }
        }
    }

    override fun onKeyDown(keyCode: Int, event: KeyEvent?): Boolean {
        val bytes = when (keyCode) {
            KeyEvent.KEYCODE_ENTER -> byteArrayOf(0x0D) // CR
            KeyEvent.KEYCODE_DEL -> byteArrayOf(0x7F)   // DEL (backspace)
            KeyEvent.KEYCODE_TAB -> byteArrayOf(0x09)
            KeyEvent.KEYCODE_ESCAPE -> byteArrayOf(0x1B)
            KeyEvent.KEYCODE_DPAD_UP -> "\u001b[A".toByteArray()
            KeyEvent.KEYCODE_DPAD_DOWN -> "\u001b[B".toByteArray()
            KeyEvent.KEYCODE_DPAD_RIGHT -> "\u001b[C".toByteArray()
            KeyEvent.KEYCODE_DPAD_LEFT -> "\u001b[D".toByteArray()
            else -> {
                val ch = event?.unicodeChar ?: 0
                if (ch > 0) {
                    // Ctrl 组合键
                    if (event?.isCtrlPressed == true && ch in 0x61..0x7A) {
                        byteArrayOf((ch - 0x60).toByte())
                    } else {
                        String(intArrayOf(ch), 0, 1).toByteArray()
                    }
                } else null
            }
        }
        if (bytes != null) {
            onInput?.invoke(bytes)
            return true
        }
        return super.onKeyDown(keyCode, event)
    }
}

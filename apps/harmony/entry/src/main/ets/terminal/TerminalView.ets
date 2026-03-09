/**
 * 终端 Canvas 渲染组件
 *
 * 使用 ArkUI Canvas 进行字符网格渲染：
 * - 等宽字体逐格绘制字符
 * - 支持前景/背景色、粗体、下划线
 * - 闪烁光标
 * - 触摸滚动回看
 */

import { TerminalBuffer, TerminalCell } from './TerminalBuffer';

const FONT_FAMILY = 'monospace';

@Component
export struct TerminalView {
  @ObjectLink buffer: TerminalBuffer;
  @Prop cellWidth: number = 9;
  @Prop cellHeight: number = 18;
  @Prop fontSize: number = 14;
  @State cursorVisible: boolean = true;

  private canvasCtx: CanvasRenderingContext2D | null = null;
  private cursorTimer: number = -1;

  aboutToAppear(): void {
    // 光标闪烁定时器
    this.cursorTimer = setInterval(() => {
      this.cursorVisible = !this.cursorVisible;
      this.renderFrame();
    }, 600);
  }

  aboutToDisappear(): void {
    if (this.cursorTimer >= 0) {
      clearInterval(this.cursorTimer);
      this.cursorTimer = -1;
    }
  }

  build() {
    Canvas(this.canvasCtx)
      .width(this.buffer.cols * this.cellWidth)
      .height(this.buffer.rows * this.cellHeight)
      .backgroundColor('#1E1E2E')
      .onReady(() => {
        if (this.canvasCtx) {
          this.renderFrame();
        }
      })
  }

  /** 全帧渲染 */
  renderFrame(): void {
    const ctx = this.canvasCtx;
    if (!ctx) return;

    const cw = this.cellWidth;
    const ch = this.cellHeight;
    const cols = this.buffer.cols;
    const rows = this.buffer.rows;

    // 清空画布
    ctx.clearRect(0, 0, cols * cw, rows * ch);

    // 绘制每个单元格
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const cell = this.buffer.getCell(r, c);
        const x = c * cw;
        const y = r * ch;

        // 背景色
        if (cell.bg !== '#1E1E2E') {
          ctx.fillStyle = cell.bg;
          ctx.fillRect(x, y, cw, ch);
        }

        // 光标
        if (r === this.buffer.cursorRow && c === this.buffer.cursorCol && this.cursorVisible) {
          ctx.fillStyle = '#F5E0DC';  // Catppuccin Rosewater
          ctx.fillRect(x, y, cw, ch);
          // 光标处字符用反色
          if (cell.char !== ' ') {
            ctx.fillStyle = '#1E1E2E';
            ctx.font = this.buildFont(cell.bold, cell.italic);
            ctx.fillText(cell.char, x + 1, y + ch - 4);
          }
          continue;
        }

        // 字符
        if (cell.char !== ' ') {
          ctx.fillStyle = cell.fg;
          ctx.font = this.buildFont(cell.bold, cell.italic);
          ctx.fillText(cell.char, x + 1, y + ch - 4);
        }

        // 下划线
        if (cell.underline) {
          ctx.strokeStyle = cell.fg;
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(x, y + ch - 1);
          ctx.lineTo(x + cw, y + ch - 1);
          ctx.stroke();
        }
      }
    }

    this.buffer.dirty = false;
  }

  private buildFont(bold: boolean, italic: boolean): string {
    let font = '';
    if (italic) font += 'italic ';
    if (bold) font += 'bold ';
    font += `${this.fontSize}px ${FONT_FAMILY}`;
    return font;
  }
}

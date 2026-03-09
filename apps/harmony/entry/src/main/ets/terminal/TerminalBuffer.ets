/**
 * 终端字符缓冲区
 *
 * 管理终端的字符网格、光标位置、颜色属性。
 * 支持滚动回看（scrollback）和基本 ANSI 转义序列处理。
 */

/** 单个字符单元格 */
export class TerminalCell {
  char: string = ' ';
  fg: string = '#CDD6F4';   // Catppuccin Text
  bg: string = '#1E1E2E';   // Catppuccin Base
  bold: boolean = false;
  italic: boolean = false;
  underline: boolean = false;

  reset(): void {
    this.char = ' ';
    this.fg = '#CDD6F4';
    this.bg = '#1E1E2E';
    this.bold = false;
    this.italic = false;
    this.underline = false;
  }

  copyFrom(other: TerminalCell): void {
    this.char = other.char;
    this.fg = other.fg;
    this.bg = other.bg;
    this.bold = other.bold;
    this.italic = other.italic;
    this.underline = other.underline;
  }
}

/** ANSI 16 色映射（Catppuccin Mocha）*/
const ANSI_COLORS: string[] = [
  '#45475A', // 0 Black (Surface1)
  '#F38BA8', // 1 Red
  '#A6E3A1', // 2 Green
  '#F9E2AF', // 3 Yellow
  '#89B4FA', // 4 Blue
  '#CBA6F7', // 5 Magenta
  '#94E2D5', // 6 Cyan
  '#BAC2DE', // 7 White (Subtext1)
  '#585B70', // 8 Bright Black (Surface2)
  '#F38BA8', // 9 Bright Red
  '#A6E3A1', // 10 Bright Green
  '#F9E2AF', // 11 Bright Yellow
  '#89B4FA', // 12 Bright Blue
  '#CBA6F7', // 13 Bright Magenta
  '#94E2D5', // 14 Bright Cyan
  '#CDD6F4', // 15 Bright White (Text)
];

const DEFAULT_FG = '#CDD6F4';
const DEFAULT_BG = '#1E1E2E';

/** 解析状态机 */
enum ParseState {
  Normal,
  Escape,      // 收到 ESC
  CsiParam,    // CSI 参数收集
  OscString,   // OSC 字符串（标题等，忽略）
}

export class TerminalBuffer {
  cols: number;
  rows: number;
  private scrollbackLimit: number;

  // 当前屏幕 + scrollback
  lines: TerminalCell[][] = [];
  // 屏幕起始行在 lines 中的索引
  screenTop: number = 0;

  // 光标
  cursorRow: number = 0;
  cursorCol: number = 0;

  // 当前 SGR 属性
  private currentFg: string = DEFAULT_FG;
  private currentBg: string = DEFAULT_BG;
  private currentBold: boolean = false;
  private currentItalic: boolean = false;
  private currentUnderline: boolean = false;

  // 解析状态
  private parseState: ParseState = ParseState.Normal;
  private csiParams: string = '';
  private oscString: string = '';

  // 保存的光标位置
  private savedCursorRow: number = 0;
  private savedCursorCol: number = 0;

  // 滚动区域
  private scrollTop: number = 0;
  private scrollBottom: number = 0;

  // 脏标记（渲染优化）
  dirty: boolean = true;

  constructor(cols: number, rows: number, scrollbackLimit: number = 1000) {
    this.cols = cols;
    this.rows = rows;
    this.scrollbackLimit = scrollbackLimit;
    this.scrollBottom = rows - 1;
    this.initScreen();
  }

  private initScreen(): void {
    this.lines = [];
    for (let r = 0; r < this.rows; r++) {
      this.lines.push(this.newLine());
    }
    this.screenTop = 0;
  }

  private newLine(): TerminalCell[] {
    const line: TerminalCell[] = [];
    for (let c = 0; c < this.cols; c++) {
      line.push(new TerminalCell());
    }
    return line;
  }

  /** 调整终端大小 */
  resize(cols: number, rows: number): void {
    const oldRows = this.rows;
    this.cols = cols;
    this.rows = rows;
    this.scrollBottom = rows - 1;

    // 扩展行数
    while (this.lines.length < this.screenTop + rows) {
      this.lines.push(this.newLine());
    }

    // 扩展列数
    for (const line of this.lines) {
      while (line.length < cols) {
        line.push(new TerminalCell());
      }
    }

    // 约束光标
    if (this.cursorRow >= rows) this.cursorRow = rows - 1;
    if (this.cursorCol >= cols) this.cursorCol = cols - 1;

    this.dirty = true;
  }

  /** 获取屏幕上的某个单元格 */
  getCell(row: number, col: number): TerminalCell {
    const lineIdx = this.screenTop + row;
    if (lineIdx >= 0 && lineIdx < this.lines.length && col >= 0 && col < this.cols) {
      return this.lines[lineIdx][col];
    }
    return new TerminalCell();
  }

  /** 写入数据（来自 SSH/Telnet 的原始字节流，已解码为字符串）*/
  feed(data: string): void {
    for (let i = 0; i < data.length; i++) {
      const ch = data[i];
      const code = ch.charCodeAt(0);

      switch (this.parseState) {
        case ParseState.Normal:
          this.processNormal(ch, code);
          break;
        case ParseState.Escape:
          this.processEscape(ch, code);
          break;
        case ParseState.CsiParam:
          this.processCsi(ch, code);
          break;
        case ParseState.OscString:
          if (code === 0x07 || ch === '\\') {
            this.parseState = ParseState.Normal;
          }
          break;
      }
    }
    this.dirty = true;
  }

  private processNormal(ch: string, code: number): void {
    if (code === 0x1B) {
      this.parseState = ParseState.Escape;
    } else if (code === 0x0D) {
      // CR
      this.cursorCol = 0;
    } else if (code === 0x0A) {
      // LF
      this.lineFeed();
    } else if (code === 0x08) {
      // BS
      if (this.cursorCol > 0) this.cursorCol--;
    } else if (code === 0x09) {
      // TAB
      this.cursorCol = Math.min(this.cols - 1, (Math.floor(this.cursorCol / 8) + 1) * 8);
    } else if (code === 0x07) {
      // BEL - ignore
    } else if (code >= 0x20) {
      // 可打印字符
      this.putChar(ch);
    }
  }

  private processEscape(ch: string, code: number): void {
    this.parseState = ParseState.Normal;
    if (ch === '[') {
      this.parseState = ParseState.CsiParam;
      this.csiParams = '';
    } else if (ch === ']') {
      this.parseState = ParseState.OscString;
      this.oscString = '';
    } else if (ch === '7') {
      this.savedCursorRow = this.cursorRow;
      this.savedCursorCol = this.cursorCol;
    } else if (ch === '8') {
      this.cursorRow = this.savedCursorRow;
      this.cursorCol = this.savedCursorCol;
    } else if (ch === 'D') {
      this.lineFeed();
    } else if (ch === 'M') {
      this.reverseLineFeed();
    } else if (ch === 'c') {
      this.reset();
    }
  }

  private processCsi(ch: string, code: number): void {
    if ((code >= 0x30 && code <= 0x3F)) {
      // 参数字节
      this.csiParams += ch;
      return;
    }
    // 最终字节
    this.parseState = ParseState.Normal;
    this.executeCsi(ch);
  }

  private executeCsi(cmd: string): void {
    const params = this.csiParams.split(';').map(s => s === '' ? 0 : parseInt(s));

    switch (cmd) {
      case 'A': // Cursor Up
        this.cursorRow = Math.max(0, this.cursorRow - Math.max(1, params[0]));
        break;
      case 'B': // Cursor Down
        this.cursorRow = Math.min(this.rows - 1, this.cursorRow + Math.max(1, params[0]));
        break;
      case 'C': // Cursor Forward
        this.cursorCol = Math.min(this.cols - 1, this.cursorCol + Math.max(1, params[0]));
        break;
      case 'D': // Cursor Back
        this.cursorCol = Math.max(0, this.cursorCol - Math.max(1, params[0]));
        break;
      case 'H': // Cursor Position
      case 'f':
        this.cursorRow = Math.min(this.rows - 1, Math.max(0, (params[0] || 1) - 1));
        this.cursorCol = Math.min(this.cols - 1, Math.max(0, (params.length > 1 ? params[1] || 1 : 1) - 1));
        break;
      case 'J': // Erase in Display
        this.eraseDisplay(params[0] || 0);
        break;
      case 'K': // Erase in Line
        this.eraseLine(params[0] || 0);
        break;
      case 'L': // Insert Lines
        this.insertLines(Math.max(1, params[0]));
        break;
      case 'M': // Delete Lines
        this.deleteLines(Math.max(1, params[0]));
        break;
      case 'P': // Delete Characters
        this.deleteChars(Math.max(1, params[0]));
        break;
      case 'm': // SGR
        this.applySgr(params);
        break;
      case 'r': // Set Scrolling Region
        this.scrollTop = Math.max(0, (params[0] || 1) - 1);
        this.scrollBottom = Math.min(this.rows - 1, (params.length > 1 ? params[1] || this.rows : this.rows) - 1);
        this.cursorRow = 0;
        this.cursorCol = 0;
        break;
      case 's': // Save cursor
        this.savedCursorRow = this.cursorRow;
        this.savedCursorCol = this.cursorCol;
        break;
      case 'u': // Restore cursor
        this.cursorRow = this.savedCursorRow;
        this.cursorCol = this.savedCursorCol;
        break;
      case 'd': // Line Position Absolute
        this.cursorRow = Math.min(this.rows - 1, Math.max(0, (params[0] || 1) - 1));
        break;
      case 'G': // Cursor Character Absolute
        this.cursorCol = Math.min(this.cols - 1, Math.max(0, (params[0] || 1) - 1));
        break;
      case '@': // Insert Characters
        this.insertChars(Math.max(1, params[0]));
        break;
      default:
        break;
    }
  }

  private applySgr(params: number[]): void {
    if (params.length === 0) params = [0];
    let i = 0;
    while (i < params.length) {
      const p = params[i];
      if (p === 0) {
        this.currentFg = DEFAULT_FG;
        this.currentBg = DEFAULT_BG;
        this.currentBold = false;
        this.currentItalic = false;
        this.currentUnderline = false;
      } else if (p === 1) {
        this.currentBold = true;
      } else if (p === 3) {
        this.currentItalic = true;
      } else if (p === 4) {
        this.currentUnderline = true;
      } else if (p === 22) {
        this.currentBold = false;
      } else if (p === 23) {
        this.currentItalic = false;
      } else if (p === 24) {
        this.currentUnderline = false;
      } else if (p >= 30 && p <= 37) {
        this.currentFg = ANSI_COLORS[p - 30];
      } else if (p === 38) {
        // 256-color or truecolor foreground
        if (i + 1 < params.length && params[i + 1] === 5 && i + 2 < params.length) {
          this.currentFg = this.color256(params[i + 2]);
          i += 2;
        } else if (i + 1 < params.length && params[i + 1] === 2 && i + 4 < params.length) {
          this.currentFg = `#${this.hex2(params[i + 2])}${this.hex2(params[i + 3])}${this.hex2(params[i + 4])}`;
          i += 4;
        }
      } else if (p === 39) {
        this.currentFg = DEFAULT_FG;
      } else if (p >= 40 && p <= 47) {
        this.currentBg = ANSI_COLORS[p - 40];
      } else if (p === 48) {
        if (i + 1 < params.length && params[i + 1] === 5 && i + 2 < params.length) {
          this.currentBg = this.color256(params[i + 2]);
          i += 2;
        } else if (i + 1 < params.length && params[i + 1] === 2 && i + 4 < params.length) {
          this.currentBg = `#${this.hex2(params[i + 2])}${this.hex2(params[i + 3])}${this.hex2(params[i + 4])}`;
          i += 4;
        }
      } else if (p === 49) {
        this.currentBg = DEFAULT_BG;
      } else if (p >= 90 && p <= 97) {
        this.currentFg = ANSI_COLORS[p - 90 + 8];
      } else if (p >= 100 && p <= 107) {
        this.currentBg = ANSI_COLORS[p - 100 + 8];
      }
      i++;
    }
  }

  private hex2(n: number): string {
    return Math.min(255, Math.max(0, n)).toString(16).padStart(2, '0');
  }

  private color256(idx: number): string {
    if (idx < 16) return ANSI_COLORS[idx];
    if (idx < 232) {
      const i = idx - 16;
      const r = Math.floor(i / 36) * 51;
      const g = Math.floor((i % 36) / 6) * 51;
      const b = (i % 6) * 51;
      return `#${this.hex2(r)}${this.hex2(g)}${this.hex2(b)}`;
    }
    const gray = (idx - 232) * 10 + 8;
    return `#${this.hex2(gray)}${this.hex2(gray)}${this.hex2(gray)}`;
  }

  private putChar(ch: string): void {
    if (this.cursorCol >= this.cols) {
      this.cursorCol = 0;
      this.lineFeed();
    }
    const lineIdx = this.screenTop + this.cursorRow;
    if (lineIdx >= 0 && lineIdx < this.lines.length) {
      const cell = this.lines[lineIdx][this.cursorCol];
      cell.char = ch;
      cell.fg = this.currentFg;
      cell.bg = this.currentBg;
      cell.bold = this.currentBold;
      cell.italic = this.currentItalic;
      cell.underline = this.currentUnderline;
    }
    this.cursorCol++;
  }

  private lineFeed(): void {
    if (this.cursorRow === this.scrollBottom) {
      this.scrollUp();
    } else if (this.cursorRow < this.rows - 1) {
      this.cursorRow++;
    }
  }

  private reverseLineFeed(): void {
    if (this.cursorRow === this.scrollTop) {
      this.scrollDown();
    } else if (this.cursorRow > 0) {
      this.cursorRow--;
    }
  }

  private scrollUp(): void {
    // 移除滚动区域顶行，底部插入新行
    const topIdx = this.screenTop + this.scrollTop;
    const bottomIdx = this.screenTop + this.scrollBottom;

    if (this.scrollTop === 0) {
      // 整屏滚动：顶行进入 scrollback
      this.screenTop++;
      this.lines.push(this.newLine());
      // 裁剪 scrollback
      if (this.screenTop > this.scrollbackLimit) {
        this.lines.splice(0, 1);
        this.screenTop--;
      }
    } else {
      // 部分区域滚动
      this.lines.splice(topIdx, 1);
      this.lines.splice(bottomIdx, 0, this.newLine());
    }
  }

  private scrollDown(): void {
    const topIdx = this.screenTop + this.scrollTop;
    const bottomIdx = this.screenTop + this.scrollBottom;
    this.lines.splice(bottomIdx, 1);
    this.lines.splice(topIdx, 0, this.newLine());
  }

  private eraseDisplay(mode: number): void {
    if (mode === 0) {
      // 光标到屏幕底
      this.eraseLine(0);
      for (let r = this.cursorRow + 1; r < this.rows; r++) {
        this.eraseFullLine(r);
      }
    } else if (mode === 1) {
      // 屏幕顶到光标
      for (let r = 0; r < this.cursorRow; r++) {
        this.eraseFullLine(r);
      }
      this.eraseLine(1);
    } else if (mode === 2 || mode === 3) {
      // 整屏
      for (let r = 0; r < this.rows; r++) {
        this.eraseFullLine(r);
      }
      this.cursorRow = 0;
      this.cursorCol = 0;
    }
  }

  private eraseLine(mode: number): void {
    const lineIdx = this.screenTop + this.cursorRow;
    if (lineIdx < 0 || lineIdx >= this.lines.length) return;
    const line = this.lines[lineIdx];
    if (mode === 0) {
      for (let c = this.cursorCol; c < this.cols; c++) line[c].reset();
    } else if (mode === 1) {
      for (let c = 0; c <= this.cursorCol; c++) line[c].reset();
    } else if (mode === 2) {
      for (let c = 0; c < this.cols; c++) line[c].reset();
    }
  }

  private eraseFullLine(row: number): void {
    const lineIdx = this.screenTop + row;
    if (lineIdx >= 0 && lineIdx < this.lines.length) {
      for (let c = 0; c < this.cols; c++) {
        this.lines[lineIdx][c].reset();
      }
    }
  }

  private insertLines(count: number): void {
    for (let i = 0; i < count; i++) {
      const bottomIdx = this.screenTop + this.scrollBottom;
      const curIdx = this.screenTop + this.cursorRow;
      if (curIdx <= bottomIdx) {
        this.lines.splice(bottomIdx, 1);
        this.lines.splice(curIdx, 0, this.newLine());
      }
    }
  }

  private deleteLines(count: number): void {
    for (let i = 0; i < count; i++) {
      const bottomIdx = this.screenTop + this.scrollBottom;
      const curIdx = this.screenTop + this.cursorRow;
      if (curIdx <= bottomIdx) {
        this.lines.splice(curIdx, 1);
        this.lines.splice(bottomIdx, 0, this.newLine());
      }
    }
  }

  private insertChars(count: number): void {
    const lineIdx = this.screenTop + this.cursorRow;
    if (lineIdx < 0 || lineIdx >= this.lines.length) return;
    const line = this.lines[lineIdx];
    for (let i = 0; i < count; i++) {
      line.splice(this.cols - 1, 1);
      line.splice(this.cursorCol, 0, new TerminalCell());
    }
  }

  private deleteChars(count: number): void {
    const lineIdx = this.screenTop + this.cursorRow;
    if (lineIdx < 0 || lineIdx >= this.lines.length) return;
    const line = this.lines[lineIdx];
    line.splice(this.cursorCol, count);
    while (line.length < this.cols) {
      line.push(new TerminalCell());
    }
  }

  /** 重置终端状态 */
  reset(): void {
    this.currentFg = DEFAULT_FG;
    this.currentBg = DEFAULT_BG;
    this.currentBold = false;
    this.currentItalic = false;
    this.currentUnderline = false;
    this.cursorRow = 0;
    this.cursorCol = 0;
    this.scrollTop = 0;
    this.scrollBottom = this.rows - 1;
    this.parseState = ParseState.Normal;
    this.initScreen();
    this.dirty = true;
  }
}

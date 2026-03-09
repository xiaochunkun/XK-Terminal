/**
 * XK-Terminal ArkUI 主题
 *
 * 基于 Catppuccin Mocha 色彩系统，与 design/tokens.json 保持一致。
 * 供所有页面和组件引用。
 */

/** 色彩令牌 */
export class Colors {
  static readonly bg: ResourceColor         = '#1E1E2E';
  static readonly bgDeep: ResourceColor     = '#11111B';
  static readonly bgSurface: ResourceColor  = '#181825';
  static readonly bgHover: ResourceColor    = '#313244';
  static readonly border: ResourceColor     = '#313244';
  static readonly text: ResourceColor       = '#CDD6F4';
  static readonly text2: ResourceColor      = '#A6ADC8';
  static readonly text3: ResourceColor      = '#6C7086';
  static readonly primary: ResourceColor    = '#89B4FA';
  static readonly success: ResourceColor    = '#A6E3A1';
  static readonly warning: ResourceColor    = '#F9E2AF';
  static readonly danger: ResourceColor     = '#F38BA8';
  static readonly purple: ResourceColor     = '#CBA6F7';
  static readonly teal: ResourceColor       = '#94E2D5';
  static readonly pink: ResourceColor       = '#F5C2E7';
  static readonly rosewater: ResourceColor  = '#F5E0DC';
  static readonly peach: ResourceColor      = '#FAB387';
  static readonly splash: ResourceColor     = '#0A0A14';
}

/** 标签颜色（连接分组用）*/
export const TAG_COLORS: string[] = [
  '#89B4FA', '#A6E3A1', '#F9E2AF', '#FAB387',
  '#F38BA8', '#CBA6F7', '#94E2D5', '#F5C2E7',
];

/** 字体大小 */
export class FontSizes {
  static readonly xs: number  = 9;
  static readonly sm: number  = 11;
  static readonly base: number = 12;
  static readonly md: number  = 13;
  static readonly lg: number  = 15;
  static readonly xl: number  = 16;
  static readonly xxl: number = 22;
  static readonly title: number = 24;
}

/** 圆角 */
export class Radius {
  static readonly xs: number  = 3;
  static readonly sm: number  = 4;
  static readonly md: number  = 6;
  static readonly lg: number  = 8;
  static readonly xl: number  = 12;
  static readonly pill: number = 50;
}

/** 间距 */
export class Spacing {
  static readonly xs: number  = 4;
  static readonly sm: number  = 8;
  static readonly md: number  = 12;
  static readonly lg: number  = 16;
  static readonly xl: number  = 24;
  static readonly xxl: number = 32;
}

/** 动画时长（ms）*/
export class Durations {
  static readonly fast: number   = 100;
  static readonly normal: number = 150;
  static readonly smooth: number = 200;
  static readonly slow: number   = 300;
}

/** 协议图标颜色映射 */
export function protocolColor(protocol: string): ResourceColor {
  switch (protocol) {
    case 'Ssh': return Colors.primary;
    case 'Telnet': return Colors.warning;
    case 'Ftp': return Colors.success;
    default: return Colors.text2;
  }
}

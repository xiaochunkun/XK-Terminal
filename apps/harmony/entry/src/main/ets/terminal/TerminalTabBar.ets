/**
 * 终端标签栏组件
 *
 * 显示活跃的终端会话标签，支持：
 * - 横向滚动多标签
 * - 点击切换
 * - 长按关闭
 * - 协议颜色标识
 */

import { Colors, FontSizes, Spacing, Radius } from '../theme/AppTheme';
import { TerminalSession, SessionState } from './TerminalSession';

@Component
export struct TerminalTabBar {
  @Prop sessions: TerminalSession[] = [];
  @Prop activeIndex: number = -1;
  onSwitch: (index: number) => void = () => {};
  onClose: (sessionId: string) => void = () => {};
  onAdd: () => void = () => {};

  build() {
    Row() {
      // 标签列表（横向滚动）
      Scroll() {
        Row() {
          ForEach(this.sessions, (session: TerminalSession, index: number) => {
            this.TabItem(session, index as number)
          })
        }
      }
      .scrollable(ScrollDirection.Horizontal)
      .scrollBar(BarState.Off)
      .layoutWeight(1)
      .height('100%')

      // 新建按钮
      Column() {
        Text('+')
          .fontSize(18)
          .fontColor(Colors.text2)
      }
      .width(40)
      .height('100%')
      .justifyContent(FlexAlign.Center)
      .alignItems(HorizontalAlign.Center)
      .onClick(() => this.onAdd())
    }
    .width('100%')
    .height(36)
    .backgroundColor(Colors.bgSurface)
    .border({ width: { bottom: 1 }, color: Colors.border })
  }

  @Builder
  TabItem(session: TerminalSession, index: number) {
    Row() {
      // 状态指示点
      Circle()
        .width(6)
        .height(6)
        .fill(this.stateColor(session.state))
        .margin({ right: Spacing.xs })

      // 会话名称
      Text(session.name || `终端 ${index + 1}`)
        .fontSize(FontSizes.sm)
        .fontColor(this.activeIndex === index ? Colors.text : Colors.text3)
        .maxLines(1)
        .textOverflow({ overflow: TextOverflow.Ellipsis })
        .constraintSize({ maxWidth: 120 })

      // 关闭按钮
      Text('×')
        .fontSize(FontSizes.lg)
        .fontColor(Colors.text3)
        .margin({ left: Spacing.xs })
        .onClick(() => this.onClose(session.id))
    }
    .height(28)
    .padding({ left: Spacing.sm, right: Spacing.sm })
    .margin({ left: 2, right: 2 })
    .borderRadius(Radius.sm)
    .backgroundColor(this.activeIndex === index ? Colors.bgHover : Color.Transparent)
    .alignItems(VerticalAlign.Center)
    .onClick(() => this.onSwitch(index))
  }

  private stateColor(state: SessionState): ResourceColor {
    switch (state) {
      case SessionState.Connected: return Colors.success;
      case SessionState.Connecting: return Colors.warning;
      case SessionState.Error: return Colors.danger;
      default: return Colors.text3;
    }
  }
}

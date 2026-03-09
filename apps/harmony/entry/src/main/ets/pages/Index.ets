/**
 * XK-Terminal 主页面
 *
 * 底部 TabBar 导航：终端 | 连接 | 文件 | 更多
 * 使用 Tabs 组件实现页面切换。
 */

import { Colors, FontSizes, Spacing } from '../theme/AppTheme';

@Entry
@Component
struct Index {
  @State currentTab: number = 0;

  private tabItems: TabItem[] = [
    { icon: $r('sys.symbol.terminal'), label: '终端' },
    { icon: $r('sys.symbol.link'), label: '连接' },
    { icon: $r('sys.symbol.folder'), label: '文件' },
    { icon: $r('sys.symbol.ellipsis'), label: '更多' },
  ];

  build() {
    Column() {
      // 内容区
      Stack() {
        if (this.currentTab === 0) {
          this.TerminalPage()
        } else if (this.currentTab === 1) {
          this.ConnectionsPage()
        } else if (this.currentTab === 2) {
          this.FilesPage()
        } else {
          this.MorePage()
        }
      }
      .width('100%')
      .layoutWeight(1)

      // 底部 TabBar
      Row() {
        ForEach(this.tabItems, (item: TabItem, index: number) => {
          Column() {
            Text(item.label)
              .fontSize(FontSizes.sm)
              .fontColor(this.currentTab === index ? Colors.primary : Colors.text3)
              .margin({ top: 4 })
          }
          .layoutWeight(1)
          .height('100%')
          .justifyContent(FlexAlign.Center)
          .alignItems(HorizontalAlign.Center)
          .onClick(() => {
            this.currentTab = index as number;
          })
        })
      }
      .width('100%')
      .height(56)
      .backgroundColor(Colors.bgSurface)
      .border({ width: { top: 1 }, color: Colors.border })
    }
    .width('100%')
    .height('100%')
    .backgroundColor(Colors.bg)
  }

  // ── 终端页 ──
  @Builder
  TerminalPage() {
    Column() {
      // 终端标签栏
      Row() {
        Text('终端')
          .fontSize(FontSizes.xl)
          .fontWeight(FontWeight.Bold)
          .fontColor(Colors.text)

        Blank()

        // 新建终端按钮
        Button('+ 新建')
          .fontSize(FontSizes.sm)
          .fontColor(Colors.primary)
          .backgroundColor(Color.Transparent)
          .border({ width: 1, color: Colors.primary, radius: Spacing.md })
          .height(32)
          .padding({ left: 12, right: 12 })
      }
      .width('100%')
      .height(48)
      .padding({ left: Spacing.lg, right: Spacing.lg })
      .alignItems(VerticalAlign.Center)

      // 空状态
      Column() {
        Text('暂无活跃终端')
          .fontSize(FontSizes.lg)
          .fontColor(Colors.text2)
          .margin({ bottom: Spacing.sm })

        Text('点击右上角「+ 新建」或前往「连接」页创建会话')
          .fontSize(FontSizes.base)
          .fontColor(Colors.text3)
          .textAlign(TextAlign.Center)
      }
      .width('100%')
      .layoutWeight(1)
      .justifyContent(FlexAlign.Center)
      .alignItems(HorizontalAlign.Center)
    }
    .width('100%')
    .height('100%')
  }

  // ── 连接页 ──
  @Builder
  ConnectionsPage() {
    Column() {
      Row() {
        Text('连接')
          .fontSize(FontSizes.xl)
          .fontWeight(FontWeight.Bold)
          .fontColor(Colors.text)

        Blank()

        Button('+ 添加')
          .fontSize(FontSizes.sm)
          .fontColor(Colors.primary)
          .backgroundColor(Color.Transparent)
          .border({ width: 1, color: Colors.primary, radius: Spacing.md })
          .height(32)
          .padding({ left: 12, right: 12 })
      }
      .width('100%')
      .height(48)
      .padding({ left: Spacing.lg, right: Spacing.lg })
      .alignItems(VerticalAlign.Center)

      // 空状态
      Column() {
        Text('暂无保存的连接')
          .fontSize(FontSizes.lg)
          .fontColor(Colors.text2)
          .margin({ bottom: Spacing.sm })

        Text('点击右上角「+ 添加」创建 SSH/Telnet/FTP 连接')
          .fontSize(FontSizes.base)
          .fontColor(Colors.text3)
          .textAlign(TextAlign.Center)
      }
      .width('100%')
      .layoutWeight(1)
      .justifyContent(FlexAlign.Center)
      .alignItems(HorizontalAlign.Center)
    }
    .width('100%')
    .height('100%')
  }

  // ── 文件页 ──
  @Builder
  FilesPage() {
    Column() {
      Row() {
        Text('文件')
          .fontSize(FontSizes.xl)
          .fontWeight(FontWeight.Bold)
          .fontColor(Colors.text)
      }
      .width('100%')
      .height(48)
      .padding({ left: Spacing.lg, right: Spacing.lg })
      .alignItems(VerticalAlign.Center)

      Column() {
        Text('先连接 SSH 服务器')
          .fontSize(FontSizes.lg)
          .fontColor(Colors.text2)
          .margin({ bottom: Spacing.sm })

        Text('SFTP 文件管理需要活跃的 SSH 会话')
          .fontSize(FontSizes.base)
          .fontColor(Colors.text3)
      }
      .width('100%')
      .layoutWeight(1)
      .justifyContent(FlexAlign.Center)
      .alignItems(HorizontalAlign.Center)
    }
    .width('100%')
    .height('100%')
  }

  // ── 更多页 ──
  @Builder
  MorePage() {
    Column() {
      Row() {
        Text('更多')
          .fontSize(FontSizes.xl)
          .fontWeight(FontWeight.Bold)
          .fontColor(Colors.text)
      }
      .width('100%')
      .height(48)
      .padding({ left: Spacing.lg, right: Spacing.lg })
      .alignItems(VerticalAlign.Center)

      List() {
        this.MoreItem('AI 助手', '智能运维对话', Colors.purple)
        this.MoreItem('端口转发', '本地/远程/SOCKS5', Colors.peach)
        this.MoreItem('命令片段', '常用命令快捷执行', Colors.teal)
        this.MoreItem('设置', '主题/字体/连接默认值', Colors.text2)
        this.MoreItem('关于', 'XK-Terminal v0.1.0', Colors.text3)
      }
      .width('100%')
      .layoutWeight(1)
      .divider({ strokeWidth: 1, color: Colors.border, startMargin: Spacing.lg, endMargin: Spacing.lg })
    }
    .width('100%')
    .height('100%')
  }

  @Builder
  MoreItem(title: string, subtitle: string, color: ResourceColor) {
    ListItem() {
      Row() {
        Circle()
          .width(8)
          .height(8)
          .fill(color)
          .margin({ right: Spacing.md })

        Column() {
          Text(title)
            .fontSize(FontSizes.lg)
            .fontColor(Colors.text)
          Text(subtitle)
            .fontSize(FontSizes.sm)
            .fontColor(Colors.text3)
            .margin({ top: 2 })
        }
        .alignItems(HorizontalAlign.Start)

        Blank()

        Text('›')
          .fontSize(FontSizes.xxl)
          .fontColor(Colors.text3)
      }
      .width('100%')
      .padding({ left: Spacing.lg, right: Spacing.lg, top: Spacing.md, bottom: Spacing.md })
    }
  }
}

/** TabBar 项数据 */
interface TabItem {
  icon: Resource;
  label: string;
}

/**
 * 端口转发管理页面
 *
 * 功能：
 * - 显示活跃隧道列表（类型/本地端口/远程地址/状态）
 * - 新建隧道（本地转发/远程转发/SOCKS5）
 * - 停止隧道
 */

import { Colors, FontSizes, Spacing, Radius } from '../../theme/AppTheme';

/** 隧道条目 */
export interface TunnelItem {
  id: string;
  type: 'local' | 'remote' | 'dynamic';
  localPort: number;
  remoteHost: string;
  remotePort: number;
  state: 'active' | 'starting' | 'error' | 'stopped';
}

@Component
export struct TunnelPage {
  @State tunnels: TunnelItem[] = [];
  @State showAddForm: boolean = false;

  // 新建表单
  @State newType: string = 'local';
  @State newLocalPort: string = '8080';
  @State newRemoteHost: string = 'localhost';
  @State newRemotePort: string = '80';

  onAdd: (type: string, localPort: number, remoteHost: string, remotePort: number) => void = () => {};
  onStop: (id: string) => void = () => {};

  build() {
    Column() {
      Row() {
        Text('端口转发')
          .fontSize(FontSizes.xl)
          .fontWeight(FontWeight.Bold)
          .fontColor(Colors.text)
        Blank()
        Button('+ 新建')
          .fontSize(FontSizes.sm)
          .fontColor(Colors.peach)
          .backgroundColor(Color.Transparent)
          .border({ width: 1, color: Colors.peach, radius: Spacing.md })
          .height(32)
          .padding({ left: 12, right: 12 })
          .onClick(() => { this.showAddForm = !this.showAddForm; })
      }
      .width('100%').height(48)
      .padding({ left: Spacing.lg, right: Spacing.lg })
      .alignItems(VerticalAlign.Center)

      // 新建表单
      if (this.showAddForm) {
        Column() {
          Row() {
            this.TypeChip('本地', 'local')
            this.TypeChip('远程', 'remote')
            this.TypeChip('SOCKS5', 'dynamic')
          }.margin({ bottom: Spacing.sm })

          Row() {
            TextInput({ placeholder: '本地端口', text: this.newLocalPort })
              .fontSize(FontSizes.md).fontColor(Colors.text)
              .backgroundColor(Colors.bgHover).borderRadius(Radius.md)
              .height(36).layoutWeight(1)
              .onChange((v: string) => { this.newLocalPort = v; })
            Text(' → ').fontColor(Colors.text3).margin({ left: 4, right: 4 })
            TextInput({ placeholder: '远程主机', text: this.newRemoteHost })
              .fontSize(FontSizes.md).fontColor(Colors.text)
              .backgroundColor(Colors.bgHover).borderRadius(Radius.md)
              .height(36).layoutWeight(2)
              .onChange((v: string) => { this.newRemoteHost = v; })
            Text(':').fontColor(Colors.text3).margin({ left: 4, right: 4 })
            TextInput({ placeholder: '端口', text: this.newRemotePort })
              .fontSize(FontSizes.md).fontColor(Colors.text)
              .backgroundColor(Colors.bgHover).borderRadius(Radius.md)
              .height(36).width(60)
              .onChange((v: string) => { this.newRemotePort = v; })
          }
          .margin({ bottom: Spacing.sm })

          Button('启动隧道')
            .fontSize(FontSizes.md).fontColor('#1E1E2E')
            .backgroundColor(Colors.peach).borderRadius(Radius.md)
            .width('100%').height(36)
            .onClick(() => {
              this.onAdd(this.newType, parseInt(this.newLocalPort), this.newRemoteHost, parseInt(this.newRemotePort));
              this.showAddForm = false;
            })
        }
        .width('100%')
        .padding({ left: Spacing.lg, right: Spacing.lg, bottom: Spacing.md })
        .backgroundColor(Colors.bgSurface)
      }

      // 隧道列表
      if (this.tunnels.length === 0) {
        Column() {
          Text('无活跃隧道').fontSize(FontSizes.lg).fontColor(Colors.text2)
        }.width('100%').layoutWeight(1)
          .justifyContent(FlexAlign.Center).alignItems(HorizontalAlign.Center)
      } else {
        List() {
          ForEach(this.tunnels, (t: TunnelItem) => {
            ListItem() { this.TunnelRow(t) }
          })
        }
        .width('100%').layoutWeight(1)
        .divider({ strokeWidth: 1, color: Colors.border, startMargin: Spacing.lg, endMargin: Spacing.lg })
      }
    }.width('100%').height('100%')
  }

  @Builder TypeChip(label: string, value: string) {
    Text(label)
      .fontSize(FontSizes.sm)
      .fontColor(this.newType === value ? '#1E1E2E' : Colors.text2)
      .backgroundColor(this.newType === value ? Colors.peach : Colors.bgHover)
      .borderRadius(Radius.pill).height(28)
      .padding({ left: Spacing.md, right: Spacing.md })
      .margin({ right: Spacing.xs })
      .onClick(() => { this.newType = value; })
  }

  @Builder TunnelRow(t: TunnelItem) {
    Row() {
      Column() {
        Text(t.type === 'local' ? 'L' : t.type === 'remote' ? 'R' : 'D')
          .fontSize(FontSizes.lg).fontWeight(FontWeight.Bold).fontColor('#1E1E2E')
      }.width(32).height(32).borderRadius(Radius.md)
        .backgroundColor(Colors.peach)
        .justifyContent(FlexAlign.Center).alignItems(HorizontalAlign.Center)
        .margin({ right: Spacing.md })

      Column() {
        Text(`${t.localPort} → ${t.remoteHost}:${t.remotePort}`)
          .fontSize(FontSizes.md).fontColor(Colors.text).fontFamily('monospace')
        Row() {
          Circle().width(6).height(6)
            .fill(t.state === 'active' ? Colors.success : t.state === 'error' ? Colors.danger : Colors.warning)
            .margin({ right: 4 })
          Text(t.state).fontSize(FontSizes.xs).fontColor(Colors.text3)
        }.margin({ top: 2 })
      }.layoutWeight(1).alignItems(HorizontalAlign.Start)

      Button('停止')
        .fontSize(FontSizes.sm).fontColor(Colors.danger)
        .backgroundColor(Color.Transparent).height(28)
        .onClick(() => this.onStop(t.id))
    }
    .width('100%')
    .padding({ left: Spacing.lg, right: Spacing.lg, top: Spacing.sm, bottom: Spacing.sm })
  }
}

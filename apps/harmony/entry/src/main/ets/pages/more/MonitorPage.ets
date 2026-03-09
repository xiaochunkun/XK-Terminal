/**
 * 精简版：Docker/监控/批量执行/快照对比
 *
 * 鸿蒙端精简实现，合并为单一「服务器工具」页面：
 * - 实时监控（CPU/内存/磁盘 仪表盘）
 * - Docker 容器列表
 * - 批量执行（多服务器同命令）
 * - 快照采集与对比
 */

import { Colors, FontSizes, Spacing, Radius } from '../../theme/AppTheme';

/** 系统指标 */
export interface SystemMetrics {
  cpuUsage: number;
  memTotal: number;
  memUsed: number;
  diskTotal: number;
  diskUsed: number;
  loadAvg: string;
  uptime: string;
}

/** Docker 容器 */
export interface DockerContainer {
  id: string;
  name: string;
  image: string;
  status: string;
  ports: string;
}

@Component
export struct MonitorPage {
  @State activeTab: number = 0;
  @State metrics: SystemMetrics | null = null;
  @State containers: DockerContainer[] = [];
  @State batchCommand: string = '';
  @State batchResults: Array<{ host: string; output: string }> = [];
  @State snapshotJson: string = '';

  onCollectMetrics: () => void = () => {};
  onListContainers: () => void = () => {};
  onBatchExec: (command: string) => void = () => {};
  onSnapshot: () => void = () => {};

  build() {
    Column() {
      Row() {
        Text('服务器工具')
          .fontSize(FontSizes.xl)
          .fontWeight(FontWeight.Bold)
          .fontColor(Colors.text)
      }
      .width('100%').height(48)
      .padding({ left: Spacing.lg, right: Spacing.lg })
      .alignItems(VerticalAlign.Center)

      // 子 Tab
      Row() {
        this.SubTab('监控', 0)
        this.SubTab('Docker', 1)
        this.SubTab('批量', 2)
        this.SubTab('快照', 3)
      }
      .width('100%')
      .padding({ left: Spacing.lg, right: Spacing.lg, bottom: Spacing.sm })

      // 内容
      Scroll() {
        Column() {
          if (this.activeTab === 0) { this.MonitorContent() }
          else if (this.activeTab === 1) { this.DockerContent() }
          else if (this.activeTab === 2) { this.BatchContent() }
          else { this.SnapshotContent() }
        }
        .width('100%')
        .padding({ left: Spacing.lg, right: Spacing.lg })
      }
      .layoutWeight(1)
    }
    .width('100%').height('100%')
  }

  @Builder SubTab(label: string, index: number) {
    Text(label)
      .fontSize(FontSizes.sm)
      .fontColor(this.activeTab === index ? '#1E1E2E' : Colors.text2)
      .backgroundColor(this.activeTab === index ? Colors.teal : Colors.bgHover)
      .borderRadius(Radius.pill).height(28)
      .padding({ left: Spacing.md, right: Spacing.md })
      .margin({ right: Spacing.xs })
      .onClick(() => { this.activeTab = index; })
  }

  // ── 监控 ──
  @Builder MonitorContent() {
    Column() {
      Button('刷新指标')
        .fontSize(FontSizes.sm).fontColor(Colors.teal)
        .backgroundColor(Color.Transparent)
        .border({ width: 1, color: Colors.teal, radius: Radius.md })
        .height(32).width('100%')
        .margin({ bottom: Spacing.md })
        .onClick(() => this.onCollectMetrics())

      if (this.metrics) {
        this.GaugeRow('CPU', this.metrics!.cpuUsage, Colors.primary)
        this.GaugeRow('内存', this.metrics!.memUsed / Math.max(1, this.metrics!.memTotal) * 100, Colors.purple)
        this.GaugeRow('磁盘', this.metrics!.diskUsed / Math.max(1, this.metrics!.diskTotal) * 100, Colors.warning)

        Row() {
          Text(`负载: ${this.metrics!.loadAvg}`).fontSize(FontSizes.sm).fontColor(Colors.text2)
          Blank()
          Text(`运行: ${this.metrics!.uptime}`).fontSize(FontSizes.sm).fontColor(Colors.text2)
        }.width('100%').margin({ top: Spacing.md })
      } else {
        Text('点击刷新获取服务器指标')
          .fontSize(FontSizes.md).fontColor(Colors.text3)
          .margin({ top: Spacing.xxl })
      }
    }
  }

  @Builder GaugeRow(label: string, percent: number, color: ResourceColor) {
    Column() {
      Row() {
        Text(label).fontSize(FontSizes.sm).fontColor(Colors.text2)
        Blank()
        Text(`${percent.toFixed(1)}%`).fontSize(FontSizes.sm).fontColor(Colors.text)
      }.width('100%')

      Progress({ value: Math.min(100, percent), total: 100 })
        .color(color)
        .backgroundColor(Colors.bgHover)
        .height(6)
        .borderRadius(3)
        .margin({ top: 4 })
    }.margin({ bottom: Spacing.md })
  }

  // ── Docker ──
  @Builder DockerContent() {
    Column() {
      Button('刷新容器')
        .fontSize(FontSizes.sm).fontColor(Colors.primary)
        .backgroundColor(Color.Transparent)
        .border({ width: 1, color: Colors.primary, radius: Radius.md })
        .height(32).width('100%')
        .margin({ bottom: Spacing.md })
        .onClick(() => this.onListContainers())

      ForEach(this.containers, (c: DockerContainer) => {
        Row() {
          Circle().width(8).height(8)
            .fill(c.status.includes('Up') ? Colors.success : Colors.text3)
            .margin({ right: Spacing.sm })
          Column() {
            Text(c.name).fontSize(FontSizes.md).fontColor(Colors.text).maxLines(1)
            Text(`${c.image} · ${c.status}`)
              .fontSize(FontSizes.xs).fontColor(Colors.text3).maxLines(1)
          }.layoutWeight(1).alignItems(HorizontalAlign.Start)
        }
        .width('100%')
        .padding({ top: Spacing.xs, bottom: Spacing.xs })
      })

      if (this.containers.length === 0) {
        Text('暂无容器数据').fontSize(FontSizes.md).fontColor(Colors.text3)
          .margin({ top: Spacing.xxl })
      }
    }
  }

  // ── 批量执行 ──
  @Builder BatchContent() {
    Column() {
      TextInput({ placeholder: '输入命令（对所有活跃会话执行）', text: this.batchCommand })
        .fontSize(FontSizes.md).fontColor(Colors.text)
        .backgroundColor(Colors.bgHover).borderRadius(Radius.md)
        .height(36).fontFamily('monospace')
        .onChange((v: string) => { this.batchCommand = v; })

      Button('执行')
        .fontSize(FontSizes.md).fontColor('#1E1E2E')
        .backgroundColor(Colors.warning).borderRadius(Radius.md)
        .width('100%').height(36)
        .margin({ top: Spacing.sm, bottom: Spacing.md })
        .onClick(() => this.onBatchExec(this.batchCommand))

      ForEach(this.batchResults, (r: BatchResultItem) => {
        Column() {
          Text(r.host).fontSize(FontSizes.sm).fontColor(Colors.primary)
          Text(r.output)
            .fontSize(FontSizes.xs).fontColor(Colors.success)
            .fontFamily('monospace')
            .backgroundColor(Colors.bgDeep).borderRadius(Radius.sm)
            .padding(Spacing.sm).width('100%')
            .maxLines(10)
        }.margin({ bottom: Spacing.sm })
      })
    }
  }

  // ── 快照 ──
  @Builder SnapshotContent() {
    Column() {
      Button('采集快照')
        .fontSize(FontSizes.sm).fontColor(Colors.success)
        .backgroundColor(Color.Transparent)
        .border({ width: 1, color: Colors.success, radius: Radius.md })
        .height(32).width('100%')
        .margin({ bottom: Spacing.md })
        .onClick(() => this.onSnapshot())

      if (this.snapshotJson) {
        Text(this.snapshotJson)
          .fontSize(FontSizes.xs).fontColor(Colors.text2)
          .fontFamily('monospace')
          .backgroundColor(Colors.bgDeep).borderRadius(Radius.md)
          .padding(Spacing.md).width('100%')
      } else {
        Text('点击采集获取服务器快照（10 项系统信息）')
          .fontSize(FontSizes.md).fontColor(Colors.text3)
          .margin({ top: Spacing.xxl })
      }
    }
  }
}

interface BatchResultItem {
  host: string;
  output: string;
}

import { hilog } from '@kit.PerformanceAnalysisKit';

// NAPI 模块加载（需要 libxk_napi.so 在 libs/arm64-v8a/ 中）
// import xkNapi from 'libxk_napi.so';

const TAG = 'Index';
const DOMAIN = 0x0000;

@Entry
@Component
struct Index {
  @State coreVersion: string = '加载中...';
  @State statusMessage: string = '';

  aboutToAppear(): void {
    hilog.info(DOMAIN, TAG, 'Index page appearing');
    this.loadCoreVersion();
  }

  private loadCoreVersion(): void {
    try {
      // TODO: 取消上方 import 注释后启用
      // const version = xkNapi.xkCoreVersion();
      // this.coreVersion = version;
      // this.statusMessage = 'NAPI 加载成功';

      // 临时占位（无 .so 时使用）
      this.coreVersion = '0.1.0 (模拟)';
      this.statusMessage = '等待 .so 集成';

      hilog.info(DOMAIN, TAG, 'Core version: %{public}s', this.coreVersion);
    } catch (err) {
      this.coreVersion = '加载失败';
      this.statusMessage = `错误: ${JSON.stringify(err)}`;
      hilog.error(DOMAIN, TAG, 'Failed to load NAPI: %{public}s', JSON.stringify(err));
    }
  }

  build() {
    Column() {
      // 顶部标题栏
      Row() {
        Text('XK-Terminal')
          .fontSize(24)
          .fontWeight(FontWeight.Bold)
          .fontColor('#CDD6F4')
      }
      .width('100%')
      .height(56)
      .padding({ left: 16, right: 16 })
      .justifyContent(FlexAlign.Start)
      .alignItems(VerticalAlign.Center)
      .backgroundColor('#181825')

      // 主内容区
      Column() {
        // 版本信息卡片
        Column() {
          Text('Rust 核心版本')
            .fontSize(14)
            .fontColor('#A6ADC8')
            .margin({ bottom: 8 })

          Text(this.coreVersion)
            .fontSize(32)
            .fontWeight(FontWeight.Bold)
            .fontColor('#89B4FA')
            .margin({ bottom: 12 })

          Text(this.statusMessage)
            .fontSize(12)
            .fontColor(this.statusMessage.startsWith('错误')
              ? '#F38BA8'
              : '#A6E3A1')
        }
        .width('90%')
        .padding(24)
        .margin({ top: 32 })
        .borderRadius(16)
        .backgroundColor('#313244')
        .alignItems(HorizontalAlign.Center)

        // 功能模块预览
        Column() {
          Text('功能模块')
            .fontSize(16)
            .fontWeight(FontWeight.Medium)
            .fontColor('#CDD6F4')
            .margin({ bottom: 16 })

          this.FeatureItem('SSH 终端', '密码/密钥/跳板机', '#89B4FA')
          this.FeatureItem('SFTP 文件管理', '浏览/上传/下载', '#A6E3A1')
          this.FeatureItem('AI 运维助手', 'OpenAI 兼容 API', '#CBA6F7')
          this.FeatureItem('端口转发', '本地/远程/SOCKS5', '#FAB387')
          this.FeatureItem('Telnet', 'TCP 终端连接', '#F9E2AF')
        }
        .width('90%')
        .padding(24)
        .margin({ top: 16 })
        .borderRadius(16)
        .backgroundColor('#313244')
        .alignItems(HorizontalAlign.Start)
      }
      .width('100%')
      .layoutWeight(1)
      .alignItems(HorizontalAlign.Center)

      // 底部信息
      Text('鸿蒙 NEXT · NAPI-RS · Rust 核心')
        .fontSize(12)
        .fontColor('#585B70')
        .margin({ bottom: 16 })
    }
    .width('100%')
    .height('100%')
    .backgroundColor('#1E1E2E')
  }

  @Builder
  FeatureItem(name: string, desc: string, color: string) {
    Row() {
      Circle()
        .width(8)
        .height(8)
        .fill(color)
        .margin({ right: 12 })

      Column() {
        Text(name)
          .fontSize(14)
          .fontColor('#CDD6F4')
        Text(desc)
          .fontSize(11)
          .fontColor('#6C7086')
          .margin({ top: 2 })
      }
      .alignItems(HorizontalAlign.Start)
    }
    .width('100%')
    .padding({ top: 8, bottom: 8 })
    .alignItems(VerticalAlign.Center)
  }
}

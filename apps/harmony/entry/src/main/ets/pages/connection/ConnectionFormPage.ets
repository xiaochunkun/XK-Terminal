/**
 * 连接表单页
 *
 * 新建/编辑连接配置：
 * - 协议选择（SSH/Telnet/FTP）
 * - 主机/端口/用户名/密码
 * - 分组/标签颜色
 * - 表单验证
 */

import { Colors, FontSizes, Spacing, Radius, TAG_COLORS } from '../../theme/AppTheme';
import { ConnectionItem } from './ConnectionListPage';

@Component
export struct ConnectionFormPage {
  @State name: string = '';
  @State protocol: string = 'Ssh';
  @State host: string = '';
  @State port: string = '22';
  @State username: string = 'root';
  @State password: string = '';
  @State groupId: string = '';
  @State tagColor: number = 0;
  @State useTls: boolean = false;
  @State errors: Map<string, string> = new Map();

  /** 编辑模式：传入已有连接 */
  editingConnection: ConnectionItem | null = null;

  onSave: (conn: ConnectionItem, password: string) => void = () => {};
  onCancel: () => void = () => {};

  aboutToAppear(): void {
    if (this.editingConnection) {
      const c = this.editingConnection;
      this.name = c.name;
      this.protocol = c.protocol;
      this.host = c.host;
      this.port = c.port.toString();
      this.username = c.username;
      this.groupId = c.groupId;
      this.tagColor = c.tagColor;
    }
  }

  build() {
    Column() {
      // 标题栏
      Row() {
        Button('取消')
          .fontSize(FontSizes.md)
          .fontColor(Colors.text2)
          .backgroundColor(Color.Transparent)
          .onClick(() => this.onCancel())

        Blank()

        Text(this.editingConnection ? '编辑连接' : '新建连接')
          .fontSize(FontSizes.xl)
          .fontWeight(FontWeight.Bold)
          .fontColor(Colors.text)

        Blank()

        Button('保存')
          .fontSize(FontSizes.md)
          .fontColor(Colors.primary)
          .backgroundColor(Color.Transparent)
          .onClick(() => this.handleSave())
      }
      .width('100%')
      .height(48)
      .padding({ left: Spacing.lg, right: Spacing.lg })
      .alignItems(VerticalAlign.Center)

      // 表单内容
      Scroll() {
        Column() {
          // 协议选择
          this.SectionTitle('协议')
          Row() {
            this.ProtocolChip('SSH', 'Ssh')
            this.ProtocolChip('Telnet', 'Telnet')
            this.ProtocolChip('FTP', 'Ftp')
          }
          .width('100%')
          .padding({ left: Spacing.lg, right: Spacing.lg })

          // 连接名称
          this.SectionTitle('名称')
          this.FormInput('连接名称', this.name, (v: string) => { this.name = v; }, 'name')

          // 主机
          this.SectionTitle('主机')
          this.FormInput('IP 地址或域名', this.host, (v: string) => { this.host = v; }, 'host')

          // 端口
          this.SectionTitle('端口')
          this.FormInput(this.defaultPort(), this.port, (v: string) => { this.port = v; }, 'port')

          // 用户名
          this.SectionTitle('用户名')
          this.FormInput('用户名', this.username, (v: string) => { this.username = v; }, 'username')

          // 密码
          this.SectionTitle('密码')
          this.FormInput('密码（不会明文存储）', this.password, (v: string) => { this.password = v; }, 'password', true)

          // FTP TLS 开关
          if (this.protocol === 'Ftp') {
            this.SectionTitle('安全')
            Row() {
              Text('启用 TLS 加密')
                .fontSize(FontSizes.md)
                .fontColor(Colors.text)
                .layoutWeight(1)

              Toggle({ type: ToggleType.Switch, isOn: this.useTls })
                .selectedColor(Colors.primary)
                .onChange((isOn: boolean) => {
                  this.useTls = isOn;
                })
            }
            .width('100%')
            .padding({ left: Spacing.lg, right: Spacing.lg })
          }

          // 分组
          this.SectionTitle('分组（可选）')
          this.FormInput('分组名称', this.groupId, (v: string) => { this.groupId = v; }, '')

          // 标签颜色
          this.SectionTitle('标签颜色')
          Row() {
            ForEach(TAG_COLORS, (color: string, index: number) => {
              Circle()
                .width(28)
                .height(28)
                .fill(color)
                .border({
                  width: this.tagColor === (index as number) ? 3 : 0,
                  color: Colors.text
                })
                .margin({ right: Spacing.sm })
                .onClick(() => {
                  this.tagColor = index as number;
                })
            })
          }
          .width('100%')
          .padding({ left: Spacing.lg, right: Spacing.lg, bottom: Spacing.xxl })
        }
      }
      .scrollable(ScrollDirection.Vertical)
      .layoutWeight(1)
    }
    .width('100%')
    .height('100%')
    .backgroundColor(Colors.bg)
  }

  @Builder
  SectionTitle(title: string) {
    Text(title)
      .fontSize(FontSizes.sm)
      .fontColor(Colors.text3)
      .fontWeight(FontWeight.Medium)
      .padding({ left: Spacing.lg, right: Spacing.lg, top: Spacing.lg, bottom: Spacing.xs })
  }

  @Builder
  FormInput(placeholder: string, value: string, onChange: (v: string) => void, errorKey: string, isPassword: boolean = false) {
    Column() {
      TextInput({ placeholder: placeholder, text: value })
        .fontSize(FontSizes.md)
        .fontColor(Colors.text)
        .placeholderColor(Colors.text3)
        .backgroundColor(Colors.bgHover)
        .borderRadius(Radius.md)
        .height(40)
        .padding({ left: Spacing.md, right: Spacing.md })
        .type(isPassword ? InputType.Password : InputType.Normal)
        .onChange(onChange)

      if (errorKey && this.errors.has(errorKey)) {
        Text(this.errors.get(errorKey))
          .fontSize(FontSizes.xs)
          .fontColor(Colors.danger)
          .margin({ top: 2 })
      }
    }
    .width('100%')
    .padding({ left: Spacing.lg, right: Spacing.lg })
  }

  @Builder
  ProtocolChip(label: string, value: string) {
    Text(label)
      .fontSize(FontSizes.md)
      .fontColor(this.protocol === value ? '#1E1E2E' : Colors.text2)
      .backgroundColor(this.protocol === value ? Colors.primary : Colors.bgHover)
      .borderRadius(Radius.pill)
      .height(32)
      .padding({ left: Spacing.lg, right: Spacing.lg })
      .margin({ right: Spacing.sm })
      .onClick(() => {
        this.protocol = value;
        this.port = this.defaultPort();
      })
  }

  private defaultPort(): string {
    switch (this.protocol) {
      case 'Ssh': return '22';
      case 'Telnet': return '23';
      case 'Ftp': return '21';
      default: return '22';
    }
  }

  private handleSave(): void {
    this.errors = new Map();

    // 验证
    if (!this.name.trim()) this.errors.set('name', '请输入连接名称');
    if (!this.host.trim()) this.errors.set('host', '请输入主机地址');
    const portNum = parseInt(this.port);
    if (isNaN(portNum) || portNum < 1 || portNum > 65535) {
      this.errors.set('port', '端口范围 1-65535');
    }
    if (!this.username.trim()) this.errors.set('username', '请输入用户名');

    if (this.errors.size > 0) return;

    const conn: ConnectionItem = {
      id: this.editingConnection?.id || this.generateId(),
      name: this.name.trim(),
      protocol: this.protocol,
      host: this.host.trim(),
      port: portNum,
      username: this.username.trim(),
      groupId: this.groupId.trim(),
      tagColor: this.tagColor,
    };

    this.onSave(conn, this.password);
  }

  private generateId(): string {
    return Date.now().toString(36) + Math.random().toString(36).substring(2, 8);
  }
}

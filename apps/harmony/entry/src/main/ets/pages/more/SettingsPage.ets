/**
 * 设置 + 命令片段 + 关于页面
 *
 * 合并任务 22 的三个子功能为一个设置入口页：
 * - AI 配置（endpoint/model/apiKey）
 * - 终端外观（字体大小）
 * - 命令片段（常用命令快捷列表）
 * - 关于信息
 */

import { Colors, FontSizes, Spacing, Radius } from '../../theme/AppTheme';

/** 命令片段 */
export interface CommandSnippet {
  id: string;
  name: string;
  command: string;
  category: string;
}

/** 预置命令片段（精选 20 条）*/
const BUILTIN_SNIPPETS: CommandSnippet[] = [
  { id: 's1', name: '磁盘使用', command: 'df -h', category: '系统' },
  { id: 's2', name: '内存使用', command: 'free -h', category: '系统' },
  { id: 's3', name: '系统负载', command: 'uptime', category: '系统' },
  { id: 's4', name: '进程列表', command: 'ps aux --sort=-%mem | head -20', category: '系统' },
  { id: 's5', name: '网络连接', command: 'ss -tlnp', category: '网络' },
  { id: 's6', name: '端口占用', command: 'netstat -tlnp', category: '网络' },
  { id: 's7', name: '系统日志', command: 'journalctl -n 50 --no-pager', category: '日志' },
  { id: 's8', name: 'Docker 容器', command: 'docker ps -a', category: 'Docker' },
  { id: 's9', name: 'Docker 镜像', command: 'docker images', category: 'Docker' },
  { id: 's10', name: '文件查找', command: 'find / -name "*.conf" -type f 2>/dev/null | head -20', category: '文件' },
  { id: 's11', name: '大文件', command: 'du -sh /* 2>/dev/null | sort -rh | head -10', category: '文件' },
  { id: 's12', name: 'CPU 信息', command: 'lscpu | head -20', category: '硬件' },
  { id: 's13', name: '系统版本', command: 'cat /etc/os-release', category: '系统' },
  { id: 's14', name: '防火墙状态', command: 'ufw status 2>/dev/null || iptables -L -n 2>/dev/null | head -20', category: '安全' },
  { id: 's15', name: '用户列表', command: 'cat /etc/passwd | grep -v nologin', category: '安全' },
  { id: 's16', name: '定时任务', command: 'crontab -l 2>/dev/null', category: '系统' },
  { id: 's17', name: 'Nginx 状态', command: 'nginx -t && systemctl status nginx', category: '服务' },
  { id: 's18', name: 'MySQL 状态', command: 'systemctl status mysql 2>/dev/null || systemctl status mariadb 2>/dev/null', category: '服务' },
  { id: 's19', name: 'SSH 配置', command: 'cat /etc/ssh/sshd_config | grep -v "^#" | grep -v "^$"', category: '安全' },
  { id: 's20', name: '最近登录', command: 'last -10', category: '安全' },
];

@Component
export struct SettingsPage {
  @State activeSection: string = '';
  @State aiEndpoint: string = 'https://api.openai.com/v1';
  @State aiModel: string = 'gpt-4o';
  @State aiApiKey: string = '';
  @State fontSize: number = 14;
  @State snippetFilter: string = '';

  onSnippetExecute: (command: string) => void = () => {};
  onSaveAiConfig: (endpoint: string, model: string, apiKey: string) => void = () => {};

  build() {
    Column() {
      Row() {
        Text('更多')
          .fontSize(FontSizes.xl)
          .fontWeight(FontWeight.Bold)
          .fontColor(Colors.text)
      }
      .width('100%').height(48)
      .padding({ left: Spacing.lg, right: Spacing.lg })
      .alignItems(VerticalAlign.Center)

      List() {
        // AI 配置
        ListItem() { this.SectionHeader('AI 助手配置', 'ai') }
        if (this.activeSection === 'ai') {
          ListItem() { this.AiConfigForm() }
        }

        // 终端外观
        ListItem() { this.SectionHeader('终端外观', 'terminal') }
        if (this.activeSection === 'terminal') {
          ListItem() { this.TerminalSettings() }
        }

        // 命令片段
        ListItem() { this.SectionHeader(`命令片段 (${BUILTIN_SNIPPETS.length})`, 'snippets') }
        if (this.activeSection === 'snippets') {
          ListItem() { this.SnippetList() }
        }

        // 关于
        ListItem() { this.SectionHeader('关于', 'about') }
        if (this.activeSection === 'about') {
          ListItem() { this.AboutInfo() }
        }
      }
      .width('100%').layoutWeight(1)
      .divider({ strokeWidth: 1, color: Colors.border })
    }
    .width('100%').height('100%')
  }

  @Builder
  SectionHeader(title: string, key: string) {
    Row() {
      Text(title)
        .fontSize(FontSizes.lg)
        .fontColor(Colors.text)
      Blank()
      Text(this.activeSection === key ? '▼' : '›')
        .fontSize(FontSizes.md)
        .fontColor(Colors.text3)
    }
    .width('100%')
    .padding({ left: Spacing.lg, right: Spacing.lg, top: Spacing.md, bottom: Spacing.md })
    .onClick(() => {
      this.activeSection = this.activeSection === key ? '' : key;
    })
  }

  @Builder
  AiConfigForm() {
    Column() {
      Text('API 端点').fontSize(FontSizes.sm).fontColor(Colors.text3)
      TextInput({ text: this.aiEndpoint })
        .fontSize(FontSizes.md).fontColor(Colors.text)
        .backgroundColor(Colors.bgHover).borderRadius(Radius.md)
        .height(36).margin({ top: 4, bottom: Spacing.sm })
        .onChange((v: string) => { this.aiEndpoint = v; })

      Text('模型').fontSize(FontSizes.sm).fontColor(Colors.text3)
      TextInput({ text: this.aiModel })
        .fontSize(FontSizes.md).fontColor(Colors.text)
        .backgroundColor(Colors.bgHover).borderRadius(Radius.md)
        .height(36).margin({ top: 4, bottom: Spacing.sm })
        .onChange((v: string) => { this.aiModel = v; })

      Text('API Key').fontSize(FontSizes.sm).fontColor(Colors.text3)
      TextInput({ text: this.aiApiKey })
        .fontSize(FontSizes.md).fontColor(Colors.text)
        .backgroundColor(Colors.bgHover).borderRadius(Radius.md)
        .height(36).type(InputType.Password)
        .margin({ top: 4, bottom: Spacing.sm })
        .onChange((v: string) => { this.aiApiKey = v; })

      Button('保存')
        .fontSize(FontSizes.md).fontColor('#1E1E2E')
        .backgroundColor(Colors.primary).borderRadius(Radius.md)
        .width('100%').height(36)
        .onClick(() => this.onSaveAiConfig(this.aiEndpoint, this.aiModel, this.aiApiKey))
    }
    .width('100%')
    .padding({ left: Spacing.lg, right: Spacing.lg, bottom: Spacing.md })
  }

  @Builder
  TerminalSettings() {
    Column() {
      Row() {
        Text('字体大小').fontSize(FontSizes.md).fontColor(Colors.text)
        Blank()
        Text(`${this.fontSize}px`).fontSize(FontSizes.md).fontColor(Colors.primary)
      }.width('100%').margin({ bottom: Spacing.sm })

      Slider({ value: this.fontSize, min: 10, max: 24, step: 1 })
        .blockColor(Colors.primary)
        .trackColor(Colors.bgHover)
        .selectedColor(Colors.primary)
        .onChange((value: number) => { this.fontSize = Math.round(value); })
    }
    .width('100%')
    .padding({ left: Spacing.lg, right: Spacing.lg, bottom: Spacing.md })
  }

  @Builder
  SnippetList() {
    Column() {
      TextInput({ placeholder: '搜索命令...', text: this.snippetFilter })
        .fontSize(FontSizes.sm).fontColor(Colors.text)
        .placeholderColor(Colors.text3)
        .backgroundColor(Colors.bgHover).borderRadius(Radius.md)
        .height(32).margin({ bottom: Spacing.sm })
        .onChange((v: string) => { this.snippetFilter = v; })

      ForEach(this.filteredSnippets, (s: CommandSnippet) => {
        Row() {
          Column() {
            Text(s.name).fontSize(FontSizes.md).fontColor(Colors.text)
            Text(s.command)
              .fontSize(FontSizes.xs).fontColor(Colors.teal)
              .fontFamily('monospace').maxLines(1)
              .textOverflow({ overflow: TextOverflow.Ellipsis })
              .margin({ top: 2 })
          }.layoutWeight(1).alignItems(HorizontalAlign.Start)

          Text(s.category)
            .fontSize(FontSizes.xs).fontColor(Colors.text3)
            .padding({ left: 6, right: 6, top: 2, bottom: 2 })
            .backgroundColor(Colors.bgHover).borderRadius(Radius.sm)
            .margin({ left: Spacing.sm })

          Button('▶')
            .fontSize(FontSizes.sm).fontColor(Colors.success)
            .backgroundColor(Color.Transparent).width(32).height(32)
            .margin({ left: Spacing.xs })
            .onClick(() => this.onSnippetExecute(s.command))
        }
        .width('100%')
        .padding({ top: Spacing.xs, bottom: Spacing.xs })
      })
    }
    .width('100%')
    .padding({ left: Spacing.lg, right: Spacing.lg, bottom: Spacing.md })
  }

  get filteredSnippets(): CommandSnippet[] {
    if (!this.snippetFilter) return BUILTIN_SNIPPETS;
    const q = this.snippetFilter.toLowerCase();
    return BUILTIN_SNIPPETS.filter(s =>
      s.name.toLowerCase().includes(q) ||
      s.command.toLowerCase().includes(q) ||
      s.category.toLowerCase().includes(q)
    );
  }

  @Builder
  AboutInfo() {
    Column() {
      Text('XK-Terminal')
        .fontSize(FontSizes.xxl).fontWeight(FontWeight.Bold).fontColor(Colors.primary)
        .margin({ bottom: Spacing.sm })
      Text('v0.1.0').fontSize(FontSizes.md).fontColor(Colors.text2)
        .margin({ bottom: Spacing.lg })

      this.InfoRow('平台', '鸿蒙 NEXT (HarmonyOS)')
      this.InfoRow('核心', 'Rust + NAPI-RS')
      this.InfoRow('UI', 'ArkTS + ArkUI')
      this.InfoRow('协议', 'SSH / Telnet / FTP / SFTP')
      this.InfoRow('AI', 'OpenAI 兼容 API + Tool Use')
    }
    .width('100%')
    .padding({ left: Spacing.lg, right: Spacing.lg, bottom: Spacing.xl })
    .alignItems(HorizontalAlign.Center)
  }

  @Builder
  InfoRow(label: string, value: string) {
    Row() {
      Text(label).fontSize(FontSizes.sm).fontColor(Colors.text3).width(60)
      Text(value).fontSize(FontSizes.sm).fontColor(Colors.text)
    }
    .width('100%')
    .padding({ top: Spacing.xs, bottom: Spacing.xs })
  }
}

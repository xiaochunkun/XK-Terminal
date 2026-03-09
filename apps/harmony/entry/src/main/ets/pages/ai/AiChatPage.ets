/**
 * AI 运维助手对话页面
 *
 * 功能：
 * - 聊天气泡列表（用户/助手/工具结果）
 * - 简易 Markdown 渲染（代码块、粗体、列表）
 * - Tool Use 循环：AI 返回 tool_calls → exec SSH → 返回结果 → 继续
 * - 会话选择（绑定 SSH 会话执行命令）
 */

import { Colors, FontSizes, Spacing, Radius } from '../../theme/AppTheme';

/** 聊天消息 */
export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'tool' | 'system';
  content: string;
  timestamp: number;
  toolCallId?: string;
  loading?: boolean;
}

@Component
export struct AiChatPage {
  @State messages: ChatMessage[] = [];
  @State inputText: string = '';
  @State isLoading: boolean = false;
  @State boundSessionId: string = '';
  @State boundSessionName: string = '';

  onSend: (text: string) => void = () => {};
  onSelectSession: () => void = () => {};

  private listScroller: Scroller = new Scroller();

  build() {
    Column() {
      // 标题栏
      Row() {
        Text('AI 助手')
          .fontSize(FontSizes.xl)
          .fontWeight(FontWeight.Bold)
          .fontColor(Colors.text)

        Blank()

        // 绑定会话
        Button(this.boundSessionName || '选择会话')
          .fontSize(FontSizes.sm)
          .fontColor(Colors.purple)
          .backgroundColor(Color.Transparent)
          .border({ width: 1, color: Colors.purple, radius: Spacing.md })
          .height(28)
          .padding({ left: Spacing.sm, right: Spacing.sm })
          .onClick(() => this.onSelectSession())
      }
      .width('100%')
      .height(48)
      .padding({ left: Spacing.lg, right: Spacing.lg })
      .alignItems(VerticalAlign.Center)

      // 消息列表
      List({ scroller: this.listScroller }) {
        ForEach(this.messages, (msg: ChatMessage) => {
          ListItem() {
            this.MessageBubble(msg)
          }
        })
      }
      .width('100%')
      .layoutWeight(1)
      .padding({ left: Spacing.lg, right: Spacing.lg })

      // 输入区
      Row() {
        TextInput({ placeholder: '输入问题...', text: this.inputText })
          .fontSize(FontSizes.md)
          .fontColor(Colors.text)
          .placeholderColor(Colors.text3)
          .backgroundColor(Colors.bgHover)
          .borderRadius(Radius.xl)
          .height(40)
          .layoutWeight(1)
          .padding({ left: Spacing.md, right: Spacing.md })
          .onChange((v: string) => { this.inputText = v; })
          .onSubmit(() => this.handleSend())

        Button('发送')
          .fontSize(FontSizes.md)
          .fontColor(this.inputText.trim() ? '#1E1E2E' : Colors.text3)
          .backgroundColor(this.inputText.trim() ? Colors.primary : Colors.bgHover)
          .borderRadius(Radius.xl)
          .height(40)
          .width(64)
          .margin({ left: Spacing.sm })
          .enabled(!this.isLoading && this.inputText.trim().length > 0)
          .onClick(() => this.handleSend())
      }
      .width('100%')
      .padding({ left: Spacing.lg, right: Spacing.lg, top: Spacing.sm, bottom: Spacing.lg })
      .backgroundColor(Colors.bgSurface)
    }
    .width('100%')
    .height('100%')
  }

  @Builder
  MessageBubble(msg: ChatMessage) {
    Column() {
      if (msg.role === 'user') {
        // 用户消息 — 右对齐蓝色气泡
        Row() {
          Blank()
          Column() {
            Text(msg.content)
              .fontSize(FontSizes.md)
              .fontColor('#1E1E2E')
              .padding(Spacing.md)
          }
          .backgroundColor(Colors.primary)
          .borderRadius({ topLeft: Radius.xl, topRight: Radius.sm, bottomLeft: Radius.xl, bottomRight: Radius.xl })
          .constraintSize({ maxWidth: '80%' })
        }
        .width('100%')
      } else if (msg.role === 'assistant') {
        // 助手消息 — 左对齐深色气泡
        Row() {
          Column() {
            if (msg.loading) {
              Row() {
                LoadingProgress().width(16).height(16).color(Colors.purple)
                Text(' 思考中...')
                  .fontSize(FontSizes.sm)
                  .fontColor(Colors.text3)
              }
              .padding(Spacing.md)
            } else {
              this.MarkdownContent(msg.content)
            }
          }
          .backgroundColor(Colors.bgHover)
          .borderRadius({ topLeft: Radius.sm, topRight: Radius.xl, bottomLeft: Radius.xl, bottomRight: Radius.xl })
          .constraintSize({ maxWidth: '85%' })

          Blank()
        }
        .width('100%')
      } else if (msg.role === 'tool') {
        // 工具结果 — 代码块风格
        Column() {
          Row() {
            Text('⚙️ 命令执行结果')
              .fontSize(FontSizes.xs)
              .fontColor(Colors.teal)
          }
          .margin({ bottom: Spacing.xs })

          Text(msg.content)
            .fontSize(FontSizes.sm)
            .fontColor(Colors.success)
            .fontFamily('monospace')
            .padding(Spacing.sm)
            .backgroundColor(Colors.bgDeep)
            .borderRadius(Radius.md)
            .width('100%')
            .maxLines(20)
            .textOverflow({ overflow: TextOverflow.Ellipsis })
        }
        .width('100%')
        .padding({ top: Spacing.xs, bottom: Spacing.xs })
      }
    }
    .width('100%')
    .padding({ top: Spacing.xs, bottom: Spacing.xs })
  }

  @Builder
  MarkdownContent(text: string) {
    // 简易 Markdown：识别代码块和普通文本
    Column() {
      ForEach(this.parseBlocks(text), (block: TextBlock) => {
        if (block.isCode) {
          Text(block.content)
            .fontSize(FontSizes.sm)
            .fontColor(Colors.success)
            .fontFamily('monospace')
            .padding(Spacing.sm)
            .backgroundColor(Colors.bgDeep)
            .borderRadius(Radius.sm)
            .width('100%')
            .margin({ top: Spacing.xs, bottom: Spacing.xs })
        } else {
          Text(block.content)
            .fontSize(FontSizes.md)
            .fontColor(Colors.text)
            .padding({ left: Spacing.md, right: Spacing.md, top: Spacing.xs, bottom: Spacing.xs })
        }
      })
    }
    .padding({ top: Spacing.sm, bottom: Spacing.sm })
  }

  /** 解析 Markdown 文本块（代码块 vs 普通文本）*/
  private parseBlocks(text: string): TextBlock[] {
    const blocks: TextBlock[] = [];
    const parts = text.split('```');
    for (let i = 0; i < parts.length; i++) {
      const content = parts[i].trim();
      if (!content) continue;
      if (i % 2 === 1) {
        // 代码块：去掉首行语言标识
        const lines = content.split('\n');
        const code = lines.length > 1 ? lines.slice(1).join('\n') : content;
        blocks.push({ content: code, isCode: true });
      } else {
        blocks.push({ content, isCode: false });
      }
    }
    return blocks;
  }

  private handleSend(): void {
    const text = this.inputText.trim();
    if (!text || this.isLoading) return;

    this.inputText = '';
    this.onSend(text);

    // 滚动到底部
    setTimeout(() => {
      this.listScroller.scrollToIndex(this.messages.length - 1);
    }, 100);
  }
}

interface TextBlock {
  content: string;
  isCode: boolean;
}

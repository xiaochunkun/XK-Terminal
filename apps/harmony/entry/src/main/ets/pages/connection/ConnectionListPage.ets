/**
 * 连接列表页
 *
 * 功能：
 * - 分组显示已保存的连接（按 groupId 分组）
 * - 顶部搜索框过滤
 * - 侧滑菜单（编辑/删除）
 * - 点击连接 → 输入密码 → 建立会话
 * - 协议颜色标识
 */

import { Colors, FontSizes, Spacing, Radius, protocolColor, TAG_COLORS } from '../../theme/AppTheme';

/** 连接数据模型（与 NapiSavedConnection 对应）*/
export interface ConnectionItem {
  id: string;
  name: string;
  protocol: string;
  host: string;
  port: number;
  username: string;
  groupId: string;
  tagColor: number;
}

/** 分组数据 */
interface ConnectionGroup {
  name: string;
  items: ConnectionItem[];
}

@Component
export struct ConnectionListPage {
  @Prop connections: ConnectionItem[] = [];
  @State searchText: string = '';
  @State expandedGroups: string[] = ['default'];

  onConnect: (conn: ConnectionItem) => void = () => {};
  onEdit: (conn: ConnectionItem) => void = () => {};
  onDelete: (connId: string) => void = () => {};
  onAdd: () => void = () => {};

  build() {
    Column() {
      // 标题栏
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
          .onClick(() => this.onAdd())
      }
      .width('100%')
      .height(48)
      .padding({ left: Spacing.lg, right: Spacing.lg })
      .alignItems(VerticalAlign.Center)

      // 搜索框
      Row() {
        TextInput({ placeholder: '搜索连接...', text: this.searchText })
          .fontSize(FontSizes.md)
          .fontColor(Colors.text)
          .placeholderColor(Colors.text3)
          .backgroundColor(Colors.bgHover)
          .borderRadius(Radius.lg)
          .height(36)
          .padding({ left: Spacing.md, right: Spacing.md })
          .onChange((value: string) => {
            this.searchText = value;
          })
      }
      .width('100%')
      .padding({ left: Spacing.lg, right: Spacing.lg, bottom: Spacing.sm })

      // 连接列表
      if (this.filteredConnections.length === 0) {
        this.EmptyState()
      } else {
        List() {
          ForEach(this.groupedConnections, (group: ConnectionGroup) => {
            ListItemGroup({ header: this.GroupHeader(group.name, group.items.length) }) {
              ForEach(group.items, (conn: ConnectionItem) => {
                ListItem() {
                  this.ConnectionRow(conn)
                }
                .swipeAction({ end: this.SwipeActions(conn) })
              })
            }
          })
        }
        .width('100%')
        .layoutWeight(1)
        .divider({
          strokeWidth: 1,
          color: Colors.border,
          startMargin: Spacing.lg + 36,
          endMargin: Spacing.lg
        })
      }
    }
    .width('100%')
    .height('100%')
  }

  /** 过滤后的连接 */
  get filteredConnections(): ConnectionItem[] {
    if (!this.searchText) return this.connections;
    const q = this.searchText.toLowerCase();
    return this.connections.filter(c =>
      c.name.toLowerCase().includes(q) ||
      c.host.toLowerCase().includes(q) ||
      c.username.toLowerCase().includes(q)
    );
  }

  /** 按分组整理 */
  get groupedConnections(): ConnectionGroup[] {
    const groups = new Map<string, ConnectionItem[]>();
    for (const conn of this.filteredConnections) {
      const key = conn.groupId || 'default';
      if (!groups.has(key)) {
        groups.set(key, []);
      }
      groups.get(key)!.push(conn);
    }
    const result: ConnectionGroup[] = [];
    groups.forEach((items, name) => {
      result.push({ name: name === 'default' ? '默认分组' : name, items });
    });
    return result;
  }

  @Builder
  GroupHeader(name: string, count: number) {
    Row() {
      Text(name)
        .fontSize(FontSizes.sm)
        .fontColor(Colors.text3)
        .fontWeight(FontWeight.Medium)

      Text(` (${count})`)
        .fontSize(FontSizes.sm)
        .fontColor(Colors.text3)
    }
    .width('100%')
    .height(32)
    .padding({ left: Spacing.lg, right: Spacing.lg })
    .backgroundColor(Colors.bgDeep)
    .alignItems(VerticalAlign.Center)
  }

  @Builder
  ConnectionRow(conn: ConnectionItem) {
    Row() {
      // 协议图标
      Column() {
        Text(conn.protocol.charAt(0).toUpperCase())
          .fontSize(FontSizes.lg)
          .fontWeight(FontWeight.Bold)
          .fontColor('#1E1E2E')
      }
      .width(36)
      .height(36)
      .borderRadius(Radius.lg)
      .backgroundColor(protocolColor(conn.protocol))
      .justifyContent(FlexAlign.Center)
      .alignItems(HorizontalAlign.Center)
      .margin({ right: Spacing.md })

      // 连接信息
      Column() {
        Row() {
          Text(conn.name)
            .fontSize(FontSizes.lg)
            .fontColor(Colors.text)
            .fontWeight(FontWeight.Medium)

          if (conn.tagColor >= 0 && conn.tagColor < TAG_COLORS.length) {
            Circle()
              .width(8)
              .height(8)
              .fill(TAG_COLORS[conn.tagColor])
              .margin({ left: Spacing.xs })
          }
        }

        Text(`${conn.username}@${conn.host}:${conn.port}`)
          .fontSize(FontSizes.sm)
          .fontColor(Colors.text3)
          .margin({ top: 2 })
      }
      .alignItems(HorizontalAlign.Start)
      .layoutWeight(1)

      // 连接按钮
      Text('›')
        .fontSize(FontSizes.xxl)
        .fontColor(Colors.text3)
    }
    .width('100%')
    .padding({ left: Spacing.lg, right: Spacing.lg, top: Spacing.md, bottom: Spacing.md })
    .onClick(() => this.onConnect(conn))
  }

  @Builder
  SwipeActions(conn: ConnectionItem) {
    Row() {
      Button('编辑')
        .fontSize(FontSizes.sm)
        .fontColor(Colors.text)
        .backgroundColor(Colors.bgHover)
        .height(48)
        .width(64)
        .onClick(() => this.onEdit(conn))

      Button('删除')
        .fontSize(FontSizes.sm)
        .fontColor('#FFFFFF')
        .backgroundColor(Colors.danger)
        .height(48)
        .width(64)
        .onClick(() => this.onDelete(conn.id))
    }
  }

  @Builder
  EmptyState() {
    Column() {
      Text(this.searchText ? '未找到匹配的连接' : '暂无保存的连接')
        .fontSize(FontSizes.lg)
        .fontColor(Colors.text2)
        .margin({ bottom: Spacing.sm })

      Text(this.searchText ? '尝试其他关键词' : '点击右上角「+ 添加」创建连接')
        .fontSize(FontSizes.base)
        .fontColor(Colors.text3)
        .textAlign(TextAlign.Center)
    }
    .width('100%')
    .layoutWeight(1)
    .justifyContent(FlexAlign.Center)
    .alignItems(HorizontalAlign.Center)
  }
}

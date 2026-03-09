/**
 * SFTP 文件浏览器页面
 *
 * 功能：
 * - 目录列表（文件/文件夹图标 + 权限 + 大小 + 修改时间）
 * - 面包屑导航（点击路径段跳转）
 * - 长按多选 → 批量删除
 * - 下拉刷新
 * - 新建文件夹 / 上传 / 下载
 */

import { Colors, FontSizes, Spacing, Radius } from '../../theme/AppTheme';

/** 文件条目（与 NapiFileEntry 对应）*/
export interface FileItem {
  name: string;
  path: string;
  isDir: boolean;
  size: number;
  permissions: string;
  modified: number;
}

@Component
export struct SftpBrowserPage {
  @State currentPath: string = '/';
  @State files: FileItem[] = [];
  @State loading: boolean = false;
  @State selectedFiles: Set<string> = new Set();
  @State isSelecting: boolean = false;

  onNavigate: (path: string) => void = () => {};
  onDownload: (file: FileItem) => void = () => {};
  onUpload: (remotePath: string) => void = () => {};
  onDelete: (paths: string[], isDirs: boolean[]) => void = () => {};
  onMkdir: (path: string) => void = () => {};
  onRefresh: (path: string) => void = () => {};

  build() {
    Column() {
      // 顶部操作栏
      Row() {
        if (this.isSelecting) {
          // 选择模式
          Button('取消')
            .fontSize(FontSizes.sm)
            .fontColor(Colors.text2)
            .backgroundColor(Color.Transparent)
            .onClick(() => this.exitSelection())

          Text(`已选 ${this.selectedFiles.size} 项`)
            .fontSize(FontSizes.md)
            .fontColor(Colors.text)
            .layoutWeight(1)
            .textAlign(TextAlign.Center)

          Button('删除')
            .fontSize(FontSizes.sm)
            .fontColor(Colors.danger)
            .backgroundColor(Color.Transparent)
            .enabled(this.selectedFiles.size > 0)
            .onClick(() => this.handleBatchDelete())
        } else {
          Text('文件')
            .fontSize(FontSizes.xl)
            .fontWeight(FontWeight.Bold)
            .fontColor(Colors.text)

          Blank()

          // 新建文件夹
          Button('📁+')
            .fontSize(FontSizes.md)
            .fontColor(Colors.text2)
            .backgroundColor(Color.Transparent)
            .onClick(() => this.handleMkdir())

          // 上传
          Button('↑ 上传')
            .fontSize(FontSizes.sm)
            .fontColor(Colors.primary)
            .backgroundColor(Color.Transparent)
            .border({ width: 1, color: Colors.primary, radius: Spacing.md })
            .height(32)
            .padding({ left: 12, right: 12 })
            .margin({ left: Spacing.sm })
            .onClick(() => this.onUpload(this.currentPath))
        }
      }
      .width('100%')
      .height(48)
      .padding({ left: Spacing.lg, right: Spacing.lg })
      .alignItems(VerticalAlign.Center)

      // 面包屑导航
      this.Breadcrumb()

      // 文件列表
      if (this.loading) {
        Column() {
          LoadingProgress()
            .width(40)
            .height(40)
            .color(Colors.primary)
          Text('加载中...')
            .fontSize(FontSizes.sm)
            .fontColor(Colors.text3)
            .margin({ top: Spacing.sm })
        }
        .width('100%')
        .layoutWeight(1)
        .justifyContent(FlexAlign.Center)
        .alignItems(HorizontalAlign.Center)
      } else if (this.files.length === 0) {
        Column() {
          Text('空目录')
            .fontSize(FontSizes.lg)
            .fontColor(Colors.text2)
        }
        .width('100%')
        .layoutWeight(1)
        .justifyContent(FlexAlign.Center)
        .alignItems(HorizontalAlign.Center)
      } else {
        List() {
          ForEach(this.files, (file: FileItem) => {
            ListItem() {
              this.FileRow(file)
            }
          })
        }
        .width('100%')
        .layoutWeight(1)
        .divider({ strokeWidth: 1, color: Colors.border, startMargin: 52, endMargin: Spacing.lg })
      }
    }
    .width('100%')
    .height('100%')
  }

  @Builder
  Breadcrumb() {
    Scroll() {
      Row() {
        // 根目录
        Text('/')
          .fontSize(FontSizes.sm)
          .fontColor(Colors.primary)
          .padding({ left: 4, right: 4 })
          .onClick(() => this.navigateTo('/'))

        // 路径段
        ForEach(this.pathSegments, (seg: PathSegment) => {
          Text('›')
            .fontSize(FontSizes.sm)
            .fontColor(Colors.text3)
            .margin({ left: 2, right: 2 })

          Text(seg.name)
            .fontSize(FontSizes.sm)
            .fontColor(seg.isLast ? Colors.text : Colors.primary)
            .padding({ left: 4, right: 4 })
            .maxLines(1)
            .textOverflow({ overflow: TextOverflow.Ellipsis })
            .onClick(() => {
              if (!seg.isLast) this.navigateTo(seg.path);
            })
        })
      }
    }
    .scrollable(ScrollDirection.Horizontal)
    .scrollBar(BarState.Off)
    .width('100%')
    .height(28)
    .padding({ left: Spacing.lg, right: Spacing.lg })
    .backgroundColor(Colors.bgSurface)
  }

  @Builder
  FileRow(file: FileItem) {
    Row() {
      // 多选复选框
      if (this.isSelecting) {
        Checkbox()
          .select(this.selectedFiles.has(file.path))
          .selectedColor(Colors.primary)
          .width(20)
          .height(20)
          .margin({ right: Spacing.sm })
          .onChange((checked: boolean) => {
            if (checked) {
              this.selectedFiles.add(file.path);
            } else {
              this.selectedFiles.delete(file.path);
            }
          })
      }

      // 文件图标
      Text(file.isDir ? '📁' : this.fileIcon(file.name))
        .fontSize(20)
        .width(32)
        .textAlign(TextAlign.Center)
        .margin({ right: Spacing.sm })

      // 文件信息
      Column() {
        Text(file.name)
          .fontSize(FontSizes.md)
          .fontColor(Colors.text)
          .maxLines(1)
          .textOverflow({ overflow: TextOverflow.Ellipsis })

        Row() {
          if (file.permissions) {
            Text(file.permissions)
              .fontSize(FontSizes.xs)
              .fontColor(Colors.text3)
              .fontFamily('monospace')
              .margin({ right: Spacing.sm })
          }

          if (!file.isDir) {
            Text(this.formatSize(file.size))
              .fontSize(FontSizes.xs)
              .fontColor(Colors.text3)
              .margin({ right: Spacing.sm })
          }

          if (file.modified > 0) {
            Text(this.formatDate(file.modified))
              .fontSize(FontSizes.xs)
              .fontColor(Colors.text3)
          }
        }
        .margin({ top: 2 })
      }
      .alignItems(HorizontalAlign.Start)
      .layoutWeight(1)

      // 下载按钮（仅文件）
      if (!file.isDir && !this.isSelecting) {
        Button('↓')
          .fontSize(FontSizes.md)
          .fontColor(Colors.primary)
          .backgroundColor(Color.Transparent)
          .width(36)
          .height(36)
          .onClick(() => this.onDownload(file))
      }
    }
    .width('100%')
    .padding({ left: Spacing.lg, right: Spacing.lg, top: Spacing.sm, bottom: Spacing.sm })
    .onClick(() => {
      if (this.isSelecting) {
        const path = file.path;
        if (this.selectedFiles.has(path)) {
          this.selectedFiles.delete(path);
        } else {
          this.selectedFiles.add(path);
        }
      } else if (file.isDir) {
        this.navigateTo(file.path);
      }
    })
    .gesture(
      LongPressGesture()
        .onAction(() => {
          if (!this.isSelecting) {
            this.isSelecting = true;
            this.selectedFiles = new Set([file.path]);
          }
        })
    )
  }

  /** 路径段解析 */
  get pathSegments(): PathSegment[] {
    const parts = this.currentPath.split('/').filter(p => p.length > 0);
    const segments: PathSegment[] = [];
    let accumulated = '';
    for (let i = 0; i < parts.length; i++) {
      accumulated += '/' + parts[i];
      segments.push({
        name: parts[i],
        path: accumulated,
        isLast: i === parts.length - 1
      });
    }
    return segments;
  }

  private navigateTo(path: string): void {
    this.currentPath = path;
    this.exitSelection();
    this.onNavigate(path);
  }

  private exitSelection(): void {
    this.isSelecting = false;
    this.selectedFiles = new Set();
  }

  private handleBatchDelete(): void {
    const paths: string[] = [];
    const isDirs: boolean[] = [];
    this.selectedFiles.forEach(path => {
      const file = this.files.find(f => f.path === path);
      if (file) {
        paths.push(path);
        isDirs.push(file.isDir);
      }
    });
    this.onDelete(paths, isDirs);
    this.exitSelection();
  }

  private handleMkdir(): void {
    // 实际应弹出对话框输入名称
    this.onMkdir(this.currentPath);
  }

  private fileIcon(name: string): string {
    const ext = name.split('.').pop()?.toLowerCase() || '';
    const iconMap: Record<string, string> = {
      'txt': '📄', 'md': '📝', 'log': '📋',
      'js': '🟨', 'ts': '🔷', 'py': '🐍', 'rs': '🦀',
      'json': '📎', 'yaml': '📎', 'yml': '📎', 'toml': '📎',
      'sh': '⚙️', 'bash': '⚙️',
      'zip': '📦', 'tar': '📦', 'gz': '📦',
      'png': '🖼️', 'jpg': '🖼️', 'svg': '🖼️',
      'conf': '🔧', 'cfg': '🔧', 'ini': '🔧',
    };
    return iconMap[ext] || '📄';
  }

  private formatSize(bytes: number): string {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
    return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
  }

  private formatDate(ts: number): string {
    const d = new Date(ts * 1000);
    const pad = (n: number) => n.toString().padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }
}

interface PathSegment {
  name: string;
  path: string;
  isLast: boolean;
}

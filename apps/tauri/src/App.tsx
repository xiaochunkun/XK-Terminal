import { useEffect } from 'react';
import TitleBar from './components/layout/TitleBar';
import ActivityBar from './components/layout/ActivityBar';
import Sidebar from './components/layout/Sidebar';
import TabBar from './components/layout/TabBar';
import ContentArea from './components/layout/ContentArea';
import { useUiStore } from './stores/uiStore';
import { useSessionEvents } from './hooks/useSession';
import { useBrowserGuard } from './hooks/useBrowserGuard';
import { useShortcuts } from './hooks/useShortcuts';
import { useConnectionStore } from './stores/connectionStore';
import { useTunnelStore } from './stores/tunnelStore';
import { useSettingsStore } from './stores/settingsStore';
import ToastContainer from './components/shared/Toast';
import CommandPalette from './components/shared/CommandPalette';
import StatusBar from './components/layout/StatusBar';
import HostKeyDialog from './components/shared/HostKeyDialog';
import AiToolPermissionDialog from './components/shared/AiToolPermissionDialog';
import ConnectionForm from './components/connection/ConnectionForm';

/** 默认字体大小（px） */
const DEFAULT_FONT_SIZE = 14;

/** tokens.css 中的基准文字大小（对应 font_size = 14） */
const BASE_TEXT_TOKENS: Record<string, number> = {
  '--text-xs': 9,
  '--text-sm': 11,
  '--text-base': 12,
  '--text-md': 13,
  '--text-lg': 15,
  '--text-xl': 16,
  '--text-xxl': 22,
};

function App() {
  const showConnectionForm = useUiStore((s) => s.showConnectionForm);
  const setShowConnectionForm = useUiStore((s) => s.setShowConnectionForm);
  const fontSize = useSettingsStore((s) => s.settings.font_size);

  // 全局监听 Tauri 事件桥接（PTY 输出、状态变更、会话关闭）
  useSessionEvents();

  // 全局屏蔽浏览器默认行为，仅保留应用交互和 F12 调试
  useBrowserGuard();

  // 全局键盘快捷键
  useShortcuts();

  // 启动时加载连接和分组数据 + 自动启动隧道 + 加载设置
  useEffect(() => {
    useConnectionStore.getState().loadAll();
    useSettingsStore.getState().loadSettings();
    // 加载隧道规则并自动启动标记了 auto_start 的隧道
    const tunnelStore = useTunnelStore.getState();
    tunnelStore.loadRules().then(() => {
      tunnelStore.autoStartTunnels();
    });
  }, []);

  // 根据字体大小设置缩放整个 UI（动态更新 CSS 文字大小变量）
  useEffect(() => {
    const scale = (fontSize || DEFAULT_FONT_SIZE) / DEFAULT_FONT_SIZE;
    const root = document.documentElement;
    for (const [varName, basePx] of Object.entries(BASE_TEXT_TOKENS)) {
      root.style.setProperty(varName, `${Math.round(basePx * scale)}px`);
    }
  }, [fontSize]);

  return (
    <div className="h-screen w-screen bg-bg-deep text-text flex flex-col overflow-hidden">
      {/* Title Bar */}
      <TitleBar />

      {/* Main Area: ActivityBar + Sidebar + Content */}
      <div className="flex flex-1 min-h-0">
        <ActivityBar />

        <Sidebar />

        {/* Right: TabBar + Content */}
        <div className="flex flex-col flex-1 min-w-0">
          <TabBar />
          <ContentArea />
        </div>
      </div>
      {/* Status Bar */}
      <StatusBar />

      {/* Toast 通知 */}
      <ToastContainer />

      {/* 命令面板（Ctrl+K 触发） */}
      <CommandPalette />

      {/* 主机密钥验证对话框 */}
      <HostKeyDialog />

      {/* AI 工具命令审批对话框 */}
      <AiToolPermissionDialog />

      {/* 全局新建连接表单（Ctrl+N 触发） */}
      {showConnectionForm && (
        <ConnectionForm
          mode="create"
          initial={null}
          onSave={() => setShowConnectionForm(false)}
          onCancel={() => setShowConnectionForm(false)}
        />
      )}
    </div>
  );
}

export default App;

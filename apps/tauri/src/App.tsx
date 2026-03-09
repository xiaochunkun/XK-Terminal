import { useEffect } from 'react';
import TitleBar from './components/layout/TitleBar';
import ActivityBar from './components/layout/ActivityBar';
import Sidebar from './components/layout/Sidebar';
import TabBar from './components/layout/TabBar';
import ContentArea from './components/layout/ContentArea';
import { useUiStore } from './stores/uiStore';
import { useSessionEvents } from './hooks/useSession';
import { useShortcuts } from './hooks/useShortcuts';
import { useConnectionStore } from './stores/connectionStore';
import { useTunnelStore } from './stores/tunnelStore';
import ToastContainer from './components/shared/Toast';
import CommandPalette from './components/shared/CommandPalette';
import HostKeyDialog from './components/shared/HostKeyDialog';
import ConnectionForm from './components/connection/ConnectionForm';

function App() {
  const sidebarVisible = useUiStore((s) => s.sidebarVisible);
  const showConnectionForm = useUiStore((s) => s.showConnectionForm);
  const setShowConnectionForm = useUiStore((s) => s.setShowConnectionForm);

  // 全局监听 Tauri 事件桥接（PTY 输出、状态变更、会话关闭）
  useSessionEvents();

  // 全局键盘快捷键
  useShortcuts();

  // 启动时加载连接和分组数据 + 自动启动隧道
  useEffect(() => {
    useConnectionStore.getState().loadAll();
    // 加载隧道规则并自动启动标记了 auto_start 的隧道
    const tunnelStore = useTunnelStore.getState();
    tunnelStore.loadRules().then(() => {
      tunnelStore.autoStartTunnels();
    });
  }, []);

  return (
    <div className="h-screen w-screen bg-bg-deep text-text flex flex-col overflow-hidden">
      {/* Title Bar */}
      <TitleBar />

      {/* Main Area: ActivityBar + Sidebar + Content */}
      <div className="flex flex-1 min-h-0">
        <ActivityBar />

        {sidebarVisible && <Sidebar />}

        {/* Right: TabBar + Content */}
        <div className="flex flex-col flex-1 min-w-0">
          <TabBar />
          <ContentArea />
        </div>
      </div>
      {/* Toast 通知 */}
      <ToastContainer />

      {/* 命令面板（Ctrl+K 触发） */}
      <CommandPalette />

      {/* 主机密钥验证对话框 */}
      <HostKeyDialog />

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

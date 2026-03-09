package top.mcplugin.terminal.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.Terminal
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.lifecycle.viewmodel.compose.viewModel
import top.mcplugin.terminal.data.TerminalViewModel
import top.mcplugin.terminal.emulator.TerminalView

/**
 * 终端页面：顶部标签栏 + 终端渲染区域
 */
@Composable
fun TerminalScreen(viewModel: TerminalViewModel = viewModel()) {
    val tabs by viewModel.tabs.collectAsState()
    val activeIndex by viewModel.activeTabIndex.collectAsState()

    Column(modifier = Modifier.fillMaxSize()) {
        // 顶部终端标签栏
        if (tabs.isNotEmpty()) {
            TerminalTabBar(
                tabs = tabs.map { it.title },
                activeIndex = activeIndex,
                onSelect = { viewModel.selectTab(it) },
                onClose = { viewModel.closeTab(it) },
            )
        }

        // 终端渲染区域
        if (tabs.isNotEmpty() && activeIndex in tabs.indices) {
            val activeTab = tabs[activeIndex]
            Box(modifier = Modifier.fillMaxSize().background(MaterialTheme.colorScheme.background)) {
                AndroidView(
                    factory = { context ->
                        TerminalView(context).apply {
                            emulator = activeTab.emulator
                            onInput = { data -> viewModel.writeToActive(data) }
                            // 请求焦点以接收键盘事件
                            requestFocus()
                        }
                    },
                    update = { view ->
                        view.emulator = activeTab.emulator
                        view.onInput = { data -> viewModel.writeToActive(data) }
                        // 通知终端大小变化
                        val (rows, cols) = view.computeTerminalSize()
                        if (rows > 0 && cols > 0) {
                            viewModel.resizeSession(activeTab.sessionId, cols, rows)
                        }
                        view.invalidate()
                    },
                    modifier = Modifier.fillMaxSize(),
                )
            }
        } else {
            // 无活跃终端
            Box(
                modifier = Modifier.fillMaxSize(),
                contentAlignment = Alignment.Center,
            ) {
                Column(horizontalAlignment = Alignment.CenterHorizontally) {
                    Icon(
                        imageVector = Icons.Default.Terminal,
                        contentDescription = null,
                        modifier = Modifier.size(64.dp),
                        tint = MaterialTheme.colorScheme.outline,
                    )
                    Spacer(modifier = Modifier.height(16.dp))
                    Text(
                        text = "从「连接」页面创建终端会话",
                        color = MaterialTheme.colorScheme.outline,
                        style = MaterialTheme.typography.bodyLarge,
                    )
                }
            }
        }
    }
}

/**
 * 水平滚动终端标签栏
 */
@Composable
private fun TerminalTabBar(
    tabs: List<String>,
    activeIndex: Int,
    onSelect: (Int) -> Unit,
    onClose: (Int) -> Unit,
) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .background(MaterialTheme.colorScheme.surfaceVariant)
            .horizontalScroll(rememberScrollState())
            .padding(horizontal = 4.dp, vertical = 2.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        tabs.forEachIndexed { index, title ->
            val isActive = index == activeIndex
            val bgColor = if (isActive) {
                MaterialTheme.colorScheme.surface
            } else {
                MaterialTheme.colorScheme.surfaceVariant
            }
            val textColor = if (isActive) {
                MaterialTheme.colorScheme.onSurface
            } else {
                MaterialTheme.colorScheme.onSurfaceVariant
            }

            Row(
                modifier = Modifier
                    .padding(horizontal = 2.dp)
                    .background(bgColor, MaterialTheme.shapes.small)
                    .clickable { onSelect(index) }
                    .padding(horizontal = 12.dp, vertical = 6.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(
                    text = title,
                    color = textColor,
                    style = MaterialTheme.typography.labelMedium,
                    maxLines = 1,
                )
                Spacer(modifier = Modifier.width(4.dp))
                IconButton(
                    onClick = { onClose(index) },
                    modifier = Modifier.size(16.dp),
                ) {
                    Icon(
                        imageVector = Icons.Default.Close,
                        contentDescription = "关闭",
                        tint = textColor,
                        modifier = Modifier.size(12.dp),
                    )
                }
            }
        }
    }
}

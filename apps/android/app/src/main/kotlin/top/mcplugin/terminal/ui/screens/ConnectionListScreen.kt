package top.mcplugin.terminal.ui.screens

import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.layout.Arrangement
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
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Computer
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material.icons.filled.Search
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.FloatingActionButton
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import androidx.lifecycle.viewmodel.compose.viewModel
import top.mcplugin.terminal.data.ConnectionViewModel
import top.mcplugin.terminal.uniffi.MobileSavedConnection

private val TAG_COLORS = listOf(
    Color(0xFFF38BA8), Color(0xFFA6E3A1), Color(0xFF89B4FA),
    Color(0xFFF9E2AF), Color(0xFFCBA6F7), Color(0xFF94E2D5),
    Color(0xFFFAB387), Color(0xFFF5C2E7),
)

@OptIn(ExperimentalFoundationApi::class)
@Composable
fun ConnectionListScreen(
    connectionVm: ConnectionViewModel = viewModel(),
    onAddNew: () -> Unit = {},
    onConnect: (MobileSavedConnection) -> Unit = {},
) {
    val connections by connectionVm.connections.collectAsState()
    val searchQuery by connectionVm.searchQuery.collectAsState()
    val filtered = connectionVm.filteredConnections()
    var deleteTarget by remember { mutableStateOf<MobileSavedConnection?>(null) }

    Scaffold(
        floatingActionButton = {
            FloatingActionButton(onClick = onAddNew) {
                Icon(Icons.Default.Add, contentDescription = "新建连接")
            }
        }
    ) { padding ->
        Column(modifier = Modifier.fillMaxSize().padding(padding)) {
            // 搜索栏
            OutlinedTextField(
                value = searchQuery,
                onValueChange = { connectionVm.setSearch(it) },
                modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp),
                placeholder = { Text("搜索连接...") },
                leadingIcon = { Icon(Icons.Default.Search, contentDescription = null) },
                singleLine = true,
            )

            if (filtered.isEmpty()) {
                Box(
                    modifier = Modifier.fillMaxSize(),
                    contentAlignment = Alignment.Center,
                ) {
                    Text(
                        text = if (connections.isEmpty()) "暂无保存的连接\n点击 + 新建" else "无匹配结果",
                        color = MaterialTheme.colorScheme.outline,
                        style = MaterialTheme.typography.bodyLarge,
                    )
                }
            } else {
                LazyColumn(
                    modifier = Modifier.fillMaxSize(),
                    verticalArrangement = Arrangement.spacedBy(4.dp),
                ) {
                    items(filtered, key = { it.id }) { conn ->
                        var showMenu by remember { mutableStateOf(false) }
                        ConnectionItem(
                            conn = conn,
                            modifier = Modifier.combinedClickable(
                                onClick = { onConnect(conn) },
                                onLongClick = { showMenu = true },
                            ),
                        )
                        DropdownMenu(expanded = showMenu, onDismissRequest = { showMenu = false }) {
                            DropdownMenuItem(
                                text = { Text("删除") },
                                leadingIcon = { Icon(Icons.Default.Delete, null, tint = MaterialTheme.colorScheme.error) },
                                onClick = { showMenu = false; deleteTarget = conn },
                            )
                        }
                    }
                }
            }
        }
    }

    // 删除确认对话框
    deleteTarget?.let { conn ->
        AlertDialog(
            onDismissRequest = { deleteTarget = null },
            title = { Text("删除连接") },
            text = { Text("确定删除「${conn.name}」？") },
            confirmButton = {
                TextButton(onClick = { connectionVm.deleteConnection(conn.id); deleteTarget = null }) {
                    Text("删除", color = MaterialTheme.colorScheme.error)
                }
            },
            dismissButton = { TextButton(onClick = { deleteTarget = null }) { Text("取消") } },
        )
    }
}

@Composable
private fun ConnectionItem(conn: MobileSavedConnection, modifier: Modifier = Modifier) {
    val tagColor = conn.tagColor?.toInt()?.let { TAG_COLORS.getOrNull(it) }

    Row(
        modifier = modifier
            .fillMaxWidth()
            .padding(horizontal = 16.dp, vertical = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        // 标签色指示条
        if (tagColor != null) {
            Box(
                modifier = Modifier
                    .size(4.dp, 40.dp)
                    .background(tagColor, MaterialTheme.shapes.small),
            )
            Spacer(modifier = Modifier.width(12.dp))
        }

        Icon(
            imageVector = Icons.Default.Computer,
            contentDescription = null,
            tint = MaterialTheme.colorScheme.primary,
            modifier = Modifier.size(32.dp),
        )
        Spacer(modifier = Modifier.width(12.dp))

        Column(modifier = Modifier.weight(1f)) {
            Text(
                text = conn.name,
                style = MaterialTheme.typography.bodyLarge,
                maxLines = 1,
            )
            Text(
                text = "${conn.username}@${conn.host}:${conn.port}",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                maxLines = 1,
            )
        }
    }
}

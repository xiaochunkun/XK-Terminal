package top.mcplugin.terminal.ui.screens

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp

private data class Snippet(val category: String, val name: String, val command: String)

private val SNIPPETS = listOf(
    Snippet("系统信息", "系统版本", "uname -a"),
    Snippet("系统信息", "磁盘使用", "df -h"),
    Snippet("系统信息", "内存使用", "free -h"),
    Snippet("系统信息", "CPU 信息", "lscpu | head -20"),
    Snippet("系统信息", "运行时间", "uptime"),
    Snippet("网络", "网络接口", "ip addr"),
    Snippet("网络", "监听端口", "ss -tlnp"),
    Snippet("网络", "路由表", "ip route"),
    Snippet("网络", "DNS 配置", "cat /etc/resolv.conf"),
    Snippet("进程", "进程列表", "ps aux --sort=-%mem | head -20"),
    Snippet("进程", "资源占用 Top 10", "top -bn1 | head -17"),
    Snippet("Docker", "容器列表", "docker ps -a"),
    Snippet("Docker", "镜像列表", "docker images"),
    Snippet("Docker", "容器资源", "docker stats --no-stream"),
    Snippet("文件", "大文件查找", "find / -type f -size +100M 2>/dev/null | head -10"),
    Snippet("文件", "目录大小", "du -sh /* 2>/dev/null | sort -rh | head -10"),
    Snippet("安全", "登录历史", "last -10"),
    Snippet("安全", "SSH 失败尝试", "journalctl -u sshd --no-pager -n 20 2>/dev/null || tail -20 /var/log/auth.log 2>/dev/null"),
    Snippet("服务", "运行中服务", "systemctl list-units --type=service --state=running | head -20"),
    Snippet("服务", "防火墙状态", "ufw status 2>/dev/null || firewall-cmd --list-all 2>/dev/null || iptables -L -n 2>/dev/null | head -20"),
)

@Composable
fun SnippetsScreen(onExecute: (String) -> Unit = {}) {
    val grouped = SNIPPETS.groupBy { it.category }

    LazyColumn(modifier = Modifier.fillMaxSize().padding(horizontal = 16.dp, vertical = 8.dp)) {
        grouped.forEach { (category, snippets) ->
            item {
                Text(
                    text = category,
                    style = MaterialTheme.typography.titleSmall,
                    color = MaterialTheme.colorScheme.primary,
                    modifier = Modifier.padding(vertical = 8.dp),
                )
            }
            items(snippets) { snippet ->
                Card(
                    modifier = Modifier.fillMaxWidth().padding(vertical = 2.dp)
                        .clickable { onExecute(snippet.command) },
                    colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceVariant),
                ) {
                    Column(modifier = Modifier.padding(12.dp)) {
                        Text(text = snippet.name, style = MaterialTheme.typography.bodyMedium)
                        Text(
                            text = snippet.command,
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            maxLines = 1,
                        )
                    }
                }
            }
        }
    }
}

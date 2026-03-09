package top.mcplugin.terminal.ui.screens

import androidx.compose.foundation.layout.Arrangement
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
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.Error
import androidx.compose.material.icons.filled.Science
import androidx.compose.material.icons.filled.SmartToy
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.lifecycle.viewmodel.compose.viewModel
import top.mcplugin.terminal.bridge.AndroidSecretStore
import top.mcplugin.terminal.data.AiViewModel
import top.mcplugin.terminal.uniffi.MobileAiConfig
import top.mcplugin.terminal.uniffi.xkCoreVersion

private sealed class TestResult {
    data object Idle : TestResult()
    data object Running : TestResult()
    data class Success(val message: String) : TestResult()
    data class Failure(val error: String) : TestResult()
}

@Composable
fun SettingsScreen(aiVm: AiViewModel = viewModel()) {
    var coreVersionResult by remember { mutableStateOf<TestResult>(TestResult.Idle) }
    var secretStoreResult by remember { mutableStateOf<TestResult>(TestResult.Idle) }
    val context = LocalContext.current

    // AI 配置状态
    var endpoint by remember { mutableStateOf(aiVm.aiConfig.endpoint) }
    var model by remember { mutableStateOf(aiVm.aiConfig.model) }
    var apiKey by remember { mutableStateOf(aiVm.aiConfig.apiKey) }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .padding(16.dp)
            .verticalScroll(rememberScrollState()),
        verticalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        Text(text = "设置", style = MaterialTheme.typography.headlineMedium)

        // AI API 配置
        Card(
            modifier = Modifier.fillMaxWidth(),
            colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceVariant),
        ) {
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Icon(Icons.Default.SmartToy, null, tint = MaterialTheme.colorScheme.primary)
                    Spacer(modifier = Modifier.width(8.dp))
                    Text("AI API 配置", style = MaterialTheme.typography.titleMedium)
                }
                OutlinedTextField(
                    value = endpoint, onValueChange = { endpoint = it },
                    label = { Text("API 端点") }, modifier = Modifier.fillMaxWidth(), singleLine = true,
                )
                OutlinedTextField(
                    value = model, onValueChange = { model = it },
                    label = { Text("模型") }, modifier = Modifier.fillMaxWidth(), singleLine = true,
                )
                OutlinedTextField(
                    value = apiKey, onValueChange = { apiKey = it },
                    label = { Text("API Key") }, modifier = Modifier.fillMaxWidth(), singleLine = true,
                    visualTransformation = PasswordVisualTransformation(),
                )
                Button(
                    onClick = {
                        aiVm.aiConfig = MobileAiConfig(
                            endpoint = endpoint, model = model, apiKey = apiKey,
                            maxTokens = 4096u, temperature = 0.7f,
                        )
                    },
                    modifier = Modifier.fillMaxWidth(),
                ) { Text("保存 AI 配置") }
            }
        }

        // UniFFI 桥接验证
        Card(
            modifier = Modifier.fillMaxWidth(),
            colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceVariant),
        ) {
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Icon(Icons.Default.Science, null, tint = MaterialTheme.colorScheme.primary)
                    Spacer(modifier = Modifier.width(8.dp))
                    Text("UniFFI 桥接验证", style = MaterialTheme.typography.titleMedium)
                }
                TestItemRow("Rust 核心版本", coreVersionResult)
                TestItemRow("SecretStore 回调", secretStoreResult)
                Button(onClick = {
                    coreVersionResult = try {
                        TestResult.Success("v${xkCoreVersion()}")
                    } catch (e: Exception) { TestResult.Failure(e.message ?: "未知错误") }
                    secretStoreResult = try {
                        val store = AndroidSecretStore(context)
                        store.set("_test", "ok"); val v = store.get("_test"); store.delete("_test")
                        if (v == "ok") TestResult.Success("读写删除均正常") else TestResult.Failure("值不匹配")
                    } catch (e: Exception) { TestResult.Failure(e.message ?: "未知错误") }
                }, modifier = Modifier.fillMaxWidth()) { Text("运行验证") }
            }
        }

        // 关于
        Card(
            modifier = Modifier.fillMaxWidth(),
            colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceVariant),
        ) {
            Column(modifier = Modifier.padding(16.dp)) {
                Text("关于", style = MaterialTheme.typography.titleMedium)
                Spacer(modifier = Modifier.height(8.dp))
                Text("XK Terminal v2.0.0", style = MaterialTheme.typography.bodyLarge)
                Text("Rust 核心 + Kotlin Compose", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        }

        Spacer(modifier = Modifier.height(32.dp))
    }
}

@Composable
private fun TestItemRow(label: String, result: TestResult) {
    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
        Text(text = label, style = MaterialTheme.typography.bodyMedium)
        when (result) {
            is TestResult.Idle -> Text("未测试", color = MaterialTheme.colorScheme.outline, style = MaterialTheme.typography.bodySmall)
            is TestResult.Running -> CircularProgressIndicator(modifier = Modifier.size(16.dp), strokeWidth = 2.dp)
            is TestResult.Success -> Row(verticalAlignment = Alignment.CenterVertically) {
                Icon(Icons.Default.CheckCircle, null, tint = MaterialTheme.colorScheme.secondary, modifier = Modifier.size(16.dp))
                Spacer(modifier = Modifier.width(4.dp))
                Text(result.message, color = MaterialTheme.colorScheme.secondary, style = MaterialTheme.typography.bodySmall)
            }
            is TestResult.Failure -> Row(verticalAlignment = Alignment.CenterVertically) {
                Icon(Icons.Default.Error, null, tint = MaterialTheme.colorScheme.error, modifier = Modifier.size(16.dp))
                Spacer(modifier = Modifier.width(4.dp))
                Text(result.error, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall)
            }
        }
    }
}

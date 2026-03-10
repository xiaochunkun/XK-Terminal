package top.mcplugin.terminal.ui.screens

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material3.Button
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ExposedDropdownMenuBox
import androidx.compose.material3.ExposedDropdownMenuDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.MenuAnchorType
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.lifecycle.viewmodel.compose.viewModel
import top.mcplugin.terminal.data.ConnectionViewModel
import top.mcplugin.terminal.uniffi.MobileProtocol
import top.mcplugin.terminal.uniffi.MobileSavedConnection
import java.util.UUID

private val PROTOCOLS = listOf("SSH" to MobileProtocol.SSH, "Telnet" to MobileProtocol.TELNET, "FTP" to MobileProtocol.FTP)
private val DEFAULT_PORTS = mapOf(MobileProtocol.SSH to 22, MobileProtocol.TELNET to 23, MobileProtocol.FTP to 21)

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ConnectionFormScreen(
    connectionVm: ConnectionViewModel = viewModel(),
    onBack: () -> Unit = {},
    onSaved: () -> Unit = {},
) {
    var name by remember { mutableStateOf("") }
    var protocolIndex by remember { mutableIntStateOf(0) }
    var host by remember { mutableStateOf("") }
    var port by remember { mutableStateOf("22") }
    var username by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var expanded by remember { mutableStateOf(false) }

    val protocol = PROTOCOLS[protocolIndex].second
    val parsedPort = port.toIntOrNull()
    val portValid = parsedPort != null && parsedPort in 1..65535

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("新建连接") },
                navigationIcon = {
                    IconButton(onClick = onBack) {
                        Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "返回")
                    }
                },
            )
        }
    ) { padding ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(padding)
                .padding(horizontal = 16.dp)
                .verticalScroll(rememberScrollState()),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            OutlinedTextField(
                value = name,
                onValueChange = { name = it },
                label = { Text("名称") },
                placeholder = { Text("My Server") },
                modifier = Modifier.fillMaxWidth(),
                singleLine = true,
            )

            // 协议选择
            ExposedDropdownMenuBox(expanded = expanded, onExpandedChange = { expanded = it }) {
                OutlinedTextField(
                    value = PROTOCOLS[protocolIndex].first,
                    onValueChange = {},
                    readOnly = true,
                    label = { Text("协议") },
                    trailingIcon = { ExposedDropdownMenuDefaults.TrailingIcon(expanded) },
                    modifier = Modifier.fillMaxWidth().menuAnchor(MenuAnchorType.PrimaryNotEditable),
                )
                ExposedDropdownMenu(expanded = expanded, onDismissRequest = { expanded = false }) {
                    PROTOCOLS.forEachIndexed { i, (label, proto) ->
                        DropdownMenuItem(
                            text = { Text(label) },
                            onClick = {
                                protocolIndex = i
                                port = DEFAULT_PORTS[proto]?.toString() ?: port
                                expanded = false
                            },
                        )
                    }
                }
            }

            Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                OutlinedTextField(
                    value = host,
                    onValueChange = { host = it },
                    label = { Text("主机") },
                    placeholder = { Text("192.168.1.100") },
                    modifier = Modifier.weight(2f),
                    singleLine = true,
                )
                OutlinedTextField(
                    value = port,
                    onValueChange = { port = it },
                    label = { Text("端口") },
                    modifier = Modifier.weight(1f),
                    singleLine = true,
                    isError = port.isNotBlank() && !portValid,
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                )
            }

            OutlinedTextField(
                value = username,
                onValueChange = { username = it },
                label = { Text("用户名") },
                modifier = Modifier.fillMaxWidth(),
                singleLine = true,
            )

            OutlinedTextField(
                value = password,
                onValueChange = { password = it },
                label = { Text("密码") },
                modifier = Modifier.fillMaxWidth(),
                singleLine = true,
                visualTransformation = PasswordVisualTransformation(),
            )

            Spacer(modifier = Modifier.height(16.dp))

            Button(
                onClick = {
                    if (!portValid) return@Button
                    val conn = MobileSavedConnection(
                        id = UUID.randomUUID().toString(),
                        name = name.ifBlank { "$host:$port" },
                        protocol = protocol,
                        host = host,
                        port = parsedPort!!.toUShort(),
                        username = username,
                        groupId = null,
                        tagColor = null,
                    )
                    connectionVm.saveConnection(conn, password.ifEmpty { null })
                    onSaved()
                },
                modifier = Modifier.fillMaxWidth(),
                enabled = host.isNotBlank() && username.isNotBlank() && portValid,
            ) {
                Text("保存")
            }

            Spacer(modifier = Modifier.height(32.dp))
        }
    }
}

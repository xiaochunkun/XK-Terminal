package top.mcplugin.terminal.ui.navigation

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Cable
import androidx.compose.material.icons.filled.Settings
import androidx.compose.material.icons.filled.SmartToy
import androidx.compose.material.icons.filled.Terminal
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import android.widget.Toast
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.navigation.NavDestination.Companion.hierarchy
import androidx.navigation.NavGraph.Companion.findStartDestination
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.currentBackStackEntryAsState
import androidx.navigation.compose.rememberNavController
import top.mcplugin.terminal.R
import top.mcplugin.terminal.data.ConnectionViewModel
import top.mcplugin.terminal.data.TerminalViewModel
import top.mcplugin.terminal.data.AiViewModel
import top.mcplugin.terminal.ui.screens.AiScreen
import top.mcplugin.terminal.ui.screens.ConnectionFormScreen
import top.mcplugin.terminal.ui.screens.ConnectionListScreen
import top.mcplugin.terminal.ui.screens.SettingsScreen
import top.mcplugin.terminal.ui.screens.TerminalScreen

sealed class Screen(val route: String, val labelRes: Int, val icon: ImageVector) {
    data object Connections : Screen("connections", R.string.tab_connections, Icons.Default.Cable)
    data object Terminal : Screen("terminal", R.string.tab_terminal, Icons.Default.Terminal)
    data object Ai : Screen("ai", R.string.tab_ai, Icons.Default.SmartToy)
    data object Settings : Screen("settings", R.string.tab_settings, Icons.Default.Settings)
}

private val bottomTabs = listOf(Screen.Connections, Screen.Terminal, Screen.Ai, Screen.Settings)

@Composable
fun AppNavigation() {
    val navController = rememberNavController()
    val navBackStackEntry by navController.currentBackStackEntryAsState()
    val currentDestination = navBackStackEntry?.destination
    val terminalViewModel: TerminalViewModel = viewModel()
    val connectionViewModel: ConnectionViewModel = viewModel()
    val terminalError by terminalViewModel.error.collectAsState()
    val context = LocalContext.current

    LaunchedEffect(terminalError) {
        terminalError?.let { message ->
            Toast.makeText(context, message, Toast.LENGTH_SHORT).show()
            terminalViewModel.clearError()
        }
    }

    Scaffold(
        bottomBar = {
            NavigationBar {
                bottomTabs.forEach { screen ->
                    NavigationBarItem(
                        icon = { Icon(screen.icon, contentDescription = stringResource(screen.labelRes)) },
                        label = { Text(stringResource(screen.labelRes)) },
                        selected = currentDestination?.hierarchy?.any { it.route == screen.route } == true,
                        onClick = {
                            navController.navigate(screen.route) {
                                popUpTo(navController.graph.findStartDestination().id) { saveState = true }
                                launchSingleTop = true
                                restoreState = true
                            }
                        },
                    )
                }
            }
        }
    ) { innerPadding ->
        NavHost(
            navController = navController,
            startDestination = Screen.Connections.route,
            modifier = Modifier.padding(innerPadding),
        ) {
            composable(Screen.Connections.route) {
                ConnectionListScreen(
                    connectionVm = connectionViewModel,
                    onAddNew = { navController.navigate("connection_form") },
                    onConnect = { conn ->
                        terminalViewModel.connectSaved(conn)
                        navController.navigate(Screen.Terminal.route) {
                            popUpTo(navController.graph.findStartDestination().id) { saveState = true }
                            launchSingleTop = true
                        }
                    },
                )
            }
            composable("connection_form") {
                ConnectionFormScreen(
                    connectionVm = connectionViewModel,
                    onBack = { navController.popBackStack() },
                    onSaved = { navController.popBackStack() },
                )
            }
            composable(Screen.Terminal.route) { TerminalScreen(viewModel = terminalViewModel) }
            composable(Screen.Ai.route) { AiScreen() }
            composable(Screen.Settings.route) { SettingsScreen() }
        }
    }
}

@Composable
private fun PlaceholderScreen(title: String) {
    Box(
        modifier = Modifier.fillMaxSize(),
        contentAlignment = Alignment.Center,
    ) {
        Text(text = title, style = MaterialTheme.typography.headlineMedium)
    }
}

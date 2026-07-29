package com.smartfactory.tablet.navigation

import android.widget.Toast
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.navigation.NavType
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.currentBackStackEntryAsState
import androidx.navigation.compose.rememberNavController
import androidx.navigation.navArgument
import com.smartfactory.tablet.components.ChatBubbleDock
import com.smartfactory.tablet.data.ChatNotificationHelper
import com.smartfactory.tablet.screens.ChecklistScreen
import com.smartfactory.tablet.screens.CheckerDailySummaryScreen
import com.smartfactory.tablet.screens.CheckerPdfVaultScreen
import com.smartfactory.tablet.screens.DashboardScreen
import com.smartfactory.tablet.screens.IncidentListScreen
import com.smartfactory.tablet.screens.LoginScreen
import com.smartfactory.tablet.screens.ZoneSelectScreen
import com.smartfactory.tablet.session.AppViewModel

object Routes {
    const val Login = "login"
    const val Zones = "zones"
    const val Dashboard = "dashboard"
    const val Incidents = "incidents"
    const val CheckerSummary = "checker/summary"
    const val CheckerVault = "checker/vault"
    const val Checklist = "checklist/{deviceId}"
    const val Chat = "chat/{incidentId}"

    fun checklist(deviceId: String) = "checklist/$deviceId"
    fun chat(incidentId: String) = "chat/$incidentId"
}

@Composable
fun SmartFactoryNav(viewModel: AppViewModel = viewModel()) {
    val navController = rememberNavController()
    val session by viewModel.session.collectAsStateWithLifecycle()
    val toastMessage by viewModel.toast.collectAsStateWithLifecycle()
    val context = LocalContext.current
    val backStack by navController.currentBackStackEntryAsState()
    val route = backStack?.destination?.route

    LaunchedEffect(toastMessage) {
        toastMessage?.let {
            Toast.makeText(context, it, Toast.LENGTH_SHORT).show()
            viewModel.consumeToast()
        }
    }

    // Deep-link from OS notification
    LaunchedEffect(Unit) {
        val activity = context as? android.app.Activity ?: return@LaunchedEffect
        val incidentId = activity.intent?.getStringExtra(ChatNotificationHelper.EXTRA_INCIDENT_ID)
        if (!incidentId.isNullOrBlank()) {
            viewModel.openChatInDock(incidentId)
            activity.intent?.removeExtra(ChatNotificationHelper.EXTRA_INCIDENT_ID)
        }
    }

    fun logoutToLogin() {
        viewModel.logout()
        navController.navigate(Routes.Login) {
            popUpTo(0) { inclusive = true }
        }
    }

    // Bubble hiện mọi trang sau khi đăng nhập (trừ Login)
    val showDock = session.user != null && route != Routes.Login

    Box(modifier = Modifier.fillMaxSize()) {
        NavHost(navController = navController, startDestination = Routes.Login) {
            composable(Routes.Login) {
                LoginScreen(
                    onLogin = viewModel::login,
                    onSuccess = {
                        navController.navigate(Routes.Zones) {
                            popUpTo(Routes.Login) { inclusive = true }
                        }
                    },
                    onMessage = viewModel::showToast,
                )
            }

            composable(Routes.Zones) {
                val user = session.user
                if (user == null) {
                    LaunchedEffect(Unit) {
                        navController.navigate(Routes.Login) {
                            popUpTo(0) { inclusive = true }
                        }
                    }
                    return@composable
                }
                ZoneSelectScreen(
                    user = user,
                    zones = session.zones,
                    onSelectZone = { zone ->
                        viewModel.selectZone(zone) { ok ->
                            if (ok) navController.navigate(Routes.Dashboard)
                        }
                    },
                    onLogout = ::logoutToLogin,
                )
            }

            composable(Routes.Dashboard) {
                DashboardScreen(
                    session = session,
                    viewModel = viewModel,
                    onBack = { navController.popBackStack() },
                    onLogout = ::logoutToLogin,
                    onOpenDevice = { id -> navController.navigate(Routes.checklist(id)) },
                    onOpenIncidents = { navController.navigate(Routes.Incidents) },
                    onOpenCheckerSummary = { navController.navigate(Routes.CheckerSummary) },
                    onOpenCheckerVault = { navController.navigate(Routes.CheckerVault) },
                    onOpenChatForDevice = { deviceId ->
                        viewModel.refreshIncidents {
                            val hit = viewModel.session.value.incidents
                                .firstOrNull { it.machineId == deviceId && it.incidentStatus != "resolved" }
                                ?: viewModel.session.value.incidents.firstOrNull { it.machineId == deviceId }
                            if (hit != null) {
                                viewModel.openChatInDock(hit.incidentId)
                            } else {
                                viewModel.showToast("Chưa có phòng chat cho thiết bị này")
                            }
                        }
                    },
                )
            }

            composable(Routes.CheckerSummary) {
                CheckerDailySummaryScreen(
                    session = session,
                    viewModel = viewModel,
                    onBack = { navController.popBackStack() },
                    onLogout = ::logoutToLogin,
                    onOpenVault = { navController.navigate(Routes.CheckerVault) },
                )
            }

            composable(Routes.CheckerVault) {
                CheckerPdfVaultScreen(
                    session = session,
                    viewModel = viewModel,
                    onBack = { navController.popBackStack() },
                    onLogout = ::logoutToLogin,
                )
            }

            composable(Routes.Incidents) {
                IncidentListScreen(
                    session = session,
                    viewModel = viewModel,
                    onBack = { navController.popBackStack() },
                    onLogout = ::logoutToLogin,
                    onOpenChat = { id -> viewModel.openChatInDock(id) },
                )
            }

            composable(
                route = Routes.Chat,
                arguments = listOf(navArgument("incidentId") { type = NavType.StringType }),
            ) { entry ->
                val incidentId = entry.arguments?.getString("incidentId") ?: return@composable
                // Prefer dock; still support deep full-screen route
                LaunchedEffect(incidentId) {
                    viewModel.openChatInDock(incidentId)
                    navController.popBackStack()
                }
            }

            composable(
                route = Routes.Checklist,
                arguments = listOf(navArgument("deviceId") { type = NavType.StringType }),
            ) { entry ->
                val deviceId = entry.arguments?.getString("deviceId") ?: return@composable
                ChecklistScreen(
                    deviceId = deviceId,
                    session = session,
                    viewModel = viewModel,
                    onBack = { navController.popBackStack() },
                    onLogout = ::logoutToLogin,
                    onSubmitted = { incidentId ->
                        if (incidentId != null) {
                            viewModel.refreshIncidents {
                                navController.popBackStack(Routes.Dashboard, inclusive = false)
                                viewModel.openChatInDock(incidentId)
                            }
                        } else {
                            navController.popBackStack(Routes.Dashboard, inclusive = false)
                        }
                    },
                )
            }
        }

        if (showDock) {
            ChatBubbleDock(session = session, viewModel = viewModel)
        }
    }
}

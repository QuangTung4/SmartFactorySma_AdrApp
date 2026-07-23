package com.smartfactory.tablet.navigation

import android.widget.Toast
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.ui.platform.LocalContext
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.navigation.NavType
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.rememberNavController
import androidx.navigation.navArgument
import com.smartfactory.tablet.data.DeviceWorkStatus
import com.smartfactory.tablet.screens.ChecklistScreen
import com.smartfactory.tablet.screens.DashboardScreen
import com.smartfactory.tablet.screens.IncidentChatScreen
import com.smartfactory.tablet.screens.IncidentListScreen
import com.smartfactory.tablet.screens.LoginScreen
import com.smartfactory.tablet.screens.ZoneSelectScreen
import com.smartfactory.tablet.session.AppViewModel

object Routes {
    const val Login = "login"
    const val Zones = "zones"
    const val Dashboard = "dashboard"
    const val Incidents = "incidents"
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

    LaunchedEffect(toastMessage) {
        toastMessage?.let {
            Toast.makeText(context, it, Toast.LENGTH_SHORT).show()
            viewModel.consumeToast()
        }
    }

    fun logoutToLogin() {
        viewModel.logout()
        navController.navigate(Routes.Login) {
            popUpTo(0) { inclusive = true }
        }
    }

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
                onOpenChatForDevice = { deviceId ->
                    viewModel.refreshIncidents {
                        val hit = viewModel.session.value.incidents
                            .firstOrNull { it.machineId == deviceId && it.incidentStatus != "resolved" }
                            ?: viewModel.session.value.incidents.firstOrNull { it.machineId == deviceId }
                        if (hit != null) {
                            navController.navigate(Routes.chat(hit.incidentId))
                        } else {
                            viewModel.showToast("Chưa có phòng chat cho thiết bị này")
                        }
                    }
                },
                onQrMock = {
                    val target = session.devices.firstOrNull {
                        val st = viewModel.deviceState(it.id)
                        st.status == DeviceWorkStatus.Todo || st.status == DeviceWorkStatus.Draft
                    } ?: session.devices.firstOrNull()
                    if (target != null) {
                        viewModel.showToast("Đã quét: ${target.code} · ${target.name}")
                        navController.navigate(Routes.checklist(target.id))
                    } else {
                        viewModel.showToast("Không có thiết bị trong bộ phận")
                    }
                },
            )
        }

        composable(Routes.Incidents) {
            IncidentListScreen(
                session = session,
                viewModel = viewModel,
                onBack = { navController.popBackStack() },
                onLogout = ::logoutToLogin,
                onOpenChat = { id -> navController.navigate(Routes.chat(id)) },
            )
        }

        composable(
            route = Routes.Chat,
            arguments = listOf(navArgument("incidentId") { type = NavType.StringType }),
        ) { entry ->
            val incidentId = entry.arguments?.getString("incidentId") ?: return@composable
            IncidentChatScreen(
                incidentId = incidentId,
                session = session,
                viewModel = viewModel,
                onBack = { navController.popBackStack() },
                onLogout = ::logoutToLogin,
            )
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
                            navController.navigate(Routes.chat(incidentId)) {
                                popUpTo(Routes.Dashboard) { inclusive = false }
                            }
                        }
                    } else {
                        navController.popBackStack(Routes.Dashboard, inclusive = false)
                    }
                },
            )
        }
    }
}

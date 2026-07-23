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
import com.smartfactory.tablet.screens.ChecklistScreen
import com.smartfactory.tablet.screens.DashboardScreen
import com.smartfactory.tablet.screens.LoginScreen
import com.smartfactory.tablet.screens.ZoneSelectScreen
import com.smartfactory.tablet.session.AppViewModel

object Routes {
    const val Login = "login"
    const val Zones = "zones"
    const val Dashboard = "dashboard"
    const val Checklist = "checklist/{deviceId}"

    fun checklist(deviceId: String) = "checklist/$deviceId"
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
                onLogout = {
                    viewModel.logout()
                    navController.navigate(Routes.Login) {
                        popUpTo(0) { inclusive = true }
                    }
                },
            )
        }

        composable(Routes.Dashboard) {
            DashboardScreen(
                session = session,
                viewModel = viewModel,
                onBack = { navController.popBackStack() },
                onLogout = {
                    viewModel.logout()
                    navController.navigate(Routes.Login) {
                        popUpTo(0) { inclusive = true }
                    }
                },
                onOpenDevice = { id -> navController.navigate(Routes.checklist(id)) },
                onQrMock = {
                    val target = session.devices.find { it.code == "BANG-TAI-03" }
                        ?: session.devices.firstOrNull()
                    if (target != null) {
                        viewModel.showToast("Đã quét: ${target.code}")
                        navController.navigate(Routes.checklist(target.id))
                    } else {
                        viewModel.showToast("Không có máy trong zone")
                    }
                },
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
                onLogout = {
                    viewModel.logout()
                    navController.navigate(Routes.Login) {
                        popUpTo(0) { inclusive = true }
                    }
                },
                onSubmitted = {
                    navController.popBackStack(Routes.Dashboard, inclusive = false)
                },
            )
        }
    }
}

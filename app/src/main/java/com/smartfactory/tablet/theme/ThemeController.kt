package com.smartfactory.tablet.theme

import androidx.compose.runtime.staticCompositionLocalOf

data class ThemeController(
    val mode: ThemeMode,
    val cycle: () -> Unit,
)

val LocalThemeController = staticCompositionLocalOf {
    ThemeController(ThemeMode.System) {}
}

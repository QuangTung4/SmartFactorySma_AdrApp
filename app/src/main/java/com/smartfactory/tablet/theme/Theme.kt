package com.smartfactory.tablet.theme

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable

private val ColorScheme = lightColorScheme(
    primary = Primary,
    onPrimary = OnPrimary,
    secondary = PrimaryGlow,
    background = Background,
    surface = Surface,
    surfaceVariant = MutedBg,
    onBackground = OnSurface,
    onSurface = OnSurface,
    onSurfaceVariant = Muted,
    error = Danger,
    onError = OnPrimary,
    outline = Border,
)

@Composable
fun SmartFactoryTheme(content: @Composable () -> Unit) {
    MaterialTheme(
        colorScheme = ColorScheme,
        typography = Typography,
        content = content,
    )
}

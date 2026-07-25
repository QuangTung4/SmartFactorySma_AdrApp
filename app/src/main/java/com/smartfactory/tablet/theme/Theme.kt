package com.smartfactory.tablet.theme

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider

private fun schemeFrom(c: SfColors, dark: Boolean) =
    if (dark) {
        darkColorScheme(
            primary = c.primary,
            onPrimary = c.onPrimary,
            primaryContainer = c.accentSoft,
            onPrimaryContainer = c.primaryGlow,
            secondary = c.secondary,
            onSecondary = c.onSurface,
            secondaryContainer = c.mutedBg,
            onSecondaryContainer = c.onSurface,
            tertiary = c.primaryGlow,
            background = c.background,
            surface = c.surface,
            surfaceVariant = c.mutedBg,
            onBackground = c.onSurface,
            onSurface = c.onSurface,
            onSurfaceVariant = c.muted,
            error = c.danger,
            onError = c.onPrimary,
            errorContainer = c.dangerSoft,
            outline = c.border,
        )
    } else {
        lightColorScheme(
            primary = c.primary,
            onPrimary = c.onPrimary,
            primaryContainer = c.accentSoft,
            onPrimaryContainer = c.primary,
            secondary = c.secondary,
            onSecondary = c.onSurface,
            secondaryContainer = c.mutedBg,
            onSecondaryContainer = c.onSurface,
            tertiary = c.primaryGlow,
            background = c.background,
            surface = c.surface,
            surfaceVariant = c.mutedBg,
            onBackground = c.onSurface,
            onSurface = c.onSurface,
            onSurfaceVariant = c.muted,
            error = c.danger,
            onError = c.onPrimary,
            errorContainer = c.dangerSoft,
            outline = c.border,
        )
    }

@Composable
fun SmartFactoryTheme(
    mode: ThemeMode = ThemeMode.System,
    content: @Composable () -> Unit,
) {
    val systemDark = isSystemInDarkTheme()
    val dark = when (mode) {
        ThemeMode.Light -> false
        ThemeMode.Dark -> true
        ThemeMode.System -> systemDark
    }
    val palette = if (dark) DarkSfColors else LightSfColors
    SfPaletteHolder.current = palette

    CompositionLocalProvider(LocalSfColors provides palette) {
        MaterialTheme(
            colorScheme = schemeFrom(palette, dark),
            typography = Typography,
            content = content,
        )
    }
}

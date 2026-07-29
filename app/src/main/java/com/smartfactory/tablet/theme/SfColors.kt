package com.smartfactory.tablet.theme

import androidx.compose.runtime.Composable
import androidx.compose.runtime.ReadOnlyComposable
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Color

/** Palette Control Room — light / dark (DESIGN.md + dark companion). */
data class SfColors(
    val primary: Color,
    val primaryGlow: Color,
    val onPrimary: Color,
    val background: Color,
    val surface: Color,
    val onSurface: Color,
    val muted: Color,
    val mutedBg: Color,
    val secondary: Color,
    val border: Color,
    val accentSoft: Color,
    val success: Color,
    val successSoft: Color,
    val warning: Color,
    val onWarning: Color,
    val warningSoft: Color,
    val danger: Color,
    val dangerSoft: Color,
    val chartMissing: Color,
    val sidebar: Color,
)

val LightSfColors = SfColors(
    primary = Color(0xFF1E3A5F),
    primaryGlow = Color(0xFF2A4A73),
    onPrimary = Color(0xFFFFFFFF),
    background = Color(0xFFEEF2F6),
    surface = Color(0xFFFFFFFF),
    onSurface = Color(0xFF1F2A37),
    muted = Color(0xFF64748B),
    mutedBg = Color(0xFFE4EAF1),
    secondary = Color(0xFFE4EAF1),
    border = Color(0xFFD0D8E2),
    accentSoft = Color(0xFFE8EEF4),
    success = Color(0xFF28A745),
    successSoft = Color(0xFFE8F6EC),
    warning = Color(0xFFFFC107),
    onWarning = Color(0xFF3D2E0A),
    warningSoft = Color(0xFFFFF8E1),
    danger = Color(0xFFDC3545),
    dangerSoft = Color(0xFFFCEBEC),
    chartMissing = Color(0xFF8B95A5),
    sidebar = Color(0xFFF5F7FA),
)

val DarkSfColors = SfColors(
    primary = Color(0xFF3B6EA5),
    primaryGlow = Color(0xFF5A8BC0),
    onPrimary = Color(0xFFFFFFFF),
    background = Color(0xFF0F172A),
    surface = Color(0xFF1A2332),
    onSurface = Color(0xFFF1F5F9),
    muted = Color(0xFF94A3B8),
    mutedBg = Color(0xFF243044),
    secondary = Color(0xFF243044),
    border = Color(0xFF2E3A4D),
    accentSoft = Color(0xFF1E3A4F),
    success = Color(0xFF34B354),
    successSoft = Color(0xFF163B22),
    warning = Color(0xFFFFC107),
    onWarning = Color(0xFFFFF8E1),
    warningSoft = Color(0xFF3D3210),
    danger = Color(0xFFE85A67),
    dangerSoft = Color(0xFF3D1A20),
    chartMissing = Color(0xFF8B95A5),
    sidebar = Color(0xFF0B1220),
)

val LocalSfColors = staticCompositionLocalOf { LightSfColors }

@Composable
@ReadOnlyComposable
fun sfColors(): SfColors = LocalSfColors.current

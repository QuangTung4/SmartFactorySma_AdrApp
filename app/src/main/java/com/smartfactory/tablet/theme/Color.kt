package com.smartfactory.tablet.theme

import androidx.compose.ui.graphics.Color

/**
 * Alias DESIGN.md — đọc [SfPaletteHolder] để theo light/dark.
 * Trong Composition vẫn có thể dùng [sfColors] nếu muốn tường minh.
 */
val Primary: Color get() = SfPaletteHolder.current.primary
val PrimaryGlow: Color get() = SfPaletteHolder.current.primaryGlow
val OnPrimary: Color get() = SfPaletteHolder.current.onPrimary
val Background: Color get() = SfPaletteHolder.current.background
val Surface: Color get() = SfPaletteHolder.current.surface
val OnSurface: Color get() = SfPaletteHolder.current.onSurface
val Muted: Color get() = SfPaletteHolder.current.muted
val MutedBg: Color get() = SfPaletteHolder.current.mutedBg
val Secondary: Color get() = SfPaletteHolder.current.secondary
val Border: Color get() = SfPaletteHolder.current.border
val AccentSoft: Color get() = SfPaletteHolder.current.accentSoft
val Success: Color get() = SfPaletteHolder.current.success
val SuccessSoft: Color get() = SfPaletteHolder.current.successSoft
val Warning: Color get() = SfPaletteHolder.current.warning
val OnWarning: Color get() = SfPaletteHolder.current.onWarning
val WarningSoft: Color get() = SfPaletteHolder.current.warningSoft
val Danger: Color get() = SfPaletteHolder.current.danger
val DangerSoft: Color get() = SfPaletteHolder.current.dangerSoft
val ChartMissing: Color get() = SfPaletteHolder.current.chartMissing
val Sidebar: Color get() = SfPaletteHolder.current.sidebar

package com.smartfactory.tablet.theme

/**
 * Palette hiện tại — [SmartFactoryTheme] gán khi đổi light/dark.
 * Các alias Color.kt đọc từ đây nên UI cũ dùng `Primary`/`Background`…
 * tự theo dark mode khi theme recomposes.
 */
object SfPaletteHolder {
    @Volatile
    var current: SfColors = LightSfColors
}

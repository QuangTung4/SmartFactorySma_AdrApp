package com.smartfactory.tablet.theme

/** Chế độ giao diện — lưu SharedPreferences. */
enum class ThemeMode {
    Light,
    Dark,
    System,
    ;

    companion object {
        fun fromStorage(raw: String?): ThemeMode =
            when (raw?.lowercase()) {
                "light" -> Light
                "dark" -> Dark
                else -> System
            }
    }

    fun toStorage(): String =
        when (this) {
            Light -> "light"
            Dark -> "dark"
            System -> "system"
        }

    fun next(): ThemeMode =
        when (this) {
            Light -> Dark
            Dark -> System
            System -> Light
        }
}

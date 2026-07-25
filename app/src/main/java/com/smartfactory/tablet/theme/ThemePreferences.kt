package com.smartfactory.tablet.theme

import android.content.Context

object ThemePreferences {
    private const val PREFS = "sf_theme"
    private const val KEY_MODE = "mode"

    fun load(context: Context): ThemeMode {
        val raw = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            .getString(KEY_MODE, ThemeMode.System.toStorage())
        return ThemeMode.fromStorage(raw)
    }

    fun save(context: Context, mode: ThemeMode) {
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            .edit()
            .putString(KEY_MODE, mode.toStorage())
            .apply()
    }
}

package com.smartfactory.tablet

import android.content.Intent
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.material3.Surface
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import com.smartfactory.tablet.navigation.SmartFactoryNav
import com.smartfactory.tablet.theme.LocalThemeController
import com.smartfactory.tablet.theme.SmartFactoryTheme
import com.smartfactory.tablet.theme.ThemeController
import com.smartfactory.tablet.theme.ThemePreferences
import com.smartfactory.tablet.theme.sfColors

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        setContent {
            var themeMode by remember { mutableStateOf(ThemePreferences.load(this)) }
            val controller = ThemeController(
                mode = themeMode,
                cycle = {
                    val next = themeMode.next()
                    themeMode = next
                    ThemePreferences.save(this, next)
                },
            )
            CompositionLocalProvider(LocalThemeController provides controller) {
                SmartFactoryTheme(mode = themeMode) {
                    val c = sfColors()
                    Surface(
                        modifier = Modifier.fillMaxSize(),
                        color = c.background,
                    ) {
                        SmartFactoryNav()
                    }
                }
            }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
    }
}

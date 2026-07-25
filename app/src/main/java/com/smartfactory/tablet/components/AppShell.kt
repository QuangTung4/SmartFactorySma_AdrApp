package com.smartfactory.tablet.components

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.automirrored.filled.Logout
import androidx.compose.material.icons.filled.Cloud
import androidx.compose.material.icons.filled.DarkMode
import androidx.compose.material.icons.filled.LightMode
import androidx.compose.material.icons.filled.SettingsBrightness
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.smartfactory.tablet.theme.HeaderHeight
import com.smartfactory.tablet.theme.LocalThemeController
import com.smartfactory.tablet.theme.ShapeMd
import com.smartfactory.tablet.theme.ThemeMode
import com.smartfactory.tablet.theme.sfColors

@Composable
fun AppShell(
    title: String,
    subtitle: String? = null,
    username: String,
    showBack: Boolean = false,
    onBack: (() -> Unit)? = null,
    onLogout: () -> Unit,
    footer: (@Composable RowScope.() -> Unit)? = null,
    content: @Composable () -> Unit,
) {
    val c = sfColors()
    val theme = LocalThemeController.current
    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(c.background),
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .height(HeaderHeight)
                .background(c.primary)
                .padding(horizontal = 12.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            if (showBack && onBack != null) {
                IconButton(onClick = onBack) {
                    Icon(
                        Icons.AutoMirrored.Filled.ArrowBack,
                        contentDescription = "Quay lại",
                        tint = c.onPrimary,
                    )
                }
            }
            Column(modifier = Modifier.weight(1f)) {
                Text(
                    text = title,
                    color = c.onPrimary,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    style = MaterialTheme.typography.titleLarge,
                )
                if (!subtitle.isNullOrBlank()) {
                    Text(
                        text = subtitle,
                        color = c.onPrimary.copy(alpha = 0.85f),
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        style = MaterialTheme.typography.bodyMedium,
                    )
                }
            }
            Box(
                modifier = Modifier
                    .clip(ShapeMd)
                    .background(c.success.copy(alpha = 0.28f))
                    .padding(horizontal = 10.dp, vertical = 6.dp),
            ) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    Icon(
                        Icons.Default.Cloud,
                        contentDescription = null,
                        tint = c.onPrimary,
                        modifier = Modifier.size(16.dp),
                    )
                    Text(
                        "Online",
                        color = c.onPrimary,
                        style = MaterialTheme.typography.labelMedium,
                    )
                }
            }
            IconButton(onClick = theme.cycle) {
                Icon(
                    when (theme.mode) {
                        ThemeMode.Light -> Icons.Default.LightMode
                        ThemeMode.Dark -> Icons.Default.DarkMode
                        ThemeMode.System -> Icons.Default.SettingsBrightness
                    },
                    contentDescription = "Đổi giao diện sáng/tối",
                    tint = c.onPrimary,
                )
            }
            Text(username, color = c.onPrimary, style = MaterialTheme.typography.labelLarge)
            IconButton(onClick = onLogout) {
                Icon(
                    Icons.AutoMirrored.Filled.Logout,
                    contentDescription = "Đăng xuất",
                    tint = c.onPrimary,
                )
            }
        }

        Box(
            modifier = Modifier
                .weight(1f)
                .fillMaxWidth(),
        ) {
            content()
        }

        if (footer != null) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .background(c.surface)
                    .padding(horizontal = 16.dp, vertical = 12.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(12.dp),
                content = footer,
            )
        }
    }
}

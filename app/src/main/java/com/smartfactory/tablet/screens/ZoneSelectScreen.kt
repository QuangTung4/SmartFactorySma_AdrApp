package com.smartfactory.tablet.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.Logout
import androidx.compose.material.icons.filled.Bolt
import androidx.compose.material.icons.filled.Build
import androidx.compose.material.icons.filled.Factory
import androidx.compose.material.icons.filled.LocalShipping
import androidx.compose.material.icons.filled.Shield
import androidx.compose.material.icons.filled.Verified
import androidx.compose.material3.Button
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.unit.dp
import com.smartfactory.tablet.data.AuthUser
import com.smartfactory.tablet.data.Zone
import com.smartfactory.tablet.theme.Background
import com.smartfactory.tablet.theme.Border
import com.smartfactory.tablet.theme.Muted
import com.smartfactory.tablet.theme.OnSurface
import com.smartfactory.tablet.theme.Primary
import com.smartfactory.tablet.theme.Surface

@Composable
fun ZoneSelectScreen(
    user: AuthUser,
    zones: List<Zone>,
    onSelectZone: (Zone) -> Unit,
    onLogout: () -> Unit,
) {
    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(Background)
            .padding(20.dp),
    ) {
        Box(modifier = Modifier.fillMaxWidth()) {
            OutlinedButton(
                onClick = onLogout,
                modifier = Modifier.align(Alignment.TopEnd),
            ) {
                Icon(
                    Icons.AutoMirrored.Filled.Logout,
                    contentDescription = null,
                    modifier = Modifier.size(16.dp),
                )
                Text("  ${user.username}")
            }
        }

        Column(
            modifier = Modifier
                .weight(1f)
                .fillMaxWidth(),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            Text(
                "SmartFactory Check & Chat",
                color = Primary,
                style = MaterialTheme.typography.labelLarge,
                modifier = Modifier.padding(top = 12.dp),
            )
            Text(
                "Chọn bộ phận làm việc",
                style = MaterialTheme.typography.headlineMedium,
                color = OnSurface,
                modifier = Modifier.padding(top = 8.dp),
            )
            Text(
                "Đăng nhập: ${user.username}" +
                    (user.zoneName?.let { " · Bộ phận mặc định: $it" } ?: ""),
                style = MaterialTheme.typography.bodyMedium,
                color = Muted,
                modifier = Modifier.padding(top = 6.dp, bottom = 12.dp),
            )

            if (user.zoneId != null && user.zoneName != null) {
                Button(
                    onClick = {
                        zones.find { it.id == user.zoneId }?.let(onSelectZone)
                    },
                    modifier = Modifier.padding(bottom = 16.dp),
                ) {
                    Text("Vào ${user.zoneName}")
                }
            }

            LazyVerticalGrid(
                columns = GridCells.Adaptive(minSize = 200.dp),
                contentPadding = PaddingValues(bottom = 24.dp),
                verticalArrangement = Arrangement.spacedBy(14.dp),
                horizontalArrangement = Arrangement.spacedBy(14.dp),
                modifier = Modifier.fillMaxSize(),
            ) {
                items(zones, key = { it.id }) { zone ->
                    ZoneCard(
                        zone = zone,
                        assigned = user.zoneId == zone.id,
                        onClick = { onSelectZone(zone) },
                    )
                }
            }
        }
    }
}

@Composable
private fun ZoneCard(zone: Zone, assigned: Boolean, onClick: () -> Unit) {
    val shape = RoundedCornerShape(18.dp)
    val accent = Color(zone.colorArgb)
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clip(shape)
            .background(Surface)
            .border(
                width = 2.dp,
                color = if (assigned) Primary else Border,
                shape = shape,
            )
            .clickable(onClick = onClick)
            .padding(20.dp),
    ) {
        if (assigned) {
            Text("GÁN SẴN", color = Primary, style = MaterialTheme.typography.labelSmall)
        }
        Box(
            modifier = Modifier
                .padding(top = 4.dp)
                .size(56.dp)
                .clip(RoundedCornerShape(14.dp))
                .background(accent.copy(alpha = 0.15f)),
            contentAlignment = Alignment.Center,
        ) {
            Icon(
                zoneIcon(zone.icon),
                contentDescription = null,
                tint = accent,
                modifier = Modifier.size(28.dp),
            )
        }
        Text(
            zone.name,
            style = MaterialTheme.typography.titleLarge,
            color = OnSurface,
            modifier = Modifier.padding(top = 14.dp),
        )
        Text(zone.code, style = MaterialTheme.typography.labelSmall, color = Muted)
    }
}

private fun zoneIcon(name: String): ImageVector = when (name) {
    "Factory" -> Icons.Default.Factory
    "Wrench" -> Icons.Default.Build
    "Zap" -> Icons.Default.Bolt
    "Badge" -> Icons.Default.Verified
    "Shield" -> Icons.Default.Shield
    "Forklift" -> Icons.Default.LocalShipping
    else -> Icons.Default.Factory
}

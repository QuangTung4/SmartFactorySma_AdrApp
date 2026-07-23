package com.smartfactory.tablet.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.GridItemSpan
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.EditNote
import androidx.compose.material.icons.filled.Place
import androidx.compose.material.icons.filled.QrCodeScanner
import androidx.compose.material.icons.filled.RadioButtonUnchecked
import androidx.compose.material.icons.filled.Warning
import androidx.compose.material3.FloatingActionButton
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.unit.dp
import com.smartfactory.tablet.data.AppSession
import com.smartfactory.tablet.data.Device
import com.smartfactory.tablet.data.DeviceWorkStatus
import com.smartfactory.tablet.session.AppViewModel
import com.smartfactory.tablet.components.AppShell
import com.smartfactory.tablet.components.ShiftBanner
import com.smartfactory.tablet.theme.Danger
import com.smartfactory.tablet.theme.DangerSoft
import com.smartfactory.tablet.theme.Muted
import com.smartfactory.tablet.theme.OnPrimary
import com.smartfactory.tablet.theme.OnSurface
import com.smartfactory.tablet.theme.Primary
import com.smartfactory.tablet.theme.Success
import com.smartfactory.tablet.theme.SuccessSoft
import com.smartfactory.tablet.theme.Surface
import com.smartfactory.tablet.theme.Warning
import com.smartfactory.tablet.theme.WarningSoft

@Composable
fun DashboardScreen(
    session: AppSession,
    viewModel: AppViewModel,
    onBack: () -> Unit,
    onLogout: () -> Unit,
    onOpenDevice: (String) -> Unit,
    onQrMock: () -> Unit,
) {
    LaunchedEffect(session.selectedZoneId) {
        if (session.selectedZoneId != null) viewModel.refreshDashboard()
    }

    val devices = viewModel.devicesForSelectedZone()
    val enriched = devices.map { d -> d to viewModel.deviceState(d.id) }
    val submitted = enriched.count { it.second.status == DeviceWorkStatus.Submitted }
    val draft = enriched.count { it.second.status == DeviceWorkStatus.Draft }
    val todo = enriched.count { it.second.status == DeviceWorkStatus.Todo }
    val missed = enriched.count { it.second.status == DeviceWorkStatus.Missed }
    val total = enriched.size

    Box(modifier = Modifier.fillMaxSize()) {
        AppShell(
            title = session.selectedZoneName ?: "Zone",
            subtitle = "${session.shiftLabel} · ${session.sessionDate} · SmartFactory",
            username = session.user?.username ?: "tablet",
            showBack = true,
            onBack = onBack,
            onLogout = onLogout,
            footer = {
                Column(modifier = Modifier.weight(1f)) {
                    Text(
                        "$submitted/$total thiết bị đã gửi",
                        style = MaterialTheme.typography.titleMedium,
                        color = OnSurface,
                    )
                    Text(
                        "$draft đang làm · $todo chưa làm" +
                            if (missed > 0) " · $missed MISSING" else "",
                        style = MaterialTheme.typography.bodyMedium,
                        color = Muted,
                    )
                }
                Box(
                    modifier = Modifier
                        .weight(1f)
                        .height(8.dp)
                        .clip(RoundedCornerShape(999.dp))
                        .background(Color(0xFFE8EEF3)),
                ) {
                    Box(
                        modifier = Modifier
                            .fillMaxWidth(if (total == 0) 0f else submitted.toFloat() / total)
                            .height(8.dp)
                            .background(Success),
                    )
                }
            },
        ) {
            LazyVerticalGrid(
                columns = GridCells.Adaptive(minSize = 280.dp),
                contentPadding = PaddingValues(16.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp),
                horizontalArrangement = Arrangement.spacedBy(12.dp),
                modifier = Modifier
                    .fillMaxSize()
                    .padding(bottom = 72.dp),
            ) {
                item(span = { GridItemSpan(maxLineSpan) }) {
                    ShiftBanner(
                        shiftLabel = session.shiftLabel,
                        sessionDate = session.sessionDate,
                        canSubmit = session.canSubmit,
                    )
                }
                item(span = { GridItemSpan(maxLineSpan) }) {
                    Row(
                        horizontalArrangement = Arrangement.spacedBy(10.dp),
                        modifier = Modifier.fillMaxWidth(),
                    ) {
                        StatCard("Đã gửi", submitted, SuccessSoft, Success, Modifier.weight(1f))
                        StatCard("Đang làm", draft, WarningSoft, Warning, Modifier.weight(1f))
                        StatCard("Chưa làm", todo, Surface, OnSurface, Modifier.weight(1f))
                        StatCard("MISSING", missed, DangerSoft, Danger, Modifier.weight(1f))
                    }
                }
                item(span = { GridItemSpan(maxLineSpan) }) {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(top = 4.dp),
                        horizontalArrangement = Arrangement.SpaceBetween,
                    ) {
                        Text(
                            "Thiết bị cần kiểm tra",
                            style = MaterialTheme.typography.titleLarge,
                            color = OnSurface,
                        )
                        Text("$total máy", style = MaterialTheme.typography.bodyMedium, color = Muted)
                    }
                }
                items(enriched, key = { it.first.id }) { (device, state) ->
                    DeviceCard(
                        device = device,
                        status = state.status,
                        lastCheck = state.lastCheck,
                        progress = state.progress,
                        onClick = { onOpenDevice(device.id) },
                    )
                }
            }
        }

        FloatingActionButton(
            onClick = onQrMock,
            containerColor = Primary,
            contentColor = OnPrimary,
            shape = CircleShape,
            modifier = Modifier
                .align(Alignment.BottomEnd)
                .padding(end = 24.dp, bottom = 100.dp)
                .size(64.dp),
        ) {
            Icon(
                Icons.Default.QrCodeScanner,
                contentDescription = "Quét QR",
                modifier = Modifier.size(28.dp),
            )
        }
    }
}

@Composable
private fun StatCard(
    label: String,
    value: Int,
    bg: Color,
    fg: Color,
    modifier: Modifier = Modifier,
) {
    Column(
        modifier = modifier
            .clip(RoundedCornerShape(12.dp))
            .background(bg)
            .border(2.dp, fg.copy(alpha = 0.25f), RoundedCornerShape(12.dp))
            .padding(12.dp),
    ) {
        Text("$value", style = MaterialTheme.typography.headlineMedium, color = fg)
        Text(label, style = MaterialTheme.typography.bodyMedium, color = fg.copy(alpha = 0.85f))
    }
}

@Composable
private fun DeviceCard(
    device: Device,
    status: DeviceWorkStatus,
    lastCheck: String?,
    progress: Int,
    onClick: () -> Unit,
) {
    val ui = statusUi(status)
    val shape = RoundedCornerShape(18.dp)
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clip(shape)
            .background(ui.bg)
            .border(2.dp, ui.tint.copy(alpha = 0.35f), shape)
            .clickable(onClick = onClick)
            .padding(16.dp),
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
        ) {
            Column(modifier = Modifier.weight(1f)) {
                Text(device.code, style = MaterialTheme.typography.labelSmall, color = Muted)
                Text(device.name, style = MaterialTheme.typography.titleLarge, color = OnSurface)
            }
            Icon(ui.icon, contentDescription = null, tint = ui.tint, modifier = Modifier.size(24.dp))
        }
        Row(
            modifier = Modifier.padding(top = 10.dp),
            horizontalArrangement = Arrangement.spacedBy(12.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Icon(Icons.Default.Place, contentDescription = null, tint = Muted, modifier = Modifier.size(14.dp))
            Text(device.location, style = MaterialTheme.typography.bodyMedium, color = Muted)
            if (lastCheck != null) {
                Text("· $lastCheck", style = MaterialTheme.typography.bodyMedium, color = Muted)
            }
        }
        if (status == DeviceWorkStatus.Draft) {
            Box(
                modifier = Modifier
                    .padding(top = 10.dp)
                    .fillMaxWidth()
                    .height(6.dp)
                    .clip(RoundedCornerShape(999.dp))
                    .background(Warning.copy(alpha = 0.2f)),
            ) {
                Box(
                    modifier = Modifier
                        .fillMaxWidth(progress / 100f)
                        .height(6.dp)
                        .background(Warning),
                )
            }
        }
        Box(
            modifier = Modifier
                .padding(top = 12.dp)
                .clip(RoundedCornerShape(999.dp))
                .background(ui.tint.copy(alpha = 0.15f))
                .padding(horizontal = 10.dp, vertical = 5.dp),
        ) {
            Text(ui.label, color = ui.tint, style = MaterialTheme.typography.labelLarge)
        }
    }
}

private data class StatusUi(
    val label: String,
    val icon: ImageVector,
    val tint: Color,
    val bg: Color,
)

private fun statusUi(status: DeviceWorkStatus): StatusUi = when (status) {
    DeviceWorkStatus.Todo -> StatusUi("Chưa làm", Icons.Default.RadioButtonUnchecked, Muted, Surface)
    DeviceWorkStatus.Draft -> StatusUi("Đang làm dở", Icons.Default.EditNote, Warning, WarningSoft)
    DeviceWorkStatus.Submitted -> StatusUi("Đã gửi", Icons.Default.CheckCircle, Success, SuccessSoft)
    DeviceWorkStatus.Missed -> StatusUi("MISSING", Icons.Default.Warning, Danger, DangerSoft)
}

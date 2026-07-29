package com.smartfactory.tablet.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.GridItemSpan
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.EditNote
import androidx.compose.material.icons.filled.Forum
import androidx.compose.material.icons.filled.Place
import androidx.compose.material.icons.filled.RadioButtonUnchecked
import androidx.compose.material.icons.filled.Warning
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.unit.dp
import com.smartfactory.tablet.components.AppShell
import com.smartfactory.tablet.components.ShiftBanner
import com.smartfactory.tablet.data.AppSession
import com.smartfactory.tablet.data.ContentLabels
import com.smartfactory.tablet.data.Device
import com.smartfactory.tablet.data.DeviceSessionState
import com.smartfactory.tablet.data.DeviceWorkStatus
import com.smartfactory.tablet.data.UserType
import com.smartfactory.tablet.session.AppViewModel
import com.smartfactory.tablet.theme.Danger
import com.smartfactory.tablet.theme.DangerSoft
import com.smartfactory.tablet.theme.Muted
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
    onOpenIncidents: () -> Unit,
    onOpenChatForDevice: (String) -> Unit,
    onOpenCheckerSummary: () -> Unit = {},
    onOpenCheckerVault: () -> Unit = {},
) {
    LaunchedEffect(session.selectedZoneId) {
        if (session.selectedZoneId != null) viewModel.refreshDashboard()
    }

    val devices = viewModel.devicesForSelectedZone()
    val enriched = devices.map { d -> d to viewModel.deviceState(d.id) }
    val okCount = enriched.count { it.second.checkStatus.equals("OK", true) }
    val ngCount = enriched.count { it.second.checkStatus.equals("NG", true) }
    val draft = enriched.count { it.second.status == DeviceWorkStatus.Draft }
    val todo = enriched.count { it.second.status == DeviceWorkStatus.Todo }
    val missed = enriched.count {
        it.second.status == DeviceWorkStatus.Missed ||
            it.second.checkStatus.equals("MISSING", true)
    }
    val done = okCount + ngCount
    val total = enriched.size
    val zoneTitle = ContentLabels.zone(session.selectedZoneCode, session.selectedZoneName)

    AppShell(
        title = zoneTitle,
        subtitle = "${session.shiftLabel} · ${session.sessionDate}",
        username = ContentLabels.tablet(session.user?.username),
        showBack = true,
        onBack = onBack,
        onLogout = onLogout,
        footer = {
            Column(modifier = Modifier.weight(1f)) {
                Text(
                    "$done/$total thiết bị đã kiểm",
                    style = MaterialTheme.typography.titleMedium,
                    color = OnSurface,
                )
                Text(
                    buildString {
                        append("$todo chưa kiểm")
                        if (draft > 0) append(" · $draft đang làm dở")
                        if (missed > 0) append(" · $missed quá hạn")
                        if (ngCount > 0) append(" · $ngCount NG")
                    },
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
                        .fillMaxWidth(if (total == 0) 0f else done.toFloat() / total)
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
            modifier = Modifier.fillMaxSize(),
        ) {
            item(span = { GridItemSpan(maxLineSpan) }) {
                val name = ContentLabels.tablet(session.user?.username)
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(12.dp))
                        .background(Primary.copy(alpha = 0.08f))
                        .border(1.dp, Primary.copy(alpha = 0.2f), RoundedCornerShape(12.dp))
                        .padding(14.dp),
                ) {
                    Text(
                        "Xin chào $name",
                        style = MaterialTheme.typography.titleLarge,
                        color = OnSurface,
                    )
                    Text(
                        "Hôm nay · $todo công việc · $ngCount cảnh báo · ${todo + draft} thiết bị cần kiểm tra",
                        style = MaterialTheme.typography.bodyMedium,
                        color = Muted,
                        modifier = Modifier.padding(top = 4.dp),
                    )
                }
            }
            item(span = { GridItemSpan(maxLineSpan) }) {
                ShiftBanner(
                    shiftLabel = session.shiftLabel,
                    sessionDate = session.sessionDate,
                    canSubmit = session.canSubmit,
                    formOpenTime = session.formOpenTime,
                    formDeadlineTime = session.formDeadlineTime,
                )
            }
            item(span = { GridItemSpan(maxLineSpan) }) {
                Row(
                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    StatCard("OK", okCount, SuccessSoft, Success, Modifier.weight(1f))
                    StatCard("NG", ngCount, DangerSoft, Danger, Modifier.weight(1f))
                    StatCard("Chưa kiểm", todo + draft, WarningSoft, Warning, Modifier.weight(1f))
                    StatCard("Quá hạn", missed, Surface, OnSurface, Modifier.weight(1f))
                }
            }
            if (session.user?.userType == UserType.Checker) {
                item(span = { GridItemSpan(maxLineSpan) }) {
                    Row(
                        horizontalArrangement = Arrangement.spacedBy(10.dp),
                        modifier = Modifier.fillMaxWidth(),
                    ) {
                        CheckerReportEntryCard(
                            title = "Tổng hợp ca / ngày / tháng",
                            subtitle = "Xem số liệu → Xuất PDF hoặc Gửi CEO",
                            modifier = Modifier
                                .weight(1f)
                                .clickable(onClick = onOpenCheckerSummary),
                        )
                        CheckerReportEntryCard(
                            title = "Kho PDF đã xuất / gửi",
                            subtitle = "Mở lại file đã lưu trên server",
                            modifier = Modifier
                                .weight(1f)
                                .clickable(onClick = onOpenCheckerVault),
                        )
                    }
                }
            }
            item(span = { GridItemSpan(maxLineSpan) }) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(top = 4.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(
                        "Thiết bị cần kiểm tra",
                        style = MaterialTheme.typography.titleLarge,
                        color = OnSurface,
                    )
                    TextButton(onClick = onOpenIncidents) {
                        Icon(
                            Icons.Default.Forum,
                            contentDescription = null,
                            modifier = Modifier.size(18.dp),
                        )
                        Text("  Chat sự cố")
                    }
                }
            }
            items(enriched, key = { it.first.id }) { (device, state) ->
                DeviceCard(
                    device = device,
                    state = state,
                    onClick = {
                        if (state.checkStatus.equals("NG", true)) {
                            onOpenChatForDevice(device.id)
                        } else {
                            onOpenDevice(device.id)
                        }
                    },
                )
            }
        }
    }
}

@Composable
private fun CheckerReportEntryCard(
    title: String,
    subtitle: String,
    modifier: Modifier = Modifier,
) {
    Column(
        modifier = modifier
            .clip(RoundedCornerShape(12.dp))
            .background(Primary.copy(alpha = 0.08f))
            .border(1.dp, Primary.copy(alpha = 0.25f), RoundedCornerShape(12.dp))
            .padding(14.dp),
        verticalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        Text(title, style = MaterialTheme.typography.titleMedium, color = Primary)
        Text(subtitle, style = MaterialTheme.typography.bodySmall, color = Muted)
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
    state: DeviceSessionState,
    onClick: () -> Unit,
) {
    val ui = statusUi(state)
    val shape = RoundedCornerShape(18.dp)
    val isNg = state.checkStatus.equals("NG", true)
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .height(168.dp)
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
            if (state.lastCheck != null) {
                Text("· ${state.lastCheck}", style = MaterialTheme.typography.bodyMedium, color = Muted)
            }
        }
        if (state.checkedBy.isNotBlank() &&
            (state.checkStatus.equals("OK", true) || state.checkStatus.equals("NG", true))
        ) {
            Text(
                "CheckedBy: ${state.checkedBy}",
                style = MaterialTheme.typography.bodySmall,
                color = Muted,
                modifier = Modifier.padding(top = 6.dp),
            )
        }
        if (state.status == DeviceWorkStatus.Draft) {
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
                        .fillMaxWidth(state.progress / 100f)
                        .height(6.dp)
                        .background(Warning),
                )
            }
        }
        Spacer(modifier = Modifier.weight(1f))
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Box(
                modifier = Modifier
                    .clip(RoundedCornerShape(999.dp))
                    .background(ui.tint.copy(alpha = 0.15f))
                    .padding(horizontal = 10.dp, vertical = 5.dp),
            ) {
                Text(ui.label, color = ui.tint, style = MaterialTheme.typography.labelLarge)
            }
            if (isNg) {
                Text(
                    "Mở chat với Web →",
                    color = Primary,
                    style = MaterialTheme.typography.labelLarge,
                )
            }
        }
    }
}

private data class StatusUi(
    val label: String,
    val icon: ImageVector,
    val tint: Color,
    val bg: Color,
)

private fun statusUi(state: DeviceSessionState): StatusUi {
    val label = ContentLabels.checkStatus(state.checkStatus, state.status)
    return when {
        state.checkStatus.equals("OK", true) ->
            StatusUi(label, Icons.Default.CheckCircle, Success, SuccessSoft)
        state.checkStatus.equals("NG", true) ->
            StatusUi(label, Icons.Default.Warning, Danger, DangerSoft)
        state.checkStatus.equals("MISSING", true) || state.status == DeviceWorkStatus.Missed ->
            StatusUi(label, Icons.Default.Warning, Danger, DangerSoft)
        state.status == DeviceWorkStatus.Draft ->
            StatusUi(label, Icons.Default.EditNote, Warning, WarningSoft)
        else ->
            StatusUi(label, Icons.Default.RadioButtonUnchecked, Muted, Surface)
    }
}

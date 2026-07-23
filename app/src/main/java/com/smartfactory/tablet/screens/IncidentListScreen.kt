package com.smartfactory.tablet.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.unit.dp
import com.smartfactory.tablet.components.AppShell
import com.smartfactory.tablet.data.AppSession
import com.smartfactory.tablet.data.ContentLabels
import com.smartfactory.tablet.data.IncidentSummary
import com.smartfactory.tablet.session.AppViewModel
import com.smartfactory.tablet.theme.Border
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
fun IncidentListScreen(
    session: AppSession,
    viewModel: AppViewModel,
    onBack: () -> Unit,
    onLogout: () -> Unit,
    onOpenChat: (String) -> Unit,
) {
    LaunchedEffect(session.selectedZoneId) {
        viewModel.refreshIncidents()
    }

    val zoneTitle = ContentLabels.zone(session.selectedZoneCode, session.selectedZoneName)
    val openCount = session.incidents.count { it.incidentStatus != "resolved" }

    AppShell(
        title = "Chat sự cố",
        subtitle = "$zoneTitle · $openCount đang mở · đồng bộ Web",
        username = ContentLabels.tablet(session.user?.username),
        showBack = true,
        onBack = onBack,
        onLogout = onLogout,
    ) {
        if (session.incidents.isEmpty()) {
            Column(
                modifier = Modifier
                    .fillMaxSize()
                    .padding(24.dp),
                verticalArrangement = Arrangement.Center,
            ) {
                Text(
                    "Chưa có sự cố NG trong bộ phận này.",
                    style = MaterialTheme.typography.titleMedium,
                    color = Muted,
                )
                Text(
                    "Khi gửi checklist NG, phòng chat sẽ tạo tự động và hiện trên Web Quản lý.",
                    style = MaterialTheme.typography.bodyMedium,
                    color = Muted,
                    modifier = Modifier.padding(top = 8.dp),
                )
            }
        } else {
            LazyColumn(
                contentPadding = PaddingValues(16.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp),
                modifier = Modifier.fillMaxSize(),
            ) {
                items(session.incidents, key = { it.incidentId }) { inc ->
                    IncidentRow(inc) { onOpenChat(inc.incidentId) }
                }
            }
        }
    }
}

@Composable
private fun IncidentRow(inc: IncidentSummary, onClick: () -> Unit) {
    val statusUi = when (inc.incidentStatus) {
        "resolved" -> Triple("Đã sửa xong", Success, SuccessSoft)
        "processing" -> Triple("Đang xử lý", Warning, WarningSoft)
        else -> Triple("Chờ xử lý", Danger, DangerSoft)
    }
    val shape = RoundedCornerShape(16.dp)
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clip(shape)
            .background(Surface)
            .border(2.dp, Border, shape)
            .clickable(onClick = onClick)
            .padding(16.dp),
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
        ) {
            Column(modifier = Modifier.weight(1f)) {
                Text(inc.deviceCode, style = MaterialTheme.typography.labelSmall, color = Muted)
                Text(inc.deviceName, style = MaterialTheme.typography.titleLarge, color = OnSurface)
            }
            Text(
                statusUi.first,
                color = statusUi.second,
                style = MaterialTheme.typography.labelLarge,
                modifier = Modifier
                    .clip(RoundedCornerShape(999.dp))
                    .background(statusUi.third)
                    .padding(horizontal = 10.dp, vertical = 4.dp),
            )
        }
        Text(
            listOfNotNull(inc.zoneName, inc.shiftLabel, inc.sessionDate).joinToString(" · "),
            style = MaterialTheme.typography.bodyMedium,
            color = Muted,
            modifier = Modifier.padding(top = 6.dp),
        )
        if (!inc.reason.isNullOrBlank()) {
            Text(
                inc.reason,
                style = MaterialTheme.typography.bodyMedium,
                color = OnSurface,
                maxLines = 2,
                modifier = Modifier.padding(top = 8.dp),
            )
        }
        Text(
            inc.lastMessage?.let { "Chat: $it" }
                ?: if (inc.chatLocked) "Chat đã khóa" else "Chưa có tin nhắn — mở để chat với quản lý",
            style = MaterialTheme.typography.bodySmall,
            color = if (inc.chatLocked) Muted else Primary,
            modifier = Modifier.padding(top = 10.dp),
        )
    }
}

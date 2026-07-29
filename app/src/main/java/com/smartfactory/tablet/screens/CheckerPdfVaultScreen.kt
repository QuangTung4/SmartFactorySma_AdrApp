package com.smartfactory.tablet.screens

import android.content.Intent
import android.net.Uri
import androidx.compose.foundation.background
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
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import com.smartfactory.tablet.components.AppShell
import com.smartfactory.tablet.data.ApiClient
import com.smartfactory.tablet.data.AppSession
import com.smartfactory.tablet.data.ContentLabels
import com.smartfactory.tablet.data.ReportDocumentItem
import com.smartfactory.tablet.data.UserType
import com.smartfactory.tablet.session.AppViewModel
import com.smartfactory.tablet.theme.Muted
import com.smartfactory.tablet.theme.OnSurface
import com.smartfactory.tablet.theme.Primary
import com.smartfactory.tablet.theme.Success
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.time.LocalDate

@Composable
fun CheckerPdfVaultScreen(
    session: AppSession,
    viewModel: AppViewModel,
    onBack: () -> Unit,
    onLogout: () -> Unit,
) {
    val user = session.user
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val today = remember { LocalDate.now() }
    var loading by remember { mutableStateOf(true) }
    var rows by remember { mutableStateOf<List<ReportDocumentItem>>(emptyList()) }
    var periodKind by remember { mutableStateOf("ALL") }
    var direction by remember { mutableStateOf("ALL") }
    var shiftCode by remember { mutableStateOf("ALL") }
    var zoneCode by remember { mutableStateOf("ALL") }
    var monthValue by remember { mutableStateOf(today.monthValue) }
    var yearValue by remember { mutableStateOf(today.year) }

    fun load() {
        val uid = user?.userId ?: return
        loading = true
        scope.launch {
            try {
                rows = withContext(Dispatchers.IO) {
                    ApiClient.checkerReportDocuments(
                        uid,
                        periodKind = periodKind,
                        year = yearValue,
                        month = if (periodKind == "month") monthValue else null,
                        shiftCode = shiftCode,
                        zoneCode = zoneCode,
                        direction = direction,
                    )
                }
            } catch (e: Exception) {
                viewModel.showToast(e.message ?: "Không tải được kho PDF")
            } finally {
                loading = false
            }
        }
    }

    LaunchedEffect(user?.userId, periodKind, direction, shiftCode, zoneCode, monthValue, yearValue) {
        if (user?.userType == UserType.Checker) load()
    }

    AppShell(
        title = "Kho PDF · Checker",
        subtitle = "File đã xuất và đã gửi CEO",
        username = ContentLabels.tablet(user?.username),
        showBack = true,
        onBack = onBack,
        onLogout = onLogout,
    ) {
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                listOf(
                    "ALL" to "Tất cả",
                    "exported" to "Đã xuất",
                    "sent" to "Đã gửi CEO",
                ).forEach { (key, label) ->
                    OutlinedButton(onClick = { direction = key }) { Text(label) }
                }
            }
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                listOf("ALL" to "Mọi kỳ", "day" to "Ngày", "month" to "Tháng", "year" to "Năm").forEach { (key, label) ->
                    OutlinedButton(onClick = { periodKind = key }) { Text(label) }
                }
            }
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                listOf("ALL", "DAY", "NIGHT").forEach { key ->
                    OutlinedButton(onClick = { shiftCode = key }) { Text(key) }
                }
            }
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedButton(onClick = { zoneCode = "ALL" }) { Text("Mọi bộ phận") }
                if (!session.selectedZoneCode.isNullOrBlank()) {
                    OutlinedButton(onClick = { zoneCode = session.selectedZoneCode!! }) {
                        Text(session.selectedZoneCode!!)
                    }
                }
            }
            if (periodKind == "month") {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedButton(onClick = {
                        if (monthValue == 1) {
                            monthValue = 12
                            yearValue -= 1
                        } else {
                            monthValue -= 1
                        }
                    }) { Text("Tháng -") }
                    Text(String.format("%02d/%04d", monthValue, yearValue), color = OnSurface)
                    OutlinedButton(onClick = {
                        if (monthValue == 12) {
                            monthValue = 1
                            yearValue += 1
                        } else {
                            monthValue += 1
                        }
                    }) { Text("Tháng +") }
                }
            } else if (periodKind == "year") {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedButton(onClick = { yearValue -= 1 }) { Text("Năm -") }
                    Text(yearValue.toString(), color = OnSurface)
                    OutlinedButton(onClick = { yearValue += 1 }) { Text("Năm +") }
                }
            }
            OutlinedButton(onClick = { load() }, enabled = !loading) {
                Text(if (loading) "Đang tải…" else "Tải lại")
            }
            if (!loading && rows.isEmpty()) {
                Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Text("Chưa có file trong kho", color = OnSurface, style = MaterialTheme.typography.titleMedium)
                    Text(
                        "Vào Tổng hợp → chọn ca/ngày/tháng/năm → Xuất PDF (lưu kho) hoặc Gửi PDF → CEO. File sẽ xuất hiện tại đây.",
                        color = Muted,
                        style = MaterialTheme.typography.bodyMedium,
                    )
                }
            }
            LazyColumn(
                verticalArrangement = Arrangement.spacedBy(8.dp),
                contentPadding = PaddingValues(bottom = 24.dp),
                modifier = Modifier.fillMaxSize(),
            ) {
                items(rows) { doc ->
                    Column(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(10.dp))
                            .background(MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.45f))
                            .padding(12.dp),
                        verticalArrangement = Arrangement.spacedBy(6.dp),
                    ) {
                        Text(doc.fileName, style = MaterialTheme.typography.titleMedium, color = OnSurface)
                        Text(
                            directionLabel(doc.direction),
                            style = MaterialTheme.typography.labelLarge,
                            color = if (doc.direction.equals("sent", true)) Success else Primary,
                        )
                        Text(
                            listOfNotNull(
                                doc.periodLabel,
                                doc.shiftCode,
                                doc.zoneCodes,
                                doc.createdAt?.take(19),
                            ).joinToString(" · "),
                            style = MaterialTheme.typography.bodySmall,
                            color = Muted,
                        )
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            OutlinedButton(
                                onClick = {
                                    val uid = user?.userId ?: return@OutlinedButton
                                    val uri = Uri.parse(ApiClient.checkerReportFileUrl(doc.documentId, uid))
                                    context.startActivity(Intent(Intent.ACTION_VIEW, uri))
                                },
                            ) {
                                Text("Mở")
                            }
                        }
                    }
                }
            }
        }
    }
}

private fun directionLabel(direction: String): String = when (direction.lowercase()) {
    "exported" -> "Đã xuất (lưu kho)"
    "sent" -> "Đã gửi CEO"
    "received" -> "Nhận từ hệ thống"
    else -> direction
}

package com.smartfactory.tablet.screens

import androidx.compose.foundation.background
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
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.FilterChip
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
import com.smartfactory.tablet.data.ApiException
import com.smartfactory.tablet.data.AppSession
import com.smartfactory.tablet.data.CheckerPdfHelper
import com.smartfactory.tablet.data.CheckerSummaryResponse
import com.smartfactory.tablet.data.ContentLabels
import com.smartfactory.tablet.data.UserType
import com.smartfactory.tablet.session.AppViewModel
import com.smartfactory.tablet.theme.Danger
import com.smartfactory.tablet.theme.Muted
import com.smartfactory.tablet.theme.OnSurface
import com.smartfactory.tablet.theme.Success
import com.smartfactory.tablet.theme.Warning
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.File
import java.time.LocalDate
import java.time.format.DateTimeFormatter

@Composable
fun CheckerDailySummaryScreen(
    session: AppSession,
    viewModel: AppViewModel,
    onBack: () -> Unit,
    onLogout: () -> Unit,
    onOpenVault: () -> Unit,
) {
    val user = session.user
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val today = remember { LocalDate.now() }
    var periodMode by remember { mutableStateOf("day") }
    var shiftFilter by remember { mutableStateOf("ALL") }
    var useAllZones by remember { mutableStateOf(true) }
    var dateStr by remember {
        mutableStateOf(session.sessionDate.ifBlank {
            LocalDate.now().format(DateTimeFormatter.ISO_LOCAL_DATE)
        })
    }
    var monthValue by remember { mutableStateOf(today.monthValue) }
    var yearValue by remember { mutableStateOf(today.year) }
    var loading by remember { mutableStateOf(true) }
    var exporting by remember { mutableStateOf(false) }
    var sending by remember { mutableStateOf(false) }
    var data by remember { mutableStateOf<CheckerSummaryResponse?>(null) }

    fun load() {
        val uid = user?.userId ?: return
        loading = true
        scope.launch {
            try {
                val zoneId = if (useAllZones) null else session.selectedZoneId
                val result = withContext(Dispatchers.IO) {
                    ApiClient.checkerSummary(
                        userId = uid,
                        mode = periodMode,
                        date = dateStr,
                        month = monthValue,
                        year = yearValue,
                        shift = shiftFilter,
                        zoneId = zoneId,
                    )
                }
                data = result
            } catch (e: Exception) {
                viewModel.showToast(e.message ?: "Không tải được tổng hợp")
            } finally {
                loading = false
            }
        }
    }

    LaunchedEffect(
        user?.userId,
        periodMode,
        dateStr,
        monthValue,
        yearValue,
        shiftFilter,
        useAllZones,
        session.selectedZoneId,
    ) {
        if (user?.userType == UserType.Checker) load()
    }

    val periodLabel =
        when (periodMode) {
            "month" -> String.format("%02d/%04d", monthValue, yearValue)
            "year" -> yearValue.toString()
            else -> dateStr
        }

    AppShell(
        title = "Tổng hợp & báo cáo",
        subtitle = "$periodLabel · pass 2 · lưu kho PDF",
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
                listOf("day" to "Ngày", "month" to "Tháng", "year" to "Năm").forEach { (key, label) ->
                    FilterChip(
                        selected = periodMode == key,
                        onClick = { periodMode = key },
                        label = { Text(label) },
                    )
                }
            }
            if (periodMode == "day") {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedButton(onClick = {
                        dateStr = LocalDate.parse(dateStr).minusDays(1).format(DateTimeFormatter.ISO_LOCAL_DATE)
                    }) { Text("-1 ngày") }
                    OutlinedButton(onClick = {
                        dateStr = LocalDate.parse(dateStr).plusDays(1).format(DateTimeFormatter.ISO_LOCAL_DATE)
                    }) { Text("+1 ngày") }
                }
            } else if (periodMode == "month") {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedButton(onClick = {
                        monthValue = if (monthValue == 1) 12 else monthValue - 1
                        if (monthValue == 1) yearValue -= 1
                    }) { Text("Tháng -") }
                    Text(String.format("%02d/%04d", monthValue, yearValue), color = OnSurface)
                    OutlinedButton(onClick = {
                        monthValue = if (monthValue == 12) 1 else monthValue + 1
                        if (monthValue == 12) yearValue += 1
                    }) { Text("Tháng +") }
                }
            } else {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedButton(onClick = { yearValue -= 1 }) { Text("Năm -") }
                    Text(yearValue.toString(), color = OnSurface)
                    OutlinedButton(onClick = { yearValue += 1 }) { Text("Năm +") }
                }
            }
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                listOf("ALL", "DAY", "NIGHT").forEach { key ->
                    FilterChip(
                        selected = shiftFilter == key,
                        onClick = { shiftFilter = key },
                        label = {
                            Text(
                                when (key) {
                                    "DAY" -> "Ca ngày"
                                    "NIGHT" -> "Ca đêm"
                                    else -> "Mọi ca"
                                },
                            )
                        },
                    )
                }
            }
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                FilterChip(
                    selected = useAllZones,
                    onClick = { useAllZones = true },
                    label = { Text("Mọi bộ phận") },
                )
                FilterChip(
                    selected = !useAllZones,
                    onClick = { useAllZones = false },
                    label = { Text(session.selectedZoneCode ?: "Zone hiện tại") },
                )
            }

            val summary = data?.summary
            if (summary != null) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    RatioBar("OK", summary.ok, summary.total, Success, Modifier.weight(1f))
                    RatioBar("NG", summary.ng, summary.total, Danger, Modifier.weight(1f))
                    RatioBar("MISSING", summary.missing, summary.total, Muted, Modifier.weight(1f))
                    RatioBar("Chưa", summary.unchecked, summary.total, Warning, Modifier.weight(1f))
                }
                Text(
                    "Compliance ${summary.compliance}% · ${summary.total} máy · ${summary.dateFrom ?: ""}${if (summary.dateTo != null && summary.dateTo != summary.dateFrom) " → ${summary.dateTo}" else ""}",
                    style = MaterialTheme.typography.bodyMedium,
                    color = Muted,
                )
            }

            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedButton(
                    onClick = {
                        val uid = user?.userId ?: return@OutlinedButton
                        val current = data ?: return@OutlinedButton
                        exporting = true
                        scope.launch {
                            try {
                                val safeLabel = periodLabel.replace("/", "-")
                                val fileName = "Checker-$safeLabel-$shiftFilter.pdf"
                                val file = withContext(Dispatchers.IO) {
                                    val out = File(context.cacheDir, fileName)
                                    CheckerPdfHelper.writeSummaryPdf(
                                        outFile = out,
                                        title = "Báo cáo Checker / 체커 보고",
                                        subtitle = "$periodLabel · $shiftFilter · ${if (useAllZones) "ALL" else session.selectedZoneCode}",
                                        summary = current.summary,
                                        rows = current.machines,
                                    )
                                    out
                                }
                                withContext(Dispatchers.IO) {
                                    ApiClient.saveCheckerReportDocument(
                                        userId = uid,
                                        pdfFile = file,
                                        fileName = fileName,
                                        meta = mapOf(
                                            "periodKind" to periodMode,
                                            "periodLabel" to periodLabel,
                                            "dateFrom" to (current.summary.dateFrom ?: dateStr),
                                            "dateTo" to (current.summary.dateTo ?: dateStr),
                                            "shiftCode" to shiftFilter,
                                            "zoneCodes" to if (useAllZones) "ALL" else (session.selectedZoneCode ?: ""),
                                            "source" to "checker_report",
                                        ),
                                    )
                                }
                                viewModel.showToast("Đã xuất & lưu vào Kho PDF")
                            } catch (e: Exception) {
                                viewModel.showToast(
                                    (e as? ApiException)?.message ?: e.message ?: "Xuất thất bại",
                                )
                            } finally {
                                exporting = false
                            }
                        }
                    },
                    enabled = !exporting && !sending && data != null && !loading,
                ) {
                    Text(if (exporting) "Đang xuất…" else "Xuất PDF (lưu kho)")
                }
                Button(
                    onClick = {
                        val uid = user?.userId ?: return@Button
                        val current = data ?: return@Button
                        sending = true
                        scope.launch {
                            try {
                                val safeLabel = periodLabel.replace("/", "-")
                                val fileName = "Checker-$safeLabel-$shiftFilter.pdf"
                                val file = withContext(Dispatchers.IO) {
                                    val out = File(context.cacheDir, fileName)
                                    CheckerPdfHelper.writeSummaryPdf(
                                        outFile = out,
                                        title = "Báo cáo Checker / 체커 보고",
                                        subtitle = "$periodLabel · $shiftFilter · ${if (useAllZones) "ALL" else session.selectedZoneCode}",
                                        summary = current.summary,
                                        rows = current.machines,
                                    )
                                    out
                                }
                                withContext(Dispatchers.IO) {
                                    ApiClient.sendCheckerReportToCeo(
                                        userId = uid,
                                        pdfFile = file,
                                        fileName = fileName,
                                        meta = mapOf(
                                            "periodKind" to periodMode,
                                            "periodLabel" to periodLabel,
                                            "dateFrom" to (current.summary.dateFrom ?: dateStr),
                                            "dateTo" to (current.summary.dateTo ?: dateStr),
                                            "shiftCode" to shiftFilter,
                                            "zoneCodes" to if (useAllZones) "ALL" else (session.selectedZoneCode ?: ""),
                                            "source" to "checker_report",
                                        ),
                                    )
                                }
                                viewModel.showToast("Đã gửi CEO — file lưu trong Kho PDF")
                            } catch (e: Exception) {
                                viewModel.showToast(
                                    (e as? ApiException)?.message ?: e.message ?: "Gửi thất bại",
                                )
                            } finally {
                                sending = false
                            }
                        }
                    },
                    enabled = !exporting && !sending && data != null && !loading,
                ) {
                    Text(if (sending) "Đang gửi…" else "Gửi PDF → CEO")
                }
                OutlinedButton(onClick = onOpenVault) {
                    Text("Kho PDF đã gửi")
                }
                OutlinedButton(onClick = { load() }, enabled = !loading) {
                    Text("Tải lại")
                }
            }

            if (loading) {
                Text("Đang tải…", color = Muted)
            } else {
                LazyColumn(
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                    contentPadding = PaddingValues(bottom = 24.dp),
                    modifier = Modifier.fillMaxSize(),
                ) {
                    items(data?.machines.orEmpty()) { row ->
                        Column(
                            modifier = Modifier
                                .fillMaxWidth()
                                .clip(RoundedCornerShape(10.dp))
                                .background(MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.45f))
                                .padding(12.dp),
                        ) {
                            Text(
                                "${row.deviceCode} · ${row.deviceName}",
                                style = MaterialTheme.typography.titleMedium,
                                color = OnSurface,
                            )
                            Text(
                                "${row.zoneCode} · ${row.reportStatus.uppercase()}" +
                                    (row.checkedBy?.let { " · $it" } ?: "") +
                                    (row.checkDate?.let { " · $it" } ?: ""),
                                style = MaterialTheme.typography.bodyMedium,
                                color = Muted,
                            )
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun RatioBar(
    label: String,
    value: Int,
    total: Int,
    color: androidx.compose.ui.graphics.Color,
    modifier: Modifier = Modifier,
) {
    Column(modifier = modifier) {
        Text("$label $value", style = MaterialTheme.typography.labelMedium, color = color)
        Spacer(Modifier.height(4.dp))
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .height(8.dp)
                .clip(RoundedCornerShape(999.dp))
                .background(Muted.copy(alpha = 0.25f)),
        ) {
            val pct = if (total == 0) 0f else value.toFloat() / total
            Box(
                modifier = Modifier
                    .fillMaxWidth(pct)
                    .height(8.dp)
                    .background(color),
            )
        }
    }
}

package com.smartfactory.tablet.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.ExpandMore
import androidx.compose.material.icons.filled.Notes
import androidx.compose.material.icons.filled.Save
import androidx.compose.material.icons.filled.Send
import androidx.compose.material.icons.filled.Warning
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import com.smartfactory.tablet.data.AnswerState
import com.smartfactory.tablet.data.AnswerValue
import com.smartfactory.tablet.data.AppSession
import com.smartfactory.tablet.data.ContentLabels
import com.smartfactory.tablet.data.DeviceWorkStatus
import com.smartfactory.tablet.data.MockData
import com.smartfactory.tablet.session.AppViewModel
import com.smartfactory.tablet.components.AppShell
import com.smartfactory.tablet.components.ChecklistQuestionItem
import com.smartfactory.tablet.components.ShiftBanner
import com.smartfactory.tablet.theme.Border
import com.smartfactory.tablet.theme.Danger
import com.smartfactory.tablet.theme.Muted
import com.smartfactory.tablet.theme.OnPrimary
import com.smartfactory.tablet.theme.OnSurface
import com.smartfactory.tablet.theme.Primary
import com.smartfactory.tablet.theme.PrimaryGlow
import com.smartfactory.tablet.theme.Success
import com.smartfactory.tablet.theme.Surface

@Composable
fun ChecklistScreen(
    deviceId: String,
    session: AppSession,
    viewModel: AppViewModel,
    onBack: () -> Unit,
    onLogout: () -> Unit,
    onSubmitted: (incidentId: String?) -> Unit,
) {
    val device = session.devices.find { it.id == deviceId }
        ?: return
    val checklist = MockData.sampleChecklist
    val saved = viewModel.deviceState(device.id)

    val answers = remember(device.id) {
        mutableStateMapOf<String, AnswerState>().apply { putAll(saved.answers) }
    }
    var openGroup by remember(device.id) { mutableStateOf(checklist.groups.firstOrNull()?.id) }
    var generalNote by remember(device.id) { mutableStateOf(saved.generalNote) }
    var checkedBy by remember(device.id) { mutableStateOf(saved.checkedBy) }

    val allQuestions = checklist.groups.flatMap { it.questions }
    val answered = allQuestions.count { answers[it.id]?.value != null }
    val fails = allQuestions.count { answers[it.id]?.value == AnswerValue.Fail }
    val percent = if (allQuestions.isEmpty()) 0 else (answered * 100 / allQuestions.size)
    val locked = saved.status == DeviceWorkStatus.Submitted || saved.status == DeviceWorkStatus.Missed
    val sendDisabled = !session.canSubmit || locked

    AppShell(
        title = device.name,
        subtitle = "${device.code} · ${device.location}",
        username = ContentLabels.tablet(session.user?.username),
        showBack = true,
        onBack = onBack,
        onLogout = onLogout,
        footer = {
            Column(modifier = Modifier.weight(1f)) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                ) {
                    Text(
                        "Tiến độ: $answered/${allQuestions.size}",
                        style = MaterialTheme.typography.labelLarge,
                    )
                    if (fails > 0) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Icon(
                                Icons.Default.Warning,
                                contentDescription = null,
                                tint = Danger,
                                modifier = Modifier.size(14.dp),
                            )
                            Text(
                                " $fails NG",
                                color = Danger,
                                style = MaterialTheme.typography.labelLarge,
                            )
                        }
                    }
                }
                Box(
                    modifier = Modifier
                        .padding(top = 6.dp)
                        .fillMaxWidth()
                        .height(10.dp)
                        .clip(RoundedCornerShape(999.dp))
                        .background(Border),
                ) {
                    Box(
                        modifier = Modifier
                            .fillMaxWidth(percent / 100f)
                            .height(10.dp)
                            .background(Primary),
                    )
                }
            }
            OutlinedButton(
                onClick = {
                    viewModel.saveDraft(device.id, answers.toMap(), generalNote, checkedBy, percent)
                },
                enabled = !locked,
            ) {
                Icon(Icons.Default.Save, contentDescription = null, modifier = Modifier.size(18.dp))
                Text("  Lưu tạm")
            }
            Button(
                onClick = {
                    viewModel.submitChecklist(
                        device.id,
                        answers.toMap(),
                        generalNote,
                        checkedBy,
                        percent,
                    ) { ok, incidentId ->
                        if (ok) onSubmitted(incidentId)
                    }
                },
                enabled = !sendDisabled,
                colors = ButtonDefaults.buttonColors(containerColor = Success),
            ) {
                Icon(Icons.Default.Send, contentDescription = null, modifier = Modifier.size(18.dp))
                Text("  Gửi báo cáo")
            }
        },
    ) {
        Column(
            modifier = Modifier
                .fillMaxSize()
                .verticalScroll(rememberScrollState())
                .padding(16.dp)
                .padding(bottom = 24.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            ShiftBanner(
                shiftLabel = session.shiftLabel,
                sessionDate = session.sessionDate,
                canSubmit = session.canSubmit,
                formOpenTime = session.formOpenTime,
                formDeadlineTime = session.formDeadlineTime,
            )

            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(16.dp))
                    .background(Brush.horizontalGradient(listOf(Primary, PrimaryGlow)))
                    .padding(20.dp),
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text(
                            "Phiếu kiểm tra · ${session.shiftLabel}",
                            color = OnPrimary.copy(alpha = 0.85f),
                            style = MaterialTheme.typography.labelLarge,
                        )
                        Text(
                            "Kiểm tra đầu ca",
                            color = OnPrimary,
                            style = MaterialTheme.typography.headlineMedium,
                        )
                        Text(
                            "Bộ phận: ${session.selectedZoneName ?: "-"}",
                            color = OnPrimary.copy(alpha = 0.85f),
                            style = MaterialTheme.typography.bodyMedium,
                            modifier = Modifier.padding(top = 4.dp),
                        )
                    }
                    Column(horizontalAlignment = Alignment.End) {
                        Text(
                            "$percent%",
                            color = OnPrimary,
                            style = MaterialTheme.typography.headlineLarge,
                        )
                        Text(
                            "hoàn thành",
                            color = OnPrimary.copy(alpha = 0.85f),
                            style = MaterialTheme.typography.bodyMedium,
                        )
                    }
                }
            }

            checklist.groups.forEach { group ->
                val isOpen = openGroup == group.id
                val groupAnswered = group.questions.count { answers[it.id]?.value != null }
                val groupFails = group.questions.count { answers[it.id]?.value == AnswerValue.Fail }
                val allDone = groupAnswered == group.questions.size
                val shape = RoundedCornerShape(14.dp)

                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(shape)
                        .background(Surface)
                        .border(1.dp, Border, shape),
                ) {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clickable { openGroup = if (isOpen) null else group.id }
                            .padding(16.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(12.dp),
                    ) {
                        Box(
                            modifier = Modifier
                                .width(6.dp)
                                .height(40.dp)
                                .clip(RoundedCornerShape(999.dp))
                                .background(
                                    when {
                                        allDone -> Success
                                        groupFails > 0 -> Danger
                                        else -> Border
                                    },
                                ),
                        )
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                group.title,
                                style = MaterialTheme.typography.titleLarge,
                                color = OnSurface,
                            )
                            Text(
                                "$groupAnswered/${group.questions.size} câu" +
                                    if (groupFails > 0) " · $groupFails NG" else "",
                                style = MaterialTheme.typography.bodyMedium,
                                color = Muted,
                            )
                        }
                        if (allDone) {
                            Icon(Icons.Default.CheckCircle, contentDescription = null, tint = Success)
                        }
                        Icon(
                            Icons.Default.ExpandMore,
                            contentDescription = null,
                            tint = Muted,
                            modifier = Modifier.rotate(if (isOpen) 180f else 0f),
                        )
                    }

                    if (isOpen) {
                        Column(
                            modifier = Modifier
                                .fillMaxWidth()
                                .background(Color(0xFFF7FAFC))
                                .padding(12.dp),
                            verticalArrangement = Arrangement.spacedBy(10.dp),
                        ) {
                            group.questions.forEachIndexed { index, q ->
                                ChecklistQuestionItem(
                                    index = index + 1,
                                    question = q,
                                    state = answers[q.id] ?: AnswerState(),
                                    onChange = { next -> answers[q.id] = next },
                                )
                            }
                        }
                    }
                }
            }

            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(14.dp))
                    .background(Surface)
                    .border(1.dp, Border, RoundedCornerShape(14.dp))
                    .padding(16.dp),
            ) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    Icon(Icons.Default.Notes, contentDescription = null, tint = Primary)
                    Text("Ghi chú chung", style = MaterialTheme.typography.titleMedium)
                }
                OutlinedTextField(
                    value = generalNote,
                    onValueChange = { generalNote = it },
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(top = 8.dp),
                    placeholder = { Text("Nhận xét tổng quát về tình trạng thiết bị...") },
                    minLines = 3,
                )
            }

            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(14.dp))
                    .background(Surface)
                    .border(2.dp, Primary.copy(alpha = 0.3f), RoundedCornerShape(14.dp))
                    .padding(16.dp),
            ) {
                Text("Họ tên người kiểm tra *", style = MaterialTheme.typography.titleMedium)
                Text(
                    "Bắt buộc khi gửi OK/NG · DailyChecks.CheckedBy",
                    style = MaterialTheme.typography.bodyMedium,
                    color = Muted,
                    modifier = Modifier.padding(top = 4.dp, bottom = 8.dp),
                )
                OutlinedTextField(
                    value = checkedBy,
                    onValueChange = { checkedBy = it },
                    modifier = Modifier.fillMaxWidth(),
                    placeholder = { Text("Nhập họ tên xác nhận...") },
                    singleLine = true,
                )
            }
        }
    }
}

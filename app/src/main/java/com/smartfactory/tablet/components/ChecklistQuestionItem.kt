package com.smartfactory.tablet.components

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.smartfactory.tablet.data.AnswerState
import com.smartfactory.tablet.data.AnswerValue
import com.smartfactory.tablet.data.Question
import com.smartfactory.tablet.theme.Border
import com.smartfactory.tablet.theme.Danger
import com.smartfactory.tablet.theme.DangerSoft
import com.smartfactory.tablet.theme.Muted
import com.smartfactory.tablet.theme.OnPrimary
import com.smartfactory.tablet.theme.OnSurface
import com.smartfactory.tablet.theme.Primary
import com.smartfactory.tablet.theme.Success
import com.smartfactory.tablet.theme.SuccessSoft
import com.smartfactory.tablet.theme.Surface
import com.smartfactory.tablet.theme.WarningSoft

@Composable
fun ChecklistQuestionItem(
    index: Int,
    question: Question,
    state: AnswerState,
    onChange: (AnswerState) -> Unit,
) {
    val shape = RoundedCornerShape(14.dp)
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clip(shape)
            .background(Surface)
            .border(1.dp, Border, shape)
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            Box(
                modifier = Modifier
                    .clip(RoundedCornerShape(10.dp))
                    .background(Primary.copy(alpha = 0.12f))
                    .padding(horizontal = 12.dp, vertical = 8.dp),
                contentAlignment = Alignment.Center,
            ) {
                Text("$index", color = Primary, fontWeight = FontWeight.Bold)
            }
            Column(modifier = Modifier.weight(1f)) {
                Text(question.text, style = MaterialTheme.typography.titleMedium, color = OnSurface)
                if (!question.hint.isNullOrBlank()) {
                    Text(question.hint, style = MaterialTheme.typography.bodyMedium, color = Muted)
                }
            }
        }

        Row(
            horizontalArrangement = Arrangement.spacedBy(10.dp),
            modifier = Modifier.fillMaxWidth(),
        ) {
            AnswerChip(
                label = "OK",
                active = state.value == AnswerValue.Pass,
                activeColor = Success,
                inactiveBg = SuccessSoft,
                modifier = Modifier.weight(1f),
                onClick = { onChange(state.copy(value = AnswerValue.Pass)) },
            )
            AnswerChip(
                label = "NG",
                active = state.value == AnswerValue.Fail,
                activeColor = Danger,
                inactiveBg = DangerSoft,
                modifier = Modifier.weight(1f),
                onClick = { onChange(state.copy(value = AnswerValue.Fail)) },
            )
            AnswerChip(
                label = "N/A",
                active = state.value == AnswerValue.Na,
                activeColor = Muted,
                inactiveBg = Color(0xFFF0F3F6),
                modifier = Modifier.weight(1f),
                onClick = { onChange(state.copy(value = AnswerValue.Na)) },
            )
        }

        if (state.value == AnswerValue.Fail) {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(12.dp))
                    .background(WarningSoft)
                    .border(
                        1.dp,
                        Color(0xFFE6A800).copy(alpha = 0.4f),
                        RoundedCornerShape(12.dp),
                    )
                    .padding(12.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Text(
                    "NG — bắt buộc nhập lý do hỏng hóc",
                    style = MaterialTheme.typography.labelLarge,
                    color = OnSurface,
                )
                OutlinedTextField(
                    value = state.note,
                    onValueChange = { onChange(state.copy(note = it)) },
                    modifier = Modifier.fillMaxWidth(),
                    placeholder = { Text("Mô tả chi tiết lỗi (Task Incident)...") },
                    minLines = 3,
                )
            }
        }
    }
}

@Composable
private fun AnswerChip(
    label: String,
    active: Boolean,
    activeColor: Color,
    inactiveBg: Color,
    modifier: Modifier = Modifier,
    onClick: () -> Unit,
) {
    val shape = RoundedCornerShape(12.dp)
    Box(
        modifier = modifier
            .clip(shape)
            .background(if (active) activeColor else inactiveBg)
            .border(2.dp, activeColor.copy(alpha = if (active) 1f else 0.35f), shape)
            .clickable(onClick = onClick)
            .padding(vertical = 14.dp),
        contentAlignment = Alignment.Center,
    ) {
        Text(
            label,
            color = if (active) OnPrimary else activeColor,
            fontWeight = FontWeight.Bold,
            style = MaterialTheme.typography.titleMedium,
        )
    }
}

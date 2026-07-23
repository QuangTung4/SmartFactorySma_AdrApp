package com.smartfactory.tablet.components

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Schedule
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.unit.dp
import com.smartfactory.tablet.theme.AccentSoft
import com.smartfactory.tablet.theme.Border
import com.smartfactory.tablet.theme.Danger
import com.smartfactory.tablet.theme.Muted
import com.smartfactory.tablet.theme.OnSurface
import com.smartfactory.tablet.theme.Primary
import com.smartfactory.tablet.theme.Success

@Composable
fun ShiftBanner(
    shiftLabel: String,
    sessionDate: String,
    canSubmit: Boolean,
    formOpenTime: String = "",
    formDeadlineTime: String = "",
) {
    val shape = RoundedCornerShape(14.dp)
    val windowText = when {
        formOpenTime.isNotBlank() && formDeadlineTime.isNotBlank() ->
            "Cửa sổ gửi: $formOpenTime–$formDeadlineTime"
        else -> null
    }
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clip(shape)
            .background(AccentSoft)
            .border(1.dp, Border, shape)
            .padding(14.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Icon(Icons.Default.Schedule, contentDescription = null, tint = Primary)
        Column(modifier = Modifier.weight(1f)) {
            Text(
                "$shiftLabel · $sessionDate",
                style = MaterialTheme.typography.titleMedium,
                color = OnSurface,
            )
            Text(
                if (canSubmit) {
                    listOfNotNull("Trong cửa sổ gửi — có thể nộp checklist", windowText)
                        .joinToString(" · ")
                } else {
                    listOfNotNull("Ngoài cửa sổ gửi — form khóa", windowText)
                        .joinToString(" · ")
                },
                style = MaterialTheme.typography.bodyMedium,
                color = Muted,
            )
        }
        Text(
            if (canSubmit) "MỞ" else "KHÓA",
            color = if (canSubmit) Success else Danger,
            style = MaterialTheme.typography.labelLarge,
        )
    }
}

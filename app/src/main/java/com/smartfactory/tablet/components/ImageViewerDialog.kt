package com.smartfactory.tablet.components

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.Edit
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import coil.compose.AsyncImage
import com.smartfactory.tablet.theme.OnPrimary
import com.smartfactory.tablet.theme.Primary
import android.graphics.Bitmap
import com.smartfactory.tablet.data.ApiClient
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

@Composable
fun ImageViewerDialog(
    mediaUrl: String,
    canEdit: Boolean,
    onDismiss: () -> Unit,
    onEditBitmap: (Bitmap) -> Unit,
) {
    val absolute = remember(mediaUrl) { ApiClient.absoluteMediaUrl(mediaUrl) ?: mediaUrl }
    var loadingEdit by remember { mutableStateOf(false) }
    var editError by remember { mutableStateOf<String?>(null) }
    var pendingEdit by remember { mutableStateOf(false) }

    LaunchedEffect(pendingEdit) {
        if (!pendingEdit) return@LaunchedEffect
        loadingEdit = true
        editError = null
        val bmp = withContext(Dispatchers.IO) {
            runCatching { ApiClient.downloadBitmap(absolute) }.getOrNull()
        }
        loadingEdit = false
        pendingEdit = false
        if (bmp != null) onEditBitmap(bmp)
        else editError = "Không tải được ảnh để chỉnh sửa"
    }

    Dialog(
        onDismissRequest = onDismiss,
        properties = DialogProperties(usePlatformDefaultWidth = false),
    ) {
        Column(
            modifier = Modifier
                .fillMaxSize()
                .background(Color.Black.copy(alpha = 0.92f)),
        ) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 8.dp, vertical = 6.dp),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                TextButton(onClick = onDismiss) {
                    Icon(Icons.Filled.Close, contentDescription = null, tint = Color.White)
                    Text("Đóng", color = Color.White, modifier = Modifier.padding(start = 4.dp))
                }
                if (canEdit) {
                    TextButton(
                        onClick = { if (!loadingEdit) pendingEdit = true },
                        enabled = !loadingEdit,
                    ) {
                        if (loadingEdit) {
                            CircularProgressIndicator(
                                modifier = Modifier.size(16.dp),
                                strokeWidth = 2.dp,
                                color = OnPrimary,
                            )
                        } else {
                            Icon(Icons.Filled.Edit, contentDescription = null, tint = Primary)
                            Text(
                                "Chỉnh sửa & gửi",
                                color = Primary,
                                modifier = Modifier.padding(start = 4.dp),
                            )
                        }
                    }
                }
            }
            Box(
                modifier = Modifier
                    .weight(1f)
                    .fillMaxWidth()
                    .clickable(onClick = onDismiss),
                contentAlignment = Alignment.Center,
            ) {
                AsyncImage(
                    model = absolute,
                    contentDescription = "Ảnh chat",
                    contentScale = ContentScale.Fit,
                    modifier = Modifier
                        .fillMaxSize()
                        .padding(12.dp)
                        .clickable(enabled = false) {},
                )
            }
            if (editError != null) {
                Text(
                    editError!!,
                    color = Color(0xFFFF8A80),
                    style = MaterialTheme.typography.bodySmall,
                    modifier = Modifier.padding(16.dp),
                )
            }
        }
    }
}

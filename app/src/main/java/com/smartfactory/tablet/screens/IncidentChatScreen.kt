package com.smartfactory.tablet.screens

import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.Send
import androidx.compose.material.icons.filled.AddPhotoAlternate
import androidx.compose.material.icons.filled.PhotoCamera
import androidx.compose.material.icons.filled.Translate
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.activity.result.contract.ActivityResultContracts.RequestPermission
import android.Manifest
import android.graphics.Bitmap
import android.graphics.ImageDecoder
import android.net.Uri
import android.os.Build
import android.provider.MediaStore
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import coil.compose.AsyncImage
import com.smartfactory.tablet.components.AppShell
import com.smartfactory.tablet.components.ImageAnnotatorDialog
import com.smartfactory.tablet.components.ImageViewerDialog
import com.smartfactory.tablet.data.ApiClient
import com.smartfactory.tablet.data.AppSession
import com.smartfactory.tablet.data.ChatLang
import com.smartfactory.tablet.data.ChatMessage
import com.smartfactory.tablet.data.ContentLabels
import com.smartfactory.tablet.data.PeerTyping
import com.smartfactory.tablet.data.UserType
import com.smartfactory.tablet.session.AppViewModel
import com.smartfactory.tablet.theme.AccentSoft
import com.smartfactory.tablet.theme.Border
import com.smartfactory.tablet.theme.Muted
import com.smartfactory.tablet.theme.OnPrimary
import com.smartfactory.tablet.theme.OnSurface
import com.smartfactory.tablet.theme.Primary
import com.smartfactory.tablet.theme.Surface
import com.smartfactory.tablet.theme.WarningSoft
import java.io.ByteArrayOutputStream
import androidx.compose.foundation.layout.heightIn

@Composable
fun IncidentChatScreen(
    incidentId: String,
    session: AppSession,
    viewModel: AppViewModel,
    onBack: () -> Unit,
    onLogout: () -> Unit,
) {
    LaunchedEffect(incidentId) {
        viewModel.openIncidentChat(incidentId)
    }
    DisposableEffect(incidentId) {
        onDispose {
            viewModel.onChatDraftBlur()
        }
    }

    val incident = session.incidents.find { it.incidentId == incidentId }
    val locked = incident?.chatLocked == true ||
        incident?.incidentStatus == "resolved"
    var draft by remember(incidentId) { mutableStateOf("") }
    var annotateBitmap by remember { mutableStateOf<Bitmap?>(null) }
    var viewMediaUrl by remember { mutableStateOf<String?>(null) }
    var sendingImage by remember { mutableStateOf(false) }
    val listState = rememberLazyListState()
    val langByMsg = remember(incidentId) { mutableStateMapOf<String, ChatLang>() }
    val translatingId by viewModel.translatingMessageId.collectAsStateWithLifecycle()
    val peerTyping by viewModel.peerTyping.collectAsStateWithLifecycle()
    val context = LocalContext.current

    val galleryLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.GetContent(),
    ) { uri: Uri? ->
        if (uri == null) return@rememberLauncherForActivityResult
        val bmp = runCatching { decodeChatBitmap(context, uri) }.getOrNull()
        if (bmp != null) annotateBitmap = bmp
        else viewModel.showToast("Không đọc được ảnh")
    }
    val cameraLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.TakePicturePreview(),
    ) { bmp: Bitmap? ->
        if (bmp != null) annotateBitmap = bmp
    }
    val cameraPermission = rememberLauncherForActivityResult(RequestPermission()) { granted ->
        if (granted) cameraLauncher.launch(null)
        else viewModel.showToast("Cần quyền camera")
    }

    LaunchedEffect(session.chatMessages.size, peerTyping != null) {
        val last = session.chatMessages.lastIndex + if (peerTyping != null) 1 else 0
        if (last >= 0) {
            listState.animateScrollToItem(last.coerceAtLeast(0))
        }
    }

    AppShell(
        title = incident?.let { "${it.deviceCode} · Chat" } ?: "Chat sự cố",
        subtitle = listOfNotNull(
            incident?.deviceName,
            incident?.zoneName,
            when (incident?.incidentStatus) {
                "resolved" -> "Đã sửa xong · khóa chat"
                "processing" -> "Đang xử lý"
                "pending" -> "Chờ xử lý"
                else -> null
            },
        ).joinToString(" · "),
        username = ContentLabels.tablet(session.user?.username),
        showBack = true,
        onBack = {
            viewModel.closeIncidentChat()
            onBack()
        },
        onLogout = {
            viewModel.closeIncidentChat()
            onLogout()
        },
        footer = {
            if (locked) {
                Text(
                    "Phòng chat đã khóa (quản lý đã xác nhận sửa xong)",
                    style = MaterialTheme.typography.bodyMedium,
                    color = Muted,
                    modifier = Modifier.weight(1f),
                )
            } else {
                IconButton(
                    onClick = { if (!sendingImage) galleryLauncher.launch("image/*") },
                    enabled = !sendingImage,
                ) {
                    Icon(Icons.Filled.AddPhotoAlternate, contentDescription = "Thư viện", tint = Primary)
                }
                IconButton(
                    onClick = { if (!sendingImage) cameraPermission.launch(Manifest.permission.CAMERA) },
                    enabled = !sendingImage,
                ) {
                    Icon(Icons.Filled.PhotoCamera, contentDescription = "Chụp ảnh", tint = Primary)
                }
                OutlinedTextField(
                    value = draft,
                    onValueChange = {
                        draft = it
                        viewModel.onChatDraftChanged(it, chatLocked = false)
                    },
                    modifier = Modifier.weight(1f),
                    placeholder = {
                        Text(
                            if (session.user?.userType == UserType.Checker) "Nhắn CEO…"
                            else "Nhắn quản lý…",
                        )
                    },
                    singleLine = true,
                )
                IconButton(
                    onClick = {
                        val text = draft
                        viewModel.sendChatMessage(text) { ok ->
                            if (ok) draft = ""
                        }
                    },
                    enabled = draft.isNotBlank(),
                ) {
                    Icon(
                        Icons.AutoMirrored.Filled.Send,
                        contentDescription = "Gửi",
                        tint = if (draft.isNotBlank()) Primary else Muted,
                        modifier = Modifier.size(26.dp),
                    )
                }
            }
        },
    ) {
        Column(modifier = Modifier.fillMaxSize()) {
            if (!incident?.reason.isNullOrBlank()) {
                Text(
                    "Lý do NG: ${incident?.reason}",
                    style = MaterialTheme.typography.bodyMedium,
                    color = OnSurface,
                    modifier = Modifier
                        .fillMaxWidth()
                        .background(WarningSoft)
                        .padding(12.dp),
                )
            }
            LazyColumn(
                state = listState,
                contentPadding = PaddingValues(16.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp),
                modifier = Modifier
                    .weight(1f)
                    .fillMaxWidth(),
            ) {
                if (session.chatMessages.isEmpty() && peerTyping == null) {
                    item {
                        Text(
                            "Chưa có tin nhắn. Gửi tin để liên hệ Web Quản lý trên cùng phòng chat.",
                            color = Muted,
                            style = MaterialTheme.typography.bodyMedium,
                        )
                    }
                }
                items(session.chatMessages, key = { it.id }) { msg ->
                    ChatBubble(
                        msg = msg,
                        activeLang = langByMsg[msg.id],
                        translating = translatingId == msg.id,
                        onPickLang = { lang ->
                            langByMsg[msg.id] = lang
                            viewModel.translateChatMessage(msg.id, lang.code)
                        },
                        onImageClick = { url -> viewMediaUrl = url },
                    )
                }
                if (!locked && peerTyping != null) {
                    item(key = "peer-typing") {
                        TypingIndicatorBubble(peerTyping!!)
                    }
                }
            }
        }

        viewMediaUrl?.let { url ->
            ImageViewerDialog(
                mediaUrl = url,
                canEdit = !locked && !sendingImage,
                onDismiss = { viewMediaUrl = null },
                onEditBitmap = { bmp ->
                    viewMediaUrl = null
                    annotateBitmap = bmp
                },
            )
        }

        annotateBitmap?.let { bmp ->
            ImageAnnotatorDialog(
                source = bmp,
                onDismiss = { annotateBitmap = null },
                onConfirm = { edited ->
                    annotateBitmap = null
                    sendingImage = true
                    val bytes = ByteArrayOutputStream().use { out ->
                        edited.compress(Bitmap.CompressFormat.JPEG, 85, out)
                        out.toByteArray()
                    }
                    viewModel.sendChatImage(bytes) { sendingImage = false }
                },
            )
        }
    }
}

@Composable
private fun TypingIndicatorBubble(peer: PeerTyping) {
    Column(
        modifier = Modifier.fillMaxWidth(),
        horizontalAlignment = Alignment.Start,
    ) {
        Box(
            modifier = Modifier
                .fillMaxWidth(0.85f)
                .clip(RoundedCornerShape(16.dp))
                .background(Surface)
                .border(1.dp, Border, RoundedCornerShape(16.dp))
                .padding(horizontal = 14.dp, vertical = 10.dp),
        ) {
            Column {
                Text(
                    peer.username.ifBlank { peer.userType.ifBlank { "…" } },
                    style = MaterialTheme.typography.labelSmall,
                    color = Muted,
                )
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                    modifier = Modifier.padding(top = 2.dp),
                ) {
                    Text(
                        "Đang nhập…",
                        style = MaterialTheme.typography.bodyMedium,
                        color = Muted,
                    )
                    TypingDots()
                }
            }
        }
    }
}

@Composable
private fun TypingDots() {
    val transition = rememberInfiniteTransition(label = "typing")
    Row(horizontalArrangement = Arrangement.spacedBy(3.dp)) {
        listOf(0, 150, 300).forEach { delayMs ->
            val offset by transition.animateFloat(
                initialValue = 0f,
                targetValue = -4f,
                animationSpec = infiniteRepeatable(
                    animation = tween(durationMillis = 450, delayMillis = delayMs, easing = LinearEasing),
                    repeatMode = RepeatMode.Reverse,
                ),
                label = "dot-$delayMs",
            )
            Box(
                modifier = Modifier
                    .offset(y = offset.dp)
                    .size(5.dp)
                    .clip(CircleShape)
                    .background(Muted),
            )
        }
    }
}

@Composable
private fun ChatBubble(
    msg: ChatMessage,
    activeLang: ChatLang?,
    translating: Boolean,
    onPickLang: (ChatLang) -> Unit,
    onImageClick: (String) -> Unit,
) {
    val isMine = msg.sender in setOf("tablet", "worker", "checker")
    val isSystem = msg.sender == "system"
    val isImage = msg.messageType == "image" && !msg.mediaUrl.isNullOrBlank()
    val align = when {
        isSystem -> Alignment.CenterHorizontally
        isMine -> Alignment.End
        else -> Alignment.Start
    }
    val bg = when {
        isSystem -> WarningSoft
        isMine -> Primary
        else -> Surface
    }
    val fg = when {
        isSystem -> Muted
        isMine -> OnPrimary
        else -> OnSurface
    }
    // Chỉ hiện bản dịch khi user đã chọn ngôn ngữ trên thiết bị này
    val displayText = activeLang
        ?.let { lang -> msg.translations[lang.code]?.takeIf { it.isNotBlank() } }
        ?: msg.text

    Column(
        modifier = Modifier.fillMaxWidth(),
        horizontalAlignment = align,
    ) {
        Box(
            modifier = Modifier
                .fillMaxWidth(if (isSystem) 1f else 0.85f)
                .clip(RoundedCornerShape(16.dp))
                .background(bg)
                .then(
                    if (!isMine && !isSystem) Modifier.border(1.dp, Border, RoundedCornerShape(16.dp))
                    else Modifier,
                )
                .padding(horizontal = 14.dp, vertical = 10.dp),
        ) {
            Column {
                if (!isSystem) {
                    Text(
                        msg.senderName.ifBlank { msg.sender },
                        style = MaterialTheme.typography.labelSmall,
                        color = fg.copy(alpha = 0.75f),
                    )
                }
                if (isImage) {
                    AsyncImage(
                        model = ApiClient.absoluteMediaUrl(msg.mediaUrl),
                        contentDescription = "Ảnh chat",
                        contentScale = ContentScale.Crop,
                        modifier = Modifier
                            .fillMaxWidth()
                            .heightIn(max = 280.dp)
                            .clip(RoundedCornerShape(10.dp))
                            .clickable { msg.mediaUrl?.let(onImageClick) },
                    )
                } else {
                    Text(
                        displayText,
                        style = MaterialTheme.typography.bodyLarge,
                        color = fg,
                    )
                }
                if (!isSystem && !isImage && activeLang != null) {
                    Text(
                        activeLang.code.uppercase(),
                        style = MaterialTheme.typography.labelSmall,
                        color = fg.copy(alpha = 0.7f),
                        modifier = Modifier.padding(top = 4.dp),
                    )
                }
                if (!msg.createdAt.isNullOrBlank()) {
                    Text(
                        msg.createdAt.take(19).replace('T', ' '),
                        style = MaterialTheme.typography.labelSmall,
                        color = fg.copy(alpha = 0.65f),
                        modifier = Modifier.padding(top = 4.dp),
                    )
                }
            }
        }

        if (!isSystem && !isImage) {
            Row(
                modifier = Modifier
                    .padding(top = 4.dp)
                    .horizontalScroll(rememberScrollState()),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                Icon(
                    Icons.Default.Translate,
                    contentDescription = null,
                    tint = Muted,
                    modifier = Modifier.size(14.dp),
                )
                if (translating) {
                    CircularProgressIndicator(
                        modifier = Modifier.size(14.dp),
                        strokeWidth = 2.dp,
                        color = Primary,
                    )
                    Text("Đang dịch…", style = MaterialTheme.typography.labelSmall, color = Muted)
                } else {
                    Text(
                        if (activeLang != null) "Dịch · ${activeLang.code.uppercase()}" else "Dịch",
                        style = MaterialTheme.typography.labelSmall,
                        color = Muted,
                    )
                }
                ChatLang.entries.forEach { lang ->
                    val selected = activeLang == lang
                    Text(
                        lang.code.uppercase(),
                        style = MaterialTheme.typography.labelSmall,
                        color = if (selected) Primary else OnSurface,
                        modifier = Modifier
                            .clip(RoundedCornerShape(8.dp))
                            .background(if (selected) AccentSoft else Surface)
                            .border(
                                1.dp,
                                if (selected) Primary else Border,
                                RoundedCornerShape(8.dp),
                            )
                            .clickable(enabled = !translating) { onPickLang(lang) }
                            .padding(horizontal = 8.dp, vertical = 4.dp),
                    )
                }
            }
        }
    }
}

private fun decodeChatBitmap(context: android.content.Context, uri: Uri): Bitmap? {
    return if (Build.VERSION.SDK_INT >= 28) {
        val source = ImageDecoder.createSource(context.contentResolver, uri)
        ImageDecoder.decodeBitmap(source) { decoder, _, _ ->
            decoder.isMutableRequired = true
            decoder.allocator = ImageDecoder.ALLOCATOR_SOFTWARE
        }
    } else {
        @Suppress("DEPRECATION")
        MediaStore.Images.Media.getBitmap(context.contentResolver, uri)
            ?.copy(Bitmap.Config.ARGB_8888, true)
    }
}

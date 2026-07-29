package com.smartfactory.tablet.components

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
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.automirrored.filled.Send
import androidx.compose.material.icons.filled.AddPhotoAlternate
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.PhotoCamera
import androidx.compose.material.icons.filled.Search
import androidx.compose.material.icons.filled.Translate
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FloatingActionButton
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.foundation.gestures.detectDragGestures
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.wrapContentWidth
import androidx.compose.material3.LocalMinimumInteractiveComponentSize
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.activity.result.contract.ActivityResultContracts.RequestPermission
import android.Manifest
import android.graphics.Bitmap
import android.graphics.ImageDecoder
import android.net.Uri
import android.os.Build
import android.provider.MediaStore
import coil.compose.AsyncImage
import com.smartfactory.tablet.data.ApiClient
import java.io.ByteArrayOutputStream
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.IntRect
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Popup
import androidx.compose.ui.window.PopupPositionProvider
import androidx.compose.ui.window.PopupProperties
import androidx.compose.ui.zIndex
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import kotlin.math.roundToInt
import com.smartfactory.tablet.data.AppSession
import com.smartfactory.tablet.data.ChatLang
import com.smartfactory.tablet.data.ChatMessage
import com.smartfactory.tablet.data.IncidentSummary
import com.smartfactory.tablet.data.PeerTyping
import com.smartfactory.tablet.data.UserType
import com.smartfactory.tablet.session.AppViewModel
import com.smartfactory.tablet.theme.AccentSoft
import com.smartfactory.tablet.theme.Background
import com.smartfactory.tablet.theme.Border
import com.smartfactory.tablet.theme.Danger
import com.smartfactory.tablet.theme.Muted
import com.smartfactory.tablet.theme.MutedBg
import com.smartfactory.tablet.theme.OnPrimary
import com.smartfactory.tablet.theme.OnSurface
import com.smartfactory.tablet.theme.Primary
import com.smartfactory.tablet.theme.Success
import com.smartfactory.tablet.theme.Surface as AppSurface
import com.smartfactory.tablet.theme.WarningSoft
import kotlinx.coroutines.delay

/**
 * Messenger-style floating chat dock (parity with Web ChatBubbleDock).
 */
@Composable
fun ChatBubbleDock(
    session: AppSession,
    viewModel: AppViewModel,
    modifier: Modifier = Modifier,
) {
    var open by remember { mutableStateOf(false) }
    var query by remember { mutableStateOf("") }
    var activeIncidentId by remember { mutableStateOf<String?>(null) }
    var draft by remember { mutableStateOf("") }
    var annotateBitmap by remember { mutableStateOf<Bitmap?>(null) }
    var viewMediaUrl by remember { mutableStateOf<String?>(null) }
    var sendingImage by remember { mutableStateOf(false) }
    val langByMsg = remember { mutableStateMapOf<String, ChatLang>() }
    val translatingId by viewModel.translatingMessageId.collectAsStateWithLifecycle()
    val peerTyping by viewModel.peerTyping.collectAsStateWithLifecycle()
    val focusId by viewModel.chatDockFocusIncidentId.collectAsStateWithLifecycle()
    val headsUp by viewModel.chatHeadsUp.collectAsStateWithLifecycle()
    val context = LocalContext.current

    val galleryLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.GetContent(),
    ) { uri: Uri? ->
        if (uri == null) return@rememberLauncherForActivityResult
        val bmp = runCatching { loadBitmapFromUri(context, uri) }.getOrNull()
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

    val openCount = session.incidents.count { it.isOpen }
    val unreadTotal = session.incidents.sumOf { it.unreadCount }
    val filtered = remember(session.incidents, query) {
        val q = query.trim().lowercase()
        if (q.isEmpty()) session.incidents
        else session.incidents.filter { inc ->
            listOfNotNull(
                inc.deviceCode, inc.deviceName, inc.zoneName, inc.reason, inc.lastMessage,
            ).joinToString(" ").lowercase().contains(q)
        }
    }
    val active = session.incidents.find { it.incidentId == activeIncidentId }
    val locked = active?.chatLocked == true || active?.incidentStatus == "resolved"

    LaunchedEffect(session.user?.userId, session.selectedZoneId) {
        if (session.user?.userId != null) {
            viewModel.bootstrapChatSession()
        }
    }

    // Mỗi lần mở panel list → sync lại (tránh list trống sau logout/login)
    LaunchedEffect(open) {
        if (open && session.user?.userId != null) {
            viewModel.refreshIncidents()
        }
    }

    LaunchedEffect(focusId) {
        val id = focusId ?: return@LaunchedEffect
        open = true
        activeIncidentId = id
        viewModel.openIncidentChat(id)
        viewModel.consumeChatDockFocus()
    }

    LaunchedEffect(activeIncidentId, open) {
        if (open && activeIncidentId != null) {
            viewModel.openIncidentChat(activeIncidentId!!)
        } else if (!open || activeIncidentId == null) {
            viewModel.closeIncidentChat()
            draft = ""
            langByMsg.clear()
        }
    }

    DisposableEffect(Unit) {
        onDispose { viewModel.onChatDraftBlur() }
    }

    BoxWithConstraints(modifier = modifier.fillMaxSize().zIndex(80f)) {
        val density = LocalDensity.current
        val fabPx = with(density) { 56.dp.toPx() }
        val marginPx = with(density) { 20.dp.toPx() }
        val containerW = constraints.maxWidth.toFloat().coerceAtLeast(1f)
        val containerH = constraints.maxHeight.toFloat().coerceAtLeast(1f)
        // Cố định giống Web: w-[min(420px,calc(100vw-1.5rem))]
        val panelW = minOf(
            with(density) { 420.dp.toPx() },
            containerW - with(density) { 24.dp.toPx() },
        ).coerceAtLeast(with(density) { 280.dp.toPx() })

        var fabPos by remember { mutableStateOf(Offset.Unspecified) }
        var suppressClick by remember { mutableStateOf(false) }

        LaunchedEffect(containerW, containerH) {
            fabPos = if (fabPos == Offset.Unspecified) {
                ChatBubblePositionStore.load(context, containerW, containerH, fabPx, marginPx)
            } else {
                ChatBubblePositionStore.snap(fabPos, containerW, containerH, fabPx, marginPx)
            }
        }
        if (fabPos == Offset.Unspecified) return@BoxWithConstraints

        val leftSide = ChatBubblePositionStore.isLeftSide(fabPos, containerW, fabPx)
        val gapPx = with(density) { 12.dp.toPx() }

        // Heads-up: bên cạnh FAB — PopupPositionProvider dùng content size thật (mép phải không còn xa)
        headsUp?.let { banner ->
            if (!open) {
                val positionProvider = remember(fabPos, leftSide, fabPx, gapPx, marginPx, containerW, containerH) {
                    object : PopupPositionProvider {
                        override fun calculatePosition(
                            anchorBounds: IntRect,
                            windowSize: IntSize,
                            layoutDirection: LayoutDirection,
                            popupContentSize: IntSize,
                        ): IntOffset {
                            val w = popupContentSize.width
                            val h = popupContentSize.height
                            val fabLeft = anchorBounds.left + fabPos.x.roundToInt()
                            val fabTop = anchorBounds.top + fabPos.y.roundToInt()
                            val rawX = if (leftSide) {
                                fabLeft + fabPx.roundToInt() + gapPx.roundToInt()
                            } else {
                                fabLeft - gapPx.roundToInt() - w
                            }
                            val rawY = fabTop + ((fabPx - h) / 2f).roundToInt()
                            val minX = marginPx.roundToInt()
                            val minY = marginPx.roundToInt()
                            val maxX = (windowSize.width - marginPx.roundToInt() - w).coerceAtLeast(minX)
                            val maxY = (windowSize.height - marginPx.roundToInt() - h).coerceAtLeast(minY)
                            return IntOffset(
                                rawX.coerceIn(minX, maxX),
                                rawY.coerceIn(minY, maxY),
                            )
                        }
                    }
                }
                Popup(
                    popupPositionProvider = positionProvider,
                    properties = PopupProperties(focusable = false, dismissOnBackPress = false),
                ) {
                    Surface(
                        modifier = Modifier
                            .widthIn(max = 320.dp)
                            .wrapContentWidth()
                            .clickable {
                                open = true
                                activeIncidentId = banner.incidentId
                                viewModel.consumeChatHeadsUp()
                            },
                        shape = RoundedCornerShape(
                            topStart = 16.dp,
                            topEnd = 16.dp,
                            bottomStart = if (leftSide) 6.dp else 16.dp,
                            bottomEnd = if (leftSide) 16.dp else 6.dp,
                        ),
                        color = AppSurface,
                        shadowElevation = 10.dp,
                        border = androidx.compose.foundation.BorderStroke(1.dp, Border),
                    ) {
                        Column(Modifier.padding(horizontal = 14.dp, vertical = 12.dp)) {
                            Text(
                                "TIN NHẮN MỚI",
                                style = MaterialTheme.typography.labelSmall,
                                fontWeight = FontWeight.SemiBold,
                                color = Primary,
                                letterSpacing = 0.6.sp,
                            )
                            Text(
                                banner.title,
                                style = MaterialTheme.typography.titleSmall,
                                fontWeight = FontWeight.SemiBold,
                                color = OnSurface,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                                modifier = Modifier.padding(top = 2.dp),
                            )
                            Text(
                                banner.body,
                                style = MaterialTheme.typography.bodyMedium,
                                color = OnSurface.copy(alpha = 0.9f),
                                maxLines = 3,
                                overflow = TextOverflow.Ellipsis,
                                lineHeight = 18.sp,
                                modifier = Modifier.padding(top = 4.dp),
                            )
                        }
                    }
                }
            } else {
                Popup(
                    alignment = Alignment.TopCenter,
                    offset = with(density) { IntOffset(0, 12.dp.roundToPx()) },
                    properties = PopupProperties(focusable = false, dismissOnBackPress = false),
                ) {
                    Surface(
                        modifier = Modifier
                            .padding(horizontal = 16.dp)
                            .widthIn(max = 420.dp)
                            .fillMaxWidth()
                            .clickable {
                                activeIncidentId = banner.incidentId
                                viewModel.consumeChatHeadsUp()
                            },
                        shape = RoundedCornerShape(16.dp),
                        color = Primary,
                        shadowElevation = 10.dp,
                    ) {
                        Column(Modifier.padding(horizontal = 16.dp, vertical = 12.dp)) {
                            Text(
                                "TIN NHẮN MỚI",
                                style = MaterialTheme.typography.labelSmall,
                                fontWeight = FontWeight.SemiBold,
                                color = OnPrimary.copy(alpha = 0.8f),
                                letterSpacing = 0.6.sp,
                            )
                            Text(
                                banner.title,
                                style = MaterialTheme.typography.titleSmall,
                                fontWeight = FontWeight.SemiBold,
                                color = OnPrimary,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                            Text(
                                banner.body,
                                style = MaterialTheme.typography.bodyMedium,
                                color = OnPrimary.copy(alpha = 0.95f),
                                maxLines = 3,
                                overflow = TextOverflow.Ellipsis,
                                modifier = Modifier.padding(top = 4.dp),
                            )
                        }
                    }
                }
            }
            LaunchedEffect(banner.id) {
                delay(5000)
                if (viewModel.chatHeadsUp.value?.id == banner.id) {
                    viewModel.consumeChatHeadsUp()
                }
            }
        }

        if (open) {
            // Size cố định giống Web — không full màn hình, không chỉnh tay
            // w = min(420px, 100vw-1.5rem) | h = min(640px, 100vh-7rem)
            // gap = 16px giữa đáy panel và đỉnh FAB
            val panelGapPx = with(density) { 16.dp.toPx() }
            val panelX = if (leftSide) {
                fabPos.x.coerceAtMost(containerW - panelW - marginPx)
            } else {
                (fabPos.x + fabPx - panelW).coerceAtLeast(marginPx)
            }
            val fixedMaxH = with(density) { 640.dp.toPx() }
            val viewportCapH = containerH - with(density) { 112.dp.toPx() }
            val panelBottomY = fabPos.y - panelGapPx
            val roomAboveFab = (panelBottomY - marginPx).coerceAtLeast(with(density) { 200.dp.toPx() })
            val panelH = minOf(fixedMaxH, viewportCapH, roomAboveFab)
            val panelY = panelBottomY - panelH
            Surface(
                modifier = Modifier
                    .offset { IntOffset(panelX.roundToInt(), panelY.roundToInt()) }
                    .width(with(density) { panelW.toDp() })
                    .height(with(density) { panelH.toDp() })
                    .clip(RoundedCornerShape(16.dp)),
                shape = RoundedCornerShape(16.dp),
                color = AppSurface,
                shadowElevation = 12.dp,
                border = androidx.compose.foundation.BorderStroke(2.dp, Border),
            ) {
                Column(Modifier.fillMaxSize()) {
                    // Header — khớp Web: bg-primary, font-bold text-sm
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .background(Primary)
                            .padding(horizontal = 12.dp, vertical = 10.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Column(Modifier.weight(1f)) {
                            Text(
                                when {
                                    active != null && active.isDirect ->
                                        "CEO · ${active.deviceName.ifBlank { active.deviceCode }}"
                                    active != null -> "Quản lý · ${active.deviceCode}"
                                    else -> "Chat sự cố"
                                },
                                style = MaterialTheme.typography.titleSmall,
                                fontWeight = FontWeight.Bold,
                                color = OnPrimary,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                            Text(
                                when {
                                    active != null -> listOfNotNull(
                                        active.deviceName,
                                        active.checkedBy?.let { "KT: $it" },
                                    ).joinToString(" · ")
                                    unreadTotal > 0 -> "$unreadTotal chưa đọc · $openCount đang mở"
                                    else -> "$openCount phòng đang mở"
                                },
                                style = MaterialTheme.typography.labelMedium,
                                color = OnPrimary.copy(alpha = 0.8f),
                                fontSize = 11.sp,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                        }
                        IconButton(
                            onClick = { open = false },
                            modifier = Modifier.size(32.dp),
                        ) {
                            Icon(
                                Icons.Default.Close,
                                contentDescription = "Đóng",
                                tint = OnPrimary,
                                modifier = Modifier.size(18.dp),
                            )
                        }
                    }

                    if (activeIncidentId == null) {
                        if (session.user?.userType == UserType.Checker) {
                            TextButton(
                                onClick = { viewModel.startDirectChatWithCeo() },
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .padding(horizontal = 8.dp, vertical = 4.dp),
                                colors = ButtonDefaults.textButtonColors(contentColor = Primary),
                            ) {
                                Text(
                                    "Nhắn CEO…",
                                    style = MaterialTheme.typography.labelLarge,
                                    fontWeight = FontWeight.SemiBold,
                                )
                            }
                        }
                        Box(
                            modifier = Modifier
                                .fillMaxWidth()
                                .border(1.dp, Border)
                                .padding(8.dp),
                        ) {
                            OutlinedTextField(
                                value = query,
                                onValueChange = { query = it },
                                modifier = Modifier.fillMaxWidth(),
                                placeholder = {
                                    Text("Tìm máy / lý do…", style = MaterialTheme.typography.bodyMedium)
                                },
                                leadingIcon = {
                                    Icon(
                                        Icons.Default.Search,
                                        contentDescription = null,
                                        tint = Muted,
                                        modifier = Modifier.size(16.dp),
                                    )
                                },
                                singleLine = true,
                                shape = RoundedCornerShape(12.dp),
                                colors = OutlinedTextFieldDefaults.colors(
                                    focusedBorderColor = Primary.copy(alpha = 0.4f),
                                    unfocusedBorderColor = Border,
                                    focusedContainerColor = Background,
                                    unfocusedContainerColor = Background,
                                ),
                                textStyle = MaterialTheme.typography.bodyMedium,
                            )
                        }
                        if (filtered.isEmpty()) {
                            Text(
                                if (session.incidents.isEmpty()) {
                                    if (session.user?.userType == UserType.Checker) {
                                        "Chưa có phòng chat. Bấm “Nhắn CEO…” hoặc gửi checklist NG."
                                    } else {
                                        "Chưa có sự cố NG. Gửi checklist NG để tạo phòng chat."
                                    }
                                } else {
                                    "Không có kết quả tìm kiếm."
                                },
                                color = Muted,
                                style = MaterialTheme.typography.bodySmall,
                                textAlign = TextAlign.Center,
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .padding(vertical = 32.dp, horizontal = 16.dp),
                            )
                        } else {
                            LazyColumn(
                                contentPadding = PaddingValues(8.dp),
                                verticalArrangement = Arrangement.spacedBy(6.dp),
                                modifier = Modifier.weight(1f),
                            ) {
                                items(filtered, key = { it.incidentId }) { inc ->
                                    DockIncidentRow(inc) {
                                        activeIncidentId = inc.incidentId
                                    }
                                }
                            }
                        }
                    } else {
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .border(1.dp, Border)
                                .clickable {
                                    viewModel.closeIncidentChat()
                                    activeIncidentId = null
                                    draft = ""
                                    langByMsg.clear()
                                }
                                .padding(horizontal = 8.dp, vertical = 6.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(4.dp),
                        ) {
                            Icon(
                                Icons.AutoMirrored.Filled.ArrowBack,
                                contentDescription = null,
                                tint = Muted,
                                modifier = Modifier.size(14.dp),
                            )
                            Text(
                                "Quay lại danh sách",
                                style = MaterialTheme.typography.bodySmall,
                                color = Muted,
                                fontWeight = FontWeight.Medium,
                            )
                        }
                        if (!active?.reason.isNullOrBlank()) {
                            Text(
                                "Lý do NG: ${active?.reason}",
                                style = MaterialTheme.typography.bodySmall,
                                color = OnSurface,
                                lineHeight = 16.sp,
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .background(WarningSoft)
                                    .padding(horizontal = 12.dp, vertical = 6.dp),
                            )
                        }
                        DockMessageList(
                            messages = session.chatMessages,
                            peerTyping = if (!locked) peerTyping else null,
                            langByMsg = langByMsg,
                            translatingId = translatingId,
                            locked = locked,
                            onPickLang = { id, lang ->
                                langByMsg[id] = lang
                                viewModel.translateChatMessage(id, lang.code)
                            },
                            onImageClick = { url -> viewMediaUrl = url },
                            modifier = Modifier.weight(1f),
                        )
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .border(1.dp, Border)
                                .padding(8.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(6.dp),
                        ) {
                            IconButton(
                                onClick = {
                                    if (!locked && !sendingImage) galleryLauncher.launch("image/*")
                                },
                                enabled = !locked && !sendingImage,
                            ) {
                                Icon(
                                    Icons.Filled.AddPhotoAlternate,
                                    contentDescription = "Thư viện",
                                    tint = if (!locked) Primary else Muted,
                                )
                            }
                            IconButton(
                                onClick = {
                                    if (!locked && !sendingImage) {
                                        cameraPermission.launch(Manifest.permission.CAMERA)
                                    }
                                },
                                enabled = !locked && !sendingImage,
                            ) {
                                Icon(
                                    Icons.Filled.PhotoCamera,
                                    contentDescription = "Chụp ảnh",
                                    tint = if (!locked) Primary else Muted,
                                )
                            }
                            OutlinedTextField(
                                value = draft,
                                onValueChange = {
                                    if (locked) return@OutlinedTextField
                                    draft = it
                                    viewModel.onChatDraftChanged(it, chatLocked = false)
                                },
                                modifier = Modifier
                                    .weight(1f)
                                    .heightIn(max = 44.dp),
                                enabled = !locked,
                                placeholder = {
                                    Text(
                                        if (locked) "Phòng chat đã khóa"
                                        else if (session.user?.userType == UserType.Checker)
                                            "Nhắn CEO…"
                                        else "Nhắn quản lý…",
                                        style = MaterialTheme.typography.bodyMedium,
                                    )
                                },
                                singleLine = true,
                                shape = RoundedCornerShape(12.dp),
                                colors = OutlinedTextFieldDefaults.colors(
                                    focusedBorderColor = Primary.copy(alpha = 0.4f),
                                    unfocusedBorderColor = Border,
                                    focusedContainerColor = Background,
                                    unfocusedContainerColor = Background,
                                    disabledContainerColor = MutedBg,
                                ),
                                textStyle = MaterialTheme.typography.bodyMedium,
                            )
                            // Nút Send kiểu Web (filled primary icon button)
                            Box(
                                modifier = Modifier
                                    .size(48.dp)
                                    .clip(RoundedCornerShape(10.dp))
                                    .background(
                                        if (!locked && draft.isNotBlank()) Primary else MutedBg,
                                    )
                                    .clickable(enabled = !locked && draft.isNotBlank()) {
                                        val text = draft
                                        viewModel.sendChatMessage(text) { ok ->
                                            if (ok) draft = ""
                                        }
                                    },
                                contentAlignment = Alignment.Center,
                            ) {
                                Icon(
                                    Icons.AutoMirrored.Filled.Send,
                                    contentDescription = "Gửi",
                                    tint = if (!locked && draft.isNotBlank()) OnPrimary else Muted,
                                    modifier = Modifier.size(18.dp),
                                )
                            }
                        }
                    }
                }
            }
        }

        // Draggable FAB
        Box(
            modifier = Modifier
                .offset { IntOffset(fabPos.x.roundToInt(), fabPos.y.roundToInt()) }
                .size(56.dp)
                .pointerInput(containerW, containerH) {
                    detectDragGestures(
                        onDragStart = { suppressClick = false },
                        onDrag = { change, dragAmount ->
                            change.consume()
                            suppressClick = true
                            fabPos = ChatBubblePositionStore.clamp(
                                Offset(fabPos.x + dragAmount.x, fabPos.y + dragAmount.y),
                                containerW,
                                containerH,
                                fabPx,
                                marginPx,
                            )
                        },
                        onDragEnd = {
                            fabPos = ChatBubblePositionStore.snap(
                                fabPos,
                                containerW,
                                containerH,
                                fabPx,
                                marginPx,
                            )
                            ChatBubblePositionStore.save(context, fabPos, containerW, fabPx)
                        },
                        onDragCancel = {
                            fabPos = ChatBubblePositionStore.snap(
                                fabPos,
                                containerW,
                                containerH,
                                fabPx,
                                marginPx,
                            )
                            ChatBubblePositionStore.save(context, fabPos, containerW, fabPx)
                        },
                    )
                },
        ) {
            FloatingActionButton(
                onClick = {
                    if (suppressClick) {
                        suppressClick = false
                        return@FloatingActionButton
                    }
                    open = !open
                },
                containerColor = Primary,
                contentColor = OnPrimary,
                shape = CircleShape,
                modifier = Modifier
                    .size(56.dp)
                    .then(
                        when {
                            open -> Modifier.border(4.dp, Primary.copy(alpha = 0.3f), CircleShape)
                            headsUp != null -> Modifier.border(4.dp, Danger.copy(alpha = 0.4f), CircleShape)
                            else -> Modifier
                        },
                    ),
            ) {
                Icon(
                    if (open) Icons.Default.Close else MessageCircleIcon,
                    contentDescription = "Chat sự cố",
                    modifier = Modifier.size(24.dp),
                )
            }
            if (!open && (headsUp != null || unreadTotal > 0)) {
                Text(
                    when {
                        unreadTotal > 99 -> "99+"
                        unreadTotal > 0 -> unreadTotal.toString()
                        else -> "!"
                    },
                    color = OnPrimary,
                    style = MaterialTheme.typography.labelSmall,
                    fontWeight = FontWeight.Bold,
                    textAlign = TextAlign.Center,
                    modifier = Modifier
                        .align(Alignment.TopEnd)
                        .offset(x = 4.dp, y = (-4).dp)
                        .heightIn(min = 20.dp)
                        .clip(CircleShape)
                        .background(Danger)
                        .padding(horizontal = 6.dp, vertical = 2.dp),
                )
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
private fun DockIncidentRow(inc: IncidentSummary, onClick: () -> Unit) {
    val openRoom = inc.isOpen || (inc.isActive && inc.incidentStatus != "resolved")
    val statusLabel = when {
        inc.isDirect && openRoom -> "Đang mở"
        inc.isDirect -> "Đã đóng"
        inc.incidentStatus == "resolved" -> "Đã sửa xong"
        inc.incidentStatus == "processing" -> "Đang xử lý"
        else -> "Chờ xử lý"
    }
    val unread = inc.unreadCount
    val activity = inc.lastActivityAt ?: inc.lastMessageAt
    val shape = RoundedCornerShape(12.dp)
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clip(shape)
            .background(Background)
            .border(1.dp, if (unread > 0) Primary.copy(alpha = 0.4f) else Border, shape)
            .clickable(onClick = onClick)
            .padding(12.dp),
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.Top,
        ) {
            Text(
                if (inc.isDirect) {
                    "CEO · ${inc.deviceName.ifBlank { inc.deviceCode }}"
                } else {
                    inc.deviceName.ifBlank { inc.deviceCode }
                },
                style = MaterialTheme.typography.titleSmall,
                fontWeight = FontWeight.SemiBold,
                color = OnSurface,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f),
            )
            Row(
                horizontalArrangement = Arrangement.spacedBy(4.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                if (unread > 0) {
                    Text(
                        if (unread > 99) "99+" else unread.toString(),
                        color = OnPrimary,
                        style = MaterialTheme.typography.labelSmall,
                        fontWeight = FontWeight.Bold,
                        modifier = Modifier
                            .heightIn(min = 20.dp)
                            .clip(RoundedCornerShape(999.dp))
                            .background(Danger)
                            .padding(horizontal = 6.dp, vertical = 2.dp),
                    )
                }
                Text(
                    statusLabel,
                    color = if (openRoom) Primary else Muted,
                    style = MaterialTheme.typography.labelSmall,
                    fontWeight = FontWeight.SemiBold,
                    modifier = Modifier
                        .clip(RoundedCornerShape(999.dp))
                        .background(if (openRoom) AccentSoft else MutedBg)
                        .border(
                            1.dp,
                            if (openRoom) Primary.copy(alpha = 0.3f) else Border,
                            RoundedCornerShape(999.dp),
                        )
                        .padding(horizontal = 6.dp, vertical = 2.dp),
                )
            }
        }
        Text(
            if (inc.isDirect) {
                inc.reason ?: "Chat nội bộ"
            } else {
                listOfNotNull(inc.deviceCode, inc.zoneName).joinToString(" · ")
            },
            style = MaterialTheme.typography.labelMedium,
            fontSize = 11.sp,
            color = Muted,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            modifier = Modifier.padding(top = 2.dp),
        )
        Text(
            inc.lastMessage ?: if (inc.chatLocked) "Chat đã khóa" else "Chưa có tin nhắn",
            style = MaterialTheme.typography.bodySmall,
            color = when {
                inc.chatLocked -> Muted
                unread > 0 -> OnSurface
                else -> OnSurface.copy(alpha = 0.8f)
            },
            fontWeight = if (unread > 0) FontWeight.SemiBold else FontWeight.Normal,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            modifier = Modifier.padding(top = 4.dp),
        )
        if (!activity.isNullOrBlank()) {
            Text(
                activity.take(16).replace('T', ' '),
                style = MaterialTheme.typography.labelSmall,
                color = Muted,
                modifier = Modifier.padding(top = 4.dp),
            )
        }
    }
}

@Composable
private fun DockMessageList(
    messages: List<ChatMessage>,
    peerTyping: PeerTyping?,
    langByMsg: Map<String, ChatLang>,
    translatingId: String?,
    locked: Boolean,
    onPickLang: (String, ChatLang) -> Unit,
    onImageClick: (String) -> Unit,
    modifier: Modifier = Modifier,
) {
    val listState = rememberLazyListState()
    LaunchedEffect(messages.size, peerTyping != null) {
        val last = messages.lastIndex + if (peerTyping != null) 1 else 0
        if (last >= 0) listState.animateScrollToItem(last.coerceAtLeast(0))
    }
    LazyColumn(
        state = listState,
        contentPadding = PaddingValues(horizontal = 12.dp, vertical = 6.dp),
        // Web: space-y-2.5 ≈ 10px — giữ chặt hơn trên tablet
        verticalArrangement = Arrangement.spacedBy(6.dp),
        modifier = modifier.fillMaxWidth(),
    ) {
        if (messages.isEmpty() && peerTyping == null) {
            item {
                Text(
                    "Chưa có tin nhắn. Gửi tin để liên hệ Web Quản lý.",
                    color = Muted,
                    style = MaterialTheme.typography.bodySmall,
                )
            }
        }
        items(messages, key = { it.id }) { msg ->
            DockChatBubble(
                msg = msg,
                activeLang = langByMsg[msg.id],
                translating = translatingId == msg.id,
                onPickLang = { onPickLang(msg.id, it) },
                onImageClick = onImageClick,
            )
        }
        if (!locked && peerTyping != null) {
            item(key = "peer-typing") {
                DockTypingBubble(peerTyping)
            }
        }
        if (locked) {
            item {
                Text(
                    "Phòng chat đã khóa",
                    color = Success,
                    style = MaterialTheme.typography.labelMedium,
                    fontSize = 11.sp,
                    fontWeight = FontWeight.Medium,
                    textAlign = TextAlign.Center,
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(vertical = 4.dp),
                )
            }
        }
    }
}

@Composable
private fun DockTypingBubble(peer: PeerTyping) {
    Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.Start) {
        val shape = RoundedCornerShape(16.dp, 16.dp, 16.dp, 6.dp)
        Box(
            modifier = Modifier
                .widthIn(max = 320.dp)
                .wrapContentWidth(Alignment.Start)
                .shadow(1.dp, shape, clip = false)
                .clip(shape)
                .background(MutedBg.copy(alpha = 0.6f))
                .border(1.dp, Border, shape)
                .padding(horizontal = 10.dp, vertical = 6.dp),
        ) {
            Column {
                Text(
                    peer.username.ifBlank { peer.userType.ifBlank { "…" } },
                    style = MaterialTheme.typography.labelSmall,
                    color = Muted,
                    fontWeight = FontWeight.SemiBold,
                    lineHeight = 12.sp,
                )
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    modifier = Modifier.padding(top = 1.dp),
                ) {
                    Text(
                        "Đang nhập…",
                        style = MaterialTheme.typography.bodySmall,
                        color = Muted,
                        fontStyle = FontStyle.Italic,
                        lineHeight = 16.sp,
                    )
                    DockTypingDots()
                }
            }
        }
    }
}

@Composable
private fun DockTypingDots() {
    val transition = rememberInfiniteTransition(label = "typing")
    Row(horizontalArrangement = Arrangement.spacedBy(3.dp), modifier = Modifier.padding(start = 6.dp)) {
        listOf(0, 150, 300).forEach { delayMs ->
            val offset by transition.animateFloat(
                initialValue = 0f,
                targetValue = -4f,
                animationSpec = infiniteRepeatable(
                    animation = tween(450, delayMillis = delayMs, easing = LinearEasing),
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
private fun DockChatBubble(
    msg: ChatMessage,
    activeLang: ChatLang?,
    translating: Boolean,
    onPickLang: (ChatLang) -> Unit,
    onImageClick: (String) -> Unit,
) {
    // Góc nhìn tablet: tin mình (worker/checker/tablet) = phải/primary — mirror Web (admin phải).
    val isMine = msg.sender in setOf("tablet", "worker", "checker")
    val isSystem = msg.sender == "system"
    val isImage = msg.messageType == "image" && !msg.mediaUrl.isNullOrBlank()
    val align = when {
        isSystem -> Alignment.CenterHorizontally
        isMine -> Alignment.End
        else -> Alignment.Start
    }
    // Web: rounded-2xl + rounded-br-md / rounded-bl-md
    val shape = when {
        isSystem -> RoundedCornerShape(16.dp)
        isMine -> RoundedCornerShape(topStart = 16.dp, topEnd = 16.dp, bottomEnd = 6.dp, bottomStart = 16.dp)
        else -> RoundedCornerShape(topStart = 16.dp, topEnd = 16.dp, bottomEnd = 16.dp, bottomStart = 6.dp)
    }
    val bg = when {
        isSystem -> MutedBg
        isMine -> Primary
        else -> MutedBg.copy(alpha = 0.6f)
    }
    val fg = when {
        isSystem -> Muted
        isMine -> OnPrimary
        else -> OnSurface
    }
    val displayText = activeLang
        ?.let { lang -> msg.translations[lang.code]?.takeIf { it.isNotBlank() } }
        ?: msg.text
    var showLangs by remember(msg.id) { mutableStateOf(false) }

    BoxWithConstraints(modifier = Modifier.fillMaxWidth()) {
        val maxBubble = maxWidth * 0.9f
        Column(modifier = Modifier.fillMaxWidth(), horizontalAlignment = align) {
            Box(
                modifier = Modifier
                    .then(
                        if (isSystem) Modifier.fillMaxWidth()
                        else Modifier.widthIn(max = maxBubble).wrapContentWidth(align)
                    )
                    .shadow(1.dp, shape, clip = false)
                    .clip(shape)
                    .background(bg)
                    .then(
                        if (!isMine && !isSystem) Modifier.border(1.dp, Border, shape) else Modifier,
                    )
                    // Web: px-3 py-2
                    .padding(horizontal = 10.dp, vertical = 6.dp),
            ) {
                Column {
                    if (!isSystem) {
                        Text(
                            msg.senderName.ifBlank { msg.sender },
                            style = MaterialTheme.typography.labelSmall,
                            color = fg.copy(alpha = 0.7f),
                            fontWeight = FontWeight.SemiBold,
                            lineHeight = 12.sp,
                            modifier = Modifier.padding(bottom = 1.dp),
                        )
                    }
                    if (isImage) {
                        AsyncImage(
                            model = ApiClient.absoluteMediaUrl(msg.mediaUrl),
                            contentDescription = "Ảnh chat",
                            contentScale = ContentScale.Crop,
                            modifier = Modifier
                                .fillMaxWidth()
                                .heightIn(max = 220.dp)
                                .clip(RoundedCornerShape(8.dp))
                                .clickable {
                                    msg.mediaUrl?.let(onImageClick)
                                },
                        )
                    } else {
                        Text(
                            displayText,
                            style = MaterialTheme.typography.bodyMedium,
                            color = fg,
                            fontStyle = if (isSystem) FontStyle.Italic else FontStyle.Normal,
                            textAlign = if (isSystem) TextAlign.Center else TextAlign.Start,
                            // leading-relaxed ≈ 1.4 → ~18–20sp
                            lineHeight = 18.sp,
                            modifier = if (isSystem) Modifier.fillMaxWidth() else Modifier,
                        )
                    }
                }
            }
            if (!isSystem && !isImage) {
                // Tắt min-touch 48dp để hàng "Dịch" không đẩy khoảng cách như Web (text-[10px] mt-0.5)
                CompositionLocalProvider(
                    LocalMinimumInteractiveComponentSize provides Dp.Unspecified,
                ) {
                    Column(
                        horizontalAlignment = if (isMine) Alignment.End else Alignment.Start,
                        modifier = Modifier.padding(top = 1.dp),
                    ) {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(3.dp),
                            modifier = Modifier
                                .clip(RoundedCornerShape(4.dp))
                                .clickable(enabled = !translating) { showLangs = !showLangs }
                                .padding(horizontal = 2.dp, vertical = 1.dp),
                        ) {
                            Icon(
                                Icons.Default.Translate,
                                null,
                                tint = Muted,
                                modifier = Modifier.size(11.dp),
                            )
                            if (translating) {
                                CircularProgressIndicator(
                                    modifier = Modifier.size(11.dp),
                                    strokeWidth = 1.5.dp,
                                    color = Primary,
                                )
                                Text(
                                    "Đang dịch…",
                                    style = MaterialTheme.typography.labelSmall,
                                    color = Muted,
                                    lineHeight = 12.sp,
                                )
                            } else {
                                Text(
                                    if (activeLang != null) {
                                        "Dịch · ${activeLang.code.uppercase()}"
                                    } else {
                                        "Dịch"
                                    },
                                    style = MaterialTheme.typography.labelSmall,
                                    color = Muted,
                                    lineHeight = 12.sp,
                                )
                            }
                        }
                        if (showLangs && !translating) {
                            Row(
                                modifier = Modifier
                                    .padding(top = 2.dp)
                                    .horizontalScroll(rememberScrollState()),
                                horizontalArrangement = Arrangement.spacedBy(4.dp),
                            ) {
                                ChatLang.entries.forEach { lang ->
                                    val selected = activeLang == lang
                                    Text(
                                        lang.code.uppercase(),
                                        style = MaterialTheme.typography.labelSmall,
                                        fontWeight = FontWeight.SemiBold,
                                        color = if (selected) Primary else OnSurface,
                                        modifier = Modifier
                                            .clip(RoundedCornerShape(6.dp))
                                            .background(if (selected) AccentSoft else Background)
                                            .border(
                                                1.dp,
                                                if (selected) Primary else Border,
                                                RoundedCornerShape(6.dp),
                                            )
                                            .clickable {
                                                onPickLang(lang)
                                                showLangs = false
                                            }
                                            .padding(horizontal = 6.dp, vertical = 2.dp),
                                    )
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

private fun loadBitmapFromUri(context: android.content.Context, uri: Uri): Bitmap? {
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

package com.smartfactory.tablet.session

import android.app.Application
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.smartfactory.tablet.data.AnswerState
import com.smartfactory.tablet.data.AnswerValue
import com.smartfactory.tablet.data.ApiClient
import com.smartfactory.tablet.data.ApiException
import com.smartfactory.tablet.data.AppSession
import com.smartfactory.tablet.data.AuthUser
import com.smartfactory.tablet.data.ChatNotificationHelper
import com.smartfactory.tablet.data.DeviceSessionState
import com.smartfactory.tablet.data.DeviceWorkStatus
import com.smartfactory.tablet.data.MockData
import com.smartfactory.tablet.data.PeerTyping
import com.smartfactory.tablet.data.SocketClient
import com.smartfactory.tablet.data.UserType
import com.smartfactory.tablet.data.Zone
import com.smartfactory.tablet.data.isShopFloor
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.File
import java.time.LocalTime
import java.time.format.DateTimeFormatter
import java.util.UUID

sealed class LoginResult {
    data class Success(val user: AuthUser) : LoginResult()
    data object InvalidCredentials : LoginResult()
    data object AdminNotAllowed : LoginResult()
    data class Error(val message: String) : LoginResult()
}

data class ChatHeadsUp(
    val id: String,
    val incidentId: String,
    val title: String,
    val body: String,
)

class AppViewModel(application: Application) : AndroidViewModel(application) {
    private val _session = MutableStateFlow(AppSession())
    val session: StateFlow<AppSession> = _session.asStateFlow()

    private val _toast = MutableStateFlow<String?>(null)
    val toast: StateFlow<String?> = _toast.asStateFlow()

    private val _translatingMessageId = MutableStateFlow<String?>(null)
    val translatingMessageId: StateFlow<String?> = _translatingMessageId.asStateFlow()

    private val _peerTyping = MutableStateFlow<PeerTyping?>(null)
    val peerTyping: StateFlow<PeerTyping?> = _peerTyping.asStateFlow()

    private val _chatDockFocusIncidentId = MutableStateFlow<String?>(null)
    val chatDockFocusIncidentId: StateFlow<String?> = _chatDockFocusIncidentId.asStateFlow()

    private val _chatHeadsUp = MutableStateFlow<ChatHeadsUp?>(null)
    val chatHeadsUp: StateFlow<ChatHeadsUp?> = _chatHeadsUp.asStateFlow()

    private var chatPollJob: Job? = null
    private var typingIdleJob: Job? = null
    private var incidentWatchJob: Job? = null
    private var typingActive = false
    private var socketConnected = false
    private var globalSocketStarted = false
    /** lastMessageAt fingerprint per incident — poll fallback for preview */
    private var lastSeenActivity: Map<String, String> = emptyMap()
    private var lastHeadsUpMessageId: String? = null

    private companion object {
        const val TYPING_IDLE_MS = 1500L
        const val INCIDENT_WATCH_MS = 4000L
    }

    fun consumeToast() {
        _toast.value = null
    }

    fun showToast(message: String) {
        _toast.value = message
    }

    fun openChatInDock(incidentId: String) {
        if (incidentId.isBlank()) return
        _chatDockFocusIncidentId.value = incidentId
    }

    fun consumeChatDockFocus() {
        _chatDockFocusIncidentId.value = null
    }

    fun consumeChatHeadsUp() {
        _chatHeadsUp.value = null
    }

    fun login(username: String, password: String, onDone: (LoginResult) -> Unit) {
        viewModelScope.launch {
            _session.update { it.copy(loading = true) }
            val result = withContext(Dispatchers.IO) {
                try {
                    val user = ApiClient.login(username, password)
                    when {
                        !user.userType.isShopFloor() -> LoginResult.AdminNotAllowed
                        else -> {
                            val zones = ApiClient.fetchZones(user.userId)
                            val shift = ApiClient.fetchCurrentShift()
                            _session.update {
                                it.copy(
                                    user = user,
                                    selectedZoneId = user.zoneId,
                                    selectedZoneName = user.zoneName,
                                    selectedZoneCode = user.zoneCode,
                                    zones = zones,
                                    shiftId = shift.shiftId,
                                    shiftCode = shift.shiftCode,
                                    shiftLabel = shift.shiftLabel,
                                    sessionDate = shift.sessionDate,
                                    canSubmit = shift.canSubmit,
                                    formOpenTime = shift.formOpenTime,
                                    formDeadlineTime = shift.formDeadlineTime,
                                    loading = false,
                                    incidents = emptyList(),
                                )
                            }
                            registerLocalPushToken(user.userId)
                            LoginResult.Success(user)
                        }
                    }
                } catch (e: ApiException) {
                    LoginResult.InvalidCredentials
                } catch (e: Exception) {
                    LoginResult.Error(e.message ?: "Không kết nối được API/SQL")
                }
            }
            _session.update { it.copy(loading = false) }
            if (result is LoginResult.Success) {
                // Load DM/sự cố + socket ngay sau login (không đợi chọn zone / mở bubble)
                bootstrapChatSession()
            }
            onDone(result)
        }
    }

    fun logout() {
        stopChatPolling()
        stopIncidentWatch()
        stopGlobalSocket()
        SocketClient.disconnect()
        _chatHeadsUp.value = null
        _chatDockFocusIncidentId.value = null
        lastSeenActivity = emptyMap()
        _session.value = AppSession()
    }

    fun selectZone(zone: Zone, onDone: (Boolean) -> Unit = {}) {
        viewModelScope.launch {
            _session.update {
                it.copy(
                    selectedZoneId = zone.id,
                    selectedZoneName = zone.name,
                    selectedZoneCode = zone.code,
                    loading = true,
                )
            }
            val ok = refreshDevicesInternal()
            bootstrapChatSession()
            _session.update { it.copy(loading = false) }
            onDone(ok)
        }
    }

    /**
     * Đảm bảo: socket + join user/zone + poll preview + danh sách chat đã tải.
     * Gọi sau login, chọn zone, hoặc khi mở bubble — mọi role shopfloor.
     */
    fun bootstrapChatSession(onDone: () -> Unit = {}) {
        viewModelScope.launch {
            startGlobalSocket()
            refreshIncidentsInternal()
            onDone()
        }
    }

    fun refreshDashboard(onDone: () -> Unit = {}) {
        viewModelScope.launch {
            _session.update { it.copy(loading = true) }
            withContext(Dispatchers.IO) {
                runCatching {
                    val shift = ApiClient.fetchCurrentShift()
                    _session.update {
                        it.copy(
                            shiftId = shift.shiftId,
                            shiftCode = shift.shiftCode,
                            shiftLabel = shift.shiftLabel,
                            sessionDate = shift.sessionDate,
                            canSubmit = shift.canSubmit,
                            formOpenTime = shift.formOpenTime,
                            formDeadlineTime = shift.formDeadlineTime,
                        )
                    }
                    refreshDevicesInternal()
                }.onFailure { showToast(it.message ?: "Lỗi tải dashboard") }
            }
            _session.update { it.copy(loading = false) }
            onDone()
        }
    }

    private suspend fun refreshDevicesInternal(): Boolean = withContext(Dispatchers.IO) {
        val zoneId = _session.value.selectedZoneId ?: return@withContext false
        val date = _session.value.sessionDate
        val userId = _session.value.user?.userId
        try {
            val devices = ApiClient.fetchMachines(zoneId, date, userId)
            val prev = _session.value.deviceStates
            val states = devices.associate { d ->
                val local = prev[d.id]
                if (local?.status == DeviceWorkStatus.Draft &&
                    d.workStatus == DeviceWorkStatus.Todo
                ) {
                    d.id to local
                } else {
                    d.id to DeviceSessionState(
                        status = d.workStatus,
                        checkStatus = d.checkStatus,
                        checkedBy = d.checkedBy.orEmpty(),
                        lastCheck = d.lastCheck,
                    )
                }
            }
            _session.update { it.copy(devices = devices, deviceStates = states) }
            true
        } catch (e: Exception) {
            showToast(e.message ?: "Không tải được máy")
            false
        }
    }

    fun devicesForSelectedZone() = _session.value.devices

    fun deviceState(deviceId: String): DeviceSessionState =
        _session.value.deviceStates[deviceId] ?: DeviceSessionState()

    fun saveDraft(
        deviceId: String,
        answers: Map<String, AnswerState>,
        generalNote: String,
        checkedBy: String,
        progress: Int,
    ) {
        upsertDevice(
            deviceId,
            DeviceSessionState(
                status = DeviceWorkStatus.Draft,
                answers = answers,
                generalNote = generalNote,
                checkedBy = checkedBy,
                progress = progress,
                lastCheck = nowTimeLabel(),
            ),
        )
        showToast("Đã lưu tạm bản nháp (máy)")
    }

    fun submitChecklist(
        deviceId: String,
        answers: Map<String, AnswerState>,
        generalNote: String,
        checkedBy: String,
        progress: Int,
        onDone: (ok: Boolean, incidentId: String?) -> Unit,
    ) {
        viewModelScope.launch {
            val s = _session.value
            if (!s.canSubmit) {
                showToast("Ngoài cửa sổ gửi — không thể gửi báo cáo")
                onDone(false, null)
                return@launch
            }
            val current = deviceState(deviceId)
            if (current.status == DeviceWorkStatus.Submitted ||
                current.status == DeviceWorkStatus.Missed
            ) {
                showToast(
                    when (current.checkStatus?.uppercase()) {
                        "OK" -> "Thiết bị đã kiểm OK trong ca hiện tại"
                        "NG" -> "Thiết bị đã ghi NG trong ca hiện tại"
                        "MISSING" -> "Thiết bị đã quá hạn (MISSING) — không gửi lại"
                        else -> "Thiết bị này đã có kết quả kiểm tra trong ca hiện tại"
                    },
                )
                onDone(false, null)
                return@launch
            }
            val allQuestions = MockData.sampleChecklist.groups.flatMap { it.questions }
            val answered = allQuestions.count { answers[it.id]?.value != null }
            if (answered < allQuestions.size) {
                showToast("Còn ${allQuestions.size - answered} câu chưa trả lời")
                onDone(false, null)
                return@launch
            }
            if (checkedBy.isBlank()) {
                showToast("Vui lòng gõ họ tên xác nhận (CheckedBy)")
                onDone(false, null)
                return@launch
            }
            val fails = allQuestions.filter { answers[it.id]?.value == AnswerValue.Fail }
            for (q in fails) {
                val a = answers[q.id]
                if (a?.note.isNullOrBlank()) {
                    showToast("NG cần lý do: ${q.text}")
                    onDone(false, null)
                    return@launch
                }
            }

            val hasNg = fails.isNotEmpty()
            val status = if (hasNg) "NG" else "OK"
            val errorDescription = if (hasNg) {
                fails.joinToString("\n") { q ->
                    "- ${q.text}: ${answers[q.id]?.note.orEmpty()}"
                }.let { body ->
                    listOf(generalNote.trim(), body).filter { it.isNotBlank() }.joinToString("\n")
                }
            } else {
                generalNote.trim().ifBlank { null }
            }

            val shiftId = s.shiftId
            if (shiftId == null) {
                showToast("Chưa có shiftId từ SQL")
                onDone(false, null)
                return@launch
            }

            var incidentId: String? = null
            val ok = withContext(Dispatchers.IO) {
                try {
                    val result = ApiClient.submitCheck(
                        machineId = deviceId.toInt(),
                        shiftId = shiftId,
                        userId = s.user?.userId,
                        checkedBy = checkedBy.trim(),
                        status = status,
                        errorDescription = errorDescription,
                    )
                    incidentId = result.incidentId
                    true
                } catch (e: Exception) {
                    showToast(e.message ?: "Gửi SQL thất bại")
                    false
                }
            }

            if (ok) {
                upsertDevice(
                    deviceId,
                    DeviceSessionState(
                        status = DeviceWorkStatus.Submitted,
                        checkStatus = status,
                        answers = answers,
                        generalNote = generalNote,
                        checkedBy = checkedBy.trim(),
                        progress = progress,
                        lastCheck = nowTimeLabel(),
                    ),
                )
                showToast(if (hasNg) "Đã gửi NG — mở chat sự cố" else "Đã gửi OK")
                refreshDevicesInternal()
            }
            onDone(ok, if (hasNg) incidentId else null)
        }
    }

    fun refreshIncidents(onDone: () -> Unit = {}) {
        viewModelScope.launch {
            refreshIncidentsInternal()
            onDone()
        }
    }

    private suspend fun refreshIncidentsInternal() {
        val s = _session.value
        val zoneId = s.selectedZoneId
        val userId = s.user?.userId
        if (zoneId == null && userId == null) return
        withContext(Dispatchers.IO) {
            runCatching {
                val list = ApiClient.fetchIncidents(zoneId, userId)
                _session.update { it.copy(incidents = list) }
                // Seed / merge baseline để poll không bỏ sót tin Web lần đầu
                val merged = lastSeenActivity.toMutableMap()
                for (inc in list) {
                    if (!merged.containsKey(inc.incidentId)) {
                        merged[inc.incidentId] = listOfNotNull(
                            inc.lastMessageAt, inc.lastActivityAt, inc.lastMessage,
                        ).joinToString("|")
                    }
                }
                lastSeenActivity = merged
            }.onFailure { showToast(it.message ?: "Không tải được sự cố") }
        }
    }

    fun openIncidentChat(incidentId: String, onDone: () -> Unit = {}) {
        viewModelScope.launch {
            _session.update { it.copy(activeIncidentId = incidentId, chatMessages = emptyList()) }
            _peerTyping.value = null
            startGlobalSocket()
            refreshMessagesInternal(incidentId)
            joinTypingRoom(incidentId)
            // Mark read → badge unread giảm
            val userId = _session.value.user?.userId
            if (userId != null) {
                withContext(Dispatchers.IO) {
                    runCatching {
                        val convId = _session.value.incidents
                            .find { it.incidentId == incidentId }
                            ?.conversationId
                        ApiClient.markChatRead(userId, incidentId, convId)
                    }
                }
                refreshIncidents()
            }
            if (socketConnected || SocketClient.isConnected()) {
                stopChatPolling()
            } else {
                startChatPolling(incidentId)
            }
            onDone()
        }
    }

    fun closeIncidentChat() {
        val incidentId = _session.value.activeIncidentId
        stopTyping(incidentId)
        leaveTypingRoom(incidentId)
        stopChatPolling()
        _peerTyping.value = null
        _session.update { it.copy(activeIncidentId = null, chatMessages = emptyList()) }
    }

    /** Checker → mở (hoặc tạo) DM với CEO. */
    fun startDirectChatWithCeo(onDone: (Boolean) -> Unit = {}) {
        viewModelScope.launch {
            val userId = _session.value.user?.userId
            if (userId == null) {
                onDone(false)
                return@launch
            }
            val roomId = withContext(Dispatchers.IO) {
                try {
                    val peers = ApiClient.directPeers(userId)
                    val ceo = peers.firstOrNull()
                    if (ceo == null) {
                        showToast("Không tìm thấy CEO")
                        return@withContext null
                    }
                    val id = ApiClient.createDirectChat(userId, ceo.first)
                    val list = ApiClient.fetchIncidents(
                        _session.value.selectedZoneId,
                        userId,
                    )
                    _session.update { it.copy(incidents = list) }
                    id
                } catch (e: Exception) {
                    showToast(e.message ?: "Không mở được chat CEO")
                    null
                }
            }
            if (roomId != null) {
                openIncidentChat(roomId)
                onDone(true)
            } else {
                onDone(false)
            }
        }
    }

    fun onChatDraftChanged(draft: String, chatLocked: Boolean) {
        val incidentId = _session.value.activeIncidentId ?: return
        if (chatLocked) {
            stopTyping(incidentId)
            return
        }
        if (draft.isBlank()) {
            stopTyping(incidentId)
            return
        }
        signalTyping(incidentId)
    }

    fun onChatDraftBlur() {
        stopTyping(_session.value.activeIncidentId)
    }

    fun sendChatMessage(text: String, onDone: (Boolean) -> Unit = {}) {
        viewModelScope.launch {
            val s = _session.value
            val incidentId = s.activeIncidentId
            val userId = s.user?.userId
            val body = text.trim()
            if (incidentId == null || userId == null || body.isBlank()) {
                onDone(false)
                return@launch
            }
            val incident = s.incidents.find { it.incidentId == incidentId }
            if (incident?.chatLocked == true) {
                showToast("Phòng chat đã khóa")
                onDone(false)
                return@launch
            }
            stopTyping(incidentId)
            val ok = withContext(Dispatchers.IO) {
                try {
                    val sourceLang = s.uiLocale.ifBlank { "vi" }
                    val msg = ApiClient.sendTabletMessage(incidentId, userId, body, sourceLang)
                    _session.update { it.copy(chatMessages = it.chatMessages + msg) }
                    runCatching {
                        val list = ApiClient.fetchIncidents(s.selectedZoneId, s.user?.userId)
                        _session.update { sess -> sess.copy(incidents = list) }
                    }
                    true
                } catch (e: Exception) {
                    showToast(e.message ?: "Gửi tin thất bại")
                    false
                }
            }
            onDone(ok)
        }
    }

    fun sendChatImage(jpegBytes: ByteArray, onDone: (Boolean) -> Unit = {}) {
        viewModelScope.launch {
            val s = _session.value
            val incidentId = s.activeIncidentId
            val userId = s.user?.userId
            if (incidentId == null || userId == null || jpegBytes.isEmpty()) {
                onDone(false)
                return@launch
            }
            val incident = s.incidents.find { it.incidentId == incidentId }
            if (incident?.chatLocked == true) {
                showToast("Phòng chat đã khóa")
                onDone(false)
                return@launch
            }
            stopTyping(incidentId)
            val ok = withContext(Dispatchers.IO) {
                try {
                    val tmp = File.createTempFile("chat_img_", ".jpg")
                    try {
                        tmp.writeBytes(jpegBytes)
                        val mediaUrl = ApiClient.uploadChatImage(tmp)
                        val sourceLang = s.uiLocale.ifBlank { "vi" }
                        val msg = ApiClient.sendTabletMessage(
                            incidentId = incidentId,
                            userId = userId,
                            text = "[ảnh]",
                            sourceLang = sourceLang,
                            messageType = "image",
                            mediaUrl = mediaUrl,
                        )
                        _session.update { it.copy(chatMessages = it.chatMessages + msg) }
                        runCatching {
                            val list = ApiClient.fetchIncidents(s.selectedZoneId, s.user?.userId)
                            _session.update { sess -> sess.copy(incidents = list) }
                        }
                        true
                    } finally {
                        tmp.delete()
                    }
                } catch (e: Exception) {
                    showToast(e.message ?: "Gửi ảnh thất bại")
                    false
                }
            }
            onDone(ok)
        }
    }

    /** Same translate pipeline as Web: glossary + MyMemory → MessageTranslations. */
    fun translateChatMessage(messageId: String, targetLang: String, onDone: (Boolean) -> Unit = {}) {
        viewModelScope.launch {
            val existing = _session.value.chatMessages.find { it.id == messageId }
            if (existing == null) {
                onDone(false)
                return@launch
            }
            if (!existing.translations[targetLang].isNullOrBlank()) {
                onDone(true)
                return@launch
            }
            _translatingMessageId.value = messageId
            val ok = withContext(Dispatchers.IO) {
                try {
                    val result = ApiClient.translateMessage(messageId, targetLang)
                    if (result.translatedText.isBlank()) {
                        showToast("Dịch thất bại")
                        false
                    } else {
                        _session.update { sess ->
                            sess.copy(
                                chatMessages = sess.chatMessages.map { m ->
                                    if (m.id != messageId) m
                                    else m.copy(
                                        translations = m.translations + result.translations +
                                            (targetLang to result.translatedText),
                                    )
                                },
                            )
                        }
                        true
                    }
                } catch (e: Exception) {
                    showToast(e.message ?: "Dịch thất bại")
                    false
                }
            }
            _translatingMessageId.value = null
            onDone(ok)
        }
    }

    fun setUiLocale(locale: String) {
        val lang = locale.lowercase().trim()
        if (lang !in setOf("vi", "en", "ko")) return
        _session.update { it.copy(uiLocale = lang) }
    }

    private fun typingMeta(): Triple<Int?, String, String> {
        val u = _session.value.user
        return Triple(
            u?.userId,
            u?.username.orEmpty(),
            if (u?.userType == UserType.Manager || u?.userType == UserType.Ceo) "manager" else if (u?.userType == UserType.Checker) "checker" else "worker",
        )
    }

    private fun joinTypingRoom(incidentId: String) {
        // Direct DM dùng conversation room — typing indicator incident-based nên bỏ qua
        if (incidentId.startsWith("c-")) return
        val (userId, username, userType) = typingMeta()
        SocketClient.setTypingListener { event ->
            if (event.incidentId != incidentId) return@setTypingListener
            val selfId = _session.value.user?.userId
            if (event.userId != null && selfId != null && event.userId == selfId) return@setTypingListener
            if (event.isTyping) {
                _peerTyping.value = PeerTyping(
                    userId = event.userId,
                    username = event.username,
                    userType = event.userType,
                )
            } else {
                val prev = _peerTyping.value
                if (prev != null &&
                    event.userId != null &&
                    prev.userId != null &&
                    event.userId != prev.userId
                ) {
                    return@setTypingListener
                }
                _peerTyping.value = null
            }
        }
        SocketClient.joinIncident(incidentId, userId, username, userType)
    }

    private fun leaveTypingRoom(incidentId: String?) {
        if (incidentId == null || incidentId.startsWith("c-")) return
        val (userId, _, _) = typingMeta()
        SocketClient.leaveIncident(incidentId, userId)
        SocketClient.setTypingListener(null)
    }

    private fun signalTyping(incidentId: String) {
        if (incidentId.startsWith("c-")) return
        val (userId, username, userType) = typingMeta()
        typingActive = true
        SocketClient.typingStart(incidentId, userId, username, userType)
        typingIdleJob?.cancel()
        typingIdleJob = viewModelScope.launch {
            delay(TYPING_IDLE_MS)
            stopTyping(incidentId)
        }
    }

    private fun stopTyping(incidentId: String?) {
        if (incidentId != null && incidentId.startsWith("c-")) return
        typingIdleJob?.cancel()
        typingIdleJob = null
        if (incidentId == null || !typingActive) {
            typingActive = false
            return
        }
        typingActive = false
        val (userId, username, userType) = typingMeta()
        SocketClient.typingStop(incidentId, userId, username, userType)
    }

    private fun startChatPolling(incidentId: String) {
        stopChatPolling()
        chatPollJob = viewModelScope.launch {
            while (isActive) {
                delay(4000)
                if (socketConnected || SocketClient.isConnected()) {
                    stopChatPolling()
                    break
                }
                refreshMessagesInternal(incidentId)
            }
        }
    }

    private fun stopChatPolling() {
        chatPollJob?.cancel()
        chatPollJob = null
    }

    private fun registerLocalPushToken(userId: Int) {
        viewModelScope.launch(Dispatchers.IO) {
            runCatching {
                val ctx = getApplication<Application>()
                ChatNotificationHelper.ensureChannel(ctx)
                val token = ChatNotificationHelper.localDeviceToken(ctx)
                ApiClient.registerPushToken(userId, "android", token)
            }
        }
    }

    private fun startGlobalSocket() {
        val zoneId = _session.value.selectedZoneId
        val userId = _session.value.user?.userId
        if (!globalSocketStarted) {
            globalSocketStarted = true
            SocketClient.setConnectListener { connected ->
                socketConnected = connected
                if (connected) {
                    val z = _session.value.selectedZoneId
                    val u = _session.value.user?.userId
                    if (z != null) SocketClient.joinZone(z, u)
                    if (u != null) SocketClient.joinUser(u)
                    val activeId = _session.value.activeIncidentId
                    if (activeId != null) stopChatPolling()
                    // Đồng bộ list khi socket vừa (re)connect — bắt tin miss lúc offline
                    viewModelScope.launch { refreshIncidentsInternal() }
                }
            }
            SocketClient.setMessageListener { event -> handleRealtimeMessage(event) }
            SocketClient.setConversationListener { event ->
                viewModelScope.launch { refreshIncidentsInternal() }
                // Zone also gets conversation:updated — use for preview if message present
                if (event.message != null) handleRealtimeMessage(event)
            }
            SocketClient.setResolvedListener {
                viewModelScope.launch { refreshIncidentsInternal() }
                val activeId = _session.value.activeIncidentId
                if (activeId != null &&
                    (activeId == it.incidentId ||
                        (!it.conversationId.isNullOrBlank() && activeId == "c-${it.conversationId}"))
                ) {
                    viewModelScope.launch { refreshMessagesInternal(activeId) }
                }
            }
            SocketClient.connect()
            startIncidentWatch()
        } else if (incidentWatchJob?.isActive != true) {
            // Watch bị dừng (edge) — khởi động lại mà không reset socket
            startIncidentWatch()
        }
        if (zoneId != null) SocketClient.joinZone(zoneId, userId)
        if (userId != null) SocketClient.joinUser(userId)
    }

    private fun stopGlobalSocket() {
        globalSocketStarted = false
        socketConnected = false
        stopIncidentWatch()
        SocketClient.setMessageListener(null)
        SocketClient.setConversationListener(null)
        SocketClient.setResolvedListener(null)
        SocketClient.setConnectListener(null)
    }

    /** Poll fallback: detect new admin/system lastMessage when socket miss. */
    private fun startIncidentWatch() {
        stopIncidentWatch()
        incidentWatchJob = viewModelScope.launch {
            while (isActive) {
                val userId = _session.value.user?.userId
                val zoneId = _session.value.selectedZoneId
                // Cần ít nhất userId (DM checker↔CEO) hoặc zoneId (sự cố theo bộ phận)
                if (userId == null && zoneId == null) {
                    delay(INCIDENT_WATCH_MS)
                    continue
                }
                val prev = lastSeenActivity
                val list = withContext(Dispatchers.IO) {
                    runCatching { ApiClient.fetchIncidents(zoneId, userId) }.getOrNull()
                }
                if (list == null) {
                    delay(INCIDENT_WATCH_MS)
                    continue
                }
                _session.update { it.copy(incidents = list) }
                val next = mutableMapOf<String, String>()
                val activeId = _session.value.activeIncidentId
                for (inc in list) {
                    val stamp = listOfNotNull(inc.lastMessageAt, inc.lastActivityAt, inc.lastMessage)
                        .joinToString("|")
                    next[inc.incidentId] = stamp
                    if (prev.isEmpty()) continue
                    if (inc.lastMessage.isNullOrBlank()) continue
                    if (activeId == inc.incidentId) continue
                    val old = prev[inc.incidentId]
                    if (old == null || old != stamp) {
                        val title = if (inc.isDirect) {
                            "CEO · ${inc.deviceName.ifBlank { inc.deviceCode }}"
                        } else {
                            inc.deviceCode.ifBlank { "Chat sự cố" }
                        }
                        showHeadsUp(
                            incidentId = inc.incidentId,
                            title = title,
                            body = inc.lastMessage!!,
                        )
                    }
                }
                lastSeenActivity = next
                delay(INCIDENT_WATCH_MS)
            }
        }
    }

    private fun stopIncidentWatch() {
        incidentWatchJob?.cancel()
        incidentWatchJob = null
    }

    private fun showHeadsUp(incidentId: String, title: String, body: String, messageId: String? = null) {
        // Chỉ bỏ qua nếu cùng messageId và preview vẫn đang hiện — tránh nuốt preview lần sau
        if (!messageId.isNullOrBlank()) {
            val current = _chatHeadsUp.value
            if (messageId == lastHeadsUpMessageId && current != null) return
            lastHeadsUpMessageId = messageId
        }
        _chatHeadsUp.value = ChatHeadsUp(
            id = UUID.randomUUID().toString(),
            incidentId = incidentId,
            title = title,
            body = body,
        )
        ChatNotificationHelper.showChatNotification(
            getApplication(),
            incidentId,
            title,
            body,
        )
    }

    private fun handleRealtimeMessage(event: SocketClient.MessageEvent) {
        val msg = event.message ?: return
        val roomKey = when {
            !event.incidentId.isNullOrBlank() && event.incidentId != "null" -> event.incidentId
            !event.conversationId.isNullOrBlank() -> "c-${event.conversationId}"
            else -> return
        }
        val activeId = _session.value.activeIncidentId
        if (activeId != null && (activeId == roomKey || activeId == event.incidentId)) {
            _session.update { sess ->
                if (sess.chatMessages.any { it.id == msg.id }) sess
                else sess.copy(chatMessages = sess.chatMessages + msg)
            }
            val stamp = listOfNotNull(msg.createdAt, msg.text).joinToString("|")
            lastSeenActivity = lastSeenActivity + (roomKey to stamp)
            // Đang xem thread → đánh dấu đã đọc
            val userId = _session.value.user?.userId
            if (userId != null) {
                viewModelScope.launch(Dispatchers.IO) {
                    runCatching {
                        ApiClient.markChatRead(userId, roomKey, event.conversationId)
                    }
                    refreshIncidents()
                }
            }
            return
        }
        // Tablet's own sends are echoed to zone — don't preview those
        if (msg.sender in setOf("tablet", "worker", "checker")) {
            viewModelScope.launch { refreshIncidents() }
            return
        }
        // Optimistic unread bump
        _session.update { sess ->
            sess.copy(
                incidents = sess.incidents.map { inc ->
                    if (inc.incidentId == roomKey ||
                        (event.conversationId != null && inc.conversationId == event.conversationId)
                    ) {
                        inc.copy(unreadCount = inc.unreadCount + 1)
                    } else {
                        inc
                    }
                },
            )
        }
        val title = event.previewSenderName?.ifBlank { null }
            ?: msg.senderName.ifBlank { "Chat sự cố" }
        val body = event.previewLastMessage ?: msg.text
        showHeadsUp(roomKey, title, body, messageId = msg.id)
        val stamp = listOfNotNull(msg.createdAt, msg.text).joinToString("|")
        lastSeenActivity = lastSeenActivity + (roomKey to stamp)
        viewModelScope.launch { refreshIncidents() }
    }

    private suspend fun refreshMessagesInternal(incidentId: String) {
        withContext(Dispatchers.IO) {
            runCatching {
                val prev = _session.value.chatMessages.associateBy { it.id }
                val msgs = ApiClient.fetchMessages(incidentId).map { m ->
                    val old = prev[m.id]
                    if (old == null) m
                    else m.copy(translations = old.translations + m.translations)
                }
                _session.update { it.copy(chatMessages = msgs) }
                runCatching {
                    val s = _session.value
                    val list = ApiClient.fetchIncidents(s.selectedZoneId, s.user?.userId)
                    _session.update { it.copy(incidents = list) }
                }
            }
        }
    }

    private fun upsertDevice(deviceId: String, state: DeviceSessionState) {
        _session.update {
            it.copy(deviceStates = it.deviceStates + (deviceId to state))
        }
    }

    private fun nowTimeLabel(): String =
        LocalTime.now().format(DateTimeFormatter.ofPattern("HH:mm"))

    override fun onCleared() {
        closeIncidentChat()
        stopIncidentWatch()
        stopGlobalSocket()
        SocketClient.disconnect()
        super.onCleared()
    }
}

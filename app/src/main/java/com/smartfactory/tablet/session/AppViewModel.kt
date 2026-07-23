package com.smartfactory.tablet.session

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.smartfactory.tablet.data.AnswerState
import com.smartfactory.tablet.data.AnswerValue
import com.smartfactory.tablet.data.ApiClient
import com.smartfactory.tablet.data.ApiException
import com.smartfactory.tablet.data.AppSession
import com.smartfactory.tablet.data.AuthUser
import com.smartfactory.tablet.data.DeviceSessionState
import com.smartfactory.tablet.data.DeviceWorkStatus
import com.smartfactory.tablet.data.MockData
import com.smartfactory.tablet.data.UserType
import com.smartfactory.tablet.data.Zone
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.time.LocalTime
import java.time.format.DateTimeFormatter

sealed class LoginResult {
    data class Success(val user: AuthUser) : LoginResult()
    data object InvalidCredentials : LoginResult()
    data object AdminNotAllowed : LoginResult()
    data class Error(val message: String) : LoginResult()
}

class AppViewModel : ViewModel() {
    private val _session = MutableStateFlow(AppSession())
    val session: StateFlow<AppSession> = _session.asStateFlow()

    private val _toast = MutableStateFlow<String?>(null)
    val toast: StateFlow<String?> = _toast.asStateFlow()

    fun consumeToast() {
        _toast.value = null
    }

    fun showToast(message: String) {
        _toast.value = message
    }

    fun login(username: String, password: String, onDone: (LoginResult) -> Unit) {
        viewModelScope.launch {
            _session.update { it.copy(loading = true) }
            val result = withContext(Dispatchers.IO) {
                try {
                    val user = ApiClient.login(username, password)
                    when {
                        user.userType != UserType.Tablet -> LoginResult.AdminNotAllowed
                        else -> {
                            val zones = ApiClient.fetchZones()
                            val shift = ApiClient.fetchCurrentShift()
                            _session.update {
                                it.copy(
                                    user = user,
                                    selectedZoneId = user.zoneId,
                                    selectedZoneName = user.zoneName,
                                    zones = zones,
                                    shiftId = shift.shiftId,
                                    shiftLabel = shift.shiftLabel,
                                    sessionDate = shift.sessionDate,
                                    canSubmit = shift.canSubmit,
                                    loading = false,
                                )
                            }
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
            if (result is LoginResult.AdminNotAllowed) {
                // clear any partial
            }
            onDone(result)
        }
    }

    fun logout() {
        _session.value = AppSession()
    }

    fun selectZone(zone: Zone, onDone: (Boolean) -> Unit = {}) {
        viewModelScope.launch {
            _session.update {
                it.copy(
                    selectedZoneId = zone.id,
                    selectedZoneName = zone.name,
                    loading = true,
                )
            }
            val ok = refreshDevicesInternal()
            _session.update { it.copy(loading = false) }
            onDone(ok)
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
                            shiftLabel = shift.shiftLabel,
                            sessionDate = shift.sessionDate,
                            canSubmit = shift.canSubmit,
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
        try {
            val devices = ApiClient.fetchMachines(zoneId, date)
            val states = devices.associate { d ->
                d.id to DeviceSessionState(
                    status = d.workStatus,
                    lastCheck = d.lastCheck,
                )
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
        onDone: (Boolean) -> Unit,
    ) {
        viewModelScope.launch {
            val s = _session.value
            if (!s.canSubmit) {
                showToast("Ngoài cửa sổ gửi — không thể gửi báo cáo")
                onDone(false)
                return@launch
            }
            val current = deviceState(deviceId)
            if (current.status == DeviceWorkStatus.Submitted) {
                showToast("Thiết bị này đã gửi trong ca hiện tại")
                onDone(false)
                return@launch
            }
            val allQuestions = MockData.sampleChecklist.groups.flatMap { it.questions }
            val answered = allQuestions.count { answers[it.id]?.value != null }
            if (answered < allQuestions.size) {
                showToast("Còn ${allQuestions.size - answered} câu chưa trả lời")
                onDone(false)
                return@launch
            }
            if (checkedBy.isBlank()) {
                showToast("Vui lòng gõ họ tên xác nhận (CheckedBy)")
                onDone(false)
                return@launch
            }
            val fails = allQuestions.filter { answers[it.id]?.value == AnswerValue.Fail }
            for (q in fails) {
                val a = answers[q.id]
                if (a?.note.isNullOrBlank()) {
                    showToast("NG cần lý do: ${q.text}")
                    onDone(false)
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
                onDone(false)
                return@launch
            }

            val ok = withContext(Dispatchers.IO) {
                try {
                    ApiClient.submitCheck(
                        machineId = deviceId.toInt(),
                        shiftId = shiftId,
                        userId = s.user?.userId,
                        checkedBy = checkedBy.trim(),
                        status = status,
                        errorDescription = errorDescription,
                    )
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
                        answers = answers,
                        generalNote = generalNote,
                        checkedBy = checkedBy.trim(),
                        progress = progress,
                        lastCheck = nowTimeLabel(),
                    ),
                )
                showToast(
                    if (hasNg) "Đã gửi NG → DailyChecks + TaskIncidents"
                    else "Đã gửi OK → DailyChecks",
                )
                refreshDevicesInternal()
            }
            onDone(ok)
        }
    }

    private fun upsertDevice(deviceId: String, state: DeviceSessionState) {
        _session.update {
            it.copy(deviceStates = it.deviceStates + (deviceId to state))
        }
    }

    private fun nowTimeLabel(): String =
        LocalTime.now().format(DateTimeFormatter.ofPattern("HH:mm"))
}

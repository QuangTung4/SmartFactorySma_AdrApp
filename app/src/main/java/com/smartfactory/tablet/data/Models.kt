package com.smartfactory.tablet.data

enum class UserType { Admin, Tablet }

enum class DeviceWorkStatus { Todo, Draft, Submitted, Missed }

enum class AnswerValue { Pass, Fail, Na }

data class AuthUser(
    val userId: Int,
    val username: String,
    val userType: UserType,
    val zoneId: String? = null,
    val zoneName: String? = null,
    val zoneCode: String? = null,
)

data class Zone(
    val id: String,
    val code: String,
    val name: String,
    val icon: String,
    val colorArgb: Long,
)

data class Device(
    val id: String,
    val code: String,
    val name: String,
    val location: String,
    val zoneId: String,
    val workStatus: DeviceWorkStatus = DeviceWorkStatus.Todo,
    val lastCheck: String? = null,
)

data class Question(
    val id: String,
    val text: String,
    val hint: String? = null,
)

data class ChecklistGroup(
    val id: String,
    val title: String,
    val questions: List<Question>,
)

data class Checklist(
    val deviceId: String,
    val groups: List<ChecklistGroup>,
)

data class AnswerState(
    val value: AnswerValue? = null,
    val note: String = "",
)

data class DeviceSessionState(
    val status: DeviceWorkStatus = DeviceWorkStatus.Todo,
    val answers: Map<String, AnswerState> = emptyMap(),
    val generalNote: String = "",
    val checkedBy: String = "",
    val progress: Int = 0,
    val lastCheck: String? = null,
)

data class ShiftInfo(
    val shiftId: Int,
    val shiftCode: String,
    val shiftLabel: String,
    val sessionDate: String,
    val canSubmit: Boolean,
    val formOpenTime: String = "",
    val formDeadlineTime: String = "",
)

data class AppSession(
    val user: AuthUser? = null,
    val selectedZoneId: String? = null,
    val selectedZoneName: String? = null,
    val zones: List<Zone> = emptyList(),
    val devices: List<Device> = emptyList(),
    val deviceStates: Map<String, DeviceSessionState> = emptyMap(),
    val canSubmit: Boolean = true,
    val shiftId: Int? = null,
    val shiftLabel: String = "Ca sáng",
    val sessionDate: String = "",
    val loading: Boolean = false,
)

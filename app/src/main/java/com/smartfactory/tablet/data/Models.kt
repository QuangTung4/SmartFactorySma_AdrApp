package com.smartfactory.tablet.data

enum class UserType { Worker, Checker, Manager, Ceo }

fun UserType.isShopFloor(): Boolean = this == UserType.Worker || this == UserType.Checker

fun parseUserType(raw: String?): UserType = when (raw?.lowercase()) {
    "checker" -> UserType.Checker
    "manager" -> UserType.Manager
    "ceo", "admin" -> UserType.Ceo
    "worker", "tablet" -> UserType.Worker
    else -> UserType.Worker
}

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

data class CheckerSummaryTotals(
    val total: Int,
    val ok: Int,
    val ng: Int,
    val missing: Int,
    val unchecked: Int,
    val compliance: Double,
    val sessionDate: String,
    val shiftCode: String?,
    val zoneId: String?,
    val periodMode: String? = null,
    val dateFrom: String? = null,
    val dateTo: String? = null,
)

data class CheckerSummaryRow(
    val machineId: String,
    val deviceCode: String,
    val deviceName: String,
    val zoneId: String?,
    val zoneCode: String,
    val zoneName: String,
    val reportStatus: String,
    val checkedBy: String?,
    val checkedAt: String?,
    val shiftCode: String?,
    val checkDate: String? = null,
)

data class CheckerSummaryResponse(
    val summary: CheckerSummaryTotals,
    val machines: List<CheckerSummaryRow>,
)

data class ReportDocumentItem(
    val documentId: String,
    val fileName: String,
    val byteSize: Int,
    val direction: String,
    val periodLabel: String?,
    val dateFrom: String?,
    val dateTo: String?,
    val shiftCode: String?,
    val zoneCodes: String?,
    val source: String,
    val createdAt: String?,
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
    /** Raw DailyChecks.CheckStatus from API: OK / NG / MISSING / null. */
    val checkStatus: String? = null,
    val checkedBy: String? = null,
    /** Machines.CurrentStatus: normal / error / maintenance. */
    val machineStatus: String? = null,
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
    val checkStatus: String? = null,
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
    val selectedZoneCode: String? = null,
    val zones: List<Zone> = emptyList(),
    val devices: List<Device> = emptyList(),
    val deviceStates: Map<String, DeviceSessionState> = emptyMap(),
    val incidents: List<IncidentSummary> = emptyList(),
    val chatMessages: List<ChatMessage> = emptyList(),
    val activeIncidentId: String? = null,
    /** UI locale for compose/send SourceLang — vi|en|ko (mirrors Web useLocale). */
    val uiLocale: String = "vi",
    val canSubmit: Boolean = true,
    val shiftId: Int? = null,
    val shiftCode: String = "",
    val shiftLabel: String = "Ca sáng",
    val sessionDate: String = "",
    val formOpenTime: String = "",
    val formDeadlineTime: String = "",
    val loading: Boolean = false,
)

data class IncidentSummary(
    val incidentId: String,
    val conversationId: String?,
    val isActive: Boolean,
    val chatLocked: Boolean,
    val incidentStatus: String,
    val reason: String?,
    val machineId: String,
    val deviceCode: String,
    val deviceName: String,
    val zoneCode: String?,
    val zoneName: String?,
    val checkedBy: String?,
    val sessionDate: String?,
    val shiftLabel: String?,
    val lastMessage: String?,
    val lastMessageAt: String?,
    val messageCount: Int,
    val isOpen: Boolean = incidentStatus != "resolved" && isActive,
    val lastActivityAt: String? = lastMessageAt,
    val unreadCount: Int = 0,
    /** incident | direct */
    val conversationKind: String = "incident",
    val peerUserType: String? = null,
) {
    val isDirect: Boolean
        get() = conversationKind.equals("direct", ignoreCase = true) ||
            incidentId.startsWith("c-")
}

data class ChatMessage(
    val id: String,
    val text: String,
    /** admin | tablet | worker | checker | ceo | manager | system */
    val sender: String,
    val senderName: String,
    val createdAt: String?,
    /** Language at compose time (vi|en|ko) — Messages.SourceLang */
    val sourceLang: String? = null,
    /** Cached translations from MessageTranslations (vi/en/ko) — same as Web. */
    val translations: Map<String, String> = emptyMap(),
    val messageType: String = "text",
    val mediaUrl: String? = null,
)

/** Peer typing indicator from Socket.IO (same contract as Web). */
data class PeerTyping(
    val userId: Int?,
    val username: String,
    val userType: String,
)

enum class ChatLang(val code: String, val label: String) {
    Vi("vi", "Tiếng Việt"),
    En("en", "English"),
    Ko("ko", "한국어"),
}

data class SubmitCheckResult(
    val checkId: Long?,
    val incidentId: String?,
    val status: String,
)

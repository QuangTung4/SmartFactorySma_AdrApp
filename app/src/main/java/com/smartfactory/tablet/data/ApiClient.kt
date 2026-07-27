package com.smartfactory.tablet.data

import com.smartfactory.tablet.BuildConfig
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.MultipartBody
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.asRequestBody
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONArray
import org.json.JSONObject
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import java.io.File
import java.util.concurrent.TimeUnit

class ApiException(message: String) : Exception(message)

object ApiClient {
    private val jsonMedia = "application/json; charset=utf-8".toMediaType()
    private val client = OkHttpClient.Builder()
        .connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(20, TimeUnit.SECONDS)
        .build()

    private fun url(path: String): String {
        val base = BuildConfig.API_BASE_URL.trimEnd('/')
        return "$base/${path.trimStart('/')}"
    }

    /** Absolute URL for /uploads/... media paths. */
    fun absoluteMediaUrl(pathOrUrl: String?): String? {
        if (pathOrUrl.isNullOrBlank()) return null
        if (pathOrUrl.startsWith("http://") || pathOrUrl.startsWith("https://")) return pathOrUrl
        return url(pathOrUrl.trimStart('/'))
    }

    fun downloadBitmap(absoluteUrl: String): Bitmap {
        val req = Request.Builder().url(absoluteUrl).get().build()
        client.newCall(req).execute().use { response ->
            if (!response.isSuccessful) {
                throw ApiException("Tải ảnh HTTP ${response.code}")
            }
            val bytes = response.body?.bytes() ?: throw ApiException("Ảnh trống")
            return BitmapFactory.decodeByteArray(bytes, 0, bytes.size)
                ?: throw ApiException("Không giải mã được ảnh")
        }
    }

    private fun execute(request: Request): JSONObject {
        client.newCall(request).execute().use { response ->
            val body = response.body?.string().orEmpty()
            if (!response.isSuccessful) {
                val msg = runCatching { JSONObject(body).optString("error") }
                    .getOrNull()
                    ?.takeIf { it.isNotBlank() }
                    ?: "HTTP ${response.code}"
                throw ApiException(msg)
            }
            if (body.isBlank()) return JSONObject()
            return if (body.trimStart().startsWith("[")) {
                JSONObject().put("items", JSONArray(body))
            } else {
                JSONObject(body)
            }
        }
    }

    fun login(username: String, password: String): AuthUser {
        val payload = JSONObject()
            .put("username", username)
            .put("password", password)
            .toString()
            .toRequestBody(jsonMedia)
        val req = Request.Builder().url(url("api/auth/login")).post(payload).build()
        val obj = execute(req)
        val type = parseUserType(obj.optString("userType"))
        val zoneId = obj.opt("zoneId").let { if (it == JSONObject.NULL || it == null) null else it.toString() }
        val zoneCode = obj.optString("zoneCode").ifBlank { null }
        return AuthUser(
            userId = obj.getInt("userId"),
            username = obj.getString("username"),
            userType = type,
            zoneId = zoneId,
            zoneName = ContentLabels.zone(zoneCode, obj.optString("zoneName").ifBlank { null }),
            zoneCode = zoneCode,
        )
    }

    fun fetchZones(userId: Int? = null): List<Zone> {
        val q = if (userId != null) "?userId=$userId" else ""
        val req = Request.Builder().url(url("api/zones$q")).get().build()
        val arr = execute(req).getJSONArray("items")
        return buildList {
            for (i in 0 until arr.length()) {
                val o = arr.getJSONObject(i)
                val code = o.getString("code")
                val style = ZoneStyle.forCode(code)
                add(
                    Zone(
                        id = o.getInt("id").toString(),
                        code = code,
                        name = ContentLabels.zone(code, o.getString("name")),
                        icon = style.icon,
                        colorArgb = style.colorArgb,
                    ),
                )
            }
        }
    }

    fun fetchCurrentShift(): ShiftInfo {
        val req = Request.Builder().url(url("api/shifts/current")).get().build()
        val o = execute(req)
        return ShiftInfo(
            shiftId = o.getInt("shiftId"),
            shiftCode = o.getString("shiftCode"),
            shiftLabel = ContentLabels.shift(
                o.getString("shiftCode"),
                o.getString("shiftLabel"),
            ),
            sessionDate = o.getString("sessionDate"),
            canSubmit = o.getBoolean("canSubmit"),
            formOpenTime = o.optString("formOpenTime"),
            formDeadlineTime = o.optString("formDeadlineTime"),
        )
    }

    fun fetchMachines(zoneId: String, date: String, userId: Int? = null): List<Device> {
        val uid = if (userId != null) "&userId=$userId" else ""
        val req = Request.Builder()
            .url(url("api/zones/$zoneId/machines?date=$date$uid"))
            .get()
            .build()
        val arr = execute(req).getJSONArray("items")
        return buildList {
            for (i in 0 until arr.length()) {
                val o = arr.getJSONObject(i)
                val work = when (o.optString("workStatus")) {
                    "submitted" -> DeviceWorkStatus.Submitted
                    "missed" -> DeviceWorkStatus.Missed
                    "draft" -> DeviceWorkStatus.Draft
                    else -> DeviceWorkStatus.Todo
                }
                val zoneCode = o.optString("zoneCode").ifBlank { null }
                add(
                    Device(
                        id = o.getString("id"),
                        code = o.getString("code"),
                        name = ContentLabels.machine(
                            o.getString("code"),
                            o.getString("name"),
                        ),
                        location = ContentLabels.zone(
                            zoneCode,
                            o.optString("location").ifBlank { null },
                        ),
                        zoneId = o.getInt("zoneId").toString(),
                        workStatus = work,
                        checkStatus = o.optString("checkStatus").ifBlank { null }
                            ?.takeIf { it != "null" },
                        checkedBy = o.optString("checkedBy").ifBlank { null }
                            ?.takeIf { it != "null" },
                        machineStatus = o.optString("machineStatus").ifBlank { null }
                            ?.takeIf { it != "null" },
                        lastCheck = o.optString("lastCheck").ifBlank { null },
                    ),
                )
            }
        }
    }

    fun submitCheck(
        machineId: Int,
        shiftId: Int,
        userId: Int?,
        checkedBy: String,
        status: String,
        errorDescription: String?,
    ): SubmitCheckResult {
        val payload = JSONObject()
            .put("machineId", machineId)
            .put("shiftId", shiftId)
            .put("userId", userId)
            .put("checkedBy", checkedBy)
            .put("status", status)
            .put("errorDescription", errorDescription)
            .put("incidentImageUrl", "local://pending")
            .toString()
            .toRequestBody(jsonMedia)
        val req = Request.Builder().url(url("api/checks")).post(payload).build()
        val o = execute(req)
        val incidentRaw = o.opt("incidentId")
        val incidentId = when {
            incidentRaw == null || incidentRaw == JSONObject.NULL -> null
            else -> incidentRaw.toString().takeIf { it.isNotBlank() && it != "null" }
        }
        return SubmitCheckResult(
            checkId = o.optLong("checkId").takeIf { o.has("checkId") },
            incidentId = incidentId,
            status = o.optString("status", status),
        )
    }

    fun fetchIncidents(zoneId: String?, userId: Int?): List<IncidentSummary> {
        val q = buildList {
            if (!zoneId.isNullOrBlank()) add("zoneId=$zoneId")
            if (userId != null) add("userId=$userId")
        }.joinToString("&")
        val req = Request.Builder().url(url("api/tablet/incidents?$q")).get().build()
        val arr = execute(req).getJSONArray("items")
        return buildList {
            for (i in 0 until arr.length()) {
                val o = arr.getJSONObject(i)
                add(
                    IncidentSummary(
                        incidentId = o.getString("incidentId"),
                        conversationId = o.optString("conversationId").ifBlank { null }
                            ?.takeIf { it != "null" },
                        isActive = o.optBoolean("isActive", false),
                        chatLocked = o.optBoolean("chatLocked", false),
                        incidentStatus = o.optString("incidentStatus"),
                        reason = o.optString("reason").ifBlank { null },
                        machineId = o.optString("machineId"),
                        deviceCode = o.getString("deviceCode"),
                        deviceName = ContentLabels.machine(
                            o.getString("deviceCode"),
                            o.optString("deviceName"),
                        ),
                        zoneCode = o.optString("zoneCode").ifBlank { null },
                        zoneName = ContentLabels.zone(
                            o.optString("zoneCode").ifBlank { null },
                            o.optString("zoneName").ifBlank { null },
                        ),
                        checkedBy = o.optString("checkedBy").ifBlank { null },
                        sessionDate = o.optString("sessionDate").ifBlank { null },
                        shiftLabel = ContentLabels.shift(
                            o.optString("shiftCode").ifBlank { null },
                            o.optString("shiftLabel").ifBlank { null },
                        ),
                        lastMessage = o.optString("lastMessage").ifBlank { null },
                        lastMessageAt = o.optString("lastMessageAt").ifBlank { null },
                        messageCount = o.optInt("messageCount", 0),
                        isOpen = o.optBoolean(
                            "isOpen",
                            o.optBoolean("isActive", false) &&
                                o.optString("incidentStatus") != "resolved",
                        ),
                        lastActivityAt = o.optString("lastActivityAt").ifBlank { null }
                            ?: o.optString("lastMessageAt").ifBlank { null },
                        unreadCount = o.optInt("unreadCount", 0),
                    ),
                )
            }
        }
    }

    fun fetchMessages(incidentId: String): List<ChatMessage> {
        val req = Request.Builder()
            .url(url("api/tablet/incidents/$incidentId/messages"))
            .get()
            .build()
        val arr = execute(req).getJSONArray("items")
        return buildList {
            for (i in 0 until arr.length()) {
                val o = arr.getJSONObject(i)
                add(parseChatMessage(o))
            }
        }
    }

    fun sendTabletMessage(
        incidentId: String,
        userId: Int,
        text: String,
        sourceLang: String? = null,
        messageType: String = "text",
        mediaUrl: String? = null,
    ): ChatMessage {
        val payload = JSONObject()
            .put("userId", userId)
            .put("text", text)
            .put("messageType", messageType)
        if (!sourceLang.isNullOrBlank()) {
            payload.put("sourceLang", sourceLang)
        }
        if (!mediaUrl.isNullOrBlank()) {
            payload.put("mediaUrl", mediaUrl)
        }
        val req = Request.Builder()
            .url(url("api/tablet/incidents/$incidentId/messages"))
            .post(payload.toString().toRequestBody(jsonMedia))
            .build()
        return parseChatMessage(execute(req))
    }

    fun uploadChatImage(file: File): String {
        val body = MultipartBody.Builder()
            .setType(MultipartBody.FORM)
            .addFormDataPart(
                "image",
                file.name,
                file.asRequestBody("image/jpeg".toMediaType()),
            )
            .build()
        val req = Request.Builder()
            .url(url("api/chat/upload"))
            .post(body)
            .build()
        val o = execute(req)
        return o.optString("mediaUrl").ifBlank { o.optString("url") }
            .ifBlank { throw ApiException("Upload không trả mediaUrl") }
    }

    /**
     * Same endpoint as Web Manager — fills MessageTranslations cache (vi/en/ko).
     */
    fun translateMessage(messageId: String, targetLang: String): ChatMessageTranslation {
        val payload = JSONObject()
            .put("targetLang", targetLang)
            .toString()
            .toRequestBody(jsonMedia)
        val req = Request.Builder()
            .url(url("api/manager/messages/$messageId/translate"))
            .post(payload)
            .build()
        val o = execute(req)
        val trObj = o.optJSONObject("translations")
        val map = mutableMapOf<String, String>()
        if (trObj != null) {
            for (key in trObj.keys()) {
                val v = trObj.optString(key)
                if (v.isNotBlank()) map[key] = v
            }
        }
        val translated = o.optString("translatedText").ifBlank {
            map[targetLang].orEmpty()
        }
        return ChatMessageTranslation(
            messageId = o.optString("messageId", messageId),
            targetLang = o.optString("targetLang", targetLang),
            translatedText = translated,
            originalText = o.optString("text"),
            translations = map,
        )
    }

    fun registerPushToken(
        userId: Int,
        platform: String,
        token: String,
        endpoint: String? = null,
        p256dh: String? = null,
        auth: String? = null,
    ) {
        val payload = JSONObject()
            .put("userId", userId)
            .put("platform", platform)
            .put("token", token)
        if (!endpoint.isNullOrBlank()) payload.put("endpoint", endpoint)
        if (!p256dh.isNullOrBlank()) payload.put("p256dh", p256dh)
        if (!auth.isNullOrBlank()) payload.put("auth", auth)
        val req = Request.Builder()
            .url(url("api/push/register"))
            .post(payload.toString().toRequestBody(jsonMedia))
            .build()
        execute(req)
    }

    fun markChatRead(userId: Int, incidentId: String) {
        val payload = JSONObject()
            .put("userId", userId)
            .put("incidentId", incidentId.toLongOrNull() ?: incidentId)
            .toString()
            .toRequestBody(jsonMedia)
        val req = Request.Builder()
            .url(url("api/chat/mark-read"))
            .post(payload)
            .build()
        execute(req)
    }

    private fun parseChatMessage(o: JSONObject): ChatMessage {
        val trObj = o.optJSONObject("translations")
        val map = mutableMapOf<String, String>()
        if (trObj != null) {
            for (key in trObj.keys()) {
                val v = trObj.optString(key)
                if (v.isNotBlank()) map[key] = v
            }
        }
        return ChatMessage(
            id = o.getString("id"),
            text = o.getString("text"),
            sender = o.optString("sender", "tablet"),
            senderName = o.optString("senderName"),
            createdAt = o.optString("createdAt").ifBlank { null },
            sourceLang = o.optString("sourceLang").ifBlank { null },
            translations = map,
            messageType = o.optString("messageType", "text").ifBlank { "text" },
            mediaUrl = o.optString("mediaUrl").ifBlank { null },
        )
    }
}

data class ChatMessageTranslation(
    val messageId: String,
    val targetLang: String,
    val translatedText: String,
    val originalText: String,
    val translations: Map<String, String>,
)

private data class ZoneStyle(val icon: String, val colorArgb: Long) {
    companion object {
        /** Codes match SmartFactoryDB Zones.ZoneCode (BP1…BP6). */
        fun forCode(code: String): ZoneStyle = when (code.uppercase()) {
            "BP1" -> ZoneStyle("Factory", 0xFF1B5A8AL)
            "BP2" -> ZoneStyle("Wrench", 0xFFE86B12L)
            "BP3" -> ZoneStyle("Zap", 0xFFE6A800L)
            "BP4" -> ZoneStyle("Badge", 0xFF9B3DCCL)
            "BP5" -> ZoneStyle("Shield", 0xFF2E9B57L)
            "BP6" -> ZoneStyle("Forklift", 0xFF2299B3L)
            "BP7" -> ZoneStyle("Factory", 0xFF3D5A80L)
            "BP8" -> ZoneStyle("Wrench", 0xFFC45C26L)
            "BP9" -> ZoneStyle("Zap", 0xFF5C6BC0L)
            "BP10" -> ZoneStyle("Shield", 0xFF00897BL)
            else -> ZoneStyle("Factory", 0xFF1B5A8AL)
        }
    }
}

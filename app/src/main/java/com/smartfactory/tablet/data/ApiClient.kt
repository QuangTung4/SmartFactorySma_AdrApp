package com.smartfactory.tablet.data

import com.smartfactory.tablet.BuildConfig
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONArray
import org.json.JSONObject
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
        val type = when (obj.optString("userType")) {
            "admin" -> UserType.Admin
            else -> UserType.Tablet
        }
        val zoneId = obj.opt("zoneId").let { if (it == JSONObject.NULL || it == null) null else it.toString() }
        return AuthUser(
            userId = obj.getInt("userId"),
            username = obj.getString("username"),
            userType = type,
            zoneId = zoneId,
            zoneName = obj.optString("zoneName").ifBlank { null },
            zoneCode = obj.optString("zoneCode").ifBlank { null },
        )
    }

    fun fetchZones(): List<Zone> {
        val req = Request.Builder().url(url("api/zones")).get().build()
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
                        name = o.getString("name"),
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
            shiftLabel = o.getString("shiftLabel"),
            sessionDate = o.getString("sessionDate"),
            canSubmit = o.getBoolean("canSubmit"),
            formOpenTime = o.optString("formOpenTime"),
            formDeadlineTime = o.optString("formDeadlineTime"),
        )
    }

    fun fetchMachines(zoneId: String, date: String): List<Device> {
        val req = Request.Builder()
            .url(url("api/zones/$zoneId/machines?date=$date"))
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
                add(
                    Device(
                        id = o.getString("id"),
                        code = o.getString("code"),
                        name = o.getString("name"),
                        location = o.optString("location"),
                        zoneId = o.getInt("zoneId").toString(),
                        workStatus = work,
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
    ): JSONObject {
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
        return execute(req)
    }
}

private data class ZoneStyle(val icon: String, val colorArgb: Long) {
    companion object {
        fun forCode(code: String): ZoneStyle = when (code) {
            "zone-a" -> ZoneStyle("Factory", 0xFF1B5A8AL)
            "zone-b" -> ZoneStyle("Wrench", 0xFFE86B12L)
            "zone-c" -> ZoneStyle("Zap", 0xFFE6A800L)
            "zone-tech" -> ZoneStyle("Badge", 0xFF9B3DCCL)
            "zone-power" -> ZoneStyle("Shield", 0xFF2E9B57L)
            "zone-wh" -> ZoneStyle("Forklift", 0xFF2299B3L)
            else -> ZoneStyle("Factory", 0xFF1B5A8AL)
        }
    }
}

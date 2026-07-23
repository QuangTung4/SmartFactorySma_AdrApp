package com.smartfactory.tablet.data

/**
 * Display labels aligned with Web contentLabels.ts.
 * Prefer DB ZoneName / MachineName from API; synthesize BP#/TB# only when missing.
 */
object ContentLabels {
    fun zone(code: String?, nameFallback: String?): String {
        val fb = nameFallback?.trim().orEmpty()
        if (fb.isNotBlank()) return fb
        val c = code?.trim().orEmpty()
        val m = Regex("""^BP(\d+)$""", RegexOption.IGNORE_CASE).find(c)
        if (m != null) return "Bộ phận ${m.groupValues[1]}"
        return c.ifBlank { "—" }
    }

    fun machine(code: String?, nameFallback: String?): String {
        val fb = nameFallback?.trim().orEmpty()
        if (fb.isNotBlank()) return fb
        val c = code?.trim().orEmpty()
        val m = Regex("""^TB(\d+)$""", RegexOption.IGNORE_CASE).find(c)
        if (m != null) return "Thiết bị ${m.groupValues[1]}"
        return c.ifBlank { "—" }
    }

    /** Tablet identity — Users.Username, cùng format Web (tablet1 → Tablet 1) */
    fun tablet(username: String?, fallback: String? = null): String {
        val raw = username?.trim().orEmpty().ifBlank { fallback?.trim().orEmpty() }
        if (raw.isBlank()) return "Tablet"
        val m = Regex("""^tablet(\d+)$""", RegexOption.IGNORE_CASE).find(raw)
        if (m != null) return "Tablet ${m.groupValues[1]}"
        if (raw.equals("tablet", ignoreCase = true)) return "Tablet"
        return raw
    }

    fun shift(code: String?, nameFallback: String?): String {
        val c = code?.trim()?.uppercase().orEmpty()
        return when (c) {
            "DAY" -> "Ca sáng"
            "NIGHT" -> "Ca đêm"
            else -> nameFallback?.takeIf { it.isNotBlank() } ?: c.ifBlank { "—" }
        }
    }

    /** Matches Web report.status.* (VI). */
    fun checkStatus(checkStatus: String?, workStatus: DeviceWorkStatus): String {
        return when (checkStatus?.uppercase()) {
            "OK" -> "OK"
            "NG" -> "NG"
            "MISSING" -> "Quá hạn"
            else -> when (workStatus) {
                DeviceWorkStatus.Todo -> "Chưa kiểm"
                DeviceWorkStatus.Draft -> "Đang làm dở"
                DeviceWorkStatus.Submitted -> "Đã gửi"
                DeviceWorkStatus.Missed -> "Quá hạn"
            }
        }
    }
}

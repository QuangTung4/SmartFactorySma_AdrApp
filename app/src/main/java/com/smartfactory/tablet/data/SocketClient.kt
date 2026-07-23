package com.smartfactory.tablet.data

import android.os.Handler
import android.os.Looper
import com.smartfactory.tablet.BuildConfig
import io.socket.client.IO
import io.socket.client.Socket
import org.json.JSONObject
import java.net.URI

/**
 * Socket.IO typing client — same contract as Web `src/lib/socket.ts`.
 * Events: join / leave / typing:start / typing:stop → listen `typing`.
 */
object SocketClient {
    data class TypingEvent(
        val incidentId: String,
        val userId: Int?,
        val username: String,
        val userType: String,
        val isTyping: Boolean,
    )

    private val mainHandler = Handler(Looper.getMainLooper())
    private var socket: Socket? = null
    private var typingListener: ((TypingEvent) -> Unit)? = null

    private fun baseUri(): URI {
        val raw = BuildConfig.API_BASE_URL.trimEnd('/')
        return URI.create(raw)
    }

    @Synchronized
    fun connect() {
        if (socket?.connected() == true) return
        if (socket != null) {
            socket?.connect()
            return
        }
        val opts = IO.Options().apply {
            path = "/socket.io"
            transports = arrayOf("websocket", "polling")
            reconnection = true
        }
        val s = IO.socket(baseUri(), opts)
        s.on(Socket.EVENT_CONNECT) {
            // no-op
        }
        s.on("typing") { args ->
            val o = args.firstOrNull() as? JSONObject ?: return@on
            val event = TypingEvent(
                incidentId = o.optString("incidentId"),
                userId = if (o.isNull("userId")) null else o.optInt("userId"),
                username = o.optString("username"),
                userType = o.optString("userType"),
                isTyping = o.optBoolean("isTyping", false),
            )
            val listener = typingListener
            mainHandler.post { listener?.invoke(event) }
        }
        socket = s
        s.connect()
    }

    fun setTypingListener(listener: ((TypingEvent) -> Unit)?) {
        typingListener = listener
    }

    fun joinIncident(
        incidentId: String,
        userId: Int?,
        username: String,
        userType: String,
    ) {
        connect()
        val payload = JSONObject()
            .put("incidentId", incidentId)
            .put("userId", userId ?: JSONObject.NULL)
            .put("username", username)
            .put("userType", userType)
        socket?.emit("join", payload)
    }

    fun leaveIncident(incidentId: String, userId: Int?) {
        val payload = JSONObject()
            .put("incidentId", incidentId)
            .put("userId", userId ?: JSONObject.NULL)
        socket?.emit("leave", payload)
    }

    fun typingStart(
        incidentId: String,
        userId: Int?,
        username: String,
        userType: String,
    ) {
        connect()
        val payload = JSONObject()
            .put("incidentId", incidentId)
            .put("userId", userId ?: JSONObject.NULL)
            .put("username", username)
            .put("userType", userType)
        socket?.emit("typing:start", payload)
    }

    fun typingStop(
        incidentId: String,
        userId: Int?,
        username: String,
        userType: String,
    ) {
        val payload = JSONObject()
            .put("incidentId", incidentId)
            .put("userId", userId ?: JSONObject.NULL)
            .put("username", username)
            .put("userType", userType)
        socket?.emit("typing:stop", payload)
    }

    @Synchronized
    fun disconnect() {
        typingListener = null
        socket?.off()
        socket?.disconnect()
        socket = null
    }
}

package com.smartfactory.tablet.data

import android.os.Handler
import android.os.Looper
import android.util.Log
import com.smartfactory.tablet.BuildConfig
import io.socket.client.IO
import io.socket.client.Socket
import org.json.JSONObject
import java.net.URI

/**
 * Socket.IO client — typing + realtime chat events (parity with Web).
 */
object SocketClient {
    private const val TAG = "SocketClient"

    data class TypingEvent(
        val incidentId: String,
        val userId: Int?,
        val username: String,
        val userType: String,
        val isTyping: Boolean,
    )

    data class MessageEvent(
        val incidentId: String,
        val conversationId: String?,
        val zoneId: String?,
        val message: ChatMessage?,
        val previewLastMessage: String?,
        val previewSenderName: String?,
    )

    private val mainHandler = Handler(Looper.getMainLooper())
    private var socket: Socket? = null
    private var typingListener: ((TypingEvent) -> Unit)? = null
    private var messageListener: ((MessageEvent) -> Unit)? = null
    private var conversationListener: ((MessageEvent) -> Unit)? = null
    private var resolvedListener: ((MessageEvent) -> Unit)? = null
    private var connectListener: ((Boolean) -> Unit)? = null

    /** Re-join after (re)connect. */
    private var pendingZoneId: String? = null
    private var pendingUserId: Int? = null
    private var pendingIncident: JoinIncident? = null

    private data class JoinIncident(
        val incidentId: String,
        val userId: Int?,
        val username: String,
        val userType: String,
    )

    private fun baseUri(): URI {
        val raw = BuildConfig.API_BASE_URL.trimEnd('/')
        return URI.create(raw)
    }

    fun isConnected(): Boolean = socket?.connected() == true

    @Suppress("UNCHECKED_CAST")
    private fun asJsonObject(arg: Any?): JSONObject? = when (arg) {
        null -> null
        is JSONObject -> arg
        is Map<*, *> -> try {
            JSONObject(arg as Map<String, Any?>)
        } catch (_: Exception) {
            try {
                JSONObject(arg.toString())
            } catch (_: Exception) {
                null
            }
        }
        is String -> try {
            JSONObject(arg)
        } catch (_: Exception) {
            null
        }
        else -> try {
            JSONObject(arg.toString())
        } catch (_: Exception) {
            Log.w(TAG, "Unsupported socket payload: ${arg.javaClass.name}")
            null
        }
    }

    @Synchronized
    fun connect() {
        if (socket?.connected() == true) {
            rejoinRooms()
            return
        }
        if (socket != null) {
            socket?.connect()
            return
        }
        val opts = IO.Options().apply {
            path = "/socket.io"
            transports = arrayOf("websocket", "polling")
            reconnection = true
            forceNew = false
        }
        val s = IO.socket(baseUri(), opts)
        s.on(Socket.EVENT_CONNECT) {
            Log.i(TAG, "connected ${baseUri()}")
            mainHandler.post {
                rejoinRooms()
                connectListener?.invoke(true)
            }
        }
        s.on(Socket.EVENT_DISCONNECT) {
            Log.i(TAG, "disconnected")
            mainHandler.post { connectListener?.invoke(false) }
        }
        s.on(Socket.EVENT_CONNECT_ERROR) { args ->
            Log.w(TAG, "connect_error: ${args.firstOrNull()}")
        }
        s.on("typing") { args ->
            val o = asJsonObject(args.firstOrNull()) ?: return@on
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
        s.on("message:new") { args ->
            val o = asJsonObject(args.firstOrNull()) ?: return@on
            Log.d(TAG, "message:new incident=${o.optString("incidentId")}")
            val event = parseMessageEvent(o)
            mainHandler.post { messageListener?.invoke(event) }
        }
        s.on("conversation:updated") { args ->
            val o = asJsonObject(args.firstOrNull()) ?: return@on
            val event = parseMessageEvent(o)
            mainHandler.post { conversationListener?.invoke(event) }
        }
        s.on("incident:resolved") { args ->
            val o = asJsonObject(args.firstOrNull()) ?: return@on
            val event = parseMessageEvent(o)
            mainHandler.post { resolvedListener?.invoke(event) }
        }
        socket = s
        s.connect()
    }

    private fun rejoinRooms() {
        val zoneId = pendingZoneId
        val userId = pendingUserId
        if (zoneId != null) {
            val payload = JSONObject()
                .put("zoneId", zoneId)
                .put("userId", userId ?: JSONObject.NULL)
            socket?.emit("join:zone", payload)
        }
        if (userId != null) {
            socket?.emit("join:user", JSONObject().put("userId", userId))
        }
        pendingIncident?.let { j ->
            val payload = JSONObject()
                .put("incidentId", j.incidentId)
                .put("userId", j.userId ?: JSONObject.NULL)
                .put("username", j.username)
                .put("userType", j.userType)
            socket?.emit("join", payload)
        }
    }

    private fun parseMessageEvent(o: JSONObject): MessageEvent {
        val msgObj = o.optJSONObject("message")
        val preview = o.optJSONObject("preview")
        val message = msgObj?.let {
            ChatMessage(
                id = it.optString("id"),
                text = it.optString("text"),
                sender = it.optString("sender", "tablet"),
                senderName = it.optString("senderName"),
                createdAt = it.optString("createdAt").ifBlank { null },
                sourceLang = it.optString("sourceLang").ifBlank { null },
                messageType = it.optString("messageType", "text").ifBlank { "text" },
                mediaUrl = it.optString("mediaUrl").ifBlank { null },
            )
        }
        return MessageEvent(
            incidentId = o.optString("incidentId"),
            conversationId = o.optString("conversationId").ifBlank { null },
            zoneId = if (o.isNull("zoneId")) null else o.opt("zoneId")?.toString(),
            message = message,
            previewLastMessage = preview?.optString("lastMessage")?.ifBlank { null }
                ?: message?.text,
            previewSenderName = preview?.optString("senderName")?.ifBlank { null }
                ?: message?.senderName,
        )
    }

    fun setTypingListener(listener: ((TypingEvent) -> Unit)?) {
        typingListener = listener
    }

    fun setMessageListener(listener: ((MessageEvent) -> Unit)?) {
        messageListener = listener
    }

    fun setConversationListener(listener: ((MessageEvent) -> Unit)?) {
        conversationListener = listener
    }

    fun setResolvedListener(listener: ((MessageEvent) -> Unit)?) {
        resolvedListener = listener
    }

    fun setConnectListener(listener: ((Boolean) -> Unit)?) {
        connectListener = listener
    }

    fun joinIncident(
        incidentId: String,
        userId: Int?,
        username: String,
        userType: String,
    ) {
        pendingIncident = JoinIncident(incidentId, userId, username, userType)
        connect()
        val payload = JSONObject()
            .put("incidentId", incidentId)
            .put("userId", userId ?: JSONObject.NULL)
            .put("username", username)
            .put("userType", userType)
        socket?.emit("join", payload)
    }

    fun joinZone(zoneId: String, userId: Int?) {
        pendingZoneId = zoneId
        pendingUserId = userId
        connect()
        val payload = JSONObject()
            .put("zoneId", zoneId)
            .put("userId", userId ?: JSONObject.NULL)
        socket?.emit("join:zone", payload)
    }

    fun joinUser(userId: Int) {
        pendingUserId = userId
        connect()
        socket?.emit("join:user", JSONObject().put("userId", userId))
    }

    fun leaveIncident(incidentId: String, userId: Int?) {
        if (pendingIncident?.incidentId == incidentId) pendingIncident = null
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
        messageListener = null
        conversationListener = null
        resolvedListener = null
        connectListener = null
        pendingZoneId = null
        pendingUserId = null
        pendingIncident = null
        socket?.off()
        socket?.disconnect()
        socket = null
    }
}

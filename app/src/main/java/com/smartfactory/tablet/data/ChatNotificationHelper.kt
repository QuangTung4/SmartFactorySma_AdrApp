package com.smartfactory.tablet.data

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import com.smartfactory.tablet.MainActivity
import com.smartfactory.tablet.R
import java.util.UUID

object ChatNotificationHelper {
    const val CHANNEL_ID = "chat_incidents"
    const val EXTRA_INCIDENT_ID = "incidentId"

    fun ensureChannel(context: Context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val mgr = context.getSystemService(NotificationManager::class.java) ?: return
        val channel = NotificationChannel(
            CHANNEL_ID,
            "Chat sự cố",
            NotificationManager.IMPORTANCE_HIGH,
        ).apply {
            description = "Tin nhắn sự cố từ Web Quản lý"
        }
        mgr.createNotificationChannel(channel)
    }

    fun showChatNotification(
        context: Context,
        incidentId: String,
        title: String,
        body: String,
    ) {
        ensureChannel(context)
        if (Build.VERSION.SDK_INT >= 33) {
            val granted = ContextCompat.checkSelfPermission(
                context,
                Manifest.permission.POST_NOTIFICATIONS,
            ) == PackageManager.PERMISSION_GRANTED
            if (!granted) return
        }
        val intent = Intent(context, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
            putExtra(EXTRA_INCIDENT_ID, incidentId)
        }
        val pending = PendingIntent.getActivity(
            context,
            incidentId.hashCode(),
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        val notification = NotificationCompat.Builder(context, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_launcher)
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(NotificationCompat.BigTextStyle().bigText(body))
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setAutoCancel(true)
            .setContentIntent(pending)
            .build()
        NotificationManagerCompat.from(context).notify(incidentId.hashCode(), notification)
    }

    /** Stable local device token used when FCM is not configured. */
    fun localDeviceToken(context: Context): String {
        val prefs = context.getSharedPreferences("push", Context.MODE_PRIVATE)
        val existing = prefs.getString("device_token", null)
        if (!existing.isNullOrBlank()) return existing
        val token = "local-${UUID.randomUUID()}"
        prefs.edit().putString("device_token", token).apply()
        return token
    }
}

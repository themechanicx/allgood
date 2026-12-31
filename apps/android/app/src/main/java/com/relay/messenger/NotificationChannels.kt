package com.relay.messenger

import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Context
import android.media.AudioAttributes
import android.net.Uri
import android.os.Build

object NotificationChannels {
    const val CALLS_CHANNEL_ID = "relay_calls_v1"
    const val MESSAGES_CHANNEL_ID = "relay_messages_v1"
    const val CONNECTION_CHANNEL_ID = "relay_connection_v1"

    fun ensureAll(context: Context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager

        // IncomingCallService loops R.raw.relay_call_ringtone directly on USAGE_NOTIFICATION_RINGTONE
        // so it plays continuously until answered/declined without double-ringing with the channel sound.
        val callChannel = NotificationChannel(
            CALLS_CHANNEL_ID,
            "Incoming Calls",
            NotificationManager.IMPORTANCE_HIGH
        ).apply {
            description = "Full-screen allgood? voice and video calls"
            lockscreenVisibility = android.app.Notification.VISIBILITY_PUBLIC
            enableVibration(true)
            vibrationPattern = longArrayOf(0, 500, 250, 500, 250, 500)
            setSound(null, null)
            setBypassDnd(true)
        }

        val messageSoundUri = Uri.parse("android.resource://${context.packageName}/${R.raw.relay_notification}")
        val messageAudioAttrs = AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_NOTIFICATION)
            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
            .build()

        val messageChannel = NotificationChannel(
            MESSAGES_CHANNEL_ID,
            "Messages & Alerts",
            NotificationManager.IMPORTANCE_HIGH
        ).apply {
            description = "New allgood? messages and missed call alerts"
            enableVibration(true)
            vibrationPattern = longArrayOf(0, 180, 90, 180)
            setSound(messageSoundUri, messageAudioAttrs)
        }

        val connectionChannel = NotificationChannel(
            CONNECTION_CHANNEL_ID,
            "Background Call Connection",
            NotificationManager.IMPORTANCE_MIN
        ).apply {
            description = "Keeps allgood? connected so incoming calls ring immediately"
            setShowBadge(false)
            enableVibration(false)
            setSound(null, null)
        }

        manager.createNotificationChannel(callChannel)
        manager.createNotificationChannel(messageChannel)
        manager.createNotificationChannel(connectionChannel)
    }
}

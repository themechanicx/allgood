package com.relay.messenger

import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat

object RelayPushDispatcher {

    fun dispatch(context: Context, data: Map<String, String>) {
        NotificationChannels.ensureAll(context)
        val type = data["type"].orEmpty()

        when (type) {
            "call_invite" -> {
                val svcIntent = Intent(context, IncomingCallService::class.java).apply {
                    action = IncomingCallService.ACTION_START
                    putExtra(IncomingCallService.EXTRA_CALL_ID, data["callId"].orEmpty())
                    putExtra(
                        IncomingCallService.EXTRA_CALLER_NAME,
                        data["callerName"].orEmpty().ifBlank { "Relay Caller" }
                    )
                    putExtra(
                        IncomingCallService.EXTRA_KIND,
                        data["kind"].orEmpty().ifBlank { "audio" }
                    )
                    putExtra(IncomingCallService.EXTRA_CONVERSATION_ID, data["conversationId"].orEmpty())
                    putExtra(IncomingCallService.EXTRA_USER_ID, data["userId"].orEmpty())
                    putExtra(IncomingCallService.EXTRA_REJECT_TOKEN, data["rejectToken"].orEmpty())
                }
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    ContextCompat.startForegroundService(context, svcIntent)
                } else {
                    context.startService(svcIntent)
                }
            }

            "call_ended" -> {
                IncomingCallService.stop(context)
                showMessageNotification(
                    context = context,
                    title = data["title"].orEmpty().ifBlank { "Missed call" },
                    body = data["body"].orEmpty().ifBlank { "Missed call on Relay" },
                    path = data["url"].orEmpty().ifBlank { "/chat" },
                    tag = data["tag"].orEmpty().ifBlank { "missed-call" }
                )
            }

            else -> {
                if (type != "test" && MainActivity.isInForeground) return
                showMessageNotification(
                    context = context,
                    title = data["title"].orEmpty().ifBlank { "Relay" },
                    body = data["body"].orEmpty().ifBlank { "New message" },
                    path = data["url"].orEmpty().ifBlank { "/chat" },
                    tag = data["tag"].orEmpty().ifBlank { "relay-msg" }
                )
            }
        }
    }

    private fun showMessageNotification(
        context: Context,
        title: String,
        body: String,
        path: String,
        tag: String
    ) {
        val safePath = if (path.startsWith("/") && !path.startsWith("//")) path else "/chat"
        val openIntent = Intent(context, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
            putExtra(MainActivity.EXTRA_NAV_URL, "https://relay-two-woad.vercel.app$safePath")
        }
        val pending = PendingIntent.getActivity(
            context,
            tag.hashCode(),
            openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val soundUri = Uri.parse("android.resource://${context.packageName}/${R.raw.relay_notification}")
        val notif = NotificationCompat.Builder(context, NotificationChannels.MESSAGES_CHANNEL_ID)
            .setSmallIcon(R.mipmap.ic_launcher)
            .setContentTitle(title)
            .setContentText(body)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setAutoCancel(true)
            .setSound(soundUri)
            .setContentIntent(pending)
            .build()

        val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        nm.notify(tag.hashCode(), notif)
    }
}

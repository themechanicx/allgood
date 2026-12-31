package com.relay.messenger

import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder

class IncomingCallService : Service() {

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        NotificationChannels.ensureAll(this)
        val action = intent?.action

        if (action == ACTION_STOP) {
            IncomingCallManager.stop(this)
            stopSelf()
            return START_NOT_STICKY
        }

        val callId = intent?.getStringExtra(EXTRA_CALL_ID) ?: return START_NOT_STICKY
        val callerName = intent.getStringExtra(EXTRA_CALLER_NAME).orEmpty().ifBlank { "allgood? Caller" }
        val kind = intent.getStringExtra(EXTRA_KIND).orEmpty().ifBlank { "audio" }
        val convId = intent.getStringExtra(EXTRA_CONVERSATION_ID).orEmpty()
        val userId = intent.getStringExtra(EXTRA_USER_ID).orEmpty()
        val rejectToken = intent.getStringExtra(EXTRA_REJECT_TOKEN).orEmpty()

        val (notification, _) = IncomingCallManager.startIncomingCall(
            context = this,
            callId = callId,
            callerName = callerName,
            kind = kind,
            convId = convId,
            userId = userId,
            rejectToken = rejectToken,
            postNotification = true
        )

        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                startForeground(
                    NOTIFICATION_ID,
                    notification,
                    ServiceInfo.FOREGROUND_SERVICE_TYPE_PHONE_CALL
                )
            } else {
                startForeground(NOTIFICATION_ID, notification)
            }
        } catch (_: Throwable) {
            // NotificationManager.notify() in IncomingCallManager already posted the CallStyle alert.
        }

        return START_NOT_STICKY
    }

    override fun onDestroy() {
        IncomingCallManager.stop(this)
        super.onDestroy()
    }

    companion object {
        const val NOTIFICATION_ID = 4100
        const val ACTION_START = "com.relay.messenger.ACTION_START_CALL"
        const val ACTION_STOP = "com.relay.messenger.ACTION_STOP_CALL"

        const val EXTRA_CALL_ID = "call_id"
        const val EXTRA_CALLER_NAME = "caller_name"
        const val EXTRA_KIND = "call_kind"
        const val EXTRA_CONVERSATION_ID = "conversation_id"
        const val EXTRA_USER_ID = "user_id"
        const val EXTRA_REJECT_TOKEN = "reject_token"

        fun stop(context: Context) {
            IncomingCallManager.stop(context)
        }
    }
}

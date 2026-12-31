package com.relay.messenger

import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.media.AudioAttributes
import android.media.MediaPlayer
import android.media.RingtoneManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import androidx.core.app.NotificationCompat
import androidx.core.app.Person

/**
 * Manages full-screen incoming call notifications, screen wake-up, looping ringtone,
 * and vibration directly via NotificationManager — avoiding a second background
 * `startForegroundService(..., phoneCall)` launch that Android 14/15 can block.
 */
object IncomingCallManager {
    private val mainHandler = Handler(Looper.getMainLooper())
    private val handledCallIds = LinkedHashSet<String>()
    private var mediaPlayer: MediaPlayer? = null
    private var vibrator: Vibrator? = null
    private var partialWakeLock: PowerManager.WakeLock? = null
    private var screenWakeLock: PowerManager.WakeLock? = null
    @Volatile
    private var activeCallId: String? = null
    private var appContextRef: Context? = null

    private const val MAX_HANDLED_CALL_IDS = 64

    @Synchronized
    fun wasHandled(callId: String): Boolean =
        callId.isNotBlank() && handledCallIds.contains(callId)

    @Synchronized
    private fun recordHandled(callId: String) {
        if (callId.isBlank()) return
        handledCallIds.remove(callId)
        handledCallIds.add(callId)
        while (handledCallIds.size > MAX_HANDLED_CALL_IDS) {
            val oldest = handledCallIds.iterator().next()
            handledCallIds.remove(oldest)
        }
    }

    @Synchronized
    fun markHandledAndStop(context: Context, callId: String) {
        recordHandled(callId)
        if (callId.isBlank() || activeCallId == callId || activeCallId == null) {
            stop(context)
        }
    }

    private val autoStopRunnable = Runnable {
        appContextRef?.let { stop(it) }
    }

    @Synchronized
    fun buildNotification(
        context: Context,
        callId: String,
        callerName: String,
        kind: String,
        convId: String,
        userId: String,
        rejectToken: String
    ): Pair<android.app.Notification, Intent> {
        val safeCaller = callerName.ifBlank { "allgood? Caller" }
        val safeKind = kind.ifBlank { "audio" }

        val fullScreenIntent = Intent(context, IncomingCallActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or
                Intent.FLAG_ACTIVITY_CLEAR_TOP or
                Intent.FLAG_ACTIVITY_SINGLE_TOP
            putExtra(IncomingCallService.EXTRA_CALL_ID, callId)
            putExtra(IncomingCallService.EXTRA_CALLER_NAME, safeCaller)
            putExtra(IncomingCallService.EXTRA_KIND, safeKind)
            putExtra(IncomingCallService.EXTRA_CONVERSATION_ID, convId)
            putExtra(IncomingCallService.EXTRA_USER_ID, userId)
            putExtra(IncomingCallService.EXTRA_REJECT_TOKEN, rejectToken)
        }
        val fullScreenPending = PendingIntent.getActivity(
            context,
            callId.hashCode(),
            fullScreenIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        // Direct Activity PendingIntent avoids Android 12-15 notification trampoline blocks!
        val answerIntent = MainActivity.createAnswerIntent(context, callId, convId)
        val answerPending = PendingIntent.getActivity(
            context,
            callId.hashCode() + 1,
            answerIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val declineIntent = Intent(context, CallActionReceiver::class.java).apply {
            action = CallActionReceiver.ACTION_DECLINE
            putExtra(IncomingCallService.EXTRA_CALL_ID, callId)
            putExtra(IncomingCallService.EXTRA_USER_ID, userId)
            putExtra(IncomingCallService.EXTRA_REJECT_TOKEN, rejectToken)
        }
        val declinePending = PendingIntent.getBroadcast(
            context,
            callId.hashCode() + 2,
            declineIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val callerPerson = Person.Builder().setName(safeCaller).setImportant(true).build()
        val label = if (safeKind == "video") "Incoming allgood? video call" else "Incoming allgood? voice call"

        val notification = NotificationCompat.Builder(context, NotificationChannels.CALLS_CHANNEL_ID)
            .setSmallIcon(R.mipmap.ic_launcher)
            .setContentTitle(safeCaller)
            .setContentText(label)
            .setPriority(NotificationCompat.PRIORITY_MAX)
            .setCategory(NotificationCompat.CATEGORY_CALL)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setOngoing(true)
            .setAutoCancel(false)
            .setSound(null) // MediaPlayer handles seamless looping ringtone on ringtone stream
            .setContentIntent(fullScreenPending)
            .setFullScreenIntent(fullScreenPending, true)
            .setStyle(
                NotificationCompat.CallStyle.forIncomingCall(
                    callerPerson,
                    declinePending,
                    answerPending
                ).setIsVideo(safeKind == "video")
            )
            .build()

        return Pair(notification, fullScreenIntent)
    }

    @Synchronized
    fun startIncomingCall(
        context: Context,
        callId: String,
        callerName: String,
        kind: String,
        convId: String,
        userId: String,
        rejectToken: String,
        postNotification: Boolean = true
    ): Pair<android.app.Notification, Intent> {
        val appCtx = context.applicationContext
        appContextRef = appCtx
        NotificationChannels.ensureAll(appCtx)

        val built = buildNotification(appCtx, callId, callerName, kind, convId, userId, rejectToken)
        // Never re-ring a call that was already answered, declined, or ended.
        if (callId.isNotBlank() && handledCallIds.contains(callId)) {
            return built
        }
        if (callId.isNotBlank() && activeCallId == callId && mediaPlayer != null) {
            return built
        }

        activeCallId = callId
        val (notification, fullScreenIntent) = built

        if (postNotification) {
            try {
                val nm = appCtx.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
                nm.notify(IncomingCallService.NOTIFICATION_ID, notification)
            } catch (_: Throwable) {
            }
        }

        acquireWakeLocks(appCtx)
        startRingtoneAndVibration(appCtx)

        try {
            appCtx.startActivity(fullScreenIntent)
        } catch (_: Throwable) {
            // Full-screen intent on notification handles lock-screen takeover when backgrounded.
        }

        mainHandler.removeCallbacks(autoStopRunnable)
        mainHandler.postDelayed(autoStopRunnable, 60_000L)
        return built
    }

    @Synchronized
    fun stop(context: Context) {
        val appCtx = context.applicationContext
        val closingCallId = activeCallId.orEmpty()
        activeCallId = null
        mainHandler.removeCallbacks(autoStopRunnable)
        stopRingtoneAndVibration()
        releaseWakeLocks()

        try {
            val nm = appCtx.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            nm.cancel(IncomingCallService.NOTIFICATION_ID)
        } catch (_: Throwable) {
        }

        try {
            appCtx.sendBroadcast(Intent(IncomingCallActivity.ACTION_CLOSE_CALL_SCREEN).apply {
                setPackage(appCtx.packageName)
                putExtra(IncomingCallService.EXTRA_CALL_ID, closingCallId)
            })
        } catch (_: Throwable) {
        }

        try {
            appCtx.stopService(Intent(appCtx, IncomingCallService::class.java))
        } catch (_: Throwable) {
        }
    }

    private fun acquireWakeLocks(context: Context) {
        releaseWakeLocks()
        try {
            val pm = context.getSystemService(Context.POWER_SERVICE) as PowerManager
            partialWakeLock = pm.newWakeLock(
                PowerManager.PARTIAL_WAKE_LOCK,
                "relay:incoming_call_wake"
            ).apply {
                setReferenceCounted(false)
                acquire(65_000L)
            }
            @Suppress("DEPRECATION")
            screenWakeLock = pm.newWakeLock(
                PowerManager.SCREEN_BRIGHT_WAKE_LOCK or PowerManager.ACQUIRE_CAUSES_WAKEUP,
                "relay:incoming_call_screen"
            ).apply {
                setReferenceCounted(false)
                acquire(10_000L)
            }
        } catch (_: Throwable) {
        }
    }

    private fun releaseWakeLocks() {
        try {
            if (partialWakeLock?.isHeld == true) partialWakeLock?.release()
        } catch (_: Throwable) {
        }
        try {
            if (screenWakeLock?.isHeld == true) screenWakeLock?.release()
        } catch (_: Throwable) {
        }
        partialWakeLock = null
        screenWakeLock = null
    }

    private fun startRingtoneAndVibration(context: Context) {
        stopRingtoneAndVibration()
        val attrs = AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE)
            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
            .build()

        var started = false
        try {
            val afd = context.resources.openRawResourceFd(R.raw.relay_call_ringtone)
            mediaPlayer = MediaPlayer().apply {
                setAudioAttributes(attrs)
                setDataSource(afd.fileDescriptor, afd.startOffset, afd.length)
                afd.close()
                setVolume(1f, 1f)
                isLooping = true
                prepare()
                start()
            }
            started = true
        } catch (_: Throwable) {
            mediaPlayer = null
        }

        if (!started) {
            try {
                val defaultUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE)
                if (defaultUri != null) {
                    mediaPlayer = MediaPlayer().apply {
                        setAudioAttributes(attrs)
                        setDataSource(context, defaultUri)
                        setVolume(1f, 1f)
                        isLooping = true
                        prepare()
                        start()
                    }
                }
            } catch (_: Throwable) {
                mediaPlayer = null
            }
        }

        try {
            vibrator = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                (context.getSystemService(Context.VIBRATOR_MANAGER_SERVICE) as VibratorManager).defaultVibrator
            } else {
                @Suppress("DEPRECATION")
                context.getSystemService(Context.VIBRATOR_SERVICE) as Vibrator
            }
            val pattern = longArrayOf(0, 600, 300, 600, 700)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                vibrator?.vibrate(VibrationEffect.createWaveform(pattern, 0))
            } else {
                @Suppress("DEPRECATION")
                vibrator?.vibrate(pattern, 0)
            }
        } catch (_: Throwable) {
        }
    }

    private fun stopRingtoneAndVibration() {
        try {
            mediaPlayer?.stop()
        } catch (_: Throwable) {
        }
        try {
            mediaPlayer?.release()
        } catch (_: Throwable) {
        }
        mediaPlayer = null
        try {
            vibrator?.cancel()
        } catch (_: Throwable) {
        }
    }
}

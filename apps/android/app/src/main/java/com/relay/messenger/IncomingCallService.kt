package com.relay.messenger

import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.media.AudioAttributes
import android.media.MediaPlayer
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import androidx.core.app.NotificationCompat
import androidx.core.app.Person

class IncomingCallService : Service() {

    private var mediaPlayer: MediaPlayer? = null
    private var vibrator: Vibrator? = null
    private var wakeLock: PowerManager.WakeLock? = null
    private val timeoutHandler = Handler(Looper.getMainLooper())
    private var activeCallId: String? = null

    private val autoStopRunnable = Runnable {
        stopSelf()
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        NotificationChannels.ensureAll(this)
        val action = intent?.action

        if (action == ACTION_STOP) {
            stopSelf()
            return START_NOT_STICKY
        }

        val callId = intent?.getStringExtra(EXTRA_CALL_ID) ?: return START_NOT_STICKY
        if (callId.isNotBlank() && activeCallId == callId && mediaPlayer != null) {
            return START_NOT_STICKY
        }
        val callerName = intent.getStringExtra(EXTRA_CALLER_NAME).orEmpty().ifBlank { "Relay Caller" }
        val kind = intent.getStringExtra(EXTRA_KIND).orEmpty().ifBlank { "audio" }
        val convId = intent.getStringExtra(EXTRA_CONVERSATION_ID).orEmpty()
        val userId = intent.getStringExtra(EXTRA_USER_ID).orEmpty()
        val rejectToken = intent.getStringExtra(EXTRA_REJECT_TOKEN).orEmpty()
        activeCallId = callId

        val fullScreenIntent = Intent(this, IncomingCallActivity::class.java).apply {
            this.flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP
            putExtra(EXTRA_CALL_ID, callId)
            putExtra(EXTRA_CALLER_NAME, callerName)
            putExtra(EXTRA_KIND, kind)
            putExtra(EXTRA_CONVERSATION_ID, convId)
            putExtra(EXTRA_USER_ID, userId)
            putExtra(EXTRA_REJECT_TOKEN, rejectToken)
        }
        val fullScreenPending = PendingIntent.getActivity(
            this,
            callId.hashCode(),
            fullScreenIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val answerIntent = Intent(this, CallActionReceiver::class.java).apply {
            this.action = CallActionReceiver.ACTION_ANSWER
            putExtra(EXTRA_CALL_ID, callId)
            putExtra(EXTRA_CONVERSATION_ID, convId)
        }
        val answerPending = PendingIntent.getBroadcast(
            this,
            callId.hashCode() + 1,
            answerIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val declineIntent = Intent(this, CallActionReceiver::class.java).apply {
            this.action = CallActionReceiver.ACTION_DECLINE
            putExtra(EXTRA_CALL_ID, callId)
            putExtra(EXTRA_USER_ID, userId)
            putExtra(EXTRA_REJECT_TOKEN, rejectToken)
        }
        val declinePending = PendingIntent.getBroadcast(
            this,
            callId.hashCode() + 2,
            declineIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val callerPerson = Person.Builder().setName(callerName).setImportant(true).build()
        val label = if (kind == "video") "Incoming Relay video call" else "Incoming Relay voice call"

        val notification = NotificationCompat.Builder(this, NotificationChannels.CALLS_CHANNEL_ID)
            .setSmallIcon(R.mipmap.ic_launcher)
            .setContentTitle(callerName)
            .setContentText(label)
            .setPriority(NotificationCompat.PRIORITY_MAX)
            .setCategory(NotificationCompat.CATEGORY_CALL)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setOngoing(true)
            .setAutoCancel(false)
            .setSound(null) // MediaPlayer handles seamless looping ringtone on ringtone stream
            .setFullScreenIntent(fullScreenPending, true)
            .setStyle(
                NotificationCompat.CallStyle.forIncomingCall(
                    callerPerson,
                    declinePending,
                    answerPending
                ).setIsVideo(kind == "video")
            )
            .build()

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(
                NOTIFICATION_ID,
                notification,
                ServiceInfo.FOREGROUND_SERVICE_TYPE_PHONE_CALL
            )
        } else {
            startForeground(NOTIFICATION_ID, notification)
        }

        acquireWakeLock()
        startRingtoneAndVibration()

        // Launch full-screen activity directly when permitted (Android <10 or foreground)
        try {
            startActivity(fullScreenIntent)
        } catch (_: Throwable) {
            // Full-screen intent on notification handles lock-screen takeover on Android 10+.
        }

        timeoutHandler.removeCallbacks(autoStopRunnable)
        timeoutHandler.postDelayed(autoStopRunnable, 60_000L)

        return START_NOT_STICKY
    }

    private fun acquireWakeLock() {
        try {
            val pm = getSystemService(Context.POWER_SERVICE) as PowerManager
            wakeLock = pm.newWakeLock(
                PowerManager.PARTIAL_WAKE_LOCK,
                "relay:incoming_call_wake"
            ).apply {
                setReferenceCounted(false)
                acquire(65_000L)
            }
        } catch (_: Throwable) {
        }
    }

    private fun startRingtoneAndVibration() {
        stopRingtoneAndVibration()
        try {
            val afd = resources.openRawResourceFd(R.raw.relay_call_ringtone)
            mediaPlayer = MediaPlayer().apply {
                setAudioAttributes(
                    AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE)
                        .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                        .build()
                )
                setDataSource(afd.fileDescriptor, afd.startOffset, afd.length)
                afd.close()
                isLooping = true
                prepare()
                start()
            }
        } catch (_: Throwable) {
        }

        try {
            vibrator = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                (getSystemService(Context.VIBRATOR_MANAGER_SERVICE) as VibratorManager).defaultVibrator
            } else {
                @Suppress("DEPRECATION")
                getSystemService(Context.VIBRATOR_SERVICE) as Vibrator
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

    override fun onDestroy() {
        timeoutHandler.removeCallbacks(autoStopRunnable)
        stopRingtoneAndVibration()
        try {
            if (wakeLock?.isHeld == true) wakeLock?.release()
        } catch (_: Throwable) {
        }
        sendBroadcast(Intent(IncomingCallActivity.ACTION_CLOSE_CALL_SCREEN).apply {
            setPackage(packageName)
            putExtra(EXTRA_CALL_ID, activeCallId.orEmpty())
        })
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
            context.stopService(Intent(context, IncomingCallService::class.java))
        }
    }
}

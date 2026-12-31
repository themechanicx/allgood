package com.relay.messenger

import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkRequest
import android.os.Build
import android.os.IBinder
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import org.json.JSONObject
import java.io.BufferedReader
import java.io.InputStreamReader
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.atomic.AtomicBoolean

class RelayBackgroundService : Service() {

    private val running = AtomicBoolean(false)
    private var workerThread: Thread? = null
    @Volatile
    private var activeConnection: HttpURLConnection? = null
    @Volatile
    private var activeToken: String = ""
    private val wakeLockMonitor = Object()
    private var networkCallback: ConnectivityManager.NetworkCallback? = null

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        NotificationChannels.ensureAll(this)
        registerNetworkWatcher()
    }

    private fun extractJwtSub(token: String): String {
        return try {
            val parts = token.split(".")
            if (parts.size < 2) return ""
            val payload = String(
                android.util.Base64.decode(
                    parts[1],
                    android.util.Base64.URL_SAFE or android.util.Base64.NO_WRAP or android.util.Base64.NO_PADDING
                ),
                Charsets.UTF_8
            )
            JSONObject(payload).optString("sub", "")
        } catch (_: Throwable) {
            ""
        }
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == ACTION_STOP) {
            stopWorker()
            stopSelf()
            return START_NOT_STICKY
        }

        val token = getSharedPreferences(RelayMessagingService.PREFS_NAME, Context.MODE_PRIVATE)
            .getString(RelayMessagingService.KEY_STREAM_TOKEN, "")
            .orEmpty()
        if (token.isBlank()) {
            stopSelf()
            return START_NOT_STICKY
        }

        // Only reconnect if the stream isn't already healthy for this same user!
        val currentSub = extractJwtSub(activeToken)
        val nextSub = extractJwtSub(token)
        val userChanged = activeToken.isNotBlank() && activeToken != token && (currentSub != nextSub || currentSub.isBlank())
        if (userChanged || (!isConnected && activeToken != token)) {
            try {
                activeConnection?.disconnect()
            } catch (_: Throwable) {
            }
            activeConnection = null
        }

        startForegroundQuietly()
        ensureWorkerStarted()
        return START_STICKY
    }

    private fun startForegroundQuietly() {
        val openIntent = Intent(this, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        val pending = PendingIntent.getActivity(
            this,
            NOTIFICATION_ID,
            openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val notif = NotificationCompat.Builder(this, NotificationChannels.CONNECTION_CHANNEL_ID)
            .setSmallIcon(R.mipmap.ic_launcher)
            .setContentTitle("allgood?")
            .setContentText("Ready for incoming calls & messages")
            .setPriority(NotificationCompat.PRIORITY_MIN)
            .setCategory(NotificationCompat.CATEGORY_SERVICE)
            .setOngoing(true)
            .setSilent(true)
            .setShowWhen(false)
            .setContentIntent(pending)
            .build()

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            startForeground(
                NOTIFICATION_ID,
                notif,
                ServiceInfo.FOREGROUND_SERVICE_TYPE_REMOTE_MESSAGING
            )
        } else {
            startForeground(NOTIFICATION_ID, notif)
        }
    }

    private fun registerNetworkWatcher() {
        try {
            val cm = getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
            val cb = object : ConnectivityManager.NetworkCallback() {
                override fun onAvailable(network: Network) {
                    synchronized(wakeLockMonitor) { wakeLockMonitor.notifyAll() }
                }
            }
            val req = NetworkRequest.Builder().build()
            cm.registerNetworkCallback(req, cb)
            networkCallback = cb
        } catch (_: Throwable) {
        }
    }

    private fun unregisterNetworkWatcher() {
        val cb = networkCallback ?: return
        networkCallback = null
        try {
            val cm = getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
            cm.unregisterNetworkCallback(cb)
        } catch (_: Throwable) {
        }
    }

    private fun ensureWorkerStarted() {
        if (!running.compareAndSet(false, true)) {
            synchronized(wakeLockMonitor) { wakeLockMonitor.notifyAll() }
            return
        }
        workerThread = Thread({
            val backoffsMs = longArrayOf(2_000L, 4_000L, 8_000L, 15_000L)
            var attempt = 0

            while (running.get()) {
                val token = getSharedPreferences(RelayMessagingService.PREFS_NAME, Context.MODE_PRIVATE)
                    .getString(RelayMessagingService.KEY_STREAM_TOKEN, "")
                    .orEmpty()
                if (token.isBlank()) {
                    break
                }

                activeToken = token
                var conn: HttpURLConnection? = null
                try {
                    conn = (URL(STREAM_URL).openConnection() as HttpURLConnection).apply {
                        requestMethod = "GET"
                        connectTimeout = 15_000
                        readTimeout = 65_000
                        useCaches = false
                        setRequestProperty("Authorization", "Bearer $token")
                        setRequestProperty("Accept", "text/event-stream")
                        setRequestProperty("Accept-Encoding", "identity")
                        setRequestProperty("Cache-Control", "no-cache")
                    }
                    activeConnection = conn
                    val code = conn.responseCode
                    if (code == HttpURLConnection.HTTP_UNAUTHORIZED || code == HttpURLConnection.HTTP_FORBIDDEN) {
                        lastError = "HTTP $code (sign in again)"
                        getSharedPreferences(RelayMessagingService.PREFS_NAME, Context.MODE_PRIVATE)
                            .edit()
                            .remove(RelayMessagingService.KEY_STREAM_TOKEN)
                            .apply()
                        running.set(false)
                        stopSelf()
                        break
                    }
                    if (code == HttpURLConnection.HTTP_OK) {
                        attempt = 0
                        isConnected = true
                        lastError = ""
                        lastConnectedAt = System.currentTimeMillis()
                        BufferedReader(InputStreamReader(conn.inputStream, Charsets.UTF_8)).use { reader ->
                            while (running.get()) {
                                val line = reader.readLine() ?: break
                                if (line.startsWith("data:")) {
                                    val jsonStr = line.substring(5).trim()
                                    if (jsonStr.startsWith("{")) {
                                        dispatchJson(jsonStr)
                                    }
                                }
                            }
                        }
                    } else {
                        lastError = "HTTP $code"
                    }
                } catch (e: Throwable) {
                    lastError = e.javaClass.simpleName + (e.message?.let { ": ${it.take(80)}" } ?: "")
                } finally {
                    isConnected = false
                    activeConnection = null
                    try {
                        conn?.disconnect()
                    } catch (_: Throwable) {
                    }
                }

                if (!running.get()) break
                val delayMs = backoffsMs[minOf(attempt, backoffsMs.lastIndex)]
                attempt += 1
                synchronized(wakeLockMonitor) {
                    try {
                        wakeLockMonitor.wait(delayMs)
                    } catch (_: InterruptedException) {
                    }
                }
            }
            isConnected = false
            running.set(false)
        }, "relay-bg-sse").apply {
            isDaemon = true
            start()
        }
    }

    private fun dispatchJson(raw: String) {
        try {
            val obj = JSONObject(raw)
            val map = mutableMapOf<String, String>()
            val keys = obj.keys()
            while (keys.hasNext()) {
                val key = keys.next()
                map[key] = obj.optString(key, "")
            }
            RelayPushDispatcher.dispatch(applicationContext, map)
        } catch (_: Throwable) {
        }
    }

    private fun stopWorker() {
        running.set(false)
        isConnected = false
        try {
            activeConnection?.disconnect()
        } catch (_: Throwable) {
        }
        activeConnection = null
        synchronized(wakeLockMonitor) { wakeLockMonitor.notifyAll() }
    }

    override fun onDestroy() {
        stopWorker()
        unregisterNetworkWatcher()
        super.onDestroy()
    }

    companion object {
        const val NOTIFICATION_ID = 4200
        const val ACTION_START = "com.relay.messenger.ACTION_BG_START"
        const val ACTION_STOP = "com.relay.messenger.ACTION_BG_STOP"
        private const val STREAM_URL = "https://relay-server-dq37.onrender.com/api/push/stream"

        @Volatile
        var isConnected: Boolean = false

        @Volatile
        var lastError: String = ""

        @Volatile
        var lastConnectedAt: Long = 0L

        fun start(context: Context) {
            val intent = Intent(context, RelayBackgroundService::class.java).apply {
                action = ACTION_START
            }
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    ContextCompat.startForegroundService(context, intent)
                } else {
                    context.startService(intent)
                }
            } catch (_: Throwable) {
            }
        }

        fun stop(context: Context) {
            try {
                context.stopService(Intent(context, RelayBackgroundService::class.java))
            } catch (_: Throwable) {
            }
        }
    }
}

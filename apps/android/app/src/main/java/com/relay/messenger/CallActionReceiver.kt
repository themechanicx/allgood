package com.relay.messenger

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import org.json.JSONObject
import java.io.OutputStreamWriter
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import kotlin.concurrent.thread

class CallActionReceiver : BroadcastReceiver() {

    override fun onReceive(context: Context, intent: Intent) {
        val callId = intent.getStringExtra(IncomingCallService.EXTRA_CALL_ID).orEmpty()
        when (intent.action) {
            ACTION_ANSWER -> {
                val convId = intent.getStringExtra(IncomingCallService.EXTRA_CONVERSATION_ID).orEmpty()
                answerCall(context, callId, convId)
            }
            ACTION_DECLINE -> {
                val userId = intent.getStringExtra(IncomingCallService.EXTRA_USER_ID).orEmpty()
                val rejectToken = intent.getStringExtra(IncomingCallService.EXTRA_REJECT_TOKEN).orEmpty()
                declineCall(context, callId, userId, rejectToken)
            }
        }
    }

    companion object {
        const val ACTION_ANSWER = "com.relay.messenger.ACTION_ANSWER_CALL"
        const val ACTION_DECLINE = "com.relay.messenger.ACTION_DECLINE_CALL"
        private const val API_BASE = "https://relay-server-dq37.onrender.com"

        fun answerCall(context: Context, callId: String, convId: String) {
            IncomingCallManager.stop(context)
            val encodedCall = URLEncoder.encode(callId, "UTF-8")
            val targetUrl = if (convId.isNotBlank()) {
                "https://relay-two-woad.vercel.app/chat/$convId?incomingCall=$encodedCall&autoAnswer=1"
            } else {
                "https://relay-two-woad.vercel.app/chat?incomingCall=$encodedCall&autoAnswer=1"
            }
            val open = Intent(context, MainActivity::class.java).apply {
                flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
                putExtra(MainActivity.EXTRA_NAV_URL, targetUrl)
            }
            context.startActivity(open)
        }

        fun declineCall(context: Context, callId: String, userId: String, rejectToken: String) {
            IncomingCallManager.stop(context)
            if (callId.isBlank() || userId.isBlank() || rejectToken.isBlank()) return
            thread {
                try {
                    val encoded = URLEncoder.encode(callId, "UTF-8")
                    val conn = (URL("$API_BASE/api/calls/$encoded/reject-push").openConnection() as HttpURLConnection).apply {
                        requestMethod = "POST"
                        connectTimeout = 8000
                        readTimeout = 8000
                        doOutput = true
                        setRequestProperty("Content-Type", "application/json")
                    }
                    val body = JSONObject().apply {
                        put("userId", userId)
                        put("rejectToken", rejectToken)
                    }.toString()
                    OutputStreamWriter(conn.outputStream).use {
                        it.write(body)
                    }
                    conn.responseCode
                    conn.disconnect()
                } catch (_: Throwable) {
                }
            }
        }
    }
}

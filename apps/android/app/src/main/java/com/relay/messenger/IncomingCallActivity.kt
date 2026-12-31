package com.relay.messenger

import android.app.KeyguardManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.graphics.Color
import android.graphics.drawable.GradientDrawable
import android.os.Build
import android.os.Bundle
import android.view.Gravity
import android.view.WindowManager
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.TextView
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat

class IncomingCallActivity : AppCompatActivity() {

    private var callId: String = ""
    private var convId: String = ""
    private var userId: String = ""
    private var rejectToken: String = ""

    private val closeReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            finish()
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
            setShowWhenLocked(true)
            setTurnScreenOn(true)
        } else {
            @Suppress("DEPRECATION")
            window.addFlags(
                WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED or
                    WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON or
                    WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON
            )
        }
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)

        callId = intent.getStringExtra(IncomingCallService.EXTRA_CALL_ID).orEmpty()
        val callerName = intent.getStringExtra(IncomingCallService.EXTRA_CALLER_NAME).orEmpty().ifBlank { "allgood? Caller" }
        val kind = intent.getStringExtra(IncomingCallService.EXTRA_KIND).orEmpty().ifBlank { "audio" }
        convId = intent.getStringExtra(IncomingCallService.EXTRA_CONVERSATION_ID).orEmpty()
        userId = intent.getStringExtra(IncomingCallService.EXTRA_USER_ID).orEmpty()
        rejectToken = intent.getStringExtra(IncomingCallService.EXTRA_REJECT_TOKEN).orEmpty()

        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER_HORIZONTAL
            setBackgroundColor(Color.parseColor("#0B141A"))
            setPadding(72, 160, 72, 150)
        }

        val e2eeLabel = TextView(this).apply {
            text = "🔒 End-to-end encrypted"
            setTextColor(Color.parseColor("#25D366"))
            textSize = 13f
            gravity = Gravity.CENTER
        }
        val kindLabel = TextView(this).apply {
            text = if (kind == "video") "Incoming allgood? video call" else "Incoming allgood? voice call"
            setTextColor(Color.parseColor("#B0BAC0"))
            textSize = 15f
            gravity = Gravity.CENTER
            setPadding(0, 14, 0, 80)
        }

        val avatarFrame = LinearLayout(this).apply {
            gravity = Gravity.CENTER
            background = GradientDrawable().apply {
                shape = GradientDrawable.OVAL
                setColor(Color.parseColor("#075E54"))
                setStroke(8, Color.parseColor("#25D366"))
            }
            layoutParams = LinearLayout.LayoutParams(320, 320).apply {
                gravity = Gravity.CENTER_HORIZONTAL
            }
        }
        val avatarIcon = ImageView(this).apply {
            setImageResource(R.mipmap.ic_launcher)
            layoutParams = LinearLayout.LayoutParams(240, 240)
        }
        avatarFrame.addView(avatarIcon)

        val nameLabel = TextView(this).apply {
            text = callerName
            setTextColor(Color.WHITE)
            textSize = 28f
            gravity = Gravity.CENTER
            setPadding(0, 56, 0, 12)
        }
        val statusLabel = TextView(this).apply {
            text = "Ringing…"
            setTextColor(Color.parseColor("#9BA6AC"))
            textSize = 15f
            gravity = Gravity.CENTER
        }

        val spacer = TextView(this).apply {
            layoutParams = LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, 0, 1f)
        }

        val actionsRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            )
        }

        val declineBtn = buildCallButton("✕", "Decline", "#EF233C", "#FFFFFF") {
            IncomingCallManager.markHandledAndStop(applicationContext, callId)
            CallActionReceiver.declineCall(applicationContext, callId, userId, rejectToken)
            finish()
        }
        val gap = TextView(this).apply {
            layoutParams = LinearLayout.LayoutParams(160, 1)
        }
        val answerBtn = buildCallButton("✓", "Answer", "#25D366", "#04241A") {
            val openMain = {
                IncomingCallManager.markHandledAndStop(applicationContext, callId)
                startActivity(MainActivity.createAnswerIntent(applicationContext, callId, convId))
                finish()
            }
            val km = getSystemService(Context.KEYGUARD_SERVICE) as KeyguardManager
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && km.isKeyguardLocked) {
                km.requestDismissKeyguard(this, object : KeyguardManager.KeyguardDismissCallback() {
                    override fun onDismissSucceeded() {
                        openMain()
                    }
                    override fun onDismissCancelled() {}
                })
            } else {
                openMain()
            }
        }

        actionsRow.addView(declineBtn)
        actionsRow.addView(gap)
        actionsRow.addView(answerBtn)

        root.addView(e2eeLabel)
        root.addView(kindLabel)
        root.addView(avatarFrame)
        root.addView(nameLabel)
        root.addView(statusLabel)
        root.addView(spacer)
        root.addView(actionsRow)

        setContentView(root)

        val filter = IntentFilter(ACTION_CLOSE_CALL_SCREEN)
        ContextCompat.registerReceiver(
            this,
            closeReceiver,
            filter,
            ContextCompat.RECEIVER_NOT_EXPORTED
        )
    }

    private fun buildCallButton(
        symbol: String,
        caption: String,
        bgHex: String,
        fgHex: String,
        onClick: () -> Unit
    ): LinearLayout {
        return LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER_HORIZONTAL
            val circle = TextView(context).apply {
                text = symbol
                textSize = 30f
                gravity = Gravity.CENTER
                setTextColor(Color.parseColor(fgHex))
                background = GradientDrawable().apply {
                    shape = GradientDrawable.OVAL
                    setColor(Color.parseColor(bgHex))
                }
                layoutParams = LinearLayout.LayoutParams(196, 196)
                setOnClickListener { onClick() }
            }
            val label = TextView(context).apply {
                text = caption
                textSize = 14f
                setTextColor(Color.parseColor("#E5E9EC"))
                setPadding(0, 20, 0, 0)
            }
            addView(circle)
            addView(label)
        }
    }

    override fun onDestroy() {
        try {
            unregisterReceiver(closeReceiver)
        } catch (_: Throwable) {
        }
        super.onDestroy()
    }

    companion object {
        const val ACTION_CLOSE_CALL_SCREEN = "com.relay.messenger.ACTION_CLOSE_CALL_SCREEN"
    }
}

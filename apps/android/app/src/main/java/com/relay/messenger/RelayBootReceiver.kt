package com.relay.messenger

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

class RelayBootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val action = intent.action
        if (action != Intent.ACTION_BOOT_COMPLETED && action != Intent.ACTION_MY_PACKAGE_REPLACED) {
            return
        }
        val token = context.getSharedPreferences(RelayMessagingService.PREFS_NAME, Context.MODE_PRIVATE)
            .getString(RelayMessagingService.KEY_STREAM_TOKEN, "")
            .orEmpty()
        if (token.isNotBlank()) {
            RelayBackgroundService.start(context)
        }
    }
}

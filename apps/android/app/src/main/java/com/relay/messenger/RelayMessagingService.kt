package com.relay.messenger

import android.content.Context
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage

class RelayMessagingService : FirebaseMessagingService() {

    override fun onNewToken(token: String) {
        getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .edit()
            .putString(KEY_FCM_TOKEN, token)
            .apply()
    }

    override fun onMessageReceived(remoteMessage: RemoteMessage) {
        RelayPushDispatcher.dispatch(this, remoteMessage.data)
    }

    companion object {
        const val PREFS_NAME = "relay_prefs"
        const val KEY_FCM_TOKEN = "fcm_token"
        const val KEY_STREAM_TOKEN = "native_stream_token"
    }
}

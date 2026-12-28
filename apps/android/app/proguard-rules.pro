# Keep RelayNative bridge methods intact
-keepclassmembers class com.relay.messenger.MainActivity$RelayJsBridge {
    @android.webkit.JavascriptInterface <methods>;
}

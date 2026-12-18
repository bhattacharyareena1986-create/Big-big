# Keep Capacitor, @capgo/capacitor-updater, and MainActivity native bridges intact if R8/ProGuard minify is enabled
-keep class ee.forgr.capacitor_updater.** { *; }
-keep class com.getcapacitor.** { *; }
-keep class com.throneofimmortals.game.MainActivity$* { *; }
-keep class com.throneofimmortals.game.MainActivity$AndroidNativeOtaBridge { *; }
-keep class com.throneofimmortals.game.MainActivity$AndroidNativeTtsBridge { *; }
-keep class com.throneofimmortals.game.MainActivity$AndroidNativeSttBridge { *; }
-keep class com.throneofimmortals.game.MainActivity$AndroidNativeAppBridge { *; }
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}

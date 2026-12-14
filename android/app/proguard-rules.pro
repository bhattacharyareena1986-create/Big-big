# Keep Capacitor and @capgo/capacitor-updater native bridge classes intact if R8/ProGuard minify is enabled
-keep class ee.forgr.capacitor_updater.** { *; }
-keep class com.getcapacitor.** { *; }
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}

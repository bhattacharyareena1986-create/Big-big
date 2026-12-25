package com.throneofimmortals.game;

import android.Manifest;
import android.app.AlertDialog;
import android.content.ComponentCallbacks2;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.net.ConnectivityManager;
import android.net.NetworkInfo;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.speech.tts.Voice;
import android.util.Log;
import android.view.ViewGroup;
import android.view.ViewParent;
import android.webkit.JavascriptInterface;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebView;
import androidx.activity.OnBackPressedCallback;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import androidx.lifecycle.Lifecycle;
import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebViewClient;
import java.io.BufferedInputStream;
import java.io.BufferedOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.lang.ref.WeakReference;
import java.net.HttpURLConnection;
import java.net.URI;
import java.net.URL;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.Enumeration;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicLong;
import java.util.concurrent.atomic.AtomicReference;
import java.util.zip.ZipEntry;
import java.util.zip.ZipFile;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

public class MainActivity extends BridgeActivity {
    private static final String TAG = "ThroneMainActivity";
    private static final String JS_BRIDGE_NAME = "AndroidNativeTTS";
    private static final String JS_EVENT_NAME = "android-native-tts";
    private static final String JS_STT_BRIDGE_NAME = "AndroidNativeSTT";
    private static final String JS_STT_EVENT_NAME = "android-native-stt";
    private static final int REQ_CODE_RECORD_AUDIO = 4107;
    private static final String JS_OTA_BRIDGE_NAME = "AndroidNativeOTA";
    private static final String JS_OTA_EVENT_NAME = "android-native-ota";
    private static final String JS_APP_BRIDGE_NAME = "AndroidNativeApp";
    private static final String JS_BACK_EVENT_NAME = "android-hardware-back";
    private static final String OTA_PREFS_NAME = "toi_native_ota_v1";
    private static final String OTA_PREF_APK_UPDATE_TIME = "apk_last_update_time";
    private static final String OTA_PREF_ACTIVE_ID = "active_bundle_id";
    private static final String OTA_PREF_ACTIVE_VERSION = "active_bundle_version";
    private static final String OTA_PREF_ACTIVE_PATH = "active_bundle_path";
    private static final String OTA_PREF_PREVIOUS_PATH = "previous_bundle_path";
    private static final String OTA_PREF_PREVIOUS_VERSION = "previous_bundle_version";
    private static final String OTA_PREF_PENDING_ID = "pending_bundle_id";
    private static final String OTA_PREF_PENDING_VERSION = "pending_bundle_version";
    private static final String OTA_PREF_PENDING_PATH = "pending_bundle_path";
    private static final String OTA_PREF_PENDING_SHA256 = "pending_bundle_sha256";
    private static final String OTA_PREF_BOOT_VERIFIED = "boot_verified";
    private static final String OTA_PREF_BOOT_ATTEMPTS = "boot_attempts";
    private static final String OTA_PREF_LAST_ROLLBACK = "last_rollback_reason";
    private static final long OTA_APP_READY_TIMEOUT_MS = 30000L;
    private static final int OTA_CONNECT_TIMEOUT_MS = 20000;
    private static final int OTA_READ_TIMEOUT_MS = 60000;
    private static final int OTA_MAX_REDIRECTS = 8;
    private static final long OTA_MAX_ARCHIVE_BYTES = 150L * 1024L * 1024L;
    private static final long OTA_MAX_EXTRACTED_BYTES = 260L * 1024L * 1024L;
    private static final int OTA_MAX_ZIP_ENTRIES = 4096;
    private static final int MAX_SPEECH_CHARS = 1800;
    private static final long RENDER_CRASH_WINDOW_MS = 60000L;
    private static final int RENDER_CRASH_MAX_AUTO_RECOVERIES = 2;
    private static final String PREF_FORCE_LOW_GRAPHICS = "toi_force_low_graphics";

    private final Object ttsLock = new Object();
    private final Object otaLock = new Object();
    private final AtomicLong utteranceCounter = new AtomicLong(0);
    private final AtomicBoolean otaUpdateInFlight = new AtomicBoolean(false);
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private final Handler otaWatchdogHandler = mainHandler;
    private final AtomicReference<ExecutorService> ttsExecutorRef = new AtomicReference<>(null);
    private final AtomicReference<ExecutorService> otaExecutorRef = new AtomicReference<>(null);
    private static final int MAX_RENDER_CRASHES = 3;
    private final List<Long> renderCrashTimestamps = new ArrayList<>();
    private final AtomicBoolean renderFallbackDialogShown = new AtomicBoolean(false);
    private final AtomicBoolean forceLowGraphicsSafeMode = new AtomicBoolean(false);
    private volatile boolean isWebViewPendingRecovery = false;
    private volatile int renderCrashCount = 0;
    private Runnable otaBootWatchdogRunnable;

    // Lock-free immutable cached snapshots read by @JavascriptInterface methods (<0.1ms, zero mutex contention)
    private final AtomicBoolean cachedTtsAvailable = new AtomicBoolean(false);
    private final AtomicBoolean cachedHasBengaliVoice = new AtomicBoolean(false);
    private final AtomicReference<String> cachedDiagnosticsJson = new AtomicReference<>(
        "{\"ready\":false,\"available\":false,\"engineName\":\"\",\"activeLocale\":\"bn-IN\",\"activeVoiceId\":\"\",\"hasBengaliVoice\":false,\"online\":false}"
    );
    private final AtomicReference<String> cachedVoicesJson = new AtomicReference<>("[]");
    private final AtomicReference<String> cachedVoiceStatusJson = new AtomicReference<>(
        "{\"available\":false,\"hasBengaliVoice\":false,\"online\":false,\"activeVoiceId\":\"\",\"preferredGender\":\"male\",\"maleVoiceAvailable\":false,\"femaleVoiceAvailable\":false,\"bengaliVoiceCount\":0,\"maxVolumeParam\":1.0}"
    );
    private final AtomicReference<String> cachedEngineInfoJson = new AtomicReference<>(
        "{\"ready\":false,\"locale\":\"bn-IN\",\"bengaliAvailable\":false,\"activeVoice\":\"\",\"hasPendingSpeech\":false}"
    );
    private final AtomicReference<String> cachedOtaStatusJson = new AtomicReference<>(
        "{\"available\":true,\"engine\":\"AndroidNativeOTA\",\"active\":false,\"activeBundleId\":\"\",\"activeVersion\":\"\",\"pendingVersion\":\"\",\"bootVerified\":true,\"bootAttempts\":0,\"lastRollbackReason\":\"\",\"updating\":false}"
    );
    private final AtomicReference<String> cachedStagedBundleJson = new AtomicReference<>(
        "{\"hasStaged\":false,\"hasActive\":false,\"pendingId\":\"\",\"pendingVersion\":\"\",\"pendingPath\":\"\",\"pendingSha256\":\"\",\"pendingIndexExists\":false,\"pendingProofValid\":false,\"activeId\":\"\",\"activeVersion\":\"\",\"activePath\":\"\",\"bootVerified\":true,\"bootAttempts\":0,\"lastRollbackReason\":\"\",\"updating\":false}"
    );

    private TextToSpeech textToSpeech;
    private SpeechRecognizer speechRecognizer;
    private AudioManager audioManager;
    private AudioFocusRequest audioFocusRequest;
    private AudioFocusRequest sttAudioFocusRequest;
    private final AtomicBoolean sttListening = new AtomicBoolean(false);
    private final AtomicBoolean sttAvailableCached = new AtomicBoolean(false);
    private volatile String pendingSttLocaleAfterPermission = null;
    private WeakReference<WebView> webViewRef = new WeakReference<>(null);
    private volatile boolean ttsReady = false;
    private volatile boolean bengaliSupported = false;
    private volatile boolean bridgeAttached = false;
    private volatile boolean webViewClientHardened = false;
    private volatile boolean destroyed = false;
    private volatile String activeUtteranceId = null;
    private volatile String preferredGender = "male";
    private volatile String selectedVoiceId = null;
    private volatile String activeVoiceName = null;
    private volatile String activeLocaleTag = "bn-IN";
    // Pre-init speech queue: buffers the latest line if JS calls speak() before TextToSpeech.onInit(SUCCESS)
    private String pendingSpeakText = null;
    private String pendingSpeakGender = "male";
    private String pendingSpeakLang = "bn-IN";
    private float pendingSpeakRate = 1.0f;
    private float pendingSpeakPitch = 1.0f;
    private float pendingSpeakVolume = 1.0f;
    private boolean pendingSpeakFlush = true;

    private ExecutorService getOrCreateTtsExecutor() {
        ExecutorService existing = ttsExecutorRef.get();
        if (existing != null && !existing.isShutdown()) {
            return existing;
        }
        ExecutorService fresh = Executors.newSingleThreadExecutor();
        if (ttsExecutorRef.compareAndSet(existing, fresh)) {
            return fresh;
        }
        fresh.shutdownNow();
        return ttsExecutorRef.get();
    }

    private ExecutorService getOrCreateOtaExecutor() {
        ExecutorService existing = otaExecutorRef.get();
        if (existing != null && !existing.isShutdown()) {
            return existing;
        }
        ExecutorService fresh = Executors.newSingleThreadExecutor();
        if (otaExecutorRef.compareAndSet(existing, fresh)) {
            return fresh;
        }
        fresh.shutdownNow();
        return otaExecutorRef.get();
    }

    @Override
    protected void load() {
        destroyed = false;
        getOrCreateTtsExecutor();
        getOrCreateOtaExecutor();
        initAudioFocusManager();
        initNativeTts();
        attachNativeTtsBridgeBeforeLoad();
        super.load();
    }

    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        try {
            boolean safeLow = getSharedPreferences(OTA_PREFS_NAME, Context.MODE_PRIVATE)
                .getInt(PREF_FORCE_LOW_GRAPHICS, 0) == 1;
            forceLowGraphicsSafeMode.set(safeLow);
        } catch (Throwable ignored) {
            forceLowGraphicsSafeMode.set(false);
        }
        registerHardwareBackDispatcher();
        ensureNativeTtsBridgeAttached();
        applyNativeOtaBundleOnBootIfNeeded();
        refreshOtaStatusSnapshotAsync();
    }

    private void registerHardwareBackDispatcher() {
        try {
            getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
                @Override
                public void handleOnBackPressed() {
                    if (destroyed) {
                        return;
                    }
                    dispatchHardwareBackEventToWebView();
                }
            });
        } catch (Throwable t) {
            Log.w(TAG, "Failed to register OnBackPressedCallback: " + t.getMessage());
        }
    }

    private void dispatchHardwareBackEventToWebView() {
        final WebView webView = resolveWebView();
        if (webView == null || destroyed) {
            return;
        }
        final String js = "try{window.dispatchEvent(new CustomEvent('" + JS_BACK_EVENT_NAME + "'));}catch(_e){}";
        mainHandler.post(() -> {
            if (destroyed) return;
            try {
                webView.evaluateJavascript(js, null);
            } catch (Throwable ignored) {
                // Never crash on back event dispatch
            }
        });
    }

    @Override
    public void onStart() {
        super.onStart();
        ensureNativeTtsBridgeAttached();
    }

    private void dispatchLifecycleEventToWeb(
        final String eventName,
        final boolean pauseWebView,
        final boolean resumeWebView
    ) {
        try {
            Bridge bridge = getBridge();
            WebView webView = bridge != null ? bridge.getWebView() : null;
            if (webView != null) {
                if (resumeWebView) {
                    webView.onResume();
                }
                webView.evaluateJavascript(
                    "try{window.dispatchEvent(new CustomEvent('" + eventName + "'));}catch(_e){}",
                    null
                );
                if (pauseWebView) {
                    webView.onPause();
                }
            }
        } catch (Throwable ignored) {
            // Safe WebView lifecycle bridge guard
        }
    }

    @Override
    public void onResume() {
        super.onResume();
        if (isWebViewPendingRecovery && !destroyed && !isFinishing()) {
            isWebViewPendingRecovery = false;
            Log.w(TAG, "Resuming deferred WebView renderer recovery (crashCount=" + renderCrashCount + ")");
            if (renderCrashCount >= MAX_RENDER_CRASHES) {
                showRenderRecoveryDialog(true, webViewRef.get());
            } else {
                destroyDeadWebViewAndRecreate(webViewRef.get());
                return;
            }
        }
        ensureNativeTtsBridgeAttached();
        dispatchLifecycleEventToWeb("toi-app-resumed", false, true);
        ExecutorService exec = getOrCreateTtsExecutor();
        if (exec != null) {
            exec.execute(() -> {
                synchronized (ttsLock) {
                    if (!destroyed && textToSpeech == null) {
                        initNativeTts();
                    } else if (!destroyed && textToSpeech != null && ttsReady) {
                        bengaliSupported = hasInstalledBengaliVoiceLocked();
                        cachedTtsAvailable.set(true);
                        cachedHasBengaliVoice.set(bengaliSupported);
                    }
                }
                rebuildTtsSnapshotsLockedSafe();
            });
        }
        refreshOtaStatusSnapshotAsync();
    }

    private void stopTtsSynchronously() {
        synchronized (ttsLock) {
            if (textToSpeech != null) {
                activeUtteranceId = null;
                try {
                    textToSpeech.stop();
                } catch (Throwable ignored) {
                    // Safe synchronous TTS shutdown
                }
            }
        }
    }

    @Override
    public void onPause() {
        stopTtsSynchronously();
        stopAndDestroySttOnMainThread();
        abandonAudioDuckFocus();
        dispatchLifecycleEventToWeb("toi-app-backgrounded", true, false);
        super.onPause();
    }

    @Override
    public void onStop() {
        stopTtsSynchronously();
        stopAndDestroySttOnMainThread();
        abandonAudioDuckFocus();
        dispatchLifecycleEventToWeb("toi-app-backgrounded", true, false);
        super.onStop();
    }

    @Override
    public void onTrimMemory(int level) {
        super.onTrimMemory(level);
        if (destroyed) return;
        if (level >= ComponentCallbacks2.TRIM_MEMORY_RUNNING_LOW) {
            final int reportedLevel = level;
            runOnUiThread(() -> {
                try {
                    Bridge bridge = getBridge();
                    WebView webView = bridge != null ? bridge.getWebView() : null;
                    if (webView != null) {
                        webView.evaluateJavascript(
                            "try{window.dispatchEvent(new CustomEvent('toi-low-memory',{detail:{level:" +
                                reportedLevel +
                                "}}));}catch(_e){}",
                            null
                        );
                    }
                } catch (Throwable ignored) {
                    // Safe low-memory notification guard
                }
            });
        }
    }

    @Override
    public void onDestroy() {
        destroyed = true;
        cachedTtsAvailable.set(false);
        cachedHasBengaliVoice.set(false);
        sttListening.set(false);
        stopAndDestroySttOnMainThread();
        abandonAudioDuckFocus();
        synchronized (ttsLock) {
            ttsReady = false;
            bengaliSupported = false;
            activeUtteranceId = null;
            if (textToSpeech != null) {
                try {
                    textToSpeech.setOnUtteranceProgressListener(null);
                } catch (Throwable ignored) {
                    // Safe shutdown guard
                }
                try {
                    textToSpeech.stop();
                } catch (Throwable ignored) {
                    // Safe shutdown guard
                }
                try {
                    textToSpeech.shutdown();
                } catch (Throwable ignored) {
                    // Safe shutdown guard
                }
                textToSpeech = null;
            }
        }

        cancelNativeOtaWatchdog();
        ExecutorService ttsExec = ttsExecutorRef.getAndSet(null);
        if (ttsExec != null) {
            try {
                ttsExec.shutdownNow();
            } catch (Throwable ignored) {
                // Safe shutdown guard
            }
        }
        ExecutorService otaExec = otaExecutorRef.getAndSet(null);
        if (otaExec != null) {
            try {
                otaExec.shutdownNow();
            } catch (Throwable ignored) {
                // Safe shutdown guard
            }
        }

        final WebView webView = resolveWebView();
        webViewRef = new WeakReference<>(null);
        bridgeAttached = false;
        webViewClientHardened = false;
        if (webView != null) {
            runOnUiThread(() -> {
                try {
                    webView.removeJavascriptInterface(JS_BRIDGE_NAME);
                } catch (Throwable ignored) {
                    // Safe shutdown guard
                }
                try {
                    webView.removeJavascriptInterface(JS_STT_BRIDGE_NAME);
                } catch (Throwable ignored) {
                    // Safe shutdown guard
                }
                try {
                    webView.removeJavascriptInterface(JS_OTA_BRIDGE_NAME);
                } catch (Throwable ignored) {
                    // Safe shutdown guard
                }
                try {
                    webView.removeJavascriptInterface(JS_APP_BRIDGE_NAME);
                } catch (Throwable ignored) {
                    // Safe shutdown guard
                }
            });
        }

        super.onDestroy();
    }

    private void initAudioFocusManager() {
        try {
            audioManager = (AudioManager) getApplicationContext().getSystemService(Context.AUDIO_SERVICE);
            if (audioManager != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                AudioAttributes attrs = new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_GAME)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                    .build();
                audioFocusRequest = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK)
                    .setAudioAttributes(attrs)
                    .setWillPauseWhenDucked(false)
                    .setOnAudioFocusChangeListener(focusChange -> {})
                    .build();
            }
        } catch (Throwable ignored) {
            audioManager = null;
            audioFocusRequest = null;
        }
    }

    private void requestAudioDuckFocus() {
        if (audioManager == null) return;
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && audioFocusRequest != null) {
                audioManager.requestAudioFocus(audioFocusRequest);
            } else {
                audioManager.requestAudioFocus(
                    null,
                    AudioManager.STREAM_MUSIC,
                    AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK
                );
            }
        } catch (Throwable ignored) {
            // Safe no-op
        }
    }

    private void abandonAudioDuckFocus() {
        if (audioManager == null) return;
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && audioFocusRequest != null) {
                audioManager.abandonAudioFocusRequest(audioFocusRequest);
            } else {
                audioManager.abandonAudioFocus(null);
            }
        } catch (Throwable ignored) {
            // Safe no-op
        }
    }

    private boolean isNetworkOnline() {
        try {
            ConnectivityManager cm =
                (ConnectivityManager) getApplicationContext().getSystemService(Context.CONNECTIVITY_SERVICE);
            if (cm == null) return false;
            NetworkInfo info = cm.getActiveNetworkInfo();
            return info != null && info.isConnected();
        } catch (Throwable ignored) {
            return false;
        }
    }

    private void attachNativeTtsBridgeBeforeLoad() {
        try {
            WebView webView = findViewById(com.getcapacitor.android.R.id.webview);
            if (webView != null) {
                attachNativeTtsBridge(webView);
            }
        } catch (Throwable ignored) {
            // Will retry safely after super.load()
        }
    }

    private void ensureNativeTtsBridgeAttached() {
        if (destroyed) {
            return;
        }
        try {
            WebView webView = resolveWebView();
            if (webView == null) {
                webView = findViewById(com.getcapacitor.android.R.id.webview);
            }
            if (webView != null) {
                WebView previous = webViewRef.get();
                if (!bridgeAttached || previous != webView) {
                    attachNativeTtsBridge(webView);
                }
            }
        } catch (Throwable ignored) {
            // Safe lifecycle retry
        }
    }

    private void attachNativeTtsBridge(WebView webView) {
        if (webView == null || destroyed) {
            return;
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            try {
                // Keep Android LMK from silently terminating the active game WebView renderer
                webView.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, true);
            } catch (Throwable ignored) {
                // Safe fallback on OEM WebViews
            }
        }
        if (!webViewClientHardened && getBridge() != null) {
            try {
                webView.setWebViewClient(new ResilientBridgeWebViewClient(getBridge()));
                webViewClientHardened = true;
            } catch (Throwable t) {
                Log.w(TAG, "Unable to attach ResilientBridgeWebViewClient: " + t.getMessage());
            }
        }
        if (bridgeAttached && webViewRef.get() == webView) {
            return;
        }
        try {
            webView.addJavascriptInterface(new AndroidNativeTtsBridge(), JS_BRIDGE_NAME);
            webView.addJavascriptInterface(new AndroidNativeSttBridge(), JS_STT_BRIDGE_NAME);
            webView.addJavascriptInterface(new AndroidNativeOtaBridge(), JS_OTA_BRIDGE_NAME);
            webView.addJavascriptInterface(new AndroidNativeAppBridge(), JS_APP_BRIDGE_NAME);
            webViewRef = new WeakReference<>(webView);
            bridgeAttached = true;
            try {
                sttAvailableCached.set(SpeechRecognizer.isRecognitionAvailable(getApplicationContext()));
            } catch (Throwable ignored) {
                sttAvailableCached.set(false);
            }
        } catch (Throwable ignored) {
            // Never crash activity startup
        }
    }

    /**
     * Wraps Capacitor's BridgeWebViewClient so WebView renderer crashes or Android LMK OOM kills
     * are recovered gracefully with a 2-in-60s crash-loop circuit breaker instead of exiting the app.
     */
    private final class ResilientBridgeWebViewClient extends BridgeWebViewClient {
        ResilientBridgeWebViewClient(Bridge bridge) {
            super(bridge);
        }

        @Override
        public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
            final boolean didCrash = detail != null && detail.didCrash();
            Log.e(
                TAG,
                "WebView renderer process gone (didCrash=" + didCrash + ", oomKill=" + (!didCrash) + ")"
            );
            // Stop Bengali TTS & STT immediately so audio never keeps speaking on the Android Home Screen
            stopTtsSynchronously();
            stopAndDestroySttOnMainThread();
            abandonAudioDuckFocus();
            if (destroyed || isFinishing()) {
                return true;
            }
            mainHandler.post(() -> {
                if (destroyed || isFinishing()) {
                    return;
                }
                final long now = System.currentTimeMillis();
                renderCrashTimestamps.removeIf(ts -> (now - ts) > RENDER_CRASH_WINDOW_MS);
                renderCrashTimestamps.add(now);
                renderCrashCount = Math.max(renderCrashCount + 1, renderCrashTimestamps.size());

                // Detach and destroy the dead WebView immediately so it cannot leak or display a blank surface
                detachAndDestroyDeadWebViewOnly(view);

                if (renderCrashTimestamps.size() >= 2 || renderCrashCount >= 2) {
                    persistForceLowGraphicsSafeMode(true);
                }

                final boolean isResumed = getLifecycle().getCurrentState().isAtLeast(Lifecycle.State.RESUMED);
                if (!isResumed) {
                    // Defer Activity recreation / recovery UI until Activity returns to foreground onResume()
                    isWebViewPendingRecovery = true;
                    return;
                }

                if (renderCrashCount >= MAX_RENDER_CRASHES) {
                    showRenderRecoveryDialog(didCrash, null);
                } else {
                    destroyDeadWebViewAndRecreate(null);
                }
            });
            // ALWAYS return true so Android NEVER kills MainActivity silently
            return true;
        }
    }

    private void detachAndDestroyDeadWebViewOnly(WebView deadView) {
        if (deadView == null) {
            return;
        }
        try {
            deadView.removeJavascriptInterface(JS_BRIDGE_NAME);
        } catch (Throwable ignored) {}
        try {
            deadView.removeJavascriptInterface(JS_STT_BRIDGE_NAME);
        } catch (Throwable ignored) {}
        try {
            deadView.removeJavascriptInterface(JS_OTA_BRIDGE_NAME);
        } catch (Throwable ignored) {}
        try {
            deadView.removeJavascriptInterface(JS_APP_BRIDGE_NAME);
        } catch (Throwable ignored) {}
        bridgeAttached = false;
        webViewClientHardened = false;
        webViewRef.clear();
        try {
            ViewParent parent = deadView.getParent();
            if (parent instanceof ViewGroup) {
                ((ViewGroup) parent).removeView(deadView);
            }
        } catch (Throwable ignored) {}
        try {
            deadView.destroy();
        } catch (Throwable ignored) {}
    }

    private void persistForceLowGraphicsSafeMode(boolean enabled) {
        forceLowGraphicsSafeMode.set(enabled);
        try {
            getSharedPreferences(OTA_PREFS_NAME, Context.MODE_PRIVATE)
                .edit()
                .putInt(PREF_FORCE_LOW_GRAPHICS, enabled ? 1 : 0)
                .apply();
        } catch (Throwable ignored) {
            // Safe best-effort persistence
        }
    }

    /**
     * Per Android WebView documentation ("Handle WebView termination"), a WebView whose renderer
     * process has died is permanently unusable and calling reload() leaves a blank/frozen screen.
     * Safely detach and destroy the dead WebView, then recreate the Activity so Capacitor creates
     * a brand-new WebView and Bridge instance.
     */
    private void destroyDeadWebViewAndRecreate(WebView deadView) {
        if (destroyed || isFinishing()) {
            return;
        }
        if (deadView != null) {
            try {
                deadView.removeJavascriptInterface(JS_BRIDGE_NAME);
            } catch (Throwable ignored) {
                // Safe best-effort detach
            }
            try {
                deadView.removeJavascriptInterface(JS_STT_BRIDGE_NAME);
            } catch (Throwable ignored) {
                // Safe best-effort detach
            }
            try {
                deadView.removeJavascriptInterface(JS_OTA_BRIDGE_NAME);
            } catch (Throwable ignored) {
                // Safe best-effort detach
            }
            try {
                deadView.removeJavascriptInterface(JS_APP_BRIDGE_NAME);
            } catch (Throwable ignored) {
                // Safe best-effort detach
            }
            bridgeAttached = false;
            webViewClientHardened = false;
            webViewRef.clear();
            try {
                ViewParent parent = deadView.getParent();
                if (parent instanceof ViewGroup) {
                    ((ViewGroup) parent).removeView(deadView);
                }
            } catch (Throwable ignored) {
                // Safe best-effort parent detach
            }
            try {
                deadView.destroy();
            } catch (Throwable ignored) {
                // Safe best-effort WebView destruction
            }
        }
        try {
            recreate();
        } catch (Throwable ignored) {
            showRenderRecoveryDialog(true, null);
        }
    }

    private void showRenderRecoveryDialog(boolean didCrash, final WebView deadView) {
        if (destroyed || isFinishing() || !renderFallbackDialogShown.compareAndSet(false, true)) {
            return;
        }
        try {
            new AlertDialog.Builder(this)
                .setTitle("Throne of Immortals — Graphics Recovery")
                .setMessage(
                    didCrash
                        ? "The 3D graphics renderer encountered an unexpected error. Tap Reload to resume safely."
                        : "Android reclaimed graphics memory under low RAM conditions. Tap Reload to resume safely."
                )
                .setCancelable(false)
                .setPositiveButton("Reload Game", (dialog, which) -> {
                    renderFallbackDialogShown.set(false);
                    renderCrashTimestamps.clear();
                    renderCrashCount = 0;
                    isWebViewPendingRecovery = false;
                    destroyDeadWebViewAndRecreate(deadView);
                })
                .show();
        } catch (Throwable ignored) {
            renderFallbackDialogShown.set(false);
        }
    }

    private final class AndroidNativeAppBridge {
        @JavascriptInterface
        public boolean isAvailable() {
            return !destroyed;
        }

        @JavascriptInterface
        public void confirmExit() {
            mainHandler.post(() -> {
                if (!destroyed && !isFinishing()) {
                    finish();
                }
            });
        }

        @JavascriptInterface
        public boolean consumeForceLowGraphicsFlag() {
            boolean wasForced = forceLowGraphicsSafeMode.getAndSet(false);
            if (wasForced) {
                ExecutorService exec = getOrCreateOtaExecutor();
                if (exec != null && !exec.isShutdown()) {
                    exec.execute(() -> {
                        try {
                            getSharedPreferences(OTA_PREFS_NAME, Context.MODE_PRIVATE)
                                .edit()
                                .putInt(PREF_FORCE_LOW_GRAPHICS, 0)
                                .apply();
                        } catch (Throwable ignored) {
                            // Safe best-effort clear
                        }
                    });
                }
            }
            return wasForced;
        }
    }

    private WebView resolveWebView() {
        WebView cached = webViewRef.get();
        if (cached != null) {
            return cached;
        }
        try {
            if (getBridge() != null && getBridge().getWebView() != null) {
                WebView bridgeWebView = getBridge().getWebView();
                webViewRef = new WeakReference<>(bridgeWebView);
                return bridgeWebView;
            }
        } catch (Throwable ignored) {
            // Ignore bridge lookup errors during teardown
        }
        return null;
    }

    private void initNativeTts() {
        synchronized (ttsLock) {
            if (textToSpeech != null || destroyed) {
                return;
            }
            try {
                textToSpeech = new TextToSpeech(getApplicationContext(), status -> {
                    boolean readyNow = false;
                    boolean bnNow = false;
                    synchronized (ttsLock) {
                        if (destroyed || textToSpeech == null) {
                            return;
                        }
                        if (status != TextToSpeech.SUCCESS) {
                            ttsReady = false;
                            bengaliSupported = false;
                            cachedTtsAvailable.set(false);
                            cachedHasBengaliVoice.set(false);
                        } else {
                            ttsReady = true;
                            bengaliSupported = hasInstalledBengaliVoiceLocked();
                            cachedTtsAvailable.set(true);
                            cachedHasBengaliVoice.set(bengaliSupported);
                            readyNow = true;
                            bnNow = bengaliSupported;
                            registerUtteranceProgressListenerLocked();
                            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                                try {
                                    textToSpeech.setAudioAttributes(
                                        new AudioAttributes.Builder()
                                            .setUsage(AudioAttributes.USAGE_GAME)
                                            .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                                            .build()
                                    );
                                } catch (Throwable ignored) {
                                    // Keep default engine audio attributes if device rejects override
                                }
                            }
                        }
                    }

                    refreshTtsSnapshotsAsync();

                    if (readyNow) {
                        flushPendingSpeechIfAny();
                        JSONObject payload = new JSONObject();
                        try {
                            payload.put("type", "native-tts-ready");
                            payload.put("status", "ready");
                            payload.put("available", true);
                            payload.put("hasBengaliVoice", bnNow);
                        } catch (JSONException ignored) {
                            // Safe JSON construction
                        }
                        dispatchNativeEvent(payload);
                    } else {
                        JSONObject payload = new JSONObject();
                        try {
                            payload.put("type", "native-tts-unavailable");
                            payload.put("status", "unavailable");
                            payload.put("available", false);
                            payload.put("hasBengaliVoice", false);
                        } catch (JSONException ignored) {
                            // Safe JSON construction
                        }
                        dispatchNativeEvent(payload);
                    }
                });
            } catch (Throwable ignored) {
                ttsReady = false;
                bengaliSupported = false;
                cachedTtsAvailable.set(false);
                cachedHasBengaliVoice.set(false);
                textToSpeech = null;
            }
        }
    }

    private void flushPendingSpeechIfAny() {
        String textToSpeak = null;
        String gender = "male";
        String lang = "bn-IN";
        float rate = 1.0f;
        float pitch = 1.0f;
        float volume = 1.0f;
        boolean flush = true;
        synchronized (ttsLock) {
            if (destroyed || !ttsReady || pendingSpeakText == null) {
                return;
            }
            textToSpeak = pendingSpeakText;
            gender = pendingSpeakGender;
            lang = pendingSpeakLang;
            rate = pendingSpeakRate;
            pitch = pendingSpeakPitch;
            volume = pendingSpeakVolume;
            flush = pendingSpeakFlush;
            pendingSpeakText = null;
        }
        if (textToSpeak != null && !textToSpeak.isEmpty()) {
            new AndroidNativeTtsBridge().speakInternal(textToSpeak, gender, lang, rate, pitch, volume, flush);
        }
    }

    private void registerUtteranceProgressListenerLocked() {
        if (textToSpeech == null) {
            return;
        }
        textToSpeech.setOnUtteranceProgressListener(new UtteranceProgressListener() {
            @Override
            public void onStart(String utteranceId) {
                if (destroyed) return;
                requestAudioDuckFocus();
                emitUtteranceEvent("native-tts-start", utteranceId, "speaking", null, null);
            }

            @Override
            public void onDone(String utteranceId) {
                if (destroyed) return;
                synchronized (ttsLock) {
                    if (utteranceId != null && utteranceId.equals(activeUtteranceId)) {
                        activeUtteranceId = null;
                    }
                }
                abandonAudioDuckFocus();
                emitUtteranceEvent("native-tts-done", utteranceId, "done", null, null);
            }

            @Override
            @Deprecated
            public void onError(String utteranceId) {
                onError(utteranceId, TextToSpeech.ERROR);
            }

            @Override
            public void onError(String utteranceId, int errorCode) {
                if (destroyed) return;
                synchronized (ttsLock) {
                    if (utteranceId != null && utteranceId.equals(activeUtteranceId)) {
                        activeUtteranceId = null;
                    }
                }
                abandonAudioDuckFocus();
                emitUtteranceEvent("native-tts-error", utteranceId, "error", errorCode, null);
            }

            @Override
            public void onStop(String utteranceId, boolean interrupted) {
                if (destroyed) return;
                synchronized (ttsLock) {
                    if (utteranceId != null && utteranceId.equals(activeUtteranceId)) {
                        activeUtteranceId = null;
                    }
                }
                abandonAudioDuckFocus();
                emitUtteranceEvent("native-tts-stopped", utteranceId, "stopped", null, interrupted);
            }
        });
    }

    private void emitUtteranceEvent(
        String type,
        String utteranceId,
        String status,
        Integer errorCode,
        Boolean interrupted
    ) {
        JSONObject payload = new JSONObject();
        try {
            payload.put("type", type);
            payload.put("utteranceId", utteranceId != null ? utteranceId : "");
            payload.put("status", status);
            if (errorCode != null) {
                payload.put("errorCode", errorCode.intValue());
            }
            if (interrupted != null) {
                payload.put("interrupted", interrupted.booleanValue());
            }
        } catch (JSONException ignored) {
            return;
        }
        dispatchNativeEvent(payload);
    }

    private void emitLanguageUnavailableEvent(String requestedLangTag) {
        JSONObject payload = new JSONObject();
        try {
            payload.put("type", "native-tts-language-unavailable");
            payload.put("status", "unavailable");
            payload.put("langTag", requestedLangTag != null ? requestedLangTag : "");
        } catch (JSONException ignored) {
            return;
        }
        dispatchNativeEvent(payload);
    }

    private void dispatchNativeEvent(final JSONObject payload) {
        if (destroyed || payload == null) {
            return;
        }
        final String serializedJson = payload.toString();
        runOnUiThread(() -> {
            if (destroyed) {
                return;
            }
            WebView webView = resolveWebView();
            if (webView == null) {
                return;
            }
            String js =
                "(function(d){try{window.dispatchEvent(new CustomEvent(" +
                JSONObject.quote(JS_EVENT_NAME) +
                ",{detail:d}));}catch(e){}})(" +
                serializedJson +
                ");";
            try {
                webView.evaluateJavascript(js, null);
            } catch (Throwable ignored) {
                // Ignore WebView teardown races
            }
        });
    }

    private boolean isAvailabilityCodeSupported(int code) {
        return code == TextToSpeech.LANG_AVAILABLE
            || code == TextToSpeech.LANG_COUNTRY_AVAILABLE
            || code == TextToSpeech.LANG_COUNTRY_VAR_AVAILABLE;
    }

    private boolean checkLocaleAvailableLocked(Locale locale) {
        if (textToSpeech == null || locale == null) {
            return false;
        }
        try {
            int res = textToSpeech.isLanguageAvailable(locale);
            if (isAvailabilityCodeSupported(res)) {
                return true;
            }
        } catch (Throwable ignored) {
            // Fall through to voice inspection
        }
        return findBestVoiceForLocaleAndGenderLocked(locale, preferredGender) != null;
    }

    /**
     * Classifies an Android TTS Voice strictly using documented provider voice ID allowlists
     * (`bn-in-x-bnm-*`, `bn-in-x-bnd-*` vs `bn-in-x-bnf-*`, `bn-in-x-bnc-*`) and verified feature metadata.
     * Unknown voices remain `"unclassified"` rather than guessing gender from arbitrary substrings.
     */
    private String classifyAndroidVoiceGender(Voice voice) {
        if (voice == null) return "unclassified";
        String name = voice.getName() != null ? voice.getName().toLowerCase(Locale.ROOT) : "";
        Set<String> features = voice.getFeatures();
        String featureStr = features != null ? features.toString().toLowerCase(Locale.ROOT) : "";

        if (name.contains("bn-in-x-bnf")
            || name.contains("bn-in-x-bnc")
            || name.contains("bn-bd-x-baf")
            || name.contains("-bnf-")
            || name.contains("-bnc-")
            || name.contains("tanishaa")
            || name.contains("moumita")
            || name.contains("nabanita")
            || featureStr.contains("gender=female")) {
            return "female";
        }
        if (name.contains("bn-in-x-bnm")
            || name.contains("bn-in-x-bnd")
            || name.contains("bn-bd-x-ban")
            || name.contains("-bnm-")
            || name.contains("-bnd-")
            || name.contains("pradeep")
            || name.contains("bashkar")
            || name.contains("hemant")
            || featureStr.contains("gender=male")) {
            return "male";
        }
        return "unclassified";
    }

    private Voice findBestVoiceForLocaleAndGenderLocked(Locale targetLocale, String requestedGender) {
        if (textToSpeech == null || targetLocale == null || Build.VERSION.SDK_INT < Build.VERSION_CODES.LOLLIPOP) {
            return null;
        }
        try {
            Set<Voice> voices = textToSpeech.getVoices();
            if (voices == null || voices.isEmpty()) {
                return null;
            }
            String targetLang = targetLocale.getLanguage();
            String targetCountry = targetLocale.getCountry();
            String normGender = "female".equalsIgnoreCase(requestedGender) ? "female" : "male";
            boolean online = isNetworkOnline();
            String explicitId = selectedVoiceId;

            if (explicitId != null && !explicitId.isEmpty()) {
                for (Voice v : voices) {
                    if (v == null || v.getName() == null || v.getLocale() == null) continue;
                    if (!explicitId.equals(v.getName())) continue;
                    Set<String> f = v.getFeatures();
                    if (f != null && f.contains(TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED)) continue;
                    if (v.isNetworkConnectionRequired() && !online) continue;
                    if (targetLang.equalsIgnoreCase(v.getLocale().getLanguage())) {
                        return v;
                    }
                }
            }

            Voice best = null;
            int bestScore = Integer.MIN_VALUE;
            for (Voice v : voices) {
                if (v == null || v.getLocale() == null) continue;
                Set<String> features = v.getFeatures();
                if (features != null && features.contains(TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED)) {
                    continue;
                }
                Locale vl = v.getLocale();
                if (!targetLang.equalsIgnoreCase(vl.getLanguage())) {
                    continue;
                }
                if (v.isNetworkConnectionRequired() && !online) {
                    continue;
                }

                int score = 0;
                if (!targetCountry.isEmpty() && targetCountry.equalsIgnoreCase(vl.getCountry())) {
                    score += 120;
                }

                // Gender matching boost ONLY for verified Male/Female allowlisted voices
                String voiceGender = classifyAndroidVoiceGender(v);
                if (normGender.equals(voiceGender)) {
                    score += 180;
                } else if (!"unclassified".equals(voiceGender)) {
                    score -= 140;
                }

                // Prefer installed local offline voices when offline; strongly prefer QUALITY_HIGH & neural/local HD bn-in-x-* voices
                if (!v.isNetworkConnectionRequired()) {
                    score += online ? 24 : 44;
                }
                int quality = v.getQuality();
                if (quality >= Voice.QUALITY_HIGH) {
                    score += 100;
                } else if (quality >= Voice.QUALITY_NORMAL) {
                    score += 25;
                } else if (quality > 0 && quality <= Voice.QUALITY_LOW) {
                    score -= 120;
                }
                score += Math.min(35, quality / 15);
                String voiceNameLower = v.getName() != null ? v.getName().toLowerCase(Locale.ROOT) : "";
                if (voiceNameLower.contains("bn-in-x-") || voiceNameLower.contains("bn-bd-x-")) {
                    score += 60;
                    if (voiceNameLower.contains("-local") || voiceNameLower.contains("network")) {
                        score += 20;
                    }
                }
                if (v.getLatency() > 0 && v.getLatency() <= Voice.LATENCY_NORMAL) {
                    score += 12;
                }
                if (score > bestScore) {
                    bestScore = score;
                    best = v;
                }
            }
            return best;
        } catch (Throwable ignored) {
            return null;
        }
    }

    private boolean hasInstalledBengaliVoiceLocked() {
        if (destroyed || textToSpeech == null || !ttsReady) {
            return false;
        }
        Locale bnIn = Locale.forLanguageTag("bn-IN");
        Locale bnBd = Locale.forLanguageTag("bn-BD");
        Locale bn = Locale.forLanguageTag("bn");
        if (findBestVoiceForLocaleAndGenderLocked(bnIn, preferredGender) != null
            || findBestVoiceForLocaleAndGenderLocked(bnBd, preferredGender) != null
            || findBestVoiceForLocaleAndGenderLocked(bn, preferredGender) != null) {
            return true;
        }
        try {
            if (isAvailabilityCodeSupported(textToSpeech.isLanguageAvailable(bnIn))
                || isAvailabilityCodeSupported(textToSpeech.isLanguageAvailable(bnBd))
                || isAvailabilityCodeSupported(textToSpeech.isLanguageAvailable(bn))) {
                return true;
            }
        } catch (Throwable ignored) {
            // Fall through cleanly
        }
        return false;
    }

    private String normalizeGenderTag(String rawGender) {
        if (rawGender == null) return preferredGender;
        String norm = rawGender.trim().toLowerCase(Locale.ROOT);
        if ("female".equals(norm)) return "female";
        if ("male".equals(norm)) return "male";
        return preferredGender;
    }

    private String normalizeAllowlistedLangTag(String rawTagOrGender) {
        if (rawTagOrGender == null) {
            return "bn-IN";
        }
        String norm = rawTagOrGender.trim().replace('_', '-').toLowerCase(Locale.ROOT);
        if (norm.equals("male") || norm.equals("female") || norm.equals("bn-in") || norm.equals("bn")) {
            return "bn-IN";
        }
        if (norm.equals("bn-bd")) {
            return "bn-BD";
        }
        if (norm.equals("hi-in") || norm.equals("hi")) {
            return "hi-IN";
        }
        if (norm.equals("en-in")) {
            return "en-IN";
        }
        if (norm.equals("en-us") || norm.equals("en")) {
            return "en-US";
        }
        return "bn-IN";
    }

    private boolean applyStrictLocaleAndGenderLocked(String normalizedTag, String gender) {
        if (textToSpeech == null) {
            return false;
        }
        Locale[] candidates;
        if ("bn-BD".equals(normalizedTag)) {
            candidates = new Locale[] {
                Locale.forLanguageTag("bn-BD"),
                Locale.forLanguageTag("bn-IN"),
                Locale.forLanguageTag("bn"),
                Locale.forLanguageTag("hi-IN"),
                Locale.forLanguageTag("en-IN"),
                Locale.getDefault(),
                Locale.US
            };
        } else if ("en-US".equals(normalizedTag) || "en-IN".equals(normalizedTag)) {
            candidates = new Locale[] {
                Locale.forLanguageTag("en-IN"),
                Locale.US,
                Locale.getDefault()
            };
        } else if ("hi-IN".equals(normalizedTag)) {
            candidates = new Locale[] {
                Locale.forLanguageTag("hi-IN"),
                Locale.forLanguageTag("bn-IN"),
                Locale.forLanguageTag("en-IN"),
                Locale.getDefault(),
                Locale.US
            };
        } else {
            candidates = new Locale[] {
                Locale.forLanguageTag("bn-IN"),
                Locale.forLanguageTag("bn-BD"),
                Locale.forLanguageTag("bn"),
                Locale.forLanguageTag("hi-IN"),
                Locale.forLanguageTag("en-IN"),
                Locale.getDefault(),
                Locale.US
            };
        }

        for (Locale candidate : candidates) {
            if (candidate == null) continue;
            try {
                Voice voice = findBestVoiceForLocaleAndGenderLocked(candidate, gender);
                if (voice != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                    int voiceRes = textToSpeech.setVoice(voice);
                    if (voiceRes == TextToSpeech.SUCCESS) {
                        activeVoiceName = voice.getName();
                        return true;
                    }
                }
                int availability = textToSpeech.isLanguageAvailable(candidate);
                if (isAvailabilityCodeSupported(availability)) {
                    int setResult = textToSpeech.setLanguage(candidate);
                    if (setResult != TextToSpeech.LANG_MISSING_DATA
                        && setResult != TextToSpeech.LANG_NOT_SUPPORTED) {
                        activeVoiceName = candidate.toLanguageTag();
                        return true;
                    }
                }
            } catch (Throwable ignored) {
                // Continue to next fallback candidate
            }
        }

        // Guaranteed final fallback: use the engine's current or default installed voice rather than going silent
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                Voice defaultVoice = textToSpeech.getDefaultVoice();
                if (defaultVoice != null) {
                    textToSpeech.setVoice(defaultVoice);
                    activeVoiceName = defaultVoice.getName();
                    return true;
                }
            }
            return true;
        } catch (Throwable ignored) {
            return true;
        }
    }

    private void refreshTtsSnapshotsAsync() {
        if (destroyed) return;
        ExecutorService exec = getOrCreateTtsExecutor();
        if (exec == null || exec.isShutdown()) return;
        exec.execute(this::rebuildTtsSnapshotsLockedSafe);
    }

    /**
     * Runs strictly on background ttsExecutor so Binder IPC (TextToSpeech.getVoices / getDefaultEngine)
     * NEVER runs on the WebView JS bridge thread.
     */
    private void rebuildTtsSnapshotsLockedSafe() {
        if (destroyed) return;
        boolean ready;
        boolean hasBn = false;
        boolean maleAvail = false;
        boolean femaleAvail = false;
        int bnCount = 0;
        boolean online = isNetworkOnline();
        String engineName = "";
        String activeLocale = activeLocaleTag != null ? activeLocaleTag : "bn-IN";
        String activeVoice;
        boolean hasPending;
        JSONArray voicesArr = new JSONArray();

        synchronized (ttsLock) {
            ready = !destroyed && textToSpeech != null && ttsReady;
            activeVoice = activeVoiceName != null && !activeVoiceName.isEmpty()
                ? activeVoiceName
                : (selectedVoiceId != null ? selectedVoiceId : "");
            hasPending = pendingSpeakText != null;

            if (ready && textToSpeech != null) {
                try {
                    String defEng = textToSpeech.getDefaultEngine();
                    engineName = defEng != null ? defEng : "";
                } catch (Throwable ignored) {
                    engineName = "android.speech.tts";
                }
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                    try {
                        Voice curVoice = textToSpeech.getVoice();
                        if (curVoice != null && curVoice.getLocale() != null) {
                            activeLocale = curVoice.getLocale().toLanguageTag();
                        }
                    } catch (Throwable ignored) {
                        // Keep activeLocale
                    }
                    try {
                        Set<Voice> voices = textToSpeech.getVoices();
                        if (voices != null) {
                            for (Voice v : voices) {
                                if (v == null || v.getLocale() == null) continue;
                                Set<String> features = v.getFeatures();
                                boolean installed = features == null
                                    || !features.contains(TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED);
                                String g = classifyAndroidVoiceGender(v);
                                JSONObject item = new JSONObject();
                                item.put("name", v.getName() != null ? v.getName() : "");
                                item.put("locale", v.getLocale().toLanguageTag());
                                item.put("quality", v.getQuality());
                                item.put("latency", v.getLatency());
                                item.put("networkRequired", v.isNetworkConnectionRequired());
                                item.put("installed", installed);
                                item.put("gender", g);
                                JSONArray featArr = new JSONArray();
                                if (features != null) {
                                    for (String f : features) {
                                        featArr.put(f);
                                    }
                                }
                                item.put("features", featArr);
                                voicesArr.put(item);

                                if ("bn".equalsIgnoreCase(v.getLocale().getLanguage())
                                    && installed
                                    && (!v.isNetworkConnectionRequired() || online)) {
                                    bnCount++;
                                    if ("male".equals(g)) maleAvail = true;
                                    if ("female".equals(g)) femaleAvail = true;
                                }
                            }
                        }
                    } catch (Throwable ignored) {
                        // Keep partial valid voice records
                    }
                }
                hasBn = bnCount > 0 || bengaliSupported || hasInstalledBengaliVoiceLocked();
                bengaliSupported = hasBn;
            }
        }

        cachedTtsAvailable.set(ready);
        cachedHasBengaliVoice.set(ready && hasBn);
        cachedVoicesJson.set(voicesArr.toString());

        try {
            JSONObject diag = new JSONObject();
            diag.put("ready", ready);
            diag.put("available", ready);
            diag.put("engineName", engineName);
            diag.put("activeLocale", activeLocale != null && !activeLocale.isEmpty() ? activeLocale : "bn-IN");
            diag.put("activeVoiceId", activeVoice);
            diag.put("hasBengaliVoice", ready && hasBn);
            diag.put("online", online);
            cachedDiagnosticsJson.set(diag.toString());
        } catch (JSONException ignored) {
            // Safe fallback
        }

        try {
            JSONObject status = new JSONObject();
            status.put("available", ready);
            status.put("hasBengaliVoice", ready && hasBn);
            status.put("online", online);
            status.put("activeVoiceId", activeVoice);
            status.put("preferredGender", preferredGender);
            status.put("maleVoiceAvailable", maleAvail);
            status.put("femaleVoiceAvailable", femaleAvail);
            status.put("bengaliVoiceCount", bnCount);
            status.put("maxVolumeParam", 1.0);
            cachedVoiceStatusJson.set(status.toString());
        } catch (JSONException ignored) {
            // Safe fallback
        }

        try {
            JSONObject info = new JSONObject();
            info.put("ready", ready);
            info.put("locale", activeLocale != null && !activeLocale.isEmpty() ? activeLocale : "bn-IN");
            info.put("bengaliAvailable", ready && hasBn);
            info.put("activeVoice", activeVoice);
            info.put("hasPendingSpeech", hasPending);
            cachedEngineInfoJson.set(info.toString());
        } catch (JSONException ignored) {
            // Safe fallback
        }
    }

    private void executeSpeakOnWorker(
        final String cleaned,
        final String resolvedGender,
        final String allowlistedTag,
        final float rate,
        final float pitch,
        final float volume,
        final boolean flush
    ) {
        synchronized (ttsLock) {
            if (destroyed) {
                return;
            }
            if (textToSpeech == null || !ttsReady) {
                pendingSpeakText = cleaned;
                pendingSpeakGender = resolvedGender;
                pendingSpeakLang = allowlistedTag;
                pendingSpeakRate = rate;
                pendingSpeakPitch = pitch;
                pendingSpeakVolume = volume;
                pendingSpeakFlush = flush;
                if (textToSpeech == null) {
                    initNativeTts();
                }
                return;
            }
            try {
                if (!applyStrictLocaleAndGenderLocked(allowlistedTag, resolvedGender)) {
                    Locale[] chain = new Locale[] {
                        new Locale("bn", "IN"),
                        new Locale("bn", "BD"),
                        new Locale("bn"),
                        new Locale("hi", "IN"),
                        Locale.getDefault(),
                    };
                    boolean fallbackReady = false;
                    for (Locale candidate : chain) {
                        if (candidate == null) continue;
                        int res = textToSpeech.setLanguage(candidate);
                        if (res != TextToSpeech.LANG_MISSING_DATA && res != TextToSpeech.LANG_NOT_SUPPORTED) {
                            activeLocaleTag = candidate.toLanguageTag();
                            fallbackReady = true;
                            break;
                        }
                    }
                    if (!fallbackReady) {
                        emitLanguageUnavailableEvent(allowlistedTag);
                        return;
                    }
                } else {
                    activeLocaleTag = allowlistedTag;
                }

                float safeRate = Float.isNaN(rate) || Float.isInfinite(rate)
                    ? 1.00f
                    : Math.max(0.5f, Math.min(2.0f, rate));
                float safePitch = Float.isNaN(pitch) || Float.isInfinite(pitch)
                    ? 1.00f
                    : Math.max(0.5f, Math.min(2.0f, pitch));
                float safeVol = Float.isNaN(volume) || Float.isInfinite(volume)
                    ? 1.00f
                    : Math.max(0.0f, Math.min(1.0f, volume));

                abandonSttExclusiveAudioFocus();
                if (flush) {
                    textToSpeech.stop();
                }
                textToSpeech.setSpeechRate(safeRate);
                textToSpeech.setPitch(safePitch);

                Bundle params = new Bundle();
                params.putFloat(TextToSpeech.Engine.KEY_PARAM_VOLUME, safeVol);

                // Split longer utterances on natural sentence punctuation with 180ms inter-clause pauses
                List<String> clauses = splitIntoNaturalSpeechClauses(cleaned);
                String finalUtteranceId =
                    "toi_" + utteranceCounter.incrementAndGet() + "_" + UUID.randomUUID().toString();
                activeUtteranceId = finalUtteranceId;

                boolean queuedAny = false;
                for (int i = 0; i < clauses.size(); i++) {
                    String clause = clauses.get(i);
                    boolean isFirst = (i == 0);
                    boolean isLast = (i == clauses.size() - 1);
                    String uid = isLast
                        ? finalUtteranceId
                        : ("toi_cl_" + utteranceCounter.incrementAndGet());
                    int queueMode = (isFirst && flush)
                        ? TextToSpeech.QUEUE_FLUSH
                        : TextToSpeech.QUEUE_ADD;
                    int result = textToSpeech.speak(clause, queueMode, params, uid);
                    if (result == TextToSpeech.SUCCESS) {
                        queuedAny = true;
                    }
                    if (!isLast && Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                        try {
                            textToSpeech.playSilentUtterance(
                                180L,
                                TextToSpeech.QUEUE_ADD,
                                "toi_sil_" + utteranceCounter.incrementAndGet()
                            );
                        } catch (Throwable ignored) {
                            // Continue smoothly if device rejects playSilentUtterance
                        }
                    }
                }
                if (!queuedAny) {
                    activeUtteranceId = null;
                }
            } catch (Throwable ignored) {
                activeUtteranceId = null;
            }
        }
        rebuildTtsSnapshotsLockedSafe();
    }

    private List<String> splitIntoNaturalSpeechClauses(String text) {
        List<String> out = new ArrayList<>();
        if (text == null || text.isEmpty()) {
            return out;
        }
        if (text.length() <= 44) {
            out.add(text);
            return out;
        }
        String[] parts = text.split("(?<=[।?!—])\\s+");
        for (String p : parts) {
            String t = p != null ? p.trim() : "";
            if (!t.isEmpty()) {
                out.add(t);
            }
        }
        if (out.isEmpty()) {
            out.add(text);
        }
        return out;
    }

    // =========================================================================
    // NATIVE ANDROID SPEECH-TO-TEXT BRIDGE (AndroidNativeSTT)
    // Lock-free @JavascriptInterface methods + BCP-47 hyphenated locale tags +
    // AUDIOFOCUS_GAIN_TRANSIENT_EXCLUSIVE + graceful runtime RECORD_AUDIO prompt.
    // =========================================================================

    private String normalizeBcp47SttLocale(String raw) {
        if (raw == null || raw.trim().isEmpty()) {
            return "bn-IN";
        }
        String cleaned = raw.trim().replace('_', '-');
        String lower = cleaned.toLowerCase(Locale.ROOT);
        if (lower.startsWith("bn-bd")) return "bn-BD";
        if (lower.startsWith("bn")) return "bn-IN";
        if (lower.startsWith("hi")) return "hi-IN";
        if (lower.startsWith("en-in")) return "en-IN";
        if (lower.startsWith("en")) return "en-US";
        return "bn-IN";
    }

    private void requestSttExclusiveAudioFocus() {
        try {
            if (audioManager == null) {
                audioManager = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
            }
            if (audioManager == null) return;
            abandonAudioDuckFocus();
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                AudioAttributes attrs = new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_VOICE_COMMUNICATION)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                    .build();
                sttAudioFocusRequest = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_EXCLUSIVE)
                    .setAudioAttributes(attrs)
                    .setAcceptsDelayedFocusGain(false)
                    .build();
                audioManager.requestAudioFocus(sttAudioFocusRequest);
            } else {
                //noinspection deprecation
                audioManager.requestAudioFocus(null, AudioManager.STREAM_MUSIC, AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_EXCLUSIVE);
            }
        } catch (Throwable ignored) {
            // Best-effort exclusive audio focus
        }
    }

    private void abandonSttExclusiveAudioFocus() {
        try {
            if (audioManager == null) return;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                if (sttAudioFocusRequest != null) {
                    audioManager.abandonAudioFocusRequest(sttAudioFocusRequest);
                    sttAudioFocusRequest = null;
                }
            } else {
                //noinspection deprecation
                audioManager.abandonAudioFocus(null);
            }
        } catch (Throwable ignored) {
            // Safe cleanup
        }
    }

    private void dispatchSttEvent(final String type, final String transcript, final String errorCode, final String message) {
        if (destroyed) return;
        final JSONObject payload = new JSONObject();
        try {
            payload.put("type", type);
            if (transcript != null) payload.put("transcript", transcript);
            if (errorCode != null) payload.put("errorCode", errorCode);
            if (message != null) payload.put("message", message);
        } catch (JSONException ignored) {
            return;
        }
        final String serializedJson = payload.toString();
        mainHandler.post(() -> {
            if (destroyed) return;
            WebView webView = resolveWebView();
            if (webView == null) return;
            String js =
                "(function(d){try{window.dispatchEvent(new CustomEvent(" +
                JSONObject.quote(JS_STT_EVENT_NAME) +
                ",{detail:d}));}catch(e){}})(" +
                serializedJson +
                ");";
            try {
                webView.evaluateJavascript(js, null);
            } catch (Throwable ignored) {
                // Ignore WebView teardown races
            }
        });
    }

    private String mapSttErrorCode(int error) {
        switch (error) {
            case SpeechRecognizer.ERROR_AUDIO:
                return "ERROR_AUDIO";
            case SpeechRecognizer.ERROR_CLIENT:
                return "ERROR_CLIENT";
            case SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS:
                return "ERROR_INSUFFICIENT_PERMISSIONS";
            case SpeechRecognizer.ERROR_NETWORK:
            case SpeechRecognizer.ERROR_NETWORK_TIMEOUT:
                return "ERROR_NETWORK";
            case SpeechRecognizer.ERROR_NO_MATCH:
                return "ERROR_NO_MATCH";
            case SpeechRecognizer.ERROR_RECOGNIZER_BUSY:
                return "ERROR_RECOGNIZER_BUSY";
            case SpeechRecognizer.ERROR_SERVER:
                return "ERROR_SERVER";
            case SpeechRecognizer.ERROR_SPEECH_TIMEOUT:
                return "ERROR_SPEECH_TIMEOUT";
            default:
                return "ERROR_UNKNOWN";
        }
    }

    private void startSttOnMainThread(final String bcp47Locale) {
        mainHandler.post(() -> {
            if (destroyed) return;
            if (!SpeechRecognizer.isRecognitionAvailable(getApplicationContext())) {
                sttAvailableCached.set(false);
                sttListening.set(false);
                dispatchSttEvent("error", null, "ERROR_UNAVAILABLE", "Android SpeechRecognizer unavailable");
                return;
            }
            sttAvailableCached.set(true);

            // Ensure TTS is completely stopped synchronously before opening the microphone
            final String stoppedId = activeUtteranceId;
            activeUtteranceId = null;
            stopTtsSynchronously();
            ExecutorService exec = getOrCreateTtsExecutor();
            if (exec != null && !exec.isShutdown()) {
                exec.execute(() -> stopTtsOnWorker(stoppedId));
            }

            requestSttExclusiveAudioFocus();
            final String[] lastPartialRef = new String[] { "" };

            try {
                if (speechRecognizer != null) {
                    try {
                        speechRecognizer.cancel();
                        speechRecognizer.destroy();
                    } catch (Throwable ignored) {
                        // Safe recycle
                    }
                    speechRecognizer = null;
                }
                speechRecognizer = SpeechRecognizer.createSpeechRecognizer(this);
                speechRecognizer.setRecognitionListener(new RecognitionListener() {
                    @Override
                    public void onReadyForSpeech(Bundle params) {
                        sttListening.set(true);
                        dispatchSttEvent("ready", "", null, "Listening");
                    }

                    @Override
                    public void onBeginningOfSpeech() {}

                    @Override
                    public void onRmsChanged(float rmsdB) {}

                    @Override
                    public void onBufferReceived(byte[] buffer) {}

                    @Override
                    public void onEndOfSpeech() {
                        dispatchSttEvent("speech_end", null, null, null);
                    }

                    @Override
                    public void onError(int error) {
                        sttListening.set(false);
                        abandonSttExclusiveAudioFocus();
                        String partialFallback = lastPartialRef[0] != null ? lastPartialRef[0].trim() : "";
                        if (
                            !partialFallback.isEmpty() &&
                            (error == SpeechRecognizer.ERROR_NO_MATCH || error == SpeechRecognizer.ERROR_SPEECH_TIMEOUT)
                        ) {
                            dispatchSttEvent("result", partialFallback, null, null);
                            return;
                        }
                        dispatchSttEvent("error", "", mapSttErrorCode(error), "Speech recognition error " + error);
                    }

                    @Override
                    public void onResults(Bundle results) {
                        sttListening.set(false);
                        abandonSttExclusiveAudioFocus();
                        String best = "";
                        if (results != null) {
                            ArrayList<String> matches = results.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
                            if (matches != null && !matches.isEmpty() && matches.get(0) != null) {
                                best = matches.get(0).trim();
                            }
                        }
                        if (best.isEmpty() && lastPartialRef[0] != null) {
                            best = lastPartialRef[0].trim();
                        }
                        if (best.isEmpty()) {
                            dispatchSttEvent("error", "", "ERROR_NO_MATCH", "No speech recognized");
                        } else {
                            dispatchSttEvent("result", best, null, null);
                        }
                    }

                    @Override
                    public void onPartialResults(Bundle partialResults) {
                        if (partialResults == null) return;
                        ArrayList<String> matches = partialResults.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
                        if (matches != null && !matches.isEmpty() && matches.get(0) != null) {
                            String partial = matches.get(0).trim();
                            if (!partial.isEmpty()) {
                                lastPartialRef[0] = partial;
                                dispatchSttEvent("partial", partial, null, null);
                            }
                        }
                    }

                    @Override
                    public void onEvent(int eventType, Bundle params) {}
                });

                Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
                intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
                intent.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true);
                intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, bcp47Locale);
                intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_PREFERENCE, bcp47Locale);
                intent.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 3);
                intent.putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_MINIMUM_LENGTH_MILLIS, 3000L);
                intent.putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS, 2000L);
                intent.putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_POSSIBLY_COMPLETE_SILENCE_LENGTH_MILLIS, 1800L);
                intent.putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, false);
                intent.putExtra(RecognizerIntent.EXTRA_CALLING_PACKAGE, getPackageName());

                sttListening.set(true);
                speechRecognizer.startListening(intent);
            } catch (Throwable t) {
                sttListening.set(false);
                abandonSttExclusiveAudioFocus();
                dispatchSttEvent("error", "", "ERROR_AUDIO", t.getMessage() != null ? t.getMessage() : "STT start failed");
            }
        });
    }

    private void stopAndDestroySttOnMainThread() {
        sttListening.set(false);
        abandonSttExclusiveAudioFocus();
        mainHandler.post(() -> {
            if (speechRecognizer != null) {
                try {
                    speechRecognizer.cancel();
                } catch (Throwable ignored) {
                    // Safe cancel
                }
                try {
                    speechRecognizer.destroy();
                } catch (Throwable ignored) {
                    // Safe destroy
                }
                speechRecognizer = null;
            }
        });
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == REQ_CODE_RECORD_AUDIO) {
            boolean granted = grantResults != null
                && grantResults.length > 0
                && grantResults[0] == PackageManager.PERMISSION_GRANTED;
            String pendingLocale = pendingSttLocaleAfterPermission;
            pendingSttLocaleAfterPermission = null;
            if (granted && pendingLocale != null) {
                startSttOnMainThread(pendingLocale);
            } else {
                sttListening.set(false);
                dispatchSttEvent("permission_denied", "", "ERROR_INSUFFICIENT_PERMISSIONS", "Microphone permission denied");
            }
        }
    }

    private final class AndroidNativeSttBridge {
        @JavascriptInterface
        public boolean isAvailable() {
            return !destroyed && sttAvailableCached.get();
        }

        @JavascriptInterface
        public boolean hasPermission() {
            if (destroyed) return false;
            return ContextCompat.checkSelfPermission(
                getApplicationContext(),
                Manifest.permission.RECORD_AUDIO
            ) == PackageManager.PERMISSION_GRANTED;
        }

        @JavascriptInterface
        public boolean isListening() {
            return !destroyed && sttListening.get();
        }

        @JavascriptInterface
        public boolean startListening(final String bcp47Locale) {
            if (destroyed) return false;
            final String normalizedLocale = normalizeBcp47SttLocale(bcp47Locale);
            if (ContextCompat.checkSelfPermission(
                getApplicationContext(),
                Manifest.permission.RECORD_AUDIO
            ) != PackageManager.PERMISSION_GRANTED) {
                pendingSttLocaleAfterPermission = normalizedLocale;
                mainHandler.post(() -> {
                    if (destroyed) return;
                    try {
                        ActivityCompat.requestPermissions(
                            MainActivity.this,
                            new String[] { Manifest.permission.RECORD_AUDIO },
                            REQ_CODE_RECORD_AUDIO
                        );
                    } catch (Throwable ignored) {
                        dispatchSttEvent("permission_denied", "", "ERROR_INSUFFICIENT_PERMISSIONS", "Unable to request mic permission");
                    }
                });
                return true;
            }
            startSttOnMainThread(normalizedLocale);
            return true;
        }

        @JavascriptInterface
        public void stopListening() {
            mainHandler.post(() -> {
                if (speechRecognizer != null) {
                    try {
                        speechRecognizer.stopListening();
                    } catch (Throwable ignored) {
                        // Safe stop
                    }
                }
            });
        }

        @JavascriptInterface
        public void cancelListening() {
            stopAndDestroySttOnMainThread();
            dispatchSttEvent("end", "", null, "Cancelled");
        }
    }

    private final class AndroidNativeTtsBridge {
        @JavascriptInterface
        public boolean isAvailable() {
            return !destroyed && cachedTtsAvailable.get();
        }

        @JavascriptInterface
        public boolean isReady() {
            return isAvailable();
        }

        @JavascriptInterface
        public String getDiagnosticsJson() {
            return cachedDiagnosticsJson.get();
        }

        @JavascriptInterface
        public boolean hasBengaliVoice() {
            return !destroyed && cachedHasBengaliVoice.get();
        }

        @JavascriptInterface
        public String getVoices() {
            return cachedVoicesJson.get();
        }

        @JavascriptInterface
        public String getSelectedVoice() {
            String active = activeVoiceName;
            if (active != null && !active.isEmpty()) {
                return active;
            }
            String sel = selectedVoiceId;
            return sel != null ? sel : "";
        }

        @JavascriptInterface
        public boolean selectVoice(String voiceId) {
            if (voiceId == null || voiceId.trim().isEmpty()) {
                selectedVoiceId = null;
                refreshTtsSnapshotsAsync();
                return true;
            }
            final String trimmed = voiceId.trim();
            selectedVoiceId = trimmed;
            ExecutorService exec = getOrCreateTtsExecutor();
            if (exec != null && !exec.isShutdown()) {
                exec.execute(() -> selectVoiceOnWorker(trimmed));
            }
            return true;
        }

        @JavascriptInterface
        public String getVoiceStatus() {
            return cachedVoiceStatusJson.get();
        }

        @JavascriptInterface
        public boolean setPreferredGender(String gender) {
            if (gender == null) return false;
            String norm = gender.trim().toLowerCase(Locale.ROOT);
            if ("female".equals(norm) || "male".equals(norm)) {
                preferredGender = norm;
                refreshTtsSnapshotsAsync();
                return true;
            }
            return false;
        }

        @JavascriptInterface
        public String getEngineInfo() {
            return cachedEngineInfoJson.get();
        }

        @JavascriptInterface
        public boolean speak(String text, float rate, float pitch, boolean flush) {
            return speakInternal(text, preferredGender, "bn-IN", rate, pitch, 1.0f, flush);
        }

        @JavascriptInterface
        public boolean speak(String text, String langTagOrGender, float rate, float pitch) {
            return speak(text, langTagOrGender, rate, pitch, 1.0f);
        }

        @JavascriptInterface
        public boolean speak(String text, String genderOrLang, float rate, float pitch, float volume) {
            String resolvedGender = normalizeGenderTag(genderOrLang);
            String resolvedLang = normalizeAllowlistedLangTag(genderOrLang);
            return speak(text, resolvedGender, resolvedLang != null ? resolvedLang : genderOrLang, rate, pitch, volume);
        }

        @JavascriptInterface
        public boolean speak(
            String text,
            String gender,
            String language,
            float rate,
            float pitch,
            float volume
        ) {
            return speakInternal(text, gender, language, rate, pitch, volume, true);
        }

        @JavascriptInterface
        public boolean speakQueued(
            String text,
            String gender,
            String language,
            float rate,
            float pitch,
            float volume
        ) {
            return speakInternal(text, gender, language, rate, pitch, volume, false);
        }

        @JavascriptInterface
        public boolean speakWithQueue(
            String text,
            String gender,
            String language,
            float rate,
            float pitch,
            float volume,
            boolean flush
        ) {
            return speakInternal(text, gender, language, rate, pitch, volume, flush);
        }

        private boolean speakInternal(
            String text,
            String gender,
            String language,
            float rate,
            float pitch,
            float volume,
            boolean flush
        ) {
            if (destroyed || text == null) {
                return false;
            }
            String cleaned = text.trim();
            if (cleaned.isEmpty()) {
                return false;
            }

            if (gender != null) {
                String lower = gender.trim().toLowerCase(Locale.ROOT);
                if ("male".equals(lower) || "female".equals(lower)) {
                    preferredGender = lower;
                }
            }

            final String allowlistedTag = normalizeAllowlistedLangTag(language != null ? language : gender);
            if (allowlistedTag == null) {
                emitLanguageUnavailableEvent(language != null ? language : gender);
                return false;
            }

            final String resolvedGender = normalizeGenderTag(gender != null ? gender : language);
            if (cleaned.length() > MAX_SPEECH_CHARS) {
                cleaned = cleaned.substring(0, MAX_SPEECH_CHARS).trim();
                if (cleaned.isEmpty()) {
                    return false;
                }
            }

            final String finalText = cleaned;
            ExecutorService exec = getOrCreateTtsExecutor();
            if (exec == null || exec.isShutdown()) {
                return false;
            }
            exec.execute(() -> executeSpeakOnWorker(finalText, resolvedGender, allowlistedTag, rate, pitch, volume, flush));
            return true;
        }

        @JavascriptInterface
        public void stop() {
            final String stoppedId = activeUtteranceId;
            activeUtteranceId = null;
            ExecutorService exec = getOrCreateTtsExecutor();
            if (exec != null && !exec.isShutdown()) {
                exec.execute(() -> stopTtsOnWorker(stoppedId));
            }
        }

        @JavascriptInterface
        public void reinit() {
            ExecutorService exec = getOrCreateTtsExecutor();
            if (exec != null && !exec.isShutdown()) {
                exec.execute(() -> {
                    if (!destroyed) {
                        initNativeTts();
                        rebuildTtsSnapshotsLockedSafe();
                    }
                });
            }
        }
    }

    private void selectVoiceOnWorker(final String trimmed) {
        synchronized (ttsLock) {
            if (destroyed || textToSpeech == null || !ttsReady || Build.VERSION.SDK_INT < Build.VERSION_CODES.LOLLIPOP) {
                return;
            }
            try {
                Set<Voice> voices = textToSpeech.getVoices();
                boolean online = isNetworkOnline();
                if (voices != null) {
                    for (Voice v : voices) {
                        if (v == null || !trimmed.equals(v.getName())) continue;
                        Set<String> f = v.getFeatures();
                        if (f != null && f.contains(TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED)) {
                            return;
                        }
                        if (v.isNetworkConnectionRequired() && !online) {
                            return;
                        }
                        int res = textToSpeech.setVoice(v);
                        if (res == TextToSpeech.SUCCESS) {
                            activeVoiceName = trimmed;
                        }
                        break;
                    }
                }
            } catch (Throwable ignored) {
                // Safe async voice switch
            }
        }
        rebuildTtsSnapshotsLockedSafe();
    }

    private void stopTtsOnWorker(final String stoppedId) {
        synchronized (ttsLock) {
            pendingSpeakText = null;
            if (!destroyed && textToSpeech != null) {
                try {
                    textToSpeech.stop();
                } catch (Throwable ignored) {
                    // Safe no-op
                }
            }
        }
        abandonAudioDuckFocus();
        if (stoppedId != null) {
            emitUtteranceEvent("native-tts-stopped", stoppedId, "stopped", null, true);
        }
    }

    // =========================================================================
    // PURE-JAVA STREAMING OTA FALLBACK ENGINE (AndroidNativeOTA)
    // Provides atomic HTTPS 302-following ZIP download, streaming SHA-256 check,
    // ZipFile extraction with Zip-Slip protection, boot-health watchdog, and
    // automatic rollback to built-in APK assets if Capgo v7 fails on Android.
    // =========================================================================

    private SharedPreferences getOtaPrefs() {
        return getApplicationContext().getSharedPreferences(OTA_PREFS_NAME, Context.MODE_PRIVATE);
    }

    private File getNativeOtaRootDir() {
        return new File(getApplicationContext().getFilesDir(), "toi_native_ota");
    }

    private File getNativeOtaBundlesDir() {
        return new File(getNativeOtaRootDir(), "bundles");
    }

    private File getNativeOtaDownloadsDir() {
        return new File(getNativeOtaRootDir(), "downloads");
    }

    private long getCurrentApkLastUpdateTime() {
        try {
            PackageInfo pi = getApplicationContext()
                .getPackageManager()
                .getPackageInfo(getApplicationContext().getPackageName(), 0);
            return pi != null ? pi.lastUpdateTime : 0L;
        } catch (Throwable ignored) {
            return 0L;
        }
    }

    private boolean isValidExtractedBundleDir(File dir) {
        if (dir == null || !dir.isDirectory()) return false;
        File indexHtml = new File(dir, "index.html");
        return indexHtml.isFile() && indexHtml.length() > 64L;
    }

    private void deleteFileRecursive(File target) {
        if (target == null || !target.exists()) return;
        if (target.isDirectory()) {
            File[] children = target.listFiles();
            if (children != null) {
                for (File child : children) {
                    deleteFileRecursive(child);
                }
            }
        }
        try {
            //noinspection ResultOfMethodCallIgnored
            target.delete();
        } catch (Throwable ignored) {
            // Best-effort cleanup
        }
    }

    private void cleanupStaleNativeOtaDirsLocked(String keepPathA, String keepPathB) {
        File bundlesDir = getNativeOtaBundlesDir();
        if (!bundlesDir.isDirectory()) return;
        File[] entries = bundlesDir.listFiles();
        if (entries == null) return;
        for (File entry : entries) {
            if (entry == null) continue;
            String abs = entry.getAbsolutePath();
            if (keepPathA != null && abs.equals(keepPathA)) continue;
            if (keepPathB != null && abs.equals(keepPathB)) continue;
            deleteFileRecursive(entry);
        }
    }

    private void cancelNativeOtaWatchdog() {
        if (otaBootWatchdogRunnable != null) {
            otaWatchdogHandler.removeCallbacks(otaBootWatchdogRunnable);
            otaBootWatchdogRunnable = null;
        }
    }

    private void scheduleNativeOtaBootWatchdog(final String expectedBundlePath) {
        cancelNativeOtaWatchdog();
        otaBootWatchdogRunnable = () -> {
            if (destroyed) return;
            boolean needsRollback = false;
            synchronized (otaLock) {
                SharedPreferences prefs = getOtaPrefs();
                String activePath = prefs.getString(OTA_PREF_ACTIVE_PATH, "");
                boolean verified = prefs.getBoolean(OTA_PREF_BOOT_VERIFIED, false);
                if (!verified && expectedBundlePath != null && expectedBundlePath.equals(activePath)) {
                    needsRollback = true;
                }
            }
            if (needsRollback) {
                rollbackNativeOtaBundle("Boot health timeout (" + OTA_APP_READY_TIMEOUT_MS + "ms without notifyAppReady)");
            }
        };
        otaWatchdogHandler.postDelayed(otaBootWatchdogRunnable, OTA_APP_READY_TIMEOUT_MS);
    }

    private void applyNativeOtaBundleOnBootIfNeeded() {
        final String pathToLoad;
        final boolean needWatchdog;
        synchronized (otaLock) {
            SharedPreferences prefs = getOtaPrefs();
            long currentApkTs = getCurrentApkLastUpdateTime();
            long savedApkTs = prefs.getLong(OTA_PREF_APK_UPDATE_TIME, -1L);
            if (currentApkTs > 0L && savedApkTs > 0L && savedApkTs != currentApkTs) {
                // Fresh APK installed -> reset Native OTA bundles (resetWhenUpdate parity)
                prefs.edit().clear().putLong(OTA_PREF_APK_UPDATE_TIME, currentApkTs).commit();
                deleteFileRecursive(getNativeOtaRootDir());
                return;
            }
            if (currentApkTs > 0L && savedApkTs <= 0L) {
                prefs.edit().putLong(OTA_PREF_APK_UPDATE_TIME, currentApkTs).commit();
            }

            // Promote staged pending bundle if present
            String pendingPath = prefs.getString(OTA_PREF_PENDING_PATH, "");
            if (pendingPath != null && !pendingPath.isEmpty()) {
                File pendingDir = new File(pendingPath);
                if (isValidExtractedBundleDir(pendingDir)) {
                    String prevActivePath = prefs.getString(OTA_PREF_ACTIVE_PATH, "");
                    String prevActiveVer = prefs.getString(OTA_PREF_ACTIVE_VERSION, "");
                    prefs.edit()
                        .putString(OTA_PREF_PREVIOUS_PATH, prevActivePath != null ? prevActivePath : "")
                        .putString(OTA_PREF_PREVIOUS_VERSION, prevActiveVer != null ? prevActiveVer : "")
                        .putString(OTA_PREF_ACTIVE_ID, prefs.getString(OTA_PREF_PENDING_ID, ""))
                        .putString(OTA_PREF_ACTIVE_VERSION, prefs.getString(OTA_PREF_PENDING_VERSION, ""))
                        .putString(OTA_PREF_ACTIVE_PATH, pendingPath)
                        .putBoolean(OTA_PREF_BOOT_VERIFIED, false)
                        .putInt(OTA_PREF_BOOT_ATTEMPTS, 0)
                        .remove(OTA_PREF_PENDING_ID)
                        .remove(OTA_PREF_PENDING_VERSION)
                        .remove(OTA_PREF_PENDING_PATH)
                        .remove(OTA_PREF_PENDING_SHA256)
                        .commit();
                } else {
                    prefs.edit()
                        .remove(OTA_PREF_PENDING_ID)
                        .remove(OTA_PREF_PENDING_VERSION)
                        .remove(OTA_PREF_PENDING_PATH)
                        .remove(OTA_PREF_PENDING_SHA256)
                        .commit();
                }
            }

            String activePath = prefs.getString(OTA_PREF_ACTIVE_PATH, "");
            if (activePath == null || activePath.isEmpty()) {
                return;
            }

            File activeDir = new File(activePath);
            boolean verified = prefs.getBoolean(OTA_PREF_BOOT_VERIFIED, false);
            int attempts = prefs.getInt(OTA_PREF_BOOT_ATTEMPTS, 0);

            if (!isValidExtractedBundleDir(activeDir)) {
                rollbackNativeOtaBundleLocked("Active OTA bundle missing index.html");
                return;
            }

            if (!verified && attempts >= 2) {
                rollbackNativeOtaBundleLocked("Exceeded max unverified boot attempts");
                return;
            }

            if (!verified) {
                prefs.edit().putInt(OTA_PREF_BOOT_ATTEMPTS, attempts + 1).commit();
            }
            pathToLoad = activeDir.getAbsolutePath();
            needWatchdog = !verified;
        }

        if (pathToLoad != null && !pathToLoad.isEmpty()) {
            if (needWatchdog) {
                scheduleNativeOtaBootWatchdog(pathToLoad);
                applyBridgePathAndReload(pathToLoad, false);
            } else {
                applyBridgePathDirect(pathToLoad, false);
            }
        }
    }

    /**
     * Safely resolves the active WebView on the UI thread, clears HTTP/disk cache ONLY
     * (never touching WebStorage/localStorage/IndexedDB player saves), updates Capacitor's
     * localServer path, and forces a clean reload so updated OTA bundles never stall on stale cache.
     */
    private void applyBridgePathAndReload(final String targetPath, final boolean isAssetPath) {
        runOnUiThread(() -> {
            if (destroyed || isFinishing()) return;
            try {
                final Bridge bridge = getBridge();
                if (bridge == null) return;
                WebView activeWebView = bridge.getWebView();
                if (activeWebView == null) {
                    activeWebView = webViewRef.get();
                }
                if (activeWebView == null) {
                    activeWebView = resolveWebView();
                }
                if (activeWebView != null) {
                    try {
                        activeWebView.clearCache(true);
                    } catch (Throwable ignored) {
                        // Best-effort HTTP/disk cache flush
                    }
                }
                if (isAssetPath) {
                    if ("public".equals(targetPath)) {
                        bridge.setServerAssetPath("public");
                    } else if (targetPath != null && !targetPath.isEmpty()) {
                        bridge.setServerAssetPath(targetPath);
                    }
                } else if (targetPath != null && !targetPath.isEmpty()) {
                    bridge.setServerBasePath(targetPath);
                }
                bridge.reload();
            } catch (Throwable t) {
                Log.w(TAG, "applyBridgePathAndReload failed: " + t.getMessage());
                if (!isAssetPath) {
                    rollbackNativeOtaBundle("Failed to mount native OTA server base path");
                }
            }
        });
    }

    /**
     * Fast-path bridge path updater for already-verified native OTA bundles on cold boot.
     * Avoids clearing HTTP/disk cache and avoids redundant WebView reload cycles when the
     * base path is already pointing to the active bundle or during initial bridge initialization.
     */
    private void applyBridgePathDirect(final String targetPath, final boolean isAssetPath) {
        final Runnable applyTask = () -> {
            if (destroyed || isFinishing()) return;
            try {
                final Bridge bridge = getBridge();
                if (bridge == null) return;
                String currentBasePath = bridge.getServerBasePath();
                if (isAssetPath) {
                    if ("public".equals(targetPath)) {
                        bridge.setServerAssetPath("public");
                    } else if (targetPath != null && !targetPath.isEmpty()) {
                        bridge.setServerAssetPath(targetPath);
                    }
                } else if (targetPath != null && !targetPath.isEmpty()) {
                    if (currentBasePath == null || !currentBasePath.equals(targetPath)) {
                        bridge.setServerBasePath(targetPath);
                    }
                }
            } catch (Throwable t) {
                Log.w(TAG, "applyBridgePathDirect failed: " + t.getMessage());
                if (!isAssetPath) {
                    rollbackNativeOtaBundle("Failed to mount verified native OTA server base path");
                }
            }
        };
        if (android.os.Looper.myLooper() == android.os.Looper.getMainLooper() && getBridge() != null) {
            applyTask.run();
        } else {
            runOnUiThread(applyTask);
        }
    }

    private String rollbackNativeOtaBundleLocked(String reason) {
        SharedPreferences prefs = getOtaPrefs();
        String failedPath = prefs.getString(OTA_PREF_ACTIVE_PATH, "");
        String previousPath = prefs.getString(OTA_PREF_PREVIOUS_PATH, "");
        String previousVer = prefs.getString(OTA_PREF_PREVIOUS_VERSION, "");

        String fallbackPath = "";
        if (previousPath != null && !previousPath.isEmpty() && !previousPath.equals(failedPath)) {
            File prevDir = new File(previousPath);
            if (isValidExtractedBundleDir(prevDir)) {
                fallbackPath = prevDir.getAbsolutePath();
            }
        }

        SharedPreferences.Editor ed = prefs.edit();
        ed.putString(OTA_PREF_LAST_ROLLBACK, reason != null ? reason : "Rollback triggered");
        ed.remove(OTA_PREF_PENDING_ID);
        ed.remove(OTA_PREF_PENDING_VERSION);
        ed.remove(OTA_PREF_PENDING_PATH);
        ed.remove(OTA_PREF_PENDING_SHA256);
        if (!fallbackPath.isEmpty()) {
            ed.putString(OTA_PREF_ACTIVE_PATH, fallbackPath);
            ed.putString(OTA_PREF_ACTIVE_VERSION, previousVer != null ? previousVer : "");
            ed.putBoolean(OTA_PREF_BOOT_VERIFIED, true);
            ed.putInt(OTA_PREF_BOOT_ATTEMPTS, 0);
            ed.remove(OTA_PREF_PREVIOUS_PATH);
            ed.remove(OTA_PREF_PREVIOUS_VERSION);
        } else {
            ed.remove(OTA_PREF_ACTIVE_ID);
            ed.remove(OTA_PREF_ACTIVE_VERSION);
            ed.remove(OTA_PREF_ACTIVE_PATH);
            ed.remove(OTA_PREF_PREVIOUS_PATH);
            ed.remove(OTA_PREF_PREVIOUS_VERSION);
            ed.putBoolean(OTA_PREF_BOOT_VERIFIED, true);
            ed.putInt(OTA_PREF_BOOT_ATTEMPTS, 0);
        }
        ed.commit();

        if (failedPath != null && !failedPath.isEmpty() && !failedPath.equals(fallbackPath)) {
            deleteFileRecursive(new File(failedPath));
        }
        return fallbackPath;
    }

    private void rollbackNativeOtaBundle(final String reason) {
        cancelNativeOtaWatchdog();
        final String fallbackPath;
        synchronized (otaLock) {
            fallbackPath = rollbackNativeOtaBundleLocked(reason);
        }
        if (fallbackPath != null && !fallbackPath.isEmpty()) {
            applyBridgePathAndReload(fallbackPath, false);
        } else {
            applyBridgePathAndReload("public", true);
        }
    }

    private boolean isAllowedOtaUrl(String rawUrl) {
        if (rawUrl == null) return false;
        String trimmed = rawUrl.trim();
        if (trimmed.isEmpty()) return false;
        try {
            URI uri = URI.create(trimmed);
            String scheme = uri.getScheme();
            String host = uri.getHost();
            String userInfo = uri.getUserInfo();
            int port = uri.getPort();
            if (scheme == null || host == null) return false;
            if (!"https".equalsIgnoreCase(scheme)) return false;
            if (userInfo != null && !userInfo.isEmpty()) return false;
            if (port != -1 && port != 443) return false;
            String lowerHost = host.toLowerCase(Locale.ROOT);
            return lowerHost.equals("github.com")
                || lowerHost.equals("api.github.com")
                || lowerHost.equals("codeload.github.com")
                || lowerHost.endsWith(".githubusercontent.com");
        } catch (Throwable ignored) {
            return false;
        }
    }

    private String sanitizeBundleIdSegment(String raw) {
        if (raw == null || raw.trim().isEmpty()) return "bundle";
        String cleaned = raw.trim().replaceAll("[^A-Za-z0-9._-]", "_");
        if (cleaned.length() > 48) {
            cleaned = cleaned.substring(0, 48);
        }
        return cleaned.isEmpty() ? "bundle" : cleaned;
    }

    private String bytesToHexLower(byte[] bytes) {
        StringBuilder sb = new StringBuilder(bytes.length * 2);
        for (byte b : bytes) {
            sb.append(Character.forDigit((b >> 4) & 0xF, 16));
            sb.append(Character.forDigit(b & 0xF, 16));
        }
        return sb.toString();
    }

    private void dispatchNativeOtaEvent(final JSONObject payload) {
        if (destroyed || payload == null) return;
        final String serializedJson = payload.toString();
        runOnUiThread(() -> {
            if (destroyed) return;
            WebView webView = resolveWebView();
            if (webView == null) return;
            String js =
                "(function(d){try{window.dispatchEvent(new CustomEvent(" +
                JSONObject.quote(JS_OTA_EVENT_NAME) +
                ",{detail:d}));}catch(e){}})(" +
                serializedJson +
                ");";
            try {
                webView.evaluateJavascript(js, null);
            } catch (Throwable ignored) {
                // Ignore WebView teardown races
            }
        });
    }

    private void emitNativeOtaProgress(
        String type,
        String phase,
        int percent,
        long bytesDownloaded,
        long totalBytes,
        String message
    ) {
        JSONObject payload = new JSONObject();
        try {
            payload.put("type", type);
            payload.put("engine", "AndroidNativeOTA");
            payload.put("phase", phase);
            payload.put("percent", Math.max(0, Math.min(100, percent)));
            payload.put("bytesDownloaded", Math.max(0L, bytesDownloaded));
            payload.put("totalBytes", Math.max(0L, totalBytes));
            if (message != null && !message.isEmpty()) {
                payload.put("message", message);
            }
        } catch (JSONException ignored) {
            return;
        }
        dispatchNativeOtaEvent(payload);
    }

    private HttpURLConnection openFollowingAllowlistedRedirects(String startUrl) throws IOException {
        String current = startUrl;
        StringBuilder hostChain = new StringBuilder();
        for (int hop = 0; hop <= OTA_MAX_REDIRECTS; hop++) {
            String safeHost = "invalid";
            try {
                URI parsed = URI.create(current.trim());
                if (parsed.getHost() != null && !parsed.getHost().isEmpty()) {
                    safeHost = parsed.getHost().toLowerCase(Locale.ROOT);
                }
            } catch (Throwable ignored) {
                safeHost = "invalid";
            }
            if (hostChain.length() > 0) {
                hostChain.append(" -> ");
            }
            hostChain.append(safeHost);

            if (!isAllowedOtaUrl(current)) {
                Log.w(TAG, "OTA redirect blocked; hostChain=" + hostChain);
                throw new IOException("Blocked disallowed OTA host/scheme (" + hostChain + ")");
            }
            URL urlObj = new URL(current);
            HttpURLConnection conn = (HttpURLConnection) urlObj.openConnection();
            conn.setInstanceFollowRedirects(false);
            conn.setConnectTimeout(OTA_CONNECT_TIMEOUT_MS);
            conn.setReadTimeout(OTA_READ_TIMEOUT_MS);
            conn.setUseCaches(false);
            conn.setRequestMethod("GET");
            conn.setRequestProperty("Accept", "application/octet-stream, */*");
            conn.setRequestProperty("Accept-Encoding", "identity");
            conn.setRequestProperty("User-Agent", "ThroneOfImmortals-AndroidOTA/1.0");
            conn.connect();

            int code = conn.getResponseCode();
            if (code == HttpURLConnection.HTTP_MOVED_PERM
                || code == HttpURLConnection.HTTP_MOVED_TEMP
                || code == HttpURLConnection.HTTP_SEE_OTHER
                || code == 307
                || code == 308) {
                String location = conn.getHeaderField("Location");
                conn.disconnect();
                if (location == null || location.trim().isEmpty()) {
                    throw new IOException("HTTP " + code + " redirect missing Location header (" + hostChain + ")");
                }
                URL nextUrl = new URL(urlObj, location.trim());
                current = nextUrl.toString();
                continue;
            }

            if (code >= 200 && code < 300) {
                return conn;
            }
            conn.disconnect();
            throw new IOException("HTTP " + code + " (" + hostChain + ")");
        }
        Log.w(TAG, "OTA exceeded max redirects (" + OTA_MAX_REDIRECTS + "); hostChain=" + hostChain);
        throw new IOException("Exceeded max redirects (" + OTA_MAX_REDIRECTS + "): " + hostChain);
    }

    private boolean isValidBuildProofFile(File bundleDir) {
        if (bundleDir == null || !bundleDir.isDirectory()) return false;
        File proofFile = new File(bundleDir, "ota-build-proof.json");
        if (!proofFile.isFile() || proofFile.length() < 32L || proofFile.length() > 131072L) {
            return false;
        }
        try (InputStream in = new BufferedInputStream(new java.io.FileInputStream(proofFile), 4096)) {
            byte[] data = new byte[(int) proofFile.length()];
            int offset = 0;
            int n;
            while (offset < data.length && (n = in.read(data, offset, data.length - offset)) != -1) {
                offset += n;
            }
            JSONObject obj = new JSONObject(new String(data, 0, offset, java.nio.charset.StandardCharsets.UTF_8));
            return obj.has("version") && obj.has("buildNumber");
        } catch (Throwable ignored) {
            return false;
        }
    }

    private void verifyZipMagicHeader(File zipFile) throws IOException {
        try (InputStream in = new BufferedInputStream(new java.io.FileInputStream(zipFile), 16)) {
            byte[] head = new byte[4];
            int read = in.read(head);
            if (read < 4 || head[0] != 0x50 || head[1] != 0x4B || head[2] != 0x03 || head[3] != 0x04) {
                throw new IOException("Captive-portal/HTML or non-ZIP payload detected (missing PK magic header)");
            }
        }
    }

    private String downloadAndVerifyZip(String candidateUrl, File destPartFile, String expectedSha256)
        throws IOException {
        final int maxAttempts = 3;
        IOException lastErr = null;
        for (int attempt = 1; attempt <= maxAttempts; attempt++) {
            HttpURLConnection conn = null;
            try {
                conn = openFollowingAllowlistedRedirects(candidateUrl);
                String contentType = conn.getContentType();
                if (contentType != null && contentType.toLowerCase(Locale.ROOT).contains("text/html")) {
                    throw new IOException("Captive-portal HTML response intercepted (text/html)");
                }
                long contentLength = conn.getContentLengthLong();
                if (contentLength > OTA_MAX_ARCHIVE_BYTES) {
                    throw new IOException("Archive exceeds max size cap: " + contentLength);
                }

                File parent = destPartFile.getParentFile();
                if (parent != null && !parent.exists()) {
                    //noinspection ResultOfMethodCallIgnored
                    parent.mkdirs();
                }

                long downloaded = 0L;
                long lastEmitAt = 0L;
                int lastEmitPct = -1;
                byte[] buf = new byte[65536];

                try (InputStream in = new BufferedInputStream(conn.getInputStream(), 65536);
                     BufferedOutputStream out = new BufferedOutputStream(new FileOutputStream(destPartFile), 65536)) {
                    int read;
                    while ((read = in.read(buf)) != -1) {
                        if (destroyed) {
                            throw new IOException("Activity destroyed during OTA download");
                        }
                        if (downloaded == 0L && read >= 4) {
                            if (buf[0] != 0x50 || buf[1] != 0x4B || buf[2] != 0x03 || buf[3] != 0x04) {
                                throw new IOException("Captive-portal HTML or corrupt stream (missing PK magic)");
                            }
                        }
                        downloaded += read;
                        if (downloaded > OTA_MAX_ARCHIVE_BYTES) {
                            throw new IOException("Downloaded stream exceeded max size cap");
                        }
                        out.write(buf, 0, read);

                        long now = System.currentTimeMillis();
                        int pct = contentLength > 0L
                            ? (int) Math.min(84L, (downloaded * 84L) / contentLength)
                            : (int) Math.min(80L, (downloaded / 65536L) + 5L);
                        if (pct != lastEmitPct && (now - lastEmitAt >= 150L || Math.abs(pct - lastEmitPct) >= 2)) {
                            lastEmitAt = now;
                            lastEmitPct = pct;
                            emitNativeOtaProgress("progress", "downloading", pct, downloaded, contentLength, "");
                        }
                    }
                    out.flush();
                }

                if (downloaded < 512L) {
                    throw new IOException("Downloaded OTA ZIP too small (" + downloaded + " bytes)");
                }
                verifyZipMagicHeader(destPartFile);

                MessageDigest sha256;
                try {
                    sha256 = MessageDigest.getInstance("SHA-256");
                } catch (Throwable t) {
                    throw new IOException("SHA-256 unavailable: " + t.getMessage());
                }
                try (InputStream hin = new BufferedInputStream(new java.io.FileInputStream(destPartFile), 65536)) {
                    int n;
                    while ((n = hin.read(buf)) != -1) {
                        sha256.update(buf, 0, n);
                    }
                }
                String actualSha = bytesToHexLower(sha256.digest());
                if (expectedSha256 != null && expectedSha256.trim().length() == 64) {
                    String expectedNorm = expectedSha256.trim().toLowerCase(Locale.ROOT);
                    if (!expectedNorm.equals(actualSha)) {
                        throw new IOException("SHA-256 mismatch (expected " + expectedNorm.substring(0, 12) + ", got " + actualSha.substring(0, 12) + ")");
                    }
                }
                return actualSha;
            } catch (IOException ioErr) {
                lastErr = ioErr;
                String msg = ioErr.getMessage() != null ? ioErr.getMessage().toLowerCase(Locale.ROOT) : "";
                boolean isHardCrypto = msg.contains("sha-256 mismatch") || msg.contains("max size cap");
                if (isHardCrypto || attempt >= maxAttempts || destroyed) {
                    throw ioErr;
                }
                try {
                    Thread.sleep(600L * attempt);
                } catch (InterruptedException ie) {
                    Thread.currentThread().interrupt();
                    throw ioErr;
                }
            } finally {
                if (conn != null) {
                    conn.disconnect();
                }
            }
        }
        throw lastErr != null ? lastErr : new IOException("OTA download failed");
    }

    private void extractZipSafely(File zipFileOnDisk, File stagingDir) throws IOException {
        deleteFileRecursive(stagingDir);
        if (!stagingDir.mkdirs()) {
            throw new IOException("Failed to create OTA staging directory");
        }
        String canonicalBase = stagingDir.getCanonicalPath() + File.separator;

        int entryCount = 0;
        long totalUncompressed = 0L;
        byte[] buf = new byte[32768];

        try (ZipFile zip = new ZipFile(zipFileOnDisk)) {
            int totalEntries = Math.max(1, zip.size());
            Enumeration<? extends ZipEntry> entries = zip.entries();
            long lastEmitAt = 0L;

            while (entries.hasMoreElements()) {
                ZipEntry entry = entries.nextElement();
                entryCount++;
                if (entryCount > OTA_MAX_ZIP_ENTRIES) {
                    throw new IOException("ZIP exceeds max entry count (" + OTA_MAX_ZIP_ENTRIES + ")");
                }
                String entryName = entry.getName();
                if (entryName == null || entryName.isEmpty() || entryName.startsWith("/") || entryName.contains("..")) {
                    throw new IOException("Unsafe ZIP entry rejected: " + entryName);
                }

                File outFile = new File(stagingDir, entryName);
                String canonicalOut = outFile.getCanonicalPath();
                if (!canonicalOut.startsWith(canonicalBase)) {
                    throw new IOException("Zip-Slip path traversal rejected: " + entryName);
                }

                if (entry.isDirectory()) {
                    //noinspection ResultOfMethodCallIgnored
                    outFile.mkdirs();
                    continue;
                }

                File parent = outFile.getParentFile();
                if (parent != null && !parent.exists()) {
                    //noinspection ResultOfMethodCallIgnored
                    parent.mkdirs();
                }

                try (InputStream zin = zip.getInputStream(entry);
                     BufferedOutputStream fos = new BufferedOutputStream(new FileOutputStream(outFile), 32768)) {
                    int read;
                    while ((read = zin.read(buf)) != -1) {
                        totalUncompressed += read;
                        if (totalUncompressed > OTA_MAX_EXTRACTED_BYTES) {
                            throw new IOException("Extracted OTA exceeds safety size cap");
                        }
                        fos.write(buf, 0, read);
                    }
                    fos.flush();
                }

                long now = System.currentTimeMillis();
                if (now - lastEmitAt >= 150L) {
                    lastEmitAt = now;
                    int pct = 85 + Math.min(10, (entryCount * 10) / totalEntries);
                    emitNativeOtaProgress("progress", "extracting", pct, entryCount, totalEntries, "Extracting bundle...");
                }
            }
        }

        if (!isValidExtractedBundleDir(stagingDir)) {
            throw new IOException("Extracted OTA bundle missing root index.html");
        }
    }

    private void refreshOtaStatusSnapshotAsync() {
        if (destroyed) return;
        ExecutorService exec = getOrCreateOtaExecutor();
        if (exec == null || exec.isShutdown()) return;
        exec.execute(this::rebuildOtaStatusSnapshotLockedSafe);
    }

    private void rebuildOtaStatusSnapshotLockedSafe() {
        if (destroyed) return;
        JSONObject obj = new JSONObject();
        JSONObject stagedObj = new JSONObject();
        synchronized (otaLock) {
            SharedPreferences prefs = getOtaPrefs();
            String activePath = prefs.getString(OTA_PREF_ACTIVE_PATH, "");
            String pendingPath = prefs.getString(OTA_PREF_PENDING_PATH, "");
            boolean activeValid = activePath != null && !activePath.isEmpty() && isValidExtractedBundleDir(new File(activePath));
            File pendingDir = (pendingPath != null && !pendingPath.isEmpty()) ? new File(pendingPath) : null;
            boolean pendingIndexExists = pendingDir != null && isValidExtractedBundleDir(pendingDir);
            boolean pendingProofValid = pendingDir != null && isValidBuildProofFile(pendingDir);
            String activeId = activeValid ? prefs.getString(OTA_PREF_ACTIVE_ID, "") : "";
            String activeVer = activeValid ? prefs.getString(OTA_PREF_ACTIVE_VERSION, "") : "";
            String pendingId = prefs.getString(OTA_PREF_PENDING_ID, "");
            String pendingVer = prefs.getString(OTA_PREF_PENDING_VERSION, "");
            String pendingSha = prefs.getString(OTA_PREF_PENDING_SHA256, "");
            boolean bootVer = prefs.getBoolean(OTA_PREF_BOOT_VERIFIED, true);
            int bootAtt = prefs.getInt(OTA_PREF_BOOT_ATTEMPTS, 0);
            String lastRb = prefs.getString(OTA_PREF_LAST_ROLLBACK, "");
            boolean updatingNow = otaUpdateInFlight.get();
            try {
                obj.put("available", !destroyed);
                obj.put("engine", "AndroidNativeOTA");
                obj.put("active", activeValid);
                obj.put("activeBundleId", activeId);
                obj.put("activeVersion", activeVer);
                obj.put("pendingVersion", pendingVer);
                obj.put("bootVerified", bootVer);
                obj.put("bootAttempts", bootAtt);
                obj.put("lastRollbackReason", lastRb);
                obj.put("updating", updatingNow);

                stagedObj.put("hasStaged", pendingIndexExists);
                stagedObj.put("hasActive", activeValid);
                stagedObj.put("pendingId", pendingId);
                stagedObj.put("pendingVersion", pendingVer);
                stagedObj.put("pendingPath", pendingPath != null ? pendingPath : "");
                stagedObj.put("pendingSha256", pendingSha);
                stagedObj.put("pendingIndexExists", pendingIndexExists);
                stagedObj.put("pendingProofValid", pendingProofValid);
                stagedObj.put("activeId", activeId);
                stagedObj.put("activeVersion", activeVer);
                stagedObj.put("activePath", activePath != null ? activePath : "");
                stagedObj.put("bootVerified", bootVer);
                stagedObj.put("bootAttempts", bootAtt);
                stagedObj.put("lastRollbackReason", lastRb);
                stagedObj.put("updating", updatingNow);
            } catch (JSONException ignored) {
                // Safe fallback
            }
        }
        cachedOtaStatusJson.set(obj.toString());
        cachedStagedBundleJson.set(stagedObj.toString());
    }

    private void executeCleanBundleRestartOnWorker() {
        final String targetPath;
        synchronized (otaLock) {
            SharedPreferences prefs = getOtaPrefs();
            String pendingPath = prefs.getString(OTA_PREF_PENDING_PATH, "");
            if (pendingPath != null && !pendingPath.isEmpty() && isValidExtractedBundleDir(new File(pendingPath))) {
                targetPath = pendingPath;
            } else {
                String activePath = prefs.getString(OTA_PREF_ACTIVE_PATH, "");
                targetPath = (activePath != null && !activePath.isEmpty() && isValidExtractedBundleDir(new File(activePath)))
                    ? activePath
                    : "";
            }
        }
        if (!targetPath.isEmpty()) {
            applyBridgePathAndReload(targetPath, false);
        } else {
            mainHandler.post(() -> {
                if (destroyed) return;
                try {
                    WebView wv = resolveWebView();
                    if (wv != null) {
                        wv.clearCache(true);
                    }
                    if (getBridge() != null) {
                        getBridge().reload();
                    }
                } catch (Throwable ignored) {
                    // Safe reload fallback
                }
            });
        }
    }

    private void persistNativeOtaCommitAndCleanup(
        final String bundleId,
        final String safeVersion,
        final String verifiedSha256,
        final File finalBundleDir,
        final boolean applyOnNextRestart
    ) {
        long currentApkTs = getCurrentApkLastUpdateTime();
        synchronized (otaLock) {
            SharedPreferences prefs = getOtaPrefs();
            SharedPreferences.Editor ed = prefs.edit();
            if (currentApkTs > 0L) {
                ed.putLong(OTA_PREF_APK_UPDATE_TIME, currentApkTs);
            }
            if (applyOnNextRestart) {
                ed.putString(OTA_PREF_PENDING_ID, bundleId);
                ed.putString(OTA_PREF_PENDING_VERSION, safeVersion);
                ed.putString(OTA_PREF_PENDING_PATH, finalBundleDir.getAbsolutePath());
                ed.putString(OTA_PREF_PENDING_SHA256, verifiedSha256 != null ? verifiedSha256 : "");
                ed.commit();
                cleanupStaleNativeOtaDirsLocked(
                    prefs.getString(OTA_PREF_ACTIVE_PATH, ""),
                    finalBundleDir.getAbsolutePath()
                );
            } else {
                String prevActivePath = prefs.getString(OTA_PREF_ACTIVE_PATH, "");
                String prevActiveVer = prefs.getString(OTA_PREF_ACTIVE_VERSION, "");
                ed.putString(OTA_PREF_PREVIOUS_PATH, prevActivePath != null ? prevActivePath : "");
                ed.putString(OTA_PREF_PREVIOUS_VERSION, prevActiveVer != null ? prevActiveVer : "");
                ed.putString(OTA_PREF_ACTIVE_ID, bundleId);
                ed.putString(OTA_PREF_ACTIVE_VERSION, safeVersion);
                ed.putString(OTA_PREF_ACTIVE_PATH, finalBundleDir.getAbsolutePath());
                ed.putBoolean(OTA_PREF_BOOT_VERIFIED, false);
                ed.putInt(OTA_PREF_BOOT_ATTEMPTS, 1);
                ed.remove(OTA_PREF_PENDING_ID);
                ed.remove(OTA_PREF_PENDING_VERSION);
                ed.remove(OTA_PREF_PENDING_PATH);
                ed.remove(OTA_PREF_PENDING_SHA256);
                ed.commit();
                cleanupStaleNativeOtaDirsLocked(finalBundleDir.getAbsolutePath(), prevActivePath);
            }
        }
        rebuildOtaStatusSnapshotLockedSafe();
    }

    private void runNativeOtaUpdateWorker(
        final List<String> candidates,
        final String bundleId,
        final String safeVersion,
        final String expectedSha256,
        final boolean applyOnNextRestart
    ) {
        File partFile = new File(getNativeOtaDownloadsDir(), bundleId + ".zip.part");
        File zipFile = new File(getNativeOtaDownloadsDir(), bundleId + ".zip");
        File stagingDir = new File(getNativeOtaBundlesDir(), bundleId + "_staging");
        File finalBundleDir = new File(getNativeOtaBundlesDir(), bundleId);
        try {
            // A03 Pre-flight cleanup of stale downloads before checking free space
            synchronized (otaLock) {
                SharedPreferences prePrefs = getOtaPrefs();
                cleanupStaleNativeOtaDirsLocked(
                    prePrefs.getString(OTA_PREF_ACTIVE_PATH, ""),
                    prePrefs.getString(OTA_PREF_PENDING_PATH, "")
                );
            }
            emitNativeOtaProgress("progress", "preparing", 2, 0L, 0L, "Native streaming engine starting...");
            StringBuilder errors = new StringBuilder();
            boolean downloadedOk = false;
            String verifiedSha256 = "";

            for (int idx = 0; idx < candidates.size(); idx++) {
                String url = candidates.get(idx);
                deleteFileRecursive(partFile);
                try {
                    verifiedSha256 = downloadAndVerifyZip(url, partFile, expectedSha256);
                    if (zipFile.exists()) {
                        //noinspection ResultOfMethodCallIgnored
                        zipFile.delete();
                    }
                    if (!partFile.renameTo(zipFile)) {
                        throw new IOException("Failed to finalize downloaded ZIP");
                    }
                    downloadedOk = true;
                    break;
                } catch (Throwable attemptErr) {
                    String reason = attemptErr.getMessage() != null ? attemptErr.getMessage() : attemptErr.getClass().getSimpleName();
                    if (errors.length() > 0) errors.append(" | ");
                    errors.append("#").append(idx + 1).append(" [NativeOTA: ").append(reason).append("]");
                }
            }

            if (!downloadedOk) {
                throw new IOException(errors.length() > 0 ? errors.toString() : "All native OTA mirrors failed");
            }

            emitNativeOtaProgress("progress", "extracting", 85, 0L, 0L, "Verifying & extracting bundle...");
            extractZipSafely(zipFile, stagingDir);
            deleteFileRecursive(zipFile);

            if (finalBundleDir.exists()) {
                deleteFileRecursive(finalBundleDir);
            }
            if (!stagingDir.renameTo(finalBundleDir)) {
                throw new IOException("Failed to atomically promote staged OTA bundle");
            }

            persistNativeOtaCommitAndCleanup(bundleId, safeVersion, verifiedSha256, finalBundleDir, applyOnNextRestart);

            if (applyOnNextRestart) {
                emitNativeOtaProgress(
                    "staged",
                    "staged",
                    100,
                    0L,
                    0L,
                    "Update Ready — Will apply automatically on next restart."
                );
                return;
            }

            emitNativeOtaProgress("applying", "applying", 97, 0L, 0L, "Installing Bundle...");
            emitNativeOtaProgress("restarting", "restarting", 100, 0L, 0L, "Restarting Into v" + safeVersion + "...");
            try {
                Thread.sleep(350L);
            } catch (InterruptedException ignored) {
                // Proceed with reload
            }

            final String targetPath = finalBundleDir.getAbsolutePath();
            scheduleNativeOtaBootWatchdog(targetPath);
            applyBridgePathAndReload(targetPath, false);
        } catch (Throwable err) {
            deleteFileRecursive(partFile);
            deleteFileRecursive(zipFile);
            deleteFileRecursive(stagingDir);
            String msg = err.getMessage() != null ? err.getMessage() : err.getClass().getSimpleName();
            emitNativeOtaProgress("error", "error", 0, 0L, 0L, msg);
        } finally {
            otaUpdateInFlight.set(false);
            rebuildOtaStatusSnapshotLockedSafe();
        }
    }

    private void notifyOtaAppReadyOnWorker() {
        synchronized (otaLock) {
            SharedPreferences prefs = getOtaPrefs();
            String activePath = prefs.getString(OTA_PREF_ACTIVE_PATH, "");
            String pendingPath = prefs.getString(OTA_PREF_PENDING_PATH, "");
            prefs.edit()
                .putBoolean(OTA_PREF_BOOT_VERIFIED, true)
                .putInt(OTA_PREF_BOOT_ATTEMPTS, 0)
                .commit();
            cleanupStaleNativeOtaDirsLocked(activePath, pendingPath);
        }
        rebuildOtaStatusSnapshotLockedSafe();
    }

    private void clearOtaOverrideOnWorker() {
        synchronized (otaLock) {
            cleanupStaleNativeOtaDirsLocked(null, null);
        }
        rebuildOtaStatusSnapshotLockedSafe();
    }

    private boolean clearActiveOverridePrefsSync() {
        synchronized (otaLock) {
            SharedPreferences prefs = getOtaPrefs();
            return prefs.edit()
                .remove(OTA_PREF_ACTIVE_ID)
                .remove(OTA_PREF_ACTIVE_VERSION)
                .remove(OTA_PREF_ACTIVE_PATH)
                .remove(OTA_PREF_PENDING_ID)
                .remove(OTA_PREF_PENDING_VERSION)
                .remove(OTA_PREF_PENDING_PATH)
                .remove(OTA_PREF_PENDING_SHA256)
                .putBoolean(OTA_PREF_BOOT_VERIFIED, true)
                .putInt(OTA_PREF_BOOT_ATTEMPTS, 0)
                .commit();
        }
    }

    private String clearPendingBundlePrefsSync() {
        synchronized (otaLock) {
            SharedPreferences prefs = getOtaPrefs();
            String pendingPathToDelete = prefs.getString(OTA_PREF_PENDING_PATH, "");
            prefs.edit()
                .remove(OTA_PREF_PENDING_ID)
                .remove(OTA_PREF_PENDING_VERSION)
                .remove(OTA_PREF_PENDING_PATH)
                .remove(OTA_PREF_PENDING_SHA256)
                .commit();
            return pendingPathToDelete;
        }
    }

    private void cleanupPendingOtaDirOnWorker(final String pendingPathToDelete) {
        if (pendingPathToDelete == null || pendingPathToDelete.trim().isEmpty()) {
            return;
        }
        synchronized (otaLock) {
            SharedPreferences prefs = getOtaPrefs();
            String activePath = prefs.getString(OTA_PREF_ACTIVE_PATH, "");
            String previousPath = prefs.getString(OTA_PREF_PREVIOUS_PATH, "");
            if (!pendingPathToDelete.equals(activePath) && !pendingPathToDelete.equals(previousPath)) {
                deleteFileRecursive(new File(pendingPathToDelete));
            }
        }
        rebuildOtaStatusSnapshotLockedSafe();
    }

    private final class AndroidNativeOtaBridge {
        @JavascriptInterface
        public boolean isAvailable() {
            return !destroyed;
        }

        @JavascriptInterface
        public String getStatusJson() {
            return cachedOtaStatusJson.get();
        }

        @JavascriptInterface
        public boolean notifyAppReady() {
            cancelNativeOtaWatchdog();
            ExecutorService exec = getOrCreateOtaExecutor();
            if (exec != null && !exec.isShutdown()) {
                exec.execute(MainActivity.this::notifyOtaAppReadyOnWorker);
            }
            return true;
        }

        @JavascriptInterface
        public boolean rollbackToBuiltin() {
            ExecutorService exec = getOrCreateOtaExecutor();
            if (exec != null && !exec.isShutdown()) {
                exec.execute(() -> {
                    rollbackNativeOtaBundle("Manual rollback to built-in bundle");
                    rebuildOtaStatusSnapshotLockedSafe();
                });
            }
            return true;
        }

        @JavascriptInterface
        public boolean clearActiveOverride() {
            cancelNativeOtaWatchdog();
            boolean committed = clearActiveOverridePrefsSync();
            rebuildOtaStatusSnapshotLockedSafe();
            ExecutorService exec = getOrCreateOtaExecutor();
            if (exec != null && !exec.isShutdown()) {
                exec.execute(MainActivity.this::clearOtaOverrideOnWorker);
            }
            return committed;
        }

        @JavascriptInterface
        public boolean clearPendingBundleOnly() {
            final String pendingPathToDelete = clearPendingBundlePrefsSync();
            rebuildOtaStatusSnapshotLockedSafe();
            if (pendingPathToDelete != null && !pendingPathToDelete.trim().isEmpty()) {
                ExecutorService exec = getOrCreateOtaExecutor();
                if (exec != null && !exec.isShutdown()) {
                    exec.execute(() -> cleanupPendingOtaDirOnWorker(pendingPathToDelete));
                }
            }
            return true;
        }

        @JavascriptInterface
        public String getNativeOtaStatus() {
            return getStatusJson();
        }

        @JavascriptInterface
        public boolean confirmBundleReady() {
            return notifyAppReady();
        }

        @JavascriptInterface
        public String inspectStagedBundleJson() {
            return cachedStagedBundleJson.get();
        }

        @JavascriptInterface
        public boolean triggerCleanBundleRestart() {
            if (destroyed) {
                return false;
            }
            ExecutorService exec = getOrCreateOtaExecutor();
            if (exec != null && !exec.isShutdown()) {
                exec.execute(MainActivity.this::executeCleanBundleRestartOnWorker);
                return true;
            }
            return false;
        }

        @JavascriptInterface
        public boolean restartApp() {
            return triggerCleanBundleRestart();
        }

        @JavascriptInterface
        public boolean downloadAndApply(
            final String urlsJson,
            final String targetVersion,
            final String expectedSha256,
            final boolean applyOnNextRestart
        ) {
            return startUpdate(urlsJson, targetVersion, expectedSha256, applyOnNextRestart);
        }

        @JavascriptInterface
        public boolean startUpdate(
            final String urlsJson,
            final String targetVersion,
            final String expectedSha256,
            final boolean applyOnNextRestart
        ) {
            if (destroyed || urlsJson == null || urlsJson.trim().isEmpty()) {
                return false;
            }
            final List<String> candidates = new ArrayList<>();
            try {
                JSONArray arr = new JSONArray(urlsJson);
                for (int i = 0; i < arr.length(); i++) {
                    String u = arr.optString(i, "").trim();
                    if (isAllowedOtaUrl(u) && !candidates.contains(u)) {
                        candidates.add(u);
                    }
                }
            } catch (Throwable ignored) {
                return false;
            }
            if (candidates.isEmpty()) {
                emitNativeOtaProgress("error", "error", 0, 0L, 0L, "No allowlisted HTTPS OTA URLs provided");
                return false;
            }
            if (!otaUpdateInFlight.compareAndSet(false, true)) {
                return false;
            }

            final String safeVersion =
                targetVersion != null && !targetVersion.trim().isEmpty() ? targetVersion.trim() : "live";
            final String bundleId =
                "native_" + sanitizeBundleIdSegment(safeVersion) + "_" + System.currentTimeMillis();

            ExecutorService exec = getOrCreateOtaExecutor();
            if (exec == null || exec.isShutdown()) {
                otaUpdateInFlight.set(false);
                return false;
            }
            exec.execute(() -> runNativeOtaUpdateWorker(candidates, bundleId, safeVersion, expectedSha256, applyOnNextRestart));
            return true;
        }
    }
}

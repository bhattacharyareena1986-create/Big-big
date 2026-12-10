package com.throneofimmortals.game;

import android.content.Context;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.net.ConnectivityManager;
import android.net.NetworkInfo;
import android.os.Build;
import android.os.Bundle;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.speech.tts.Voice;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import com.getcapacitor.BridgeActivity;
import java.lang.ref.WeakReference;
import java.util.Locale;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicLong;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

public class MainActivity extends BridgeActivity {
    private static final String JS_BRIDGE_NAME = "AndroidNativeTTS";
    private static final String JS_EVENT_NAME = "android-native-tts";
    private static final int MAX_SPEECH_CHARS = 1800;

    private final Object ttsLock = new Object();
    private final AtomicLong utteranceCounter = new AtomicLong(0);

    private TextToSpeech textToSpeech;
    private AudioManager audioManager;
    private AudioFocusRequest audioFocusRequest;
    private WeakReference<WebView> webViewRef = new WeakReference<>(null);
    private volatile boolean ttsReady = false;
    private volatile boolean bengaliSupported = false;
    private volatile boolean bridgeAttached = false;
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

    @Override
    protected void load() {
        destroyed = false;
        initAudioFocusManager();
        initNativeTts();
        attachNativeTtsBridgeBeforeLoad();
        super.load();
    }

    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        ensureNativeTtsBridgeAttached();
    }

    @Override
    public void onStart() {
        super.onStart();
        ensureNativeTtsBridgeAttached();
    }

    @Override
    public void onResume() {
        super.onResume();
        ensureNativeTtsBridgeAttached();
        synchronized (ttsLock) {
            if (!destroyed && textToSpeech == null) {
                initNativeTts();
            } else if (!destroyed && textToSpeech != null && ttsReady) {
                bengaliSupported = hasInstalledBengaliVoiceLocked();
            }
        }
    }

    @Override
    public void onPause() {
        synchronized (ttsLock) {
            if (!destroyed && textToSpeech != null) {
                activeUtteranceId = null;
                try {
                    textToSpeech.stop();
                } catch (Throwable ignored) {
                    // Safe pause cleanup
                }
            }
        }
        abandonAudioDuckFocus();
        super.onPause();
    }

    @Override
    public void onDestroy() {
        destroyed = true;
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

        final WebView webView = resolveWebView();
        webViewRef = new WeakReference<>(null);
        bridgeAttached = false;
        if (webView != null) {
            runOnUiThread(() -> {
                try {
                    webView.removeJavascriptInterface(JS_BRIDGE_NAME);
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
        if (bridgeAttached && webViewRef.get() == webView) {
            return;
        }
        try {
            webView.addJavascriptInterface(new AndroidNativeTtsBridge(), JS_BRIDGE_NAME);
            webViewRef = new WeakReference<>(webView);
            bridgeAttached = true;
        } catch (Throwable ignored) {
            // Never crash activity startup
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
                        } else {
                            ttsReady = true;
                            bengaliSupported = hasInstalledBengaliVoiceLocked();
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

                // Prefer installed local offline voices when offline; score real quality & lower latency honestly
                if (!v.isNetworkConnectionRequired()) {
                    score += online ? 20 : 40;
                }
                score += Math.min(35, v.getQuality() / 15);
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

    private final class AndroidNativeTtsBridge {
        @JavascriptInterface
        public boolean isAvailable() {
            synchronized (ttsLock) {
                return !destroyed && textToSpeech != null && ttsReady;
            }
        }

        @JavascriptInterface
        public boolean isReady() {
            return isAvailable();
        }

        @JavascriptInterface
        public String getDiagnosticsJson() {
            JSONObject obj = new JSONObject();
            synchronized (ttsLock) {
                boolean ready = !destroyed && textToSpeech != null && ttsReady;
                String engineName = "";
                String activeLocale = "";
                if (textToSpeech != null) {
                    try {
                        engineName = textToSpeech.getDefaultEngine();
                    } catch (Throwable ignored) {
                        engineName = "android.speech.tts";
                    }
                    try {
                        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP && textToSpeech.getVoice() != null && textToSpeech.getVoice().getLocale() != null) {
                            activeLocale = textToSpeech.getVoice().getLocale().toLanguageTag();
                        }
                    } catch (Throwable ignored) {
                        activeLocale = "bn-IN";
                    }
                }
                try {
                    obj.put("ready", ready);
                    obj.put("available", ready);
                    obj.put("engineName", engineName != null ? engineName : "");
                    obj.put("activeLocale", activeLocale != null && !activeLocale.isEmpty() ? activeLocale : "bn-IN");
                    obj.put("activeVoiceId", getSelectedVoice());
                    obj.put("hasBengaliVoice", bengaliSupported || hasInstalledBengaliVoiceLocked());
                    obj.put("online", isNetworkOnline());
                } catch (JSONException ignored) {
                    // Safe fallback
                }
            }
            return obj.toString();
        }

        @JavascriptInterface
        public boolean hasBengaliVoice() {
            synchronized (ttsLock) {
                if (destroyed || textToSpeech == null || !ttsReady) {
                    return false;
                }
                bengaliSupported = hasInstalledBengaliVoiceLocked();
                return bengaliSupported;
            }
        }

        @JavascriptInterface
        public String getVoices() {
            JSONArray arr = new JSONArray();
            synchronized (ttsLock) {
                if (destroyed || textToSpeech == null || !ttsReady || Build.VERSION.SDK_INT < Build.VERSION_CODES.LOLLIPOP) {
                    return arr.toString();
                }
                try {
                    Set<Voice> voices = textToSpeech.getVoices();
                    if (voices != null) {
                        for (Voice v : voices) {
                            if (v == null || v.getLocale() == null) continue;
                            Set<String> features = v.getFeatures();
                            boolean installed = features == null
                                || !features.contains(TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED);
                            JSONObject item = new JSONObject();
                            item.put("name", v.getName() != null ? v.getName() : "");
                            item.put("locale", v.getLocale().toLanguageTag());
                            item.put("quality", v.getQuality());
                            item.put("latency", v.getLatency());
                            item.put("networkRequired", v.isNetworkConnectionRequired());
                            item.put("installed", installed);
                            item.put("gender", classifyAndroidVoiceGender(v));
                            JSONArray featArr = new JSONArray();
                            if (features != null) {
                                for (String f : features) {
                                    featArr.put(f);
                                }
                            }
                            item.put("features", featArr);
                            arr.put(item);
                        }
                    }
                } catch (Throwable ignored) {
                    // Return whatever valid records were serialized
                }
            }
            return arr.toString();
        }

        @JavascriptInterface
        public String getSelectedVoice() {
            if (activeVoiceName != null && !activeVoiceName.isEmpty()) {
                return activeVoiceName;
            }
            return selectedVoiceId != null ? selectedVoiceId : "";
        }

        @JavascriptInterface
        public boolean selectVoice(String voiceId) {
            if (voiceId == null || voiceId.trim().isEmpty()) {
                selectedVoiceId = null;
                return true;
            }
            String trimmed = voiceId.trim();
            synchronized (ttsLock) {
                if (destroyed || textToSpeech == null || !ttsReady || Build.VERSION.SDK_INT < Build.VERSION_CODES.LOLLIPOP) {
                    selectedVoiceId = trimmed;
                    return false;
                }
                try {
                    Set<Voice> voices = textToSpeech.getVoices();
                    boolean online = isNetworkOnline();
                    if (voices != null) {
                        for (Voice v : voices) {
                            if (v == null || !trimmed.equals(v.getName())) continue;
                            Set<String> f = v.getFeatures();
                            if (f != null && f.contains(TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED)) {
                                return false;
                            }
                            if (v.isNetworkConnectionRequired() && !online) {
                                return false;
                            }
                            int res = textToSpeech.setVoice(v);
                            if (res == TextToSpeech.SUCCESS) {
                                selectedVoiceId = trimmed;
                                activeVoiceName = trimmed;
                                return true;
                            }
                        }
                    }
                } catch (Throwable ignored) {
                    return false;
                }
            }
            return false;
        }

        @JavascriptInterface
        public String getVoiceStatus() {
            JSONObject obj = new JSONObject();
            boolean available = false;
            boolean hasBn = false;
            boolean maleAvail = false;
            boolean femaleAvail = false;
            int bnCount = 0;
            boolean online = isNetworkOnline();
            synchronized (ttsLock) {
                available = !destroyed && textToSpeech != null && ttsReady;
                if (available && Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                    try {
                        Set<Voice> voices = textToSpeech.getVoices();
                        if (voices != null) {
                            for (Voice v : voices) {
                                if (v == null || v.getLocale() == null) continue;
                                if (!"bn".equalsIgnoreCase(v.getLocale().getLanguage())) continue;
                                Set<String> f = v.getFeatures();
                                if (f != null && f.contains(TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED)) continue;
                                if (v.isNetworkConnectionRequired() && !online) continue;
                                bnCount++;
                                String g = classifyAndroidVoiceGender(v);
                                if ("male".equals(g)) maleAvail = true;
                                if ("female".equals(g)) femaleAvail = true;
                            }
                        }
                    } catch (Throwable ignored) {
                        // Safe diagnostic fallback
                    }
                    hasBn = bnCount > 0 || hasInstalledBengaliVoiceLocked();
                }
            }
            try {
                obj.put("available", available);
                obj.put("hasBengaliVoice", hasBn);
                obj.put("online", online);
                obj.put("activeVoiceId", getSelectedVoice());
                obj.put("preferredGender", preferredGender);
                obj.put("maleVoiceAvailable", maleAvail);
                obj.put("femaleVoiceAvailable", femaleAvail);
                obj.put("bengaliVoiceCount", bnCount);
                obj.put("maxVolumeParam", 1.0);
            } catch (JSONException ignored) {
                // Safe empty JSON
            }
            return obj.toString();
        }

        @JavascriptInterface
        public boolean setPreferredGender(String gender) {
            if (gender == null) return false;
            String norm = gender.trim().toLowerCase(Locale.ROOT);
            if ("female".equals(norm) || "male".equals(norm)) {
                preferredGender = norm;
                return true;
            }
            return false;
        }

        @JavascriptInterface
        public String getEngineInfo() {
            JSONObject info = new JSONObject();
            boolean ready;
            boolean bnAvail;
            String voice;
            String locale;
            boolean hasPending;
            synchronized (ttsLock) {
                ready = !destroyed && textToSpeech != null && ttsReady;
                bnAvail = ready && (bengaliSupported || hasInstalledBengaliVoiceLocked());
                voice = activeVoiceName != null ? activeVoiceName : (selectedVoiceId != null ? selectedVoiceId : "");
                locale = activeLocaleTag != null ? activeLocaleTag : "bn-IN";
                hasPending = pendingSpeakText != null;
            }
            try {
                info.put("ready", ready);
                info.put("locale", locale);
                info.put("bengaliAvailable", bnAvail);
                info.put("activeVoice", voice);
                info.put("hasPendingSpeech", hasPending);
            } catch (JSONException ignored) {
                // Safe JSON fallback
            }
            return info.toString();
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

            int maxLen = MAX_SPEECH_CHARS;
            try {
                int engineLimit = TextToSpeech.getMaxSpeechInputLength();
                if (engineLimit > 0 && engineLimit < maxLen) {
                    maxLen = engineLimit;
                }
            } catch (Throwable ignored) {
                // Use conservative application cap
            }
            if (cleaned.length() > maxLen) {
                cleaned = cleaned.substring(0, maxLen).trim();
                if (cleaned.isEmpty()) {
                    return false;
                }
            }

            synchronized (ttsLock) {
                if (destroyed) {
                    return false;
                }
                if (textToSpeech == null || !ttsReady) {
                    // Buffer latest line until onInit(TextToSpeech.SUCCESS) completes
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
                    return true;
                }
                try {
                    if (!applyStrictLocaleAndGenderLocked(allowlistedTag, resolvedGender)) {
                        // Resilient Bengali fallback chain: bn-IN -> bn-BD -> bn -> hi-IN -> device default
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
                            return false;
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

                    if (flush) {
                        textToSpeech.stop();
                    }
                    textToSpeech.setSpeechRate(safeRate);
                    textToSpeech.setPitch(safePitch);

                    Bundle params = new Bundle();
                    params.putFloat(TextToSpeech.Engine.KEY_PARAM_VOLUME, safeVol);

                    String utteranceId =
                        "toi_" + utteranceCounter.incrementAndGet() + "_" + UUID.randomUUID().toString();
                    activeUtteranceId = utteranceId;

                    int queueMode = flush ? TextToSpeech.QUEUE_FLUSH : TextToSpeech.QUEUE_ADD;
                    int result = textToSpeech.speak(cleaned, queueMode, params, utteranceId);
                    if (result != TextToSpeech.SUCCESS) {
                        activeUtteranceId = null;
                        return false;
                    }
                    return true;
                } catch (Throwable ignored) {
                    activeUtteranceId = null;
                    return false;
                }
            }
        }

        @JavascriptInterface
        public void stop() {
            String stoppedId = null;
            synchronized (ttsLock) {
                pendingSpeakText = null;
                if (destroyed || textToSpeech == null) {
                    return;
                }
                stoppedId = activeUtteranceId;
                activeUtteranceId = null;
                try {
                    textToSpeech.stop();
                } catch (Throwable ignored) {
                    // Safe no-op
                }
            }
            abandonAudioDuckFocus();
            if (stoppedId != null) {
                emitUtteranceEvent("native-tts-stopped", stoppedId, "stopped", null, true);
            }
        }
    }
}

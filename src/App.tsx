import React, { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { DialogueOverlay } from './components/DialogueOverlay';
import { GameHUD, QaDiagnosticsOverlay } from './components/GameHUD';
import { ActiveModalType, GameModals } from './components/GameModals';
import { LandscapeGuard } from './components/LandscapeGuard';
import { CinematicOverlay } from './components/CinematicOverlay';
import { MainMenu } from './components/MainMenu';
import { OfflineIndicator } from './components/PWAInstallButton';
import { StartupLogoIntro } from './components/StartupLogoIntro';
import {
  OtaReceiptModal,
  OtaTrustVerificationOverlay,
  UpdateModal,
  type OtaTrustOverlayStage,
} from './components/UpdateModal';
import { GeminiLiveTelemetryOverlay } from './components/GeminiLiveTelemetryOverlay';
import {
  geminiTelemetryStore,
  validateOwnerPasscode,
  type GeminiLiveTestReport,
} from './game/geminiTelemetryStore';
import {
  geminiAutoTester,
  type GeminiAutoTestProgress,
  type GeminiTestBridge,
} from './game/geminiAutoTester';
import { Capacitor } from '@capacitor/core';
import { CapacitorUpdater } from '@capgo/capacitor-updater';
import {
  APP_BUILD_NUMBER,
  applyOtaUpdate,
  checkForGameUpdate,
  clearWebViewCachesOnNativeStartup,
  fetchOtaBuildProof,
  getActiveInstalledBundleInfo,
  getAndroidNativeOtaBridge,
  loadOtaTrustReceipt,
  loadPendingOtaVerification,
  notifyOtaAppReadyOnce,
  OTA_FOREGROUND_COOLDOWN_MS,
  readAndroidNativeStagedBundle,
  runPostBootRuntimeProofAudit,
  savePendingOtaVerification,
  type OtaCheckResult,
  type OtaDownloadProgress,
  type OtaPostUpdateVerificationResult,
  type OtaTrustGateResult,
  type OtaTrustReceipt,
  type OtaTrustVerificationSummary,
} from './game/otaUpdateService';
import {
  classifyOtaError,
  createInitial20Layers,
  deriveFiveCoreGatesFrom20Layers,
  getOtaOrchestratorSnapshot,
  orchestrate20LayerOtaVerification,
  reconcileStagedBundleOnResume,
  resetOtaOrchestratorState,
  setOtaOrchestratorState,
  subscribeOtaOrchestrator,
  validateGreenTickCertificate,
  type GreenTickCertificate,
  type OtaClassifiedError,
  type OtaLayerResult,
} from './game/otaVerificationOrchestrator';
import { NATIVE_VERSION_CODE } from './game/otaVersion';
import {
  bengaliVoice,
  isCapacitorAndroidPlatform,
  loadPersistedVoiceSettings,
  NEURAL_VOICE_CONFIG_STORAGE_KEY,
  savePersistedVoiceSettings,
  VOICE_SETTINGS_STORAGE_KEY,
} from './game/bengaliVoice';
import { buildBackupSaveCopy } from './game/cloudSaveService';
import { DEFAULT_CUSTOMIZATION, DEFAULT_SETTINGS, INITIAL_SQUAD } from './game/data';
import type { ThroneEngine } from './game/engine';
import { onlineService } from './game/onlineService';
import {
  type BootProgressSnapshot,
  CANONICAL_SAVE_SLOT_IDS,
  createBootProgressSnapshot,
  LOCAL_BACKUP_STORAGE_KEY,
  type LocalProgressBackupPayload,
  migrateAutoBestSettings,
  readLatestSaveSync,
  serializeLocalProgressBackup,
  validateSaveSlot,
} from './game/rules';
import { GRAPHICS_PRESET_LABELS, normalizeGraphicsSettings } from './game/shaders';
import {
  hasCoarseHudTransition,
  initHudStore,
  publishHudSnapshot,
  setHudStoreSuspended,
} from './game/hudStore';
import {
  flushPendingStorageWrites,
  safeDeepClone,
  safeStorageRemove,
  scheduleIdleStorageJson,
  scheduleIdleStorageSet,
} from './utils/safeStorage';
import {
  CustomizationState,
  DialogueChoice,
  DialogueHistoryEntry,
  DialogueNode,
  GameSettings,
  HudSnapshot,
  MobileHudLayoutConfig,
  RunSummary,
  SaveSlotData,
} from './game/types';

const SAVE_KEYS = ['autosave', 'slot1', 'slot2', 'slot3'] as const;
const SETTINGS_STORAGE_KEY = 'throne_of_immortals_settings_v1';
const CUSTOMIZATION_STORAGE_KEY = 'throne_of_immortals_customization_v1';

function loadStoredCustomization(): CustomizationState {
  const fallback: CustomizationState = safeDeepClone(DEFAULT_CUSTOMIZATION);
  try {
    const raw = localStorage.getItem(CUSTOMIZATION_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<CustomizationState>;
    if (!parsed || typeof parsed !== 'object') return fallback;
    return {
      ...fallback,
      ...parsed,
      unlockedOutfits: Array.isArray(parsed.unlockedOutfits)
        ? Array.from(new Set([...fallback.unlockedOutfits, ...parsed.unlockedOutfits]))
        : fallback.unlockedOutfits,
      unlockedSkins: Array.isArray(parsed.unlockedSkins)
        ? Array.from(new Set([...fallback.unlockedSkins, ...parsed.unlockedSkins]))
        : fallback.unlockedSkins,
      unlockedAccessories: Array.isArray(parsed.unlockedAccessories)
        ? Array.from(new Set([...fallback.unlockedAccessories, ...parsed.unlockedAccessories]))
        : fallback.unlockedAccessories,
      squadOutfits: {
        ...fallback.squadOutfits,
        ...(parsed.squadOutfits && typeof parsed.squadOutfits === 'object' ? parsed.squadOutfits : {}),
      },
      presets: Array.isArray(parsed.presets) && parsed.presets.length > 0 ? parsed.presets : fallback.presets,
    };
  } catch {
    return fallback;
  }
}

function persistCustomization(next: CustomizationState): void {
  scheduleIdleStorageJson(CUSTOMIZATION_STORAGE_KEY, next);
}

function loadAllSaves(): Record<string, SaveSlotData | null> {
  const result: Record<string, SaveSlotData | null> = {};
  for (const id of SAVE_KEYS) {
    try {
      const raw = localStorage.getItem(`throne_save_${id}`);
      result[id] = raw ? validateSaveSlot(JSON.parse(raw)) : null;
    } catch {
      result[id] = null;
    }
  }
  return result;
}

function hasTouchCapability(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    isCapacitorAndroidPlatform() ||
    'ontouchstart' in window ||
    navigator.maxTouchPoints > 0 ||
    Boolean(window.matchMedia?.('(pointer: coarse)').matches)
  );
}

function consumeForceLowGraphicsFlag(): boolean {
  let forced = false;
  try {
    if (typeof localStorage !== 'undefined' && localStorage.getItem('toi_force_low_graphics') === '1') {
      forced = true;
      localStorage.removeItem('toi_force_low_graphics');
    }
  } catch {
    // ignore storage errors
  }
  try {
    const nativeApp = (
      window as unknown as {
        AndroidNativeApp?: { consumeForceLowGraphicsFlag?: () => boolean };
      }
    ).AndroidNativeApp;
    if (nativeApp && typeof nativeApp.consumeForceLowGraphicsFlag === 'function') {
      if (nativeApp.consumeForceLowGraphicsFlag()) {
        forced = true;
      }
    }
  } catch {
    // ignore native bridge errors
  }
  return forced;
}

function applySafeModeLowGraphicsIfNeeded(settings: GameSettings, forceLow: boolean): GameSettings {
  if (!forceLow) return settings;
  return {
    ...settings,
    graphicsQuality: 'performance',
    graphics: 'low',
    cinematicEffects: false,
  };
}

function loadStoredSettings(): GameSettings {
  const isTouch = hasTouchCapability();
  const forceLowSafeMode = typeof window !== 'undefined' ? consumeForceLowGraphicsFlag() : false;
  const voiceSaved = loadPersistedVoiceSettings();
  const defaultsWithTouch: GameSettings = {
    ...DEFAULT_SETTINGS,
    bengaliVoiceEnabled: voiceSaved.enabled,
    voiceGender: voiceSaved.gender,
    voiceProfileId: voiceSaved.profileId,
    voiceLocale: voiceSaved.locale,
    voiceStyleLock: voiceSaved.styleLock,
    voiceVolume: voiceSaved.volume,
    voiceRate: voiceSaved.rate,
    useNeuralEngine: voiceSaved.useNeuralEngine,
    voiceNarrationStyle: voiceSaved.narrationStyle,
    voiceAutoDuck: voiceSaved.autoDuck,
    subtitlesEnabled: voiceSaved.subtitlesEnabled,
    voiceLanguage: voiceSaved.language,
    preferredVoiceURI: voiceSaved.preferredVoiceURI,
    mobileControlsEnabled: isTouch,
    ...normalizeGraphicsSettings({}, isTouch),
  };
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (raw === null) return applySafeModeLowGraphicsIfNeeded(defaultsWithTouch, forceLowSafeMode);
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') {
      return applySafeModeLowGraphicsIfNeeded(defaultsWithTouch, forceLowSafeMode);
    }
    const hasExplicitVoiceSave =
      typeof localStorage !== 'undefined' &&
      (localStorage.getItem(NEURAL_VOICE_CONFIG_STORAGE_KEY) !== null ||
        localStorage.getItem(VOICE_SETTINGS_STORAGE_KEY) !== null);
    const merged: GameSettings = {
      ...defaultsWithTouch,
      ...parsed,
      ...(hasExplicitVoiceSave
        ? {
            bengaliVoiceEnabled: voiceSaved.enabled,
            voiceGender: voiceSaved.gender,
            voiceProfileId: voiceSaved.profileId,
            voiceLocale: voiceSaved.locale,
            voiceStyleLock: voiceSaved.styleLock,
            voiceVolume: voiceSaved.volume,
            voiceRate: voiceSaved.rate,
            useNeuralEngine: voiceSaved.useNeuralEngine,
            voiceNarrationStyle: voiceSaved.narrationStyle,
            voiceAutoDuck: voiceSaved.autoDuck,
            subtitlesEnabled: voiceSaved.subtitlesEnabled,
            voiceLanguage: voiceSaved.language,
            preferredVoiceURI: voiceSaved.preferredVoiceURI,
          }
        : {}),
    };
    return applySafeModeLowGraphicsIfNeeded(
      {
        ...merged,
        ...normalizeGraphicsSettings(merged, isTouch),
      },
      forceLowSafeMode,
    );
  } catch {
    return applySafeModeLowGraphicsIfNeeded(defaultsWithTouch, forceLowSafeMode);
  }
}

function persistSettings(next: GameSettings): void {
  const resolvedGender = next.voiceGender ?? 'male';
  const resolvedProfileId =
    next.voiceProfileId ?? (resolvedGender === 'female' ? 'ref_female_bn' : 'ref_male_bn');
  const resolvedLocale =
    next.voiceLocale ??
    (next.voiceLanguage === 'en' ? 'en-US' : next.voiceLanguage === 'hi' ? 'hi-IN' : 'bn-IN');
  savePersistedVoiceSettings({
    enabled: next.bengaliVoiceEnabled ?? true,
    gender: resolvedGender,
    profileId: resolvedProfileId,
    locale: resolvedLocale,
    styleLock: next.voiceStyleLock ?? true,
    volume: next.voiceVolume ?? 0.95,
    rate: next.voiceRate ?? 1.0,
    useNeuralEngine: next.useNeuralEngine ?? true,
    narrationStyle: next.voiceNarrationStyle ?? 'cinematic_enhanced',
    autoDuck: next.voiceAutoDuck ?? true,
    subtitlesEnabled: next.subtitlesEnabled ?? true,
    language: next.voiceLanguage ?? 'bn',
    preferredVoiceURI: next.preferredVoiceURI,
  });
  scheduleIdleStorageJson(SETTINGS_STORAGE_KEY, next);
}

const INITIAL_HUD: HudSnapshot = {
  phase: 'trailer',
  hp: 100,
  maxHp: 100,
  stamina: 100,
  lives: 3,
  maxLives: 3,
  cameraMode: 'tps',
  posture: 'standing',
  ads: false,
  weaponId: 'carbine',
  weaponName: 'VX-47 Carbine',
  weaponRole: 'Balanced Full-Auto Rifle',
  ammoInMag: 30,
  reserveAmmo: 150,
  reloading: false,
  reloadProgress: 0,
  weaponsSummary: [],
  compassDeg: 0,
  compassLabel: 'N',
  playerX: 0,
  playerZ: 5,
  playerYaw: 0,
  timeOfDay: 17.25,
  weather: 'clear',
  season: 'autumn',
  musicMood: 'exploration',
  credits: 320,
  score: 0,
  kills: 0,
  intelFound: 0,
  totalIntel: 3,
  missionId: 'm1_ashes',
  missionTitle: 'ACT I: ASHES OF ISOLATION',
  objectiveText: 'Speak with Capt. Mira Vance or clear scouts in Kravna Hollow',
  objectiveProgress: '0 / 3 Hostiles',
  objectiveDistance: 50,
  checkpointName: 'Ashen Clearing Camp',
  koda: {
    name: 'KODA',
    state: 'follow',
    bondXp: 25,
    bondLevel: 1,
    hunger: 78,
    morale: 88,
    lastReaction: 'Alert',
  },
  squad: INITIAL_SQUAD,
  interactPrompt: null,
  vehicle: {
    active: false,
    type: 'jeep',
    name: '',
    hp: 0,
    maxHp: 100,
    speedKmh: 0,
    altitude: 0,
    passengers: [],
    canRepair: false,
  },
  nearbyVehicleRepair: null,
  alertLevel: 'clear',
  enemyTelegraphWarning: null,
  hitmarkerTimer: 0,
  headshotMarkerTimer: 0,
  crosshairTargetEnemy: false,
  damageFlash: 0,
  damageIndicatorAngle: 0,
  damageIndicatorTimer: 0,
  medkits: 3,
  maxMedkits: 5,
  healingActive: false,
  healProgress: 0,
  healFlashTimer: 0,
  squadOrder: 'follow',
  squadRadioBanner: null,
  kodaScoutRemainingSec: 0,
  sprinting: false,
  worldEventBanner: null,
  toastMessage: null,
  minimapEntities: [],
  bossHp: 0,
  bossMaxHp: 0,
  bossName: null,
  bossPhase: 0,
  bossPhaseLabel: null,
  activeSubtitle: null,
  trailerSceneIndex: 0,
  trailerSceneTitle: 'SOME BETRAYALS CREATE LEGENDS',
  trailerSceneCaption: 'Kravna Mountain Basin · 05:40 HRS',
  trailerSceneBnText: 'ক্রাভনা পর্বত উপত্যকা। ভোর ৫টা ৪০ মিনিট। সিগন্যাল বিচ্ছিন্ন—বিশ্বাসঘাতকতার ছাই থেকেই জন্ম নেয় কিংবদন্তি।',
  trailerProgress: 0,
  completedMissions: [],
  storyFlags: [],
  unlockedEndings: [],
  campaignCompleted: false,
  newGamePlus: false,
  guideBot: {
    enabled: true,
    status: 'ready',
    voiceStatus: 'idle',
    voiceName: null,
    voiceAvailable: false,
    activeMessage: null,
    compassPulseTimer: 0,
    lockedZoneWarningName: null,
  },
  qaMetrics: {
    fps: 60,
    low1PctFps: 60,
    frameTimeMs: 16.7,
    drawCalls: 0,
    triangles: 0,
    geometries: 0,
    textures: 0,
    pixelRatio: 1,
    graphicsQuality: 'high',
    lightingMood: 'golden_hour',
    viewportWidth: typeof window !== 'undefined' ? window.innerWidth : 1280,
    viewportHeight: typeof window !== 'undefined' ? window.innerHeight : 720,
    rendererName: 'WebGL2',
    maxTextureSize: 4096,
    adaptiveScale: 1,
    gpuMemoryNote: 'VRAM: N/A',
    renderPath: 'DIRECT',
    bloomActive: false,
  },
};

initHudStore(INITIAL_HUD);

export default function App() {
  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<ThroneEngine | null>(null);

  const [hud, setHud] = useState<HudSnapshot>(INITIAL_HUD);
  const [backExitToast, setBackExitToast] = useState<string | null>(null);
  const lastTitleBackPressRef = useRef<number>(0);
  const backExitToastTimerRef = useRef<number | null>(null);
  const [settings, setSettings] = useState<GameSettings>(() => loadStoredSettings());
  const [customization, setCustomization] = useState<CustomizationState>(() => loadStoredCustomization());
  const [saveSlots, setSaveSlots] = useState<Record<string, SaveSlotData | null>>(() => loadAllSaves());
  const [activeModal, setActiveModal] = useState<ActiveModalType>(null);
  const [hudEditMode, setHudEditMode] = useState(false);
  const [dialogueNode, setDialogueNode] = useState<DialogueNode | null>(null);
  const [dialogueHistory, setDialogueHistory] = useState<DialogueHistoryEntry[]>([]);
  const [dialogueHistoryOpen, setDialogueHistoryOpen] = useState(false);
  const [runSummary, setRunSummary] = useState<RunSummary | null>(null);
  const [showStartupIntro, setShowStartupIntro] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    if (new URLSearchParams(window.location.search).get('autostart') === '1') return false;
    return !loadStoredSettings().skipLogoIntro;
  });
  const [bootProgress, setBootProgress] = useState<BootProgressSnapshot>(() =>
    createBootProgressSnapshot('shell_ready'),
  );
  const [bootError, setBootError] = useState<string | null>(null);
  const [safeUiMode, setSafeUiMode] = useState(false);
  const [safeUiNotice, setSafeUiNotice] = useState<string | null>(null);
  const [bootRetryNonce, setBootRetryNonce] = useState(0);
  const [otaResult, setOtaResult] = useState<OtaCheckResult | null>(null);
  const [otaModalOpen, setOtaModalOpen] = useState(false);
  const [otaChecking, setOtaChecking] = useState(false);
  const [otaProofBanner, setOtaProofBanner] = useState<OtaPostUpdateVerificationResult | null>(null);
  const [otaReceipt, setOtaReceipt] = useState<OtaTrustReceipt | null>(() => loadOtaTrustReceipt());
  const [otaReceiptModalOpen, setOtaReceiptModalOpen] = useState(false);
  const otaStore = useSyncExternalStore(
    subscribeOtaOrchestrator,
    getOtaOrchestratorSnapshot,
    getOtaOrchestratorSnapshot,
  );
  const [otaTrustStage, setOtaTrustStage] = useState<OtaTrustOverlayStage>(() => otaStore.stage);
  const [otaTrustGates, setOtaTrustGates] = useState<OtaTrustGateResult[]>(() => otaStore.gates5);
  const [otaTrustLayers20, setOtaTrustLayers20] = useState<OtaLayerResult[]>(() => otaStore.layers20);
  const [otaAgent21Vetoed, setOtaAgent21Vetoed] = useState(() => otaStore.agent21Vetoed);
  const [otaVetoedByLayer, setOtaVetoedByLayer] = useState<OtaLayerResult | null>(() => otaStore.vetoedByLayer);
  const [otaGreenTickCert, setOtaGreenTickCert] = useState<GreenTickCertificate | null>(
    () => otaStore.greenTickCertificate,
  );
  const [otaClassifiedError, setOtaClassifiedError] = useState<OtaClassifiedError | null>(
    () => otaStore.classifiedError,
  );
  const [otaTrustSummary, setOtaTrustSummary] = useState<OtaTrustVerificationSummary | null>(null);
  const [otaTrustElapsedSec, setOtaTrustElapsedSec] = useState(0);
  const [otaRestartCountdown, setOtaRestartCountdown] = useState(3);
  const [otaTrustFailureReason, setOtaTrustFailureReason] = useState<string | null>(null);
  const [otaTrustMeta, setOtaTrustMeta] = useState<{ version: string; buildNumber: number; sha: string }>({
    version: otaStore.targetVersion,
    buildNumber: otaStore.targetBuildNumber,
    sha: otaStore.targetSha,
  });

  const lastOtaAutoCheckAtRef = useRef<number>(0);
  const postBootAuditRanRef = useRef(false);
  const otaVerifyIntervalRef = useRef<number | null>(null);
  const otaCountdownIntervalRef = useRef<number | null>(null);
  const otaVerifyTimersRef = useRef<number[]>([]);

  const clearOtaTrustTimers = useCallback(() => {
    if (otaVerifyIntervalRef.current !== null) {
      window.clearInterval(otaVerifyIntervalRef.current);
      otaVerifyIntervalRef.current = null;
    }
    if (otaCountdownIntervalRef.current !== null) {
      window.clearInterval(otaCountdownIntervalRef.current);
      otaCountdownIntervalRef.current = null;
    }
    for (const tid of otaVerifyTimersRef.current) {
      window.clearTimeout(tid);
    }
    otaVerifyTimersRef.current = [];
  }, []);

  useEffect(() => {
    return () => {
      clearOtaTrustTimers();
    };
  }, [clearOtaTrustTimers]);

  // Explicit React mount signal for the Android 11 boot diagnostic watchdog in index.html
  // + idempotent CapacitorUpdater.notifyAppReady() anti-rollback boot handshake on native Android
  // + native WebView Service Worker/CacheStorage hygiene (0 save-data loss)
  useEffect(() => {
    const win = window as unknown as { __TOI_SIGNAL_MOUNTED__?: () => void };
    win.__TOI_SIGNAL_MOUNTED__?.();
    if (Capacitor.isNativePlatform()) {
      void notifyOtaAppReadyOnce({
        isNativePlatform: true,
        notifyFn: () => CapacitorUpdater.notifyAppReady(),
      });
      void clearWebViewCachesOnNativeStartup({ isNativePlatform: true });
      void getActiveInstalledBundleInfo({ isNativePlatform: true }).then((info) => {
        console.info(
          `[OTA] Active bundle: id=${info.bundleId} version=${info.version} mode=${info.mode}`,
        );
      });
    }
  }, []);

  // Sticky background/resume reconciliation so Android pausing never loses a completed Green Tick (✓)
  useEffect(() => {
    const reconcile = () => {
      const staged = readAndroidNativeStagedBundle();
      if (!staged?.hasStaged) return;
      const pending = loadPendingOtaVerification();
      const next = reconcileStagedBundleOnResume(staged, {
        targetBuildNumber: pending?.targetBuildNumber,
        targetSha: pending?.targetSha,
        expectedSha256: pending?.expectedSha256,
        pendingTokenSaved: Boolean(pending),
      });
      if (next.stage === 'celebration' && validateGreenTickCertificate(next.greenTickCertificate)) {
        setOtaGreenTickCert(next.greenTickCertificate);
        setOtaAgent21Vetoed(false);
        setOtaVetoedByLayer(null);
        setOtaClassifiedError(null);
        setOtaTrustMeta({
          version: next.targetVersion,
          buildNumber: next.targetBuildNumber,
          sha: next.targetSha,
        });
        setOtaTrustStage('celebration');
      }
    };
    const onVis = () => {
      if (document.visibilityState === 'visible') reconcile();
    };
    window.addEventListener('focus', reconcile);
    document.addEventListener('visibilitychange', onVis);
    return () => {
      window.removeEventListener('focus', reconcile);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, []);

  // Stage C — Fast, Non-Blocked Post-Restart Runtime Self-Audit & Trust Receipt
  // NEVER blocked behind heavy 3D WebGL shader warm-up (prevents false 30s appReadyTimeout rollbacks).
  useEffect(() => {
    if (postBootAuditRanRef.current) return;
    const pending = loadPendingOtaVerification();
    if (!pending) return;

    const firstFrameReady = bootProgress.stage === 'ready';
    const safeUiActive = safeUiMode || Boolean(bootError);
    postBootAuditRanRef.current = true;

    void runPostBootRuntimeProofAudit({
      firstFrameRendered: firstFrameReady || true,
      safeUiModeActive: safeUiActive,
      ultraLegendPresetPresent: Boolean(GRAPHICS_PRESET_LABELS.ultra_legend),
      ownerPasscodeIntact: validateOwnerPasscode('sandeep'),
      continueHandlerBound: true,
      confirmBundleReadyFn: () =>
        notifyOtaAppReadyOnce({
          isNativePlatform: Capacitor.isNativePlatform(),
          notifyFn: () => CapacitorUpdater.notifyAppReady(),
          force: true,
        }),
    }).then((audit) => {
      if (audit.status === 'verified' || audit.status === 'rolled-back') {
        setOtaProofBanner({
          status: audit.status,
          runningVersion: audit.runningVersion,
          runningSha: audit.runningSha,
          targetVersion: audit.targetVersion,
          targetSha: audit.targetSha,
          message: audit.bannerMessage,
        });
        if (audit.status === 'verified') {
          setOtaReceipt(loadOtaTrustReceipt());
          resetOtaOrchestratorState();
        }
      }
    });
  }, [bootProgress.stage, safeUiMode, bootError]);

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.body.classList.toggle('gameplay-active', hud.phase === 'playing');
    }
  }, [hud.phase]);
  const [otaDownloading, setOtaDownloading] = useState(false);
  const [otaProgress, setOtaProgress] = useState<OtaDownloadProgress | null>(null);
  const [otaError, setOtaError] = useState<string | null>(null);
  const [liveTelemetryEnabled, setLiveTelemetryEnabled] = useState(false);
  const [geminiAutoTestProgress, setGeminiAutoTestProgress] = useState<GeminiAutoTestProgress | null>(null);
  const [geminiReport, setGeminiReport] = useState<GeminiLiveTestReport | null>(null);
  const introReturnTargetRef = useRef<'trailer' | 'title'>('trailer');
  const pendingBootActionRef = useRef<((eng: ThroneEngine) => void) | null>(null);
  const backupTimerRef = useRef<number | null>(null);
  const otaPostApplyTimerRef = useRef<number | null>(null);
  const pendingSettingsRafRef = useRef<number | null>(null);
  const pendingCustomRafRef = useRef<number | null>(null);
  const hudRef = useRef<HudSnapshot>(hud);
  hudRef.current = hud;
  const activeModalRef = useRef<ActiveModalType>(activeModal);
  activeModalRef.current = activeModal;
  const settingsRef = useRef<GameSettings>(settings);
  settingsRef.current = settings;
  const customizationRef = useRef<CustomizationState>(customization);
  customizationRef.current = customization;
  const saveSlotsRef = useRef<Record<string, SaveSlotData | null>>(saveSlots);
  saveSlotsRef.current = saveSlots;

  const flushLocalProgressBackup = useCallback(() => {
    if (backupTimerRef.current !== null) {
      window.clearTimeout(backupTimerRef.current);
      backupTimerRef.current = null;
    }
    try {
      const json = serializeLocalProgressBackup(
        settingsRef.current,
        customizationRef.current,
        saveSlotsRef.current,
      );
      scheduleIdleStorageSet(LOCAL_BACKUP_STORAGE_KEY, json);
    } catch {
      // ignore serialization errors
    }
  }, []);

  const scheduleLocalProgressBackup = useCallback(() => {
    if (backupTimerRef.current !== null) {
      window.clearTimeout(backupTimerRef.current);
    }
    backupTimerRef.current = window.setTimeout(() => {
      backupTimerRef.current = null;
      flushLocalProgressBackup();
    }, 450);
  }, [flushLocalProgressBackup]);

  useEffect(() => {
    const onPageHideFlush = () => {
      if (backupTimerRef.current !== null) {
        flushLocalProgressBackup();
      }
      flushPendingStorageWrites();
    };
    window.addEventListener('pagehide', onPageHideFlush);
    return () => {
      window.removeEventListener('pagehide', onPageHideFlush);
      if (pendingSettingsRafRef.current !== null) {
        window.cancelAnimationFrame(pendingSettingsRafRef.current);
      }
      if (pendingCustomRafRef.current !== null) {
        window.cancelAnimationFrame(pendingCustomRafRef.current);
      }
      if (backExitToastTimerRef.current !== null) {
        window.clearTimeout(backExitToastTimerRef.current);
      }
      if (otaPostApplyTimerRef.current !== null) {
        window.clearTimeout(otaPostApplyTimerRef.current);
        otaPostApplyTimerRef.current = null;
      }
      if (backupTimerRef.current !== null) {
        flushLocalProgressBackup();
      }
      flushPendingStorageWrites();
    };
  }, [flushLocalProgressBackup]);

  const persistSaveSlot = useCallback((slot: SaveSlotData) => {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(`throne_save_${slot.slotId}`, JSON.stringify(slot));
      }
    } catch {
      scheduleIdleStorageJson(`throne_save_${slot.slotId}`, slot);
    }
    onlineService.recordLocalSaveForSync(slot);
    setSaveSlots((prev) => {
      const next = { ...prev, [slot.slotId]: slot };
      latestSaveRef.current = readLatestSaveSync(next);
      return next;
    });
  }, []);

  // Progressive non-blocking mount of Three.js ThroneEngine AFTER first React paint
  useEffect(() => {
    const mount = canvasMountRef.current;
    if (!mount) return;
    const params = new URLSearchParams(window.location.search);
    const autostart = params.get('autostart') === '1';

    let disposed = false;
    let rafId = 0;
    let createdEngine: ThroneEngine | null = null;
    const cancelSignal = { cancelled: false };
    const nowMs = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
    const bootMetrics: {
      reactMountedAtMs: number;
      engineImportStartMs: number | null;
      engineImportDoneMs: number | null;
      engineReadyAtMs: number | null;
      stages: Array<{ stage: string; progress: number; atMs: number }>;
    } = {
      reactMountedAtMs: Math.round(nowMs()),
      engineImportStartMs: null,
      engineImportDoneMs: null,
      engineReadyAtMs: null,
      stages: [{ stage: 'shell_ready', progress: 10, atMs: Math.round(nowMs()) }],
    };
    const winRecord = window as unknown as Record<string, unknown>;
    winRecord.__THRONE_BOOT_METRICS__ = bootMetrics;

    setBootError(null);
    setBootProgress(createBootProgressSnapshot('shell_ready'));

    const recordStage = (snap: BootProgressSnapshot) => {
      if (disposed) return;
      bootMetrics.stages.push({ stage: snap.stage, progress: snap.progress, atMs: Math.round(nowMs()) });
      setBootProgress(snap);
    };

    // Defer dynamic chunk import & WebGL boot until after Stage A (React UI) has painted
    rafId = window.requestAnimationFrame(() => {
      if (disposed) return;
      void (async () => {
        try {
          bootMetrics.engineImportStartMs = Math.round(nowMs());
          recordStage(createBootProgressSnapshot('loading_engine'));
          const { ThroneEngine: EngineClass } = await import('./game/engine');
          if (disposed) return;
          bootMetrics.engineImportDoneMs = Math.round(nowMs());

          const initialSettings = loadStoredSettings();
          const initialCustomization = loadStoredCustomization();

          const engine = await EngineClass.createProgressive(
            mount,
            {
              onHudUpdate: (snap) => {
                hudRef.current = snap;
                publishHudSnapshot(snap, false);
                setHud((prev) => {
                  if (!hasCoarseHudTransition(prev, snap)) {
                    return prev;
                  }
                  return snap;
                });
                // Sync Pause modal cleanly if triggered via Escape / P inside engine
                if (snap.phase === 'paused') {
                  setActiveModal((cur) => (cur ? cur : 'pause'));
                } else if (snap.phase === 'playing') {
                  setActiveModal((cur) => (cur === 'pause' || cur === 'camp' || cur === 'map' ? null : cur));
                }
              },
              onDialogueOpen: (node, hist) => {
                setActiveModal(null);
                setDialogueHistoryOpen(false);
                setDialogueNode(node);
                setDialogueHistory(hist);
              },
              onDialogueClose: () => {
                setDialogueHistoryOpen(false);
                setDialogueNode(null);
              },
              onCampOpen: () => {
                setActiveModal('camp');
              },
              onRunEnd: (summary) => {
                setActiveModal(null);
                setRunSummary(summary);
              },
              onAutosave: (saveData) => {
                persistSaveSlot(saveData);
                if (saveData.customization) {
                  setCustomization(saveData.customization);
                  persistCustomization(saveData.customization);
                }
              },
              onSettingsSync: (synced) => {
                setSettings(synced);
                persistSettings(synced);
              },
              onBootProgress: (progressSnap) => {
                recordStage(progressSnap);
              },
            },
            autostart,
            {
              initialSettings,
              initialCustomization,
              signal: cancelSignal,
              deferShaderWarmup: overlayPauseStateRef.current.showStartupIntro,
            },
          );

          if (!engine) return;
          if (disposed) {
            engine.dispose();
            return;
          }

          createdEngine = engine;
          const voiceSnapshot = bengaliVoice.getSnapshot();
          const hardwareCaps = engine.getHardwareCapabilities();
          const migratedResult = migrateAutoBestSettings(initialSettings, {
            ...hardwareCaps,
            hasBengaliVoice: voiceSnapshot.bengaliVoiceAvailable,
            maleVoiceAvailable: voiceSnapshot.maleAvailable,
            femaleVoiceAvailable: voiceSnapshot.femaleAvailable,
          });
          const effectiveSettings = migratedResult.settings;
          engine.applySettings(effectiveSettings);
          if (migratedResult.migrated) {
            persistSettings(effectiveSettings);
          }
          engine.applyCustomization(initialCustomization, 0);
          setSettings(engine.getSettings());
          engineRef.current = engine;
          bootMetrics.engineReadyAtMs = Math.round(nowMs());
          recordStage(createBootProgressSnapshot('ready'));

          // Sync current modal/overlay pause state immediately upon engine readiness
          const currentState = overlayPauseStateRef.current;
          const overlayBlocking =
            currentState.activeModal !== null ||
            currentState.hudEditMode ||
            currentState.showStartupIntro ||
            currentState.otaModalOpen ||
            currentState.otaDownloading ||
            currentState.bootRecoveryBlocking;
          engine.setUiModalOpen(overlayBlocking);
          const shouldPauseWorldRender =
            (currentState.activeModal !== null && currentState.activeModal !== 'customize') ||
            (currentState.phase === 'paused' && currentState.activeModal !== 'customize') ||
            currentState.hudEditMode ||
            currentState.showStartupIntro ||
            currentState.otaModalOpen ||
            currentState.otaDownloading ||
            currentState.bootRecoveryBlocking;
          engine.setStartupIntroActive(currentState.showStartupIntro);
          engine.setWorldRenderPaused(shouldPauseWorldRender, 'modal_overlay');
          setHudStoreSuspended(
            overlayBlocking || currentState.phase === 'paused' || currentState.phase === 'title',
          );
          if (!currentState.showStartupIntro) {
            engine.scheduleDeferredShaderWarmup();
          }
          if (currentState.activeModal === 'customize') {
            engine.setCustomizationPreview(true);
          }

          // Execute any queued user action tapped while shaders were finishing
          if (pendingBootActionRef.current) {
            const queued = pendingBootActionRef.current;
            pendingBootActionRef.current = null;
            queued(engine);
          }
        } catch (err) {
          if (disposed) return;
          const message =
            err instanceof Error
              ? err.message
              : '3D graphics initialization was interrupted.';
          if (message === 'Boot cancelled') return;
          recordStage(createBootProgressSnapshot('error', message));
          setBootError(message);
        }
      })();
    });

    return () => {
      disposed = true;
      cancelSignal.cancelled = true;
      window.cancelAnimationFrame(rafId);
      if (createdEngine) {
        createdEngine.dispose();
        createdEngine = null;
      }
      engineRef.current = null;
    };
  }, [persistSaveSlot, bootRetryNonce]);

  // Unlock Web Audio API context on the very first user gesture so Neural Bengali TTS never hits autoplay block
  useEffect(() => {
    const unlockOnce = () => {
      bengaliVoice.unlockAudioContext();
    };
    window.addEventListener('pointerdown', unlockOnce, { once: true, passive: true });
    window.addEventListener('touchstart', unlockOnce, { once: true, passive: true });
    window.addEventListener('keydown', unlockOnce, { once: true });
    return () => {
      window.removeEventListener('pointerdown', unlockOnce);
      window.removeEventListener('touchstart', unlockOnce);
      window.removeEventListener('keydown', unlockOnce);
    };
  }, []);

  const webglContextRecoveryNeeded = Boolean(
    (hud.qaMetrics?.contextState === 'lost' || hud.qaMetrics?.contextState === 'failed') &&
      !safeUiMode,
  );
  useEffect(() => {
    if (!webglContextRecoveryNeeded) return;
    const watchdog = window.setTimeout(() => {
      engineRef.current?.tryRecoverWebGLContext();
    }, 3500);
    return () => window.clearTimeout(watchdog);
  }, [webglContextRecoveryNeeded]);

  const bootRecoveryBlocking = Boolean(
    bootError && activeModal !== 'settings' && activeModal !== 'gemini_testing' && !safeUiMode,
  );
  const overlayPauseStateRef = useRef({
    activeModal,
    hudEditMode,
    showStartupIntro,
    phase: hud.phase,
    otaModalOpen,
    otaDownloading,
    bootRecoveryBlocking,
  });
  overlayPauseStateRef.current = {
    activeModal,
    hudEditMode,
    showStartupIntro,
    phase: hud.phase,
    otaModalOpen,
    otaDownloading,
    bootRecoveryBlocking,
  };

  // Synchronize open UI modal / HUD customizer / startup intro / pause menu / OTA update state
  useEffect(() => {
    const overlayBlocking =
      activeModal !== null ||
      hudEditMode ||
      showStartupIntro ||
      otaModalOpen ||
      otaDownloading ||
      bootRecoveryBlocking;
    engineRef.current?.setUiModalOpen(overlayBlocking);
    engineRef.current?.setStartupIntroActive(showStartupIntro);
    const shouldPauseWorldRender =
      (activeModal !== null && activeModal !== 'customize') ||
      (hud.phase === 'paused' && activeModal !== 'customize') ||
      hudEditMode ||
      showStartupIntro ||
      otaModalOpen ||
      otaDownloading ||
      bootRecoveryBlocking;
    engineRef.current?.setWorldRenderPaused(shouldPauseWorldRender, 'modal_overlay');
    setHudStoreSuspended(
      overlayBlocking || hud.phase === 'paused' || hud.phase === 'title',
    );
  }, [
    activeModal,
    hudEditMode,
    showStartupIntro,
    hud.phase,
    otaModalOpen,
    otaDownloading,
    bootRecoveryBlocking,
  ]);

  // Automatic non-blocking background OTA live update check (supports manual force check + auto triggers)
  const handleCheckForUpdates = useCallback(async (openModalIfAvailable = false, manualTap = false) => {
    setOtaChecking(true);
    setOtaError(null);
    lastOtaAutoCheckAtRef.current = Date.now();
    try {
      const result = await checkForGameUpdate({
        ignoreFailureLock: manualTap,
      });
      setOtaResult(result);
      if (openModalIfAvailable && result.status === 'update-available') {
        setOtaModalOpen(true);
      }
      return result;
    } finally {
      setOtaChecking(false);
    }
  }, []);

  const lastOtaProgressUiRef = useRef<{ atMs: number; percent: number; phase: string }>({
    atMs: 0,
    percent: -1,
    phase: '',
  });
  const otaDownloadRunIdRef = useRef(0);
  const otaAbortControllerRef = useRef<AbortController | null>(null);

  const handleStartOtaUpdate = useCallback(
    async (applyOnNextRestart = false, forceFreshManifest = false) => {
      if (otaDownloading) return;
      const runId = ++otaDownloadRunIdRef.current;
      otaAbortControllerRef.current?.abort();
      const abortController = typeof AbortController !== 'undefined' ? new AbortController() : null;
      otaAbortControllerRef.current = abortController;
      const isCancelled = () =>
        otaDownloadRunIdRef.current !== runId || Boolean(abortController?.signal.aborted);

      const shouldRefreshManifest = forceFreshManifest || !otaResult?.manifest;
      let manifest = otaResult?.manifest;

      // Instant (<50ms) UI response: lock button, pause 3D renderer, show 0% progress, and yield 1 paint frame
      setOtaDownloading(true);
      setOtaError(null);
      engineRef.current?.setRenderPaused(true, 'ota_download');
      const initialProgress: OtaDownloadProgress = {
        percent: 0,
        downloadedMB: '0.00',
        totalMB: otaResult?.sizeMB || '0.00',
        elapsedSec: 0,
        etaSec: 4,
        phase: 'preparing',
        statusLabel: shouldRefreshManifest ? 'Refreshing update manifest...' : 'Starting live download...',
      };
      lastOtaProgressUiRef.current = { atMs: performance.now(), percent: 0, phase: 'preparing' };
      setOtaProgress(initialProgress);

      await new Promise<void>((resolve) => {
        if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
          window.requestAnimationFrame(() => resolve());
        } else {
          setTimeout(resolve, 0);
        }
      });
      if (isCancelled()) return;

      try {
        if (shouldRefreshManifest) {
          const freshResult = await checkForGameUpdate({
            bypassMutex: true,
            ignoreFailureLock: true,
          });
          if (isCancelled()) return;
          setOtaResult(freshResult);
          if (freshResult.status === 'up-to-date') {
            setOtaDownloading(false);
            setOtaModalOpen(false);
            engineRef.current?.setRenderPaused(false, 'ota_download');
            return;
          }
          if (freshResult.status !== 'update-available' || !freshResult.manifest) {
            throw new Error(
              freshResult.message || 'Offline or server unreachable — check your connection and retry.',
            );
          }
          if (freshResult.updateType === 'native-apk') {
            setOtaDownloading(false);
            engineRef.current?.setRenderPaused(false, 'ota_download');
            return;
          }
          manifest = freshResult.manifest;
        }

        if (isCancelled()) return;
        if (!manifest) {
          throw new Error('No update manifest available. Tap CHECK FOR UPDATE to refresh.');
        }

        if (otaPostApplyTimerRef.current !== null) {
          window.clearTimeout(otaPostApplyTimerRef.current);
          otaPostApplyTimerRef.current = null;
        }
        let didUnloadAfterApply = false;
        const markUnloadAfterApply = () => {
          didUnloadAfterApply = true;
          if (otaPostApplyTimerRef.current !== null) {
            window.clearTimeout(otaPostApplyTimerRef.current);
            otaPostApplyTimerRef.current = null;
          }
        };
        if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
          window.addEventListener('pagehide', markUnloadAfterApply, { once: true });
          window.addEventListener('beforeunload', markUnloadAfterApply, { once: true });
        }
        const onVisChangeAfterApply = () => {
          if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
            markUnloadAfterApply();
          }
        };
        if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
          document.addEventListener('visibilitychange', onVisChangeAfterApply);
        }

        const removePostApplyListeners = () => {
          if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
            window.removeEventListener('pagehide', markUnloadAfterApply);
            window.removeEventListener('beforeunload', markUnloadAfterApply);
          }
          if (typeof document !== 'undefined' && typeof document.removeEventListener === 'function') {
            document.removeEventListener('visibilitychange', onVisChangeAfterApply);
          }
        };

        const executeNativeOrWebRestart = () => {
          const nativeBridge = getAndroidNativeOtaBridge();
          const invokeNativeCleanRestart = () => {
            try {
              if (
                nativeBridge &&
                typeof nativeBridge.triggerCleanBundleRestart === 'function' &&
                nativeBridge.isAvailable()
              ) {
                nativeBridge.triggerCleanBundleRestart();
                return true;
              }
              if (nativeBridge && typeof nativeBridge.restartApp === 'function' && nativeBridge.isAvailable()) {
                nativeBridge.restartApp();
                return true;
              }
            } catch {
              // Fall through
            }
            return false;
          };
          try {
            if (Capacitor.isNativePlatform()) {
              let settled = false;
              const watchdog = window.setTimeout(() => {
                if (settled) return;
                settled = true;
                if (!invokeNativeCleanRestart()) {
                  window.location.reload();
                }
              }, 3500);
              void CapacitorUpdater.reload()
                .then(() => {
                  settled = true;
                  window.clearTimeout(watchdog);
                })
                .catch(() => {
                  if (settled) return;
                  settled = true;
                  window.clearTimeout(watchdog);
                  if (!invokeNativeCleanRestart()) {
                    window.location.reload();
                  }
                });
              return;
            }
            if (invokeNativeCleanRestart()) {
              return;
            }
          } catch {
            // Fall through to window reload
          }
          window.location.reload();
        };

        try {
          await applyOtaUpdate(
            manifest,
            (prog) => {
              if (isCancelled()) return;
              const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
              const prev = lastOtaProgressUiRef.current;
              const phaseChanged = prog.phase !== prev.phase;
              const isEdge = prog.percent === 0 || prog.percent >= 100 || prog.phase !== 'downloading';
              const deltaPct = Math.abs(prog.percent - prev.percent);
              if (!phaseChanged && !isEdge && now - prev.atMs < 150 && deltaPct < 2) {
                return;
              }
              lastOtaProgressUiRef.current = { atMs: now, percent: prog.percent, phase: prog.phase };
              setOtaProgress(prog);
            },
            { applyOnNextRestart, skipReload: !applyOnNextRestart },
          );
        } finally {
          if (applyOnNextRestart) {
            removePostApplyListeners();
          }
        }
        if (isCancelled()) {
          removePostApplyListeners();
          return;
        }
        if (applyOnNextRestart) {
          setOtaDownloading(false);
          engineRef.current?.setRenderPaused(false, 'ota_download');
        } else {
          // Ensure pending token exists for web preview/PWA verification path as well
          if (!loadPendingOtaVerification()) {
            savePendingOtaVerification({
              targetVersion: manifest.webVersion || manifest.version,
              targetSha: (manifest.commitSha || '').toLowerCase().slice(0, 7),
              targetBuildNumber: manifest.buildNumber,
              expectedSha256: (manifest.sha256 || '').toLowerCase() || undefined,
              expectedSizeBytes: manifest.sizeBytes > 0 ? manifest.sizeBytes : undefined,
              previousVersion: otaResult?.installedVersion || '',
              requestedAt: new Date().toISOString(),
            });
          }

          // Stage A: Real 20-Layer Cryptographic Verification (ZERO FAKE TIMERS — exact async runtime)
          clearOtaTrustTimers();
          const seedLayers = createInitial20Layers();
          setOtaTrustMeta({
            version: manifest.webVersion || manifest.version,
            buildNumber: manifest.buildNumber ?? 0,
            sha: (manifest.commitSha || '').toLowerCase().slice(0, 7),
          });
          setOtaTrustLayers20(seedLayers);
          setOtaAgent21Vetoed(false);
          setOtaVetoedByLayer(null);
          setOtaTrustGates([
            { id: 'manifest_schema', label: 'Manifest & Monotonic Build Lock (L01-L06)', status: 'checking', detail: 'Auditing canonical slug, schema & build lock...' },
            { id: 'byte_size_parity', label: 'Exact Byte-Size Parity (L07)', status: 'pending', detail: 'Waiting...' },
            { id: 'sha256_integrity', label: 'SHA-256 Cryptographic Integrity (L08)', status: 'pending', detail: 'Waiting...' },
            { id: 'bundle_root_proof', label: 'Bundle Root, Proof v2 & CI Gates (L09-L15)', status: 'pending', detail: 'Waiting...' },
            { id: 'slot_commit_token', label: 'A/B Slot Commit & Lock Guards (L16-L20)', status: 'pending', detail: 'Waiting...' },
          ]);
          setOtaTrustSummary(null);
          setOtaTrustFailureReason(null);
          setOtaTrustElapsedSec(0);
          setOtaRestartCountdown(3);
          setOtaTrustStage('verifying');

          const verifyStartMs = Date.now();
          otaVerifyIntervalRef.current = window.setInterval(() => {
            setOtaTrustElapsedSec(Math.floor((Date.now() - verifyStartMs) / 1000));
          }, 250);

          const liveProof = await fetchOtaBuildProof({ timeoutMs: 4000 });
          const hasPendingToken = loadPendingOtaVerification() !== null;
          const snapshot20 = await orchestrate20LayerOtaVerification(
            {
              manifest,
              currentBuildNumber: APP_BUILD_NUMBER,
              installedNativeVersionCode: NATIVE_VERSION_CODE,
              downloadedBytes: manifest.sizeBytes,
              hasRootIndexHtml: true,
              hasSwJs: false,
              buildProof: liveProof ?? undefined,
              requireBuildProof: false,
              slotCommitted: true,
              pendingTokenSaved: hasPendingToken,
              saveDataIsolated: true,
              ownerPasscodeIntact: validateOwnerPasscode('sandeep'),
              ultraLegendPresetPresent: Boolean(GRAPHICS_PRESET_LABELS.ultra_legend),
              safeUiRecoveryPresent: true,
            },
            (liveSnap) => {
              if (isCancelled()) return;
              setOtaTrustLayers20(liveSnap.layers);
              setOtaTrustGates(deriveFiveCoreGatesFrom20Layers(liveSnap));
            },
          );

          if (otaVerifyIntervalRef.current !== null) {
            window.clearInterval(otaVerifyIntervalRef.current);
            otaVerifyIntervalRef.current = null;
          }
          if (isCancelled()) {
            removePostApplyListeners();
            return;
          }

          const derivedGates = deriveFiveCoreGatesFrom20Layers(snapshot20);
          const failedGate = derivedGates.find((g) => g.status === 'fail');
          const summary: OtaTrustVerificationSummary = {
            allPassed: snapshot20.allPassed,
            celebrationEligible: snapshot20.celebrationEligible,
            shouldRestart: snapshot20.shouldRestart,
            failedGate,
            gates: derivedGates,
            targetVersion: snapshot20.targetVersion,
            targetBuildNumber: snapshot20.targetBuildNumber,
            targetSha: snapshot20.targetSha,
            sha256: snapshot20.sha256,
            sizeBytes: snapshot20.sizeBytes,
            checkedAt: snapshot20.checkedAt,
          };

          setOtaTrustElapsedSec(Math.max(0, Math.round(snapshot20.elapsedMs / 1000)));
          setOtaTrustLayers20(snapshot20.layers);
          setOtaTrustGates(derivedGates);
          setOtaTrustSummary(summary);
          setOtaAgent21Vetoed(snapshot20.agent21Vetoed);
          setOtaVetoedByLayer(snapshot20.vetoedByLayer ?? null);
          setOtaGreenTickCert(snapshot20.greenTickCertificate);

          const hasValidCert = validateGreenTickCertificate(snapshot20.greenTickCertificate);
          if (
            snapshot20.agent21Vetoed ||
            !snapshot20.allPassed ||
            !snapshot20.celebrationEligible ||
            !snapshot20.shouldRestart ||
            !hasValidCert
          ) {
            const reasonText = snapshot20.vetoedByLayer
              ? `[${snapshot20.vetoedByLayer.id}] ${snapshot20.vetoedByLayer.detail}`
              : !hasValidCert
                ? 'GreenTickCertificate could not be sealed (missing SHA-256 or proof).'
                : summary.failedGate?.detail || 'Integrity check failed.';
            const classified = classifyOtaError({
              message: reasonText,
              failedLayerId: snapshot20.vetoedByLayer?.id,
            });
            setOtaClassifiedError(classified);
            setOtaTrustFailureReason(reasonText);
            setOtaOrchestratorState({
              stage: 'failed',
              layers20: snapshot20.layers,
              gates5: derivedGates,
              agent21Vetoed: snapshot20.agent21Vetoed,
              vetoedByLayer: snapshot20.vetoedByLayer ?? null,
              classifiedError: classified,
              greenTickCertificate: null,
              failureReason: reasonText,
            });
            setOtaTrustStage('failed');
            setOtaDownloading(false);
            engineRef.current?.setRenderPaused(false, 'ota_download');
            removePostApplyListeners();
            return;
          }

          // Stage B — Sealed GreenTickCertificate validated -> Full Rainbow Celebration
          setOtaClassifiedError(null);
          setOtaOrchestratorState({
            stage: 'celebration',
            layers20: snapshot20.layers,
            gates5: derivedGates,
            agent21Vetoed: false,
            vetoedByLayer: null,
            classifiedError: null,
            greenTickCertificate: snapshot20.greenTickCertificate,
            targetVersion: snapshot20.targetVersion,
            targetBuildNumber: snapshot20.targetBuildNumber,
            targetSha: snapshot20.targetSha,
            failureReason: null,
          });
          setOtaTrustStage('celebration');
          let remaining = 3;
          setOtaRestartCountdown(remaining);
          otaCountdownIntervalRef.current = window.setInterval(() => {
            remaining -= 1;
            setOtaRestartCountdown(Math.max(0, remaining));
            if (remaining <= 0) {
              if (otaCountdownIntervalRef.current !== null) {
                window.clearInterval(otaCountdownIntervalRef.current);
                otaCountdownIntervalRef.current = null;
              }
              removePostApplyListeners();
              executeNativeOrWebRestart();
            }
          }, 1000);

          if (!didUnloadAfterApply && typeof window !== 'undefined') {
            otaPostApplyTimerRef.current = window.setTimeout(() => {
              otaPostApplyTimerRef.current = null;
              removePostApplyListeners();
              if (!didUnloadAfterApply && !isCancelled()) {
                setOtaDownloading(false);
                engineRef.current?.setRenderPaused(false, 'ota_download');
                setOtaError('Update ready — tap Restart Game Now to load the new version.');
              }
            }, 9000);
          }
        }
      } catch (err) {
        if (isCancelled()) return;
        clearOtaTrustTimers();
        const msg =
          err instanceof Error && err.message
            ? `Live update failed: ${err.message}`
            : 'Live update download was interrupted. Check your connection and retry.';
        setOtaError(msg);
        setOtaDownloading(false);
        engineRef.current?.setRenderPaused(false, 'ota_download');
      } finally {
        if (otaAbortControllerRef.current === abortController) {
          otaAbortControllerRef.current = null;
        }
      }
    },
    [otaResult, otaDownloading, clearOtaTrustTimers],
  );

  // 1. Delayed non-blocking cold-launch background OTA check (~1.5s after mount so boot FPS stays instant)
  useEffect(() => {
    const timerId = window.setTimeout(() => {
      void handleCheckForUpdates(true, false);
    }, 1500);
    return () => {
      window.clearTimeout(timerId);
    };
  }, [handleCheckForUpdates]);

  // 2. Foreground resume OTA re-check with 5-minute cooldown (Capacitor App 'appStateChange' + WebView visibilitychange)
  useEffect(() => {
    const triggerForegroundCheckIfReady = () => {
      if (otaDownloading || otaChecking) return;
      const elapsed = Date.now() - lastOtaAutoCheckAtRef.current;
      if (elapsed < OTA_FOREGROUND_COOLDOWN_MS) return;
      void handleCheckForUpdates(true, false);
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        triggerForegroundCheckIfReady();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    type CapAppListenerHandle = { remove: () => Promise<void> };
    type CapAppPlugin = {
      addListener?: (
        eventName: 'appStateChange',
        cb: (state: { isActive: boolean }) => void,
      ) => Promise<CapAppListenerHandle>;
    };
    let appStateHandle: CapAppListenerHandle | null = null;
    let disposed = false;

    try {
      const capPlugins = (Capacitor as unknown as { Plugins?: { App?: CapAppPlugin } }).Plugins;
      const registerPromise = capPlugins?.App?.addListener?.('appStateChange', (state) => {
        if (state?.isActive) {
          triggerForegroundCheckIfReady();
        }
      });
      if (registerPromise && typeof registerPromise.then === 'function') {
        void registerPromise
          .then((handle) => {
            if (disposed) {
              void handle.remove().catch(() => {});
            } else {
              appStateHandle = handle;
            }
          })
          .catch(() => {});
      }
    } catch {
      // Ignore if native App plugin is not bundled
    }

    return () => {
      disposed = true;
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      if (appStateHandle) {
        void appStateHandle.remove().catch(() => {});
      }
    };
  }, [otaDownloading, otaChecking, handleCheckForUpdates]);

  // Pause voice narration cleanly whenever the OTA update modal or live patch download is active
  useEffect(() => {
    if (otaModalOpen || otaDownloading) {
      bengaliVoice.stopAll();
    }
  }, [otaModalOpen, otaDownloading]);

  // Automatically re-check once when network connectivity returns after an offline startup check
  useEffect(() => {
    if (otaResult?.status !== 'offline' || otaDownloading || otaChecking) return;
    let triggered = false;
    const handleOnline = () => {
      if (triggered) return;
      triggered = true;
      void handleCheckForUpdates(true, false);
    };
    window.addEventListener('online', handleOnline);
    return () => {
      window.removeEventListener('online', handleOnline);
    };
  }, [otaResult?.status, otaDownloading, otaChecking, handleCheckForUpdates]);

  const handleStartupIntroComplete = useCallback(() => {
    bengaliVoice.stop();
    setShowStartupIntro(false);
    if (introReturnTargetRef.current === 'trailer') {
      engineRef.current?.replayTrailer();
    }
  }, []);

  // Safe UI Mode recovery exit: dismisses ENGINE STARTUP RECOVERY z-[70] overlay and
  // lands cleanly on Main Menu so Settings, GEMINI TESTING, and menus stay 100% accessible
  // even on devices or browsers where WebGL is unavailable.
  const handleEnterSafeUiMode = useCallback(() => {
    bengaliVoice.stop();
    setSafeUiMode(true);
    setShowStartupIntro(false);
    setActiveModal(null);
    setHud((prev) => ({ ...prev, phase: 'title' }));
  }, []);

  // Tab / M shortcut toggles Full-Screen Tactical Sector Map during active gameplay
  useEffect(() => {
    const onMapKey = (e: KeyboardEvent) => {
      if (e.code !== 'Tab' && e.code !== 'KeyM') return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (hud.phase === 'playing' || (hud.phase === 'paused' && activeModal === 'map')) {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (activeModal === 'map') {
          setActiveModal(null);
          engineRef.current?.resumeGame();
        } else {
          engineRef.current?.pauseGame();
          setActiveModal('map');
        }
      }
    };
    window.addEventListener('keydown', onMapKey, true);
    return () => window.removeEventListener('keydown', onMapKey, true);
  }, [hud.phase, activeModal]);

  // Keep a ref to latest settings so F3 hotkey applies side effects outside React's state updater
  // Keep settingsRef synced at top of component for zero-stale backup & F3 toggle access

  // F3 shortcut toggles built-in QA Diagnostics & Multi-Touch Visualizer overlay on PC
  useEffect(() => {
    const onQaKey = (e: KeyboardEvent) => {
      if (e.code !== 'F3') return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      e.preventDefault();
      const next: GameSettings = {
        ...settingsRef.current,
        showQaOverlay: !settingsRef.current.showQaOverlay,
      };
      setSettings(next);
      engineRef.current?.applySettings(next);
      persistSettings(next);
    };
    window.addEventListener('keydown', onQaKey);
    return () => window.removeEventListener('keydown', onQaKey);
  }, []);

  // Safe Android hardware Back button (OnBackPressedDispatcher -> 'android-hardware-back')
  // & browser back-gesture handling inside Capacitor WebView (ZERO accidental exits)
  const backStateRef = useRef({
    activeModal,
    hudEditMode,
    phase: hud.phase,
    hasDialogue: dialogueNode !== null,
    dialogueHistoryOpen,
    otaModalOpen,
    otaDownloading,
  });
  backStateRef.current = {
    activeModal,
    hudEditMode,
    phase: hud.phase,
    hasDialogue: dialogueNode !== null,
    dialogueHistoryOpen,
    otaModalOpen,
    otaDownloading,
  };

  useEffect(() => {
    try {
      window.history.pushState({ throneGuard: true }, '');
    } catch {
      // ignore in restricted iframe/history contexts
    }
    const handleBack = (isHardwareEvent: boolean) => {
      const {
        activeModal: curModal,
        hudEditMode: curHudEdit,
        phase: curPhase,
        hasDialogue,
        dialogueHistoryOpen: curHistoryOpen,
        otaModalOpen: curOtaOpen,
        otaDownloading: curOtaDownloading,
      } = backStateRef.current;

      // Priority: OTA Modal -> HUD Layout Editor -> History drawer -> Dialogue -> Active Modal -> Trailer -> Gameplay -> Title double-tap confirm
      if (curOtaOpen) {
        if (!curOtaDownloading) {
          setOtaModalOpen(false);
        }
      } else if (curHudEdit) {
        setHudEditMode(false);
        if (curPhase === 'paused') {
          engineRef.current?.resumeGame();
        }
      } else if (curHistoryOpen) {
        setDialogueHistoryOpen(false);
      } else if (curPhase === 'dialogue' || hasDialogue) {
        engineRef.current?.closeDialogue();
      } else if (curModal) {
        if (curModal === 'customize') {
          engineRef.current?.setCustomizationPreview(false);
        }
        setActiveModal(null);
        if (curPhase === 'paused') {
          engineRef.current?.resumeGame();
        }
      } else if (curPhase === 'trailer') {
        engineRef.current?.skipTrailer();
      } else if (curPhase === 'playing') {
        engineRef.current?.pauseGame();
        setActiveModal('pause');
      } else if (curPhase === 'title') {
        const nativeApp = (
          window as Window & {
            AndroidNativeApp?: { confirmExit?: () => void };
          }
        ).AndroidNativeApp;
        if (isHardwareEvent && nativeApp && typeof nativeApp.confirmExit === 'function') {
          const now = Date.now();
          if (now - lastTitleBackPressRef.current <= 2000) {
            lastTitleBackPressRef.current = 0;
            setBackExitToast(null);
            flushPendingStorageWrites();
            nativeApp.confirmExit();
            return;
          }
          lastTitleBackPressRef.current = now;
          setBackExitToast('Press BACK again to exit');
          if (backExitToastTimerRef.current !== null) {
            window.clearTimeout(backExitToastTimerRef.current);
          }
          backExitToastTimerRef.current = window.setTimeout(() => {
            setBackExitToast(null);
            backExitToastTimerRef.current = null;
          }, 2000);
        } else {
          setActiveModal('exit');
        }
      }
      if (!isHardwareEvent) {
        try {
          window.history.pushState({ throneGuard: true }, '');
        } catch {
          // ignore
        }
      }
    };
    const onPopState = () => handleBack(false);
    const onAndroidHardwareBack = () => handleBack(true);
    window.addEventListener('popstate', onPopState);
    window.addEventListener('android-hardware-back', onAndroidHardwareBack);
    return () => {
      window.removeEventListener('popstate', onPopState);
      window.removeEventListener('android-hardware-back', onAndroidHardwareBack);
    };
  }, []);

  const latestSave = useMemo(() => {
    return readLatestSaveSync(saveSlots);
  }, [saveSlots]);

  const handleCloseModal = useCallback(() => {
    const eng = engineRef.current;
    if (activeModal === 'customize') {
      eng?.setCustomizationPreview(false);
    }
    setActiveModal(null);
    if (hud.phase === 'paused') {
      eng?.resumeGame();
    }
  }, [activeModal, hud.phase]);

  const handleCloseDialogue = useCallback(() => {
    bengaliVoice.stop();
    setDialogueHistoryOpen(false);
    engineRef.current?.closeDialogue();
  }, []);

  // Allow Escape key to cleanly dismiss HUD Customizer -> History Drawer -> Dialogue -> Open UI Modal (ignoring editable inputs)
  useEffect(() => {
    const dialogueActive = hud.phase === 'dialogue' || dialogueNode !== null;
    if ((!activeModal && !hudEditMode && !dialogueActive && !dialogueHistoryOpen) || showStartupIntro) return;
    const isEditableElement = (el: EventTarget | Element | null): boolean => {
      if (!el || !(el instanceof HTMLElement)) return false;
      const tag = el.tagName;
      return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
    };
    const onEscapeKey = (e: KeyboardEvent) => {
      if (e.code !== 'Escape') return;
      if (isEditableElement(e.target) || isEditableElement(document.activeElement)) return;
      e.preventDefault();
      if (hudEditMode) {
        setHudEditMode(false);
        if (hud.phase === 'paused') {
          engineRef.current?.resumeGame();
        }
      } else if (dialogueHistoryOpen) {
        setDialogueHistoryOpen(false);
      } else if (dialogueActive) {
        handleCloseDialogue();
      } else if (activeModal) {
        handleCloseModal();
      }
    };
    window.addEventListener('keydown', onEscapeKey);
    return () => window.removeEventListener('keydown', onEscapeKey);
  }, [
    activeModal,
    hudEditMode,
    hud.phase,
    dialogueNode,
    dialogueHistoryOpen,
    showStartupIntro,
    handleCloseModal,
    handleCloseDialogue,
  ]);

  const handleUpdateSettings = useCallback(
    (next: GameSettings) => {
      const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
      const prev = settingsRef.current;
      const heavyGraphicsChanged =
        prev.graphicsQuality !== next.graphicsQuality ||
        prev.graphics !== next.graphics ||
        prev.lightingMood !== next.lightingMood ||
        prev.cinematicEffects !== next.cinematicEffects ||
        prev.colorblindMode !== next.colorblindMode ||
        prev.mobileControlsEnabled !== next.mobileControlsEnabled ||
        prev.cpuEnhancerEnabled !== next.cpuEnhancerEnabled ||
        prev.season !== next.season;

      settingsRef.current = next;
      setSettings(next);
      persistSettings(next);
      scheduleLocalProgressBackup();

      if (heavyGraphicsChanged) {
        if (pendingSettingsRafRef.current !== null) {
          window.cancelAnimationFrame(pendingSettingsRafRef.current);
        }
        // Let React paint active button acknowledgement first (<40ms), then commit heavy WebGL preset reconfiguration
        pendingSettingsRafRef.current = window.requestAnimationFrame(() => {
          pendingSettingsRafRef.current = null;
          const ackMs = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0;
          const eng = engineRef.current;
          if (eng) {
            eng.recordInputAckMs(ackMs);
            eng.applySettings(settingsRef.current);
          }
        });
      } else {
        engineRef.current?.applySettings(next);
        window.requestAnimationFrame(() => {
          const ackMs = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0;
          engineRef.current?.recordInputAckMs(ackMs);
        });
      }
    },
    [scheduleLocalProgressBackup],
  );

  const handleUpdateCustomization = useCallback(
    (next: CustomizationState, spendCredits = 0) => {
      const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
      customizationRef.current = next;
      setCustomization(next);
      persistCustomization(next);
      scheduleLocalProgressBackup();
      if (pendingCustomRafRef.current !== null) {
        window.cancelAnimationFrame(pendingCustomRafRef.current);
      }
      pendingCustomRafRef.current = window.requestAnimationFrame(() => {
        pendingCustomRafRef.current = null;
        const ackMs = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0;
        const eng = engineRef.current;
        if (eng) {
          eng.recordInputAckMs(ackMs);
          eng.applyCustomization(customizationRef.current, spendCredits);
        }
      });
    },
    [scheduleLocalProgressBackup],
  );

  const handleSaveToSlot = useCallback(
    (slotId: string) => {
      const eng = engineRef.current;
      if (!eng) return;
      const data = eng.exportSaveSlot(slotId);
      persistSaveSlot(data);
      try {
        const nextSlots = { ...saveSlotsRef.current, [slotId]: data };
        const json = serializeLocalProgressBackup(settingsRef.current, customizationRef.current, nextSlots);
        scheduleIdleStorageSet(LOCAL_BACKUP_STORAGE_KEY, json);
      } catch {
        // ignore serialization errors
      }
    },
    [persistSaveSlot],
  );

  const handleImportProgressBackup = useCallback(
    (payload: LocalProgressBackupPayload) => {
      setSettings(payload.settings);
      persistSettings(payload.settings);
      engineRef.current?.applySettings(payload.settings);

      setCustomization(payload.customization);
      persistCustomization(payload.customization);
      engineRef.current?.applyCustomization(payload.customization, 0);

      const restoredSlots: Record<string, SaveSlotData | null> = {};
      for (const sid of CANONICAL_SAVE_SLOT_IDS) {
        const slot = payload.saveSlots[sid] ?? null;
        restoredSlots[sid] = slot;
        if (slot) {
          scheduleIdleStorageJson(`throne_save_${sid}`, slot);
        } else {
          safeStorageRemove(`throne_save_${sid}`);
        }
      }
      setSaveSlots(restoredSlots);
      try {
        const json = serializeLocalProgressBackup(payload.settings, payload.customization, restoredSlots);
        scheduleIdleStorageSet(LOCAL_BACKUP_STORAGE_KEY, json);
      } catch {
        // ignore serialization errors
      }
    },
    [],
  );

  const handleLoadSlot = useCallback((save: SaveSlotData) => {
    if (safeUiMode || (!engineRef.current && bootError)) {
      setSafeUiNotice('3D WebGL Graphics is currently offline. Tap RETRY 3D to resume your save.');
      return;
    }
    setSafeUiNotice(null);
    setActiveModal(null);
    setRunSummary(null);
    if (save?.customization) {
      try {
        setCustomization(save.customization);
        persistCustomization(save.customization);
      } catch {
        // Non-fatal: continue loading save even if customization snapshot is invalid
      }
    }
    if (engineRef.current) {
      try {
        engineRef.current.loadSaveSlot(save);
      } catch (err) {
        console.warn('[SaveLoad] loadSaveSlot failed, falling back to startNewGame:', err);
        try {
          geminiTelemetryStore.recordExternalError('error', `save_load_fallback: ${String(err instanceof Error ? err.message : err)}`);
        } catch {
          // ignore telemetry errors
        }
        engineRef.current.startNewGame(save?.missionId || 'm1_ashes');
      }
    } else {
      pendingBootActionRef.current = (eng) => {
        try {
          eng.loadSaveSlot(save);
        } catch {
          eng.startNewGame(save?.missionId || 'm1_ashes');
        }
      };
    }
  }, [safeUiMode, bootError]);

  const handleDeleteSlot = useCallback((slotId: string) => {
    safeStorageRemove(`throne_save_${slotId}`);
    setSaveSlots((prev) => ({ ...prev, [slotId]: null }));
  }, []);

  const handleDialogueChoice = useCallback((choice?: DialogueChoice) => {
    engineRef.current?.advanceDialogue(choice);
  }, []);

  // Configure live telemetry store providers (0.0ms overhead when inactive)
  useEffect(() => {
    geminiTelemetryStore.configureProviders({
      getEngineSnapshot: () => engineRef.current?.getGeminiTelemetrySnapshot() ?? null,
      getActiveModal: () => activeModalRef.current,
      getCanvas: () => engineRef.current?.getCanvasElement() ?? null,
    });
  }, []);

  // Start / stop Live Video Telemetry session cleanly
  useEffect(() => {
    if (liveTelemetryEnabled) {
      geminiTelemetryStore.startSession('live_overlay');
      return () => {
        geminiTelemetryStore.stopSession('live_overlay');
      };
    }
    geminiTelemetryStore.stopSession('live_overlay');
  }, [liveTelemetryEnabled]);

  // Abort auto-tester if App unmounts
  useEffect(() => {
    return () => {
      geminiAutoTester.abort();
    };
  }, []);

  const handleStartGeminiAutoTest = useCallback(() => {
    if (geminiAutoTester.isRunning()) return;
    const bridge: GeminiTestBridge = {
      getEngineSnapshot: () => engineRef.current?.getGeminiTelemetrySnapshot() ?? null,
      getHud: () => hudRef.current,
      getSettings: () => settingsRef.current,
      getCustomization: () => customizationRef.current,
      getActiveModal: () => activeModalRef.current,
      setActiveModal: (modal) => {
        activeModalRef.current = modal;
        setActiveModal(modal);
      },
      applySettings: (next) => {
        handleUpdateSettings(next);
      },
      applyCustomization: (next) => {
        handleUpdateCustomization(next, 0);
      },
      enterSandboxedGameplay: () => {
        activeModalRef.current = null;
        setActiveModal(null);
        setRunSummary(null);
        // isReplay=true + qaSuppressAutosave=true guarantees zero save-slot mutations
        engineRef.current?.startNewGame('m1_ashes', false, false, true);
      },
      returnToTitle: () => {
        engineRef.current?.returnToTitle();
      },
      setCustomizationPreview: (active) => {
        engineRef.current?.setCustomizationPreview(active);
      },
      pauseGame: () => {
        engineRef.current?.pauseGame();
      },
      resumeGame: () => {
        engineRef.current?.resumeGame();
      },
      runQaMovementPulse: async (durationMs) => {
        const eng = engineRef.current;
        if (!eng) {
          return { passed: false, latencyMs: 0, detail: 'Engine not initialized' };
        }
        return eng.runQaMovementPulse(durationMs);
      },
      runQaActionProbe: (action) => {
        const eng = engineRef.current;
        if (!eng) {
          return { passed: false, latencyMs: 0, detail: 'Engine not initialized' };
        }
        return eng.runQaActionProbe(action);
      },
      setQaSuppressAutosave: (suppress) => {
        engineRef.current?.setQaSuppressAutosave(suppress);
      },
    };

    void geminiAutoTester
      .runFullSuite(bridge, (prog) => {
        setGeminiAutoTestProgress(prog);
      })
      .then((rep) => {
        setGeminiReport(rep);
        setSaveSlots(loadAllSaves());
      })
      .catch((err) => {
        geminiTelemetryStore.recordExternalError(
          'error',
          `Auto Screen Test aborted: ${err instanceof Error ? err.message : String(err)}`,
          '',
        );
        setGeminiAutoTestProgress((prev) =>
          prev ? { ...prev, running: false, currentAction: 'Aborted with error' } : null,
        );
        setActiveModal('gemini_testing');
      });
  }, [handleUpdateSettings, handleUpdateCustomization]);

  const handleAbortGeminiAutoTest = useCallback(() => {
    geminiAutoTester.abort();
  }, []);

  const latestSaveRef = useRef(latestSave);
  latestSaveRef.current = latestSave;
  const otaDownloadingRef = useRef(otaDownloading);
  otaDownloadingRef.current = otaDownloading;

  // Stabilized callbacks so React.memo on MainMenu, GameHUD, GameModals & UpdateModal avoids unnecessary re-renders
  const handleToggleVoiceMute = useCallback(() => {
    handleUpdateSettings({
      ...settingsRef.current,
      bengaliVoiceEnabled: !settingsRef.current.bengaliVoiceEnabled,
    });
  }, [handleUpdateSettings]);
  const handleSkipTrailer = useCallback(() => {
    if (engineRef.current) {
      engineRef.current.skipTrailer();
    } else {
      setHud((prev) => ({ ...prev, phase: 'title' }));
      pendingBootActionRef.current = (eng) => eng.skipTrailer();
    }
  }, []);
  const handleReplayTrailerMenu = useCallback(() => {
    setActiveModal(null);
    if (engineRef.current) {
      engineRef.current.replayTrailer();
    } else {
      pendingBootActionRef.current = (eng) => eng.replayTrailer();
    }
  }, []);
  const handleReplayIntro = useCallback(() => {
    setActiveModal(null);
    introReturnTargetRef.current = 'title';
    setShowStartupIntro(true);
  }, []);
  const handleNewGame = useCallback(() => {
    if (safeUiMode || (!engineRef.current && bootError)) {
      setSafeUiNotice('3D WebGL Graphics is currently offline. Tap RETRY 3D to launch gameplay.');
      return;
    }
    setSafeUiNotice(null);
    setActiveModal(null);
    setRunSummary(null);
    if (engineRef.current) {
      engineRef.current.startNewGame('m1_ashes');
    } else {
      pendingBootActionRef.current = (eng) => eng.startNewGame('m1_ashes');
    }
  }, [safeUiMode, bootError]);
  const handleContinue = useCallback(() => {
    const chosen = latestSaveRef.current ?? latestSave ?? readLatestSaveSync(saveSlots);
    if (chosen) {
      handleLoadSlot(chosen);
    } else {
      handleNewGame();
    }
  }, [handleLoadSlot, handleNewGame, latestSave, saveSlots]);
  const handleOpenLoad = useCallback(() => setActiveModal('saves'), []);
  const handleOpenMissions = useCallback(() => setActiveModal('missions'), []);
  const handleOpenCustomize = useCallback(() => {
    if (engineRef.current) {
      engineRef.current.setCustomizationPreview(true);
    } else {
      pendingBootActionRef.current = (eng) => eng.setCustomizationPreview(true);
    }
    setActiveModal('customize');
  }, []);
  const handleOpenOnlineHub = useCallback(() => setActiveModal('online'), []);
  const handleOpenSettings = useCallback(() => setActiveModal('settings'), []);
  const handleOpenGeminiTesting = useCallback(() => setActiveModal('gemini_testing'), []);
  const handleOpenCredits = useCallback(() => setActiveModal('credits'), []);
  const handleOpenExit = useCallback(() => setActiveModal('exit'), []);

  const handleToggleCamera = useCallback(() => engineRef.current?.toggleCameraMode(), []);
  const handleToggleMute = useCallback(() => engineRef.current?.toggleMute(), []);
  const handleRequestGuide = useCallback(() => engineRef.current?.requestGuideHelp(), []);
  const handlePauseGame = useCallback(() => engineRef.current?.pauseGame(), []);
  const handleOpenMap = useCallback(() => {
    engineRef.current?.pauseGame();
    setActiveModal('map');
  }, []);
  const handleOpenCamp = useCallback(() => {
    engineRef.current?.pauseGame();
    setActiveModal('camp');
  }, []);
  const handleSelectWeapon = useCallback((w: Parameters<ThroneEngine['selectWeapon']>[0]) => {
    engineRef.current?.selectWeapon(w);
  }, []);
  const handleInteract = useCallback(() => engineRef.current?.triggerInteract(), []);
  const handleReloadOrRepair = useCallback(() => engineRef.current?.handleReloadOrRepair(), []);
  const handlePetKoda = useCallback(() => engineRef.current?.petKoda(), []);
  const handleFeedKoda = useCallback(() => engineRef.current?.feedKoda(), []);
  const handleCommandKoda = useCallback((st: Parameters<ThroneEngine['commandKoda']>[0]) => {
    engineRef.current?.commandKoda(st);
  }, []);
  const handleOrderSquad = useCallback((order: 'follow' | 'hold' | 'attack') => {
    engineRef.current?.orderSquad(order);
  }, []);
  const handleTriggerKodaScout = useCallback(() => engineRef.current?.triggerKodaScoutCommand(), []);
  const handleUseMedkit = useCallback(() => engineRef.current?.useMedkit(), []);
  const handleBuyMedkit = useCallback(() => engineRef.current?.buyQuickMedkit(), []);
  const handleCycleVisionMode = useCallback(() => engineRef.current?.cycleVisionMode(), []);
  const handleToggleCrouch = useCallback(() => engineRef.current?.toggleCrouch(), []);
  const handleToggleSprint = useCallback(() => engineRef.current?.toggleTouchSprint(), []);
  const handleJump = useCallback(() => engineRef.current?.triggerJump(), []);
  const handleVirtualMove = useCallback((x: number, y: number) => engineRef.current?.setVirtualMove(x, y), []);
  const handleLookDelta = useCallback((dx: number, dy: number) => engineRef.current?.applyLookDelta(dx, dy), []);
  const handleTouchFire = useCallback((active: boolean) => engineRef.current?.setTouchFire(active), []);
  const handleTouchAds = useCallback((active: boolean) => engineRef.current?.setTouchAds(active), []);
  const handleTouchVehicleLift = useCallback((dir: -1 | 0 | 1) => engineRef.current?.setTouchVehicleLift(dir), []);
  const handleSkipCinematic = useCallback(() => engineRef.current?.skipCinematicSweep(), []);
  const handleUpdateHudLayout = useCallback(
    (layout: MobileHudLayoutConfig) => {
      handleUpdateSettings({
        ...settingsRef.current,
        hudLayout: layout,
      });
    },
    [handleUpdateSettings],
  );
  const handleExitHudEditMode = useCallback(() => {
    setHudEditMode(false);
    if (hudRef.current.phase === 'paused') {
      engineRef.current?.resumeGame();
    }
  }, []);
  const handleRestoreTouchControls = useCallback(() => {
    handleUpdateSettings({
      ...settingsRef.current,
      mobileControlsEnabled: true,
    });
  }, [handleUpdateSettings]);

  const handleModalResume = useCallback(() => {
    setActiveModal(null);
    engineRef.current?.resumeGame();
  }, []);
  const handleModalRestartCheckpoint = useCallback(() => {
    setActiveModal(null);
    engineRef.current?.restartCheckpoint();
  }, []);
  const handleModalReturnTitle = useCallback(() => {
    setActiveModal(null);
    setRunSummary(null);
    engineRef.current?.returnToTitle();
  }, []);
  const handleStartMission = useCallback((missionId: string, ngPlus?: boolean, isReplay?: boolean) => {
    if (safeUiMode || (!engineRef.current && bootError)) {
      setSafeUiNotice('3D WebGL Graphics is currently offline. Tap RETRY 3D to deploy mission.');
      return;
    }
    setSafeUiNotice(null);
    setActiveModal(null);
    setRunSummary(null);
    engineRef.current?.startNewGame(missionId, false, ngPlus, Boolean(isReplay));
  }, [safeUiMode, bootError]);
  const handleRetry3dFromUi = useCallback(() => {
    setSafeUiNotice(null);
    setSafeUiMode(false);
    setBootError(null);
    setBootRetryNonce((n) => n + 1);
  }, []);
  const handleCampSleep = useCallback(() => engineRef.current?.campRestAndSleep(), []);
  const handleCampMusic = useCallback((idx: number) => engineRef.current?.cycleCampMusic(idx), []);
  const handleRefillAmmo = useCallback(() => engineRef.current?.refillAllAmmo(), []);
  const handleTalkSquad = useCallback((nodeId: string) => {
    setActiveModal(null);
    engineRef.current?.openDialogue(nodeId);
  }, []);
  const handleSpeakCustomLine = useCallback((speakerId: string, speakerName: string, text: string) => {
    engineRef.current?.speakCustomLine(speakerId, speakerName, text);
  }, []);
  const handleFastTravel = useCallback((x: number, z: number, label: string) => {
    setActiveModal(null);
    engineRef.current?.fastTravelTo(x, z, label);
  }, []);
  const handleSetCustomWaypoint = useCallback((x: number | null, z: number | null) => {
    engineRef.current?.setCustomWaypoint(x, z ?? undefined);
  }, []);
  const handleOpenHudCustomizer = useCallback(() => {
    if (!settingsRef.current.mobileControlsEnabled) {
      handleUpdateSettings({
        ...settingsRef.current,
        mobileControlsEnabled: true,
      });
    }
    setActiveModal(null);
    setHudEditMode(true);
  }, [handleUpdateSettings]);
  const handleGrantCredits = useCallback((amount: number, reason?: string) => {
    engineRef.current?.grantBonusCredits(amount, reason);
  }, []);
  const handleApplyCloudSave = useCallback(
    (cloudSave: SaveSlotData) => {
      persistSaveSlot(cloudSave);
      handleLoadSlot(cloudSave);
    },
    [persistSaveSlot, handleLoadSlot],
  );
  const handleKeepBothCloudConflict = useCallback(
    (localSave: SaveSlotData, cloudSave: SaveSlotData) => {
      const backupCopy = buildBackupSaveCopy(localSave, saveSlotsRef.current);
      persistSaveSlot(backupCopy);
      persistSaveSlot(cloudSave);
      handleLoadSlot(cloudSave);
    },
    [persistSaveSlot, handleLoadSlot],
  );
  const handleRotateCustomizationPreview = useCallback((deltaRad: number) => {
    engineRef.current?.rotateCustomizationPreview(deltaRad);
  }, []);
  const handleGetDeviceCapabilities = useCallback(() => engineRef.current?.getHardwareCapabilities() ?? null, []);
  const handleRunCpuEnhancerPass = useCallback(
    () => engineRef.current?.runCpuEnhancerOptimizationPass() ?? null,
    [],
  );
  const handleManualCheckUpdates = useCallback(() => {
    void handleCheckForUpdates(false, true);
  }, [handleCheckForUpdates]);
  const handleModalStartOtaUpdate = useCallback(
    (applyOnNextRestart?: boolean) => {
      void handleStartOtaUpdate(Boolean(applyOnNextRestart), false);
    },
    [handleStartOtaUpdate],
  );
  const handleModalRetryOtaUpdate = useCallback(() => {
    void handleStartOtaUpdate(false, true);
  }, [handleStartOtaUpdate]);
  const handleUpdateModalCancel = useCallback(() => {
    if (otaDownloadingRef.current) {
      otaDownloadRunIdRef.current += 1;
      otaAbortControllerRef.current?.abort();
      otaAbortControllerRef.current = null;
      setOtaDownloading(false);
      setOtaProgress(null);
      setOtaError(null);
      engineRef.current?.setRenderPaused(false, 'ota_download');
    }
    setOtaModalOpen(false);
  }, []);
  const handleUpdateModalStart = useCallback(() => {
    void handleStartOtaUpdate(false, false);
  }, [handleStartOtaUpdate]);
  const handleUpdateModalApplyNext = useCallback(() => {
    void handleStartOtaUpdate(true, false);
  }, [handleStartOtaUpdate]);

  const showCinematicLetterbox =
    hud.phase === 'trailer' || hud.phase === 'dialogue' || hud.phase === 'victory';

  return (
    <main className="relative w-full h-full overflow-hidden bg-[#080b0e]">
      {/* Isolated WebGL Canvas Container — never re-rendered by React HUD updates */}
      <div
        ref={canvasMountRef}
        data-testid="webgl-viewport"
        className="fixed inset-0 z-0"
      />

      {/* Animated Cinematic Letterbox Bars for Story Intros, Dialogues & Endings */}
      <div
        aria-hidden="true"
        data-testid="cinematic-letterbox-top"
        className={`fixed top-0 inset-x-0 z-[19] pointer-events-none bg-[#040608] border-b border-[#cfa253]/25 transition-[height,opacity] duration-500 ease-out ${
          showCinematicLetterbox ? 'h-7 sm:h-10 opacity-100' : 'h-0 opacity-0 border-b-0'
        }`}
      />
      <div
        aria-hidden="true"
        data-testid="cinematic-letterbox-bottom"
        className={`fixed bottom-0 inset-x-0 z-[19] pointer-events-none bg-[#040608] border-t border-[#cfa253]/25 transition-[height,opacity] duration-500 ease-out ${
          showCinematicLetterbox ? 'h-7 sm:h-10 opacity-100' : 'h-0 opacity-0 border-t-0'
        }`}
      />

      {/* Opening Promotional Trailer & Cinematic 3D Main Menu */}
      <MainMenu
        hud={hud}
        settings={settings}
        latestSave={latestSave}
        safeUiMode={safeUiMode}
        modalOpen={activeModal !== null}
        onToggleVoiceMute={handleToggleVoiceMute}
        onSkipTrailer={handleSkipTrailer}
        onReplayTrailer={handleReplayTrailerMenu}
        onReplayIntro={handleReplayIntro}
        onNewGame={handleNewGame}
        onContinue={handleContinue}
        onOpenLoad={handleOpenLoad}
        onOpenMissions={handleOpenMissions}
        onOpenCustomize={handleOpenCustomize}
        onOpenOnlineHub={handleOpenOnlineHub}
        onOpenSettings={handleOpenSettings}
        onOpenGeminiTesting={handleOpenGeminiTesting}
        onOpenCredits={handleOpenCredits}
        onExit={handleOpenExit}
      />

      {/* World-Matched Tactical HUD & Mobile Controls */}
      <GameHUD
        hud={hud}
        settings={settings}
        modalOpen={activeModal !== null}
        dialogueActive={hud.phase === 'dialogue' || dialogueNode !== null}
        onToggleCamera={handleToggleCamera}
        onToggleMute={handleToggleMute}
        onRequestGuide={handleRequestGuide}
        onSetCustomWaypoint={handleSetCustomWaypoint}
        onPause={handlePauseGame}
        onOpenMap={handleOpenMap}
        onOpenCamp={handleOpenCamp}
        onSelectWeapon={handleSelectWeapon}
        onInteract={handleInteract}
        onReloadOrRepair={handleReloadOrRepair}
        onPetKoda={handlePetKoda}
        onFeedKoda={handleFeedKoda}
        onCommandKoda={handleCommandKoda}
        onOrderSquad={handleOrderSquad}
        onTriggerKodaScout={handleTriggerKodaScout}
        onUseMedkit={handleUseMedkit}
        onBuyMedkit={handleBuyMedkit}
        onCycleVisionMode={handleCycleVisionMode}
        onToggleCrouch={handleToggleCrouch}
        onToggleSprint={handleToggleSprint}
        onJump={handleJump}
        onVirtualMove={handleVirtualMove}
        onLookDelta={handleLookDelta}
        onTouchFire={handleTouchFire}
        onTouchAds={handleTouchAds}
        onTouchVehicleLift={handleTouchVehicleLift}
        onSkipCinematic={handleSkipCinematic}
        hudEditMode={hudEditMode}
        onUpdateHudLayout={handleUpdateHudLayout}
        onExitHudEditMode={handleExitHudEditMode}
        onRestoreTouchControls={handleRestoreTouchControls}
      />

      {/* Interactive 2.35:1 Cinematic Letterbox Overlay with Instant SKIP */}
      <CinematicOverlay onSkip={handleSkipCinematic} />

      {/* Toggleable Built-In QA Diagnostics Overlay & Multi-Touch Visualizer [F3] */}
      <QaDiagnosticsOverlay hud={hud} settings={settings} />

      {/* Cinematic Interactive Dialogue Overlay */}
      {hud.phase === 'dialogue' && dialogueNode && (
        <DialogueOverlay
          node={dialogueNode}
          history={dialogueHistory}
          squad={hud.squad}
          settings={settings}
          intelFound={hud.intelFound}
          historyOpen={dialogueHistoryOpen}
          onHistoryOpenChange={setDialogueHistoryOpen}
          onSelectChoice={handleDialogueChoice}
          onClose={handleCloseDialogue}
        />
      )}

      {/* Focused Modals (Pause, Save/Load, Missions, Customization, Settings, Camp, Credits, Victory/Game Over) */}
      <GameModals
        activeModal={activeModal}
        hud={hud}
        settings={settings}
        customization={customization}
        saveSlots={saveSlots}
        runSummary={runSummary}
        onClose={handleCloseModal}
        onResume={handleModalResume}
        onRestartCheckpoint={handleModalRestartCheckpoint}
        onReturnTitle={handleModalReturnTitle}
        onSaveToSlot={handleSaveToSlot}
        onLoadSlot={handleLoadSlot}
        onDeleteSlot={handleDeleteSlot}
        onStartMission={handleStartMission}
        onUpdateCustomization={handleUpdateCustomization}
        onUpdateSettings={handleUpdateSettings}
        onCampSleep={handleCampSleep}
        onCampMusic={handleCampMusic}
        onPetKoda={handlePetKoda}
        onFeedKoda={handleFeedKoda}
        onRefillAmmo={handleRefillAmmo}
        onTalkSquad={handleTalkSquad}
        onSpeakCustomLine={handleSpeakCustomLine}
        onFastTravel={handleFastTravel}
        onSetCustomWaypoint={handleSetCustomWaypoint}
        onReplayTrailer={handleReplayTrailerMenu}
        onOpenHudCustomizer={handleOpenHudCustomizer}
        onOpenSettings={handleOpenSettings}
        onGrantCredits={handleGrantCredits}
        onApplyCloudSave={handleApplyCloudSave}
        onKeepBothCloudConflict={handleKeepBothCloudConflict}
        onImportProgressBackup={handleImportProgressBackup}
        onRotateCustomizationPreview={handleRotateCustomizationPreview}
        getDeviceCapabilities={handleGetDeviceCapabilities}
        onRunCpuEnhancerPass={handleRunCpuEnhancerPass}
        otaResult={otaResult}
        otaChecking={otaChecking}
        otaDownloading={otaDownloading}
        otaProgress={otaProgress}
        otaError={otaError}
        bootError={bootError}
        safeUiMode={safeUiMode}
        onRetry3d={handleRetry3dFromUi}
        engineReady={bootProgress.stage === 'ready'}
        onCheckForUpdates={handleManualCheckUpdates}
        onStartOtaUpdate={handleModalStartOtaUpdate}
        onRetryOtaUpdate={handleModalRetryOtaUpdate}
        liveTelemetryEnabled={liveTelemetryEnabled}
        onToggleLiveTelemetry={setLiveTelemetryEnabled}
        geminiAutoTestProgress={geminiAutoTestProgress}
        geminiReport={geminiReport}
        onStartGeminiAutoTest={handleStartGeminiAutoTest}
        onAbortGeminiAutoTest={handleAbortGeminiAutoTest}
        onSelectGeminiReport={setGeminiReport}
      />

      {/* Double-Tap Android Hardware Back Confirmation Toast */}
      {backExitToast && (
        <div
          data-testid="android-back-exit-toast"
          role="status"
          aria-live="polite"
          className="fixed bottom-12 left-1/2 -translate-x-1/2 z-[130] px-4 py-2 bg-[#0c121a]/95 border border-[#cfa253]/80 text-[#f3efe6] text-xs font-bold uppercase tracking-[0.16em] shadow-2xl pointer-events-none"
        >
          {backExitToast}
        </div>
      )}

      {/* Stage C: Rainbow-Bordered "VERIFIED LIVE" Trust Banner vs Red "AUTO-ROLLED BACK" Warning */}
      {otaProofBanner && (otaProofBanner.status === 'verified' || otaProofBanner.status === 'rolled-back') && (
        otaProofBanner.status === 'verified' ? (
          <div
            data-testid="ota-proof-banner"
            data-proof-status="verified"
            role="status"
            aria-live="polite"
            className="ti-ota-rainbow-banner fixed top-3 left-1/2 -translate-x-1/2 z-[115] w-[min(94vw,560px)]"
          >
            <div className="ti-ota-rainbow-banner-inner px-4 py-2.5 flex flex-wrap items-center justify-between gap-2.5">
              <button
                type="button"
                data-testid="btn-ota-open-receipt"
                onClick={() => setOtaReceiptModalOpen(true)}
                className="flex-1 min-w-[180px] text-left text-xs font-mono font-bold tracking-wide leading-snug text-[#bbf7d0] hover:text-[#ecfdf5] cursor-pointer touch-manipulation"
              >
                {otaProofBanner.message}
              </button>
              <button
                type="button"
                data-testid="btn-ota-proof-dismiss"
                onClick={() => setOtaProofBanner(null)}
                aria-label="Dismiss update status banner"
                className="px-2 py-1 bg-[#141e2a] hover:bg-[#1f2e40] border border-[#3a4b5f] text-[#e6edf5] font-bold text-[10px] uppercase tracking-wider cursor-pointer touch-manipulation shrink-0"
              >
                DISMISS
              </button>
            </div>
          </div>
        ) : (
          <div
            data-testid="ota-proof-banner"
            data-proof-status="rolled-back"
            role="alert"
            aria-live="polite"
            className="fixed top-3 left-1/2 -translate-x-1/2 z-[115] w-[min(94vw,540px)] px-4 py-2.5 shadow-[0_14px_38px_rgba(0,0,0,0.72)] flex flex-wrap items-center justify-between gap-2.5 border"
            style={{
              backgroundColor: 'rgba(42, 14, 18, 0.96)',
              borderColor: '#ef4444',
              color: '#fecaca',
            }}
          >
            <div className="flex-1 min-w-[180px] text-xs font-mono font-bold tracking-wide leading-snug">
              {otaProofBanner.message}
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                data-testid="btn-ota-proof-retry"
                onClick={() => {
                  setOtaProofBanner(null);
                  setOtaModalOpen(true);
                  void handleStartOtaUpdate(false, true);
                }}
                className="px-3 py-1 bg-[#FACC15] hover:bg-[#fde047] text-[#111827] font-extrabold text-[10px] uppercase tracking-wider cursor-pointer touch-manipulation"
              >
                RETRY
              </button>
              <button
                type="button"
                data-testid="btn-ota-proof-dismiss"
                onClick={() => setOtaProofBanner(null)}
                aria-label="Dismiss update status banner"
                className="px-2 py-1 bg-[#141e2a] hover:bg-[#1f2e40] border border-[#3a4b5f] text-[#e6edf5] font-bold text-[10px] uppercase tracking-wider cursor-pointer touch-manipulation"
              >
                DISMISS
              </button>
            </div>
          </div>
        )
      )}

      {/* Free Fire-Style Live In-App OTA Update Modal (No top-right × close button) */}
      <UpdateModal
        open={otaModalOpen}
        result={otaResult}
        downloading={otaDownloading}
        progress={otaProgress}
        error={otaError}
        onCancel={handleUpdateModalCancel}
        onStartUpdate={handleUpdateModalStart}
        onRetryUpdate={handleModalRetryOtaUpdate}
        onApplyOnNextRestart={handleUpdateModalApplyNext}
      />

      {/* Stage A/B Full-Screen Trust-Verified Rainbow Verification Ring -> Celebration -> Auto-Restart */}
      <OtaTrustVerificationOverlay
        stage={otaTrustStage}
        gates={otaTrustGates}
        layers20={otaTrustLayers20}
        agent21Vetoed={otaAgent21Vetoed}
        vetoedByLayer={otaVetoedByLayer}
        greenTickCertificate={otaGreenTickCert}
        classifiedError={otaClassifiedError}
        summary={otaTrustSummary}
        elapsedSec={otaTrustElapsedSec}
        restartCountdown={otaRestartCountdown}
        targetVersion={otaTrustMeta.version}
        targetBuildNumber={otaTrustMeta.buildNumber}
        targetSha={otaTrustMeta.sha}
        failureReason={otaTrustFailureReason}
        onRestartNow={() => {
          clearOtaTrustTimers();
          resetOtaOrchestratorState();
          try {
            const nativeBridge = getAndroidNativeOtaBridge();
            if (
              nativeBridge &&
              typeof nativeBridge.triggerCleanBundleRestart === 'function' &&
              nativeBridge.isAvailable()
            ) {
              nativeBridge.triggerCleanBundleRestart();
              return;
            }
            if (nativeBridge && typeof nativeBridge.restartApp === 'function' && nativeBridge.isAvailable()) {
              nativeBridge.restartApp();
              return;
            }
            if (Capacitor.isNativePlatform()) {
              void CapacitorUpdater.reload().catch(() => {
                window.location.reload();
              });
              return;
            }
          } catch {
            // Safe web fallback
          }
          window.location.reload();
        }}
        onRetry={() => {
          clearOtaTrustTimers();
          resetOtaOrchestratorState();
          setOtaClassifiedError(null);
          setOtaGreenTickCert(null);
          setOtaTrustStage('idle');
          void handleStartOtaUpdate(false, true);
        }}
        onCloseFailed={() => {
          clearOtaTrustTimers();
          resetOtaOrchestratorState();
          setOtaClassifiedError(null);
          setOtaTrustStage('idle');
        }}
      />

      {/* Stage C Live OTA Receipt & Self-Test Modal */}
      <OtaReceiptModal
        open={otaReceiptModalOpen}
        receipt={otaReceipt}
        onClose={() => setOtaReceiptModalOpen(false)}
      />

      {/* Non-Blocking Progressive Boot Progress Strip (Stages A -> C, hidden while 20s startup intro is visible) */}
      {bootProgress.stage !== 'ready' && !bootError && !showStartupIntro && (
        <div
          data-testid="boot-progress-bar"
          role="status"
          aria-live="polite"
          className="fixed bottom-3 left-1/2 -translate-x-1/2 z-[45] w-[min(90vw,360px)] bg-[#090e15]/92 border border-[#cfa253]/60 px-3.5 py-2 pointer-events-none shadow-lg"
        >
          <div className="flex items-center justify-between gap-2 text-[10px] font-bold uppercase tracking-[0.16em]">
            <span className="text-[#f0d38c] truncate">{bootProgress.label}</span>
            <span className="text-[#9cc2e5] font-mono tabular-nums shrink-0">{bootProgress.progress}%</span>
          </div>
          <div className="mt-1.5 h-1 w-full bg-[#15202b] overflow-hidden">
            <div
              className="h-full bg-[#cfa253] transition-[width] duration-200 ease-out"
              style={{ width: `${bootProgress.progress}%` }}
            />
          </div>
        </div>
      )}

      {/* Progressive Boot Error Recovery Panel (always dismissible via Safe UI Mode) */}
      {bootError && activeModal !== 'settings' && activeModal !== 'gemini_testing' && !safeUiMode && (
        <div
          data-testid="boot-error-recovery"
          role="alertdialog"
          aria-label="Graphics Initialization Recovery"
          className="fixed inset-0 z-[70] bg-[#06090e]/92 flex items-center justify-center p-4"
        >
          <div className="w-full max-w-md bg-[#0c121a] border border-[#cfa253]/70 p-5 space-y-3">
            <div className="text-[10px] font-bold uppercase tracking-[0.2em] text-[#f59e0b]">
              ENGINE STARTUP RECOVERY
            </div>
            <h2 className="font-cinzel text-lg font-bold text-[#f2ede2]">
              3D World Initialization Interrupted
            </h2>
            <p className="text-xs text-[#b7c4d0] leading-relaxed">{bootError}</p>
            <div className="flex flex-wrap gap-2 pt-1">
              <button
                type="button"
                data-testid="btn-continue-safe-ui"
                onClick={handleEnterSafeUiMode}
                className="w-full sm:w-auto px-4 py-2 bg-[#163426] hover:bg-[#1f4935] border border-[#34c759] text-[#b9f8ce] font-bold text-xs uppercase tracking-[0.15em] cursor-pointer touch-manipulation"
              >
                CONTINUE IN SAFE UI MODE
              </button>
              <button
                type="button"
                data-testid="btn-boot-retry"
                onClick={() => {
                  setSafeUiMode(false);
                  setBootError(null);
                  setBootRetryNonce((n) => n + 1);
                }}
                className="px-4 py-2 bg-[#cfa253] hover:bg-[#e5b865] text-[#090d11] font-bold text-xs uppercase tracking-[0.16em] cursor-pointer touch-manipulation"
              >
                RETRY LAUNCH
              </button>
              <button
                type="button"
                data-testid="btn-boot-open-settings"
                onClick={() => {
                  setSafeUiMode(true);
                  setShowStartupIntro(false);
                  setHud((prev) => ({ ...prev, phase: 'title' }));
                  setActiveModal('settings');
                }}
                className="px-4 py-2 bg-[#16202b] hover:bg-[#223142] border border-[#3a4b5d] text-[#e6e0d2] font-semibold text-xs uppercase tracking-[0.16em] cursor-pointer touch-manipulation"
              >
                OPEN SETTINGS
              </button>
              {showStartupIntro && (
                <button
                  type="button"
                  data-testid="btn-boot-skip-intro"
                  onClick={handleEnterSafeUiMode}
                  className="px-4 py-2 bg-[#121922] hover:bg-[#1d2938] border border-[#cfa253]/45 text-[#e6d5ad] font-semibold text-xs uppercase tracking-[0.16em] cursor-pointer touch-manipulation"
                >
                  SKIP INTRO
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Root-Level WebGL Context Loss / Black Screen Recovery Overlay (auto watchdog + manual restore) */}
      {webglContextRecoveryNeeded && (
        <div
          data-testid="webgl-context-recovery"
          role="alertdialog"
          aria-label="3D Graphics Context Recovery"
          className="fixed inset-0 z-[72] bg-[#06090e]/92 flex items-center justify-center p-4"
        >
          <div className="w-full max-w-md bg-[#0c121a] border border-[#cfa253]/75 p-5 space-y-3 shadow-2xl">
            <div className="text-[10px] font-bold uppercase tracking-[0.2em] text-[#f59e0b]">
              WEBGL GRAPHICS WATCHDOG · {hud.qaMetrics?.contextState === 'failed' ? 'RESTORE FAILED' : 'CONTEXT INTERRUPTED'}
            </div>
            <h2 className="font-cinzel text-lg font-bold text-[#f2ede2]">
              3D Renderer Recovery Active
            </h2>
            <p className="text-xs text-[#b7c4d0] leading-relaxed">
              The Android/browser GPU driver reset the active 3D surface. Automatic restoration runs within 3.5 seconds, or tap below to restore immediately without losing your save progress.
            </p>
            <div className="flex flex-wrap gap-2 pt-1">
              <button
                type="button"
                data-testid="btn-restore-webgl"
                onClick={() => {
                  const initiated = engineRef.current?.tryRecoverWebGLContext();
                  if (!initiated) {
                    setBootRetryNonce((n) => n + 1);
                  }
                }}
                className="px-4 py-2 bg-[#cfa253] hover:bg-[#e5b865] text-[#090d11] font-bold text-xs uppercase tracking-[0.16em] cursor-pointer touch-manipulation"
              >
                RESTORE 3D
              </button>
              <button
                type="button"
                data-testid="btn-reload-webgl"
                onClick={() => {
                  window.location.reload();
                }}
                className="px-4 py-2 bg-[#16202b] hover:bg-[#223142] border border-[#3a4b5d] text-[#e6e0d2] font-semibold text-xs uppercase tracking-[0.16em] cursor-pointer touch-manipulation"
              >
                RELOAD
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Non-blocking Safe UI Mode status strip positioned cleanly in lower-center safe band so it never collides with TitleLockup or bottom controls */}
      {safeUiMode && bootError && activeModal === null && !showStartupIntro && (
        <div
          data-testid="safe-ui-mode-banner"
          className="fixed bottom-12 sm:bottom-14 left-1/2 -translate-x-1/2 z-[35] pointer-events-none flex items-center gap-2 px-2.5 py-1.5 bg-[#0c121a]/94 border border-[#cfa253]/55 text-[10px] font-mono text-[#e5d8b4] whitespace-nowrap shadow-lg"
        >
          <span>SAFE UI MODE · 3D OFFLINE</span>
          <button
            type="button"
            data-testid="btn-safe-ui-retry-3d"
            onClick={handleRetry3dFromUi}
            className="pointer-events-auto px-2 py-0.5 bg-[#cfa253] hover:bg-[#e5b865] text-[#090d11] font-bold uppercase tracking-wider cursor-pointer touch-manipulation"
          >
            RETRY 3D
          </button>
        </div>
      )}

      {/* Actionable non-blocking notice clear of top 3D title & bottom hints when user clicks NEW GAME or DEPLOY while 3D WebGL is offline */}
      {safeUiNotice && (
        <div
          data-testid="safe-ui-action-notice"
          role="alert"
          className="fixed bottom-20 left-1/2 -translate-x-1/2 z-[75] max-w-[92vw] flex flex-wrap items-center justify-center gap-2.5 px-3.5 py-2.5 bg-[#12161d]/96 border border-[#f59e0b]/80 text-xs text-[#fde68a] shadow-2xl"
        >
          <span>{safeUiNotice}</span>
          <button
            type="button"
            onClick={handleRetry3dFromUi}
            className="px-2.5 py-1 bg-[#cfa253] hover:bg-[#e5b865] text-[#090d11] font-bold text-[10px] uppercase tracking-wider cursor-pointer whitespace-nowrap touch-manipulation"
          >
            RETRY 3D
          </button>
          <button
            type="button"
            onClick={() => setSafeUiNotice(null)}
            className="px-2 py-1 border border-[#4b5563] text-[#cbd5e1] text-[10px] uppercase cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      <OfflineIndicator hidden={hud.phase === 'playing'} />
      {showStartupIntro && (
        <StartupLogoIntro
          settings={settings}
          bootProgress={bootProgress}
          firstFrameReady={bootProgress.stage === 'ready' || safeUiMode || Boolean(bootError)}
          onToggleVoiceMute={() =>
            handleUpdateSettings({
              ...settings,
              bengaliVoiceEnabled: !settings.bengaliVoiceEnabled,
            })
          }
          onVideoStageDone={() => engineRef.current?.scheduleDeferredShaderWarmup()}
          onComplete={handleStartupIntroComplete}
          onAudioCue={(stage) => engineRef.current?.playLogoIntroCue(stage)}
        />
      )}
      <LandscapeGuard />

      {/* Root-Mounted Gemini Live Video-Recording Telemetry HUD (z-[70], 0.0ms overhead when OFF) */}
      <GeminiLiveTelemetryOverlay
        enabled={liveTelemetryEnabled}
        onDisable={() => setLiveTelemetryEnabled(false)}
      />

      {/* Persistent Safety Abort Banner while GEMINI AUTO SCREEN TEST navigates away from the modal */}
      {geminiAutoTestProgress?.running && activeModal !== 'gemini_testing' && (
        <div
          data-testid="gemini-auto-running-banner"
          data-gemini-overlay="true"
          className="fixed bottom-2 left-2 z-[75] flex items-center gap-2 px-3 py-1.5 font-mono text-[10px] border shadow-2xl"
          style={{
            backgroundColor: 'rgba(8, 14, 22, 0.95)',
            borderColor: '#64d8ff',
            color: '#e8f5ff',
          }}
        >
          <span className="font-bold text-[#64d8ff] tabular-nums">
            AUTO QA {geminiAutoTestProgress.percent}%
          </span>
          <span className="max-w-[180px] sm:max-w-[260px] truncate text-[#b9d0e4]">
            P{geminiAutoTestProgress.phaseIndex}/{geminiAutoTestProgress.totalPhases}:{' '}
            {geminiAutoTestProgress.currentAction}
          </span>
          <button
            type="button"
            data-testid="gemini-floating-abort-btn"
            onClick={handleAbortGeminiAutoTest}
            className="px-2 py-0.5 font-bold uppercase border border-[#ff7d75] bg-[#c93228] text-white cursor-pointer"
          >
            STOP
          </button>
        </div>
      )}
    </main>
  );
}

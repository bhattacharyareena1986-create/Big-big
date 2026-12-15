import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DialogueOverlay } from './components/DialogueOverlay';
import { GameHUD, QaDiagnosticsOverlay } from './components/GameHUD';
import { ActiveModalType, GameModals } from './components/GameModals';
import { LandscapeGuard } from './components/LandscapeGuard';
import { MainMenu } from './components/MainMenu';
import { OfflineIndicator } from './components/PWAInstallButton';
import { StartupLogoIntro } from './components/StartupLogoIntro';
import { UpdateModal } from './components/UpdateModal';
import { GeminiLiveTelemetryOverlay } from './components/GeminiLiveTelemetryOverlay';
import {
  geminiTelemetryStore,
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
  applyOtaUpdate,
  checkForGameUpdate,
  clearWebViewCachesOnNativeStartup,
  getActiveInstalledBundleInfo,
  notifyOtaAppReadyOnce,
  OTA_FOREGROUND_COOLDOWN_MS,
  verifyPendingOtaUpdate,
  type OtaCheckResult,
  type OtaDownloadProgress,
  type OtaPostUpdateVerificationResult,
} from './game/otaUpdateService';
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
  serializeLocalProgressBackup,
  validateSaveSlot,
} from './game/rules';
import { normalizeGraphicsSettings } from './game/shaders';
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
  const fallback: CustomizationState = JSON.parse(JSON.stringify(DEFAULT_CUSTOMIZATION));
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
  try {
    localStorage.setItem(CUSTOMIZATION_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore storage quota errors
  }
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

function loadStoredSettings(): GameSettings {
  const isTouch = hasTouchCapability();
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
    if (raw === null) return defaultsWithTouch;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return defaultsWithTouch;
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
    return {
      ...merged,
      ...normalizeGraphicsSettings(merged, isTouch),
    };
  } catch {
    return defaultsWithTouch;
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
  try {
    localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore storage quota errors
  }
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

export default function App() {
  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<ThroneEngine | null>(null);

  const [hud, setHud] = useState<HudSnapshot>(INITIAL_HUD);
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
  const [bootRetryNonce, setBootRetryNonce] = useState(0);
  const [otaResult, setOtaResult] = useState<OtaCheckResult | null>(null);
  const [otaModalOpen, setOtaModalOpen] = useState(false);
  const [otaChecking, setOtaChecking] = useState(false);
  const [otaProofBanner, setOtaProofBanner] = useState<OtaPostUpdateVerificationResult | null>(null);

  const lastOtaAutoCheckAtRef = useRef<number>(0);

  // Explicit React mount signal for the Android 11 boot diagnostic watchdog in index.html
  // + idempotent CapacitorUpdater.notifyAppReady() anti-rollback boot handshake on native Android
  // + native WebView Service Worker/CacheStorage hygiene (0 save-data loss)
  // + real-code post-update cryptographic proof verification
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
    const proof = verifyPendingOtaUpdate();
    if (proof.status === 'verified' || proof.status === 'rolled-back') {
      setOtaProofBanner(proof);
    }
  }, []);
  const [otaDownloading, setOtaDownloading] = useState(false);
  const [otaProgress, setOtaProgress] = useState<OtaDownloadProgress | null>(null);
  const [otaError, setOtaError] = useState<string | null>(null);
  const [liveTelemetryEnabled, setLiveTelemetryEnabled] = useState(false);
  const [geminiAutoTestProgress, setGeminiAutoTestProgress] = useState<GeminiAutoTestProgress | null>(null);
  const [geminiReport, setGeminiReport] = useState<GeminiLiveTestReport | null>(null);
  const introReturnTargetRef = useRef<'trailer' | 'title'>('trailer');
  const pendingBootActionRef = useRef<((eng: ThroneEngine) => void) | null>(null);
  const backupTimerRef = useRef<number | null>(null);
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
      localStorage.setItem(LOCAL_BACKUP_STORAGE_KEY, json);
    } catch {
      // ignore quota errors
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
      if (backupTimerRef.current !== null) {
        flushLocalProgressBackup();
      }
    };
  }, [flushLocalProgressBackup]);

  const persistSaveSlot = useCallback((slot: SaveSlotData) => {
    try {
      localStorage.setItem(`throne_save_${slot.slotId}`, JSON.stringify(slot));
    } catch {
      // Storage full or unavailable
    }
    onlineService.recordLocalSaveForSync(slot);
    setSaveSlots((prev) => ({ ...prev, [slot.slotId]: slot }));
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
                setHud((prev) => {
                  if (
                    prev.phase === 'title' &&
                    prev.phase === snap.phase &&
                    prev.hp === snap.hp &&
                    prev.maxHp === snap.maxHp &&
                    prev.stamina === snap.stamina &&
                    prev.credits === snap.credits &&
                    prev.kills === snap.kills &&
                    prev.score === snap.score &&
                    prev.ammoInMag === snap.ammoInMag &&
                    prev.reserveAmmo === snap.reserveAmmo &&
                    prev.reloading === snap.reloading &&
                    prev.weaponId === snap.weaponId &&
                    prev.alertLevel === snap.alertLevel &&
                    prev.objectiveText === snap.objectiveText &&
                    Math.round(prev.objectiveDistance) === Math.round(snap.objectiveDistance) &&
                    prev.trailerSceneCaption === snap.trailerSceneCaption &&
                    Math.round(prev.trailerProgress * 100) === Math.round(snap.trailerProgress * 100) &&
                    prev.toastMessage === snap.toastMessage &&
                    prev.interactPrompt?.id === snap.interactPrompt?.id &&
                    prev.activeSubtitle?.text === snap.activeSubtitle?.text &&
                    prev.hitmarkerTimer === snap.hitmarkerTimer &&
                    prev.headshotMarkerTimer === snap.headshotMarkerTimer &&
                    prev.damageFlash === snap.damageFlash &&
                    prev.crosshairTargetEnemy === snap.crosshairTargetEnemy &&
                    prev.medkits === snap.medkits &&
                    prev.healingActive === snap.healingActive &&
                    prev.koda.state === snap.koda.state &&
                    prev.koda.bondLevel === snap.koda.bondLevel &&
                    Math.round(prev.qaMetrics?.fps ?? 0) === Math.round(snap.qaMetrics?.fps ?? 0)
                  ) {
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
          engine.setRenderPaused(shouldPauseWorldRender, 'modal_overlay');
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
    engineRef.current?.setRenderPaused(shouldPauseWorldRender, 'modal_overlay');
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

  const handleStartOtaUpdate = useCallback(
    async (applyOnNextRestart = false, forceFreshManifest = false) => {
      if (otaDownloading) return;
      const shouldRefreshManifest = forceFreshManifest || Boolean(otaError) || !otaResult?.manifest;
      let manifest = otaResult?.manifest;

      setOtaDownloading(true);
      setOtaError(null);
      engineRef.current?.setRenderPaused(true, 'ota_download');

      try {
        if (shouldRefreshManifest) {
          setOtaProgress({
            percent: 0,
            downloadedMB: '0.00',
            totalMB: otaResult?.sizeMB || '0.00',
            elapsedSec: 0,
            etaSec: 4,
            phase: 'preparing',
            statusLabel: 'Checking...',
          });
          const freshResult = await checkForGameUpdate({
            bypassMutex: true,
            ignoreFailureLock: true,
          });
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

        if (!manifest) {
          throw new Error('No update manifest available. Tap CHECK FOR UPDATE to refresh.');
        }

        await applyOtaUpdate(
          manifest,
          (prog) => {
            setOtaProgress(prog);
          },
          { applyOnNextRestart },
        );
        if (applyOnNextRestart) {
          setOtaDownloading(false);
          engineRef.current?.setRenderPaused(false, 'ota_download');
        }
      } catch (err) {
        const msg =
          err instanceof Error && err.message
            ? `Live update failed: ${err.message}`
            : 'Live update download was interrupted. Check your connection and retry.';
        setOtaError(msg);
        setOtaDownloading(false);
        engineRef.current?.setRenderPaused(false, 'ota_download');
      }
    },
    [otaResult, otaDownloading, otaError],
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

  // Tab shortcut toggles Full Tactical World Map during active gameplay
  useEffect(() => {
    const onTabKey = (e: KeyboardEvent) => {
      if (e.code !== 'Tab') return;
      if (hud.phase === 'playing' || (hud.phase === 'paused' && activeModal === 'map')) {
        e.preventDefault();
        if (activeModal === 'map') {
          setActiveModal(null);
          engineRef.current?.resumeGame();
        } else {
          engineRef.current?.pauseGame();
          setActiveModal('map');
        }
      }
    };
    window.addEventListener('keydown', onTabKey);
    return () => window.removeEventListener('keydown', onTabKey);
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

  // Safe Android hardware Back button & browser back-gesture handling inside Capacitor WebView
  const backStateRef = useRef({
    activeModal,
    hudEditMode,
    phase: hud.phase,
    hasDialogue: dialogueNode !== null,
    dialogueHistoryOpen,
  });
  backStateRef.current = {
    activeModal,
    hudEditMode,
    phase: hud.phase,
    hasDialogue: dialogueNode !== null,
    dialogueHistoryOpen,
  };

  useEffect(() => {
    try {
      window.history.pushState({ throneGuard: true }, '');
    } catch {
      // ignore in restricted iframe/history contexts
    }
    const handleBack = () => {
      const {
        activeModal: curModal,
        hudEditMode: curHudEdit,
        phase: curPhase,
        hasDialogue,
        dialogueHistoryOpen: curHistoryOpen,
      } = backStateRef.current;
      // Strict V9 Back priority: HUD Layout Editor -> History drawer -> Dialogue -> Active Modal -> Trailer -> Gameplay -> Title
      if (curHudEdit) {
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
        setActiveModal('exit');
      }
      try {
        window.history.pushState({ throneGuard: true }, '');
      } catch {
        // ignore
      }
    };
    window.addEventListener('popstate', handleBack);
    return () => window.removeEventListener('popstate', handleBack);
  }, []);

  const latestSave = useMemo(() => {
    return saveSlots.autosave || saveSlots.slot1 || saveSlots.slot2 || saveSlots.slot3 || null;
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
        const nextSlots = { ...loadAllSaves(), [slotId]: data };
        const json = serializeLocalProgressBackup(settingsRef.current, loadStoredCustomization(), nextSlots);
        localStorage.setItem(LOCAL_BACKUP_STORAGE_KEY, json);
      } catch {
        // ignore quota errors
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
        try {
          if (slot) {
            localStorage.setItem(`throne_save_${sid}`, JSON.stringify(slot));
          } else {
            localStorage.removeItem(`throne_save_${sid}`);
          }
        } catch {
          // ignore storage errors
        }
      }
      setSaveSlots(restoredSlots);
      try {
        const json = serializeLocalProgressBackup(payload.settings, payload.customization, restoredSlots);
        localStorage.setItem(LOCAL_BACKUP_STORAGE_KEY, json);
      } catch {
        // ignore quota errors
      }
    },
    [],
  );

  const handleLoadSlot = useCallback((save: SaveSlotData) => {
    setActiveModal(null);
    setRunSummary(null);
    if (save.customization) {
      setCustomization(save.customization);
      persistCustomization(save.customization);
    }
    engineRef.current?.loadSaveSlot(save);
  }, []);

  const handleDeleteSlot = useCallback((slotId: string) => {
    try {
      localStorage.removeItem(`throne_save_${slotId}`);
    } catch {
      // ignore
    }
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
        onToggleVoiceMute={() =>
          handleUpdateSettings({
            ...settings,
            bengaliVoiceEnabled: !settings.bengaliVoiceEnabled,
          })
        }
        onSkipTrailer={() => {
          if (engineRef.current) {
            engineRef.current.skipTrailer();
          } else {
            setHud((prev) => ({ ...prev, phase: 'title' }));
            pendingBootActionRef.current = (eng) => eng.skipTrailer();
          }
        }}
        onReplayTrailer={() => {
          setActiveModal(null);
          if (engineRef.current) {
            engineRef.current.replayTrailer();
          } else {
            pendingBootActionRef.current = (eng) => eng.replayTrailer();
          }
        }}
        onReplayIntro={() => {
          setActiveModal(null);
          introReturnTargetRef.current = 'title';
          setShowStartupIntro(true);
        }}
        onNewGame={() => {
          setActiveModal(null);
          setRunSummary(null);
          if (engineRef.current) {
            engineRef.current.startNewGame('m1_ashes');
          } else {
            pendingBootActionRef.current = (eng) => eng.startNewGame('m1_ashes');
          }
        }}
        onContinue={() => {
          if (latestSave) handleLoadSlot(latestSave);
        }}
        onOpenLoad={() => setActiveModal('saves')}
        onOpenMissions={() => setActiveModal('missions')}
        onOpenCustomize={() => {
          if (engineRef.current) {
            engineRef.current.setCustomizationPreview(true);
          } else {
            pendingBootActionRef.current = (eng) => eng.setCustomizationPreview(true);
          }
          setActiveModal('customize');
        }}
        onOpenOnlineHub={() => setActiveModal('online')}
        onOpenSettings={() => setActiveModal('settings')}
        onOpenGeminiTesting={() => setActiveModal('gemini_testing')}
        onOpenCredits={() => setActiveModal('credits')}
        onExit={() => setActiveModal('exit')}
      />

      {/* World-Matched Tactical HUD & Mobile Controls */}
      <GameHUD
        hud={hud}
        settings={settings}
        modalOpen={activeModal !== null}
        dialogueActive={hud.phase === 'dialogue' || dialogueNode !== null}
        onToggleCamera={() => engineRef.current?.toggleCameraMode()}
        onToggleMute={() => {
          engineRef.current?.toggleMute();
        }}
        onRequestGuide={() => engineRef.current?.requestGuideHelp()}
        onPause={() => engineRef.current?.pauseGame()}
        onOpenMap={() => {
          engineRef.current?.pauseGame();
          setActiveModal('map');
        }}
        onOpenCamp={() => {
          engineRef.current?.pauseGame();
          setActiveModal('camp');
        }}
        onSelectWeapon={(w) => engineRef.current?.selectWeapon(w)}
        onInteract={() => engineRef.current?.triggerInteract()}
        onReloadOrRepair={() => engineRef.current?.handleReloadOrRepair()}
        onPetKoda={() => engineRef.current?.petKoda()}
        onFeedKoda={() => engineRef.current?.feedKoda()}
        onCommandKoda={(st) => engineRef.current?.commandKoda(st)}
        onOrderSquad={(order) => engineRef.current?.orderSquad(order)}
        onTriggerKodaScout={() => engineRef.current?.triggerKodaScoutCommand()}
        onUseMedkit={() => engineRef.current?.useMedkit()}
        onCycleVisionMode={() => engineRef.current?.cycleVisionMode()}
        onToggleCrouch={() => engineRef.current?.toggleCrouch()}
        onToggleSprint={() => engineRef.current?.toggleTouchSprint()}
        onJump={() => engineRef.current?.triggerJump()}
        onVirtualMove={(x, y) => engineRef.current?.setVirtualMove(x, y)}
        onLookDelta={(dx, dy) => engineRef.current?.applyLookDelta(dx, dy)}
        onTouchFire={(active) => engineRef.current?.setTouchFire(active)}
        onTouchAds={(active) => engineRef.current?.setTouchAds(active)}
        onTouchVehicleLift={(dir) => engineRef.current?.setTouchVehicleLift(dir)}
        onSkipCinematic={() => engineRef.current?.skipCinematicSweep()}
        hudEditMode={hudEditMode}
        onUpdateHudLayout={(layout: MobileHudLayoutConfig) =>
          handleUpdateSettings({
            ...settingsRef.current,
            hudLayout: layout,
          })
        }
        onExitHudEditMode={() => {
          setHudEditMode(false);
          if (hud.phase === 'paused') {
            engineRef.current?.resumeGame();
          }
        }}
        onRestoreTouchControls={() =>
          handleUpdateSettings({
            ...settingsRef.current,
            mobileControlsEnabled: true,
          })
        }
      />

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
        onResume={() => {
          setActiveModal(null);
          engineRef.current?.resumeGame();
        }}
        onRestartCheckpoint={() => {
          setActiveModal(null);
          engineRef.current?.restartCheckpoint();
        }}
        onReturnTitle={() => {
          setActiveModal(null);
          setRunSummary(null);
          engineRef.current?.returnToTitle();
        }}
        onSaveToSlot={handleSaveToSlot}
        onLoadSlot={handleLoadSlot}
        onDeleteSlot={handleDeleteSlot}
        onStartMission={(missionId, ngPlus, isReplay) => {
          setActiveModal(null);
          setRunSummary(null);
          engineRef.current?.startNewGame(missionId, false, ngPlus, Boolean(isReplay));
        }}
        onUpdateCustomization={handleUpdateCustomization}
        onUpdateSettings={handleUpdateSettings}
        onCampSleep={() => engineRef.current?.campRestAndSleep()}
        onCampMusic={(idx) => {
          engineRef.current?.cycleCampMusic(idx);
        }}
        onPetKoda={() => engineRef.current?.petKoda()}
        onFeedKoda={() => engineRef.current?.feedKoda()}
        onRefillAmmo={() => engineRef.current?.refillAllAmmo()}
        onTalkSquad={(nodeId) => {
          setActiveModal(null);
          engineRef.current?.openDialogue(nodeId);
        }}
        onSpeakCustomLine={(speakerId, speakerName, text) => {
          engineRef.current?.speakCustomLine(speakerId, speakerName, text);
        }}
        onFastTravel={(x, z, label) => {
          setActiveModal(null);
          engineRef.current?.fastTravelTo(x, z, label);
        }}
        onSetCustomWaypoint={(x, z) => {
          engineRef.current?.setCustomWaypoint(x, z ?? undefined);
        }}
        onReplayTrailer={() => {
          setActiveModal(null);
          engineRef.current?.replayTrailer();
        }}
        onOpenHudCustomizer={() => {
          if (!settingsRef.current.mobileControlsEnabled) {
            handleUpdateSettings({
              ...settingsRef.current,
              mobileControlsEnabled: true,
            });
          }
          setActiveModal(null);
          setHudEditMode(true);
        }}
        onOpenSettings={() => setActiveModal('settings')}
        onGrantCredits={(amount, reason) => {
          engineRef.current?.grantBonusCredits(amount, reason);
        }}
        onApplyCloudSave={(cloudSave) => {
          persistSaveSlot(cloudSave);
          handleLoadSlot(cloudSave);
        }}
        onKeepBothCloudConflict={(localSave, cloudSave) => {
          const backupCopy = buildBackupSaveCopy(localSave, saveSlots);
          persistSaveSlot(backupCopy);
          persistSaveSlot(cloudSave);
          handleLoadSlot(cloudSave);
        }}
        onImportProgressBackup={handleImportProgressBackup}
        onRotateCustomizationPreview={(deltaRad) => {
          engineRef.current?.rotateCustomizationPreview(deltaRad);
        }}
        getDeviceCapabilities={() => engineRef.current?.getHardwareCapabilities() ?? null}
        onRunCpuEnhancerPass={() => engineRef.current?.runCpuEnhancerOptimizationPass() ?? null}
        otaResult={otaResult}
        otaChecking={otaChecking}
        otaDownloading={otaDownloading}
        otaProgress={otaProgress}
        otaError={otaError}
        bootError={bootError}
        engineReady={bootProgress.stage === 'ready'}
        onCheckForUpdates={() => {
          void handleCheckForUpdates(false, true);
        }}
        onStartOtaUpdate={(applyOnNextRestart) => {
          void handleStartOtaUpdate(Boolean(applyOnNextRestart), false);
        }}
        onRetryOtaUpdate={() => {
          void handleStartOtaUpdate(false, true);
        }}
        liveTelemetryEnabled={liveTelemetryEnabled}
        onToggleLiveTelemetry={(next) => setLiveTelemetryEnabled(next)}
        geminiAutoTestProgress={geminiAutoTestProgress}
        geminiReport={geminiReport}
        onStartGeminiAutoTest={handleStartGeminiAutoTest}
        onAbortGeminiAutoTest={handleAbortGeminiAutoTest}
        onSelectGeminiReport={(rep) => setGeminiReport(rep)}
      />

      {/* Real-Code Post-Update Cryptographic Proof Banner (Verified vs Honest Rollback Warning) */}
      {otaProofBanner && (otaProofBanner.status === 'verified' || otaProofBanner.status === 'rolled-back') && (
        <div
          data-testid="ota-proof-banner"
          data-proof-status={otaProofBanner.status}
          role={otaProofBanner.status === 'rolled-back' ? 'alert' : 'status'}
          aria-live="polite"
          className="fixed top-3 left-1/2 -translate-x-1/2 z-[115] w-[min(94vw,540px)] px-4 py-2.5 shadow-[0_14px_38px_rgba(0,0,0,0.72)] flex flex-wrap items-center justify-between gap-2.5 border"
          style={
            otaProofBanner.status === 'verified'
              ? {
                  backgroundColor: 'rgba(10, 34, 22, 0.96)',
                  borderColor: '#34c759',
                  color: '#c9f8d8',
                }
              : {
                  backgroundColor: 'rgba(42, 14, 18, 0.96)',
                  borderColor: '#ef4444',
                  color: '#fecaca',
                }
          }
        >
          <div className="flex-1 min-w-[180px] text-xs font-mono font-bold tracking-wide leading-snug">
            {otaProofBanner.message}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {otaProofBanner.status === 'rolled-back' && (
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
            )}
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
      )}

      {/* Free Fire-Style Live In-App OTA Update Modal (No top-right × close button) */}
      <UpdateModal
        open={otaModalOpen}
        result={otaResult}
        downloading={otaDownloading}
        progress={otaProgress}
        error={otaError}
        onCancel={() => {
          if (!otaDownloading) {
            setOtaModalOpen(false);
          }
        }}
        onStartUpdate={() => {
          void handleStartOtaUpdate(false, false);
        }}
        onRetryUpdate={() => {
          void handleStartOtaUpdate(false, true);
        }}
        onApplyOnNextRestart={() => {
          void handleStartOtaUpdate(true, false);
        }}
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
              <button
                type="button"
                data-testid="btn-boot-safe-ui-mode"
                onClick={() => {
                  setShowStartupIntro(false);
                  setBootError(null);
                }}
                className="px-4 py-2 bg-[#101822] hover:bg-[#1b2736] border border-[#4a627a] text-[#d5e1ec] font-semibold text-xs uppercase tracking-[0.16em] cursor-pointer"
              >
                CONTINUE IN SAFE UI MODE
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Non-blocking Safe UI Mode status strip when 3D WebGL is bypassed */}
      {safeUiMode && bootError && activeModal === null && !showStartupIntro && (
        <div
          data-testid="safe-ui-mode-banner"
          className="fixed bottom-2 left-2 z-[35] pointer-events-none flex items-center gap-2 px-2.5 py-1.5 bg-[#0c121a]/92 border border-[#cfa253]/55 text-[10px] font-mono text-[#e5d8b4]"
        >
          <span>SAFE UI MODE · 3D OFFLINE</span>
          <button
            type="button"
            data-testid="btn-safe-ui-retry-3d"
            onClick={() => {
              setSafeUiMode(false);
              setBootError(null);
              setBootRetryNonce((n) => n + 1);
            }}
            className="pointer-events-auto px-2 py-0.5 bg-[#cfa253] hover:bg-[#e5b865] text-[#090d11] font-bold uppercase tracking-wider cursor-pointer touch-manipulation"
          >
            RETRY 3D
          </button>
        </div>
      )}

      <OfflineIndicator hidden={hud.phase === 'playing'} />
      {showStartupIntro && (
        <StartupLogoIntro
          settings={settings}
          bootProgress={bootProgress}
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

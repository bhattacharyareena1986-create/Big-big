import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DialogueOverlay } from './components/DialogueOverlay';
import { GameHUD, QaDiagnosticsOverlay } from './components/GameHUD';
import { ActiveModalType, GameModals } from './components/GameModals';
import { LandscapeGuard } from './components/LandscapeGuard';
import { MainMenu } from './components/MainMenu';
import { OfflineIndicator } from './components/PWAInstallButton';
import { StartupLogoIntro } from './components/StartupLogoIntro';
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
import { ThroneEngine } from './game/engine';
import { onlineService } from './game/onlineService';
import {
  CANONICAL_SAVE_SLOT_IDS,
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
  const introReturnTargetRef = useRef<'trailer' | 'title'>('trailer');

  const persistSaveSlot = useCallback((slot: SaveSlotData) => {
    try {
      localStorage.setItem(`throne_save_${slot.slotId}`, JSON.stringify(slot));
    } catch {
      // Storage full or unavailable
    }
    onlineService.recordLocalSaveForSync(slot);
    setSaveSlots((prev) => ({ ...prev, [slot.slotId]: slot }));
  }, []);

  // Mount Three.js ThroneEngine ONCE in isolated ref container
  useEffect(() => {
    const mount = canvasMountRef.current;
    if (!mount) return;
    const params = new URLSearchParams(window.location.search);
    const autostart = params.get('autostart') === '1';

    const engine = new ThroneEngine(
      mount,
      {
        onHudUpdate: (snap) => {
          setHud(snap);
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
      },
      autostart,
    );

    const initialSettings = loadStoredSettings();
    const initialCustomization = loadStoredCustomization();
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

    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, [persistSaveSlot]);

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

  // Synchronize open UI modal / HUD customizer / startup intro state so Enter/Space never leaks into engine behind overlays
  // and heavy 3D world rendering pauses cleanly behind full-screen modals while preserving Operator Armory preview.
  useEffect(() => {
    const overlayBlocking = activeModal !== null || hudEditMode || showStartupIntro;
    engineRef.current?.setUiModalOpen(overlayBlocking);
    const shouldPauseWorldRender =
      (activeModal !== null && activeModal !== 'customize') || hudEditMode || showStartupIntro;
    engineRef.current?.setRenderPaused(shouldPauseWorldRender, 'modal_overlay');
  }, [activeModal, hudEditMode, showStartupIntro]);

  const handleStartupIntroComplete = useCallback(() => {
    bengaliVoice.stop();
    setShowStartupIntro(false);
    if (introReturnTargetRef.current === 'trailer') {
      engineRef.current?.replayTrailer();
    }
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
  const settingsRef = useRef(settings);
  settingsRef.current = settings;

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

  const handleUpdateSettings = useCallback((next: GameSettings) => {
    setSettings(next);
    engineRef.current?.applySettings(next);
    persistSettings(next);
    try {
      const json = serializeLocalProgressBackup(next, loadStoredCustomization(), loadAllSaves());
      localStorage.setItem(LOCAL_BACKUP_STORAGE_KEY, json);
    } catch {
      // ignore quota errors
    }
  }, []);

  const handleUpdateCustomization = useCallback((next: CustomizationState, spendCredits = 0) => {
    setCustomization(next);
    persistCustomization(next);
    engineRef.current?.applyCustomization(next, spendCredits);
    try {
      const json = serializeLocalProgressBackup(settingsRef.current, next, loadAllSaves());
      localStorage.setItem(LOCAL_BACKUP_STORAGE_KEY, json);
    } catch {
      // ignore quota errors
    }
  }, []);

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
        onSkipTrailer={() => engineRef.current?.skipTrailer()}
        onReplayTrailer={() => {
          setActiveModal(null);
          engineRef.current?.replayTrailer();
        }}
        onReplayIntro={() => {
          setActiveModal(null);
          introReturnTargetRef.current = 'title';
          setShowStartupIntro(true);
        }}
        onNewGame={() => {
          setActiveModal(null);
          setRunSummary(null);
          engineRef.current?.startNewGame('m1_ashes');
        }}
        onContinue={() => {
          if (latestSave) handleLoadSlot(latestSave);
        }}
        onOpenLoad={() => setActiveModal('saves')}
        onOpenMissions={() => setActiveModal('missions')}
        onOpenCustomize={() => {
          engineRef.current?.setCustomizationPreview(true);
          setActiveModal('customize');
        }}
        onOpenOnlineHub={() => setActiveModal('online')}
        onOpenSettings={() => setActiveModal('settings')}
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
        getDeviceCapabilities={() => engineRef.current?.getHardwareCapabilities() ?? null}
      />
      <OfflineIndicator hidden={hud.phase === 'playing'} />
      {showStartupIntro && (
        <StartupLogoIntro
          settings={settings}
          onToggleVoiceMute={() =>
            handleUpdateSettings({
              ...settings,
              bengaliVoiceEnabled: !settings.bengaliVoiceEnabled,
            })
          }
          onComplete={handleStartupIntroComplete}
          onAudioCue={(stage) => engineRef.current?.playLogoIntroCue(stage)}
        />
      )}
      <LandscapeGuard />
    </main>
  );
}

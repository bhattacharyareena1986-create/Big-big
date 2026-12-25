import React, { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import { RainbowKineticText } from './RainbowKineticText';
import {
  X,
  Check,
  Lock,
  Play,
  RotateCcw,
  Save,
  Trash2,
  Music,
  Tent,
  Moon,
  Shield,
  Award,
  Sparkles,
  Users,
  Navigation,
  MapPin,
  Pause,
  SkipBack,
  SkipForward,
  Volume2,
  Radio,
  Globe,
  WifiOff,
  Trophy,
  Target,
  Cloud,
  Download,
  ExternalLink,
  Newspaper,
  Move,
  RefreshCw,
  Crosshair,
} from 'lucide-react';
import {
  AUDIO_SETTINGS_TEST_LINE_BN,
  bengaliVoice,
  formatActiveVoiceTierBadge,
  NEURAL_VOICE_CONFIG_STORAGE_KEY,
  VOICE_PROFILES,
  VOICE_STYLE_BLUEPRINT_VERSION,
  VOICE_TACTICAL_TEST_LINE_BN,
  VOICE_TACTICAL_TEST_LINE_EN,
  VOICE_TACTICAL_TEST_LINE_HI,
  type VoiceAvailabilitySnapshot,
  type VoiceTestResult,
} from '../game/bengaliVoice';
import { getLatestHudSnapshot } from '../game/hudStore';
import { scheduleIdleStorageSet } from '../utils/safeStorage';
import {
  ACCESSORY_CATALOG,
  ATTACHED_ASSETS,
  CAMP_MUSIC_TRACKS,
  COLORBLIND_HUD_PALETTES,
  DEFAULT_CUSTOMIZATION,
  DEFAULT_HUD_LAYOUT,
  DEFAULT_SETTINGS,
  ENDING_CATALOG,
  getCharacterPortrait,
  getOperatorCallsignMonogram,
  isBundledLocalAssetPresent,
  LIGHTING_MOOD_CATALOG,
  MISSIONS,
  OUTFIT_CATALOG,
  WEAPON_SHEET_META,
  WEAPON_SKIN_CATALOG,
  WEAPON_TEMPLATES,
  WORLD_LANDMARKS,
} from '../game/data';
import {
  buildNpcMultiLayerState,
  DynamicDialogueReply,
  requestNpcDynamicDialogue,
} from '../game/aiMemory';
import {
  compareSaveConflicts,
  onlineService,
  type CloudConflictState,
  type HybridOnlineState,
} from '../game/onlineService';
import {
  hdAssetPipeline,
  isValidHdPackBaseUrl,
  loadHdPackConfig,
  saveHdPackConfig,
  type HdCacheSummary,
  type HdDownloadProgress,
} from '../game/assetPipeline';
import { GRAPHICS_PRESET_LABELS, mapQualityToLegacyGraphics } from '../game/shaders';
import {
  AUTO_BEST_VERSION,
  type AutoBestDeviceCapabilities,
  type AutoBestProfileResult,
  buildAutoBestSettingsProfile,
  type CpuEnhancerPassReport,
  LOCAL_BACKUP_STORAGE_KEY,
  type LocalProgressBackupPayload,
  MISTFALL_BRIDGE_DECK,
  parseLocalProgressBackup,
  riverCenterX,
  serializeLocalProgressBackup,
  SETTINGS_DOUBLE_TAP_BADGE_TEXT,
  WORLD_PLAYABLE_RADIUS,
} from '../game/rules';
import { RESTRICTED_ZONES } from '../game/guideBot';
import { PWAInstallButton } from './PWAInstallButton';
import { mapPercentToWorld, worldToMapPercent } from './GameHUD';
import { TitleLockup } from './TitleLockup';
import { OtaRainbowProgressBar } from './UpdateModal';
import { GeminiTestingModal } from './GeminiTestingModal';
import type { GeminiAutoTestProgress } from '../game/geminiAutoTester';
import type { GeminiLiveTestReport } from '../game/geminiTelemetryStore';
import {
  loadPersistedOtaState,
  sanitizeReleaseNoteLine,
  type OtaCheckResult,
  type OtaDownloadProgress,
} from '../game/otaUpdateService';
import { APP_GIT_SHA, CURRENT_WEB_VERSION, NATIVE_VERSION_CODE } from '../game/otaVersion';
import { getRealGlbDiagnostics } from '../game/assetPipeline';
import {
  ColorblindMode,
  CustomizationState,
  DifficultyLevel,
  GameSettings,
  GraphicsQualityPreset,
  HudSnapshot,
  HudVisibility,
  LightingMood,
  MobileControlPreset,
  RunSummary,
  SaveSlotData,
  SeasonType,
  SubtitleLanguage,
  SubtitleSize,
  VoiceGender,
  VoiceLanguage,
  VoiceLocale,
  VoiceNarrationStyle,
  VoiceProfileId,
  WeatherType,
} from '../game/types';

export type ActiveModalType =
  | null
  | 'pause'
  | 'map'
  | 'saves'
  | 'missions'
  | 'customize'
  | 'online'
  | 'settings'
  | 'camp'
  | 'credits'
  | 'gemini_testing'
  | 'exit';

interface GameModalsProps {
  activeModal: ActiveModalType;
  hud: HudSnapshot;
  settings: GameSettings;
  customization: CustomizationState;
  saveSlots: Record<string, SaveSlotData | null>;
  runSummary: RunSummary | null;
  onClose: () => void;
  onResume: () => void;
  onRestartCheckpoint: () => void;
  onReturnTitle: () => void;
  onSaveToSlot: (slotId: string) => void;
  onLoadSlot: (save: SaveSlotData) => void;
  onDeleteSlot: (slotId: string) => void;
  onStartMission: (missionId: string, ngPlus?: boolean, isReplay?: boolean) => void;
  onUpdateCustomization: (next: CustomizationState, spendCredits?: number) => void;
  onUpdateSettings: (next: GameSettings) => void;
  onCampSleep: () => void;
  onCampMusic: (idx: number) => void;
  onPetKoda: () => void;
  onFeedKoda: () => void;
  onRefillAmmo: () => void;
  onTalkSquad: (nodeId: string) => void;
  onSpeakCustomLine?: (speakerId: string, speakerName: string, text: string) => void;
  onFastTravel: (x: number, z: number, label: string) => void;
  onSetCustomWaypoint?: (x: number | null, z: number | null) => void;
  onReplayTrailer: () => void;
  onOpenHudCustomizer: () => void;
  onOpenSettings?: () => void;
  onGrantCredits: (amount: number, reason?: string) => void;
  onApplyCloudSave: (save: SaveSlotData) => void;
  onKeepBothCloudConflict?: (localSave: SaveSlotData, cloudSave: SaveSlotData) => void;
  onImportProgressBackup?: (payload: LocalProgressBackupPayload) => void;
  onRotateCustomizationPreview?: (deltaRad: number) => void;
  getDeviceCapabilities?: () => AutoBestDeviceCapabilities | null;
  onRunCpuEnhancerPass?: () => CpuEnhancerPassReport | null;
  otaResult?: OtaCheckResult | null;
  otaChecking?: boolean;
  otaDownloading?: boolean;
  otaProgress?: OtaDownloadProgress | null;
  otaError?: string | null;
  bootError?: string | null;
  safeUiMode?: boolean;
  onRetry3d?: () => void;
  engineReady?: boolean;
  onCheckForUpdates?: () => void;
  onStartOtaUpdate?: (applyOnNextRestart?: boolean) => void;
  onRetryOtaUpdate?: () => void;
  liveTelemetryEnabled?: boolean;
  onToggleLiveTelemetry?: (next: boolean) => void;
  geminiAutoTestProgress?: GeminiAutoTestProgress | null;
  geminiReport?: GeminiLiveTestReport | null;
  onStartGeminiAutoTest?: () => void;
  onAbortGeminiAutoTest?: () => void;
  onSelectGeminiReport?: (report: GeminiLiveTestReport) => void;
}

interface ModalFrameProps {
  title: string;
  subtitle: string;
  children: React.ReactNode;
  alignRight?: boolean;
  onClose: () => void;
  onBodyScroll?: () => void;
  overlayToast?: React.ReactNode;
  sideOverlay?: React.ReactNode;
}

type ActionPointerType = 'mouse' | 'touch' | 'pen' | 'keyboard';

const pointerGestureMap = new WeakMap<
  EventTarget,
  { startX: number; startY: number; moved: boolean; handledUpAt: number; pointerType: ActionPointerType }
>();

let lastModalScrollAtMs = -10000;

function getNowMs(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}

function isWithinModalScrollLockout(nowMs = getNowMs()): boolean {
  return nowMs - lastModalScrollAtMs >= 0 && nowMs - lastModalScrollAtMs < 110;
}

function instantAction(
  action: (pointerType?: ActionPointerType) => void,
  disabled = false,
  preventDefaultClick = false,
) {
  const triggerOnce = (pointerType: ActionPointerType) => {
    action(pointerType);
  };
  return {
    onPointerDown: (e: React.PointerEvent<HTMLElement>) => {
      if (disabled) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      const pt: ActionPointerType =
        e.pointerType === 'touch' || e.pointerType === 'pen' ? e.pointerType : 'mouse';
      pointerGestureMap.set(e.currentTarget, {
        startX: e.clientX,
        startY: e.clientY,
        moved: false,
        handledUpAt: 0,
        pointerType: pt,
      });
    },
    onPointerMove: (e: React.PointerEvent<HTMLElement>) => {
      const g = pointerGestureMap.get(e.currentTarget);
      if (!g || g.moved) return;
      // 10px scroll-drag guard cancels accidental taps during modal scrolling
      if (Math.hypot(e.clientX - g.startX, e.clientY - g.startY) > 10) {
        g.moved = true;
      }
    },
    onPointerCancel: (e: React.PointerEvent<HTMLElement>) => {
      const g = pointerGestureMap.get(e.currentTarget);
      if (g) g.moved = true;
    },
    onPointerUp: (e: React.PointerEvent<HTMLElement>) => {
      if (disabled) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      const now = getNowMs();
      const pt: ActionPointerType =
        e.pointerType === 'touch' || e.pointerType === 'pen' ? e.pointerType : 'mouse';
      const g = pointerGestureMap.get(e.currentTarget);
      if (g) {
        if (g.moved || Math.hypot(e.clientX - g.startX, e.clientY - g.startY) > 10) {
          g.moved = true;
          return;
        }
        if (isWithinModalScrollLockout(now)) {
          g.moved = true;
          return;
        }
        g.handledUpAt = now;
        g.pointerType = pt;
      } else if (isWithinModalScrollLockout(now)) {
        return;
      }
      e.stopPropagation();
      triggerOnce(pt);
    },
    onClick: (e: React.MouseEvent<HTMLElement>) => {
      if (preventDefaultClick) {
        e.preventDefault();
      }
      if (disabled) return;
      e.stopPropagation();
      const now = getNowMs();
      if (isWithinModalScrollLockout(now)) return;
      const g = pointerGestureMap.get(e.currentTarget);
      if (g?.moved) return;
      if (g && now - g.handledUpAt < 320) return;
      triggerOnce(g?.pointerType ?? 'mouse');
    },
    onKeyDown: (e: React.KeyboardEvent<HTMLElement>) => {
      if (disabled) return;
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        e.stopPropagation();
        triggerOnce('keyboard');
      }
    },
  };
}

// Responsive 1:1 tactical map stage that fits the exact available middle flex space on any viewport (landscape phone -> 4K)
function TacticalMapSquareStage({
  onPointerDown,
  children,
}: {
  onPointerDown: (e: React.PointerEvent<HTMLDivElement>) => void;
  children: React.ReactNode;
}) {
  const wrapperRef = React.useRef<HTMLDivElement | null>(null);
  const [squareSidePx, setSquareSidePx] = React.useState<number | null>(null);

  React.useEffect(() => {
    const el = wrapperRef.current;
    if (!el) return;
    const measure = () => {
      const rect = el.getBoundingClientRect();
      const side = Math.floor(
        Math.min(
          rect.width,
          rect.height,
          window.innerWidth * 0.92,
          window.innerHeight * 0.88,
        ),
      );
      if (side > 40) {
        setSquareSidePx((prev) => (prev === side ? prev : side));
      }
    };
    measure();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    ro?.observe(el);
    window.addEventListener('resize', measure);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, []);

  return (
    <div
      ref={wrapperRef}
      className="flex-1 min-h-0 w-full flex items-center justify-center overflow-hidden"
    >
      <div
        data-testid="topographic-tactical-map-surface"
        onPointerDown={onPointerDown}
        style={
          squareSidePx
            ? { width: `${squareSidePx}px`, height: `${squareSidePx}px` }
            : undefined
        }
        className="relative aspect-square max-h-[88dvh] max-w-[92vw] w-[min(92vw,calc(100dvh-132px))] bg-[#070c11] border border-[#cfa253]/75 shadow-[0_0_40px_rgba(0,0,0,0.9)] cursor-crosshair overflow-hidden touch-none"
        aria-label="Interactive Kravna Basin Tactical Sector Map — tap anywhere to place waypoint"
      >
        {children}
      </div>
    </div>
  );
}

// Top-level memoized Modal Shell — prevents React unmount/remount flicker on live HUD ticks
const ModalFrame = React.memo(function ModalFrame({
  title,
  subtitle,
  children,
  alignRight = false,
  onClose,
  onBodyScroll,
  overlayToast,
  sideOverlay,
}: ModalFrameProps) {
  const touchStartYRef = React.useRef<number | null>(null);
  const handleBodyScroll = React.useCallback(() => {
    lastModalScrollAtMs = getNowMs();
    onBodyScroll?.();
  }, [onBodyScroll]);
  const handleBodyTouchStart = React.useCallback((e: React.TouchEvent<HTMLDivElement>) => {
    const t = e.touches[0];
    touchStartYRef.current = t ? t.clientY : null;
  }, []);
  const handleBodyTouchMove = React.useCallback(
    (e: React.TouchEvent<HTMLDivElement>) => {
      const t = e.touches[0];
      if (!t || touchStartYRef.current === null) return;
      if (Math.abs(t.clientY - touchStartYRef.current) >= 16) {
        lastModalScrollAtMs = getNowMs();
        onBodyScroll?.();
      }
    },
    [onBodyScroll],
  );

  return (
    <div
      className={`fixed inset-0 z-40 ${
        alignRight
          ? 'bg-transparent pointer-events-none flex items-stretch justify-start p-2 sm:p-4 gap-2 sm:gap-4'
          : 'bg-[#05080b]/90 flex items-center justify-center p-2.5 sm:p-5'
      }`}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        data-testid="game-modal-dialog"
        className={`ti-rgb-box relative pointer-events-auto w-full ${
          alignRight
            ? 'max-w-[min(48vw,420px)] sm:max-w-[430px] max-h-[calc(100dvh-16px)] sm:max-h-[calc(100dvh-32px)]'
            : 'max-w-3xl max-h-[90dvh]'
        } bg-[#0b1016]/96 border border-[#cfa253]/65 flex flex-col overflow-hidden`}
        style={{ contain: 'layout style paint' }}
      >
        <div className="px-3.5 py-2.5 sm:px-5 sm:py-3.5 border-b border-[#283340] flex items-center justify-between bg-[#0e141c] shrink-0">
          <div className="min-w-0 pr-2">
            <div className="text-[10px] font-bold tracking-[0.2em] uppercase text-[#cfa253] truncate">{subtitle}</div>
            <h2 className="font-cinzel text-sm sm:text-xl font-bold text-[#f2ede2] tracking-wider truncate">{title}</h2>
          </div>
          <button
            type="button"
            data-testid="modal-close-btn"
            {...instantAction(onClose)}
            aria-label="Close modal"
            className="w-8 h-8 bg-[#18212b] hover:bg-[#cfa253] hover:text-[#090d11] active:scale-95 border border-[#344252] text-[#e6e0d2] flex items-center justify-center transition-colors duration-100 cursor-pointer touch-manipulation shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div
          data-testid="modal-scroll-container"
          onScroll={handleBodyScroll}
          onTouchStart={handleBodyTouchStart}
          onTouchMove={handleBodyTouchMove}
          className="p-3.5 sm:p-5 overflow-y-auto flex-1 touch-pan-y overscroll-contain"
          style={{
            WebkitOverflowScrolling: 'touch',
            touchAction: 'pan-y',
            overscrollBehavior: 'contain',
            contain: 'layout style paint',
          }}
        >
          {children}
        </div>
        {overlayToast && (
          <div
            data-testid="modal-floating-toast-host"
            className="pointer-events-none absolute inset-x-3 top-2 z-30 flex flex-col items-center gap-1"
          >
            {overlayToast}
          </div>
        )}
      </div>
      {alignRight && sideOverlay}
    </div>
  );
});

export const GameModals = React.memo(function GameModals(props: GameModalsProps) {
  const isEndScreen =
    Boolean(props.runSummary) &&
    (props.hud.phase === 'gameover' || props.hud.phase === 'victory');
  if (!props.activeModal && !isEndScreen) {
    return null;
  }
  return <GameModalsInner {...props} />;
});

function GameModalsInner({
  activeModal,
  hud: hudProp,
  settings,
  customization,
  saveSlots,
  runSummary,
  onClose,
  onResume,
  onRestartCheckpoint,
  onReturnTitle,
  onSaveToSlot,
  onLoadSlot,
  onDeleteSlot,
  onStartMission,
  onUpdateCustomization,
  onUpdateSettings,
  onCampSleep,
  onCampMusic,
  onPetKoda,
  onFeedKoda,
  onRefillAmmo,
  onTalkSquad,
  onSpeakCustomLine,
  onFastTravel,
  onSetCustomWaypoint,
  onReplayTrailer,
  onOpenHudCustomizer,
  onOpenSettings,
  onGrantCredits,
  onApplyCloudSave,
  onKeepBothCloudConflict,
  onImportProgressBackup,
  onRotateCustomizationPreview,
  getDeviceCapabilities,
  onRunCpuEnhancerPass,
  otaResult,
  otaChecking = false,
  otaDownloading = false,
  otaProgress = null,
  otaError = null,
  bootError = null,
  safeUiMode = false,
  onRetry3d,
  engineReady = true,
  onCheckForUpdates,
  onStartOtaUpdate,
  onRetryOtaUpdate,
  liveTelemetryEnabled = false,
  onToggleLiveTelemetry,
  geminiAutoTestProgress = null,
  geminiReport = null,
  onStartGeminiAutoTest,
  onAbortGeminiAutoTest,
  onSelectGeminiReport,
}: GameModalsProps) {
  const hud = getLatestHudSnapshot(hudProp);
  const armoryDragRef = React.useRef<{ pointerId: number | null; lastX: number }>({
    pointerId: null,
    lastX: 0,
  });
  const [settingsTab, setSettingsTab] = useState<'graphics' | 'gameplay' | 'language' | 'controls' | 'audio' | 'cloud' | 'hd_assets' | 'updates'>('graphics');
  const [autoBestFeedback, setAutoBestFeedback] = useState<AutoBestProfileResult | null>(null);
  const [enhancerToast, setEnhancerToast] = useState<{ active: boolean; text: string } | null>(null);
  const enhancerToastTimerRef = React.useRef<number | null>(null);
  const [backupJsonDraft, setBackupJsonDraft] = useState<string>('');
  const [backupStatusMsg, setBackupStatusMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [backupDrawerOpen, setBackupDrawerOpen] = useState<boolean>(false);
  const [customTab, setCustomTab] = useState<'outfit' | 'weapon' | 'accessory' | 'squad'>('outfit');
  const [onlineTab, setOnlineTab] = useState<'profile' | 'challenges' | 'cloud' | 'leaderboard' | 'news'>('profile');
  const [onlineState, setOnlineState] = useState<HybridOnlineState>(() => onlineService.getState());
  const [callsignDraft, setCallsignDraft] = useState(() => onlineService.getState().profile.callsign);
  const [onlineNotice, setOnlineNotice] = useState<string | null>(null);
  const [cloudConflict, setCloudConflict] = useState<CloudConflictState | null>(null);
  const [cloudSyncing, setCloudSyncing] = useState(false);
  const [cloudEnabledDraft, setCloudEnabledDraft] = useState<boolean>(
    () => onlineService.loadRuntimeConfig().enabled,
  );
  const [cloudProjectIdDraft, setCloudProjectIdDraft] = useState<string>(
    () => onlineService.loadRuntimeConfig().projectId,
  );
  const [cloudDbUrlDraft, setCloudDbUrlDraft] = useState<string>(
    () => onlineService.loadRuntimeConfig().databaseUrl,
  );
  const [cloudTesting, setCloudTesting] = useState(false);
  const [hdSummary, setHdSummary] = useState<HdCacheSummary | null>(null);
  const [hdUrlDraft, setHdUrlDraft] = useState<string>(() => loadHdPackConfig().remoteBaseUrl);
  const [hdBusy, setHdBusy] = useState(false);
  const [hdProgress, setHdProgress] = useState<HdDownloadProgress | null>(null);
  const [hdFeedback, setHdFeedback] = useState<string | null>(null);
  const [aiSelectedNpc, setAiSelectedNpc] = useState<'mira' | 'viper' | 'viktor' | 'koda'>('mira');
  const [aiPromptInput, setAiPromptInput] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiReply, setAiReply] = useState<DynamicDialogueReply | null>(null);
  const [aiShortTermLog, setAiShortTermLog] = useState<Record<string, string[]>>({});
  const [voiceSnap, setVoiceSnap] = useState<VoiceAvailabilitySnapshot>(() =>
    bengaliVoice.getSnapshot(),
  );
  const [voiceTestResult, setVoiceTestResult] = useState<VoiceTestResult | null>(null);
  const [audioVoiceTestStatus, setAudioVoiceTestStatus] = useState<string | null>(null);
  const [voicePreviewLoading, setVoicePreviewLoading] = useState(false);
  const [voiceCacheClearing, setVoiceCacheClearing] = useState(false);
  const [pendingSettingConfirmKey, setPendingSettingConfirmKey] = useState<string | null>(null);
  const [confirmedSettingKey, setConfirmedSettingKey] = useState<string | null>(null);
  const confirmedSettingTimerRef = React.useRef<number | null>(null);
  const pendingSettingConfirmRef = React.useRef<{
    key: string | null;
    expiresAt: number;
    timerId: number | null;
  }>({ key: null, expiresAt: 0, timerId: null });

  const clearPendingSettingConfirm = React.useCallback(() => {
    if (pendingSettingConfirmRef.current.timerId !== null) {
      window.clearTimeout(pendingSettingConfirmRef.current.timerId);
    }
    pendingSettingConfirmRef.current = { key: null, expiresAt: 0, timerId: null };
    setPendingSettingConfirmKey(null);
  }, []);

  const triggerDoubleTapSetting = React.useCallback(
    (confirmKey: string, execute: () => void, pointerType: ActionPointerType = 'mouse') => {
      const now = getNowMs();
      if (isWithinModalScrollLockout(now)) {
        clearPendingSettingConfirm();
        return;
      }
      // Single-tap immediate execution across desktop & mobile (scroll drags > 10px are canceled by instantAction)
      clearPendingSettingConfirm();
      if (confirmedSettingTimerRef.current !== null) {
        window.clearTimeout(confirmedSettingTimerRef.current);
      }
      setConfirmedSettingKey(confirmKey);
      confirmedSettingTimerRef.current = window.setTimeout(() => {
        setConfirmedSettingKey((prev) => (prev === confirmKey ? null : prev));
      }, 280);
      if (pointerType === 'touch') {
        try {
          if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
            navigator.vibrate(12);
          }
        } catch {
          // ignore vibrate errors
        }
      }
      execute();
    },
    [clearPendingSettingConfirm],
  );

  useEffect(() => bengaliVoice.subscribe(setVoiceSnap), []);
  useEffect(() => onlineService.subscribe(setOnlineState), []);
  useEffect(() => {
    if (activeModal === 'settings' && settingsTab === 'language') {
      void bengaliVoice.getCacheStats();
    }
    if (activeModal === 'settings' && settingsTab === 'hd_assets') {
      void hdAssetPipeline.getCacheSummary().then(setHdSummary);
    }
  }, [activeModal, settingsTab]);

  // GAME OVER (3 LIVES EXHAUSTED) OR CAMPAIGN VICTORY / MULTI-ENDING MODAL
  if ((hud.phase === 'gameover' || hud.phase === 'victory') && runSummary) {
    return (
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ duration: 0.24 }}
        className="fixed inset-0 z-40 bg-[#05080b]/88 flex items-center justify-center p-3 sm:p-4"
      >
        <motion.div
          initial={{ opacity: 0, y: 12, scale: 0.985 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
          role="dialog"
          aria-modal="true"
          aria-label={runSummary.victory ? 'Campaign Ending' : 'Mission Failed'}
          className="w-full max-w-2xl max-h-[92vh] overflow-y-auto bg-[#0c1117] border-2 border-[#cfa253]/70 p-4 sm:p-7"
        >
          <div className="text-xs font-bold tracking-[0.22em] uppercase text-[#cfa253]">
            {runSummary.victory ? 'CAMPAIGN FINALE · ENDING UNLOCKED' : 'ALL THREE LIVES EXHAUSTED'}
          </div>
          <h2 className="font-cinzel text-2xl sm:text-3xl font-bold text-[#f4efe4] mt-1 tracking-wider">
            {runSummary.victory ? runSummary.endingTitle : 'MISSION FAILED'}
          </h2>
          {runSummary.endingEpilogue ? (
            <p className="mt-3 text-sm sm:text-base font-body text-[#cdc8bc] leading-relaxed border-l-2 border-[#cfa253] pl-4">
              {runSummary.endingEpilogue}
            </p>
          ) : (
            <p className="mt-2 text-sm font-body text-[#b9b4a8]">
              You fell during {runSummary.missionTitle}. Regroup at the last tactical checkpoint or return to command.
            </p>
          )}

          {/* Tabular Run Mastery Metrics */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 my-5">
            <div className="bg-[#121922] border border-[#293440] p-3">
              <div className="text-[10px] uppercase tracking-wider text-[#8f9aa6]">SCORE</div>
              <div className="text-xl font-bold tabular-nums text-[#e6be70]">{runSummary.score}</div>
            </div>
            <div className="bg-[#121922] border border-[#293440] p-3">
              <div className="text-[10px] uppercase tracking-wider text-[#8f9aa6]">HOSTILES</div>
              <div className="text-xl font-bold tabular-nums text-[#f0ebe0]">{runSummary.kills}</div>
            </div>
            <div className="bg-[#121922] border border-[#293440] p-3">
              <div className="text-[10px] uppercase tracking-wider text-[#8f9aa6]">KODA BOND</div>
              <div className="text-xl font-bold tabular-nums text-[#62d69f]">LV.{runSummary.kodaBondLevel}</div>
            </div>
            <div className="bg-[#121922] border border-[#293440] p-3">
              <div className="text-[10px] uppercase tracking-wider text-[#8f9aa6]">CRYPT INTEL</div>
              <div className="text-xl font-bold tabular-nums text-[#c496f2]">
                {runSummary.intelFound}/{runSummary.totalIntel}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {runSummary.victory ? (
              <>
                <button
                  type="button"
                  data-start="true"
                  {...instantAction(() => onStartMission('m1_ashes', true))}
                  className="px-5 py-2.5 bg-[#cfa253] hover:bg-[#e3b868] text-[#090d11] font-bold text-xs tracking-[0.18em] uppercase cursor-pointer touch-pan-y"
                >
                  NEW GAME+ (KEEP GEAR &amp; BONUS CR)
                </button>
                <button
                  type="button"
                  {...instantAction(() => onStartMission('side_koda', false))}
                  className="px-5 py-2.5 bg-[#18222c] hover:bg-[#233140] border border-[#cfa253]/60 text-[#ece7dc] font-bold text-xs tracking-[0.16em] uppercase cursor-pointer touch-pan-y"
                >
                  POST-GAME FREE ROAM
                </button>
              </>
            ) : (
              <button
                type="button"
                data-start="true"
                {...instantAction(() => onStartMission(hud.missionId, false))}
                className="px-5 py-2.5 bg-[#cfa253] hover:bg-[#e3b868] text-[#090d11] font-bold text-xs tracking-[0.18em] uppercase cursor-pointer touch-pan-y"
              >
                RESTART MISSION
              </button>
            )}
            <button
              type="button"
              {...instantAction(onReturnTitle)}
              className="px-5 py-2.5 bg-[#141b22] hover:bg-[#1f2933] border border-[#3a4654] text-[#d5d0c4] font-semibold text-xs tracking-[0.16em] uppercase cursor-pointer touch-pan-y"
            >
              RETURN TO MAIN MENU
            </button>
          </div>
        </motion.div>
      </motion.div>
    );
  }

  if (!activeModal) return null;

  // PAUSE MODAL — Compact zero-scroll 100dvh-safe layout so all 5 actions fit simultaneously at 360px+ landscape height
  if (activeModal === 'pause') {
    return (
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ duration: 0.18 }}
        className="fixed inset-0 z-40 bg-[#06090d]/82 flex items-center justify-center p-2 sm:p-4"
      >
        <motion.div
          initial={{ opacity: 0, scale: 0.985 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
          role="dialog"
          aria-modal="true"
          aria-label="Game Paused"
          data-testid="pause-menu-dialog"
          className="ti-rgb-box relative w-full max-w-lg max-h-[calc(100dvh-16px)] overflow-y-auto bg-[#0c1117]/98 border border-[#cfa253]/70 p-3 sm:p-5 flex flex-col gap-2.5 sm:gap-3.5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#25303d] pb-2">
            <div className="min-w-0">
              <div className="text-[10px] uppercase tracking-[0.2em] text-[#cfa253] font-bold">
                OPERATIONS PAUSED
              </div>
              <h2 className="font-cinzel text-base sm:text-xl font-bold text-[#f2ede2] tracking-wider truncate">
                {hud.missionTitle}
              </h2>
            </div>
            <div className="flex items-center gap-1.5 shrink-0 text-center">
              <div className="bg-[#121922] border border-[#283340] px-2 py-1">
                <div className="text-[8px] uppercase tracking-wider text-[#8d98a5]">LIVES</div>
                <div className="text-xs sm:text-sm font-bold tabular-nums text-[#e6be70] leading-tight">
                  {hud.lives}/{hud.maxLives}
                </div>
              </div>
              <div className="bg-[#121922] border border-[#283340] px-2 py-1">
                <div className="text-[8px] uppercase tracking-wider text-[#8d98a5]">KODA</div>
                <div className="text-xs sm:text-sm font-bold tabular-nums text-[#62d69f] leading-tight">
                  LV.{hud.koda.bondLevel}
                </div>
              </div>
              <div className="bg-[#121922] border border-[#283340] px-2 py-1">
                <div className="text-[8px] uppercase tracking-wider text-[#8d98a5]">CREDITS</div>
                <div className="text-xs sm:text-sm font-bold tabular-nums text-[#f0ebe0] leading-tight">
                  {hud.credits}
                </div>
              </div>
            </div>
          </div>

          <div className="flex flex-col gap-2">
            <button
              type="button"
              data-testid="pause-resume-btn"
              {...instantAction(onResume)}
              className="w-full py-2 sm:py-2.5 bg-[#cfa253] hover:bg-[#e5b865] active:scale-[0.97] transition-transform duration-75 text-[#090d11] font-bold text-xs tracking-[0.18em] uppercase cursor-pointer touch-manipulation"
            >
              RESUME OPERATION
            </button>

            <div className="grid grid-cols-2 gap-1.5 sm:gap-2">
              <button
                type="button"
                data-testid="pause-restart-btn"
                {...instantAction(onRestartCheckpoint)}
                className="w-full py-2 sm:py-2.5 px-2 bg-[#151e28] hover:bg-[#1e2b38] active:scale-[0.97] transition-transform duration-75 border border-[#32404e] text-[#e6e0d2] font-semibold text-[11px] sm:text-xs tracking-[0.12em] uppercase cursor-pointer touch-manipulation"
              >
                RESTART LAST CHECKPOINT
              </button>
              <button
                type="button"
                data-testid="pause-quicksave-btn"
                {...instantAction(() => onSaveToSlot('slot1'))}
                className="w-full py-2 sm:py-2.5 px-2 bg-[#151e28] hover:bg-[#1e2b38] active:scale-[0.97] transition-transform duration-75 border border-[#32404e] text-[#62d69f] font-semibold text-[11px] sm:text-xs tracking-[0.12em] uppercase cursor-pointer touch-manipulation"
              >
                QUICK SAVE TO SLOT 1
              </button>
              {onOpenSettings && (
                <button
                  type="button"
                  data-testid="pause-settings-btn"
                  {...instantAction(onOpenSettings)}
                  className="w-full py-2 sm:py-2.5 px-2 bg-[#151e28] hover:bg-[#1e2b38] active:scale-[0.97] transition-transform duration-75 border border-[#32404e] text-[#cfa253] font-semibold text-[11px] sm:text-xs tracking-[0.12em] uppercase cursor-pointer touch-manipulation"
                >
                  SETTINGS &amp; HUD LAYOUT
                </button>
              )}
              <button
                type="button"
                data-testid="pause-main-menu-btn"
                {...instantAction(onReturnTitle)}
                className={`w-full py-2 sm:py-2.5 px-2 bg-[#1c1416] hover:bg-[#2b1c1f] active:scale-[0.97] transition-transform duration-75 border border-[#4c2c30] text-[#e09890] font-semibold text-[11px] sm:text-xs tracking-[0.14em] uppercase cursor-pointer touch-manipulation ${
                  onOpenSettings ? '' : 'col-span-2'
                }`}
              >
                MAIN MENU
              </button>
            </div>
          </div>
        </motion.div>
      </motion.div>
    );
  }

  // FULL-SCREEN TACTICAL SECTOR MAP MODAL & LIVE "GO HERE" DESTINATION NAVIGATION
  if (activeModal === 'map') {
    const activeMission = MISSIONS.find((m) => m.id === hud.missionId) ?? MISSIONS[0];
    const hasCustomWp = Boolean(hud.customWaypoint);
    const activeTargetX = hud.customWaypoint ? hud.customWaypoint.x : activeMission.targetPos.x;
    const activeTargetZ = hud.customWaypoint ? hud.customWaypoint.z : activeMission.targetPos.z;
    const matchedLandmark = WORLD_LANDMARKS.find(
      (lm) => Math.hypot(lm.x - activeTargetX, lm.z - activeTargetZ) < 10,
    );
    const cleanLandmarkName = (raw: string) => raw.replace(/\s*\([^)]*\)/g, '').trim();
    const destName = hasCustomWp
      ? matchedLandmark
        ? cleanLandmarkName(matchedLandmark.name)
        : 'Custom Waypoint'
      : matchedLandmark
        ? cleanLandmarkName(matchedLandmark.name)
        : activeMission.title;
    const destUpper = destName.toUpperCase();
    const destDistance = Math.max(
      0,
      Math.round(Math.hypot(activeTargetX - hud.playerX, activeTargetZ - hud.playerZ)),
    );

    const playerPct = worldToMapPercent(hud.playerX, hud.playerZ);
    const destPct = worldToMapPercent(activeTargetX, activeTargetZ);
    const kodaEnt = hud.minimapEntities.find((ent) => ent.type === 'koda');
    const kodaPct = kodaEnt ? worldToMapPercent(kodaEnt.x, kodaEnt.z) : null;
    const bridgePct = worldToMapPercent(
      MISTFALL_BRIDGE_DECK.centerX,
      MISTFALL_BRIDGE_DECK.centerZ,
    );
    const riverPoints = Array.from({ length: 24 }, (_, i) => {
      const wz = -WORLD_PLAYABLE_RADIUS + (i / 23) * (WORLD_PLAYABLE_RADIUS * 2);
      const pt = worldToMapPercent(riverCenterX(wz), wz);
      return `${pt.leftPct.toFixed(2)},${pt.topPct.toFixed(2)}`;
    }).join(' ');
    const playerDeg = Math.round((-hud.playerYaw * 180) / Math.PI);
    const quickChipIds = ['camp', 'outpost', 'helipad', 'village', 'industrial', 'crypt'] as const;
    const quickChips = quickChipIds
      .map((id) => WORLD_LANDMARKS.find((lm) => lm.id === id))
      .filter((lm): lm is (typeof WORLD_LANDMARKS)[number] => Boolean(lm));
    const mapPalette = COLORBLIND_HUD_PALETTES[settings.colorblindMode ?? 'none'];

    const placeTagBelow = destPct.topPct < 22;
    const yShift = placeTagBelow ? '18px' : 'calc(-100% - 16px)';
    const calloutTransform = `translate(-${destPct.leftPct.toFixed(1)}%, ${yShift})`;

    return (
      <div
        data-testid="full-tactical-map-modal"
        role="dialog"
        aria-modal="true"
        aria-label="Full-Screen Tactical Sector Map"
        className="fixed inset-0 z-[120] bg-[#04070b]/94 flex flex-col items-center justify-between p-1.5 sm:p-3 gap-1.5 sm:gap-2 select-none overflow-hidden"
      >
        {/* Top Header & Live Destination Callout Bar */}
        <div
          data-testid="map-modal-header"
          className="w-full max-w-5xl flex items-center justify-between gap-1.5 sm:gap-2 px-2 py-1 sm:px-2.5 sm:py-1.5 bg-[#090e14] border border-[#cfa253]/55 shrink-0"
        >
          <div className="flex items-center gap-1.5 sm:gap-2.5 min-w-0">
            <Navigation className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-[#f5c84c] shrink-0" aria-hidden="true" />
            <span className="hidden md:inline font-cinzel text-xs sm:text-sm font-bold tracking-[0.14em] uppercase text-[#f2ede2] whitespace-nowrap">
              TACTICAL SECTOR MAP
            </span>
            <span
              data-testid="map-modal-destination-banner"
              className="px-1.5 sm:px-2 py-0.5 bg-[#161e28] border border-[#f5c84c]/70 text-[10px] sm:text-xs font-bold tracking-[0.06em] sm:tracking-[0.08em] uppercase text-[#f5c84c] truncate tabular-nums"
            >
              DESTINATION: {destUpper} — {destDistance}m
            </span>
          </div>

          <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
            <button
              type="button"
              data-testid="map-fast-travel-btn"
              {...instantAction(() => onFastTravel(activeTargetX, activeTargetZ, destName))}
              className="min-h-[28px] sm:min-h-[34px] px-2 sm:px-2.5 py-0.5 sm:py-1 bg-[#14202b] hover:bg-[#cfa253] hover:text-[#090d11] border border-[#3a4a5c] text-[9px] sm:text-[10px] font-bold uppercase tracking-wider text-[#d8e1eb] cursor-pointer whitespace-nowrap touch-manipulation"
            >
              FAST TRAVEL
            </button>
            {hud.customWaypoint && onSetCustomWaypoint && (
              <button
                type="button"
                data-testid="clear-custom-waypoint-btn"
                {...instantAction(() => onSetCustomWaypoint(null, null))}
                className="min-h-[28px] sm:min-h-[34px] px-2 sm:px-2.5 py-0.5 sm:py-1 bg-[#221912] hover:bg-[#cfa253] hover:text-[#090d11] border border-[#cfa253]/75 text-[9px] sm:text-[10px] font-bold uppercase tracking-wider text-[#f5c84c] cursor-pointer whitespace-nowrap touch-manipulation"
              >
                CLEAR WAYPOINT
              </button>
            )}
            <button
              type="button"
              data-testid="tactical-map-close-btn"
              {...instantAction(onClose)}
              aria-label="Close Tactical Sector Map"
              className="min-h-[28px] sm:min-h-[34px] px-2 sm:px-2.5 py-0.5 sm:py-1 bg-[#1b1416] hover:bg-[#cfa253] hover:text-[#090d11] border border-[#523438] text-[9px] sm:text-[10px] font-bold uppercase tracking-wider text-[#f2dedc] flex items-center gap-1 cursor-pointer whitespace-nowrap touch-manipulation"
            >
              <span>CLOSE</span>
              <X className="w-3 h-3 sm:w-3.5 sm:h-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Center Full Framed 2048x2048 Tactical Sector Map Surface (aspect-square max-h-[88dvh] max-w-[92vw]) */}
        <TacticalMapSquareStage
          onPointerDown={(e) => {
            if (!onSetCustomWaypoint) return;
            const rect = e.currentTarget.getBoundingClientRect();
            if (rect.width <= 0 || rect.height <= 0) return;
            const leftPct = ((e.clientX - rect.left) / rect.width) * 100;
            const topPct = ((e.clientY - rect.top) / rect.height) * 100;
            const { x, z } = mapPercentToWorld(leftPct, topPct);
            onSetCustomWaypoint(x, z);
          }}
        >
            {isBundledLocalAssetPresent(ATTACHED_ASSETS.worldMap) ? (
              <img
                src={ATTACHED_ASSETS.worldMap}
                alt="Throne of Immortals — Tactical Sector Map"
                referrerPolicy="no-referrer"
                decoding="async"
                loading="lazy"
                className="w-full h-full object-contain block select-none pointer-events-none"
              />
            ) : (
              <div className="w-full h-full bg-[#0b151c]" />
            )}

            {/* Vector Route Line, Mistfall Bridge Marker, Restricted Zones & Dynamic Entities */}
            <svg
              viewBox="0 0 100 100"
              data-testid="topographic-tactical-map-svg"
              className="absolute inset-0 w-full h-full pointer-events-none"
              aria-hidden="true"
            >
              <g data-testid="tactical-map-river-layer" opacity="0.24">
                <polyline
                  points={riverPoints}
                  fill="none"
                  stroke="#38bdf8"
                  strokeWidth="0.9"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <g data-testid="tactical-map-bridge-marker">
                  <rect
                    x={bridgePct.leftPct - 1.8}
                    y={bridgePct.topPct - 0.9}
                    width="3.6"
                    height="1.8"
                    rx="0.4"
                    fill="#9a6b39"
                    stroke="#f3d28f"
                    strokeWidth="0.35"
                  />
                </g>
              </g>

              {RESTRICTED_ZONES.map((zone) => {
                const zPt = worldToMapPercent(zone.x, zone.z);
                const radiusPct = (zone.radius / (WORLD_PLAYABLE_RADIUS * 2)) * 88;
                const unlocked = zone.isUnlocked(
                  hud.missionId,
                  hud.completedMissions,
                  hud.completedMissions.length >= MISSIONS.length,
                );
                return (
                  <circle
                    key={zone.id}
                    data-testid={`map-zone-${zone.id}`}
                    cx={zPt.leftPct}
                    cy={zPt.topPct}
                    r={radiusPct}
                    fill={unlocked ? 'rgba(52,211,153,0.05)' : 'rgba(239,68,68,0.12)'}
                    stroke={unlocked ? '#34d399' : '#f87171'}
                    strokeOpacity={unlocked ? 0.32 : 0.72}
                    strokeWidth="0.45"
                    strokeDasharray={unlocked ? '1.2 1.6' : '1.8 1'}
                  />
                );
              })}

              {/* Animated Dashed Gold / Cyan Navigation Route Line from Player -> Active Destination */}
              <g data-testid="tactical-map-route-line">
                <line
                  x1={playerPct.leftPct}
                  y1={playerPct.topPct}
                  x2={destPct.leftPct}
                  y2={destPct.topPct}
                  stroke="#04080d"
                  strokeOpacity="0.82"
                  strokeWidth="1.35"
                  strokeLinecap="round"
                />
                <line
                  x1={playerPct.leftPct}
                  y1={playerPct.topPct}
                  x2={destPct.leftPct}
                  y2={destPct.topPct}
                  stroke="#38bdf8"
                  strokeWidth="0.72"
                  strokeDasharray="2.2 1.6"
                  strokeLinecap="round"
                >
                  <animate
                    attributeName="stroke-dashoffset"
                    from="0"
                    to="-7.6"
                    dur="0.85s"
                    repeatCount="indefinite"
                  />
                </line>
                <line
                  x1={playerPct.leftPct}
                  y1={playerPct.topPct}
                  x2={destPct.leftPct}
                  y2={destPct.topPct}
                  stroke="#f5c84c"
                  strokeOpacity="0.88"
                  strokeWidth="0.42"
                  strokeDasharray="1.1 2.7"
                  strokeLinecap="round"
                >
                  <animate
                    attributeName="stroke-dashoffset"
                    from="0"
                    to="-7.6"
                    dur="0.85s"
                    repeatCount="indefinite"
                  />
                </line>
              </g>

              {hud.minimapEntities.map((ent) => {
                if (ent.type === 'koda' || ent.type === 'objective') return null;
                const pt = worldToMapPercent(ent.x, ent.z);
                const fill =
                  ent.type === 'boss'
                    ? mapPalette.boss
                    : ent.type === 'enemy'
                      ? mapPalette.enemy
                      : ent.type === 'squad'
                        ? mapPalette.ally
                        : ent.type === 'intel'
                          ? mapPalette.intel
                          : mapPalette.vehicle;
                return (
                  <circle
                    key={ent.id}
                    cx={pt.leftPct}
                    cy={pt.topPct}
                    r={ent.type === 'boss' ? 1.55 : 1.0}
                    fill={fill}
                    stroke="#070a0e"
                    strokeWidth="0.28"
                  />
                );
              })}
            </svg>

            {/* Koda Gold Marker */}
            {kodaPct && (
              <div
                data-testid="full-map-koda-dot"
                className="absolute pointer-events-none"
                style={{
                  left: `${kodaPct.leftPct}%`,
                  top: `${kodaPct.topPct}%`,
                  transform: 'translate(-50%, -50%)',
                }}
              >
                <div
                  className="w-3 h-3 rounded-full border-2 border-[#080c11]"
                  style={{
                    backgroundColor: mapPalette.koda,
                    boxShadow: '0 0 8px rgba(245,158,11,0.95)',
                  }}
                />
              </div>
            )}

            {/* Player Directional Arrow Pin */}
            <div
              data-testid="full-map-player-arrow"
              className="absolute pointer-events-none z-10"
              style={{
                left: `${playerPct.leftPct}%`,
                top: `${playerPct.topPct}%`,
                transform: 'translate(-50%, -50%)',
              }}
            >
              <div
                className="w-6 h-6 flex items-center justify-center"
                style={{ transform: `rotate(${playerDeg}deg)` }}
              >
                <svg viewBox="0 0 20 20" className="w-5 h-5 drop-shadow-[0_2px_4px_rgba(0,0,0,0.95)]" aria-hidden="true">
                  <polygon points="10,2 16,17 10,13 4,17" fill="#ffffff" stroke="#080c10" strokeWidth="1.5" />
                </svg>
              </div>
              <span className="block -mt-1 text-center text-[8px] font-extrabold tracking-widest text-white bg-[#06090d]/85 px-1 border border-white/40">
                YOU
              </span>
            </div>

            {/* Active Destination Beacon + Floating "GO HERE: [Location] • [XX]m" Callout */}
            <div
              data-testid="full-map-destination-pin"
              className="absolute pointer-events-none z-20"
              style={{
                left: `${destPct.leftPct}%`,
                top: `${destPct.topPct}%`,
                transform: 'translate(-50%, -50%)',
              }}
            >
              <div
                className={`w-5 h-5 sm:w-6 sm:h-6 rotate-45 border-2 flex items-center justify-center ${
                  hasCustomWp
                    ? 'border-[#38bdf8] bg-[#071520]/85 shadow-[0_0_14px_rgba(56,189,248,0.95)]'
                    : 'border-[#f5c84c] bg-[#1c1406]/85 shadow-[0_0_14px_rgba(245,200,76,0.95)]'
                }`}
              >
                <div className={`w-1.5 h-1.5 sm:w-2 sm:h-2 ${hasCustomWp ? 'bg-[#38bdf8]' : 'bg-[#f5c84c]'}`} />
              </div>
            </div>

            <div
              data-testid="map-go-here-callout"
              className="absolute pointer-events-none z-30 max-w-[94%] whitespace-nowrap"
              style={{
                left: `${destPct.leftPct}%`,
                top: `${destPct.topPct}%`,
                transform: calloutTransform,
              }}
            >
              <div
                className={`px-1.5 lg:px-2 py-0.5 border text-[10px] lg:text-xs font-extrabold uppercase tracking-[0.04em] lg:tracking-[0.08em] shadow-[0_4px_14px_rgba(0,0,0,0.95)] truncate tabular-nums ${
                  hasCustomWp
                    ? 'bg-[#06131c]/95 border-[#38bdf8] text-[#e0f2fe]'
                    : 'bg-[#171106]/95 border-[#f5c84c] text-[#fef3c7]'
                }`}
              >
                GO HERE: {destUpper} • {destDistance}m
              </div>
            </div>
        </TacticalMapSquareStage>

        {/* Bottom Landmark Quick-Select Chips (6 Canonical Sectors) */}
        <div
          data-testid="map-modal-chips-bar"
          className="w-full max-w-5xl flex flex-nowrap items-center justify-start lg:justify-center gap-1 lg:gap-1.5 px-1.5 lg:px-2 py-1 overflow-x-auto bg-[#090e14]/95 border border-[#283340] shrink-0"
        >
          <span className="hidden 2xl:inline text-[9px] font-bold uppercase tracking-[0.14em] text-[#9aa5b2] mr-1 whitespace-nowrap">
            TAP MAP OR SELECT SECTOR:
          </span>
          {quickChips.map((lm) => {
            const chipName = lm.id === 'crypt' ? 'Hidden Crypt' : cleanLandmarkName(lm.name);
            const dist = Math.round(Math.hypot(lm.x - hud.playerX, lm.z - hud.playerZ));
            const isSelected = Math.hypot(activeTargetX - lm.x, activeTargetZ - lm.z) < 6;
            return (
              <button
                key={lm.id}
                type="button"
                data-testid={`map-pin-${lm.id}`}
                {...instantAction(() => {
                  if (onSetCustomWaypoint) {
                    onSetCustomWaypoint(lm.x, lm.z);
                  } else {
                    onFastTravel(lm.x, lm.z, chipName);
                  }
                })}
                className={`shrink-0 px-1.5 lg:px-2 py-0.5 lg:py-1 border text-[9px] lg:text-[10px] font-bold uppercase tracking-[0.04em] lg:tracking-wider cursor-pointer whitespace-nowrap tabular-nums touch-manipulation ${
                  isSelected
                    ? 'bg-[#cfa253] text-[#080b0e] border-[#f5d58c]'
                    : 'bg-[#111923] text-[#e6e0d2] border-[#314050] hover:border-[#cfa253]'
                }`}
              >
                {chipName} · {dist}m
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  // SAVE / LOAD MANAGER
  if (activeModal === 'saves') {
    const slotIds = ['autosave', 'slot1', 'slot2', 'slot3'];
    return (
      <ModalFrame title="SAVE & LOAD CAMPAIGN" subtitle="OFFLINE LOCAL STORAGE · MULTIPLE SLOTS" onClose={onClose}>
        <div className="space-y-3">
          {slotIds.map((sid) => {
            const data = saveSlots[sid];
            const isAuto = sid === 'autosave';
            return (
              <div
                key={sid}
                className="p-4 bg-[#111821] border border-[#2a3644] flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div>
                  <div className="text-xs font-bold tracking-[0.16em] uppercase text-[#cfa253]">
                    {isAuto ? 'AUTOSAVE CHECKPOINT' : `MANUAL ${sid.toUpperCase()}`}
                  </div>
                  {data ? (
                    <>
                      <div className="text-sm font-bold text-[#f0ebe0] mt-0.5">{data.missionTitle}</div>
                      <div className="text-xs text-[#9aa5b2] mt-0.5 tabular-nums">
                        Saved {data.savedAt} · HP {data.hp} · Lives {data.lives} · Koda XP {data.kodaBondXp} · {data.credits} CR
                      </div>
                    </>
                  ) : (
                    <div className="text-xs text-[#737e8a] mt-1">Empty Save Slot</div>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  {hud.phase !== 'title' && !isAuto && (
                    <button
                      type="button"
                      {...instantAction(() => onSaveToSlot(sid))}
                      className="flex items-center gap-1.5 px-3 py-1.5 bg-[#1b2733] hover:bg-[#cfa253] hover:text-[#090d11] border border-[#cfa253]/60 text-xs font-bold uppercase cursor-pointer touch-pan-y"
                    >
                      <Save className="w-3.5 h-3.5" /> Save
                    </button>
                  )}
                  {data && (
                    <>
                      <button
                        type="button"
                        {...instantAction(() => onLoadSlot(data))}
                        className="flex items-center gap-1.5 px-3.5 py-1.5 bg-[#cfa253] hover:bg-[#e5b865] text-[#090d11] text-xs font-bold uppercase cursor-pointer touch-pan-y"
                      >
                        <Play className="w-3.5 h-3.5" /> Load
                      </button>
                      <button
                        type="button"
                        {...instantAction(() => onDeleteSlot(sid))}
                        aria-label={`Delete ${sid}`}
                        className="p-1.5 bg-[#241618] hover:bg-[#3a1f22] border border-[#542c30] text-[#e08c84] cursor-pointer touch-pan-y"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {/* PERMANENT SETTINGS & PROGRESS JSON BACKUP / RESTORE UTILITY IN SAVE MANAGER */}
        <div
          data-testid="saves-json-backup-card"
          className="mt-5 p-3.5 bg-[#0e151f] border border-[#cfa253]/55 space-y-2.5 text-xs"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="font-bold uppercase tracking-wider text-[#f0cf88]">
                Settings &amp; Campaign Progress JSON Backup / Restore
              </div>
              <div className="text-[11px] text-[#9cb0c2] font-body">
                Export or import all 4 save slots, Armory unlocks, and Tactical Settings as portable JSON, or restore from local snapshot.
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                data-testid="btn-saves-export-json-backup"
                {...instantAction(() => {
                  const json = serializeLocalProgressBackup(settings, customization, saveSlots);
                  scheduleIdleStorageSet(LOCAL_BACKUP_STORAGE_KEY, json);
                  setBackupJsonDraft(json);
                  setBackupDrawerOpen(true);
                  setBackupStatusMsg({
                    ok: true,
                    text: 'Exported JSON backup snapshot and saved to localStorage recovery cache.',
                  });
                })}
                className="px-3 py-1.5 bg-[#cfa253] hover:bg-[#e5b865] text-[#090d11] font-bold uppercase tracking-wider text-[11px] cursor-pointer touch-pan-y flex items-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" />
                Export JSON Backup
              </button>
              <button
                type="button"
                data-testid="btn-saves-toggle-import-json"
                {...instantAction(() => setBackupDrawerOpen((prev) => !prev))}
                className="px-3 py-1.5 bg-[#162230] hover:bg-[#213245] text-[#e6dfd2] border border-[#32465c] font-bold uppercase tracking-wider text-[11px] cursor-pointer touch-pan-y"
              >
                {backupDrawerOpen ? 'Hide JSON Box' : 'Import / Restore JSON'}
              </button>
            </div>
          </div>

          {backupDrawerOpen && (
            <div className="space-y-2 pt-1">
              <textarea
                data-testid="input-backup-json-textarea"
                rows={4}
                value={backupJsonDraft}
                onChange={(e) => setBackupJsonDraft(e.target.value)}
                placeholder='Paste exported "com.throneofimmortals.game" JSON backup here...'
                className="w-full p-2 bg-[#080d13] border border-[#2a394a] text-[11px] font-mono text-[#dce6f0]"
              />
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  data-testid="btn-saves-apply-import-json"
                  {...instantAction(() => {
                    const parsed = parseLocalProgressBackup(
                      backupJsonDraft,
                      DEFAULT_SETTINGS,
                      DEFAULT_CUSTOMIZATION,
                    );
                    if (!parsed.ok) {
                      setBackupStatusMsg({ ok: false, text: parsed.error });
                      return;
                    }
                    onImportProgressBackup?.(parsed.payload);
                    setBackupStatusMsg({
                      ok: true,
                      text: `Restored settings, Armory unlocks, and ${parsed.validSaveCount} campaign save slot(s).`,
                    });
                  })}
                  className="px-3 py-1.5 bg-[#206a4e] hover:bg-[#2a8664] text-white font-bold uppercase tracking-wider text-[11px] cursor-pointer touch-pan-y"
                >
                  Apply Imported JSON Backup
                </button>
                <button
                  type="button"
                  data-testid="btn-saves-restore-cached-snapshot"
                  {...instantAction(() => {
                    let cached = '';
                    try {
                      cached = localStorage.getItem(LOCAL_BACKUP_STORAGE_KEY) || '';
                    } catch {
                      cached = '';
                    }
                    if (!cached) {
                      setBackupStatusMsg({
                        ok: false,
                        text: 'No cached localStorage backup snapshot found yet. Tap Export JSON Backup first.',
                      });
                      return;
                    }
                    const parsed = parseLocalProgressBackup(cached, DEFAULT_SETTINGS, DEFAULT_CUSTOMIZATION);
                    if (!parsed.ok) {
                      setBackupStatusMsg({ ok: false, text: parsed.error });
                      return;
                    }
                    setBackupJsonDraft(cached);
                    onImportProgressBackup?.(parsed.payload);
                    setBackupStatusMsg({
                      ok: true,
                      text: `Restored cached snapshot (${parsed.validSaveCount} save slot(s)) from localStorage.`,
                    });
                  })}
                  className="px-3 py-1.5 bg-[#182534] hover:bg-[#223449] text-[#a7d4ff] border border-[#2f4761] font-bold uppercase tracking-wider text-[11px] cursor-pointer touch-pan-y"
                >
                  Restore Last Cached Snapshot
                </button>
              </div>
            </div>
          )}

          {backupStatusMsg && (
            <div
              data-testid="backup-restore-status"
              className={`px-2.5 py-1.5 border text-[11px] font-body ${
                backupStatusMsg.ok
                  ? 'bg-[#0c2218] border-[#2e7d5b] text-[#9be8c2]'
                  : 'bg-[#281316] border-[#8c3840] text-[#ffb3b8]'
              }`}
            >
              {backupStatusMsg.text}
            </div>
          )}
        </div>
      </ModalFrame>
    );
  }

  // MISSION SELECT & POST-GAME HUB
  if (activeModal === 'missions') {
    return (
      <ModalFrame title="MISSION SELECT & ENDINGS" subtitle="CAMPAIGN · SIDE OPS · HIDDEN MISSIONS · NEW GAME+" onClose={onClose}>
        <div className="mb-4 p-3 bg-[#111821] border border-[#2c3846] flex flex-wrap items-center justify-between gap-2 text-xs">
          <div>
            <span className="text-[#96a1ad] uppercase tracking-wider">Endings Discovered: </span>
            <span className="font-bold text-[#cfa253] tabular-nums">{hud.unlockedEndings.length} / 4</span>
          </div>
          <button
            type="button"
            {...instantAction(() => onStartMission('m1_ashes', true))}
            className="px-3 py-1 bg-[#1e2a36] hover:bg-[#cfa253] hover:text-[#090d11] border border-[#cfa253]/60 text-[11px] font-bold uppercase tracking-wider cursor-pointer touch-pan-y"
          >
            LAUNCH NEW GAME+
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {MISSIONS.map((m) => {
            const done = hud.completedMissions.includes(m.id);
            return (
              <div
                key={m.id}
                className="p-3.5 sm:p-4 bg-[#111821] border border-[#2a3644] hover:border-[#cfa253]/70 hover:-translate-y-0.5 transition-all duration-150 flex flex-col justify-between gap-2.5 sm:gap-3"
              >
                <div>
                  <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-[0.16em]">
                    <span className={m.category === 'hidden' ? 'text-[#c496f2]' : m.category === 'side' ? 'text-[#62d69f]' : 'text-[#cfa253]'}>
                      {m.category} MISSION
                    </span>
                    {done && (
                      <span className="flex items-center gap-1 text-[#62d69f]">
                        <Check className="w-3 h-3" /> COMPLETED
                      </span>
                    )}
                  </div>
                  <div className="font-cinzel text-sm font-bold text-[#f2ede2] mt-1">{m.title}</div>
                  <div className="text-xs text-[#c7b99e]">{m.subtitle}</div>
                  <p className="text-xs font-body text-[#9ca7b3] mt-1.5 leading-relaxed">{m.description}</p>
                </div>
                <div className="flex items-center justify-between pt-2 border-t border-[#202a35]">
                  <span className="text-[11px] font-bold text-[#cfa253] tabular-nums">+{m.rewardCredits} CR</span>
                  <button
                    type="button"
                    {...instantAction(() => onStartMission(m.id, false, done))}
                    className="px-3.5 py-1.5 bg-[#cfa253] hover:bg-[#e5b865] active:scale-[0.97] text-[#090d11] text-[11px] font-bold uppercase tracking-wider transition-all duration-150 cursor-pointer touch-pan-y"
                  >
                    {done ? 'REPLAY (SAFE)' : 'DEPLOY'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        {/* Endings Tracker */}
        <div className="mt-5 pt-4 border-t border-[#26323e]">
          <div className="text-[11px] font-bold tracking-[0.18em] uppercase text-[#cfa253] mb-2">
            MULTIPLE ENDINGS ARCHIVE
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {(['good', 'bad', 'alternative', 'secret'] as const).map((eid) => {
              const unlocked = hud.unlockedEndings.includes(eid);
              return (
                <div
                  key={eid}
                  className={`p-2.5 border text-xs ${
                    unlocked ? 'bg-[#17212a] border-[#cfa253]/70 text-[#f0ebe0]' : 'bg-[#0e141b] border-[#232d37] text-[#6d7884]'
                  }`}
                >
                  <div className="font-bold uppercase tracking-wider text-[10px]">{eid} ENDING</div>
                  <div className="mt-1 truncate">{unlocked ? ENDING_CATALOG[eid].subtitle : 'Locked — Discover via choices'}</div>
                </div>
              );
            })}
          </div>
        </div>
      </ModalFrame>
    );
  }

  // CHARACTER & WEAPON CUSTOMIZATION (Always left-anchored with live 3D close-up studio turntable & 360° swipe-to-rotate on the right)
  if (activeModal === 'customize') {
    const armoryRotateSurface = (
      <div
        data-testid="armory-rotate-surface"
        aria-label="Drag horizontally to rotate 3D operator preview"
        onPointerDown={(e) => {
          if (e.pointerType === 'mouse' && e.button !== 0) return;
          armoryDragRef.current = { pointerId: e.pointerId, lastX: e.clientX };
          try {
            e.currentTarget.setPointerCapture(e.pointerId);
          } catch {
            // ignore pointer capture failures in synthetic environments
          }
          e.stopPropagation();
        }}
        onPointerMove={(e) => {
          if (armoryDragRef.current.pointerId !== e.pointerId) return;
          const dx = e.clientX - armoryDragRef.current.lastX;
          armoryDragRef.current.lastX = e.clientX;
          if (Math.abs(dx) > 0.25) {
            onRotateCustomizationPreview?.(dx * 0.012);
          }
          e.stopPropagation();
        }}
        onPointerUp={(e) => {
          if (armoryDragRef.current.pointerId === e.pointerId) {
            armoryDragRef.current.pointerId = null;
            try {
              e.currentTarget.releasePointerCapture(e.pointerId);
            } catch {
              // ignore
            }
          }
        }}
        onPointerCancel={(e) => {
          if (armoryDragRef.current.pointerId === e.pointerId) {
            armoryDragRef.current.pointerId = null;
          }
        }}
        className="pointer-events-auto flex-1 h-full relative cursor-grab active:cursor-grabbing select-none touch-none flex items-end justify-end p-2 sm:p-4"
      >
        {safeUiMode ? (
          <div className="pointer-events-auto m-auto flex flex-col items-center gap-2.5 p-5 bg-[#090e14]/92 border border-[#f59e0b]/55 text-center max-w-xs">
            <div className="text-[11px] font-bold uppercase tracking-[0.16em] text-[#f59e0b]">
              3D PREVIEW OFFLINE
            </div>
            <p className="text-[11px] text-[#cbd5e1]">
              WebGL 3D rendering is paused in Safe UI Mode.
            </p>
            {onRetry3d && (
              <button
                type="button"
                onClick={onRetry3d}
                className="px-3.5 py-1.5 bg-[#cfa253] hover:bg-[#e5b865] text-[#090d11] font-bold text-[10px] uppercase tracking-wider cursor-pointer touch-manipulation whitespace-nowrap"
              >
                RETRY 3D
              </button>
            )}
          </div>
        ) : (
          <div className="pointer-events-none px-2.5 py-1 bg-[#090e14]/80 border border-[#cfa253]/55 text-[10px] font-bold uppercase tracking-[0.16em] text-[#f0cf88]">
            DRAG TO ROTATE 360° · LIVE STUDIO VIEW
          </div>
        )}
      </div>
    );

    return (
      <ModalFrame
        title="OPERATOR ARMORY"
        subtitle={
          safeUiMode
            ? `3D PREVIEW OFFLINE · BALANCE: ${hud.credits} CR`
            : `LIVE 3D STUDIO PREVIEW · BALANCE: ${hud.credits} CR`
        }
        alignRight={true}
        onClose={onClose}
        sideOverlay={armoryRotateSurface}
      >
        {/* Operator Dossier & Standalone Tactical Combat Gloves (Attached Images 2 & 4) */}
        <div
          data-testid="armory-gloves-and-operator-showcase"
          className="mb-3.5 grid grid-cols-2 gap-2.5 bg-[#0e151d] border border-[#2a3746] p-2.5"
        >
          <div className="flex items-center gap-2.5">
            <div className="relative w-12 h-14 border border-[#cfa253]/65 bg-gradient-to-b from-[#1a2430] to-[#0a0f15] shrink-0 overflow-hidden flex items-center justify-center">
              <span className="font-cinzel text-[11px] font-bold tracking-wider text-[#cfa253]">KV-0</span>
              {isBundledLocalAssetPresent(ATTACHED_ASSETS.portraits.protagonist) && (
                <img
                  src={ATTACHED_ASSETS.portraits.protagonist}
                  alt="Kaelen Voss (IMMORTAL-0)"
                  onError={(e) => {
                    e.currentTarget.style.display = 'none';
                  }}
                  className="absolute inset-0 w-full h-full object-cover object-top"
                />
              )}
            </div>
            <div className="min-w-0">
              <div className="text-[9px] font-bold uppercase tracking-[0.16em] text-[#cfa253]">
                IMMORTAL-0 // OPERATOR
              </div>
              <div className="text-xs font-bold text-[#f2ede2] truncate">Kaelen &ldquo;Ash&rdquo; Voss</div>
              <div className="text-[10px] text-[#94a0ad] truncate">Skull Ballistic Half-Mask · Unit Crest</div>
            </div>
          </div>

          <div
            data-testid="armory-tactical-gloves-card"
            className="flex items-center gap-2.5 border-l border-[#232f3c] pl-2.5"
          >
            <div className="relative w-14 h-14 border border-[#cfa253]/65 bg-gradient-to-b from-[#17212b] to-[#080c10] shrink-0 overflow-hidden flex items-center justify-center">
              <span className="text-[9px] font-bold uppercase tracking-widest text-[#62d69f]">GLOVE</span>
              {isBundledLocalAssetPresent(ATTACHED_ASSETS.tacticalGloves) && (
                <img
                  src={ATTACHED_ASSETS.tacticalGloves}
                  alt="Standalone Tactical Combat Gloves"
                  onError={(e) => {
                    e.currentTarget.style.display = 'none';
                  }}
                  className="absolute inset-0 w-full h-full object-cover"
                />
              )}
            </div>
            <div className="min-w-0">
              <div className="text-[9px] font-bold uppercase tracking-[0.16em] text-[#62d69f]">
                FPS RIG // GLOVES ONLY
              </div>
              <div className="text-xs font-bold text-[#f2ede2] truncate">Carbon-Knuckle Combat Gloves</div>
              <div className="text-[10px] text-[#94a0ad] truncate">Kevlar Weave · Micro-Suede Palm · Velcro Cuff</div>
            </div>
          </div>
        </div>

        {/* Equipment & Appearance Presets Manager */}
        <div className="mb-3.5 p-2.5 bg-[#10171f] border border-[#283340]">
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-[10px] font-bold uppercase tracking-[0.16em] text-[#cfa253]">
              Saved Loadout Presets
            </span>
            <button
              type="button"
              {...instantAction(() => {
                const idx = customization.activePresetIndex ?? 0;
                const nextPresets = [...customization.presets];
                if (nextPresets[idx]) {
                  nextPresets[idx] = {
                    ...nextPresets[idx],
                    outfitId: customization.outfitId,
                    weaponSkinId: customization.weaponSkinId,
                    accessoryId: customization.accessoryId,
                  };
                  onUpdateCustomization({ ...customization, presets: nextPresets }, 0);
                }
              })}
              className="px-2 py-0.5 bg-[#1b2733] hover:bg-[#cfa253] hover:text-[#090d11] border border-[#cfa253]/60 text-[10px] font-bold uppercase cursor-pointer touch-pan-y"
            >
              SAVE CURRENT TO SLOT #{(customization.activePresetIndex ?? 0) + 1}
            </button>
          </div>
          <div className="grid grid-cols-3 gap-1.5">
            {customization.presets.map((pr, idx) => {
              const active = (customization.activePresetIndex ?? 0) === idx;
              return (
                <button
                  key={pr.name}
                  type="button"
                  {...instantAction(() =>
                    onUpdateCustomization(
                      {
                        ...customization,
                        activePresetIndex: idx,
                        outfitId: pr.outfitId,
                        weaponSkinId: pr.weaponSkinId,
                        accessoryId: pr.accessoryId,
                      },
                      0,
                    ),
                  )}
                  className={`px-2 py-1.5 text-[10px] font-bold uppercase truncate border cursor-pointer touch-pan-y ${
                    active
                      ? 'bg-[#cfa253] text-[#090d11] border-[#f0cf88]'
                      : 'bg-[#141d26] text-[#cbd3dc] border-[#2b3744] hover:border-[#cfa253]/60'
                  }`}
                >
                  {pr.name}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex gap-1.5 mb-4">
          {(['outfit', 'weapon', 'accessory', 'squad'] as const).map((t) => (
            <button
              key={t}
              type="button"
              {...instantAction(() => setCustomTab(t))}
              className={`flex-1 py-1.5 text-[11px] font-bold uppercase tracking-wider border cursor-pointer touch-pan-y ${
                customTab === t
                  ? 'bg-[#cfa253] text-[#090d11] border-[#f0cf88]'
                  : 'bg-[#131b24] text-[#b4bec8] border-[#2c3846]'
              }`}
            >
              {t}
            </button>
          ))}
        </div>

        {customTab === 'outfit' && (
          <div className="space-y-2.5">
            {OUTFIT_CATALOG.map((o) => {
              const unlocked = customization.unlockedOutfits.includes(o.id);
              const equipped = customization.outfitId === o.id;
              return (
                <div
                  key={o.id}
                  className={`p-3 border ${equipped ? 'bg-[#1a242e] border-[#cfa253]' : 'bg-[#10171f] border-[#283340]'}`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <div className="text-xs font-bold uppercase tracking-wider text-[#f2ede2]">{o.name}</div>
                      <div className="text-[11px] text-[#98a3af] font-body mt-0.5">{o.desc}</div>
                    </div>
                    {unlocked ? (
                      <button
                        type="button"
                        {...instantAction(() => onUpdateCustomization({ ...customization, outfitId: o.id }, 0))}
                        className={`px-3 py-1 text-[11px] font-bold uppercase cursor-pointer touch-pan-y ${
                          equipped ? 'bg-[#62d69f] text-[#090d11]' : 'bg-[#cfa253] text-[#090d11]'
                        }`}
                      >
                        {equipped ? 'EQUIPPED' : 'EQUIP'}
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={hud.credits < o.cost}
                        {...instantAction(
                          () =>
                            onUpdateCustomization(
                              {
                                ...customization,
                                outfitId: o.id,
                                unlockedOutfits: [...customization.unlockedOutfits, o.id],
                              },
                              o.cost,
                            ),
                          hud.credits < o.cost,
                        )}
                        className="flex items-center gap-1 px-3 py-1 bg-[#1e2a36] hover:bg-[#cfa253] hover:text-[#090d11] disabled:opacity-40 text-[11px] font-bold uppercase border border-[#cfa253]/60 cursor-pointer touch-pan-y whitespace-nowrap shrink-0"
                      >
                        <Lock className="w-3 h-3 shrink-0" /> {o.cost} CR
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {customTab === 'weapon' && (
          <div className="space-y-3">
            {/* Attached Image 1: Realistic 4-Weapon Tactical Arsenal Showcase */}
            <div data-testid="armory-weapons-arsenal-grid" className="space-y-1.5">
              <div className="text-[10px] font-bold uppercase tracking-[0.16em] text-[#cfa253]">
                Tactical Weapons Arsenal (3D PBR Viewmodels &amp; Ballistics)
              </div>
              <div className="grid grid-cols-2 gap-2">
                {(['carbine', 'sniper', 'pistol', 'grenade'] as const).map((wId) => {
                  const meta = WEAPON_SHEET_META[wId];
                  const tpl = WEAPON_TEMPLATES[wId];
                  return (
                    <div
                      key={wId}
                      data-testid={`armory-weapon-card-${wId}`}
                      className="bg-[#0b1117] border border-[#2a3744] overflow-hidden flex flex-col"
                    >
                      <div
                        className="relative w-full h-20 bg-gradient-to-br from-[#141e28] via-[#0d151d] to-[#070b10] border-b border-[#1f2a35] flex items-center justify-center overflow-hidden"
                        style={
                          isBundledLocalAssetPresent(ATTACHED_ASSETS.weaponsSheet)
                            ? {
                                backgroundImage: `url(${ATTACHED_ASSETS.weaponsSheet})`,
                                backgroundSize: '200% 200%',
                                backgroundPosition: meta.bgPosition,
                                backgroundRepeat: 'no-repeat',
                              }
                            : undefined
                        }
                        aria-label={tpl.name}
                      >
                        {!isBundledLocalAssetPresent(ATTACHED_ASSETS.weaponsSheet) && (
                          <div className="flex flex-col items-center justify-center gap-1 px-2 text-center select-none">
                            <Crosshair className="w-5 h-5 text-[#cfa253]/85" />
                            <span className="text-[9px] font-mono font-bold tracking-[0.18em] uppercase text-[#d8e3ee]">
                              {wId === 'carbine'
                                ? 'VX-47 // 5.56'
                                : wId === 'sniper'
                                  ? 'M98 // .338'
                                  : wId === 'pistol'
                                    ? 'K-9 // 9MM'
                                    : 'M67 // COMP-B'}
                            </span>
                          </div>
                        )}
                      </div>
                      <div className="p-2">
                        <div className="flex items-center justify-between text-[9px] font-bold uppercase tracking-wider text-[#cfa253]">
                          <span>{meta.code}</span>
                          <span>{meta.caliber}</span>
                        </div>
                        <div className="text-xs font-bold text-[#f2ede2] mt-0.5 truncate">{tpl.name}</div>
                        <div className="text-[9px] text-[#8d9aa7] truncate mt-0.5">{meta.specLine}</div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="text-[10px] font-bold uppercase tracking-[0.16em] text-[#cfa253] pt-1">
              Weapon Receiver Finish &amp; Camo Skins
            </div>
            {WEAPON_SKIN_CATALOG.map((sk) => {
              const unlocked = customization.unlockedSkins.includes(sk.id);
              const equipped = customization.weaponSkinId === sk.id;
              return (
                <div
                  key={sk.id}
                  className={`p-3 border flex items-center justify-between ${
                    equipped ? 'bg-[#1a242e] border-[#cfa253]' : 'bg-[#10171f] border-[#283340]'
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <span
                      className="w-6 h-6 border border-[#cfa253]/50"
                      style={{ backgroundColor: `#${sk.bodyColor.toString(16).padStart(6, '0')}` }}
                    />
                    <span className="text-xs font-bold uppercase tracking-wider text-[#f2ede2]">{sk.name}</span>
                  </div>
                  {unlocked ? (
                    <button
                      type="button"
                      {...instantAction(() => onUpdateCustomization({ ...customization, weaponSkinId: sk.id }, 0))}
                      className={`px-3 py-1 text-[11px] font-bold uppercase cursor-pointer touch-pan-y ${
                        equipped ? 'bg-[#62d69f] text-[#090d11]' : 'bg-[#cfa253] text-[#090d11]'
                      }`}
                    >
                      {equipped ? 'ACTIVE' : 'APPLY'}
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={hud.credits < sk.cost}
                      {...instantAction(
                        () =>
                          onUpdateCustomization(
                            {
                              ...customization,
                              weaponSkinId: sk.id,
                              unlockedSkins: [...customization.unlockedSkins, sk.id],
                            },
                            sk.cost,
                          ),
                        hud.credits < sk.cost,
                      )}
                      className="px-3 py-1 bg-[#1e2a36] disabled:opacity-40 text-[11px] font-bold uppercase border border-[#cfa253]/60 cursor-pointer touch-pan-y whitespace-nowrap shrink-0"
                    >
                      UNLOCK {sk.cost} CR
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {customTab === 'accessory' && (
          <div className="space-y-2.5">
            {ACCESSORY_CATALOG.map((acc) => {
              const unlocked = customization.unlockedAccessories.includes(acc.id);
              const equipped = customization.accessoryId === acc.id;
              return (
                <div
                  key={acc.id}
                  className={`p-3 border flex items-center justify-between gap-2 ${
                    equipped ? 'bg-[#1a242e] border-[#cfa253]' : 'bg-[#10171f] border-[#283340]'
                  }`}
                >
                  <div>
                    <div className="text-xs font-bold uppercase tracking-wider text-[#f2ede2]">{acc.name}</div>
                    <div className="text-[11px] text-[#98a3af]">{acc.desc}</div>
                  </div>
                  {unlocked ? (
                    <button
                      type="button"
                      {...instantAction(() => onUpdateCustomization({ ...customization, accessoryId: acc.id }, 0))}
                      className={`px-3 py-1 text-[11px] font-bold uppercase cursor-pointer touch-pan-y ${
                        equipped ? 'bg-[#62d69f] text-[#090d11]' : 'bg-[#cfa253] text-[#090d11]'
                      }`}
                    >
                      {equipped ? 'EQUIPPED' : 'EQUIP'}
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={hud.credits < acc.cost}
                      {...instantAction(
                        () =>
                          onUpdateCustomization(
                            {
                              ...customization,
                              accessoryId: acc.id,
                              unlockedAccessories: [...customization.unlockedAccessories, acc.id],
                            },
                            acc.cost,
                          ),
                        hud.credits < acc.cost,
                      )}
                      className="px-3 py-1 bg-[#1e2a36] disabled:opacity-40 text-[11px] font-bold uppercase border border-[#cfa253]/60 cursor-pointer touch-pan-y whitespace-nowrap shrink-0"
                    >
                      {acc.cost} CR
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {customTab === 'squad' && (
          <div className="space-y-2.5">
            {hud.squad.map((sm) => {
              const portraitUrl = getCharacterPortrait(sm.id);
              return (
                <div
                  key={sm.id}
                  data-testid={`armory-squad-card-${sm.id}`}
                  className="p-3 bg-[#10171f] border border-[#283340] flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    {portraitUrl && (
                      <div className="relative w-12 h-14 border border-[#cfa253]/65 bg-gradient-to-b from-[#17212c] to-[#090e14] shrink-0 overflow-hidden flex items-center justify-center">
                        <span
                          className="font-cinzel text-xs font-bold tracking-wider"
                          style={{ color: getOperatorCallsignMonogram(sm.id).accent }}
                        >
                          {getOperatorCallsignMonogram(sm.id).code}
                        </span>
                        {isBundledLocalAssetPresent(portraitUrl) && (
                          <img
                            src={portraitUrl}
                            alt={sm.name}
                            onError={(e) => {
                              e.currentTarget.style.display = 'none';
                            }}
                            className="absolute inset-0 w-full h-full object-cover object-top"
                          />
                        )}
                      </div>
                    )}
                    <div className="min-w-0">
                      <div className="text-xs font-bold uppercase text-[#f2ede2] truncate">{sm.name}</div>
                      <div className="text-[11px] text-[#cfa253] truncate">{sm.role} · Trust {sm.trust}%</div>
                      <div className="text-[10px] text-[#8f9aa6] truncate">{sm.bio}</div>
                    </div>
                  </div>
                  <button
                    type="button"
                    {...instantAction(() =>
                      onUpdateCustomization(
                        {
                          ...customization,
                          squadOutfits: {
                            ...customization.squadOutfits,
                            [sm.id]: ((customization.squadOutfits[sm.id] ?? 0) + 1) % 2,
                          },
                        },
                        0,
                      ),
                    )}
                    className="shrink-0 px-3 py-1.5 bg-[#1b2733] hover:bg-[#cfa253] hover:text-[#090d11] border border-[#cfa253]/60 text-[11px] font-bold uppercase cursor-pointer touch-pan-y"
                  >
                    SWAP OUTFIT ({(customization.squadOutfits[sm.id] ?? 0) === 0 ? 'RECON' : 'WINTER'})
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </ModalFrame>
    );
  }

  // OFFLINE-FIRST + OPTIONAL ONLINE HYBRID COMMAND HUB
  if (activeModal === 'online') {
    const caps = onlineService.getCapabilities();
    const latestLocalSave = saveSlots.autosave || saveSlots.slot1 || saveSlots.slot2 || saveSlots.slot3 || null;
    const localEnv = onlineService.getLocalSaveEnvelope(latestLocalSave);
    const cloudEnv = onlineService.getCloudMirrorEnvelope();
    const activeConflict = cloudConflict ?? {
      ...compareSaveConflicts(latestLocalSave, cloudEnv?.data ?? null),
      localEnvelope: localEnv,
      cloudEnvelope: cloudEnv,
    };
    const xpInLevel = onlineState.profile.xp % 250;
    const xpPct = Math.round((xpInLevel / 250) * 100);
    const bestRecordedScore = Math.max(hud.score, onlineState.profile.bestScore);
    const canSubmitRealScore = bestRecordedScore > 0;

    const runCloudSync = async () => {
      if (cloudSyncing) return;
      setCloudSyncing(true);
      setOnlineNotice(null);
      const diff = await onlineService.syncSaveWithCloud(latestLocalSave);
      setCloudConflict(diff);
      setOnlineNotice(diff.summary);
      setCloudSyncing(false);
    };

    const forceUploadLocal = async () => {
      if (!latestLocalSave) {
        setOnlineNotice('No local save slot found yet. Start a mission to create an autosave.');
        return;
      }
      setCloudSyncing(true);
      const res = await onlineService.pushSaveToCloud(latestLocalSave);
      setCloudConflict({
        ...compareSaveConflicts(latestLocalSave, latestLocalSave),
        localEnvelope: res.envelope,
        cloudEnvelope: res.envelope,
      });
      setOnlineNotice(
        res.syncedRemote
          ? `Rev.${res.envelope.meta.revision} uploaded to Firebase Cloud Save and verified.`
          : res.authRequired
            ? `Rev.${res.envelope.meta.revision} saved to local snapshot & offline outbox. Private cloud writes require Firebase Authentication.`
            : `Rev.${res.envelope.meta.revision} saved to local snapshot & queued in Offline Outbox (Offline Mode active).`,
      );
      setCloudSyncing(false);
    };

    return (
      <ModalFrame
        title="IMMORTAL COMMAND HUB"
        subtitle={`${caps.connectionLabel} · OPERATOR ${onlineState.profile.callsign} · LV.${onlineState.profile.level}`}
        onClose={onClose}
      >
        <div
          data-testid="online-connection-banner"
          className="mb-3.5 px-3 py-2 bg-[#0d151e] border border-[#2a3a4b] flex flex-wrap items-center justify-between gap-2 text-[11px]"
        >
          <div className="flex items-center gap-2">
            {caps.firebaseConfigured && caps.browserOnline ? (
              <Globe className="w-3.5 h-3.5 text-[#62d69f] shrink-0" />
            ) : (
              <WifiOff className="w-3.5 h-3.5 text-[#cfa253] shrink-0" />
            )}
            <span className="font-bold uppercase tracking-wider text-[#f2ede2]" data-testid="online-status-label">
              {caps.connectionLabel}
            </span>
            <span className="text-[#8d9aa6]">
              · KAVACH AI: {caps.kavachCloudConfigured ? 'CLOUD + LOCAL' : 'LOCAL OFFLINE ENGINE'}
            </span>
          </div>
          <div className="text-[10px] uppercase tracking-wider text-[#64d8ff] tabular-nums">
            OUTBOX QUEUE: {onlineState.pendingOutboxCount}
          </div>
        </div>

        <div className="flex flex-wrap gap-1.5 mb-4">
          {(
            [
              { id: 'profile', label: 'Profile & Awards', icon: Trophy },
              { id: 'challenges', label: 'Daily / Weekly', icon: Target },
              { id: 'cloud', label: 'Cloud Sync', icon: Cloud },
              { id: 'leaderboard', label: 'Leaderboard', icon: Shield },
              { id: 'news', label: 'News & Packs', icon: Newspaper },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            return (
              <button
                key={tab.id}
                type="button"
                data-testid={`online-tab-${tab.id}`}
                {...instantAction(() => {
                  setOnlineTab(tab.id);
                  setOnlineNotice(null);
                })}
                className={`flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-bold uppercase tracking-wider border cursor-pointer touch-pan-y ${
                  onlineTab === tab.id
                    ? 'bg-[#cfa253] text-[#090d11] border-[#f0cf88]'
                    : 'bg-[#121a23] text-[#b4bec8] border-[#2c3846] hover:border-[#cfa253]/60'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {onlineNotice && (
          <div
            data-testid="online-hub-notice"
            className="mb-3.5 px-3 py-2 bg-[#112028] border border-[#64d8ff]/55 text-xs text-[#d6f1ff]"
          >
            {onlineNotice}
          </div>
        )}

        {/* TAB 1: OPERATOR PROFILE & ACHIEVEMENTS */}
        {onlineTab === 'profile' && (
          <div className="space-y-4 text-xs">
            <div className="p-3.5 bg-[#101822] border border-[#2a3848] space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-[10px] font-bold uppercase tracking-[0.18em] text-[#64d8ff]">
                    {onlineState.profile.rankTitle} · LEVEL {onlineState.profile.level}
                  </div>
                  <div className="font-cinzel text-lg font-bold text-[#f2ede2]">
                    {onlineState.profile.callsign}
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    aria-label="Operator Callsign"
                    data-testid="online-callsign-input"
                    value={callsignDraft}
                    maxLength={20}
                    onChange={(e) => setCallsignDraft(e.target.value)}
                    className="px-2.5 py-1 bg-[#090e14] border border-[#344456] text-xs font-bold uppercase tracking-wider text-[#f0eae0] w-36 focus:outline-none focus:border-[#cfa253]"
                  />
                  <button
                    type="button"
                    data-testid="online-callsign-save"
                    {...instantAction(() => {
                      const ok = onlineService.updateCallsign(callsignDraft);
                      setOnlineNotice(
                        ok
                          ? `Operator callsign updated to ${onlineService.getState().profile.callsign}.`
                          : 'Callsign must contain 2-20 letters or numbers.',
                      );
                    })}
                    className="px-3 py-1 bg-[#cfa253] hover:bg-[#e5b865] text-[#090d11] font-bold uppercase tracking-wider cursor-pointer touch-pan-y"
                  >
                    SAVE
                  </button>
                </div>
              </div>

              <div>
                <div className="flex justify-between text-[10px] uppercase tracking-wider text-[#9aa6b2] mb-1">
                  <span>Career XP ({onlineState.profile.xp} XP)</span>
                  <span className="tabular-nums text-[#cfa253]">{xpInLevel} / 250 NEXT LV</span>
                </div>
                <div className="h-2 bg-[#1a2430] overflow-hidden">
                  <div className="h-full bg-[#cfa253]" style={{ width: `${xpPct}%` }} />
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-center">
                {[
                  { label: 'KILLS', val: onlineState.profile.totalKills },
                  { label: 'HEADSHOTS', val: onlineState.profile.totalHeadshots },
                  { label: 'MISSIONS', val: onlineState.profile.missionsCompleted },
                  { label: 'INTEL', val: onlineState.profile.intelCollected },
                  { label: 'BEST SCORE', val: onlineState.profile.bestScore },
                ].map((stat) => (
                  <div key={stat.label} className="p-2 bg-[#0c1219] border border-[#222f3c]">
                    <div className="text-[9px] uppercase tracking-wider text-[#8694a2]">{stat.label}</div>
                    <div className="text-sm font-bold tabular-nums text-[#f0eae0] mt-0.5">{stat.val}</div>
                  </div>
                ))}
              </div>
            </div>

            <div>
              <div className="text-[11px] font-bold uppercase tracking-[0.16em] text-[#cfa253] mb-2">
                Combat Achievements ({onlineState.achievements.filter((a) => a.unlocked).length} / {onlineState.achievements.length})
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {onlineState.achievements.map((ach) => {
                  const pct = Math.round((ach.progress / Math.max(1, ach.target)) * 100);
                  return (
                    <div
                      key={ach.id}
                      className={`p-3 border ${
                        ach.unlocked
                          ? 'bg-[#13221c] border-[#52c78e]/70'
                          : 'bg-[#10171f] border-[#26323f]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold uppercase tracking-wider text-[#f2ede2]">{ach.title}</span>
                        <span
                          className={`text-[10px] font-bold uppercase ${
                            ach.unlocked ? 'text-[#62d69f]' : 'text-[#cfa253]'
                          }`}
                        >
                          {ach.unlocked ? 'UNLOCKED' : `+${ach.rewardCredits} CR`}
                        </span>
                      </div>
                      <p className="text-[11px] text-[#98a4b0] font-body mt-0.5">{ach.description}</p>
                      <div className="mt-2 flex items-center gap-2">
                        <div className="flex-1 h-1.5 bg-[#1b242f]">
                          <div
                            className={`h-full ${ach.unlocked ? 'bg-[#62d69f]' : 'bg-[#cfa253]'}`}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                        <span className="text-[10px] tabular-nums text-[#b5bfc9]">
                          {ach.progress}/{ach.target}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* TAB 2: ROTATING DAILY & WEEKLY TACTICAL CHALLENGES */}
        {onlineTab === 'challenges' && (
          <div className="space-y-3 text-xs">
            <p className="text-[11px] text-[#a4b0bc] font-body">
              Complete operational objectives offline or online to earn bonus Armory Credits and Career XP.
              {!caps.firebaseConfigured && ' Currently tracking locally as Provisional (configure Firebase for cross-device verification).'}
            </p>
            {onlineState.challenges.map((ch) => {
              const pct = Math.round((ch.progress / Math.max(1, ch.target)) * 100);
              const ready = ch.progress >= ch.target && !ch.claimed;
              return (
                <div
                  key={ch.id}
                  className={`p-3.5 border flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                    ready
                      ? 'bg-[#18211b] border-[#62d69f]'
                      : 'bg-[#10171f] border-[#283442]'
                  }`}
                >
                  <div className="flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider ${
                          ch.cadence === 'daily'
                            ? 'bg-[#1a2b38] text-[#64d8ff]'
                            : 'bg-[#2a1f36] text-[#c799f7]'
                        }`}
                      >
                        {ch.cadence}
                      </span>
                      {!caps.firebaseConfigured && (
                        <span className="px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider bg-[#221d14] text-[#cfa253]">
                          LOCAL · PROVISIONAL
                        </span>
                      )}
                      <span className="font-bold uppercase tracking-wider text-[#f2ede2] truncate">{ch.title}</span>
                    </div>
                    <p className="text-[11px] text-[#98a4b0] font-body mt-1">{ch.description}</p>
                    <div className="mt-2 flex items-center gap-2">
                      <div className="flex-1 h-1.5 bg-[#1b2530]">
                        <div
                          className={`h-full ${ch.claimed ? 'bg-[#62d69f]' : 'bg-[#cfa253]'}`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                      <span className="text-[10px] tabular-nums text-[#c4cdd6]">
                        {ch.progress}/{ch.target}
                      </span>
                    </div>
                  </div>
                  <div className="shrink-0 flex items-center gap-2">
                    {ch.claimed ? (
                      <span className="px-3 py-1.5 bg-[#13261d] border border-[#459c72] text-[#7ae0af] text-[10px] font-bold uppercase">
                        CLAIMED
                      </span>
                    ) : (
                      <button
                        type="button"
                        disabled={!ready}
                        {...instantAction(() => {
                          const credits = onlineService.claimChallengeReward(ch.id);
                          if (credits > 0) {
                            onGrantCredits(credits, `CHALLENGE: ${ch.title.toUpperCase()}`);
                            setOnlineNotice(`Claimed +${credits} CR and +120 Career XP for "${ch.title}"!`);
                          }
                        }, !ready)}
                        className="px-3.5 py-1.5 bg-[#cfa253] hover:bg-[#e5b865] disabled:bg-[#1a232d] disabled:text-[#7c8894] disabled:border-[#2a3644] text-[#090d11] font-bold text-[10px] uppercase tracking-wider border border-[#f0cf88] cursor-pointer touch-pan-y"
                      >
                        {ready ? `CLAIM +${ch.rewardCredits} CR` : `+${ch.rewardCredits} CR`}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* TAB 3: VERSIONED CLOUD SAVE SYNC & 3-WAY CONFLICT RESOLUTION */}
        {onlineTab === 'cloud' && (
          <div className="space-y-4 text-xs">
            <div className="p-3.5 bg-[#101822] border border-[#2a3848] flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-2 font-bold uppercase tracking-wider text-[#f2ede2]">
                  {caps.firebaseConfigured && caps.browserOnline ? (
                    <Globe className="w-4 h-4 text-[#62d69f]" />
                  ) : (
                    <WifiOff className="w-4 h-4 text-[#cfa253]" />
                  )}
                  <span>{caps.connectionLabel}</span>
                </div>
                <div className="text-[11px] text-[#98a4b0] mt-0.5">
                  {caps.firebaseConfigured
                    ? 'Optional runtime Firebase Realtime Database configured (Read-Only health & public feeds; private cloud save writes require Authentication).'
                    : 'Offline-first local outbox active. Configure optional runtime Firebase project ID and Realtime Database URL in Settings → ONLINE & CLOUD SYNC.'}
                </div>
                <div className="text-[10px] text-[#64d8ff] mt-1 tabular-nums">
                  Pending Offline Outbox: {onlineState.pendingOutboxCount}
                  {onlineState.lastCloudSyncAt
                    ? ` · Last Snapshot: ${new Date(onlineState.lastCloudSyncAt).toLocaleString()}`
                    : ''}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  data-testid="online-cloud-sync-btn"
                  disabled={cloudSyncing}
                  {...instantAction(() => void runCloudSync(), cloudSyncing)}
                  className="px-3.5 py-2 bg-[#cfa253] hover:bg-[#e5b865] text-[#090d11] font-bold text-[11px] uppercase tracking-wider cursor-pointer touch-pan-y"
                >
                  {cloudSyncing ? 'CHECKING...' : 'CHECK SYNC'}
                </button>
                <button
                  type="button"
                  disabled={cloudSyncing || !latestLocalSave}
                  {...instantAction(() => void forceUploadLocal(), cloudSyncing || !latestLocalSave)}
                  className="px-3 py-2 bg-[#182330] hover:bg-[#223244] disabled:opacity-45 border border-[#3a4b5d] text-[#e6e0d2] font-bold text-[11px] uppercase tracking-wider cursor-pointer touch-pan-y"
                >
                  {caps.firebaseConfigured ? 'PUSH CLOUD' : 'SNAPSHOT LOCAL'}
                </button>
              </div>
            </div>

            <div className="p-3.5 bg-[#0e151d] border border-[#2a3644] space-y-3">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <span className="font-bold uppercase tracking-wider text-[#cfa253]">
                  Save Conflict Status: {activeConflict.status.replace('_', ' ').toUpperCase()}
                </span>
                {activeConflict.localSave && activeConflict.cloudSave && onKeepBothCloudConflict && (
                  <button
                    type="button"
                    data-testid="online-keep-both-btn"
                    {...instantAction(() => {
                      if (activeConflict.localSave && activeConflict.cloudSave) {
                        onKeepBothCloudConflict(activeConflict.localSave, activeConflict.cloudSave);
                        setOnlineNotice(
                          'Backed up local save into a free manual slot and loaded the Cloud snapshot.',
                        );
                      }
                    })}
                    className="px-2.5 py-1 bg-[#1e2736] hover:bg-[#64d8ff] hover:text-[#090d11] border border-[#64d8ff]/60 text-[#aee7ff] text-[10px] font-bold uppercase tracking-wider cursor-pointer touch-pan-y"
                  >
                    KEEP BOTH (CREATE BACKUP)
                  </button>
                )}
              </div>
              <p className="text-[11px] text-[#b4bec8] font-body">{activeConflict.summary}</p>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="p-3 bg-[#121b24] border border-[#2d3b49] space-y-1.5">
                  <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-[#64d8ff]">
                    <span>THIS DEVICE (LOCAL)</span>
                    {activeConflict.localEnvelope && (
                      <span className="tabular-nums text-[#8ea0b2]">
                        Rev.{activeConflict.localEnvelope.meta.revision} · #{activeConflict.localEnvelope.meta.contentHash.slice(0, 6)}
                      </span>
                    )}
                  </div>
                  {activeConflict.localSave ? (
                    <>
                      <div className="font-bold text-[#f0eae0]">{activeConflict.localSave.missionTitle}</div>
                      <div className="text-[10px] text-[#98a4b0] tabular-nums">
                        Score {activeConflict.localSave.score} · Kills {activeConflict.localSave.kills} · {activeConflict.localSave.credits} CR
                      </div>
                      <div className="text-[10px] text-[#7f8c99] tabular-nums">{activeConflict.localSave.savedAt}</div>
                      <button
                        type="button"
                        {...instantAction(() => void forceUploadLocal())}
                        className="mt-2 w-full py-1.5 bg-[#1b2836] hover:bg-[#cfa253] hover:text-[#090d11] border border-[#cfa253]/60 text-[10px] font-bold uppercase cursor-pointer touch-pan-y"
                      >
                        KEEP LOCAL &amp; QUEUE UPLOAD
                      </button>
                    </>
                  ) : (
                    <div className="text-[11px] text-[#7f8c99]">No local save on this device yet.</div>
                  )}
                </div>

                <div className="p-3 bg-[#121b24] border border-[#2d3b49] space-y-1.5">
                  <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-[#62d69f]">
                    <span>CLOUD SNAPSHOT</span>
                    {activeConflict.cloudEnvelope && (
                      <span className="tabular-nums text-[#8ea0b2]">
                        Rev.{activeConflict.cloudEnvelope.meta.revision} · #{activeConflict.cloudEnvelope.meta.contentHash.slice(0, 6)}
                      </span>
                    )}
                  </div>
                  {activeConflict.cloudSave ? (
                    <>
                      <div className="font-bold text-[#f0eae0]">{activeConflict.cloudSave.missionTitle}</div>
                      <div className="text-[10px] text-[#98a4b0] tabular-nums">
                        Score {activeConflict.cloudSave.score} · Kills {activeConflict.cloudSave.kills} · {activeConflict.cloudSave.credits} CR
                      </div>
                      <div className="text-[10px] text-[#7f8c99] tabular-nums">{activeConflict.cloudSave.savedAt}</div>
                      <button
                        type="button"
                        {...instantAction(() => {
                          if (activeConflict.cloudSave) {
                            onApplyCloudSave(activeConflict.cloudSave);
                          }
                        })}
                        className="mt-2 w-full py-1.5 bg-[#162d24] hover:bg-[#62d69f] hover:text-[#090d11] border border-[#52c78e]/65 text-[10px] font-bold uppercase cursor-pointer touch-pan-y"
                      >
                        USE CLOUD &amp; LOAD
                      </button>
                    </>
                  ) : (
                    <div className="text-[11px] text-[#7f8c99]">No verified cloud snapshot recorded yet.</div>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* TAB 4: HONEST LEADERBOARD (ZERO FAKE SEEDS, REQUIRES REAL SCORE > 0) */}
        {onlineTab === 'leaderboard' && (
          <div className="space-y-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 p-3 bg-[#101822] border border-[#2a3848]">
              <div>
                <div
                  data-testid="local-leaderboard-heading"
                  className="font-bold uppercase tracking-wider text-[#f2ede2]"
                >
                  LOCAL LEADERBOARD · KRAVNA BASIN OPERATORS
                </div>
                <div className="text-[10px] text-[#98a4b0]">
                  Your Career Best: <strong className="text-[#cfa253] tabular-nums">{bestRecordedScore} PTS</strong> · {onlineState.profile.totalKills} Kills · {onlineState.profile.totalHeadshots} Headshots
                </div>
              </div>
              <button
                type="button"
                data-testid="online-submit-score-btn"
                disabled={!canSubmitRealScore}
                {...instantAction(() => {
                  const res = onlineService.submitScoreToLeaderboard({
                    score: bestRecordedScore,
                    kills: Math.max(hud.kills, onlineState.profile.totalKills),
                    headshots: Math.min(
                      Math.max(hud.kills, onlineState.profile.totalKills),
                      onlineState.profile.totalHeadshots,
                    ),
                    missionId: hud.missionId,
                    difficulty: settings.difficulty,
                  });
                  setOnlineNotice(
                    res.ok
                      ? res.provisional
                        ? 'Score recorded locally as Provisional. Deploy Firebase Cloud Functions for global verification.'
                        : 'Validated score submitted to Kravna Basin Leaderboard!'
                      : `Submission rejected: ${res.reason ?? 'Invalid bounds'}`,
                  );
                }, !canSubmitRealScore)}
                className="px-3.5 py-1.5 bg-[#cfa253] hover:bg-[#e5b865] disabled:bg-[#1a232d] disabled:text-[#7c8894] disabled:border disabled:border-[#2a3644] text-[#090d11] font-bold text-[10px] uppercase tracking-wider cursor-pointer touch-pan-y"
              >
                {canSubmitRealScore ? 'SUBMIT BEST SCORE' : 'RECORD SCORE > 0 FIRST'}
              </button>
            </div>

            <div className="border border-[#273340] overflow-hidden">
              <div className="grid grid-cols-12 px-3 py-2 bg-[#0d141c] text-[10px] font-bold uppercase tracking-wider text-[#98a4b0]">
                <span className="col-span-1">#</span>
                <span className="col-span-4">OPERATOR</span>
                <span className="col-span-3 text-right">SCORE</span>
                <span className="col-span-2 text-right">KILLS</span>
                <span className="col-span-2 text-right">HS</span>
              </div>
              {onlineState.leaderboard.length === 0 ? (
                <div
                  data-testid="online-leaderboard-empty"
                  className="px-4 py-6 text-center bg-[#10171f] text-[#98a4b0] space-y-1"
                >
                  <div className="font-bold uppercase tracking-wider text-[#d8e0e8] text-[11px]">
                    No Verified Leaderboard Entries Yet
                  </div>
                  <p className="text-[11px] font-body">
                    {caps.firebaseConfigured
                      ? 'Complete combat or mission objectives to post the first verified score.'
                      : 'Global rankings require Firebase deployment. Play a mission to record your own local Provisional best score.'}
                  </p>
                </div>
              ) : (
                onlineState.leaderboard.map((entry, idx) => (
                  <div
                    key={entry.id}
                    className={`grid grid-cols-12 px-3 py-2 border-t border-[#1e2935] items-center tabular-nums ${
                      entry.isPlayer ? 'bg-[#1a241f] text-[#f2ede2] font-bold' : 'bg-[#10171f] text-[#cbd3dc]'
                    }`}
                  >
                    <span className="col-span-1 text-[#cfa253] font-bold">{idx + 1}</span>
                    <div className="col-span-4 min-w-0">
                      <div className="truncate flex items-center gap-1.5">
                        <span>{entry.callsign}</span>
                        {entry.provisional && (
                          <span className="px-1 py-0.5 text-[8px] uppercase bg-[#282214] text-[#cfa253]">
                            LOCAL
                          </span>
                        )}
                      </div>
                      <div className="text-[9px] text-[#8492a0] uppercase truncate">{entry.rankTitle}</div>
                    </div>
                    <span className="col-span-3 text-right font-bold text-[#e6be70]">{entry.score.toLocaleString()}</span>
                    <span className="col-span-2 text-right">{entry.kills}</span>
                    <span className="col-span-2 text-right text-[#64d8ff]">{entry.headshots}</span>
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {/* TAB 5: LIVE EVENTS, RELEASE NOTES & MANIFEST-DRIVEN DLC MANAGER */}
        {onlineTab === 'news' && (
          <div className="space-y-4 text-xs">
            <div>
              <div className="text-[11px] font-bold uppercase tracking-[0.16em] text-[#62d69f] mb-2">
                Live Operations Events
              </div>
              {onlineState.liveEvents.length === 0 ? (
                <div
                  data-testid="online-live-events-empty"
                  className="p-3 bg-[#10171f] border border-[#273340] text-[11px] text-[#98a4b0]"
                >
                  {caps.firebaseConfigured
                    ? 'No active server events published right now.'
                    : 'No cached live server events. Offline campaign and rotating local challenges remain fully playable.'}
                </div>
              ) : (
                <div className="space-y-2">
                  {onlineState.liveEvents.map((ev) => (
                    <div key={ev.id} className="p-3 bg-[#10171f] border border-[#2c4439]">
                      <div className="flex items-center justify-between text-[10px] font-bold uppercase text-[#62d69f]">
                        <span>LIVE EVENT</span>
                        <span className="tabular-nums text-[#8ea0b0]">{ev.startsAt} → {ev.endsAt}</span>
                      </div>
                      <div className="font-bold text-[#f2ede2] mt-0.5">{ev.title}</div>
                      <p className="text-[11px] text-[#a5b0bc] font-body mt-0.5">{ev.summary}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div>
              <div className="flex items-center justify-between gap-2 mb-2">
                <div className="text-[11px] font-bold uppercase tracking-[0.16em] text-[#cfa253]">
                  Bundled Release Notes
                </div>
                <span
                  data-testid="news-source-badge"
                  className="px-2 py-0.5 bg-[#16202a] border border-[#cfa253]/55 text-[9px] font-bold uppercase tracking-wider text-[#e6be70]"
                >
                  {onlineState.newsSource}
                </span>
              </div>
              <div className="space-y-2">
                {onlineState.news.map((item) => (
                  <div key={item.id} className="p-3 bg-[#10171f] border border-[#273340]">
                    <div className="flex items-center justify-between gap-2 text-[10px] font-bold uppercase tracking-wider">
                      <span className="text-[#cfa253]">{item.tag}</span>
                      <span className="text-[#8895a3] tabular-nums">{item.date}</span>
                    </div>
                    <div className="font-bold text-[#f2ede2] mt-0.5">{item.title}</div>
                    <p className="text-[11px] text-[#a5b0bc] font-body mt-0.5 leading-snug">{item.summary}</p>
                  </div>
                ))}
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between gap-2 mb-2">
                <div className="text-[11px] font-bold uppercase tracking-[0.16em] text-[#64d8ff]">
                  Manifest-Driven Asset &amp; DLC Manager
                </div>
                <span className="text-[9px] font-bold uppercase tracking-wider text-[#8fa0b2]">
                  HTTPS ALLOWLIST · SHA-256 VERIFIED
                </span>
              </div>
              <div className="space-y-2">
                {onlineState.dlcManifest.map((pack) => {
                  const sizeMb = Math.max(1, Math.round(pack.expectedBytes / (1024 * 1024)));
                  const badgeClass =
                    pack.status === 'installed'
                      ? 'bg-[#12261e] border-[#4ca67c] text-[#7ae0af]'
                      : pack.status === 'offline'
                        ? 'bg-[#221c12] border-[#9d7a3c] text-[#e6c37a]'
                        : 'bg-[#17202b] border-[#38495c] text-[#a6b5c4]';
                  const statusLabel =
                    pack.status === 'installed'
                      ? 'INSTALLED (BUNDLED)'
                      : pack.status === 'offline'
                        ? 'OFFLINE'
                        : pack.status === 'not_configured'
                          ? 'NOT CONFIGURED'
                          : pack.status.toUpperCase();
                  return (
                    <div
                      key={pack.packId}
                      data-testid={`dlc-pack-${pack.packId}`}
                      className="p-3 bg-[#10171f] border border-[#273340] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-bold text-[#f2ede2]">{pack.displayName}</span>
                          <span className="text-[10px] text-[#8e9aa6] tabular-nums">
                            ~{sizeMb} MB · v{pack.version} · {pack.files.length} files
                          </span>
                        </div>
                        <p className="text-[11px] text-[#98a4b0] font-body mt-0.5">{pack.description}</p>
                        <div className="text-[10px] text-[#7e91a3] mt-1">{pack.statusDetail}</div>
                      </div>
                      <div
                        className={`shrink-0 flex items-center gap-1.5 px-3 py-1.5 text-[10px] font-bold uppercase tracking-wider border ${badgeClass}`}
                      >
                        <Download className="w-3 h-3" />
                        <span>{statusLabel}</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </ModalFrame>
    );
  }

  // SETTINGS MODAL (Graphics, Difficulty, Language EN/HI + Subs, Mobile Controls & Gyro, Audio, Online & Cloud Sync)
  if (activeModal === 'settings') {
    const patch = (partial: Partial<GameSettings>) => onUpdateSettings({ ...settings, ...partial });
    const onlineCaps = onlineService.getCapabilities();

    const handleSaveAndTestConnection = async () => {
      if (cloudTesting) return;
      setCloudTesting(true);
      const { saved, validation } = onlineService.saveRuntimeConfig({
        enabled: cloudEnabledDraft,
        projectId: cloudProjectIdDraft,
        databaseUrl: cloudDbUrlDraft,
      });
      setCloudEnabledDraft(saved.enabled);
      setCloudProjectIdDraft(saved.projectId);
      setCloudDbUrlDraft(saved.databaseUrl);
      if (validation.valid) {
        await onlineService.testConnection(saved);
      }
      setCloudTesting(false);
    };

    const handleResetToOfflineMode = () => {
      const reset = onlineService.resetToOffline();
      setCloudEnabledDraft(reset.enabled);
      setCloudProjectIdDraft(reset.projectId);
      setCloudDbUrlDraft(reset.databaseUrl);
      setCloudTesting(false);
    };

    const renderOnlineCloudSyncSection = () => (
      <div
        data-testid="settings-online-cloud-sync-section"
        className="p-3.5 bg-[#0e151d] border border-[#2b3746] space-y-3 text-xs"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="text-xs font-bold uppercase tracking-[0.16em] text-[#cfa253] flex items-center gap-1.5">
              <Cloud className="w-3.5 h-3.5 text-[#64d8ff]" />
              <span>ONLINE &amp; CLOUD SYNC</span>
            </div>
            <div className="text-[10px] text-[#95a1ae] mt-0.5">
              Zero-config offline-first by default. Optional Firebase Realtime Database settings are stored locally in <code className="text-[#e6be70]">toi_online_config_v1</code>.
            </div>
          </div>
          <span
            data-testid="cloud-sync-status-badge"
            className={`px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider border ${
              onlineCaps.connectionStatus === 'DATABASE_REACHABLE'
                ? 'bg-[#11261d] border-[#4ca67c] text-[#7ae0af]'
                : onlineCaps.connectionStatus === 'INVALID_CONFIGURATION' ||
                    onlineCaps.connectionStatus === 'PERMISSION_DENIED' ||
                    onlineCaps.connectionStatus === 'CONNECTION_FAILED'
                  ? 'bg-[#261414] border-[#c45b52] text-[#f4a49c]'
                  : 'bg-[#151e28] border-[#cfa253]/55 text-[#e6be70]'
            }`}
          >
            {onlineCaps.connectionLabel}
          </span>
        </div>

        <label
          {...instantAction(
            () => triggerDoubleTapSetting('toggle-cloud-sync', () => setCloudEnabledDraft((v) => !v)),
            false,
            true,
          )}
          className={`relative flex items-center justify-between p-2.5 bg-[#111923] border border-[#283340] cursor-pointer touch-pan-y ${
            confirmedSettingKey === 'toggle-cloud-sync'
              ? 'ring-2 ring-[#34d399] border-[#34d399]'
              : pendingSettingConfirmKey === 'toggle-cloud-sync'
                ? 'ring-1 ring-[#f59e0b]/80 border-[#f59e0b]'
                : ''
          }`}
        >
          <div>
            <div className="font-bold uppercase tracking-wider text-[#f0eae0] flex items-center flex-wrap gap-1.5">
              <span>Enable Optional Cloud Sync</span>
              {pendingSettingConfirmKey === 'toggle-cloud-sync' && (
                <span
                  data-testid="double-tap-confirm-badge"
                  data-confirm-key="toggle-cloud-sync"
                  className="pointer-events-none absolute -top-2.5 right-2 z-20 inline-flex items-center px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider bg-[#261a08] text-[#fbbf24] border border-[#f59e0b] whitespace-nowrap shadow-md"
                >
                  {SETTINGS_DOUBLE_TAP_BADGE_TEXT}
                </span>
              )}
            </div>
            <div className="text-[10px] text-[#95a1ae]">
              Default OFF — game runs 100% offline with local saves, career profile, achievements &amp; KAVACH Guide.
            </div>
          </div>
          <input
            type="checkbox"
            data-testid="toggle-cloud-sync"
            checked={cloudEnabledDraft}
            readOnly
            className="w-4 h-4 accent-[#cfa253] shrink-0 ml-3 pointer-events-none"
          />
        </label>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <div>
            <label
              htmlFor="firebase-project-id-input"
              className="block text-[10px] font-bold uppercase tracking-wider text-[#cfa253] mb-1"
            >
              Firebase Project ID
            </label>
            <input
              id="firebase-project-id-input"
              type="text"
              data-testid="input-firebase-project-id"
              value={cloudProjectIdDraft}
              placeholder="your-project-id"
              onChange={(e) => setCloudProjectIdDraft(e.target.value)}
              className="w-full px-2.5 py-1.5 bg-[#090e14] border border-[#32404f] text-xs text-[#f0eae0] focus:outline-none focus:border-[#cfa253]"
            />
          </div>

          <div>
            <label
              htmlFor="firebase-db-url-input"
              className="block text-[10px] font-bold uppercase tracking-wider text-[#cfa253] mb-1"
            >
              Firebase Realtime Database URL
            </label>
            <input
              id="firebase-db-url-input"
              type="url"
              data-testid="input-firebase-db-url"
              value={cloudDbUrlDraft}
              placeholder="https://your-project-default-rtdb.firebaseio.com"
              onChange={(e) => setCloudDbUrlDraft(e.target.value)}
              className="w-full px-2.5 py-1.5 bg-[#090e14] border border-[#32404f] text-xs text-[#f0eae0] focus:outline-none focus:border-[#cfa253]"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-testid="btn-save-test-connection"
            disabled={cloudTesting}
            {...instantAction(() => void handleSaveAndTestConnection(), cloudTesting)}
            className="px-3.5 py-2 bg-[#cfa253] hover:bg-[#e5b865] disabled:opacity-50 text-[#090d11] font-bold text-[11px] uppercase tracking-wider border border-[#f0cf88] cursor-pointer touch-pan-y"
          >
            {cloudTesting ? 'CHECKING CONNECTION...' : 'SAVE & TEST CONNECTION'}
          </button>

          <button
            type="button"
            data-testid="btn-reset-offline-mode"
            {...instantAction(handleResetToOfflineMode)}
            className="px-3.5 py-2 bg-[#17212c] hover:bg-[#223142] text-[#e6e0d2] font-bold text-[11px] uppercase tracking-wider border border-[#38495c] cursor-pointer touch-pan-y"
          >
            RESET TO OFFLINE MODE
          </button>
        </div>

        <div
          data-testid="cloud-sync-inline-feedback"
          className="p-2.5 bg-[#0a1017] border border-[#24313f] space-y-1 text-[11px]"
        >
          <div className="text-[#b8c3ce] font-body">{onlineState.lastStatusMessageEn}</div>
        </div>
      </div>
    );

    const resolveOptimizerCapabilities = (): AutoBestDeviceCapabilities => {
      const fromEngine = getDeviceCapabilities?.();
      const snap = bengaliVoice.getSnapshot();
      if (fromEngine) {
        return {
          ...fromEngine,
          hasBengaliVoice: snap.bengaliVoiceAvailable,
          maleVoiceAvailable: snap.maleAvailable,
          femaleVoiceAvailable: snap.femaleAvailable,
        };
      }
      const qa = hud.qaMetrics;
      const isMobileFallback = Boolean(settings.mobileControlsEnabled);
      return {
        isMobile: isMobileFallback,
        isSoftwareGl: qa.hardwareTier === 'software_gl',
        maxTextureSize: qa.maxTextureSize || 4096,
        maxSamples: qa.msaaSamples ?? 4,
        maxAnisotropy: 8,
        devicePixelRatio: typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1,
        recentFrameTimeMs: qa.frameTimeMs,
        hasBengaliVoice: snap.bengaliVoiceAvailable,
        maleVoiceAvailable: snap.maleAvailable,
        femaleVoiceAvailable: snap.femaleAvailable,
      };
    };

    const showEnhancerConfirmationToast = (active: boolean, report?: CpuEnhancerPassReport | null) => {
      if (enhancerToastTimerRef.current !== null) {
        window.clearTimeout(enhancerToastTimerRef.current);
      }
      if (active) {
        const drawText = report
          ? `Draw Calls: ${report.beforeDrawCalls} -> ${report.afterDrawCalls}`
          : `Draw Calls: ${hud.qaMetrics.drawCalls}`;
        const trisText =
          report && typeof report.beforeTriangles === 'number' && typeof report.afterTriangles === 'number'
            ? ` | Tris: ${report.beforeTriangles.toLocaleString()} -> ${report.afterTriangles.toLocaleString()}`
            : '';
        const fpsVal =
          report && report.frameTimeMs > 0
            ? Math.min(120, Math.round(1000 / report.frameTimeMs))
            : Math.round(hud.qaMetrics.fps || 0);
        const frameText = report
          ? `${report.frameTimeMs.toFixed(1)} ms (${fpsVal} FPS)`
          : `${hud.qaMetrics.frameTimeMs.toFixed(1)} ms`;
        const pathText =
          report?.renderPath === 'DIRECT_ONE_PASS'
            ? 'Single-Pass Full-Res Mode ON'
            : 'Single-Pass / Full-Res Pipeline Optimized';
        setEnhancerToast({
          active: true,
          text: `CPU & GPU ENHANCER ACTIVATED — ${pathText} | ${drawText}${trisText} | Lights: ${report?.activeDynamicLights ?? 1} | Frame: ${frameText} | FULL RESOLUTION LOCKED`,
        });
      } else {
        setEnhancerToast({
          active: false,
          text: 'CPU & GPU ENHANCER STANDBY — Full Render Resolution Locked',
        });
      }
      enhancerToastTimerRef.current = window.setTimeout(() => {
        setEnhancerToast(null);
      }, 2200);
    };

    const runLiveEnhancerPassWithBanner = () => {
      if (enhancerToastTimerRef.current !== null) {
        window.clearTimeout(enhancerToastTimerRef.current);
      }
      setEnhancerToast({
        active: true,
        text: 'CPU & GPU ENHANCER — Running 600ms pipeline, light-pool & draw-call optimization pass (Full Res Locked)...',
      });
      enhancerToastTimerRef.current = window.setTimeout(() => {
        const report = onRunCpuEnhancerPass?.() ?? null;
        showEnhancerConfirmationToast(true, report);
      }, 600);
    };

    const handleApplyAutoBestNow = () => {
      const caps = resolveOptimizerCapabilities();
      const result = buildAutoBestSettingsProfile(settings, caps, AUTO_BEST_VERSION);
      onUpdateSettings(result.settings);
      setAutoBestFeedback(result);
      window.setTimeout(() => {
        setAutoBestFeedback((prev) => (prev === result ? null : prev));
      }, 2200);
      runLiveEnhancerPassWithBanner();
    };

    const handleToggleAutoBest = (nextEnabled: boolean) => {
      if (nextEnabled) {
        handleApplyAutoBestNow();
      } else {
        // Turning OFF preserves all current settings without resetting them
        patch({ autoBestSettings: false });
        setAutoBestFeedback(null);
      }
    };

    const doubleTapAction = (confirmKey: string, action: () => void, disabled = false) =>
      instantAction((pt) => triggerDoubleTapSetting(confirmKey, action, pt), disabled);

    const doubleTapLabelAction = (confirmKey: string, action: () => void, disabled = false) =>
      instantAction((pt) => triggerDoubleTapSetting(confirmKey, action, pt), disabled, true);

    const confirmHighlightClass = (confirmKey: string) =>
      confirmedSettingKey === confirmKey
        ? 'relative ring-2 ring-[#34d399] border-[#34d399]'
        : pendingSettingConfirmKey === confirmKey
          ? 'relative ring-1 ring-[#f59e0b]/80 border-[#f59e0b]'
          : 'relative';

    const renderInlineConfirmBadge = (confirmKey: string) =>
      pendingSettingConfirmKey === confirmKey ? (
        <span
          data-testid="double-tap-confirm-badge"
          data-confirm-key={confirmKey}
          className="pointer-events-none absolute -top-2.5 right-1 z-20 inline-flex items-center px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider bg-[#261a08] text-[#fbbf24] border border-[#f59e0b] whitespace-nowrap shadow-md"
        >
          {SETTINGS_DOUBLE_TAP_BADGE_TEXT}
        </span>
      ) : null;

    const handleToggleCpuEnhancer = () => {
      const nextVal = !(settings.cpuEnhancerEnabled ?? true);
      patch({ cpuEnhancerEnabled: nextVal });
      if (nextVal) {
        runLiveEnhancerPassWithBanner();
      } else {
        showEnhancerConfirmationToast(false, null);
      }
    };

    // Floating non-layout-shifting overlay toast (rendered outside modal-scroll-container so scrollTop NEVER jumps).
    // Show at most one compact toast at a time so 360px-380px mobile landscape viewports never suffer toast pile-up.
    const settingsFloatingToast =
      enhancerToast || autoBestFeedback || backupStatusMsg ? (
        <div className="pointer-events-none w-full max-w-md space-y-1 shadow-2xl">
          {enhancerToast ? (
            <div
              data-testid="cpu-enhancer-toast"
              role="status"
              aria-live="polite"
              className={`px-2.5 py-1.5 border text-[10px] sm:text-[11px] font-bold flex items-center justify-between gap-2 ${
                enhancerToast.active
                  ? 'bg-[#092319]/95 border-[#34d399] text-[#6ee7b7]'
                  : 'bg-[#171e29]/95 border-[#475569] text-[#cbd5e1]'
              }`}
            >
              <span className="leading-snug">{enhancerToast.text}</span>
              <button
                type="button"
                aria-label="Dismiss CPU Enhancer notice"
                onClick={() => setEnhancerToast(null)}
                className="pointer-events-auto text-current opacity-80 hover:opacity-100 px-1.5 py-0.5 text-xs leading-none cursor-pointer shrink-0"
              >
                ×
              </button>
            </div>
          ) : autoBestFeedback ? (
            <div
              data-testid="auto-best-summary"
              className="px-2.5 py-1.5 bg-[#0a121b]/95 border border-[#34d399]/75 space-y-0.5 text-[10px]"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="text-[#7ae0af] font-bold uppercase tracking-wider text-[10px]">
                  Auto-Best Profile Applied (v{AUTO_BEST_VERSION})
                </div>
                <button
                  type="button"
                  aria-label="Dismiss Auto-Best notice"
                  onClick={() => setAutoBestFeedback(null)}
                  className="pointer-events-auto text-[#95a4b4] hover:text-[#f2ede2] px-1.5 py-0.5 text-xs leading-none cursor-pointer"
                >
                  ×
                </button>
              </div>
              <div className="flex flex-wrap gap-x-2 gap-y-0.5 text-[#c5d0db] text-[10px] leading-tight">
                {autoBestFeedback.appliedSummary.map((line) => (
                  <span key={line}>• {line}</span>
                ))}
              </div>
              {autoBestFeedback.notes.length > 0 && (
                <div className="pt-0.5 border-t border-[#1d2a38] text-[#e6c889] text-[10px] leading-tight">
                  {autoBestFeedback.notes[0]}
                </div>
              )}
            </div>
          ) : null}
          {backupStatusMsg && (
            <div
              data-testid="backup-restore-status"
              className={`px-2.5 py-1.5 border text-[10px] sm:text-[11px] font-body flex items-center justify-between gap-2 ${
                backupStatusMsg.ok
                  ? 'bg-[#0c2218]/95 border-[#2e7d5b] text-[#9be8c2]'
                  : 'bg-[#281316]/95 border-[#8c3840] text-[#ffb3b8]'
              }`}
            >
              <span>{backupStatusMsg.text}</span>
              <button
                type="button"
                aria-label="Dismiss backup notice"
                onClick={() => setBackupStatusMsg(null)}
                className="pointer-events-auto text-current opacity-80 hover:opacity-100 px-1.5 py-0.5 text-xs leading-none cursor-pointer shrink-0"
              >
                ×
              </button>
            </div>
          )}
        </div>
      ) : null;

    return (
      <ModalFrame
        title="TACTICAL SETTINGS"
        subtitle="ANDROID / DESKTOP OPTIMIZATION & ACCESSIBILITY"
        onClose={onClose}
        onBodyScroll={clearPendingSettingConfirm}
        overlayToast={settingsFloatingToast}
      >
        {/* Master Auto-Best Settings Optimizer Card + CPU & GAME ENHANCER */}
        <div
          data-testid="auto-best-settings-card"
          className="mb-4 p-3.5 bg-[#0e151f] border border-[#cfa253]/65 space-y-2.5"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 flex-wrap">
                <Sparkles className="w-4 h-4 text-[#f0cf88] shrink-0" />
                <span className="text-xs font-bold uppercase tracking-[0.14em] text-[#f0cf88]">
                  AUTO-BEST ALL SETTINGS &amp; 60 FPS CPU ENHANCER
                </span>
                <span className="px-1.5 py-0.5 text-[10px] font-mono uppercase bg-[#152130] border border-[#32465c] text-[#98c8f0]">
                  v{AUTO_BEST_VERSION}
                </span>
                <span
                  data-testid="auto-best-status-badge"
                  className={`px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider border ${
                    settings.autoBestSettings
                      ? 'bg-[#0e261c] border-[#3da97b] text-[#7ae0af]'
                      : 'bg-[#171f29] border-[#313e4d] text-[#9da8b4]'
                  }`}
                >
                  {settings.autoBestSettings ? 'ENABLED' : 'MANUAL'}
                </span>
              </div>
              <p className="text-[11px] text-[#aebbc7] mt-1">
                Applies the highest sustainable device graphics preset, full-clarity audio mix (Master 100% / Voice 100% / SFX 85% / Music 55%), Bengali voice with subtitles, and 60 FPS draw-call &amp; reflection optimization without lowering render resolution.
              </p>
              <div className="mt-1.5 flex flex-wrap items-center gap-2">
                <span
                  data-testid="cpu-enhancer-status-pill"
                  className={`inline-flex items-center gap-1.5 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider border ${
                    settings.cpuEnhancerEnabled !== false
                      ? 'bg-[#0c261b] border-[#34d399] text-[#6ee7b7]'
                      : 'bg-[#1c232d] border-[#425264] text-[#9fb0c2]'
                  }`}
                >
                  {settings.cpuEnhancerEnabled !== false
                    ? 'CPU ENHANCER: ACTIVE (FULL RES LOCKED • DRAW CALLS OPTIMIZED)'
                    : 'CPU ENHANCER: STANDBY (TAP TO ACTIVATE)'}
                </span>
                <span className="text-[10px] text-[#84b9d6] font-mono">
                  Single-tap any setting to apply immediately (10px scroll-safe drag guard)
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <label
                {...doubleTapLabelAction('auto-best-toggle', () =>
                  handleToggleAutoBest(!settings.autoBestSettings),
                )}
                className={`flex items-center gap-2 px-2.5 py-1.5 bg-[#121c27] border border-[#2d3d4e] cursor-pointer text-[11px] font-bold uppercase tracking-wider text-[#e6dfd2] touch-pan-y ${confirmHighlightClass('auto-best-toggle')}`}
              >
                <span>Auto-Best</span>
                <input
                  type="checkbox"
                  data-testid="auto-best-toggle"
                  checked={Boolean(settings.autoBestSettings)}
                  readOnly
                  className="w-4 h-4 accent-[#cfa253] cursor-pointer pointer-events-none"
                />
                {renderInlineConfirmBadge('auto-best-toggle')}
              </label>
              <button
                type="button"
                data-testid="auto-best-apply-btn"
                {...doubleTapAction('auto-best-apply-btn', handleApplyAutoBestNow)}
                className={`px-3 py-1.5 bg-[#cfa253] hover:bg-[#e5b865] text-[#090d11] font-bold text-[11px] uppercase tracking-wider border border-[#f0cf88] cursor-pointer touch-pan-y flex items-center ${confirmHighlightClass('auto-best-apply-btn')}`}
              >
                <span>Apply Best Now</span>
                {renderInlineConfirmBadge('auto-best-apply-btn')}
              </button>
              <button
                type="button"
                data-testid="cpu-game-enhancer-toggle"
                aria-pressed={settings.cpuEnhancerEnabled !== false}
                {...doubleTapAction('cpu-game-enhancer-toggle', handleToggleCpuEnhancer)}
                className={`px-3 py-1.5 font-bold text-[11px] uppercase tracking-wider border cursor-pointer touch-pan-y flex items-center gap-1.5 transition-all ${
                  settings.cpuEnhancerEnabled !== false
                    ? 'bg-[#0e2e22] hover:bg-[#143d2d] text-[#6ee7b7] border-[#34d399] shadow-[0_0_12px_rgba(52,211,153,0.28)]'
                    : 'bg-[#17212c] hover:bg-[#223142] text-[#c5d0db] border-[#3a4b5e]'
                } ${confirmHighlightClass('cpu-game-enhancer-toggle')}`}
              >
                <span>CPU &amp; GAME ENHANCER: {settings.cpuEnhancerEnabled !== false ? 'ON' : 'OFF'}</span>
                {renderInlineConfirmBadge('cpu-game-enhancer-toggle')}
              </button>
            </div>
          </div>

          {/* PERMANENT SETTINGS & PROGRESS BACKUP / RESTORE + RESET TO AUTO-BEST DEFAULTS */}
          <div
            data-testid="settings-backup-restore-bar"
            className="pt-2.5 mt-2 border-t border-[#223142] space-y-2"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-[11px] font-bold uppercase tracking-wider text-[#d6cab2]">
                Settings &amp; Progress Backup Utility (localStorage + JSON)
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  data-testid="btn-export-json-backup"
                  {...instantAction(() => {
                    const json = serializeLocalProgressBackup(settings, customization, saveSlots);
                    scheduleIdleStorageSet(LOCAL_BACKUP_STORAGE_KEY, json);
                    setBackupJsonDraft(json);
                    setBackupDrawerOpen(true);
                    setBackupStatusMsg({
                      ok: true,
                      text: 'Exported JSON backup snapshot and saved to localStorage recovery cache.',
                    });
                  })}
                  className="px-2.5 py-1 bg-[#182534] hover:bg-[#cfa253] hover:text-[#090d11] text-[#f0cf88] border border-[#cfa253]/55 text-[10px] font-bold uppercase tracking-wider cursor-pointer touch-pan-y flex items-center gap-1"
                >
                  <Download className="w-3 h-3" />
                  Export JSON Backup
                </button>
                <button
                  type="button"
                  data-testid="btn-import-json-backup"
                  {...instantAction(() => {
                    if (!backupDrawerOpen) {
                      let cached = backupJsonDraft;
                      if (!cached) {
                        try {
                          cached = localStorage.getItem(LOCAL_BACKUP_STORAGE_KEY) || '';
                        } catch {
                          cached = '';
                        }
                        if (cached) setBackupJsonDraft(cached);
                      }
                      setBackupDrawerOpen(true);
                      return;
                    }
                    const sourceJson =
                      backupJsonDraft.trim() ||
                      (() => {
                        try {
                          return localStorage.getItem(LOCAL_BACKUP_STORAGE_KEY) || '';
                        } catch {
                          return '';
                        }
                      })();
                    const parsed = parseLocalProgressBackup(sourceJson, DEFAULT_SETTINGS, DEFAULT_CUSTOMIZATION);
                    if (!parsed.ok) {
                      setBackupStatusMsg({ ok: false, text: parsed.error });
                      return;
                    }
                    onImportProgressBackup?.(parsed.payload);
                    setBackupStatusMsg({
                      ok: true,
                      text: `Imported JSON backup (${parsed.validSaveCount} campaign save slot(s) + settings restored).`,
                    });
                  })}
                  className="px-2.5 py-1 bg-[#162822] hover:bg-[#224438] text-[#7be3b3] border border-[#316b56] text-[10px] font-bold uppercase tracking-wider cursor-pointer touch-pan-y"
                >
                  Import JSON Backup
                </button>
                <button
                  type="button"
                  data-testid="btn-reset-auto-best-defaults"
                  {...instantAction(() => {
                    const caps = resolveOptimizerCapabilities();
                    const resetResult = buildAutoBestSettingsProfile(DEFAULT_SETTINGS, caps, AUTO_BEST_VERSION);
                    onUpdateSettings(resetResult.settings);
                    setAutoBestFeedback(resetResult);
                    setBackupStatusMsg({
                      ok: true,
                      text: 'Reset all settings to Auto-Best Defaults (campaign saves preserved).',
                    });
                  })}
                  className="px-2.5 py-1 bg-[#1c232d] hover:bg-[#2a3544] text-[#c7d3e0] border border-[#384657] text-[10px] font-bold uppercase tracking-wider cursor-pointer touch-pan-y flex items-center gap-1"
                >
                  <RotateCcw className="w-3 h-3" />
                  Reset to Auto-Best Defaults
                </button>
              </div>
            </div>

            {backupDrawerOpen && (
              <div className="space-y-1.5">
                <textarea
                  data-testid="settings-backup-json-textarea"
                  rows={3}
                  value={backupJsonDraft}
                  onChange={(e) => setBackupJsonDraft(e.target.value)}
                  placeholder='Paste exported "com.throneofimmortals.game" JSON backup here and tap Import JSON Backup...'
                  className="w-full p-2 bg-[#080d13] border border-[#2a394a] text-[10px] font-mono text-[#dce6f0]"
                />
              </div>
            )}

          </div>
        </div>

        <div className="flex flex-wrap gap-1.5 mb-5">
          {(
            [
              { id: 'graphics', label: 'Graphics' },
              { id: 'gameplay', label: 'Gameplay' },
              { id: 'language', label: 'Voice Settings' },
              { id: 'controls', label: 'Controls' },
              { id: 'audio', label: 'Audio' },
              { id: 'cloud', label: 'Online & Cloud Sync' },
              { id: 'hd_assets', label: 'HD Assets' },
              {
                id: 'updates',
                label: otaResult?.status === 'update-available' ? 'Updates (New)' : 'Updates',
              },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              data-testid={`settings-tab-${t.id}`}
              {...instantAction(() => setSettingsTab(t.id))}
              className={`px-3 py-1.5 text-xs font-bold uppercase tracking-wider border cursor-pointer touch-pan-y whitespace-nowrap ${
                settingsTab === t.id
                  ? 'bg-[#cfa253] text-[#090d11] border-[#f0cf88]'
                  : t.id === 'updates' && otaResult?.status === 'update-available'
                    ? 'bg-[#2a2410] text-[#FACC15] border-[#FACC15]/70'
                    : 'bg-[#121a23] text-[#b4bec8] border-[#2c3846]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {settingsTab === 'graphics' && (() => {
          const qa = hud.qaMetrics;
          const hasLiveWebGL =
            !bootError &&
            engineReady !== false &&
            (typeof document === 'undefined' || Boolean(document.querySelector('canvas')));
          const bufW = hasLiveWebGL ? (qa.bufferWidth ?? qa.viewportWidth) : 0;
          const bufH = hasLiveWebGL ? (qa.bufferHeight ?? qa.viewportHeight) : 0;
          const cssW = hasLiveWebGL ? (qa.screenWidth ?? qa.viewportWidth) : 0;
          const cssH = hasLiveWebGL ? (qa.screenHeight ?? qa.viewportHeight) : 0;
          const ppW = hasLiveWebGL ? (qa.postProcWidth ?? bufW) : 0;
          const ppH = hasLiveWebGL ? (qa.postProcHeight ?? bufH) : 0;
          const aaSummary = !hasLiveWebGL
            ? 'N/A'
            : [
                qa.msaaSamples && qa.msaaSamples > 0 ? `${qa.msaaSamples}× MSAA` : 'MSAA OFF',
                qa.smaaActive ? 'SMAA ON' : null,
                qa.aoActive ? 'GTAO ON' : null,
              ]
                .filter(Boolean)
                .join(' + ');
          const tierDisplay = !hasLiveWebGL
            ? 'WEBGL UNAVAILABLE'
            : qa.hardwareTier === 'pc_high_power'
              ? 'PC HIGH-POWER'
              : qa.hardwareTier === 'software_gl'
                ? 'SOFTWARE GL'
                : qa.hardwareTier || 'HARDWARE GPU';
          return (
          <div className="space-y-4 text-xs">
            <div
              data-testid="graphics-live-diagnostics"
              className="p-3 bg-[#0c1219] border border-[#2c3b4c] space-y-2 font-mono"
            >
              <div className="flex items-center justify-between gap-2 border-b border-[#223040] pb-1.5">
                <span className="font-bold uppercase tracking-wider text-[#64d8ff] text-[11px]">
                  Live Graphics Technical Diagnostics
                </span>
                <span
                  className={`text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 border ${
                    !hasLiveWebGL
                      ? 'text-[#f87171] border-[#f87171]/40 bg-[#261012]'
                      : qa.adaptiveLocked
                        ? 'text-[#6be0a6] border-[#6be0a6]/40 bg-[#0e241b]'
                        : 'text-[#f2c464] border-[#f2c464]/40 bg-[#231d10]'
                  }`}
                >
                  {!hasLiveWebGL
                    ? 'WEBGL UNAVAILABLE'
                    : qa.adaptiveLocked
                      ? 'ADAPTIVE THROTTLE: LOCKED OFF'
                      : `ADAPTIVE SCALE: ${Math.round(qa.adaptiveScale * 100)}%`}
                </span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-3 gap-y-1.5 text-[10px] tabular-nums">
                <div>
                  <span className="text-[#7f93a6] block">ACTUAL RENDER RESOLUTION</span>
                  <strong data-testid="diag-render-res" className="text-[#f4efe4]">
                    {hasLiveWebGL ? `${bufW}×${bufH} px` : '0×0 px (N/A)'}
                  </strong>
                </div>
                <div>
                  <span className="text-[#7f93a6] block">TARGET / ACTIVE DPR (DEV)</span>
                  <strong data-testid="diag-dpr" className="text-[#f4efe4]">
                    {hasLiveWebGL
                      ? `${(qa.targetPixelRatio ?? qa.pixelRatio).toFixed(2)}× / ${qa.pixelRatio.toFixed(2)}× (${(qa.devicePixelRatio ?? 1).toFixed(2)}×)`
                      : 'N/A'}
                  </strong>
                </div>
                <div>
                  <span className="text-[#7f93a6] block">VIEWPORT / POST-PROC</span>
                  <strong className="text-[#d8e3ed]">
                    {hasLiveWebGL ? `${cssW}×${cssH} · PP ${ppW}×${ppH}` : 'N/A'}
                  </strong>
                </div>
                <div>
                  <span className="text-[#7f93a6] block">ANTI-ALIASING &amp; AO</span>
                  <strong className="text-[#d8e3ed]">{aaSummary}</strong>
                </div>
                <div>
                  <span className="text-[#7f93a6] block">SHADOWS &amp; ANISOTROPY</span>
                  <strong className="text-[#d8e3ed]">
                    {hasLiveWebGL ? `${qa.shadowMapSize ?? 1024}px · ${qa.anisotropy ?? 4}× AF` : 'N/A'}
                  </strong>
                </div>
                <div>
                  <span className="text-[#7f93a6] block">WATER REFL &amp; IBL</span>
                  <strong className="text-[#d8e3ed]">
                    {hasLiveWebGL
                      ? `${(qa.waterReflectionMode ?? 'planar').toUpperCase()} ${qa.waterReflectionRes ?? 512}px · IBL ${(qa.envMapIntensity ?? 1).toFixed(2)}×`
                      : 'N/A'}
                  </strong>
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-[#1c2836] text-[10px] text-[#95a8ba]">
                <span className="truncate">
                  ACTIVE PRESET:{' '}
                  <strong data-testid="diag-active-preset" className="text-[#cfa253]">
                    {qa.presetLabel ?? GRAPHICS_PRESET_LABELS[settings.graphicsQuality ?? qa.graphicsQuality]}
                  </strong>
                </span>
                <span data-testid="diag-fps-summary" className="shrink-0">
                  {hasLiveWebGL
                    ? `${qa.fps} FPS (${qa.frameTimeMs.toFixed(1)} ms) · ${tierDisplay} · ${qa.activePipeline ?? qa.renderPath}`
                    : '0 FPS (N/A) · WEBGL UNAVAILABLE'}
                </span>
              </div>
            </div>

            <div>
              <label className="block font-bold uppercase tracking-wider text-[#cfa253] mb-2">
                Graphics Quality Preset (Live Resolution, Sharpness &amp; Shadows)
              </label>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2">
                {(
                  [
                    {
                      id: 'performance' as GraphicsQualityPreset,
                      label: 'LOW (BATTERY SAVER)',
                      isLegend: false,
                      detail: settings.mobileControlsEnabled
                        ? '1.00× DPR · 512px Shadows · Direct 60 FPS'
                        : '1.35× DPR · 1024px Shadows · Direct 60 FPS',
                    },
                    {
                      id: 'balanced' as GraphicsQualityPreset,
                      label: 'MEDIUM (BALANCED — RECOMMENDED)',
                      isLegend: false,
                      detail: settings.mobileControlsEnabled
                        ? '1.35× DPR · 1024px Shadows · Direct Render'
                        : '1.75× DPR · 2048px Shadows · Direct Render',
                    },
                    {
                      id: 'high' as GraphicsQualityPreset,
                      label: 'HIGH (TACTICAL)',
                      isLegend: false,
                      detail: settings.mobileControlsEnabled
                        ? '1.65× DPR · 2048px Shadows · PBR IBL Reflections'
                        : '2.00× DPR · 2048px Shadows · 4× MSAA + AgX HDR',
                    },
                    {
                      id: 'ultra' as GraphicsQualityPreset,
                      label: 'ULTRA (HIGH-END)',
                      isLegend: false,
                      detail: settings.mobileControlsEnabled
                        ? '2.00× DPR · 2048px Shadows · 8× AF · AgX HDR'
                        : '2.25× DPR · 2048px Shadows · 4× MSAA · 16× AF',
                    },
                    {
                      id: 'ultra_legend' as GraphicsQualityPreset,
                      label: 'ULTRA LEGEND (MAX NATIVE RESOLUTION)',
                      isLegend: true,
                      detail: settings.mobileControlsEnabled
                        ? '100% Native DPR (up to 2.5×) · 2048px Shadows · 16× AF'
                        : '3.00× DPR · 4096px Shadows · Extreme HDR + 16× AF',
                    },
                  ] as const
                ).map((preset) => {
                  const currentQ = settings.graphicsQuality ?? 'balanced';
                  const active = currentQ === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      data-testid={`graphics-preset-${preset.id}`}
                      aria-pressed={active}
                      {...instantAction(() =>
                        patch({
                          graphicsQuality: preset.id,
                          graphics: mapQualityToLegacyGraphics(preset.id),
                        }),
                      )}
                      className={`p-2.5 text-left border cursor-pointer transition-colors touch-pan-y ${
                        active
                          ? preset.isLegend
                            ? 'bg-gradient-to-br from-[#f5c542] to-[#d97706] text-[#090d11] border-[#fef08a] shadow-[0_0_16px_rgba(245,197,66,0.45)]'
                            : 'bg-[#cfa253] text-[#090d11] border-[#f0cf88]'
                          : preset.isLegend
                            ? 'bg-[#1a160c] text-[#fef08a] border-[#d97706]/80 hover:border-[#facc15]'
                            : 'bg-[#121a23] text-[#d5d0c4] border-[#2c3846] hover:border-[#cfa253]/60'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1.5 flex-wrap">
                        <div className="font-bold uppercase tracking-wider leading-snug break-words text-[10px] sm:text-[11px]">
                          {preset.label}
                        </div>
                        {active ? (
                          <span
                            data-testid={`graphics-preset-active-${preset.id}`}
                            className="inline-flex items-center px-1.5 py-0.5 text-[9px] font-extrabold uppercase tracking-wider bg-[#090d11] text-[#f0cf88] border border-[#090d11]/40 shrink-0"
                          >
                            ACTIVE
                          </span>
                        ) : preset.isLegend ? (
                          <span className="inline-flex items-center px-1.5 py-0.5 text-[8px] font-extrabold uppercase tracking-wider bg-[#d97706]/25 text-[#fde047] border border-[#f59e0b]/60 shrink-0">
                            MAX
                          </span>
                        ) : null}
                      </div>
                      <div className={`text-[10px] mt-0.5 leading-snug ${active ? 'text-[#1b222a]' : preset.isLegend ? 'text-[#e8d59a]' : 'text-[#95a1ae]'}`}>
                        {preset.detail}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <label className="block font-bold uppercase tracking-wider text-[#cfa253] mb-2">
                Atmosphere &amp; Lighting Mood (Sky, Sun &amp; Color Palette)
              </label>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {(
                  ['golden_hour', 'vibrant_day', 'neon_dusk', 'tactical_fog'] as LightingMood[]
                ).map((mood) => {
                  const profile = LIGHTING_MOOD_CATALOG[mood];
                  const active = (settings.lightingMood ?? 'golden_hour') === mood;
                  const toHex = (n: number) => `#${n.toString(16).padStart(6, '0')}`;
                  const confirmKey = `lighting-mood-${mood}`;
                  return (
                    <button
                      key={mood}
                      type="button"
                      data-testid={`lighting-mood-${mood}`}
                      {...doubleTapAction(confirmKey, () => patch({ lightingMood: mood }))}
                      className={`p-2.5 text-left border cursor-pointer transition-colors touch-pan-y ${
                        active
                          ? 'bg-[#1a2531] text-[#f2ede2] border-[#cfa253]'
                          : 'bg-[#111821] text-[#cbd2da] border-[#283340] hover:border-[#4b5b6d]'
                      } ${confirmHighlightClass(confirmKey)}`}
                    >
                      <div className="flex items-center justify-between gap-1.5 flex-wrap">
                        <span className="font-bold uppercase tracking-wider text-[11px]">{profile.label}</span>
                        <span className="flex items-center gap-0.5 shrink-0" aria-hidden="true">
                          <span className="w-2.5 h-2.5 border border-black/50" style={{ backgroundColor: toHex(profile.zenithHex) }} />
                          <span className="w-2.5 h-2.5 border border-black/50" style={{ backgroundColor: toHex(profile.horizonHex) }} />
                          <span className="w-2.5 h-2.5 border border-black/50" style={{ backgroundColor: toHex(profile.sunGlowHex) }} />
                        </span>
                        {renderInlineConfirmBadge(confirmKey)}
                      </div>
                      <div className="text-[10px] text-[#95a1ae] mt-1 leading-snug">{profile.tagline}</div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <label
                {...doubleTapLabelAction('toggle-cinematic-fx', () =>
                  patch({ cinematicEffects: !(settings.cinematicEffects ?? true) }),
                )}
                className={`flex items-center justify-between p-3 bg-[#111821] hover:bg-[#151e28] border border-[#283340] transition-colors cursor-pointer touch-pan-y ${confirmHighlightClass('toggle-cinematic-fx')}`}
              >
                <div>
                  <div className="font-bold text-[#e6e0d2] uppercase tracking-wider flex items-center flex-wrap gap-1.5">
                    <span>Cinematic Post-Processing</span>
                    {renderInlineConfirmBadge('toggle-cinematic-fx')}
                  </div>
                  <div className="text-[10px] text-[#96a2af] mt-0.5">
                    HDR Bloom, filmic contrast, warm/teal split toning &amp; crisp unsharp-mask clarity.
                  </div>
                </div>
                <input
                  type="checkbox"
                  data-testid="toggle-cinematic-fx"
                  checked={settings.cinematicEffects ?? true}
                  readOnly
                  className="w-4 h-4 accent-[#cfa253] cursor-pointer shrink-0 ml-3 pointer-events-none"
                />
              </label>

              <label
                {...doubleTapLabelAction('toggle-qa-overlay', () =>
                  patch({ showQaOverlay: !(settings.showQaOverlay ?? false) }),
                )}
                className={`flex items-center justify-between p-3 bg-[#111821] hover:bg-[#151e28] border border-[#283340] transition-colors cursor-pointer touch-pan-y ${confirmHighlightClass('toggle-qa-overlay')}`}
              >
                <div>
                  <div className="font-bold text-[#64d8ff] uppercase tracking-wider flex items-center flex-wrap gap-1.5">
                    <span>QA Diagnostics &amp; Touch Visualizer [F3]</span>
                    {renderInlineConfirmBadge('toggle-qa-overlay')}
                  </div>
                  <div className="text-[10px] text-[#96a2af] mt-0.5">
                    Live FPS, 1% Low, frame time, draw calls, triangles, DPR &amp; active pointer rings.
                  </div>
                </div>
                <input
                  type="checkbox"
                  data-testid="toggle-qa-overlay"
                  checked={settings.showQaOverlay ?? false}
                  readOnly
                  className="w-4 h-4 accent-[#64d8ff] cursor-pointer shrink-0 ml-3 pointer-events-none"
                />
              </label>
            </div>

            <div>
              <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                <div className="flex flex-wrap items-center gap-2">
                  <label className="block font-bold uppercase tracking-wider text-[#cfa253]">
                    Color-Deficiency / Colorblind Accessibility (3D Shader + HUD Tokens)
                  </label>
                  {(settings.colorblindMode ?? 'none') !== 'none' && (
                    <span
                      data-testid="active-colorblind-badge"
                      className="inline-flex items-center px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wider bg-[#2b1f09] text-[#f8d06b] border border-[#eab308]"
                    >
                      FILTER ACTIVE: {COLORBLIND_HUD_PALETTES[settings.colorblindMode ?? 'none'].label}
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  data-testid="btn-reset-visuals-default"
                  {...instantAction(() =>
                    patch({
                      colorblindMode: 'none',
                      lightingMood: 'golden_hour',
                      graphicsQuality: 'balanced',
                      graphics: mapQualityToLegacyGraphics('balanced'),
                    }),
                  )}
                  className="px-3 py-1.5 text-[11px] font-extrabold uppercase tracking-wider bg-[#1a2634] hover:bg-[#243447] text-[#f2e7cf] border border-[#cfa253] cursor-pointer transition-colors touch-pan-y"
                >
                  Reset Visuals to Default
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                {(
                  ['none', 'protanopia', 'deuteranopia', 'tritanopia', 'high_contrast'] as ColorblindMode[]
                ).map((mode) => {
                  const pal = COLORBLIND_HUD_PALETTES[mode];
                  const active = (settings.colorblindMode ?? 'none') === mode;
                  const confirmKey = `colorblind-mode-${mode}`;
                  return (
                    <button
                      key={mode}
                      type="button"
                      data-testid={`colorblind-mode-${mode}`}
                      {...doubleTapAction(confirmKey, () => patch({ colorblindMode: mode }))}
                      className={`p-2.5 text-left border cursor-pointer transition-colors touch-pan-y ${
                        active
                          ? 'bg-[#1a2531] text-[#f2ede2] border-[#cfa253]'
                          : 'bg-[#111821] text-[#cbd2da] border-[#283340] hover:border-[#4b5b6d]'
                      } ${confirmHighlightClass(confirmKey)}`}
                    >
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <span className="font-bold uppercase tracking-wider text-[11px]">{pal.label}</span>
                        <span className="flex items-center gap-1 shrink-0" aria-hidden="true">
                          <span className="w-2.5 h-2.5 border border-black/50" style={{ backgroundColor: pal.enemy }} title="Hostile" />
                          <span className="w-2.5 h-2.5 border border-black/50" style={{ backgroundColor: pal.ally }} title="Ally" />
                          <span className="w-2.5 h-2.5 border border-black/50" style={{ backgroundColor: pal.objective }} title="Objective" />
                          <span className="w-2.5 h-2.5 border border-black/50" style={{ backgroundColor: pal.koda }} title="Koda" />
                        </span>
                        {renderInlineConfirmBadge(confirmKey)}
                      </div>
                      <div className="text-[10px] text-[#95a1ae] mt-1 leading-snug">{pal.description}</div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <label className="block font-bold uppercase tracking-wider text-[#cfa253] mb-2">
                Seasonal Environment Palette
              </label>
              <div className="grid grid-cols-3 gap-2">
                {(['autumn', 'winter', 'spring'] as SeasonType[]).map((s) => {
                  const confirmKey = `season-${s}`;
                  return (
                    <button
                      key={s}
                      type="button"
                      {...doubleTapAction(confirmKey, () => patch({ season: s }))}
                      className={`py-2 uppercase font-bold border cursor-pointer touch-pan-y flex items-center justify-center gap-1 ${
                        settings.season === s
                          ? 'bg-[#cfa253] text-[#090d11] border-[#f0cf88]'
                          : 'bg-[#121a23] text-[#d5d0c4] border-[#2c3846]'
                      } ${confirmHighlightClass(confirmKey)}`}
                    >
                      <span>{s}</span>
                      {renderInlineConfirmBadge(confirmKey)}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <label className="block font-bold uppercase tracking-wider text-[#cfa253] mb-2">
                Weather System
              </label>
              <div className="grid grid-cols-5 gap-1.5">
                {(['dynamic', 'clear', 'fog', 'rain', 'storm'] as Array<WeatherType | 'dynamic'>).map((w) => {
                  const confirmKey = `weather-${w}`;
                  return (
                    <button
                      key={w}
                      type="button"
                      {...doubleTapAction(confirmKey, () => patch({ weatherOverride: w }))}
                      className={`py-1.5 uppercase font-bold border cursor-pointer touch-pan-y flex items-center justify-center gap-1 ${
                        settings.weatherOverride === w
                          ? 'bg-[#cfa253] text-[#090d11] border-[#f0cf88]'
                          : 'bg-[#121a23] text-[#d5d0c4] border-[#2c3846]'
                      } ${confirmHighlightClass(confirmKey)}`}
                    >
                      <span>{w}</span>
                      {renderInlineConfirmBadge(confirmKey)}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="pt-2 border-t border-[#26323f] space-y-3">
              <PWAInstallButton />
              {renderOnlineCloudSyncSection()}
            </div>
          </div>
          );
        })()}

        {settingsTab === 'gameplay' && (
          <div className="space-y-4 text-xs">
            <div>
              <label className="block font-bold uppercase tracking-wider text-[#cfa253] mb-2">
                Difficulty Level
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {(['recruit', 'normal', 'veteran', 'realistic'] as DifficultyLevel[]).map((d) => {
                  const confirmKey = `difficulty-${d}`;
                  const label =
                    d === 'realistic'
                      ? 'HARDCORE COMBAT (NO AIM ASSIST · DIFFICULTY MODE)'
                      : d.toUpperCase();
                  return (
                    <button
                      key={d}
                      type="button"
                      data-testid={`difficulty-btn-${d}`}
                      {...doubleTapAction(confirmKey, () => patch({ difficulty: d }))}
                      className={`py-2 px-2.5 uppercase font-bold border cursor-pointer touch-pan-y flex flex-col items-center justify-center gap-0.5 text-center ${
                        settings.difficulty === d
                          ? 'bg-[#cfa253] text-[#090d11] border-[#f0cf88]'
                          : 'bg-[#121a23] text-[#d5d0c4] border-[#2c3846]'
                      } ${confirmHighlightClass(confirmKey)}`}
                    >
                      <span className="flex items-center justify-center gap-1">
                        <span>{label}</span>
                        {renderInlineConfirmBadge(confirmKey)}
                      </span>
                      {d === 'realistic' && (
                        <span className="text-[10px] font-normal normal-case tracking-normal opacity-80">
                          (Combat difficulty only — graphics presets are in the Graphics tab)
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-2">
              {[
                { key: 'aimAssist' as const, label: 'Tactical Aim Assistance (Disabled in Realistic)' },
                { key: 'autoHeal' as const, label: 'Out-of-Combat Health Recovery' },
                { key: 'objectiveMarkers' as const, label: 'Show Objective Distance & Compass Markers' },
                { key: 'skipLogoIntro' as const, label: 'Skip Startup Logo Intro Animation on Launch' },
              ].map((item) => {
                const confirmKey = `setting-${item.key}`;
                return (
                  <label
                    key={item.key}
                    {...doubleTapLabelAction(confirmKey, () =>
                      patch({ [item.key]: !settings[item.key] }),
                    )}
                    className={`flex items-center justify-between p-3 bg-[#111821] hover:bg-[#151e28] border border-[#283340] transition-colors cursor-pointer touch-pan-y ${confirmHighlightClass(confirmKey)}`}
                  >
                    <span className="text-[#e6e0d2] flex items-center flex-wrap gap-1.5">
                      <span>{item.label}</span>
                      {renderInlineConfirmBadge(confirmKey)}
                    </span>
                    <input
                      type="checkbox"
                      data-testid={`setting-${item.key}`}
                      checked={Boolean(settings[item.key])}
                      readOnly
                      className="w-4 h-4 accent-[#cfa253] pointer-events-none"
                    />
                  </label>
                );
              })}
            </div>

            <div>
              <label className="block font-bold uppercase tracking-wider text-[#cfa253] mb-2">
                HUD Visibility Mode
              </label>
              <div className="grid grid-cols-3 gap-2">
                {(['full', 'minimal', 'immersive'] as HudVisibility[]).map((v) => {
                  const confirmKey = `hud-vis-${v}`;
                  return (
                    <button
                      key={v}
                      type="button"
                      {...doubleTapAction(confirmKey, () => patch({ hudVisibility: v }))}
                      className={`py-2 uppercase font-bold border cursor-pointer touch-pan-y flex items-center justify-center gap-1 ${
                        settings.hudVisibility === v
                          ? 'bg-[#cfa253] text-[#090d11] border-[#f0cf88]'
                          : 'bg-[#121a23] text-[#d5d0c4] border-[#2c3846]'
                      } ${confirmHighlightClass(confirmKey)}`}
                    >
                      <span>{v}</span>
                      {renderInlineConfirmBadge(confirmKey)}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {settingsTab === 'language' && (() => {
          const activeEngineStatus = voiceTestResult?.engineStatus ?? voiceSnap.lastEngineStatus;
          const liveStatusLabel = voicePreviewLoading
            ? 'SYNTHESIZING...'
            : voiceSnap.liveStatusLabel;
          const engineModeLabel =
            activeEngineStatus === 'neural-live'
              ? 'Neural Studio AI'
              : activeEngineStatus === 'neural-cached'
                ? 'Neural Studio Cached'
                : activeEngineStatus === 'android-offline'
                  ? 'Android Offline Fallback'
                  : activeEngineStatus === 'web-offline'
                    ? 'Web Offline Fallback'
                    : voiceSnap.lastErrorCode !== 'none'
                      ? 'Error'
                      : (settings.useNeuralEngine ?? true) && voiceSnap.neuralBackendConfigured
                        ? 'Neural Studio AI'
                        : 'Subtitle Only';
          const engineBadgeText =
            activeEngineStatus === 'neural-live'
              ? 'Neural Studio (Live)'
              : activeEngineStatus === 'neural-cached'
                ? 'Neural Studio (Cached Offline)'
                : activeEngineStatus === 'android-offline' || activeEngineStatus === 'web-offline'
                  ? 'Offline Fallback'
                  : (settings.useNeuralEngine ?? true) && voiceSnap.neuralBackendConfigured
                    ? 'Neural Studio (Ready)'
                    : 'Offline Fallback';
          const engineBadgeClasses =
            activeEngineStatus === 'neural-live'
              ? 'bg-[#0e241b] border-[#3da97b] text-[#7ae0af]'
              : activeEngineStatus === 'neural-cached'
                ? 'bg-[#10202e] border-[#4ca6d8] text-[#7ad0ff]'
                : (settings.useNeuralEngine ?? true) && voiceSnap.neuralBackendConfigured
                  ? 'bg-[#15202b] border-[#cfa253]/60 text-[#f0cf88]'
                  : 'bg-[#221a10] border-amber-500/60 text-amber-200';
          const cacheKb = (voiceSnap.indexedDbTotalBytes / 1024).toFixed(1);
          const cacheMb = (voiceSnap.indexedDbTotalBytes / (1024 * 1024)).toFixed(2);
          const quotaMb =
            typeof voiceSnap.storageQuotaBytes === 'number' && voiceSnap.storageQuotaBytes > 0
              ? `${Math.round(voiceSnap.storageQuotaBytes / (1024 * 1024))} MB`
              : 'N/A';

          return (
          <div data-testid="settings-voice-section" className="space-y-4 text-xs">
            {/* Dedicated VOICE STUDIO Header Banner */}
            <div className="p-3 bg-[#0e151d] border border-[#cfa253]/50 flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-xs font-bold uppercase tracking-[0.16em] text-[#cfa253] flex items-center gap-1.5">
                  <Volume2 className="w-3.5 h-3.5 text-[#f0cf88]" />
                  <span>VOICE STUDIO — NEURAL HUMAN BENGALI ENGINE</span>
                </div>
                <div className="text-[10px] text-[#9cb2c6] mt-0.5">
                  Gemini 3.8 Flash Neural TTS ({VOICE_STYLE_BLUEPRINT_VERSION}) · Permanent IndexedDB Offline Cache · Saved in{' '}
                  <code className="text-[#e6be70]">{NEURAL_VOICE_CONFIG_STORAGE_KEY}</code>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <span
                  data-testid="voice-live-engine-badge"
                  className={`px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider border ${engineBadgeClasses}`}
                >
                  {engineBadgeText}
                </span>
                <span
                  data-testid="voice-parity-badge"
                  className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider bg-[#15202b] border border-[#cfa253]/60 text-[#f0cf88]"
                >
                  {voiceSnap.profileLabel.toUpperCase()} · {voiceSnap.locale} · {(settings.voiceRate ?? 1.0).toFixed(2)}×
                </span>
              </div>
            </div>

            {voiceSnap.bengaliVoiceDataMissing && (
              <div
                data-testid="android-bengali-voice-banner"
                className="px-3 py-2 bg-[#23190d] border border-amber-500/60 text-amber-200 text-[11px] font-medium flex items-center justify-between gap-2"
              >
                <span>Install Google Bengali (India) voice data in Android TTS Settings</span>
              </div>
            )}

            {/* 1. VOICE ENABLE, NEURAL STUDIO ENGINE & AI TACTICAL GUIDE */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <label
                {...doubleTapLabelAction('toggle-bengali-voice', () => {
                  const enabled = !settings.bengaliVoiceEnabled;
                  bengaliVoice.configure({ enabled });
                  patch({ bengaliVoiceEnabled: enabled });
                })}
                className={`flex items-center justify-between gap-2 p-3 bg-[#111821] hover:bg-[#151f2b] border border-[#cfa253]/45 cursor-pointer touch-pan-y ${confirmHighlightClass('toggle-bengali-voice')}`}
              >
                <div className="min-w-0">
                  <div className="font-bold uppercase tracking-wider text-[#f0e6d2] flex items-center flex-wrap gap-1.5">
                    <Volume2 className="w-3.5 h-3.5 text-[#cfa253] shrink-0" />
                    <span>Voice Narration (ON / OFF)</span>
                    {renderInlineConfirmBadge('toggle-bengali-voice')}
                  </div>
                  <div className="text-[10px] text-[#95a1ae] mt-0.5">
                    {settings.bengaliVoiceEnabled ? 'ON' : 'OFF'} · Intro, Trailer, Missions &amp; KAVACH
                  </div>
                </div>
                <input
                  type="checkbox"
                  data-testid="toggle-bengali-voice"
                  checked={settings.bengaliVoiceEnabled}
                  readOnly
                  className="w-4 h-4 accent-[#cfa253] shrink-0 pointer-events-none"
                />
              </label>

              <label
                {...doubleTapLabelAction('toggle-neural-voice-engine', () => {
                  const useNeuralEngine = !(settings.useNeuralEngine ?? true);
                  bengaliVoice.configure({ useNeuralEngine });
                  patch({ useNeuralEngine });
                })}
                className={`flex items-center justify-between gap-2 p-3 bg-[#111821] hover:bg-[#151f2b] border border-[#cfa253]/45 cursor-pointer touch-pan-y ${confirmHighlightClass('toggle-neural-voice-engine')}`}
              >
                <div className="min-w-0">
                  <div className="font-bold uppercase tracking-wider text-[#f0e6d2] flex items-center flex-wrap gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-[#7ae0af] shrink-0" />
                    <span>Neural Studio Voice</span>
                    {renderInlineConfirmBadge('toggle-neural-voice-engine')}
                  </div>
                  <div className="text-[10px] text-[#95a1ae] mt-0.5">
                    {(settings.useNeuralEngine ?? true) ? 'ON — Gemini 3.8 Flash' : 'OFF — Device Offline TTS'} · Auto-cached offline
                  </div>
                </div>
                <input
                  type="checkbox"
                  data-testid="toggle-neural-voice-engine"
                  checked={settings.useNeuralEngine ?? true}
                  readOnly
                  className="w-4 h-4 accent-[#7ae0af] shrink-0 pointer-events-none"
                />
              </label>

              <label
                {...doubleTapLabelAction('toggle-guide-bot', () =>
                  patch({ guideBotEnabled: !settings.guideBotEnabled }),
                )}
                className={`flex items-center justify-between gap-2 p-3 bg-[#111821] hover:bg-[#151f2b] border border-[#cfa253]/45 cursor-pointer touch-pan-y ${confirmHighlightClass('toggle-guide-bot')}`}
              >
                <div className="min-w-0">
                  <div className="font-bold uppercase tracking-wider text-[#f0e6d2] flex items-center flex-wrap gap-1.5">
                    <Radio className="w-3.5 h-3.5 text-[#cfa253] shrink-0" />
                    <span>AI Guide (KAVACH)</span>
                    {renderInlineConfirmBadge('toggle-guide-bot')}
                  </div>
                  <div className="text-[10px] text-[#95a1ae] mt-0.5">
                    Objective guide, wrong-way &amp; zone warnings
                  </div>
                </div>
                <input
                  type="checkbox"
                  data-testid="toggle-guide-bot"
                  checked={settings.guideBotEnabled}
                  readOnly
                  className="w-4 h-4 accent-[#cfa253] shrink-0 pointer-events-none"
                />
              </label>
            </div>

            {/* 2. VOICE GENDER & STUDIO PROFILE (Male Charon / Female Kore) */}
            <div className="p-3 bg-[#0e151d] border border-[#2b3746] space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="block font-bold uppercase tracking-wider text-[#cfa253]">
                  VOICE GENDER &amp; NEURAL STUDIO PROFILE (MALE / FEMALE)
                </label>
                <span className="text-[10px] text-[#95a1ae]">
                  West Bengal Standard Bengali (bn-IN) · Broadcast Studio Mastering · 100% Loudness Parity
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {(['ref_male_bn', 'ref_female_bn'] as VoiceProfileId[]).map((pid) => {
                  const prof = VOICE_PROFILES[pid];
                  const active = (settings.voiceGender ?? 'male') === prof.gender;
                  const genderAvailable =
                    prof.gender === 'female' ? voiceSnap.femaleAvailable : voiceSnap.maleAvailable;
                  const genderTitle =
                    prof.gender === 'female'
                      ? 'Female — Kore (Neural)'
                      : 'Male — Charon (Neural)';
                  const confirmKey = `voice-gender-${prof.gender}`;
                  const selectGender = () => {
                    bengaliVoice.configure({
                      gender: prof.gender,
                      profileId: prof.id,
                      preferredVoiceURI: '',
                    });
                    patch({
                      voiceGender: prof.gender,
                      voiceProfileId: prof.id,
                      preferredVoiceURI: undefined,
                    });
                  };
                  const testGenderCard = () => {
                    if (voicePreviewLoading) return;
                    bengaliVoice.unlockAudioContext();
                    selectGender();
                    setVoicePreviewLoading(true);
                    bengaliVoice.configure({
                      enabled: settings.bengaliVoiceEnabled,
                      gender: prof.gender,
                      profileId: prof.id,
                      locale: settings.voiceLocale ?? 'bn-IN',
                      styleLock: settings.voiceStyleLock ?? true,
                      narrationStyle: settings.voiceNarrationStyle ?? 'cinematic_enhanced',
                      autoDuck: settings.voiceAutoDuck ?? true,
                      volume: settings.voiceVolume ?? 0.95,
                      rate: settings.voiceRate ?? 1.0,
                      useNeuralEngine: settings.useNeuralEngine ?? true,
                    });
                    void bengaliVoice
                      .previewVoice({
                        bnText: VOICE_TACTICAL_TEST_LINE_BN,
                        enText: VOICE_TACTICAL_TEST_LINE_EN,
                        hiText: VOICE_TACTICAL_TEST_LINE_HI,
                      })
                      .then((res) => {
                        setVoiceTestResult(res);
                        setVoicePreviewLoading(false);
                        void bengaliVoice.getCacheStats();
                      });
                  };
                  return (
                    <div
                      key={prof.id}
                      className={`p-3 border transition-colors flex flex-col justify-between gap-2 ${
                        active
                          ? 'bg-[#cfa253] text-[#090d11] border-[#f0cf88]'
                          : 'bg-[#121a23] hover:bg-[#17222e] text-[#e5dfd3] border-[#2c3846]'
                      } ${confirmHighlightClass(confirmKey)}`}
                    >
                      <button
                        type="button"
                        data-testid={`voice-gender-${prof.gender}`}
                        aria-pressed={active}
                        {...doubleTapAction(confirmKey, selectGender)}
                        className="text-left w-full cursor-pointer touch-pan-y"
                      >
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <span className="font-bold text-xs tracking-wider">
                            {genderTitle}
                          </span>
                          <span className="flex items-center gap-1">
                            {renderInlineConfirmBadge(confirmKey)}
                            <span
                              className={`text-[10px] font-bold uppercase px-2 py-0.5 border ${
                                active
                                  ? 'bg-[#090d11]/15 border-[#090d11]/40 text-[#090d11]'
                                  : 'bg-[#0c1218] border-[#2a3644] text-[#cfa253]'
                              }`}
                            >
                              {active ? 'ACTIVE' : 'SELECT'}
                            </span>
                          </span>
                        </div>
                        <div className={`text-[11px] mt-1 ${active ? 'text-[#1c160b] font-semibold' : 'text-[#9cb2c6]'}`}>
                          {prof.registerDescription}
                        </div>
                        <div className={`text-[10px] mt-1 font-mono ${active ? 'text-[#090d11]' : 'text-[#c7b07b]'}`}>
                          Voice: {prof.neuralVoiceName} · Locale: {voiceSnap.locale} · Rate {(settings.voiceRate ?? 1.0).toFixed(2)}×
                        </div>
                      </button>

                      <div className="flex items-center justify-between gap-2 pt-2 border-t border-black/15">
                        <span
                          data-testid={`voice-gender-availability-${prof.gender}`}
                          className={`text-[10px] font-bold uppercase tracking-wider ${
                            active
                              ? 'text-[#090d11]'
                              : genderAvailable
                                ? 'text-[#7ae0af]'
                                : 'text-amber-300'
                          }`}
                        >
                          {genderAvailable ? 'AVAILABLE' : 'UNAVAILABLE (SUBTITLE FALLBACK)'}
                        </span>
                        <button
                          type="button"
                          data-testid={`btn-test-voice-${prof.gender}`}
                          disabled={voicePreviewLoading}
                          {...instantAction(testGenderCard, voicePreviewLoading)}
                          className={`px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider border cursor-pointer touch-pan-y disabled:opacity-50 ${
                            active
                              ? 'bg-[#090d11] text-[#f0cf88] border-[#090d11]'
                              : 'bg-[#1a2633] hover:bg-[#cfa253] hover:text-[#090d11] text-[#e6be70] border-[#cfa253]/55'
                          }`}
                        >
                          {prof.gender === 'female' ? 'Test Female' : 'Test Male'}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* VOICE STYLE LOCK Toggle (ON by default) */}
              <label
                {...doubleTapLabelAction('toggle-voice-style-lock', () => {
                  const styleLock = !(settings.voiceStyleLock ?? true);
                  bengaliVoice.configure({ styleLock });
                  patch({ voiceStyleLock: styleLock });
                })}
                className={`flex items-center justify-between gap-2 p-2.5 bg-[#111821] border border-[#2c3846] cursor-pointer touch-pan-y ${confirmHighlightClass('toggle-voice-style-lock')}`}
              >
                <div className="min-w-0">
                  <div className="font-bold uppercase tracking-wider text-[#f0e6d2] flex items-center flex-wrap gap-1.5">
                    <Lock className="w-3.5 h-3.5 text-[#cfa253] shrink-0" />
                    <span>VOICE STYLE LOCK ({(settings.voiceStyleLock ?? true) ? 'ON — LOCKED' : 'OFF'})</span>
                    {renderInlineConfirmBadge('toggle-voice-style-lock')}
                  </div>
                  <div className="text-[10px] text-[#95a1ae] mt-0.5">
                    Locks the calibrated tone, cadence, and active Male/Female profile across every mission, dialogue, and KAVACH line with zero voice drift.
                  </div>
                </div>
                <input
                  type="checkbox"
                  data-testid="toggle-voice-style-lock"
                  checked={settings.voiceStyleLock ?? true}
                  readOnly
                  className="w-4 h-4 accent-[#cfa253] shrink-0 pointer-events-none"
                />
              </label>
            </div>

            {/* 3. VOICE LANGUAGE / REGIONAL LOCALE SELECTOR (bn-IN, bn-BD, en-US, hi-IN) */}
            <div className="p-3 bg-[#0e151d] border border-[#2b3746] space-y-2">
              <label className="block font-bold uppercase tracking-wider text-[#cfa253]">
                VOICE LANGUAGE &amp; REGIONAL LOCALE
              </label>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {(
                  [
                    { locale: 'bn-IN' as VoiceLocale, lang: 'bn' as VoiceLanguage, label: 'Bengali (bn-IN)', sub: 'India Standard', testId: 'voice-locale-bn-IN' },
                    { locale: 'bn-BD' as VoiceLocale, lang: 'bn' as VoiceLanguage, label: 'Bengali (bn-BD)', sub: 'Bangladesh', testId: 'voice-locale-bn-BD' },
                    { locale: 'en-US' as VoiceLocale, lang: 'en' as VoiceLanguage, label: 'English (en-US)', sub: 'Tactical English', testId: 'voice-lang-en' },
                    { locale: 'hi-IN' as VoiceLocale, lang: 'hi' as VoiceLanguage, label: 'Hindi (hi-IN)', sub: 'Hindi Fallback', testId: 'voice-lang-hi' },
                  ] as const
                ).map((item) => {
                  const active = (settings.voiceLocale ?? 'bn-IN') === item.locale;
                  const confirmKey = item.testId;
                  return (
                    <button
                      key={item.locale}
                      type="button"
                      data-testid={item.testId}
                      aria-pressed={active}
                      {...doubleTapAction(confirmKey, () => {
                        bengaliVoice.configure({
                          language: item.lang,
                          locale: item.locale,
                          preferredVoiceURI: '',
                        });
                        patch({
                          voiceLanguage: item.lang,
                          voiceLocale: item.locale,
                          preferredVoiceURI: undefined,
                          ...(settings.subtitleLanguageLocked ? {} : { subtitleLanguage: item.lang }),
                        });
                      })}
                      className={`py-2 px-2 text-left border cursor-pointer touch-pan-y ${
                        active
                          ? 'bg-[#cfa253] text-[#090d11] border-[#f0cf88]'
                          : 'bg-[#121a23] text-[#d5d0c4] border-[#2c3846]'
                      } ${confirmHighlightClass(confirmKey)}`}
                    >
                      <div className="flex items-center justify-between gap-1 flex-wrap">
                        <div className="font-bold text-xs">{item.label}</div>
                        {renderInlineConfirmBadge(confirmKey)}
                      </div>
                      <div className={`text-[10px] ${active ? 'text-[#1c160b]' : 'text-[#95a1ae]'}`}>
                        {item.sub}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 4. LIVE VOICE TEST, STATUS BADGE & PERMANENT OFFLINE INDEXEDDB CACHE */}
            <div className="p-3 bg-[#0e151d] border border-[#2b3746] space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2.5">
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-[#e2b45d]">
                      LIVE TACTICAL VOICE TEST (ORIGINAL GAME DIALOGUE)
                    </span>
                    <span
                      data-testid="voice-runtime-status-pill"
                      className={`px-2 py-0.5 text-[10px] font-bold uppercase border ${engineBadgeClasses}`}
                    >
                      {engineBadgeText}
                    </span>
                  </div>
                  <div
                    data-testid="voice-calibration-sentence"
                    className="text-xs text-[#f0e6d2] font-body bg-[#121a23] border border-[#273342] px-2.5 py-2 leading-relaxed"
                  >
                    “{VOICE_TACTICAL_TEST_LINE_EN}”
                    <div className="text-[10px] text-[#95a1ae] mt-1">
                      Auditions the calibrated in-game tactical dialogue in your selected locale ({voiceSnap.locale}).
                    </div>
                  </div>
                </div>
                <div className="flex flex-wrap sm:flex-col gap-2 shrink-0">
                  <button
                    type="button"
                    data-testid="btn-test-voice"
                    disabled={voicePreviewLoading}
                    {...instantAction(() => {
                      if (voicePreviewLoading) return;
                      bengaliVoice.unlockAudioContext();
                      setVoicePreviewLoading(true);
                      bengaliVoice.configure({
                        enabled: settings.bengaliVoiceEnabled,
                        gender: settings.voiceGender ?? 'male',
                        profileId: settings.voiceProfileId,
                        locale: settings.voiceLocale ?? 'bn-IN',
                        styleLock: settings.voiceStyleLock ?? true,
                        narrationStyle: settings.voiceNarrationStyle ?? 'cinematic_enhanced',
                        autoDuck: settings.voiceAutoDuck ?? true,
                        volume: settings.voiceVolume ?? 0.95,
                        rate: settings.voiceRate ?? 1.0,
                        useNeuralEngine: settings.useNeuralEngine ?? true,
                      });
                      void bengaliVoice
                        .previewVoice({
                          bnText: VOICE_TACTICAL_TEST_LINE_BN,
                          enText: VOICE_TACTICAL_TEST_LINE_EN,
                          hiText: VOICE_TACTICAL_TEST_LINE_HI,
                        })
                        .then((res) => {
                          setVoiceTestResult(res);
                          setVoicePreviewLoading(false);
                          void bengaliVoice.getCacheStats();
                        });
                    })}
                    className="px-4 py-2 bg-[#cfa253] hover:bg-[#e5b865] disabled:opacity-60 text-[#090d11] font-bold tracking-wider text-xs border border-[#f0cf88] cursor-pointer whitespace-nowrap touch-pan-y"
                  >
                    {voicePreviewLoading ? 'Synthesizing...' : 'Test Bengali Voice Now'}
                  </button>
                  <button
                    type="button"
                    data-testid="btn-replay-voice-sample"
                    disabled={voicePreviewLoading}
                    {...instantAction(() => {
                      if (voicePreviewLoading) return;
                      bengaliVoice.unlockAudioContext();
                      setVoicePreviewLoading(true);
                      void bengaliVoice.replayLastPreview().then((res) => {
                        setVoiceTestResult(res);
                        setVoicePreviewLoading(false);
                      });
                    })}
                    className="px-4 py-1.5 bg-[#15202b] hover:bg-[#1e2d3d] disabled:opacity-60 text-[#e6be70] font-bold uppercase tracking-wider text-[11px] border border-[#cfa253]/50 cursor-pointer whitespace-nowrap touch-pan-y flex items-center justify-center gap-1.5"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>Replay</span>
                  </button>
                </div>
              </div>

              {/* VOICE DIAGNOSTICS: ACTIVE LAYER, DETECTED LOCALE, AUDIO UNLOCK STATE & LAST ERROR */}
              <div
                data-testid="voice-diagnostics-panel"
                className="grid grid-cols-1 sm:grid-cols-2 gap-2"
              >
                <div
                  data-testid="voice-current-provider"
                  className="p-2.5 bg-[#111821] border border-[#283340] space-y-0.5"
                >
                  <div className="text-[10px] font-bold uppercase tracking-wider text-[#95a1ae]">
                    VOICE DIAGNOSTICS · ACTIVE LAYER:{' '}
                    <span className="text-[#7ae0af]">{engineModeLabel}</span>
                  </div>
                  <div className="text-xs font-bold text-[#f0cf88]">
                    {voiceSnap.activeProviderLabel}
                  </div>
                  <div className="text-[10px] text-[#9cb2c6]">
                    Voice ID: <span className="text-[#f0e6d2] font-mono font-bold">{voiceSnap.activeVoiceId}</span> · Model:{' '}
                    <span className="font-mono text-[#e6be70]">{voiceSnap.neuralBackendModel}</span>
                  </div>
                  <div className="text-[10px] text-[#95a1ae]">
                    Detected Locale:{' '}
                    <span className="text-[#7ad0ff] font-mono font-bold">
                      {voiceSnap.selectedVoice?.lang ?? voiceSnap.locale}
                    </span>{' '}
                    · Audio Unlock State:{' '}
                    <span className="text-[#7ae0af] font-bold">
                      {voiceSnap.status !== 'unavailable' ? 'UNLOCKED & READY' : 'WAITING FOR GESTURE'}
                    </span>
                  </div>
                </div>

                <div
                  data-testid="voice-engine-status"
                  className="p-2.5 bg-[#111821] border border-[#283340] space-y-0.5"
                >
                  <div className="text-[10px] font-bold uppercase tracking-wider text-[#95a1ae]">
                    LIVE STATUS ·{' '}
                    <span data-testid="voice-live-status-label" className="text-[#e2b45d]">
                      {liveStatusLabel}
                    </span>
                  </div>
                  <div className="text-[11px] text-[#e6c98a] font-body">
                    {voiceSnap.neuralBackendConfigured
                      ? `Neural Studio ready (${voiceSnap.locale}) with permanent offline cache.`
                      : voiceSnap.selectedVoice
                        ? `Offline device voice active (${voiceSnap.selectedVoice.lang}).`
                        : 'Offline device TTS & Bengali subtitles ready.'}
                  </div>
                  <div className="text-[10px] text-[#9cb2c6]">
                    {voiceSnap.selectedVoice
                      ? `${voiceSnap.selectedVoice.name} (${voiceSnap.selectedVoice.lang})`
                      : voiceSnap.neuralBackendReason}
                  </div>
                  <div className="text-[10px] font-mono">
                    Last Error:{' '}
                    <span className={voiceSnap.lastErrorCode === 'none' ? 'text-[#7ae0af]' : 'text-amber-300'}>
                      {voiceSnap.lastErrorCode === 'none' ? 'NONE (0 ERRORS)' : voiceSnap.lastErrorCode}
                    </span>
                  </div>
                </div>
              </div>

              {/* Persistent Offline IndexedDB Cache Bar + Clear Cache Button */}
              <div
                data-testid="voice-cache-status"
                className="p-2.5 bg-[#101821] border border-[#283646] flex flex-wrap items-center justify-between gap-2"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-[#7ad0ff]">
                    OFFLINE VOICE CACHE (IndexedDB · toi_neural_voice_cache_v1 ·{' '}
                    {voiceSnap.indexedDbAvailable ? 'AVAILABLE' : 'UNAVAILABLE'})
                  </div>
                  <div className="text-[11px] text-[#d6dde6] tabular-nums">
                    <span data-testid="voice-cache-count" className="font-bold text-[#f0cf88]">
                      {voiceSnap.indexedDbClipCount}
                    </span>{' '}
                    cached clips ({cacheKb} KB / {cacheMb} MB) · Quota Est: {quotaMb} · Last Write:{' '}
                    <span className="font-mono text-[#9be8c2]">{voiceSnap.lastCacheResult}</span>
                  </div>
                  <div className="text-[10px] text-[#8d9baa]">
                    Replays locally with zero synthesis API calls within browser/WebView storage quota (auto-pruned via LRU if storage is tight).
                  </div>
                </div>
                <button
                  type="button"
                  data-testid="btn-clear-voice-cache"
                  disabled={voiceCacheClearing}
                  {...instantAction(() => {
                    if (voiceCacheClearing) return;
                    setVoiceCacheClearing(true);
                    void bengaliVoice.clearCache().then(() => {
                      setVoiceCacheClearing(false);
                    });
                  })}
                  className="px-3 py-1.5 bg-[#241618] hover:bg-[#3a1f22] disabled:opacity-50 border border-[#5a2e34] text-[#f0a49c] font-bold uppercase tracking-wider text-[10px] flex items-center gap-1.5 cursor-pointer touch-pan-y"
                >
                  <Trash2 className="w-3 h-3" />
                  <span>{voiceCacheClearing ? 'Clearing...' : 'CLEAR NEURAL VOICE CACHE'}</span>
                </button>
              </div>

              {voiceTestResult && (
                <div
                  data-testid="voice-test-result"
                  className={`px-2.5 py-1.5 border text-[11px] ${
                    voiceTestResult.started
                      ? 'bg-[#0e1f17] border-[#3d9970] text-[#9be8c2]'
                      : 'bg-[#1f160e] border-amber-400/50 text-amber-200'
                  }`}
                >
                  <span className="font-bold uppercase mr-1.5">[{voiceTestResult.provider}]</span>
                  {voiceTestResult.reason}
                </div>
              )}

              {voiceSnap.matchingVoices.length > 0 && (
                <div>
                  <label
                    htmlFor="preferred-voice-select"
                    className="block text-[10px] font-bold uppercase tracking-wider text-[#9ea8b3] mb-1"
                  >
                    Offline Fallback System Voice ({voiceSnap.locale} · {(settings.voiceGender ?? 'male').toUpperCase()})
                  </label>
                  <select
                    id="preferred-voice-select"
                    data-testid="preferred-voice-select"
                    value={settings.preferredVoiceURI ?? ''}
                    onChange={(e) => {
                      const uri = e.target.value || undefined;
                      bengaliVoice.configure({ preferredVoiceURI: uri ?? '' });
                      patch({ preferredVoiceURI: uri });
                    }}
                    className="w-full bg-[#121a23] border border-[#2f3c4a] px-2.5 py-1.5 text-xs text-[#ece7dc]"
                  >
                    <option value="">
                      Auto-Select Best {(settings.voiceGender ?? 'male') === 'female' ? 'Female' : 'Male'} ({voiceSnap.selectedVoice?.name ?? 'Default'})
                    </option>
                    {voiceSnap.matchingVoices.map((v) => (
                      <option key={v.voiceURI} value={v.voiceURI}>
                        {v.name} ({v.lang}){v.localService ? ' · Local' : ' · Neural/Network'}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            {/* 5. VOICE VOLUME (0%-150%), SPEECH SPEED (0.85x-1.15x), Narration Style Preset, Auto-Duck (-10dB), Subtitle Sync */}
            <div className="p-3 bg-[#0e151d] border border-[#2b3746] space-y-3.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="font-bold uppercase tracking-wider text-[#cfa253]">
                      VOICE VOLUME: {Math.round((settings.voiceVolume ?? 0.95) * 100)}%
                    </label>
                    <span className="text-[10px] text-[#95a1ae]">
                      0% – 150%
                    </span>
                  </div>
                  <input
                    type="range"
                    data-testid="voice-volume-slider"
                    min="0"
                    max="1.5"
                    step="0.05"
                    value={settings.voiceVolume ?? 0.95}
                    onChange={(e) => {
                      const vol = parseFloat(e.target.value);
                      bengaliVoice.configure({ volume: vol });
                      patch({ voiceVolume: vol });
                    }}
                    className="w-full accent-[#cfa253]"
                  />
                  <div
                    data-testid="voice-volume-cap-note"
                    className="text-[10px] text-[#8d9baa] mt-1"
                  >
                    Active Provider Cap: <span className="text-[#e6be70] font-bold">{voiceSnap.effectiveVolumeCapPct}%</span> · Neural/Studio clips use peak-safe gain up to 150%; AndroidNativeTTS &amp; Web Speech cap at 100%.
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="font-bold uppercase tracking-wider text-[#cfa253]">
                      SPEECH SPEED: {(settings.voiceRate ?? 1.0).toFixed(2)}×
                    </label>
                    <span className="text-[10px] text-[#95a1ae]">
                      0.85× – 1.15× (Default 1.00×)
                    </span>
                  </div>
                  <input
                    type="range"
                    data-testid="voice-rate-slider"
                    min="0.85"
                    max="1.15"
                    step="0.05"
                    value={settings.voiceRate ?? 1.0}
                    onChange={(e) => {
                      const rate = parseFloat(e.target.value);
                      bengaliVoice.configure({ rate });
                      patch({ voiceRate: rate });
                    }}
                    className="w-full accent-[#cfa253]"
                  />
                </div>
              </div>

              <div>
                <label className="block font-bold uppercase tracking-wider text-[#cfa253] mb-2">
                  Narration Style Preset
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {(
                    [
                      {
                        id: 'cinematic_enhanced' as VoiceNarrationStyle,
                        label: 'Cinematic Enhanced (Default)',
                        detail: 'Expressive clause pauses (110ms/240ms/280ms) · Warm storytelling cadence',
                      },
                      {
                        id: 'fast_tactical' as VoiceNarrationStyle,
                        label: 'Fast Tactical',
                        detail: 'Tighter clause pauses (60ms/120ms/140ms) for rapid combat & zone alerts',
                      },
                    ] as const
                  ).map((preset) => {
                    const active = (settings.voiceNarrationStyle ?? 'cinematic_enhanced') === preset.id;
                    const confirmKey = `voice-style-${preset.id}`;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        data-testid={`voice-style-${preset.id}`}
                        aria-pressed={active}
                        {...doubleTapAction(confirmKey, () => {
                          bengaliVoice.configure({ narrationStyle: preset.id });
                          patch({ voiceNarrationStyle: preset.id });
                        })}
                        className={`text-left p-2.5 border cursor-pointer touch-pan-y ${
                          active
                            ? 'bg-[#cfa253] text-[#090d11] border-[#f0cf88]'
                            : 'bg-[#121a23] text-[#d5d0c4] border-[#2c3846]'
                        } ${confirmHighlightClass(confirmKey)}`}
                      >
                        <div className="flex items-center justify-between gap-1.5 flex-wrap">
                          <div className="font-bold uppercase tracking-wider text-xs">{preset.label}</div>
                          {renderInlineConfirmBadge(confirmKey)}
                        </div>
                        <div className={`text-[10px] mt-0.5 ${active ? 'text-[#1c160b]' : 'text-[#95a1ae]'}`}>
                          {preset.detail}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <label
                  {...doubleTapLabelAction('toggle-voice-autoduck', () => {
                    const autoDuck = !(settings.voiceAutoDuck ?? true);
                    bengaliVoice.configure({ autoDuck });
                    patch({ voiceAutoDuck: autoDuck });
                  })}
                  className={`flex items-center justify-between gap-2 p-3 bg-[#111821] border border-[#283340] cursor-pointer touch-pan-y ${confirmHighlightClass('toggle-voice-autoduck')}`}
                >
                  <div className="min-w-0">
                    <div className="font-bold uppercase tracking-wider text-[#f0e6d2] flex items-center flex-wrap gap-1.5">
                      <span>Auto-Duck Game Audio (-10dB)</span>
                      {renderInlineConfirmBadge('toggle-voice-autoduck')}
                    </div>
                    <div className="text-[10px] text-[#95a1ae] mt-0.5">
                      Lowers BGM/SFX by -10dB during speech &amp; restores smoothly over 300ms
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    data-testid="toggle-voice-autoduck"
                    checked={settings.voiceAutoDuck ?? true}
                    readOnly
                    className="w-4 h-4 accent-[#cfa253] shrink-0 pointer-events-none"
                  />
                </label>

                <label
                  {...doubleTapLabelAction('toggle-subtitles', () => {
                    const subtitlesEnabled = !settings.subtitlesEnabled;
                    bengaliVoice.configure({ subtitlesEnabled });
                    patch({ subtitlesEnabled });
                  })}
                  className={`flex items-center justify-between gap-2 p-3 bg-[#111821] border border-[#283340] cursor-pointer touch-pan-y ${confirmHighlightClass('toggle-subtitles')}`}
                >
                  <div className="min-w-0">
                    <div className="font-bold uppercase tracking-wider text-[#f0e6d2] flex items-center flex-wrap gap-1.5">
                      <span>Bengali Subtitle Box Sync (90% Opacity)</span>
                      {renderInlineConfirmBadge('toggle-subtitles')}
                    </div>
                    <div className="text-[10px] text-[#95a1ae] mt-0.5">
                      Shows clause-synced black comms subtitle box during narration
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    data-testid="toggle-subtitles"
                    checked={settings.subtitlesEnabled}
                    readOnly
                    className="w-4 h-4 accent-[#cfa253] shrink-0 pointer-events-none"
                  />
                </label>
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between gap-2 mb-2">
                <label className="font-bold uppercase tracking-wider text-[#cfa253]">
                  Subtitle Language (Black Comms Box)
                </label>
                <button
                  type="button"
                  data-testid="toggle-subtitle-voice-sync"
                  onClick={() =>
                    patch({
                      subtitleLanguageLocked: !settings.subtitleLanguageLocked,
                      ...(settings.subtitleLanguageLocked ? { subtitleLanguage: settings.voiceLanguage } : {}),
                    })
                  }
                  className={`px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider border cursor-pointer ${
                    !settings.subtitleLanguageLocked
                      ? 'bg-[#1a2c24] text-[#6be0a6] border-[#43a677]/60'
                      : 'bg-[#1a222d] text-[#d5d0c4] border-[#3d4d60]'
                  }`}
                >
                  {!settings.subtitleLanguageLocked ? 'SYNCED WITH VOICE' : 'SUBTITLES LOCKED'}
                </button>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                {([
                  { id: 'bn', label: 'Bengali' },
                  { id: 'en', label: 'English' },
                  { id: 'hi', label: 'Hindi' },
                  { id: 'es', label: 'Spanish' },
                  { id: 'fr', label: 'French' },
                ] as Array<{ id: SubtitleLanguage; label: string }>).map((sl) => {
                  const confirmKey = `sub-lang-${sl.id}`;
                  return (
                    <button
                      key={sl.id}
                      type="button"
                      data-testid={`sub-lang-${sl.id}`}
                      {...doubleTapAction(confirmKey, () =>
                        patch({
                          subtitleLanguage: sl.id,
                          subtitleLanguageLocked: sl.id !== settings.voiceLanguage,
                        }),
                      )}
                      className={`py-2 font-bold border cursor-pointer touch-pan-y flex items-center justify-center gap-1 ${
                        settings.subtitleLanguage === sl.id
                          ? 'bg-[#cfa253] text-[#090d11] border-[#f0cf88]'
                          : 'bg-[#121a23] text-[#d5d0c4] border-[#2c3846]'
                      } ${confirmHighlightClass(confirmKey)}`}
                    >
                      <span>{sl.label}</span>
                      {renderInlineConfirmBadge(confirmKey)}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <label className="block font-bold uppercase tracking-wider text-[#cfa253] mb-2">Subtitle Size</label>
              <div className="grid grid-cols-3 gap-2">
                {(['small', 'medium', 'large'] as SubtitleSize[]).map((sz) => {
                  const confirmKey = `sub-size-${sz}`;
                  return (
                    <button
                      key={sz}
                      type="button"
                      {...doubleTapAction(confirmKey, () => patch({ subtitleSize: sz }))}
                      className={`py-2 uppercase font-bold border cursor-pointer touch-pan-y flex items-center justify-center gap-1 ${
                        settings.subtitleSize === sz
                          ? 'bg-[#cfa253] text-[#090d11] border-[#f0cf88]'
                          : 'bg-[#121a23] text-[#d5d0c4] border-[#2c3846]'
                      } ${confirmHighlightClass(confirmKey)}`}
                    >
                      <span>{sz}</span>
                      {renderInlineConfirmBadge(confirmKey)}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <label className="block font-bold uppercase tracking-wider text-[#cfa253] mb-1">
                Subtitle Box Opacity: {Math.round((settings.subtitleBgOpacity ?? 0.9) * 100)}%
              </label>
              <input
                type="range"
                min="0.6"
                max="1.0"
                step="0.05"
                value={settings.subtitleBgOpacity ?? 0.9}
                onChange={(e) => patch({ subtitleBgOpacity: parseFloat(e.target.value) })}
                className="w-full accent-[#cfa253]"
              />
            </div>
          </div>
          );
        })()}

        {settingsTab === 'controls' && (
          <div className="space-y-3.5 text-xs">
            <label
              data-testid="row-toggle-mobile-controls"
              {...doubleTapLabelAction('toggle-mobile-controls', () =>
                patch({ mobileControlsEnabled: !settings.mobileControlsEnabled }),
              )}
              className={`flex items-center justify-between p-3 bg-[#111821] border border-[#283340] cursor-pointer touch-pan-y ${confirmHighlightClass('toggle-mobile-controls')}`}
            >
              <span className="flex items-center flex-wrap gap-1.5">
                <span>Show Mobile Virtual Joystick &amp; Touch Buttons</span>
                {renderInlineConfirmBadge('toggle-mobile-controls')}
              </span>
              <input
                type="checkbox"
                data-testid="toggle-mobile-controls"
                checked={settings.mobileControlsEnabled}
                readOnly
                className="w-4 h-4 accent-[#cfa253] pointer-events-none"
              />
            </label>

            <label
              {...doubleTapLabelAction('toggle-left-handed', () =>
                patch({ leftHanded: !settings.leftHanded }),
              )}
              className={`flex items-center justify-between p-3 bg-[#111821] border border-[#283340] cursor-pointer touch-pan-y ${confirmHighlightClass('toggle-left-handed')}`}
            >
              <span className="flex items-center flex-wrap gap-1.5">
                <span>Left-Handed Mobile Layout Mirror</span>
                {renderInlineConfirmBadge('toggle-left-handed')}
              </span>
              <input
                type="checkbox"
                data-testid="toggle-left-handed"
                checked={settings.leftHanded}
                readOnly
                className="w-4 h-4 accent-[#cfa253] pointer-events-none"
              />
            </label>

            <label
              {...doubleTapLabelAction('toggle-gyro', () =>
                patch({ gyroEnabled: !settings.gyroEnabled }),
              )}
              className={`flex items-center justify-between p-3 bg-[#111821] border border-[#283340] cursor-pointer touch-pan-y ${confirmHighlightClass('toggle-gyro')}`}
            >
              <span className="flex items-center flex-wrap gap-1.5">
                <span>Mobile Gyroscope Aiming (Supported Devices)</span>
                {renderInlineConfirmBadge('toggle-gyro')}
              </span>
              <input
                type="checkbox"
                data-testid="toggle-gyro"
                checked={settings.gyroEnabled}
                readOnly
                className="w-4 h-4 accent-[#cfa253] pointer-events-none"
              />
            </label>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-bold uppercase tracking-wider text-[#cfa253] mb-1">
                  First-Person (FPS) Sensitivity: {(settings.fpsSensitivity ?? 1.0).toFixed(2)}x
                </label>
                <input
                  type="range"
                  min="0.4"
                  max="2.2"
                  step="0.1"
                  value={settings.fpsSensitivity ?? 1.0}
                  onChange={(e) => patch({ fpsSensitivity: parseFloat(e.target.value) })}
                  className="w-full accent-[#cfa253]"
                />
              </div>
              <div>
                <label className="block font-bold uppercase tracking-wider text-[#cfa253] mb-1">
                  Third-Person (TPS) Sensitivity: {(settings.tpsSensitivity ?? 1.0).toFixed(2)}x
                </label>
                <input
                  type="range"
                  min="0.4"
                  max="2.2"
                  step="0.1"
                  value={settings.tpsSensitivity ?? 1.0}
                  onChange={(e) => patch({ tpsSensitivity: parseFloat(e.target.value) })}
                  className="w-4 h-4 accent-[#cfa253] w-full"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-bold uppercase tracking-wider text-[#cfa253] mb-1">
                  Touch Button Scale: {Math.round(settings.mobileButtonScale * 100)}%
                </label>
                <input
                  type="range"
                  min="0.75"
                  max="1.35"
                  step="0.05"
                  value={settings.mobileButtonScale}
                  onChange={(e) => patch({ mobileButtonScale: parseFloat(e.target.value) })}
                  className="w-full accent-[#cfa253]"
                />
              </div>
              <div>
                <label className="block font-bold uppercase tracking-wider text-[#cfa253] mb-1">
                  Touch Control Opacity: {Math.round((settings.mobileButtonOpacity ?? 0.88) * 100)}%
                </label>
                <input
                  type="range"
                  min="0.35"
                  max="1.0"
                  step="0.05"
                  value={settings.mobileButtonOpacity ?? 0.88}
                  onChange={(e) => patch({ mobileButtonOpacity: parseFloat(e.target.value) })}
                  className="w-full accent-[#cfa253]"
                />
              </div>
            </div>

            <div className="p-3 bg-[#101822] border border-[#cfa253]/50 flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="font-bold uppercase tracking-wider text-[#e6be70] flex items-center gap-1.5">
                  <Move className="w-3.5 h-3.5" /> Custom Mobile HUD Layout Editor
                </div>
                <div className="text-[10px] text-[#98a4b0] mt-0.5">
                  Drag &amp; rescale your inward joystick, enlarged Fire button, and Rainbow icon cluster directly on screen.
                </div>
              </div>
              <button
                type="button"
                data-testid="btn-open-hud-customizer"
                {...instantAction(onOpenHudCustomizer)}
                className="px-3.5 py-2 bg-[#cfa253] hover:bg-[#e5b865] text-[#090d11] font-bold text-[10px] uppercase tracking-wider cursor-pointer touch-pan-y"
              >
                CUSTOMIZE HUD LAYOUT
              </button>
            </div>

            <div className="flex items-center justify-between gap-2">
              <div className="flex-1">
                <label className="block font-bold uppercase tracking-wider text-[#cfa253] mb-1.5">Control Preset</label>
                <div className="grid grid-cols-3 gap-2">
                  {(['default', 'tactical', 'claw'] as MobileControlPreset[]).map((pr) => {
                    const confirmKey = `ctrl-preset-${pr}`;
                    return (
                      <button
                        key={pr}
                        type="button"
                        {...doubleTapAction(confirmKey, () => patch({ mobileControlPreset: pr }))}
                        className={`py-1.5 uppercase font-bold border cursor-pointer touch-pan-y flex items-center justify-center gap-1 ${
                          settings.mobileControlPreset === pr
                            ? 'bg-[#cfa253] text-[#090d11] border-[#f0cf88]'
                            : 'bg-[#121a23] text-[#d5d0c4] border-[#2c3846]'
                        } ${confirmHighlightClass(confirmKey)}`}
                      >
                        <span>{pr}</span>
                        {renderInlineConfirmBadge(confirmKey)}
                      </button>
                    );
                  })}
                </div>
              </div>
              <button
                type="button"
                {...doubleTapAction('restore-ctrl-defaults', () =>
                  patch({
                    cameraSensitivity: DEFAULT_SETTINGS.cameraSensitivity,
                    fpsSensitivity: DEFAULT_SETTINGS.fpsSensitivity,
                    tpsSensitivity: DEFAULT_SETTINGS.tpsSensitivity,
                    mobileButtonScale: DEFAULT_SETTINGS.mobileButtonScale,
                    mobileButtonOpacity: DEFAULT_SETTINGS.mobileButtonOpacity,
                    mobileControlPreset: DEFAULT_SETTINGS.mobileControlPreset,
                    leftHanded: DEFAULT_SETTINGS.leftHanded,
                    gyroEnabled: DEFAULT_SETTINGS.gyroEnabled,
                    hudLayout: { ...DEFAULT_HUD_LAYOUT },
                  }),
                )}
                className={`self-end px-3 py-1.5 bg-[#1b2733] hover:bg-[#cfa253] hover:text-[#090d11] border border-[#cfa253]/60 text-[10px] font-bold uppercase cursor-pointer touch-pan-y flex items-center gap-1 ${confirmHighlightClass('restore-ctrl-defaults')}`}
              >
                <span>Restore Defaults</span>
                {renderInlineConfirmBadge('restore-ctrl-defaults')}
              </button>
            </div>
          </div>
        )}

        {settingsTab === 'audio' && (
          <div className="space-y-3.5 text-xs">
            {[
              { key: 'masterVolume' as const, label: 'Master Volume' },
              { key: 'musicVolume' as const, label: 'Dynamic Soundtrack Volume' },
              { key: 'voiceVolume' as const, label: 'Character Voice Acting Volume' },
              { key: 'sfxVolume' as const, label: 'Weapons & Combat SFX Volume' },
              { key: 'ambienceVolume' as const, label: 'Weather & Environmental Ambience Volume' },
            ].map((sl) => (
              <div key={sl.key}>
                <label className="block font-bold uppercase tracking-wider text-[#cfa253] mb-1">
                  {sl.label}: {Math.round((settings[sl.key] ?? 0.8) * 100)}%
                </label>
                <input
                  type="range"
                  min="0"
                  max="1"
                  step="0.05"
                  value={settings[sl.key] ?? 0.8}
                  onChange={(e) => patch({ [sl.key]: parseFloat(e.target.value) })}
                  className="w-full accent-[#cfa253]"
                />
              </div>
            ))}

            {/* FEATURE 7 — PERMANENT BENGALI VOICE ENGINE DIAGNOSTICS & ONE-TAP TEST */}
            <div className="mt-4 p-3.5 bg-[#0f1721] border border-[#2a394a] space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="font-bold uppercase tracking-wider text-[#f2ede2] text-xs">
                    Bengali Voice Engine (3-Tier Fallback)
                  </div>
                  <div className="text-[11px] text-[#96a6b5] font-body">
                    Native Android TTS → Browser Web Speech API → Always-On Bengali Subtitles + Radio Beep.
                  </div>
                </div>
                <span
                  data-testid="audio-tts-tier-badge"
                  className={`px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider border ${
                    voiceSnap.activeProvider === 'android_native_tts'
                      ? 'bg-[#122a20] border-[#34d399] text-[#6ee7b7]'
                      : voiceSnap.activeProvider === 'web_speech' ||
                          voiceSnap.activeProvider === 'cached_studio_audio' ||
                          voiceSnap.activeProvider === 'gemini_neural_tts'
                        ? 'bg-[#142233] border-[#60a5fa] text-[#93c5fd]'
                        : 'bg-[#2a2013] border-[#d4a44a] text-[#f5d087]'
                  }`}
                >
                  {formatActiveVoiceTierBadge(voiceSnap.activeProvider)}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  data-testid="btn-test-bengali-voice"
                  {...doubleTapAction('audio-test-bengali-voice', () => {
                    bengaliVoice.unlockAudioContext();
                    bengaliVoice.speak({
                      id: `audio_test_bn_${Date.now()}`,
                      priority: 'critical',
                      bnText: AUDIO_SETTINGS_TEST_LINE_BN,
                      speakerId: 'kavach',
                    });
                    const snap = bengaliVoice.getSnapshot();
                    const tierLabel = formatActiveVoiceTierBadge(snap.activeProvider);
                    setAudioVoiceTestStatus(
                      `Triggered via ${tierLabel} — "${AUDIO_SETTINGS_TEST_LINE_BN}"`,
                    );
                  })}
                  className={`relative px-3.5 py-1.5 bg-[#cfa253] hover:bg-[#e4b96a] text-[#080b0e] font-bold uppercase tracking-wider text-[11px] cursor-pointer touch-pan-y flex items-center gap-1.5 border ${
                    pendingSettingConfirmKey === 'audio-test-bengali-voice'
                      ? 'border-[#f59e0b] ring-1 ring-[#f59e0b]/70'
                      : 'border-transparent'
                  }`}
                >
                  <Volume2 className="w-3.5 h-3.5" />
                  <span>TEST BENGALI VOICE</span>
                  {renderInlineConfirmBadge('audio-test-bengali-voice')}
                </button>
                <span className="text-[10px] text-[#93a4b5] font-body">
                  Voice detected: <strong className="text-[#dce4ec]">{voiceSnap.selectedVoice?.name ?? 'Subtitle Fallback Ready'}</strong>
                </span>
              </div>

              {audioVoiceTestStatus && (
                <div
                  data-testid="audio-tts-test-feedback"
                  className="px-2.5 py-1.5 bg-[#09121b] border border-[#2c445c] text-[11px] text-[#cde3f8] font-body"
                >
                  {audioVoiceTestStatus}
                </div>
              )}

              {!voiceSnap.bengaliVoiceAvailable && (
                <div className="text-[10px] text-[#e8c37a] font-body">
                  Offline Bengali TTS voice not detected on this device. Install Bengali (India/Bangladesh) voice in Android Settings → Text-to-Speech — Bengali subtitles remain active.
                </div>
              )}
            </div>
          </div>
        )}

        {settingsTab === 'cloud' && renderOnlineCloudSyncSection()}

        {settingsTab === 'hd_assets' && (
          <div data-testid="hd-assets-panel" className="space-y-4 text-xs">
            <div className="p-3.5 bg-[#101822] border border-[#2c3b4c] space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="font-bold uppercase tracking-wider text-[#f2ede2] text-sm">
                    AAA Hybrid HD Resource Pack Manager
                  </div>
                  <div className="text-[11px] text-[#98a6b4] font-body">
                    Supports bundled local packs up to 1 GB (GLB / Draco / KTX2 / HDR / EXR) or Cache API + IndexedDB offline caching from an optional HTTPS pack URL.
                  </div>
                </div>
                <span
                  data-testid="hd-pack-status-badge"
                  className={`px-2.5 py-1 font-bold uppercase tracking-wider text-[10px] border ${
                    hdSummary?.status === 'Error'
                      ? 'bg-[#2a1418] border-[#b8464e] text-[#ff9ea4]'
                      : hdSummary?.status === 'Incomplete' || hdSummary?.status === 'Unavailable'
                        ? 'bg-[#2a2114] border-[#c48d38] text-[#f5ca7a]'
                        : 'bg-[#142620] border-[#3c9a74] text-[#7be3b3]'
                  }`}
                >
                  {hdSummary?.status ?? 'Bundled'}
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1">
                <div className="p-2.5 bg-[#0b1118] border border-[#22303e]">
                  <div className="text-[9px] uppercase tracking-wider text-[#8796a6]">Cache Size</div>
                  <div data-testid="hd-cache-size" className="text-sm font-bold text-[#e6be70] tabular-nums mt-0.5">
                    {(hdSummary?.cachedMb ?? 0).toFixed(2)} MB
                  </div>
                </div>
                <div className="p-2.5 bg-[#0b1118] border border-[#22303e]">
                  <div className="text-[9px] uppercase tracking-wider text-[#8796a6]">Verified / Cached</div>
                  <div className="text-sm font-bold text-[#7be3b3] tabular-nums mt-0.5">
                    {hdSummary?.verifiedCount ?? 0} / {hdSummary?.cachedCount ?? 0}
                  </div>
                </div>
                <div className="p-2.5 bg-[#0b1118] border border-[#22303e]">
                  <div className="text-[9px] uppercase tracking-wider text-[#8796a6]">Failed / Optional</div>
                  <div className="text-sm font-bold text-[#f0ebe0] tabular-nums mt-0.5">
                    {hdSummary?.failedCount ?? 0} fail · {hdSummary?.missingOptionalCount ?? hdSummary?.totalOptionalSlots ?? 0} opt
                  </div>
                </div>
                <div className="p-2.5 bg-[#0b1118] border border-[#22303e]">
                  <div className="text-[9px] uppercase tracking-wider text-[#8796a6]">Storage Estimate</div>
                  <div className="text-sm font-bold text-[#64d8ff] tabular-nums mt-0.5">
                    {hdSummary?.quotaTotalMb != null
                      ? `${(hdSummary.quotaUsedMb ?? 0).toFixed(1)} / ${Math.round(hdSummary.quotaTotalMb)} MB`
                      : '1,024 MB Max'}
                  </div>
                </div>
              </div>
              {hdSummary?.persistedStorage !== null && hdSummary?.persistedStorage !== undefined && (
                <div className="text-[10px] text-[#8d9dab] font-body">
                  Browser persistent storage: <span className="text-[#dce5ee] font-semibold">{hdSummary.persistedStorage ? 'Granted (subject to OS storage policies)' : 'Best-effort (OS may evict under storage pressure)'}</span>
                </div>
              )}
            </div>

            {(() => {
              const glbDiag = getRealGlbDiagnostics();
              const rows: Array<{ key: 'hero' | 'koda' | 'squad' | 'enemies'; label: string }> = [
                { key: 'hero', label: 'Hero (Kaelen)' },
                { key: 'koda', label: 'Koda (K9)' },
                { key: 'squad', label: 'Squad' },
                { key: 'enemies', label: 'Enemies / Boss' },
              ];
              return (
                <div
                  data-testid="real-glb-pipeline-status"
                  className="p-3.5 bg-[#101822] border border-[#2c3b4c] space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold uppercase tracking-wider text-[#cfa253] text-xs">
                      3D Model Pipeline Status
                    </span>
                    <span className="text-[9px] uppercase tracking-wider text-[#8796a6]">
                      Live Runtime Readout
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {rows.map(({ key, label }) => {
                      const entry = glbDiag[key];
                      return (
                        <div
                          key={key}
                          data-testid={`glb-status-${key}`}
                          className="p-2 bg-[#0b1118] border border-[#22303e] flex items-center justify-between gap-2"
                        >
                          <span className="text-[10px] font-semibold text-[#dce5ee] uppercase tracking-wide shrink-0">
                            {label}
                          </span>
                          {entry.isRealGlb ? (
                            <span
                              className="px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-[#072617] bg-[#34d399] border border-[#10b981] truncate"
                              title={entry.sourcePath ?? 'SkinnedMesh GLB'}
                            >
                              {`REAL RIGGED GLB (SkinnedMesh • ${entry.boneCount} bones • ${entry.clipCount} clips)`}
                            </span>
                          ) : (
                            <span className="px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-[#3b2502] bg-[#fbbf24] border border-[#f59e0b] truncate">
                              PROCEDURAL FALLBACK (No .glb bundled)
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })()}

            <div className="p-3.5 bg-[#101822] border border-[#2c3b4c] space-y-2.5">
              <label
                htmlFor="hd-pack-remote-url"
                className="block font-bold uppercase tracking-wider text-[#cfa253]"
              >
                Optional Remote HTTPS HD Pack Base URL (Stored in localStorage)
              </label>
              <input
                id="hd-pack-remote-url"
                data-testid="input-hd-pack-url"
                type="url"
                value={hdUrlDraft}
                placeholder="Leave empty for bundled public/assets/hd/ or enter https://cdn.example.com/toi-hd/"
                onChange={(e) => setHdUrlDraft(e.target.value)}
                className="w-full px-3 py-2 bg-[#090e14] border border-[#32404f] text-xs text-[#f0eae0] focus:outline-none focus:border-[#cfa253]"
              />

              {hdProgress && (
                <div data-testid="hd-download-progress" className="space-y-1 pt-1">
                  <div className="flex items-center justify-between text-[10px] uppercase tracking-wider text-[#b7c4d0] gap-2">
                    <span className="truncate">
                      {hdProgress.state}: {hdProgress.currentLabel} ({hdProgress.completedEntries}/{hdProgress.totalEntries})
                    </span>
                    <span className="tabular-nums font-bold text-[#e6be70] shrink-0">
                      {hdProgress.percent !== null
                        ? `${hdProgress.percent}% · ${(hdProgress.downloadedBytes / (1024 * 1024)).toFixed(2)} MB`
                        : `${(hdProgress.downloadedBytes / (1024 * 1024)).toFixed(2)} MB`}
                    </span>
                  </div>
                  <div className="w-full h-2 bg-[#0a1017] border border-[#273647] overflow-hidden">
                    <div
                      className="h-full bg-[#cfa253] transition-[width] duration-150"
                      style={{ width: `${hdProgress.percent ?? 100}%` }}
                    />
                  </div>
                </div>
              )}

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  data-testid="btn-download-verify-hd-pack"
                  disabled={hdBusy}
                  {...instantAction(() => {
                    const trimmed = hdUrlDraft.trim();
                    if (!isValidHdPackBaseUrl(trimmed)) {
                      setHdFeedback('Invalid URL: Please enter a valid HTTPS base URL without credentials, or leave blank for bundled local assets.');
                      return;
                    }
                    saveHdPackConfig({ remoteBaseUrl: trimmed, preferRemoteHd: Boolean(trimmed) });
                    setHdBusy(true);
                    setHdFeedback(null);
                    void hdAssetPipeline
                      .downloadOrVerifyPack((prog) => setHdProgress(prog))
                      .then((summary) => {
                        setHdSummary(summary);
                        setHdFeedback(summary.lastMessage);
                      })
                      .finally(() => setHdBusy(false));
                  }, hdBusy)}
                  className="px-4 py-2 bg-[#cfa253] hover:bg-[#e5b865] disabled:opacity-50 text-[#090d11] font-bold text-[11px] uppercase tracking-wider border border-[#f0cf88] flex items-center gap-1.5 cursor-pointer touch-pan-y"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>{hdBusy ? 'DOWNLOADING / VERIFYING...' : 'DOWNLOAD / VERIFY HD PACK'}</span>
                </button>

                {hdBusy && (
                  <button
                    type="button"
                    data-testid="btn-cancel-hd-download"
                    {...instantAction(() => {
                      hdAssetPipeline.cancelDownload();
                    })}
                    className="px-3.5 py-2 bg-[#2b2014] hover:bg-[#3f2d1a] text-[#f5ca7a] font-bold text-[11px] uppercase tracking-wider border border-[#966a2e] cursor-pointer touch-pan-y"
                  >
                    CANCEL
                  </button>
                )}

                <button
                  type="button"
                  data-testid="btn-clear-hd-cache"
                  disabled={hdBusy}
                  {...instantAction(() => {
                    setHdBusy(true);
                    setHdProgress(null);
                    void hdAssetPipeline
                      .clearCache()
                      .then((summary) => {
                        setHdSummary(summary);
                        setHdFeedback(summary.lastMessage);
                      })
                      .finally(() => setHdBusy(false));
                  }, hdBusy)}
                  className="px-4 py-2 bg-[#1c1618] hover:bg-[#312024] disabled:opacity-50 text-[#f3b5b5] font-bold text-[11px] uppercase tracking-wider border border-[#6a353b] flex items-center gap-1.5 cursor-pointer touch-pan-y"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>CLEAR CACHE</span>
                </button>
              </div>

              {(hdFeedback || hdSummary?.lastMessage) && (
                <div
                  data-testid="hd-pack-feedback"
                  className="p-2.5 bg-[#0a1017] border border-[#24313f] text-[11px] text-[#c0cbd6] font-body"
                >
                  {hdFeedback ?? hdSummary?.lastMessage}
                </div>
              )}

              {hdSummary?.errorDetail && (
                <div
                  data-testid="hd-pack-error-detail"
                  className="p-2.5 bg-[#241216] border border-[#7c353d] text-[11px] text-[#f8b4ba] font-body"
                >
                  Error Details: {hdSummary.errorDetail}
                </div>
              )}
            </div>

            <div className="p-3.5 bg-[#0e151e] border border-[#273444] space-y-1.5">
              <div className="font-bold uppercase tracking-wider text-[#64d8ff] text-[11px]">
                Local Bundled Pack Drop-In Folders &amp; Local Decoders (200 MB – 1 GB Supported)
              </div>
              <p className="text-[11px] text-[#9aa8b6] font-body leading-relaxed">
                Drop optional high-poly rigged <code className="text-[#e6be70]">.glb</code>, compressed{' '}
                <code className="text-[#e6be70]">.ktx2</code> textures, or <code className="text-[#e6be70]">.hdr/.exr</code>{' '}
                skies into these folders and register them in{' '}
                <code className="text-[#e6be70]">public/assets/hd/manifest.json</code>:
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[10px] font-mono text-[#cfd8e2] pt-1">
                <div className="px-2 py-1 bg-[#090e14] border border-[#1f2c3a]">public/assets/hd/characters/friendly/</div>
                <div className="px-2 py-1 bg-[#090e14] border border-[#1f2c3a]">public/assets/hd/characters/enemies/</div>
                <div className="px-2 py-1 bg-[#090e14] border border-[#1f2c3a]">public/assets/hd/characters/boss/</div>
                <div className="px-2 py-1 bg-[#090e14] border border-[#1f2c3a]">public/assets/hd/vehicles/helicopter/</div>
                <div className="px-2 py-1 bg-[#090e14] border border-[#1f2c3a]">public/assets/hd/environments/</div>
                <div className="px-2 py-1 bg-[#090e14] border border-[#1f2c3a]">public/assets/hd/textures/</div>
                <div className="px-2 py-1 bg-[#090e14] border border-[#1f2c3a]">public/three/draco/ &amp; public/three/basis/</div>
                <div className="px-2 py-1 bg-[#090e14] border border-[#1f2c3a]">public/assets/portraits/manifest.json</div>
              </div>
            </div>
          </div>
        )}

        {settingsTab === 'updates' && (() => {
          const persisted = loadPersistedOtaState();
          const installedVersion = otaResult?.installedVersion || persisted.installedWebVersion || CURRENT_WEB_VERSION;
          const installedSha = otaResult?.installedSha || APP_GIT_SHA;
          const installedMode = otaResult?.installedMode || persisted.activeMode || 'BUILT-IN';
          const installedNative = otaResult?.installedNativeCode ?? NATIVE_VERSION_CODE;
          const latestVersion = otaResult?.latestVersion || persisted.latestKnownVersion || installedVersion;
          const historyEntries =
            otaResult && otaResult.history.length > 0 ? otaResult.history : persisted.history;
          const hasUpdate = otaResult?.status === 'update-available';
          const isNativeApk = hasUpdate && otaResult?.updateType === 'native-apk';
          const isStaged = !otaDownloading && otaProgress?.phase === 'staged';
          const statusText = otaDownloading && otaProgress
            ? otaProgress.phase === 'restarting'
              ? 'RESTARTING GAME...'
              : otaProgress.phase === 'applying'
                ? 'APPLYING UPDATE...'
                : otaProgress.phase === 'preparing' && otaProgress.statusLabel.toLowerCase().includes('check')
                  ? 'CHECKING...'
                  : `DOWNLOADING (${Math.round(otaProgress.percent)}%)`
            : isStaged
              ? 'STAGED — APPLIES ON NEXT RESTART'
              : otaChecking
                ? 'CHECKING...'
                : !otaResult
                  ? 'READY TO CHECK'
                  : otaResult.status === 'up-to-date'
                    ? 'UP TO DATE'
                    : otaResult.status === 'update-available'
                      ? isNativeApk
                        ? 'NEW APK REQUIRED'
                        : `UPDATE READY — TAP TO APPLY (${otaResult.sizeMB} MB)`
                      : otaResult.message?.includes('HTTP 404')
                        ? 'NO RELEASE PUBLISHED YET'
                        : 'OFFLINE';

          return (
            <div data-testid="settings-updates-panel" className="space-y-4 text-xs">
              <div className="p-4 bg-[#101822] border border-[#2c3b4c] space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="font-bold uppercase tracking-wider text-[#f2ede2] text-sm">
                      Live In-App Game Updates (Self-Hosted OTA)
                    </div>
                    <div className="text-[11px] text-[#98a6b4] font-body leading-relaxed">
                      In-game updates (code, 3D graphics, shaders, characters, maps, UI, audio) install directly inside the app with zero APK reinstall and 100% save-data preservation.
                    </div>
                  </div>
                  <div
                    data-testid="ota-settings-status"
                    className={`text-xs font-bold uppercase tracking-wider font-mono shrink-0 ${
                      otaDownloading
                        ? 'text-[#64d8ff]'
                        : hasUpdate
                          ? 'text-[#FACC15]'
                          : otaResult?.status === 'offline'
                            ? 'text-[#f59e0b]'
                            : 'text-[#4ade80]'
                    }`}
                  >
                    {statusText}
                  </div>
                </div>

                {hasUpdate && !isNativeApk && otaResult?.rollup?.isCumulative && (
                  <div
                    data-testid="settings-ota-rollup-badge"
                    className="p-2.5 bg-[#102231] border border-[#38bdf8]/65 text-[11px] text-[#cbeeff] leading-relaxed"
                  >
                    <span className="font-extrabold uppercase tracking-wider text-[#64d8ff]">
                      {otaResult.rollup.bundledUpdateCount} UPDATES BUNDLED INTO 1 SINGLE DOWNLOAD:
                    </span>{' '}
                    All missed updates from v{installedVersion} → v{latestVersion} install in one pass and restart once.
                  </div>
                )}

                {(otaDownloading || isStaged) && otaProgress && (
                  <div className="p-3 bg-[#090f16] border border-[#2c3b4c] space-y-2">
                    <OtaRainbowProgressBar progress={otaProgress} />
                    {otaDownloading && (
                      <div className="text-[10px] text-[#9eb0c2] text-center">
                        Keep game open until download finishes.
                      </div>
                    )}
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-1">
                  <div className="p-2.5 bg-[#0b1118] border border-[#22303e]">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10px] uppercase tracking-wider text-[#8796a6]">Installed Version</span>
                      <span
                        data-testid="ota-mode-badge"
                        className="px-1.5 py-0.5 text-[9px] font-mono font-extrabold uppercase tracking-wider border"
                        style={
                          installedMode === 'OTA LIVE'
                            ? {
                                backgroundColor: 'rgba(20, 62, 36, 0.85)',
                                borderColor: '#34c759',
                                color: '#6be0a6',
                              }
                            : {
                                backgroundColor: 'rgba(16, 40, 58, 0.85)',
                                borderColor: '#64d8ff',
                                color: '#9ee6ff',
                              }
                        }
                      >
                        {installedMode}
                      </span>
                    </div>
                    <div data-testid="ota-installed-version" className="text-sm font-bold font-mono text-[#f2ede2] tabular-nums mt-0.5">
                      v{installedVersion}
                    </div>
                    <div data-testid="ota-installed-sha" className="text-[10px] font-mono text-[#7c90a6] mt-0.5">
                      SHA: {installedSha}
                    </div>
                  </div>
                  <div className="p-2.5 bg-[#0b1118] border border-[#22303e]">
                    <div className="text-[10px] uppercase tracking-wider text-[#8796a6]">Native Build Code</div>
                    <div data-testid="ota-native-code" className="text-sm font-bold font-mono text-[#64d8ff] tabular-nums mt-0.5">
                      Build {installedNative}
                    </div>
                  </div>
                  <div className="p-2.5 bg-[#0b1118] border border-[#22303e]">
                    <div className="text-[10px] uppercase tracking-wider text-[#8796a6]">Latest Available</div>
                    <div data-testid="ota-latest-version" className="text-sm font-bold font-mono text-[#FACC15] tabular-nums mt-0.5">
                      v{latestVersion}
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2.5 pt-1">
                  <button
                    type="button"
                    data-testid="btn-check-updates"
                    disabled={otaChecking || otaDownloading}
                    {...instantAction(() => onCheckForUpdates?.(), otaChecking || otaDownloading)}
                    className="px-4 py-2 bg-[#172230] hover:bg-[#223246] disabled:opacity-50 border border-[#3a4e64] text-[#e6edf5] font-bold text-[11px] uppercase tracking-wider flex items-center gap-2 cursor-pointer touch-pan-y whitespace-nowrap"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${otaChecking ? 'animate-spin' : ''}`} aria-hidden="true" />
                    <span>{otaChecking ? 'CHECKING...' : 'CHECK FOR UPDATE'}</span>
                  </button>

                  {hasUpdate && !otaDownloading && (
                    isNativeApk ? (
                      <a
                        data-testid="btn-settings-download-apk"
                        href={otaResult?.apkUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="px-5 py-2 bg-[#FACC15] hover:bg-[#fde047] text-[#111827] font-extrabold text-[11px] uppercase tracking-wider shadow-[0_0_18px_rgba(250,204,21,0.35)] flex items-center gap-2 cursor-pointer whitespace-nowrap"
                      >
                        <ExternalLink className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        <span>DOWNLOAD NEW APK ({otaResult?.sizeMB} MB)</span>
                      </a>
                    ) : (
                      <>
                        <button
                          type="button"
                          data-testid="btn-settings-ota-update"
                          {...instantAction(() => (otaError && onRetryOtaUpdate ? onRetryOtaUpdate() : onStartOtaUpdate?.(false)))}
                          className="ti-rgb-action-btn px-5 py-2 font-extrabold text-[11px] uppercase tracking-wider transition-transform duration-75 active:scale-[0.97] flex items-center gap-2 cursor-pointer touch-pan-y whitespace-nowrap"
                        >
                          {otaError ? (
                            <RefreshCw className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                          ) : (
                            <Download className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                          )}
                          <span>{otaError ? 'RETRY UPDATE' : `APPLY NOW (${otaResult?.sizeMB} MB)`}</span>
                        </button>
                        <button
                          type="button"
                          data-testid="btn-settings-ota-next-restart"
                          {...instantAction(() => onStartOtaUpdate?.(true))}
                          className="px-3.5 py-2 bg-[#0f2233] hover:bg-[#17334c] border border-[#386585] text-[#9adfff] font-bold text-[11px] uppercase tracking-wider cursor-pointer touch-pan-y whitespace-nowrap"
                        >
                          APPLY ON NEXT RESTART
                        </button>
                      </>
                    )
                  )}
                </div>

                {otaResult?.status === 'offline' && otaResult.message && (
                  <div className="p-2.5 bg-[#1e1a12] border border-[#6e5628] text-[11px] text-[#f3cf85]">
                    {otaResult.message} {otaResult.message.includes('HTTP 404') ? 'Once a release is published on GitHub, updates will appear here automatically.' : 'Showing saved local update history below.'}
                  </div>
                )}

                {otaResult?.skippedBrokenVersion && otaResult.message && (
                  <div className="p-2.5 bg-[#1e1a12] border border-[#6e5628] text-[11px] text-[#f3cf85]">
                    {otaResult.message}
                  </div>
                )}

                {isNativeApk && (
                  <div className="p-2.5 bg-[#241618] border border-[#96424a] text-[11px] text-[#f6c4c8]">
                    {otaResult?.message || `New APK update required from GitHub Releases (Build ${installedNative} → Build ${otaResult?.latestNativeCode}).`}
                  </div>
                )}

                {otaError && (
                  <div
                    data-testid="ota-settings-error"
                    role="alert"
                    className="p-2.5 bg-[#261418] border border-[#b8464e] text-[11px] text-[#ffb4bc] flex flex-wrap items-center justify-between gap-2"
                  >
                    <span className="break-all">{otaError}</span>
                    {!otaDownloading && (
                      <button
                        type="button"
                        data-testid="btn-settings-ota-retry"
                        {...instantAction(() => (onRetryOtaUpdate ? onRetryOtaUpdate() : onStartOtaUpdate?.(false)))}
                        className="ti-rgb-action-btn px-3 py-1 font-extrabold text-[10px] uppercase tracking-wider transition-transform duration-75 active:scale-[0.97] flex items-center gap-1.5 cursor-pointer shrink-0"
                      >
                        <RefreshCw className="w-3 h-3 shrink-0" aria-hidden="true" />
                        <span>RETRY UPDATE</span>
                      </button>
                    )}
                  </div>
                )}
              </div>

              {/* Scrollable Update History & Changelog */}
              <div className="p-4 bg-[#0e151e] border border-[#273444] space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="font-bold uppercase tracking-wider text-[#cfa253] text-xs">
                    Update History &amp; Changelog
                  </div>
                  <span className="text-[11px] text-[#8d9dab] font-mono tabular-nums">
                    {historyEntries.length} release{historyEntries.length === 1 ? '' : 's'}
                  </span>
                </div>

                <div
                  data-testid="ota-history-list"
                  className="max-h-64 overflow-y-auto space-y-2.5 pr-1"
                >
                  {historyEntries.map((entry, idx) => (
                    <div
                      key={`${entry.version}-${idx}`}
                      className="p-3 bg-[#090f16] border border-[#1f2c3a] space-y-1.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[11px]">
                        <span className="font-bold text-[#f2ede2]">
                          v{entry.version}
                          {entry.version === installedVersion ? ' · Installed' : ''}
                        </span>
                        <span className="text-[#8ea0b2] tabular-nums">
                          {[
                            entry.sizeMB ? `${entry.sizeMB} MB` : null,
                            entry.releasedAt ? entry.releasedAt.slice(0, 10) : null,
                          ]
                            .filter(Boolean)
                            .join(' · ') || 'Local Build'}
                        </span>
                      </div>
                      <ul className="space-y-1 text-[11px] text-[#c7d3df] leading-relaxed">
                        {(() => {
                          const cleaned = entry.changelog
                            .map((raw) => sanitizeReleaseNoteLine(raw))
                            .filter((line) => line.length > 0);
                          return (cleaned.length > 0
                            ? cleaned
                            : ['Performance, visuals, and stability update.']
                          ).map((line, lIdx) => (
                            <li key={lIdx} className="flex items-start gap-2">
                              <span className="text-[#FACC15] shrink-0">•</span>
                              <span>{line}</span>
                            </li>
                          ));
                        })()}
                      </ul>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          );
        })()}
      </ModalFrame>
    );
  }

  // SAFE CAMP INTERACTIVE HUB (Sleep, Koda Care, Camp Music Player, Squad Briefings, Resupply)
  if (activeModal === 'camp') {
    return (
      <ModalFrame title="ASHEN CLEARING SAFE CAMP" subtitle="REST · SQUAD BONDS · KODA CARE · CAMP RADIO" onClose={onClose}>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-4">
          <div className="p-4 bg-[#111821] border border-[#2b3745] space-y-2.5">
            <div className="text-xs font-bold uppercase tracking-wider text-[#cfa253] flex items-center gap-2">
              <Tent className="w-4 h-4" /> Camp Survival Actions
            </div>
            <button
              type="button"
              {...instantAction(onCampSleep)}
              className="w-full py-2 bg-[#1c2834] hover:bg-[#cfa253] hover:text-[#090d11] border border-[#cfa253]/60 text-xs font-bold uppercase flex items-center justify-center gap-2 cursor-pointer touch-pan-y"
            >
              <Moon className="w-3.5 h-3.5" /> Sleep 6 Hours & Full Heal
            </button>
            <button
              type="button"
              {...instantAction(onRefillAmmo)}
              className="w-full py-2 bg-[#18222d] hover:bg-[#62d69f] hover:text-[#090d11] border border-[#3a4a5a] text-xs font-bold uppercase cursor-pointer touch-pan-y"
            >
              Resupply All Ammunition & Grenades
            </button>
            <div className="flex gap-2">
              <button
                type="button"
                {...instantAction(onPetKoda)}
                className="flex-1 py-2 bg-[#18222d] hover:bg-[#cfa253] hover:text-[#090d11] border border-[#3a4a5a] text-xs font-bold uppercase cursor-pointer touch-pan-y"
              >
                Pet Koda
              </button>
              <button
                type="button"
                {...instantAction(onFeedKoda)}
                className="flex-1 py-2 bg-[#18222d] hover:bg-[#62d69f] hover:text-[#090d11] border border-[#3a4a5a] text-xs font-bold uppercase cursor-pointer touch-pan-y"
              >
                Feed Koda ({hud.koda.hunger}%)
              </button>
            </div>
          </div>

          {/* Safe Camp Customizable Music Player (Play, Pause, Prev, Next, Volume, Tracklist) */}
          <div className="p-4 bg-[#111821] border border-[#2b3745] space-y-2.5">
            <div className="flex items-center justify-between">
              <div className="text-xs font-bold uppercase tracking-wider text-[#cfa253] flex items-center gap-2">
                <Music className="w-4 h-4" /> Camp Radio Music Player
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  aria-label="Previous Camp Track"
                  {...instantAction(() =>
                    onCampMusic((settings.campTrackIndex - 1 + CAMP_MUSIC_TRACKS.length) % CAMP_MUSIC_TRACKS.length),
                  )}
                  className="p-1.5 bg-[#18222d] hover:bg-[#cfa253] hover:text-[#090d11] border border-[#32404e] text-[#e6e0d2] cursor-pointer touch-pan-y"
                >
                  <SkipBack className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  aria-label={settings.musicPaused ? 'Play Camp Music' : 'Pause Camp Music'}
                  {...instantAction(() => onUpdateSettings({ ...settings, musicPaused: !settings.musicPaused }))}
                  className="px-2.5 py-1.5 bg-[#cfa253] hover:bg-[#e5b865] text-[#090d11] font-bold text-[10px] uppercase flex items-center gap-1 cursor-pointer touch-pan-y"
                >
                  {settings.musicPaused ? <Play className="w-3 h-3" /> : <Pause className="w-3 h-3" />}
                  <span>{settings.musicPaused ? 'PLAY' : 'PAUSE'}</span>
                </button>
                <button
                  type="button"
                  aria-label="Next Camp Track"
                  {...instantAction(() => onCampMusic((settings.campTrackIndex + 1) % CAMP_MUSIC_TRACKS.length))}
                  className="p-1.5 bg-[#18222d] hover:bg-[#cfa253] hover:text-[#090d11] border border-[#32404e] text-[#e6e0d2] cursor-pointer touch-pan-y"
                >
                  <SkipForward className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
            <div className="space-y-1.5">
              {CAMP_MUSIC_TRACKS.map((tr, i) => (
                <button
                  key={tr.name}
                  type="button"
                  {...instantAction(() => onCampMusic(i))}
                  className={`w-full text-left px-3 py-1.5 text-xs border cursor-pointer flex justify-between touch-pan-y ${
                    settings.campTrackIndex === i
                      ? 'bg-[#cfa253] text-[#090d11] font-bold border-[#f0cf88]'
                      : 'bg-[#16202a] text-[#d4cfc3] border-[#2a3644] hover:border-[#cfa253]/50'
                  }`}
                >
                  <span>{tr.name}</span>
                  <span className="uppercase text-[10px] opacity-80">{tr.mood}</span>
                </button>
              ))}
            </div>
            <div className="pt-1">
              <div className="flex justify-between text-[10px] uppercase tracking-wider text-[#9ba6b2] mb-1">
                <span>Radio Volume</span>
                <span className="font-bold text-[#cfa253] tabular-nums">{Math.round(settings.musicVolume * 100)}%</span>
              </div>
              <input
                type="range"
                min="0"
                max="1"
                step="0.05"
                value={settings.musicVolume}
                onChange={(e) => onUpdateSettings({ ...settings, musicVolume: parseFloat(e.target.value) })}
                className="w-full accent-[#cfa253]"
              />
            </div>
          </div>
        </div>

        {/* Squad Roster & Interactive Personal Dialogues (Attached Images 5–7) */}
        <div className="text-xs font-bold uppercase tracking-wider text-[#cfa253] mb-2 flex items-center gap-2">
          <Users className="w-4 h-4" /> Squad Trust &amp; Conversations
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          {hud.squad.map((sm) => {
            const portraitUrl = getCharacterPortrait(sm.id);
            return (
              <div key={sm.id} className="p-3 bg-[#111821] border border-[#2a3644] flex flex-col justify-between gap-2">
                <div>
                  <div className="flex items-start gap-2.5">
                    {portraitUrl && (
                      <div className="relative w-12 h-14 border border-[#cfa253]/65 bg-gradient-to-b from-[#17212c] to-[#090e14] shrink-0 overflow-hidden flex items-center justify-center">
                        <span
                          className="font-cinzel text-xs font-bold tracking-wider"
                          style={{ color: getOperatorCallsignMonogram(sm.id).accent }}
                        >
                          {getOperatorCallsignMonogram(sm.id).code}
                        </span>
                        {isBundledLocalAssetPresent(portraitUrl) && (
                          <img
                            src={portraitUrl}
                            alt={sm.name}
                            onError={(e) => {
                              e.currentTarget.style.display = 'none';
                            }}
                            className="absolute inset-0 w-full h-full object-cover object-top"
                          />
                        )}
                      </div>
                    )}
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-[#f2ede2]">{sm.name}</div>
                      <div className="text-[10px] text-[#cfa253] uppercase tracking-wider">{sm.role}</div>
                    </div>
                  </div>
                  <p className="text-[11px] font-body text-[#9ca7b3] mt-1.5 leading-snug">{sm.bio}</p>
                  <div className="mt-2 flex items-center justify-between text-[10px] uppercase">
                    <span className="text-[#8e99a5]">Trust</span>
                    <span className="font-bold text-[#62d69f] tabular-nums">{sm.trust}%</span>
                  </div>
                  <div className="h-1.5 bg-[#1b242e] mt-0.5">
                    <div className="h-full bg-[#62d69f]" style={{ width: `${sm.trust}%` }} />
                  </div>
                </div>
                <button
                  type="button"
                  {...instantAction(() =>
                    onTalkSquad(
                      sm.id === 'mira' ? 'intro_mira_1' : sm.id === 'viper' ? 'm2_viper_brief' : 'm3_viktor_betrayal',
                    ),
                  )}
                  className="w-full py-1.5 bg-[#1a2530] hover:bg-[#cfa253] hover:text-[#090d11] border border-[#cfa253]/50 text-[11px] font-bold uppercase cursor-pointer touch-pan-y"
                >
                  TALK / BRIEFING
                </button>
              </div>
            );
          })}
        </div>

        {/* 6-Layer NPC Memory, Emotional Behaviour & Dynamic AI Field Comms (Part 5 & 25) */}
        {(() => {
          const npcState = buildNpcMultiLayerState(aiSelectedNpc, hud, aiShortTermLog[aiSelectedNpc] ?? []);
          const askNpc = async (promptText: string) => {
            if (aiLoading) return;
            setAiLoading(true);
            const res = await requestNpcDynamicDialogue(aiSelectedNpc, promptText, hud);
            setAiReply(res);
            setAiShortTermLog((prev) => ({
              ...prev,
              [aiSelectedNpc]: [...(prev[aiSelectedNpc] ?? []).slice(-3), res.memoryRecorded],
            }));
            setAiLoading(false);
            onSpeakCustomLine?.(aiSelectedNpc, res.speakerName, res.reply);
          };

          return (
            <div className="mt-4 p-4 bg-[#0f161e] border border-[#2c3a48] space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-bold uppercase tracking-wider text-[#cfa253] flex items-center gap-2">
                  <Sparkles className="w-4 h-4" /> 6-Layer Squad AI Memory &amp; Field Comms
                </div>
                <span className="text-[10px] uppercase tracking-wider px-2 py-0.5 bg-[#16212c] border border-[#cfa253]/50 text-[#e6be70]">
                  Emotion: {npcState.emotion.toUpperCase()}
                </span>
              </div>

              <div className="grid grid-cols-4 gap-1.5">
                {(['mira', 'viper', 'viktor', 'koda'] as const).map((id) => (
                  <button
                    key={id}
                    type="button"
                    {...instantAction(() => {
                      setAiSelectedNpc(id);
                      setAiReply(null);
                    })}
                    className={`py-1.5 text-[10px] font-bold uppercase border cursor-pointer touch-pan-y ${
                      aiSelectedNpc === id
                        ? 'bg-[#cfa253] text-[#090d11] border-[#f0cf88]'
                        : 'bg-[#141d26] text-[#cbd3dc] border-[#293542]'
                    }`}
                  >
                    {id === 'mira' ? 'Capt. Mira' : id === 'viper' ? 'Sgt. Viper' : id === 'viktor' ? 'Lt. Viktor' : 'Koda (K9)'}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
                <div className="p-2.5 bg-[#131c26] border border-[#25313e]">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-[#cfa253]">
                    Short-Term &amp; Context Memory (Layer 2 &amp; 3)
                  </div>
                  <ul className="mt-1 space-y-1 text-[#b5bfc9] font-body leading-snug">
                    {npcState.shortTermMemory.map((m, idx) => (
                      <li key={idx}>• {m}</li>
                    ))}
                  </ul>
                </div>
                <div className="p-2.5 bg-[#131c26] border border-[#25313e]">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-[#62d69f]">
                    Long-Term &amp; Character Memory (Layer 1 &amp; 3)
                  </div>
                  <ul className="mt-1 space-y-1 text-[#b5bfc9] font-body leading-snug">
                    {npcState.longTermMemory.map((m, idx) => (
                      <li key={idx}>• {m}</li>
                    ))}
                  </ul>
                </div>
              </div>

              {/* Suggested Tactical Prompts */}
              <div className="flex flex-wrap gap-1.5">
                {npcState.suggestedPrompts.map((pr) => (
                  <button
                    key={pr}
                    type="button"
                    disabled={aiLoading}
                    {...instantAction(() => void askNpc(pr), aiLoading)}
                    className="px-2.5 py-1 bg-[#17222e] hover:bg-[#cfa253] hover:text-[#090d11] border border-[#324150] text-[10px] text-[#ded9ce] cursor-pointer text-left touch-pan-y"
                  >
                    &ldquo;{pr}&rdquo;
                  </button>
                ))}
              </div>

              {/* Custom Tactical Comms Input */}
              <div className="flex gap-2">
                <input
                  type="text"
                  aria-label="Ask squadmate tactical question"
                  placeholder={`Ask ${npcState.profile.name} about mission, betrayal, or Kravna Basin...`}
                  value={aiPromptInput}
                  onChange={(e) => setAiPromptInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && aiPromptInput.trim()) {
                      askNpc(aiPromptInput);
                      setAiPromptInput('');
                    }
                  }}
                  className="flex-1 px-3 py-1.5 bg-[#0b1016] border border-[#2f3d4c] text-xs text-[#f0ebe0] focus:outline-none focus:border-[#cfa253]"
                />
                <button
                  type="button"
                  disabled={aiLoading}
                  {...instantAction(() => {
                    void askNpc(aiPromptInput || npcState.suggestedPrompts[0]);
                    setAiPromptInput('');
                  }, aiLoading)}
                  className="px-3.5 py-1.5 bg-[#cfa253] hover:bg-[#e5b865] text-[#090d11] text-[11px] font-bold uppercase tracking-wider cursor-pointer touch-pan-y"
                >
                  {aiLoading ? 'TRANSMITTING...' : 'ASK SQUAD'}
                </button>
              </div>

              {aiReply && (
                <div className="p-3 bg-[#141e28] border-l-2 border-[#cfa253] text-xs">
                  <div className="flex items-center justify-between text-[10px] uppercase tracking-wider text-[#cfa253] font-bold">
                    <span>
                      {aiReply.speakerName} · [{aiReply.emotion.toUpperCase()}]
                    </span>
                    <span className="text-[#8d99a6]">
                      {aiReply.source === 'gemini-cloud' ? 'GEMINI AI VERIFIED' : 'LOCAL DETERMINISTIC AI'}
                    </span>
                  </div>
                  <p className="mt-1 font-body text-[#f0ebe0] leading-relaxed">{aiReply.reply}</p>
                </div>
              )}
            </div>
          );
        })()}
      </ModalFrame>
    );
  }

  // CREDITS MODAL
  if (activeModal === 'credits') {
    return (
      <ModalFrame title="CREDITS" subtitle="THRONE OF IMMORTALS — SOME BETRAYALS CREATE LEGENDS." onClose={onClose}>
        <div className="space-y-4 text-sm font-body text-[#d0cbc0]">
          <div className="flex justify-center">
            <TitleLockup compact />
          </div>
          <p>
            <strong className="text-[#e6be70]">Throne of Immortals</strong> is an original offline single-player 3D
            military survival and narrative open-world experience built for smooth performance across mobile and desktop
            hardware.
          </p>
          <RainbowKineticText
            variant="credit"
            label="CREATED BY & OWNER OF THE GAME"
            text="SANDEEP BHATTACHARYA"
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div className="p-3 bg-[#111821] border border-[#283340]">
              <div className="font-bold uppercase tracking-wider text-[#cfa253]">Original Characters</div>
              <p className="mt-1 text-[#a8b2bc]">
                Kaelen &ldquo;Ash&rdquo; Voss (IMMORTAL-0) · Koda (German Shepherd) · Capt. Mira Vance · Sgt. Devraj
                &ldquo;Viper&rdquo; Rao · Lt. Viktor Orlov · Colonel Merek Vane
              </p>
            </div>
            <div className="p-3 bg-[#111821] border border-[#283340]">
              <div className="font-bold uppercase tracking-wider text-[#cfa253]">Core Systems</div>
              <p className="mt-1 text-[#a8b2bc]">
                Real-Time Three.js PBR Engine · Dual FPS/TPS Camera · 3-Faction Tactical AI · Procedural Web Audio
                Adaptive Score · Offline Multi-Slot Saves · 4 Story Endings
              </p>
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              {...instantAction(onReplayTrailer)}
              className="px-4 py-2 bg-[#cfa253] hover:bg-[#e5b865] text-[#090d11] font-bold text-xs uppercase tracking-wider cursor-pointer touch-pan-y"
            >
              REPLAY OPENING TRAILER
            </button>
          </div>
        </div>
      </ModalFrame>
    );
  }

  // GEMINI TESTING DIAGNOSTIC OS MODAL
  if (activeModal === 'gemini_testing') {
    return (
      <GeminiTestingModal
        onClose={onClose}
        liveTelemetryEnabled={liveTelemetryEnabled}
        onToggleLiveTelemetry={(next) => onToggleLiveTelemetry?.(next)}
        autoTestProgress={geminiAutoTestProgress}
        report={geminiReport}
        onStartAutoTest={() => onStartGeminiAutoTest?.()}
        onAbortAutoTest={() => onAbortGeminiAutoTest?.()}
        onSelectReport={(rep) => onSelectGeminiReport?.(rep)}
      />
    );
  }

  // EXIT CONFIRMATION MODAL
  return (
    <ModalFrame title="STANDBY & EXIT" subtitle="SESSION SAVED OFFLINE" onClose={onClose}>
      <p className="text-sm font-body text-[#cec9bd] mb-4">
        Your campaign progress and customization presets are safely stored offline on this device. Would you like to
        replay the opening cinematic trailer or return to the main menu?
      </p>
      <div className="flex gap-3">
        <button
          type="button"
          {...instantAction(onReplayTrailer)}
          className="px-4 py-2 bg-[#cfa253] hover:bg-[#e5b865] text-[#090d11] font-bold text-xs uppercase tracking-wider cursor-pointer touch-pan-y"
        >
          STANDBY / WATCH TRAILER
        </button>
        <button
          type="button"
          {...instantAction(onClose)}
          className="px-4 py-2 bg-[#17202a] border border-[#344252] text-[#e6e0d2] font-bold text-xs uppercase tracking-wider cursor-pointer touch-pan-y"
        >
          STAY IN MENU
        </button>
      </div>
    </ModalFrame>
  );
}

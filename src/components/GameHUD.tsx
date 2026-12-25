import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  Volume2,
  VolumeX,
  Pause,
  Tent,
  Wrench,
  Hand,
  Bone,
  Compass,
  Map as MapIcon,
  Radar,
  Activity,
  Move,
  RotateCcw,
  Check,
  Users,
  Radio,
  Mic,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import {
  ATTACHED_ASSETS,
  COLORBLIND_HUD_PALETTES,
  DEFAULT_HUD_LAYOUT,
  isBundledLocalAssetPresent,
  MISSION_BN_BRIEFINGS,
  MISSIONS,
  WORLD_LANDMARKS,
} from '../game/data';
import {
  computeLowHealthVignetteOpacity,
  MISTFALL_BRIDGE_DECK,
  riverCenterX,
  WORLD_PLAYABLE_RADIUS,
} from '../game/rules';

/**
 * Shared frame-aware projection from world (x, z) in [-115, 115] onto the
 * inner playable terrain inside tactical-world-map.png's 6%..94% bezel frame.
 */
export function worldToMapPercent(x: number, z: number): { leftPct: number; topPct: number } {
  const cx = Math.max(-WORLD_PLAYABLE_RADIUS, Math.min(WORLD_PLAYABLE_RADIUS, x));
  const cz = Math.max(-WORLD_PLAYABLE_RADIUS, Math.min(WORLD_PLAYABLE_RADIUS, z));
  const span = WORLD_PLAYABLE_RADIUS * 2;
  return {
    leftPct: 6 + ((cx + WORLD_PLAYABLE_RADIUS) / span) * 88,
    topPct: 6 + ((cz + WORLD_PLAYABLE_RADIUS) / span) * 88,
  };
}

/**
 * Inverse projection from map frame percentage [6..94] back to clamped world (x, z).
 */
export function mapPercentToWorld(leftPct: number, topPct: number): { x: number; z: number } {
  const clampedLeft = Math.max(6, Math.min(94, leftPct));
  const clampedTop = Math.max(6, Math.min(94, topPct));
  const span = WORLD_PLAYABLE_RADIUS * 2;
  return {
    x: Math.round(((clampedLeft - 6) / 88) * span - WORLD_PLAYABLE_RADIUS),
    z: Math.round(((clampedTop - 6) / 88) * span - WORLD_PLAYABLE_RADIUS),
  };
}
import { bengaliVoice } from '../game/bengaliVoice';
import {
  answerVoiceCompanionQuery,
  computeNavigationVector,
  formatLiveGuidanceText,
  getVoiceCompanionGreeting,
  getVoiceCompanionQuickChips,
  resolveNavLandmarkByCoords,
  RESTRICTED_ZONES,
  startVoiceCompanionRecognition,
  type VoiceRecognitionSessionHandle,
} from '../game/guideBot';
import { useHudSnapshot } from '../game/hudStore';
import { scheduleIdleStorageSet } from '../utils/safeStorage';
import { GameSettings, HudSnapshot, KodaState, MobileHudLayoutConfig, WeaponId } from '../game/types';
import { CrosshairSvg, KodaPawIcon, LifeSocketIcon } from './TitleLockup';

function playCompanionRadarChirp(): void {
  if (typeof window === 'undefined') return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(740, now);
    osc.frequency.exponentialRampToValueAtTime(1180, now + 0.09);
    osc.frequency.exponentialRampToValueAtTime(980, now + 0.16);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.exponentialRampToValueAtTime(0.11, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.19);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.2);
    window.setTimeout(() => {
      ctx.close().catch(() => {});
    }, 260);
  } catch {
    // WebAudio chirp is non-fatal if browser audio policy blocks it
  }
}

const EDGE_RAINDROPS: ReadonlyArray<{
  id: number;
  leftPct: number;
  topPct: number;
  size: number;
  durSec: number;
  delaySec: number;
  alpha: number;
  driftPx: number;
}> = [
  // Strictly inside outer 18% left edge & top-left corner (center 64%+ stays 100% unobstructed)
  { id: 1, leftPct: 2.2, topPct: 4, size: 7, durSec: 2.6, delaySec: 0.1, alpha: 0.56, driftPx: 4 },
  { id: 2, leftPct: 6.4, topPct: 1, size: 9, durSec: 3.1, delaySec: 0.7, alpha: 0.48, driftPx: 2 },
  { id: 3, leftPct: 11.5, topPct: 2, size: 6, durSec: 2.3, delaySec: 1.4, alpha: 0.52, driftPx: 5 },
  { id: 4, leftPct: 4.1, topPct: 28, size: 8, durSec: 2.9, delaySec: 0.5, alpha: 0.50, driftPx: 3 },
  { id: 5, leftPct: 9.8, topPct: 42, size: 7, durSec: 3.4, delaySec: 1.9, alpha: 0.44, driftPx: 2 },
  { id: 6, leftPct: 1.8, topPct: 58, size: 9, durSec: 2.7, delaySec: 1.1, alpha: 0.52, driftPx: 4 },
  { id: 7, leftPct: 14.2, topPct: 6, size: 6, durSec: 2.5, delaySec: 2.1, alpha: 0.45, driftPx: 3 },
  { id: 8, leftPct: 5.5, topPct: 74, size: 7, durSec: 3.0, delaySec: 0.3, alpha: 0.46, driftPx: 2 },
  // Strictly inside outer 18% right edge & top-right corner
  { id: 9, leftPct: 85.4, topPct: 5, size: 6, durSec: 2.4, delaySec: 0.4, alpha: 0.46, driftPx: -3 },
  { id: 10, leftPct: 89.2, topPct: 2, size: 8, durSec: 3.0, delaySec: 1.2, alpha: 0.52, driftPx: -4 },
  { id: 11, leftPct: 94.1, topPct: 3, size: 7, durSec: 2.7, delaySec: 0.2, alpha: 0.56, driftPx: -2 },
  { id: 12, leftPct: 97.4, topPct: 18, size: 9, durSec: 3.2, delaySec: 1.6, alpha: 0.50, driftPx: -4 },
  { id: 13, leftPct: 91.6, topPct: 36, size: 7, durSec: 2.5, delaySec: 0.9, alpha: 0.48, driftPx: -3 },
  { id: 14, leftPct: 96.2, topPct: 54, size: 8, durSec: 2.9, delaySec: 2.0, alpha: 0.52, driftPx: -2 },
  { id: 15, leftPct: 88.1, topPct: 68, size: 6, durSec: 3.3, delaySec: 0.6, alpha: 0.42, driftPx: -3 },
  { id: 16, leftPct: 93.8, topPct: 76, size: 7, durSec: 2.6, delaySec: 1.5, alpha: 0.46, driftPx: -2 },
];

const MOBILE_WEAPON_TAGS: Record<WeaponId, string> = {
  carbine: 'VX-47',
  pistol: 'KESTREL',
  sniper: 'M98',
  grenade: 'M-84',
};

interface GameHUDProps {
  hud: HudSnapshot;
  settings: GameSettings;
  onToggleCamera: () => void;
  onToggleMute: () => void;
  onRequestGuide: () => void;
  onSetCustomWaypoint?: (x: number | null, z: number | null) => void;
  onPause: () => void;
  onOpenCamp: () => void;
  onOpenMap: () => void;
  onSelectWeapon: (id: WeaponId) => void;
  onInteract: () => void;
  onReloadOrRepair: () => void;
  onPetKoda: () => void;
  onFeedKoda: () => void;
  onCommandKoda: (state: KodaState) => void;
  onOrderSquad?: (order: 'follow' | 'hold' | 'attack') => void;
  onTriggerKodaScout?: () => void;
  onUseMedkit?: () => void;
  onBuyMedkit?: () => void;
  onCycleVisionMode?: () => void;
  onToggleCrouch: () => void;
  onToggleSprint: () => void;
  onJump: () => void;
  onVirtualMove: (x: number, y: number) => void;
  onLookDelta: (dx: number, dy: number) => void;
  onTouchFire: (active: boolean) => void;
  onTouchAds: (active: boolean) => void;
  onTouchVehicleLift: (dir: -1 | 0 | 1) => void;
  onSkipCinematic?: () => void;
  hudEditMode?: boolean;
  modalOpen?: boolean;
  dialogueActive?: boolean;
  onUpdateHudLayout?: (layout: MobileHudLayoutConfig) => void;
  onExitHudEditMode?: () => void;
  onRestoreTouchControls?: () => void;
}

export const GameHUD = React.memo(function GameHUD({
  hud: hudProp,
  settings,
  onToggleCamera,
  onToggleMute,
  onRequestGuide,
  onSetCustomWaypoint,
  onPause,
  onOpenCamp,
  onOpenMap,
  onSelectWeapon,
  onInteract,
  onReloadOrRepair,
  onPetKoda,
  onFeedKoda,
  onCommandKoda,
  onOrderSquad,
  onTriggerKodaScout,
  onUseMedkit,
  onBuyMedkit,
  onCycleVisionMode,
  onToggleCrouch,
  onToggleSprint,
  onJump,
  onVirtualMove,
  onLookDelta,
  onTouchFire,
  onTouchAds,
  onTouchVehicleLift,
  onSkipCinematic,
  hudEditMode = false,
  modalOpen = false,
  dialogueActive = false,
  onUpdateHudLayout,
  onExitHudEditMode,
  onRestoreTouchControls,
}: GameHUDProps) {
  const hud = useHudSnapshot(hudProp);
  // Trailing damage ghost HP bar
  const [ghostHp, setGhostHp] = useState(hud.hp);
  const [squadMenuOpen, setSquadMenuOpen] = useState(false);
  const [comboAuraKey, setComboAuraKey] = useState(0);
  const [comboAuraActive, setComboAuraActive] = useState(false);
  const [milestoneToast, setMilestoneToast] = useState<string | null>(null);
  const prevKillsRef = useRef(hud.kills);
  const streakCountRef = useRef(0);
  const lastKillAtRef = useRef(0);
  const prevBondLevelRef = useRef(hud.koda.bondLevel);
  const firstHeadshotDoneRef = useRef(false);
  const fiveKillDoneRef = useRef(false);
  const comboTimerRef = useRef<number | null>(null);
  const milestoneTimerRef = useRef<number | null>(null);

  // Module 2: Hold-to-Talk 1-on-1 Interactive AI Voice Companion State
  const [voiceCompanionPhase, setVoiceCompanionPhase] = useState<
    'idle' | 'greeting' | 'listening' | 'answering'
  >('idle');
  const [voicePartialTranscript, setVoicePartialTranscript] = useState('');
  const [voiceStatusNote, setVoiceStatusNote] = useState<string | null>(null);
  const [voiceAnswerCard, setVoiceAnswerCard] = useState<{
    query: string;
    answer: string;
    waypointLabel?: string;
  } | null>(null);
  const aiHoldTimerRef = useRef<number | null>(null);
  const aiPointerIdRef = useRef<number | null>(null);
  const aiLongPressTriggeredRef = useRef(false);
  const voiceSubtitleTimerRef = useRef<number | null>(null);
  const sttSessionRef = useRef<VoiceRecognitionSessionHandle | null>(null);
  const voiceSessionGenRef = useRef(0);
  const mountedRef = useRef(true);
  const latestHudRef = useRef(hud);
  latestHudRef.current = hud;

  const stopVoiceCompanionSession = () => {
    voiceSessionGenRef.current++;
    if (aiHoldTimerRef.current !== null) {
      window.clearTimeout(aiHoldTimerRef.current);
      aiHoldTimerRef.current = null;
    }
    if (sttSessionRef.current) {
      sttSessionRef.current.cancel();
      sttSessionRef.current = null;
    }
    setVoiceCompanionPhase('idle');
    setVoicePartialTranscript('');
    setVoiceStatusNote(null);
  };

  const handleVoiceCompanionQuery = (queryText: string) => {
    const cleanQuery = queryText.trim();
    if (!cleanQuery) return;
    if (sttSessionRef.current) {
      sttSessionRef.current.cancel();
      sttSessionRef.current = null;
    }
    const snap = latestHudRef.current;
    const lang = settings.voiceLanguage ?? 'bn';
    const kodaEntity = snap.minimapEntities.find((e) => e.type === 'koda');
    let nearestVehicle: { x: number; z: number } | null = null;
    let bestVehDist = Infinity;
    for (const ent of snap.minimapEntities) {
      if (ent.type === 'vehicle') {
        const d = Math.hypot(ent.x - snap.playerX, ent.z - snap.playerZ);
        if (d < bestVehDist) {
          bestVehDist = d;
          nearestVehicle = { x: ent.x, z: ent.z };
        }
      }
    }

    const res = answerVoiceCompanionQuery(cleanQuery, {
      playerX: snap.playerX,
      playerZ: snap.playerZ,
      playerYaw: snap.playerYaw,
      missionId: snap.missionId,
      completedMissions: snap.completedMissions,
      campaignCompleted: snap.completedMissions.length >= MISSIONS.length,
      hp: snap.hp,
      maxHp: snap.maxHp,
      ammoInMag: snap.ammoInMag,
      reserveAmmo: snap.reserveAmmo,
      lang,
      kodaPos: kodaEntity ? { x: kodaEntity.x, z: kodaEntity.z } : null,
      nearestVehiclePos: nearestVehicle,
    });

    if (res.waypoint && onSetCustomWaypoint) {
      onSetCustomWaypoint(res.waypoint.x, res.waypoint.z);
    }

    setVoiceCompanionPhase('answering');
    setVoicePartialTranscript('');
    setVoiceStatusNote(null);
    setVoiceAnswerCard({
      query: cleanQuery,
      answer: res.displayText,
      waypointLabel: res.waypoint?.label,
    });

    if (voiceSubtitleTimerRef.current !== null) {
      window.clearTimeout(voiceSubtitleTimerRef.current);
    }
    voiceSubtitleTimerRef.current = window.setTimeout(() => {
      if (!mountedRef.current) return;
      setVoiceAnswerCard(null);
      setVoiceCompanionPhase((prev) => (prev === 'answering' ? 'idle' : prev));
      voiceSubtitleTimerRef.current = null;
    }, 6000);

    bengaliVoice.speak({
      id: `voice_ai_ans_${Date.now()}`,
      ruleId: 'voice_companion_answer',
      priority: 'critical',
      bnText: res.bnText,
      hiText: res.hiText,
      enText: res.enText,
      speakerId: 'kavach_ai',
    });
  };

  const startHoldToTalkCompanion = () => {
    const gen = ++voiceSessionGenRef.current;
    if (sttSessionRef.current) {
      sttSessionRef.current.cancel();
      sttSessionRef.current = null;
    }
    if (voiceSubtitleTimerRef.current !== null) {
      window.clearTimeout(voiceSubtitleTimerRef.current);
      voiceSubtitleTimerRef.current = null;
    }
    setVoiceAnswerCard(null);
    setVoicePartialTranscript('');
    setVoiceStatusNote(null);
    setVoiceCompanionPhase('greeting');

    bengaliVoice.stopAll();
    if (!settings.muted) {
      playCompanionRadarChirp();
    }

    const lang = settings.voiceLanguage ?? 'bn';
    const greeting = getVoiceCompanionGreeting(lang);

    void bengaliVoice
      .speakAndWait(
        {
          id: `voice_ai_greet_${Date.now()}`,
          ruleId: 'voice_companion_greeting',
          priority: 'critical',
          bnText: greeting.bnText,
          hiText: greeting.hiText,
          enText: greeting.enText,
          speakerId: 'kavach_ai',
        },
        7500,
      )
      .then(() => {
        if (!mountedRef.current || voiceSessionGenRef.current !== gen) return;
        setVoiceCompanionPhase('listening');
        sttSessionRef.current = startVoiceCompanionRecognition(lang, {
          onReady: () => {
            if (!mountedRef.current || voiceSessionGenRef.current !== gen) return;
            setVoiceStatusNote(null);
          },
          onPartial: (partial) => {
            if (!mountedRef.current || voiceSessionGenRef.current !== gen) return;
            setVoicePartialTranscript(partial);
          },
          onFinal: (finalText) => {
            if (!mountedRef.current || voiceSessionGenRef.current !== gen) return;
            handleVoiceCompanionQuery(finalText);
          },
          onError: (_code, msg) => {
            if (!mountedRef.current || voiceSessionGenRef.current !== gen) return;
            setVoiceStatusNote(msg);
          },
          onEnd: () => {
            if (!mountedRef.current || voiceSessionGenRef.current !== gen) return;
            sttSessionRef.current = null;
          },
        });
      });
  };

  const showMilestoneBadge = (label: string) => {
    if (milestoneTimerRef.current !== null) {
      window.clearTimeout(milestoneTimerRef.current);
    }
    setMilestoneToast(label);
    milestoneTimerRef.current = window.setTimeout(() => {
      setMilestoneToast(null);
      milestoneTimerRef.current = null;
    }, 1800);
  };

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (comboTimerRef.current !== null) window.clearTimeout(comboTimerRef.current);
      if (milestoneTimerRef.current !== null) window.clearTimeout(milestoneTimerRef.current);
      if (aiHoldTimerRef.current !== null) window.clearTimeout(aiHoldTimerRef.current);
      if (voiceSubtitleTimerRef.current !== null) window.clearTimeout(voiceSubtitleTimerRef.current);
      if (sttSessionRef.current) {
        sttSessionRef.current.cancel();
        sttSessionRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (hud.phase !== 'playing') {
      prevKillsRef.current = hud.kills;
      streakCountRef.current = 0;
      prevBondLevelRef.current = hud.koda.bondLevel;
      return;
    }
    if (hud.kills > prevKillsRef.current) {
      const gained = hud.kills - prevKillsRef.current;
      const now = performance.now();
      if (now - lastKillAtRef.current <= 6500) {
        streakCountRef.current += gained;
      } else {
        streakCountRef.current = gained;
      }
      lastKillAtRef.current = now;
      if (streakCountRef.current >= 3) {
        if (comboTimerRef.current !== null) window.clearTimeout(comboTimerRef.current);
        setComboAuraKey((k) => k + 1);
        setComboAuraActive(true);
        comboTimerRef.current = window.setTimeout(() => {
          setComboAuraActive(false);
          comboTimerRef.current = null;
        }, 1220);
      }
      if (streakCountRef.current >= 5 && !fiveKillDoneRef.current) {
        fiveKillDoneRef.current = true;
        showMilestoneBadge('5-KILL STREAK');
      }
    } else if (hud.kills < prevKillsRef.current) {
      streakCountRef.current = 0;
      firstHeadshotDoneRef.current = false;
      fiveKillDoneRef.current = false;
    }
    prevKillsRef.current = hud.kills;
  }, [hud.kills, hud.phase]);

  useEffect(() => {
    if (hud.phase === 'playing' && hud.headshotMarkerTimer > 0 && !firstHeadshotDoneRef.current) {
      firstHeadshotDoneRef.current = true;
      showMilestoneBadge('FIRST HEADSHOT');
    }
  }, [hud.headshotMarkerTimer, hud.phase]);

  useEffect(() => {
    if (hud.phase === 'playing' && hud.koda.bondLevel > prevBondLevelRef.current) {
      showMilestoneBadge(`KODA BOND LV.${hud.koda.bondLevel}`);
    }
    prevBondLevelRef.current = hud.koda.bondLevel;
  }, [hud.koda.bondLevel, hud.phase]);

  useEffect(() => {
    if (hud.hp >= ghostHp) {
      setGhostHp(hud.hp);
    } else {
      const t = window.setTimeout(() => setGhostHp(hud.hp), 360);
      return () => clearTimeout(t);
    }
  }, [hud.hp, ghostHp]);

  // Independent multi-touch pointer-ID refs (Joystick, Look Pad, Fire Drag-to-Aim, Helicopter Lift)
  const joyOriginRef = useRef<{ x: number; y: number; id: number } | null>(null);
  const joystickElRef = useRef<HTMLDivElement | null>(null);
  const [joyKnob, setJoyKnob] = useState({ x: 0, y: 0 });
  const lookLastRef = useRef<{ x: number; y: number; id: number } | null>(null);
  const lookPadElRef = useRef<HTMLDivElement | null>(null);
  const fireDragRef = useRef<{ x: number; y: number; id: number } | null>(null);
  const fireButtonRef = useRef<HTMLButtonElement | null>(null);
  const onTouchFireRef = useRef(onTouchFire);
  onTouchFireRef.current = onTouchFire;
  const onVirtualMoveRef = useRef(onVirtualMove);
  onVirtualMoveRef.current = onVirtualMove;
  const onTouchVehicleLiftRef = useRef(onTouchVehicleLift);
  onTouchVehicleLiftRef.current = onTouchVehicleLift;
  const liftPointerRef = useRef<{ id: number; dir: -1 | 1 } | null>(null);

  const safeReleaseCapture = (el: HTMLElement | null, pointerId: number | undefined) => {
    if (!el || pointerId === undefined) return;
    try {
      if (el.hasPointerCapture?.(pointerId)) {
        el.releasePointerCapture(pointerId);
      }
    } catch {
      // ignore if pointer capture was already lost
    }
  };

  // Single idempotent fire-release owner
  const releaseFire = (pointerId?: number) => {
    const tracked = fireDragRef.current;
    if (pointerId !== undefined) {
      if (!tracked || tracked.id !== pointerId) return;
    }
    if (!tracked && pointerId === undefined) {
      onTouchFireRef.current(false);
      return;
    }
    const capturedId = tracked?.id;
    fireDragRef.current = null;
    safeReleaseCapture(fireButtonRef.current, capturedId);
    onTouchFireRef.current(false);
  };

  // Centralized idempotent touch reset: clears joystick, look pad, fire drag, and vehicle lift cleanly
  const resetAllTouchInputs = () => {
    const joyTracked = joyOriginRef.current;
    joyOriginRef.current = null;
    safeReleaseCapture(joystickElRef.current, joyTracked?.id);
    setJoyKnob((prev) => (prev.x === 0 && prev.y === 0 ? prev : { x: 0, y: 0 }));
    onVirtualMoveRef.current(0, 0);

    const lookTracked = lookLastRef.current;
    lookLastRef.current = null;
    safeReleaseCapture(lookPadElRef.current, lookTracked?.id);

    releaseFire();

    liftPointerRef.current = null;
    onTouchVehicleLiftRef.current(0);
  };

  useEffect(() => {
    if (hud.phase !== 'playing' || hudEditMode || modalOpen || dialogueActive) {
      resetAllTouchInputs();
    }
  }, [hud.phase, hudEditMode, modalOpen, dialogueActive]);

  useEffect(() => {
    const onGlobalRelease = (e: PointerEvent) => {
      if (fireDragRef.current && e.pointerId === fireDragRef.current.id) {
        releaseFire(e.pointerId);
      }
      if (joyOriginRef.current && e.pointerId === joyOriginRef.current.id) {
        const capturedId = joyOriginRef.current.id;
        joyOriginRef.current = null;
        safeReleaseCapture(joystickElRef.current, capturedId);
        setJoyKnob({ x: 0, y: 0 });
        onVirtualMoveRef.current(0, 0);
      }
      if (lookLastRef.current && e.pointerId === lookLastRef.current.id) {
        const capturedId = lookLastRef.current.id;
        lookLastRef.current = null;
        safeReleaseCapture(lookPadElRef.current, capturedId);
      }
      if (liftPointerRef.current && e.pointerId === liftPointerRef.current.id) {
        liftPointerRef.current = null;
        onTouchVehicleLiftRef.current(0);
      }
    };
    const onWindowBlur = () => resetAllTouchInputs();
    const onVisibility = () => {
      if (document.hidden) resetAllTouchInputs();
    };
    window.addEventListener('pointerup', onGlobalRelease, { passive: true });
    window.addEventListener('pointercancel', onGlobalRelease, { passive: true });
    window.addEventListener('blur', onWindowBlur);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      resetAllTouchInputs();
      window.removeEventListener('pointerup', onGlobalRelease);
      window.removeEventListener('pointercancel', onGlobalRelease);
      window.removeEventListener('blur', onWindowBlur);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);
  const layoutDragRef = useRef<{
    target: 'joystick' | 'fire' | 'cluster';
    id: number;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  } | null>(null);
  const [bossImgFailed, setBossImgFailed] = useState(false);
  const [tacticalDrawerOpen, setTacticalDrawerOpen] = useState(false);
  const [mobileRadarOpen, setMobileRadarOpen] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('throne_of_immortals_mobile_radar_v1');
      return saved === null ? true : saved === '1';
    } catch {
      return true;
    }
  });
  const toggleMobileRadar = () => {
    setMobileRadarOpen((prev) => {
      const next = !prev;
      scheduleIdleStorageSet('throne_of_immortals_mobile_radar_v1', next ? '1' : '0');
      return next;
    });
  };
  const instantButtonEvents = (action: () => void) => ({
    onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => {
      e.preventDefault();
      e.stopPropagation();
      e.currentTarget.blur();
      action();
    },
    onKeyDown: (e: React.KeyboardEvent<HTMLButtonElement>) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        e.stopPropagation();
        action();
      }
    },
  });

  if (hud.phase !== 'playing' && !hudEditMode) return null;

  const hudLayout: MobileHudLayoutConfig = {
    ...DEFAULT_HUD_LAYOUT,
    ...(settings.hudLayout ?? {}),
  };

  const patchHudLayout = (partial: Partial<MobileHudLayoutConfig>) => {
    onUpdateHudLayout?.({
      ...hudLayout,
      ...partial,
    });
  };

  const clampOffset = (val: number, min: number, max: number) => Math.max(min, Math.min(max, Math.round(val)));

  const startLayoutDrag = (
    target: 'joystick' | 'fire' | 'cluster',
    e: React.PointerEvent<HTMLElement>,
  ) => {
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    const origX =
      target === 'joystick'
        ? hudLayout.joystickOffsetX
        : target === 'fire'
          ? hudLayout.fireOffsetX
          : hudLayout.clusterOffsetX;
    const origY =
      target === 'joystick'
        ? hudLayout.joystickOffsetY
        : target === 'fire'
          ? hudLayout.fireOffsetY
          : hudLayout.clusterOffsetY;
    layoutDragRef.current = {
      target,
      id: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      origX,
      origY,
    };
  };

  const moveLayoutDrag = (e: React.PointerEvent<HTMLElement>) => {
    const d = layoutDragRef.current;
    if (!d || e.pointerId !== d.id) return;
    e.preventDefault();
    e.stopPropagation();
    const dx = e.clientX - d.startX;
    const dy = e.clientY - d.startY;
    if (d.target === 'joystick') {
      patchHudLayout({
        joystickOffsetX: clampOffset(d.origX + dx, -70, 140),
        joystickOffsetY: clampOffset(d.origY + dy, -90, 60),
      });
    } else if (d.target === 'fire') {
      patchHudLayout({
        fireOffsetX: clampOffset(d.origX + dx, -140, 60),
        fireOffsetY: clampOffset(d.origY + dy, -110, 65),
      });
    } else {
      patchHudLayout({
        clusterOffsetX: clampOffset(d.origX + dx, -120, 90),
        clusterOffsetY: clampOffset(d.origY + dy, -110, 65),
      });
    }
  };

  const endLayoutDrag = (e: React.PointerEvent<HTMLElement>) => {
    if (layoutDragRef.current && e.pointerId === layoutDragRef.current.id) {
      layoutDragRef.current = null;
    }
  };

  const isImmersive = settings.hudVisibility === 'immersive';
  const isMinimal = settings.hudVisibility === 'minimal';
  const hpPct = Math.max(0, Math.min(100, (hud.hp / Math.max(1, hud.maxHp)) * 100));
  const ghostPct = Math.max(hpPct, Math.min(100, (ghostHp / Math.max(1, hud.maxHp)) * 100));
  const timeStr = `${Math.floor(hud.timeOfDay).toString().padStart(2, '0')}:${Math.floor((hud.timeOfDay % 1) * 60)
    .toString()
    .padStart(2, '0')}`;

  // Minimap logical fallback viewBox size (rendered 76x76 on mobile / 112x112 on desktop)
  const mapSize = 112;
  const mapHalf = mapSize / 2;

  const btnScale = settings.mobileButtonScale;
  const isCompactMobile = settings.mobileControlsEnabled;
  const cbPalette = COLORBLIND_HUD_PALETTES[settings.colorblindMode ?? 'none'];
  const useAccessibleBarColors = (settings.colorblindMode ?? 'none') !== 'none';

  const sniperScopeActive = hud.ads && hud.weaponId === 'sniper' && !hud.vehicle.active;

  // Aligned Koda command cycle: Scout -> Attack -> Follow
  const nextKodaCommand: { state: KodaState; label: string } =
    hud.koda.state === 'scout'
      ? { state: 'attack', label: 'Attack' }
      : hud.koda.state === 'attack'
        ? { state: 'follow', label: 'Follow' }
        : { state: 'scout', label: 'Scout' };

  return (
    <div
      className={`fixed inset-0 ${hudEditMode ? 'z-50 bg-[#05080b]/60' : 'z-20'} pointer-events-none select-none overflow-hidden`}
      data-testid="game-hud"
    >
      {/* ORIGINAL TACTICAL SNIPER SCOPE OVERLAY (M98 Spectre ADS) */}
      {sniperScopeActive && (
        <div
          data-testid="sniper-scope-overlay"
          className="fixed inset-0 pointer-events-none z-10 flex items-center justify-center"
        >
          <div
            className="absolute inset-0"
            style={{
              background:
                'radial-gradient(circle at 50% 50%, transparent 0%, transparent 29%, rgba(5, 8, 11, 0.72) 33%, rgba(3, 5, 7, 0.97) 43%, rgba(2, 4, 6, 0.99) 100%)',
            }}
          />
          <svg
            viewBox="0 0 400 400"
            className="relative w-[min(74vh,74vw)] h-[min(74vh,74vw)]"
            aria-hidden="true"
          >
            {/* Outer optic bezel */}
            <circle cx="200" cy="200" r="186" fill="none" stroke="#1f2933" strokeWidth="5" />
            <circle cx="200" cy="200" r="181" fill="none" stroke="#cfa253" strokeOpacity="0.45" strokeWidth="1.2" />
            {/* Fine stadia crosshairs */}
            <line x1="20" y1="200" x2="188" y2="200" stroke="#e6dec8" strokeOpacity="0.72" strokeWidth="1" />
            <line x1="212" y1="200" x2="380" y2="200" stroke="#e6dec8" strokeOpacity="0.72" strokeWidth="1" />
            <line x1="200" y1="20" x2="200" y2="188" stroke="#e6dec8" strokeOpacity="0.72" strokeWidth="1" />
            <line x1="200" y1="212" x2="200" y2="380" stroke="#e6dec8" strokeOpacity="0.72" strokeWidth="1" />
            {/* Heavy outer posts */}
            <line x1="20" y1="200" x2="96" y2="200" stroke="#0c1014" strokeWidth="3.5" />
            <line x1="304" y1="200" x2="380" y2="200" stroke="#0c1014" strokeWidth="3.5" />
            <line x1="200" y1="304" x2="200" y2="380" stroke="#0c1014" strokeWidth="3.5" />
            {/* Mil-dot elevation & windage ticks */}
            {[-60, -40, -20, 20, 40, 60].map((off) => (
              <g key={off}>
                <line x1={200 + off} y1="196" x2={200 + off} y2="204" stroke="#cfa253" strokeWidth="1.2" />
                <line x1="196" y1={200 + off} x2="204" y2={200 + off} stroke="#cfa253" strokeWidth="1.2" />
              </g>
            ))}
            {/* Illuminated center dot */}
            <circle
              cx="200"
              cy="200"
              r="2.2"
              fill={hud.hitmarkerTimer > 0 ? cbPalette.hitmarker : cbPalette.crosshairDot}
            />
          </svg>
            {!(hud.toastMessage || hud.worldEventBanner) && (
            <div
              data-testid="sniper-optic-badge"
              className="fixed top-12 left-1/2 -translate-x-1/2 px-2.5 py-0.5 bg-[#080c10]/88 border border-[#cfa253]/45 text-[10px] font-bold tracking-[0.22em] uppercase text-[#e2b45d]"
            >
              M98 SPECTRE · 4.0X OPTIC
            </div>
          )}
        </div>
      )}

      {/* CRISP GREEN PHOSPHOR NIGHT-VISION (NVG) TACTICAL OVERLAY */}
      {hud.visionMode === 'nvg' && (
        <div
          data-testid="nvg-tactical-overlay"
          className="fixed inset-0 pointer-events-none z-10"
          style={{
            background:
              'radial-gradient(circle at 50% 50%, rgba(16, 185, 92, 0.14) 0%, rgba(12, 148, 72, 0.24) 68%, rgba(2, 22, 10, 0.78) 100%)',
            boxShadow: 'inset 0 0 110px rgba(0, 24, 12, 0.85)',
          }}
        >
          <div
            className="absolute inset-0 opacity-20"
            style={{
              backgroundImage:
                'repeating-linear-gradient(0deg, rgba(16, 255, 128, 0.18) 0px, rgba(16, 255, 128, 0.18) 1px, transparent 1px, transparent 3px)',
            }}
          />
          <div className="fixed top-11 left-1/2 -translate-x-1/2 px-2.5 py-0.5 bg-[#04140a]/90 border border-[#34d399]/65 text-[9px] font-bold tracking-[0.24em] uppercase text-[#6ee7b7]">
            AN/PVS-31 PHOSPHOR NIGHT VISION · ACTIVE [F]
          </div>
        </div>
      )}

      {/* FEATURE 2 — SMART EDGE-ONLY LOW-HP VIGNETTE (Center 65% strictly transparent; active <= 35% HP, max 0.42) */}
      {(() => {
        const lowHpState = computeLowHealthVignetteOpacity(hud.hp, hud.maxHp);
        const hitFlashOpacity = hud.damageFlash > 0.02 ? Math.min(0.42, hud.damageFlash * 0.42) : 0;
        const healGlowOpacity = (hud.healFlashTimer ?? 0) > 0.02 ? Math.min(0.36, (hud.healFlashTimer ?? 0) * 0.42) : 0;
        return (
          <>
            {lowHpState.active && lowHpState.opacity > 0.005 && (
              <div
                data-testid="low-health-vignette"
                data-heartbeat={lowHpState.heartbeatActive ? 'true' : 'false'}
                className={`fixed inset-0 pointer-events-none z-10 transition-opacity duration-200 ${
                  lowHpState.heartbeatActive ? 'ti-lowhp-heartbeat' : ''
                }`}
                style={{
                  background: `radial-gradient(circle at 50% 50%, rgba(${cbPalette.damageFlashRgba}, 0) 65%, rgba(${cbPalette.damageFlashRgba}, ${lowHpState.opacity.toFixed(3)}) 100%)`,
                }}
              />
            )}
            {hitFlashOpacity > 0.005 && (
              <div
                data-testid="hit-edge-flash"
                className="fixed inset-0 pointer-events-none z-10"
                style={{
                  background: `radial-gradient(circle at 50% 50%, rgba(${cbPalette.damageFlashRgba}, 0) 68%, rgba(${cbPalette.damageFlashRgba}, ${hitFlashOpacity.toFixed(3)}) 100%)`,
                }}
              />
            )}
            {healGlowOpacity > 0.005 && (
              <div
                data-testid="heal-edge-glow"
                className="fixed inset-0 pointer-events-none z-10"
                style={{
                  background: `radial-gradient(circle at 50% 50%, rgba(34, 197, 94, 0) 68%, rgba(34, 197, 94, ${healGlowOpacity.toFixed(3)}) 100%)`,
                }}
              />
            )}
          </>
        );
      })()}

      {/* FEATURE 3 — NON-INTRUSIVE ANIMATED RAINDROP EFFECT (Strictly outer 18% edges & top corners; center clear) */}
      {(hud.weather === 'rain' || hud.weather === 'storm') && !hud.cinematicSweepLabel && (
        <div
          data-testid="edge-raindrop-overlay"
          aria-hidden="true"
          className="fixed inset-0 pointer-events-none z-10 overflow-hidden"
        >
          {EDGE_RAINDROPS.map((drop) => (
            <span
              key={drop.id}
              className="ti-edge-raindrop absolute rounded-full"
              style={{
                left: `${drop.leftPct}%`,
                top: `${drop.topPct}%`,
                width: `${drop.size}px`,
                height: `${Math.round(drop.size * 1.95)}px`,
                background:
                  'radial-gradient(ellipse at 35% 30%, rgba(235, 248, 255, 0.78) 0%, rgba(162, 212, 240, 0.32) 55%, rgba(120, 175, 210, 0.06) 100%)',
                boxShadow: 'inset 0 -1px 2px rgba(255,255,255,0.45), 0 1px 3px rgba(6,18,28,0.22)',
                ['--drop-dur' as string]: `${hud.weather === 'storm' ? (drop.durSec * 0.78).toFixed(2) : drop.durSec}s`,
                ['--drop-delay' as string]: `${drop.delaySec}s`,
                ['--drop-alpha' as string]: `${hud.weather === 'storm' ? Math.min(0.65, drop.alpha + 0.08) : drop.alpha}`,
                ['--drop-drift' as string]: `${drop.driftPx}px`,
              }}
            />
          ))}
        </div>
      )}

      {/* COMBO STREAK PRISM EDGE AURA (3+ CONSECUTIVE KILLS, 1.2s NON-BLOCKING RIM FLASH) */}
      {comboAuraActive && (
        <div
          key={comboAuraKey}
          data-testid="hud-combo-prism-aura"
          aria-hidden="true"
          className="ti-combo-rim fixed inset-0 z-30 pointer-events-none select-none"
        />
      )}

      {/* SILENT CORNER MILESTONE MICRO-TOAST (1.8s AUTO-DISMISS, NON-BLOCKING) */}
      {milestoneToast && (
        <div
          data-testid="hud-milestone-toast"
          aria-live="polite"
          className="fixed top-14 right-3 sm:right-5 z-30 pointer-events-none select-none px-3 py-1 bg-[#080d14]/88 border border-[#cfa253]/80 shadow-[0_0_18px_rgba(0,245,212,0.3)] flex items-center gap-2"
        >
          <span
            aria-hidden="true"
            className="w-1.5 h-1.5 rounded-full"
            style={{ background: 'linear-gradient(135deg, #ffe066, #00f5d4)' }}
          />
          <span className="text-[10px] sm:text-[11px] font-cinzel font-bold tracking-[0.18em] uppercase text-[#ffe8a3]">
            {milestoneToast}
          </span>
        </div>
      )}

      {/* UNOBTRUSIVE CORNER LIVE FPS PILL — OPT-IN ONLY (ZERO FLOATING DEV PILLS DURING COMBAT) */}
      {settings.showQaOverlay && hud.qaMetrics && hud.qaMetrics.fps > 0 && (
        <div
          data-testid="hud-fps-pill"
          className="fixed bottom-1.5 left-1/2 -translate-x-1/2 z-20 pointer-events-none select-none px-2 py-0.5 bg-[#070b10]/72 border border-[#6be0a6]/30 text-[9px] font-mono font-bold tracking-[0.12em] uppercase tabular-nums text-[#7ee8b4]"
        >
          {Math.round(hud.qaMetrics.fps)} FPS ·{' '}
          {hud.qaMetrics.fps >= 52 ? 'TURBO' : hud.qaMetrics.fps >= 34 ? 'SMOOTH' : 'STEADY'}
        </div>
      )}

      {/* SHARED RAINBOW & FIRE SVG GRADIENT DEFINITIONS FOR MOBILE ICON-ONLY BUTTONS */}
      <svg width="0" height="0" className="absolute pointer-events-none" aria-hidden="true">
        <defs>
          <linearGradient id="toi-rainbow-grad" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#ff2a5f" />
            <stop offset="18%" stopColor="#ff8a00" />
            <stop offset="35%" stopColor="#ffd600" />
            <stop offset="52%" stopColor="#00e676" />
            <stop offset="68%" stopColor="#00e5ff" />
            <stop offset="84%" stopColor="#2979ff" />
            <stop offset="100%" stopColor="#b388ff" />
          </linearGradient>
          <linearGradient id="toi-fire-grad" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#ff1744" />
            <stop offset="28%" stopColor="#ff6d00" />
            <stop offset="54%" stopColor="#ffd600" />
            <stop offset="78%" stopColor="#00e5ff" />
            <stop offset="100%" stopColor="#b388ff" />
          </linearGradient>
        </defs>
      </svg>

      {/* DIRECTIONAL DAMAGE INDICATOR RADIAL ARC AROUND SCREEN CENTER */}
      {hud.damageIndicatorTimer > 0 && (
        <div
          data-testid="directional-damage-indicator"
          className="fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 pointer-events-none z-20"
          style={{
            opacity: Math.min(1, hud.damageIndicatorTimer * 0.9),
            transform: `translate(-50%, -50%) rotate(${hud.damageIndicatorAngle}rad)`,
          }}
        >
          <svg width="164" height="164" viewBox="0 0 164 164" fill="none" aria-hidden="true">
            <path
              d="M 48 22 A 68 68 0 0 1 116 22"
              stroke="#ff2d3d"
              strokeWidth="7"
              strokeLinecap="round"
            />
            <polygon points="82,6 74,20 90,20" fill="#ff5561" />
          </svg>
        </div>
      )}

      {/* SUBTLE UNDERWATER / SWIMMING CAUSTIC DEPTH TINT */}
      {(hud.underwaterTint ?? 0) > 0.01 && (
        <div
          data-testid="underwater-tint-overlay"
          className="fixed inset-0 pointer-events-none z-10"
          style={{
            opacity: Math.min(0.76, hud.underwaterTint ?? 0),
            background:
              'radial-gradient(circle at 50% 42%, rgba(28, 168, 192, 0.14) 24%, rgba(6, 72, 98, 0.68) 100%)',
          }}
        />
      )}

      {/* AAA BEZIER CINEMATIC SWEEP LETTERBOX & SKIP CONTROL */}
      {hud.cinematicSweepLabel && (
        <div
          data-testid="cinematic-sweep-overlay"
          className="fixed inset-x-0 bottom-8 z-30 flex flex-col items-center gap-2 pointer-events-none px-4"
        >
          <div className="px-5 py-2 bg-[#070b10]/92 border-y border-[#cfa253]/75 text-center shadow-[0_8px_24px_rgba(0,0,0,0.75)]">
            <div className="text-[9px] font-bold uppercase tracking-[0.28em] text-[#cfa253]">
              TACTICAL INSERTION · LIVE CAMERA
            </div>
            <div className="text-xs md:text-sm font-bold uppercase tracking-[0.2em] text-[#f3eee2] mt-0.5">
              {hud.cinematicSweepLabel}
            </div>
          </div>
          {onSkipCinematic && (
            <button
              type="button"
              data-testid="btn-skip-cinematic"
              onClick={onSkipCinematic}
              className="pointer-events-auto px-3.5 py-1 bg-[#0c1219]/92 hover:bg-[#cfa253] hover:text-[#090d11] border border-[#cfa253]/65 text-[10px] font-bold uppercase tracking-[0.18em] text-[#e8d9b8] cursor-pointer touch-none"
            >
              SKIP CINEMATIC
            </button>
          )}
        </div>
      )}

      {/* EXACT CENTER CROSSHAIR (0,0) + DYNAMIC MOVEMENT/RECOIL SPREAD + MAGNETIC AIM ASSIST LOCK */}
      {!hud.vehicle.active && !sniperScopeActive && !hud.cinematicSweepLabel && (
        <div className="fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 pointer-events-none flex flex-col items-center">
          <div className="relative flex items-center justify-center">
            {hud.aimAssistLocked && settings.aimAssist && (
              <>
                <span
                  data-testid="aim-assist-lock-ring"
                  className="absolute w-9 h-9 rounded-full border border-[#f59e0b]/90"
                  aria-hidden="true"
                />
                <span
                  data-testid="aim-assist-lock-diamond"
                  className="absolute w-5 h-5 rotate-45 border border-[#ff4d4f]"
                  aria-hidden="true"
                />
              </>
            )}
            <CrosshairSvg
              ads={hud.ads}
              hit={hud.hitmarkerTimer > 0}
              headshot={hud.headshotMarkerTimer > 0}
              targetEnemy={Boolean(hud.crosshairTargetEnemy)}
              spread={hud.crosshairSpread ?? 0}
              color={hud.aimAssistLocked && settings.aimAssist ? '#f59e0b' : cbPalette.crosshair}
              dotColor={hud.aimAssistLocked && settings.aimAssist ? '#ff4d4f' : cbPalette.crosshairDot}
              hitColor="#ffffff"
            />
          </div>
          {hud.swimHolstered && (
            <div className="mt-1 px-2 py-0.5 bg-[#08161f]/90 border border-[#38bdf8]/65 text-[9px] font-bold tracking-[0.16em] uppercase text-[#7dd3fc] whitespace-nowrap">
              SWIMMING · C DIVE · SPACE SURFACE
            </div>
          )}
          {hud.headshotMarkerTimer > 0 && (
            <div
              data-testid="headshot-badge"
              className="mt-1 px-2 py-0.5 bg-[#120b05]/90 border border-[#ffd600]/85 text-[10px] font-bold tracking-[0.2em] uppercase text-[#ffd600] whitespace-nowrap"
            >
              HEADSHOT +150
            </div>
          )}
          {hud.enemyTelegraphWarning && (
            <div
              className="mt-1 px-2 py-0.5 text-center text-[10px] font-bold tracking-[0.18em] uppercase hud-text-shadow whitespace-nowrap border"
              style={{
                backgroundColor: cbPalette.warningBg,
                borderColor: cbPalette.warningBorder,
                color: cbPalette.warningText,
              }}
            >
              {hud.enemyTelegraphWarning}
            </div>
          )}
        </div>
      )}

      {/* Floating Screen-Space Bullet Hit & Critical Damage Popups */}
      {hud.damagePopups && hud.damagePopups.length > 0 && (
        <div
          data-testid="damage-popups-layer"
          className="fixed inset-0 z-20 pointer-events-none select-none overflow-hidden"
        >
          {hud.damagePopups.map((dp) => {
            const progress = Math.min(1, dp.ageSec / Math.max(0.1, dp.maxAgeSec));
            const opacity = progress < 0.7 ? 1 : Math.max(0, 1 - (progress - 0.7) / 0.3);
            return (
              <div
                key={dp.id}
                data-testid={dp.isCrit ? 'damage-popup-crit' : 'damage-popup-hit'}
                style={{
                  left: `${dp.x * 100}%`,
                  top: `${dp.y * 100}%`,
                  opacity,
                  transform: `translate(-50%, calc(-50% - ${Math.round(progress * 22)}px)) scale(${dp.isCrit ? 1.12 : 1})`,
                }}
                className={`absolute font-mono font-black tracking-tight hud-text-shadow whitespace-nowrap ${
                  dp.isCrit
                    ? 'text-[#ffd447] text-sm sm:text-base'
                    : 'text-[#fff4f0] text-xs sm:text-sm'
                }`}
              >
                {dp.isCrit ? `CRIT -${dp.amount}` : `-${dp.amount}`}
              </div>
            );
          })}
        </div>
      )}

      {/* RESPONSIVE 3-COLUMN TOP HUD HEADER (ZERO-OVERLAP FROM 640x360 TO 1080p WITH SAFE-AREA INSETS) */}
      <div
        data-testid="hud-top-bar"
        className="fixed top-0 inset-x-0 z-20 flex items-start justify-between gap-1.5 md:gap-3 pointer-events-none"
        style={{
          paddingTop: 'max(0.5rem, env(safe-area-inset-top, 0px))',
          paddingLeft: 'max(0.5rem, env(safe-area-inset-left, 0px))',
          paddingRight: 'max(0.5rem, env(safe-area-inset-right, 0px))',
        }}
      >
        {/* COLUMN 1 (LEFT): COMPACT VITALITY & KODA COMPANION STACK */}
        {!isImmersive ? (
          <div
            data-testid="hud-top-left"
            className={`shrink-0 flex flex-col gap-1 ${
              isCompactMobile ? 'w-[138px]' : 'w-[138px] md:w-[244px] md:gap-1.5'
            }`}
          >
            <div
              className={`bg-[#0b0f14]/88 border-l-2 border-[#cfa253] px-2 py-1 ${
                isCompactMobile ? '' : 'md:px-3 md:py-2'
              }`}
            >
              {/* 3 Discrete Tactical Lives + HP Numeral */}
              <div className="flex items-center justify-between gap-1.5 md:gap-3 mb-1">
                <div
                  className="flex items-center gap-0.5 md:gap-1"
                  aria-label={`Lives remaining: ${hud.lives} of ${hud.maxLives}`}
                >
                  {Array.from({ length: hud.maxLives }).map((_, i) => {
                    const state =
                      i < hud.lives
                        ? i === hud.lives - 1 && hpPct < 35
                          ? 'cracked'
                          : 'full'
                        : 'empty';
                    return <LifeSocketIcon key={i} state={state} />;
                  })}
                </div>
                <div className="flex items-baseline gap-1">
                  <span className={`text-[9px] tracking-[0.12em] text-[#98a2ac] uppercase ${isCompactMobile ? '' : 'md:text-[10px]'}`}>HP</span>
                  <span
                    className={`text-sm font-bold tabular-nums text-[#f0ebe0] hud-text-shadow leading-none ${
                      isCompactMobile ? '' : 'md:text-xl'
                    }`}
                  >
                    {hud.hp}
                  </span>
                </div>
              </div>

              {/* Trailing Damage Ghost Health Bar */}
              <div className={`relative h-1.5 w-full bg-[#1a222b] overflow-hidden ${isCompactMobile ? '' : 'md:h-2'}`}>
                <div
                  className="absolute inset-y-0 left-0 transition-[width] duration-300"
                  style={{
                    width: `${ghostPct}%`,
                    backgroundColor: useAccessibleBarColors ? cbPalette.healthGhost : '#d95344',
                  }}
                />
                <div
                  className="absolute inset-y-0 left-0"
                  style={{
                    width: `${hpPct}%`,
                    backgroundColor: useAccessibleBarColors
                      ? hpPct < 35
                        ? cbPalette.healthLow
                        : cbPalette.healthHigh
                      : '#e0b35e',
                  }}
                />
                {/* Non-colour-only tactile segment ticks (25% / 50% / 75%) */}
                <div className="absolute inset-0 pointer-events-none flex justify-evenly" aria-hidden="true">
                  <span className="w-px h-full bg-[#0b0f14]/65" />
                  <span className="w-px h-full bg-[#0b0f14]/65" />
                  <span className="w-px h-full bg-[#0b0f14]/65" />
                </div>
              </div>

              {/* Stamina + Posture / Credits */}
              <div className={`mt-1 flex items-center justify-between gap-1.5 text-[9px] tracking-[0.1em] uppercase text-[#a3adb8] ${isCompactMobile ? '' : 'md:text-[10px] md:tracking-[0.14em]'}`}>
                <div className="flex-1 h-1 bg-[#182028] mr-0.5">
                  <div className="h-full bg-[#68b5a6]" style={{ width: `${hud.stamina}%` }} />
                </div>
                <span className={`${isCompactMobile ? 'hidden' : 'hidden md:inline'} text-[#c9c3b6]`}>
                  {hud.isSliding ? 'SLIDING' : hud.isWading ? 'WADING' : hud.posture}
                </span>
                <span className="text-[#cfa253] tabular-nums whitespace-nowrap">{hud.credits} CR</span>
              </div>

              {/* Swimming Oxygen / Wading / Tactical Slide Status Indicator */}
              {(hud.posture === 'swimming' || hud.isWading || hud.isSliding) && (
                <div
                  data-testid="water-posture-indicator"
                  className="mt-1 pt-1 border-t border-[#1e2a36] flex items-center justify-between gap-1.5 text-[8.5px] font-bold uppercase tracking-wider"
                >
                  {hud.posture === 'swimming' ? (
                    <>
                      <span className="text-[#5cd6ff]">SWIM O₂</span>
                      <div className="flex-1 h-1 bg-[#102430]">
                        <div
                          className="h-full bg-[#38bdf8]"
                          style={{ width: `${Math.round(hud.swimOxygen ?? 100)}%` }}
                        />
                      </div>
                      <span className="text-[#bae6fd] tabular-nums">{Math.round(hud.swimOxygen ?? 100)}%</span>
                    </>
                  ) : hud.isSliding ? (
                    <span className="text-[#f59e0b]">TACTICAL SPRINT-SLIDE</span>
                  ) : (
                    <span className="text-[#7dd3fc]">RIVER WADING · 0.84× SPD</span>
                  )}
                </div>
              )}
            </div>

            {/* Koda German Shepherd Companion Quick Status & Interactive Controls */}
            {!isMinimal && (
              <div
                className={`bg-[#0b0f14]/84 border-l-2 border-[#e2b45d] px-2 py-1 pointer-events-auto ${
                  isCompactMobile ? '' : 'md:px-3 md:py-1.5'
                }`}
              >
                <div className="flex items-center justify-between gap-1.5">
                  <div className="flex items-center gap-1 min-w-0">
                    <KodaPawIcon className={`w-3 h-3 shrink-0 ${isCompactMobile ? '' : 'md:w-3.5 md:h-3.5'}`} />
                    <span
                      className={`text-[10px] font-bold tracking-[0.08em] text-[#ede6d8] whitespace-nowrap ${
                        isCompactMobile ? '' : 'md:text-xs md:tracking-[0.14em]'
                      }`}
                    >
                      KODA <span className="text-[#cfa253]">LV.{hud.koda.bondLevel}</span>
                    </span>
                  </div>
                  <span className="text-[9px] uppercase tracking-wider text-[#9bb8a8] truncate">
                    {hud.kodaScoutActive ? 'SCOUT PING' : hud.koda.state}
                  </span>
                </div>
                <div className="mt-1 flex items-center gap-1">
                  <button
                    type="button"
                    data-testid="koda-pet-btn"
                    tabIndex={-1}
                    onPointerDown={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      e.currentTarget.blur();
                      onPetKoda();
                    }}
                    aria-label="Pet Koda"
                    className={`flex-1 flex items-center justify-center gap-0.5 py-0.5 text-[9px] font-semibold uppercase tracking-wider border cursor-pointer touch-none ${
                      (hud.kodaPetCooldownSec ?? 0) > 0
                        ? 'bg-[#121820] text-[#7e8b99] border-[#26303b]'
                        : 'bg-[#17202a] hover:bg-[#cfa253] hover:text-[#0b0e12] text-[#d9d3c7] border-[#2f3b48]'
                    } ${isCompactMobile ? '' : 'md:py-1 md:text-[10px]'}`}
                  >
                    <Hand className="w-2.5 h-2.5 shrink-0" />{' '}
                    {(hud.kodaPetCooldownSec ?? 0) > 0 ? `${hud.kodaPetCooldownSec}s` : 'Pet'}
                  </button>
                  <button
                    type="button"
                    tabIndex={-1}
                    onPointerDown={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      e.currentTarget.blur();
                      onFeedKoda();
                    }}
                    aria-label="Feed Koda"
                    className={`flex-1 flex items-center justify-center gap-0.5 py-0.5 bg-[#17202a] hover:bg-[#62c995] hover:text-[#0b0e12] text-[9px] font-semibold uppercase tracking-wider text-[#d9d3c7] border border-[#2f3b48] cursor-pointer touch-none ${
                      isCompactMobile ? '' : 'md:py-1 md:text-[10px]'
                    }`}
                  >
                    <Bone className="w-2.5 h-2.5 shrink-0" /> Feed
                  </button>
                  <button
                    type="button"
                    data-testid="koda-cycle-btn"
                    tabIndex={-1}
                    onPointerDown={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      e.currentTarget.blur();
                      onCommandKoda(nextKodaCommand.state);
                    }}
                    aria-label={`Command Koda: ${nextKodaCommand.label}`}
                    className={`flex-1 py-0.5 bg-[#17202a] hover:bg-[#d96b43] hover:text-[#0b0e12] text-[9px] font-semibold uppercase tracking-wider text-[#d9d3c7] border border-[#2f3b48] cursor-pointer touch-none truncate ${
                      isCompactMobile ? '' : 'md:py-1 md:text-[10px]'
                    }`}
                  >
                    {nextKodaCommand.label}
                  </button>
                </div>

                {/* 1-TAP SQUAD COMMAND BAR (FOLLOW / HOLD / ATTACK / KODA SCOUT) */}
                {onOrderSquad && (
                  <div
                    data-testid="squad-command-bar"
                    className="mt-1 pt-1 border-t border-[#1f2a36] grid grid-cols-4 gap-0.5"
                  >
                    {(
                      [
                        { id: 'follow' as const, label: 'FOLLOW' },
                        { id: 'hold' as const, label: 'HOLD' },
                        { id: 'attack' as const, label: 'ATTACK' },
                      ] as const
                    ).map((cmd) => (
                      <button
                        key={cmd.id}
                        type="button"
                        data-testid={`squad-order-${cmd.id}`}
                        tabIndex={-1}
                        onPointerDown={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          e.currentTarget.blur();
                          onOrderSquad(cmd.id);
                        }}
                        className="py-0.5 text-[8px] font-bold uppercase tracking-tight border cursor-pointer touch-none truncate bg-[#121922] hover:bg-[#cfa253] hover:text-[#090d11] text-[#c7d0d9] border-[#283442]"
                      >
                        {cmd.label}
                      </button>
                    ))}
                    <button
                      type="button"
                      data-testid="squad-order-koda-scout"
                      tabIndex={-1}
                      onPointerDown={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        e.currentTarget.blur();
                        if (onTriggerKodaScout) {
                          onTriggerKodaScout();
                        } else {
                          onCommandKoda('scout');
                        }
                      }}
                      className={`py-0.5 text-[8px] font-bold uppercase tracking-tight border cursor-pointer touch-none truncate ${
                        hud.kodaScoutActive
                          ? 'bg-[#34d399] text-[#06140e] border-[#6ee7b7]'
                          : 'bg-[#121922] hover:bg-[#1e2a38] text-[#6ee7b7] border-[#283442]'
                      }`}
                    >
                      SCOUT
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        ) : (
          <div className="shrink-0 w-1" />
        )}

        {/* COLUMN 2 (CENTER): COMPASS, SINGLE-LINE TRUNCATED MISSION PILL, BOSS BAR & TOASTS */}
        {!isImmersive ? (
          <div
            data-testid="hud-top-center"
            className="flex-1 min-w-0 max-w-[38vw] md:max-w-md flex flex-col items-center gap-1"
          >
            {/* Compass Ribbon (desktop top-center, highlights during KAVACH objective pulse) */}
            <div
              data-testid="hud-compass-ribbon"
              className={`${
                settings.mobileControlsEnabled ? 'hidden lg:flex' : 'hidden md:flex'
              } items-center gap-3 px-4 py-1 bg-[#0b0f14]/84 border-b text-[11px] tracking-[0.18em] uppercase text-[#dad4c6] tabular-nums transition-colors ${
                hud.guideBot.compassPulseTimer > 0
                  ? 'border-amber-400 ring-1 ring-amber-400/70'
                  : 'border-[#cfa253]/50'
              }`}
            >
              <Compass
                className={`w-3.5 h-3.5 ${
                  hud.guideBot.compassPulseTimer > 0 ? 'text-amber-300' : 'text-[#cfa253]'
                }`}
              />
              <span className="font-bold text-[#e6be70]">{hud.compassLabel}</span>
              <span>{hud.compassDeg.toString().padStart(3, '0')}°</span>
              <span className="text-[#5d6875]">|</span>
              <span className="text-[#b8c2cc]">{timeStr}</span>
              <span className="hidden lg:inline text-[#8fa4b8]">{hud.weather}</span>
              {hud.customWaypoint && (
                <>
                  <span className="text-[#5d6875]">|</span>
                  <span className="text-[#f5c84c] font-bold">
                    BEACON {Math.round(Math.hypot(hud.customWaypoint.x - hud.playerX, hud.customWaypoint.z - hud.playerZ))}M
                  </span>
                </>
              )}
            </div>

            {/* Active Objective Strip (Guaranteed single-line truncate on mobile) */}
            {settings.objectiveMarkers && (
              <div
                data-testid="hud-mission-pill"
                className={`w-full max-w-full px-2.5 md:px-3 py-1 bg-[#0b0f14]/86 border-l-2 md:border-l-0 md:border-b text-center transition-colors ${
                  hud.guideBot.compassPulseTimer > 0
                    ? 'border-amber-400 ring-1 ring-amber-400/60'
                    : 'border-[#cfa253]'
                }`}
              >
                <div className="text-[9px] md:text-[10px] font-bold tracking-[0.1em] md:tracking-[0.16em] uppercase text-[#cfa253] truncate whitespace-nowrap">
                  {hud.missionTitle} · {hud.objectiveProgress} · {hud.objectiveDistance}M
                </div>
                {!isMinimal && (
                  <div
                    className={`${
                      settings.mobileControlsEnabled ? 'hidden lg:block' : 'hidden md:block'
                    } text-[11px] text-[#ded9ce] font-body truncate`}
                  >
                    {hud.objectiveText}
                  </div>
                )}
              </div>
            )}

            {/* MODULE 1 — LIVE ON-SCREEN DIRECTIONAL GUIDANCE BANNER (ROTATING COMPASS ARROW + METERS) */}
            {!isMinimal && (() => {
              const activeMission = MISSIONS.find((m) => m.id === hud.missionId) ?? MISSIONS[0];
              const targetX = hud.customWaypoint ? hud.customWaypoint.x : activeMission.targetPos.x;
              const targetZ = hud.customWaypoint ? hud.customWaypoint.z : activeMission.targetPos.z;
              const matchedLm = resolveNavLandmarkByCoords(targetX, targetZ);
              const brief = MISSION_BN_BRIEFINGS[activeMission.id];
              const nameEn = hud.customWaypoint
                ? matchedLm?.nameEn ?? `3D Gold Beacon (${targetX}, ${targetZ})`
                : matchedLm?.nameEn ?? brief?.destinationEn ?? activeMission.title;
              const nameBn = hud.customWaypoint
                ? matchedLm?.nameBn ?? `সোনালি বেকন (${targetX}, ${targetZ})`
                : matchedLm?.nameBn ?? brief?.destinationBn ?? activeMission.title;
              const nameHi = hud.customWaypoint
                ? matchedLm?.nameHi ?? `गोल्डन बीकन (${targetX}, ${targetZ})`
                : matchedLm?.nameHi ?? activeMission.title;
              const nav = computeNavigationVector(
                hud.playerX,
                hud.playerZ,
                targetX,
                targetZ,
                hud.playerYaw,
              );
              const navText = formatLiveGuidanceText(
                nameEn,
                nameBn,
                nameHi,
                nav,
                settings.voiceLanguage ?? 'bn',
              );
              const destLabelUpper = nameEn.replace(/\s*\([^)]*\)/g, '').toUpperCase();
              return (
                <div
                  data-testid="live-nav-guidance-banner"
                  className="pointer-events-none px-2.5 py-0.5 bg-[#0a1017]/92 border border-[#cfa253]/55 flex items-center gap-2 max-w-[340px] md:max-w-[480px]"
                >
                  <svg
                    viewBox="0 0 20 20"
                    className="w-3.5 h-3.5 shrink-0 text-[#f5c84c]"
                    style={{ transform: `rotate(${Math.round(nav.relativeArrowDeg)}deg)` }}
                    aria-hidden="true"
                  >
                    <polygon points="10,2 15.5,16 10,12.5 4.5,16" fill="currentColor" />
                  </svg>
                  <div className="min-w-0 flex flex-col leading-tight">
                    <span
                      data-testid="hud-destination-callout"
                      className="text-[9px] md:text-[10px] font-bold tracking-[0.08em] uppercase text-[#f5c84c] truncate tabular-nums"
                    >
                      DESTINATION: {destLabelUpper} — {nav.distanceMeters}m
                    </span>
                    <span className="text-[9px] md:text-[10px] font-semibold tracking-[0.03em] text-[#f5e6c4] truncate">
                      {navText}
                    </span>
                  </div>
                </div>
              );
            })()}

            {/* FEATURE 6 — COMPACT 2.5S SQUAD RADIO BENGALI SUBTITLE BANNER */}
            {hud.squadRadioBanner && (
              <div
                data-testid="squad-radio-banner"
                className="pointer-events-none px-3 py-1 bg-[#080e14]/92 border-l-2 border-[#34d399] max-w-[320px] md:max-w-md flex items-center gap-2"
              >
                <Radio className="w-3.5 h-3.5 text-[#34d399] shrink-0" />
                <div className="min-w-0 text-left">
                  <div className="text-[9px] font-bold uppercase tracking-[0.18em] text-[#6ee7b7] truncate">
                    {hud.squadRadioBanner.speaker} · RADIO
                  </div>
                  <div className="text-[11px] font-semibold text-[#f3eee2] font-body leading-snug truncate">
                    {hud.squadRadioBanner.text}
                  </div>
                </div>
              </div>
            )}

            {/* Boss Encounter Bar with Colonel Vane Portrait & 3-Phase Indicator (Attached Image 8) */}
            {hud.bossName && hud.bossMaxHp > 0 && (
              <div
                data-testid="hud-boss-bar"
                className="w-full max-w-[260px] md:max-w-[340px] bg-[#0d0a0c]/92 border px-2 md:px-2.5 py-1 md:py-1.5 flex items-center gap-2"
                style={{ borderColor: cbPalette.boss }}
              >
                {isBundledLocalAssetPresent(ATTACHED_ASSETS.portraits.vane) && !bossImgFailed ? (
                  <img
                    src={ATTACHED_ASSETS.portraits.vane}
                    alt={hud.bossName}
                    onError={() => setBossImgFailed(true)}
                    className="w-7 h-8 md:w-8 md:h-9 object-cover object-top border shrink-0"
                    style={{ borderColor: cbPalette.boss }}
                  />
                ) : (
                  <div
                    data-testid="hud-boss-monogram"
                    className="w-7 h-8 md:w-8 md:h-9 border shrink-0 bg-gradient-to-b from-[#2b1214] to-[#0d0708] flex items-center justify-center font-cinzel text-[10px] font-bold tracking-wider"
                    style={{ borderColor: cbPalette.boss, color: cbPalette.boss }}
                  >
                    MV
                  </div>
                )}
                <div className="flex-1 min-w-0">
                  <div
                    className="flex justify-between text-[9px] md:text-[10px] font-bold tracking-[0.12em] uppercase"
                    style={{ color: cbPalette.boss }}
                  >
                    <span className="truncate">
                      {hud.bossName}
                      {hud.bossPhaseLabel ? ` · ${hud.bossPhaseLabel}` : ''}
                    </span>
                    <span className="tabular-nums shrink-0 ml-1">
                      {hud.bossHp} / {hud.bossMaxHp}
                    </span>
                  </div>
                  <div className="mt-1 h-1.5 md:h-2 bg-[#211314]">
                    <div
                      className="h-full"
                      style={{
                        width: `${Math.round((hud.bossHp / hud.bossMaxHp) * 100)}%`,
                        backgroundColor: cbPalette.boss,
                      }}
                    />
                  </div>
                </div>
              </div>
            )}

            {/* World Event / Toast Notification */}
            {(hud.worldEventBanner || hud.toastMessage) && (
              <div className="max-w-full px-2.5 md:px-3.5 py-0.5 md:py-1 bg-[#141a21]/92 border-l-2 border-[#e2b45d] text-[10px] md:text-[11px] font-semibold tracking-[0.1em] text-[#f2ead9] uppercase truncate">
                {hud.toastMessage || hud.worldEventBanner}
              </div>
            )}
          </div>
        ) : (
          <div className="flex-1" />
        )}

        {/* COLUMN 3 (RIGHT): UTILITY ICON CLUSTER & COMPACT TOGGLEABLE RADAR / MINIMAP */}
        <div
          data-testid="hud-top-right"
          className="shrink-0 flex flex-col items-end gap-1 md:gap-1.5"
        >
          <div className="flex items-center gap-1 md:gap-1.5 pointer-events-auto">
            {settings.guideBotEnabled && (
              <button
                type="button"
                data-testid="kavach-ask-guide-btn"
                data-kavach-status={hud.guideBot.status}
                data-voice-companion-phase={voiceCompanionPhase}
                tabIndex={-1}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  aiPointerIdRef.current = e.pointerId;
                  aiLongPressTriggeredRef.current = false;
                  if (aiHoldTimerRef.current !== null) {
                    window.clearTimeout(aiHoldTimerRef.current);
                  }
                  aiHoldTimerRef.current = window.setTimeout(() => {
                    aiLongPressTriggeredRef.current = true;
                    aiHoldTimerRef.current = null;
                    startHoldToTalkCompanion();
                  }, 450);
                }}
                onPointerUp={(e) => {
                  e.stopPropagation();
                  if (aiPointerIdRef.current !== null && e.pointerId !== aiPointerIdRef.current) return;
                  aiPointerIdRef.current = null;
                  if (aiHoldTimerRef.current !== null) {
                    window.clearTimeout(aiHoldTimerRef.current);
                    aiHoldTimerRef.current = null;
                  }
                  if (!aiLongPressTriggeredRef.current) {
                    onRequestGuide();
                  }
                }}
                onPointerCancel={(e) => {
                  if (aiPointerIdRef.current !== null && e.pointerId !== aiPointerIdRef.current) return;
                  aiPointerIdRef.current = null;
                  if (aiHoldTimerRef.current !== null) {
                    window.clearTimeout(aiHoldTimerRef.current);
                    aiHoldTimerRef.current = null;
                  }
                }}
                onClick={(e) => {
                  // Keyboard activation fallback (Enter/Space) when no pointerdown occurred
                  if (e.detail === 0) {
                    onRequestGuide();
                  }
                }}
                aria-label={`Ask KAVACH Tactical AI Guide — Tap for Objective or Hold for 1-on-1 Voice Conversation (${hud.guideBot.status.toUpperCase()})`}
                title={`Tap: Quick Guidance [K] · Hold: 1-on-1 AI Voice Companion`}
                className={`h-7 px-1.5 md:h-8 md:px-2.5 border text-[9px] md:text-[11px] font-bold tracking-[0.08em] uppercase flex items-center gap-1.5 cursor-pointer whitespace-nowrap touch-none select-none ${
                  voiceCompanionPhase === 'listening' || voiceCompanionPhase === 'greeting'
                    ? 'bg-[#09291e]/95 border-[#34d399] text-[#6ee7b7] ring-1 ring-[#34d399]'
                    : hud.guideBot.status === 'warning'
                      ? 'bg-[#2a1210]/92 border-amber-400 text-amber-200'
                      : hud.guideBot.status === 'speaking' || hud.guideBot.status === 'guidance'
                        ? 'bg-[#1a160c]/92 border-amber-400/80 text-amber-300'
                        : 'bg-[#0b0f14]/88 hover:bg-[#cfa253] hover:text-[#0b0e12] border-[#3a4654] text-[#e6e0d2]'
                }`}
              >
                {voiceCompanionPhase === 'listening' ? (
                  <Mic className="w-3.5 h-3.5 shrink-0 text-[#34d399]" aria-hidden="true" />
                ) : (
                  <svg
                    viewBox="0 0 20 20"
                    className={`w-3.5 h-3.5 shrink-0 ${
                      hud.guideBot.status === 'speaking' ? 'text-amber-300' : 'text-[#cfa253]'
                    }`}
                    fill="none"
                    aria-hidden="true"
                  >
                    <path
                      d="M10 2L17 5V10.5C17 14.3 14 17 10 18.2C6 17 3 14.3 3 10.5V5L10 2Z"
                      stroke="currentColor"
                      strokeWidth="1.5"
                    />
                    <circle cx="10" cy="10" r="2.2" fill="currentColor" />
                    <path d="M10 5.5V7.2M10 12.8V14.5M5.8 10H7.4M12.6 10H14.2" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
                  </svg>
                )}
                <span className="hidden lg:inline">
                  {voiceCompanionPhase === 'listening' ? 'LISTENING' : 'KAVACH'}
                </span>
                <span className="hidden xl:inline text-[9px] px-1 py-0.5 bg-black/55 border border-amber-400/35 text-amber-300/95 leading-none">
                  {voiceCompanionPhase === 'idle' ? hud.guideBot.status.toUpperCase() : voiceCompanionPhase.toUpperCase()}
                </span>
                <span className="lg:hidden">{voiceCompanionPhase === 'listening' ? 'MIC' : 'AI'}</span>
                {(hud.guideBot.voiceStatus === 'speaking' || voiceCompanionPhase === 'listening') && (
                  <span
                    data-testid="kavach-speaking-bars"
                    className="inline-flex items-end gap-[2px] h-3 shrink-0"
                    aria-hidden="true"
                  >
                    <span className="w-[2px] h-1.5 bg-amber-400" />
                    <span className="w-[2px] h-3 bg-amber-300" />
                    <span className="w-[2px] h-2 bg-amber-400" />
                  </span>
                )}
              </button>
            )}

            <button
              type="button"
              tabIndex={-1}
              {...instantButtonEvents(onToggleCamera)}
              aria-label={`Switch Camera Perspective (Current ${hud.cameraMode.toUpperCase()})`}
              title="Switch FPS / TPS [V]"
              className="h-7 px-1.5 md:h-8 md:px-2.5 bg-[#0b0f14]/88 hover:bg-[#cfa253] hover:text-[#0b0e12] border border-[#3a4654] text-[9px] md:text-[11px] font-bold tracking-[0.1em] uppercase text-[#e6e0d2] flex items-center gap-1 cursor-pointer whitespace-nowrap touch-none"
            >
              <Camera className="w-3.5 h-3.5 shrink-0" />
              <span>{hud.cameraMode.toUpperCase()}</span>
            </button>

            <button
              type="button"
              tabIndex={-1}
              {...instantButtonEvents(onOpenMap)}
              aria-label="Open Tactical World Map"
              title="World Map & Fast Travel [Tab]"
              className="w-7 h-7 md:w-8 md:h-8 bg-[#0b0f14]/88 hover:bg-[#cfa253] hover:text-[#0b0e12] border border-[#3a4654] text-[#e6e0d2] flex items-center justify-center cursor-pointer touch-none"
            >
              <MapIcon className="w-3.5 h-3.5 md:w-4 md:h-4" />
            </button>

            <button
              type="button"
              data-testid="tactical-drawer-toggle"
              tabIndex={-1}
              {...instantButtonEvents(() => setTacticalDrawerOpen((prev) => !prev))}
              aria-label={tacticalDrawerOpen ? 'Close Tactical Drawer' : 'Open Tactical Drawer'}
              aria-expanded={tacticalDrawerOpen}
              title="Tactical Utility Drawer (Optic, Radar, Camp, Audio)"
              className={`h-7 px-1.5 md:h-8 md:px-2 border text-[9px] md:text-[10px] font-bold tracking-[0.08em] uppercase flex items-center gap-1 cursor-pointer whitespace-nowrap touch-none ${
                tacticalDrawerOpen
                  ? 'bg-[#cfa253] text-[#090d11] border-[#f0cf88]'
                  : 'bg-[#0b0f14]/88 hover:bg-[#cfa253] hover:text-[#0b0e12] border-[#3a4654] text-[#e6e0d2]'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden lg:inline">TACTICAL</span>
            </button>

            <button
              type="button"
              tabIndex={-1}
              {...instantButtonEvents(onPause)}
              aria-label="Pause Game"
              title="Pause [P / Esc]"
              className="w-7 h-7 md:w-8 md:h-8 bg-[#0b0f14]/88 hover:bg-[#cfa253] hover:text-[#0b0e12] border border-[#3a4654] text-[#e6e0d2] flex items-center justify-center cursor-pointer touch-none"
            >
              <Pause className="w-3.5 h-3.5 md:w-4 md:h-4" />
            </button>
          </div>

          {tacticalDrawerOpen && (
            <div
              data-testid="tactical-drawer-panel"
              className="pointer-events-auto flex flex-wrap items-center justify-end gap-1.5 px-2 py-1.5 bg-[#0b1016]/94 border border-[#3b4858] shadow-[0_8px_22px_rgba(0,0,0,0.75)]"
            >
              {onCycleVisionMode && (
                <button
                  type="button"
                  data-testid="vision-mode-btn"
                  tabIndex={-1}
                  {...instantButtonEvents(() => {
                    onCycleVisionMode();
                    setTacticalDrawerOpen(false);
                  })}
                  aria-label={`Cycle Tactical Flashlight / Night Vision (Current ${(hud.visionMode ?? 'off').toUpperCase()})`}
                  title="Cycle Tactical Flashlight / Night Vision [F]"
                  className={`h-7 px-2 border text-[9px] md:text-[10px] font-bold tracking-[0.08em] uppercase flex items-center gap-1 cursor-pointer whitespace-nowrap touch-none ${
                    hud.visionMode === 'nvg'
                      ? 'bg-[#082414]/92 border-[#34d399] text-[#6ee7b7]'
                      : hud.visionMode === 'flashlight'
                        ? 'bg-[#262010]/92 border-[#f5c84c] text-[#fde68a]'
                        : 'bg-[#121922] hover:bg-[#cfa253] hover:text-[#0b0e12] border-[#3a4654] text-[#e6e0d2]'
                  }`}
                >
                  <span>
                    {hud.visionMode === 'nvg'
                      ? 'NVG'
                      : hud.visionMode === 'flashlight'
                        ? 'LIGHT'
                        : 'OPTIC'}
                  </span>
                </button>
              )}

              {!isImmersive && !isMinimal && (
                <button
                  type="button"
                  data-testid="toggle-mobile-radar-btn"
                  tabIndex={-1}
                  {...instantButtonEvents(() => {
                    toggleMobileRadar();
                    setTacticalDrawerOpen(false);
                  })}
                  aria-label={mobileRadarOpen ? 'Hide Corner Radar' : 'Show Corner Radar'}
                  aria-pressed={mobileRadarOpen}
                  title="Toggle Corner Radar"
                  className={`h-7 px-2 border text-[9px] font-bold uppercase tracking-[0.08em] flex items-center gap-1 cursor-pointer touch-none ${
                    mobileRadarOpen
                      ? 'bg-[#17232d]/92 border-[#cfa253] text-[#cfa253]'
                      : 'bg-[#121922] border-[#3a4654] text-[#9aa6b2]'
                  }`}
                >
                  <Radar className="w-3.5 h-3.5 shrink-0" />
                  <span>RADAR</span>
                </button>
              )}

              <button
                type="button"
                tabIndex={-1}
                {...instantButtonEvents(() => {
                  setTacticalDrawerOpen(false);
                  onOpenCamp();
                })}
                aria-label="Open Camp & Squad Hub"
                title="Camp, Squad & Loadout"
                className="h-7 px-2 bg-[#121922] hover:bg-[#cfa253] hover:text-[#0b0e12] border border-[#3a4654] text-[#e6e0d2] text-[9px] font-bold uppercase tracking-[0.08em] flex items-center gap-1 cursor-pointer touch-none"
              >
                <Tent className="w-3.5 h-3.5 shrink-0" />
                <span>CAMP</span>
              </button>

              <button
                type="button"
                tabIndex={-1}
                {...instantButtonEvents(() => {
                  onToggleMute();
                  setTacticalDrawerOpen(false);
                })}
                aria-label={settings.muted ? 'Unmute Audio' : 'Mute Audio'}
                title="Mute [M]"
                className="h-7 px-2 bg-[#121922] hover:bg-[#cfa253] hover:text-[#0b0e12] border border-[#3a4654] text-[#e6e0d2] text-[9px] font-bold uppercase tracking-[0.08em] flex items-center gap-1 cursor-pointer touch-none"
              >
                {settings.muted ? (
                  <VolumeX className="w-3.5 h-3.5 shrink-0 text-[#e06558]" />
                ) : (
                  <Volume2 className="w-3.5 h-3.5 shrink-0" />
                )}
                <span>{settings.muted ? 'MUTED' : 'AUDIO'}</span>
              </button>
            </div>
          )}

          {!settings.mobileControlsEnabled && onRestoreTouchControls && (
            <button
              type="button"
              data-testid="btn-restore-touch-controls"
              tabIndex={-1}
              {...instantButtonEvents(onRestoreTouchControls)}
              aria-label="Restore Touch Controls"
              title="Restore Mobile Virtual Joystick & Touch Buttons"
              className="pointer-events-auto h-6 px-2 bg-[#0e261c]/94 hover:bg-[#34d399] hover:text-[#080d11] border border-[#34d399] text-[#6ee7b7] text-[9px] font-bold tracking-[0.08em] uppercase flex items-center gap-1 cursor-pointer whitespace-nowrap touch-manipulation shadow-[0_0_8px_rgba(52,211,153,0.28)]"
            >
              <span>Restore Touch Controls</span>
            </button>
          )}

          {/* Live Tactical Corner Minimap — 76x76 compact corner radar on mobile (toggleable), 112x112 on desktop */}
          {!isImmersive && !isMinimal && (
            <button
              type="button"
              data-testid="hud-minimap"
              tabIndex={-1}
              {...instantButtonEvents(onOpenMap)}
              title="Click or press [M] to open Full Tactical Sector Map"
              className={`bg-[#090d12]/88 hover:border-[#cfa253] border touch-none ${
                hud.guideBot.compassPulseTimer > 0
                  ? 'border-amber-400 ring-1 ring-amber-400/75'
                  : 'border-[#3c4856]'
              } ${
                isCompactMobile ? 'p-0.5' : 'p-0.5 md:p-1'
              } ${
                isCompactMobile
                  ? mobileRadarOpen
                    ? 'block'
                    : 'hidden'
                  : mobileRadarOpen
                    ? 'block'
                    : 'hidden md:block'
              } pointer-events-auto cursor-pointer text-left`}
            >
              {(() => {
                const playerPct = worldToMapPercent(hud.playerX, hud.playerZ);
                const kodaEnt = hud.minimapEntities.find((ent) => ent.type === 'koda');
                const objEnt = hud.minimapEntities.find((ent) => ent.type === 'objective');
                const activeMission = MISSIONS.find((m) => m.id === hud.missionId) ?? MISSIONS[0];
                const objTarget = objEnt
                  ? { x: objEnt.x, z: objEnt.z }
                  : activeMission.targetPos;
                const objPct = worldToMapPercent(objTarget.x, objTarget.z);
                const customWpPct = hud.customWaypoint
                  ? worldToMapPercent(hud.customWaypoint.x, hud.customWaypoint.z)
                  : null;
                const bridgePct = worldToMapPercent(
                  MISTFALL_BRIDGE_DECK.centerX,
                  MISTFALL_BRIDGE_DECK.centerZ,
                );
                const miniRiverPts = Array.from({ length: 13 }, (_, idx) => {
                  const wz = -WORLD_PLAYABLE_RADIUS + (idx / 12) * (WORLD_PLAYABLE_RADIUS * 2);
                  const pt = worldToMapPercent(riverCenterX(wz), wz);
                  return `${pt.leftPct.toFixed(1)},${pt.topPct.toFixed(1)}`;
                }).join(' ');
                const kodaPct = kodaEnt ? worldToMapPercent(kodaEnt.x, kodaEnt.z) : null;
                const playerDeg = Math.round((-hud.playerYaw * 180) / Math.PI);

                return (
                  <div
                    className={`relative overflow-hidden bg-[#0a0e13] ${
                      isCompactMobile ? 'w-[76px] h-[76px]' : 'w-[76px] h-[76px] md:w-[112px] md:h-[112px]'
                    }`}
                    aria-label="Tactical Minimap"
                  >
                    {/* Cropped inner terrain layer (scale(1.12)) so outer bezel does not double-frame radar */}
                    <div
                      data-testid="minimap-cropped-terrain"
                      className="relative w-full h-full"
                      style={{ transform: 'scale(1.12)', transformOrigin: 'center center' }}
                    >
                      {isBundledLocalAssetPresent(ATTACHED_ASSETS.worldMap) ? (
                        <img
                          src={ATTACHED_ASSETS.worldMap}
                          alt="Tactical Sector Map"
                          referrerPolicy="no-referrer"
                          decoding="async"
                          className="w-full h-full object-cover block select-none pointer-events-none"
                        />
                      ) : (
                        <svg viewBox={`0 0 ${mapSize} ${mapSize}`} className="w-full h-full block">
                          <rect x="0" y="0" width={mapSize} height={mapSize} fill="#0a0e13" />
                          <circle cx={mapHalf} cy={mapHalf} r={mapHalf * 0.42} fill="none" stroke="#243a49" strokeWidth="0.8" />
                          <circle cx={mapHalf} cy={mapHalf} r={mapHalf * 0.78} fill="none" stroke="#1e313e" strokeWidth="0.8" />
                        </svg>
                      )}

                      {/* Subtle vector overlay aligned to 6%..94% world coordinates */}
                      <svg
                        viewBox="0 0 100 100"
                        className="absolute inset-0 w-full h-full pointer-events-none"
                        aria-hidden="true"
                      >
                        <g data-testid="minimap-river-bridge-layer" opacity="0.26">
                          <polyline
                            points={miniRiverPts}
                            fill="none"
                            stroke="#38bdf8"
                            strokeWidth="1.2"
                            strokeLinecap="round"
                          />
                          <rect
                            x={bridgePct.leftPct - 2.1}
                            y={bridgePct.topPct - 1.1}
                            width="4.2"
                            height="2.2"
                            fill="#c28e50"
                            stroke="#f5d99b"
                            strokeWidth="0.4"
                          />
                        </g>

                        {RESTRICTED_ZONES.map((zone) => {
                          const unlocked = zone.isUnlocked(
                            hud.missionId,
                            hud.completedMissions,
                            hud.completedMissions.length >= MISSIONS.length,
                          );
                          if (unlocked) return null;
                          const zPt = worldToMapPercent(zone.x, zone.z);
                          const radiusPct = (zone.radius / (WORLD_PLAYABLE_RADIUS * 2)) * 88;
                          return (
                            <circle
                              key={`mini-rz-${zone.id}`}
                              cx={zPt.leftPct}
                              cy={zPt.topPct}
                              r={radiusPct}
                              fill="rgba(239,68,68,0.14)"
                              stroke="#f87171"
                              strokeWidth="0.8"
                              strokeDasharray="1.8 1.5"
                            />
                          );
                        })}

                        {hud.minimapEntities.map((ent) => {
                          if (ent.type === 'koda' || ent.type === 'objective') return null;
                          const ePt = worldToMapPercent(ent.x, ent.z);
                          if (ent.type === 'boss') {
                            return (
                              <polygon
                                key={ent.id}
                                points={`${ePt.leftPct},${ePt.topPct - 3.2} ${ePt.leftPct + 2.8},${ePt.topPct + 2.4} ${ePt.leftPct - 2.8},${ePt.topPct + 2.4}`}
                                fill={cbPalette.boss}
                                stroke="#ffffff"
                                strokeWidth="0.6"
                              />
                            );
                          }
                          if (ent.type === 'enemy') {
                            return (
                              <polygon
                                key={ent.id}
                                points={`${ePt.leftPct},${ePt.topPct - 2.2} ${ePt.leftPct + 2.0},${ePt.topPct + 1.8} ${ePt.leftPct - 2.0},${ePt.topPct + 1.8}`}
                                fill={cbPalette.enemy}
                              />
                            );
                          }
                          if (ent.type === 'squad') {
                            return (
                              <rect
                                key={ent.id}
                                x={ePt.leftPct - 1.4}
                                y={ePt.topPct - 1.4}
                                width="2.8"
                                height="2.8"
                                fill={cbPalette.ally}
                              />
                            );
                          }
                          return (
                            <circle
                              key={ent.id}
                              cx={ePt.leftPct}
                              cy={ePt.topPct}
                              r="1.6"
                              fill={ent.type === 'intel' ? cbPalette.intel : cbPalette.vehicle}
                            />
                          );
                        })}
                      </svg>

                      {/* Active Objective Beacon */}
                      <div
                        data-testid="minimap-objective-beacon"
                        className="absolute pointer-events-none"
                        style={{
                          left: `${objPct.leftPct}%`,
                          top: `${objPct.topPct}%`,
                          transform: 'translate(-50%, -50%)',
                        }}
                      >
                        <div
                          className="w-2.5 h-2.5 rotate-45 border-[1.5px] bg-[#090d12]/70"
                          style={{
                            borderColor: cbPalette.objective,
                            boxShadow: hud.guideBot.compassPulseTimer > 0 ? '0 0 8px rgba(245,158,11,0.95)' : '0 0 4px rgba(0,0,0,0.9)',
                          }}
                        />
                      </div>

                      {/* Custom Waypoint Pin */}
                      {customWpPct && (
                        <div
                          data-testid="minimap-custom-waypoint"
                          className="absolute pointer-events-none"
                          style={{
                            left: `${customWpPct.leftPct}%`,
                            top: `${customWpPct.topPct}%`,
                            transform: 'translate(-50%, -50%)',
                          }}
                        >
                          <div className="w-2.5 h-2.5 rotate-45 bg-[#f5c84c] border border-[#090d12] shadow-[0_0_6px_rgba(245,200,76,0.9)]" />
                        </div>
                      )}

                      {/* Koda Gold Dot */}
                      {kodaPct && (
                        <div
                          data-testid="minimap-koda-dot"
                          className="absolute pointer-events-none"
                          style={{
                            left: `${kodaPct.leftPct}%`,
                            top: `${kodaPct.topPct}%`,
                            transform: 'translate(-50%, -50%)',
                          }}
                        >
                          <div
                            className="w-2 h-2 rounded-full border border-[#090d12]"
                            style={{
                              backgroundColor: cbPalette.koda,
                              boxShadow: '0 0 4px rgba(245,158,11,0.9)',
                            }}
                          />
                        </div>
                      )}

                      {/* Live Player Directional Arrow */}
                      <div
                        data-testid="minimap-player-arrow"
                        className="absolute pointer-events-none"
                        style={{
                          left: `${playerPct.leftPct}%`,
                          top: `${playerPct.topPct}%`,
                          transform: `translate(-50%, -50%) rotate(${playerDeg}deg)`,
                        }}
                      >
                        <svg viewBox="0 0 16 16" className="w-3.5 h-3.5" aria-hidden="true">
                          <polygon points="8,1.5 13,13.5 8,10.2 3,13.5" fill="#ffffff" stroke="#080b0e" strokeWidth="1.2" />
                        </svg>
                      </div>
                    </div>

                    {/* Crisp North Indicator */}
                    <span className="absolute top-0.5 left-1/2 -translate-x-1/2 px-1 bg-[#080c11]/80 text-[7px] font-extrabold tracking-widest text-[#f5c84c] leading-tight pointer-events-none">
                      N
                    </span>
                  </div>
                );
              })()}
              <div
                className={`${
                  isCompactMobile ? 'hidden' : 'hidden md:flex'
                } justify-between px-1 pt-0.5 text-[9px] tracking-wider uppercase text-[#8f9aa6] tabular-nums`}
              >
                <span>INTEL {hud.intelFound}/{hud.totalIntel}</span>
                <span>MAP [M]</span>
              </div>
            </button>
          )}

          {/* TOP-RIGHT MILITARY TACTICAL KILL-FEED (fades out after 3.5s) */}
          {hud.killFeed && hud.killFeed.length > 0 && (
            <div
              data-testid="tactical-kill-feed"
              className="flex flex-col items-end gap-1 pointer-events-none max-w-[230px] md:max-w-[300px]"
            >
              {hud.killFeed.map((kf) => (
                <div
                  key={kf.id}
                  className={`px-2 py-0.5 bg-[#080c11]/92 border-r-2 text-[9px] md:text-[10px] font-bold uppercase tracking-wider truncate ${
                    kf.isHeadshot
                      ? 'border-[#ffd600] text-[#ffe57f]'
                      : 'border-[#cfa253] text-[#e6e0d2]'
                  }`}
                >
                  {kf.killer}
                  {kf.isHeadshot ? ' [HEADSHOT]' : ''} → {kf.victim}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* CONTEXTUAL INTERACTION PROMPT & SLEEK BLACK KAVACH / BENGALI COMMS SUBTITLE BOX */}
      <div
        data-testid="interact-prompt-stack"
        className={`fixed left-1/2 -translate-x-1/2 z-[35] pointer-events-none flex flex-col items-center gap-3 bottom-[calc(54px+env(safe-area-inset-bottom,0px))] ${
          isCompactMobile
            ? 'max-w-[36vw] md:max-w-[42vw]'
            : 'md:bottom-[136px] lg:bottom-[136px] max-w-[44vw] md:max-w-[54vw] lg:w-auto lg:max-w-xl'
        }`}
      >
        {hud.interactPrompt && (
          <button
            type="button"
            data-testid="interact-prompt-btn"
            tabIndex={-1}
            onPointerDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
              e.currentTarget.blur();
              onInteract();
            }}
            className={`pointer-events-auto flex items-center gap-2 bg-[#0b1015]/92 hover:bg-[#1a2430] border border-[#cfa253] text-left cursor-pointer max-w-full touch-none ${
              isCompactMobile ? 'px-2 py-0.5' : 'px-2.5 py-1 lg:px-4 lg:py-2'
            }`}
          >
            <span className={`bg-[#cfa253] text-[#090d11] font-bold shrink-0 ${isCompactMobile ? 'px-1 py-0.5 text-[9px]' : 'px-1 py-0.5 text-[10px] lg:px-1.5 lg:text-xs'}`}>E</span>
            <div className="min-w-0">
              <div className={`font-bold tracking-[0.12em] uppercase text-[#f0eae0] truncate ${isCompactMobile ? 'text-[9px]' : 'text-[10px] lg:text-xs'}`}>
                {hud.interactPrompt.label}
              </div>
              {hud.interactPrompt.sublabel && (
                <div className={`text-[#aeb7c1] truncate ${isCompactMobile ? 'text-[8px]' : 'text-[9px] lg:text-[10px]'}`}>{hud.interactPrompt.sublabel}</div>
              )}
            </div>
          </button>
        )}

        {hud.nearbyVehicleRepair && !hud.vehicle.active && (
          <button
            type="button"
            tabIndex={-1}
            onPointerDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
              e.currentTarget.blur();
              onReloadOrRepair();
            }}
            className="pointer-events-auto flex items-center gap-2 px-3 py-1 bg-[#0b1015]/90 border border-[#55d49a] text-[11px] font-semibold uppercase tracking-wider text-[#8be8ba] cursor-pointer touch-none"
          >
            <Wrench className="w-3.5 h-3.5" />
            <span>[R] Repair {hud.nearbyVehicleRepair.name} ({hud.nearbyVehicleRepair.hp}/{hud.nearbyVehicleRepair.maxHp})</span>
          </button>
        )}

        {settings.subtitlesEnabled && (hud.guideBot.activeMessage || hud.activeSubtitle) && (() => {
          const guideMsg = hud.guideBot.enabled ? hud.guideBot.activeMessage : null;
          const isWarning =
            guideMsg !== null &&
            (guideMsg.kind === 'friendly_fire' ||
              guideMsg.kind === 'locked_zone' ||
              guideMsg.kind === 'wrong_way');
          const speakerLabel = guideMsg ? guideMsg.speaker : hud.activeSubtitle!.speaker;
          const displayText = guideMsg
            ? settings.subtitleLanguage === 'en'
              ? guideMsg.enText
              : guideMsg.bnText
            : hud.activeSubtitle!.text;

          return (
            <div
              data-testid="kavach-comms-box"
              style={{ backgroundColor: `rgba(0, 0, 0, ${Math.max(0.85, settings.subtitleBgOpacity ?? 0.9)})` }}
              className={`pointer-events-none w-full text-left border shadow-lg ${
                isWarning ? 'border-amber-400/80' : 'border-amber-400/35'
              } ${
                isCompactMobile
                  ? 'px-2.5 py-1.5 leading-snug'
                  : 'px-2.5 py-1.5 lg:px-4 lg:py-2.5 lg:max-w-xl'
              }`}
            >
              <div className="flex items-center justify-between gap-2 mb-0.5">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span
                    className={`font-bold uppercase tracking-[0.14em] truncate ${
                      isWarning ? 'text-amber-300' : 'text-amber-400'
                    } ${isCompactMobile ? 'text-[9px]' : 'text-[9px] lg:text-[11px]'}`}
                  >
                    {speakerLabel}
                  </span>
                  {hud.guideBot.voiceStatus === 'speaking' && (
                    <span className="inline-flex items-end gap-0.5 h-2.5 shrink-0" aria-hidden="true">
                      <span className="w-0.5 h-1.5 bg-amber-400" />
                      <span className="w-0.5 h-2.5 bg-amber-300" />
                      <span className="w-0.5 h-1 bg-amber-400" />
                    </span>
                  )}
                </div>
                {guideMsg && (
                  <span className="text-[8px] lg:text-[9px] uppercase tracking-[0.14em] text-amber-200/75 shrink-0">
                    {isWarning ? 'ALERT' : 'GUIDE'}
                  </span>
                )}
              </div>
              <p
                className={`font-body text-white leading-snug ${
                  isCompactMobile
                    ? settings.subtitleSize === 'large'
                      ? 'text-[11px] line-clamp-3'
                      : 'text-[10px] line-clamp-3'
                    : settings.subtitleSize === 'large'
                      ? 'text-[11px] lg:text-base line-clamp-3 lg:line-clamp-none'
                      : settings.subtitleSize === 'small'
                        ? 'text-[10px] lg:text-xs line-clamp-3 lg:line-clamp-none'
                        : 'text-[10.5px] lg:text-sm line-clamp-3 lg:line-clamp-none'
                }`}
              >
                {displayText}
              </p>
            </div>
          );
        })()}
      </div>

      {/* BOTTOM-RIGHT WEAPON / AMMO / VEHICLE STATUS CLUSTER */}
      {!isImmersive && (
        <div
          data-testid="hud-weapon-panel"
          className={`fixed z-20 ${
            settings.mobileControlsEnabled
              ? `bottom-2 ${settings.leftHanded ? 'left-2' : 'right-2'}`
              : 'bottom-2 sm:bottom-4 right-2 sm:right-4'
          } flex flex-col items-end gap-1.5`}
        >
          {hud.vehicle.active ? (
            <div className="bg-[#0b0f14]/90 border-r-2 border-[#7db4d9] px-3 sm:px-4 py-1.5 sm:py-2.5 text-right min-w-[160px] sm:min-w-[200px]">
              <div className="text-[10px] uppercase tracking-[0.16em] text-[#7db4d9] font-bold">
                {hud.vehicle.name}
              </div>
              <div className="flex items-baseline justify-end gap-3 mt-0.5">
                <div>
                  <span className="text-lg sm:text-2xl font-bold tabular-nums text-[#f2ede2]">{hud.vehicle.speedKmh}</span>
                  <span className="text-[10px] text-[#98a3ae] ml-1">KM/H</span>
                </div>
                {hud.vehicle.type === 'helicopter' && (
                  <div>
                    <span className="text-base sm:text-lg font-bold tabular-nums text-[#cfa253]">{hud.vehicle.altitude}</span>
                    <span className="text-[10px] text-[#98a3ae] ml-1">M ALT</span>
                  </div>
                )}
              </div>
              <div className="mt-1 h-1.5 w-full bg-[#1a222b]">
                <div
                  className="h-full bg-[#5ec996]"
                  style={{ width: `${Math.round((hud.vehicle.hp / Math.max(1, hud.vehicle.maxHp)) * 100)}%` }}
                />
              </div>
              <div className="mt-1 text-[10px] text-[#a5b0bb] uppercase tracking-wider">
                {hud.vehicle.type === 'helicopter'
                  ? settings.mobileControlsEnabled
                    ? 'ASCEND / DESCEND · E EXIT'
                    : 'SPACE LIFT · C DESCEND · E EXIT'
                  : 'WASD DRIVE · E EXIT'}
              </div>
            </div>
          ) : (
            <div className="bg-[#0b0f14]/88 border-r-2 border-[#cfa253] px-2.5 sm:px-3.5 py-1.5 sm:py-2 text-right">
              <div className="flex items-baseline justify-end gap-2">
                <span className="text-lg sm:text-2xl font-bold tabular-nums text-[#f2ede2] hud-text-shadow leading-none">
                  {hud.reloading ? 'RLD' : hud.ammoInMag}
                </span>
                <span className="text-xs tabular-nums text-[#96a1ac]">/ {hud.reserveAmmo}</span>
              </div>
              <div className="text-[10px] sm:text-[11px] font-bold tracking-[0.14em] uppercase text-[#e2b45d] mt-0.5">
                {hud.weaponName}
              </div>
              {!settings.mobileControlsEnabled && (
                <div className="hidden md:block text-[10px] text-[#9aa5b0]">{hud.weaponRole}</div>
              )}

              {/* Desktop Weapon Quick Slots 1-4 (Hidden when mobile touch HUD or compact <768px viewport is active) */}
              {!isMinimal && !settings.mobileControlsEnabled && (
                <div className="hidden md:flex mt-2 items-center gap-1 pointer-events-auto">
                  {hud.weaponsSummary.map((ws, idx) => (
                    <button
                      key={ws.id}
                      type="button"
                      tabIndex={-1}
                      onPointerDown={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        e.currentTarget.blur();
                        onSelectWeapon(ws.id);
                      }}
                      className={`px-2 py-1 text-[10px] font-bold uppercase tracking-wider border cursor-pointer touch-none ${
                        hud.weaponId === ws.id
                          ? 'bg-[#cfa253] text-[#090d11] border-[#f0cf88]'
                          : 'bg-[#141c24] text-[#b8c0c8] border-[#2d3844] hover:border-[#cfa253]/60'
                      }`}
                    >
                      [{idx + 1}] {ws.name}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* MOBILE BOTTOM-CENTER COMPACT WEAPON QUICK SLOTS [1]-[4] (CRISP NON-TRUNCATING TAGS) */}
      {!isImmersive && !isMinimal && !hud.vehicle.active && (
        <div
          data-testid="mobile-weapon-bar"
          className={`${
            settings.mobileControlsEnabled ? 'flex' : 'flex md:hidden'
          } fixed bottom-2 left-1/2 -translate-x-1/2 z-30 items-center gap-1 pointer-events-auto max-w-[56vw]`}
          style={{ paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}
        >
          {hud.weaponsSummary.map((ws, idx) => (
            <button
              key={ws.id}
              type="button"
              tabIndex={-1}
              onPointerDown={(e) => {
                e.preventDefault();
                e.stopPropagation();
                e.currentTarget.blur();
                onSelectWeapon(ws.id);
              }}
              aria-label={`Select Weapon ${idx + 1}: ${ws.name}`}
              className={`px-2 py-1 text-[9px] font-bold uppercase tracking-wide border cursor-pointer whitespace-nowrap touch-none ${
                hud.weaponId === ws.id
                  ? 'bg-[#cfa253] text-[#090d11] border-[#f0cf88]'
                  : 'bg-[#0e151d]/92 text-[#d2dae2] border-[#2d3844]'
              }`}
            >
              {idx + 1} {MOBILE_WEAPON_TAGS[ws.id]}
            </button>
          ))}
        </div>
      )}

      {/* INTERACTIVE CUSTOMIZE HUD LAYOUT TOOLBAR (DRAG & SCALE CONTROLS LIVE) */}
      {hudEditMode && (
        <div
          data-testid="hud-layout-editor"
          className="fixed top-2 left-1/2 -translate-x-1/2 z-[55] pointer-events-auto bg-[#070b10]/96 border-2 border-[#cfa253] px-3 py-2 sm:px-4 sm:py-2.5 max-w-[94vw] shadow-2xl"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 sm:gap-4">
            <div className="flex items-center gap-1.5 text-[10px] sm:text-xs font-bold uppercase tracking-[0.14em] text-[#e6be70]">
              <Move className="w-3.5 h-3.5 shrink-0" />
              <span>CUSTOMIZE HUD · DRAG JOYSTICK, FIRE &amp; CLUSTER</span>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                data-testid="hud-layout-reset-btn"
                {...instantButtonEvents(() => onUpdateHudLayout?.({ ...DEFAULT_HUD_LAYOUT }))}
                className="flex items-center gap-1 px-2.5 py-1 bg-[#18212b] hover:bg-[#253342] border border-[#3a4858] text-[10px] font-bold uppercase tracking-wider text-[#e6e0d2] cursor-pointer touch-none"
              >
                <RotateCcw className="w-3 h-3" /> Reset Default
              </button>
              <button
                type="button"
                data-testid="hud-layout-done-btn"
                {...instantButtonEvents(() => onExitHudEditMode?.())}
                className="flex items-center gap-1 px-3 py-1 bg-[#cfa253] hover:bg-[#e5b865] text-[#090d11] text-[10px] font-bold uppercase tracking-wider cursor-pointer touch-none"
              >
                <Check className="w-3 h-3" /> Save &amp; Done
              </button>
            </div>
          </div>
          <div className="mt-2 grid grid-cols-3 gap-2.5 text-[9px] sm:text-[10px] uppercase tracking-wider text-[#c9d2dc]">
            <label className="flex flex-col gap-0.5">
              <span>Stick {Math.round(hudLayout.joystickScale * 100)}%</span>
              <input
                type="range"
                min="0.75"
                max="1.35"
                step="0.05"
                value={hudLayout.joystickScale}
                onChange={(e) => patchHudLayout({ joystickScale: parseFloat(e.target.value) })}
                className="w-full accent-[#cfa253]"
              />
            </label>
            <label className="flex flex-col gap-0.5">
              <span>Fire {Math.round(hudLayout.fireScale * 100)}%</span>
              <input
                type="range"
                min="0.8"
                max="1.35"
                step="0.05"
                value={hudLayout.fireScale}
                onChange={(e) => patchHudLayout({ fireScale: parseFloat(e.target.value) })}
                className="w-full accent-[#cfa253]"
              />
            </label>
            <label className="flex flex-col gap-0.5">
              <span>Icons {Math.round(hudLayout.clusterScale * 100)}%</span>
              <input
                type="range"
                min="0.75"
                max="1.35"
                step="0.05"
                value={hudLayout.clusterScale}
                onChange={(e) => patchHudLayout({ clusterScale: parseFloat(e.target.value) })}
                className="w-full accent-[#cfa253]"
              />
            </label>
          </div>
        </div>
      )}

      {/* Background Touch Look Area (z-[15] strictly underneath ALL z-20/z-30 HUD buttons so controls are never swallowed) */}
      {(settings.mobileControlsEnabled || hudEditMode) && !hudEditMode && (
        <div
          ref={lookPadElRef}
          data-testid="mobile-look-pad"
          className={`fixed top-16 bottom-24 ${settings.leftHanded ? 'left-0 w-1/2' : 'right-0 w-1/2'} z-[15] pointer-events-auto touch-none`}
          onPointerDown={(e) => {
            const targetEl = e.target as HTMLElement | null;
            if (targetEl?.closest?.('button, a, [role="button"], input, select, textarea')) return;
            if (lookLastRef.current) return;
            try {
              e.currentTarget.setPointerCapture?.(e.pointerId);
            } catch {
              // ignore synthetic pointer errors
            }
            lookLastRef.current = { x: e.clientX, y: e.clientY, id: e.pointerId };
          }}
          onPointerMove={(e) => {
            const tracked = lookLastRef.current;
            if (!tracked || e.pointerId !== tracked.id) return;
            onLookDelta((e.clientX - tracked.x) * 1.4, (e.clientY - tracked.y) * 1.4);
            lookLastRef.current = { x: e.clientX, y: e.clientY, id: e.pointerId };
          }}
          onPointerUp={(e) => {
            if (lookLastRef.current && e.pointerId === lookLastRef.current.id) {
              lookLastRef.current = null;
            }
          }}
          onPointerCancel={(e) => {
            if (lookLastRef.current && e.pointerId === lookLastRef.current.id) {
              lookLastRef.current = null;
            }
          }}
          onLostPointerCapture={(e) => {
            if (lookLastRef.current && e.pointerId === lookLastRef.current.id) {
              lookLastRef.current = null;
            }
          }}
        />
      )}

      {/* V9 ERGONOMIC MOBILE TOUCH CONTROLS: INWARD JOYSTICK + ENLARGED BLACK FIRE + RAINBOW-ON-BLACK ICON BUTTONS */}
      {(settings.mobileControlsEnabled || hudEditMode) && (
        <div className="fixed inset-0 pointer-events-none z-30" data-testid="mobile-touch-controls">

          {/* INWARD ERGONOMIC VIRTUAL MOVEMENT JOYSTICK (shifted inward from bottom-left corner for natural thumb arc) */}
          <div
            ref={joystickElRef}
            data-testid="mobile-joystick"
            style={{
              ...(settings.leftHanded
                ? { right: `calc(clamp(3.25rem, 8vw, 5.25rem) - ${hudLayout.joystickOffsetX}px)` }
                : { left: `calc(clamp(3.25rem, 8vw, 5.25rem) + ${hudLayout.joystickOffsetX}px)` }),
              bottom: `calc(clamp(2.25rem, 9vh, 3.75rem) - ${hudLayout.joystickOffsetY}px)`,
              transform: `scale(${btnScale * hudLayout.joystickScale})`,
              transformOrigin: settings.leftHanded ? 'bottom right' : 'bottom left',
              opacity: hudEditMode ? 1 : (settings.mobileButtonOpacity ?? 0.92),
            }}
            className={`fixed w-28 h-28 rounded-full bg-black/80 border-2 ${
              hudEditMode
                ? 'border-dashed border-[#cfa253] ring-2 ring-[#cfa253]/60 cursor-move'
                : 'border-white/25 shadow-[0_8px_22px_rgba(0,0,0,0.85)]'
            } pointer-events-auto touch-none flex items-center justify-center`}
            onPointerDown={(e) => {
              if (hudEditMode) {
                startLayoutDrag('joystick', e);
                return;
              }
              if (joyOriginRef.current) return;
              e.preventDefault();
              e.stopPropagation();
              e.currentTarget.setPointerCapture?.(e.pointerId);
              joyOriginRef.current = { x: e.clientX, y: e.clientY, id: e.pointerId };
            }}
            onPointerMove={(e) => {
              if (hudEditMode) {
                moveLayoutDrag(e);
                return;
              }
              const origin = joyOriginRef.current;
              if (!origin || e.pointerId !== origin.id) return;
              const dx = Math.max(-42, Math.min(42, e.clientX - origin.x));
              const dy = Math.max(-42, Math.min(42, e.clientY - origin.y));
              setJoyKnob({ x: dx, y: dy });
              onVirtualMove(dx / 42, -dy / 42);
            }}
            onPointerUp={(e) => {
              if (hudEditMode) {
                endLayoutDrag(e);
                return;
              }
              const origin = joyOriginRef.current;
              if (origin && e.pointerId === origin.id) {
                joyOriginRef.current = null;
                setJoyKnob({ x: 0, y: 0 });
                onVirtualMove(0, 0);
              }
            }}
            onPointerCancel={(e) => {
              if (hudEditMode) {
                endLayoutDrag(e);
                return;
              }
              const origin = joyOriginRef.current;
              if (origin && e.pointerId === origin.id) {
                joyOriginRef.current = null;
                setJoyKnob({ x: 0, y: 0 });
                onVirtualMove(0, 0);
              }
            }}
            onLostPointerCapture={(e) => {
              if (hudEditMode) {
                endLayoutDrag(e);
                return;
              }
              const origin = joyOriginRef.current;
              if (origin && e.pointerId === origin.id) {
                joyOriginRef.current = null;
                setJoyKnob({ x: 0, y: 0 });
                onVirtualMove(0, 0);
              }
            }}
          >
            {/* Subtle directional ring inside black joystick */}
            <svg viewBox="0 0 80 80" className="absolute inset-2 w-[calc(100%-16px)] h-[calc(100%-16px)] opacity-45 pointer-events-none" aria-hidden="true">
              <circle cx="40" cy="40" r="35" fill="none" stroke="url(#toi-rainbow-grad)" strokeWidth="1.5" strokeDasharray="6 6" />
            </svg>
            <div
              className="w-11 h-11 rounded-full bg-black border-2 border-[#cfa253] shadow-[0_0_12px_rgba(207,162,83,0.45)] pointer-events-none flex items-center justify-center"
              style={{ transform: `translate(${joyKnob.x}px, ${joyKnob.y}px)` }}
            >
              <span className="w-3 h-3 rounded-full bg-gradient-to-tr from-[#ff2a5f] via-[#ffd600] to-[#00e5ff]" />
            </div>
          </div>

          {/* ENLARGED PRIMARY FIRE BUTTON (80px-88px pure black + rainbow-crimson muzzle/reticle SVG, drag-to-aim) */}
          <div
            data-testid="mobile-fire-wrapper"
            style={{
              ...(settings.leftHanded
                ? { left: `calc(clamp(1.1rem, 3.2vw, 2.25rem) + ${hudLayout.fireOffsetX}px)` }
                : { right: `calc(clamp(1.1rem, 3.2vw, 2.25rem) - ${hudLayout.fireOffsetX}px)` }),
              bottom: `calc(clamp(4.6rem, 16vh, 6.4rem) - ${hudLayout.fireOffsetY}px)`,
              transform: `scale(${btnScale * hudLayout.fireScale})`,
              transformOrigin: settings.leftHanded ? 'bottom left' : 'bottom right',
              opacity: hudEditMode ? 1 : (settings.mobileButtonOpacity ?? 0.94),
            }}
            className={`fixed pointer-events-auto rounded-full ${
              hudEditMode ? 'ring-2 ring-dashed ring-[#cfa253] p-1 cursor-move' : ''
            }`}
            onPointerDown={hudEditMode ? (e) => startLayoutDrag('fire', e) : undefined}
            onPointerMove={hudEditMode ? moveLayoutDrag : undefined}
            onPointerUp={hudEditMode ? endLayoutDrag : undefined}
            onPointerCancel={hudEditMode ? endLayoutDrag : undefined}
          >
            <button
              ref={fireButtonRef}
              type="button"
              data-testid="mobile-fire-btn"
              onPointerDown={(e) => {
                if (hudEditMode) return;
                e.preventDefault();
                e.stopPropagation();
                try {
                  e.currentTarget.setPointerCapture?.(e.pointerId);
                } catch {
                  // ignore unsupported synthetic pointerId
                }
                fireDragRef.current = { x: e.clientX, y: e.clientY, id: e.pointerId };
                onTouchFire(true);
              }}
              onPointerMove={(e) => {
                if (hudEditMode) return;
                const tracked = fireDragRef.current;
                if (!tracked || e.pointerId !== tracked.id) return;
                const dx = e.clientX - tracked.x;
                const dy = e.clientY - tracked.y;
                fireDragRef.current = { x: e.clientX, y: e.clientY, id: e.pointerId };
                onLookDelta(dx * 1.4, dy * 1.4);
              }}
              onPointerUp={(e) => releaseFire(e.pointerId)}
              onPointerCancel={(e) => releaseFire(e.pointerId)}
              onLostPointerCapture={(e) => releaseFire(e.pointerId)}
              aria-label="Fire Weapon"
              className="w-[80px] h-[80px] sm:w-[88px] sm:h-[88px] rounded-full bg-black border-2 border-white/25 shadow-[0_8px_24px_rgba(0,0,0,0.92)] active:scale-95 transition-transform flex items-center justify-center touch-none cursor-pointer"
            >
              <svg viewBox="0 0 36 36" className="w-11 h-11 sm:w-12 sm:h-12 pointer-events-none" aria-hidden="true">
                <circle cx="18" cy="18" r="13.5" fill="none" stroke="url(#toi-fire-grad)" strokeWidth="2.4" />
                <path
                  d="M18 3v6M18 27v6M3 18h6M27 18h6"
                  stroke="url(#toi-fire-grad)"
                  strokeWidth="2.6"
                  strokeLinecap="round"
                />
                <polygon
                  points="18,10.5 20.4,15.6 25.5,18 20.4,20.4 18,25.5 15.6,20.4 10.5,18 15.6,15.6"
                  fill="url(#toi-fire-grad)"
                />
              </svg>
            </button>
          </div>

          {/* ICON-ONLY PURE-BLACK + RAINBOW GRADIENT ACTION CLUSTER (NO TEXT LABELS) */}
          <div
            data-testid="mobile-action-cluster"
            style={{
              ...(settings.leftHanded
                ? { left: `calc(clamp(6.6rem, 15vw, 8.8rem) + ${hudLayout.clusterOffsetX}px)` }
                : { right: `calc(clamp(6.6rem, 15vw, 8.8rem) - ${hudLayout.clusterOffsetX}px)` }),
              bottom: `calc(clamp(4.4rem, 15vh, 6.0rem) - ${hudLayout.clusterOffsetY}px)`,
              transform: `scale(${btnScale * hudLayout.clusterScale})`,
              transformOrigin: settings.leftHanded ? 'bottom left' : 'bottom right',
              opacity: hudEditMode ? 1 : (settings.mobileButtonOpacity ?? 0.92),
            }}
            className={`fixed pointer-events-auto grid grid-cols-2 gap-1.5 sm:gap-2 ${
              hudEditMode ? 'p-1.5 border-2 border-dashed border-[#cfa253] bg-black/35 cursor-move rounded-xl' : ''
            }`}
            onPointerDown={hudEditMode ? (e) => startLayoutDrag('cluster', e) : undefined}
            onPointerMove={hudEditMode ? moveLayoutDrag : undefined}
            onPointerUp={hudEditMode ? endLayoutDrag : undefined}
            onPointerCancel={hudEditMode ? endLayoutDrag : undefined}
          >
            {/* ADS / SCOPE — Rainbow Tactical Reticle Silhouette */}
            <button
              type="button"
              data-testid="mobile-ads-btn"
              aria-pressed={hud.ads}
              onPointerDown={(e) => {
                if (hudEditMode) return;
                e.preventDefault();
                e.stopPropagation();
                onTouchAds(!hud.ads);
              }}
              aria-label="Aim Down Sights"
              className={`w-10 h-10 sm:w-12 sm:h-12 rounded-full bg-black shadow-[0_6px_18px_rgba(0,0,0,0.85)] active:scale-95 transition-transform flex items-center justify-center touch-none cursor-pointer border ${
                hud.ads
                  ? 'border-[#ffd600] ring-2 ring-[#ffd600]/65'
                  : 'border-white/15'
              }`}
            >
              <svg viewBox="0 0 24 24" className="w-6 h-6 pointer-events-none" aria-hidden="true">
                <circle cx="12" cy="12" r="7.5" fill="none" stroke="url(#toi-rainbow-grad)" strokeWidth="2.1" />
                <path
                  d="M12 2.5v3.2M12 18.3v3.2M2.5 12h3.2M18.3 12h3.2"
                  stroke="url(#toi-rainbow-grad)"
                  strokeWidth="2.1"
                  strokeLinecap="round"
                />
                <circle cx="12" cy="12" r="2" fill="url(#toi-rainbow-grad)" />
              </svg>
            </button>

            {/* RELOAD / REPAIR — Rainbow Circular Reload Arrows + Bullet Silhouette */}
            <button
              type="button"
              data-testid="mobile-reload-btn"
              onPointerDown={(e) => {
                if (hudEditMode) return;
                e.preventDefault();
                e.stopPropagation();
                onReloadOrRepair();
              }}
              aria-label="Reload Weapon or Repair Vehicle"
              className={`w-10 h-10 sm:w-12 sm:h-12 rounded-full bg-black shadow-[0_6px_18px_rgba(0,0,0,0.85)] active:scale-95 transition-transform flex items-center justify-center touch-none cursor-pointer border ${
                hud.reloading ? 'border-[#00e5ff] ring-2 ring-[#00e5ff]/60' : 'border-white/15'
              }`}
            >
              <svg viewBox="0 0 24 24" className="w-6 h-6 pointer-events-none" aria-hidden="true">
                <path
                  d="M19.2 10.5A7.5 7.5 0 0 0 6.7 6.7L4.8 8.5M4.8 4.8v3.7h3.7"
                  fill="none"
                  stroke="url(#toi-rainbow-grad)"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <path
                  d="M4.8 13.5a7.5 7.5 0 0 0 12.5 3.8l1.9-1.8M19.2 19.2v-3.7h-3.7"
                  fill="none"
                  stroke="url(#toi-rainbow-grad)"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <path
                  d="M12 8.2c1.1 1.2 1.4 2.4 1.4 3.6v3.2h-2.8v-3.2c0-1.2.3-2.4 1.4-3.6Z"
                  fill="url(#toi-rainbow-grad)"
                />
              </svg>
            </button>

            {hud.vehicle.active && hud.vehicle.type === 'helicopter' ? (
              <>
                {/* HELICOPTER ASCEND — Rainbow Upward Rotor Chevron */}
                <button
                  type="button"
                  data-testid="mobile-heli-ascend-btn"
                  onPointerDown={(e) => {
                    if (hudEditMode) return;
                    e.preventDefault();
                    e.stopPropagation();
                    e.currentTarget.setPointerCapture?.(e.pointerId);
                    liftPointerRef.current = { id: e.pointerId, dir: 1 };
                    onTouchVehicleLift(1);
                  }}
                  onPointerUp={(e) => {
                    if (liftPointerRef.current && e.pointerId === liftPointerRef.current.id) {
                      liftPointerRef.current = null;
                      onTouchVehicleLift(0);
                    }
                  }}
                  onPointerCancel={(e) => {
                    if (liftPointerRef.current && e.pointerId === liftPointerRef.current.id) {
                      liftPointerRef.current = null;
                      onTouchVehicleLift(0);
                    }
                  }}
                  onLostPointerCapture={(e) => {
                    if (liftPointerRef.current && e.pointerId === liftPointerRef.current.id) {
                      liftPointerRef.current = null;
                      onTouchVehicleLift(0);
                    }
                  }}
                  onPointerLeave={(e) => {
                    if (
                      liftPointerRef.current &&
                      e.pointerId === liftPointerRef.current.id &&
                      !e.currentTarget.hasPointerCapture?.(e.pointerId)
                    ) {
                      liftPointerRef.current = null;
                      onTouchVehicleLift(0);
                    }
                  }}
                  aria-label="Ascend Helicopter"
                  className="w-10 h-10 sm:w-12 sm:h-12 rounded-full bg-black border border-white/15 shadow-[0_6px_18px_rgba(0,0,0,0.85)] active:scale-95 transition-transform flex items-center justify-center touch-none cursor-pointer"
                >
                  <svg viewBox="0 0 24 24" className="w-6 h-6 pointer-events-none" aria-hidden="true">
                    <path d="M5 14.5L12 7.5l7 7M7.5 18.5L12 14l4.5 4.5" fill="none" stroke="url(#toi-rainbow-grad)" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                </button>
                {/* HELICOPTER DESCEND — Rainbow Downward Rotor Chevron */}
                <button
                  type="button"
                  data-testid="mobile-heli-descend-btn"
                  onPointerDown={(e) => {
                    if (hudEditMode) return;
                    e.preventDefault();
                    e.stopPropagation();
                    e.currentTarget.setPointerCapture?.(e.pointerId);
                    liftPointerRef.current = { id: e.pointerId, dir: -1 };
                    onTouchVehicleLift(-1);
                  }}
                  onPointerUp={(e) => {
                    if (liftPointerRef.current && e.pointerId === liftPointerRef.current.id) {
                      liftPointerRef.current = null;
                      onTouchVehicleLift(0);
                    }
                  }}
                  onPointerCancel={(e) => {
                    if (liftPointerRef.current && e.pointerId === liftPointerRef.current.id) {
                      liftPointerRef.current = null;
                      onTouchVehicleLift(0);
                    }
                  }}
                  onLostPointerCapture={(e) => {
                    if (liftPointerRef.current && e.pointerId === liftPointerRef.current.id) {
                      liftPointerRef.current = null;
                      onTouchVehicleLift(0);
                    }
                  }}
                  onPointerLeave={(e) => {
                    if (
                      liftPointerRef.current &&
                      e.pointerId === liftPointerRef.current.id &&
                      !e.currentTarget.hasPointerCapture?.(e.pointerId)
                    ) {
                      liftPointerRef.current = null;
                      onTouchVehicleLift(0);
                    }
                  }}
                  aria-label="Descend Helicopter"
                  className="w-10 h-10 sm:w-12 sm:h-12 rounded-full bg-black border border-white/15 shadow-[0_6px_18px_rgba(0,0,0,0.85)] active:scale-95 transition-transform flex items-center justify-center touch-none cursor-pointer"
                >
                  <svg viewBox="0 0 24 24" className="w-6 h-6 pointer-events-none" aria-hidden="true">
                    <path d="M5 9.5L12 16.5l7-7M7.5 5.5L12 10l4.5-4.5" fill="none" stroke="url(#toi-rainbow-grad)" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                </button>
              </>
            ) : (
              <>
                {/* JUMP — Rainbow Leaping Figure Silhouette */}
                <button
                  type="button"
                  data-testid="mobile-jump-btn"
                  onPointerDown={(e) => {
                    if (hudEditMode) return;
                    e.preventDefault();
                    e.stopPropagation();
                    onJump();
                  }}
                  aria-label="Jump"
                  className="w-10 h-10 sm:w-12 sm:h-12 rounded-full bg-black border border-white/15 shadow-[0_6px_18px_rgba(0,0,0,0.85)] active:scale-95 transition-transform flex items-center justify-center touch-none cursor-pointer"
                >
                  <svg viewBox="0 0 24 24" className="w-6 h-6 pointer-events-none" aria-hidden="true">
                    <circle cx="13.5" cy="4.6" r="2.1" fill="url(#toi-rainbow-grad)" />
                    <path
                      d="M7.5 9.8l3.6-2 3.2 2.4 3.5-2.6M11.6 10.2l-.8 4.4 4.4 1.6 2 4M10.8 14.6l-3.8 2.4-1.8 2.8"
                      fill="none"
                      stroke="url(#toi-rainbow-grad)"
                      strokeWidth="2.3"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                </button>

                {/* SIT / CROUCH — Rainbow Crouching Tactical Figure Silhouette */}
                <button
                  type="button"
                  data-testid="mobile-crouch-btn"
                  aria-pressed={hud.posture === 'crouching'}
                  onPointerDown={(e) => {
                    if (hudEditMode) return;
                    e.preventDefault();
                    e.stopPropagation();
                    onToggleCrouch();
                  }}
                  aria-label="Crouch"
                  className={`w-10 h-10 sm:w-12 sm:h-12 rounded-full bg-black shadow-[0_6px_18px_rgba(0,0,0,0.85)] active:scale-95 transition-transform flex items-center justify-center touch-none cursor-pointer border ${
                    hud.posture === 'crouching'
                      ? 'border-[#ffd600] ring-2 ring-[#ffd600]/65'
                      : 'border-white/15'
                  }`}
                >
                  <svg viewBox="0 0 24 24" className="w-6 h-6 pointer-events-none" aria-hidden="true">
                    <circle cx="13" cy="6.8" r="2.1" fill="url(#toi-rainbow-grad)" />
                    <path
                      d="M12.4 10.2l-3.4 2.4 3.2 2.2-1.4 4.8M12.4 10.2l3.6 2.8M12.2 14.8l4.5.4 1.3 4.4"
                      fill="none"
                      stroke="url(#toi-rainbow-grad)"
                      strokeWidth="2.3"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                </button>

                {/* RUN / SPRINT — Rainbow Sprinting Runner Silhouette */}
                <button
                  type="button"
                  data-testid="mobile-sprint-btn"
                  aria-pressed={hud.sprinting}
                  onPointerDown={(e) => {
                    if (hudEditMode) return;
                    e.preventDefault();
                    e.stopPropagation();
                    onToggleSprint();
                  }}
                  aria-label="Sprint"
                  className={`col-span-2 justify-self-center w-10 h-10 sm:w-12 sm:h-12 rounded-full bg-black shadow-[0_6px_18px_rgba(0,0,0,0.85)] active:scale-95 transition-transform flex items-center justify-center touch-none cursor-pointer border ${
                    hud.sprinting
                      ? 'border-[#00e5ff] ring-2 ring-[#00e5ff]/65'
                      : 'border-white/15'
                  }`}
                >
                  <svg viewBox="0 0 24 24" className="w-6 h-6 pointer-events-none" aria-hidden="true">
                    <circle cx="15.2" cy="5.2" r="2" fill="url(#toi-rainbow-grad)" />
                    <path
                      d="M8.8 10.2l3.8-1.4 2.6 2.4 3.4-.6M12.8 10.6l-1.6 4.2 4.2 1.8 1.4 3.6M11.2 14.8l-3.4 1.6-2.4 3.4M3.5 9h2.8M2.8 12.6h2.8"
                      fill="none"
                      stroke="url(#toi-rainbow-grad)"
                      strokeWidth="2.2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                </button>
              </>
            )}
          </div>
        </div>
      )}

      {/* FEATURE 4 (MEDKIT QUICK-USE BUTTON + CIRCULAR PROGRESS RING) & FEATURE 6 (SQUAD CMD 4-BUTTON MENU) */}
      {!isImmersive && !hud.cinematicSweepLabel && (
        <div
          data-testid="tactical-utility-dock"
          className="fixed left-3 md:left-4 bottom-[calc(154px+env(safe-area-inset-bottom,0px))] md:bottom-[148px] z-30 flex flex-col items-start gap-2 pointer-events-auto"
        >
          {/* FEATURE 6: SQUAD CMD TOGGLE & COMPACT 4-BUTTON MENU (Auto-closes on selection, never freezes movement) */}
          {onOrderSquad && (
            <div className="relative flex flex-col items-start gap-1.5">
              {squadMenuOpen && (
                <div
                  data-testid="squad-cmd-menu"
                  className="grid grid-cols-2 gap-1 p-1.5 bg-[#090e14]/94 border border-[#cfa253]/70 shadow-[0_10px_28px_rgba(0,0,0,0.78)] min-w-[208px]"
                >
                  {(
                    [
                      { id: 'follow' as const, label: 'FOLLOW', bn: 'সাথে থাকো' },
                      { id: 'hold' as const, label: 'HOLD / COVER', bn: 'কভার নাও' },
                      { id: 'attack' as const, label: 'ATTACK', bn: 'আক্রমণ করো' },
                    ] as const
                  ).map((cmd) => (
                    <button
                      key={cmd.id}
                      type="button"
                      data-testid={`squad-cmd-opt-${cmd.id}`}
                      tabIndex={-1}
                      onPointerDown={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        e.currentTarget.blur();
                        onOrderSquad(cmd.id);
                        setSquadMenuOpen(false);
                      }}
                      className={`px-2 py-1.5 text-left border cursor-pointer touch-none transition-colors ${
                        hud.squadOrder === cmd.id
                          ? 'bg-[#cfa253] text-[#080b0e] border-[#f0cf88]'
                          : 'bg-[#121a24] hover:bg-[#1e2a38] text-[#e8e2d5] border-[#2c3b4c]'
                      }`}
                    >
                      <div className="text-[9px] font-bold uppercase tracking-wider leading-tight">
                        {cmd.label}
                      </div>
                      <div className="text-[9px] font-body opacity-85 leading-tight">{cmd.bn}</div>
                    </button>
                  ))}
                  <button
                    type="button"
                    data-testid="squad-cmd-opt-scout"
                    tabIndex={-1}
                    onPointerDown={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      e.currentTarget.blur();
                      if (onTriggerKodaScout) {
                        onTriggerKodaScout();
                      } else {
                        onCommandKoda('scout');
                      }
                      setSquadMenuOpen(false);
                    }}
                    className={`px-2 py-1.5 text-left border cursor-pointer touch-none transition-colors ${
                      hud.kodaScoutActive
                        ? 'bg-[#34d399] text-[#05140e] border-[#6ee7b7]'
                        : 'bg-[#10201b] hover:bg-[#183028] text-[#6ee7b7] border-[#295748]'
                    }`}
                  >
                    <div className="text-[9px] font-bold uppercase tracking-wider leading-tight">
                      KODA SCOUT
                    </div>
                    <div className="text-[9px] font-body opacity-85 leading-tight">কোডা খোঁজো</div>
                  </button>
                </div>
              )}

              <button
                type="button"
                data-testid="btn-squad-cmd"
                aria-expanded={squadMenuOpen}
                tabIndex={-1}
                onPointerDown={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  e.currentTarget.blur();
                  setSquadMenuOpen((prev) => !prev);
                }}
                className={`px-2.5 py-1.5 flex items-center gap-1.5 border text-[10px] font-bold uppercase tracking-[0.14em] shadow-[0_6px_16px_rgba(0,0,0,0.7)] cursor-pointer touch-none transition-colors ${
                  squadMenuOpen
                    ? 'bg-[#cfa253] text-[#090d11] border-[#f5d58e]'
                    : 'bg-[#0b1118]/92 hover:bg-[#17222f] text-[#e6be70] border-[#cfa253]/65'
                }`}
              >
                <Users className="w-3.5 h-3.5 shrink-0" />
                <span>SQUAD CMD</span>
              </button>
            </div>
          )}

          {/* FEATURE 4: MEDKIT QUICK-USE BUTTON WITH LIVE COUNT & 1.5S CIRCULAR PROGRESS RING */}
          {onUseMedkit && (() => {
            const medkitCount = hud.medkits ?? 3;
            const maxMedkits = hud.maxMedkits ?? 5;
            const credits = hud.credits ?? 0;
            const canBuyMore = Boolean(onBuyMedkit) && medkitCount < maxMedkits && credits >= 50;
            const highlightBuy = medkitCount === 0 && credits >= 50;
            const healingActive = Boolean(hud.healingActive);
            const healPct = Math.max(0, Math.min(1, hud.healProgress ?? 0));
            const ringRadius = 21;
            const ringCircumference = 2 * Math.PI * ringRadius;
            const ringOffset = ringCircumference * (1 - healPct);
            const disabledLook = !healingActive && (medkitCount <= 0 || hud.hp >= hud.maxHp);
            return (
              <div className="flex items-center gap-1.5">
                {onBuyMedkit && (
                  <button
                    type="button"
                    data-testid="btn-hud-buy-medkit"
                    tabIndex={-1}
                    disabled={medkitCount >= maxMedkits}
                    onPointerDown={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      e.currentTarget.blur();
                      onBuyMedkit();
                    }}
                    aria-label="Buy 1 Medkit for 50 Credits"
                    className={`h-[34px] rounded-full flex flex-col items-center justify-center leading-none border cursor-pointer touch-none active:scale-95 transition-all shadow-[0_6px_14px_rgba(0,0,0,0.82)] ${
                      medkitCount === 0 ? 'min-w-[54px] px-2.5' : 'min-w-[34px] px-1.5'
                    } ${
                      highlightBuy
                        ? 'bg-[#d97706] text-[#090d11] border-[#fef08a] shadow-[0_0_12px_rgba(250,204,21,0.55)]'
                        : canBuyMore
                          ? 'bg-[#17211a]/94 hover:bg-[#213326] text-[#fde047] border-[#eab308]/80'
                          : 'bg-[#0b1016]/82 text-[#64748b] border-[#2a3642] opacity-75'
                    }`}
                  >
                    <span className="text-[10px] font-extrabold leading-none">
                      {medkitCount === 0 ? '+ BUY' : '+'}
                    </span>
                    <span className="text-[7px] font-bold tracking-tight">50CR</span>
                  </button>
                )}
                <button
                  type="button"
                  data-testid="btn-hud-medkit"
                  data-medkit-count={medkitCount}
                data-healing={healingActive ? 'true' : 'false'}
                tabIndex={-1}
                onPointerDown={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  e.currentTarget.blur();
                  onUseMedkit();
                }}
                aria-label={`Use Medkit (${medkitCount} remaining)`}
                className={`relative w-12 h-12 rounded-full flex items-center justify-center shadow-[0_8px_20px_rgba(0,0,0,0.82)] cursor-pointer touch-none active:scale-95 transition-all border ${
                  healingActive
                    ? 'bg-[#092418]/95 border-[#34d399] ring-2 ring-[#34d399]/60'
                    : disabledLook
                      ? 'bg-[#0b1016]/82 border-[#2a3642] opacity-70'
                      : 'bg-[#0c1d16]/94 hover:bg-[#122e22] border-[#22c55e]/85'
                }`}
              >
                {/* 1.5s Circular Heal Progress Ring */}
                <svg
                  viewBox="0 0 48 48"
                  className="absolute inset-0 w-full h-full -rotate-90 pointer-events-none"
                  aria-hidden="true"
                >
                  <circle
                    cx="24"
                    cy="24"
                    r={ringRadius}
                    fill="none"
                    stroke="rgba(34,197,94,0.18)"
                    strokeWidth="2.8"
                  />
                  {healingActive && (
                    <circle
                      cx="24"
                      cy="24"
                      r={ringRadius}
                      fill="none"
                      stroke="#34d399"
                      strokeWidth="3.2"
                      strokeLinecap="round"
                      strokeDasharray={ringCircumference}
                      strokeDashoffset={ringOffset}
                    />
                  )}
                </svg>

                {/* Crisp Green Medical Cross Icon */}
                <svg viewBox="0 0 24 24" className="w-5 h-5 pointer-events-none" aria-hidden="true">
                  <rect
                    x="9.5"
                    y="4"
                    width="5"
                    height="16"
                    rx="1"
                    fill={medkitCount > 0 ? '#22c55e' : '#64748b'}
                  />
                  <rect
                    x="4"
                    y="9.5"
                    width="16"
                    height="5"
                    rx="1"
                    fill={medkitCount > 0 ? '#22c55e' : '#64748b'}
                  />
                </svg>

                {/* Live Medkit Count Badge */}
                <span
                  data-testid="medkit-count-badge"
                  className={`absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full text-[10px] font-bold tabular-nums flex items-center justify-center border ${
                    medkitCount > 0
                      ? 'bg-[#16a34a] text-[#04120a] border-[#86efac]'
                      : 'bg-[#1e293b] text-[#94a3b8] border-[#475569]'
                  }`}
                >
                  {medkitCount}
                </span>

                {/* Desktop Keybind Hint */}
                <span className="hidden md:block absolute -bottom-1.5 px-1 bg-[#080c11]/95 border border-[#2a3846] text-[8px] font-bold text-[#9fb2c4]">
                  Q
                </span>
              </button>
              </div>
            );
          })()}
        </div>
      )}

      {/* MODULE 2 — HOLD-TO-TALK 1-ON-1 AI VOICE COMPANION PULSING OVERLAY & QUICK FALLBACK CHIPS */}
      {(voiceCompanionPhase === 'greeting' || voiceCompanionPhase === 'listening') && (
        <div
          data-testid="voice-companion-overlay"
          className="fixed top-[84px] md:top-[96px] left-1/2 -translate-x-1/2 z-[64] w-[92vw] max-w-[440px] bg-[#070d14]/96 border-2 border-[#34d399] shadow-[0_14px_38px_rgba(0,0,0,0.85)] px-3.5 py-3 pointer-events-auto"
        >
          <div className="flex items-center justify-between gap-2 mb-2">
            <div className="flex items-center gap-2 min-w-0">
              <span className="w-6 h-6 rounded-full bg-[#0d3324] border border-[#34d399] flex items-center justify-center shrink-0">
                <Mic className="w-3.5 h-3.5 text-[#6ee7b7]" />
              </span>
              <div className="min-w-0">
                <div className="text-[10px] font-bold uppercase tracking-[0.16em] text-[#6ee7b7]">
                  {voiceCompanionPhase === 'greeting'
                    ? 'KAVACH AI · SPEAKING'
                    : 'KAVACH AI · LISTENING LIVE'}
                </div>
                <div className="text-[11px] text-[#e8e3d6] truncate">
                  {voiceCompanionPhase === 'greeting'
                    ? getVoiceCompanionGreeting(settings.voiceLanguage ?? 'bn').displayText
                    : voicePartialTranscript
                      ? `“${voicePartialTranscript}”`
                      : (settings.voiceLanguage ?? 'bn') === 'bn'
                        ? 'এখন বলো — তোমার প্রশ্ন বা সমস্যা...'
                        : (settings.voiceLanguage ?? 'bn') === 'hi'
                          ? 'अब बोलो — तुम्हारा सवाल या प्रॉब्लम...'
                          : 'Speak now — ask any location or problem...'}
                </div>
              </div>
            </div>
            <button
              type="button"
              data-testid="voice-companion-close-btn"
              onClick={stopVoiceCompanionSession}
              aria-label="Close Voice Companion"
              className="w-7 h-7 bg-[#151e29] hover:bg-[#ef4444] text-[#dce4ee] border border-[#2f3d4d] flex items-center justify-center shrink-0 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          {voiceStatusNote && (
            <div className="mb-2 px-2 py-1 bg-[#26160c] border border-[#f59e0b]/60 text-[10px] text-[#fde68a]">
              {voiceStatusNote}
            </div>
          )}

          {/* Quick-Question Fallback Chips (1-tap when mic is unavailable or noisy) */}
          <div className="flex flex-wrap gap-1.5">
            {getVoiceCompanionQuickChips(settings.voiceLanguage ?? 'bn').map((chip) => (
              <button
                key={chip.id}
                type="button"
                data-testid={`voice-chip-${chip.id}`}
                onClick={() => handleVoiceCompanionQuery(chip.query)}
                className="px-2 py-1 bg-[#111c27] hover:bg-[#cfa253] hover:text-[#080d12] border border-[#2e4356] text-[10px] font-semibold text-[#e6e0d2] cursor-pointer"
              >
                {chip.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* MODULE 2 — 6-SECOND AUTO-DISMISS AI COMPANION ANSWER SUBTITLE CARD */}
      {voiceAnswerCard && (
        <div
          data-testid="voice-companion-answer-card"
          className="fixed top-[84px] md:top-[96px] left-1/2 -translate-x-1/2 z-[63] w-[92vw] max-w-[460px] bg-[#090e15]/96 border-l-4 border-[#f5c84c] border-y border-r border-[#cfa253]/45 shadow-[0_14px_34px_rgba(0,0,0,0.82)] px-3.5 py-2.5 pointer-events-auto"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="text-[9px] font-bold uppercase tracking-[0.16em] text-[#f5c84c] truncate">
                KAVACH AI · Q: {voiceAnswerCard.query}
              </div>
              <div className="mt-1 text-xs font-semibold text-[#f5f0e3] leading-snug">
                {voiceAnswerCard.answer}
              </div>
              {voiceAnswerCard.waypointLabel && (
                <div className="mt-1 text-[10px] font-bold uppercase tracking-wider text-[#6ee7b7]">
                  3D GOLD BEACON PINNED → {voiceAnswerCard.waypointLabel}
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={() => setVoiceAnswerCard(null)}
              aria-label="Dismiss AI Answer"
              className="w-6 h-6 bg-[#141c26] hover:bg-[#cfa253] hover:text-[#090d11] text-[#cbd5e1] border border-[#2d3b4b] flex items-center justify-center shrink-0 cursor-pointer"
            >
              <X className="w-3 h-3" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
});

interface ActivePointerDot {
  id: number;
  x: number;
  y: number;
  type: string;
  createdAt: number;
  expiresAt: number;
  opacity: number;
}

export const QA_TOUCH_RING_STALE_MS = 600;

/**
 * Toggleable Built-In QA Diagnostics Telemetry & Multi-Touch Input Visualizer.
 * Activated via Settings -> Graphics -> QA Diagnostics Overlay or F3 on PC.
 */
export const QaDiagnosticsOverlay = React.memo(function QaDiagnosticsOverlay({
  hud: hudProp,
  settings,
}: {
  hud: HudSnapshot;
  settings: GameSettings;
}) {
  const hud = useHudSnapshot(hudProp);
  const enabled = Boolean(settings.showQaOverlay);
  const [pointers, setPointers] = useState<ActivePointerDot[]>([]);

  useEffect(() => {
    if (!enabled) {
      setPointers([]);
      return;
    }
    const active = new Map<number, ActivePointerDot>();
    const sync = () => setPointers(Array.from(active.values()));

    const onDown = (e: PointerEvent) => {
      const now = performance.now();
      active.set(e.pointerId, {
        id: e.pointerId,
        x: Math.round(e.clientX),
        y: Math.round(e.clientY),
        type: e.pointerType || 'touch',
        createdAt: now,
        expiresAt: now + QA_TOUCH_RING_STALE_MS,
        opacity: 1,
      });
      sync();
    };
    const onMove = (e: PointerEvent) => {
      const existing = active.get(e.pointerId);
      if (!existing) return;
      const now = performance.now();
      active.set(e.pointerId, {
        id: e.pointerId,
        x: Math.round(e.clientX),
        y: Math.round(e.clientY),
        type: e.pointerType || 'touch',
        createdAt: existing.createdAt,
        expiresAt: now + QA_TOUCH_RING_STALE_MS,
        opacity: 1,
      });
      sync();
    };
    const onEnd = (e: PointerEvent) => {
      if (active.delete(e.pointerId)) {
        sync();
      }
    };
    const clearAll = () => {
      if (active.size > 0) {
        active.clear();
        sync();
      }
    };
    const onVisibility = () => {
      if (document.hidden) clearAll();
    };

    // Strictly expire & fade any touch visualizer ring within <= 600ms if Android WebView misses pointerup/pointercancel
    const staleReaper = window.setInterval(() => {
      if (active.size === 0) return;
      const now = performance.now();
      let changed = false;
      for (const [pid, dot] of active.entries()) {
        const remaining = dot.expiresAt - now;
        if (remaining <= 0) {
          active.delete(pid);
          changed = true;
        } else {
          const nextOpacity = Math.min(1, Math.max(0.15, remaining / QA_TOUCH_RING_STALE_MS));
          if (Math.abs(nextOpacity - dot.opacity) > 0.05) {
            active.set(pid, { ...dot, opacity: nextOpacity });
            changed = true;
          }
        }
      }
      if (changed) sync();
    }, 100);

    window.addEventListener('pointerdown', onDown, { passive: true });
    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('pointerup', onEnd, { passive: true });
    window.addEventListener('pointercancel', onEnd, { passive: true });
    window.addEventListener('lostpointercapture', onEnd, { passive: true });
    window.addEventListener('blur', clearAll);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.clearInterval(staleReaper);
      window.removeEventListener('pointerdown', onDown);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onEnd);
      window.removeEventListener('pointercancel', onEnd);
      window.removeEventListener('lostpointercapture', onEnd);
      window.removeEventListener('blur', clearAll);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [enabled]);

  if (!enabled) return null;

  const qa = hud.qaMetrics;
  const bufW = qa.bufferWidth ?? qa.viewportWidth;
  const bufH = qa.bufferHeight ?? qa.viewportHeight;
  const tierDisplay =
    qa.hardwareTier === 'pc_high_power'
      ? 'PC HIGH-POWER'
      : qa.hardwareTier === 'software_gl'
        ? 'SOFTWARE GL'
        : qa.hardwareTier || 'HARDWARE GPU';
  const fpsColor =
    qa.fps >= 50 ? 'text-[#6be0a6]' : qa.fps >= 30 ? 'text-[#f2c464]' : 'text-[#f06e62]';
  const compactMobilePos = settings.mobileControlsEnabled && hud.phase === 'playing';

  return (
    <>
      <div
        data-testid="qa-diagnostics-overlay"
        className={`fixed z-[65] pointer-events-none select-none bg-[#070b10]/92 border border-[#64d8ff]/55 font-mono text-[#d8e3ed] tabular-nums ${
          compactMobilePos
            ? 'top-[118px] left-2 px-2 py-1 text-[8.5px] leading-tight max-w-[248px]'
            : 'bottom-3 left-3 px-2.5 py-1.5 text-[10px] leading-tight max-w-[330px]'
        }`}
      >
        <div className="flex items-center justify-between gap-2 border-b border-[#253646] pb-0.5 mb-0.5 whitespace-nowrap">
          <span className="flex items-center gap-1 font-bold tracking-[0.1em] uppercase text-[#64d8ff]">
            <Activity className="w-2.5 h-2.5 shrink-0" /> QA TELEMETRY [F3]
          </span>
          <span className={`font-bold ${fpsColor}`}>{qa.fps} FPS</span>
        </div>
        <div
          className={`grid grid-cols-2 gap-x-2.5 gap-y-0.5 whitespace-nowrap ${
            compactMobilePos ? 'text-[8.5px]' : 'text-[9.5px]'
          }`}
        >
          <div className="col-span-2 truncate text-[#6be0a6] font-semibold">
            RES: {bufW}×{bufH} | DPR: {qa.pixelRatio.toFixed(2)}× (MULT {(qa.dprMultiplier ?? 1).toFixed(2)}× / DEV {(qa.devicePixelRatio ?? 1).toFixed(2)}×)
          </div>
          <div>
            <span className="text-[#7f93a6]">1%L:</span>{' '}
            <span className="text-[#eef4fa] font-semibold">{qa.low1PctFps}</span>{' '}
            <span className="text-[#7f93a6] ml-1">MS:</span>{' '}
            <span className="text-[#eef4fa] font-semibold">{qa.frameTimeMs.toFixed(1)}</span>
          </div>
          <div>
            <span className="text-[#7f93a6]">DC:</span>{' '}
            <span className="text-[#eef4fa] font-semibold">{qa.drawCalls}</span>{' '}
            <span className="text-[#7f93a6] ml-1">TRIS:</span>{' '}
            <span className="text-[#eef4fa] font-semibold">{qa.triangles.toLocaleString()}</span>
          </div>
          <div>
            <span className="text-[#7f93a6]">AA:</span>{' '}
            <span className="text-[#eef4fa] font-semibold">
              {qa.msaaSamples ?? 0}×M{qa.smaaActive ? '+SMAA' : ''}
              {qa.aoActive ? '+AO' : ''}
            </span>
          </div>
          <div>
            <span className="text-[#7f93a6]">MEM:</span>{' '}
            <span className="text-[#eef4fa] font-semibold">
              {qa.geometries}G/{qa.textures}T · RT:{qa.renderTargetCount ?? 0} · D:{qa.disposalCount ?? 0}
            </span>
          </div>
          <div className="col-span-2 truncate text-[#cfa253]">
            {qa.presetLabel ?? qa.graphicsQuality.toUpperCase()}
            {qa.adaptiveLocked
              ? ' [LOCKED]'
              : qa.adaptiveScale < 0.99
                ? ` (${Math.round(qa.adaptiveScale * 100)}%)`
                : ''}
          </div>
          <div className="col-span-2 flex items-center justify-between gap-1.5 text-[#a7c4dc]">
            <span>
              PATH: <strong className="text-[#eef4fa]">{qa.renderPath}</strong>
              {qa.toneMapping ? ` · ${qa.toneMapping}` : ''} · L:{qa.shadowCastingLights ?? 1}
            </span>
            <span>
              SHD: <strong className="text-[#eef4fa]">{qa.shadowMapSize ?? 1024}px</strong> · WTR{' '}
              <strong className="text-[#eef4fa]">{qa.reflectionStatus ?? qa.waterReflectionMode ?? 'ENV'}</strong> ({qa.reflectionUpdateCount ?? 0})
            </span>
          </div>
          <div className="col-span-2 flex items-center justify-between gap-1.5 text-[#a7c4dc]">
            <span>
              CTX:{' '}
              <strong className={qa.contextState === 'lost' || qa.contextState === 'failed' ? 'text-[#f06e62]' : 'text-[#6be0a6]'}>
                {(qa.contextState ?? 'ok').toUpperCase()}
              </strong>
              {qa.renderPaused ? ' · PAUSED' : ' · LIVE'}
            </span>
            <span className="truncate">
              TIER: <strong className="text-[#6be0a6]">{tierDisplay}</strong> · VOICE:{' '}
              <strong className="text-[#f0cf88]">{qa.activeVoiceLayer ?? 'READY'}</strong>
            </span>
          </div>
          <div className="col-span-2 flex items-center justify-between gap-1.5 text-[#a7c4dc]">
            <span>
              LT:{' '}
              <strong className={(qa.longTaskCount ?? 0) > 0 ? 'text-[#f2c464]' : 'text-[#6be0a6]'}>
                {qa.longTaskCount ?? 0}
              </strong>{' '}
              ({(qa.maxLongTaskMs ?? 0).toFixed(0)}ms) · ACK:{' '}
              <strong className={(qa.lastInputAckMs ?? 0) > 100 ? 'text-[#f06e62]' : 'text-[#6be0a6]'}>
                {(qa.lastInputAckMs ?? 0).toFixed(0)}ms
              </strong>
            </span>
            <span className="shrink-0">
              ANIM: <strong className="text-[#eef4fa]">{qa.animationState ?? 'IDLE'}</strong> · P95:{' '}
              <strong className="text-[#eef4fa]">{(qa.p95FrameTimeMs ?? qa.frameTimeMs).toFixed(1)}</strong>
            </span>
          </div>
          <div className="col-span-2 flex items-center justify-between gap-1.5 text-[#8ea5ba]">
            <span className="truncate min-w-0">
              {qa.activePasses && qa.activePasses.length > 0 ? qa.activePasses.join('→') : qa.rendererName}
            </span>
            <span className="shrink-0 text-[#6e879c]">{qa.gpuMemoryNote}</span>
          </div>
        </div>
      </div>

      {/* Recoverable WebGL Context Loss Banner */}
      {(qa.contextState === 'lost' || qa.contextState === 'failed') && (
        <div
          data-testid="webgl-context-lost-banner"
          className="fixed top-3 left-1/2 -translate-x-1/2 z-[75] px-4 py-2 bg-[#2a1012]/95 border border-[#f06e62] text-[#fde8e6] text-xs font-semibold tracking-wider uppercase shadow-xl"
        >
          Graphics context interrupted — recovering renderer…
        </div>
      )}

      {/* Multi-Touch / Pointer Input Visualizer */}
      {pointers.length > 0 && (
        <div
          data-testid="qa-touch-visualizer"
          className="fixed inset-0 z-[66] pointer-events-none select-none overflow-hidden"
        >
          {pointers.map((pt) => (
            <div
              key={pt.id}
              style={{
                transform: `translate(${pt.x - 22}px, ${pt.y - 22}px)`,
                opacity: pt.opacity,
              }}
              className="fixed top-0 left-0 w-11 h-11 rounded-full border-2 border-[#64d8ff] bg-[#64d8ff]/15 flex items-center justify-center transition-opacity duration-100"
            >
              <span className="w-1.5 h-1.5 rounded-full bg-[#ffdf7a]" />
              <span className="absolute -top-4 left-1/2 -translate-x-1/2 px-1 bg-[#070b10]/90 text-[8.5px] font-mono text-[#64d8ff] whitespace-nowrap">
                #{pt.id} {pt.x},{pt.y}
              </span>
            </div>
          ))}
        </div>
      )}
    </>
  );
});


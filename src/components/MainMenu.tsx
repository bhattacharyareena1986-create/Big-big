import React, { useCallback, useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  FastForward,
  Play,
  RotateCcw,
  Shield,
  Sliders,
  Users,
  FolderOpen,
  LogOut,
  Award,
  AlertTriangle,
  Sparkles,
  Volume2,
  VolumeX,
  Globe,
  WifiOff,
  Newspaper,
  Activity,
} from 'lucide-react';
import { bengaliVoice, type VoiceAvailabilitySnapshot } from '../game/bengaliVoice';
import { useTitleFpsSnapshot, useTrailerProgressSnapshot } from '../game/hudStore';
import { getOnlineCapabilities, onlineService, type HybridOnlineState } from '../game/onlineService';
import { GameSettings, HudSnapshot, SaveSlotData } from '../game/types';
import { isNativeCapacitor, PWAInstallButton } from './PWAInstallButton';
import { MainMenuSilkWebOverlay, RainbowKineticText } from './RainbowKineticText';
import { TitleLockup } from './TitleLockup';

interface MainMenuProps {
  hud: HudSnapshot;
  settings: GameSettings;
  latestSave: SaveSlotData | null;
  safeUiMode?: boolean;
  modalOpen?: boolean;
  onToggleVoiceMute: () => void;
  onSkipTrailer: () => void;
  onReplayTrailer: () => void;
  onReplayIntro: () => void;
  onNewGame: () => void;
  onContinue: () => void;
  onOpenLoad: () => void;
  onOpenMissions: () => void;
  onOpenCustomize: () => void;
  onOpenOnlineHub: () => void;
  onOpenSettings: () => void;
  onOpenGeminiTesting: () => void;
  onOpenCredits: () => void;
  onExit: () => void;
}

const MENU_EMBERS = [
  { id: 1, left: '6%', top: '86%', size: 2.5, color: '#f2be63', drift: '14px', dur: '4.8s', delay: '0s' },
  { id: 2, left: '15%', top: '78%', size: 2, color: '#e5624c', drift: '-10px', dur: '5.4s', delay: '1.1s' },
  { id: 3, left: '24%', top: '90%', size: 2.5, color: '#f5cc7a', drift: '18px', dur: '4.5s', delay: '0.6s' },
  { id: 4, left: '32%', top: '82%', size: 2, color: '#5bc7ff', drift: '-12px', dur: '5.2s', delay: '1.8s' },
  { id: 5, left: '10%', top: '65%', size: 2, color: '#f0b654', drift: '12px', dur: '5.9s', delay: '2.2s' },
  { id: 6, left: '38%', top: '88%', size: 2.5, color: '#e8734d', drift: '16px', dur: '4.9s', delay: '0.9s' },
];

const MENU_FIREFLIES = [
  { id: 1, left: '46%', top: '76%', size: 3.5, dx: '18px', dy: '-30px', dur: '6.8s', delay: '0s' },
  { id: 2, left: '54%', top: '62%', size: 3, dx: '-14px', dy: '-26px', dur: '7.4s', delay: '1.2s' },
  { id: 3, left: '63%', top: '80%', size: 4, dx: '22px', dy: '-36px', dur: '6.2s', delay: '2.1s' },
  { id: 4, left: '72%', top: '54%', size: 3, dx: '-18px', dy: '-24px', dur: '8.1s', delay: '0.6s' },
  { id: 5, left: '81%', top: '72%', size: 3.5, dx: '14px', dy: '-32px', dur: '7.0s', delay: '3.0s' },
  { id: 6, left: '88%', top: '44%', size: 2.5, dx: '-16px', dy: '-22px', dur: '6.6s', delay: '1.7s' },
  { id: 7, left: '49%', top: '34%', size: 3, dx: '16px', dy: '-20px', dur: '7.8s', delay: '2.6s' },
  { id: 8, left: '68%', top: '38%', size: 3.5, dx: '-12px', dy: '-28px', dur: '7.2s', delay: '0.9s' },
  { id: 9, left: '76%', top: '86%', size: 3, dx: '20px', dy: '-34px', dur: '6.5s', delay: '3.6s' },
  { id: 10, left: '92%', top: '66%', size: 3, dx: '-14px', dy: '-24px', dur: '7.5s', delay: '1.9s' },
] as const;

interface TapSparkParticle {
  id: number;
  x: number;
  y: number;
  dx: string;
  dy: string;
  color: string;
}

const TAP_SPARK_COLORS = ['#ffe066', '#ff9f1c', '#00f5d4', '#ff2a5f'];

function getCommanderGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return 'GOOD MORNING, COMMANDER';
  if (hour < 18) return 'GOOD AFTERNOON, COMMANDER';
  return 'GOOD EVENING, COMMANDER';
}

const pointerDownHandledAtMap = new WeakMap<EventTarget, number>();
const lastElementTriggerAtMap = new WeakMap<EventTarget, number>();

export function instantPress(
  action: () => void,
  disabled = false,
  onSpark?: (x: number, y: number) => void,
) {
  const triggerElement = (target: EventTarget | null): boolean => {
    if (disabled) return false;
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (target) {
      const prevAt = lastElementTriggerAtMap.get(target) ?? 0;
      if (now - prevAt < 140) return false;
      lastElementTriggerAtMap.set(target, now);
    }
    action();
    return true;
  };
  return {
    onPointerDown: (e: React.PointerEvent<HTMLElement>) => {
      if (disabled) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      e.stopPropagation();
      const target = e.currentTarget;
      const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
      pointerDownHandledAtMap.set(target, now);
      onSpark?.(e.clientX, e.clientY);
      triggerElement(target);
    },
    onClick: (e: React.MouseEvent<HTMLElement>) => {
      e.stopPropagation();
      if (disabled) return;
      const target = e.currentTarget;
      const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
      const handledAt = pointerDownHandledAtMap.get(target) ?? 0;
      // Only suppress click when pointerdown ALREADY handled this exact tap;
      // synthetic clicks, accessibility taps, or cancelled pointerdowns still execute cleanly!
      if (handledAt > 0 && now - handledAt < 650) {
        return;
      }
      onSpark?.(e.clientX, e.clientY);
      triggerElement(target);
    },
    onKeyDown: (e: React.KeyboardEvent<HTMLElement>) => {
      if (disabled) return;
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        e.stopPropagation();
        triggerElement(e.currentTarget);
      }
    },
  };
}

const TrailerProgressBar = React.memo(function TrailerProgressBar({
  fallbackProgress,
}: {
  fallbackProgress: number;
}) {
  const pct = useTrailerProgressSnapshot(fallbackProgress);
  return (
    <div className="flex-1 h-1 bg-[#1e262f] overflow-hidden">
      <div
        className="h-full bg-[#cfa253] transition-[width] duration-200"
        style={{ width: `${pct}%` }}
      />
    </div>
  );
});

const MenuFpsPill = React.memo(function MenuFpsPill({
  fallbackFps,
  safeUiMode = false,
}: {
  fallbackFps: number;
  safeUiMode?: boolean;
}) {
  const liveFps = useTitleFpsSnapshot(fallbackFps);
  if (safeUiMode || liveFps <= 0) {
    return (
      <span
        data-testid="menu-fps-pill"
        className="font-mono text-[9px] sm:text-[10px] font-bold tracking-[0.12em] tabular-nums text-[#f59e0b] bg-[#1a1308]/85 border border-[#f59e0b]/45 px-1.5 py-0.5 whitespace-nowrap"
      >
        0 FPS · SAFE UI
      </span>
    );
  }
  const smoothnessLabel = liveFps >= 52 ? 'TURBO' : liveFps >= 34 ? 'SMOOTH' : 'STEADY';
  return (
    <span
      data-testid="menu-fps-pill"
      className="font-mono text-[9px] sm:text-[10px] font-bold tracking-[0.12em] tabular-nums text-[#6be0a6] bg-[#080d13]/78 border border-[#6be0a6]/35 px-1.5 py-0.5 whitespace-nowrap"
    >
      {liveFps} FPS · {smoothnessLabel}
    </span>
  );
});

export const MainMenu = React.memo(function MainMenu({
  hud,
  settings,
  latestSave,
  safeUiMode = false,
  modalOpen = false,
  onToggleVoiceMute,
  onSkipTrailer,
  onReplayTrailer,
  onReplayIntro,
  onNewGame,
  onContinue,
  onOpenLoad,
  onOpenMissions,
  onOpenCustomize,
  onOpenOnlineHub,
  onOpenSettings,
  onOpenGeminiTesting,
  onOpenCredits,
  onExit,
}: MainMenuProps) {
  const [confirmOverwrite, setConfirmOverwrite] = useState(false);
  const [isBackgrounded, setIsBackgrounded] = useState(false);
  const [easterEggActive, setEasterEggActive] = useState(false);
  const [tapSparks, setTapSparks] = useState<TapSparkParticle[]>([]);
  const easterEggTimerRef = useRef<number | null>(null);
  const sparkIdRef = useRef(0);
  const sparkTimersRef = useRef<number[]>([]);
  const [voiceSnap, setVoiceSnap] = useState<VoiceAvailabilitySnapshot>(() =>
    bengaliVoice.getSnapshot(),
  );
  const [onlineSnap, setOnlineSnap] = useState<HybridOnlineState>(() =>
    onlineService.getState(),
  );
  const onlineCaps = getOnlineCapabilities();

  useEffect(() => {
    const onVis = () => setIsBackgrounded(document.hidden);
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);

  useEffect(() => {
    return () => {
      if (easterEggTimerRef.current !== null) {
        window.clearTimeout(easterEggTimerRef.current);
      }
      for (const t of sparkTimersRef.current) {
        window.clearTimeout(t);
      }
      sparkTimersRef.current = [];
    };
  }, []);

  const spawnTapSparks = useCallback((clientX: number, clientY: number) => {
    if (
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    ) {
      return;
    }
    const burstIds: number[] = [];
    const burst: TapSparkParticle[] = [0, 1, 2, 3].map((idx) => {
      const id = ++sparkIdRef.current;
      burstIds.push(id);
      const angle = (Math.PI / 2) * idx + (idx % 2 === 0 ? 0.45 : -0.35);
      const dist = 16 + (idx % 2) * 8;
      return {
        id,
        x: clientX,
        y: clientY,
        dx: `${Math.round(Math.cos(angle) * dist)}px`,
        dy: `${Math.round(Math.sin(angle) * dist)}px`,
        color: TAP_SPARK_COLORS[idx % TAP_SPARK_COLORS.length],
      };
    });
    setTapSparks((prev) => [...prev.slice(-8), ...burst]);
    const tid = window.setTimeout(() => {
      setTapSparks((prev) => prev.filter((p) => !burstIds.includes(p.id)));
      sparkTimersRef.current = sparkTimersRef.current.filter((id) => id !== tid);
    }, 360);
    sparkTimersRef.current.push(tid);
  }, []);

  const triggerTitleEasterEgg = useCallback(() => {
    if (easterEggTimerRef.current !== null) {
      window.clearTimeout(easterEggTimerRef.current);
    }
    setEasterEggActive(true);
    easterEggTimerRef.current = window.setTimeout(() => {
      setEasterEggActive(false);
      easterEggTimerRef.current = null;
    }, 1550);
  }, []);

  useEffect(() => bengaliVoice.subscribe(setVoiceSnap), []);
  useEffect(() => onlineService.subscribe(setOnlineSnap), []);

  // OPENING PROMOTIONAL TRAILER OVERLAY (Compact Bottom Cinematic Bar — 80%+ Center 3D Viewport Unobstructed)
  if (hud.phase === 'trailer') {
    const trailerSubtitle =
      settings.subtitleLanguage === 'en'
        ? hud.trailerSceneCaption
        : settings.subtitleLanguage === 'hi'
          ? hud.trailerSceneHiText || hud.trailerSceneCaption
          : hud.trailerSceneBnText;

    return (
      <div className="fixed inset-0 z-20 pointer-events-none flex flex-col justify-between">
        {/* Compact top header strip (safe-area inset protected against Android status bar) */}
        <div
          data-testid="trailer-header-bar"
          className="w-full min-h-8 sm:min-h-10 pb-1.5 bg-[#070a0d]/75 border-b border-[#cfa253]/25 flex items-center justify-between px-3 sm:px-6 pointer-events-auto"
          style={{ paddingTop: 'max(0.45rem, env(safe-area-inset-top, 0px))' }}
        >
          <div className="flex items-center gap-2 text-[9px] sm:text-[11px] tracking-[0.2em] uppercase text-[#c7b99e]">
            <span className="font-cinzel font-bold text-[#e2b45d]">THRONE OF IMMORTALS</span>
            <span className="hidden sm:inline text-[#6e7782]">·</span>
            <span className="hidden sm:inline text-[#9da5af]">OFFICIAL OPENING TRAILER</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              data-testid="trailer-voice-toggle"
              {...instantPress(onToggleVoiceMute)}
              aria-label={settings.bengaliVoiceEnabled && !settings.muted ? 'Mute Voice Narration' : 'Unmute Voice Narration'}
              className="flex items-center gap-1.5 px-2.5 py-1 bg-[#141b23]/90 hover:bg-[#1e2834] text-[#e6e0d2] border border-[#cfa253]/45 text-[9px] sm:text-[11px] font-semibold tracking-[0.14em] uppercase transition-colors cursor-pointer touch-none"
            >
              {settings.bengaliVoiceEnabled && !settings.muted ? (
                <Volume2 className="w-3 h-3 text-[#cfa253]" />
              ) : (
                <VolumeX className="w-3 h-3 text-[#e06558]" />
              )}
              <span className="hidden sm:inline">
                {settings.bengaliVoiceEnabled && !settings.muted ? 'VOICE' : 'MUTED'}
              </span>
            </button>
            <button
              type="button"
              {...instantPress(onSkipTrailer)}
              data-skip-trailer="true"
              className="flex items-center gap-1.5 px-3 py-1 sm:px-3.5 sm:py-1.5 bg-[#1a222b] hover:bg-[#cfa253] hover:text-[#0a0d11] text-[#e6e0d2] border border-[#cfa253]/70 text-[10px] sm:text-xs font-bold tracking-[0.16em] uppercase transition-colors cursor-pointer touch-none"
            >
              <span>SKIP TRAILER</span>
              <FastForward className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Sleek semi-transparent bottom cinematic bar (bottom: 12px, max-height: 18%) leaving center 80%+ 3D scene clear */}
        <div
          data-testid="trailer-bottom-cinematic-bar"
          className="w-full px-3 sm:px-6 pb-3 flex flex-col items-center justify-end gap-1.5"
          style={{ maxHeight: '18vh' }}
        >
          {hud.trailerSceneIndex >= 5 ? (
            <motion.div
              key="trailer-finale-logo"
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ duration: 0.5, ease: [0.16, 1, 0.3, 1] }}
              className="scale-75 sm:scale-90 origin-bottom"
            >
              <TitleLockup />
            </motion.div>
          ) : (
            <div
              data-testid="trailer-subtitle-box"
              className="w-full max-w-3xl bg-[#06090d]/72 border border-[#cfa253]/35 px-3 py-1.5 sm:px-4 sm:py-2 shadow-lg"
            >
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <div className="flex items-baseline gap-2 min-w-0">
                  <h2 className="font-cinzel text-[11px] sm:text-sm font-bold tracking-[0.14em] text-[#f0cf88] hud-text-shadow truncate">
                    {hud.trailerSceneTitle}
                  </h2>
                  <span className="hidden md:inline text-[10px] text-[#b8b2a6] truncate">
                    — {hud.trailerSceneCaption}
                  </span>
                </div>
                {settings.subtitlesEnabled && trailerSubtitle && (
                  <div className="flex items-center gap-1.5">
                    <span className="text-[8px] sm:text-[9px] font-bold tracking-[0.18em] uppercase text-amber-300">
                      NARRATOR · {settings.subtitleLanguage === 'bn' ? 'বাংলা' : settings.subtitleLanguage.toUpperCase()}
                    </span>
                    {voiceSnap.status === 'speaking' && (
                      <span className="inline-flex items-end gap-0.5 h-2" aria-hidden="true">
                        <span className="w-0.5 h-1.5 bg-amber-400 animate-pulse" />
                        <span className="w-0.5 h-2 bg-amber-300 animate-pulse" />
                        <span className="w-0.5 h-1 bg-amber-400 animate-pulse" />
                      </span>
                    )}
                  </div>
                )}
              </div>
              {settings.subtitlesEnabled && trailerSubtitle && (
                <p className="mt-0.5 text-[11px] sm:text-xs lg:text-sm font-medium text-white leading-tight hud-text-shadow line-clamp-2">
                  {trailerSubtitle}
                </p>
              )}
            </div>
          )}

          {/* Compact progress & skip hint row */}
          <div className="w-full max-w-3xl flex items-center justify-between gap-4 bg-[#070a0d]/80 border border-[#cfa253]/20 px-3 py-1">
            <TrailerProgressBar fallbackProgress={hud.trailerProgress} />
            <span className="text-[8px] sm:text-[10px] tracking-[0.18em] uppercase text-[#98a1ab] whitespace-nowrap">
              TAP SKIP OR PRESS SPACE / ESC
            </span>
          </div>
        </div>
      </div>
    );
  }

  // CINEMATIC HORIZONTAL 3D MAIN MENU (Optimized for Android Landscape 844x390 & Desktop Widescreen)
  if (hud.phase !== 'title') return null;

  const latestNews = onlineSnap.news[0];
  const unclaimedCount = onlineSnap.challenges.filter((c) => c.progress >= c.target && !c.claimed).length;
  const commanderGreeting = getCommanderGreeting();
  const initialMenuFps = Math.max(0, Math.round(hud.qaMetrics?.fps ?? 0));

  return (
    <div
      data-testid="main-menu"
      className="fixed inset-0 z-20 pointer-events-none flex flex-col justify-between px-4 py-2 sm:px-6 sm:py-2.5 lg:px-12 lg:py-8 overflow-hidden"
    >
      {/* Left-edge cinematic scrim leaving right 55%+ completely unobstructed for Live 3D Hero & Koda */}
      <div
        className="fixed inset-y-0 left-0 w-[62%] sm:w-[54%] lg:w-[46%] pointer-events-none"
        style={{
          background:
            'linear-gradient(90deg, rgba(5,7,10,0.92) 0%, rgba(6,9,13,0.74) 64%, rgba(6,9,13,0) 100%)',
        }}
      />

      {/* Non-Annoying 10s Interval / 3s Display Top-Right Corner Silk Web */}
      <MainMenuSilkWebOverlay paused={isBackgrounded || hud.phase !== 'title'} />

      {/* Huge 3D Rainbow Kinetic Title with Low-Flame Spiders anchored at VERY TOP of right-hand Hero Showcase */}
      {!modalOpen && (
        <div
          data-testid="main-menu-hero3d-slot"
          className="fixed top-2 sm:top-3 lg:top-5 right-2 sm:right-4 lg:right-8 left-[42%] sm:left-[40%] lg:left-[38%] z-10 pointer-events-none flex justify-center"
        >
          <RainbowKineticText
            variant="hero3d"
            text="THRONE OF IMMORTALS"
            paused={isBackgrounded || hud.phase !== 'title'}
            onEasterEggTrigger={triggerTitleEasterEgg}
          />
        </div>
      )}

      {/* Secret 3-Tap Title Easter Egg Starburst + Micro-Toast */}
      {easterEggActive && (
        <div
          data-testid="title-easter-egg-toast"
          aria-live="polite"
          className="fixed top-[92px] sm:top-[112px] lg:top-[146px] right-4 sm:right-8 left-[42%] sm:left-[40%] lg:left-[38%] z-30 pointer-events-none select-none flex flex-col items-center justify-center"
        >
          <span
            aria-hidden="true"
            className="ti-easter-burst absolute w-24 h-24 rounded-full"
            style={{
              background:
                'radial-gradient(circle, rgba(255,224,102,0.85) 0%, rgba(0,245,212,0.5) 45%, rgba(255,42,95,0) 75%)',
            }}
          />
          <div className="relative px-3.5 py-1.5 bg-[#090e15]/92 border border-[#cfa253]/85 text-[10px] sm:text-xs font-cinzel font-bold tracking-[0.2em] uppercase text-[#ffe082] shadow-[0_0_24px_rgba(255,214,102,0.4)]">
            FORGED BY SANDEEP BHATTACHARYA
          </div>
        </div>
      )}

      {/* Ambient Golden Fireflies drifting gently across right-side 3D hero viewport */}
      <div aria-hidden="true" className="fixed inset-0 overflow-hidden pointer-events-none">
        {MENU_FIREFLIES.map((ff) => {
          const dxNum = parseFloat(ff.dx) || 16;
          const dyNum = parseFloat(ff.dy) || -24;
          return (
            <span
              key={ff.id}
              className="ti-firefly-dot"
              style={
                {
                  left: ff.left,
                  top: ff.top,
                  width: `${ff.size}px`,
                  height: `${ff.size}px`,
                  animationPlayState: isBackgrounded ? 'paused' : 'running',
                  '--ff-x': ff.dx,
                  '--ff-y': ff.dy,
                  '--ff-x2': `${Math.round(-dxNum * 0.75)}px`,
                  '--ff-y2': `${Math.round(dyNum * 1.8)}px`,
                  '--ff-dur': ff.dur,
                  '--ff-delay': ff.delay,
                } as React.CSSProperties
              }
            />
          );
        })}
      </div>

      {/* Menu Button Micro-Spark Tap Burst Pool */}
      {tapSparks.length > 0 && (
        <div aria-hidden="true" className="fixed inset-0 z-40 pointer-events-none overflow-hidden">
          {tapSparks.map((sp) => (
            <span
              key={sp.id}
              className="ti-tap-spark"
              style={
                {
                  left: `${sp.x}px`,
                  top: `${sp.y}px`,
                  backgroundColor: sp.color,
                  boxShadow: `0 0 8px ${sp.color}`,
                  '--tx': sp.dx,
                  '--ty': sp.dy,
                } as React.CSSProperties
              }
            />
          ))}
        </div>
      )}

      {/* Subtle Floating Ember Micro-Animations along left edge (paused when backgrounded) */}
      <div aria-hidden="true" className="fixed inset-y-0 left-0 w-[44%] overflow-hidden pointer-events-none">
        {MENU_EMBERS.map((e) => (
          <span
            key={e.id}
            className="ti-ember-mote absolute rounded-full"
            style={
              {
                left: e.left,
                top: e.top,
                width: `${e.size}px`,
                height: `${e.size}px`,
                backgroundColor: e.color,
                boxShadow: `0 0 ${e.size * 3}px ${e.color}`,
                animationPlayState: isBackgrounded ? 'paused' : 'running',
                '--ember-drift': e.drift,
                '--ember-dur': e.dur,
                '--ember-delay': e.delay,
              } as React.CSSProperties
            }
          />
        ))}
      </div>

      {/* Top Row: Left Full Lossless Game Logo */}
      <div className="relative z-10 flex items-start justify-between gap-3 shrink-0">
        {!modalOpen && (
          <motion.div
            initial={{ opacity: 0, y: -12, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{ duration: 0.65, ease: [0.16, 1, 0.3, 1] }}
            className="max-w-[36vw] sm:max-w-[32vw] lg:max-w-md shrink-0"
          >
            <TitleLockup />
          </motion.div>
        )}
      </div>

      {/* Bottom-Right Live News Card + Time-of-Day Commander Greeting (never overlaps 3D hero title, silk web, or bottom bar) */}
      {latestNews && (
        <div className="hidden sm:block fixed bottom-12 lg:bottom-16 right-4 lg:right-8 z-20 pointer-events-auto">
          <button
            type="button"
            data-testid="menu-news-strip"
            {...instantPress(onOpenOnlineHub, false, spawnTapSparks)}
            className="ti-rgb-box flex max-w-[240px] lg:max-w-[300px] flex-col items-start text-left px-3 py-1.5 lg:px-3.5 lg:py-2 bg-[#090e14]/88 hover:bg-[#111923]/94 border border-[#cfa253]/45 hover:border-[#cfa253] active:scale-[0.97] transition-transform duration-75 cursor-pointer touch-manipulation"
          >
            <div
              data-testid="menu-commander-greeting"
              className="w-full text-[8.5px] lg:text-[9.5px] font-bold uppercase tracking-[0.18em] text-[#ffe082] truncate"
            >
              {commanderGreeting}
            </div>
            <div className="mt-0.5 w-full flex items-center justify-between gap-2 text-[9px] font-bold uppercase tracking-[0.15em]">
              <span className="flex items-center gap-1 text-[#cfa253] truncate">
                <Newspaper className="w-3 h-3 shrink-0" />
                {latestNews.tag} · {latestNews.date}
              </span>
              <span
                data-testid="menu-online-status-badge"
                className={`flex items-center gap-1 shrink-0 ${
                  onlineCaps.firebaseConfigured && onlineCaps.browserOnline
                    ? 'text-[#62d69f]'
                    : onlineCaps.browserOnline
                      ? 'text-[#cfa253]'
                      : 'text-[#9aa6b2]'
                }`}
              >
                {onlineCaps.firebaseConfigured && onlineCaps.browserOnline ? (
                  <Globe className="w-2.5 h-2.5" />
                ) : (
                  <WifiOff className="w-2.5 h-2.5" />
                )}
                {onlineCaps.connectionLabel}
              </span>
            </div>
            <div className="mt-0.5 text-[10px] lg:text-xs font-bold text-[#f0eae0] truncate w-full">
              {latestNews.title}
            </div>
          </button>
        </div>
      )}

      {/* Left-Aligned Horizontal-Compact Menu Stack with Periodic Animated RGB Border */}
      <motion.nav
        aria-label="Main Menu"
        initial={{ opacity: 0, x: -16 }}
        animate={{ opacity: 1, x: 0 }}
        transition={{ duration: 0.55, delay: 0.14, ease: [0.16, 1, 0.3, 1] }}
        className="ti-rgb-box relative z-10 pointer-events-auto w-full max-w-[300px] sm:max-w-[325px] lg:max-w-[356px] flex flex-col gap-0.5 sm:gap-1 lg:gap-1.5 my-auto p-1 sm:p-1.5 lg:p-2 bg-[#080d13]/72 border border-[#cfa253]/30"
      >
        {!confirmOverwrite ? (
          <button
            type="button"
            data-start="true"
            {...instantPress(() => {
              if (latestSave) {
                setConfirmOverwrite(true);
              } else {
                onNewGame();
              }
            }, false, spawnTapSparks)}
            className="group relative overflow-hidden flex items-center justify-between px-4 py-1.5 lg:px-5 lg:py-2.5 bg-[#cfa253] hover:bg-[#e3b868] active:scale-[0.97] text-[#0b0e12] font-bold tracking-[0.18em] text-xs lg:text-sm uppercase border border-[#f0cf88] transition-transform duration-75 cursor-pointer touch-manipulation"
          >
            {/* Subtle animated metallic sheen micro-sweep */}
            <span
              aria-hidden="true"
              className="ti-btn-sheen-run absolute inset-y-0 left-0 w-1/3 bg-gradient-to-r from-transparent via-white/35 to-transparent pointer-events-none"
            />
            <span className="relative flex items-center gap-2">
              <Play className="w-3.5 h-3.5 lg:w-4 lg:h-4 fill-current transition-transform duration-150 group-hover:translate-x-0.5" />
              NEW GAME
            </span>
            <span className="relative text-[9px] lg:text-[10px] tracking-[0.15em] opacity-80">ENTER</span>
          </button>
        ) : (
          <div className="p-2.5 lg:p-3 bg-[#141012]/95 border border-[#cfa253] space-y-1.5 lg:space-y-2">
            <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[#e6be70]">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              <span>Overwrite Active Autosave?</span>
            </div>
            <p className="text-[10px] lg:text-[11px] text-[#c9c3b6] font-body leading-snug">
              Starting a new campaign overwrites your latest autosave ({latestSave?.missionTitle}). Manual save slots are preserved.
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                {...instantPress(() => {
                  setConfirmOverwrite(false);
                  onNewGame();
                })}
                className="flex-1 py-1.5 bg-[#cfa253] hover:bg-[#e5b865] text-[#090d11] text-[10px] lg:text-[11px] font-bold uppercase tracking-wider cursor-pointer touch-none"
              >
                CONFIRM NEW
              </button>
              <button
                type="button"
                {...instantPress(() => setConfirmOverwrite(false))}
                className="px-3 py-1.5 bg-[#1b242e] hover:bg-[#263240] text-[#e6e0d2] text-[10px] lg:text-[11px] font-bold uppercase border border-[#3a4654] cursor-pointer touch-none"
              >
                CANCEL
              </button>
            </div>
          </div>
        )}

        <button
          type="button"
          disabled={!latestSave}
          {...instantPress(onContinue, !latestSave, spawnTapSparks)}
          className="flex items-center justify-between px-4 py-1.5 lg:px-5 lg:py-2 bg-[#121820]/90 hover:bg-[#1d2733] hover:translate-x-0.5 active:scale-[0.97] disabled:opacity-45 disabled:cursor-not-allowed disabled:hover:translate-x-0 text-[#e6e0d2] font-semibold tracking-[0.16em] text-[11px] lg:text-sm uppercase border border-[#3a4552] hover:border-[#cfa253]/70 transition-transform duration-75 cursor-pointer touch-manipulation"
        >
          <span className="flex items-center gap-2">
            <RotateCcw className="w-3.5 h-3.5 lg:w-4 lg:h-4 text-[#cfa253]" />
            CONTINUE
          </span>
          {latestSave && (
            <span className="text-[9px] lg:text-[10px] text-[#9fa8b2] truncate max-w-[120px]">
              {latestSave.missionTitle.split(':')[0]}
            </span>
          )}
        </button>

        <div className="grid grid-cols-2 gap-1 lg:gap-1.5">
          <button
            type="button"
            {...instantPress(onOpenLoad, false, spawnTapSparks)}
            className="flex items-center gap-1.5 px-3 py-1.5 lg:px-3.5 lg:py-2 bg-[#0f141a]/90 hover:bg-[#1a232d] hover:translate-x-0.5 active:scale-[0.97] text-[#d9d4c7] text-[10px] lg:text-xs font-semibold tracking-[0.13em] uppercase border border-[#2d3742] hover:border-[#cfa253]/60 transition-transform duration-75 cursor-pointer whitespace-nowrap touch-manipulation"
          >
            <FolderOpen className="w-3 h-3 lg:w-3.5 lg:h-3.5 text-[#cfa253] shrink-0" />
            LOAD GAME
          </button>

          <button
            type="button"
            {...instantPress(onOpenMissions, false, spawnTapSparks)}
            className="flex items-center gap-1.5 px-3 py-1.5 lg:px-3.5 lg:py-2 bg-[#0f141a]/90 hover:bg-[#1a232d] hover:translate-x-0.5 active:scale-[0.97] text-[#d9d4c7] text-[10px] lg:text-xs font-semibold tracking-[0.13em] uppercase border border-[#2d3742] hover:border-[#cfa253]/60 transition-transform duration-75 cursor-pointer whitespace-nowrap touch-manipulation"
          >
            <Shield className="w-3 h-3 lg:w-3.5 lg:h-3.5 text-[#cfa253] shrink-0" />
            MISSIONS
          </button>

          <button
            type="button"
            {...instantPress(onOpenCustomize, false, spawnTapSparks)}
            className="col-span-2 flex items-center justify-between px-3 py-1.5 lg:px-3.5 lg:py-2 bg-[#0f141a]/90 hover:bg-[#1a232d] hover:translate-x-0.5 active:scale-[0.97] text-[#e6e0d2] text-[10px] lg:text-xs font-semibold tracking-[0.13em] uppercase border border-[#2d3742] hover:border-[#cfa253]/60 transition-transform duration-75 cursor-pointer touch-manipulation"
          >
            <span className="flex items-center gap-1.5">
              <Users className="w-3 h-3 lg:w-3.5 lg:h-3.5 text-[#cfa253] shrink-0" />
              CHARACTER CUSTOMIZATION
            </span>
            <span className="text-[9px] lg:text-[10px] text-[#cfa253] tabular-nums">{hud.credits} CR</span>
          </button>

          {/* ONLINE HYBRID HUB (Profile, Achievements, Daily/Weekly, Cloud Sync, Leaderboard, News & DLC) */}
          <button
            type="button"
            data-testid="menu-online-hub-btn"
            {...instantPress(onOpenOnlineHub, false, spawnTapSparks)}
            className="col-span-2 flex items-center justify-between px-3 py-1.5 lg:px-3.5 lg:py-2 bg-[#0e161f]/92 hover:bg-[#172433] hover:translate-x-0.5 active:scale-[0.97] text-[#e8eef5] text-[10px] lg:text-xs font-semibold tracking-[0.13em] uppercase border border-[#2f4558] hover:border-[#64d8ff]/80 transition-transform duration-75 cursor-pointer touch-manipulation"
          >
            <span className="flex items-center gap-1.5 min-w-0 truncate">
              <Globe className="w-3 h-3 lg:w-3.5 lg:h-3.5 text-[#64d8ff] shrink-0" />
              <span className="truncate">COMMAND HUB · {onlineSnap.profile.callsign}</span>
            </span>
            <span className="flex items-center gap-1.5 shrink-0 text-[9px] lg:text-[10px] tabular-nums">
              {unclaimedCount > 0 && (
                <span className="px-1 py-0.5 bg-[#cfa253] text-[#090d11] font-bold leading-none">
                  {unclaimedCount} NEW
                </span>
              )}
              <span className="text-[#64d8ff]">LV.{onlineSnap.profile.level}</span>
            </span>
          </button>

          <div className="col-span-2 grid grid-cols-[0.88fr_1.34fr_0.82fr] gap-1 lg:gap-1.5">
            <button
              type="button"
              {...instantPress(onOpenSettings, false, spawnTapSparks)}
              className="flex items-center justify-center gap-1 px-1.5 py-1.5 lg:px-2 lg:py-2 bg-[#0f141a]/90 hover:bg-[#1a232d] hover:translate-x-0.5 active:scale-[0.97] text-[#d9d4c7] text-[9px] lg:text-[10px] font-semibold tracking-[0.06em] lg:tracking-[0.08em] uppercase border border-[#2d3742] hover:border-[#cfa253]/60 transition-transform duration-75 cursor-pointer whitespace-nowrap touch-manipulation"
            >
              <Sliders className="w-2.5 h-2.5 lg:w-3 lg:h-3 text-[#cfa253] shrink-0" />
              <span>SETTINGS</span>
            </button>

            <button
              type="button"
              data-testid="menu-gemini-testing-btn"
              aria-label="Gemini Testing"
              {...instantPress(onOpenGeminiTesting, false, spawnTapSparks)}
              className="flex items-center justify-center gap-1 px-1.5 py-1.5 lg:px-2 lg:py-2 bg-[#0d1721]/92 hover:bg-[#152838] hover:translate-x-0.5 active:scale-[0.97] text-[#64d8ff] text-[8.5px] sm:text-[9px] lg:text-[9.5px] font-bold tracking-[0.04em] lg:tracking-[0.06em] uppercase border border-[#2f5268] hover:border-[#64d8ff]/85 transition-transform duration-75 cursor-pointer whitespace-nowrap touch-manipulation"
            >
              <Activity className="w-2.5 h-2.5 lg:w-3 lg:h-3 text-[#64d8ff] shrink-0" />
              <span>GEMINI TESTING</span>
            </button>

            <button
              type="button"
              {...instantPress(onOpenCredits, false, spawnTapSparks)}
              className="flex items-center justify-center gap-1 px-1.5 py-1.5 lg:px-2 lg:py-2 bg-[#0f141a]/90 hover:bg-[#1a232d] hover:translate-x-0.5 active:scale-[0.97] text-[#d9d4c7] text-[9px] lg:text-[10px] font-semibold tracking-[0.06em] lg:tracking-[0.08em] uppercase border border-[#2d3742] hover:border-[#cfa253]/60 transition-transform duration-75 cursor-pointer whitespace-nowrap touch-manipulation"
            >
              <Award className="w-2.5 h-2.5 lg:w-3 lg:h-3 text-[#cfa253] shrink-0" />
              <span>CREDITS</span>
            </button>
          </div>

          <div className="col-span-2 grid grid-cols-3 gap-1 lg:gap-1.5">
            <button
              type="button"
              {...instantPress(onReplayIntro, false, spawnTapSparks)}
              className="flex items-center justify-center gap-1 px-2 py-1 lg:py-1.5 bg-[#0b1015]/85 hover:bg-[#17202a] active:scale-[0.97] text-[#d9cfa8] text-[10px] lg:text-[11px] font-semibold tracking-[0.12em] uppercase border border-[#2b3440] hover:border-[#cfa253]/60 transition-transform duration-75 cursor-pointer whitespace-nowrap touch-manipulation"
            >
              <Sparkles className="w-3 h-3 text-[#cfa253] shrink-0" />
              INTRO
            </button>

            <button
              type="button"
              {...instantPress(onReplayTrailer, false, spawnTapSparks)}
              className="flex items-center justify-center gap-1 px-2 py-1 lg:py-1.5 bg-[#0b1015]/85 hover:bg-[#17202a] active:scale-[0.97] text-[#b4bcc5] text-[10px] lg:text-[11px] font-semibold tracking-[0.12em] uppercase border border-[#26303a] hover:border-[#cfa253]/50 transition-transform duration-75 cursor-pointer whitespace-nowrap touch-manipulation"
            >
              <Play className="w-3 h-3 text-[#cfa253] shrink-0" />
              TRAILER
            </button>

            <button
              type="button"
              {...instantPress(onExit, false, spawnTapSparks)}
              className="flex items-center justify-center gap-1 px-2 py-1 lg:py-1.5 bg-[#0b1015]/85 hover:bg-[#2a1516] active:scale-[0.97] text-[#c4928d] text-[10px] lg:text-[11px] font-semibold tracking-[0.12em] uppercase border border-[#3a2325] transition-transform duration-75 cursor-pointer whitespace-nowrap touch-manipulation"
            >
              <LogOut className="w-3 h-3 shrink-0" />
              EXIT
            </button>
          </div>
        </div>
      </motion.nav>

      {/* Bottom Safe-Margin Flat Control Hint Line + Live Smoothness Readout + Offline Android Install Trigger */}
      {!modalOpen && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.6, delay: 0.25 }}
          className="relative z-10 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[9px] sm:text-[10px] lg:text-xs tracking-[0.12em] uppercase text-[#a8b1ba] hud-text-shadow pointer-events-auto shrink-0"
        >
          <span data-testid="menu-control-hint" className="leading-snug">
            {typeof window !== 'undefined' &&
            ('ontouchstart' in window ||
              (typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0) ||
              isNativeCapacitor())
              ? 'Stick Move · Drag/Fire Aim · Toggle ADS · Tap E Interact · Pause Top-Right'
              : 'WASD Move · Mouse Aim/Fire · V FPS/TPS · E Interact · H Pet Koda · Esc Pause'}
          </span>
          <div className="flex items-center gap-2 sm:gap-3 shrink-0 ml-auto">
            {(settings.showQaOverlay || safeUiMode) && (
              <MenuFpsPill fallbackFps={initialMenuFps} safeUiMode={safeUiMode} />
            )}
            <PWAInstallButton compact />
            <span className="hidden md:inline px-2 py-0.5 bg-[#090d12]/78 border border-[#cfa253]/30 text-[#e6be70] whitespace-nowrap">
              OFFLINE-FIRST · HYBRID COMMAND
            </span>
          </div>
        </motion.div>
      )}
    </div>
  );
});


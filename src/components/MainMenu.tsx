import React, { useEffect, useState } from 'react';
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
} from 'lucide-react';
import { bengaliVoice, type VoiceAvailabilitySnapshot } from '../game/bengaliVoice';
import { getOnlineCapabilities, onlineService, type HybridOnlineState } from '../game/onlineService';
import { GameSettings, HudSnapshot, SaveSlotData } from '../game/types';
import { isNativeCapacitor, PWAInstallButton } from './PWAInstallButton';
import { TitleLockup } from './TitleLockup';

interface MainMenuProps {
  hud: HudSnapshot;
  settings: GameSettings;
  latestSave: SaveSlotData | null;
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

let lastMenuPressAt = 0;

function instantPress(action: () => void, disabled = false) {
  const triggerOnce = () => {
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (now - lastMenuPressAt < 180) return;
    lastMenuPressAt = now;
    action();
  };
  return {
    onPointerDown: (e: React.PointerEvent<HTMLElement>) => {
      if (disabled) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      e.stopPropagation();
      triggerOnce();
    },
    onClick: (e: React.MouseEvent<HTMLElement>) => {
      if (disabled) return;
      e.stopPropagation();
      if (e.detail === 0) {
        triggerOnce();
      }
    },
    onKeyDown: (e: React.KeyboardEvent<HTMLElement>) => {
      if (disabled) return;
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        e.stopPropagation();
        triggerOnce();
      }
    },
  };
}

export function MainMenu({
  hud,
  settings,
  latestSave,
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
  onOpenCredits,
  onExit,
}: MainMenuProps) {
  const [confirmOverwrite, setConfirmOverwrite] = useState(false);
  const [isBackgrounded, setIsBackgrounded] = useState(false);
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
            <div className="flex-1 h-1 bg-[#1e262f] overflow-hidden">
              <div
                className="h-full bg-[#cfa253] transition-[width] duration-200"
                style={{ width: `${Math.round(hud.trailerProgress * 100)}%` }}
              />
            </div>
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

      {/* Top Row: Left Full Lossless Game Logo + Right Compact Non-Intrusive Live News Card */}
      <div className="relative z-10 flex items-start justify-between gap-3 shrink-0">
        <motion.div
          initial={{ opacity: 0, y: -12, scale: 0.97 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ duration: 0.65, ease: [0.16, 1, 0.3, 1] }}
          className="max-w-[46vw] lg:max-w-lg shrink-0"
        >
          <TitleLockup />
        </motion.div>

        {latestNews && (
          <button
            type="button"
            data-testid="menu-news-strip"
            {...instantPress(onOpenOnlineHub)}
            className="hidden sm:flex pointer-events-auto max-w-[230px] lg:max-w-[290px] flex-col items-start text-left px-3 py-1.5 lg:px-3.5 lg:py-2 bg-[#090e14]/86 hover:bg-[#111923]/92 border border-[#cfa253]/45 hover:border-[#cfa253] transition-colors cursor-pointer touch-none"
          >
            <div className="w-full flex items-center justify-between gap-2 text-[9px] font-bold uppercase tracking-[0.16em]">
              <span className="flex items-center gap-1 text-[#cfa253]">
                <Newspaper className="w-3 h-3 shrink-0" />
                {latestNews.tag} · {latestNews.date}
              </span>
              <span
                data-testid="menu-online-status-badge"
                className={`flex items-center gap-1 ${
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
        )}
      </div>

      {/* Left-Aligned Horizontal-Compact Menu Stack (Fits cleanly on 390px-tall Android landscape & 1080p desktop) */}
      <motion.nav
        aria-label="Main Menu"
        initial={{ opacity: 0, x: -16 }}
        animate={{ opacity: 1, x: 0 }}
        transition={{ duration: 0.55, delay: 0.14, ease: [0.16, 1, 0.3, 1] }}
        className="relative z-10 pointer-events-auto w-full max-w-[300px] sm:max-w-[330px] lg:max-w-[356px] flex flex-col gap-1 lg:gap-1.5 my-auto py-0.5"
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
            })}
            className="group relative overflow-hidden flex items-center justify-between px-4 py-1.5 lg:px-5 lg:py-2.5 bg-[#cfa253] hover:bg-[#e3b868] active:scale-[0.985] text-[#0b0e12] font-bold tracking-[0.18em] text-xs lg:text-sm uppercase border border-[#f0cf88] transition-all duration-150 cursor-pointer touch-none"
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
          {...instantPress(onContinue, !latestSave)}
          className="flex items-center justify-between px-4 py-1.5 lg:px-5 lg:py-2 bg-[#121820]/90 hover:bg-[#1d2733] hover:translate-x-0.5 active:scale-[0.985] disabled:opacity-45 disabled:cursor-not-allowed disabled:hover:translate-x-0 text-[#e6e0d2] font-semibold tracking-[0.16em] text-[11px] lg:text-sm uppercase border border-[#3a4552] hover:border-[#cfa253]/70 transition-all duration-150 cursor-pointer touch-none"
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
            {...instantPress(onOpenLoad)}
            className="flex items-center gap-1.5 px-3 py-1.5 lg:px-3.5 lg:py-2 bg-[#0f141a]/90 hover:bg-[#1a232d] hover:translate-x-0.5 active:scale-[0.985] text-[#d9d4c7] text-[10px] lg:text-xs font-semibold tracking-[0.13em] uppercase border border-[#2d3742] hover:border-[#cfa253]/60 transition-all duration-150 cursor-pointer whitespace-nowrap touch-none"
          >
            <FolderOpen className="w-3 h-3 lg:w-3.5 lg:h-3.5 text-[#cfa253] shrink-0" />
            LOAD GAME
          </button>

          <button
            type="button"
            {...instantPress(onOpenMissions)}
            className="flex items-center gap-1.5 px-3 py-1.5 lg:px-3.5 lg:py-2 bg-[#0f141a]/90 hover:bg-[#1a232d] hover:translate-x-0.5 active:scale-[0.985] text-[#d9d4c7] text-[10px] lg:text-xs font-semibold tracking-[0.13em] uppercase border border-[#2d3742] hover:border-[#cfa253]/60 transition-all duration-150 cursor-pointer whitespace-nowrap touch-none"
          >
            <Shield className="w-3 h-3 lg:w-3.5 lg:h-3.5 text-[#cfa253] shrink-0" />
            MISSIONS
          </button>

          <button
            type="button"
            {...instantPress(onOpenCustomize)}
            className="col-span-2 flex items-center justify-between px-3 py-1.5 lg:px-3.5 lg:py-2 bg-[#0f141a]/90 hover:bg-[#1a232d] hover:translate-x-0.5 active:scale-[0.985] text-[#e6e0d2] text-[10px] lg:text-xs font-semibold tracking-[0.13em] uppercase border border-[#2d3742] hover:border-[#cfa253]/60 transition-all duration-150 cursor-pointer touch-none"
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
            {...instantPress(onOpenOnlineHub)}
            className="col-span-2 flex items-center justify-between px-3 py-1.5 lg:px-3.5 lg:py-2 bg-[#0e161f]/92 hover:bg-[#172433] hover:translate-x-0.5 active:scale-[0.985] text-[#e8eef5] text-[10px] lg:text-xs font-semibold tracking-[0.13em] uppercase border border-[#2f4558] hover:border-[#64d8ff]/80 transition-all duration-150 cursor-pointer touch-none"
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

          <button
            type="button"
            {...instantPress(onOpenSettings)}
            className="flex items-center gap-1.5 px-3 py-1.5 lg:px-3.5 lg:py-2 bg-[#0f141a]/90 hover:bg-[#1a232d] hover:translate-x-0.5 active:scale-[0.985] text-[#d9d4c7] text-[10px] lg:text-xs font-semibold tracking-[0.13em] uppercase border border-[#2d3742] hover:border-[#cfa253]/60 transition-all duration-150 cursor-pointer whitespace-nowrap touch-none"
          >
            <Sliders className="w-3 h-3 lg:w-3.5 lg:h-3.5 text-[#cfa253] shrink-0" />
            SETTINGS
          </button>

          <button
            type="button"
            {...instantPress(onOpenCredits)}
            className="flex items-center gap-1.5 px-3 py-1.5 lg:px-3.5 lg:py-2 bg-[#0f141a]/90 hover:bg-[#1a232d] hover:translate-x-0.5 active:scale-[0.985] text-[#d9d4c7] text-[10px] lg:text-xs font-semibold tracking-[0.13em] uppercase border border-[#2d3742] hover:border-[#cfa253]/60 transition-all duration-150 cursor-pointer whitespace-nowrap touch-none"
          >
            <Award className="w-3 h-3 lg:w-3.5 lg:h-3.5 text-[#cfa253] shrink-0" />
            CREDITS
          </button>

          <div className="col-span-2 grid grid-cols-3 gap-1 lg:gap-1.5">
            <button
              type="button"
              {...instantPress(onReplayIntro)}
              className="flex items-center justify-center gap-1 px-2 py-1 lg:py-1.5 bg-[#0b1015]/85 hover:bg-[#17202a] active:scale-[0.985] text-[#d9cfa8] text-[10px] lg:text-[11px] font-semibold tracking-[0.12em] uppercase border border-[#2b3440] hover:border-[#cfa253]/60 transition-all duration-150 cursor-pointer whitespace-nowrap touch-none"
            >
              <Sparkles className="w-3 h-3 text-[#cfa253] shrink-0" />
              INTRO
            </button>

            <button
              type="button"
              {...instantPress(onReplayTrailer)}
              className="flex items-center justify-center gap-1 px-2 py-1 lg:py-1.5 bg-[#0b1015]/85 hover:bg-[#17202a] active:scale-[0.985] text-[#b4bcc5] text-[10px] lg:text-[11px] font-semibold tracking-[0.12em] uppercase border border-[#26303a] hover:border-[#cfa253]/50 transition-all duration-150 cursor-pointer whitespace-nowrap touch-none"
            >
              <Play className="w-3 h-3 text-[#cfa253] shrink-0" />
              TRAILER
            </button>

            <button
              type="button"
              {...instantPress(onExit)}
              className="flex items-center justify-center gap-1 px-2 py-1 lg:py-1.5 bg-[#0b1015]/85 hover:bg-[#2a1516] active:scale-[0.985] text-[#c4928d] text-[10px] lg:text-[11px] font-semibold tracking-[0.12em] uppercase border border-[#3a2325] transition-all duration-150 cursor-pointer whitespace-nowrap touch-none"
            >
              <LogOut className="w-3 h-3 shrink-0" />
              EXIT
            </button>
          </div>
        </div>
      </motion.nav>

      {/* Bottom Safe-Margin Single Flat Control Hint Line + Offline Android Install Trigger */}
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ duration: 0.6, delay: 0.25 }}
        className="relative z-10 flex items-center justify-between gap-2 text-[9px] sm:text-[10px] lg:text-xs tracking-[0.14em] uppercase text-[#a8b1ba] hud-text-shadow pointer-events-auto shrink-0"
      >
        <span data-testid="menu-control-hint" className="truncate">
          {typeof window !== 'undefined' &&
          ('ontouchstart' in window ||
            (typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0) ||
            isNativeCapacitor())
            ? 'Stick Move · Drag/Fire Aim · Toggle ADS · Tap E Interact · Pause Top-Right'
            : 'WASD Move · Mouse Aim/Fire · V FPS/TPS · E Interact · H Pet Koda · Esc Pause'}
        </span>
        <div className="flex items-center gap-2 sm:gap-3 shrink-0">
          <PWAInstallButton compact />
          <span className="hidden sm:inline px-2 py-0.5 bg-[#090d12]/78 border border-[#cfa253]/30 text-[#e6be70]">
            OFFLINE-FIRST · HYBRID COMMAND
          </span>
        </div>
      </motion.div>
    </div>
  );
}

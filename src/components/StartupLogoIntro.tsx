import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { FastForward, Volume2, VolumeX } from 'lucide-react';
import { bengaliVoice, type VoiceAvailabilitySnapshot } from '../game/bengaliVoice';
import { STARTUP_INTRO_BEATS } from '../game/data';
import type { BootProgressSnapshot } from '../game/rules';
import type { GameSettings } from '../game/types';
import { GAME_LOGO_SRC } from './TitleLockup';

export const STARTUP_INTRO_VIDEO_SRC = './video/intro-video.mp4';
export const STARTUP_VIDEO_POSTER_DATA_URI =
  'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
export const STARTUP_VIDEO_DURATION_MS = 15000;
export const STARTUP_LOGO_DURATION_MS = 5000;
export const REPEAT_LAUNCH_LOGO_DURATION_MS = 3500;
export const STARTUP_CROSSFADE_MS = 400;
export const STARTUP_STAGE_FAILSAFE_MS = 6000;
const STARTUP_INTRO_SEEN_KEY = 'toi_startup_intro_seen_v1';

interface StartupLogoIntroProps {
  settings: GameSettings;
  bootProgress?: BootProgressSnapshot;
  firstFrameReady?: boolean;
  onToggleVoiceMute: () => void;
  onVideoStageDone?: () => void;
  onComplete: () => void;
  onAudioCue?: (stage: 'open' | 'reveal' | 'transition') => void;
}

interface EmberSpec {
  id: number;
  left: string;
  top: string;
  size: number;
  color: string;
  drift: string;
  dur: string;
  delay: string;
}

const INTRO_EMBERS: EmberSpec[] = [
  { id: 1, left: '8%', top: '78%', size: 3, color: '#f5b84d', drift: '22px', dur: '3.6s', delay: '0.1s' },
  { id: 2, left: '14%', top: '62%', size: 2.5, color: '#ff5244', drift: '-16px', dur: '4.1s', delay: '0.5s' },
  { id: 3, left: '21%', top: '84%', size: 3.5, color: '#f2c86b', drift: '28px', dur: '3.8s', delay: '0.9s' },
  { id: 4, left: '28%', top: '72%', size: 2, color: '#4fd1ff', drift: '-18px', dur: '4.5s', delay: '0.3s' },
  { id: 5, left: '34%', top: '86%', size: 3, color: '#f0a642', drift: '14px', dur: '3.9s', delay: '1.2s' },
  { id: 6, left: '42%', top: '82%', size: 2.5, color: '#ff6955', drift: '-22px', dur: '4.2s', delay: '0.4s' },
  { id: 7, left: '50%', top: '88%', size: 3, color: '#f7d27c', drift: '10px', dur: '3.7s', delay: '0.8s' },
  { id: 8, left: '58%', top: '80%', size: 2.5, color: '#58d4ff', drift: '20px', dur: '4.4s', delay: '0.2s' },
  { id: 9, left: '66%', top: '85%', size: 3.5, color: '#d072ff', drift: '-14px', dur: '3.9s', delay: '1.0s' },
  { id: 10, left: '73%', top: '70%', size: 2.5, color: '#4de59c', drift: '24px', dur: '4.3s', delay: '0.6s' },
  { id: 11, left: '80%', top: '83%', size: 3, color: '#61c8ff', drift: '-20px', dur: '3.6s', delay: '1.3s' },
  { id: 12, left: '87%', top: '76%', size: 2.5, color: '#f5b84d', drift: '18px', dur: '4.0s', delay: '0.3s' },
  { id: 13, left: '92%', top: '64%', size: 3, color: '#b76dff', drift: '-16px', dur: '4.6s', delay: '0.7s' },
  { id: 14, left: '18%', top: '44%', size: 2, color: '#ff8a47', drift: '16px', dur: '4.8s', delay: '1.1s' },
  { id: 15, left: '83%', top: '42%', size: 2, color: '#61d8ff', drift: '-18px', dur: '4.7s', delay: '0.9s' },
  { id: 16, left: '62%', top: '34%', size: 2, color: '#f5d282', drift: '12px', dur: '5.0s', delay: '1.4s' },
];

const FADE_OUT_MS = STARTUP_CROSSFADE_MS;

function releaseVideoElement(vid: HTMLVideoElement | null): void {
  if (!vid) return;
  try {
    vid.pause();
    vid.removeAttribute('src');
    vid.load();
  } catch {
    // Safe MediaCodec / video element teardown across browsers and Android WebView
  }
}

export function StartupLogoIntro({
  settings,
  bootProgress,
  firstFrameReady = true,
  onToggleVoiceMute,
  onVideoStageDone,
  onComplete,
  onAudioCue,
}: StartupLogoIntroProps) {
  // Fast 3.5s emblem reveal on repeat launches (full 15s intro plays on first launch or via Settings "Replay Intro")
  const [stage, setStage] = useState<'video' | 'logo'>(() => {
    try {
      if (typeof window !== 'undefined' && window.localStorage.getItem(STARTUP_INTRO_SEEN_KEY) === '1') {
        return 'logo';
      }
    } catch {
      // Ignore storage access errors
    }
    return 'video';
  });
  const [videoReady, setVideoReady] = useState(false);
  const [videoError, setVideoError] = useState<string | null>(null);
  const [videoMuted, setVideoMuted] = useState(true);
  const [videoProgress, setVideoProgress] = useState(0);
  const [exiting, setExiting] = useState(false);
  const [imageReady, setImageReady] = useState(false);
  const [logoElapsedPct, setLogoElapsedPct] = useState(0);
  const [stage2MinComplete, setStage2MinComplete] = useState(false);
  const [isBackgrounded, setIsBackgrounded] = useState(false);
  const [introBeat, setIntroBeat] = useState<'open' | 'reveal'>('open');
  const [voiceSnap, setVoiceSnap] = useState<VoiceAvailabilitySnapshot>(() =>
    bengaliVoice.getSnapshot(),
  );

  const completedRef = useRef(false);
  const videoStageDoneFiredRef = useRef(false);
  const lastSkipTriggerAtRef = useRef(0);
  const finishTimerRef = useRef<number | null>(null);
  const repeatLaunchRef = useRef(stage === 'logo');
  const effectiveLogoDurationMs = repeatLaunchRef.current
    ? REPEAT_LAUNCH_LOGO_DURATION_MS
    : STARTUP_LOGO_DURATION_MS;
  const remainingMsRef = useRef(effectiveLogoDurationMs);
  const lastTickRef = useRef<number | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const audioCueRef = useRef(onAudioCue);
  audioCueRef.current = onAudioCue;
  const onVideoStageDoneRef = useRef(onVideoStageDone);
  onVideoStageDoneRef.current = onVideoStageDone;

  useEffect(() => bengaliVoice.subscribe(setVoiceSnap), []);

  // Guarantee zero voice narration overlaps Stage 1 intro video or Stage 2 emblem logo
  useEffect(() => {
    bengaliVoice.stopAll();
  }, [stage]);

  const enterLogoStage = useCallback(() => {
    releaseVideoElement(videoRef.current);
    if (!videoStageDoneFiredRef.current) {
      videoStageDoneFiredRef.current = true;
      onVideoStageDoneRef.current?.();
    }
    setStage((prev) => (prev === 'logo' ? prev : 'logo'));
  }, []);

  const finishIntro = useCallback(() => {
    if (completedRef.current) return;
    completedRef.current = true;
    try {
      if (typeof window !== 'undefined') {
        window.localStorage.setItem(STARTUP_INTRO_SEEN_KEY, '1');
      }
    } catch {
      // Ignore storage access errors
    }
    bengaliVoice.stopAll();
    releaseVideoElement(videoRef.current);
    audioCueRef.current?.('transition');
    setExiting(true);
    if (finishTimerRef.current !== null) {
      window.clearTimeout(finishTimerRef.current);
    }
    finishTimerRef.current = window.setTimeout(() => {
      onComplete();
    }, FADE_OUT_MS);
  }, [onComplete]);

  // Stage 1: Attempt playback of /video/intro-video.mp4 (15s); gracefully fall back to Stage 2 logo if missing/blocked
  useEffect(() => {
    if (stage !== 'video') return;
    const vid = videoRef.current;
    if (!vid) {
      enterLogoStage();
      return;
    }

    let cancelled = false;
    // If video fails to decode metadata/data (e.g. broken codec or missing file), fall back cleanly to 5s logo without black hang
    const missingGuard = window.setTimeout(() => {
      if (!cancelled && vid.readyState < 2) {
        enterLogoStage();
      }
    }, 3500);

    // Hard 3.5-second fail-safe watchdog if video never starts advancing on Android WebView
    const stallWatchdog = window.setTimeout(() => {
      if (!cancelled && (vid.readyState < 2 || vid.currentTime < 0.05)) {
        enterLogoStage();
      }
    }, Math.min(STARTUP_STAGE_FAILSAFE_MS, 3500));

    // Hard 15-second cap so Stage 1 always crossfades into Stage 2 on schedule
    const stageCap = window.setTimeout(() => {
      if (!cancelled) {
        enterLogoStage();
      }
    }, STARTUP_VIDEO_DURATION_MS);

    const tryStartPlay = async () => {
      try {
        vid.muted = Boolean(settings.muted);
        await vid.play();
        if (!cancelled) setVideoMuted(vid.muted);
      } catch {
        try {
          vid.muted = true;
          await vid.play();
          if (!cancelled) setVideoMuted(true);
        } catch {
          if (!cancelled) enterLogoStage();
        }
      }
    };

    const clearStartupWatchdogs = () => {
      window.clearTimeout(missingGuard);
      window.clearTimeout(stallWatchdog);
    };

    const onCanPlay = () => {
      if (cancelled) return;
      window.clearTimeout(missingGuard);
      setVideoReady(true);
      void tryStartPlay();
    };
    const onPlaying = () => {
      if (cancelled) return;
      clearStartupWatchdogs();
      setVideoReady(true);
    };
    const onTimeUpdate = () => {
      if (cancelled) return;
      if (vid.currentTime > 0.1) {
        clearStartupWatchdogs();
      }
      const dur = Number.isFinite(vid.duration) && vid.duration > 0 ? Math.min(15, vid.duration) : 15;
      setVideoProgress(Math.min(100, Math.round((vid.currentTime / dur) * 100)));
      if (vid.currentTime >= 15) {
        enterLogoStage();
      }
    };
    const onEnded = () => {
      if (cancelled) return;
      // Hold final frame until 15s stage boundary if video finishes slightly early (stageCap advances cleanly at 15s)
      setVideoProgress(100);
      if (vid.currentTime >= 14.5) {
        enterLogoStage();
      }
    };
    const onStalled = () => {
      if (cancelled) return;
      if (vid.readyState < 2 || vid.currentTime < 0.05) {
        enterLogoStage();
      }
    };
    const onError = () => {
      if (cancelled) return;
      const code = vid.error?.code;
      setVideoError(code ? `MEDIA_ERR_${code}` : 'VIDEO_LOAD_FAILED');
      enterLogoStage();
    };

    vid.addEventListener('canplay', onCanPlay);
    vid.addEventListener('playing', onPlaying);
    vid.addEventListener('timeupdate', onTimeUpdate);
    vid.addEventListener('ended', onEnded);
    vid.addEventListener('stalled', onStalled);
    vid.addEventListener('error', onError);

    if (vid.readyState >= 2) {
      onCanPlay();
    }

    return () => {
      cancelled = true;
      window.clearTimeout(missingGuard);
      window.clearTimeout(stallWatchdog);
      window.clearTimeout(stageCap);
      vid.removeEventListener('canplay', onCanPlay);
      vid.removeEventListener('playing', onPlaying);
      vid.removeEventListener('timeupdate', onTimeUpdate);
      vid.removeEventListener('ended', onEnded);
      vid.removeEventListener('stalled', onStalled);
      vid.removeEventListener('error', onError);
      releaseVideoElement(vid);
    };
  }, [stage, settings.muted, enterLogoStage]);

  const handleToggleVideoMute = useCallback(() => {
    const vid = videoRef.current;
    if (!vid) return;
    const nextMuted = !videoMuted;
    vid.muted = nextMuted;
    setVideoMuted(nextMuted);
    if (!nextMuted) {
      void vid.play().catch(() => {});
    }
  }, [videoMuted]);

  // Stage 2: Check logo image decode readiness
  useEffect(() => {
    if (stage !== 'logo') return;
    const el = imgRef.current;
    if (el && el.complete && el.naturalWidth > 0) {
      setImageReady(true);
    }
    const fallbackTimer = window.setTimeout(() => {
      setImageReady(true);
    }, 1500);
    return () => window.clearTimeout(fallbackTimer);
  }, [stage]);

  // Pause nonessential cinematic particles & timer cleanly when backgrounded
  useEffect(() => {
    const onVisibility = () => {
      setIsBackgrounded(document.hidden);
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);

  // Trigger visual & non-voice audio reveal cues once Stage 2 logo is visible.
  // TTS narration is intentionally suppressed during Stage 1/2 so intro audio never collides with trailer/menu voice.
  useEffect(() => {
    if (stage !== 'logo' || !imageReady) return;
    setIntroBeat('open');
    audioCueRef.current?.('open');

    const revealAudioTimer = window.setTimeout(() => {
      if (!completedRef.current && !document.hidden) {
        audioCueRef.current?.('reveal');
      }
    }, 950);

    const revealBeatTimer = window.setTimeout(() => {
      if (!completedRef.current && !document.hidden) {
        setIntroBeat('reveal');
      }
    }, 2150);

    return () => {
      window.clearTimeout(revealAudioTimer);
      window.clearTimeout(revealBeatTimer);
    };
  }, [stage, imageReady]);

  useEffect(() => {
    return () => {
      if (!completedRef.current) {
        bengaliVoice.stopAll();
      }
    };
  }, []);

  // Pause-aware 5.0s Stage 2 logo countdown & golden loading progress bar
  useEffect(() => {
    if (stage !== 'logo' || !imageReady || isBackgrounded || exiting) {
      if (lastTickRef.current !== null) {
        const elapsed = Date.now() - lastTickRef.current;
        remainingMsRef.current = Math.max(250, remainingMsRef.current - elapsed);
        lastTickRef.current = null;
      }
      return;
    }
    lastTickRef.current = Date.now();
    const startRemaining = remainingMsRef.current;
    const progressInterval = window.setInterval(() => {
      if (lastTickRef.current === null) return;
      const elapsedNow = Date.now() - lastTickRef.current;
      const done = effectiveLogoDurationMs - Math.max(0, startRemaining - elapsedNow);
      setLogoElapsedPct(Math.min(100, Math.round((done / effectiveLogoDurationMs) * 100)));
    }, 90);

    const autoTimer = window.setTimeout(() => {
      remainingMsRef.current = 0;
      setLogoElapsedPct(100);
      setStage2MinComplete(true);
    }, remainingMsRef.current);

    return () => {
      window.clearInterval(progressInterval);
      window.clearTimeout(autoTimer);
      if (lastTickRef.current !== null) {
        const elapsed = Date.now() - lastTickRef.current;
        remainingMsRef.current = Math.max(250, remainingMsRef.current - elapsed);
        lastTickRef.current = null;
      }
    };
  }, [stage, imageReady, isBackgrounded, exiting]);

  // Real readiness gate: hold Stage 2 logo visible until min 5s completes AND 3D engine reports first frame ready (or error)
  useEffect(() => {
    if (stage !== 'logo' || !stage2MinComplete || exiting) return;
    const isBootDone =
      (!bootProgress || bootProgress.stage === 'ready' || bootProgress.stage === 'error') &&
      Boolean(firstFrameReady);
    if (isBootDone) {
      finishIntro();
    }
  }, [stage, stage2MinComplete, bootProgress, firstFrameReady, exiting, finishIntro]);

  // Hard 6-second Stage 2 fail-safe watchdog so startup NEVER deadlocks at 18% on slow Android devices
  useEffect(() => {
    if (stage !== 'logo' || exiting) return;
    const watchdog = window.setTimeout(() => {
      if (!completedRef.current) {
        finishIntro();
      }
    }, STARTUP_STAGE_FAILSAFE_MS);
    return () => window.clearTimeout(watchdog);
  }, [stage, exiting, finishIntro]);

  const triggerSkipAction = useCallback(
    (action: () => void) => {
      const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
      if (now - lastSkipTriggerAtRef.current < 260) return;
      lastSkipTriggerAtRef.current = now;
      action();
    },
    [],
  );

  // Keyboard skip handler + cleanup: Stage 1 advances into Stage 2 (preserving 5s logo), Stage 2 finishes cleanly
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Space' || e.code === 'Enter' || e.code === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        if (stage === 'video') {
          enterLogoStage();
        } else {
          finishIntro();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      if (finishTimerRef.current !== null) {
        window.clearTimeout(finishTimerRef.current);
      }
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [stage, enterLogoStage, finishIntro]);

  const animPlayState = isBackgrounded ? 'paused' : 'running';
  const isBootError = bootProgress?.stage === 'error';
  const enginePct = isBootError ? 0 : (bootProgress?.progress ?? 100);
  const combinedLoadPct = isBootError
    ? 0
    : bootProgress?.stage === 'ready'
      ? Math.max(logoElapsedPct, Math.min(100, Math.round(logoElapsedPct * 0.85 + 15)))
      : Math.min(99, Math.max(enginePct, Math.round(logoElapsedPct * 0.7)));
  const statusLabel = isBootError
    ? '3D ENGINE STARTUP FAILED'
    : bootProgress && bootProgress.stage !== 'ready'
      ? bootProgress.label
      : videoError
        ? '3D Tactical World Ready — Entering Command Menu'
        : '3D Tactical World Ready — Entering Command Menu';

  return (
    <motion.div
      data-testid="startup-logo-intro"
      data-startup-stage={stage}
      initial={{ opacity: 1 }}
      animate={{ opacity: exiting ? 0 : 1 }}
      transition={{ duration: FADE_OUT_MS / 1000, ease: [0.16, 1, 0.3, 1] }}
      onPointerDown={() => {
        if (stage === 'video') {
          triggerSkipAction(enterLogoStage);
          return;
        }
        triggerSkipAction(finishIntro);
      }}
      className="fixed inset-0 z-50 bg-[#000000] overflow-hidden select-none flex items-center justify-center cursor-pointer"
      role="dialog"
      aria-label="Throne of Immortals Startup Sequence"
    >
      <AnimatePresence mode="wait">
      {/* STAGE 1 (0s-15s): Full-Screen 16:9 Intro Video (./video/intro-video.mp4) */}
      {stage === 'video' && (
        <motion.div
          key="startup-stage-video"
          initial={{ opacity: 1 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: STARTUP_CROSSFADE_MS / 1000, ease: [0.16, 1, 0.3, 1] }}
          className="fixed inset-0 z-30 bg-[#05080d] flex items-center justify-center overflow-hidden"
        >
          {/* Warm alpine ember glow + pre-painted emblem logo visible during video decode so screen is never dead black */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0"
            style={{
              background:
                'radial-gradient(ellipse at 50% 42%, rgba(217, 138, 64, 0.24) 0%, rgba(16, 26, 38, 0.85) 55%, rgba(4, 6, 10, 1) 100%)',
            }}
          />
          <img
            src={GAME_LOGO_SRC}
            alt=""
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 m-auto max-w-[78vw] max-h-[58vh] object-contain opacity-35"
          />
          <video
            ref={videoRef}
            data-testid="startup-intro-video"
            src={STARTUP_INTRO_VIDEO_SRC}
            poster={STARTUP_VIDEO_POSTER_DATA_URI}
            controls={false}
            disablePictureInPicture
            playsInline
            autoPlay
            muted={videoMuted}
            preload="metadata"
            className={`relative z-10 w-full h-full object-cover transition-opacity duration-300 ${
              videoReady ? 'opacity-100' : 'opacity-0'
            }`}
          />
          <div
            className="fixed top-0 inset-x-0 z-40 flex items-center justify-between px-4 sm:px-8 pb-2 bg-gradient-to-b from-black/80 to-transparent"
            style={{ paddingTop: 'max(0.85rem, env(safe-area-inset-top, 0px))' }}
          >
            <span className="text-[10px] sm:text-xs font-cinzel font-semibold tracking-[0.26em] text-[#cfa253]/90">
              THRONE OF IMMORTALS
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                data-testid="intro-video-unmute"
                onPointerDown={(e) => {
                  e.stopPropagation();
                  handleToggleVideoMute();
                }}
                onClick={(e) => {
                  e.stopPropagation();
                  if (e.detail === 0) handleToggleVideoMute();
                }}
                className="flex items-center gap-1.5 px-2.5 py-1 bg-[#141a22]/90 hover:bg-[#1e2733] text-[#e6e0d2] border border-[#cfa253]/45 text-[10px] sm:text-[11px] font-semibold tracking-[0.16em] uppercase cursor-pointer touch-manipulation"
              >
                {videoMuted ? (
                  <>
                    <VolumeX className="w-3 h-3 text-[#f59e0b]" />
                    <span>Unmute</span>
                  </>
                ) : (
                  <>
                    <Volume2 className="w-3 h-3 text-[#cfa253]" />
                    <span>Sound On</span>
                  </>
                )}
              </button>
              <button
                type="button"
                data-testid="skip-logo-intro"
                onPointerDown={(e) => {
                  if (e.pointerType === 'mouse' && e.button !== 0) return;
                  e.stopPropagation();
                  triggerSkipAction(enterLogoStage);
                }}
                onClick={(e) => {
                  e.stopPropagation();
                  triggerSkipAction(enterLogoStage);
                }}
                className="flex items-center gap-1.5 px-3 py-1 bg-[#141a22]/90 hover:bg-[#cfa253] hover:text-[#080b0e] text-[#e6e0d2] border border-[#cfa253]/50 text-[10px] sm:text-[11px] font-semibold tracking-[0.18em] uppercase cursor-pointer touch-manipulation"
              >
                <span>SKIP &gt;&gt;</span>
                <FastForward className="w-3 h-3" />
              </button>
            </div>
          </div>

          <div className="fixed bottom-0 inset-x-0 z-40 px-4 sm:px-8 pb-3 pt-4 bg-gradient-to-t from-black/85 to-transparent pointer-events-none">
            <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-[0.16em] text-[#cfa253]/90 mb-1">
              <span className={isBootError ? 'text-[#f87171]' : undefined}>
                {isBootError
                  ? '3D ENGINE STARTUP FAILED'
                  : bootProgress && bootProgress.stage !== 'ready'
                    ? bootProgress.label
                    : '3D Tactical World Ready'}
              </span>
              <span className="font-mono tabular-nums text-[#dce6f2]">
                {isBootError ? 0 : (bootProgress?.progress ?? 100)}%
              </span>
            </div>
            <div className="h-[2px] w-full bg-[#1a222b] overflow-hidden">
              <div
                className={`h-full transition-[width] duration-200 ${
                  isBootError
                    ? 'bg-[#ef4444]'
                    : 'bg-gradient-to-r from-[#d95040] via-[#e6be6c] to-[#56c8ff]'
                }`}
                style={{ width: `${isBootError ? 0 : Math.max(videoProgress, bootProgress?.progress ?? 0)}%` }}
              />
            </div>
          </div>
        </motion.div>
      )}

      {/* STAGE 2 (15s-20s): 5-Second Emblem Logo + Animated Golden Async Loading Progress Bar */}
      {stage === 'logo' && (
        <motion.div
          key="startup-stage-logo"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: STARTUP_CROSSFADE_MS / 1000, ease: [0.16, 1, 0.3, 1] }}
          className="fixed inset-0 flex items-center justify-center"
        >
          <div
            aria-hidden="true"
            className="ti-aura-pulse absolute w-[92vw] max-w-[1160px] aspect-[16/9] rounded-full pointer-events-none"
            style={{
              animationPlayState: animPlayState,
              background:
                'radial-gradient(ellipse at 50% 44%, rgba(236, 174, 68, 0.22) 0%, rgba(212, 68, 56, 0.13) 24%, rgba(62, 184, 245, 0.10) 48%, rgba(160, 72, 232, 0.05) 64%, rgba(0, 0, 0, 0) 78%)',
            }}
          />

          {imageReady && (
            <>
              <motion.div
                aria-hidden="true"
                initial={{ scale: 0.42, opacity: 0 }}
                animate={{ scale: 1.55, opacity: [0, 0.52, 0] }}
                transition={{ duration: 2.1, delay: 0.2, ease: [0.16, 1, 0.3, 1] }}
                className="absolute w-[42vmin] h-[42vmin] rounded-full border border-[#e7be6a]/55 pointer-events-none"
                style={{
                  boxShadow: '0 0 30px rgba(231, 190, 106, 0.28), inset 0 0 20px rgba(102, 206, 255, 0.16)',
                }}
              />
              <motion.div
                aria-hidden="true"
                initial={{ scale: 0.55, opacity: 0 }}
                animate={{ scale: 1.85, opacity: [0, 0.34, 0] }}
                transition={{ duration: 2.5, delay: 0.55, ease: [0.16, 1, 0.3, 1] }}
                className="absolute w-[48vmin] h-[48vmin] rounded-full border border-[#59c7ff]/40 pointer-events-none"
              />
            </>
          )}

          <div aria-hidden="true" className="absolute inset-0 overflow-hidden pointer-events-none">
            {INTRO_EMBERS.map((ember) => (
              <span
                key={ember.id}
                className="ti-ember-mote absolute rounded-full"
                style={
                  {
                    left: ember.left,
                    top: ember.top,
                    width: `${ember.size}px`,
                    height: `${ember.size}px`,
                    backgroundColor: ember.color,
                    boxShadow: `0 0 ${ember.size * 3}px ${ember.color}`,
                    animationPlayState: animPlayState,
                    '--ember-drift': ember.drift,
                    '--ember-dur': ember.dur,
                    '--ember-delay': ember.delay,
                  } as React.CSSProperties
                }
              />
            ))}
          </div>

          <motion.div
            initial={{ y: '-100%' }}
            animate={{ y: exiting ? '-100%' : '0%' }}
            transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
            className="fixed top-0 inset-x-0 min-h-10 sm:min-h-12 pb-2 bg-[#020305]/95 border-b border-[#cfa253]/25 z-20 flex items-center justify-between px-4 sm:px-8"
            style={{ paddingTop: 'max(0.85rem, env(safe-area-inset-top, 0px))' }}
          >
            <span className="text-[10px] sm:text-xs font-cinzel font-semibold tracking-[0.26em] text-[#cfa253]/90">
              THRONE OF IMMORTALS
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                data-testid="intro-voice-toggle"
                aria-label={settings.bengaliVoiceEnabled && !settings.muted ? 'Mute Voice Narration' : 'Unmute Voice Narration'}
                onPointerDown={(e) => {
                  if (e.pointerType === 'mouse' && e.button !== 0) return;
                  e.preventDefault();
                  e.stopPropagation();
                  onToggleVoiceMute();
                }}
                onClick={(e) => {
                  e.stopPropagation();
                  if (e.detail === 0) onToggleVoiceMute();
                }}
                className="flex items-center gap-1 px-2.5 py-1 bg-[#141a22]/90 hover:bg-[#1e2733] text-[#e6e0d2] border border-[#cfa253]/40 text-[10px] sm:text-[11px] font-semibold tracking-[0.14em] uppercase transition-colors cursor-pointer touch-manipulation"
              >
                {settings.bengaliVoiceEnabled && !settings.muted ? (
                  <Volume2 className="w-3 h-3 text-[#cfa253]" />
                ) : (
                  <VolumeX className="w-3 h-3 text-[#e06558]" />
                )}
                <span className="hidden sm:inline">
                  {settings.bengaliVoiceEnabled && !settings.muted
                    ? `Voice: ${voiceSnap.gender === 'female' ? 'Female' : 'Male'}`
                    : 'Voice Off'}
                </span>
              </button>
              <button
                type="button"
                data-testid="skip-logo-intro"
                onPointerDown={(e) => {
                  if (e.pointerType === 'mouse' && e.button !== 0) return;
                  e.preventDefault();
                  e.stopPropagation();
                  triggerSkipAction(finishIntro);
                }}
                onClick={(e) => {
                  e.stopPropagation();
                  triggerSkipAction(finishIntro);
                }}
                className="flex items-center gap-1.5 px-3 py-1 bg-[#141a22]/90 hover:bg-[#cfa253] hover:text-[#080b0e] text-[#e6e0d2] border border-[#cfa253]/45 text-[10px] sm:text-[11px] font-semibold tracking-[0.18em] uppercase transition-colors cursor-pointer touch-manipulation"
              >
                <span>Skip</span>
                <FastForward className="w-3 h-3" />
              </button>
            </div>
          </motion.div>

          {/* FULL LOSSLESS USER LOGO CENTERPIECE */}
          <motion.div
            initial={{ opacity: 0, scale: 1.05 }}
            animate={
              imageReady
                ? { opacity: exiting ? 0 : 1, scale: exiting ? 1.04 : [1.05, 1.0, 1.02] }
                : { opacity: 0, scale: 1.05 }
            }
            transition={{
              opacity: { duration: exiting ? 0.4 : 0.45, ease: [0.16, 1, 0.3, 1] },
              scale: { duration: exiting ? 0.4 : 4.5, times: exiting ? undefined : [0, 0.32, 1], ease: [0.16, 1, 0.3, 1] },
            }}
            className="relative z-10 w-full h-full max-w-[92vw] max-h-[52vh] sm:max-h-[58vh] -mt-10 sm:-mt-12 px-3 sm:px-6 flex items-center justify-center"
          >
            <div className="relative w-full h-full flex items-center justify-center overflow-hidden border-0 bg-transparent shadow-none">
              <img
                ref={imgRef}
                src={GAME_LOGO_SRC}
                alt="Throne of Immortals — Some Betrayals Create Legends"
                referrerPolicy="no-referrer"
                decoding="async"
                loading="eager"
                onLoad={() => setImageReady(true)}
                onError={() => setImageReady(true)}
                data-testid="startup-logo-image"
                className="w-full h-full max-w-full max-h-full object-contain pointer-events-none border-0 bg-transparent shadow-none"
              />
              {imageReady && (
                <div
                  aria-hidden="true"
                  className="ti-sheen-bar absolute inset-y-0 left-0 w-[28%] pointer-events-none"
                  style={{
                    animationPlayState: animPlayState,
                    background:
                      'linear-gradient(90deg, rgba(255,255,255,0) 0%, rgba(255,232,175,0.18) 45%, rgba(255,255,255,0.28) 50%, rgba(125,215,255,0.14) 56%, rgba(255,255,255,0) 100%)',
                    mixBlendMode: 'screen',
                  }}
                />
              )}
            </div>
          </motion.div>

          {/* Sleek Black Bengali Narration Subtitle Box (pinned in bottom safe area, never overlaps centered emblem) */}
          {settings.subtitlesEnabled && (
            <div
              data-testid="intro-subtitle-box"
              className="fixed bottom-12 sm:bottom-14 left-1/2 -translate-x-1/2 z-40 pointer-events-none max-w-[92vw] sm:max-w-xl w-fit bg-black/92 border border-amber-400/40 px-3.5 py-1.5 sm:px-5 sm:py-2 text-center shadow-lg"
            >
              <div className="flex items-center justify-center gap-2 mb-0.5">
                <span className="text-[9px] sm:text-[10px] font-bold tracking-[0.2em] uppercase text-amber-300">
                  {STARTUP_INTRO_BEATS[introBeat].speaker}
                </span>
              </div>
              <p className="text-xs sm:text-sm font-medium text-white leading-snug">
                {settings.subtitleLanguage === 'en'
                  ? STARTUP_INTRO_BEATS[introBeat].enText
                  : settings.subtitleLanguage === 'hi'
                    ? STARTUP_INTRO_BEATS[introBeat].hiText
                    : STARTUP_INTRO_BEATS[introBeat].bnText}
              </p>
            </div>
          )}

          {/* Bottom Golden Loading Progress Bar (0% -> 100%) synced with Async Engine Readiness */}
          <motion.div
            initial={{ y: '100%' }}
            animate={{ y: exiting ? '100%' : '0%' }}
            transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
            data-testid="startup-logo-progress"
            className="fixed bottom-0 inset-x-0 bg-[#020305]/95 border-t border-[#cfa253]/30 z-20 px-4 sm:px-8 py-2"
            style={{ paddingBottom: 'max(0.5rem, env(safe-area-inset-bottom, 0px))' }}
          >
            <div className="flex items-center justify-between gap-3 text-[10px] sm:text-[11px] uppercase tracking-[0.18em] mb-1">
              <span className="text-[#f0d38c] font-semibold truncate">{statusLabel}</span>
              <span className="font-mono tabular-nums text-[#e6be6c] font-bold shrink-0">
                {combinedLoadPct}%
              </span>
            </div>
            <div className="h-1.5 w-full bg-[#151d26] overflow-hidden border border-[#cfa253]/25">
              <div
                className="h-full bg-gradient-to-r from-[#b87b22] via-[#e9c46a] to-[#f8df9b] transition-[width] duration-150 ease-out"
                style={{ width: `${combinedLoadPct}%` }}
              />
            </div>
          </motion.div>
        </motion.div>
      )}
      </AnimatePresence>
    </motion.div>
  );
}

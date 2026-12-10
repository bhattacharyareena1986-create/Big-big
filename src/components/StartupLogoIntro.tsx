import React, { useCallback, useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { FastForward, Volume2, VolumeX } from 'lucide-react';
import { bengaliVoice, type VoiceAvailabilitySnapshot } from '../game/bengaliVoice';
import { STARTUP_INTRO_BEATS } from '../game/data';
import type { GameSettings } from '../game/types';
import { GAME_LOGO_SRC } from './TitleLockup';

interface StartupLogoIntroProps {
  settings: GameSettings;
  onToggleVoiceMute: () => void;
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

const INTRO_DURATION_MS = 4600;
const FADE_OUT_MS = 650;

export function StartupLogoIntro({
  settings,
  onToggleVoiceMute,
  onComplete,
  onAudioCue,
}: StartupLogoIntroProps) {
  const [exiting, setExiting] = useState(false);
  const [imageReady, setImageReady] = useState(false);
  const [isBackgrounded, setIsBackgrounded] = useState(false);
  const [introBeat, setIntroBeat] = useState<'open' | 'reveal'>('open');
  const [voiceSnap, setVoiceSnap] = useState<VoiceAvailabilitySnapshot>(() =>
    bengaliVoice.getSnapshot(),
  );
  const completedRef = useRef(false);
  const finishTimerRef = useRef<number | null>(null);
  const remainingMsRef = useRef(INTRO_DURATION_MS);
  const lastTickRef = useRef<number | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const spokenBeatsRef = useRef<Set<string>>(new Set());
  const audioCueRef = useRef(onAudioCue);
  audioCueRef.current = onAudioCue;

  useEffect(() => bengaliVoice.subscribe(setVoiceSnap), []);

  const finishIntro = useCallback(() => {
    if (completedRef.current) return;
    completedRef.current = true;
    bengaliVoice.stopAll();
    audioCueRef.current?.('transition');
    setExiting(true);
    if (finishTimerRef.current !== null) {
      window.clearTimeout(finishTimerRef.current);
    }
    finishTimerRef.current = window.setTimeout(() => {
      onComplete();
    }, FADE_OUT_MS);
  }, [onComplete]);

  // If image is already cached/decoded on mount, start choreography immediately
  useEffect(() => {
    const el = imgRef.current;
    if (el && el.complete && el.naturalWidth > 0) {
      setImageReady(true);
    }
    const fallbackTimer = window.setTimeout(() => {
      setImageReady(true);
    }, 3000);
    return () => window.clearTimeout(fallbackTimer);
  }, []);

  // Pause nonessential cinematic particles & timer cleanly when backgrounded
  useEffect(() => {
    const onVisibility = () => {
      setIsBackgrounded(document.hidden);
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);

  // Trigger audio & Bengali narration reveal cues once the full lossless logo is decoded & visible
  useEffect(() => {
    if (!imageReady) return;
    setIntroBeat('open');
    audioCueRef.current?.('open');
    if (!spokenBeatsRef.current.has(STARTUP_INTRO_BEATS.open.id)) {
      spokenBeatsRef.current.add(STARTUP_INTRO_BEATS.open.id);
      bengaliVoice.speak({
        id: STARTUP_INTRO_BEATS.open.id,
        priority: 'normal',
        bnText: STARTUP_INTRO_BEATS.open.bnText,
        enText: STARTUP_INTRO_BEATS.open.enText,
        speakerId: 'narrator',
      });
    }

    const revealAudioTimer = window.setTimeout(() => {
      if (!completedRef.current && !document.hidden) {
        audioCueRef.current?.('reveal');
      }
    }, 950);

    const revealVoiceTimer = window.setTimeout(() => {
      if (!completedRef.current && !document.hidden) {
        setIntroBeat('reveal');
        if (!spokenBeatsRef.current.has(STARTUP_INTRO_BEATS.reveal.id)) {
          spokenBeatsRef.current.add(STARTUP_INTRO_BEATS.reveal.id);
          bengaliVoice.speak({
            id: STARTUP_INTRO_BEATS.reveal.id,
            priority: 'normal',
            bnText: STARTUP_INTRO_BEATS.reveal.bnText,
            enText: STARTUP_INTRO_BEATS.reveal.enText,
            speakerId: 'narrator',
          });
        }
      }
    }, 2050);

    return () => {
      window.clearTimeout(revealAudioTimer);
      window.clearTimeout(revealVoiceTimer);
    };
  }, [imageReady]);

  useEffect(() => {
    return () => {
      if (!completedRef.current) {
        bengaliVoice.stopAll();
      }
    };
  }, []);

  // Pause-aware 4.6s cinematic countdown AFTER full lossless logo decode
  useEffect(() => {
    if (!imageReady || isBackgrounded || exiting) {
      if (lastTickRef.current !== null) {
        const elapsed = Date.now() - lastTickRef.current;
        remainingMsRef.current = Math.max(250, remainingMsRef.current - elapsed);
        lastTickRef.current = null;
      }
      return;
    }
    lastTickRef.current = Date.now();
    const autoTimer = window.setTimeout(() => {
      remainingMsRef.current = 0;
      finishIntro();
    }, remainingMsRef.current);
    return () => {
      window.clearTimeout(autoTimer);
      if (lastTickRef.current !== null) {
        const elapsed = Date.now() - lastTickRef.current;
        remainingMsRef.current = Math.max(250, remainingMsRef.current - elapsed);
        lastTickRef.current = null;
      }
    };
  }, [imageReady, isBackgrounded, exiting, finishIntro]);

  // Keyboard skip handler + cleanup
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Space' || e.code === 'Enter' || e.code === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        finishIntro();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      if (finishTimerRef.current !== null) {
        window.clearTimeout(finishTimerRef.current);
      }
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [finishIntro]);

  const animPlayState = isBackgrounded ? 'paused' : 'running';

  return (
    <motion.div
      data-testid="startup-logo-intro"
      initial={{ opacity: 1 }}
      animate={{ opacity: exiting ? 0 : 1 }}
      transition={{ duration: FADE_OUT_MS / 1000, ease: [0.16, 1, 0.3, 1] }}
      onPointerDown={() => {
        if (imageReady) finishIntro();
      }}
      className="fixed inset-0 z-50 bg-[#000000] overflow-hidden select-none flex items-center justify-center cursor-pointer"
      role="dialog"
      aria-label="Throne of Immortals Startup Logo Animation"
    >
      {/* Smooth Multi-Stop Radial Energy Aura (zero expensive GPU blur filter passes) */}
      <div
        aria-hidden="true"
        className="ti-aura-pulse absolute w-[92vw] max-w-[1160px] aspect-[16/9] rounded-full pointer-events-none"
        style={{
          animationPlayState: animPlayState,
          background:
            'radial-gradient(ellipse at 50% 44%, rgba(236, 174, 68, 0.22) 0%, rgba(212, 68, 56, 0.13) 24%, rgba(62, 184, 245, 0.10) 48%, rgba(160, 72, 232, 0.05) 64%, rgba(0, 0, 0, 0) 78%)',
        }}
      />

      {/* Expanding Precision Energy Shockwave Rings */}
      {imageReady && (
        <>
          <motion.div
            aria-hidden="true"
            initial={{ scale: 0.42, opacity: 0 }}
            animate={{ scale: 1.55, opacity: [0, 0.52, 0] }}
            transition={{ duration: 2.1, delay: 0.25, ease: [0.16, 1, 0.3, 1] }}
            className="absolute w-[42vmin] h-[42vmin] rounded-full border border-[#e7be6a]/55 pointer-events-none"
            style={{
              boxShadow: '0 0 30px rgba(231, 190, 106, 0.28), inset 0 0 20px rgba(102, 206, 255, 0.16)',
            }}
          />
          <motion.div
            aria-hidden="true"
            initial={{ scale: 0.55, opacity: 0 }}
            animate={{ scale: 1.85, opacity: [0, 0.34, 0] }}
            transition={{ duration: 2.5, delay: 0.65, ease: [0.16, 1, 0.3, 1] }}
            className="absolute w-[48vmin] h-[48vmin] rounded-full border border-[#59c7ff]/40 pointer-events-none"
          />
        </>
      )}

      {/* Floating Ambient Ember Micro-Particles (auto-paused when backgrounded) */}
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

      {/* Top Cinematic Widescreen Letterbox Bar */}
      <motion.div
        initial={{ y: '-100%' }}
        animate={{ y: exiting ? '-100%' : '0%' }}
        transition={{ duration: 0.6, ease: [0.16, 1, 0.3, 1] }}
        className="fixed top-0 inset-x-0 min-h-10 sm:min-h-12 pb-2 bg-[#020305]/95 border-b border-[#cfa253]/25 z-20 flex items-center justify-between px-4 sm:px-8"
        style={{ paddingTop: 'max(1rem, env(safe-area-inset-top, 0px))' }}
      >
        <motion.span
          initial={{ opacity: 0, x: -12 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{ duration: 0.7, delay: 0.25 }}
          className="text-[10px] sm:text-xs font-cinzel font-semibold tracking-[0.26em] text-[#cfa253]/90"
        >
          THRONE OF IMMORTALS
        </motion.span>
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
              if (e.detail === 0) {
                onToggleVoiceMute();
              }
            }}
            className="flex items-center gap-1 px-2.5 py-1 bg-[#141a22]/90 hover:bg-[#1e2733] text-[#e6e0d2] border border-[#cfa253]/40 text-[10px] sm:text-[11px] font-semibold tracking-[0.14em] uppercase transition-colors cursor-pointer touch-none"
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
              finishIntro();
            }}
            onClick={(e) => {
              e.stopPropagation();
              if (e.detail === 0) {
                finishIntro();
              }
            }}
            className="flex items-center gap-1.5 px-3 py-1 bg-[#141a22]/90 hover:bg-[#cfa253] hover:text-[#080b0e] text-[#e6e0d2] border border-[#cfa253]/45 text-[10px] sm:text-[11px] font-semibold tracking-[0.18em] uppercase transition-colors cursor-pointer touch-none"
          >
            <span>Skip</span>
            <FastForward className="w-3 h-3" />
          </button>
        </div>
      </motion.div>

      {/* FULL LOSSLESS USER LOGO CENTERPIECE (100% Uncropped, Original 2752x1536 PNG, Zero Quality Loss) */}
      <motion.div
        initial={{ opacity: 0, scale: 1.07 }}
        animate={
          imageReady
            ? {
                opacity: exiting ? 0 : 1,
                scale: exiting ? 1.05 : [1.07, 1.0, 1.024],
              }
            : { opacity: 0, scale: 1.07 }
        }
        transition={{
          opacity: { duration: exiting ? 0.55 : 0.95, ease: [0.16, 1, 0.3, 1] },
          scale: { duration: exiting ? 0.55 : 4.2, times: exiting ? undefined : [0, 0.34, 1], ease: [0.16, 1, 0.3, 1] },
        }}
        className="relative z-10 w-full h-full max-w-[96vw] max-h-[80vh] px-3 sm:px-6 flex items-center justify-center"
      >
        <div className="relative w-full h-full flex items-center justify-center overflow-hidden">
          {/* Precision Tactical Corner Framing Micro-Brackets */}
          {imageReady && (
            <>
              <motion.span
                aria-hidden="true"
                initial={{ opacity: 0, scale: 0.7 }}
                animate={{ opacity: 0.55, scale: 1 }}
                transition={{ duration: 0.7, delay: 0.55 }}
                className="hidden sm:block absolute top-2 left-2 w-5 h-5 border-t border-l border-[#cfa253]/70 pointer-events-none"
              />
              <motion.span
                aria-hidden="true"
                initial={{ opacity: 0, scale: 0.7 }}
                animate={{ opacity: 0.55, scale: 1 }}
                transition={{ duration: 0.7, delay: 0.55 }}
                className="hidden sm:block absolute top-2 right-2 w-5 h-5 border-t border-r border-[#cfa253]/70 pointer-events-none"
              />
              <motion.span
                aria-hidden="true"
                initial={{ opacity: 0, scale: 0.7 }}
                animate={{ opacity: 0.55, scale: 1 }}
                transition={{ duration: 0.7, delay: 0.55 }}
                className="hidden sm:block absolute bottom-2 left-2 w-5 h-5 border-b border-l border-[#cfa253]/70 pointer-events-none"
              />
              <motion.span
                aria-hidden="true"
                initial={{ opacity: 0, scale: 0.7 }}
                animate={{ opacity: 0.55, scale: 1 }}
                transition={{ duration: 0.7, delay: 0.55 }}
                className="hidden sm:block absolute bottom-2 right-2 w-5 h-5 border-b border-r border-[#cfa253]/70 pointer-events-none"
              />
            </>
          )}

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
            className="w-full h-full max-w-full max-h-full object-contain pointer-events-none"
          />

          {/* Cinematic Specular Light Sheen Sweep gliding cleanly across the emblem */}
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

      {/* Sleek Black Bengali Narration Subtitle Box above Bottom Letterbox Bar */}
      {settings.subtitlesEnabled && (
        <div
          data-testid="intro-subtitle-box"
          className="fixed bottom-10 sm:bottom-14 left-1/2 -translate-x-1/2 z-30 pointer-events-none max-w-[92vw] sm:max-w-xl w-fit bg-black/90 border border-amber-400/35 px-3.5 py-2 sm:px-5 sm:py-2.5 text-center shadow-lg"
        >
          <div className="flex items-center justify-center gap-2 mb-0.5">
            <span className="text-[9px] sm:text-[10px] font-bold tracking-[0.2em] uppercase text-amber-300">
              {STARTUP_INTRO_BEATS[introBeat].speaker}
            </span>
            {voiceSnap.status === 'speaking' && (
              <span className="inline-flex items-end gap-0.5 h-2.5" aria-hidden="true">
                <span className="w-0.5 h-1.5 bg-amber-400 animate-pulse" />
                <span className="w-0.5 h-2.5 bg-amber-300 animate-pulse" />
                <span className="w-0.5 h-1 bg-amber-400 animate-pulse" />
              </span>
            )}
          </div>
          <p className="text-xs sm:text-sm font-medium text-white leading-snug">
            {settings.subtitleLanguage === 'en'
              ? STARTUP_INTRO_BEATS[introBeat].enText
              : STARTUP_INTRO_BEATS[introBeat].bnText}
          </p>
        </div>
      )}

      {/* Bottom Cinematic Widescreen Letterbox Bar & Progress Hairline */}
      <motion.div
        initial={{ y: '100%' }}
        animate={{ y: exiting ? '100%' : '0%' }}
        transition={{ duration: 0.6, ease: [0.16, 1, 0.3, 1] }}
        className="fixed bottom-0 inset-x-0 h-8 sm:h-11 bg-[#020305]/95 border-t border-[#cfa253]/25 z-20 flex items-center justify-between gap-4 px-4 sm:px-8"
        style={{ paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}
      >
        <div className="flex-1 h-[2px] bg-[#1a222b] overflow-hidden">
          {imageReady && (
            <motion.div
              initial={{ scaleX: 0 }}
              animate={{ scaleX: 1 }}
              transition={{ duration: INTRO_DURATION_MS / 1000, ease: 'linear' }}
              style={{ transformOrigin: 'left center' }}
              className="h-full w-full bg-gradient-to-r from-[#d95040] via-[#e6be6c] to-[#56c8ff]"
            />
          )}
        </div>
        <span className="text-[10px] sm:text-[11px] tracking-[0.2em] uppercase text-[#9ea8b3] whitespace-nowrap">
          Tap or Press Space to Continue
        </span>
      </motion.div>
    </motion.div>
  );
}

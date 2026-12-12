import React, { useCallback, useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { ChevronRight, History, ShieldAlert, HeartHandshake, Crosshair, Sparkles, X } from 'lucide-react';
import { bengaliVoice, type VoiceAvailabilitySnapshot } from '../game/bengaliVoice';
import {
  getCharacterPortrait,
  getOperatorCallsignMonogram,
  getTranslatedText,
  isBundledLocalAssetPresent,
} from '../game/data';
import {
  DialogueChoice,
  DialogueHistoryEntry,
  DialogueNode,
  GameSettings,
  SquadMemberState,
} from '../game/types';

interface DialogueOverlayProps {
  node: DialogueNode;
  history: DialogueHistoryEntry[];
  squad: SquadMemberState[];
  settings: GameSettings;
  intelFound: number;
  historyOpen?: boolean;
  onHistoryOpenChange?: (open: boolean) => void;
  onSelectChoice: (choice?: DialogueChoice) => void;
  onClose: () => void;
}

const DUPLICATE_ACTIVATION_WINDOW_MS = 180;

function instantPress(action: () => void, disabled = false) {
  let lastTriggerAt = 0;
  const fire = () => {
    if (disabled) return;
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (now - lastTriggerAt < DUPLICATE_ACTIVATION_WINDOW_MS) return;
    lastTriggerAt = now;
    action();
  };

  return {
    onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => {
      if (disabled) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      e.currentTarget.blur();
      fire();
    },
    onClick: (e: React.MouseEvent<HTMLButtonElement>) => {
      if (disabled) return;
      // Only handle keyboard / assistive-tech synthetic clicks (detail === 0); pointer clicks already ran in onPointerDown
      if (e.detail !== 0) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      fire();
    },
    onKeyDown: (e: React.KeyboardEvent<HTMLButtonElement>) => {
      if (disabled) return;
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        e.stopPropagation();
        fire();
      }
    },
  };
}

export function DialogueOverlay({
  node,
  history,
  squad,
  settings,
  intelFound,
  historyOpen,
  onHistoryOpenChange,
  onSelectChoice,
  onClose,
}: DialogueOverlayProps) {
  const [internalHistoryOpen, setInternalHistoryOpen] = useState(false);
  const showHistory = historyOpen !== undefined ? historyOpen : internalHistoryOpen;
  const setShowHistory = useCallback(
    (next: boolean | ((prev: boolean) => boolean)) => {
      const resolved = typeof next === 'function' ? next(showHistory) : next;
      if (onHistoryOpenChange) {
        onHistoryOpenChange(resolved);
      } else {
        setInternalHistoryOpen(resolved);
      }
    },
    [onHistoryOpenChange, showHistory],
  );

  // Per-node action lock prevents double choice processing or duplicate close on rapid multi-taps
  const actionLockedRef = useRef(false);
  const lockTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    actionLockedRef.current = false;
    if (lockTimerRef.current) {
      clearTimeout(lockTimerRef.current);
      lockTimerRef.current = null;
    }
    return () => {
      if (lockTimerRef.current) {
        clearTimeout(lockTimerRef.current);
        lockTimerRef.current = null;
      }
    };
  }, [node.id]);

  const runLockedDialogueAction = useCallback((fn: () => void) => {
    if (actionLockedRef.current) return;
    actionLockedRef.current = true;
    if (lockTimerRef.current) clearTimeout(lockTimerRef.current);
    lockTimerRef.current = setTimeout(() => {
      actionLockedRef.current = false;
      lockTimerRef.current = null;
    }, 350);
    fn();
  }, []);

  const handleGuardedChoice = useCallback(
    (choice?: DialogueChoice) => {
      runLockedDialogueAction(() => onSelectChoice(choice));
    },
    [onSelectChoice, runLockedDialogueAction],
  );

  const handleGuardedClose = useCallback(() => {
    runLockedDialogueAction(() => onClose());
  }, [onClose, runLockedDialogueAction]);

  const [voiceSnap, setVoiceSnap] = useState<VoiceAvailabilitySnapshot>(() =>
    bengaliVoice.getSnapshot(),
  );

  useEffect(() => bengaliVoice.subscribe(setVoiceSnap), []);

  const speakerSquad = squad.find((s) => s.id === node.speakerId);
  const speakerPortraitUrl = getCharacterPortrait(node.speakerId || node.speaker);
  const speakerMonogram = getOperatorCallsignMonogram(node.speakerId || node.speaker);
  const [imgFailed, setImgFailed] = useState(false);
  useEffect(() => {
    setImgFailed(false);
  }, [speakerPortraitUrl]);
  const showPortraitImg = Boolean(speakerPortraitUrl && isBundledLocalAssetPresent(speakerPortraitUrl) && !imgFailed);
  const localizedLine = getTranslatedText(node.text, node.translations, settings.subtitleLanguage);
  const subSizeClass =
    settings.subtitleSize === 'large'
      ? 'text-sm sm:text-base lg:text-xl'
      : settings.subtitleSize === 'small'
        ? 'text-[11px] sm:text-xs lg:text-sm'
        : 'text-xs sm:text-[13px] lg:text-lg';

  const toneBadge = (tone: DialogueChoice['tone']) => {
    if (tone === 'trust') return { icon: HeartHandshake, color: 'text-[#62d69f]', label: 'TRUST' };
    if (tone === 'ruthless') return { icon: ShieldAlert, color: 'text-[#e36358]', label: 'RUTHLESS' };
    if (tone === 'secret') return { icon: Sparkles, color: 'text-[#c496f2]', label: 'SECRET CLUE' };
    return { icon: Crosshair, color: 'text-[#e2b45d]', label: 'TACTICAL' };
  };

  return (
    <div
      data-testid="dialogue-overlay"
      className="fixed inset-0 z-30 pointer-events-none flex flex-col justify-between"
    >
      {/* Top Cinematic Letterbox with Animated Relationship Meter, History Toggle & Safe Close Button */}
      <motion.div
        initial={{ opacity: 0, y: -12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
        className="w-full bg-[#070a0e]/92 border-b border-[#cfa253]/30 px-4 sm:px-8 py-2 sm:py-3 flex items-center justify-between gap-2 pointer-events-auto"
        style={{ paddingTop: 'max(0.5rem, env(safe-area-inset-top, 0px))' }}
      >
        <div className="flex items-center gap-3 sm:gap-4 min-w-0">
          <span className="text-[10px] sm:text-xs tracking-[0.2em] uppercase text-[#cfa253] font-bold truncate">
            INTERACTIVE DIALOGUE
          </span>
          {speakerSquad && (
            <div className="flex items-center gap-2 text-[11px] sm:text-xs text-[#c7c2b6] shrink-0">
              <span className="hidden sm:inline uppercase tracking-wider text-[#909aa5]">Relationship:</span>
              <div className="w-16 sm:w-24 h-2 bg-[#1c242d] border border-[#323d49] overflow-hidden">
                <div
                  className="h-full bg-[#62d69f] transition-[width] duration-300 ease-out"
                  style={{ width: `${speakerSquad.trust}%` }}
                />
              </div>
              <span className="tabular-nums font-bold text-[#e6e0d2]">{speakerSquad.trust}%</span>
            </div>
          )}
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <button
            type="button"
            data-testid="dialogue-history-toggle"
            {...instantPress(() => setShowHistory((v) => !v))}
            className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1 bg-[#141c24] hover:bg-[#1f2b36] active:scale-[0.98] border border-[#313d4a] text-[10px] sm:text-xs uppercase tracking-wider text-[#d4cfc3] transition-all duration-150 cursor-pointer touch-none"
          >
            <History className="w-3.5 h-3.5 text-[#cfa253]" />
            <span>{showHistory ? 'Hide History' : `History (${history.length})`}</span>
          </button>

          <button
            type="button"
            data-testid="dialogue-close-btn"
            aria-label="Close Dialogue and Return to Game"
            {...instantPress(handleGuardedClose)}
            className="flex items-center gap-1 px-2.5 sm:px-3 py-1 bg-[#1a1418] hover:bg-[#cfa253] hover:text-[#090d11] active:scale-[0.98] border border-[#cfa253]/65 text-[10px] sm:text-xs font-bold uppercase tracking-wider text-[#f2ede2] transition-all duration-150 cursor-pointer touch-none"
          >
            <X className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">CLOSE</span>
          </button>
        </div>
      </motion.div>

      {/* Floating Conversation History Drawer (never shifts or hides bottom choice cards) */}
      {showHistory && (
        <motion.div
          data-testid="dialogue-history-drawer"
          initial={{ opacity: 0, y: -8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
          className="fixed top-12 right-4 z-40 max-h-[55vh] w-[min(92vw,24rem)] overflow-y-auto pointer-events-auto bg-[#0a0f14]/96 border border-[#cfa253]/55 p-3.5 sm:p-4 space-y-2.5 shadow-2xl"
          style={{ top: 'max(3.25rem, calc(env(safe-area-inset-top, 0px) + 2.75rem))' }}
        >
          <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-[#222c36]">
            <div className="text-[11px] uppercase tracking-[0.18em] text-[#cfa253] font-bold">
              CONVERSATION LOG
            </div>
            <button
              type="button"
              data-testid="dialogue-history-close-btn"
              aria-label="Close Conversation Log"
              {...instantPress(() => setShowHistory(false))}
              className="w-6 h-6 bg-[#18212b] hover:bg-[#cfa253] hover:text-[#090d11] border border-[#344252] text-[#e6e0d2] flex items-center justify-center cursor-pointer touch-none"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          {history.length === 0 ? (
            <p className="text-xs text-[#8f9aa6] font-body">No prior dialogue logged yet.</p>
          ) : (
            history.map((h, i) => (
              <div key={i} className="border-b border-[#222c36] pb-2 text-xs font-body last:border-b-0">
                <div className="flex justify-between text-[#9ba4ae]">
                  <span className="font-semibold text-[#e2b45d]">{h.speaker}</span>
                  <span>{h.timestamp}</span>
                </div>
                <p className="text-[#d6d2c8] mt-0.5">{h.text}</p>
                {h.choiceMade && (
                  <p className="text-[#62d69f] mt-0.5 italic">→ You: {h.choiceMade}</p>
                )}
              </div>
            ))
          )}
        </motion.div>
      )}

      {/* Bottom Cinematic Dialogue & Choice Box (Landscape-safe with smooth node transition) */}
      <motion.div
        data-testid="dialogue-choice-panel"
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.26, ease: [0.16, 1, 0.3, 1] }}
        className="w-full max-h-[82vh] overflow-y-auto bg-[#070a0e]/95 border-t border-[#cfa253]/45 px-3 sm:px-6 lg:px-10 py-2 sm:py-2.5 lg:py-5 pointer-events-auto"
        style={{ paddingBottom: 'max(0.5rem, env(safe-area-inset-bottom, 0px))' }}
      >
        <motion.div
          key={node.id}
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
          className="max-w-4xl mx-auto"
        >
          <div className="flex items-start gap-2.5 sm:gap-3.5 mb-2 lg:mb-3">
            {speakerPortraitUrl && (
              <div
                data-testid="dialogue-speaker-portrait"
                className={`relative shrink-0 w-12 h-14 sm:w-14 sm:h-16 lg:w-20 lg:h-24 overflow-hidden bg-gradient-to-b from-[#16212c] to-[#090e14] border flex flex-col items-center justify-center ${
                  voiceSnap.status === 'speaking'
                    ? 'border-amber-400 ring-1 ring-amber-400/75 shadow-[0_0_14px_rgba(251,191,36,0.35)]'
                    : 'border-[#cfa253]/65'
                }`}
              >
                {showPortraitImg ? (
                  <img
                    src={speakerPortraitUrl}
                    alt={node.speaker}
                    onError={() => setImgFailed(true)}
                    className="w-full h-full object-cover object-top"
                    loading="eager"
                  />
                ) : (
                  <div
                    data-testid="dialogue-speaker-monogram"
                    className="flex flex-col items-center justify-center w-full h-full px-1 text-center select-none"
                  >
                    <span
                      className="font-cinzel text-sm sm:text-base lg:text-lg font-bold tracking-wider"
                      style={{ color: speakerMonogram.accent }}
                    >
                      {speakerMonogram.code}
                    </span>
                    <span className="text-[7px] lg:text-[8px] font-bold uppercase tracking-[0.14em] text-[#98a6b4] truncate max-w-full">
                      {speakerMonogram.sublabel}
                    </span>
                  </div>
                )}
                <div className="absolute inset-x-0 bottom-0 h-3 bg-gradient-to-t from-black/80 to-transparent pointer-events-none" />
              </div>
            )}

            <div className="flex-1 min-w-0">
              <div className="flex flex-wrap items-baseline justify-between gap-2 mb-1 lg:mb-2">
                <div>
                  <span className="font-cinzel text-sm sm:text-base lg:text-xl font-bold text-[#e6be70] tracking-wider">
                    {node.speaker}
                  </span>
                  <span className="ml-2 lg:ml-3 text-[9px] sm:text-[10px] lg:text-xs uppercase tracking-[0.16em] text-[#8d98a4]">
                    {node.speakerRole}
                  </span>
                </div>
                <div className="flex items-center gap-2 text-[9px] sm:text-[10px] lg:text-[11px] uppercase tracking-[0.16em] text-[#9aa5b1]">
                  {voiceSnap.status === 'speaking' && (
                    <span className="inline-flex items-end gap-0.5 h-3" aria-label="Voice speaking">
                      <span className="w-0.5 h-1.5 bg-amber-400 animate-pulse" />
                      <span className="w-0.5 h-3 bg-amber-300 animate-pulse" />
                      <span className="w-0.5 h-2 bg-amber-400 animate-pulse" />
                    </span>
                  )}
                  <span>
                    VOICE:{' '}
                    {settings.bengaliVoiceEnabled && !settings.muted
                      ? `${voiceSnap.locale} · ${voiceSnap.gender === 'female' ? 'FEMALE' : 'MALE'}`
                      : 'OFF'}{' '}
                    · SUBS: {settings.subtitleLanguage.toUpperCase()}
                  </span>
                </div>
              </div>

              {settings.subtitlesEnabled && (
                <div
                  data-testid="dialogue-subtitle-box"
                  className="bg-black/90 border border-amber-400/35 px-3 py-1.5 lg:px-4 lg:py-3 shadow-lg"
                >
                  <p className={`${subSizeClass} font-body text-white leading-snug lg:leading-relaxed`}>
                    {localizedLine}
                  </p>
                </div>
              )}
            </div>
          </div>

          {node.choices && node.choices.length > 0 ? (
            <div className="grid grid-cols-3 gap-1.5 sm:gap-2">
              {node.choices.map((ch) => {
                const badge = toneBadge(ch.tone);
                const Icon = badge.icon;
                const lockedSecret = ch.tone === 'secret' && intelFound < 3;
                return (
                  <button
                    key={ch.id}
                    type="button"
                    data-testid={`dialogue-choice-${ch.id}`}
                    disabled={lockedSecret}
                    {...instantPress(() => handleGuardedChoice(ch), lockedSecret)}
                    className="text-left p-1.5 sm:p-2 lg:p-3 bg-[#111820] hover:bg-[#1a2531] hover:-translate-y-0.5 active:scale-[0.985] disabled:opacity-45 disabled:cursor-not-allowed disabled:hover:translate-y-0 border border-[#2f3c49] hover:border-[#cfa253] transition-all duration-150 cursor-pointer flex flex-col justify-between gap-0.5 lg:gap-1 touch-none"
                  >
                    <div>
                      <div className={`flex items-center gap-1 text-[9px] lg:text-[10px] font-bold tracking-[0.14em] uppercase ${badge.color} mb-0.5 lg:mb-1`}>
                        <Icon className="w-3 h-3 lg:w-3.5 lg:h-3.5 shrink-0" />
                        <span className="truncate">{badge.label}</span>
                        {lockedSecret && <span className="text-[#e36358]">({intelFound}/3 INTEL)</span>}
                      </div>
                      <div className="text-[11px] sm:text-xs lg:text-sm text-[#ece7dc] font-medium leading-tight lg:leading-snug">
                        {getTranslatedText(ch.text, ch.translations, settings.subtitleLanguage)}
                      </div>
                    </div>
                    <div className="text-[9px] lg:text-[10px] text-[#929da8] tracking-wide truncate">
                      {ch.consequenceNote}
                    </div>
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="flex justify-end">
              <button
                type="button"
                data-testid="dialogue-continue-btn"
                {...instantPress(() => handleGuardedChoice(undefined))}
                className="flex items-center gap-2 px-5 py-2 bg-[#cfa253] hover:bg-[#e5b865] active:scale-[0.98] text-[#0a0d11] font-bold text-xs tracking-[0.18em] uppercase transition-all duration-150 cursor-pointer touch-none"
              >
                <span>CONTINUE</span>
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          )}
        </motion.div>
      </motion.div>
    </div>
  );
}

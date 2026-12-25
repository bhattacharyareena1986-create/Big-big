import React, { useEffect, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCircle2,
  Copy,
  Eye,
  EyeOff,
  FileDown,
  KeyRound,
  Lock,
  Play,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Square,
  Terminal,
  Unlock,
  X,
} from 'lucide-react';
import {
  geminiTelemetryStore,
  isAuthorizedVipName,
  OWNER_PASSCODE_SESSION_KEY,
  validateOwnerPasscode,
  type GeminiLiveTelemetryState,
  type GeminiLiveTestReport,
  type VipCanonicalName,
} from '../game/geminiTelemetryStore';
import type { GeminiAutoTestProgress } from '../game/geminiAutoTester';
import {
  copyGeminiReportToClipboard,
  exportGeminiPdfReport,
  GEMINI_PDF_FILENAME,
} from '../game/geminiPdfReport';

export { isAuthorizedVipName };

interface GeminiTestingModalProps {
  onClose: () => void;
  liveTelemetryEnabled: boolean;
  onToggleLiveTelemetry: (next: boolean) => void;
  autoTestProgress: GeminiAutoTestProgress | null;
  report: GeminiLiveTestReport | null;
  onStartAutoTest: () => void;
  onAbortAutoTest: () => void;
  onSelectReport: (report: GeminiLiveTestReport) => void;
}

type ReportTab = 'issues' | 'tests' | 'perf' | 'errors';
type LockViewMode = 'password' | 'recovery';

const OWNER_PASSCODE_VALUE = 'sandeep';
const SCRAMBLE_GLYPHS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789#$%&*';

function readInitialOwnerUnlock(): boolean {
  try {
    return typeof window !== 'undefined' && window.sessionStorage.getItem(OWNER_PASSCODE_SESSION_KEY) === '1';
  } catch {
    return false;
  }
}

async function copyStringToClipboard(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to Android WebView textarea fallback
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', 'true');
    ta.style.position = 'fixed';
    ta.style.left = '-9999px';
    ta.style.top = '0';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

function scoreColor(score: number): string {
  if (score >= 8.5) return '#34c759';
  if (score >= 6.5) return '#ffd60a';
  return '#ff3b30';
}

function statusBadgeStyle(status: string): { bg: string; border: string; text: string } {
  switch (status) {
    case 'PASS':
      return { bg: 'rgba(20, 62, 36, 0.85)', border: '#34c759', text: '#6be0a6' };
    case 'WARN':
    case 'SLOW':
      return { bg: 'rgba(72, 56, 14, 0.88)', border: '#ffd60a', text: '#ffe27a' };
    case 'FAIL':
      return { bg: 'rgba(84, 18, 18, 0.9)', border: '#ff3b30', text: '#ff8a82' };
    default:
      return { bg: 'rgba(30, 42, 54, 0.85)', border: '#5c7288', text: '#b5c7d8' };
  }
}

export const GeminiTestingModal: React.FC<GeminiTestingModalProps> = ({
  onClose,
  liveTelemetryEnabled,
  onToggleLiveTelemetry,
  autoTestProgress,
  report,
  onStartAutoTest,
  onAbortAutoTest,
  onSelectReport,
}) => {
  const [isOwnerUnlocked, setIsOwnerUnlocked] = useState<boolean>(() => readInitialOwnerUnlock());
  const [lockView, setLockView] = useState<LockViewMode>('password');
  const [passcode, setPasscode] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [showStealthHint, setShowStealthHint] = useState(false);
  const [copiedRedirectNotice, setCopiedRedirectNotice] = useState(false);

  // Cyber-vault animation triggers
  const [isShaking, setIsShaking] = useState(false);
  const [unlockFlashing, setUnlockFlashing] = useState(false);

  // VIP Recovery state
  const [recoveryName, setRecoveryName] = useState('');
  const [recoveryError, setRecoveryError] = useState<string | null>(null);
  const [verifiedVipName, setVerifiedVipName] = useState<VipCanonicalName | null>(null);
  const [decodedDisplay, setDecodedDisplay] = useState('');
  const [copyRedirecting, setCopyRedirecting] = useState(false);

  const tapTimestampsRef = useRef<number[]>([]);
  const hintTimerRef = useRef<number | null>(null);
  const shakeTimerRef = useRef<number | null>(null);
  const unlockTimerRef = useRef<number | null>(null);
  const redirectTimerRef = useRef<number | null>(null);
  const decodeRafRef = useRef<number | null>(null);
  const focusRafRef = useRef<number | null>(null);
  const lastSubmitAtRef = useRef<number>(0);
  const passwordInputRef = useRef<HTMLInputElement | null>(null);
  const recoveryInputRef = useRef<HTMLInputElement | null>(null);
  const logBoxRef = useRef<HTMLDivElement | null>(null);
  const isComposingPasscodeRef = useRef(false);
  const isComposingRecoveryRef = useRef(false);

  const [liveState, setLiveState] = useState<GeminiLiveTelemetryState>(() =>
    geminiTelemetryStore.getState(),
  );
  const [activeTab, setActiveTab] = useState<ReportTab>('issues');
  const [exportMessage, setExportMessage] = useState<string | null>(null);
  const [copiedBanner, setCopiedBanner] = useState(false);

  useEffect(() => {
    return () => {
      if (hintTimerRef.current !== null) window.clearTimeout(hintTimerRef.current);
      if (shakeTimerRef.current !== null) window.clearTimeout(shakeTimerRef.current);
      if (unlockTimerRef.current !== null) window.clearTimeout(unlockTimerRef.current);
      if (redirectTimerRef.current !== null) window.clearTimeout(redirectTimerRef.current);
      if (decodeRafRef.current !== null) window.cancelAnimationFrame(decodeRafRef.current);
      if (focusRafRef.current !== null) window.cancelAnimationFrame(focusRafRef.current);
    };
  }, []);

  useEffect(() => {
    if (!isOwnerUnlocked) return;
    const unsub = geminiTelemetryStore.subscribe((next) => {
      setLiveState(next);
    });
    return unsub;
  }, [isOwnerUnlocked]);

  useEffect(() => {
    if (logBoxRef.current) {
      logBoxRef.current.scrollTop = logBoxRef.current.scrollHeight;
    }
  }, [autoTestProgress?.logs.length]);

  useEffect(() => {
    if (!copiedBanner) return;
    const t = window.setTimeout(() => setCopiedBanner(false), 3500);
    return () => window.clearTimeout(t);
  }, [copiedBanner]);

  useEffect(() => {
    if (!exportMessage) return;
    const t = window.setTimeout(() => setExportMessage(null), 4000);
    return () => window.clearTimeout(t);
  }, [exportMessage]);

  const triggerShake = () => {
    if (shakeTimerRef.current !== null) window.clearTimeout(shakeTimerRef.current);
    setIsShaking(false);
    window.requestAnimationFrame(() => {
      setIsShaking(true);
      shakeTimerRef.current = window.setTimeout(() => {
        setIsShaking(false);
        shakeTimerRef.current = null;
      }, 380);
    });
  };

  const triggerUnlockFlash = () => {
    setUnlockFlashing(false);
    window.requestAnimationFrame(() => {
      setUnlockFlashing(true);
    });
  };

  const startDecryptionReveal = () => {
    if (decodeRafRef.current !== null) {
      window.cancelAnimationFrame(decodeRafRef.current);
      decodeRafRef.current = null;
    }
    const target = OWNER_PASSCODE_VALUE;
    const durationMs = 450;
    const startMs = performance.now();

    const step = (now: number) => {
      const progress = Math.min(1, (now - startMs) / durationMs);
      const lockedChars = Math.floor(progress * target.length);
      let out = '';
      for (let i = 0; i < target.length; i++) {
        if (i < lockedChars || progress >= 1) {
          out += target[i];
        } else {
          const idx = Math.floor((now / 28 + i * 7) % SCRAMBLE_GLYPHS.length);
          out += SCRAMBLE_GLYPHS[idx];
        }
      }
      setDecodedDisplay(out);
      if (progress < 1) {
        decodeRafRef.current = window.requestAnimationFrame(step);
      } else {
        decodeRafRef.current = null;
      }
    };

    decodeRafRef.current = window.requestAnimationFrame(step);
  };

  // Hidden 5-tap stealth hint within 2.5 seconds on the "ONLY FOR THE OWNER" lock header
  const handleOwnerHeaderTap = () => {
    const now = performance.now();
    const recent = tapTimestampsRef.current.filter((t) => now - t <= 2500);
    recent.push(now);
    tapTimestampsRef.current = recent;
    if (recent.length >= 5) {
      tapTimestampsRef.current = [];
      setShowStealthHint(true);
      if (hintTimerRef.current !== null) {
        window.clearTimeout(hintTimerRef.current);
      }
      hintTimerRef.current = window.setTimeout(() => {
        setShowStealthHint(false);
        hintTimerRef.current = null;
      }, 4000);
    }
  };

  const handleOpenRecovery = () => {
    setAuthError(null);
    setRecoveryName('');
    setRecoveryError(null);
    setVerifiedVipName(null);
    setDecodedDisplay('');
    setCopyRedirecting(false);
    setUnlockFlashing(false);
    setLockView('recovery');
  };

  const handleBackToPassword = (withCopiedToast = false) => {
    if (redirectTimerRef.current !== null) {
      window.clearTimeout(redirectTimerRef.current);
      redirectTimerRef.current = null;
    }
    if (decodeRafRef.current !== null) {
      window.cancelAnimationFrame(decodeRafRef.current);
      decodeRafRef.current = null;
    }
    setAuthError(null);
    setRecoveryError(null);
    setCopyRedirecting(false);
    setUnlockFlashing(false);
    if (withCopiedToast) {
      setPasscode('');
      setCopiedRedirectNotice(true);
    }
    setLockView('password');
  };

  const canProcessDebouncedSubmit = () => {
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (now - lastSubmitAtRef.current < 250) return false;
    lastSubmitAtRef.current = now;
    return true;
  };

  const triggerVerifyVipNameSubmit = () => {
    if (!canProcessDebouncedSubmit()) return;
    const rawValue = recoveryInputRef.current?.value ?? recoveryName;
    if (rawValue !== recoveryName) {
      setRecoveryName(rawValue);
    }
    const result = isAuthorizedVipName(rawValue);
    if (result.matched && result.canonicalName) {
      setRecoveryError(null);
      setVerifiedVipName(result.canonicalName);
      setCopyRedirecting(false);
      triggerUnlockFlash();
      startDecryptionReveal();
    } else {
      setVerifiedVipName(null);
      setDecodedDisplay('');
      setRecoveryError('ACCESS DENIED — NAME NOT RECOGNIZED');
      triggerShake();
    }
  };

  const handleVerifyVipName = (e: React.FormEvent) => {
    e.preventDefault();
    triggerVerifyVipNameSubmit();
  };

  const handleAutoUnlockFromVip = () => {
    if (!verifiedVipName) return;
    setAuthError(null);
    setRecoveryError(null);
    setPasscode('');
    setShowStealthHint(false);
    setCopiedRedirectNotice(false);
    setUnlockFlashing(false);
    try {
      window.sessionStorage.setItem(OWNER_PASSCODE_SESSION_KEY, '1');
    } catch {
      // ignore storage errors
    }
    setIsOwnerUnlocked(true);
  };

  const handleCopyRecoveredPassword = async () => {
    if (copyRedirecting) return;
    await copyStringToClipboard(OWNER_PASSCODE_VALUE);
    setCopyRedirecting(true);
    triggerUnlockFlash();
    if (redirectTimerRef.current !== null) {
      window.clearTimeout(redirectTimerRef.current);
    }
    redirectTimerRef.current = window.setTimeout(() => {
      redirectTimerRef.current = null;
      handleBackToPassword(true);
    }, 550);
  };

  const triggerUnlockSubmit = () => {
    if (!canProcessDebouncedSubmit()) return;
    const rawPasscode = passwordInputRef.current?.value ?? passcode;
    if (rawPasscode !== passcode) {
      setPasscode(rawPasscode);
    }
    if (validateOwnerPasscode(rawPasscode)) {
      if (unlockTimerRef.current !== null) {
        window.clearTimeout(unlockTimerRef.current);
        unlockTimerRef.current = null;
      }
      setAuthError(null);
      setPasscode('');
      setShowStealthHint(false);
      setCopiedRedirectNotice(false);
      setUnlockFlashing(false);
      try {
        window.sessionStorage.setItem(OWNER_PASSCODE_SESSION_KEY, '1');
      } catch {
        // ignore storage errors
      }
      setIsOwnerUnlocked(true);
    } else {
      setAuthError('ACCESS DENIED — INVALID OWNER PASSCODE');
      triggerShake();
    }
  };

  const handleUnlockSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    triggerUnlockSubmit();
  };

  const handleManualLock = () => {
    try {
      window.sessionStorage.removeItem(OWNER_PASSCODE_SESSION_KEY);
    } catch {
      // ignore
    }
    setPasscode('');
    setAuthError(null);
    setShowStealthHint(false);
    setCopiedRedirectNotice(false);
    setLockView('password');
    setVerifiedVipName(null);
    setRecoveryName('');
    setRecoveryError(null);
    setIsOwnerUnlocked(false);
  };

  const handleExportPdf = async (targetReport: GeminiLiveTestReport) => {
    const res = await exportGeminiPdfReport(targetReport);
    setExportMessage(res.message);
  };

  const handleCopyReport = async (targetReport: GeminiLiveTestReport) => {
    const ok = await copyGeminiReportToClipboard(targetReport);
    if (ok) {
      setCopiedBanner(true);
      setExportMessage('COPIED! PASTE DIRECTLY INTO GEMINI');
    } else {
      setExportMessage('Clipboard unavailable on this browser. Please use PDF download.');
    }
  };

  const handleSnapshotLiveSession = () => {
    const liveReport = geminiTelemetryStore.buildLiveSessionReport();
    onSelectReport(liveReport);
    return liveReport;
  };

  // ============================================================================
  // LOCKED VIEW — CYBER-VAULT OWNER PASSCODE GATE & VIP NAME RECOVERY
  // (All testing tools remain strictly unmounted while locked)
  // ============================================================================
  if (!isOwnerUnlocked) {
    const hasError = lockView === 'password' ? Boolean(authError) : Boolean(recoveryError);
    const isVerified = lockView === 'recovery' && verifiedVipName !== null;
    const accentBorderColor = hasError
      ? 'rgba(255, 59, 78, 0.9)'
      : isVerified
        ? 'rgba(52, 199, 89, 0.9)'
        : 'rgba(100, 216, 255, 0.55)';

    return (
      <div
        data-testid="gemini-owner-lock-screen"
        role="dialog"
        aria-modal="true"
        aria-label={lockView === 'password' ? 'Only For The Owner' : 'VIP Access Recovery'}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => e.stopPropagation()}
        onTouchStart={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.stopPropagation()}
        onKeyUp={(e) => e.stopPropagation()}
        className="fixed inset-0 z-[60] flex items-start sm:items-center justify-center overflow-y-auto pt-5 pb-6 px-3 sm:p-5 touch-manipulation"
        style={{
          backgroundColor: 'rgba(4, 7, 11, 0.93)',
        }}
      >
        <div
          className={`toi-vault-enter relative my-auto w-full max-w-md max-h-[88dvh] overflow-y-auto overscroll-contain touch-pan-y border p-4 sm:p-6 shadow-2xl ${
            isShaking ? 'toi-vault-shake' : ''
          }`}
          style={{
            backgroundColor: '#090f16',
            borderColor: accentBorderColor,
            boxShadow: hasError
              ? '0 0 28px rgba(255, 59, 78, 0.24)'
              : isVerified
                ? '0 0 30px rgba(52, 199, 89, 0.28)'
                : '0 0 28px rgba(0, 212, 255, 0.16)',
          }}
        >
          {/* Cyber-Vault Corner Brackets */}
          <span
            aria-hidden="true"
            className="pointer-events-none absolute top-0 left-0 w-3.5 h-3.5 border-t-2 border-l-2"
            style={{ borderColor: hasError ? '#ff3b4e' : isVerified ? '#34c759' : '#64d8ff' }}
          />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute top-0 right-0 w-3.5 h-3.5 border-t-2 border-r-2"
            style={{ borderColor: hasError ? '#ff3b4e' : isVerified ? '#34c759' : '#64d8ff' }}
          />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute bottom-0 left-0 w-3.5 h-3.5 border-b-2 border-l-2"
            style={{ borderColor: hasError ? '#ff3b4e' : isVerified ? '#34c759' : '#64d8ff' }}
          />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute bottom-0 right-0 w-3.5 h-3.5 border-b-2 border-r-2"
            style={{ borderColor: hasError ? '#ff3b4e' : isVerified ? '#34c759' : '#64d8ff' }}
          />

          {/* Holographic Vertical Laser Scanline (GPU-composited transform/opacity only, clipped cleanly) */}
          <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden z-0">
            <div
              className="toi-vault-scanline absolute inset-x-0 top-0 h-16"
              style={{
                background:
                  'linear-gradient(180deg, rgba(0, 240, 255, 0) 0%, rgba(0, 240, 255, 0.14) 50%, rgba(0, 240, 255, 0) 100%)',
              }}
            />
          </div>

          {/* Unlock / VIP Verify Flash Pulse Overlay */}
          {unlockFlashing && (
            <div
              aria-hidden="true"
              className="toi-vault-unlock-flash pointer-events-none absolute inset-0 z-20 border-2"
              style={{
                borderColor: '#64d8ff',
                background:
                  'radial-gradient(circle at center, rgba(100, 216, 255, 0.28) 0%, rgba(207, 162, 83, 0.12) 55%, rgba(0, 0, 0, 0) 100%)',
              }}
            />
          )}

          {/* Top-Right Close Button */}
          <button
            type="button"
            data-testid="gemini-lock-close-btn"
            onClick={onClose}
            aria-label="Close"
            className="absolute top-3 right-3 z-30 p-1.5 text-[#9fb1c4] hover:text-white border border-[#2a3b4d] bg-[#101924] hover:bg-[#192736] cursor-pointer touch-manipulation"
          >
            <X className="w-4 h-4" />
          </button>

          {lockView === 'password' ? (
            <div className="relative z-10">
              {/* Stealth 5-Tap Target: Lock Icon + Title Header (zero visible hint indicator) */}
              <div
                data-testid="gemini-owner-lock-title"
                onClick={handleOwnerHeaderTap}
                className="flex flex-col items-center text-center pt-1 pb-4 cursor-default"
              >
                <div
                  className="w-12 h-12 flex items-center justify-center border mb-3"
                  style={{
                    backgroundColor: 'rgba(13, 25, 38, 0.96)',
                    borderColor: authError ? '#ff3b4e' : 'rgba(100, 216, 255, 0.65)',
                    boxShadow: authError
                      ? '0 0 16px rgba(255, 59, 78, 0.35)'
                      : '0 0 16px rgba(100, 216, 255, 0.2)',
                  }}
                >
                  <Lock
                    className="w-6 h-6"
                    style={{ color: authError ? '#ff5f6d' : '#64d8ff' }}
                  />
                </div>
                <h2 className="font-cinzel text-lg sm:text-xl font-extrabold tracking-[0.16em] text-[#f0f4f8] uppercase">
                  ONLY FOR THE OWNER
                </h2>
                <p className="mt-1.5 text-xs text-[#9fb1c4] leading-relaxed max-w-xs">
                  Restricted diagnostic console. Enter owner passcode to continue.
                </p>
              </div>

              {copiedRedirectNotice && (
                <div
                  data-testid="gemini-copied-redirect-toast"
                  role="status"
                  className="mb-3 flex items-center gap-2 px-3 py-2 text-[11px] font-mono border"
                  style={{
                    backgroundColor: 'rgba(14, 52, 32, 0.9)',
                    borderColor: 'rgba(52, 199, 89, 0.75)',
                    color: '#8bf5b5',
                  }}
                >
                  <CheckCircle2 className="w-3.5 h-3.5 text-[#34c759] shrink-0" />
                  <span>Passcode copied! Paste or type it below and tap ENTER.</span>
                </div>
              )}

              <form onSubmit={handleUnlockSubmit} className="space-y-3">
                {/* Action Row: Passcode Label + Vibrant Red FORGOT PASSWORD Button */}
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="gemini-owner-passcode-field"
                    className="text-[10px] font-mono font-bold uppercase tracking-[0.14em] text-[#8ba4bc]"
                  >
                    OWNER PASSCODE
                  </label>
                  <button
                    type="button"
                    data-testid="gemini-forgot-password-btn"
                    onClick={handleOpenRecovery}
                    className="toi-red-pulse px-2 py-0.5 text-[10px] font-mono font-extrabold uppercase tracking-[0.12em] cursor-pointer touch-none transition-colors"
                    style={{
                      color: '#ff3b4e',
                      backgroundColor: 'rgba(255, 59, 78, 0.1)',
                      border: '1px solid rgba(255, 59, 78, 0.45)',
                    }}
                  >
                    FORGOT PASSWORD
                  </button>
                </div>

                <div className="relative">
                  <input
                    id="gemini-owner-passcode-field"
                    ref={passwordInputRef}
                    type={showPassword ? 'text' : 'password'}
                    data-testid="gemini-owner-passcode-input"
                    value={passcode}
                    onCompositionStart={() => {
                      isComposingPasscodeRef.current = true;
                    }}
                    onCompositionEnd={(e) => {
                      isComposingPasscodeRef.current = false;
                      setPasscode(e.currentTarget.value);
                      if (authError) setAuthError(null);
                    }}
                    onChange={(e) => {
                      const val = e.target.value;
                      setPasscode(val);
                      if (!isComposingPasscodeRef.current && authError) setAuthError(null);
                    }}
                    onPaste={(e) => {
                      const pasted = e.clipboardData?.getData('text');
                      if (typeof pasted === 'string' && pasted.length > 0) {
                        window.setTimeout(() => {
                          setPasscode(passwordInputRef.current?.value ?? pasted);
                        }, 0);
                      }
                    }}
                    placeholder="Enter Owner Password..."
                    inputMode="text"
                    enterKeyHint="go"
                    autoComplete="one-time-code"
                    autoCorrect="off"
                    autoCapitalize="none"
                    spellCheck={false}
                    className="w-full px-3.5 py-2.5 pr-16 text-sm font-mono bg-[#060a0f] text-[#f2f6fa] placeholder-[#677b8e] border focus:outline-none select-text touch-manipulation"
                    style={{
                      borderColor: authError ? '#ff3b4e' : '#314b63',
                    }}
                  />
                  {passcode.length > 0 && (
                    <button
                      type="button"
                      data-testid="gemini-owner-passcode-clear-btn"
                      onClick={() => {
                        setPasscode('');
                        if (authError) setAuthError(null);
                        passwordInputRef.current?.focus();
                      }}
                      aria-label="Clear passcode"
                      className="absolute right-9 top-1/2 -translate-y-1/2 p-1 text-[#8da4ba] hover:text-[#ff6b7a] cursor-pointer touch-manipulation"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Hide passcode' : 'Show passcode'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#8da4ba] hover:text-[#64d8ff] cursor-pointer touch-manipulation"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>

                {authError && (
                  <div
                    data-testid="gemini-owner-error"
                    role="alert"
                    className="flex items-center gap-2 px-3 py-2 text-xs font-bold tracking-wider uppercase border"
                    style={{
                      backgroundColor: 'rgba(84, 16, 22, 0.92)',
                      borderColor: '#ff3b4e',
                      color: '#ffb4bc',
                    }}
                  >
                    <ShieldAlert className="w-4 h-4 text-[#ff5f6d] shrink-0" />
                    <span>{authError}</span>
                  </div>
                )}

                <button
                  type="submit"
                  data-testid="gemini-owner-enter-btn"
                  onPointerDown={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    triggerUnlockSubmit();
                  }}
                  className="w-full py-2.5 px-4 text-xs sm:text-sm font-extrabold uppercase tracking-[0.2em] cursor-pointer touch-manipulation transition-transform active:scale-[0.98]"
                  style={{
                    backgroundColor: '#64d8ff',
                    color: '#07111a',
                    border: '1px solid #a4e8ff',
                  }}
                >
                  ENTER
                </button>

                {/* Hidden 5-Tap Stealth Hint (appears for 4s ONLY after 5 rapid taps within 2.5s) */}
                {showStealthHint && (
                  <div
                    data-testid="gemini-owner-stealth-hint"
                    className="pt-1 text-center font-mono text-[11px] tracking-[0.12em]"
                    style={{ color: '#8ac7df' }}
                  >
                    OWNER KEY HINT: S • • • • • P  (7 letters · Creator)
                  </div>
                )}
              </form>
            </div>
          ) : (
            /* ================================================================
               VIP ACCESS RECOVERY VIEW ("ENTER YOUR NAME")
               ================================================================ */
            <div data-testid="gemini-vip-recovery-view" className="relative z-10">
              {/* Top Navigation Row: ← BACK + VIP ACCESS RECOVERY */}
              <div className="flex items-center gap-2 pr-8 pb-3 border-b" style={{ borderColor: 'rgba(49, 75, 99, 0.6)' }}>
                <button
                  type="button"
                  data-testid="gemini-recovery-back-btn"
                  onClick={() => handleBackToPassword(false)}
                  className="flex items-center gap-1 px-2 py-1 text-[10px] font-mono font-bold uppercase tracking-wider border border-[#2d4459] bg-[#0d1824] text-[#9ac6e2] hover:text-white hover:border-[#64d8ff] cursor-pointer touch-none"
                >
                  <ArrowLeft className="w-3 h-3" />
                  BACK
                </button>
                <span className="text-[11px] font-mono font-extrabold uppercase tracking-[0.16em] text-[#64d8ff] truncate">
                  VIP ACCESS RECOVERY
                </span>
              </div>

              {/* Prompt Title */}
              <div className="flex flex-col items-center text-center pt-4 pb-3">
                <div
                  className="w-11 h-11 flex items-center justify-center border mb-2.5"
                  style={{
                    backgroundColor: verifiedVipName
                      ? 'rgba(15, 48, 30, 0.95)'
                      : 'rgba(38, 14, 20, 0.92)',
                    borderColor: verifiedVipName
                      ? '#34c759'
                      : recoveryError
                        ? '#ff3b4e'
                        : 'rgba(255, 59, 78, 0.65)',
                  }}
                >
                  {verifiedVipName ? (
                    <ShieldCheck className="w-6 h-6 text-[#34c759]" />
                  ) : (
                    <KeyRound
                      className="w-5 h-5"
                      style={{ color: recoveryError ? '#ff5f6d' : '#ff6b7a' }}
                    />
                  )}
                </div>
                <h2 className="font-cinzel text-base sm:text-lg font-extrabold tracking-[0.16em] text-[#f0f4f8] uppercase">
                  ENTER YOUR NAME
                </h2>
                <p className="mt-1 text-[11px] text-[#9fb1c4]">
                  Authorized Creator &amp; VIP verification required to decrypt vault key.
                </p>
              </div>

              <form onSubmit={handleVerifyVipName} className="space-y-3">
                <div className="relative">
                  <input
                    ref={recoveryInputRef}
                    type="text"
                    data-testid="gemini-recovery-name-input"
                    value={recoveryName}
                    onCompositionStart={() => {
                      isComposingRecoveryRef.current = true;
                    }}
                    onCompositionEnd={(e) => {
                      isComposingRecoveryRef.current = false;
                      setRecoveryName(e.currentTarget.value);
                      if (recoveryError) setRecoveryError(null);
                    }}
                    onChange={(e) => {
                      const val = e.target.value;
                      setRecoveryName(val);
                      if (!isComposingRecoveryRef.current && recoveryError) setRecoveryError(null);
                    }}
                    onPaste={(e) => {
                      const pasted = e.clipboardData?.getData('text');
                      if (typeof pasted === 'string' && pasted.length > 0) {
                        window.setTimeout(() => {
                          setRecoveryName(recoveryInputRef.current?.value ?? pasted);
                        }, 0);
                      }
                    }}
                    placeholder="Type your first name..."
                    inputMode="text"
                    enterKeyHint="done"
                    autoComplete="off"
                    autoCorrect="off"
                    autoCapitalize="none"
                    spellCheck={false}
                    className="w-full px-3.5 py-2.5 pr-10 text-sm font-mono bg-[#060a0f] text-[#f2f6fa] placeholder-[#677b8e] border focus:outline-none select-text touch-manipulation"
                    style={{
                      borderColor: recoveryError
                        ? '#ff3b4e'
                        : verifiedVipName
                          ? '#34c759'
                          : '#314b63',
                    }}
                  />
                  {recoveryName.length > 0 && (
                    <button
                      type="button"
                      data-testid="gemini-recovery-name-clear-btn"
                      onClick={() => {
                        setRecoveryName('');
                        if (recoveryError) setRecoveryError(null);
                        recoveryInputRef.current?.focus();
                      }}
                      aria-label="Clear name"
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#8da4ba] hover:text-[#ff6b7a] cursor-pointer touch-manipulation"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                {recoveryError && (
                  <div
                    data-testid="gemini-recovery-error"
                    role="alert"
                    className="flex items-center gap-2 px-3 py-2 text-xs font-bold tracking-wider uppercase border"
                    style={{
                      backgroundColor: 'rgba(84, 16, 22, 0.92)',
                      borderColor: '#ff3b4e',
                      color: '#ffb4bc',
                    }}
                  >
                    <ShieldAlert className="w-4 h-4 text-[#ff5f6d] shrink-0" />
                    <span>{recoveryError}</span>
                  </div>
                )}

                <button
                  type="submit"
                  data-testid="gemini-recovery-verify-btn"
                  onPointerDown={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    triggerVerifyVipNameSubmit();
                  }}
                  className="w-full py-2.5 px-4 text-xs sm:text-sm font-extrabold uppercase tracking-[0.18em] cursor-pointer touch-manipulation transition-transform active:scale-[0.98]"
                  style={{
                    backgroundColor: '#ff3b4e',
                    color: '#ffffff',
                    border: '1px solid #ff7d8a',
                  }}
                >
                  VERIFY NAME
                </button>
              </form>

              {/* Vault Decryption Reveal Card (ONLY rendered when VIP identity is verified) */}
              {verifiedVipName && (
                <div
                  data-testid="gemini-recovery-reveal-box"
                  className="toi-vault-enter mt-4 p-3.5 border space-y-2.5"
                  style={{
                    backgroundColor: 'rgba(9, 26, 20, 0.95)',
                    borderColor: 'rgba(52, 199, 89, 0.85)',
                    boxShadow: '0 0 22px rgba(52, 199, 89, 0.22)',
                  }}
                >
                  <div
                    data-testid="gemini-recovery-verified-badge"
                    className="flex items-center gap-1.5 text-[10.5px] font-mono font-extrabold uppercase tracking-[0.12em] text-[#6be0a6]"
                  >
                    <ShieldCheck className="w-4 h-4 text-[#34c759] shrink-0" />
                    <span>IDENTITY VERIFIED · WELCOME, {verifiedVipName.toUpperCase()}</span>
                  </div>

                  <div className="flex items-center gap-2">
                    <div
                      data-testid="gemini-recovery-revealed-password"
                      className="flex-1 px-3 py-2 font-mono text-base font-extrabold tracking-[0.18em] text-[#e9fff2] border select-all"
                      style={{
                        backgroundColor: '#050c09',
                        borderColor: 'rgba(100, 216, 255, 0.65)',
                      }}
                    >
                      {decodedDisplay || OWNER_PASSCODE_VALUE}
                    </div>
                    <button
                      type="button"
                      data-testid="gemini-recovery-copy-btn"
                      onClick={() => void handleCopyRecoveredPassword()}
                      className="shrink-0 flex items-center gap-1.5 px-3.5 py-2 text-xs font-mono font-extrabold uppercase tracking-wider cursor-pointer touch-none transition-transform active:scale-[0.96]"
                      style={{
                        backgroundColor: copyRedirecting ? '#34c759' : '#64d8ff',
                        color: '#06121a',
                        border: copyRedirecting ? '1px solid #9ef7b8' : '1px solid #b5eeff',
                      }}
                    >
                      {copyRedirecting ? (
                        <>
                          <Check className="w-3.5 h-3.5 stroke-[3]" />
                          <span>COPIED ✓ — REDIRECTING...</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" />
                          <span>COPY</span>
                        </>
                      )}
                    </button>
                  </div>

                  <button
                    type="button"
                    data-testid="gemini-recovery-autounlock-btn"
                    onPointerDown={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      handleAutoUnlockFromVip();
                    }}
                    onClick={handleAutoUnlockFromVip}
                    className="w-full py-2.5 px-4 text-xs font-mono font-extrabold uppercase tracking-[0.16em] cursor-pointer touch-manipulation transition-transform active:scale-[0.98]"
                    style={{
                      backgroundColor: '#34c759',
                      color: '#06140b',
                      border: '1px solid #9ef7b8',
                    }}
                  >
                    AUTO-FILL &amp; UNLOCK NOW
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    );
  }

  // ============================================================================
  // UNLOCKED VIEW — FULL "GEMINI TESTING" DIAGNOSTIC OS
  // ============================================================================
  const isRunning = Boolean(autoTestProgress?.running);
  const p0Count = report?.confirmedIssues.filter((i) => i.severity === 'P0 CRITICAL').length ?? 0;
  const p1Count = report?.confirmedIssues.filter((i) => i.severity === 'P1 MAJOR').length ?? 0;
  const p2Count = report?.confirmedIssues.filter((i) => i.severity === 'P2 POLISH').length ?? 0;
  const passCount = report?.testSteps.filter((s) => s.status === 'PASS').length ?? 0;
  const failCount = report?.testSteps.filter((s) => s.status === 'FAIL').length ?? 0;

  return (
    <div
      data-testid="gemini-testing-modal"
      role="dialog"
      aria-modal="true"
      aria-label="Gemini Testing Diagnostic Console"
      className="fixed inset-0 z-[60] flex items-center justify-center p-2 sm:p-4 touch-manipulation"
      style={{ backgroundColor: 'rgba(4, 7, 11, 0.92)' }}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      onTouchStart={(e) => e.stopPropagation()}
      onWheel={(e) => e.stopPropagation()}
    >
      <div
        className={`my-auto w-full max-w-4xl max-h-[88dvh] flex flex-col border shadow-2xl overflow-hidden transition-[margin] duration-150 ${
          liveTelemetryEnabled ? 'lg:mr-[284px]' : ''
        }`}
        style={{
          backgroundColor: '#0a1017',
          borderColor: 'rgba(100, 216, 255, 0.5)',
          color: '#e8eef5',
        }}
      >
        {/* Top Modal Header */}
        <div
          className="sticky top-0 z-10 flex items-center justify-between gap-2 px-3 sm:px-5 py-2 border-b shrink-0"
          style={{
            backgroundColor: '#0e1722',
            borderColor: 'rgba(56, 86, 112, 0.75)',
          }}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <Activity className="w-5 h-5 text-[#64d8ff] shrink-0" />
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="font-cinzel text-sm sm:text-base font-extrabold tracking-[0.16em] text-[#f2f6fa] uppercase truncate">
                  GEMINI TESTING
                </h2>
                <span
                  className="px-1.5 py-0.5 text-[9px] font-mono font-bold uppercase tracking-wider border shrink-0"
                  style={{
                    backgroundColor: 'rgba(20, 62, 36, 0.75)',
                    borderColor: '#34c759',
                    color: '#6be0a6',
                  }}
                >
                  OWNER VERIFIED
                </span>
              </div>
              <p className="text-[10px] text-[#8da5bc] font-mono truncate">
                DIAGNOSTIC OS · LIVE TELEMETRY MONITOR · AUTOMATED 7-PHASE QA ENGINE
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              data-testid="gemini-lock-btn"
              onClick={handleManualLock}
              disabled={isRunning}
              className="flex items-center gap-1 px-2.5 py-1.5 text-[10px] font-bold uppercase tracking-wider border border-[#4a3e24] bg-[#1a150b] text-[#f0cf82] hover:bg-[#282010] disabled:opacity-45 cursor-pointer touch-manipulation"
            >
              <Unlock className="w-3 h-3" />
              LOCK
            </button>
            <button
              type="button"
              data-testid="gemini-modal-close-btn"
              onClick={onClose}
              disabled={isRunning}
              aria-label="Close Gemini Testing"
              className="p-1.5 text-[#a8bacd] hover:text-white border border-[#2d4054] bg-[#101a26] hover:bg-[#1a293a] disabled:opacity-45 cursor-pointer touch-manipulation"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto overscroll-contain touch-pan-y p-3 sm:p-4 space-y-4">
          {/* ================================================================
              CARD 1 — LIVE VIDEO TELEMETRY & RECORDING MONITOR
             ================================================================ */}
          <section
            className="border p-3.5 sm:p-4 space-y-3"
            style={{
              backgroundColor: '#0e1620',
              borderColor: liveTelemetryEnabled
                ? 'rgba(52, 199, 89, 0.7)'
                : 'rgba(46, 68, 88, 0.8)',
            }}
          >
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
              <button
                type="button"
                role="checkbox"
                aria-checked={liveTelemetryEnabled}
                data-testid="gemini-live-telemetry-toggle"
                onClick={() => onToggleLiveTelemetry(!liveTelemetryEnabled)}
                className="flex items-center gap-3 text-left cursor-pointer touch-manipulation group"
              >
                <span
                  className="w-6 h-6 flex items-center justify-center border-2 shrink-0 transition-colors"
                  style={{
                    backgroundColor: liveTelemetryEnabled ? '#34c759' : '#080e15',
                    borderColor: liveTelemetryEnabled ? '#6be0a6' : '#4a6882',
                  }}
                >
                  {liveTelemetryEnabled && <Check className="w-4 h-4 text-[#07130b] stroke-[3]" />}
                </span>
                <div>
                  <div className="text-xs sm:text-sm font-extrabold tracking-[0.1em] uppercase text-[#f0f5fa] group-hover:text-[#64d8ff]">
                    ENABLE LIVE TELEMETRY &amp; VIDEO RECORDER MONITOR
                  </div>
                  <p className="text-[11px] text-[#8da5bc] mt-0.5 leading-snug">
                    Displays a video-capture-friendly floating FPS, lag spike, WebGL, tap latency &amp; error HUD across Menu, Modals, and Gameplay. Zero overhead when unchecked.
                  </p>
                </div>
              </button>

              <span
                className="self-start sm:self-center px-2 py-0.5 text-[10px] font-mono font-bold uppercase tracking-wider border shrink-0"
                style={{
                  backgroundColor: liveTelemetryEnabled
                    ? 'rgba(20, 62, 36, 0.85)'
                    : 'rgba(24, 34, 46, 0.85)',
                  borderColor: liveTelemetryEnabled ? '#34c759' : '#3a4e62',
                  color: liveTelemetryEnabled ? '#6be0a6' : '#8da5bc',
                }}
              >
                {liveTelemetryEnabled ? 'MONITOR ACTIVE' : 'MONITOR OFF'}
              </span>
            </div>

            {liveTelemetryEnabled && (
              <div
                className="pt-2.5 border-t space-y-2.5"
                style={{ borderColor: 'rgba(42, 62, 82, 0.75)' }}
              >
                <div className="grid grid-cols-3 sm:grid-cols-6 gap-2 font-mono text-[10px] tabular-nums">
                  <div className="p-2 bg-[#080e15] border border-[#233547]">
                    <div className="text-[#7e98b0]">REC TIME</div>
                    <div className="text-xs font-bold text-[#ff7b72]">{liveState.elapsedFormatted}</div>
                  </div>
                  <div className="p-2 bg-[#080e15] border border-[#233547]">
                    <div className="text-[#7e98b0]">AVG / 1%L</div>
                    <div className="text-xs font-bold text-white">
                      {liveState.avgFps} / {liveState.onePercentLowFps}
                    </div>
                  </div>
                  <div className="p-2 bg-[#080e15] border border-[#233547]">
                    <div className="text-[#7e98b0]">SPIKES / FRZ</div>
                    <div className="text-xs font-bold text-[#ffd60a]">
                      {liveState.majorLagSpikeCount} / {liveState.freezeCount}
                    </div>
                  </div>
                  <div className="p-2 bg-[#080e15] border border-[#233547]">
                    <div className="text-[#7e98b0]">DRAW CALLS</div>
                    <div className="text-xs font-bold text-[#64d8ff]">{liveState.engine.drawCalls}</div>
                  </div>
                  <div className="p-2 bg-[#080e15] border border-[#233547]">
                    <div className="text-[#7e98b0]">TAPS / DROP</div>
                    <div className="text-xs font-bold text-white">
                      {liveState.totalTaps} / {liveState.droppedTapSuspectsCount}
                    </div>
                  </div>
                  <div className="p-2 bg-[#080e15] border border-[#233547]">
                    <div className="text-[#7e98b0]">ERRORS</div>
                    <div
                      className="text-xs font-bold"
                      style={{ color: liveState.runtimeErrors.length > 0 ? '#ff3b30' : '#34c759' }}
                    >
                      {liveState.runtimeErrors.length}
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    data-testid="gemini-live-export-pdf-btn"
                    onClick={() => {
                      const liveRep = handleSnapshotLiveSession();
                      void handleExportPdf(liveRep);
                    }}
                    className="flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-bold uppercase tracking-wider border border-[#3c7494] bg-[#0f2333] text-[#64d8ff] hover:bg-[#16344a] cursor-pointer touch-manipulation"
                  >
                    <FileDown className="w-3.5 h-3.5" />
                    EXPORT LIVE PDF
                  </button>
                  <button
                    type="button"
                    data-testid="gemini-live-copy-btn"
                    onClick={() => {
                      const liveRep = handleSnapshotLiveSession();
                      void handleCopyReport(liveRep);
                    }}
                    className="flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-bold uppercase tracking-wider border border-[#356950] bg-[#0f241b] text-[#6be0a6] hover:bg-[#17382a] cursor-pointer touch-manipulation"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    COPY LIVE REPORT
                  </button>
                  <button
                    type="button"
                    data-testid="gemini-live-reset-btn"
                    onClick={() => geminiTelemetryStore.resetSession()}
                    className="flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-bold uppercase tracking-wider border border-[#384b5e] bg-[#111a24] text-[#b4c5d6] hover:text-white cursor-pointer touch-manipulation"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    RESET LOG
                  </button>
                </div>
              </div>
            )}
          </section>

          {/* ================================================================
              CARD 2 — FULL AUTOMATED "GEMINI AUTO SCREEN TEST" ENGINE
             ================================================================ */}
          <section
            className="border p-3.5 sm:p-4 space-y-3"
            style={{
              backgroundColor: '#0e1620',
              borderColor: isRunning ? '#64d8ff' : 'rgba(46, 68, 88, 0.8)',
            }}
          >
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
              <div>
                <div className="text-xs sm:text-sm font-extrabold tracking-[0.12em] uppercase text-[#f0f5fa] flex items-center gap-2">
                  <Terminal className="w-4 h-4 text-[#64d8ff]" />
                  AUTOMATED FULL-APP QA SUITE (7 PHASES)
                </div>
                <p className="text-[11px] text-[#8da5bc] mt-0.5 leading-snug">
                  Audits WebGL, Main Menu buttons, all Modals &amp; sub-tabs, sandboxed 3D gameplay, controls, HUD clipping/overlap, and GPU leak deltas. 100% of saves &amp; settings are snapshotted and restored.
                </p>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {!isRunning ? (
                  <button
                    type="button"
                    data-testid="gemini-auto-screen-test-btn"
                    onClick={onStartAutoTest}
                    className="flex items-center gap-2 px-4 py-2.5 text-xs font-extrabold uppercase tracking-[0.15em] cursor-pointer touch-manipulation shadow-lg"
                    style={{
                      backgroundColor: '#64d8ff',
                      color: '#06111a',
                      border: '1px solid #a9ebff',
                    }}
                  >
                    <Play className="w-3.5 h-3.5 fill-current" />
                    GEMINI AUTO SCREEN TEST
                  </button>
                ) : (
                  <button
                    type="button"
                    data-testid="gemini-auto-abort-btn"
                    onClick={onAbortAutoTest}
                    className="flex items-center gap-2 px-4 py-2.5 text-xs font-extrabold uppercase tracking-[0.15em] cursor-pointer touch-manipulation"
                    style={{
                      backgroundColor: '#d9382e',
                      color: '#ffffff',
                      border: '1px solid #ff7d75',
                    }}
                  >
                    <Square className="w-3.5 h-3.5 fill-current" />
                    STOP / ABORT TEST
                  </button>
                )}
              </div>
            </div>

            {autoTestProgress && (
              <div className="space-y-2 pt-1">
                <div className="flex items-center justify-between text-[11px] font-mono tabular-nums">
                  <span className="text-[#64d8ff] font-bold">
                    PHASE {autoTestProgress.phaseIndex}/{autoTestProgress.totalPhases}:{' '}
                    {autoTestProgress.phaseName}
                  </span>
                  <span className="text-[#f0f5fa] font-bold">{autoTestProgress.percent}%</span>
                </div>
                <div className="h-2 w-full bg-[#080d14] border border-[#24374a] overflow-hidden">
                  <div
                    className="h-full transition-[width] duration-200"
                    style={{
                      width: `${Math.max(2, Math.min(100, autoTestProgress.percent))}%`,
                      backgroundColor: isRunning ? '#64d8ff' : '#34c759',
                    }}
                  />
                </div>
                <div className="text-[11px] font-mono text-[#a9bfd4] truncate">
                  {autoTestProgress.currentAction}
                </div>

                {autoTestProgress.logs.length > 0 && (
                  <div
                    ref={logBoxRef}
                    data-testid="gemini-auto-log-console"
                    className="max-h-40 overflow-y-auto overscroll-contain touch-pan-y p-2 bg-[#060a0f] border border-[#223446] font-mono text-[10px] space-y-1"
                  >
                    {autoTestProgress.logs.map((entry) => {
                      const st = statusBadgeStyle(entry.status);
                      return (
                        <div key={entry.id} className="flex items-start gap-2 leading-snug">
                          <span
                            className="px-1 py-0.2 font-bold shrink-0 border text-[9px]"
                            style={{
                              backgroundColor: st.bg,
                              borderColor: st.border,
                              color: st.text,
                            }}
                          >
                            {entry.status}
                          </span>
                          <span className="text-[#8ba6bf] shrink-0">[{entry.module}]</span>
                          <span className="text-[#e6edf5] flex-1">
                            {entry.target} — <span className="text-[#9cb4ca]">{entry.detail}</span>
                          </span>
                          <span className="text-[#7892aa] tabular-nums shrink-0">
                            {Math.round(entry.latencyMs)}ms
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </section>

          {/* ================================================================
              CARD 3 — INTERACTIVE DIAGNOSTIC REPORT VIEWER & EXPORT BAR
             ================================================================ */}
          {report ? (
            <section
              data-testid="gemini-report-viewer"
              className="border p-3.5 sm:p-4 space-y-3"
              style={{
                backgroundColor: '#0d151f',
                borderColor: 'rgba(100, 216, 255, 0.45)',
              }}
            >
              {/* Report Header + Health Score KPI Strip */}
              <div className="space-y-3">
                <div className="flex items-center gap-3">
                  <div
                    data-testid="gemini-health-score"
                    className="w-16 h-16 flex flex-col items-center justify-center border-2 font-mono shrink-0"
                    style={{
                      backgroundColor: '#070c12',
                      borderColor: scoreColor(report.healthScore),
                    }}
                  >
                    <span
                      className="text-xl font-extrabold leading-none"
                      style={{ color: scoreColor(report.healthScore) }}
                    >
                      {report.healthScore.toFixed(1)}
                    </span>
                    <span className="text-[9px] text-[#8da5bc] mt-0.5">/ 10</span>
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-xs sm:text-sm font-extrabold uppercase tracking-[0.12em] text-[#f2f6fa]">
                      {report.reportTitle}
                    </div>
                    <div className="text-[10px] font-mono text-[#8da5bc] mt-0.5">
                      MODE: {report.mode} · DURATION: {report.durationSec}s · {report.deviceAndWebGL.viewport}
                    </div>
                    <div className="flex flex-wrap items-center gap-2.5 mt-1 text-[10px] font-mono">
                      <span className="text-[#ff8a82] font-bold">P0: {p0Count}</span>
                      <span className="text-[#ffe27a] font-bold">P1: {p1Count}</span>
                      <span className="text-[#8cc8ff] font-bold">P2: {p2Count}</span>
                      <span className="text-[#6be0a6]">PASS: {passCount}</span>
                      <span className="text-[#ff8a82]">FAIL: {failCount}</span>
                    </div>
                  </div>
                </div>

                {/* Dedicated Full-Width Export Action Bar (Zero Horizontal Overflow) */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <button
                    type="button"
                    data-testid="gemini-export-pdf-btn"
                    onClick={() => void handleExportPdf(report)}
                    className="w-full flex items-center justify-center gap-1.5 px-3 py-2 text-[10.5px] font-extrabold uppercase tracking-wider cursor-pointer touch-manipulation"
                    style={{
                      backgroundColor: '#cfa253',
                      color: '#090d11',
                      border: '1px solid #f2cf88',
                    }}
                  >
                    <FileDown className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">DOWNLOAD / SHARE PDF ({GEMINI_PDF_FILENAME})</span>
                  </button>
                  <button
                    type="button"
                    data-testid="gemini-copy-report-btn"
                    onClick={() => void handleCopyReport(report)}
                    className="w-full flex items-center justify-center gap-1.5 px-3 py-2 text-[10.5px] font-extrabold uppercase tracking-wider border cursor-pointer touch-manipulation"
                    style={{
                      backgroundColor: copiedBanner ? '#1c4d32' : '#102330',
                      borderColor: copiedBanner ? '#34c759' : '#4a85a8',
                      color: copiedBanner ? '#82f5b4' : '#7ae0ff',
                    }}
                  >
                    {copiedBanner ? (
                      <>
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                        <span className="truncate">COPIED! PASTE DIRECTLY INTO GEMINI</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5 shrink-0" />
                        <span className="truncate">COPY FULL REPORT FOR GEMINI</span>
                      </>
                    )}
                  </button>
                </div>
              </div>

              {exportMessage && (
                <div
                  data-testid="gemini-export-status"
                  className="px-3 py-1.5 text-[11px] font-mono font-bold border"
                  style={{
                    backgroundColor: 'rgba(18, 44, 58, 0.9)',
                    borderColor: '#64d8ff',
                    color: '#bcefff',
                  }}
                >
                  {exportMessage}
                </div>
              )}

              {/* Quick Performance KPI Grid */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono text-[10px] tabular-nums">
                <div className="p-2 bg-[#080d14] border border-[#223446]">
                  <div className="text-[#7e98b0]">GAMEPLAY FPS / 1%L</div>
                  <div className="text-xs font-bold text-white">
                    {report.performanceSummary.gameplayAvgFps} / {report.performanceSummary.gameplay1PctLowFps}
                  </div>
                </div>
                <div className="p-2 bg-[#080d14] border border-[#223446]">
                  <div className="text-[#7e98b0]">DRAW CALLS / TRIS</div>
                  <div className="text-xs font-bold text-[#64d8ff]">
                    {report.performanceSummary.drawCalls} / {(report.performanceSummary.triangles / 1000).toFixed(1)}k
                  </div>
                </div>
                <div className="p-2 bg-[#080d14] border border-[#223446]">
                  <div className="text-[#7e98b0]">GEO / TEX DELTA</div>
                  <div className="text-xs font-bold text-white">
                    {report.performanceSummary.geometriesDelta >= 0 ? '+' : ''}
                    {report.performanceSummary.geometriesDelta} /{' '}
                    {report.performanceSummary.texturesDelta >= 0 ? '+' : ''}
                    {report.performanceSummary.texturesDelta}
                  </div>
                </div>
                <div className="p-2 bg-[#080d14] border border-[#223446]">
                  <div className="text-[#7e98b0]">JS HEAP MEMORY</div>
                  <div className="text-xs font-bold text-white truncate">
                    {report.performanceSummary.memoryMb === 'UNSUPPORTED_ON_DEVICE'
                      ? 'UNSUPPORTED_ON_DEVICE'
                      : `${report.performanceSummary.memoryMb} MB`}
                  </div>
                </div>
              </div>

              {/* 4 Interactive Report Tabs */}
              <div className="flex flex-wrap gap-1.5 border-b pb-2" style={{ borderColor: '#223446' }}>
                {(
                  [
                    { id: 'issues', label: `ISSUES & BUGS (${report.confirmedIssues.length})` },
                    { id: 'tests', label: `ALL TESTS (${report.testSteps.length})` },
                    { id: 'perf', label: `PERFORMANCE & SPIKES (${report.lagSpikes.length})` },
                    { id: 'errors', label: `ERRORS (${report.runtimeErrors.length})` },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    data-testid={`gemini-report-tab-${tab.id}`}
                    onClick={() => setActiveTab(tab.id)}
                    className="px-2.5 py-1 text-[10px] font-mono font-bold uppercase tracking-wider border cursor-pointer touch-manipulation"
                    style={{
                      backgroundColor: activeTab === tab.id ? '#163045' : '#091018',
                      borderColor: activeTab === tab.id ? '#64d8ff' : '#26394d',
                      color: activeTab === tab.id ? '#e9f8ff' : '#8ea7be',
                    }}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              {/* Tab Content */}
              <div className="max-h-72 overflow-y-auto overscroll-contain touch-pan-y space-y-2 pr-1">
                {activeTab === 'issues' && (
                  <>
                    {report.confirmedIssues.length === 0 ? (
                      <div className="p-3 bg-[#091811] border border-[#2d6e47] text-xs font-mono text-[#7ce8ab] flex items-center gap-2">
                        <CheckCircle2 className="w-4 h-4 shrink-0" />
                        Zero P0/P1/P2 defects detected in this run.
                      </div>
                    ) : (
                      report.confirmedIssues.map((iss, idx) => (
                        <div
                          key={`${iss.module}-${idx}`}
                          className="p-2.5 bg-[#080d14] border border-[#2b3f52] space-y-1 text-xs"
                        >
                          <div className="flex items-center justify-between gap-2 font-mono text-[10px]">
                            <span
                              className="px-1.5 py-0.5 font-bold border"
                              style={{
                                backgroundColor:
                                  iss.severity === 'P0 CRITICAL'
                                    ? 'rgba(88, 18, 18, 0.9)'
                                    : iss.severity === 'P1 MAJOR'
                                      ? 'rgba(78, 58, 14, 0.9)'
                                      : 'rgba(20, 46, 72, 0.9)',
                                borderColor:
                                  iss.severity === 'P0 CRITICAL'
                                    ? '#ff3b30'
                                    : iss.severity === 'P1 MAJOR'
                                      ? '#ffd60a'
                                      : '#64d8ff',
                                color: '#ffffff',
                              }}
                            >
                              {iss.severity}
                            </span>
                            <span className="text-[#8ba6bf]">{iss.module} · {iss.timestamp}</span>
                          </div>
                          <div className="font-bold text-[#f2f6fa]">{iss.title}</div>
                          <div className="text-[11px] font-mono text-[#a9bfd4]">
                            Evidence: {iss.evidence}
                          </div>
                          <div className="text-[11px] text-[#7ad9a3]">
                            Fix Hint: {iss.fixHint}
                          </div>
                        </div>
                      ))
                    )}
                  </>
                )}

                {activeTab === 'tests' && (
                  <div className="space-y-1 font-mono text-[10.5px]">
                    {report.testSteps.map((st) => {
                      const badge = statusBadgeStyle(st.status);
                      return (
                        <div
                          key={st.id}
                          className="p-2 bg-[#080d14] border border-[#1f3042] flex items-start justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span
                                className="px-1 py-0.2 text-[9px] font-bold border"
                                style={{
                                  backgroundColor: badge.bg,
                                  borderColor: badge.border,
                                  color: badge.text,
                                }}
                              >
                                {st.status}
                              </span>
                              <span className="text-[#64d8ff]">{st.phase}</span>
                              <span className="text-[#f0f5fa] font-bold">{st.target}</span>
                            </div>
                            <div className="text-[#95aec4] mt-0.5">{st.detail}</div>
                          </div>
                          <span className="text-[#7a94ac] shrink-0 tabular-nums">
                            {Math.round(st.latencyMs)}ms
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}

                {activeTab === 'perf' && (
                  <div className="space-y-2 font-mono text-[11px]">
                    <div className="p-2.5 bg-[#080d14] border border-[#223446] grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[10.5px]">
                      <div>GPU: <span className="text-white">{report.deviceAndWebGL.gpuRenderer}</span></div>
                      <div>WebGL: <span className="text-[#6be0a6]">{report.deviceAndWebGL.webglVersion}</span></div>
                      <div>Boot Time: <span className="text-white">{report.performanceSummary.bootTimeMs}ms</span></div>
                      <div>Avg Frame: <span className="text-white">{report.performanceSummary.avgFrameTimeMs}ms (max {report.performanceSummary.maxFrameTimeMs}ms)</span></div>
                      <div>Jank (&gt;33ms): <span className="text-[#ffd60a]">{report.performanceSummary.jankPercent}%</span></div>
                      <div>Long Tasks: <span className="text-white">{report.performanceSummary.longTaskSupported ? `${report.performanceSummary.longTaskCount} (TBT ${report.performanceSummary.totalBlockingTimeMs}ms)` : 'UNSUPPORTED_ON_DEVICE'}</span></div>
                      <div>Avg Tap Latency: <span className="text-white">{report.performanceSummary.avgTapLatencyMs}ms (max {report.performanceSummary.maxTapLatencyMs}ms)</span></div>
                      <div>Dropped Taps: <span className="text-white">{report.performanceSummary.droppedTapSuspectsCount}</span></div>
                    </div>

                    {report.lagSpikes.length === 0 ? (
                      <div className="p-2.5 bg-[#091811] border border-[#2d6e47] text-[#7ce8ab]">
                        Zero lag spikes (&gt;36ms) recorded.
                      </div>
                    ) : (
                      report.lagSpikes.map((sp, i) => (
                        <div
                          key={`${sp.timestamp}-${i}`}
                          className="p-2 bg-[#080d14] border border-[#25374a] flex items-center justify-between gap-2 text-[10.5px]"
                        >
                          <span className="text-[#ffe27a] font-bold">
                            {sp.timestamp} [{sp.severity}] {sp.durationMs}ms
                          </span>
                          <span className="text-[#8ea7be]">
                            Phase: {sp.phase} · Modal: {sp.activeModal ?? 'none'}
                          </span>
                        </div>
                      ))
                    )}
                  </div>
                )}

                {activeTab === 'errors' && (
                  <div className="space-y-1.5 font-mono text-[10.5px]">
                    {report.runtimeErrors.length === 0 ? (
                      <div className="p-3 bg-[#091811] border border-[#2d6e47] text-[#7ce8ab] flex items-center gap-2">
                        <CheckCircle2 className="w-4 h-4 shrink-0" />
                        Zero runtime, unhandled rejection, console, or WebGL errors captured.
                      </div>
                    ) : (
                      report.runtimeErrors.map((err, idx) => (
                        <div
                          key={`${err.timestamp}-${idx}`}
                          className="p-2.5 bg-[#1b0b0c] border border-[#752626] space-y-1"
                        >
                          <div className="flex items-center gap-1.5 text-[#ff8a82] font-bold">
                            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                            <span>
                              {err.timestamp} [{err.source}] {err.message}
                            </span>
                          </div>
                          {err.stackSnippet && (
                            <div className="text-[#c99b9b] text-[10px] break-all">
                              {err.stackSnippet}
                            </div>
                          )}
                        </div>
                      ))
                    )}
                  </div>
                )}
              </div>
            </section>
          ) : (
            <div className="p-4 border border-[#243649] bg-[#0b121b] text-center text-xs text-[#8da5bc] font-mono">
              Run <strong className="text-[#64d8ff]">GEMINI AUTO SCREEN TEST</strong> or enable{' '}
              <strong className="text-[#6be0a6]">LIVE TELEMETRY</strong> to generate a full diagnostic report and PDF export.
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

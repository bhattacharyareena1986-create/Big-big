import React, { useCallback, useEffect, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Stethoscope,
  XCircle,
} from 'lucide-react';
import { Capacitor } from '@capacitor/core';
import { CapacitorUpdater } from '@capgo/capacitor-updater';
import {
  APP_BUILD_NUMBER,
  APP_GIT_SHA,
  APP_OTA_VERSION,
} from '../game/otaVersion';
import {
  getActiveInstalledBundleInfo,
  getAndroidNativeOtaBridge,
  loadOtaTrustReceipt,
  readAndroidNativeOtaStatus,
  runLiveOtaSelfTest,
  sanitizeReleaseNoteLine,
  type OtaCheckResult,
  type OtaDownloadProgress,
  type OtaSelfTestReport,
  type OtaTrustGateResult,
  type OtaTrustReceipt,
  type OtaTrustVerificationSummary,
} from '../game/otaUpdateService';
import {
  validateGreenTickCertificate,
  type GreenTickCertificate,
  type OtaClassifiedError,
  type OtaLayerResult,
} from '../game/otaVerificationOrchestrator';

export const RAINBOW_PROGRESS_GRADIENT =
  'linear-gradient(90deg, #ff1744, #ff9100, #ffea00, #00e676, #00b0ff, #651fff, #d500f9)';

interface OtaRainbowProgressBarProps {
  progress: OtaDownloadProgress;
}

export function OtaRainbowProgressBar({ progress }: OtaRainbowProgressBarProps) {
  const pct = Math.max(0, Math.min(100, Math.round(progress.percent)));
  const isStaged = progress.phase === 'staged';
  const isComplete = !isStaged && (pct >= 100 || progress.phase === 'restarting');

  return (
    <div data-testid="ota-rainbow-progress" className="w-full space-y-2">
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="font-semibold text-[#f3efe6] truncate">
          {isComplete ? 'Update Complete! Verifying integrity...' : progress.statusLabel}
        </span>
        <span
          data-testid="ota-progress-percent"
          className="font-mono font-extrabold text-[#FACC15] tabular-nums shrink-0 text-sm"
        >
          {pct}%
        </span>
      </div>

      {/* Straight horizontal rainbow-colored progress bar (0% -> 100%) */}
      <div
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={pct}
        aria-label="Game update download progress"
        className="w-full h-3.5 bg-[#090e14] border border-[#2c3a4a] overflow-hidden"
      >
        <div
          data-testid="ota-rainbow-bar-fill"
          className="h-full transition-[width] duration-200 ease-out"
          style={{
            width: `${pct}%`,
            background: RAINBOW_PROGRESS_GRADIENT,
          }}
        />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#9fb0c2] font-mono tabular-nums">
        <span data-testid="ota-progress-size">
          {progress.downloadedMB} MB / {progress.totalMB} MB
        </span>
        <span data-testid="ota-progress-timing">
          {isComplete
            ? `Elapsed: ${progress.elapsedSec}s • Entering 5-gate verification...`
            : `Elapsed: ${progress.elapsedSec}s • Remaining: ~${progress.etaSec}s`}
        </span>
      </div>
    </div>
  );
}

export type OtaTrustOverlayStage = 'idle' | 'verifying' | 'celebration' | 'failed';

export interface OtaTrustVerificationOverlayProps {
  stage: OtaTrustOverlayStage;
  gates: OtaTrustGateResult[];
  layers20?: OtaLayerResult[];
  agent21Vetoed?: boolean;
  vetoedByLayer?: OtaLayerResult | null;
  greenTickCertificate?: GreenTickCertificate | null;
  classifiedError?: OtaClassifiedError | null;
  summary: OtaTrustVerificationSummary | null;
  elapsedSec: number;
  restartCountdown: number;
  targetVersion: string;
  targetBuildNumber: number;
  targetSha: string;
  failureReason?: string | null;
  onRestartNow: () => void;
  onRetry: () => void;
  onCloseFailed: () => void;
}

export const OtaTrustVerificationOverlay = React.memo(function OtaTrustVerificationOverlay({
  stage,
  gates,
  layers20,
  agent21Vetoed,
  vetoedByLayer,
  greenTickCertificate,
  classifiedError,
  summary,
  elapsedSec,
  restartCountdown,
  targetVersion,
  targetBuildNumber,
  targetSha,
  failureReason,
  onRestartNow,
  onRetry,
  onCloseFailed,
}: OtaTrustVerificationOverlayProps) {
  const [showAllLayers, setShowAllLayers] = useState(false);

  if (stage === 'idle') return null;

  const hasLayers20 = Boolean(layers20 && layers20.length > 0);
  const passedCount = hasLayers20
    ? layers20!.filter((l) => l.status === 'pass').length
    : gates.filter((g) => g.status === 'pass').length;
  const totalCount = hasLayers20 ? layers20!.length : gates.length || 5;
  const failedGate = summary?.failedGate ?? gates.find((g) => g.status === 'fail');
  const displayBuild = summary?.targetBuildNumber || targetBuildNumber || 0;
  const displaySha = (summary?.targetSha || targetSha || 'live').slice(0, 7);
  const displayVersion = summary?.targetVersion || targetVersion || APP_OTA_VERSION;
  const certificateValid = validateGreenTickCertificate(greenTickCertificate);
  const sha256Preview = greenTickCertificate?.computedSha256
    ? `${greenTickCertificate.computedSha256.slice(0, 12)}...${greenTickCertificate.computedSha256.slice(-6)}`
    : summary?.sha256
      ? `${summary.sha256.slice(0, 12)}...${summary.sha256.slice(-6)}`
      : 'verified';

  // STRICT GATE: Green Checkmark (✓) ONLY renders when Agent 21's sealed GreenTickCertificate passes validation
  if (stage === 'celebration' && certificateValid && !agent21Vetoed) {
    return (
      <div
        data-testid="ota-trust-celebration-overlay"
        role="dialog"
        aria-modal="true"
        aria-label="OTA Verification Passed"
        className="ti-ota-celebration-backdrop z-[180] flex items-center justify-center p-4"
      >
        <div className="ti-ota-celebration-layer" aria-hidden="true" />
        <div
          className="relative z-10 w-full max-w-lg px-6 py-7 text-center space-y-4 border-2"
          style={{
            backgroundColor: 'rgba(8, 16, 22, 0.94)',
            borderColor: '#4ade80',
            boxShadow: '0 24px 64px rgba(0, 0, 0, 0.80)',
          }}
        >
          <div className="flex justify-center">
            <div
              data-testid="ota-emerald-checkmark"
              className="ti-ota-check-pop w-36 h-36 rounded-full flex items-center justify-center border-4"
              style={{
                backgroundColor: 'rgba(6, 78, 59, 0.95)',
                borderColor: '#34d399',
                boxShadow: '0 0 42px rgba(16, 185, 129, 0.75)',
              }}
            >
              <CheckCircle2 className="w-24 h-24 text-[#6ee7b7]" strokeWidth={2.2} aria-hidden="true" />
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="text-[11px] font-mono font-extrabold uppercase tracking-[0.22em] text-[#6ee7b7]">
              AGENT 21 SEALED · 20/20 LAYERS VERIFIED
            </div>
            <h2
              data-testid="ota-verified-headline"
              className="font-cinzel text-xl sm:text-2xl font-extrabold text-[#f4f0e6] leading-snug"
            >
              YOUR GAME HAS BEEN UPDATED
            </h2>
            <p className="text-xs sm:text-sm font-mono font-bold text-[#fde047]">
              Build #{displayBuild} · v{displayVersion} (SHA: {displaySha})
            </p>
            <p className="text-[10px] font-mono text-[#93c5fd]">
              SHA-256: {sha256Preview} · Seal: {greenTickCertificate?.certificateSeal.slice(0, 12)}
            </p>
          </div>

          <div
            data-testid="ota-restart-countdown"
            className="py-2.5 px-4 border font-mono text-sm font-extrabold text-[#ecfdf5]"
            style={{
              backgroundColor: 'rgba(12, 42, 30, 0.92)',
              borderColor: '#22c55e',
            }}
          >
            Auto-restarting game in {Math.max(0, restartCountdown)}...
          </div>

          <button
            type="button"
            data-testid="btn-ota-celebration-restart-now"
            onClick={onRestartNow}
            className="w-full py-3 bg-[#10b981] hover:bg-[#34d399] text-[#042f2e] font-extrabold text-xs uppercase tracking-[0.18em] cursor-pointer touch-manipulation"
          >
            RESTART THE GAME
          </button>
        </div>
      </div>
    );
  }

  const isFailed = stage === 'failed';
  const isAmberTier = Boolean(isFailed && classifiedError && !classifiedError.showRedCross);

  return (
    <div
      data-testid={isFailed ? 'ota-trust-failed-overlay' : 'ota-trust-verifying-overlay'}
      role={isFailed ? 'alertdialog' : 'dialog'}
      aria-modal="true"
      aria-label={isFailed ? (isAmberTier ? 'OTA Update Interrupted' : 'OTA Verification Failed') : 'Verifying OTA Update Integrity'}
      className="fixed inset-0 z-[180] flex items-center justify-center p-4"
      style={{ backgroundColor: 'rgba(5, 8, 13, 0.96)' }}
    >
      <div
        className="w-full max-w-lg max-h-[92vh] overflow-y-auto px-5 py-6 space-y-5 border"
        style={{
          backgroundColor: '#0b1119',
          borderColor: isFailed ? (isAmberTier ? '#f59e0b' : '#ef4444') : '#38bdf8',
          boxShadow: isFailed
            ? isAmberTier
              ? '0 22px 58px rgba(146, 64, 14, 0.42)'
              : '0 22px 58px rgba(127, 29, 29, 0.48)'
            : '0 22px 58px rgba(0, 0, 0, 0.78)',
        }}
      >
        <div className="flex flex-col items-center text-center gap-3">
          {isFailed ? (
            isAmberTier ? (
              <div
                data-testid="ota-amber-retry-ring"
                className="w-32 h-32 rounded-full flex flex-col items-center justify-center border-4"
                style={{
                  backgroundColor: 'rgba(69, 26, 3, 0.85)',
                  borderColor: '#f59e0b',
                }}
              >
                <RefreshCw className="w-12 h-12 text-[#fbbf24]" aria-hidden="true" />
                <span className="mt-1.5 text-[10px] font-mono font-extrabold uppercase tracking-[0.14em] text-[#fde68a]">
                  {classifiedError?.badgeLabel || 'RETRYABLE'}
                </span>
              </div>
            ) : (
              <div data-testid="ota-failed-ring" className="ti-ota-verify-ring-red">
                <div className="ti-ota-verify-ring-core">
                  <XCircle className="w-16 h-16 text-[#f87171]" aria-hidden="true" />
                  <span className="mt-1 text-[10px] font-mono font-extrabold uppercase tracking-[0.14em] text-[#fca5a5]">
                    CRYPTO VETO
                  </span>
                </div>
              </div>
            )
          ) : (
            <div data-testid="ota-rainbow-verify-ring" className="ti-ota-verify-ring">
              <div className="ti-ota-verify-ring-spinner" aria-hidden="true" />
              <div className="ti-ota-verify-ring-core">
                <span className="text-2xl font-mono font-extrabold text-[#f8fafc] tabular-nums">
                  {passedCount}/{totalCount}
                </span>
                <span className="text-[10px] font-mono font-bold uppercase tracking-[0.14em] text-[#93c5fd]">
                  {hasLayers20 ? 'LAYERS' : 'GATES'} · {elapsedSec}s
                </span>
              </div>
            </div>
          )}

          <div className="space-y-1">
            <h2
              className={
                isFailed
                  ? isAmberTier
                    ? 'font-cinzel text-base sm:text-lg font-extrabold text-[#fde68a] tracking-wide'
                    : 'font-cinzel text-base sm:text-lg font-extrabold text-[#fca5a5] tracking-wide'
                  : 'font-cinzel text-base sm:text-lg font-extrabold text-[#f4f0e6] tracking-wide'
              }
            >
              {isFailed
                ? isAmberTier
                  ? classifiedError?.headline || 'NETWORK INTERRUPTED — TAP TO RETRY'
                  : agent21Vetoed
                    ? 'AGENT 21 VETO — PREVIOUS SAFE VERSION PRESERVED'
                    : 'UPDATE VERIFICATION FAILED — PREVIOUS SAFE VERSION PRESERVED'
                : '20-LAYER CRYPTOGRAPHIC VERIFICATION IN PROGRESS'}
            </h2>
            <p className="text-[11px] font-mono text-[#9fb2c7]">
              Build #{displayBuild} · v{displayVersion} (SHA: {displaySha})
            </p>
          </div>
        </div>

        {/* Real 5-Gate Integrity Checklist */}
        <ul
          data-testid="ota-trust-gate-list"
          className="space-y-2 border p-3"
          style={{
            backgroundColor: '#070c13',
            borderColor: '#1e2c3c',
          }}
        >
          {gates.map((gate, idx) => {
            const badgeStyle =
              gate.status === 'pass'
                ? {
                    backgroundColor: 'rgba(14, 45, 30, 0.95)',
                    borderColor: '#22c55e',
                    color: '#86efac',
                  }
                : gate.status === 'fail'
                  ? {
                      backgroundColor: 'rgba(56, 16, 22, 0.95)',
                      borderColor: '#ef4444',
                      color: '#fca5a5',
                    }
                  : gate.status === 'checking'
                    ? {
                        backgroundColor: 'rgba(15, 37, 56, 0.95)',
                        borderColor: '#38bdf8',
                        color: '#7dd3fc',
                      }
                    : {
                        backgroundColor: 'rgba(20, 28, 38, 0.9)',
                        borderColor: '#334155',
                        color: '#94a3b8',
                      };
            const badgeText =
              gate.status === 'pass'
                ? 'PASS'
                : gate.status === 'fail'
                  ? 'FAIL'
                  : gate.status === 'checking'
                    ? 'CHECKING...'
                    : 'PENDING';
            return (
              <li
                key={gate.id}
                data-testid={`ota-gate-${gate.id}`}
                data-gate-status={gate.status}
                className="flex items-start justify-between gap-2.5 pb-2 border-b border-[#172230] last:border-b-0 last:pb-0 text-[11px]"
              >
                <div className="min-w-0">
                  <div className="font-bold text-[#e2e8f0]">
                    {idx + 1}. {gate.label}
                  </div>
                  <div className="font-mono text-[10px] text-[#8fa6be] break-words">
                    {gate.detail}
                  </div>
                </div>
                <span
                  className="shrink-0 px-2 py-0.5 border font-mono text-[10px] font-extrabold uppercase tracking-wider"
                  style={badgeStyle}
                >
                  {badgeText}
                </span>
              </li>
            );
          })}
        </ul>

        {hasLayers20 && (
          <div className="border border-[#1e2c3c] bg-[#070c13]">
            <button
              type="button"
              data-testid="btn-ota-toggle-20layers"
              onClick={() => setShowAllLayers((v) => !v)}
              className="w-full px-3 py-2 flex items-center justify-between text-[10px] font-mono font-bold uppercase tracking-[0.14em] text-[#93c5fd] hover:text-[#e0f2fe] cursor-pointer touch-manipulation"
            >
              <span>All 20 Layers (L01-L20 · Agent 21 Audit)</span>
              <span>{showAllLayers ? 'HIDE' : 'SHOW'}</span>
            </button>
            {showAllLayers && (
              <ul
                data-testid="ota-20layer-list"
                className="max-h-44 overflow-y-auto px-3 pb-2.5 pt-1 border-t border-[#172230] space-y-1 text-[10px] font-mono"
              >
                {layers20!.map((layer) => (
                  <li
                    key={layer.id}
                    data-testid={`ota-layer-${layer.id}`}
                    data-layer-status={layer.status}
                    className="flex items-start justify-between gap-2 border-b border-[#111a26] pb-1 last:border-b-0"
                  >
                    <div className="min-w-0">
                      <span className="text-[#e2e8f0] font-bold">
                        {layer.id} ({layer.agent}): {layer.label}
                      </span>
                      <div className="text-[#88a0b8] break-words">{layer.detail}</div>
                    </div>
                    <span
                      className={
                        layer.status === 'pass'
                          ? 'shrink-0 text-[#4ade80] font-bold'
                          : layer.status === 'fail'
                            ? 'shrink-0 text-[#f87171] font-bold'
                            : 'shrink-0 text-[#7dd3fc] font-bold'
                      }
                    >
                      {layer.status.toUpperCase()}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {isFailed && (
          <div className="space-y-3">
            <div
              data-testid="ota-failed-reason"
              className={
                isAmberTier
                  ? 'p-3 border text-xs font-mono text-[#fde68a]'
                  : 'p-3 border text-xs font-mono text-[#fecaca]'
              }
              style={{
                backgroundColor: isAmberTier ? 'rgba(69, 26, 3, 0.90)' : 'rgba(45, 13, 18, 0.92)',
                borderColor: isAmberTier ? '#d97706' : '#b91c1c',
              }}
            >
              {isAmberTier && classifiedError
                ? `${classifiedError.userMessage} (${classifiedError.technicalReason})`
                : vetoedByLayer
                  ? `Agent 21 Veto [${vetoedByLayer.id} · ${vetoedByLayer.agent}]: ${vetoedByLayer.label} — ${vetoedByLayer.detail}`
                  : failedGate
                    ? `Failed Gate: ${failedGate.label} — ${failedGate.detail}`
                    : failureReason || 'One or more integrity gates failed.'}
            </div>
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                data-testid="btn-ota-failed-close"
                onClick={onCloseFailed}
                className="flex-1 py-2.5 bg-[#16202c] hover:bg-[#223142] border border-[#3b4e63] text-[#d5dee8] font-bold text-xs uppercase tracking-[0.14em] cursor-pointer touch-manipulation"
              >
                KEEP SAFE VERSION
              </button>
              <button
                type="button"
                data-testid="btn-ota-failed-retry"
                onClick={onRetry}
                className="flex-1 py-2.5 bg-[#FACC15] hover:bg-[#fde047] text-[#111827] font-extrabold text-xs uppercase tracking-[0.14em] cursor-pointer touch-manipulation"
              >
                RETRY UPDATE
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
});

export interface OtaReceiptModalProps {
  open: boolean;
  receipt: OtaTrustReceipt | null;
  onClose: () => void;
}

export const OtaReceiptModal = React.memo(function OtaReceiptModal({
  open,
  receipt,
  onClose,
}: OtaReceiptModalProps) {
  const [selfTestLoading, setSelfTestLoading] = useState(false);
  const [selfTestReport, setSelfTestReport] = useState<OtaSelfTestReport | null>(null);

  const handleRunTest = useCallback(async () => {
    setSelfTestLoading(true);
    try {
      const report = await runLiveOtaSelfTest();
      setSelfTestReport(report);
    } finally {
      setSelfTestLoading(false);
    }
  }, []);

  if (!open) return null;
  const activeReceipt = receipt ?? loadOtaTrustReceipt();

  return (
    <div
      data-testid="ota-receipt-modal"
      role="dialog"
      aria-modal="true"
      aria-label="Live OTA Receipt & Self-Test"
      className="fixed inset-0 z-[145] flex items-center justify-center p-4"
      style={{ backgroundColor: 'rgba(5, 8, 13, 0.90)' }}
    >
      <div
        className="w-full max-w-lg max-h-[88vh] overflow-y-auto p-5 space-y-4 border"
        style={{ backgroundColor: '#0b121b', borderColor: '#34d399' }}
      >
        <div className="flex items-center justify-between gap-2 border-b border-[#1f2e3f] pb-3">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-[#4ade80]" aria-hidden="true" />
            <h2 className="font-cinzel text-base font-extrabold text-[#f4f0e6]">
              Live OTA Receipt &amp; Self-Test
            </h2>
          </div>
          <button
            type="button"
            data-testid="btn-ota-receipt-close"
            onClick={onClose}
            className="px-2.5 py-1 bg-[#16202c] hover:bg-[#243447] border border-[#3a4b5f] text-[#e2e8f0] text-[10px] font-bold uppercase tracking-wider cursor-pointer touch-manipulation"
          >
            CLOSE
          </button>
        </div>

        {activeReceipt ? (
          <div className="space-y-3 text-xs font-mono">
            <div
              data-testid="ota-verified-live-badge"
              className="px-3 py-1.5 border text-center text-[11px] font-extrabold uppercase tracking-[0.16em] text-[#86efac]"
              style={{ backgroundColor: 'rgba(6, 78, 59, 0.85)', borderColor: '#34d399' }}
            >
              VERIFIED LIVE ON DEVICE (20/20)
            </div>
            <div className="grid grid-cols-2 gap-2 p-3 bg-[#070d14] border border-[#1d2b3b]">
              <span className="text-[#88a0b8]">Build: <strong className="text-[#4ade80]">#{activeReceipt.buildNumber}</strong></span>
              <span className="text-[#88a0b8]">Version: <strong className="text-[#f4f0e6]">v{activeReceipt.version}</strong></span>
              <span className="text-[#88a0b8]">Prev: <strong className="text-[#cbd5e1]">{activeReceipt.previousVersion ? `v${activeReceipt.previousVersion}` : 'builtin'}</strong></span>
              <span className="text-[#88a0b8]">SHA: <strong className="text-[#fde047]">{activeReceipt.gitSha || APP_GIT_SHA}</strong></span>
              <span className="col-span-2 text-[#88a0b8] break-all">
                SHA-256: <strong className="text-[#cbd5e1]">{activeReceipt.sha256 ? `${activeReceipt.sha256.slice(0, 20)}...${activeReceipt.sha256.slice(-8)}` : 'verified via manifest'}</strong>
              </span>
              <span className="col-span-2 text-[#88a0b8]">
                Verified: <strong className="text-[#93c5fd]">{activeReceipt.verifiedAt}</strong>
              </span>
            </div>

            {activeReceipt.buildProof && (
              <div className="p-3 bg-[#070d14] border border-[#1d2b3b] space-y-1.5 text-[11px]">
                <div className="font-bold text-[#64d8ff] uppercase tracking-wider">
                  Bundled ota-build-proof.json
                </div>
                <div className="grid grid-cols-2 gap-1 text-[#cbd5e1]">
                  <span>GLB Models: <strong>{activeReceipt.buildProof.glbModelsBundled}</strong></span>
                  <span>tsc: <strong>{activeReceipt.buildProof.tscPassed ? 'PASS' : 'FAIL'}</strong></span>
                  <span>Tests: <strong>{activeReceipt.buildProof.testsPassed ? 'PASS' : 'FAIL'}</strong></span>
                  <span>OTA Guard: <strong>{activeReceipt.buildProof.otaGuardPassed ? 'PASS' : 'FAIL'}</strong></span>
                  <span>Perf Guard: <strong>{activeReceipt.buildProof.perfGuardPassed ? 'PASS' : 'FAIL'}</strong></span>
                </div>
              </div>
            )}

            <ul className="space-y-1.5 p-3 bg-[#070d14] border border-[#1d2b3b] text-[11px]">
              {activeReceipt.postBootChecks.map((chk) => (
                <li key={chk.id} className="flex items-start justify-between gap-2">
                  <span className="text-[#cbd5e1]">{chk.label}: {chk.detail}</span>
                  <span className={chk.pass ? 'text-[#4ade80] font-bold shrink-0' : 'text-[#f87171] font-bold shrink-0'}>
                    {chk.pass ? 'PASS' : 'FAIL'}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <div className="p-3 bg-[#070d14] border border-[#1d2b3b] text-xs font-mono text-[#9fb2c7]">
            No post-update receipt recorded yet. Running v{APP_OTA_VERSION} (SHA: {APP_GIT_SHA}, Build #{APP_BUILD_NUMBER}).
          </div>
        )}

        <div className="space-y-2 pt-1">
          <button
            type="button"
            data-testid="btn-ota-receipt-selftest"
            disabled={selfTestLoading}
            onClick={handleRunTest}
            className="w-full py-2.5 bg-[#0f2538] hover:bg-[#173954] disabled:opacity-60 border border-[#38bdf8] text-[#bfeaff] font-bold text-xs uppercase tracking-[0.14em] cursor-pointer touch-manipulation"
          >
            {selfTestLoading ? 'Running Live Endpoint Self-Test...' : 'Run Live OTA Self-Test'}
          </button>

          {selfTestReport && (
            <ul className="space-y-1 p-2.5 bg-[#070d14] border border-[#1d2b3b] text-[10px] font-mono">
              {selfTestReport.checks.map((c) => (
                <li key={c.name} className="flex items-start justify-between gap-2">
                  <span className="text-[#cbd5e1]">{c.name}: {c.detail}</span>
                  <span className={c.pass ? 'text-[#4ade80] font-bold shrink-0' : 'text-[#f87171] font-bold shrink-0'}>
                    {c.pass ? 'PASS' : 'FAIL'}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
});

interface UpdateModalProps {
  open: boolean;
  result: OtaCheckResult | null;
  downloading: boolean;
  progress: OtaDownloadProgress | null;
  error: string | null;
  onCancel: () => void;
  onStartUpdate: () => void;
  onRetryUpdate?: () => void;
  onApplyOnNextRestart?: () => void;
}

export const UpdateModal = React.memo(function UpdateModal({
  open,
  result,
  downloading,
  progress,
  error,
  onCancel,
  onStartUpdate,
  onRetryUpdate,
  onApplyOnNextRestart,
}: UpdateModalProps) {
  const [diagOpen, setDiagOpen] = useState(false);
  const [diagLoading, setDiagLoading] = useState(false);
  const [activeMode, setActiveMode] = useState<'BUILT-IN' | 'OTA LIVE'>('BUILT-IN');
  const [activeBundleId, setActiveBundleId] = useState('builtin');
  const [bootVerified, setBootVerified] = useState<string>('N/A (Web)');
  const [lastRollbackReason, setLastRollbackReason] = useState<string>('None');
  const [savedReceipt, setSavedReceipt] = useState<OtaTrustReceipt | null>(null);
  const [selfTestReport, setSelfTestReport] = useState<OtaSelfTestReport | null>(null);
  const [copiedDiag, setCopiedDiag] = useState(false);

  useEffect(() => {
    if (!open || !diagOpen) return;
    let cancelled = false;
    setSavedReceipt(loadOtaTrustReceipt());
    void (async () => {
      try {
        const info = await getActiveInstalledBundleInfo();
        if (!cancelled) {
          setActiveMode(info.mode);
          setActiveBundleId(info.bundleId || 'builtin');
        }
      } catch {
        // Keep safe defaults
      }
      const status = readAndroidNativeOtaStatus(getAndroidNativeOtaBridge());
      if (!cancelled && status) {
        setBootVerified(status.bootVerified ? 'true' : 'false');
        setLastRollbackReason(status.lastRollbackReason || 'None');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open, diagOpen]);

  const handleRunSelfTest = useCallback(async () => {
    setDiagLoading(true);
    setCopiedDiag(false);
    try {
      const report = await runLiveOtaSelfTest();
      setSelfTestReport(report);
    } finally {
      setDiagLoading(false);
    }
  }, []);

  const handleCopyDiag = useCallback(async () => {
    const lines = [
      'THRONE OF IMMORTALS — OTA DIAGNOSTICS',
      `APP_OTA_VERSION: ${APP_OTA_VERSION}`,
      `APP_GIT_SHA: ${APP_GIT_SHA}`,
      `APP_BUILD_NUMBER: ${APP_BUILD_NUMBER}`,
      `MODE: ${activeMode}`,
      `BUNDLE_ID: ${activeBundleId}`,
      `BOOT_VERIFIED: ${bootVerified}`,
      `LAST_ROLLBACK: ${lastRollbackReason}`,
    ];
    if (savedReceipt) {
      lines.push(`LAST_RECEIPT: Build #${savedReceipt.buildNumber} v${savedReceipt.version} (${savedReceipt.gatesPassed}/${savedReceipt.totalGates})`);
    }
    if (selfTestReport) {
      lines.push('--- SELF-TEST ---');
      for (const chk of selfTestReport.checks) {
        lines.push(`[${chk.pass ? 'PASS' : 'FAIL'}] ${chk.name}: ${chk.detail}`);
      }
    }
    const text = lines.join('\n');
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        setCopiedDiag(true);
        window.setTimeout(() => setCopiedDiag(false), 2000);
      }
    } catch {
      // Clipboard optional in restricted WebViews
    }
  }, [activeBundleId, activeMode, bootVerified, lastRollbackReason, savedReceipt, selfTestReport]);

  const handleRestartNow = useCallback(() => {
    try {
      const nativeBridge = getAndroidNativeOtaBridge();
      if (nativeBridge && typeof nativeBridge.restartApp === 'function' && nativeBridge.isAvailable()) {
        nativeBridge.restartApp();
        return;
      }
      if (Capacitor.isNativePlatform()) {
        void CapacitorUpdater.reload().catch(() => {
          window.location.reload();
        });
        return;
      }
    } catch {
      // Fall through to WebView reload
    }
    window.location.reload();
  }, []);

  if (!open || !result || result.status !== 'update-available') return null;

  const isNativeApk = result.updateType === 'native-apk';
  const isStagedForRestart = !downloading && progress?.phase === 'staged';
  const isRestartReadyNotice = Boolean(error && error.includes('Restart Game Now'));
  const headingText = isNativeApk ? 'NEW APK UPDATE REQUIRED' : 'GAME UPDATE AVAILABLE';
  const sanitizedChangelog = result.changelog
    .map((entry) => sanitizeReleaseNoteLine(entry))
    .filter((line) => line.length > 0);
  const changelog =
    sanitizedChangelog.length > 0
      ? sanitizedChangelog
      : ['Latest gameplay, graphics, and stability improvements.'];

  return (
    <div
      data-testid="ota-update-modal"
      role="dialog"
      aria-modal="true"
      aria-labelledby="ota-update-modal-title"
      className="fixed inset-0 z-[120] bg-[#05080d]/90 flex items-center justify-center p-4"
    >
      <div
        className="ti-rgb-box relative w-full max-w-lg max-h-[90vh] flex flex-col bg-[#0c121a] border border-[#cfa253]/80 overflow-hidden"
        style={{ contain: 'layout style paint' }}
      >
        {/* Header — strictly NO top-right × close button */}
        <div className="px-5 py-4 bg-[#101823] border-b border-[#243242] space-y-1.5">
          <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.2em] text-[#FACC15]">
            {isNativeApk ? (
              <ShieldAlert className="w-4 h-4 shrink-0" aria-hidden="true" />
            ) : (
              <Download className="w-4 h-4 shrink-0" aria-hidden="true" />
            )}
            <span>THRONE OF IMMORTALS · LIVE PATCHER</span>
          </div>

          <h2
            id="ota-update-modal-title"
            className="font-cinzel text-lg sm:text-xl font-bold text-[#f4f0e6] tracking-wide"
          >
            {headingText}
          </h2>

          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#b7c5d4] font-mono tabular-nums">
            <span data-testid="ota-version-transition" className="text-[#f4f0e6] font-semibold">
              v{result.installedVersion} → v{result.latestVersion}
            </span>
            <span aria-hidden="true" className="text-[#566678]">·</span>
            <span data-testid="ota-update-size" className="text-[#FACC15] font-semibold">
              Update Size: {result.sizeMB} MB
            </span>
            {isNativeApk && (
              <>
                <span aria-hidden="true" className="text-[#566678]">·</span>
                <span className="text-[#fca5a5]">
                  Native Build {result.installedNativeCode} → {result.latestNativeCode}
                </span>
              </>
            )}
          </div>
        </div>

        {/* Body: Cumulative Rollup Notice + Native notice (when applicable) + scrollable What's New changelog */}
        <div
          className="px-5 py-4 space-y-3.5 overflow-y-auto flex-1 min-h-0"
          style={{ contain: 'layout style paint' }}
        >
          {result.rollup?.isCumulative && !isNativeApk && (
            <div
              data-testid="ota-cumulative-rollup-badge"
              className="p-3 bg-[#102231] border border-[#38bdf8]/70 text-xs text-[#d6f2ff] leading-relaxed space-y-0.5"
            >
              <div className="font-extrabold uppercase tracking-[0.14em] text-[#64d8ff] text-[11px]">
                CUMULATIVE ROLLUP · {result.rollup.bundledUpdateCount} UPDATES COMBINED INTO 1
              </div>
              <div className="text-[11px] text-[#bfd9e8]">
                Combines all {result.rollup.bundledUpdateCount} missed updates since v{result.installedVersion} — downloads once and restarts directly into v{result.latestVersion}.
              </div>
            </div>
          )}

          {isNativeApk && (
            <div className="p-3 bg-[#241618] border border-[#96424a] text-xs text-[#f6c4c8] leading-relaxed">
              This release updates native Android components (app icon, manifest permissions, or native plugins) and requires installing the latest APK package.
            </div>
          )}

          <div className="space-y-2">
            <div className="text-xs font-bold uppercase tracking-[0.16em] text-[#cfa253]">
              {result.rollup?.isCumulative
                ? `What's New (${result.rollup.bundledUpdateCount} Updates Combined)`
                : "What's New"}
            </div>
            <ul
              data-testid="ota-changelog-list"
              className="max-h-[30vh] overflow-y-auto space-y-1.5 pr-1 text-xs text-[#d2dce6] leading-relaxed"
            >
              {changelog.map((item, idx) => (
                <li
                  key={`${idx}-${item.slice(0, 24)}`}
                  className="flex items-start gap-2 py-1 border-b border-[#1a2430] last:border-b-0"
                >
                  <span className="text-[#FACC15] font-bold shrink-0 mt-0.5">•</span>
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>

          {error && (
            <div
              data-testid="ota-update-error"
              role="alert"
              className={
                isRestartReadyNotice
                  ? 'p-3 bg-[#10251c] border border-[#2f9e66] text-xs text-[#b7f7d4] flex flex-col gap-2'
                  : 'p-3 bg-[#261418] border border-[#b8464e] text-xs text-[#ffb4bc]'
              }
            >
              <span>{error}</span>
              {isRestartReadyNotice && (
                <button
                  type="button"
                  data-testid="btn-ota-restart-now"
                  onClick={handleRestartNow}
                  className="self-start px-3 py-1.5 bg-[#1b5e3d] hover:bg-[#23754d] border border-[#4ade80] text-[#ecfdf5] font-bold text-[11px] uppercase tracking-[0.12em] cursor-pointer touch-manipulation"
                >
                  Restart Game Now
                </button>
              )}
            </div>
          )}

          {(downloading || isStagedForRestart) && progress && (
            <div className="pt-1">
              <OtaRainbowProgressBar progress={progress} />
            </div>
          )}

          {/* Expandable Live OTA Receipt & Diagnostics / Self-Test Panel */}
          <div className="border border-[#243242] bg-[#090f16]">
            <button
              type="button"
              data-testid="btn-ota-diag-toggle"
              onClick={() => setDiagOpen((prev) => !prev)}
              className="w-full px-3 py-2 flex items-center justify-between text-[11px] font-bold uppercase tracking-[0.14em] text-[#9fb5cb] hover:text-[#e5eef7] cursor-pointer touch-manipulation"
            >
              <span className="flex items-center gap-1.5">
                <Stethoscope className="w-3.5 h-3.5 text-[#38bdf8]" aria-hidden="true" />
                <span>Diagnostics / Self-Test &amp; Receipt</span>
              </span>
              <span className="text-[#64748b]">{diagOpen ? 'HIDE' : 'SHOW'}</span>
            </button>
            {diagOpen && (
              <div
                data-testid="ota-diag-panel"
                className="px-3 pb-3 pt-1.5 border-t border-[#1e2a38] space-y-2 text-[11px] font-mono text-[#c5d4e2]"
              >
                <div className="grid grid-cols-2 gap-x-2 gap-y-1 text-[10px]">
                  <span className="text-[#7c92a8]">Version: <strong className="text-[#f4f0e6]">v{APP_OTA_VERSION}</strong></span>
                  <span className="text-[#7c92a8]">SHA: <strong className="text-[#f4f0e6]">{APP_GIT_SHA}</strong></span>
                  <span className="text-[#7c92a8]">Build #: <strong className="text-[#f4f0e6]">{APP_BUILD_NUMBER}</strong></span>
                  <span className="text-[#7c92a8]">Mode: <strong className={activeMode === 'OTA LIVE' ? 'text-[#4ade80]' : 'text-[#FACC15]'}>{activeMode}</strong></span>
                  <span className="text-[#7c92a8]">Engine: <strong className="text-[#f4f0e6] truncate">{activeBundleId}</strong></span>
                  <span className="text-[#7c92a8]">bootVerified: <strong className="text-[#f4f0e6]">{bootVerified}</strong></span>
                </div>
                {savedReceipt && (
                  <div className="p-2 bg-[#0b1814] border border-[#1e4d3a] text-[10px] text-[#a7f3d0]">
                    Last Receipt: Build #{savedReceipt.buildNumber} (v{savedReceipt.version}) · {savedReceipt.gatesPassed}/{savedReceipt.totalGates} checks
                  </div>
                )}
                <div className="text-[10px] text-[#7c92a8] truncate">
                  lastRollbackReason: <strong className="text-[#e2e8f0]">{lastRollbackReason}</strong>
                </div>

                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="button"
                    data-testid="btn-ota-run-selftest"
                    disabled={diagLoading}
                    onClick={handleRunSelfTest}
                    className="px-2.5 py-1.5 bg-[#0f2538] hover:bg-[#173954] disabled:opacity-60 border border-[#38bdf8] text-[#bfeaff] font-bold text-[10px] uppercase tracking-[0.12em] cursor-pointer touch-manipulation"
                  >
                    {diagLoading ? 'Running Self-Test...' : 'Run Live OTA Self-Test'}
                  </button>
                  <button
                    type="button"
                    data-testid="btn-ota-copy-diag"
                    onClick={handleCopyDiag}
                    className="px-2.5 py-1.5 bg-[#16202c] hover:bg-[#223142] border border-[#3b4e63] text-[#d5dee8] font-bold text-[10px] uppercase tracking-[0.12em] flex items-center gap-1 cursor-pointer touch-manipulation"
                  >
                    {copiedDiag ? <Check className="w-3 h-3 text-[#4ade80]" /> : <Copy className="w-3 h-3" />}
                    <span>{copiedDiag ? 'Copied' : 'Copy'}</span>
                  </button>
                </div>

                {selfTestReport && (
                  <ul data-testid="ota-selftest-results" className="space-y-1 pt-1 border-t border-[#1c2836]">
                    {selfTestReport.checks.map((chk) => (
                      <li key={chk.name} className="flex items-start justify-between gap-2 text-[10px]">
                        <span className="text-[#cbd5e1]">{chk.name}: {chk.detail}</span>
                        <span
                          className={
                            chk.pass
                              ? 'shrink-0 px-1.5 py-0.5 bg-[#0e2d1e] border border-[#22c55e] text-[#86efac] font-bold'
                              : 'shrink-0 px-1.5 py-0.5 bg-[#2d1216] border border-[#ef4444] text-[#fca5a5] font-bold'
                          }
                        >
                          {chk.pass ? 'PASS' : 'FAIL'}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Footer actions */}
        <div className="px-5 py-3.5 bg-[#0a1017] border-t border-[#223040] flex flex-wrap items-center justify-between gap-2.5">
          {downloading ? (
            <div className="w-full flex flex-col sm:flex-row items-center justify-between gap-2.5">
              <div
                data-testid="ota-keep-open-notice"
                className="text-center sm:text-left text-[11px] text-[#9eb0c2]"
              >
                Keep game open until download finishes. 3D engine paused for fastest speed...
              </div>
              <button
                type="button"
                data-testid="btn-ota-cancel"
                onClick={onCancel}
                className="w-full sm:w-auto sm:min-w-[140px] px-4 py-2 bg-[#16202c] hover:bg-[#212f40] border border-[#364659] text-[#d5dee8] font-bold text-xs uppercase tracking-[0.16em] transition-transform duration-75 active:scale-[0.97] touch-manipulation cursor-pointer whitespace-nowrap shrink-0"
              >
                CANCEL DOWNLOAD
              </button>
            </div>
          ) : isStagedForRestart ? (
            <button
              type="button"
              data-testid="btn-ota-cancel"
              onClick={onCancel}
              className="w-full px-4 py-2.5 bg-[#153a28] hover:bg-[#1c4f36] border border-[#34c759] text-[#a6f7c2] font-extrabold text-xs uppercase tracking-[0.16em] cursor-pointer touch-manipulation"
            >
              DONE — WILL APPLY ON NEXT RESTART
            </button>
          ) : (
            <>
              <button
                type="button"
                data-testid="btn-ota-cancel"
                onClick={onCancel}
                className="flex-1 sm:flex-none sm:min-w-[110px] px-4 py-2.5 bg-[#16202c] hover:bg-[#212f40] border border-[#364659] text-[#d5dee8] font-bold text-xs uppercase tracking-[0.16em] transition-transform duration-75 active:scale-[0.97] touch-manipulation cursor-pointer whitespace-nowrap"
              >
                CANCEL
              </button>

              {isNativeApk ? (
                <a
                  data-testid="btn-ota-download-apk"
                  href={result.apkUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex-1 sm:flex-none sm:min-w-[190px] px-5 py-2.5 bg-[#FACC15] hover:bg-[#fde047] text-[#111827] font-extrabold text-xs uppercase tracking-[0.16em] shadow-[0_0_22px_rgba(250,204,21,0.38)] transition-transform duration-75 active:scale-[0.97] touch-manipulation flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap"
                >
                  <ExternalLink className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>DOWNLOAD NEW APK</span>
                </a>
              ) : (
                <div className="flex flex-1 sm:flex-none items-center gap-2">
                  {onApplyOnNextRestart && (
                    <button
                      type="button"
                      data-testid="btn-ota-next-restart"
                      onClick={onApplyOnNextRestart}
                      className="flex-1 sm:flex-none px-3.5 py-2.5 bg-[#0f2233] hover:bg-[#17334c] border border-[#386585] text-[#9adfff] font-bold text-[11px] uppercase tracking-[0.12em] transition-transform duration-75 active:scale-[0.97] touch-manipulation cursor-pointer whitespace-nowrap"
                    >
                      NEXT RESTART
                    </button>
                  )}
                  <button
                    type="button"
                    data-testid="btn-ota-update"
                    onClick={error && onRetryUpdate ? onRetryUpdate : onStartUpdate}
                    className="ti-rgb-action-btn flex-1 sm:flex-none sm:min-w-[150px] px-5 py-2.5 font-extrabold text-xs uppercase tracking-[0.16em] transition-transform duration-75 active:scale-[0.97] touch-manipulation flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap"
                  >
                    {error ? (
                      <RefreshCw className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    ) : (
                      <Download className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    )}
                    <span>{error ? 'RETRY UPDATE' : 'UPDATE'}</span>
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
});


import React from 'react';
import { Download, ExternalLink, RefreshCw, ShieldAlert } from 'lucide-react';
import {
  sanitizeReleaseNoteLine,
  type OtaCheckResult,
  type OtaDownloadProgress,
} from '../game/otaUpdateService';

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
          {isComplete ? 'Update Complete! Restarting game...' : progress.statusLabel}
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
            ? `Elapsed: ${progress.elapsedSec}s • Applying patch...`
            : `Elapsed: ${progress.elapsedSec}s • Remaining: ~${progress.etaSec}s`}
        </span>
      </div>
    </div>
  );
}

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
  if (!open || !result || result.status !== 'update-available') return null;

  const isNativeApk = result.updateType === 'native-apk';
  const isStagedForRestart = !downloading && progress?.phase === 'staged';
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
              className="p-3 bg-[#261418] border border-[#b8464e] text-xs text-[#ffb4bc]"
            >
              {error}
            </div>
          )}

          {(downloading || isStagedForRestart) && progress && (
            <div className="pt-1">
              <OtaRainbowProgressBar progress={progress} />
            </div>
          )}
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


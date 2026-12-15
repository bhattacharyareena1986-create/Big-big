import React, { useEffect, useState } from 'react';
import {
  Activity,
  ChevronDown,
  ChevronUp,
  Copy,
  FileDown,
  Flag,
  Power,
  AlertTriangle,
} from 'lucide-react';
import {
  geminiTelemetryStore,
  type GeminiLiveTelemetryState,
} from '../game/geminiTelemetryStore';
import {
  copyGeminiReportToClipboard,
  exportGeminiPdfReport,
} from '../game/geminiPdfReport';

interface GeminiLiveTelemetryOverlayProps {
  enabled: boolean;
  onDisable: () => void;
}

function getFpsColor(fps: number): string {
  if (fps >= 50) return '#34c759';
  if (fps >= 30) return '#ffd60a';
  return '#ff3b30';
}

function getBarColor(ms: number): string {
  if (ms <= 22) return '#34c759';
  if (ms <= 40) return '#ffd60a';
  return '#ff3b30';
}

export const GeminiLiveTelemetryOverlay: React.FC<GeminiLiveTelemetryOverlayProps> = ({
  enabled,
  onDisable,
}) => {
  const [state, setState] = useState<GeminiLiveTelemetryState>(() =>
    geminiTelemetryStore.getState(),
  );
  const [minimized, setMinimized] = useState(false);
  const [statusFlash, setStatusFlash] = useState<string | null>(null);

  useEffect(() => {
    if (!enabled) return;
    const unsub = geminiTelemetryStore.subscribe((next) => {
      setState(next);
    });
    return unsub;
  }, [enabled]);

  useEffect(() => {
    if (!statusFlash) return;
    const t = window.setTimeout(() => setStatusFlash(null), 2400);
    return () => window.clearTimeout(t);
  }, [statusFlash]);

  if (!enabled) return null;

  const fpsColor = getFpsColor(state.currentFps);
  const errCount = state.runtimeErrors.length;
  const latestErr = errCount > 0 ? state.runtimeErrors[errCount - 1] : null;
  const totalSpikes = state.majorLagSpikeCount;
  const eng = state.engine;

  const handleMarkBug = (e: React.MouseEvent) => {
    e.stopPropagation();
    const marked = geminiTelemetryStore.markBugMoment('Owner flagged moment via Live HUD');
    setStatusFlash(`FLAGGED ${marked.timestamp}`);
  };

  const handleExportPdf = async (e: React.MouseEvent) => {
    e.stopPropagation();
    const report = geminiTelemetryStore.buildLiveSessionReport();
    const res = await exportGeminiPdfReport(report);
    setStatusFlash(res.ok ? 'PDF SAVED' : 'PDF FAILED');
  };

  const handleCopy = async (e: React.MouseEvent) => {
    e.stopPropagation();
    const report = geminiTelemetryStore.buildLiveSessionReport();
    const ok = await copyGeminiReportToClipboard(report);
    setStatusFlash(ok ? 'COPIED!' : 'COPY FAILED');
  };

  const handleOff = (e: React.MouseEvent) => {
    e.stopPropagation();
    onDisable();
  };

  if (minimized) {
    return (
      <div
        data-testid="gemini-live-telemetry-overlay"
        data-gemini-overlay="true"
        className="fixed top-2 right-2 z-[70] pointer-events-none select-none font-mono"
      >
        <div
          className="flex items-center gap-1.5 px-2 py-1 border text-[10px] tabular-nums shadow-lg"
          style={{
            backgroundColor: 'rgba(7, 11, 16, 0.94)',
            borderColor: 'rgba(100, 216, 255, 0.6)',
            color: '#e6edf5',
          }}
        >
          <span
            className="inline-block w-2 h-2 rounded-full shrink-0"
            style={{ backgroundColor: '#ff3b30' }}
          />
          <span className="font-bold text-[#ff7b72]">REC {state.elapsedFormatted}</span>
          <span className="font-bold" style={{ color: fpsColor }}>
            {state.currentFps} FPS
          </span>
          <span style={{ color: errCount > 0 ? '#ff3b30' : '#8da2b8' }}>
            {errCount} ERR
          </span>
          <button
            type="button"
            data-testid="gemini-overlay-mark-bug-btn"
            onClick={handleMarkBug}
            className="pointer-events-auto px-1.5 py-0.5 text-[9px] font-bold uppercase border border-[#cfa253]/70 bg-[#1b160c] text-[#f5cf7a] hover:bg-[#2a2110] cursor-pointer"
          >
            MARK
          </button>
          <button
            type="button"
            data-testid="gemini-overlay-minimize-btn"
            onClick={(e) => {
              e.stopPropagation();
              setMinimized(false);
            }}
            aria-label="Expand telemetry overlay"
            className="pointer-events-auto px-1 py-0.5 text-[9px] font-bold uppercase border border-[#3a556a] bg-[#0e1a24] text-[#64d8ff] hover:bg-[#162938] cursor-pointer flex items-center gap-0.5"
          >
            <ChevronDown className="w-2.5 h-2.5" />
            EXP
          </button>
          <button
            type="button"
            data-testid="gemini-overlay-off-btn"
            onClick={handleOff}
            aria-label="Turn off live telemetry"
            className="pointer-events-auto px-1.5 py-0.5 text-[9px] font-bold uppercase border border-[#6e2d2d] bg-[#241010] text-[#ff8680] hover:bg-[#381616] cursor-pointer"
          >
            OFF
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      data-testid="gemini-live-telemetry-overlay"
      data-gemini-overlay="true"
      className="fixed top-2 right-2 z-[70] pointer-events-none select-none font-mono w-[258px] sm:w-[276px]"
    >
      <div
        className="border shadow-2xl overflow-hidden"
        style={{
          backgroundColor: 'rgba(7, 11, 16, 0.94)',
          borderColor: errCount > 0 ? 'rgba(255, 59, 48, 0.85)' : 'rgba(100, 216, 255, 0.6)',
          color: '#e6edf5',
        }}
      >
        {/* Top Action & REC Bar */}
        <div
          className="flex items-center justify-between gap-1 px-2 py-1 border-b"
          style={{
            backgroundColor: 'rgba(13, 21, 31, 0.98)',
            borderColor: 'rgba(54, 84, 108, 0.65)',
          }}
        >
          <div className="flex items-center gap-1.5 min-w-0 text-[9.5px] tabular-nums">
            <span
              className="inline-block w-2 h-2 rounded-full shrink-0"
              style={{ backgroundColor: '#ff3b30' }}
            />
            <span className="font-bold text-[#ff7b72] shrink-0">REC {state.elapsedFormatted}</span>
            <span className="text-[#64d8ff] uppercase truncate">
              {eng.phase} · {eng.graphicsQuality}
            </span>
          </div>
          <div className="flex items-center gap-0.5 shrink-0">
            <button
              type="button"
              data-testid="gemini-overlay-minimize-btn"
              onClick={(e) => {
                e.stopPropagation();
                setMinimized(true);
              }}
              title="Minimize"
              className="pointer-events-auto px-1 py-0.5 text-[8.5px] font-bold uppercase border border-[#324a5e] bg-[#0c1620] text-[#9ec8e2] hover:text-white cursor-pointer"
            >
              <ChevronUp className="w-2.5 h-2.5" />
            </button>
            <button
              type="button"
              data-testid="gemini-overlay-off-btn"
              onClick={handleOff}
              title="Turn Off Live Telemetry"
              className="pointer-events-auto px-1 py-0.5 text-[8.5px] font-bold uppercase border border-[#6e2d2d] bg-[#241010] text-[#ff8680] hover:bg-[#381616] cursor-pointer flex items-center gap-0.5"
            >
              <Power className="w-2.5 h-2.5" />
              OFF
            </button>
          </div>
        </div>

        {/* Main Video-Legible Metrics Body (strictly pointer-events-none) */}
        <div className="px-2 py-1.5 space-y-1 text-[9.5px] leading-tight tabular-nums">
          {/* FPS Row */}
          <div className="flex items-baseline justify-between gap-1.5">
            <div className="flex items-baseline gap-1">
              <span
                data-testid="gemini-overlay-fps"
                className="text-base font-extrabold leading-none"
                style={{ color: fpsColor }}
              >
                {state.currentFps}
              </span>
              <span className="text-[9px] font-bold text-[#95adc2]">FPS</span>
            </div>
            <div className="flex items-center gap-2 text-[9px] text-[#bfd1e3]">
              <span>
                AVG <strong className="text-white">{state.avgFps}</strong>
              </span>
              <span>
                1%L{' '}
                <strong style={{ color: getFpsColor(state.onePercentLowFps || state.currentFps) }}>
                  {state.onePercentLowFps}
                </strong>
              </span>
              <span>
                MIN <strong className="text-[#e6edf5]">{state.minFps}</strong>
              </span>
            </div>
          </div>

          {/* Frame Time + Spikes + 24-Bar Sparkline */}
          <div className="flex items-center justify-between gap-1 text-[9px] text-[#a8bed2]">
            <span>
              FT <strong className="text-white">{state.frameTimeMs.toFixed(1)}ms</strong> (max{' '}
              {Math.round(state.maxFrameTimeMs)}ms)
            </span>
            <span>
              SPK{' '}
              <strong style={{ color: totalSpikes > 0 ? '#ffd60a' : '#34c759' }}>
                {totalSpikes}
              </strong>{' '}
              FRZ{' '}
              <strong style={{ color: state.freezeCount > 0 ? '#ff3b30' : '#34c759' }}>
                {state.freezeCount}
              </strong>
            </span>
          </div>

          {/* 24-Bar Frame Time Sparkline */}
          <div
            aria-hidden="true"
            className="flex items-end gap-[2px] h-5 px-1 py-0.5 border"
            style={{
              backgroundColor: 'rgba(5, 9, 14, 0.9)',
              borderColor: 'rgba(42, 62, 80, 0.65)',
            }}
          >
            {Array.from({ length: 24 }).map((_, idx) => {
              const offset = 24 - state.recent24FrameMs.length;
              const val = idx < offset ? 0 : state.recent24FrameMs[idx - offset] ?? 0;
              const pct = val <= 0 ? 8 : Math.max(12, Math.min(100, Math.round((val / 66) * 100)));
              return (
                <span
                  key={idx}
                  className="flex-1"
                  style={{
                    height: `${pct}%`,
                    backgroundColor: val <= 0 ? 'rgba(84, 110, 132, 0.3)' : getBarColor(val),
                  }}
                />
              );
            })}
          </div>

          {/* Long Tasks & Heap Memory */}
          <div className="flex items-center justify-between gap-1 text-[9px] text-[#a8bed2]">
            <span>
              LT:{' '}
              <strong className="text-white">
                {state.longTaskSupported ? `${state.longTaskCount} (${state.maxLongTaskMs}ms)` : 'N/A'}
              </strong>
            </span>
            <span>
              HEAP:{' '}
              <strong className="text-white">
                {state.memorySupported && state.memoryUsedMb !== null
                  ? `${state.memoryUsedMb.toFixed(0)}/${(state.memoryLimitMb ?? 0).toFixed(0)}MB`
                  : 'N/A'}
              </strong>
            </span>
          </div>

          {/* WebGL Row */}
          <div
            className="flex items-center justify-between gap-1 text-[8.5px] text-[#9ab4cb] pt-0.5 border-t"
            style={{ borderColor: 'rgba(40, 59, 76, 0.65)' }}
          >
            <span>
              DC <strong className="text-[#64d8ff]">{eng.drawCalls}</strong>
            </span>
            <span>
              TRI <strong className="text-white">{(eng.triangles / 1000).toFixed(1)}k</strong>
            </span>
            <span>
              DPR <strong className="text-white">{eng.pixelRatio.toFixed(2)}</strong>
            </span>
            <span>
              G/T{' '}
              <strong className="text-white">
                {eng.geometries}/{eng.textures}
              </strong>
            </span>
            <span className="text-[#6be0a6]">{eng.webglVersion}</span>
          </div>

          {/* 3D GLB / Zero-Box / HDRI / PBR Diagnostic Row */}
          <div
            data-testid="gemini-3d-zerobox-row"
            className="flex items-center justify-between gap-1 text-[8.5px] text-[#9ab4cb]"
          >
            <span>
              GLB <strong className="text-[#64d8ff]">{eng.realGlbLoadedCount ?? 0}</strong>
            </span>
            <span>
              LEAK{' '}
              <strong
                style={{
                  color: (eng.activePrimitiveBoxLeakCount ?? 0) > 0 ? '#ff3b30' : '#34c759',
                }}
              >
                {eng.activePrimitiveBoxLeakCount ?? 0}
              </strong>
            </span>
            <span>
              PBR <strong className="text-white">{eng.pbrSetsBoundCount ?? 0}/4</strong>
            </span>
            <span className="text-[#f5cf7a]">
              {eng.hdriMode === 'external-hdr' ? 'HDR' : 'PMREM'}
            </span>
          </div>

          {/* Tap Latency Row */}
          <div className="flex items-center justify-between gap-1 text-[8.5px] text-[#9ab4cb]">
            <span className="truncate">
              TAP <strong className="text-white">{state.lastTapLabel}</strong>{' '}
              ({state.lastTapLatencyMs}ms)
            </span>
            <span className="shrink-0">
              DROP{' '}
              <strong
                style={{ color: state.droppedTapSuspectsCount > 0 ? '#ff3b30' : '#34c759' }}
              >
                {state.droppedTapSuspectsCount}
              </strong>
            </span>
          </div>

          {/* Errors / Flagged Row */}
          {latestErr ? (
            <div
              className="px-1.5 py-1 border text-[8.5px] text-[#ffd6d4] flex items-start gap-1"
              style={{
                backgroundColor: 'rgba(84, 16, 16, 0.92)',
                borderColor: 'rgba(255, 59, 48, 0.85)',
              }}
            >
              <AlertTriangle className="w-3 h-3 text-[#ff3b30] shrink-0 mt-0.5" />
              <span className="truncate">
                <strong>{errCount} ERR:</strong> {latestErr.message}
              </span>
            </div>
          ) : (
            <div className="flex items-center justify-between text-[8.5px] text-[#7ea18a]">
              <span className="flex items-center gap-1">
                <Activity className="w-2.5 h-2.5 text-[#34c759]" />
                0 RUNTIME ERRORS
              </span>
              {state.userFlaggedMoments.length > 0 && (
                <span className="text-[#f5cf7a]">
                  MARKS: {state.userFlaggedMoments.length}
                </span>
              )}
            </div>
          )}

          {/* Quick Interactive Footer Pills (pointer-events-auto ONLY on buttons) */}
          <div
            className="flex items-center justify-between gap-1 pt-1 border-t"
            style={{ borderColor: 'rgba(40, 59, 76, 0.65)' }}
          >
            <button
              type="button"
              data-testid="gemini-overlay-mark-bug-btn"
              onClick={handleMarkBug}
              className="pointer-events-auto flex-1 flex items-center justify-center gap-1 py-0.5 px-1.5 text-[8.5px] font-bold uppercase border border-[#cfa253]/75 bg-[#1b160c] text-[#f5cf7a] hover:bg-[#2a2110] cursor-pointer"
            >
              <Flag className="w-2.5 h-2.5" />
              MARK BUG
            </button>
            <button
              type="button"
              data-testid="gemini-overlay-pdf-btn"
              onClick={handleExportPdf}
              className="pointer-events-auto flex items-center justify-center gap-0.5 py-0.5 px-1.5 text-[8.5px] font-bold uppercase border border-[#3a6882] bg-[#0e1e2b] text-[#64d8ff] hover:bg-[#152e42] cursor-pointer"
            >
              <FileDown className="w-2.5 h-2.5" />
              PDF
            </button>
            <button
              type="button"
              data-testid="gemini-overlay-copy-btn"
              onClick={handleCopy}
              className="pointer-events-auto flex items-center justify-center gap-0.5 py-0.5 px-1.5 text-[8.5px] font-bold uppercase border border-[#355346] bg-[#0e1f18] text-[#6be0a6] hover:bg-[#153126] cursor-pointer"
            >
              <Copy className="w-2.5 h-2.5" />
              COPY
            </button>
          </div>

          {statusFlash && (
            <div
              data-testid="gemini-overlay-flash"
              className="text-center text-[8.5px] font-bold uppercase tracking-wider py-0.5 text-[#09121a]"
              style={{ backgroundColor: '#64d8ff' }}
            >
              {statusFlash}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

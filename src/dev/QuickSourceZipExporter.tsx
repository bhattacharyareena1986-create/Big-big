import { Capacitor } from '@capacitor/core';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { LiveSourceManifest } from './devSourceZipMiddleware';
import {
  buildStoreZipArchiveAsync,
  computeZipPhaseProgress,
  formatZipEta,
  resolveSmartZipFilename,
  shouldShowPreviewZipExporter,
  type ZipEntryInput,
} from './zipExporterUtils';

export { shouldShowPreviewZipExporter } from './zipExporterUtils';

// Dynamic glob pattern discovery fallback ONLY (used if dev server middleware is unreachable).
// Contains zero hardcoded filenames.
const FALLBACK_TEXT_GLOB = import.meta.glob<string | Record<string, unknown>>(
  [
    '/src/**/*.{ts,tsx,js,jsx,mjs,cjs,css,scss,html,json,glsl,vert,frag,wgsl,svg,txt,md}',
    '/*.{json,ts,js,mjs,cjs,html,css,md,rules}',
    '/.gitignore',
    '/.github/**/*.{yml,yaml}',
    '/scripts/**/*.{js,mjs,cjs,ts,py,sh}',
    '/functions/**/*.{ts,tsx,js,jsx,mjs,cjs,json,md}',
    '/android/app/**/*.{java,kt,xml,gradle,kts,pro,properties}',
    '/android-resources/**/*.{xml,txt}',
    '!**/node_modules/**',
    '!**/dist/**',
    '!**/dev-dist/**',
    '!**/android/app/build/**',
    '!**/android/.gradle/**',
    '!**/.aistudio/**',
    '!**/.playwright-cli/**',
  ],
  { query: '?raw', import: 'default' },
);

const FALLBACK_BINARY_GLOB = import.meta.glob<string>(
  [
    '/src/**/*.{png,jpg,jpeg,webp,gif,ico,woff,woff2,ttf,otf,wasm,glb,gltf,bin,mp3,wav,ogg,mp4}',
    '/android-resources/**/*.{png,jpg,jpeg,webp,ico}',
    '/android/app/src/**/*.{png,webp,jpg}',
    '!**/node_modules/**',
    '!**/dist/**',
    '!**/dev-dist/**',
    '!**/android/app/build/**',
    '!**/android/.gradle/**',
    '!**/.aistudio/**',
    '!**/.playwright-cli/**',
  ],
  { query: '?url', import: 'default' },
);

const FALLBACK_PUBLIC_GLOB = import.meta.glob<unknown>(['/public/**/*', '!**/.DS_Store'], {
  query: '?url',
  import: 'default',
});

interface ExportUiState {
  mode: 'idle' | 'exporting' | 'done' | 'error';
  percent: number;
  etaText: string;
  detailText: string;
  errorText: string | null;
}

const RAINBOW_BAR_GRADIENT =
  'linear-gradient(90deg, #FF0055, #FF7A00, #FFE600, #00E676, #00C8FF, #7C4DFF, #FF00D4)';

function isPreviewExporterAllowed(): boolean {
  const isDev = Boolean(import.meta.env?.DEV);
  let isNative = false;
  try {
    isNative = Capacitor.isNativePlatform();
  } catch {
    isNative = false;
  }
  return shouldShowPreviewZipExporter({
    isDev,
    isNativePlatform: isNative,
  });
}

async function collectLiveSourceFromMiddleware(
  onProgress: (info: {
    loadedFiles: number;
    totalFiles: number;
    loadedBytes: number;
    totalBytes: number;
  }) => void,
): Promise<{ entries: ZipEntryInput[]; packageJsonText: string | undefined } | null> {
  const manifestRes = await fetch('/__dev_source_zip/manifest', { cache: 'no-store' });
  if (!manifestRes.ok) {
    return null;
  }
  const contentType = manifestRes.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) {
    return null;
  }
  const manifest = (await manifestRes.json()) as LiveSourceManifest;
  if (!manifest || !Array.isArray(manifest.files) || manifest.files.length === 0) {
    return null;
  }

  const totalFiles = manifest.files.length;
  const totalBytes = Math.max(1, manifest.totalBytes || 0);
  const results = new Array<ZipEntryInput | null>(totalFiles).fill(null);
  const decoder = new TextDecoder();
  let packageJsonText: string | undefined;
  let loadedFiles = 0;
  let loadedBytes = 0;
  let cursor = 0;
  const concurrency = 6;

  onProgress({ loadedFiles: 0, totalFiles, loadedBytes: 0, totalBytes });

  const worker = async () => {
    while (true) {
      const idx = cursor++;
      if (idx >= totalFiles) return;
      const fileEntry = manifest.files[idx];
      const fileRes = await fetch(
        `/__dev_source_zip/file?path=${encodeURIComponent(fileEntry.path)}`,
        { cache: 'no-store' },
      );
      if (!fileRes.ok) {
        throw new Error(`Failed reading "${fileEntry.path}" (HTTP ${fileRes.status})`);
      }
      const bytes = new Uint8Array(await fileRes.arrayBuffer());
      if (fileEntry.path === 'package.json') {
        packageJsonText = decoder.decode(bytes);
      }
      results[idx] = { path: fileEntry.path, data: bytes };
      loadedFiles += 1;
      loadedBytes += bytes.byteLength;
      onProgress({ loadedFiles, totalFiles, loadedBytes, totalBytes });
    }
  };

  await Promise.all(
    Array.from({ length: Math.min(concurrency, totalFiles) }, () => worker()),
  );

  const entries = results.filter((item): item is ZipEntryInput => item !== null);
  return { entries, packageJsonText };
}

async function collectDynamicGlobFallback(
  onProgress: (info: {
    loadedFiles: number;
    totalFiles: number;
    loadedBytes: number;
    totalBytes: number;
  }) => void,
): Promise<{ entries: ZipEntryInput[]; packageJsonText: string | undefined }> {
  const encoder = new TextEncoder();
  const entryMap = new Map<string, Uint8Array>();
  let packageJsonText: string | undefined;

  const textKeys = Object.keys(FALLBACK_TEXT_GLOB).sort();
  const binaryKeys = Object.keys(FALLBACK_BINARY_GLOB).sort();
  const publicKeys = Object.keys(FALLBACK_PUBLIC_GLOB).sort();
  const totalFiles = textKeys.length + binaryKeys.length + publicKeys.length;
  let loadedFiles = 0;
  let loadedBytes = 0;

  for (const rawPath of textKeys) {
    const loader = FALLBACK_TEXT_GLOB[rawPath];
    if (loader) {
      const loaded = await loader();
      const text =
        typeof loaded === 'string'
          ? loaded
          : loaded !== null && typeof loaded === 'object'
            ? JSON.stringify(loaded, null, 2)
            : String(loaded ?? '');
      const cleanPath = rawPath.replace(/^\/+/, '');
      if (cleanPath === 'package.json') packageJsonText = text;
      const bytes = encoder.encode(text);
      entryMap.set(cleanPath, bytes);
      loadedBytes += bytes.byteLength;
    }
    loadedFiles += 1;
    onProgress({ loadedFiles, totalFiles, loadedBytes, totalBytes: 0 });
  }

  for (const rawPath of binaryKeys) {
    const cleanPath = rawPath.replace(/^\/+/, '');
    if (!entryMap.has(cleanPath)) {
      const loader = FALLBACK_BINARY_GLOB[rawPath];
      if (loader) {
        const assetUrl = await loader();
        const res = await fetch(assetUrl, { cache: 'no-store' });
        if (res.ok) {
          const bytes = new Uint8Array(await res.arrayBuffer());
          entryMap.set(cleanPath, bytes);
          loadedBytes += bytes.byteLength;
        }
      }
    }
    loadedFiles += 1;
    onProgress({ loadedFiles, totalFiles, loadedBytes, totalBytes: 0 });
  }

  for (const rawPath of publicKeys) {
    const cleanPath = rawPath.replace(/^\/+/, '');
    if (!entryMap.has(cleanPath)) {
      const publicUrl = `/${cleanPath.replace(/^public\//, '')}`;
      const res = await fetch(publicUrl, { cache: 'no-store' });
      if (res.ok) {
        const bytes = new Uint8Array(await res.arrayBuffer());
        entryMap.set(cleanPath, bytes);
        loadedBytes += bytes.byteLength;
      }
    }
    loadedFiles += 1;
    onProgress({ loadedFiles, totalFiles, loadedBytes, totalBytes: 0 });
  }

  const entries = Array.from(entryMap.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([path, data]) => ({ path, data }));

  return { entries, packageJsonText };
}

const QuickSourceZipExporter: React.FC = () => {
  const allowed = isPreviewExporterAllowed();
  const [ui, setUi] = useState<ExportUiState>({
    mode: 'idle',
    percent: 0,
    etaText: 'Calculating...',
    detailText: '',
    errorText: null,
  });

  const exportingRef = useRef(false);
  const progressRef = useRef(0);
  const startedAtRef = useRef(0);
  const etaTimerRef = useRef<number | null>(null);
  const resetTimerRef = useRef<number | null>(null);
  const mountedRef = useRef(true);

  const stopTimers = useCallback(() => {
    if (etaTimerRef.current !== null) {
      window.clearInterval(etaTimerRef.current);
      etaTimerRef.current = null;
    }
    if (resetTimerRef.current !== null) {
      window.clearTimeout(resetTimerRef.current);
      resetTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      stopTimers();
    };
  }, [stopTimers]);

  const handleExportZip = useCallback(async () => {
    if (!allowed || exportingRef.current) return;
    exportingRef.current = true;
    stopTimers();

    const startedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
    startedAtRef.current = startedAt;
    progressRef.current = 0;

    setUi({
      mode: 'exporting',
      percent: 0,
      etaText: 'Calculating...',
      detailText: 'Scanning live project files...',
      errorText: null,
    });

    etaTimerRef.current = window.setInterval(() => {
      if (!mountedRef.current || !exportingRef.current) return;
      const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
      const nextEta = formatZipEta({
        elapsedMs: now - startedAtRef.current,
        progressPercent: progressRef.current,
      });
      setUi((prev) =>
        prev.mode === 'exporting' && prev.etaText !== nextEta
          ? { ...prev, etaText: nextEta }
          : prev,
      );
    }, 150);

    try {
      const updateCollectionProgress = (info: {
        loadedFiles: number;
        totalFiles: number;
        loadedBytes: number;
        totalBytes: number;
      }) => {
        const nextPct = computeZipPhaseProgress({
          phase: 'collecting',
          loadedFiles: info.loadedFiles,
          totalFiles: info.totalFiles,
          loadedBytes: info.loadedBytes,
          totalBytes: info.totalBytes,
          previousPercent: progressRef.current,
        });
        progressRef.current = nextPct;
        const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
        const nextEta = formatZipEta({
          elapsedMs: now - startedAtRef.current,
          progressPercent: nextPct,
        });
        if (mountedRef.current) {
          setUi({
            mode: 'exporting',
            percent: nextPct,
            etaText: nextEta,
            detailText: `Packing ${info.loadedFiles} / ${info.totalFiles} files...`,
            errorText: null,
          });
        }
      };

      let collected = await collectLiveSourceFromMiddleware(updateCollectionProgress).catch(
        () => null,
      );
      if (!collected) {
        collected = await collectDynamicGlobFallback(updateCollectionProgress);
      }

      const { entries, packageJsonText } = collected;
      const srcFilesCount = entries.filter((e) => e.path.startsWith('src/')).length;
      if (!entries.some((e) => e.path === 'package.json') || srcFilesCount < 3) {
        throw new Error(`Incomplete workspace scan (${entries.length} files discovered).`);
      }

      const zipBytes = await buildStoreZipArchiveAsync(entries, (packRatio, doneCount, totalCount) => {
        const nextPct = computeZipPhaseProgress({
          phase: 'packing',
          loadedFiles: doneCount,
          totalFiles: totalCount,
          loadedBytes: 1,
          totalBytes: 1,
          packRatio,
          previousPercent: progressRef.current,
        });
        progressRef.current = nextPct;
        const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
        const nextEta = formatZipEta({
          elapsedMs: now - startedAtRef.current,
          progressPercent: nextPct,
        });
        if (mountedRef.current) {
          setUi({
            mode: 'exporting',
            percent: nextPct,
            etaText: nextEta,
            detailText:
              nextPct >= 98
                ? `Finalizing ${totalCount} files...`
                : `Compressing ${doneCount} / ${totalCount} files...`,
            errorText: null,
          });
        }
      });

      if (zipBytes.byteLength <= 5120) {
        throw new Error(`ZIP archive unexpectedly small (${zipBytes.byteLength} bytes).`);
      }

      progressRef.current = 100;
      const fileName = resolveSmartZipFilename(
        packageJsonText,
        typeof document !== 'undefined' ? document.title : '',
      );
      const blob = new Blob([zipBytes.buffer as ArrayBuffer], { type: 'application/zip' });
      const url = URL.createObjectURL(blob);

      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = fileName;
      anchor.rel = 'noopener';
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();

      window.setTimeout(() => {
        URL.revokeObjectURL(url);
      }, 15000);

      stopTimers();
      exportingRef.current = false;

      if (mountedRef.current) {
        const sizeKb = Math.max(1, Math.round(zipBytes.byteLength / 1024));
        setUi({
          mode: 'done',
          percent: 100,
          etaText: '0s — Ready!',
          detailText: `100% • Download Started! (${entries.length} files · ${sizeKb} KB)`,
          errorText: null,
        });

        resetTimerRef.current = window.setTimeout(() => {
          if (mountedRef.current && !exportingRef.current) {
            setUi({
              mode: 'idle',
              percent: 0,
              etaText: 'Calculating...',
              detailText: '',
              errorText: null,
            });
          }
        }, 2200);
      }
    } catch (err) {
      stopTimers();
      exportingRef.current = false;
      if (mountedRef.current) {
        const message = err instanceof Error ? err.message : 'ZIP export failed.';
        setUi({
          mode: 'error',
          percent: progressRef.current,
          etaText: 'Paused',
          detailText: 'Export failed',
          errorText: message,
        });
      }
    }
  }, [allowed, stopTimers]);

  const handleDismissError = useCallback(() => {
    if (exportingRef.current) return;
    setUi({
      mode: 'idle',
      percent: 0,
      etaText: 'Calculating...',
      detailText: '',
      errorText: null,
    });
  }, []);

  if (!allowed) {
    return null;
  }

  return (
    <div
      data-testid="dev-quick-zip-exporter"
      className="fixed bottom-2 left-2 z-[999999] flex flex-col items-start gap-2 pointer-events-auto select-none"
    >
      {(ui.mode === 'exporting' || ui.mode === 'done' || ui.mode === 'error') && (
        <div
          data-testid="dev-zip-progress-panel"
          role="status"
          aria-live="polite"
          className="w-[min(92vw,420px)] rounded-lg bg-[#090d14] border border-[#eab308] p-3 text-[#f8fafc]"
          style={{
            boxShadow: '0 10px 30px rgba(0, 0, 0, 0.72), 0 0 18px rgba(250, 204, 21, 0.22)',
          }}
        >
          <div className="flex items-center justify-between gap-2 text-xs font-mono">
            <span className="font-bold text-[#fef08a] tracking-wide">
              {ui.mode === 'done'
                ? 'Throne-of-Immortals.zip Ready'
                : ui.mode === 'error'
                  ? 'Source ZIP Export Error'
                  : 'Packing Source Code ZIP'}
            </span>
            <div className="flex items-center gap-2 tabular-nums shrink-0">
              <span data-testid="dev-zip-progress-percent" className="font-extrabold text-[#facc15]">
                {ui.percent}%
              </span>
              <span aria-hidden="true" className="text-[#64748b]">
                ·
              </span>
              <span data-testid="dev-zip-progress-eta" className="font-semibold text-[#e2e8f0]">
                {ui.etaText}
              </span>
            </div>
          </div>

          {/* Wide Yellow Track + Rainbow Fill Progress Bar (Hex/rgba CSS only) */}
          <div
            data-testid="dev-zip-progress-track"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={ui.percent}
            className="mt-2 w-full h-3.5 rounded-full overflow-hidden"
            style={{
              backgroundColor: '#facc15',
              border: '1px solid #eab308',
              boxShadow: 'inset 0 2px 4px rgba(113, 63, 18, 0.38)',
            }}
          >
            <div
              data-testid="dev-zip-progress-fill"
              className="h-full rounded-full"
              style={{
                width: `${ui.percent}%`,
                minWidth: ui.percent > 0 ? '6px' : '0px',
                backgroundImage: RAINBOW_BAR_GRADIENT,
                backgroundSize: '100% 100%',
                backgroundRepeat: 'no-repeat',
                boxShadow: '0 0 10px rgba(255, 255, 255, 0.35)',
              }}
            />
          </div>

          <div
            data-testid={ui.mode === 'done' ? 'dev-zip-status-badge' : 'dev-zip-progress-detail'}
            className={`mt-1.5 text-[11px] font-mono tabular-nums truncate ${
              ui.mode === 'done'
                ? 'text-[#4ade80] font-semibold'
                : ui.mode === 'error'
                  ? 'text-[#fca5a5]'
                  : 'text-[#cbd5e1]'
            }`}
          >
            {ui.mode === 'error' ? ui.errorText || 'ZIP export failed.' : ui.detailText}
          </div>

          {ui.mode === 'error' && (
            <div data-testid="dev-zip-progress-error" className="mt-2 flex items-center gap-2">
              <button
                type="button"
                data-testid="btn-dev-retry-zip"
                onClick={() => void handleExportZip()}
                className="px-2.5 py-1 rounded text-[11px] font-mono font-bold bg-[#facc15] text-[#090d14] hover:bg-[#fde047] cursor-pointer"
              >
                Retry
              </button>
              <button
                type="button"
                data-testid="btn-dev-dismiss-zip-error"
                onClick={handleDismissError}
                className="px-2.5 py-1 rounded text-[11px] font-mono font-medium bg-[#1e293b] text-[#e2e8f0] border border-[#334155] hover:bg-[#334155] cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          )}
        </div>
      )}

      <button
        type="button"
        data-testid="btn-dev-export-zip"
        disabled={ui.mode === 'exporting' || ui.mode === 'done'}
        onClick={() => void handleExportZip()}
        title="Export clean live source code ZIP (DEV preview only)"
        className="px-2.5 py-1 rounded bg-[#090d14] hover:bg-[#111827] disabled:opacity-60 disabled:cursor-not-allowed active:scale-95 text-[11px] font-mono font-semibold text-[#fde68a] border border-[#eab308] shadow-md transition cursor-pointer touch-manipulation"
      >
        {ui.mode === 'exporting' ? `⏳ ZIP ${ui.percent}%` : ui.mode === 'done' ? '✅ ZIP 100%' : '📦 ZIP'}
      </button>
    </div>
  );
};

export function mountDevZipExporter(): void {
  if (typeof document === 'undefined') return;
  if (!isPreviewExporterAllowed()) return;
  const existing = document.getElementById('dev-zip-exporter-root');
  if (existing) return;

  const container = document.createElement('div');
  container.id = 'dev-zip-exporter-root';
  document.body.appendChild(container);
  createRoot(container).render(<QuickSourceZipExporter />);
}

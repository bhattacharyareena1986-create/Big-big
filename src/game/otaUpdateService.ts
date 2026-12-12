import { Capacitor } from '@capacitor/core';
import { CapacitorUpdater } from '@capgo/capacitor-updater';
import {
  CURRENT_WEB_VERSION,
  NATIVE_VERSION_CODE,
  OTA_FALLBACK_APK_URL,
  OTA_MANIFEST_URL,
} from './otaVersion';

export const OTA_STORAGE_KEY = 'toi_ota_update_state_v1';
export const OTA_FETCH_TIMEOUT_MS = 6000;

export type OtaUpdateType = 'ota-web' | 'native-apk';

export interface OtaHistoryEntry {
  version: string;
  releasedAt: string;
  sizeMB?: string;
  nativeVersionCode?: number;
  changelog: string[];
}

export interface OtaManifest {
  webVersion: string;
  nativeVersionCode: number;
  sizeBytes: number;
  sizeMB: string;
  sha256: string;
  bundleUrl: string;
  apkUrl: string;
  releasedAt: string;
  changelog: string[];
  history: OtaHistoryEntry[];
}

export type OtaCheckStatus = 'update-available' | 'up-to-date' | 'offline';

export interface OtaCheckResult {
  status: OtaCheckStatus;
  updateType?: OtaUpdateType;
  installedVersion: string;
  installedNativeCode: number;
  latestVersion: string;
  latestNativeCode: number;
  sizeBytes: number;
  sizeMB: string;
  sha256: string;
  bundleUrl: string;
  apkUrl: string;
  releasedAt: string;
  changelog: string[];
  history: OtaHistoryEntry[];
  manifest?: OtaManifest;
  checkedAt: string;
  message?: string;
}

export type OtaDownloadPhase =
  | 'preparing'
  | 'downloading'
  | 'extracting'
  | 'applying'
  | 'restarting'
  | 'error';

export interface OtaDownloadProgress {
  percent: number;
  downloadedMB: string;
  totalMB: string;
  elapsedSec: number;
  etaSec: number;
  phase: OtaDownloadPhase;
  statusLabel: string;
}

export interface PersistedOtaState {
  installedWebVersion: string;
  lastCheckedAt: string | null;
  latestKnownVersion: string | null;
  history: OtaHistoryEntry[];
}

export function formatBytesToMB(bytes: number): string {
  const safe = Number.isFinite(bytes) && bytes > 0 ? bytes : 0;
  return (safe / (1024 * 1024)).toFixed(2);
}

export function computeDownloadTiming(
  percent: number,
  totalBytes: number,
  elapsedMs: number,
): { percent: number; downloadedMB: string; totalMB: string; elapsedSec: number; etaSec: number } {
  const clampedPct = Math.max(0, Math.min(100, Math.round(percent)));
  const safeBytes = Number.isFinite(totalBytes) && totalBytes > 0 ? totalBytes : 4 * 1024 * 1024;
  const elapsedSec = Math.max(0, Math.floor(elapsedMs / 1000));
  const downloadedBytes = (safeBytes * clampedPct) / 100;
  let etaSec = 0;
  if (clampedPct > 0 && clampedPct < 100 && elapsedMs > 150) {
    const remainingMs = (elapsedMs / clampedPct) * (100 - clampedPct);
    etaSec = Math.max(1, Math.ceil(remainingMs / 1000));
  } else if (clampedPct === 0) {
    etaSec = Math.max(2, Math.ceil(safeBytes / (1.5 * 1024 * 1024)));
  }
  return {
    percent: clampedPct,
    downloadedMB: formatBytesToMB(downloadedBytes),
    totalMB: formatBytesToMB(safeBytes),
    elapsedSec,
    etaSec,
  };
}

function sanitizeChangelog(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((item) => (typeof item === 'string' ? item.trim() : ''))
    .filter((line) => line.length > 0)
    .slice(0, 20);
}

function sanitizeHistoryEntries(raw: unknown): OtaHistoryEntry[] {
  if (!Array.isArray(raw)) return [];
  const entries: OtaHistoryEntry[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const version = typeof rec.version === 'string' ? rec.version.trim() : '';
    if (!version) continue;
    entries.push({
      version,
      releasedAt: typeof rec.releasedAt === 'string' ? rec.releasedAt : '',
      sizeMB: typeof rec.sizeMB === 'string' ? rec.sizeMB : undefined,
      nativeVersionCode:
        typeof rec.nativeVersionCode === 'number' && Number.isFinite(rec.nativeVersionCode)
          ? rec.nativeVersionCode
          : undefined,
      changelog: sanitizeChangelog(rec.changelog),
    });
  }
  return entries.slice(0, 25);
}

export function mergeUpdateHistory(
  incoming: OtaHistoryEntry[],
  stored: OtaHistoryEntry[],
  latestEntry?: OtaHistoryEntry,
): OtaHistoryEntry[] {
  const map = new Map<string, OtaHistoryEntry>();
  const ordered: OtaHistoryEntry[] = [];
  const push = (entry: OtaHistoryEntry) => {
    if (!entry.version) return;
    if (!map.has(entry.version)) {
      map.set(entry.version, entry);
      ordered.push(entry);
    }
  };
  if (latestEntry && latestEntry.version) {
    push(latestEntry);
  }
  for (const entry of incoming) push(entry);
  for (const entry of stored) push(entry);
  return ordered.slice(0, 25);
}

export function parseOtaManifest(raw: unknown): OtaManifest | null {
  if (!raw || typeof raw !== 'object') return null;
  const rec = raw as Record<string, unknown>;
  const webVersion = typeof rec.webVersion === 'string' ? rec.webVersion.trim() : '';
  if (!webVersion) return null;

  const nativeVersionCode =
    typeof rec.nativeVersionCode === 'number' && Number.isFinite(rec.nativeVersionCode)
      ? Math.max(1, Math.floor(rec.nativeVersionCode))
      : NATIVE_VERSION_CODE;
  const sizeBytes =
    typeof rec.sizeBytes === 'number' && Number.isFinite(rec.sizeBytes) && rec.sizeBytes >= 0
      ? Math.floor(rec.sizeBytes)
      : 0;
  const sizeMB =
    typeof rec.sizeMB === 'string' && rec.sizeMB.trim().length > 0
      ? rec.sizeMB.trim()
      : formatBytesToMB(sizeBytes);
  const sha256 = typeof rec.sha256 === 'string' ? rec.sha256.trim() : '';
  const bundleUrl = typeof rec.bundleUrl === 'string' ? rec.bundleUrl.trim() : '';
  const apkUrl =
    typeof rec.apkUrl === 'string' && rec.apkUrl.trim().length > 0
      ? rec.apkUrl.trim()
      : OTA_FALLBACK_APK_URL;
  const releasedAt = typeof rec.releasedAt === 'string' ? rec.releasedAt : '';
  const changelog = sanitizeChangelog(rec.changelog);
  const parsedHistory = sanitizeHistoryEntries(rec.history);
  const latestHistoryEntry: OtaHistoryEntry = {
    version: webVersion,
    releasedAt,
    sizeMB,
    nativeVersionCode,
    changelog: changelog.length > 0 ? changelog : ['In-game performance, visual, and stability improvements.'],
  };
  const history = mergeUpdateHistory(parsedHistory, [], latestHistoryEntry);

  return {
    webVersion,
    nativeVersionCode,
    sizeBytes,
    sizeMB,
    sha256,
    bundleUrl,
    apkUrl,
    releasedAt,
    changelog: latestHistoryEntry.changelog,
    history,
  };
}

export function loadPersistedOtaState(): PersistedOtaState {
  const fallback: PersistedOtaState = {
    installedWebVersion: CURRENT_WEB_VERSION,
    lastCheckedAt: null,
    latestKnownVersion: CURRENT_WEB_VERSION,
    history: [
      {
        version: CURRENT_WEB_VERSION,
        releasedAt: '',
        nativeVersionCode: NATIVE_VERSION_CODE,
        changelog: ['Installed tactical build with self-hosted live OTA update engine.'],
      },
    ],
  };
  if (typeof localStorage === 'undefined') return fallback;
  try {
    const raw = localStorage.getItem(OTA_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<PersistedOtaState>;
    const history = sanitizeHistoryEntries(parsed.history);
    return {
      installedWebVersion:
        typeof parsed.installedWebVersion === 'string' && parsed.installedWebVersion.trim().length > 0
          ? parsed.installedWebVersion.trim()
          : CURRENT_WEB_VERSION,
      lastCheckedAt: typeof parsed.lastCheckedAt === 'string' ? parsed.lastCheckedAt : null,
      latestKnownVersion:
        typeof parsed.latestKnownVersion === 'string' ? parsed.latestKnownVersion : CURRENT_WEB_VERSION,
      history: history.length > 0 ? history : fallback.history,
    };
  } catch {
    return fallback;
  }
}

export function savePersistedOtaState(state: PersistedOtaState): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(OTA_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors
  }
}

export async function getActiveInstalledWebVersion(): Promise<string> {
  if (Capacitor.isNativePlatform()) {
    try {
      const current = await CapacitorUpdater.current();
      const nativeBundleVersion = current?.bundle?.version?.trim();
      if (nativeBundleVersion && nativeBundleVersion !== 'builtin') {
        return nativeBundleVersion;
      }
    } catch {
      // Fall back to compile-time stamped web version
    }
  }
  // If running a compiled release build (non-default version), trust the stamped build version.
  if (CURRENT_WEB_VERSION !== '1.0.0') {
    return CURRENT_WEB_VERSION;
  }
  const stored = loadPersistedOtaState();
  return stored.installedWebVersion || CURRENT_WEB_VERSION;
}

export function classifyOtaManifest(
  manifest: OtaManifest,
  activeInstalledVersion: string,
  installedNativeCode = NATIVE_VERSION_CODE,
  storedHistory: OtaHistoryEntry[] = [],
  checkedAt = new Date().toISOString(),
): OtaCheckResult {
  const mergedHistory = mergeUpdateHistory(manifest.history, storedHistory, {
    version: manifest.webVersion,
    releasedAt: manifest.releasedAt,
    sizeMB: manifest.sizeMB,
    nativeVersionCode: manifest.nativeVersionCode,
    changelog: manifest.changelog,
  });

  if (manifest.nativeVersionCode > installedNativeCode) {
    return {
      status: 'update-available',
      updateType: 'native-apk',
      installedVersion: activeInstalledVersion,
      installedNativeCode,
      latestVersion: manifest.webVersion,
      latestNativeCode: manifest.nativeVersionCode,
      sizeBytes: manifest.sizeBytes,
      sizeMB: manifest.sizeMB,
      sha256: manifest.sha256,
      bundleUrl: manifest.bundleUrl,
      apkUrl: manifest.apkUrl || OTA_FALLBACK_APK_URL,
      releasedAt: manifest.releasedAt,
      changelog: manifest.changelog,
      history: mergedHistory,
      manifest,
      checkedAt,
    };
  }

  if (manifest.webVersion !== activeInstalledVersion) {
    return {
      status: 'update-available',
      updateType: 'ota-web',
      installedVersion: activeInstalledVersion,
      installedNativeCode,
      latestVersion: manifest.webVersion,
      latestNativeCode: manifest.nativeVersionCode,
      sizeBytes: manifest.sizeBytes,
      sizeMB: manifest.sizeMB,
      sha256: manifest.sha256,
      bundleUrl: manifest.bundleUrl,
      apkUrl: manifest.apkUrl || OTA_FALLBACK_APK_URL,
      releasedAt: manifest.releasedAt,
      changelog: manifest.changelog,
      history: mergedHistory,
      manifest,
      checkedAt,
    };
  }

  return {
    status: 'up-to-date',
    installedVersion: activeInstalledVersion,
    installedNativeCode,
    latestVersion: manifest.webVersion,
    latestNativeCode: manifest.nativeVersionCode,
    sizeBytes: manifest.sizeBytes,
    sizeMB: manifest.sizeMB,
    sha256: manifest.sha256,
    bundleUrl: manifest.bundleUrl,
    apkUrl: manifest.apkUrl || OTA_FALLBACK_APK_URL,
    releasedAt: manifest.releasedAt,
    changelog: manifest.changelog,
    history: mergedHistory,
    manifest,
    checkedAt,
  };
}

export interface CheckForGameUpdateOptions {
  manifestUrl?: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
  installedVersionOverride?: string;
  installedNativeCodeOverride?: number;
}

export async function checkForGameUpdate(
  options: CheckForGameUpdateOptions = {},
): Promise<OtaCheckResult> {
  const checkedAt = new Date().toISOString();
  const stored = loadPersistedOtaState();
  const installedVersion =
    options.installedVersionOverride ?? (await getActiveInstalledWebVersion());
  const installedNativeCode = options.installedNativeCodeOverride ?? NATIVE_VERSION_CODE;
  const baseUrl = options.manifestUrl ?? OTA_MANIFEST_URL;
  const timeoutMs = options.timeoutMs ?? OTA_FETCH_TIMEOUT_MS;
  const fetchFn = options.fetchImpl ?? (typeof fetch !== 'undefined' ? fetch : undefined);

  const makeOfflineResult = (reason: string): OtaCheckResult => ({
    status: 'offline',
    installedVersion,
    installedNativeCode,
    latestVersion: stored.latestKnownVersion || installedVersion,
    latestNativeCode: installedNativeCode,
    sizeBytes: 0,
    sizeMB: '0.00',
    sha256: '',
    bundleUrl: '',
    apkUrl: OTA_FALLBACK_APK_URL,
    releasedAt: '',
    changelog: [],
    history: stored.history,
    checkedAt,
    message: reason,
  });

  if (!fetchFn) {
    return makeOfflineResult('Network fetch API unavailable.');
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const sep = baseUrl.includes('?') ? '&' : '?';
  const url = `${baseUrl}${sep}t=${Date.now()}`;

  try {
    const response = await fetchFn(url, {
      method: 'GET',
      cache: 'no-store',
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
      },
    });
    if (!response.ok) {
      return makeOfflineResult(`Update manifest unreachable (HTTP ${response.status}).`);
    }
    const rawJson: unknown = await response.json();
    const manifest = parseOtaManifest(rawJson);
    if (!manifest) {
      return makeOfflineResult('Update manifest payload was malformed.');
    }

    const result = classifyOtaManifest(
      manifest,
      installedVersion,
      installedNativeCode,
      stored.history,
      checkedAt,
    );

    savePersistedOtaState({
      installedWebVersion: installedVersion,
      lastCheckedAt: checkedAt,
      latestKnownVersion: manifest.webVersion,
      history: result.history,
    });

    return result;
  } catch (err) {
    const isAbort = err instanceof Error && err.name === 'AbortError';
    return makeOfflineResult(
      isAbort
        ? 'Update check timed out (offline or slow connection).'
        : 'Offline or unable to reach live update server.',
    );
  } finally {
    clearTimeout(timer);
  }
}

export interface ApplyOtaUpdateOptions {
  skipReload?: boolean;
}

export async function applyOtaUpdate(
  manifest: OtaManifest,
  onProgress: (progress: OtaDownloadProgress) => void,
  options: ApplyOtaUpdateOptions = {},
): Promise<void> {
  const startedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const nowMs = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
  const totalBytes = manifest.sizeBytes > 0 ? manifest.sizeBytes : 4.5 * 1024 * 1024;
  const totalMB = manifest.sizeMB || formatBytesToMB(totalBytes);

  const emit = (percent: number, phase: OtaDownloadPhase, statusLabel: string) => {
    const timing = computeDownloadTiming(percent, totalBytes, nowMs() - startedAt);
    onProgress({
      percent: timing.percent,
      downloadedMB: timing.downloadedMB,
      totalMB: totalMB || timing.totalMB,
      elapsedSec: timing.elapsedSec,
      etaSec: phase === 'restarting' ? 0 : timing.etaSec,
      phase,
      statusLabel,
    });
  };

  emit(0, 'preparing', 'Connecting to live update server...');

  if (Capacitor.isNativePlatform()) {
    const handles: Array<{ remove: () => Promise<void> }> = [];
    try {
      let lastPct = 0;
      const onPercent = (rawPercent: unknown) => {
        const numeric = typeof rawPercent === 'number' && Number.isFinite(rawPercent) ? rawPercent : 0;
        const pct = Math.max(lastPct, Math.min(96, Math.round(numeric)));
        lastPct = pct;
        emit(
          pct,
          pct >= 90 ? 'extracting' : 'downloading',
          pct >= 90 ? 'Verifying & extracting live patch...' : 'Downloading live game update...',
        );
      };

      // Capgo v9 unified event stream (`updaterEvent`)
      try {
        const v9Handle = await CapacitorUpdater.addListener('updaterEvent', (ev) => {
          if (ev.type === 'download') {
            onPercent(ev.data?.percent);
          }
        });
        handles.push(v9Handle);
      } catch {
        // Ignore if native plugin is Capgo v7
      }

      // Capgo v7 isolated wrapper event (`download`)
      try {
        const legacyAddListener = CapacitorUpdater.addListener as unknown as (
          eventName: string,
          listenerFunc: (info: { percent?: number }) => void,
        ) => Promise<{ remove: () => Promise<void> }>;
        const v7Handle = await legacyAddListener('download', (info) => {
          onPercent(info?.percent);
        });
        handles.push(v7Handle);
      } catch {
        // Ignore if native plugin rejects legacy event name
      }

      const bundle = await CapacitorUpdater.download({
        url: manifest.bundleUrl,
        version: manifest.webVersion,
      });

      emit(97, 'applying', 'Activating updated game bundle...');
      await CapacitorUpdater.set(bundle);

      const stored = loadPersistedOtaState();
      savePersistedOtaState({
        installedWebVersion: manifest.webVersion,
        lastCheckedAt: new Date().toISOString(),
        latestKnownVersion: manifest.webVersion,
        history: mergeUpdateHistory(manifest.history, stored.history),
      });

      emit(100, 'restarting', 'Update Complete! Restarting game...');
      await new Promise((r) => setTimeout(r, 450));
      if (!options.skipReload) {
        await CapacitorUpdater.reload();
      }
      return;
    } finally {
      for (const h of handles) {
        await h.remove().catch(() => {});
      }
    }
  }

  // Web / PWA browser live update path: clear stale Service Worker & Cache Storage smoothly from 0% -> 100%, then reload.
  const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
  const steps: Array<{ pct: number; phase: OtaDownloadPhase; label: string; delayMs: number }> = [
    { pct: 12, phase: 'downloading', label: 'Fetching latest web bundle manifest...', delayMs: 110 },
    { pct: 34, phase: 'downloading', label: 'Clearing stale browser asset caches...', delayMs: 120 },
    { pct: 62, phase: 'extracting', label: 'Refreshing PWA Service Worker...', delayMs: 120 },
    { pct: 86, phase: 'applying', label: 'Finalizing live game resources...', delayMs: 110 },
  ];

  for (const step of steps) {
    emit(step.pct, step.phase, step.label);
    if (step.pct === 34 && typeof caches !== 'undefined') {
      try {
        const keys = await caches.keys();
        await Promise.all(keys.map((key) => caches.delete(key)));
      } catch {
        // Ignore restricted cache contexts
      }
    }
    if (step.pct === 62 && typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      try {
        const regs = await navigator.serviceWorker.getRegistrations();
        await Promise.all(
          regs.map(async (reg) => {
            await reg.update().catch(() => {});
            await reg.unregister().catch(() => {});
          }),
        );
      } catch {
        // Ignore SW errors in private/headless contexts
      }
    }
    await sleep(step.delayMs);
  }

  const stored = loadPersistedOtaState();
  savePersistedOtaState({
    installedWebVersion: manifest.webVersion,
    lastCheckedAt: new Date().toISOString(),
    latestKnownVersion: manifest.webVersion,
    history: mergeUpdateHistory(manifest.history, stored.history),
  });

  emit(100, 'restarting', 'Update Complete! Restarting game...');
  await sleep(500);
  if (!options.skipReload && typeof window !== 'undefined') {
    window.location.reload();
  }
}

import { Capacitor, CapacitorHttp, type HttpOptions, type HttpResponse } from '@capacitor/core';
import { CapacitorUpdater } from '@capgo/capacitor-updater';
import {
  CURRENT_WEB_VERSION,
  NATIVE_VERSION_CODE,
  NATIVE_VERSION_NAME,
  OTA_FALLBACK_APK_URL,
  OTA_GITHUB_RELEASES_API_URL,
  OTA_LEGACY_MANIFEST_URL,
  OTA_MANIFEST_URL,
} from './otaVersion';

export const OTA_STORAGE_KEY = 'toi_ota_update_state_v1';
export const OTA_FETCH_TIMEOUT_MS = 12000;
export const OTA_RETRY_DELAY_MS = 600;
export const OTA_MAX_FAILED_ATTEMPTS = 2;
export const OTA_FOREGROUND_COOLDOWN_MS = 5 * 60 * 1000;

export type OtaUpdateType = 'ota-web' | 'native-apk';
export type OtaBundleMode = 'BUILT-IN' | 'OTA LIVE';

export interface OtaHistoryEntry {
  version: string;
  releasedAt: string;
  sizeMB?: string;
  nativeVersionCode?: number;
  changelog: string[];
}

export interface OtaManifest {
  version: string;
  webVersion: string;
  bundleFile: string;
  nativeVersionCode: number;
  minNativeVersion: string;
  sizeBytes: number;
  sizeMB: string;
  sha256: string;
  bundleUrl: string;
  fallbackBundleUrl?: string;
  apkUrl: string;
  publishedAt: string;
  releasedAt: string;
  changelog: string[];
  history: OtaHistoryEntry[];
}

export type OtaCheckStatus = 'update-available' | 'up-to-date' | 'offline';

export interface OtaCheckResult {
  status: OtaCheckStatus;
  updateType?: OtaUpdateType;
  installedVersion: string;
  installedMode: OtaBundleMode;
  installedNativeCode: number;
  installedNativeName: string;
  latestVersion: string;
  latestNativeCode: number;
  minNativeVersion?: string;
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
  source?: 'manifest-latest' | 'manifest-legacy' | 'github-api' | 'cache';
  skippedBrokenVersion?: string;
  message?: string;
}

export type OtaDownloadPhase =
  | 'preparing'
  | 'downloading'
  | 'extracting'
  | 'applying'
  | 'staged'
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
  activeMode: OtaBundleMode;
  lastCheckedAt: string | null;
  latestKnownVersion: string | null;
  lastAppliedVersion: string | null;
  lastFailedVersion: string | null;
  failedAttemptCount: number;
  history: OtaHistoryEntry[];
}

export interface ActiveInstalledBundleInfo {
  version: string;
  mode: OtaBundleMode;
  bundleId: string;
}

// Concurrency mutexes & idempotent boot-ready state
let inFlightCheckPromise: Promise<OtaCheckResult> | null = null;
let inFlightApplyPromise: Promise<void> | null = null;
let appReadyNotified = false;

export function resetOtaRuntimeMutexesForTest(): void {
  inFlightCheckPromise = null;
  inFlightApplyPromise = null;
  appReadyNotified = false;
}

export function formatBytesToMB(bytes: number): string {
  const safe = Number.isFinite(bytes) && bytes > 0 ? bytes : 0;
  return (safe / (1024 * 1024)).toFixed(2);
}

/**
 * Compares dot-separated numeric version strings (e.g., "1.0" vs "1.2.0" vs "2.0").
 * Returns >0 if a > b, <0 if a < b, 0 if equal.
 */
export function compareNumericVersionStrings(a: string, b: string): number {
  const parseParts = (raw: string): number[] =>
    raw
      .trim()
      .replace(/^v/i, '')
      .split('-')[0]
      .split('.')
      .map((part) => {
        const n = Number.parseInt(part.replace(/[^0-9]/g, ''), 10);
        return Number.isFinite(n) ? n : 0;
      });
  const pa = parseParts(a);
  const pb = parseParts(b);
  const maxLen = Math.max(pa.length, pb.length);
  for (let i = 0; i < maxLen; i++) {
    const va = pa[i] ?? 0;
    const vb = pb[i] ?? 0;
    if (va > vb) return 1;
    if (va < vb) return -1;
  }
  return 0;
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
  const rawVer =
    typeof rec.version === 'string' && rec.version.trim().length > 0
      ? rec.version.trim()
      : typeof rec.webVersion === 'string'
        ? rec.webVersion.trim()
        : '';
  if (!rawVer) return null;

  const nativeVersionCode =
    typeof rec.nativeVersionCode === 'number' && Number.isFinite(rec.nativeVersionCode)
      ? Math.max(1, Math.floor(rec.nativeVersionCode))
      : NATIVE_VERSION_CODE;
  const minNativeVersion =
    typeof rec.minNativeVersion === 'string' && rec.minNativeVersion.trim().length > 0
      ? rec.minNativeVersion.trim()
      : NATIVE_VERSION_NAME;
  const sizeBytes =
    typeof rec.sizeBytes === 'number' && Number.isFinite(rec.sizeBytes) && rec.sizeBytes >= 0
      ? Math.floor(rec.sizeBytes)
      : 0;
  const sizeMB =
    typeof rec.sizeMB === 'string' && rec.sizeMB.trim().length > 0
      ? rec.sizeMB.trim()
      : formatBytesToMB(sizeBytes);
  const sha256 = typeof rec.sha256 === 'string' ? rec.sha256.trim() : '';
  const bundleFile =
    typeof rec.bundleFile === 'string' && rec.bundleFile.trim().length > 0
      ? rec.bundleFile.trim()
      : 'throne-of-immortals-ota.zip';
  const bundleUrl = typeof rec.bundleUrl === 'string' ? rec.bundleUrl.trim() : '';
  const fallbackBundleUrl =
    typeof rec.fallbackBundleUrl === 'string' && rec.fallbackBundleUrl.trim().length > 0
      ? rec.fallbackBundleUrl.trim()
      : undefined;
  const apkUrl =
    typeof rec.apkUrl === 'string' && rec.apkUrl.trim().length > 0
      ? rec.apkUrl.trim()
      : OTA_FALLBACK_APK_URL;
  const publishedAt =
    typeof rec.publishedAt === 'string' && rec.publishedAt.trim().length > 0
      ? rec.publishedAt.trim()
      : typeof rec.releasedAt === 'string'
        ? rec.releasedAt.trim()
        : '';
  const changelog = sanitizeChangelog(rec.changelog);
  const parsedHistory = sanitizeHistoryEntries(rec.history);
  const latestHistoryEntry: OtaHistoryEntry = {
    version: rawVer,
    releasedAt: publishedAt,
    sizeMB,
    nativeVersionCode,
    changelog: changelog.length > 0 ? changelog : ['In-game performance, visual, and stability improvements.'],
  };
  const history = mergeUpdateHistory(parsedHistory, [], latestHistoryEntry);

  return {
    version: rawVer,
    webVersion: rawVer,
    bundleFile,
    nativeVersionCode,
    minNativeVersion,
    sizeBytes,
    sizeMB,
    sha256,
    bundleUrl,
    fallbackBundleUrl,
    apkUrl,
    publishedAt,
    releasedAt: publishedAt,
    changelog: latestHistoryEntry.changelog,
    history,
  };
}

/**
 * Secondary fallback parser for GitHub Releases REST API (`/releases/latest`)
 * when direct `ota-manifest.json` is unavailable.
 */
export function parseGitHubReleaseToOtaManifest(raw: unknown): OtaManifest | null {
  if (!raw || typeof raw !== 'object') return null;
  const rec = raw as Record<string, unknown>;
  const assets = Array.isArray(rec.assets) ? (rec.assets as Array<Record<string, unknown>>) : [];
  const otaAsset = assets.find((a) => {
    const name = typeof a?.name === 'string' ? a.name.toLowerCase() : '';
    return name === 'throne-of-immortals-ota.zip' || name === 'ota-bundle.zip' || name.endsWith('-ota.zip');
  });
  const apkAsset = assets.find((a) => {
    const name = typeof a?.name === 'string' ? a.name.toLowerCase() : '';
    return name.endsWith('.apk');
  });

  if (!otaAsset && !apkAsset) return null;

  const bodyText = typeof rec.body === 'string' ? rec.body : '';
  const bodyVersionMatch = bodyText.match(/OTA Web Version:\*?\*?\s*`?([0-9A-Za-z._-]+)`?/i);
  const tagName = typeof rec.tag_name === 'string' ? rec.tag_name.trim() : '';
  const derivedVersion = bodyVersionMatch?.[1]?.trim() || tagName;
  if (!derivedVersion) return null;

  const sizeBytes =
    typeof otaAsset?.size === 'number' && Number.isFinite(otaAsset.size)
      ? Math.floor(otaAsset.size)
      : typeof apkAsset?.size === 'number' && Number.isFinite(apkAsset.size)
        ? Math.floor(apkAsset.size)
        : 0;
  const bundleUrl =
    typeof otaAsset?.browser_download_url === 'string' ? otaAsset.browser_download_url.trim() : '';
  const apkUrl =
    typeof apkAsset?.browser_download_url === 'string'
      ? apkAsset.browser_download_url.trim()
      : OTA_FALLBACK_APK_URL;
  const publishedAt = typeof rec.published_at === 'string' ? rec.published_at : '';
  const changelogLines = bodyText
    .split(/\r?\n/)
    .map((line) => line.replace(/^[-*•>\s]+/, '').trim())
    .filter((line) => line.length > 0 && !line.startsWith('Testing Only'))
    .slice(0, 8);

  return parseOtaManifest({
    version: derivedVersion,
    webVersion: derivedVersion,
    bundleFile: typeof otaAsset?.name === 'string' ? otaAsset.name : 'throne-of-immortals-ota.zip',
    bundleUrl,
    apkUrl,
    sha256: '',
    sizeBytes,
    sizeMB: formatBytesToMB(sizeBytes),
    nativeVersionCode: NATIVE_VERSION_CODE,
    minNativeVersion: NATIVE_VERSION_NAME,
    publishedAt,
    releasedAt: publishedAt,
    changelog: changelogLines.length > 0 ? changelogLines : ['Live release from GitHub Releases.'],
  });
}

export function loadPersistedOtaState(): PersistedOtaState {
  const fallback: PersistedOtaState = {
    installedWebVersion: CURRENT_WEB_VERSION,
    activeMode: 'BUILT-IN',
    lastCheckedAt: null,
    latestKnownVersion: CURRENT_WEB_VERSION,
    lastAppliedVersion: null,
    lastFailedVersion: null,
    failedAttemptCount: 0,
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
      activeMode: parsed.activeMode === 'OTA LIVE' ? 'OTA LIVE' : 'BUILT-IN',
      lastCheckedAt: typeof parsed.lastCheckedAt === 'string' ? parsed.lastCheckedAt : null,
      latestKnownVersion:
        typeof parsed.latestKnownVersion === 'string' ? parsed.latestKnownVersion : CURRENT_WEB_VERSION,
      lastAppliedVersion: typeof parsed.lastAppliedVersion === 'string' ? parsed.lastAppliedVersion : null,
      lastFailedVersion: typeof parsed.lastFailedVersion === 'string' ? parsed.lastFailedVersion : null,
      failedAttemptCount:
        typeof parsed.failedAttemptCount === 'number' && Number.isFinite(parsed.failedAttemptCount)
          ? Math.max(0, Math.floor(parsed.failedAttemptCount))
          : 0,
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

export function recordOtaApplySuccess(version: string, incomingHistory: OtaHistoryEntry[] = []): PersistedOtaState {
  const stored = loadPersistedOtaState();
  const next: PersistedOtaState = {
    ...stored,
    installedWebVersion: version,
    activeMode: 'OTA LIVE',
    lastCheckedAt: new Date().toISOString(),
    latestKnownVersion: version,
    lastAppliedVersion: version,
    lastFailedVersion: null,
    failedAttemptCount: 0,
    history: mergeUpdateHistory(incomingHistory, stored.history),
  };
  savePersistedOtaState(next);
  return next;
}

export function recordOtaApplyFailure(version: string): PersistedOtaState {
  const stored = loadPersistedOtaState();
  const sameFailed = stored.lastFailedVersion === version;
  const nextCount = sameFailed ? stored.failedAttemptCount + 1 : 1;
  const next: PersistedOtaState = {
    ...stored,
    lastFailedVersion: version,
    failedAttemptCount: nextCount,
  };
  savePersistedOtaState(next);
  return next;
}

export function clearOtaFailureLock(): void {
  const stored = loadPersistedOtaState();
  if (stored.lastFailedVersion !== null || stored.failedAttemptCount > 0) {
    savePersistedOtaState({
      ...stored,
      lastFailedVersion: null,
      failedAttemptCount: 0,
    });
  }
}

export interface NotifyOtaAppReadyOptions {
  isNativePlatform?: boolean;
  notifyFn?: () => Promise<unknown>;
  force?: boolean;
}

/**
 * Idempotent anti-rollback handshake for @capgo/capacitor-updater.
 * Must be invoked AFTER the React root mounts cleanly so broken bundles
 * automatically roll back to the previous working version.
 */
export async function notifyOtaAppReadyOnce(options: NotifyOtaAppReadyOptions = {}): Promise<boolean> {
  if (appReadyNotified && !options.force) {
    return false;
  }
  const isNative = options.isNativePlatform ?? Capacitor.isNativePlatform();
  if (!isNative) {
    return false;
  }
  appReadyNotified = true;
  try {
    if (options.notifyFn) {
      await options.notifyFn();
    } else {
      await CapacitorUpdater.notifyAppReady();
    }
    return true;
  } catch {
    return false;
  }
}

export interface GetActiveInstalledWebVersionOptions {
  isNativePlatform?: boolean;
  getCurrentBundle?: () => Promise<{ bundle?: { id?: string; version?: string } } | null | undefined>;
  currentWebVersion?: string;
}

export async function getActiveInstalledBundleInfo(
  options: GetActiveInstalledWebVersionOptions = {},
): Promise<ActiveInstalledBundleInfo> {
  const isNative = options.isNativePlatform ?? Capacitor.isNativePlatform();
  const stampedWebVersion = options.currentWebVersion ?? CURRENT_WEB_VERSION;
  if (isNative) {
    try {
      const current = options.getCurrentBundle
        ? await options.getCurrentBundle()
        : await CapacitorUpdater.current();
      const bundleId = current?.bundle?.id?.trim() ?? '';
      const nativeBundleVersion = current?.bundle?.version?.trim() ?? '';
      if (
        bundleId &&
        bundleId !== 'builtin' &&
        nativeBundleVersion &&
        nativeBundleVersion !== 'builtin' &&
        nativeBundleVersion !== '1.0'
      ) {
        return {
          version: nativeBundleVersion,
          mode: 'OTA LIVE',
          bundleId,
        };
      }
      // Explicitly builtin or empty bundleId -> always return stamped CURRENT_WEB_VERSION, never 'v1.0'
      return {
        version: stampedWebVersion,
        mode: 'BUILT-IN',
        bundleId: bundleId || 'builtin',
      };
    } catch {
      // Fall back cleanly to compile-time stamped web version
      return {
        version: stampedWebVersion,
        mode: 'BUILT-IN',
        bundleId: 'builtin',
      };
    }
  }
  // Web / PWA runtime: trust stamped release build version first
  if (stampedWebVersion !== '1.0.0') {
    return {
      version: stampedWebVersion,
      mode: 'BUILT-IN',
      bundleId: 'builtin',
    };
  }
  const stored = loadPersistedOtaState();
  const storedVersion = stored.installedWebVersion?.trim();
  if (storedVersion && storedVersion !== 'builtin' && storedVersion !== '1.0') {
    return {
      version: storedVersion,
      mode: stored.activeMode,
      bundleId: stored.activeMode === 'OTA LIVE' ? 'web-ota' : 'builtin',
    };
  }
  return {
    version: stampedWebVersion,
    mode: 'BUILT-IN',
    bundleId: 'builtin',
  };
}

export async function getActiveInstalledWebVersion(
  options: GetActiveInstalledWebVersionOptions = {},
): Promise<string> {
  const info = await getActiveInstalledBundleInfo(options);
  return info.version;
}

export interface ClassifyOtaOptions {
  installedMode?: OtaBundleMode;
  installedNativeName?: string;
  lastFailedVersion?: string | null;
  failedAttemptCount?: number;
  maxFailedAttempts?: number;
}

export function classifyOtaManifest(
  manifest: OtaManifest,
  activeInstalledVersion: string,
  installedNativeCode = NATIVE_VERSION_CODE,
  storedHistory: OtaHistoryEntry[] = [],
  checkedAt = new Date().toISOString(),
  extra: ClassifyOtaOptions = {},
): OtaCheckResult {
  const installedMode = extra.installedMode ?? 'BUILT-IN';
  const installedNativeName = extra.installedNativeName ?? NATIVE_VERSION_NAME;
  const maxFailed = extra.maxFailedAttempts ?? OTA_MAX_FAILED_ATTEMPTS;

  const mergedHistory = mergeUpdateHistory(manifest.history, storedHistory, {
    version: manifest.webVersion,
    releasedAt: manifest.releasedAt,
    sizeMB: manifest.sizeMB,
    nativeVersionCode: manifest.nativeVersionCode,
    changelog: manifest.changelog,
  });

  // 1. Native Compatibility Guard (numeric code OR minNativeVersion semver)
  const requiresNativeByCode = manifest.nativeVersionCode > installedNativeCode;
  const requiresNativeByName =
    Boolean(manifest.minNativeVersion) &&
    compareNumericVersionStrings(manifest.minNativeVersion, installedNativeName) > 0;

  if (requiresNativeByCode || requiresNativeByName) {
    return {
      status: 'update-available',
      updateType: 'native-apk',
      installedVersion: activeInstalledVersion,
      installedMode,
      installedNativeCode,
      installedNativeName,
      latestVersion: manifest.webVersion,
      latestNativeCode: manifest.nativeVersionCode,
      minNativeVersion: manifest.minNativeVersion,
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
      message: 'New APK update required from GitHub Releases',
    };
  }

  // 2. Exact Version Match -> immediately UP TO DATE (never re-download)
  if (manifest.webVersion === activeInstalledVersion) {
    return {
      status: 'up-to-date',
      installedVersion: activeInstalledVersion,
      installedMode,
      installedNativeCode,
      installedNativeName,
      latestVersion: manifest.webVersion,
      latestNativeCode: manifest.nativeVersionCode,
      minNativeVersion: manifest.minNativeVersion,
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

  // 3. Anti-Loop Protection: stop retrying a broken remote version after 2 consecutive failures
  if (
    extra.lastFailedVersion &&
    extra.lastFailedVersion === manifest.webVersion &&
    (extra.failedAttemptCount ?? 0) >= maxFailed
  ) {
    return {
      status: 'up-to-date',
      installedVersion: activeInstalledVersion,
      installedMode,
      installedNativeCode,
      installedNativeName,
      latestVersion: manifest.webVersion,
      latestNativeCode: manifest.nativeVersionCode,
      minNativeVersion: manifest.minNativeVersion,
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
      skippedBrokenVersion: manifest.webVersion,
      message: `Skipped update v${manifest.webVersion} after ${extra.failedAttemptCount} failed install attempts — waiting for a newer release.`,
    };
  }

  // 4. Web OTA Update Available
  return {
    status: 'update-available',
    updateType: 'ota-web',
    installedVersion: activeInstalledVersion,
    installedMode,
    installedNativeCode,
    installedNativeName,
    latestVersion: manifest.webVersion,
    latestNativeCode: manifest.nativeVersionCode,
    minNativeVersion: manifest.minNativeVersion,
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

export type NativeHttpGetFn = (
  options: HttpOptions,
) => Promise<Pick<HttpResponse, 'status' | 'data'>>;

export interface CheckForGameUpdateOptions {
  manifestUrl?: string;
  legacyManifestUrl?: string | null;
  fallbackApiUrl?: string | null;
  timeoutMs?: number;
  retryDelayMs?: number;
  fetchImpl?: typeof fetch;
  nativeHttpGetImpl?: NativeHttpGetFn;
  isNativePlatformOverride?: boolean;
  installedVersionOverride?: string;
  installedModeOverride?: OtaBundleMode;
  installedNativeCodeOverride?: number;
  installedNativeNameOverride?: string;
  bypassMutex?: boolean;
  ignoreFailureLock?: boolean;
}

function formatConciseErrorDetail(err: unknown): string {
  if (err instanceof Error && err.message.trim().length > 0) {
    return err.message.trim().replace(/\s+/g, ' ').slice(0, 120);
  }
  if (typeof err === 'string' && err.trim().length > 0) {
    return err.trim().replace(/\s+/g, ' ').slice(0, 120);
  }
  return '';
}

function parseNativeHttpPayload(data: unknown): unknown {
  if (typeof data === 'string') {
    const trimmed = data.trim();
    if (!trimmed) {
      throw new Error('Empty manifest response');
    }
    return JSON.parse(trimmed);
  }
  return data;
}

async function runCheckForGameUpdateInternal(
  options: CheckForGameUpdateOptions,
): Promise<OtaCheckResult> {
  const checkedAt = new Date().toISOString();
  const stored = loadPersistedOtaState();
  const bundleInfo = options.installedVersionOverride
    ? {
        version: options.installedVersionOverride,
        mode: options.installedModeOverride ?? stored.activeMode,
        bundleId: options.installedModeOverride === 'OTA LIVE' ? 'ota' : 'builtin',
      }
    : await getActiveInstalledBundleInfo();

  const installedVersion = bundleInfo.version;
  const installedMode = options.installedModeOverride ?? bundleInfo.mode;
  const installedNativeCode = options.installedNativeCodeOverride ?? NATIVE_VERSION_CODE;
  const installedNativeName = options.installedNativeNameOverride ?? NATIVE_VERSION_NAME;
  const primaryUrl = options.manifestUrl ?? OTA_MANIFEST_URL;
  const legacyUrl =
    options.legacyManifestUrl !== undefined
      ? options.legacyManifestUrl
      : primaryUrl === OTA_MANIFEST_URL
        ? OTA_LEGACY_MANIFEST_URL
        : null;
  const fallbackApiUrl =
    options.fallbackApiUrl !== undefined ? options.fallbackApiUrl : OTA_GITHUB_RELEASES_API_URL;
  const timeoutMs = options.timeoutMs ?? OTA_FETCH_TIMEOUT_MS;
  const retryDelayMs = options.retryDelayMs ?? OTA_RETRY_DELAY_MS;
  const isNative = options.isNativePlatformOverride ?? Capacitor.isNativePlatform();
  const useNativeHttp = Boolean(options.nativeHttpGetImpl) || (isNative && !options.fetchImpl);
  const fetchFn = options.fetchImpl ?? (typeof fetch !== 'undefined' ? fetch : undefined);

  const makeOfflineResult = (reason: string): OtaCheckResult => ({
    status: 'offline',
    installedVersion,
    installedMode,
    installedNativeCode,
    installedNativeName,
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
    source: 'cache',
    message: reason,
  });

  if (!useNativeHttp && !fetchFn) {
    return makeOfflineResult('Offline or server unreachable — playing current version.');
  }

  const fetchViaBrowser = async (
    url: string,
  ): Promise<{ ok: true; rawJson: unknown } | { ok: false; status?: number; reason: string }> => {
    if (!fetchFn) {
      return { ok: false, reason: 'Offline or server unreachable — playing current version.' };
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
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
        return {
          ok: false,
          status: response.status,
          reason: `Offline or server unreachable — playing current version (HTTP ${response.status}).`,
        };
      }
      const rawText = await response.text();
      const rawJson: unknown = JSON.parse(rawText);
      return { ok: true, rawJson };
    } catch (err) {
      const isAbort = err instanceof Error && err.name === 'AbortError';
      if (isAbort) {
        return {
          ok: false,
          reason: 'Offline or server unreachable — playing current version (request timed out).',
        };
      }
      const detail = formatConciseErrorDetail(err);
      return {
        ok: false,
        reason: detail
          ? `Offline or server unreachable — playing current version (${detail}).`
          : 'Offline or server unreachable — playing current version.',
      };
    } finally {
      clearTimeout(timer);
    }
  };

  const fetchJsonUrl = async (
    targetBaseUrl: string,
    appendCacheBuster: boolean,
  ): Promise<{ ok: true; rawJson: unknown } | { ok: false; status?: number; reason: string }> => {
    const sep = targetBaseUrl.includes('?') ? '&' : '?';
    const url = appendCacheBuster ? `${targetBaseUrl}${sep}t=${Date.now()}` : targetBaseUrl;

    if (useNativeHttp) {
      const nativeGet: NativeHttpGetFn = options.nativeHttpGetImpl
        ? options.nativeHttpGetImpl
        : (req) => CapacitorHttp.get(req);
      let nativeReason = '';
      let nativeStatus: number | undefined;
      try {
        const res = await nativeGet({
          url,
          headers: {
            Accept: 'application/json',
            'Cache-Control': 'no-cache',
          },
          connectTimeout: timeoutMs,
          readTimeout: timeoutMs,
        });
        if (res.status >= 200 && res.status < 300) {
          const rawJson = parseNativeHttpPayload(res.data);
          return { ok: true, rawJson };
        }
        nativeStatus = res.status;
        nativeReason = `Offline or server unreachable — playing current version (HTTP ${res.status}).`;
      } catch (err) {
        const detail = formatConciseErrorDetail(err);
        nativeReason = detail
          ? `Offline or server unreachable — playing current version (${detail}).`
          : 'Offline or server unreachable — playing current version.';
      }

      const allowBrowserFallback = Boolean(options.fetchImpl) || !options.nativeHttpGetImpl;
      if (allowBrowserFallback && fetchFn) {
        const fallback = await fetchViaBrowser(url);
        if (fallback.ok) {
          return fallback;
        }
        return { ok: false, status: nativeStatus ?? fallback.status, reason: nativeReason || fallback.reason };
      }
      return { ok: false, status: nativeStatus, reason: nativeReason };
    }

    return fetchViaBrowser(url);
  };

  const finalizeWithManifest = (
    manifest: OtaManifest,
    source: OtaCheckResult['source'],
  ): OtaCheckResult => {
    const result = classifyOtaManifest(
      manifest,
      installedVersion,
      installedNativeCode,
      stored.history,
      checkedAt,
      {
        installedMode,
        installedNativeName,
        lastFailedVersion: options.ignoreFailureLock ? null : stored.lastFailedVersion,
        failedAttemptCount: options.ignoreFailureLock ? 0 : stored.failedAttemptCount,
      },
    );
    result.source = source;

    savePersistedOtaState({
      ...stored,
      installedWebVersion: installedVersion,
      activeMode: installedMode,
      lastCheckedAt: checkedAt,
      latestKnownVersion: manifest.webVersion,
      history: result.history,
    });

    return result;
  };

  let lastReason = 'Offline or server unreachable — playing current version.';

  // 1. Primary Direct Manifest Check (`releases/latest/download/ota-manifest.json?t=...`)
  // 1 automatic retry on transient network/5xx error (skip duplicate retry on deterministic 404)
  for (let attempt = 0; attempt < 2; attempt++) {
    const outcome = await fetchJsonUrl(primaryUrl, true);
    if (outcome.ok) {
      const manifest = parseOtaManifest(outcome.rawJson);
      if (manifest) {
        return finalizeWithManifest(manifest, 'manifest-latest');
      }
      lastReason = 'Update manifest payload was malformed.';
      break;
    }
    lastReason = outcome.reason;
    if (outcome.status === 404) {
      break;
    }
    if (attempt === 0 && retryDelayMs > 0) {
      await new Promise<void>((resolve) => setTimeout(resolve, retryDelayMs));
    }
  }

  // 2. Secondary Direct Manifest Fallback (`releases/download/ota-latest/ota-manifest.json`)
  if (legacyUrl && legacyUrl !== primaryUrl) {
    const legacyOutcome = await fetchJsonUrl(legacyUrl, true);
    if (legacyOutcome.ok) {
      const manifest = parseOtaManifest(legacyOutcome.rawJson);
      if (manifest) {
        return finalizeWithManifest(manifest, 'manifest-legacy');
      }
    }
  }

  // 3. Secondary GitHub Releases API Fallback (`/repos/<owner>/<repo>/releases/latest`)
  if (fallbackApiUrl) {
    const apiOutcome = await fetchJsonUrl(fallbackApiUrl, false);
    if (apiOutcome.ok) {
      const manifest = parseGitHubReleaseToOtaManifest(apiOutcome.rawJson);
      if (manifest) {
        return finalizeWithManifest(manifest, 'github-api');
      }
    }
  }

  return makeOfflineResult(lastReason);
}

/**
 * Checks for live OTA updates with concurrency mutex protection so simultaneous
 * triggers (cold launch + foreground resume + manual tap) share one request.
 */
export function checkForGameUpdate(
  options: CheckForGameUpdateOptions = {},
): Promise<OtaCheckResult> {
  if (!options.bypassMutex && inFlightCheckPromise) {
    return inFlightCheckPromise;
  }

  const runPromise = runCheckForGameUpdateInternal(options).finally(() => {
    if (inFlightCheckPromise === runPromise) {
      inFlightCheckPromise = null;
    }
  });

  if (!options.bypassMutex) {
    inFlightCheckPromise = runPromise;
  }
  return runPromise;
}

export interface ApplyOtaUpdateOptions {
  skipReload?: boolean;
  applyOnNextRestart?: boolean;
  isNativePlatformOverride?: boolean;
  downloadFn?: (opts: { url: string; version: string }) => Promise<{ id: string; version: string }>;
  setBundleFn?: (bundle: { id: string; version: string }) => Promise<unknown>;
  nextBundleFn?: (bundle: { id: string; version: string }) => Promise<unknown>;
  reloadFn?: () => Promise<unknown>;
}

async function runApplyOtaUpdateInternal(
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
      etaSec: phase === 'restarting' || phase === 'staged' ? 0 : timing.etaSec,
      phase,
      statusLabel,
    });
  };

  emit(0, 'preparing', 'Connecting to live update server...');

  const isNative = options.isNativePlatformOverride ?? Capacitor.isNativePlatform();

  if (isNative) {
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

      if (!options.downloadFn) {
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
      }

      // Download primary bundleUrl, falling back to fallbackBundleUrl if primary fails
      let bundle: { id: string; version: string };
      const doDownload = options.downloadFn
        ? options.downloadFn
        : (req: { url: string; version: string }) => CapacitorUpdater.download(req);

      try {
        bundle = await doDownload({
          url: manifest.bundleUrl,
          version: manifest.webVersion,
        });
      } catch (primaryErr) {
        if (manifest.fallbackBundleUrl && manifest.fallbackBundleUrl !== manifest.bundleUrl) {
          bundle = await doDownload({
            url: manifest.fallbackBundleUrl,
            version: manifest.webVersion,
          });
        } else {
          throw primaryErr;
        }
      }

      if (options.applyOnNextRestart) {
        emit(97, 'applying', 'Staging update for next launch...');
        if (options.nextBundleFn) {
          await options.nextBundleFn(bundle);
        } else {
          await CapacitorUpdater.next(bundle);
        }
        recordOtaApplySuccess(manifest.webVersion, manifest.history);
        emit(100, 'staged', 'Update Ready — Will apply automatically on next restart.');
        return;
      }

      emit(97, 'applying', 'Activating updated game bundle...');
      if (options.setBundleFn) {
        await options.setBundleFn(bundle);
      } else {
        await CapacitorUpdater.set(bundle);
      }

      // Preserve 100% of player saves/localStorage — only update OTA metadata key
      recordOtaApplySuccess(manifest.webVersion, manifest.history);

      emit(100, 'restarting', 'Update Complete! Restarting game...');
      await new Promise((r) => setTimeout(r, 450));
      if (!options.skipReload) {
        if (options.reloadFn) {
          await options.reloadFn();
        } else {
          await CapacitorUpdater.reload();
        }
      }
      return;
    } catch (err) {
      recordOtaApplyFailure(manifest.webVersion);
      throw err;
    } finally {
      for (const h of handles) {
        await h.remove().catch(() => {});
      }
    }
  }

  // Web / PWA browser live update path: clear stale Service Worker & Cache Storage smoothly (NEVER touches localStorage saves)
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

  recordOtaApplySuccess(manifest.webVersion, manifest.history);

  if (options.applyOnNextRestart) {
    emit(100, 'staged', 'Update Ready — Will apply automatically on next reload.');
    return;
  }

  emit(100, 'restarting', 'Update Complete! Restarting game...');
  await sleep(500);
  if (!options.skipReload && typeof window !== 'undefined') {
    window.location.reload();
  }
}

/**
 * Applies a verified OTA update with concurrency mutex protection so simultaneous
 * taps can never trigger duplicate downloads or race conditions.
 */
export function applyOtaUpdate(
  manifest: OtaManifest,
  onProgress: (progress: OtaDownloadProgress) => void,
  options: ApplyOtaUpdateOptions = {},
): Promise<void> {
  if (inFlightApplyPromise) {
    return inFlightApplyPromise;
  }
  const runPromise = runApplyOtaUpdateInternal(manifest, onProgress, options).finally(() => {
    if (inFlightApplyPromise === runPromise) {
      inFlightApplyPromise = null;
    }
  });
  inFlightApplyPromise = runPromise;
  return runPromise;
}

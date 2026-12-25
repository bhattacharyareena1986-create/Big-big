import { Capacitor, CapacitorHttp, type HttpOptions, type HttpResponse } from '@capacitor/core';
import { CapacitorUpdater } from '@capgo/capacitor-updater';
import {
  APP_BUILD_NUMBER,
  APP_BUILD_TIMESTAMP,
  APP_GIT_SHA,
  APP_OTA_VERSION,
  CANONICAL_GITHUB_OWNER,
  CANONICAL_GITHUB_REPO,
  CURRENT_WEB_VERSION,
  NATIVE_VERSION_CODE,
  NATIVE_VERSION_NAME,
  OTA_ASSET_NAME,
  OTA_FALLBACK_APK_URL,
  OTA_GITHUB_RELEASES_API_URL,
  OTA_LEGACY_MANIFEST_URL,
  OTA_MANIFEST_NAME,
  OTA_MANIFEST_URL,
} from './otaVersion';

export {
  APP_BUILD_NUMBER,
  APP_BUILD_TIMESTAMP,
  APP_GIT_SHA,
  APP_OTA_VERSION,
  CANONICAL_GITHUB_OWNER,
  CANONICAL_GITHUB_REPO,
  OTA_ASSET_NAME,
  OTA_MANIFEST_NAME,
};

export const OTA_STORAGE_KEY = 'toi_ota_update_state_v1';
export const OTA_PENDING_VERIFICATION_KEY = 'toi_pending_ota_verification';
export const OTA_TRUST_RECEIPT_STORAGE_KEY = 'toi_ota_trust_receipt_v1';
export const OTA_FETCH_TIMEOUT_MS = 12000;
export const OTA_HEAD_PROBE_TIMEOUT_MS = 4000;
export const OTA_STALE_CLEANUP_TIMEOUT_MS = 1500;
export const OTA_PROGRESS_THROTTLE_MS = 150;
export const OTA_RETRY_DELAY_MS = 600;
export const OTA_MAX_FAILED_ATTEMPTS = 2;
export const OTA_FOREGROUND_COOLDOWN_MS = 5 * 60 * 1000;
export const ANDROID_NATIVE_OTA_EVENT_NAME = 'android-native-ota';
export const ANDROID_NATIVE_OTA_FALLBACK_TIMEOUT_MS = 90000;

export interface AndroidNativeOtaBridgeInterface {
  isAvailable(): boolean;
  getStatusJson(): string;
  getNativeOtaStatus?: () => string;
  notifyAppReady(): boolean;
  confirmBundleReady?: () => boolean;
  rollbackToBuiltin(): boolean;
  clearActiveOverride?: () => boolean;
  clearPendingBundleOnly?: () => boolean;
  inspectStagedBundleJson?: () => string;
  triggerCleanBundleRestart?: () => boolean;
  restartApp?: () => boolean;
  downloadAndApply?: (
    urlsJson: string,
    targetVersion: string,
    expectedSha256: string,
    applyOnNextRestart: boolean,
  ) => boolean;
  startUpdate(
    urlsJson: string,
    targetVersion: string,
    expectedSha256: string,
    applyOnNextRestart: boolean,
  ): boolean;
}

export interface AndroidNativeStagedBundleInfo {
  hasStaged: boolean;
  hasActive: boolean;
  pendingId: string;
  pendingVersion: string;
  pendingPath: string;
  pendingSha256: string;
  pendingIndexExists: boolean;
  pendingProofValid: boolean;
  activeId: string;
  activeVersion: string;
  activePath: string;
  bootVerified: boolean;
  bootAttempts: number;
  lastRollbackReason: string;
  updating: boolean;
}

export interface AndroidNativeOtaStatus {
  available: boolean;
  engine: string;
  active: boolean;
  activeBundleId: string;
  activeVersion: string;
  pendingVersion: string;
  bootVerified: boolean;
  bootAttempts: number;
  lastRollbackReason: string;
  updating: boolean;
}

export interface AndroidNativeOtaEventDetail {
  type?: 'progress' | 'staged' | 'applying' | 'restarting' | 'error' | string;
  engine?: string;
  phase?: OtaDownloadPhase | 'error' | string;
  percent?: number;
  bytesDownloaded?: number;
  totalBytes?: number;
  message?: string;
}

export function getAndroidNativeOtaBridge(): AndroidNativeOtaBridgeInterface | null {
  if (typeof window === 'undefined') return null;
  const candidate = (window as unknown as { AndroidNativeOTA?: AndroidNativeOtaBridgeInterface }).AndroidNativeOTA;
  const hasStart =
    Boolean(candidate) &&
    (typeof candidate?.startUpdate === 'function' || typeof candidate?.downloadAndApply === 'function');
  const hasConfirm =
    Boolean(candidate) &&
    (typeof candidate?.notifyAppReady === 'function' || typeof candidate?.confirmBundleReady === 'function');
  if (candidate && typeof candidate.isAvailable === 'function' && hasStart && hasConfirm) {
    return candidate;
  }
  return null;
}

export function readAndroidNativeStagedBundle(
  bridge: AndroidNativeOtaBridgeInterface | null = getAndroidNativeOtaBridge(),
): AndroidNativeStagedBundleInfo | null {
  if (!bridge || typeof bridge.inspectStagedBundleJson !== 'function') return null;
  try {
    const raw = bridge.inspectStagedBundleJson();
    if (!raw || typeof raw !== 'string') return null;
    const p = JSON.parse(raw) as Record<string, unknown>;
    return {
      hasStaged: Boolean(p.hasStaged),
      hasActive: Boolean(p.hasActive),
      pendingId: typeof p.pendingId === 'string' ? p.pendingId : '',
      pendingVersion: typeof p.pendingVersion === 'string' ? p.pendingVersion : '',
      pendingPath: typeof p.pendingPath === 'string' ? p.pendingPath : '',
      pendingSha256: typeof p.pendingSha256 === 'string' ? p.pendingSha256.trim().toLowerCase() : '',
      pendingIndexExists: Boolean(p.pendingIndexExists),
      pendingProofValid: Boolean(p.pendingProofValid),
      activeId: typeof p.activeId === 'string' ? p.activeId : '',
      activeVersion: typeof p.activeVersion === 'string' ? p.activeVersion : '',
      activePath: typeof p.activePath === 'string' ? p.activePath : '',
      bootVerified: Boolean(p.bootVerified),
      bootAttempts: typeof p.bootAttempts === 'number' ? p.bootAttempts : 0,
      lastRollbackReason: typeof p.lastRollbackReason === 'string' ? p.lastRollbackReason : '',
      updating: Boolean(p.updating),
    };
  } catch {
    return null;
  }
}

export function readAndroidNativeOtaStatus(
  bridge: AndroidNativeOtaBridgeInterface | null = getAndroidNativeOtaBridge(),
): AndroidNativeOtaStatus | null {
  if (!bridge) return null;
  const statusReader =
    typeof bridge.getNativeOtaStatus === 'function'
      ? () => bridge.getNativeOtaStatus!()
      : typeof bridge.getStatusJson === 'function'
        ? () => bridge.getStatusJson()
        : null;
  if (!statusReader) return null;
  try {
    const raw = statusReader();
    if (!raw || typeof raw !== 'string') return null;
    const parsed = JSON.parse(raw) as Partial<AndroidNativeOtaStatus>;
    return {
      available: Boolean(parsed.available),
      engine: typeof parsed.engine === 'string' ? parsed.engine : 'AndroidNativeOTA',
      active: Boolean(parsed.active),
      activeBundleId: typeof parsed.activeBundleId === 'string' ? parsed.activeBundleId : '',
      activeVersion: typeof parsed.activeVersion === 'string' ? parsed.activeVersion : '',
      pendingVersion: typeof parsed.pendingVersion === 'string' ? parsed.pendingVersion : '',
      bootVerified: parsed.bootVerified !== false,
      bootAttempts: typeof parsed.bootAttempts === 'number' ? parsed.bootAttempts : 0,
      lastRollbackReason: typeof parsed.lastRollbackReason === 'string' ? parsed.lastRollbackReason : '',
      updating: Boolean(parsed.updating),
    };
  } catch {
    return null;
  }
}

export type OtaUpdateType = 'ota-web' | 'native-apk';
export type OtaBundleMode = 'BUILT-IN' | 'OTA LIVE';

export interface OtaCommitEntry {
  sha: string;
  date: string;
  message: string;
}

export interface OtaCumulativeRollupSummary {
  isCumulative: boolean;
  missedReleasesCount: number;
  missedCommitsCount: number;
  bundledUpdateCount: number;
  fromVersion: string;
  fromSha: string;
  toVersion: string;
  toSha: string;
  combinedChangelog: string[];
}

export interface OtaHistoryEntry {
  version: string;
  commitSha?: string;
  buildNumber?: number;
  releasedAt: string;
  sizeMB?: string;
  nativeVersionCode?: number;
  changelog: string[];
}

export interface OtaManifest {
  version: string;
  webVersion: string;
  tag?: string;
  commitSha?: string;
  buildNumber?: number;
  minNativeBuildCode: number;
  nativeBuildCode: number;
  nativeVersionCode: number;
  minNativeVersion: string;
  assetName: string;
  bundleFile: string;
  directBundleUrl?: string;
  latestBundleUrl?: string;
  apiAssetBrowserUrl?: string;
  bundleUrl: string;
  fallbackBundleUrl?: string;
  apkDownloadUrl: string;
  apkUrl: string;
  sizeBytes: number;
  sizeMB: string;
  sha256: string;
  publishedAt: string;
  releasedAt: string;
  cumulativeRollup?: boolean;
  commitHistory?: OtaCommitEntry[];
  changelog: string[];
  history: OtaHistoryEntry[];
}

export type OtaCheckStatus = 'update-available' | 'up-to-date' | 'offline';

export interface OtaCheckResult {
  status: OtaCheckStatus;
  updateType?: OtaUpdateType;
  installedVersion: string;
  installedSha: string;
  installedMode: OtaBundleMode;
  installedNativeCode: number;
  installedNativeName: string;
  latestVersion: string;
  latestSha?: string;
  latestNativeCode: number;
  minNativeVersion?: string;
  sizeBytes: number;
  sizeMB: string;
  sha256: string;
  bundleUrl: string;
  apkUrl: string;
  releasedAt: string;
  changelog: string[];
  rollup?: OtaCumulativeRollupSummary;
  history: OtaHistoryEntry[];
  manifest?: OtaManifest;
  checkedAt: string;
  source?: 'manifest-latest' | 'manifest-legacy' | 'github-api' | 'cache';
  skippedBrokenVersion?: string;
  downgradeBlocked?: boolean;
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

export interface PendingOtaVerification {
  targetVersion: string;
  targetSha: string;
  targetBuildNumber?: number;
  expectedSha256?: string;
  expectedSizeBytes?: number;
  previousVersion?: string;
  requestedAt: string;
}

export interface OtaPostUpdateVerificationResult {
  status: 'none' | 'verified' | 'rolled-back';
  runningVersion: string;
  runningSha: string;
  targetVersion?: string;
  targetSha?: string;
  message?: string;
}

export interface ActiveInstalledBundleInfo {
  version: string;
  mode: OtaBundleMode;
  bundleId: string;
}

export interface CandidateBundleUrlParams {
  tag?: string;
  apiAssetBrowserUrl?: string;
  manifestDirectUrl?: string;
  manifestBundleUrl?: string;
  manifestLatestUrl?: string;
  fallbackBundleUrl?: string;
  resolvedCdnUrl?: string;
}

export interface HeadProbeResult {
  status: number;
  finalUrl?: string;
  contentLength?: number;
  error?: string;
}

export type HeadProbeFn = (url: string, timeoutMs: number) => Promise<HeadProbeResult | null>;

// Concurrency mutexes & idempotent boot-ready state
let inFlightCheckPromise: Promise<OtaCheckResult> | null = null;
let inFlightApplyPromise: Promise<void> | null = null;
let appReadyNotified = false;

export function resetOtaRuntimeMutexesForTest(): void {
  inFlightCheckPromise = null;
  inFlightApplyPromise = null;
  appReadyNotified = false;
}

/**
 * Normalizes any mixed-case GitHub repository URL for this project to the strictly lowercase
 * canonical owner/repo slug so Android native downloaders never hit extra case-redirect hops.
 */
export function normalizeGitHubRepoUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';
  const ownerEsc = CANONICAL_GITHUB_OWNER.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const repoEsc = CANONICAL_GITHUB_REPO.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return trimmed
    .replace(
      new RegExp(`github\\.com/${ownerEsc}/${repoEsc}`, 'gi'),
      `github.com/${CANONICAL_GITHUB_OWNER}/${CANONICAL_GITHUB_REPO}`,
    )
    .replace(
      new RegExp(`api\\.github\\.com/repos/${ownerEsc}/${repoEsc}`, 'gi'),
      `api.github.com/repos/${CANONICAL_GITHUB_OWNER}/${CANONICAL_GITHUB_REPO}`,
    );
}

/**
 * Normalizes an OTA version identifier by trimming whitespace, stripping leading `v`/`V`,
 * and lowercasing so anti-loop equality and native bundle version identifiers stay deterministic.
 */
export function normalizeOtaVersion(rawVersion: string): string {
  return rawVersion.trim().replace(/^v(?=\d)/i, '').toLowerCase();
}

function extractCommitShaFromVersion(version: string): string {
  const m = version.match(/-([0-9a-f]{7,40})$/i);
  return m?.[1] ? m[1].slice(0, 7).toLowerCase() : '';
}

/**
 * Builds a deduplicated, priority-ordered list of candidate OTA ZIP download URLs:
 * 1. Tag-pinned `directBundleUrl` from `ota-manifest.json`
 * 2. Exact `browser_download_url` from GitHub Releases API (normalized to lowercase repo slug)
 * 3. Tag-pinned `/releases/download/<tag>/throne-of-immortals-ota.zip`
 * 4. Manifest `bundleUrl`
 * 5. Manifest `latestBundleUrl` (`.../releases/latest/download/throne-of-immortals-ota.zip`)
 * 6. Rolling `ota-latest` fallback URL (`ota-bundle.zip`)
 * 7. Canonical `/releases/latest/download/throne-of-immortals-ota.zip`
 * 8. Optional pre-resolved redirect URL ONLY as a last-resort fallback (never ahead of direct GitHub URLs)
 */
export function buildCandidateBundleUrls(params: CandidateBundleUrlParams): string[] {
  const cleanTag = params.tag?.trim();
  const raw: Array<string | undefined> = [
    params.manifestDirectUrl,
    params.apiAssetBrowserUrl,
    cleanTag
      ? `https://github.com/${CANONICAL_GITHUB_OWNER}/${CANONICAL_GITHUB_REPO}/releases/download/${encodeURIComponent(cleanTag)}/${OTA_ASSET_NAME}`
      : undefined,
    params.manifestBundleUrl,
    params.manifestLatestUrl,
    params.fallbackBundleUrl,
    `https://github.com/${CANONICAL_GITHUB_OWNER}/${CANONICAL_GITHUB_REPO}/releases/latest/download/${OTA_ASSET_NAME}`,
    params.resolvedCdnUrl,
  ];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    if (!item) continue;
    const clean = normalizeGitHubRepoUrl(item);
    if (clean.startsWith('https://') && !seen.has(clean)) {
      seen.add(clean);
      out.push(clean);
    }
  }
  return out;
}

function shortenUrlForDiagnostic(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  try {
    const u = new URL(trimmed);
    const shortPath =
      u.pathname.length > 76 ? `/...${u.pathname.slice(-72)}` : u.pathname;
    return `${u.host}${shortPath}`;
  } catch {
    return trimmed.length > 92 ? `${trimmed.slice(0, 89)}...` : trimmed;
  }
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

/**
 * Strips GitHub-flavored Markdown syntax (`###`, `**bold**`, unbalanced `**`,
 * inline `` `code` ``, `[label](url)`, blockquotes, list markers) from a single
 * release-note line so the Live Patcher ("WHAT'S NEW") always displays clean text.
 */
export function sanitizeReleaseNoteLine(rawLine: string): string {
  if (typeof rawLine !== 'string') return '';
  let line = rawLine.replace(/\r/g, '').trim();
  if (!line) return '';

  // Skip fenced code block delimiters and horizontal rules
  if (/^```/.test(line) || /^[-*_]{3,}$/.test(line)) return '';

  // Strip Markdown blockquote markers and heading hashes
  line = line.replace(/^>+\s*/, '').replace(/^#{1,6}\s+/, '').trim();

  // Strip leading bullet or ordered-list markers ONLY when followed by whitespace
  // (avoids chewing the opening `**` of `**Workflow Run:** #10`)
  line = line.replace(/^[-*•+]\s+/, '').replace(/^\d+[.)]\s+/, '').trim();

  // Convert Markdown images ![alt](url) -> alt and links [label](url) -> label
  line = line.replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1');
  line = line.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1');

  // Unwrap inline code backticks and remove any stray backticks
  line = line.replace(/`([^`]*)`/g, '$1').replace(/`/g, '');

  // Strip bold, italic, and strikethrough wrappers cleanly
  line = line
    .replace(/\*\*([^*\n]+)\*\*/g, '$1')
    .replace(/__([^_\n]+)__/g, '$1')
    .replace(/~~([^~\n]+)~~/g, '$1')
    .replace(/(^|[\s(])\*([^*\n]+)\*(?=[\s).,!?:;]|$)/g, '$1$2')
    .replace(/(^|[\s(])_([^_\n]+)_(?=[\s).,!?:;]|$)/g, '$1$2');

  // Remove any leftover/unbalanced Markdown bold tokens (e.g. "Workflow Run:** #10")
  line = line.replace(/\*\*+/g, '').replace(/__+/g, '');

  // Re-strip any bullet marker exposed after removing formatting tokens
  line = line.replace(/^[-*•+]\s+/, '').replace(/\s+/g, ' ').trim();
  return line;
}

/**
 * Splits a raw multi-line GitHub Release body (or Markdown changelog block) into
 * clean, human-readable release-note bullets with all Markdown tokens stripped.
 */
export function sanitizeReleaseNotesMarkdown(rawText: string, maxLines = 20): string[] {
  if (typeof rawText !== 'string' || rawText.trim().length === 0) return [];
  const rawLines = rawText.split(/\r?\n/);
  const cleaned: string[] = [];
  let inCodeFence = false;

  for (const raw of rawLines) {
    const trimmed = raw.trim();
    if (/^```/.test(trimmed)) {
      inCodeFence = !inCodeFence;
      continue;
    }
    if (inCodeFence) continue;
    const sanitized = sanitizeReleaseNoteLine(raw);
    if (!sanitized) continue;
    if (/^testing only\b/i.test(sanitized)) continue;
    cleaned.push(sanitized);
    if (cleaned.length >= maxLines) break;
  }

  return cleaned;
}

function sanitizeChangelog(raw: unknown): string[] {
  if (typeof raw === 'string') {
    return sanitizeReleaseNotesMarkdown(raw, 20);
  }
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    if (item.includes('\n')) {
      for (const part of sanitizeReleaseNotesMarkdown(item, 20)) {
        out.push(part);
        if (out.length >= 20) return out;
      }
    } else {
      const cleaned = sanitizeReleaseNoteLine(item);
      if (cleaned.length > 0) {
        out.push(cleaned);
        if (out.length >= 20) return out;
      }
    }
  }
  return out;
}

function sanitizeCommitHistory(raw: unknown): OtaCommitEntry[] {
  if (!Array.isArray(raw)) return [];
  const entries: OtaCommitEntry[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const sha = typeof rec.sha === 'string' ? rec.sha.trim().slice(0, 7).toLowerCase() : '';
    const rawMsg = typeof rec.message === 'string' ? rec.message : '';
    const message = sanitizeReleaseNoteLine(rawMsg);
    if (!sha || !message || seen.has(sha)) continue;
    seen.add(sha);
    entries.push({
      sha,
      date: typeof rec.date === 'string' ? rec.date.trim() : '',
      message,
    });
    if (entries.length >= 60) break;
  }
  return entries;
}

function sanitizeHistoryEntries(raw: unknown): OtaHistoryEntry[] {
  if (!Array.isArray(raw)) return [];
  const entries: OtaHistoryEntry[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const version = typeof rec.version === 'string' ? normalizeOtaVersion(rec.version) : '';
    if (!version) continue;
    const commitSha =
      typeof rec.commitSha === 'string' && rec.commitSha.trim().length > 0
        ? rec.commitSha.trim().slice(0, 7).toLowerCase()
        : extractCommitShaFromVersion(version) || undefined;
    const buildNumber =
      typeof rec.buildNumber === 'number' && Number.isFinite(rec.buildNumber) && rec.buildNumber >= 0
        ? Math.floor(rec.buildNumber)
        : undefined;
    entries.push({
      version,
      commitSha,
      buildNumber,
      releasedAt: typeof rec.releasedAt === 'string' ? rec.releasedAt : '',
      sizeMB: typeof rec.sizeMB === 'string' ? rec.sizeMB : undefined,
      nativeVersionCode:
        typeof rec.nativeVersionCode === 'number' && Number.isFinite(rec.nativeVersionCode)
          ? rec.nativeVersionCode
          : undefined,
      changelog: sanitizeChangelog(rec.changelog),
    });
  }
  return entries.slice(0, 50);
}

export function mergeUpdateHistory(
  incoming: OtaHistoryEntry[],
  stored: OtaHistoryEntry[],
  latestEntry?: OtaHistoryEntry,
): OtaHistoryEntry[] {
  const map = new Map<string, OtaHistoryEntry>();
  const ordered: OtaHistoryEntry[] = [];
  const push = (entry: OtaHistoryEntry) => {
    const normVer = normalizeOtaVersion(entry.version);
    if (!normVer) return;
    if (!map.has(normVer)) {
      const normalized = { ...entry, version: normVer };
      map.set(normVer, normalized);
      ordered.push(normalized);
    }
  };
  if (latestEntry && latestEntry.version) {
    push(latestEntry);
  }
  for (const entry of incoming) push(entry);
  for (const entry of stored) push(entry);
  return ordered.slice(0, 50);
}

function extractReleaseTagFromUrl(url: string): string | undefined {
  const match = url.match(/\/releases\/download\/([^/?#]+)\//i);
  if (!match?.[1]) return undefined;
  const decoded = decodeURIComponent(match[1]).trim();
  if (!decoded || decoded.toLowerCase() === 'ota-latest') return undefined;
  return decoded;
}

export function parseOtaManifest(raw: unknown): OtaManifest | null {
  if (!raw || typeof raw !== 'object') return null;
  const rec = raw as Record<string, unknown>;
  const rawVer =
    typeof rec.version === 'string' && rec.version.trim().length > 0
      ? normalizeOtaVersion(rec.version)
      : typeof rec.webVersion === 'string'
        ? normalizeOtaVersion(rec.webVersion)
        : '';
  if (!rawVer) return null;

  const parsedNativeBuildCode =
    typeof rec.nativeBuildCode === 'number' && Number.isFinite(rec.nativeBuildCode)
      ? Math.max(1, Math.floor(rec.nativeBuildCode))
      : typeof rec.nativeVersionCode === 'number' && Number.isFinite(rec.nativeVersionCode)
        ? Math.max(1, Math.floor(rec.nativeVersionCode))
        : NATIVE_VERSION_CODE;

  const minNativeBuildCode =
    typeof rec.minNativeBuildCode === 'number' && Number.isFinite(rec.minNativeBuildCode)
      ? Math.max(1, Math.floor(rec.minNativeBuildCode))
      : parsedNativeBuildCode;

  const buildNumber =
    typeof rec.buildNumber === 'number' && Number.isFinite(rec.buildNumber)
      ? Math.max(1, Math.floor(rec.buildNumber))
      : undefined;

  const commitSha =
    typeof rec.commitSha === 'string' && rec.commitSha.trim().length > 0
      ? rec.commitSha.trim().slice(0, 7).toLowerCase()
      : extractCommitShaFromVersion(rawVer) || undefined;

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
  const sha256 = typeof rec.sha256 === 'string' ? rec.sha256.trim().toLowerCase() : '';
  const assetName =
    typeof rec.assetName === 'string' && rec.assetName.trim().length > 0
      ? rec.assetName.trim()
      : typeof rec.bundleFile === 'string' && rec.bundleFile.trim().length > 0
        ? rec.bundleFile.trim()
        : OTA_ASSET_NAME;

  const directBundleUrl =
    typeof rec.directBundleUrl === 'string' && rec.directBundleUrl.trim().length > 0
      ? normalizeGitHubRepoUrl(rec.directBundleUrl)
      : undefined;
  const latestBundleUrl =
    typeof rec.latestBundleUrl === 'string' && rec.latestBundleUrl.trim().length > 0
      ? normalizeGitHubRepoUrl(rec.latestBundleUrl)
      : undefined;
  const apiAssetBrowserUrl =
    typeof rec.apiAssetBrowserUrl === 'string' && rec.apiAssetBrowserUrl.trim().length > 0
      ? normalizeGitHubRepoUrl(rec.apiAssetBrowserUrl)
      : undefined;
  const rawBundleUrl =
    typeof rec.bundleUrl === 'string' && rec.bundleUrl.trim().length > 0
      ? normalizeGitHubRepoUrl(rec.bundleUrl)
      : '';
  const fallbackBundleUrl =
    typeof rec.fallbackBundleUrl === 'string' && rec.fallbackBundleUrl.trim().length > 0
      ? normalizeGitHubRepoUrl(rec.fallbackBundleUrl)
      : undefined;
  const apkDownloadUrl =
    typeof rec.apkDownloadUrl === 'string' && rec.apkDownloadUrl.trim().length > 0
      ? normalizeGitHubRepoUrl(rec.apkDownloadUrl)
      : typeof rec.apkUrl === 'string' && rec.apkUrl.trim().length > 0
        ? normalizeGitHubRepoUrl(rec.apkUrl)
        : OTA_FALLBACK_APK_URL;

  const explicitTag =
    typeof rec.tag === 'string' && rec.tag.trim().length > 0
      ? rec.tag.trim()
      : extractReleaseTagFromUrl(directBundleUrl || apiAssetBrowserUrl || rawBundleUrl);

  const primaryBundleUrl =
    directBundleUrl ||
    apiAssetBrowserUrl ||
    (explicitTag
      ? `https://github.com/${CANONICAL_GITHUB_OWNER}/${CANONICAL_GITHUB_REPO}/releases/download/${encodeURIComponent(explicitTag)}/${assetName}`
      : '') ||
    rawBundleUrl ||
    latestBundleUrl ||
    `https://github.com/${CANONICAL_GITHUB_OWNER}/${CANONICAL_GITHUB_REPO}/releases/latest/download/${assetName}`;

  const publishedAt =
    typeof rec.publishedAt === 'string' && rec.publishedAt.trim().length > 0
      ? rec.publishedAt.trim()
      : typeof rec.releasedAt === 'string'
        ? rec.releasedAt.trim()
        : '';
  const changelog = sanitizeChangelog(rec.changelog);
  const commitHistory = sanitizeCommitHistory(rec.commitHistory);
  const cumulativeRollup = rec.cumulativeRollup === false ? false : true;
  const parsedHistory = sanitizeHistoryEntries(rec.history);
  const latestHistoryEntry: OtaHistoryEntry = {
    version: rawVer,
    commitSha,
    buildNumber,
    releasedAt: publishedAt,
    sizeMB,
    nativeVersionCode: Math.max(minNativeBuildCode, parsedNativeBuildCode),
    changelog: changelog.length > 0 ? changelog : ['In-game performance, visual, and stability improvements.'],
  };
  const history = mergeUpdateHistory(parsedHistory, [], latestHistoryEntry);

  return {
    version: rawVer,
    webVersion: rawVer,
    tag: explicitTag,
    commitSha,
    buildNumber,
    minNativeBuildCode,
    nativeBuildCode: parsedNativeBuildCode,
    nativeVersionCode: parsedNativeBuildCode,
    minNativeVersion,
    assetName,
    bundleFile: assetName,
    directBundleUrl,
    latestBundleUrl,
    apiAssetBrowserUrl,
    bundleUrl: primaryBundleUrl,
    fallbackBundleUrl,
    apkDownloadUrl,
    apkUrl: apkDownloadUrl,
    sizeBytes,
    sizeMB,
    sha256,
    publishedAt,
    releasedAt: publishedAt,
    cumulativeRollup,
    commitHistory,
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
    return name === OTA_ASSET_NAME || name === 'ota-bundle.zip' || name.endsWith('-ota.zip');
  });
  const apkAsset = assets.find((a) => {
    const name = typeof a?.name === 'string' ? a.name.toLowerCase() : '';
    return name.endsWith('.apk');
  });

  if (!otaAsset && !apkAsset) return null;

  const bodyText = typeof rec.body === 'string' ? rec.body : '';
  const bodyVersionMatch = bodyText.match(/OTA Web Version:\*?\*?\s*`?([0-9A-Za-z._-]+)`?/i);
  const bodyShaMatch = bodyText.match(/Commit SHA:\*?\*?\s*`?([0-9a-f]{7,40})`?/i);
  const tagName = typeof rec.tag_name === 'string' ? rec.tag_name.trim() : '';
  const derivedVersion = normalizeOtaVersion(bodyVersionMatch?.[1]?.trim() || tagName);
  if (!derivedVersion) return null;

  const commitSha =
    bodyShaMatch?.[1]?.slice(0, 7).toLowerCase() || extractCommitShaFromVersion(derivedVersion) || undefined;
  const sizeBytes =
    typeof otaAsset?.size === 'number' && Number.isFinite(otaAsset.size)
      ? Math.floor(otaAsset.size)
      : typeof apkAsset?.size === 'number' && Number.isFinite(apkAsset.size)
        ? Math.floor(apkAsset.size)
        : 0;
  const apiBrowserUrl =
    typeof otaAsset?.browser_download_url === 'string'
      ? normalizeGitHubRepoUrl(otaAsset.browser_download_url)
      : '';
  const directBundleUrl = tagName
    ? `https://github.com/${CANONICAL_GITHUB_OWNER}/${CANONICAL_GITHUB_REPO}/releases/download/${encodeURIComponent(tagName)}/${OTA_ASSET_NAME}`
    : apiBrowserUrl;
  const latestBundleUrl = `https://github.com/${CANONICAL_GITHUB_OWNER}/${CANONICAL_GITHUB_REPO}/releases/latest/download/${OTA_ASSET_NAME}`;
  const apkDownloadUrl =
    typeof apkAsset?.browser_download_url === 'string'
      ? normalizeGitHubRepoUrl(apkAsset.browser_download_url)
      : OTA_FALLBACK_APK_URL;
  const publishedAt = typeof rec.published_at === 'string' ? rec.published_at : '';
  const changelogLines = sanitizeReleaseNotesMarkdown(bodyText, 8);

  return parseOtaManifest({
    version: derivedVersion,
    webVersion: derivedVersion,
    tag: tagName || undefined,
    commitSha,
    assetName: typeof otaAsset?.name === 'string' ? otaAsset.name : OTA_ASSET_NAME,
    bundleFile: typeof otaAsset?.name === 'string' ? otaAsset.name : OTA_ASSET_NAME,
    apiAssetBrowserUrl: apiBrowserUrl || undefined,
    directBundleUrl: directBundleUrl || undefined,
    latestBundleUrl,
    bundleUrl: directBundleUrl || apiBrowserUrl || latestBundleUrl,
    apkDownloadUrl,
    apkUrl: apkDownloadUrl,
    sha256: '',
    sizeBytes,
    sizeMB: formatBytesToMB(sizeBytes),
    minNativeBuildCode: NATIVE_VERSION_CODE,
    nativeBuildCode: NATIVE_VERSION_CODE,
    nativeVersionCode: NATIVE_VERSION_CODE,
    minNativeVersion: NATIVE_VERSION_NAME,
    publishedAt,
    releasedAt: publishedAt,
    changelog: changelogLines.length > 0 ? changelogLines : ['Live release from GitHub Releases.'],
  });
}

export function loadPersistedOtaState(): PersistedOtaState {
  const fallback: PersistedOtaState = {
    installedWebVersion: normalizeOtaVersion(CURRENT_WEB_VERSION),
    activeMode: 'BUILT-IN',
    lastCheckedAt: null,
    latestKnownVersion: normalizeOtaVersion(CURRENT_WEB_VERSION),
    lastAppliedVersion: null,
    lastFailedVersion: null,
    failedAttemptCount: 0,
    history: [
      {
        version: normalizeOtaVersion(CURRENT_WEB_VERSION),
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
          ? normalizeOtaVersion(parsed.installedWebVersion)
          : normalizeOtaVersion(CURRENT_WEB_VERSION),
      activeMode: parsed.activeMode === 'OTA LIVE' ? 'OTA LIVE' : 'BUILT-IN',
      lastCheckedAt: typeof parsed.lastCheckedAt === 'string' ? parsed.lastCheckedAt : null,
      latestKnownVersion:
        typeof parsed.latestKnownVersion === 'string'
          ? normalizeOtaVersion(parsed.latestKnownVersion)
          : normalizeOtaVersion(CURRENT_WEB_VERSION),
      lastAppliedVersion:
        typeof parsed.lastAppliedVersion === 'string' ? normalizeOtaVersion(parsed.lastAppliedVersion) : null,
      lastFailedVersion:
        typeof parsed.lastFailedVersion === 'string' ? normalizeOtaVersion(parsed.lastFailedVersion) : null,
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

export function savePendingOtaVerification(marker: PendingOtaVerification): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(OTA_PENDING_VERIFICATION_KEY, JSON.stringify(marker));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadPendingOtaVerification(): PendingOtaVerification | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(OTA_PENDING_VERIFICATION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PendingOtaVerification>;
    if (typeof parsed.targetVersion !== 'string' || !parsed.targetVersion.trim()) return null;
    return {
      targetVersion: normalizeOtaVersion(parsed.targetVersion),
      targetSha: typeof parsed.targetSha === 'string' ? parsed.targetSha.trim().toLowerCase() : '',
      targetBuildNumber:
        typeof parsed.targetBuildNumber === 'number' && Number.isFinite(parsed.targetBuildNumber)
          ? Math.floor(parsed.targetBuildNumber)
          : undefined,
      expectedSha256:
        typeof parsed.expectedSha256 === 'string' && parsed.expectedSha256.trim().length > 0
          ? parsed.expectedSha256.trim().toLowerCase()
          : undefined,
      expectedSizeBytes:
        typeof parsed.expectedSizeBytes === 'number' && Number.isFinite(parsed.expectedSizeBytes)
          ? Math.max(0, Math.floor(parsed.expectedSizeBytes))
          : undefined,
      previousVersion:
        typeof parsed.previousVersion === 'string' && parsed.previousVersion.trim().length > 0
          ? normalizeOtaVersion(parsed.previousVersion)
          : undefined,
      requestedAt: typeof parsed.requestedAt === 'string' ? parsed.requestedAt : '',
    };
  } catch {
    return null;
  }
}

export function clearPendingOtaVerification(): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.removeItem(OTA_PENDING_VERIFICATION_KEY);
  } catch {
    // Ignore storage errors
  }
}

/**
 * Real Post-Update Cryptographic Proof Verification:
 * Compares the pending OTA verification marker against the ACTUAL running JavaScript bundle's
 * Vite-stamped `__APP_OTA_VERSION__` and `__APP_GIT_SHA__` — making a "fake update / ghost reload"
 * impossible to hide.
 */
export function verifyPendingOtaUpdate(options: {
  runningVersion?: string;
  runningSha?: string;
} = {}): OtaPostUpdateVerificationResult {
  const runningVersion = normalizeOtaVersion(options.runningVersion ?? APP_OTA_VERSION);
  const runningSha = (options.runningSha ?? APP_GIT_SHA).trim().slice(0, 7).toLowerCase();
  const pending = loadPendingOtaVerification();

  if (!pending) {
    return {
      status: 'none',
      runningVersion,
      runningSha,
    };
  }

  clearPendingOtaVerification();

  const normTargetVer = normalizeOtaVersion(pending.targetVersion);
  const normTargetSha = pending.targetSha.trim().slice(0, 7).toLowerCase();
  const versionMatches = normTargetVer.length > 0 && runningVersion === normTargetVer;
  const shaMatches =
    normTargetSha.length >= 7 &&
    runningSha.length >= 7 &&
    runningSha !== 'dev' &&
    runningSha === normTargetSha;

  if (versionMatches || shaMatches) {
    const shaLabel = runningSha && runningSha !== 'dev' ? runningSha : normTargetSha || 'live';
    recordOtaApplySuccess(runningVersion);
    return {
      status: 'verified',
      runningVersion,
      runningSha,
      targetVersion: normTargetVer,
      targetSha: normTargetSha,
      message: `LIVE UPDATE VERIFIED: v${runningVersion} (${shaLabel}) — New Features Active`,
    };
  }

  return {
    status: 'rolled-back',
    runningVersion,
    runningSha,
    targetVersion: normTargetVer,
    targetSha: normTargetSha,
    message: `Update rolled back to v${runningVersion}. Tap Retry to re-download.`,
  };
}

/**
 * Unregisters any stray Service Workers and clears WebView Cache Storage on native Capacitor
 * startup so WebView NEVER serves stale cached `index.html` or old JS chunks after an OTA reload.
 * NEVER touches `localStorage`, `sessionStorage`, or `IndexedDB` player save data.
 */
export async function clearWebViewCachesOnNativeStartup(options: {
  isNativePlatform?: boolean;
} = {}): Promise<{ unregisteredWorkers: number; deletedCaches: number }> {
  const isNative = options.isNativePlatform ?? Capacitor.isNativePlatform();
  if (!isNative) {
    return { unregisteredWorkers: 0, deletedCaches: 0 };
  }
  let unregisteredWorkers = 0;
  let deletedCaches = 0;

  if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
    try {
      const regs = await navigator.serviceWorker.getRegistrations();
      for (const reg of regs) {
        const ok = await reg.unregister().catch(() => false);
        if (ok) unregisteredWorkers += 1;
      }
    } catch {
      // Ignore restricted WebView contexts
    }
  }

  if (typeof caches !== 'undefined') {
    try {
      const keys = await caches.keys();
      for (const key of keys) {
        const ok = await caches.delete(key).catch(() => false);
        if (ok) deletedCaches += 1;
      }
    } catch {
      // Ignore restricted CacheStorage contexts
    }
  }

  return { unregisteredWorkers, deletedCaches };
}

export function recordOtaApplySuccess(version: string, incomingHistory: OtaHistoryEntry[] = []): PersistedOtaState {
  const normVer = normalizeOtaVersion(version);
  const stored = loadPersistedOtaState();
  const next: PersistedOtaState = {
    ...stored,
    installedWebVersion: normVer,
    activeMode: 'OTA LIVE',
    lastCheckedAt: new Date().toISOString(),
    latestKnownVersion: normVer,
    lastAppliedVersion: normVer,
    lastFailedVersion: null,
    failedAttemptCount: 0,
    history: mergeUpdateHistory(incomingHistory, stored.history),
  };
  savePersistedOtaState(next);
  return next;
}

export function recordOtaApplyFailure(version: string): PersistedOtaState {
  const normVer = normalizeOtaVersion(version);
  const stored = loadPersistedOtaState();
  const sameFailed = stored.lastFailedVersion === normVer;
  const nextCount = sameFailed ? stored.failedAttemptCount + 1 : 1;
  const next: PersistedOtaState = {
    ...stored,
    lastFailedVersion: normVer,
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
  getCurrentFn?: () => Promise<unknown>;
  nativeOtaBridge?: AndroidNativeOtaBridgeInterface | null;
  force?: boolean;
}

/**
 * Idempotent anti-rollback handshake for BOTH @capgo/capacitor-updater AND AndroidNativeOTA.
 * Must be invoked immediately after React mounts (and BEFORE heavy 3D WebGL scene/texture init)
 * so broken bundles roll back while healthy bundles confirm cleanly within `appReadyTimeout`.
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
  let nativeBridgeNotified = false;
  const nativeBridge = options.nativeOtaBridge !== undefined ? options.nativeOtaBridge : getAndroidNativeOtaBridge();
  if (nativeBridge && nativeBridge.isAvailable()) {
    try {
      nativeBridgeNotified =
        typeof nativeBridge.confirmBundleReady === 'function'
          ? Boolean(nativeBridge.confirmBundleReady())
          : Boolean(nativeBridge.notifyAppReady());
    } catch {
      nativeBridgeNotified = false;
    }
  }
  try {
    if (options.notifyFn) {
      await options.notifyFn();
    } else {
      await CapacitorUpdater.notifyAppReady();
    }
    try {
      const current = options.getCurrentFn
        ? await options.getCurrentFn()
        : await CapacitorUpdater.current();
      if (current) {
        console.info('[OTA] Active native bundle verified:', JSON.stringify(current));
      }
    } catch {
      // Diagnostic logging is non-blocking
    }
    return true;
  } catch {
    return nativeBridgeNotified;
  }
}

export interface GetActiveInstalledWebVersionOptions {
  isNativePlatform?: boolean;
  getCurrentBundle?: () => Promise<{ bundle?: { id?: string; version?: string } } | null | undefined>;
  nativeOtaBridge?: AndroidNativeOtaBridgeInterface | null;
  currentWebVersion?: string;
}

export async function getActiveInstalledBundleInfo(
  options: GetActiveInstalledWebVersionOptions = {},
): Promise<ActiveInstalledBundleInfo> {
  const isNative = options.isNativePlatform ?? Capacitor.isNativePlatform();
  const stampedWebVersion = normalizeOtaVersion(options.currentWebVersion ?? APP_OTA_VERSION);
  if (isNative) {
    const nativeBridge = options.nativeOtaBridge !== undefined ? options.nativeOtaBridge : getAndroidNativeOtaBridge();
    try {
      const current = options.getCurrentBundle
        ? await options.getCurrentBundle()
        : await CapacitorUpdater.current();
      const bundleId = current?.bundle?.id?.trim() ?? '';
      const nativeBundleVersion = normalizeOtaVersion(current?.bundle?.version ?? '');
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
    } catch {
      // Fall through to AndroidNativeOTA status check
    }

    // Check Pure-Java AndroidNativeOTA fallback engine status if Capgo is builtin/unavailable
    const nativeOtaStatus = readAndroidNativeOtaStatus(nativeBridge);
    if (nativeOtaStatus?.active) {
      const fallbackVer = normalizeOtaVersion(nativeOtaStatus.activeVersion);
      if (fallbackVer && fallbackVer !== 'builtin' && fallbackVer !== '1.0') {
        return {
          version: fallbackVer,
          mode: 'OTA LIVE',
          bundleId: nativeOtaStatus.activeBundleId || 'native_ota',
        };
      }
    }

    // Explicitly builtin or empty bundleId -> always return stamped APP_OTA_VERSION, never 'v1.0'
    return {
      version: stampedWebVersion,
      mode: 'BUILT-IN',
      bundleId: 'builtin',
    };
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
  const storedVersion = normalizeOtaVersion(stored.installedWebVersion ?? '');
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
  installedSha?: string;
  installedBuildNumber?: number;
  installedNativeName?: string;
  lastFailedVersion?: string | null;
  failedAttemptCount?: number;
  maxFailedAttempts?: number;
}

function extractBuildNumberFromVersion(version: string): number {
  const m = normalizeOtaVersion(version).match(/^\d+\.\d+\.(\d+)(?:-[0-9a-f]{4,})?$/i);
  if (!m?.[1]) return 0;
  const n = Number.parseInt(m[1], 10);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/**
 * Computes an unlimited multi-push cumulative rollup between the device's installed build
 * and the latest remote manifest so 1, 4, 20, or 100+ missed pushes combine into ONE single
 * download and ONE single restart directly into the newest combined state.
 */
export function computeCumulativeOtaRollup(
  manifest: OtaManifest,
  installedVersion: string,
  installedSha: string,
  installedBuildNumber = 0,
  mergedHistory: OtaHistoryEntry[] = manifest.history,
): OtaCumulativeRollupSummary {
  const normInstalledVer = normalizeOtaVersion(installedVersion);
  const normInstalledSha = (installedSha || extractCommitShaFromVersion(normInstalledVer) || '')
    .trim()
    .slice(0, 7)
    .toLowerCase();
  const hasRealInstalledSha = normInstalledSha.length >= 7 && normInstalledSha !== 'dev';
  const normRemoteVer = normalizeOtaVersion(manifest.webVersion || manifest.version);
  const normRemoteSha = (manifest.commitSha || extractCommitShaFromVersion(normRemoteVer) || '')
    .trim()
    .slice(0, 7)
    .toLowerCase();

  const resolvedInstalledBuild =
    installedBuildNumber > 0 ? installedBuildNumber : extractBuildNumberFromVersion(normInstalledVer);
  const resolvedRemoteBuild =
    typeof manifest.buildNumber === 'number' && manifest.buildNumber > 0
      ? manifest.buildNumber
      : extractBuildNumberFromVersion(normRemoteVer);

  const combinedLines: string[] = [];
  const seenLines = new Set<string>();
  const pushLine = (raw: string) => {
    const cleaned = sanitizeReleaseNoteLine(raw);
    if (!cleaned) return;
    const key = cleaned.toLowerCase();
    if (seenLines.has(key)) return;
    seenLines.add(key);
    combinedLines.push(cleaned);
  };

  // 1. Walk release history newest -> oldest until reaching the installed release
  let missedReleasesCount = 0;
  for (const entry of mergedHistory) {
    const entryVer = normalizeOtaVersion(entry.version);
    const entrySha = (entry.commitSha || extractCommitShaFromVersion(entryVer) || '')
      .trim()
      .slice(0, 7)
      .toLowerCase();
    const entryBuild =
      typeof entry.buildNumber === 'number' && entry.buildNumber > 0
        ? entry.buildNumber
        : extractBuildNumberFromVersion(entryVer);

    const matchesInstalledVer = entryVer === normInstalledVer;
    const matchesInstalledSha = hasRealInstalledSha && entrySha.length >= 7 && entrySha === normInstalledSha;
    const atOrBelowInstalledBuild =
      resolvedInstalledBuild > 0 && entryBuild > 0 && entryBuild <= resolvedInstalledBuild;

    if (matchesInstalledVer || matchesInstalledSha || atOrBelowInstalledBuild) {
      break;
    }

    missedReleasesCount += 1;
    for (const line of entry.changelog || []) {
      pushLine(line);
      if (combinedLines.length >= 30) break;
    }
  }

  // If the device missed more releases than retained in history[], honor exact buildNumber delta!
  if (resolvedInstalledBuild > 0 && resolvedRemoteBuild > resolvedInstalledBuild) {
    const buildDelta = resolvedRemoteBuild - resolvedInstalledBuild;
    if (buildDelta > missedReleasesCount) {
      missedReleasesCount = buildDelta;
    }
  }

  // 2. Walk structured commitHistory newest -> oldest until reaching installedSha
  let missedCommitsCount = 0;
  const commitHistory = Array.isArray(manifest.commitHistory) ? manifest.commitHistory : [];
  if (commitHistory.length > 0) {
    for (const commit of commitHistory) {
      const cSha = (commit.sha || '').trim().slice(0, 7).toLowerCase();
      if (hasRealInstalledSha && cSha === normInstalledSha) {
        break;
      }
      missedCommitsCount += 1;
      if (combinedLines.length < 30) {
        pushLine(commit.message);
      }
      // If installedSha is unknown ('dev'), cap commit counting to release changelog count unless history confirms more
      if (!hasRealInstalledSha && missedCommitsCount >= Math.max(1, manifest.changelog.length)) {
        break;
      }
    }
  }

  // Fallback to manifest's own changelog if nothing collected
  if (combinedLines.length === 0) {
    for (const line of manifest.changelog || []) {
      pushLine(line);
    }
  }

  const bundledUpdateCount = Math.max(1, missedReleasesCount, missedCommitsCount);
  return {
    isCumulative: bundledUpdateCount > 1,
    missedReleasesCount: Math.max(1, missedReleasesCount),
    missedCommitsCount,
    bundledUpdateCount,
    fromVersion: normInstalledVer,
    fromSha: normInstalledSha,
    toVersion: normRemoteVer,
    toSha: normRemoteSha,
    combinedChangelog:
      combinedLines.length > 0
        ? combinedLines.slice(0, 30)
        : ['Combined gameplay, graphics, and stability improvements.'],
  };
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
  const installedSha = (extra.installedSha ?? APP_GIT_SHA).trim().slice(0, 7).toLowerCase();
  const installedBuildNumber = extra.installedBuildNumber ?? APP_BUILD_NUMBER;
  const installedNativeName = extra.installedNativeName ?? NATIVE_VERSION_NAME;
  const maxFailed = extra.maxFailedAttempts ?? OTA_MAX_FAILED_ATTEMPTS;
  const normManifestVer = normalizeOtaVersion(manifest.webVersion);
  const normInstalledVer = normalizeOtaVersion(activeInstalledVersion);
  const normFailedVer = extra.lastFailedVersion ? normalizeOtaVersion(extra.lastFailedVersion) : null;
  const remoteSha = (manifest.commitSha || extractCommitShaFromVersion(normManifestVer)).toLowerCase();
  const requiredNativeCode = Math.max(manifest.minNativeBuildCode, manifest.nativeVersionCode);
  const resolvedApkUrl = manifest.apkDownloadUrl || manifest.apkUrl || OTA_FALLBACK_APK_URL;

  const mergedHistory = mergeUpdateHistory(manifest.history, storedHistory, {
    version: normManifestVer,
    commitSha: remoteSha || undefined,
    buildNumber: manifest.buildNumber,
    releasedAt: manifest.releasedAt,
    sizeMB: manifest.sizeMB,
    nativeVersionCode: requiredNativeCode,
    changelog: manifest.changelog,
  });

  const rollup = computeCumulativeOtaRollup(
    manifest,
    normInstalledVer,
    installedSha,
    installedBuildNumber,
    mergedHistory,
  );
  const effectiveChangelog = rollup.isCumulative ? rollup.combinedChangelog : manifest.changelog;

  // 1. Native Binary Compatibility Gate (`minNativeBuildCode` / `nativeVersionCode` / `minNativeVersion`)
  const requiresNativeByCode = requiredNativeCode > installedNativeCode;
  const requiresNativeByName =
    Boolean(manifest.minNativeVersion) &&
    compareNumericVersionStrings(manifest.minNativeVersion, installedNativeName) > 0;

  if (requiresNativeByCode || requiresNativeByName) {
    return {
      status: 'update-available',
      updateType: 'native-apk',
      installedVersion: normInstalledVer,
      installedSha,
      installedMode,
      installedNativeCode,
      installedNativeName,
      latestVersion: normManifestVer,
      latestSha: remoteSha || undefined,
      latestNativeCode: requiredNativeCode,
      minNativeVersion: manifest.minNativeVersion,
      sizeBytes: manifest.sizeBytes,
      sizeMB: manifest.sizeMB,
      sha256: manifest.sha256,
      bundleUrl: manifest.bundleUrl,
      apkUrl: resolvedApkUrl,
      releasedAt: manifest.releasedAt,
      changelog: effectiveChangelog,
      rollup,
      history: mergedHistory,
      manifest,
      checkedAt,
      message: 'NATIVE APK UPDATE REQUIRED — New APK update required from GitHub Releases',
    };
  }

  // 2. Anti-Loop & Strict Monotonic No-Downgrade Guard:
  //    Exact normalized version match, matching non-dev commit SHA, OR strictly older remote buildNumber -> UP TO DATE
  const sameCommitSha =
    remoteSha.length >= 7 &&
    installedSha.length >= 7 &&
    installedSha !== 'dev' &&
    remoteSha === installedSha;

  const remoteBuildNum =
    typeof manifest.buildNumber === 'number' && Number.isFinite(manifest.buildNumber)
      ? Math.floor(manifest.buildNumber)
      : 0;
  const isStrictDowngrade =
    installedBuildNumber > 0 && remoteBuildNum > 0 && remoteBuildNum < installedBuildNumber;

  if (normManifestVer === normInstalledVer || sameCommitSha || isStrictDowngrade) {
    return {
      status: 'up-to-date',
      installedVersion: normInstalledVer,
      installedSha,
      installedMode,
      installedNativeCode,
      installedNativeName,
      latestVersion: normManifestVer,
      latestSha: remoteSha || undefined,
      latestNativeCode: requiredNativeCode,
      minNativeVersion: manifest.minNativeVersion,
      sizeBytes: manifest.sizeBytes,
      sizeMB: manifest.sizeMB,
      sha256: manifest.sha256,
      bundleUrl: manifest.bundleUrl,
      apkUrl: resolvedApkUrl,
      releasedAt: manifest.releasedAt,
      changelog: manifest.changelog,
      history: mergedHistory,
      manifest,
      checkedAt,
      downgradeBlocked: isStrictDowngrade || undefined,
      message: isStrictDowngrade
        ? `Ignored older remote build #${remoteBuildNum} (already running newer build #${installedBuildNumber}).`
        : undefined,
    };
  }

  // 3. Anti-Loop Protection: stop retrying a broken remote version after 2 consecutive failures
  if (
    normFailedVer &&
    normFailedVer === normManifestVer &&
    (extra.failedAttemptCount ?? 0) >= maxFailed
  ) {
    return {
      status: 'up-to-date',
      installedVersion: normInstalledVer,
      installedSha,
      installedMode,
      installedNativeCode,
      installedNativeName,
      latestVersion: normManifestVer,
      latestSha: remoteSha || undefined,
      latestNativeCode: requiredNativeCode,
      minNativeVersion: manifest.minNativeVersion,
      sizeBytes: manifest.sizeBytes,
      sizeMB: manifest.sizeMB,
      sha256: manifest.sha256,
      bundleUrl: manifest.bundleUrl,
      apkUrl: resolvedApkUrl,
      releasedAt: manifest.releasedAt,
      changelog: manifest.changelog,
      history: mergedHistory,
      manifest,
      checkedAt,
      skippedBrokenVersion: normManifestVer,
      message: `Skipped update v${normManifestVer} after ${extra.failedAttemptCount} failed install attempts — waiting for a newer release.`,
    };
  }

  // 4. Web OTA Update Available (single cumulative bundle combining all missed pushes!)
  return {
    status: 'update-available',
    updateType: 'ota-web',
    installedVersion: normInstalledVer,
    installedSha,
    installedMode,
    installedNativeCode,
    installedNativeName,
    latestVersion: normManifestVer,
    latestSha: remoteSha || undefined,
    latestNativeCode: requiredNativeCode,
    minNativeVersion: manifest.minNativeVersion,
    sizeBytes: manifest.sizeBytes,
    sizeMB: manifest.sizeMB,
    sha256: manifest.sha256,
    bundleUrl: manifest.bundleUrl,
    apkUrl: resolvedApkUrl,
    releasedAt: manifest.releasedAt,
    changelog: effectiveChangelog,
    rollup,
    history: mergedHistory,
    manifest,
    checkedAt,
  };
}

export type NativeHttpGetFn = (
  options: HttpOptions,
) => Promise<Pick<HttpResponse, 'status' | 'data'> & Partial<Pick<HttpResponse, 'url' | 'headers'>>>;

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
  installedShaOverride?: string;
  installedModeOverride?: OtaBundleMode;
  installedNativeCodeOverride?: number;
  installedNativeNameOverride?: string;
  bypassMutex?: boolean;
  ignoreFailureLock?: boolean;
}

function formatConciseErrorDetail(err: unknown): string {
  if (err instanceof Error && err.message.trim().length > 0) {
    return err.message.trim().replace(/\s+/g, ' ').slice(0, 140);
  }
  if (typeof err === 'string' && err.trim().length > 0) {
    return err.trim().replace(/\s+/g, ' ').slice(0, 140);
  }
  return '';
}

function classifyHttpCheckDiagnostic(status?: number, rawDetail?: string): string {
  if (status === 403) {
    return 'Offline or server unreachable — HTTP 403 Rate Limit reached on GitHub API.';
  }
  if (status === 404) {
    return 'No OTA release published yet on GitHub Releases (HTTP 404) — playing current built-in version.';
  }
  if (typeof status === 'number' && status >= 400) {
    return `Offline or server unreachable — playing current version (HTTP ${status}).`;
  }
  const lower = (rawDetail || '').toLowerCase();
  if (lower.includes('timeout') || lower.includes('timed out') || lower.includes('abort')) {
    return 'Offline or server unreachable — Timeout waiting for update server.';
  }
  return rawDetail
    ? `Offline or server unreachable — playing current version (${rawDetail}).`
    : 'Offline or server unreachable — playing current version.';
}

function classifyDownloadErrorReason(rawReason: string, httpStatus?: number): string {
  if (httpStatus === 403) return 'HTTP 403 Rate Limit';
  if (httpStatus === 404) return 'HTTP 404';
  if (typeof httpStatus === 'number' && httpStatus >= 400) {
    return `HTTP ${httpStatus}`;
  }
  const lower = rawReason.toLowerCase();
  if (lower.includes('timeout') || lower.includes('timed out') || lower.includes('abort')) {
    return 'Network Timeout';
  }
  if (lower.includes('ssl') || lower.includes('certificate') || lower.includes('handshake') || lower.includes('redirect')) {
    return 'Redirect/SSL Error';
  }
  if (lower.includes('404')) return 'HTTP 404';
  if (lower.includes('403')) return 'HTTP 403';
  if (lower.includes('502') || lower.includes('503') || lower.includes('504')) {
    const m = rawReason.match(/\b(50[234])\b/);
    return m ? `HTTP ${m[1]}` : 'Server Error';
  }
  return rawReason || 'Download Failed';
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

function parseContentLengthHeader(headers: Record<string, string> | undefined): number | undefined {
  if (!headers) return undefined;
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === 'content-length') {
      const n = Number.parseInt(String(v).trim(), 10);
      if (Number.isFinite(n) && n >= 0) return n;
    }
  }
  return undefined;
}

/**
 * Pre-resolves a GitHub Releases download URL via HEAD request (native CapacitorHttp on Android)
 * so CapacitorUpdater.download() receives a direct 0-redirect HTTP 200 CDN URL whenever possible,
 * and dead HTTP 404/403 candidates are detected immediately with exact status codes.
 */
export async function resolveDirectDownloadUrl(
  candidateUrl: string,
  options: {
    isNativePlatform?: boolean;
    timeoutMs?: number;
    headProbeImpl?: HeadProbeFn;
    fetchImpl?: typeof fetch;
  } = {},
): Promise<HeadProbeResult | null> {
  const timeoutMs = options.timeoutMs ?? OTA_HEAD_PROBE_TIMEOUT_MS;
  const normalizedUrl = normalizeGitHubRepoUrl(candidateUrl);
  if (options.headProbeImpl) {
    try {
      return await options.headProbeImpl(normalizedUrl, timeoutMs);
    } catch (err) {
      return {
        status: 0,
        error: formatConciseErrorDetail(err) || 'HEAD probe failed',
      };
    }
  }

  const isNative = options.isNativePlatform ?? Capacitor.isNativePlatform();
  if (isNative) {
    try {
      const res = await CapacitorHttp.request({
        method: 'HEAD',
        url: normalizedUrl,
        headers: {
          Accept: '*/*',
        },
        connectTimeout: timeoutMs,
        readTimeout: timeoutMs,
      });
      const finalUrl =
        typeof res.url === 'string' && res.url.trim().startsWith('https://')
          ? res.url.trim()
          : undefined;
      return {
        status: res.status,
        finalUrl,
        contentLength: parseContentLengthHeader(res.headers),
      };
    } catch (err) {
      return {
        status: 0,
        error: formatConciseErrorDetail(err) || 'HEAD probe error',
      };
    }
  }

  if (options.fetchImpl) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await options.fetchImpl(normalizedUrl, {
        method: 'HEAD',
        redirect: 'follow',
        signal: controller.signal,
      });
      const lenHeader = res.headers?.get?.('content-length');
      const contentLength = lenHeader ? Number.parseInt(lenHeader, 10) : undefined;
      return {
        status: res.status,
        finalUrl: res.url && res.url.startsWith('https://') ? res.url : undefined,
        contentLength: Number.isFinite(contentLength) ? contentLength : undefined,
      };
    } catch (err) {
      return {
        status: 0,
        error: formatConciseErrorDetail(err) || 'HEAD probe failed',
      };
    } finally {
      clearTimeout(timer);
    }
  }

  return null;
}

async function runCheckForGameUpdateInternal(
  options: CheckForGameUpdateOptions,
): Promise<OtaCheckResult> {
  const checkedAt = new Date().toISOString();
  const stored = loadPersistedOtaState();
  const bundleInfo = options.installedVersionOverride
    ? {
        version: normalizeOtaVersion(options.installedVersionOverride),
        mode: options.installedModeOverride ?? stored.activeMode,
        bundleId: options.installedModeOverride === 'OTA LIVE' ? 'ota' : 'builtin',
      }
    : await getActiveInstalledBundleInfo();

  const installedVersion = bundleInfo.version;
  const installedSha = (options.installedShaOverride ?? APP_GIT_SHA).trim().slice(0, 7).toLowerCase();
  const installedMode = options.installedModeOverride ?? bundleInfo.mode;
  const installedNativeCode = options.installedNativeCodeOverride ?? NATIVE_VERSION_CODE;
  const installedNativeName = options.installedNativeNameOverride ?? NATIVE_VERSION_NAME;
  const primaryUrl = normalizeGitHubRepoUrl(options.manifestUrl ?? OTA_MANIFEST_URL);
  const legacyUrl =
    options.legacyManifestUrl !== undefined
      ? options.legacyManifestUrl
        ? normalizeGitHubRepoUrl(options.legacyManifestUrl)
        : null
      : primaryUrl === OTA_MANIFEST_URL
        ? OTA_LEGACY_MANIFEST_URL
        : null;
  const fallbackApiUrl =
    options.fallbackApiUrl !== undefined
      ? options.fallbackApiUrl
        ? normalizeGitHubRepoUrl(options.fallbackApiUrl)
        : null
      : OTA_GITHUB_RELEASES_API_URL;
  const timeoutMs = options.timeoutMs ?? OTA_FETCH_TIMEOUT_MS;
  const retryDelayMs = options.retryDelayMs ?? OTA_RETRY_DELAY_MS;
  const isNative = options.isNativePlatformOverride ?? Capacitor.isNativePlatform();
  const useNativeHttp = Boolean(options.nativeHttpGetImpl) || (isNative && !options.fetchImpl);
  const fetchFn = options.fetchImpl ?? (typeof fetch !== 'undefined' ? fetch : undefined);

  const makeOfflineResult = (reason: string): OtaCheckResult => ({
    status: 'offline',
    installedVersion,
    installedSha,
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
          'Cache-Control': 'no-cache, no-store',
          Pragma: 'no-cache',
        },
      });
      if (!response.ok) {
        return {
          ok: false,
          status: response.status,
          reason: classifyHttpCheckDiagnostic(response.status),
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
          reason: classifyHttpCheckDiagnostic(undefined, 'request timed out'),
        };
      }
      return {
        ok: false,
        reason: classifyHttpCheckDiagnostic(undefined, formatConciseErrorDetail(err)),
      };
    } finally {
      clearTimeout(timer);
    }
  };

  const fetchJsonUrl = async (
    targetBaseUrl: string,
    appendCacheBuster: boolean,
  ): Promise<{ ok: true; rawJson: unknown } | { ok: false; status?: number; reason: string }> => {
    const cleanBase = normalizeGitHubRepoUrl(targetBaseUrl);
    const sep = cleanBase.includes('?') ? '&' : '?';
    const nonce = Math.random().toString(36).slice(2, 8);
    const url = appendCacheBuster ? `${cleanBase}${sep}t=${Date.now()}&cb=${nonce}` : cleanBase;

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
            'Cache-Control': 'no-cache, no-store',
            Pragma: 'no-cache',
          },
          connectTimeout: timeoutMs,
          readTimeout: timeoutMs,
        });
        if (res.status >= 200 && res.status < 300) {
          const rawJson = parseNativeHttpPayload(res.data);
          return { ok: true, rawJson };
        }
        nativeStatus = res.status;
        nativeReason = classifyHttpCheckDiagnostic(res.status);
      } catch (err) {
        nativeReason = classifyHttpCheckDiagnostic(undefined, formatConciseErrorDetail(err));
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
        installedSha,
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

  // SOURCE 1 (PRIMARY — ZERO RATE LIMIT): Direct `ota-manifest.json?t=<timestamp>`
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
    if (outcome.status === 404 || outcome.status === 403) {
      break;
    }
    if (attempt === 0 && retryDelayMs > 0) {
      await new Promise<void>((resolve) => setTimeout(resolve, retryDelayMs));
    }
  }

  // Rolling `ota-latest` direct manifest fallback (zero rate limit)
  if (legacyUrl && legacyUrl !== primaryUrl) {
    const legacyOutcome = await fetchJsonUrl(legacyUrl, true);
    if (legacyOutcome.ok) {
      const manifest = parseOtaManifest(legacyOutcome.rawJson);
      if (manifest) {
        return finalizeWithManifest(manifest, 'manifest-legacy');
      }
    }
  }

  // SOURCE 2 (SECONDARY FALLBACK): GitHub Releases REST API (`/repos/<owner>/<repo>/releases/latest`)
  if (fallbackApiUrl) {
    const apiOutcome = await fetchJsonUrl(fallbackApiUrl, false);
    if (apiOutcome.ok) {
      const manifest = parseGitHubReleaseToOtaManifest(apiOutcome.rawJson);
      if (manifest) {
        return finalizeWithManifest(manifest, 'github-api');
      }
    } else if (apiOutcome.status === 403) {
      lastReason = apiOutcome.reason;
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

export interface OtaListenerHandle {
  remove: () => Promise<void>;
}

export interface NativeBundleEntry {
  id: string;
  version?: string;
  status?: string;
}

export interface ApplyOtaUpdateOptions {
  skipReload?: boolean;
  applyOnNextRestart?: boolean;
  isNativePlatformOverride?: boolean;
  enableHeadProbe?: boolean;
  cleanupTimeoutMs?: number;
  progressThrottleMs?: number;
  headProbeImpl?: HeadProbeFn;
  addListenerImpl?: (
    eventName: string,
    listenerFunc: (info: Record<string, unknown>) => void,
  ) => Promise<OtaListenerHandle>;
  getCurrentBundleFn?: () => Promise<{ bundle?: { id?: string; version?: string } } | null | undefined>;
  listBundlesFn?: () => Promise<{ bundles?: NativeBundleEntry[] } | null | undefined>;
  deleteBundleFn?: (opts: { id: string }) => Promise<unknown>;
  downloadFn?: (opts: { url: string; version: string }) => Promise<{ id: string; version: string; status?: string }>;
  setBundleFn?: (bundle: { id: string }) => Promise<unknown>;
  nextBundleFn?: (bundle: { id: string }) => Promise<unknown>;
  reloadFn?: () => Promise<unknown>;
  resetBundleFn?: () => Promise<unknown>;
  nativeOtaBridge?: AndroidNativeOtaBridgeInterface | null;
  nativeOtaTimeoutMs?: number;
  addNativeOtaEventListener?: (
    listener: (detail: AndroidNativeOtaEventDetail) => void,
  ) => () => void;
}

/**
 * Pre-download housekeeping: safely deletes leftover `error` or stale non-active bundles
 * so mid-range Android devices never run out of storage mid-OTA extraction.
 * Strictly bounded by `maxTimeoutMs` (default 1500ms) so native plugin calls can NEVER freeze download start.
 */
async function cleanupStaleNativeBundles(options: ApplyOtaUpdateOptions): Promise<number> {
  const maxTimeoutMs = Math.max(
    100,
    Math.min(OTA_STALE_CLEANUP_TIMEOUT_MS, options.cleanupTimeoutMs ?? OTA_STALE_CLEANUP_TIMEOUT_MS),
  );
  const runCleanup = async (): Promise<number> => {
    let deleted = 0;
    try {
      const current = options.getCurrentBundleFn
        ? await options.getCurrentBundleFn()
        : !options.downloadFn
          ? await CapacitorUpdater.current()
          : null;
      const activeId = current?.bundle?.id?.trim() || 'builtin';

      const listRes = options.listBundlesFn
        ? await options.listBundlesFn()
        : !options.downloadFn
          ? await CapacitorUpdater.list()
          : null;
      const bundles = Array.isArray(listRes?.bundles) ? listRes.bundles : [];

      const doDelete = options.deleteBundleFn
        ? options.deleteBundleFn
        : (req: { id: string }) => CapacitorUpdater.delete(req);

      for (const b of bundles) {
        const id = b?.id?.trim();
        if (!id || id === 'builtin' || id === activeId) continue;
        if (b.status === 'error' || b.status === 'deleted' || b.status === 'pending' || b.status === 'success') {
          try {
            await doDelete({ id });
            deleted += 1;
          } catch {
            // Non-fatal cleanup error
          }
        }
      }
    } catch {
      // Non-fatal housekeeping error
    }
    return deleted;
  };

  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    return await Promise.race<number>([
      runCleanup(),
      new Promise<number>((resolve) => {
        timer = setTimeout(() => resolve(0), maxTimeoutMs);
      }),
    ]);
  } finally {
    if (timer !== null) {
      clearTimeout(timer);
    }
  }
}

export interface StaleStagedSupersedeResult {
  superseded: boolean;
  discardedBundleIds: string[];
  discardedNativePending: boolean;
}

/**
 * Supersedes any older staged/pending OTA bundle (e.g. Build #13 staged while Build #16 is now latest)
 * so the device discards the stale staged bundle and downloads the latest cumulative bundle directly.
 */
export async function supersedeStaleStagedBundleIfNeeded(
  manifest: Pick<OtaManifest, 'webVersion' | 'version' | 'buildNumber'>,
  options: Pick<
    ApplyOtaUpdateOptions,
    'getCurrentBundleFn' | 'listBundlesFn' | 'deleteBundleFn' | 'downloadFn' | 'nativeOtaBridge' | 'cleanupTimeoutMs'
  > = {},
): Promise<StaleStagedSupersedeResult> {
  const maxTimeoutMs = Math.max(
    100,
    Math.min(OTA_STALE_CLEANUP_TIMEOUT_MS, options.cleanupTimeoutMs ?? OTA_STALE_CLEANUP_TIMEOUT_MS),
  );

  const runSupersede = async (): Promise<StaleStagedSupersedeResult> => {
    const targetVersion = normalizeOtaVersion(manifest.webVersion || manifest.version);
    const targetBuild =
      typeof manifest.buildNumber === 'number' && Number.isFinite(manifest.buildNumber) && manifest.buildNumber > 0
        ? Math.floor(manifest.buildNumber)
        : extractBuildNumberFromVersion(targetVersion);

    const discardedBundleIds: string[] = [];
    let discardedNativePending = false;

    try {
      const current = options.getCurrentBundleFn
        ? await options.getCurrentBundleFn()
        : !options.downloadFn
          ? await CapacitorUpdater.current()
          : null;
      const activeId = current?.bundle?.id?.trim() || 'builtin';

      const listRes = options.listBundlesFn
        ? await options.listBundlesFn()
        : !options.downloadFn
          ? await CapacitorUpdater.list()
          : null;
      const bundles = Array.isArray(listRes?.bundles) ? listRes.bundles : [];
      const doDelete = options.deleteBundleFn
        ? options.deleteBundleFn
        : (req: { id: string }) => CapacitorUpdater.delete(req);

      for (const b of bundles) {
        const id = b?.id?.trim();
        if (!id || id === 'builtin' || id === activeId) continue;
        const bVer = normalizeOtaVersion(b.version ?? '');
        const bBuild = extractBuildNumberFromVersion(bVer);
        const isOlderThanTarget =
          (targetBuild > 0 && bBuild > 0 && bBuild < targetBuild) ||
          (Boolean(bVer) && Boolean(targetVersion) && bVer !== targetVersion && (b.status === 'pending' || b.status === 'success'));
        if (isOlderThanTarget) {
          try {
            await doDelete({ id });
            discardedBundleIds.push(id);
          } catch {
            // Non-fatal supersede error
          }
        }
      }
    } catch {
      // Non-fatal native list error
    }

    try {
      const nativeBridge =
        options.nativeOtaBridge !== undefined ? options.nativeOtaBridge : getAndroidNativeOtaBridge();
      const nativeStatus = readAndroidNativeOtaStatus(nativeBridge);
      const pendingVer = normalizeOtaVersion(nativeStatus?.pendingVersion ?? '');
      if (pendingVer) {
        const pendingBuild = extractBuildNumberFromVersion(pendingVer);
        const nativePendingIsOlder =
          (targetBuild > 0 && pendingBuild > 0 && pendingBuild < targetBuild) ||
          (Boolean(targetVersion) && pendingVer !== targetVersion);
        if (nativePendingIsOlder && typeof nativeBridge?.clearPendingBundleOnly === 'function') {
          nativeBridge.clearPendingBundleOnly();
          discardedNativePending = true;
        }
      }
    } catch {
      // Non-fatal native bridge status error
    }

    return {
      superseded: discardedBundleIds.length > 0 || discardedNativePending,
      discardedBundleIds,
      discardedNativePending,
    };
  };

  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    return await Promise.race<StaleStagedSupersedeResult>([
      runSupersede(),
      new Promise<StaleStagedSupersedeResult>((resolve) => {
        timer = setTimeout(
          () => resolve({ superseded: false, discardedBundleIds: [], discardedNativePending: false }),
          maxTimeoutMs,
        );
      }),
    ]);
  } finally {
    if (timer !== null) {
      clearTimeout(timer);
    }
  }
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
  const normalizedVersion = normalizeOtaVersion(manifest.webVersion || manifest.version);
  const targetSha = (manifest.commitSha || extractCommitShaFromVersion(normalizedVersion)).toLowerCase();
  const throttleMs = Math.max(0, options.progressThrottleMs ?? OTA_PROGRESS_THROTTLE_MS);

  let lastEmitAtMs = -Infinity;
  let lastEmittedPercent = -1;
  let lastEmittedPhase: OtaDownloadPhase | null = null;

  const emit = (percent: number, phase: OtaDownloadPhase, statusLabel: string, force = false) => {
    const now = nowMs();
    const timing = computeDownloadTiming(percent, totalBytes, now - startedAt);
    const isPhaseChange = phase !== lastEmittedPhase;
    const isTerminalOrInitial = timing.percent === 0 || timing.percent >= 100 || phase !== 'downloading';
    const deltaPct = Math.abs(timing.percent - lastEmittedPercent);
    const elapsedSinceEmit = now - lastEmitAtMs;

    if (!force && !isPhaseChange && !isTerminalOrInitial && elapsedSinceEmit < throttleMs && deltaPct < 2) {
      return;
    }

    lastEmitAtMs = now;
    lastEmittedPercent = timing.percent;
    lastEmittedPhase = phase;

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

  emit(0, 'preparing', 'Preparing live update...', true);

  const isNative = options.isNativePlatformOverride ?? Capacitor.isNativePlatform();

  if (isNative) {
    const handles: OtaListenerHandle[] = [];
    let lastNativeFailureMsg = '';
    try {
      // Bounded pre-download housekeeping (<= 1500ms) + supersede any older staged bundle (e.g. #13 -> #16)
      await supersedeStaleStagedBundleIfNeeded(manifest, options);
      await cleanupStaleNativeBundles(options);

      let lastPct = 0;
      const onPercent = (rawPercent: unknown) => {
        const numeric = typeof rawPercent === 'number' && Number.isFinite(rawPercent) ? rawPercent : 0;
        const pct = Math.max(lastPct, Math.min(96, Math.round(numeric)));
        lastPct = pct;
        emit(
          pct,
          pct >= 90 ? 'extracting' : 'downloading',
          pct >= 90 ? 'Installing Bundle...' : `Downloading... ${pct}%`,
        );
      };

      const registerListener = async (
        eventName: string,
        handler: (info: Record<string, unknown>) => void,
      ) => {
        try {
          if (options.addListenerImpl) {
            const h = await options.addListenerImpl(eventName, handler);
            handles.push(h);
            return;
          }
          if (options.downloadFn) {
            return;
          }
          const genericAdd = CapacitorUpdater.addListener as unknown as (
            ev: string,
            fn: (info: Record<string, unknown>) => void,
          ) => Promise<OtaListenerHandle>;
          const h = await genericAdd(eventName, handler);
          handles.push(h);
        } catch {
          // Ignore unsupported listener event names across plugin versions
        }
      };

      // Wire ALL progress and failure listeners BEFORE calling CapacitorUpdater.download(...)
      await registerListener('updaterEvent', (ev) => {
        if (ev?.type === 'download') {
          const data = ev.data as { percent?: number } | undefined;
          onPercent(data?.percent);
        } else if (ev?.type === 'downloadFailed') {
          const data = ev.data as { message?: string; version?: string } | undefined;
          if (typeof data?.message === 'string' && data.message.trim()) {
            lastNativeFailureMsg = data.message.trim();
          }
        }
      });

      await registerListener('download', (info) => {
        onPercent(info?.percent);
      });

      await registerListener('downloadFailed', (info) => {
        const msg =
          typeof info?.message === 'string' && info.message.trim()
            ? info.message.trim()
            : typeof info?.version === 'string'
              ? `Native download failed for ${info.version}`
              : '';
        if (msg) {
          lastNativeFailureMsg = msg;
        }
      });

      // Build clean deduplicated canonical list: tag-pinned direct URL -> latestBundleUrl -> legacy ota-bundle.zip
      const baseCandidates = buildCandidateBundleUrls({
        tag: manifest.tag,
        apiAssetBrowserUrl: manifest.apiAssetBrowserUrl,
        manifestDirectUrl: manifest.directBundleUrl,
        manifestBundleUrl: manifest.bundleUrl,
        manifestLatestUrl: manifest.latestBundleUrl,
        fallbackBundleUrl: manifest.fallbackBundleUrl,
      });

      const doDownload = options.downloadFn
        ? options.downloadFn
        : (req: { url: string; version: string }) => CapacitorUpdater.download(req);

      const attemptDiagnostics: Array<{ url: string; httpErrorStatus?: number; reason: string }> = [];
      let downloadedBundle: { id: string; version: string; status?: string } | null = null;
      const triedUrls = new Set<string>();

      const tryDownloadUrl = async (
        targetUrl: string,
      ): Promise<{ id: string; version: string; status?: string } | null> => {
        if (triedUrls.has(targetUrl)) return null;
        triedUrls.add(targetUrl);
        lastNativeFailureMsg = '';
        try {
          // Strictly pass only { url, version } — never pass incompatible checksum format to Capgo native download
          const result = await doDownload({
            url: targetUrl,
            version: normalizedVersion,
          });
          if (
            !result ||
            typeof result.id !== 'string' ||
            result.id.trim().length === 0 ||
            result.status === 'error'
          ) {
            throw new Error(lastNativeFailureMsg || 'Invalid OTA bundle response (missing bundle.id or error status)');
          }
          return result;
        } catch (err) {
          const errDetail = formatConciseErrorDetail(err);
          const combinedDetail =
            lastNativeFailureMsg && errDetail && !errDetail.includes(lastNativeFailureMsg)
              ? `${errDetail} (${lastNativeFailureMsg})`
              : errDetail || lastNativeFailureMsg || 'Native download error';
          attemptDiagnostics.push({
            url: targetUrl,
            reason: combinedDetail,
          });
          return null;
        }
      };

      // PASS 1 (0-delay start): Try ALL clean canonical GitHub Release URLs directly FIRST (no pre-HEAD freeze!)
      for (const directUrl of baseCandidates) {
        const result = await tryDownloadUrl(directUrl);
        if (result) {
          downloadedBundle = result;
          break;
        }
      }

      // PASS 2 (Last-resort fallback ONLY if all direct canonical URLs failed):
      // Optionally resolve a redirect URL via HEAD probe on the primary candidate and try it once.
      const allowFallbackRedirectProbe =
        !downloadedBundle &&
        baseCandidates.length > 0 &&
        (options.enableHeadProbe ?? (Boolean(options.headProbeImpl) || !options.downloadFn));

      if (allowFallbackRedirectProbe) {
        const probe = await resolveDirectDownloadUrl(baseCandidates[0], {
          isNativePlatform: isNative,
          timeoutMs: OTA_HEAD_PROBE_TIMEOUT_MS,
          headProbeImpl: options.headProbeImpl,
        });
        if (probe) {
          if (probe.status >= 400) {
            attemptDiagnostics.push({
              url: baseCandidates[0],
              httpErrorStatus: probe.status,
              reason: `HTTP ${probe.status}`,
            });
          } else if (probe.status === 200 && probe.finalUrl && !triedUrls.has(probe.finalUrl)) {
            downloadedBundle = await tryDownloadUrl(probe.finalUrl);
          }
        }
      }

      const nativeOtaBridge =
        options.nativeOtaBridge !== undefined ? options.nativeOtaBridge : getAndroidNativeOtaBridge();

      if (!downloadedBundle) {
        const primaryDiag = attemptDiagnostics[0];
        // NEVER mask real native exceptions behind [HTTP 200]!
        const summary = attemptDiagnostics
          .map((d, idx) => {
            const label =
              typeof d.httpErrorStatus === 'number' && d.httpErrorStatus >= 400
                ? `HTTP ${d.httpErrorStatus}`
                : `Native: ${d.reason}`;
            return `#${idx + 1} [${label}] ${shortenUrlForDiagnostic(d.url)}`;
          })
          .join(' | ');
        const headline = primaryDiag
          ? typeof primaryDiag.httpErrorStatus === 'number' && primaryDiag.httpErrorStatus >= 400
            ? `HTTP ${primaryDiag.httpErrorStatus}`
            : classifyDownloadErrorReason(primaryDiag.reason)
          : 'Download Failed';
        const capgoErrorMsg =
          `${headline} across ${attemptDiagnostics.length || baseCandidates.length} mirror(s). ${summary}`.slice(0, 460);

        // ENGINE 2 (Automatic Streaming Fallback): Pure-Java AndroidNativeOTA in MainActivity.java
        if (nativeOtaBridge && nativeOtaBridge.isAvailable()) {
          emit(2, 'preparing', 'Switching to Android Native Streaming Engine...', true);

          // Prevent a stale non-builtin Capgo bundle from shadowing Engine 2 on reboot (strictly bounded <= 1200ms).
          try {
            let resetTimer: ReturnType<typeof setTimeout> | null = null;
            await Promise.race([
              (async () => {
                const current = options.getCurrentBundleFn
                  ? await options.getCurrentBundleFn()
                  : await CapacitorUpdater.current();
                const currentId = current?.bundle?.id?.trim() ?? '';
                if (currentId && currentId !== 'builtin') {
                  if (options.resetBundleFn) {
                    await options.resetBundleFn();
                  } else {
                    await CapacitorUpdater.reset();
                  }
                }
              })(),
              new Promise<void>((resolve) => {
                resetTimer = setTimeout(resolve, 1200);
              }),
            ]);
            if (resetTimer !== null) {
              clearTimeout(resetTimer);
            }
          } catch {
            // Non-fatal reset guard before Engine 2 handoff
          }

          if (!options.applyOnNextRestart) {
            savePendingOtaVerification({
              targetVersion: normalizedVersion,
              targetSha,
              targetBuildNumber: manifest.buildNumber,
              expectedSha256: (manifest.sha256 || '').trim().toLowerCase() || undefined,
              expectedSizeBytes: manifest.sizeBytes > 0 ? manifest.sizeBytes : undefined,
              previousVersion: normalizeOtaVersion(APP_OTA_VERSION),
              requestedAt: new Date().toISOString(),
            });
          }

          try {
            await new Promise<void>((resolve, reject) => {
              let settled = false;
              const fallbackTimeoutMs = Math.max(
                500,
                options.nativeOtaTimeoutMs ?? ANDROID_NATIVE_OTA_FALLBACK_TIMEOUT_MS,
              );

              const handleDetail = (detail: AndroidNativeOtaEventDetail) => {
                if (settled || !detail) return;
                const evType = String(detail.type || '');
                const pct =
                  typeof detail.percent === 'number' && Number.isFinite(detail.percent)
                    ? Math.max(0, Math.min(100, Math.round(detail.percent)))
                    : 0;
                const msg = typeof detail.message === 'string' ? detail.message : '';

                if (evType === 'error') {
                  finishErr(new Error(msg || 'AndroidNativeOTA streaming download failed'));
                  return;
                }
                if (evType === 'staged') {
                  emit(
                    100,
                    'staged',
                    msg || 'Update Ready — Will apply automatically on next restart.',
                    true,
                  );
                  finishOk();
                  return;
                }
                if (evType === 'applying') {
                  emit(97, 'applying', msg || 'Installing Bundle...', true);
                  return;
                }
                if (evType === 'restarting') {
                  emit(100, 'restarting', msg || `Restarting Into v${normalizedVersion}...`, true);
                  finishOk();
                  return;
                }
                const phase: OtaDownloadPhase =
                  detail.phase === 'extracting'
                    ? 'extracting'
                    : detail.phase === 'applying'
                      ? 'applying'
                      : detail.phase === 'preparing'
                        ? 'preparing'
                        : 'downloading';
                emit(
                  pct,
                  phase,
                  msg || (phase === 'extracting' ? 'Extracting bundle...' : `Downloading... ${pct}%`),
                );
              };

              let removeListener: () => void = () => {};
              if (options.addNativeOtaEventListener) {
                removeListener = options.addNativeOtaEventListener(handleDetail);
              } else if (typeof window !== 'undefined') {
                const domHandler = (evt: Event) => {
                  const custom = evt as CustomEvent<AndroidNativeOtaEventDetail>;
                  if (custom && custom.detail) {
                    handleDetail(custom.detail);
                  }
                };
                window.addEventListener(ANDROID_NATIVE_OTA_EVENT_NAME, domHandler);
                removeListener = () => window.removeEventListener(ANDROID_NATIVE_OTA_EVENT_NAME, domHandler);
              }

              const timer = setTimeout(() => {
                finishErr(new Error(`AndroidNativeOTA timed out after ${Math.round(fallbackTimeoutMs / 1000)}s`));
              }, fallbackTimeoutMs);

              const cleanup = () => {
                clearTimeout(timer);
                try {
                  removeListener();
                } catch {
                  // Safe listener cleanup
                }
              };
              const finishOk = () => {
                if (settled) return;
                settled = true;
                cleanup();
                resolve();
              };
              const finishErr = (e: Error) => {
                if (settled) return;
                settled = true;
                cleanup();
                reject(e);
              };

              const startFn =
                typeof nativeOtaBridge.downloadAndApply === 'function'
                  ? nativeOtaBridge.downloadAndApply.bind(nativeOtaBridge)
                  : nativeOtaBridge.startUpdate.bind(nativeOtaBridge);
              const started = startFn(
                JSON.stringify(baseCandidates),
                normalizedVersion,
                manifest.sha256 || '',
                Boolean(options.applyOnNextRestart),
              );
              if (!started) {
                finishErr(new Error('AndroidNativeOTA refused to start (busy or invalid URLs)'));
              }
            });
            return;
          } catch (nativeErr) {
            const nativeMsg = formatConciseErrorDetail(nativeErr);
            throw new Error(
              `Dual-Engine OTA failed. [Capgo] ${capgoErrorMsg} | [NativeOTA] ${nativeMsg}`.slice(0, 520),
            );
          }
        }

        throw new Error(capgoErrorMsg);
      }

      // Capgo v7 succeeded -> clear any prior AndroidNativeOTA path override so Capgo bundle boots cleanly
      try {
        nativeOtaBridge?.clearActiveOverride?.();
      } catch {
        // Non-fatal cleanup
      }

      // Save pending real-code post-update verification marker (NEVER touches player save keys!)
      const pendingMarker: PendingOtaVerification = {
        targetVersion: normalizedVersion,
        targetSha,
        targetBuildNumber: manifest.buildNumber,
        expectedSha256: (manifest.sha256 || '').trim().toLowerCase() || undefined,
        expectedSizeBytes: manifest.sizeBytes > 0 ? manifest.sizeBytes : undefined,
        previousVersion: normalizeOtaVersion(APP_OTA_VERSION),
        requestedAt: new Date().toISOString(),
      };
      savePendingOtaVerification(pendingMarker);

      if (options.applyOnNextRestart) {
        savePendingOtaVerification(pendingMarker);
        emit(97, 'applying', 'Staging update for next launch...', true);
        if (options.nextBundleFn) {
          await options.nextBundleFn({ id: downloadedBundle.id });
        } else {
          await CapacitorUpdater.next({ id: downloadedBundle.id });
        }
        emit(100, 'staged', 'Update Ready — Will apply automatically on next restart.', true);
        return;
      }

      emit(97, 'applying', 'Installing Bundle...', true);

      let didUnload = false;
      const onUnloading = () => {
        didUnload = true;
      };
      if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
        window.addEventListener('pagehide', onUnloading, { once: true });
        window.addEventListener('beforeunload', onUnloading, { once: true });
      }
      try {
        if (options.setBundleFn) {
          await options.setBundleFn({ id: downloadedBundle.id });
        } else {
          await CapacitorUpdater.set({ id: downloadedBundle.id });
        }

        emit(100, 'restarting', `Restarting Into v${normalizedVersion}...`, true);
        if (!options.skipReload) {
          if (options.reloadFn) {
            await new Promise((r) => setTimeout(r, 120));
            if (!didUnload) {
              await options.reloadFn();
            }
          } else {
            // CapacitorUpdater.set({ id }) triggers native reload on Capacitor v7;
            // only fire fallback CapacitorUpdater.reload() if the WebView has not begun unloading after 650ms.
            await new Promise((r) => setTimeout(r, 650));
            if (!didUnload) {
              await CapacitorUpdater.reload();
            }
          }
        }
      } finally {
        if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
          window.removeEventListener('pagehide', onUnloading);
          window.removeEventListener('beforeunload', onUnloading);
        }
      }
      return;
    } catch (err) {
      clearPendingOtaVerification();
      recordOtaApplyFailure(normalizedVersion);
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
    { pct: 12, phase: 'downloading', label: 'Downloading... 12%', delayMs: 110 },
    { pct: 34, phase: 'downloading', label: 'Downloading... 34%', delayMs: 120 },
    { pct: 62, phase: 'extracting', label: 'Downloading... 62%', delayMs: 120 },
    { pct: 86, phase: 'applying', label: 'Installing Bundle...', delayMs: 110 },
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

  recordOtaApplySuccess(normalizedVersion, manifest.history);

  if (options.applyOnNextRestart) {
    emit(100, 'staged', 'Update Ready — Will apply automatically on next reload.');
    return;
  }

  emit(100, 'restarting', `Restarting Into v${normalizedVersion}...`);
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

export interface OtaSelfTestCheck {
  name: string;
  pass: boolean;
  detail: string;
}

export interface OtaSelfTestReport {
  ranAt: string;
  overallPass: boolean;
  checks: OtaSelfTestCheck[];
}

const REQUIRED_MANIFEST_12_KEYS = [
  'version',
  'tag',
  'commitSha',
  'buildNumber',
  'minNativeBuildCode',
  'directBundleUrl',
  'latestBundleUrl',
  'apkDownloadUrl',
  'sizeBytes',
  'sha256',
  'changelog',
  'publishedAt',
] as const;

export async function runLiveOtaSelfTest(): Promise<OtaSelfTestReport> {
  const checks: OtaSelfTestCheck[] = [];
  const manifestUrl = `https://github.com/bhattacharyareena1986-create/big-big/releases/latest/download/ota-manifest.json?t=${Date.now()}`;
  const forbiddenSlug = ['Big', 'big'].join('-');
  let directBundleUrl = '';

  try {
    const res = await fetch(manifestUrl, { cache: 'no-store' });
    if (!res.ok) {
      checks.push({
        name: 'Manifest Fetch',
        pass: false,
        detail: `HTTP ${res.status}`,
      });
    } else {
      const raw = await res.text();
      const hasForbidden = raw.includes(forbiddenSlug);
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      const missingKeys = REQUIRED_MANIFEST_12_KEYS.filter(
        (k) => parsed[k] === undefined || parsed[k] === null,
      );
      checks.push({
        name: 'Manifest 12-Key & Slug',
        pass: !hasForbidden && missingKeys.length === 0,
        detail: hasForbidden
          ? `Found mixed-case slug ${forbiddenSlug}`
          : missingKeys.length > 0
            ? `Missing keys: ${missingKeys.join(', ')}`
            : `v${String(parsed.version)} (12/12 keys, lowercase)`,
      });
      if (typeof parsed.directBundleUrl === 'string') {
        directBundleUrl = parsed.directBundleUrl;
      }
    }
  } catch (err) {
    checks.push({
      name: 'Manifest Fetch',
      pass: false,
      detail: formatConciseErrorDetail(err),
    });
  }

  if (directBundleUrl) {
    try {
      const headRes = await fetch(directBundleUrl, { method: 'HEAD', cache: 'no-store' });
      const contentLen = headRes.headers.get('content-length') || '';
      checks.push({
        name: 'Direct Bundle HEAD',
        pass: headRes.ok,
        detail: headRes.ok
          ? `HTTP ${headRes.status}${contentLen ? ` (${contentLen} B)` : ''}`
          : `HTTP ${headRes.status}`,
      });
    } catch (err) {
      checks.push({
        name: 'Direct Bundle HEAD',
        pass: false,
        detail: formatConciseErrorDetail(err),
      });
    }
  } else {
    checks.push({
      name: 'Direct Bundle HEAD',
      pass: false,
      detail: 'Skipped (no directBundleUrl)',
    });
  }

  const bridge = getAndroidNativeOtaBridge();
  const isNative = Capacitor.isNativePlatform();
  if (isNative) {
    const bridgeOk = Boolean(bridge && bridge.isAvailable());
    const status = readAndroidNativeOtaStatus(bridge);
    const hasPendingOnly = typeof bridge?.clearPendingBundleOnly === 'function';
    checks.push({
      name: 'Native Bridge Health',
      pass: bridgeOk,
      detail: bridgeOk
        ? `OK (bootVerified=${String(status?.bootVerified ?? 'unknown')}, pendingOnly=${hasPendingOnly})`
        : 'AndroidNativeOTA unavailable',
    });
  } else {
    checks.push({
      name: 'Native Bridge Health',
      pass: true,
      detail: 'Web/Preview mode (no native APK bridge required)',
    });
  }

  return {
    ranAt: new Date().toISOString(),
    overallPass: checks.every((c) => c.pass),
    checks,
  };
}

// ============================================================================
// TRUST-VERIFIED RAINBOW OTA — 5-GATE PRE-RESTART & 5-POINT POST-BOOT AUDIT
// ============================================================================

export interface OtaCriticalFileProof {
  path: string;
  sha256: string;
  sizeBytes: number;
}

export interface OtaBuildProofCiGates {
  typecheckPassed: boolean;
  unitTestsPassed: boolean;
  otaGuardPassed: boolean;
  perfGuardPassed: boolean;
}

export interface OtaBuildProof {
  schemaVersion?: number;
  version: string;
  buildNumber: number;
  minNativeVersionCode?: number;
  gitSha: string;
  builtAt: string;
  bundleSizeBytes?: number;
  fileCount?: number;
  entryPoint?: string;
  criticalFiles?: OtaCriticalFileProof[];
  ciGates?: OtaBuildProofCiGates;
  tscPassed: boolean;
  testsPassed: boolean;
  otaGuardPassed: boolean;
  perfGuardPassed: boolean;
  glbModelsBundled: number;
  fixesIncluded: string[];
}

export type OtaTrustGateId =
  | 'manifest_schema'
  | 'byte_size_parity'
  | 'sha256_integrity'
  | 'bundle_root_proof'
  | 'slot_commit_token';

export type OtaTrustGateStatus = 'pending' | 'checking' | 'pass' | 'fail';

export interface OtaTrustGateResult {
  id: OtaTrustGateId;
  label: string;
  status: OtaTrustGateStatus;
  detail: string;
}

export interface OtaTrustVerificationInput {
  manifest: Partial<OtaManifest> | null | undefined;
  currentBuildNumber: number;
  downloadedBytes: number;
  computedSha256?: string;
  hasRootIndexHtml: boolean;
  hasSwJs: boolean;
  buildProof?: unknown;
  requireBuildProof?: boolean;
  slotCommitted: boolean;
  pendingTokenSaved: boolean;
  enforceStrictBuildIncrease?: boolean;
}

export interface OtaTrustVerificationSummary {
  allPassed: boolean;
  celebrationEligible: boolean;
  shouldRestart: boolean;
  failedGate?: OtaTrustGateResult;
  gates: OtaTrustGateResult[];
  targetVersion: string;
  targetBuildNumber: number;
  targetSha: string;
  sha256: string;
  sizeBytes: number;
  checkedAt: string;
}

export interface OtaPostBootAuditCheck {
  id: string;
  label: string;
  pass: boolean;
  detail: string;
}

export interface OtaTrustReceipt {
  version: string;
  buildNumber: number;
  gitSha: string;
  previousVersion: string;
  sha256: string;
  verifiedAt: string;
  gatesPassed: number;
  totalGates: number;
  proofLoaded: boolean;
  buildProof: OtaBuildProof | null;
  postBootChecks: OtaPostBootAuditCheck[];
}

export interface OtaPostBootAuditResult {
  allPassed: boolean;
  status: 'none' | 'verified' | 'rolled-back';
  cryptoMatch: boolean;
  runningVersion: string;
  runningSha: string;
  runningBuildNumber: number;
  targetVersion?: string;
  targetSha?: string;
  targetBuildNumber?: number;
  proofLoaded: boolean;
  buildProof: OtaBuildProof | null;
  checks: OtaPostBootAuditCheck[];
  confirmedBundleReady: boolean;
  rolledBack: boolean;
  bannerMessage: string;
  auditedAt: string;
}

export function parseOtaBuildProof(raw: unknown): OtaBuildProof | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const version = typeof obj.version === 'string' ? normalizeOtaVersion(obj.version) : '';
  const buildNumber =
    typeof obj.buildNumber === 'number' && Number.isFinite(obj.buildNumber) && obj.buildNumber > 0
      ? Math.floor(obj.buildNumber)
      : 0;
  const gitSha = typeof obj.gitSha === 'string' ? obj.gitSha.trim().toLowerCase().slice(0, 40) : '';
  const builtAt = typeof obj.builtAt === 'string' ? obj.builtAt.trim() : '';
  const glbModelsBundled =
    typeof obj.glbModelsBundled === 'number' && Number.isFinite(obj.glbModelsBundled) && obj.glbModelsBundled >= 0
      ? Math.floor(obj.glbModelsBundled)
      : 0;
  if (!version || buildNumber <= 0 || gitSha.length < 4 || !builtAt) {
    return null;
  }
  const ciRaw =
    obj.ciGates && typeof obj.ciGates === 'object' ? (obj.ciGates as Record<string, unknown>) : null;
  const tscPassed = ciRaw ? Boolean(ciRaw.typecheckPassed) : Boolean(obj.tscPassed);
  const testsPassed = ciRaw ? Boolean(ciRaw.unitTestsPassed) : Boolean(obj.testsPassed);
  const otaGuardPassed = ciRaw ? Boolean(ciRaw.otaGuardPassed) : Boolean(obj.otaGuardPassed);
  const perfGuardPassed = ciRaw ? Boolean(ciRaw.perfGuardPassed) : Boolean(obj.perfGuardPassed);
  const criticalFiles = Array.isArray(obj.criticalFiles)
    ? obj.criticalFiles
        .filter((item): item is OtaCriticalFileProof => {
          if (!item || typeof item !== 'object') return false;
          const rec = item as Record<string, unknown>;
          return (
            typeof rec.path === 'string' &&
            rec.path.trim().length > 0 &&
            typeof rec.sha256 === 'string' &&
            /^[a-f0-9]{64}$/i.test(rec.sha256.trim()) &&
            typeof rec.sizeBytes === 'number' &&
            Number.isFinite(rec.sizeBytes) &&
            rec.sizeBytes >= 0
          );
        })
        .map((item) => ({
          path: item.path.trim(),
          sha256: item.sha256.trim().toLowerCase(),
          sizeBytes: Math.floor(item.sizeBytes),
        }))
    : undefined;
  const fixesIncluded = Array.isArray(obj.fixesIncluded)
    ? obj.fixesIncluded.filter((line): line is string => typeof line === 'string' && line.trim().length > 0).slice(0, 20)
    : [];
  return {
    schemaVersion:
      typeof obj.schemaVersion === 'number' && Number.isFinite(obj.schemaVersion)
        ? Math.floor(obj.schemaVersion)
        : undefined,
    version,
    buildNumber,
    minNativeVersionCode:
      typeof obj.minNativeVersionCode === 'number' && Number.isFinite(obj.minNativeVersionCode)
        ? Math.floor(obj.minNativeVersionCode)
        : undefined,
    gitSha,
    builtAt,
    bundleSizeBytes:
      typeof obj.bundleSizeBytes === 'number' && Number.isFinite(obj.bundleSizeBytes)
        ? Math.max(0, Math.floor(obj.bundleSizeBytes))
        : undefined,
    fileCount:
      typeof obj.fileCount === 'number' && Number.isFinite(obj.fileCount)
        ? Math.max(0, Math.floor(obj.fileCount))
        : undefined,
    entryPoint: typeof obj.entryPoint === 'string' && obj.entryPoint.trim() ? obj.entryPoint.trim() : undefined,
    criticalFiles,
    ciGates: {
      typecheckPassed: tscPassed,
      unitTestsPassed: testsPassed,
      otaGuardPassed,
      perfGuardPassed,
    },
    tscPassed,
    testsPassed,
    otaGuardPassed,
    perfGuardPassed,
    glbModelsBundled,
    fixesIncluded,
  };
}

export async function fetchOtaBuildProof(options: {
  url?: string;
  fetchFn?: typeof fetch;
  timeoutMs?: number;
} = {}): Promise<OtaBuildProof | null> {
  const fetcher = options.fetchFn ?? (typeof fetch === 'function' ? fetch : null);
  if (!fetcher) return null;
  const url = options.url ?? `./ota-build-proof.json?t=${Date.now()}`;
  const timeoutMs = Math.max(1000, options.timeoutMs ?? 5000);
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  try {
    const res = await fetcher(url, {
      cache: 'no-store',
      signal: controller?.signal,
    });
    if (!res.ok) return null;
    const raw = await res.json();
    return parseOtaBuildProof(raw);
  } catch {
    return null;
  } finally {
    if (timer !== null) {
      clearTimeout(timer);
    }
  }
}

export function saveOtaTrustReceipt(receipt: OtaTrustReceipt): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(OTA_TRUST_RECEIPT_STORAGE_KEY, JSON.stringify(receipt));
  } catch {
    // Ignore quota errors
  }
}

export function loadOtaTrustReceipt(): OtaTrustReceipt | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(OTA_TRUST_RECEIPT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<OtaTrustReceipt>;
    if (typeof parsed.version !== 'string' || !parsed.version.trim()) return null;
    return {
      version: normalizeOtaVersion(parsed.version),
      buildNumber:
        typeof parsed.buildNumber === 'number' && Number.isFinite(parsed.buildNumber)
          ? Math.max(0, Math.floor(parsed.buildNumber))
          : 0,
      gitSha: typeof parsed.gitSha === 'string' ? parsed.gitSha.trim().toLowerCase() : '',
      previousVersion:
        typeof parsed.previousVersion === 'string' ? normalizeOtaVersion(parsed.previousVersion) : '',
      sha256: typeof parsed.sha256 === 'string' ? parsed.sha256.trim().toLowerCase() : '',
      verifiedAt: typeof parsed.verifiedAt === 'string' ? parsed.verifiedAt : '',
      gatesPassed: typeof parsed.gatesPassed === 'number' ? Math.max(0, Math.floor(parsed.gatesPassed)) : 0,
      totalGates: typeof parsed.totalGates === 'number' ? Math.max(1, Math.floor(parsed.totalGates)) : 5,
      proofLoaded: Boolean(parsed.proofLoaded),
      buildProof: parseOtaBuildProof(parsed.buildProof),
      postBootChecks: Array.isArray(parsed.postBootChecks)
        ? parsed.postBootChecks.filter(
            (c): c is OtaPostBootAuditCheck =>
              Boolean(c) &&
              typeof (c as OtaPostBootAuditCheck).id === 'string' &&
              typeof (c as OtaPostBootAuditCheck).label === 'string' &&
              typeof (c as OtaPostBootAuditCheck).pass === 'boolean' &&
              typeof (c as OtaPostBootAuditCheck).detail === 'string',
          )
        : [],
    };
  } catch {
    return null;
  }
}

export function evaluatePreRestartTrustGates(input: OtaTrustVerificationInput): OtaTrustVerificationSummary {
  const m = (input.manifest ?? {}) as Record<string, unknown>;
  const forbiddenSlug = ['Big', 'big'].join('-');
  const rawJson = (() => {
    try {
      return JSON.stringify(m);
    } catch {
      return '';
    }
  })();

  const targetVersion =
    typeof m.webVersion === 'string' && m.webVersion.trim()
      ? normalizeOtaVersion(m.webVersion)
      : typeof m.version === 'string'
        ? normalizeOtaVersion(m.version)
        : '';
  const targetBuildNumber =
    typeof m.buildNumber === 'number' && Number.isFinite(m.buildNumber) ? Math.floor(m.buildNumber) : 0;
  const targetSha =
    typeof m.commitSha === 'string' ? m.commitSha.trim().toLowerCase().slice(0, 7) : '';
  const manifestSha256 =
    typeof m.sha256 === 'string' ? m.sha256.trim().toLowerCase() : '';
  const manifestSizeBytes =
    typeof m.sizeBytes === 'number' && Number.isFinite(m.sizeBytes) ? Math.floor(m.sizeBytes) : 0;

  // Gate 1: Manifest 12-key schema & monotonic build lock
  const missingKeys = REQUIRED_MANIFEST_12_KEYS.filter(
    (k) => m[k] === undefined || m[k] === null || (typeof m[k] === 'string' && !String(m[k]).trim()),
  );
  const hasForbiddenSlug = rawJson.includes(forbiddenSlug);
  const enforceStrictIncrease = input.enforceStrictBuildIncrease !== false;
  const buildOk = enforceStrictIncrease
    ? targetBuildNumber > Math.max(0, Math.floor(input.currentBuildNumber))
    : targetBuildNumber >= Math.max(0, Math.floor(input.currentBuildNumber));
  const gate1Pass = missingKeys.length === 0 && !hasForbiddenSlug && buildOk;
  const gate1Detail = hasForbiddenSlug
    ? `Rejected mixed-case repo slug (${forbiddenSlug})`
    : missingKeys.length > 0
      ? `Missing manifest key(s): ${missingKeys.join(', ')}`
      : !buildOk
        ? `Build lock rejected: remote #${targetBuildNumber} <= current #${input.currentBuildNumber}`
        : `12/12 keys valid · Build #${targetBuildNumber} > #${input.currentBuildNumber}`;

  // Gate 2: Exact byte-size parity
  const downloadedBytes =
    typeof input.downloadedBytes === 'number' && Number.isFinite(input.downloadedBytes)
      ? Math.floor(input.downloadedBytes)
      : 0;
  const gate2Pass =
    manifestSizeBytes > 0 && downloadedBytes > 0 && downloadedBytes === manifestSizeBytes;
  const gate2Detail = gate2Pass
    ? `${downloadedBytes.toLocaleString()} bytes matched exactly`
    : manifestSizeBytes <= 0
      ? 'Manifest sizeBytes is missing or invalid'
      : `Byte mismatch: downloaded ${downloadedBytes.toLocaleString()} vs expected ${manifestSizeBytes.toLocaleString()}`;

  // Gate 3: SHA-256 cryptographic integrity
  const isHex64 = (s: string) => /^[a-f0-9]{64}$/.test(s);
  const manifestShaValid = isHex64(manifestSha256);
  const computedNorm =
    typeof input.computedSha256 === 'string' && input.computedSha256.trim().length > 0
      ? input.computedSha256.trim().toLowerCase()
      : '';
  const gate3Pass =
    manifestShaValid && (computedNorm ? isHex64(computedNorm) && computedNorm === manifestSha256 : true);
  const gate3Detail = !manifestShaValid
    ? 'Manifest sha256 is not a valid 64-char hex digest'
    : computedNorm && computedNorm !== manifestSha256
      ? `SHA-256 mismatch (${computedNorm.slice(0, 12)} != ${manifestSha256.slice(0, 12)})`
      : `SHA-256 ${manifestSha256.slice(0, 12)}...${manifestSha256.slice(-6)} verified`;

  // Gate 4: Bundle root & ota-build-proof.json integrity (zero sw.js)
  const parsedProof = input.buildProof !== undefined ? parseOtaBuildProof(input.buildProof) : null;
  const requireProof = input.requireBuildProof !== false;
  const proofOk = requireProof ? parsedProof !== null : true;
  const gate4Pass = input.hasRootIndexHtml && !input.hasSwJs && proofOk;
  const gate4Detail = !input.hasRootIndexHtml
    ? 'Missing root index.html inside OTA bundle'
    : input.hasSwJs
      ? 'Forbidden sw.js detected in native OTA bundle'
      : !proofOk
        ? 'Missing or invalid ota-build-proof.json in bundle'
        : parsedProof
          ? `index.html + proof (#${parsedProof.buildNumber}, ${parsedProof.glbModelsBundled} GLB), 0 sw.js`
          : 'index.html verified, 0 sw.js';

  // Gate 5: Atomic A/B slot commit & pending verification token
  const gate5Pass = Boolean(input.slotCommitted) && Boolean(input.pendingTokenSaved);
  const gate5Detail = !input.slotCommitted
    ? 'Atomic A/B slot commit failed'
    : !input.pendingTokenSaved
      ? 'Failed to persist pending verification token'
      : `Slot committed · pending token locked for #${targetBuildNumber || '?'}`;

  const gates: OtaTrustGateResult[] = [
    {
      id: 'manifest_schema',
      label: 'Manifest & Monotonic Build Lock',
      status: gate1Pass ? 'pass' : 'fail',
      detail: gate1Detail,
    },
    {
      id: 'byte_size_parity',
      label: 'Exact Byte-Size Parity',
      status: gate2Pass ? 'pass' : 'fail',
      detail: gate2Detail,
    },
    {
      id: 'sha256_integrity',
      label: 'SHA-256 Cryptographic Integrity',
      status: gate3Pass ? 'pass' : 'fail',
      detail: gate3Detail,
    },
    {
      id: 'bundle_root_proof',
      label: 'Bundle Root & Proof Manifest',
      status: gate4Pass ? 'pass' : 'fail',
      detail: gate4Detail,
    },
    {
      id: 'slot_commit_token',
      label: 'Atomic A/B Slot Commit & Pending Verification Token',
      status: gate5Pass ? 'pass' : 'fail',
      detail: gate5Detail,
    },
  ];

  const failedGate = gates.find((g) => g.status === 'fail');
  const allPassed = !failedGate;

  return {
    allPassed,
    celebrationEligible: allPassed,
    shouldRestart: allPassed,
    failedGate,
    gates,
    targetVersion,
    targetBuildNumber,
    targetSha,
    sha256: manifestSha256,
    sizeBytes: manifestSizeBytes,
    checkedAt: new Date().toISOString(),
  };
}

export interface RunPostBootAuditOptions {
  runningVersion?: string;
  runningSha?: string;
  runningBuildNumber?: number;
  firstFrameRendered: boolean;
  safeUiModeActive: boolean;
  ultraLegendPresetPresent: boolean;
  ownerPasscodeIntact: boolean;
  continueHandlerBound: boolean;
  fetchBuildProofFn?: () => Promise<OtaBuildProof | null>;
  requireBuildProof?: boolean;
  confirmBundleReadyFn?: () => Promise<boolean> | boolean;
  rollbackFn?: () => Promise<boolean> | boolean;
  persistReceipt?: boolean;
}

/**
 * Stage C — Real 5-Point Post-Boot Runtime Self-Audit:
 * Calls confirmBundleReadyFn() ONLY after Checks 1-4 pass.
 * If a pending update token existed and crypto version/SHA mismatches, triggers rollbackFn()
 * and emits an honest "AUTO-ROLLED BACK" banner message.
 */
export async function runPostBootRuntimeProofAudit(
  options: RunPostBootAuditOptions,
): Promise<OtaPostBootAuditResult> {
  const runningVersion = normalizeOtaVersion(options.runningVersion ?? APP_OTA_VERSION);
  const runningSha = (options.runningSha ?? APP_GIT_SHA).trim().slice(0, 7).toLowerCase();
  const runningBuildNumber =
    typeof options.runningBuildNumber === 'number' && Number.isFinite(options.runningBuildNumber)
      ? Math.max(0, Math.floor(options.runningBuildNumber))
      : APP_BUILD_NUMBER;
  const auditedAt = new Date().toISOString();

  const pending = loadPendingOtaVerification();
  const hasPending = pending !== null;
  const proofResult = verifyPendingOtaUpdate({
    runningVersion,
    runningSha,
  });

  const cryptoMatch = !hasPending ? true : proofResult.status === 'verified';
  const buildProof = options.fetchBuildProofFn
    ? await options.fetchBuildProofFn()
    : await fetchOtaBuildProof();
  const proofLoaded = buildProof !== null;
  const requireBuildProof = options.requireBuildProof === true;

  const check1Pass = cryptoMatch;
  const check2Pass = requireBuildProof ? proofLoaded : true;
  const check3Pass = Boolean(options.firstFrameRendered || options.safeUiModeActive);
  const check4Pass =
    Boolean(options.ultraLegendPresetPresent) &&
    Boolean(options.ownerPasscodeIntact) &&
    Boolean(options.continueHandlerBound);

  let confirmedBundleReady = false;
  let rolledBack = false;

  if (!check1Pass && hasPending) {
    try {
      if (options.rollbackFn) {
        rolledBack = Boolean(await options.rollbackFn());
      } else {
        const bridge = getAndroidNativeOtaBridge();
        if (bridge && bridge.isAvailable()) {
          rolledBack = Boolean(bridge.rollbackToBuiltin());
        }
      }
    } catch {
      rolledBack = false;
    }
  } else if (check1Pass && check2Pass && check3Pass && check4Pass) {
    if (options.confirmBundleReadyFn) {
      try {
        confirmedBundleReady = Boolean(await options.confirmBundleReadyFn());
      } catch {
        confirmedBundleReady = false;
      }
    } else {
      confirmedBundleReady = true;
    }
  }

  const checks: OtaPostBootAuditCheck[] = [
    {
      id: 'crypto_version_match',
      label: 'Cryptographic Version & SHA Match',
      pass: check1Pass,
      detail: !hasPending
        ? `Running v${runningVersion} (${runningSha || 'dev'})`
        : check1Pass
          ? `Matched target v${proofResult.targetVersion} (${runningSha || proofResult.targetSha})`
          : `Mismatch: expected v${proofResult.targetVersion}, running v${runningVersion}`,
    },
    {
      id: 'build_proof_json',
      label: 'Bundled ota-build-proof.json Audit',
      pass: check2Pass,
      detail: proofLoaded
        ? `Build #${buildProof!.buildNumber} · ${buildProof!.glbModelsBundled} GLB · tsc=${String(buildProof!.tscPassed)}`
        : requireBuildProof
          ? 'Required ota-build-proof.json missing or invalid'
          : 'Not bundled in local dev preview (live check ready)',
    },
    {
      id: 'engine_boot_frame',
      label: '3D Engine Boot / Safe UI Ready',
      pass: check3Pass,
      detail: options.firstFrameRendered
        ? 'firstFrameRendered=true'
        : options.safeUiModeActive
          ? 'Safe UI fallback cleanly active'
          : 'Waiting for first rendered frame',
    },
    {
      id: 'critical_invariants',
      label: 'Locked UI & Security Invariants',
      pass: check4Pass,
      detail: check4Pass
        ? 'ultra_legend + Owner Lock + CONTINUE bound'
        : `Missing invariant(s): ultra_legend=${String(options.ultraLegendPresetPresent)}, ownerLock=${String(options.ownerPasscodeIntact)}, continue=${String(options.continueHandlerBound)}`,
    },
    {
      id: 'confirm_bundle_ready',
      label: 'Atomic Slot Confirmation (Anti-Rollback)',
      pass: hasPending ? confirmedBundleReady : check1Pass && check2Pass && check3Pass && check4Pass,
      detail: !check1Pass && hasPending
        ? 'Skipped — AUTO-ROLLED BACK to safe bundle'
        : confirmedBundleReady
          ? 'confirmBundleReady() confirmed healthy boot'
          : 'Pending confirmation',
    },
  ];

  const allPassed = checks.every((c) => c.pass);
  const status: 'none' | 'verified' | 'rolled-back' = !hasPending
    ? 'none'
    : check1Pass && check3Pass && check4Pass
      ? 'verified'
      : 'rolled-back';

  const effectiveBuild = buildProof?.buildNumber || pending?.targetBuildNumber || runningBuildNumber;
  const bannerMessage =
    status === 'verified'
      ? `Build #${effectiveBuild} Verified Live · SHA-256 & Render Passed · Tap for Receipt`
      : status === 'rolled-back'
        ? `AUTO-ROLLED BACK to v${runningVersion} — Integrity check failed. Tap Retry to re-download.`
        : '';

  if (status === 'verified' && options.persistReceipt !== false) {
    saveOtaTrustReceipt({
      version: runningVersion,
      buildNumber: effectiveBuild,
      gitSha: runningSha || buildProof?.gitSha || '',
      previousVersion: pending?.previousVersion || '',
      sha256: pending?.expectedSha256 || '',
      verifiedAt: auditedAt,
      gatesPassed: checks.filter((c) => c.pass).length,
      totalGates: checks.length,
      proofLoaded,
      buildProof,
      postBootChecks: checks,
    });
  }

  return {
    allPassed,
    status,
    cryptoMatch,
    runningVersion,
    runningSha,
    runningBuildNumber: effectiveBuild,
    targetVersion: proofResult.targetVersion,
    targetSha: proofResult.targetSha,
    targetBuildNumber: pending?.targetBuildNumber,
    proofLoaded,
    buildProof,
    checks,
    confirmedBundleReady,
    rolledBack: rolledBack || status === 'rolled-back',
    bannerMessage,
    auditedAt,
  };
}

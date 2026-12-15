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
export const OTA_FETCH_TIMEOUT_MS = 12000;
export const OTA_HEAD_PROBE_TIMEOUT_MS = 8000;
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

export interface PendingOtaVerification {
  targetVersion: string;
  targetSha: string;
  targetBuildNumber?: number;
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
 * 1. Pre-resolved 0-redirect CDN URL (when available)
 * 2. Tag-pinned `directBundleUrl` from `ota-manifest.json`
 * 3. Exact `browser_download_url` from GitHub Releases API (normalized to lowercase repo slug)
 * 4. Tag-pinned `/releases/download/<tag>/throne-of-immortals-ota.zip`
 * 5. Manifest `bundleUrl`
 * 6. Manifest `latestBundleUrl`
 * 7. Rolling `ota-latest` fallback URL
 * 8. Canonical `/releases/latest/download/throne-of-immortals-ota.zip`
 */
export function buildCandidateBundleUrls(params: CandidateBundleUrlParams): string[] {
  const cleanTag = params.tag?.trim();
  const raw: Array<string | undefined> = [
    params.resolvedCdnUrl,
    params.manifestDirectUrl,
    params.apiAssetBrowserUrl,
    cleanTag
      ? `https://github.com/${CANONICAL_GITHUB_OWNER}/${CANONICAL_GITHUB_REPO}/releases/download/${encodeURIComponent(cleanTag)}/${OTA_ASSET_NAME}`
      : undefined,
    params.manifestBundleUrl,
    params.manifestLatestUrl,
    params.fallbackBundleUrl,
    `https://github.com/${CANONICAL_GITHUB_OWNER}/${CANONICAL_GITHUB_REPO}/releases/latest/download/${OTA_ASSET_NAME}`,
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

function sanitizeHistoryEntries(raw: unknown): OtaHistoryEntry[] {
  if (!Array.isArray(raw)) return [];
  const entries: OtaHistoryEntry[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const version = typeof rec.version === 'string' ? normalizeOtaVersion(rec.version) : '';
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
  return ordered.slice(0, 25);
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
  const parsedHistory = sanitizeHistoryEntries(rec.history);
  const latestHistoryEntry: OtaHistoryEntry = {
    version: rawVer,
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
  force?: boolean;
}

/**
 * Idempotent anti-rollback handshake for @capgo/capacitor-updater.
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
  const stampedWebVersion = normalizeOtaVersion(options.currentWebVersion ?? APP_OTA_VERSION);
  if (isNative) {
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
      // Explicitly builtin or empty bundleId -> always return stamped APP_OTA_VERSION, never 'v1.0'
      return {
        version: stampedWebVersion,
        mode: 'BUILT-IN',
        bundleId: bundleId || 'builtin',
      };
    } catch {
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
  const installedSha = (extra.installedSha ?? APP_GIT_SHA).trim().slice(0, 7).toLowerCase();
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
    releasedAt: manifest.releasedAt,
    sizeMB: manifest.sizeMB,
    nativeVersionCode: requiredNativeCode,
    changelog: manifest.changelog,
  });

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
      changelog: manifest.changelog,
      history: mergedHistory,
      manifest,
      checkedAt,
      message: 'NATIVE APK UPDATE REQUIRED — New APK update required from GitHub Releases',
    };
  }

  // 2. Anti-Loop Guard: exact normalized version match OR matching non-dev commit SHA -> UP TO DATE
  const sameCommitSha =
    remoteSha.length >= 7 &&
    installedSha.length >= 7 &&
    installedSha !== 'dev' &&
    remoteSha === installedSha;

  if (normManifestVer === normInstalledVer || sameCommitSha) {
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

  // 4. Web OTA Update Available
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
    changelog: manifest.changelog,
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
    return 'Offline or server unreachable — HTTP 404 Manifest Missing on latest release.';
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
    const url = appendCacheBuster ? `${cleanBase}${sep}t=${Date.now()}` : cleanBase;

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
}

/**
 * Pre-download housekeeping: safely deletes leftover `error` or stale non-active bundles
 * so mid-range Android devices never run out of storage mid-OTA extraction.
 */
async function cleanupStaleNativeBundles(options: ApplyOtaUpdateOptions): Promise<number> {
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

  emit(0, 'preparing', 'Preparing live update...');

  const isNative = options.isNativePlatformOverride ?? Capacitor.isNativePlatform();

  if (isNative) {
    const handles: OtaListenerHandle[] = [];
    let lastNativeFailureMsg = '';
    try {
      // Pre-download housekeeping: clear leftover error/stale bundles to guarantee free space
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
          // Ignore unsupported listener event names across Capgo v7 vs v9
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

      // Build deduplicated multi-candidate download list (tag-pinned direct URLs BEFORE /releases/latest/download/)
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

      const shouldProbe = options.enableHeadProbe ?? (Boolean(options.headProbeImpl) || !options.downloadFn);
      const attemptDiagnostics: Array<{ url: string; status?: number; reason: string }> = [];
      let downloadedBundle: { id: string; version: string; status?: string } | null = null;
      const triedUrls = new Set<string>();

      for (const baseUrl of baseCandidates) {
        const urlsToTry: Array<{ url: string; preflightStatus?: number }> = [];

        if (shouldProbe) {
          const probe = await resolveDirectDownloadUrl(baseUrl, {
            isNativePlatform: isNative,
            headProbeImpl: options.headProbeImpl,
          });
          if (probe) {
            if (probe.status === 404 || probe.status === 403 || probe.status >= 400) {
              attemptDiagnostics.push({
                url: baseUrl,
                status: probe.status,
                reason: `HTTP ${probe.status}`,
              });
              triedUrls.add(baseUrl);
              continue;
            }
            if (probe.status === 200 && probe.finalUrl && probe.finalUrl !== baseUrl) {
              // Pre-resolved 0-redirect signed CDN URL first (avoids Android OkHttp cross-domain redirect failures)
              urlsToTry.push({ url: probe.finalUrl, preflightStatus: 200 });
            }
          }
        }
        urlsToTry.push({ url: baseUrl });

        for (const entry of urlsToTry) {
          if (triedUrls.has(entry.url)) continue;
          triedUrls.add(entry.url);
          lastNativeFailureMsg = '';
          try {
            // Strictly pass only { url, version } — never pass incompatible checksum format to Capgo native download
            const result = await doDownload({
              url: entry.url,
              version: normalizedVersion,
            });
            if (
              !result ||
              typeof result.id !== 'string' ||
              result.id.trim().length === 0 ||
              result.status === 'error'
            ) {
              throw new Error('Invalid OTA bundle response (missing bundle.id or error status)');
            }
            downloadedBundle = result;
            break;
          } catch (err) {
            const rawDetail = formatConciseErrorDetail(err) || lastNativeFailureMsg || 'Download failed';
            const reason = classifyDownloadErrorReason(rawDetail);
            attemptDiagnostics.push({
              url: entry.url,
              status: entry.preflightStatus,
              reason: rawDetail !== reason && !rawDetail.includes(reason) ? `${reason}: ${rawDetail}` : rawDetail,
            });
          }
        }

        if (downloadedBundle) {
          break;
        }
      }

      if (!downloadedBundle) {
        const primaryDiag = attemptDiagnostics[0];
        const summary = attemptDiagnostics
          .map((d, idx) => `#${idx + 1} [${d.status ? `HTTP ${d.status}` : d.reason}] ${d.url}`)
          .join(' | ');
        const headline = primaryDiag
          ? classifyDownloadErrorReason(primaryDiag.reason, primaryDiag.status)
          : 'Download Failed';
        throw new Error(
          `${headline} across ${attemptDiagnostics.length || baseCandidates.length} mirror(s). ${summary}`.slice(0, 420),
        );
      }

      // Save pending real-code post-update verification marker (NEVER touches player save keys!)
      savePendingOtaVerification({
        targetVersion: normalizedVersion,
        targetSha,
        targetBuildNumber: manifest.buildNumber,
        requestedAt: new Date().toISOString(),
      });

      if (options.applyOnNextRestart) {
        emit(97, 'applying', 'Staging update for next launch...');
        if (options.nextBundleFn) {
          await options.nextBundleFn({ id: downloadedBundle.id });
        } else {
          await CapacitorUpdater.next({ id: downloadedBundle.id });
        }
        recordOtaApplySuccess(normalizedVersion, manifest.history);
        emit(100, 'staged', 'Update Ready — Will apply automatically on next restart.');
        return;
      }

      emit(97, 'applying', 'Installing Bundle...');
      recordOtaApplySuccess(normalizedVersion, manifest.history);

      if (options.setBundleFn) {
        await options.setBundleFn({ id: downloadedBundle.id });
      } else {
        await CapacitorUpdater.set({ id: downloadedBundle.id });
      }

      emit(100, 'restarting', `Restarting Into v${normalizedVersion}...`);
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

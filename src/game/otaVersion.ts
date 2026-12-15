/**
 * Canonical GitHub repository coordinates (strictly lowercase repo slug to prevent
 * cross-domain 301/302 redirect chains on Android CapacitorUpdater).
 */
export const CANONICAL_GITHUB_OWNER = 'bhattacharyareena1986-create';
export const CANONICAL_GITHUB_REPO = 'big-big';
export const OTA_ASSET_NAME = 'throne-of-immortals-ota.zip';
export const OTA_MANIFEST_NAME = 'ota-manifest.json';

function readDefinedString(val: unknown, fallback: string): string {
  return typeof val === 'string' && val.trim().length > 0 ? val.trim() : fallback;
}

function readDefinedPositiveInt(val: unknown, fallback: number): number {
  return typeof val === 'number' && Number.isFinite(val) && val >= 0 ? Math.floor(val) : fallback;
}

/**
 * Baked-in cryptographic build identity stamped by Vite at build time.
 * Used for genuine post-update verification (prevents fake updates / ghost reloads).
 */
export const APP_OTA_VERSION: string = readDefinedString(
  typeof __APP_OTA_VERSION__ !== 'undefined'
    ? __APP_OTA_VERSION__
    : typeof __APP_WEB_VERSION__ !== 'undefined'
      ? __APP_WEB_VERSION__
      : undefined,
  '1.0.0',
).replace(/^v(?=\d)/i, '');

/**
 * Backwards-compatible alias for APP_OTA_VERSION.
 */
export const CURRENT_WEB_VERSION: string = APP_OTA_VERSION;

export const APP_GIT_SHA: string = readDefinedString(
  typeof __APP_GIT_SHA__ !== 'undefined' ? __APP_GIT_SHA__ : undefined,
  'dev',
).slice(0, 7);

export const APP_BUILD_NUMBER: number = readDefinedPositiveInt(
  typeof __APP_BUILD_NUMBER__ !== 'undefined' ? __APP_BUILD_NUMBER__ : undefined,
  0,
);

export const APP_BUILD_TIMESTAMP: string = readDefinedString(
  typeof __APP_BUILD_TIMESTAMP__ !== 'undefined' ? __APP_BUILD_TIMESTAMP__ : undefined,
  '',
);

/**
 * Native Android wrapper version code.
 * Increment ONLY when native Android resources or plugins change
 * (launcher icon, app name, AndroidManifest permissions, or new native plugins).
 */
export const NATIVE_VERSION_CODE: number = Math.max(
  1,
  readDefinedPositiveInt(
    typeof __APP_NATIVE_BUILD_CODE__ !== 'undefined' ? __APP_NATIVE_BUILD_CODE__ : undefined,
    1,
  ),
);

/**
 * Native Android wrapper versionName (semver string compared against manifest `minNativeVersion`).
 */
export const NATIVE_VERSION_NAME = '1.0';

/**
 * Primary GitHub Releases Latest direct OTA manifest URL (strictly lowercase repo slug).
 * Zero 60/hr GitHub API rate limit; fetched via native CapacitorHttp on Android to bypass WebView CORS.
 */
export const OTA_MANIFEST_URL =
  `https://github.com/${CANONICAL_GITHUB_OWNER}/${CANONICAL_GITHUB_REPO}/releases/latest/download/${OTA_MANIFEST_NAME}`;

/**
 * Secondary direct manifest URL on the rolling `ota-latest` tag for backwards compatibility.
 */
export const OTA_LEGACY_MANIFEST_URL =
  `https://github.com/${CANONICAL_GITHUB_OWNER}/${CANONICAL_GITHUB_REPO}/releases/download/ota-latest/${OTA_MANIFEST_NAME}`;

/**
 * Secondary GitHub Releases API fallback if direct ota-manifest.json is unavailable.
 */
export const OTA_GITHUB_RELEASES_API_URL =
  `https://api.github.com/repos/${CANONICAL_GITHUB_OWNER}/${CANONICAL_GITHUB_REPO}/releases/latest`;

/**
 * Fallback direct APK download URL for native-only updates.
 */
export const OTA_FALLBACK_APK_URL =
  `https://github.com/${CANONICAL_GITHUB_OWNER}/${CANONICAL_GITHUB_REPO}/releases/latest/download/app-debug.apk`;

export interface CumulativeRollupCommitLike {
  sha?: string;
  date?: string;
  message?: string;
}

export interface CumulativeRollupManifestLike {
  version?: string;
  webVersion?: string;
  commitSha?: string;
  buildNumber?: number;
  changelog?: string[];
  commitHistory?: CumulativeRollupCommitLike[];
  history?: Array<{
    version?: string;
    commitSha?: string;
    buildNumber?: number;
    changelog?: string[];
  }>;
}

export interface CumulativeRollupResult {
  isUpdateAvailable: boolean;
  isCumulative: boolean;
  isDowngradeBlocked: boolean;
  missedPushCount: number;
  fromBuild: number;
  toBuild: number;
  fromSha: string;
  toSha: string;
  includedChanges: string[];
}

/**
 * Pure cumulative rollup calculator supporting unlimited missed pushes in 1 jump
 * (e.g. Build #12 -> #16 = 4 missed pushes; Build #12 -> #100 = 88 missed pushes)
 * with a strict monotonic no-downgrade guard (Build #11 ignored when running #12).
 */
export function computeCumulativeRollup(
  currentSha: string,
  currentBuild: number,
  manifest: CumulativeRollupManifestLike | null | undefined,
): CumulativeRollupResult {
  const normCurrentSha = String(currentSha || '').trim().toLowerCase().slice(0, 7);
  const safeCurrentBuild =
    typeof currentBuild === 'number' && Number.isFinite(currentBuild) && currentBuild > 0
      ? Math.floor(currentBuild)
      : 0;

  if (!manifest || typeof manifest !== 'object') {
    return {
      isUpdateAvailable: false,
      isCumulative: false,
      isDowngradeBlocked: false,
      missedPushCount: 0,
      fromBuild: safeCurrentBuild,
      toBuild: safeCurrentBuild,
      fromSha: normCurrentSha,
      toSha: normCurrentSha,
      includedChanges: [],
    };
  }

  const normRemoteSha = String(manifest.commitSha || '').trim().toLowerCase().slice(0, 7);
  const remoteBuild =
    typeof manifest.buildNumber === 'number' && Number.isFinite(manifest.buildNumber) && manifest.buildNumber > 0
      ? Math.floor(manifest.buildNumber)
      : 0;

  // Strict monotonic no-downgrade guard: reject older remote builds (e.g. #11 when on #12)
  if (safeCurrentBuild > 0 && remoteBuild > 0 && remoteBuild < safeCurrentBuild) {
    return {
      isUpdateAvailable: false,
      isCumulative: false,
      isDowngradeBlocked: true,
      missedPushCount: 0,
      fromBuild: safeCurrentBuild,
      toBuild: remoteBuild,
      fromSha: normCurrentSha,
      toSha: normRemoteSha,
      includedChanges: [],
    };
  }

  const sameSha =
    normCurrentSha.length >= 7 &&
    normCurrentSha !== 'dev' &&
    normRemoteSha.length >= 7 &&
    normCurrentSha === normRemoteSha;

  const sameBuild = safeCurrentBuild > 0 && remoteBuild > 0 && remoteBuild === safeCurrentBuild;

  if (sameSha || (sameBuild && (!normRemoteSha || !normCurrentSha || normCurrentSha === 'dev'))) {
    return {
      isUpdateAvailable: false,
      isCumulative: false,
      isDowngradeBlocked: false,
      missedPushCount: 0,
      fromBuild: safeCurrentBuild,
      toBuild: remoteBuild || safeCurrentBuild,
      fromSha: normCurrentSha,
      toSha: normRemoteSha || normCurrentSha,
      includedChanges: [],
    };
  }

  const buildDelta =
    safeCurrentBuild > 0 && remoteBuild > safeCurrentBuild ? remoteBuild - safeCurrentBuild : 0;

  // Count missed commits from manifest.commitHistory up to currentSha
  let missedCommits = 0;
  const includedChanges: string[] = [];
  const seenChanges = new Set<string>();
  const addChange = (line: unknown) => {
    if (typeof line !== 'string') return;
    const clean = line.trim();
    if (!clean || seenChanges.has(clean)) return;
    seenChanges.add(clean);
    includedChanges.push(clean);
  };

  if (Array.isArray(manifest.commitHistory) && manifest.commitHistory.length > 0) {
    if (normCurrentSha.length >= 7 && normCurrentSha !== 'dev') {
      const idx = manifest.commitHistory.findIndex(
        (c) => String(c?.sha || '').trim().toLowerCase().slice(0, 7) === normCurrentSha,
      );
      if (idx > 0) {
        missedCommits = idx;
        for (const c of manifest.commitHistory.slice(0, idx)) {
          addChange(c?.message);
        }
      } else if (idx === -1) {
        // Older than the manifest's commit window -> all entries in window + buildDelta carry the true count
        missedCommits = manifest.commitHistory.length;
        for (const c of manifest.commitHistory) {
          addChange(c?.message);
        }
      }
    } else {
      missedCommits = manifest.commitHistory.length;
      for (const c of manifest.commitHistory) {
        addChange(c?.message);
      }
    }
  }

  if (Array.isArray(manifest.changelog)) {
    for (const line of manifest.changelog) {
      addChange(line);
    }
  }

  if (Array.isArray(manifest.history)) {
    for (const h of manifest.history) {
      if (safeCurrentBuild > 0 && typeof h?.buildNumber === 'number' && h.buildNumber <= safeCurrentBuild) {
        break;
      }
      if (Array.isArray(h?.changelog)) {
        for (const line of h.changelog) {
          addChange(line);
        }
      }
    }
  }

  const missedPushCount = Math.max(1, buildDelta, missedCommits);

  return {
    isUpdateAvailable: true,
    isCumulative: missedPushCount > 1,
    isDowngradeBlocked: false,
    missedPushCount,
    fromBuild: safeCurrentBuild,
    toBuild: remoteBuild,
    fromSha: normCurrentSha,
    toSha: normRemoteSha,
    includedChanges: includedChanges.slice(0, 40),
  };
}


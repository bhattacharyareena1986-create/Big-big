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

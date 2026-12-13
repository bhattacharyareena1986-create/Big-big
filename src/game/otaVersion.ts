declare const __APP_WEB_VERSION__: string | undefined;

/**
 * Web bundle version injected at build time by Vite (`VITE_APP_VERSION` / `VITE_APP_WEB_VERSION`).
 * Defaults to `'1.0.0'` in local development and is stamped monotonically by
 * GitHub Actions on every release push (e.g., `9.0.42-a1b2c3d`).
 */
export const CURRENT_WEB_VERSION: string =
  typeof __APP_WEB_VERSION__ === 'string' && __APP_WEB_VERSION__.trim().length > 0
    ? __APP_WEB_VERSION__.trim()
    : '1.0.0';

/**
 * Native Android wrapper version code.
 * Increment ONLY when native Android resources or plugins change
 * (launcher icon, app name, AndroidManifest permissions, or new native plugins).
 */
export const NATIVE_VERSION_CODE = 1;

/**
 * Native Android wrapper versionName (semver string compared against manifest `minNativeVersion`).
 */
export const NATIVE_VERSION_NAME = '1.0';

/**
 * Primary GitHub Releases Latest direct OTA manifest URL.
 * Zero 60/hr GitHub API rate limit; fetched via native CapacitorHttp on Android to bypass WebView CORS.
 */
export const OTA_MANIFEST_URL =
  'https://github.com/bhattacharyareena1986-create/Big-big/releases/latest/download/ota-manifest.json';

/**
 * Secondary direct manifest URL on the rolling `ota-latest` tag for backwards compatibility.
 */
export const OTA_LEGACY_MANIFEST_URL =
  'https://github.com/bhattacharyareena1986-create/Big-big/releases/download/ota-latest/ota-manifest.json';

/**
 * Secondary GitHub Releases API fallback if direct ota-manifest.json is unavailable.
 */
export const OTA_GITHUB_RELEASES_API_URL =
  'https://api.github.com/repos/bhattacharyareena1986-create/Big-big/releases/latest';

/**
 * Fallback direct APK download URL for native-only updates.
 */
export const OTA_FALLBACK_APK_URL =
  'https://github.com/bhattacharyareena1986-create/Big-big/releases/latest/download/app-debug.apk';

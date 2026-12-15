import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  APP_GIT_SHA,
  APP_OTA_VERSION,
  CANONICAL_GITHUB_OWNER,
  CANONICAL_GITHUB_REPO,
  OTA_ASSET_NAME,
  OTA_FETCH_TIMEOUT_MS,
  OTA_FOREGROUND_COOLDOWN_MS,
  OTA_MAX_FAILED_ATTEMPTS,
  OTA_PENDING_VERIFICATION_KEY,
  applyOtaUpdate,
  buildCandidateBundleUrls,
  checkForGameUpdate,
  classifyOtaManifest,
  clearPendingOtaVerification,
  clearWebViewCachesOnNativeStartup,
  compareNumericVersionStrings,
  computeDownloadTiming,
  formatBytesToMB,
  getActiveInstalledBundleInfo,
  getActiveInstalledWebVersion,
  loadPendingOtaVerification,
  mergeUpdateHistory,
  normalizeGitHubRepoUrl,
  normalizeOtaVersion,
  notifyOtaAppReadyOnce,
  parseGitHubReleaseToOtaManifest,
  parseOtaManifest,
  resetOtaRuntimeMutexesForTest,
  sanitizeReleaseNoteLine,
  sanitizeReleaseNotesMarkdown,
  savePendingOtaVerification,
  verifyPendingOtaUpdate,
  type OtaDownloadProgress,
} from './otaUpdateService';
import {
  CURRENT_WEB_VERSION,
  NATIVE_VERSION_CODE,
  NATIVE_VERSION_NAME,
  OTA_GITHUB_RELEASES_API_URL,
  OTA_LEGACY_MANIFEST_URL,
  OTA_MANIFEST_URL,
} from './otaVersion';

test('otaVersion exports strictly lowercase big-big canonical URLs and defaults', () => {
  assert.equal(CURRENT_WEB_VERSION, '1.0.0');
  assert.equal(NATIVE_VERSION_CODE, 1);
  assert.equal(NATIVE_VERSION_NAME, '1.0');
  assert.equal(CANONICAL_GITHUB_OWNER, 'bhattacharyareena1986-create');
  assert.equal(CANONICAL_GITHUB_REPO, 'big-big');
  assert.equal(OTA_ASSET_NAME, 'throne-of-immortals-ota.zip');
  assert.equal(
    OTA_MANIFEST_URL,
    `https://github.com/${CANONICAL_GITHUB_OWNER}/big-big/releases/latest/download/ota-manifest.json`,
  );
  assert.equal(
    OTA_LEGACY_MANIFEST_URL,
    `https://github.com/${CANONICAL_GITHUB_OWNER}/big-big/releases/download/ota-latest/ota-manifest.json`,
  );
  assert.equal(
    OTA_GITHUB_RELEASES_API_URL,
    `https://api.github.com/repos/${CANONICAL_GITHUB_OWNER}/big-big/releases/latest`,
  );
  assert.equal(OTA_FETCH_TIMEOUT_MS, 12000);
  assert.equal(OTA_MAX_FAILED_ATTEMPTS, 2);
  assert.equal(OTA_FOREGROUND_COOLDOWN_MS, 5 * 60 * 1000);
});

test('normalizeGitHubRepoUrl normalizes mixed-case repo slugs to strictly lowercase big-big', () => {
  const mixedSlug = ['Big', 'big'].join('-');
  const upperSlug = ['BIG', 'BIG'].join('-');
  assert.equal(
    normalizeGitHubRepoUrl(
      `https://github.com/${CANONICAL_GITHUB_OWNER}/${mixedSlug}/releases/latest/download/${OTA_ASSET_NAME}`,
    ),
    `https://github.com/${CANONICAL_GITHUB_OWNER}/big-big/releases/latest/download/${OTA_ASSET_NAME}`,
  );
  assert.equal(
    normalizeGitHubRepoUrl(
      `https://api.github.com/repos/${CANONICAL_GITHUB_OWNER}/${upperSlug}/releases/latest`,
    ),
    `https://api.github.com/repos/${CANONICAL_GITHUB_OWNER}/big-big/releases/latest`,
  );
});

test('buildCandidateBundleUrls prioritizes tag-pinned direct URLs strictly BEFORE /releases/latest/download/', () => {
  const mixedSlug = ['Big', 'big'].join('-');
  const candidates = buildCandidateBundleUrls({
    tag: 'debug-apk-build-14-1',
    apiAssetBrowserUrl: `https://github.com/${CANONICAL_GITHUB_OWNER}/${mixedSlug}/releases/download/debug-apk-build-14-1/${OTA_ASSET_NAME}`,
    manifestDirectUrl: `https://github.com/${CANONICAL_GITHUB_OWNER}/big-big/releases/download/debug-apk-build-14-1/${OTA_ASSET_NAME}`,
    manifestLatestUrl: `https://github.com/${CANONICAL_GITHUB_OWNER}/${mixedSlug}/releases/latest/download/${OTA_ASSET_NAME}`,
    fallbackBundleUrl: `https://github.com/${CANONICAL_GITHUB_OWNER}/big-big/releases/download/ota-latest/ota-bundle.zip`,
  });

  assert.equal(candidates.length, 3, 'Duplicate tag-pinned & latest URLs must be deduplicated after lowercase normalization');
  assert.equal(
    candidates[0],
    `https://github.com/${CANONICAL_GITHUB_OWNER}/big-big/releases/download/debug-apk-build-14-1/${OTA_ASSET_NAME}`,
  );
  assert.equal(
    candidates[1],
    `https://github.com/${CANONICAL_GITHUB_OWNER}/big-big/releases/latest/download/${OTA_ASSET_NAME}`,
  );
  assert.equal(
    candidates[2],
    `https://github.com/${CANONICAL_GITHUB_OWNER}/big-big/releases/download/ota-latest/ota-bundle.zip`,
  );
  for (const url of candidates) {
    assert.ok(!url.includes(mixedSlug), `Mixed-case slug must never survive in candidate URL: ${url}`);
  }
});

test('classifyOtaManifest enforces normalized anti-loop equality (v9.0.10 === 9.0.10), native-apk guard, and 2-failure skip', () => {
  const manifest = parseOtaManifest({
    version: 'v9.0.14-abc1234',
    webVersion: '9.0.14-abc1234',
    tag: 'debug-apk-build-14-1',
    buildNumber: 14,
    nativeBuildCode: 1,
    nativeVersionCode: 1,
    minNativeVersion: '1.0',
    assetName: OTA_ASSET_NAME,
    directBundleUrl: `https://github.com/${CANONICAL_GITHUB_OWNER}/big-big/releases/download/debug-apk-build-14-1/${OTA_ASSET_NAME}`,
    latestBundleUrl: `https://github.com/${CANONICAL_GITHUB_OWNER}/big-big/releases/latest/download/${OTA_ASSET_NAME}`,
    bundleUrl: `https://github.com/${CANONICAL_GITHUB_OWNER}/big-big/releases/download/debug-apk-build-14-1/${OTA_ASSET_NAME}`,
    apkUrl: `https://github.com/${CANONICAL_GITHUB_OWNER}/big-big/releases/latest/download/app-debug.apk`,
    sizeBytes: 5_054_136,
    sizeMB: '4.82',
    sha256: 'a'.repeat(64),
    publishedAt: '2026-12-11T06:00:00Z',
    changelog: ['Improved shader speed', 'Added Koda winter coat'],
    history: [
      {
        version: '9.0.13-old1234',
        releasedAt: '2026-12-10T06:00:00Z',
        sizeMB: '4.75',
        changelog: ['Initial OTA patch'],
      },
    ],
  });
  assert.ok(manifest);
  assert.equal(manifest.version, '9.0.14-abc1234');
  assert.equal(manifest.tag, 'debug-apk-build-14-1');
  assert.equal(manifest.buildNumber, 14);
  assert.equal(normalizeOtaVersion('v9.0.14-abc1234'), '9.0.14-abc1234');

  // 1. Same native code, newer webVersion -> ota-web
  const otaWeb = classifyOtaManifest(manifest, '1.0.0', 1);
  assert.equal(otaWeb.status, 'update-available');
  assert.equal(otaWeb.updateType, 'ota-web');
  assert.equal(otaWeb.sizeMB, '4.82');
  assert.equal(otaWeb.history.length, 2);

  // 2. Normalized anti-loop match (v9.0.14-abc1234 vs 9.0.14-abc1234) -> up-to-date, never re-triggers
  const upToDate = classifyOtaManifest(manifest, 'v9.0.14-abc1234', 1);
  assert.equal(upToDate.status, 'up-to-date');
  assert.equal(upToDate.updateType, undefined);
  assert.equal(upToDate.history.length, 2);

  // 3. Higher nativeVersionCode -> native-apk
  const nativeCodeManifest = parseOtaManifest({ ...manifest, nativeBuildCode: 2, nativeVersionCode: 2 });
  assert.ok(nativeCodeManifest);
  const nativeUpdateByCode = classifyOtaManifest(nativeCodeManifest, '9.0.14-abc1234', 1);
  assert.equal(nativeUpdateByCode.status, 'update-available');
  assert.equal(nativeUpdateByCode.updateType, 'native-apk');
  assert.equal(nativeUpdateByCode.latestNativeCode, 2);
  assert.ok(nativeUpdateByCode.message?.includes('NATIVE APK UPDATE REQUIRED'));
  assert.ok(nativeUpdateByCode.message?.includes('New APK update required from GitHub Releases'));

  // 4. Higher minNativeVersion string -> native-apk even when nativeVersionCode === 1
  const minNativeManifest = parseOtaManifest({ ...manifest, nativeBuildCode: 1, nativeVersionCode: 1, minNativeVersion: '2.0' });
  assert.ok(minNativeManifest);
  const nativeUpdateBySemver = classifyOtaManifest(minNativeManifest, '1.0.0', 1, [], '2026-12-13T00:00:00Z', {
    installedNativeName: '1.0',
  });
  assert.equal(nativeUpdateBySemver.status, 'update-available');
  assert.equal(nativeUpdateBySemver.updateType, 'native-apk');
  assert.ok(nativeUpdateBySemver.message?.includes('NATIVE APK UPDATE REQUIRED'));
  assert.ok(nativeUpdateBySemver.message?.includes('New APK update required from GitHub Releases'));
  assert.equal(compareNumericVersionStrings('2.0', '1.0'), 1);
  assert.equal(compareNumericVersionStrings('1.0', '1.0.0'), 0);

  // 5. Anti-loop protection: after 2 failed install attempts for 9.0.60, skip retrying 9.0.60
  const brokenManifest = parseOtaManifest({ ...manifest, version: '9.0.60-bad0001', webVersion: '9.0.60-bad0001' });
  assert.ok(brokenManifest);
  const skipped = classifyOtaManifest(brokenManifest, '9.0.50-good001', 1, [], '2026-12-13T00:00:00Z', {
    lastFailedVersion: '9.0.60-bad0001',
    failedAttemptCount: 2,
  });
  assert.equal(skipped.status, 'up-to-date');
  assert.equal(skipped.skippedBrokenVersion, '9.0.60-bad0001');

  // 6. Newer version 9.0.61 unlocks immediately even while 9.0.60 is marked failed
  const newerManifest = parseOtaManifest({ ...manifest, version: '9.0.61-fix0002', webVersion: '9.0.61-fix0002' });
  assert.ok(newerManifest);
  const unblocked = classifyOtaManifest(newerManifest, '9.0.50-good001', 1, [], '2026-12-13T00:00:00Z', {
    lastFailedVersion: '9.0.60-bad0001',
    failedAttemptCount: 2,
  });
  assert.equal(unblocked.status, 'update-available');
  assert.equal(unblocked.updateType, 'ota-web');
  assert.equal(unblocked.latestVersion, '9.0.61-fix0002');
});

test('applyOtaUpdate resolves 0-redirect CDN URL via HEAD probe, falls back from failing primary to succeeding secondary, emits 0..100 progress, and cleans up all listeners', async () => {
  resetOtaRuntimeMutexesForTest();
  const manifest = parseOtaManifest({
    version: '9.0.44-cdn001',
    tag: 'debug-apk-build-44-1',
    nativeBuildCode: 1,
    sizeBytes: 9_200_000,
    sha256: 'f'.repeat(64),
    directBundleUrl: `https://github.com/${CANONICAL_GITHUB_OWNER}/big-big/releases/download/debug-apk-build-44-1/${OTA_ASSET_NAME}`,
    latestBundleUrl: `https://github.com/${CANONICAL_GITHUB_OWNER}/big-big/releases/latest/download/${OTA_ASSET_NAME}`,
    fallbackBundleUrl: `https://github.com/${CANONICAL_GITHUB_OWNER}/big-big/releases/download/ota-latest/ota-bundle.zip`,
  });
  assert.ok(manifest);

  const listeners = new Map<string, (info: Record<string, unknown>) => void>();
  let removedListeners = 0;
  const attemptedDownloads: Array<{ url: string; version: string }> = [];
  const deletedStaleBundles: string[] = [];
  let setCalledWith: { id: string } | null = null;
  const progressEvents: OtaDownloadProgress[] = [];

  await applyOtaUpdate(manifest, (p) => progressEvents.push(p), {
    isNativePlatformOverride: true,
    skipReload: true,
    enableHeadProbe: true,
    getCurrentBundleFn: async () => ({ bundle: { id: 'builtin', version: '1.0.0' } }),
    listBundlesFn: async () => ({
      bundles: [
        { id: 'builtin', status: 'success' },
        { id: 'stale-err-1', status: 'error' },
        { id: 'stale-pending-2', status: 'pending' },
      ],
    }),
    deleteBundleFn: async ({ id }) => {
      deletedStaleBundles.push(id);
    },
    headProbeImpl: async (url) => {
      if (url.includes('debug-apk-build-44-1')) {
        return {
          status: 200,
          finalUrl: 'https://release-assets.githubusercontent.com/signed-44/throne-of-immortals-ota.zip',
          contentLength: 9_200_000,
        };
      }
      return { status: 200, finalUrl: url, contentLength: 9_200_000 };
    },
    addListenerImpl: async (eventName, fn) => {
      listeners.set(eventName, fn);
      return {
        remove: async () => {
          removedListeners += 1;
          listeners.delete(eventName);
        },
      };
    },
    downloadFn: async (req) => {
      attemptedDownloads.push(req);
      // Fail first attempt (pre-resolved CDN URL) so secondary tag-pinned URL proves fallback
      if (attemptedDownloads.length === 1) {
        listeners.get('downloadFailed')?.({ message: 'Transient CDN socket reset' });
        throw new Error('Transient CDN socket reset');
      }
      // Emit real native download progress events on succeeding fallback candidate
      listeners.get('download')?.({ percent: 25 });
      listeners.get('download')?.({ percent: 70 });
      listeners.get('download')?.({ percent: 95 });
      return { id: 'bundle-44-ok', version: req.version };
    },
    setBundleFn: async (bundle) => {
      setCalledWith = bundle;
    },
  });

  // Pre-download stale/error bundle cleanup must delete broken/pending bundles without deleting active builtin
  assert.deepEqual(deletedStaleBundles, ['stale-err-1', 'stale-pending-2']);

  // Must try pre-resolved 0-redirect CDN URL first, then fall back cleanly to tag-pinned direct URL
  assert.equal(attemptedDownloads.length, 2);
  assert.equal(
    attemptedDownloads[0].url,
    'https://release-assets.githubusercontent.com/signed-44/throne-of-immortals-ota.zip',
  );
  assert.equal(
    attemptedDownloads[1].url,
    `https://github.com/${CANONICAL_GITHUB_OWNER}/big-big/releases/download/debug-apk-build-44-1/${OTA_ASSET_NAME}`,
  );
  assert.equal(attemptedDownloads[1].version, '9.0.44-cdn001');
  assert.deepEqual(setCalledWith, { id: 'bundle-44-ok' });

  // Verify 0 -> 25 -> 70 -> 95 -> 97 -> 100 progress sequence
  assert.equal(progressEvents[0].percent, 0);
  assert.ok(progressEvents.some((p) => p.percent === 25));
  assert.ok(progressEvents.some((p) => p.percent === 70));
  assert.equal(progressEvents[progressEvents.length - 1].percent, 100);
  assert.equal(progressEvents[progressEvents.length - 1].phase, 'restarting');

  // Verify ALL registered listeners (updaterEvent, download, downloadFailed) were removed in finally
  assert.equal(removedListeners, 3);
  assert.equal(listeners.size, 0);
});

test('applyOtaUpdate surfaces exact HTTP status diagnostics when all candidates fail and still cleans up listeners', async () => {
  resetOtaRuntimeMutexesForTest();
  const manifest = parseOtaManifest({
    version: '9.0.99-fail',
    tag: 'debug-apk-build-99-1',
    directBundleUrl: `https://github.com/${CANONICAL_GITHUB_OWNER}/big-big/releases/download/debug-apk-build-99-1/${OTA_ASSET_NAME}`,
    latestBundleUrl: `https://github.com/${CANONICAL_GITHUB_OWNER}/big-big/releases/latest/download/${OTA_ASSET_NAME}`,
  });
  assert.ok(manifest);

  let removedCount = 0;
  await assert.rejects(
    async () => {
      await applyOtaUpdate(manifest, () => {}, {
        isNativePlatformOverride: true,
        skipReload: true,
        enableHeadProbe: true,
        headProbeImpl: async () => ({ status: 404 }),
        addListenerImpl: async () => ({
          remove: async () => {
            removedCount += 1;
          },
        }),
        downloadFn: async () => {
          throw new Error('Should be skipped on HTTP 404 HEAD');
        },
      });
    },
    (err: unknown) => {
      assert.ok(err instanceof Error);
      assert.ok(err.message.includes('HTTP 404'), `Expected HTTP 404 diagnostic, got: ${err.message}`);
      assert.ok(err.message.includes('debug-apk-build-99-1'), 'Expected attempted tag URL in diagnostic');
      return true;
    },
  );
  assert.equal(removedCount, 3, 'All listeners must be removed even when all candidates fail');
});

test('checkForGameUpdate returns graceful offline message on network failure, HTTP 404, or timeout', async () => {
  resetOtaRuntimeMutexesForTest();
  const resNetErr = await checkForGameUpdate({
    fetchImpl: async () => {
      throw new Error('ECONNREFUSED');
    },
    legacyManifestUrl: null,
    fallbackApiUrl: null,
    retryDelayMs: 0,
    installedVersionOverride: '1.0.0',
  });
  assert.equal(resNetErr.status, 'offline');
  assert.equal(resNetErr.installedVersion, '1.0.0');
  assert.ok(
    resNetErr.message?.includes('Offline or server unreachable — playing current version'),
    `Unexpected offline message: ${resNetErr.message}`,
  );

  const res404 = await checkForGameUpdate({
    fetchImpl: async () => new Response('Not Found', { status: 404 }),
    legacyManifestUrl: null,
    fallbackApiUrl: null,
    retryDelayMs: 0,
    installedVersionOverride: '1.0.0',
  });
  assert.equal(res404.status, 'offline');
  assert.ok(res404.message?.includes('HTTP 404'));

  const resTimeout = await checkForGameUpdate({
    timeoutMs: 25,
    retryDelayMs: 0,
    legacyManifestUrl: null,
    fallbackApiUrl: null,
    installedVersionOverride: '1.0.0',
    fetchImpl: (_input, init) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          const abortErr = new Error('The operation was aborted.');
          abortErr.name = 'AbortError';
          reject(abortErr);
        });
      }),
  });
  assert.equal(resTimeout.status, 'offline');
  assert.ok(/timeout|timed out/i.test(resTimeout.message || ''), `Expected timeout diagnostic, got: ${resTimeout.message}`);
});

test('RETRY UPDATE fresh manifest fetch uses cache-busting ?t=<timestamp> and falls back to GitHub Releases API', async () => {
  resetOtaRuntimeMutexesForTest();
  const requestedUrls: string[] = [];
  const makeFetch = () => async (input: RequestInfo | URL) => {
    requestedUrls.push(String(input));
    return new Response(
      JSON.stringify({
        version: '9.0.21-f00ba12',
        tag: 'debug-apk-build-21-1',
        buildNumber: 21,
        nativeBuildCode: 1,
        sizeBytes: 3_145_728,
        sha256: 'a'.repeat(64),
        directBundleUrl: `https://github.com/${CANONICAL_GITHUB_OWNER}/big-big/releases/download/debug-apk-build-21-1/${OTA_ASSET_NAME}`,
        latestBundleUrl: `https://github.com/${CANONICAL_GITHUB_OWNER}/big-big/releases/latest/download/${OTA_ASSET_NAME}`,
        publishedAt: '2026-12-11T07:00:00Z',
        changelog: ['New map fog balance'],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    );
  };

  const first = await checkForGameUpdate({
    installedVersionOverride: '1.0.0',
    installedNativeCodeOverride: 1,
    retryDelayMs: 0,
    bypassMutex: true,
    fetchImpl: makeFetch(),
  });
  await new Promise((r) => setTimeout(r, 5));
  const retryFresh = await checkForGameUpdate({
    installedVersionOverride: '1.0.0',
    installedNativeCodeOverride: 1,
    retryDelayMs: 0,
    bypassMutex: true,
    ignoreFailureLock: true,
    fetchImpl: makeFetch(),
  });

  assert.equal(requestedUrls.length, 2);
  assert.ok(requestedUrls[0].startsWith(OTA_MANIFEST_URL) && requestedUrls[0].includes('?t='));
  assert.ok(requestedUrls[1].startsWith(OTA_MANIFEST_URL) && requestedUrls[1].includes('?t='));
  assert.notEqual(requestedUrls[0], requestedUrls[1], 'RETRY UPDATE must generate a fresh ?t=<timestamp> cache-buster');
  assert.equal(first.status, 'update-available');
  assert.equal(retryFresh.manifest?.tag, 'debug-apk-build-21-1');

  // Secondary fallback: primary & legacy direct manifests 404 -> falls back cleanly to GitHub Releases API
  const mixedSlug = ['Big', 'big'].join('-');
  const visitedUrls: string[] = [];
  const apiFallbackRes = await checkForGameUpdate({
    installedVersionOverride: '9.0.50-prev000',
    installedNativeCodeOverride: 1,
    retryDelayMs: 0,
    nativeHttpGetImpl: async (opts) => {
      visitedUrls.push(opts.url);
      if (opts.url.includes('ota-manifest.json')) {
        return { status: 404, data: 'Not Found' };
      }
      return {
        status: 200,
        data: JSON.stringify({
          tag_name: 'debug-apk-build-77-1',
          published_at: '2026-12-13T04:00:00Z',
          body: '- **OTA Web Version:** `9.0.77-api1234`\n- Hardened zero-CORS OTA pipeline',
          assets: [
            {
              name: OTA_ASSET_NAME,
              size: 4_800_000,
              browser_download_url: `https://github.com/${CANONICAL_GITHUB_OWNER}/${mixedSlug}/releases/download/debug-apk-build-77-1/${OTA_ASSET_NAME}`,
            },
            {
              name: 'app-debug.apk',
              size: 16_000_000,
              browser_download_url: `https://github.com/${CANONICAL_GITHUB_OWNER}/${mixedSlug}/releases/download/debug-apk-build-77-1/app-debug.apk`,
            },
          ],
        }),
      };
    },
  });
  assert.equal(visitedUrls.length, 3);
  assert.equal(apiFallbackRes.status, 'update-available');
  assert.equal(apiFallbackRes.source, 'github-api');
  assert.equal(apiFallbackRes.latestVersion, '9.0.77-api1234');
  assert.equal(
    apiFallbackRes.bundleUrl,
    `https://github.com/${CANONICAL_GITHUB_OWNER}/big-big/releases/download/debug-apk-build-77-1/${OTA_ASSET_NAME}`,
  );
  assert.ok(!apiFallbackRes.bundleUrl.includes(mixedSlug));

  const parsedApi = parseGitHubReleaseToOtaManifest({
    tag_name: 'debug-apk-build-78-1',
    assets: [{ name: OTA_ASSET_NAME, size: 1024, browser_download_url: 'https://example.com/ota.zip' }],
  });
  assert.equal(parsedApi?.tag, 'debug-apk-build-78-1');
});

test('native CapacitorHttp.get path enforces 12s timeout and parses raw JSON strings & objects', async () => {
  resetOtaRuntimeMutexesForTest();
  const sampleManifest = {
    version: '9.0.55-native1',
    tag: 'debug-apk-build-55-1',
    nativeBuildCode: 1,
    sizeBytes: 4_500_000,
    sha256: 'a'.repeat(64),
    directBundleUrl: `https://github.com/${CANONICAL_GITHUB_OWNER}/big-big/releases/download/debug-apk-build-55-1/${OTA_ASSET_NAME}`,
    latestBundleUrl: `https://github.com/${CANONICAL_GITHUB_OWNER}/big-big/releases/latest/download/${OTA_ASSET_NAME}`,
    apkUrl: `https://github.com/${CANONICAL_GITHUB_OWNER}/big-big/releases/latest/download/app-debug.apk`,
    publishedAt: '2026-12-12T08:00:00Z',
    changelog: ['Bypassed Android WebView CORS via CapacitorHttp'],
  };

  let capturedConnectTimeout = 0;
  let capturedReadTimeout = 0;
  const stringRes = await checkForGameUpdate({
    installedVersionOverride: '9.0.50-prev000',
    installedNativeCodeOverride: 1,
    retryDelayMs: 0,
    nativeHttpGetImpl: async (opts) => {
      capturedConnectTimeout = opts.connectTimeout ?? 0;
      capturedReadTimeout = opts.readTimeout ?? 0;
      return { status: 200, data: JSON.stringify(sampleManifest) };
    },
  });
  assert.equal(capturedConnectTimeout, 12000);
  assert.equal(capturedReadTimeout, 12000);
  assert.equal(stringRes.status, 'update-available');
  assert.equal(stringRes.latestVersion, '9.0.55-native1');

  const objectRes = await checkForGameUpdate({
    installedVersionOverride: '9.0.55-native1',
    installedNativeCodeOverride: 1,
    retryDelayMs: 0,
    nativeHttpGetImpl: async () => ({ status: 200, data: sampleManifest }),
  });
  assert.equal(objectRes.status, 'up-to-date');
});

test('getActiveInstalledBundleInfo resolves BUILT-IN vs OTA LIVE cleanly and never leaks v1.0', async () => {
  const builtinInfo = await getActiveInstalledBundleInfo({
    isNativePlatform: true,
    currentWebVersion: '9.0.48-abc9999',
    getCurrentBundle: async () => ({ bundle: { id: 'builtin', version: '1.0' } }),
  });
  assert.equal(builtinInfo.version, '9.0.48-abc9999');
  assert.equal(builtinInfo.mode, 'BUILT-IN');

  const otaInfo = await getActiveInstalledBundleInfo({
    isNativePlatform: true,
    currentWebVersion: '9.0.48-abc9999',
    getCurrentBundle: async () => ({ bundle: { id: 'ota-9-0-55', version: 'v9.0.55-live123' } }),
  });
  assert.equal(otaInfo.version, '9.0.55-live123');
  assert.equal(otaInfo.mode, 'OTA LIVE');

  const versionOnly = await getActiveInstalledWebVersion({
    isNativePlatform: true,
    currentWebVersion: '9.0.48-abc9999',
    getCurrentBundle: async () => ({ bundle: { id: 'ota-9-0-55', version: '9.0.55-live123' } }),
  });
  assert.equal(versionOnly, '9.0.55-live123');
});

test('concurrent checkForGameUpdate and applyOtaUpdate mutexes execute only 1 request/download', async () => {
  resetOtaRuntimeMutexesForTest();

  let checkHttpCalls = 0;
  const manifestPayload = {
    version: '9.0.88-mutex01',
    tag: 'debug-apk-build-88-1',
    nativeBuildCode: 1,
    sizeBytes: 4_000_000,
    sha256: 'c'.repeat(64),
    directBundleUrl: `https://github.com/${CANONICAL_GITHUB_OWNER}/big-big/releases/download/debug-apk-build-88-1/${OTA_ASSET_NAME}`,
    latestBundleUrl: `https://github.com/${CANONICAL_GITHUB_OWNER}/big-big/releases/latest/download/${OTA_ASSET_NAME}`,
    publishedAt: '2026-12-13T04:05:00Z',
    changelog: ['Concurrency mutex test'],
  };

  const sharedCheckOpts = {
    installedVersionOverride: '9.0.50-prev000',
    installedNativeCodeOverride: 1,
    retryDelayMs: 0,
    nativeHttpGetImpl: async () => {
      checkHttpCalls += 1;
      await new Promise((r) => setTimeout(r, 35));
      return { status: 200, data: JSON.stringify(manifestPayload) };
    },
  };
  const [c1, c2] = await Promise.all([
    checkForGameUpdate(sharedCheckOpts),
    checkForGameUpdate(sharedCheckOpts),
  ]);
  assert.equal(checkHttpCalls, 1);
  assert.equal(c1.latestVersion, '9.0.88-mutex01');
  assert.equal(c2.latestVersion, '9.0.88-mutex01');

  const parsedManifest = parseOtaManifest(manifestPayload);
  assert.ok(parsedManifest);

  let downloadCalls = 0;
  let nextCalls = 0;
  const progressEvents: OtaDownloadProgress[] = [];
  const sharedApplyOpts = {
    isNativePlatformOverride: true,
    applyOnNextRestart: true,
    enableHeadProbe: false,
    downloadFn: async (req: { url: string; version: string }) => {
      downloadCalls += 1;
      await new Promise((r) => setTimeout(r, 35));
      return { id: 'bundle-88', version: req.version };
    },
    nextBundleFn: async () => {
      nextCalls += 1;
    },
  };

  await Promise.all([
    applyOtaUpdate(parsedManifest, (p) => progressEvents.push(p), sharedApplyOpts),
    applyOtaUpdate(parsedManifest, () => {}, sharedApplyOpts),
  ]);
  assert.equal(downloadCalls, 1);
  assert.equal(nextCalls, 1);
  assert.equal(progressEvents[progressEvents.length - 1].phase, 'staged');
});

test('notifyOtaAppReadyOnce is idempotent and wired at native bootstrap in main.tsx and App.tsx', async () => {
  resetOtaRuntimeMutexesForTest();

  let calls = 0;
  assert.equal(await notifyOtaAppReadyOnce({ isNativePlatform: false, notifyFn: async () => { calls += 1; } }), false);
  assert.equal(calls, 0);
  assert.equal(await notifyOtaAppReadyOnce({ isNativePlatform: true, notifyFn: async () => { calls += 1; } }), true);
  assert.equal(await notifyOtaAppReadyOnce({ isNativePlatform: true, notifyFn: async () => { calls += 1; } }), false);
  assert.equal(calls, 1);

  const root = process.cwd();
  const mainSrc = fs.readFileSync(path.join(root, 'src/main.tsx'), 'utf8');
  const appSrc = fs.readFileSync(path.join(root, 'src/App.tsx'), 'utf8');
  assert.ok(mainSrc.includes('notifyOtaAppReadyOnce'));
  assert.ok(mainSrc.includes('CapacitorUpdater.notifyAppReady()'));
  assert.ok(mainSrc.includes('clearWebViewCachesOnNativeStartup'));
  assert.ok(appSrc.includes('notifyOtaAppReadyOnce'));
  assert.ok(appSrc.includes('__TOI_SIGNAL_MOUNTED__'));
  assert.ok(appSrc.includes('onRetryUpdate'));
  assert.ok(appSrc.includes('onRetryOtaUpdate'));
});

test('formatBytesToMB, computeDownloadTiming, and mergeUpdateHistory deduplicate cleanly', () => {
  assert.equal(formatBytesToMB(5 * 1024 * 1024), '5.00');
  const timing = computeDownloadTiming(50, 4 * 1024 * 1024, 2000);
  assert.equal(timing.percent, 50);
  assert.equal(timing.downloadedMB, '2.00');
  assert.equal(timing.totalMB, '4.00');
  assert.equal(timing.elapsedSec, 2);
  assert.equal(timing.etaSec, 2);

  const merged = mergeUpdateHistory(
    [{ version: '9.0.2', releasedAt: '2026-12-11', changelog: ['A'] }],
    [
      { version: 'v9.0.2', releasedAt: '2026-12-11', changelog: ['Dup'] },
      { version: '9.0.1', releasedAt: '2026-12-10', changelog: ['B'] },
    ],
  );
  assert.equal(merged.length, 2);
});

test('minNativeBuildCode gate, commitSha anti-loop, real post-update cryptographic proof, and save-data immunity', async () => {
  // Mock localStorage in Node test runtime to verify pending OTA verification + 100% save-data immunity
  const store = new Map<string, string>();
  const mockLocalStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      store.set(k, String(v));
    },
    removeItem: (k: string) => {
      store.delete(k);
    },
    clear: () => {
      store.clear();
    },
    key: (i: number) => Array.from(store.keys())[i] ?? null,
    get length() {
      return store.size;
    },
  };
  const prevStorage = (globalThis as unknown as { localStorage?: unknown }).localStorage;
  (globalThis as unknown as { localStorage: unknown }).localStorage = mockLocalStorage;

  try {
    // Seed player saves, settings, customization, and cloud backup
    store.set('throne_save_autosave', JSON.stringify({ slotId: 'autosave', gold: 9999, chapter: 5 }));
    store.set('throne_of_immortals_settings_v1', JSON.stringify({ quality: 'high' }));
    store.set('throne_of_immortals_customization_v1', JSON.stringify({ outfit: 'immortal_gold' }));

    // 1. minNativeBuildCode > installedNativeCode triggers native-apk with apkDownloadUrl
    const nativeGatedManifest = parseOtaManifest({
      version: '9.0.105-nat0001',
      commitSha: 'nat0001',
      minNativeBuildCode: 3,
      nativeBuildCode: 3,
      apkDownloadUrl: `https://github.com/${CANONICAL_GITHUB_OWNER}/big-big/releases/download/debug-apk-build-105-1/app-debug.apk`,
      directBundleUrl: `https://github.com/${CANONICAL_GITHUB_OWNER}/big-big/releases/download/debug-apk-build-105-1/${OTA_ASSET_NAME}`,
      sizeBytes: 5_000_000,
    });
    assert.ok(nativeGatedManifest);
    assert.equal(nativeGatedManifest.minNativeBuildCode, 3);
    const nativeRes = classifyOtaManifest(nativeGatedManifest, '9.0.100-old0000', 1);
    assert.equal(nativeRes.status, 'update-available');
    assert.equal(nativeRes.updateType, 'native-apk');
    assert.ok(nativeRes.apkUrl.includes('debug-apk-build-105-1/app-debug.apk'));

    // 2. Anti-loop guard: matching commitSha suppresses re-prompt even if version strings differ in prefix
    const shaManifest = parseOtaManifest({
      version: '9.0.110-abc9876',
      commitSha: 'abc9876',
      minNativeBuildCode: 1,
      directBundleUrl: `https://github.com/${CANONICAL_GITHUB_OWNER}/big-big/releases/download/debug-apk-build-110-1/${OTA_ASSET_NAME}`,
    });
    assert.ok(shaManifest);
    const sameSha = classifyOtaManifest(shaManifest, '9.0.109-abc9876', 1, [], '2026-12-13T07:00:00Z', {
      installedSha: 'abc9876',
    });
    assert.equal(sameSha.status, 'up-to-date');

    // 3. Real post-update cryptographic proof: matching version/SHA -> verified
    savePendingOtaVerification({
      targetVersion: '9.0.110-abc9876',
      targetSha: 'abc9876',
      requestedAt: '2026-12-13T07:00:00Z',
    });
    assert.ok(loadPendingOtaVerification());
    const verified = verifyPendingOtaUpdate({
      runningVersion: '9.0.110-abc9876',
      runningSha: 'abc9876',
    });
    assert.equal(verified.status, 'verified');
    assert.ok(verified.message?.includes('LIVE UPDATE VERIFIED: v9.0.110-abc9876 (abc9876)'));
    assert.equal(loadPendingOtaVerification(), null, 'Pending marker must clear after verification');

    // 4. Real post-update cryptographic proof: mismatched SHA/version -> honest rolled-back warning
    savePendingOtaVerification({
      targetVersion: '9.0.111-new9999',
      targetSha: 'new9999',
      requestedAt: '2026-12-13T07:05:00Z',
    });
    const rolledBack = verifyPendingOtaUpdate({
      runningVersion: '9.0.100-old1111',
      runningSha: 'old1111',
    });
    assert.equal(rolledBack.status, 'rolled-back');
    assert.ok(rolledBack.message?.includes('Update rolled back to v9.0.100-old1111'));
    assert.equal(loadPendingOtaVerification(), null);

    // 5. No pending marker -> status 'none'
    assert.equal(verifyPendingOtaUpdate({ runningVersion: APP_OTA_VERSION, runningSha: APP_GIT_SHA }).status, 'none');

    // 6. Save-data immunity: applying OTA + clearing WebView caches leaves ALL player saves 100% untouched
    resetOtaRuntimeMutexesForTest();
    await applyOtaUpdate(shaManifest, () => {}, {
      isNativePlatformOverride: true,
      skipReload: true,
      enableHeadProbe: false,
      addListenerImpl: async () => ({ remove: async () => {} }),
      downloadFn: async (req) => ({ id: 'bundle-110', version: req.version }),
      setBundleFn: async () => {},
    });
    assert.ok(store.has(OTA_PENDING_VERIFICATION_KEY), 'Pending verification marker must be persisted before reload');
    clearPendingOtaVerification();

    await clearWebViewCachesOnNativeStartup({ isNativePlatform: true });
    assert.equal(
      store.get('throne_save_autosave'),
      JSON.stringify({ slotId: 'autosave', gold: 9999, chapter: 5 }),
    );
    assert.equal(store.get('throne_of_immortals_settings_v1'), JSON.stringify({ quality: 'high' }));
    assert.equal(store.get('throne_of_immortals_customization_v1'), JSON.stringify({ outfit: 'immortal_gold' }));
  } finally {
    if (prevStorage === undefined) {
      delete (globalThis as unknown as { localStorage?: unknown }).localStorage;
    } else {
      (globalThis as unknown as { localStorage: unknown }).localStorage = prevStorage;
    }
  }
});

test('OTA configuration, Vite identity stamping, Android ProGuard, UpdateModal UX locks, CI 3-gate + live JSON check, and repo lowercase casing invariants hold', () => {
  const root = process.cwd();

  // Layer 1: Vite build-time cryptographic identity stamping + relative base
  const viteSrc = fs.readFileSync(path.join(root, 'vite.config.ts'), 'utf8');
  assert.ok(viteSrc.includes("base: './'"));
  assert.ok(viteSrc.includes('__APP_OTA_VERSION__'));
  assert.ok(viteSrc.includes('__APP_GIT_SHA__'));
  assert.ok(viteSrc.includes('__APP_BUILD_NUMBER__'));
  assert.ok(viteSrc.includes('__APP_BUILD_TIMESTAMP__'));
  assert.ok(viteSrc.includes('__APP_NATIVE_BUILD_CODE__'));
  assert.ok(fs.existsSync(path.join(root, 'src/vite-env.d.ts')));

  // Layer 2: CapacitorUpdater config + ProGuard rules + Android CI script
  const capCfg = JSON.parse(fs.readFileSync(path.join(root, 'capacitor.config.json'), 'utf8'));
  assert.equal(capCfg.plugins.CapacitorUpdater.autoUpdate, false);
  assert.equal(capCfg.plugins.CapacitorUpdater.appReadyTimeout, 30000);
  assert.equal(capCfg.plugins.CapacitorUpdater.responseTimeout, 60);
  assert.equal(capCfg.plugins.CapacitorUpdater.autoDeleteFailed, true);
  assert.equal(capCfg.plugins.CapacitorUpdater.autoDeletePrevious, true);
  assert.equal(capCfg.plugins.CapacitorUpdater.resetWhenUpdate, true);
  assert.equal(capCfg.plugins.CapacitorUpdater.statsUrl, '');
  assert.ok(capCfg.plugins?.CapacitorHttp?.enabled !== true);

  const proguardSrc = fs.readFileSync(path.join(root, 'android/app/proguard-rules.pro'), 'utf8');
  assert.ok(proguardSrc.includes('-keep class ee.forgr.capacitor_updater.** { *; }'));

  // Layer 4: UpdateModal UX locks + keep-game-open notice + post-update proof banner
  const modalSrc = fs.readFileSync(path.join(root, 'src/components/UpdateModal.tsx'), 'utf8');
  assert.ok(modalSrc.includes('#FACC15'));
  assert.ok(modalSrc.includes('#111827'));
  assert.ok(
    modalSrc.includes('linear-gradient(90deg, #ff1744, #ff9100, #ffea00, #00e676, #00b0ff, #651fff, #d500f9)'),
  );
  assert.ok(!modalSrc.includes('<X ') && !modalSrc.includes('aria-label="Close"'));
  assert.ok(modalSrc.includes('z-[120]'));
  assert.ok(modalSrc.includes('RETRY UPDATE'));
  assert.ok(modalSrc.includes('Keep game open until download finishes'));
  assert.ok(!/(oklch|oklab|color-mix|backdrop-blur|backdrop-filter)/i.test(modalSrc));

  const appSrc = fs.readFileSync(path.join(root, 'src/App.tsx'), 'utf8');
  assert.ok(appSrc.includes('verifyPendingOtaUpdate'));
  assert.ok(appSrc.includes('clearWebViewCachesOnNativeStartup'));
  assert.ok(appSrc.includes('data-testid="ota-proof-banner"'));

  // Layer 5: CI/CD workflow identity stamping, 3 mandatory ZIP gates, and live HTTP 200 + JSON verification
  const wfSrc = fs.readFileSync(path.join(root, '.github/workflows/build-apk.yml'), 'utf8');
  assert.ok(wfSrc.includes("node-version: '24'"));
  assert.ok(wfSrc.includes('FORCE_JAVASCRIPT_ACTIONS_TO_NODE24: true'));
  assert.ok(wfSrc.includes('export OTA_VERSION='));
  assert.ok(wfSrc.includes('throne-of-immortals-ota.zip'));
  assert.ok(wfSrc.includes('directBundleUrl'));
  assert.ok(wfSrc.includes('latestBundleUrl'));
  assert.ok(wfSrc.includes('commitSha'));
  assert.ok(wfSrc.includes('minNativeBuildCode'));
  assert.ok(wfSrc.includes('unzip -tq'));
  assert.ok(wfSrc.includes('unzip -Z1'));
  assert.ok(wfSrc.includes('51200'));
  assert.ok(wfSrc.includes('curl -fsSLI --retry 4 --retry-delay 5'), 'Workflow must run post-publish curl -fsSLI HTTP 200 verification gate');
  assert.ok(wfSrc.includes('LIVE_MANIFEST_JSON='), 'Workflow must fetch and assert live ota-manifest.json content');
  assert.ok(wfSrc.includes('--latest'));
  assert.ok(!wfSrc.includes('continue-on-error: true'), 'Release publish & verification steps must never silently swallow failure');

  const ciScriptSrc = fs.readFileSync(path.join(root, 'scripts/ci-build-apk.sh'), 'utf8');
  assert.ok(ciScriptSrc.includes('unzip -tq'));
  assert.ok(ciScriptSrc.includes('unzip -Z1') && ciScriptSrc.includes('grep -qx "index.html"'));
  assert.ok(ciScriptSrc.includes('51200'));
  assert.ok(ciScriptSrc.includes('validate_ota_manifest_json'));
  assert.ok(ciScriptSrc.includes('ACCESS_NETWORK_STATE'));
  assert.ok(ciScriptSrc.includes('ee.forgr.capacitor_updater'));

  // Layer 6: Static guard in scripts/block-junk.mjs + backup-snapshot.yml --latest=false + Settings Updates SHA display
  const blockJunkSrc = fs.readFileSync(path.join(root, 'scripts/block-junk.mjs'), 'utf8');
  assert.ok(blockJunkSrc.includes('forbiddenRepoSlug'), 'block-junk.mjs must enforce lowercase repo slug guard');
  assert.ok(blockJunkSrc.includes('forbiddenOwnerTypo'), 'block-junk.mjs must enforce canonical GitHub owner spelling guard');
  assert.ok(blockJunkSrc.includes('appReadyTimeout'), 'block-junk.mjs must enforce CapacitorUpdater appReadyTimeout guard');

  const backupWfSrc = fs.readFileSync(path.join(root, '.github/workflows/backup-snapshot.yml'), 'utf8');
  assert.ok(backupWfSrc.includes('--latest=false'), 'backup-snapshot.yml must pass --latest=false so it never hijacks /releases/latest from the OTA release');

  const modalsSrc = fs.readFileSync(path.join(root, 'src/components/GameModals.tsx'), 'utf8');
  assert.ok(modalsSrc.includes('data-testid="ota-mode-badge"'));
  assert.ok(modalsSrc.includes('data-testid="ota-installed-sha"'));
  assert.ok(modalsSrc.includes('RETRY UPDATE'));
});

test('Live Patcher Markdown sanitizer strips headings, bold/unbalanced **, inline backticks, code fences, and links cleanly', () => {
  assert.equal(sanitizeReleaseNoteLine('### What\'s New in Build #10'), "What's New in Build #10");
  assert.equal(sanitizeReleaseNoteLine('**Workflow Run:** #10'), 'Workflow Run: #10');
  assert.equal(sanitizeReleaseNoteLine('Workflow Run:** #10'), 'Workflow Run: #10');
  assert.equal(
    sanitizeReleaseNoteLine('- Built from `debug-apk-build-10-1` on **Android 11+**'),
    'Built from debug-apk-build-10-1 on Android 11+',
  );
  assert.equal(
    sanitizeReleaseNoteLine('> See [Release Notes](https://github.com/bhattacharyareena1986-create/big-big) for details'),
    'See Release Notes for details',
  );
  assert.equal(sanitizeReleaseNoteLine('---'), '');
  assert.equal(sanitizeReleaseNoteLine('```bash'), '');

  const rawGitHubBody = [
    '### Throne of Immortals Live Build',
    '- **Workflow Run:** #10',
    '- **Tag:** `debug-apk-build-10-1`',
    '- **OTA Web Version:** `1.0.10-abcdef1`',
    '- Improved *60 FPS* rendering and [Shader Pipeline](https://example.com)',
    '```',
    'internal_code_fence_line',
    '```',
    'Testing Only: ignore this line',
  ].join('\n');

  const lines = sanitizeReleaseNotesMarkdown(rawGitHubBody, 10);
  assert.ok(lines.includes('Throne of Immortals Live Build'));
  assert.ok(lines.includes('Workflow Run: #10'));
  assert.ok(lines.includes('Tag: debug-apk-build-10-1'));
  assert.ok(lines.includes('OTA Web Version: 1.0.10-abcdef1'));
  assert.ok(lines.includes('Improved 60 FPS rendering and Shader Pipeline'));
  assert.ok(!lines.some((l) => l.includes('internal_code_fence_line')));
  assert.ok(!lines.some((l) => l.includes('**') || l.includes('`') || l.includes('###')));

  const parsed = parseGitHubReleaseToOtaManifest({
    tag_name: 'debug-apk-build-10-1',
    published_at: '2026-12-14T00:00:00Z',
    body: rawGitHubBody,
    assets: [
      {
        name: 'throne-of-immortals-ota.zip',
        size: 1234567,
        browser_download_url:
          'https://github.com/bhattacharyareena1986-create/big-big/releases/download/debug-apk-build-10-1/throne-of-immortals-ota.zip',
      },
    ],
  });
  assert.ok(parsed);
  assert.ok(parsed.changelog.length > 0);
  assert.ok(!parsed.changelog.some((line) => /\*\*|`|#{2,}/.test(line)));

  const root = process.cwd();
  const updateModalSrc = fs.readFileSync(path.join(root, 'src/components/UpdateModal.tsx'), 'utf8');
  assert.ok(updateModalSrc.includes('sanitizeReleaseNoteLine'));
});


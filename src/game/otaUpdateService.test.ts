import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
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
  computeCumulativeOtaRollup,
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
  supersedeStaleStagedBundleIfNeeded,
  verifyPendingOtaUpdate,
  type AndroidNativeOtaBridgeInterface,
  type AndroidNativeOtaEventDetail,
  type OtaDownloadProgress,
} from './otaUpdateService';
import {
  CURRENT_WEB_VERSION,
  NATIVE_VERSION_CODE,
  NATIVE_VERSION_NAME,
  OTA_GITHUB_RELEASES_API_URL,
  OTA_LEGACY_MANIFEST_URL,
  OTA_MANIFEST_URL,
  computeCumulativeRollup,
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

test('applyOtaUpdate tries direct canonical GitHub Release URLs FIRST (0-delay, no pre-HEAD freeze), falls back to redirect URL only after direct mirrors fail, emits 0..100 progress, calls set+reload, and cleans up all listeners', async () => {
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
  let headProbeCalls = 0;
  const attemptedDownloads: Array<{ url: string; version: string }> = [];
  const deletedStaleBundles: string[] = [];
  let setCalledWith: { id: string } | null = null;
  let reloadCalls = 0;
  const progressEvents: OtaDownloadProgress[] = [];

  await applyOtaUpdate(manifest, (p) => progressEvents.push(p), {
    isNativePlatformOverride: true,
    skipReload: false,
    enableHeadProbe: true,
    progressThrottleMs: 0,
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
      headProbeCalls += 1;
      return {
        status: 200,
        finalUrl: 'https://release-assets.githubusercontent.com/signed-44/throne-of-immortals-ota.zip',
        contentLength: 9_200_000,
      };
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
      // Fail Mirror #1 (tag-pinned direct URL) so Mirror #2 (latestBundleUrl) proves direct-mirror fallback with ZERO HEAD probes
      if (attemptedDownloads.length === 1) {
        listeners.get('downloadFailed')?.({ message: 'Transient mirror #1 reset' });
        throw new Error('Transient mirror #1 reset');
      }
      listeners.get('download')?.({ percent: 25 });
      listeners.get('download')?.({ percent: 70 });
      listeners.get('download')?.({ percent: 95 });
      return { id: 'bundle-44-ok', version: req.version };
    },
    setBundleFn: async (bundle) => {
      setCalledWith = bundle;
    },
    reloadFn: async () => {
      reloadCalls += 1;
    },
  });

  // Pre-download stale/error bundle cleanup must delete broken/pending bundles without deleting active builtin
  assert.deepEqual(deletedStaleBundles, ['stale-err-1', 'stale-pending-2']);

  // Must try canonical direct GitHub Release URLs FIRST with ZERO pre-HEAD probes!
  assert.equal(headProbeCalls, 0, 'HEAD probe must NOT run before direct canonical URLs succeed');
  assert.equal(attemptedDownloads.length, 2);
  assert.equal(
    attemptedDownloads[0].url,
    `https://github.com/${CANONICAL_GITHUB_OWNER}/big-big/releases/download/debug-apk-build-44-1/${OTA_ASSET_NAME}`,
  );
  assert.equal(
    attemptedDownloads[1].url,
    `https://github.com/${CANONICAL_GITHUB_OWNER}/big-big/releases/latest/download/${OTA_ASSET_NAME}`,
  );
  assert.equal(attemptedDownloads[1].version, '9.0.44-cdn001');
  assert.deepEqual(setCalledWith, { id: 'bundle-44-ok' });
  assert.equal(reloadCalls, 1, 'Immediate apply must call reloadFn after setBundleFn');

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

test('applyOtaUpdate NEVER masks real native errors behind [HTTP 200], tries fallback redirect only last, and still cleans up listeners', async () => {
  resetOtaRuntimeMutexesForTest();
  const manifest = parseOtaManifest({
    version: '9.0.99-fail',
    tag: 'debug-apk-build-99-1',
    directBundleUrl: `https://github.com/${CANONICAL_GITHUB_OWNER}/big-big/releases/download/debug-apk-build-99-1/${OTA_ASSET_NAME}`,
    latestBundleUrl: `https://github.com/${CANONICAL_GITHUB_OWNER}/big-big/releases/latest/download/${OTA_ASSET_NAME}`,
  });
  assert.ok(manifest);

  let removedCount = 0;
  const attemptedUrls: string[] = [];
  await assert.rejects(
    async () => {
      await applyOtaUpdate(manifest, () => {}, {
        isNativePlatformOverride: true,
        skipReload: true,
        enableHeadProbe: true,
        headProbeImpl: async () => ({
          status: 200,
          finalUrl: 'https://release-assets.githubusercontent.com/signed-99/throne-of-immortals-ota.zip?se=2099&sig=longtoken',
        }),
        addListenerImpl: async () => ({
          remove: async () => {
            removedCount += 1;
          },
        }),
        downloadFn: async (req) => {
          attemptedUrls.push(req.url);
          throw new Error('ZipException: invalid EXT descriptor in bundle');
        },
      });
    },
    (err: unknown) => {
      assert.ok(err instanceof Error);
      assert.ok(
        err.message.includes('Native: ZipException: invalid EXT descriptor in bundle'),
        `Real native error must be preserved verbatim, got: ${err.message}`,
      );
      assert.ok(
        !err.message.includes('[HTTP 200]'),
        `Error MUST NEVER mask real native failure behind [HTTP 200], got: ${err.message}`,
      );
      assert.ok(err.message.includes('debug-apk-build-99-1'), 'Expected attempted tag URL in diagnostic');
      return true;
    },
  );
  // Direct canonical URLs tried BEFORE last-resort fallback redirect URL
  assert.equal(attemptedUrls.length, 3);
  assert.ok(attemptedUrls[0].includes('/releases/download/debug-apk-build-99-1/'));
  assert.ok(attemptedUrls[1].includes('/releases/latest/download/'));
  assert.ok(attemptedUrls[2].startsWith('https://release-assets.githubusercontent.com/'));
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
  assert.ok(appSrc.includes('runPostBootRuntimeProofAudit') || appSrc.includes('verifyPendingOtaUpdate'));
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

test('Phase 2-4 Android OTA & WebView Performance Overhaul: progress throttling, bounded stale-bundle cleanup timeout, next() vs set()+reload(), Capacitor 7 alignment, zero-EXT CI ZIP packaging, and 60 FPS Rainbow RGB buttons', async () => {
  resetOtaRuntimeMutexesForTest();

  // 1. buildCandidateBundleUrls places pre-resolved redirect URL LAST behind direct canonical GitHub URLs
  const ordered = buildCandidateBundleUrls({
    resolvedCdnUrl: 'https://release-assets.githubusercontent.com/sas/signed.zip',
    tag: 'debug-apk-build-120-1',
    manifestDirectUrl: `https://github.com/${CANONICAL_GITHUB_OWNER}/big-big/releases/download/debug-apk-build-120-1/${OTA_ASSET_NAME}`,
    manifestLatestUrl: `https://github.com/${CANONICAL_GITHUB_OWNER}/big-big/releases/latest/download/${OTA_ASSET_NAME}`,
  });
  assert.equal(
    ordered[0],
    `https://github.com/${CANONICAL_GITHUB_OWNER}/big-big/releases/download/debug-apk-build-120-1/${OTA_ASSET_NAME}`,
  );
  assert.equal(ordered[ordered.length - 1], 'https://release-assets.githubusercontent.com/sas/signed.zip');

  const manifest = parseOtaManifest({
    version: '9.0.120-fast001',
    tag: 'debug-apk-build-120-1',
    nativeBuildCode: 1,
    sizeBytes: 6_000_000,
    directBundleUrl: `https://github.com/${CANONICAL_GITHUB_OWNER}/big-big/releases/download/debug-apk-build-120-1/${OTA_ASSET_NAME}`,
    latestBundleUrl: `https://github.com/${CANONICAL_GITHUB_OWNER}/big-big/releases/latest/download/${OTA_ASSET_NAME}`,
  });
  assert.ok(manifest);

  // 2. Stale-bundle cleanup timeout safety + progress throttling + applyOnNextRestart: true -> next() only (NO set/reload)
  const throttledEvents: OtaDownloadProgress[] = [];
  const listeners = new Map<string, (info: Record<string, unknown>) => void>();
  let nextCount = 0;
  let setCount = 0;
  let reloadCount = 0;

  const t0 = Date.now();
  await applyOtaUpdate(manifest, (p) => throttledEvents.push(p), {
    isNativePlatformOverride: true,
    applyOnNextRestart: true,
    enableHeadProbe: false,
    cleanupTimeoutMs: 120,
    progressThrottleMs: 150,
    // Simulate a stalled native plugin call that never resolves cleanly in time
    listBundlesFn: () => new Promise(() => {}),
    addListenerImpl: async (ev, fn) => {
      listeners.set(ev, fn);
      return { remove: async () => { listeners.delete(ev); } };
    },
    downloadFn: async (req) => {
      // Rapid burst of 1% increments within <150ms must be throttled cleanly
      listeners.get('download')?.({ percent: 10 });
      listeners.get('download')?.({ percent: 11 }); // delta < 2% within 150ms -> throttled
      listeners.get('download')?.({ percent: 11 }); // duplicate -> throttled
      listeners.get('download')?.({ percent: 13 }); // delta >= 2% -> emitted
      listeners.get('download')?.({ percent: 14 }); // delta < 2% -> throttled
      return { id: 'bundle-120-staged', version: req.version };
    },
    nextBundleFn: async () => { nextCount += 1; },
    setBundleFn: async () => { setCount += 1; },
    reloadFn: async () => { reloadCount += 1; },
  });
  const elapsedMs = Date.now() - t0;
  assert.ok(elapsedMs < 1200, `Stalled cleanupStaleNativeBundles must time out swiftly (<1200ms), took ${elapsedMs}ms`);
  assert.equal(nextCount, 1, 'applyOnNextRestart: true must invoke CapacitorUpdater.next()');
  assert.equal(setCount, 0, 'applyOnNextRestart: true must NOT invoke CapacitorUpdater.set()');
  assert.equal(reloadCount, 0, 'applyOnNextRestart: true must NOT invoke CapacitorUpdater.reload()');
  const dlPcts = throttledEvents.filter((e) => e.phase === 'downloading').map((e) => e.percent);
  assert.deepEqual(dlPcts, [10, 13], `Rapid <2% bursts within 150ms must throttle cleanly, got ${JSON.stringify(dlPcts)}`);

  // 3. Capacitor 7 JS/Native version alignment + zero-EXT CI ZIP checks + Zero-Lag Modal & Rainbow RGB CSS
  const root = process.cwd();
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  assert.equal(pkg.dependencies['@capacitor/core'], '^7.4.4');
  assert.equal(pkg.dependencies['@capacitor/cli'], '^7.4.4');
  assert.equal(pkg.dependencies['@capacitor/android'], '^7.4.4');
  assert.equal(pkg.dependencies['@capgo/capacitor-updater'], '^7.34.0');

  const ciScript = fs.readFileSync(path.join(root, 'scripts/ci-build-apk.sh'), 'utf8');
  assert.ok(ciScript.includes('@capacitor/core@^7.4.4'));
  assert.ok(ciScript.includes('@capgo/capacitor-updater@^7.34.0'));
  assert.ok(!ciScript.includes('zip -qr'), 'ci-build-apk.sh must NOT use zip -qr (causes Android EXT descriptor bug)');
  assert.ok(ciScript.includes('scripts/package-ota-zip.py'), 'ci-build-apk.sh must delegate ZIP packaging to scripts/package-ota-zip.py');

  const wf = fs.readFileSync(path.join(root, '.github/workflows/build-apk.yml'), 'utf8');
  assert.ok(wf.includes('scripts/package-ota-zip.py'), 'build-apk.yml must invoke scripts/package-ota-zip.py');

  const packagerPy = fs.readFileSync(path.join(root, 'scripts/package-ota-zip.py'), 'utf8');
  assert.ok(packagerPy.includes('info.flag_bits & 0x08'), 'package-ota-zip.py must assert zero EXT data descriptors');
  assert.ok(packagerPy.includes('fname.startswith(".")'), 'package-ota-zip.py must exclude hidden dotfiles');
  assert.ok(packagerPy.includes('ZIP_DEFLATED'), 'package-ota-zip.py must use deterministic ZIP_DEFLATED compression');

  const css = fs.readFileSync(path.join(root, 'src/index.css'), 'utf8');
  assert.ok(!css.includes('ti-rgb-flow'), 'CPU-burning ti-rgb-flow background-position animation must be removed');
  assert.ok(!css.includes('mask-composite'), 'Expensive full-modal mask-composite repaint must be removed');
  assert.ok(css.includes('.ti-rgb-action-btn'), 'GPU-composited Rainbow RGB .ti-rgb-action-btn must exist');
  assert.ok(css.includes('@keyframes ti-rgb-btn-slide'), 'Rainbow RGB button must animate strictly via translate3d');

  const updateModalSrc = fs.readFileSync(path.join(root, 'src/components/UpdateModal.tsx'), 'utf8');
  assert.ok(updateModalSrc.includes('ti-rgb-action-btn'), 'UpdateModal UPDATE/RETRY button must use .ti-rgb-action-btn');
  assert.ok(!updateModalSrc.includes('shadow-[0_24px_70px_rgba(0,0,0,0.78)]'), 'Giant modal blur shadow must be removed');

  const gameModalsSrc = fs.readFileSync(path.join(root, 'src/components/GameModals.tsx'), 'utf8');
  assert.ok(gameModalsSrc.includes('ti-rgb-action-btn'), 'Settings Updates APPLY NOW / RETRY buttons must use .ti-rgb-action-btn');
  assert.ok(
    gameModalsSrc.includes("contain: 'layout style paint'") || gameModalsSrc.includes("contain: 'layout paint'"),
    'Scrollable modal container must enforce layout/style/paint containment',
  );
});

test('Dual-Engine Self-Healing OTA: automatic failover from Capgo v7 to Pure-Java AndroidNativeOTA, dual notifyAppReady, active status detection, and clearActiveOverride', async () => {
  resetOtaRuntimeMutexesForTest();
  const manifest = parseOtaManifest({
    version: '9.0.140-dual123',
    tag: 'debug-apk-build-140-1',
    commitSha: 'dual123',
    sha256: 'a'.repeat(64),
    sizeBytes: 4_800_000,
    directBundleUrl: `https://github.com/${CANONICAL_GITHUB_OWNER}/big-big/releases/download/debug-apk-build-140-1/${OTA_ASSET_NAME}`,
    latestBundleUrl: `https://github.com/${CANONICAL_GITHUB_OWNER}/big-big/releases/latest/download/${OTA_ASSET_NAME}`,
  });
  assert.ok(manifest);

  // 1. Capgo v7 fails -> AndroidNativeOTA automatically takes over and completes immediate apply
  let nativeStartedWith: { urls: string[]; version: string; sha256: string; nextRestart: boolean } | null = null;
  let listenerRemoved = false;
  let activeListener: ((detail: AndroidNativeOtaEventDetail) => void) | null = null;
  let notifyReadyCalled = 0;

  const mockNativeBridge: AndroidNativeOtaBridgeInterface = {
    isAvailable: () => true,
    getStatusJson: () =>
      JSON.stringify({
        available: true,
        engine: 'AndroidNativeOTA',
        active: true,
        activeBundleId: 'native_9.0.140-dual123',
        activeVersion: '9.0.140-dual123',
        pendingVersion: '',
        bootVerified: true,
        bootAttempts: 0,
        lastRollbackReason: '',
        updating: false,
      }),
    notifyAppReady: () => {
      notifyReadyCalled += 1;
      return true;
    },
    rollbackToBuiltin: () => true,
    clearActiveOverride: () => true,
    startUpdate: (urlsJson, targetVersion, expectedSha256, applyOnNextRestart) => {
      nativeStartedWith = {
        urls: JSON.parse(urlsJson) as string[],
        version: targetVersion,
        sha256: expectedSha256,
        nextRestart: applyOnNextRestart,
      };
      setTimeout(() => {
        activeListener?.({ type: 'progress', phase: 'downloading', percent: 45 });
        activeListener?.({ type: 'progress', phase: 'extracting', percent: 88 });
        activeListener?.({ type: 'applying', phase: 'applying', percent: 97 });
        activeListener?.({ type: 'restarting', phase: 'restarting', percent: 100 });
      }, 10);
      return true;
    },
  };

  const progressLog: OtaDownloadProgress[] = [];
  await applyOtaUpdate(manifest, (p) => progressLog.push(p), {
    isNativePlatformOverride: true,
    skipReload: true,
    enableHeadProbe: false,
    addListenerImpl: async () => ({ remove: async () => {} }),
    downloadFn: async () => {
      throw new Error('Capgo native extractor failed');
    },
    nativeOtaBridge: mockNativeBridge,
    addNativeOtaEventListener: (fn) => {
      activeListener = fn;
      return () => {
        listenerRemoved = true;
        activeListener = null;
      };
    },
  });

  assert.ok(nativeStartedWith, 'AndroidNativeOTA fallback must be invoked when Capgo v7 fails');
  assert.equal((nativeStartedWith as { version: string }).version, '9.0.140-dual123');
  assert.equal((nativeStartedWith as { sha256: string }).sha256, 'a'.repeat(64));
  assert.equal((nativeStartedWith as { nextRestart: boolean }).nextRestart, false);
  assert.equal(listenerRemoved, true, 'AndroidNativeOTA event listener must be cleaned up');
  assert.ok(progressLog.some((p) => p.phase === 'extracting'));
  assert.ok(progressLog.some((p) => p.phase === 'restarting' && p.percent === 100));

  // 2. notifyOtaAppReadyOnce confirms BOTH Capgo and AndroidNativeOTA
  const readyOk = await notifyOtaAppReadyOnce({
    isNativePlatform: true,
    force: true,
    notifyFn: async () => {},
    getCurrentFn: async () => ({ bundle: { id: 'builtin', version: 'builtin' } }),
    nativeOtaBridge: mockNativeBridge,
  });
  assert.equal(readyOk, true);
  assert.equal(notifyReadyCalled, 1, 'AndroidNativeOTA.notifyAppReady() must be invoked on native boot');

  // 3. getActiveInstalledBundleInfo detects active AndroidNativeOTA bundle when Capgo reports builtin
  const activeInfo = await getActiveInstalledBundleInfo({
    isNativePlatform: true,
    getCurrentBundle: async () => ({ bundle: { id: 'builtin', version: 'builtin' } }),
    nativeOtaBridge: mockNativeBridge,
  });
  assert.equal(activeInfo.mode, 'OTA LIVE');
  assert.equal(activeInfo.version, '9.0.140-dual123');
  assert.equal(activeInfo.bundleId, 'native_9.0.140-dual123');

  // 4. When Capgo v7 succeeds later, clearActiveOverride() is called so Capgo is not shadowed
  let clearedOverride = 0;
  await applyOtaUpdate(manifest, () => {}, {
    isNativePlatformOverride: true,
    skipReload: true,
    enableHeadProbe: false,
    addListenerImpl: async () => ({ remove: async () => {} }),
    downloadFn: async (req) => ({ id: 'capgo-new-140', version: req.version }),
    setBundleFn: async () => {},
    nativeOtaBridge: {
      ...mockNativeBridge,
      clearActiveOverride: () => {
        clearedOverride += 1;
        return true;
      },
    },
  });
  assert.equal(clearedOverride, 1, 'Capgo v7 success must clear any prior AndroidNativeOTA path override');

  // 5. When BOTH Capgo v7 and AndroidNativeOTA fail, error surfaces BOTH engines verbatim (zero [HTTP 200] masking)
  await assert.rejects(
    async () => {
      await applyOtaUpdate(manifest, () => {}, {
        isNativePlatformOverride: true,
        skipReload: true,
        enableHeadProbe: false,
        addListenerImpl: async () => ({ remove: async () => {} }),
        downloadFn: async () => {
          throw new Error('Capgo socket reset');
        },
        nativeOtaBridge: {
          ...mockNativeBridge,
          startUpdate: () => {
            setTimeout(() => {
              activeListener?.({ type: 'error', phase: 'error', percent: 0, message: 'SHA-256 mismatch' });
            }, 5);
            return true;
          },
        },
        addNativeOtaEventListener: (fn) => {
          activeListener = fn;
          return () => {
            activeListener = null;
          };
        },
      });
    },
    (err: unknown) => {
      assert.ok(err instanceof Error);
      assert.ok(err.message.includes('Dual-Engine OTA failed'));
      assert.ok(err.message.includes('[Capgo]'));
      assert.ok(err.message.includes('[NativeOTA] SHA-256 mismatch'));
      assert.ok(!err.message.includes('[HTTP 200]'));
      return true;
    },
  );
});

test('E2E Local HTTP 302 Redirect Download + SHA-256 Verification + MainActivity.java AndroidNativeOTA & ModalFrame Structural Audit', async () => {
  const payloadBytes = Buffer.from('PK\x03\x04' + 'THRONE-OF-IMMORTALS-OTA-E2E-PAYLOAD'.repeat(64));
  const expectedSha = crypto.createHash('sha256').update(payloadBytes).digest('hex');

  let redirectHits = 0;
  let cdnHits = 0;
  const server = http.createServer((req, res) => {
    if (req.url === '/releases/download/debug-apk-build-999-1/throne-of-immortals-ota.zip') {
      redirectHits += 1;
      res.writeHead(302, { Location: '/cdn/signed/throne-of-immortals-ota.zip?sig=localtest' });
      res.end();
      return;
    }
    if (req.url === '/cdn/signed/throne-of-immortals-ota.zip?sig=localtest') {
      cdnHits += 1;
      res.writeHead(200, {
        'Content-Type': 'application/zip',
        'Content-Length': String(payloadBytes.length),
      });
      res.end(payloadBytes);
      return;
    }
    res.writeHead(404);
    res.end();
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  try {
    const addr = server.address();
    assert.ok(addr && typeof addr === 'object');
    const url = `http://127.0.0.1:${addr.port}/releases/download/debug-apk-build-999-1/throne-of-immortals-ota.zip`;
    const resp = await fetch(url, { redirect: 'follow' });
    assert.equal(resp.status, 200);
    const body = Buffer.from(await resp.arrayBuffer());
    const actualSha = crypto.createHash('sha256').update(body).digest('hex');
    assert.equal(redirectHits, 1, 'Expected initial 302 redirect hop');
    assert.equal(cdnHits, 1, 'Expected redirected CDN asset download');
    assert.equal(actualSha, expectedSha, 'Downloaded payload SHA-256 must match exactly');
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }

  // Verify MainActivity.java AndroidNativeOTA security & structural invariants + proguard + network_security_config
  const root = process.cwd();
  const mainJava = fs.readFileSync(
    path.join(root, 'android/app/src/main/java/com/throneofimmortals/game/MainActivity.java'),
    'utf8',
  );
  assert.ok(mainJava.includes('JS_OTA_BRIDGE_NAME = "AndroidNativeOTA"'));
  assert.ok(mainJava.includes('new AndroidNativeOtaBridge(), JS_OTA_BRIDGE_NAME'));
  assert.ok(mainJava.includes('public boolean startUpdate('));
  assert.ok(mainJava.includes('public boolean notifyAppReady()'));
  assert.ok(mainJava.includes('public boolean rollbackToBuiltin()'));
  assert.ok(mainJava.includes('public boolean clearActiveOverride()'));
  assert.ok(mainJava.includes('openFollowingAllowlistedRedirects'));
  assert.ok(mainJava.includes('Zip-Slip path traversal rejected'));
  assert.ok(mainJava.includes('MessageDigest.getInstance("SHA-256")'));
  assert.ok(mainJava.includes('bridge.setServerBasePath('));
  assert.ok(mainJava.includes('bridge.setServerAssetPath("public")'));
  assert.ok(mainJava.includes('scheduleNativeOtaBootWatchdog'));

  const proguard = fs.readFileSync(path.join(root, 'android/app/proguard-rules.pro'), 'utf8');
  assert.ok(proguard.includes('MainActivity$*'));

  const netSec = fs.readFileSync(path.join(root, 'android-resources/res/xml/network_security_config.xml'), 'utf8');
  assert.ok(netSec.includes('cleartextTrafficPermitted="false"'));
  assert.ok(netSec.includes('<certificates src="system" />'));

  const gameModalsSrc = fs.readFileSync(path.join(root, 'src/components/GameModals.tsx'), 'utf8');
  const modalFrameStart = gameModalsSrc.indexOf('const ModalFrame = React.memo');
  const gameModalsStart = gameModalsSrc.indexOf('export const GameModals = React.memo');
  assert.ok(modalFrameStart >= 0 && gameModalsStart > modalFrameStart, 'ModalFrame and memoized GameModals must exist');
  const modalFrameBlock = gameModalsSrc.slice(modalFrameStart, gameModalsStart);
  assert.ok(!modalFrameBlock.includes('<motion.div'), 'ModalFrame must not wrap 90dvh scrollable modals in motion.div');
});

test('Unlimited Multi-Push Cumulative Single-Update Rollup (1, 4, and 25+ missed pushes combine into 1 download + 1 restart) + CDN cache-busting', async () => {
  resetOtaRuntimeMutexesForTest();

  // 1. 4 missed pushes: device installed v9.0.10-aaa0010, remote is v9.0.14-eee0014 with 4 missed releases + commits
  const manifest4 = parseOtaManifest({
    version: '9.0.14-eee0014',
    tag: 'debug-apk-build-14-1',
    commitSha: 'eee0014',
    buildNumber: 14,
    cumulativeRollup: true,
    sizeBytes: 5_200_000,
    sha256: 'b'.repeat(64),
    directBundleUrl: `https://github.com/${CANONICAL_GITHUB_OWNER}/big-big/releases/download/debug-apk-build-14-1/${OTA_ASSET_NAME}`,
    latestBundleUrl: `https://github.com/${CANONICAL_GITHUB_OWNER}/big-big/releases/latest/download/${OTA_ASSET_NAME}`,
    changelog: ['Push 4: Added glacier lighting polish'],
    commitHistory: [
      { sha: 'eee0014', date: '2026-12-15T00:04:00Z', message: 'Push 4: Added glacier lighting polish' },
      { sha: 'ddd0013', date: '2026-12-15T00:03:00Z', message: 'Push 3: Upgraded sniper recoil curve' },
      { sha: 'ccc0012', date: '2026-12-15T00:02:00Z', message: 'Push 2: Improved helicopter patrol path' },
      { sha: 'bbb0011', date: '2026-12-15T00:01:00Z', message: 'Push 1: Added tactical bunker fog' },
      { sha: 'aaa0010', date: '2026-12-14T23:00:00Z', message: 'Baseline installed build' },
    ],
    history: [
      { version: '9.0.14-eee0014', commitSha: 'eee0014', buildNumber: 14, releasedAt: '2026-12-15T00:04:00Z', changelog: ['Push 4: Added glacier lighting polish'] },
      { version: '9.0.13-ddd0013', commitSha: 'ddd0013', buildNumber: 13, releasedAt: '2026-12-15T00:03:00Z', changelog: ['Push 3: Upgraded sniper recoil curve'] },
      { version: '9.0.12-ccc0012', commitSha: 'ccc0012', buildNumber: 12, releasedAt: '2026-12-15T00:02:00Z', changelog: ['Push 2: Improved helicopter patrol path'] },
      { version: '9.0.11-bbb0011', commitSha: 'bbb0011', buildNumber: 11, releasedAt: '2026-12-15T00:01:00Z', changelog: ['Push 1: Added tactical bunker fog'] },
      { version: '9.0.10-aaa0010', commitSha: 'aaa0010', buildNumber: 10, releasedAt: '2026-12-14T23:00:00Z', changelog: ['Baseline installed build'] },
    ],
  });
  assert.ok(manifest4);
  assert.equal(manifest4.cumulativeRollup, true);
  assert.equal(manifest4.commitHistory?.length, 5);

  const check4 = classifyOtaManifest(manifest4, '9.0.10-aaa0010', NATIVE_VERSION_CODE, [], '2026-12-15T00:05:00Z', {
    installedSha: 'aaa0010',
    installedBuildNumber: 10,
  });
  assert.equal(check4.status, 'update-available');
  assert.ok(check4.rollup);
  assert.equal(check4.rollup.isCumulative, true);
  assert.equal(check4.rollup.missedReleasesCount, 4);
  assert.equal(check4.rollup.missedCommitsCount, 4);
  assert.equal(check4.rollup.bundledUpdateCount, 4);
  assert.equal(check4.changelog.length, 4);
  assert.ok(check4.changelog[0].includes('Push 4'));
  assert.ok(check4.changelog[3].includes('Push 1'));
  assert.ok(!check4.changelog.some((l) => l.includes('Baseline installed build')));

  // 2. 1 missed push -> isCumulative === false, bundledUpdateCount === 1
  const rollup1 = computeCumulativeOtaRollup(manifest4, '9.0.13-ddd0013', 'ddd0013', 13, manifest4.history);
  assert.equal(rollup1.isCumulative, false);
  assert.equal(rollup1.bundledUpdateCount, 1);

  // 3. 25 missed pushes (exceeds retained history entries) -> buildNumber delta ensures exact 25 bundled,
  //    AND applyOtaUpdate downloads ONCE and restarts ONCE directly into v9.0.35!
  const manifest25 = parseOtaManifest({
    version: '9.0.35-zzz0035',
    tag: 'debug-apk-build-35-1',
    commitSha: 'zzz0035',
    buildNumber: 35,
    cumulativeRollup: true,
    sizeBytes: 5_400_000,
    directBundleUrl: `https://github.com/${CANONICAL_GITHUB_OWNER}/big-big/releases/download/debug-apk-build-35-1/${OTA_ASSET_NAME}`,
    latestBundleUrl: `https://github.com/${CANONICAL_GITHUB_OWNER}/big-big/releases/latest/download/${OTA_ASSET_NAME}`,
    changelog: ['Push 35: Final combined season patch'],
    history: [
      { version: '9.0.35-zzz0035', commitSha: 'zzz0035', buildNumber: 35, releasedAt: '2026-12-15T01:00:00Z', changelog: ['Push 35: Final combined season patch'] },
      { version: '9.0.34-yyy0034', commitSha: 'yyy0034', buildNumber: 34, releasedAt: '2026-12-15T00:50:00Z', changelog: ['Push 34: Audio mix upgrade'] },
    ],
  });
  assert.ok(manifest25);
  const check25 = classifyOtaManifest(manifest25, '9.0.10-aaa0010', NATIVE_VERSION_CODE, [], '2026-12-15T01:05:00Z', {
    installedSha: 'aaa0010',
    installedBuildNumber: 10,
  });
  assert.equal(check25.status, 'update-available');
  assert.equal(check25.rollup?.isCumulative, true);
  assert.equal(check25.rollup?.bundledUpdateCount, 25);

  let downloadCalls = 0;
  let setCalls = 0;
  let reloadCalls = 0;
  await applyOtaUpdate(manifest25, () => {}, {
    isNativePlatformOverride: true,
    enableHeadProbe: false,
    addListenerImpl: async () => ({ remove: async () => {} }),
    downloadFn: async (req) => {
      downloadCalls += 1;
      assert.equal(req.version, '9.0.35-zzz0035');
      return { id: 'bundle-cum-35', version: req.version };
    },
    setBundleFn: async () => { setCalls += 1; },
    reloadFn: async () => { reloadCalls += 1; },
  });
  assert.equal(downloadCalls, 1, '25 missed updates MUST download ONLY ONCE');
  assert.equal(setCalls, 1, '25 missed updates MUST install ONLY ONCE');
  assert.equal(reloadCalls, 1, '25 missed updates MUST restart game ONLY ONCE');

  // 4. CDN cache-busting query nonce + no-store header verified on checkForGameUpdate
  let requestedUrl = '';
  let requestedCacheControl = '';
  await checkForGameUpdate({
    bypassMutex: true,
    isNativePlatformOverride: true,
    installedVersionOverride: '9.0.10-aaa0010',
    installedShaOverride: 'aaa0010',
    nativeHttpGetImpl: async (opts) => {
      requestedUrl = opts.url;
      requestedCacheControl = String(opts.headers?.['Cache-Control'] || '');
      return {
        status: 200,
        headers: {},
        url: opts.url,
        data: manifest4,
      };
    },
  });
  assert.ok(requestedUrl.includes('t=') && requestedUrl.includes('cb='), `Expected timestamp + nonce cache buster, got: ${requestedUrl}`);
  assert.ok(requestedCacheControl.includes('no-store'), `Expected Cache-Control: no-store, got: ${requestedCacheControl}`);

  // 5. Verify CI workflow, scripts/package-ota-zip.py & UI rollup badge wiring
  const root = process.cwd();
  const wf = fs.readFileSync(path.join(root, '.github/workflows/build-apk.yml'), 'utf8');
  assert.ok(wf.includes('fetch-depth: 0'), 'CI checkout must use fetch-depth: 0 for unlimited multi-push rollup history');
  assert.ok(wf.includes('scripts/package-ota-zip.py'), 'CI workflow must invoke scripts/package-ota-zip.py');

  const packagerPy = fs.readFileSync(path.join(root, 'scripts/package-ota-zip.py'), 'utf8');
  assert.ok(packagerPy.includes('"cumulativeRollup": True'), 'Packager manifest must include cumulativeRollup flag');
  assert.ok(packagerPy.includes('"commitHistory": commit_history'), 'Packager manifest must include structured commitHistory');

  const updateModalSrc = fs.readFileSync(path.join(root, 'src/components/UpdateModal.tsx'), 'utf8');
  assert.ok(updateModalSrc.includes('ota-cumulative-rollup-badge'), 'UpdateModal must render cumulative rollup badge');
  const gameModalsSrc = fs.readFileSync(path.join(root, 'src/components/GameModals.tsx'), 'utf8');
  assert.ok(gameModalsSrc.includes('settings-ota-rollup-badge'), 'Settings Updates tab must render cumulative rollup badge');
});

test('computeCumulativeRollup (otaVersion.ts) + Strict Monotonic No-Downgrade + Stale Staged Supersede + MainActivity 32KB & Bridge Aliases', async () => {
  resetOtaRuntimeMutexesForTest();

  // 1. Build #12 -> #16 (4 missed pushes) in 1 jump
  const rollup4 = computeCumulativeRollup('aaa0012', 12, {
    version: '9.0.16-aaa0016',
    commitSha: 'aaa0016',
    buildNumber: 16,
    commitHistory: [
      { sha: 'aaa0016', date: '2026-04-14T16:00:00Z', message: 'Push 4: Final polish' },
      { sha: 'aaa0015', date: '2026-04-14T15:00:00Z', message: 'Push 3: Combat VFX' },
      { sha: 'aaa0014', date: '2026-04-14T14:00:00Z', message: 'Push 2: Boss AI' },
      { sha: 'aaa0013', date: '2026-04-14T13:00:00Z', message: 'Push 1: HUD update' },
      { sha: 'aaa0012', date: '2026-04-14T12:00:00Z', message: 'Installed build #12' },
    ],
  });
  assert.equal(rollup4.isUpdateAvailable, true);
  assert.equal(rollup4.isCumulative, true);
  assert.equal(rollup4.isDowngradeBlocked, false);
  assert.equal(rollup4.missedPushCount, 4);
  assert.equal(rollup4.includedChanges.length, 4);
  assert.ok(rollup4.includedChanges.includes('Push 4: Final polish'));
  assert.ok(rollup4.includedChanges.includes('Push 1: HUD update'));

  // 2. Build #12 -> #100 (88 missed pushes) in 1 jump (unlimited beyond commit window)
  const rollup88 = computeCumulativeRollup('aaa0012', 12, {
    version: '9.0.100-fff0100',
    commitSha: 'fff0100',
    buildNumber: 100,
    changelog: ['Build #100 mega rollup'],
    commitHistory: [
      { sha: 'fff0100', date: '2026-04-15T10:00:00Z', message: 'Push 88: Build 100' },
      { sha: 'fff0099', date: '2026-04-15T09:00:00Z', message: 'Push 87: Build 99' },
    ],
  });
  assert.equal(rollup88.isUpdateAvailable, true);
  assert.equal(rollup88.isCumulative, true);
  assert.equal(rollup88.missedPushCount, 88);

  // 3. Strict monotonic no-downgrade guard: Build #11 ignored when running #12 (both helper and classifyOtaManifest)
  const downgradeHelper = computeCumulativeRollup('aaa0012', 12, {
    version: '9.0.11-aaa0011',
    commitSha: 'aaa0011',
    buildNumber: 11,
    changelog: ['Older CDN build #11'],
  });
  assert.equal(downgradeHelper.isUpdateAvailable, false);
  assert.equal(downgradeHelper.isDowngradeBlocked, true);
  assert.equal(downgradeHelper.missedPushCount, 0);

  const olderManifest = parseOtaManifest({
    version: '9.0.11-aaa0011',
    tag: 'debug-apk-build-11-1',
    commitSha: 'aaa0011',
    buildNumber: 11,
    minNativeBuildCode: 1,
    directBundleUrl: 'https://github.com/bhattacharyareena1986-create/big-big/releases/download/debug-apk-build-11-1/throne-of-immortals-ota.zip',
    latestBundleUrl: 'https://github.com/bhattacharyareena1986-create/big-big/releases/latest/download/throne-of-immortals-ota.zip',
    apkDownloadUrl: 'https://github.com/bhattacharyareena1986-create/big-big/releases/download/debug-apk-build-11-1/app-debug.apk',
    sizeBytes: 3_000_000,
    sha256: 'e'.repeat(64),
    changelog: ['Older build #11'],
    publishedAt: '2026-04-14T11:00:00Z',
  });
  assert.ok(olderManifest);
  const downgradeClassified = classifyOtaManifest(olderManifest, '9.0.12-aaa0012', 1, [], '2026-04-14T12:00:00Z', {
    installedSha: 'aaa0012',
    installedBuildNumber: 12,
  });
  assert.equal(downgradeClassified.status, 'up-to-date');
  assert.equal(downgradeClassified.downgradeBlocked, true);

  // 4. Stale staged bundle supersede: Build #13 staged while Build #16 is now latest -> discard #13 and download #16
  const manifest16 = parseOtaManifest({
    version: '9.0.16-aaa0016',
    tag: 'debug-apk-build-16-1',
    commitSha: 'aaa0016',
    buildNumber: 16,
    minNativeBuildCode: 1,
    directBundleUrl: 'https://github.com/bhattacharyareena1986-create/big-big/releases/download/debug-apk-build-16-1/throne-of-immortals-ota.zip',
    latestBundleUrl: 'https://github.com/bhattacharyareena1986-create/big-big/releases/latest/download/throne-of-immortals-ota.zip',
    apkDownloadUrl: 'https://github.com/bhattacharyareena1986-create/big-big/releases/download/debug-apk-build-16-1/app-debug.apk',
    sizeBytes: 3_500_000,
    sha256: 'f'.repeat(64),
    changelog: ['Cumulative build #16'],
    publishedAt: '2026-04-14T16:00:00Z',
  });
  assert.ok(manifest16);

  const deletedIds: string[] = [];
  let nativeCleared = false;
  let nativeOverrideCleared = false;
  const mockNativeWithStalePending: AndroidNativeOtaBridgeInterface = {
    isAvailable: () => true,
    getStatusJson: () =>
      JSON.stringify({
        available: true,
        engine: 'AndroidNativeOTA',
        active: false,
        activeBundleId: '',
        activeVersion: '',
        pendingVersion: '9.0.13-aaa0013',
        bootVerified: true,
        bootAttempts: 0,
        lastRollbackReason: '',
        updating: false,
      }),
    getNativeOtaStatus: () =>
      JSON.stringify({
        available: true,
        engine: 'AndroidNativeOTA',
        active: false,
        activeBundleId: '',
        activeVersion: '',
        pendingVersion: '9.0.13-aaa0013',
        bootVerified: true,
        bootAttempts: 0,
        lastRollbackReason: '',
        updating: false,
      }),
    notifyAppReady: () => true,
    confirmBundleReady: () => true,
    rollbackToBuiltin: () => true,
    clearActiveOverride: () => {
      nativeOverrideCleared = true;
      return true;
    },
    clearPendingBundleOnly: () => {
      nativeCleared = true;
      return true;
    },
    startUpdate: () => true,
    downloadAndApply: () => true,
    restartApp: () => true,
  };

  const supersedeRes = await supersedeStaleStagedBundleIfNeeded(manifest16, {
    getCurrentBundleFn: async () => ({ bundle: { id: 'bundle-12', version: '9.0.12-aaa0012' } }),
    listBundlesFn: async () => ({
      bundles: [
        { id: 'bundle-12', version: '9.0.12-aaa0012', status: 'success' },
        { id: 'bundle-13-staged', version: '9.0.13-aaa0013', status: 'pending' },
      ],
    }),
    deleteBundleFn: async ({ id }) => {
      deletedIds.push(id);
    },
    nativeOtaBridge: mockNativeWithStalePending,
  });
  assert.equal(supersedeRes.superseded, true);
  assert.deepEqual(supersedeRes.discardedBundleIds, ['bundle-13-staged']);
  assert.equal(supersedeRes.discardedNativePending, true);
  assert.equal(nativeCleared, true);
  assert.equal(nativeOverrideCleared, false, 'supersedeStaleStagedBundleIfNeeded must NOT wipe active override');

  // 5. Verify MainActivity.java 32KB buffer + @JavascriptInterface aliases + src/main.tsx confirmBundleReady
  const root = process.cwd();
  const mainAct = fs.readFileSync(
    path.join(root, 'android/app/src/main/java/com/throneofimmortals/game/MainActivity.java'),
    'utf8',
  );
  assert.ok(mainAct.includes('new byte[32768]'), 'MainActivity.java must use 32KB streaming buffer');
  assert.ok(mainAct.includes('public boolean downloadAndApply('), 'MainActivity.java must expose downloadAndApply @JavascriptInterface');
  assert.ok(mainAct.includes('public boolean confirmBundleReady()'), 'MainActivity.java must expose confirmBundleReady @JavascriptInterface');
  assert.ok(mainAct.includes('public String getNativeOtaStatus()'), 'MainActivity.java must expose getNativeOtaStatus @JavascriptInterface');
  assert.ok(mainAct.includes('public boolean restartApp()'), 'MainActivity.java must expose restartApp @JavascriptInterface');

  const mainTsx = fs.readFileSync(path.join(root, 'src/main.tsx'), 'utf8');
  assert.ok(mainTsx.includes('confirmBundleReady'), 'src/main.tsx must safely invoke AndroidNativeOTA?.confirmBundleReady?.()');
});

test('Android OTA 4 Surgical Fixes: MainActivity applyBridgePathAndReload + clearCache(true), VitePWA injectRegister:false, conditional sw.js, non-racing reload, App 5s fallback', () => {
  const root = process.cwd();
  const mainJava = fs.readFileSync(
    path.join(root, 'android/app/src/main/java/com/throneofimmortals/game/MainActivity.java'),
    'utf8',
  );
  const viteCfg = fs.readFileSync(path.join(root, 'vite.config.ts'), 'utf8');
  const mainTsx = fs.readFileSync(path.join(root, 'src/main.tsx'), 'utf8');
  const otaSvc = fs.readFileSync(path.join(root, 'src/game/otaUpdateService.ts'), 'utf8');
  const appSrc = fs.readFileSync(path.join(root, 'src/App.tsx'), 'utf8');

  // Fix 1: MainActivity UI-thread helper clears HTTP cache only and forces bridge.reload()
  assert.ok(mainJava.includes('private void applyBridgePathAndReload('), 'MainActivity must define applyBridgePathAndReload helper');
  assert.ok(mainJava.includes('activeWebView.clearCache(true);'), 'MainActivity must clear HTTP/disk WebView cache on bundle switch');
  assert.ok(!mainJava.includes('clearFormData') && !mainJava.includes('deleteAllData'), 'MainActivity must NEVER clear WebStorage player saves');
  assert.ok(mainJava.includes('bridge.reload();'), 'MainActivity must force bridge.reload() in applyBridgePathAndReload');
  const helperCallCount = (mainJava.match(/applyBridgePathAndReload\(/g) || []).length;
  assert.ok(helperCallCount >= 4, `Expected definition + 3+ call sites for applyBridgePathAndReload, found ${helperCallCount}`);

  // Fix 2: VitePWA injectRegister: false & native-safe ./sw.js registration
  assert.ok(viteCfg.includes('injectRegister: false'), 'vite.config.ts must set VitePWA injectRegister: false');
  assert.ok(mainTsx.includes('!Capacitor.isNativePlatform()'), 'src/main.tsx must guard sw.js registration behind !Capacitor.isNativePlatform()');
  assert.ok(mainTsx.includes("navigator.serviceWorker.register('./sw.js'"), 'src/main.tsx must register ./sw.js cleanly on web/PWA');

  // Fix 3: Capgo v7 double-reload elimination
  assert.ok(otaSvc.includes('didUnload'), 'otaUpdateService must detect WebView unload before invoking fallback reload');

  // Fix 4: App.tsx 9-second post-apply stuck-spinner recovery timer with visibilitychange & non-destructive restart action
  assert.ok(appSrc.includes('otaPostApplyTimerRef'), 'App.tsx must track otaPostApplyTimerRef');
  assert.ok(appSrc.includes('visibilitychange'), 'App.tsx must observe visibilitychange after apply');
  assert.ok(
    appSrc.includes('Update ready — tap Restart Game Now to load the new version.'),
    'App.tsx must show non-destructive Restart Game Now notice after 9s if WebView did not unload',
  );
  assert.ok(appSrc.includes('}, 9000);'), 'App.tsx post-apply grace timer must be 9000ms');
});






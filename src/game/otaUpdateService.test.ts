import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  OTA_FETCH_TIMEOUT_MS,
  OTA_FOREGROUND_COOLDOWN_MS,
  OTA_MAX_FAILED_ATTEMPTS,
  applyOtaUpdate,
  checkForGameUpdate,
  classifyOtaManifest,
  compareNumericVersionStrings,
  computeDownloadTiming,
  formatBytesToMB,
  getActiveInstalledBundleInfo,
  getActiveInstalledWebVersion,
  mergeUpdateHistory,
  notifyOtaAppReadyOnce,
  parseGitHubReleaseToOtaManifest,
  parseOtaManifest,
  resetOtaRuntimeMutexesForTest,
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

test('otaVersion exports valid defaults and zero-rate-limit GitHub Releases latest manifest URL', () => {
  assert.equal(CURRENT_WEB_VERSION, '1.0.0');
  assert.equal(NATIVE_VERSION_CODE, 1);
  assert.equal(NATIVE_VERSION_NAME, '1.0');
  assert.equal(
    OTA_MANIFEST_URL,
    'https://github.com/bhattacharyareena1986-create/Big-big/releases/latest/download/ota-manifest.json',
  );
  assert.equal(
    OTA_LEGACY_MANIFEST_URL,
    'https://github.com/bhattacharyareena1986-create/Big-big/releases/download/ota-latest/ota-manifest.json',
  );
  assert.equal(
    OTA_GITHUB_RELEASES_API_URL,
    'https://api.github.com/repos/bhattacharyareena1986-create/Big-big/releases/latest',
  );
  assert.equal(OTA_FETCH_TIMEOUT_MS, 12000);
  assert.equal(OTA_MAX_FAILED_ATTEMPTS, 2);
  assert.equal(OTA_FOREGROUND_COOLDOWN_MS, 5 * 60 * 1000);
});

test('classifyOtaManifest distinguishes ota-web, native-apk (by code & minNativeVersion), up-to-date, and anti-loop skip', () => {
  const manifest = parseOtaManifest({
    version: '9.0.14-abc1234',
    webVersion: '9.0.14-abc1234',
    bundleFile: 'throne-of-immortals-ota.zip',
    nativeVersionCode: 1,
    minNativeVersion: '1.0',
    sizeBytes: 5_054_136,
    sizeMB: '4.82',
    sha256: 'deadbeef1234',
    bundleUrl: 'https://github.com/bhattacharyareena1986-create/Big-big/releases/latest/download/throne-of-immortals-ota.zip',
    apkUrl: 'https://github.com/bhattacharyareena1986-create/Big-big/releases/latest/download/app-debug.apk',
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

  // 1. Same native code, newer webVersion -> ota-web
  const otaWeb = classifyOtaManifest(manifest, '1.0.0', 1);
  assert.equal(otaWeb.status, 'update-available');
  assert.equal(otaWeb.updateType, 'ota-web');
  assert.equal(otaWeb.sizeMB, '4.82');
  assert.equal(otaWeb.history.length, 2);

  // 2. Exact match (remoteVersion === activeVersion) -> up-to-date, zero re-download
  const upToDate = classifyOtaManifest(manifest, '9.0.14-abc1234', 1);
  assert.equal(upToDate.status, 'up-to-date');
  assert.equal(upToDate.updateType, undefined);
  assert.equal(upToDate.history.length, 2);

  // 3. Higher nativeVersionCode -> native-apk
  const nativeCodeManifest = parseOtaManifest({ ...manifest, nativeVersionCode: 2 });
  assert.ok(nativeCodeManifest);
  const nativeUpdateByCode = classifyOtaManifest(nativeCodeManifest, '9.0.14-abc1234', 1);
  assert.equal(nativeUpdateByCode.status, 'update-available');
  assert.equal(nativeUpdateByCode.updateType, 'native-apk');
  assert.equal(nativeUpdateByCode.latestNativeCode, 2);
  assert.equal(nativeUpdateByCode.message, 'New APK update required from GitHub Releases');

  // 4. Higher minNativeVersion string -> native-apk even when nativeVersionCode === 1
  const minNativeManifest = parseOtaManifest({ ...manifest, nativeVersionCode: 1, minNativeVersion: '2.0' });
  assert.ok(minNativeManifest);
  const nativeUpdateBySemver = classifyOtaManifest(minNativeManifest, '1.0.0', 1, [], '2026-12-13T00:00:00Z', {
    installedNativeName: '1.0',
  });
  assert.equal(nativeUpdateBySemver.status, 'update-available');
  assert.equal(nativeUpdateBySemver.updateType, 'native-apk');
  assert.equal(nativeUpdateBySemver.message, 'New APK update required from GitHub Releases');
  assert.equal(compareNumericVersionStrings('2.0', '1.0'), 1);
  assert.equal(compareNumericVersionStrings('1.0', '1.0.0'), 0);

  // 5. Anti-loop protection: after 2 failed install attempts for v9.0.60, skip retrying v9.0.60
  const brokenManifest = parseOtaManifest({ ...manifest, version: '9.0.60-bad0001', webVersion: '9.0.60-bad0001' });
  assert.ok(brokenManifest);
  const skipped = classifyOtaManifest(brokenManifest, '9.0.50-good001', 1, [], '2026-12-13T00:00:00Z', {
    lastFailedVersion: '9.0.60-bad0001',
    failedAttemptCount: 2,
  });
  assert.equal(skipped.status, 'up-to-date');
  assert.equal(skipped.skippedBrokenVersion, '9.0.60-bad0001');
  assert.ok(skipped.message?.includes('9.0.60-bad0001'));

  // 6. Newer version v9.0.61 unlocks immediately even while v9.0.60 is marked failed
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
    fetchImpl: async () =>
      new Response('Not Found', {
        status: 404,
      }),
    legacyManifestUrl: null,
    fallbackApiUrl: null,
    retryDelayMs: 0,
    installedVersionOverride: '1.0.0',
  });
  assert.equal(res404.status, 'offline');
  assert.ok(res404.message?.includes('HTTP 404'));

  // Explicit AbortError timeout returns graceful offline state with zero uncaught rejections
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
  assert.ok(resTimeout.message?.includes('Offline or server unreachable — playing current version'));
  assert.ok(resTimeout.message?.includes('timed out'));
});

test('checkForGameUpdate parses primary latest manifest with ?t= cache-buster and falls back to GitHub Releases API', async () => {
  resetOtaRuntimeMutexesForTest();
  let requestedUrl = '';
  const res = await checkForGameUpdate({
    installedVersionOverride: '1.0.0',
    installedNativeCodeOverride: 1,
    retryDelayMs: 0,
    fetchImpl: async (input) => {
      requestedUrl = String(input);
      return new Response(
        JSON.stringify({
          version: '9.0.21-f00ba12',
          webVersion: '9.0.21-f00ba12',
          bundleFile: 'throne-of-immortals-ota.zip',
          nativeVersionCode: 1,
          minNativeVersion: '1.0',
          sizeBytes: 3_145_728,
          sizeMB: '3.00',
          sha256: 'abc',
          bundleUrl: 'https://example.com/throne-of-immortals-ota.zip',
          apkUrl: 'https://example.com/app-debug.apk',
          publishedAt: '2026-12-11T07:00:00Z',
          changelog: ['New map fog balance'],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    },
  });
  assert.ok(requestedUrl.startsWith(OTA_MANIFEST_URL));
  assert.ok(requestedUrl.includes('?t='));
  assert.equal(res.status, 'update-available');
  assert.equal(res.updateType, 'ota-web');
  assert.equal(res.source, 'manifest-latest');
  assert.equal(res.latestVersion, '9.0.21-f00ba12');
  assert.equal(res.sizeMB, '3.00');

  // Secondary fallback: primary & legacy direct manifests 404 -> falls back cleanly to GitHub Releases API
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
          tag_name: 'v1.0-build-77',
          published_at: '2026-12-13T04:00:00Z',
          body: '- **OTA Web Version:** `9.0.77-api1234`\n- Hardened zero-CORS OTA pipeline',
          assets: [
            {
              name: 'throne-of-immortals-ota.zip',
              size: 4_800_000,
              browser_download_url:
                'https://github.com/bhattacharyareena1986-create/Big-big/releases/download/v1.0-build-77/throne-of-immortals-ota.zip',
            },
            {
              name: 'app-debug.apk',
              size: 16_000_000,
              browser_download_url:
                'https://github.com/bhattacharyareena1986-create/Big-big/releases/download/v1.0-build-77/app-debug.apk',
            },
          ],
        }),
      };
    },
  });
  assert.equal(visitedUrls.length, 3, 'Should attempt primary latest manifest, legacy ota-latest, then GitHub API');
  assert.ok(visitedUrls[0].startsWith(OTA_MANIFEST_URL));
  assert.ok(visitedUrls[1].startsWith(OTA_LEGACY_MANIFEST_URL));
  assert.equal(visitedUrls[2], OTA_GITHUB_RELEASES_API_URL);
  assert.equal(apiFallbackRes.status, 'update-available');
  assert.equal(apiFallbackRes.source, 'github-api');
  assert.equal(apiFallbackRes.latestVersion, '9.0.77-api1234');
  assert.ok(apiFallbackRes.bundleUrl.endsWith('throne-of-immortals-ota.zip'));

  // Direct parser unit verification
  const parsedApi = parseGitHubReleaseToOtaManifest({
    tag_name: 'v1.0-build-78',
    assets: [{ name: 'throne-of-immortals-ota.zip', size: 1024, browser_download_url: 'https://example.com/ota.zip' }],
  });
  assert.equal(parsedApi?.version, 'v1.0-build-78');
});

test('native CapacitorHttp.get path enforces 12s timeout and parses raw JSON strings & objects', async () => {
  resetOtaRuntimeMutexesForTest();
  const sampleManifest = {
    version: '9.0.55-native1',
    webVersion: '9.0.55-native1',
    bundleFile: 'throne-of-immortals-ota.zip',
    nativeVersionCode: 1,
    minNativeVersion: '1.0',
    sizeBytes: 4_500_000,
    sizeMB: '4.29',
    sha256: 'a'.repeat(64),
    bundleUrl: 'https://github.com/bhattacharyareena1986-create/Big-big/releases/latest/download/throne-of-immortals-ota.zip',
    apkUrl: 'https://github.com/bhattacharyareena1986-create/Big-big/releases/latest/download/app-debug.apk',
    publishedAt: '2026-12-12T08:00:00Z',
    changelog: ['Bypassed Android WebView CORS via CapacitorHttp'],
  };

  let capturedUrl = '';
  let capturedConnectTimeout = 0;
  let capturedReadTimeout = 0;

  // 1. Raw JSON string (GitHub Releases application/octet-stream)
  const stringRes = await checkForGameUpdate({
    installedVersionOverride: '9.0.50-prev000',
    installedNativeCodeOverride: 1,
    retryDelayMs: 0,
    nativeHttpGetImpl: async (opts) => {
      capturedUrl = opts.url;
      capturedConnectTimeout = opts.connectTimeout ?? 0;
      capturedReadTimeout = opts.readTimeout ?? 0;
      return { status: 200, data: JSON.stringify(sampleManifest) };
    },
  });
  assert.ok(capturedUrl.startsWith(OTA_MANIFEST_URL));
  assert.ok(capturedUrl.includes('?t='));
  assert.equal(capturedConnectTimeout, 12000);
  assert.equal(capturedReadTimeout, 12000);
  assert.equal(stringRes.status, 'update-available');
  assert.equal(stringRes.updateType, 'ota-web');
  assert.equal(stringRes.latestVersion, '9.0.55-native1');

  // 2. Pre-parsed JSON object with matching active version -> up-to-date
  const objectRes = await checkForGameUpdate({
    installedVersionOverride: '9.0.55-native1',
    installedNativeCodeOverride: 1,
    retryDelayMs: 0,
    nativeHttpGetImpl: async () => ({ status: 200, data: sampleManifest }),
  });
  assert.equal(objectRes.status, 'up-to-date');
  assert.equal(objectRes.latestVersion, '9.0.55-native1');
});

test('getActiveInstalledBundleInfo resolves BUILT-IN vs OTA LIVE cleanly and never leaks v1.0', async () => {
  // Fresh APK built-in bundle ({ id: 'builtin', version: '1.0' }) -> BUILT-IN + stamped CURRENT_WEB_VERSION
  const builtinInfo = await getActiveInstalledBundleInfo({
    isNativePlatform: true,
    currentWebVersion: '9.0.48-abc9999',
    getCurrentBundle: async () => ({ bundle: { id: 'builtin', version: '1.0' } }),
  });
  assert.equal(builtinInfo.version, '9.0.48-abc9999');
  assert.equal(builtinInfo.mode, 'BUILT-IN');

  // Empty bundle id also returns BUILT-IN + stamped version
  const emptyIdInfo = await getActiveInstalledBundleInfo({
    isNativePlatform: true,
    currentWebVersion: CURRENT_WEB_VERSION,
    getCurrentBundle: async () => ({ bundle: { id: '', version: '1.0' } }),
  });
  assert.equal(emptyIdInfo.version, CURRENT_WEB_VERSION);
  assert.equal(emptyIdInfo.mode, 'BUILT-IN');

  // Active applied OTA bundle -> OTA LIVE + native bundle version
  const otaInfo = await getActiveInstalledBundleInfo({
    isNativePlatform: true,
    currentWebVersion: '9.0.48-abc9999',
    getCurrentBundle: async () => ({ bundle: { id: 'ota-9-0-55', version: '9.0.55-live123' } }),
  });
  assert.equal(otaInfo.version, '9.0.55-live123');
  assert.equal(otaInfo.mode, 'OTA LIVE');

  // Wrapper helper matches version string
  const versionOnly = await getActiveInstalledWebVersion({
    isNativePlatform: true,
    currentWebVersion: '9.0.48-abc9999',
    getCurrentBundle: async () => ({ bundle: { id: 'ota-9-0-55', version: '9.0.55-live123' } }),
  });
  assert.equal(versionOnly, '9.0.55-live123');
});

test('concurrent checkForGameUpdate and applyOtaUpdate mutexes execute only 1 request/download', async () => {
  resetOtaRuntimeMutexesForTest();

  // 1. Two simultaneous checkForGameUpdate() calls -> exactly 1 HTTP request
  let checkHttpCalls = 0;
  const manifestPayload = {
    version: '9.0.88-mutex01',
    webVersion: '9.0.88-mutex01',
    bundleFile: 'throne-of-immortals-ota.zip',
    nativeVersionCode: 1,
    minNativeVersion: '1.0',
    sizeBytes: 4_000_000,
    sizeMB: '3.81',
    sha256: 'c'.repeat(64),
    bundleUrl: 'https://example.com/throne-of-immortals-ota.zip',
    apkUrl: 'https://example.com/app-debug.apk',
    publishedAt: '2026-12-13T04:05:00Z',
    changelog: ['Concurrency mutex test'],
  };

  const sharedCheckOpts = {
    installedVersionOverride: '9.0.50-prev000',
    installedNativeCodeOverride: 1,
    retryDelayMs: 0,
    nativeHttpGetImpl: async () => {
      checkHttpCalls += 1;
      await new Promise((r) => setTimeout(r, 40));
      return { status: 200, data: JSON.stringify(manifestPayload) };
    },
  };
  const [c1, c2] = await Promise.all([
    checkForGameUpdate(sharedCheckOpts),
    checkForGameUpdate(sharedCheckOpts),
  ]);
  assert.equal(checkHttpCalls, 1, 'Simultaneous checkForGameUpdate calls must share 1 HTTP request');
  assert.equal(c1.latestVersion, '9.0.88-mutex01');
  assert.equal(c2.latestVersion, '9.0.88-mutex01');

  // 2. Two simultaneous applyOtaUpdate() calls -> exactly 1 native download
  const parsedManifest = parseOtaManifest(manifestPayload);
  assert.ok(parsedManifest);

  let downloadCalls = 0;
  let nextCalls = 0;
  const progressEvents: OtaDownloadProgress[] = [];
  const sharedApplyOpts = {
    isNativePlatformOverride: true,
    applyOnNextRestart: true,
    downloadFn: async (req: { url: string; version: string }) => {
      downloadCalls += 1;
      await new Promise((r) => setTimeout(r, 40));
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
  assert.equal(downloadCalls, 1, 'Simultaneous applyOtaUpdate calls must execute only 1 download');
  assert.equal(nextCalls, 1, 'applyOnNextRestart must stage bundle via nextBundleFn');
  assert.equal(progressEvents[progressEvents.length - 1].phase, 'staged');
  assert.equal(progressEvents[progressEvents.length - 1].percent, 100);
});

test('applyOtaUpdate web fallback emits monotonic 0..100 integer progress and supports native fallbackBundleUrl', async () => {
  resetOtaRuntimeMutexesForTest();
  const manifest = parseOtaManifest({
    version: '9.0.22-webtest',
    webVersion: '9.0.22-webtest',
    nativeVersionCode: 1,
    sizeBytes: 4_194_304,
    sizeMB: '4.00',
    sha256: '1234',
    bundleUrl: 'https://example.com/primary-ota.zip',
    fallbackBundleUrl: 'https://example.com/fallback-ota.zip',
    apkUrl: 'https://example.com/app-debug.apk',
    publishedAt: '2026-12-11T07:05:00Z',
    changelog: ['Smooth OTA reload'],
  });
  assert.ok(manifest);

  // Web fallback path
  const updates: OtaDownloadProgress[] = [];
  await applyOtaUpdate(manifest, (p) => updates.push(p), { skipReload: true });

  assert.ok(updates.length >= 5);
  assert.equal(updates[0].percent, 0);
  assert.equal(updates[updates.length - 1].percent, 100);
  assert.equal(updates[updates.length - 1].phase, 'restarting');
  assert.ok(updates[updates.length - 1].statusLabel.includes('Update Complete! Restarting game...'));
  for (let i = 1; i < updates.length; i++) {
    assert.ok(Number.isInteger(updates[i].percent));
    assert.ok(updates[i].percent >= updates[i - 1].percent);
  }

  // Native fallbackBundleUrl recovery when primary download fails
  const attemptedUrls: string[] = [];
  let activatedId = '';
  await applyOtaUpdate(manifest, () => {}, {
    isNativePlatformOverride: true,
    skipReload: true,
    downloadFn: async (req) => {
      attemptedUrls.push(req.url);
      if (req.url.includes('primary')) {
        throw new Error('Primary asset 404');
      }
      return { id: 'bundle-fallback', version: req.version };
    },
    setBundleFn: async (bundle) => {
      activatedId = bundle.id;
    },
  });
  assert.deepEqual(attemptedUrls, [
    'https://example.com/primary-ota.zip',
    'https://example.com/fallback-ota.zip',
  ]);
  assert.equal(activatedId, 'bundle-fallback');
});

test('checkForGameUpdate performs 1 automatic retry on transient failure and propagates exact HTTP status', async () => {
  resetOtaRuntimeMutexesForTest();
  // 1. Transient failure on attempt 1 -> succeeds cleanly on attempt 2
  let attempts = 0;
  const recovered = await checkForGameUpdate({
    installedVersionOverride: '9.0.50-old0000',
    installedNativeCodeOverride: 1,
    retryDelayMs: 5,
    nativeHttpGetImpl: async () => {
      attempts += 1;
      if (attempts === 1) {
        throw new Error('SocketTimeoutException');
      }
      return {
        status: 200,
        data: JSON.stringify({
          version: '9.0.56-retryok',
          webVersion: '9.0.56-retryok',
          nativeVersionCode: 1,
          sizeBytes: 3_000_000,
          sizeMB: '2.86',
          sha256: 'b'.repeat(64),
          bundleUrl: 'https://example.com/throne-of-immortals-ota.zip',
          apkUrl: 'https://example.com/app-debug.apk',
          publishedAt: '2026-12-12T08:10:00Z',
          changelog: ['Recovered after transient retry'],
        }),
      };
    },
  });
  assert.equal(attempts, 2);
  assert.equal(recovered.status, 'update-available');
  assert.equal(recovered.latestVersion, '9.0.56-retryok');

  // 2. Non-200 HTTP status propagates exact status code in diagnostic message
  let failAttempts = 0;
  const err503 = await checkForGameUpdate({
    installedVersionOverride: '9.0.50-old0000',
    legacyManifestUrl: null,
    fallbackApiUrl: null,
    retryDelayMs: 5,
    nativeHttpGetImpl: async () => {
      failAttempts += 1;
      return { status: 503, data: 'Service Unavailable' };
    },
  });
  assert.equal(failAttempts, 2);
  assert.equal(err503.status, 'offline');
  assert.ok(err503.message?.includes('HTTP 503'), `Expected HTTP 503 diagnostic in message, got: ${err503.message}`);
});

test('notifyOtaAppReadyOnce is idempotent and wired post-mount in App.tsx (not prematurely in main.tsx)', async () => {
  resetOtaRuntimeMutexesForTest();

  // Web platform skips notifyAppReady
  let calls = 0;
  const webResult = await notifyOtaAppReadyOnce({
    isNativePlatform: false,
    notifyFn: async () => {
      calls += 1;
    },
  });
  assert.equal(webResult, false);
  assert.equal(calls, 0);

  // Native platform calls notifyAppReady exactly once even if invoked twice
  const firstNative = await notifyOtaAppReadyOnce({
    isNativePlatform: true,
    notifyFn: async () => {
      calls += 1;
    },
  });
  const secondNative = await notifyOtaAppReadyOnce({
    isNativePlatform: true,
    notifyFn: async () => {
      calls += 1;
    },
  });
  assert.equal(firstNative, true);
  assert.equal(secondNative, false);
  assert.equal(calls, 1);

  // Static lifecycle verification: main.tsx must NOT call notifyAppReady prematurely; App.tsx must call it post-mount
  const root = process.cwd();
  const mainSrc = fs.readFileSync(path.join(root, 'src/main.tsx'), 'utf8');
  const mainCodeOnly = mainSrc.replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
  const appSrc = fs.readFileSync(path.join(root, 'src/App.tsx'), 'utf8');
  assert.ok(!mainCodeOnly.includes('notifyAppReady'), 'src/main.tsx must NOT call notifyAppReady() before React mounts');
  assert.ok(!mainCodeOnly.includes('@capgo/capacitor-updater'), 'src/main.tsx must NOT import @capgo/capacitor-updater prematurely');
  assert.ok(appSrc.includes('notifyOtaAppReadyOnce'), 'src/App.tsx must invoke notifyOtaAppReadyOnce post-mount');
  assert.ok(appSrc.includes('__TOI_SIGNAL_MOUNTED__'), 'src/App.tsx must preserve window.__TOI_SIGNAL_MOUNTED__()');
  assert.ok(appSrc.includes('1500'), 'src/App.tsx must schedule cold-launch OTA check with 1500ms non-blocking delay');
  assert.ok(appSrc.includes('appStateChange'), 'src/App.tsx must listen to Capacitor App appStateChange foreground resume');
  assert.ok(appSrc.includes('OTA_FOREGROUND_COOLDOWN_MS'), 'src/App.tsx must throttle foreground resume OTA checks by 5-minute cooldown');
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
      { version: '9.0.2', releasedAt: '2026-12-11', changelog: ['Dup'] },
      { version: '9.0.1', releasedAt: '2026-12-10', changelog: ['B'] },
    ],
  );
  assert.equal(merged.length, 2);
  assert.equal(merged[0].version, '9.0.2');
  assert.equal(merged[1].version, '9.0.1');
});

test('OTA configuration, UpdateModal UX locks, CI pipeline, and Git-Sync immunity invariants hold', () => {
  const root = process.cwd();
  const capCfg = JSON.parse(fs.readFileSync(path.join(root, 'capacitor.config.json'), 'utf8'));
  assert.equal(capCfg.plugins.CapacitorUpdater.autoUpdate, false);
  assert.equal(capCfg.plugins.CapacitorUpdater.resetWhenUpdate, true);
  assert.equal(capCfg.plugins.CapacitorUpdater.statsUrl, '');
  assert.ok(capCfg.plugins?.CapacitorHttp?.enabled !== true, 'Global CapacitorHttp patching must stay disabled');

  const modalSrc = fs.readFileSync(path.join(root, 'src/components/UpdateModal.tsx'), 'utf8');
  assert.ok(modalSrc.includes('#FACC15'), 'Yellow UPDATE CTA must use #FACC15');
  assert.ok(modalSrc.includes('#111827'), 'Yellow UPDATE CTA text must use #111827');
  assert.ok(
    modalSrc.includes('linear-gradient(90deg, #ff1744, #ff9100, #ffea00, #00e676, #00b0ff, #651fff, #d500f9)'),
    'Straight horizontal rainbow progress gradient must match spec',
  );
  assert.ok(!modalSrc.includes('<X ') && !modalSrc.includes('aria-label="Close"'), 'UpdateModal must strictly omit top-right × close button');
  assert.ok(modalSrc.includes('z-[120]'), 'UpdateModal must render above StartupLogoIntro');
  assert.ok(!/(oklch|oklab|color-mix|backdrop-blur|backdrop-filter)/i.test(modalSrc), 'UpdateModal must use strict Hex/rgba() only');

  const appSrc = fs.readFileSync(path.join(root, 'src/App.tsx'), 'utf8');
  assert.ok(appSrc.includes('open={otaModalOpen}'), 'UpdateModal must not wait behind !showStartupIntro');
  assert.ok(appSrc.includes("window.addEventListener('online'"), 'App must auto-recheck when network returns online');

  // Layer 1 & Layer 6 CI & Git-Sync Immunity checks
  const wfSrc = fs.readFileSync(path.join(root, '.github/workflows/build-apk.yml'), 'utf8');
  assert.ok(wfSrc.includes("node-version: '24'"), 'Workflow must use Node 24 for @capacitor/cli@8+');
  assert.ok(wfSrc.includes('throne-of-immortals-ota.zip'), 'Workflow must package throne-of-immortals-ota.zip');
  assert.ok(wfSrc.includes('unzip -l'), 'Workflow must run mandatory pre-publish unzip -l root index.html verification');
  assert.ok(wfSrc.includes('@layer'), 'Workflow must verify 0 @layer rules remain in dist/assets/*.css before publishing');
  assert.ok(wfSrc.includes('--latest'), 'Workflow must publish APK, OTA zip, and ota-manifest.json to --latest release');
  assert.ok(wfSrc.includes('@capgo/capacitor-updater@7'), 'Isolated cap-wrapper must install @capgo/capacitor-updater@7');
  assert.ok(wfSrc.includes('npx cap sync android'), 'Isolated cap-wrapper must run npx cap sync android');
  assert.ok(wfSrc.includes('"autoUpdate": False'), 'Isolated cap-wrapper must disable Capgo autoUpdate');
  assert.ok(wfSrc.includes('ota-latest'), 'Workflow must keep ota-latest release for backwards compatibility');
  assert.ok(wfSrc.includes('--latest=false'), 'ota-latest release must never steal --latest from APK release');

  const otaStepIdx = wfSrc.indexOf('- name: Package and publish live OTA bundle');
  const cacheStepIdx = wfSrc.indexOf('- name: Cache Gradle dependencies');
  assert.ok(otaStepIdx > 0 && cacheStepIdx > otaStepIdx);
  const otaStepSection = wfSrc.slice(otaStepIdx, cacheStepIdx);
  assert.ok(!otaStepSection.includes('continue-on-error: true'), 'OTA publish step must not silently ignore failures');
  assert.ok(otaStepSection.includes('for attempt in 1 2 3'), 'OTA release upload must retry transient GitHub hiccups');

  // Layer 6: src/compat/android11CssCompat.ts exists, no forbidden src/build dir, root-anchored .gitignore
  const compatPath = path.join(root, 'src', 'compat', 'android11CssCompat.ts');
  assert.ok(fs.existsSync(compatPath), 'src/compat/android11CssCompat.ts must exist');
  const forbiddenDir = path.join(root, 'src', 'build');
  assert.ok(!fs.existsSync(forbiddenDir), 'Forbidden nested build source folder must not exist');
  const gitignoreLines = fs
    .readFileSync(path.join(root, '.gitignore'), 'utf8')
    .split(/\r?\n/)
    .map((l) => l.trim());
  assert.ok(!gitignoreLines.includes('build') && !gitignoreLines.includes('build/'), '.gitignore must never contain unanchored build/ rules');

  // Layer 5: Settings -> Updates UI has BUILT-IN / OTA LIVE badge and strict Hex/rgba() styling
  const modalsSrc = fs.readFileSync(path.join(root, 'src/components/GameModals.tsx'), 'utf8');
  assert.ok(modalsSrc.includes('data-testid="ota-mode-badge"'), 'Settings -> Updates tab must display BUILT-IN / OTA LIVE mode badge');
  assert.ok(modalsSrc.includes('APPLY ON NEXT RESTART'), 'Settings -> Updates tab must offer Apply on Next Restart');
});

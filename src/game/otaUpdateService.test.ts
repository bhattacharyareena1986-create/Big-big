import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  OTA_FETCH_TIMEOUT_MS,
  applyOtaUpdate,
  checkForGameUpdate,
  classifyOtaManifest,
  computeDownloadTiming,
  formatBytesToMB,
  getActiveInstalledWebVersion,
  mergeUpdateHistory,
  parseOtaManifest,
  type OtaDownloadProgress,
} from './otaUpdateService';
import { CURRENT_WEB_VERSION, NATIVE_VERSION_CODE, OTA_MANIFEST_URL } from './otaVersion';

test('otaVersion exports valid defaults and GitHub Releases ota-latest URL', () => {
  assert.equal(CURRENT_WEB_VERSION, '1.0.0');
  assert.equal(NATIVE_VERSION_CODE, 1);
  assert.equal(
    OTA_MANIFEST_URL,
    'https://github.com/bhattacharyareena1986-create/Big-big/releases/download/ota-latest/ota-manifest.json',
  );
});

test('classifyOtaManifest distinguishes ota-web, native-apk, and up-to-date states cleanly', () => {
  const manifest = parseOtaManifest({
    webVersion: '9.0.14-abc1234',
    nativeVersionCode: 1,
    sizeBytes: 5_054_136,
    sizeMB: '4.82',
    sha256: 'deadbeef1234',
    bundleUrl: 'https://github.com/bhattacharyareena1986-create/Big-big/releases/download/ota-latest/ota-bundle.zip',
    apkUrl: 'https://github.com/bhattacharyareena1986-create/Big-big/releases/latest/download/app-debug.apk',
    releasedAt: '2026-12-11T06:00:00Z',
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

  // 2. Same webVersion & nativeCode -> up-to-date with history preserved
  const upToDate = classifyOtaManifest(manifest, '9.0.14-abc1234', 1);
  assert.equal(upToDate.status, 'up-to-date');
  assert.equal(upToDate.updateType, undefined);
  assert.equal(upToDate.history.length, 2);

  // 3. Higher nativeVersionCode -> native-apk
  const nativeManifest = parseOtaManifest({ ...manifest, nativeVersionCode: 2 });
  assert.ok(nativeManifest);
  const nativeUpdate = classifyOtaManifest(nativeManifest, '9.0.14-abc1234', 1);
  assert.equal(nativeUpdate.status, 'update-available');
  assert.equal(nativeUpdate.updateType, 'native-apk');
  assert.equal(nativeUpdate.latestNativeCode, 2);
});

test('checkForGameUpdate returns offline gracefully on network failure or HTTP error', async () => {
  const resNetErr = await checkForGameUpdate({
    fetchImpl: async () => {
      throw new Error('ECONNREFUSED');
    },
    installedVersionOverride: '1.0.0',
  });
  assert.equal(resNetErr.status, 'offline');
  assert.equal(resNetErr.installedVersion, '1.0.0');

  const res404 = await checkForGameUpdate({
    fetchImpl: async () =>
      new Response('Not Found', {
        status: 404,
      }),
    installedVersionOverride: '1.0.0',
  });
  assert.equal(res404.status, 'offline');
});

test('checkForGameUpdate parses valid remote manifest and appends cache-buster timestamp', async () => {
  let requestedUrl = '';
  const res = await checkForGameUpdate({
    installedVersionOverride: '1.0.0',
    installedNativeCodeOverride: 1,
    fetchImpl: async (input) => {
      requestedUrl = String(input);
      return new Response(
        JSON.stringify({
          webVersion: '9.0.21-f00ba12',
          nativeVersionCode: 1,
          sizeBytes: 3_145_728,
          sizeMB: '3.00',
          sha256: 'abc',
          bundleUrl: 'https://example.com/ota-bundle.zip',
          apkUrl: 'https://example.com/app-debug.apk',
          releasedAt: '2026-12-11T07:00:00Z',
          changelog: ['New map fog balance'],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    },
  });
  assert.ok(requestedUrl.includes('?t='));
  assert.equal(res.status, 'update-available');
  assert.equal(res.updateType, 'ota-web');
  assert.equal(res.latestVersion, '9.0.21-f00ba12');
  assert.equal(res.sizeMB, '3.00');
});

test('applyOtaUpdate web fallback emits monotonic 0..100 integer progress and reaches restarting phase', async () => {
  const manifest = parseOtaManifest({
    webVersion: '9.0.22-webtest',
    nativeVersionCode: 1,
    sizeBytes: 4_194_304,
    sizeMB: '4.00',
    sha256: '1234',
    bundleUrl: 'https://example.com/ota-bundle.zip',
    apkUrl: 'https://example.com/app-debug.apk',
    releasedAt: '2026-12-11T07:05:00Z',
    changelog: ['Smooth OTA reload'],
  });
  assert.ok(manifest);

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

test('OTA configuration, UpdateModal UX locks, and GitHub Actions workflow invariants hold', () => {
  const root = process.cwd();
  const capCfg = JSON.parse(fs.readFileSync(path.join(root, 'capacitor.config.json'), 'utf8'));
  assert.equal(capCfg.plugins.CapacitorUpdater.autoUpdate, false);
  assert.equal(capCfg.plugins.CapacitorUpdater.resetWhenUpdate, true);
  assert.equal(capCfg.plugins.CapacitorUpdater.statsUrl, '');

  const modalSrc = fs.readFileSync(path.join(root, 'src/components/UpdateModal.tsx'), 'utf8');
  assert.ok(modalSrc.includes('#FACC15'), 'Yellow UPDATE CTA must use #FACC15');
  assert.ok(modalSrc.includes('#111827'), 'Yellow UPDATE CTA text must use #111827');
  assert.ok(
    modalSrc.includes('linear-gradient(90deg, #ff1744, #ff9100, #ffea00, #00e676, #00b0ff, #651fff, #d500f9)'),
    'Straight horizontal rainbow progress gradient must match spec',
  );
  assert.ok(!modalSrc.includes('<X ') && !modalSrc.includes('aria-label="Close"'), 'UpdateModal must strictly omit top-right × close button');

  const wfSrc = fs.readFileSync(path.join(root, '.github/workflows/build-apk.yml'), 'utf8');
  assert.ok(wfSrc.includes('@capgo/capacitor-updater@7'), 'Isolated cap-wrapper must install @capgo/capacitor-updater@7');
  assert.ok(wfSrc.includes('npx cap sync android'), 'Isolated cap-wrapper must run npx cap sync android');
  assert.ok(wfSrc.includes('"autoUpdate": False'), 'Isolated cap-wrapper must disable Capgo autoUpdate');
  assert.ok(wfSrc.includes('ota-latest'), 'Workflow must publish to fixed ota-latest release');
  assert.ok(wfSrc.includes('ota-manifest.json') && wfSrc.includes('ota-bundle.zip'));
  assert.ok(wfSrc.includes('--latest=false'), 'ota-latest release must never steal --latest from APK release');

  // Hardened OTA CI step must NOT swallow failures via continue-on-error
  const otaStepIdx = wfSrc.indexOf('- name: Package and publish live OTA bundle');
  const cacheStepIdx = wfSrc.indexOf('- name: Cache Gradle dependencies');
  assert.ok(otaStepIdx > 0 && cacheStepIdx > otaStepIdx);
  const otaStepSection = wfSrc.slice(otaStepIdx, cacheStepIdx);
  assert.ok(!otaStepSection.includes('continue-on-error: true'), 'OTA publish step must not silently ignore failures');
  assert.ok(otaStepSection.includes('for attempt in 1 2 3'), 'OTA release upload must retry transient GitHub hiccups');

  // Startup modal z-index & immediate unblocked App.tsx launch wiring
  assert.ok(modalSrc.includes('z-[120]'), 'UpdateModal must render above StartupLogoIntro');
  assert.ok(capCfg.plugins?.CapacitorHttp?.enabled !== true, 'Global CapacitorHttp patching must stay disabled');
  const appSrc = fs.readFileSync(path.join(root, 'src/App.tsx'), 'utf8');
  assert.ok(appSrc.includes('open={otaModalOpen}'), 'UpdateModal must not wait behind !showStartupIntro');
  assert.ok(appSrc.includes("window.addEventListener('online'"), 'App must auto-recheck when network returns online');
  assert.equal(OTA_FETCH_TIMEOUT_MS, 15000);
});

test('native CapacitorHttp.get path parses both raw JSON strings (octet-stream) and pre-parsed objects', async () => {
  const sampleManifest = {
    webVersion: '9.0.55-native1',
    nativeVersionCode: 1,
    sizeBytes: 4_500_000,
    sizeMB: '4.29',
    sha256: 'a'.repeat(64),
    bundleUrl: 'https://github.com/bhattacharyareena1986-create/Big-big/releases/download/ota-latest/ota-bundle.zip',
    apkUrl: 'https://github.com/bhattacharyareena1986-create/Big-big/releases/latest/download/app-debug.apk',
    releasedAt: '2026-12-12T08:00:00Z',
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
  assert.ok(capturedUrl.includes('?t='));
  assert.equal(capturedConnectTimeout, 15000);
  assert.equal(capturedReadTimeout, 15000);
  assert.equal(stringRes.status, 'update-available');
  assert.equal(stringRes.updateType, 'ota-web');
  assert.equal(stringRes.latestVersion, '9.0.55-native1');

  // 2. Pre-parsed JSON object
  const objectRes = await checkForGameUpdate({
    installedVersionOverride: '9.0.55-native1',
    installedNativeCodeOverride: 1,
    retryDelayMs: 0,
    nativeHttpGetImpl: async () => ({ status: 200, data: sampleManifest }),
  });
  assert.equal(objectRes.status, 'up-to-date');
  assert.equal(objectRes.latestVersion, '9.0.55-native1');
});

test('getActiveInstalledWebVersion ignores Capgo builtin v1.0 bundle and uses stamped CURRENT_WEB_VERSION', async () => {
  // Fresh APK built-in bundle ({ id: 'builtin', version: '1.0' }) must NOT mask stamped version
  const fromBuiltin = await getActiveInstalledWebVersion({
    isNativePlatform: true,
    currentWebVersion: '9.0.48-abc9999',
    getCurrentBundle: async () => ({ bundle: { id: 'builtin', version: '1.0' } }),
  });
  assert.equal(fromBuiltin, '9.0.48-abc9999');

  // Fallback to default CURRENT_WEB_VERSION when built-in bundle is active in dev/test
  const fromBuiltinDefault = await getActiveInstalledWebVersion({
    isNativePlatform: true,
    currentWebVersion: CURRENT_WEB_VERSION,
    getCurrentBundle: async () => ({ bundle: { id: 'builtin', version: '1.0' } }),
  });
  assert.equal(fromBuiltinDefault, CURRENT_WEB_VERSION);

  // Real applied OTA bundle (id !== 'builtin') must be returned verbatim
  const fromAppliedOta = await getActiveInstalledWebVersion({
    isNativePlatform: true,
    currentWebVersion: '9.0.48-abc9999',
    getCurrentBundle: async () => ({ bundle: { id: 'ota-9-0-55', version: '9.0.55-live123' } }),
  });
  assert.equal(fromAppliedOta, '9.0.55-live123');
});

test('checkForGameUpdate performs 1 automatic retry on transient failure and propagates exact HTTP status', async () => {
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
          webVersion: '9.0.56-retryok',
          nativeVersionCode: 1,
          sizeBytes: 3_000_000,
          sizeMB: '2.86',
          sha256: 'b'.repeat(64),
          bundleUrl: 'https://example.com/ota-bundle.zip',
          apkUrl: 'https://example.com/app-debug.apk',
          releasedAt: '2026-12-12T08:10:00Z',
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

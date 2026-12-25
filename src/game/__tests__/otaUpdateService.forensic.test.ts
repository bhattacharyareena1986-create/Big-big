import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyOtaUpdate,
  classifyOtaManifest,
  loadPersistedOtaState,
  normalizeGitHubRepoUrl,
  normalizeOtaVersion,
  resetOtaRuntimeMutexesForTest,
  savePendingOtaVerification,
  supersedeStaleStagedBundleIfNeeded,
  verifyPendingOtaUpdate,
  type AndroidNativeOtaBridgeInterface,
  type AndroidNativeOtaEventDetail,
  type OtaManifest,
} from '../otaUpdateService';

function createMemoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => (map.has(k) ? map.get(k)! : null),
    setItem: (k: string, v: string) => {
      map.set(k, String(v));
    },
    removeItem: (k: string) => {
      map.delete(k);
    },
    clear: () => map.clear(),
    key: (i: number) => Array.from(map.keys())[i] ?? null,
    get length() {
      return map.size;
    },
  };
}

function makeManifest(overrides: Partial<OtaManifest> = {}): OtaManifest {
  const directBundleUrl =
    'https://github.com/bhattacharyareena1986-create/big-big/releases/download/debug-apk-build-200-1/throne-of-immortals-ota.zip';
  const apkUrl =
    'https://github.com/bhattacharyareena1986-create/big-big/releases/download/debug-apk-build-200-1/app-debug.apk';
  return {
    version: '9.0.200-abc1234',
    webVersion: '9.0.200-abc1234',
    tag: 'debug-apk-build-200-1',
    commitSha: 'abc1234',
    buildNumber: 200,
    minNativeBuildCode: 1,
    nativeBuildCode: 1,
    nativeVersionCode: 1,
    minNativeVersion: '1.0',
    assetName: 'throne-of-immortals-ota.zip',
    bundleFile: 'throne-of-immortals-ota.zip',
    directBundleUrl,
    latestBundleUrl:
      'https://github.com/bhattacharyareena1986-create/big-big/releases/latest/download/throne-of-immortals-ota.zip',
    bundleUrl: directBundleUrl,
    apkDownloadUrl: apkUrl,
    apkUrl,
    sizeBytes: 12_345_678,
    sizeMB: '11.8',
    sha256: 'a'.repeat(64),
    publishedAt: '2026-12-19T00:00:00Z',
    releasedAt: '2026-12-19T00:00:00Z',
    changelog: ['Fixed OTA dual-engine race conditions'],
    history: [
      {
        version: '9.0.200-abc1234',
        commitSha: 'abc1234',
        buildNumber: 200,
        releasedAt: '2026-12-19T00:00:00Z',
        changelog: ['Build 200 fix'],
      },
      {
        version: '9.0.199-def5678',
        commitSha: 'def5678',
        buildNumber: 199,
        releasedAt: '2026-12-18T00:00:00Z',
        changelog: ['Build 199 fix'],
      },
    ],
    ...overrides,
  };
}

function installGlobalStorage() {
  resetOtaRuntimeMutexesForTest();
  const storage = createMemoryStorage();
  (globalThis as unknown as { localStorage: Storage }).localStorage = storage as unknown as Storage;
  return storage;
}

test('FORENSIC 1: Capgo success clears native override BEFORE set() and does NOT prematurely call recordOtaApplySuccess', async () => {
  installGlobalStorage();
  const callOrder: string[] = [];
  const manifest = makeManifest();

  const mockNative: AndroidNativeOtaBridgeInterface = {
    isAvailable: () => true,
    getStatusJson: () => '{}',
    notifyAppReady: () => true,
    rollbackToBuiltin: () => true,
    clearActiveOverride: () => {
      callOrder.push('clearActiveOverride');
      return true;
    },
    clearPendingBundleOnly: () => true,
    startUpdate: () => true,
  };

  await applyOtaUpdate(manifest, () => {}, {
    isNativePlatformOverride: true,
    skipReload: true,
    enableHeadProbe: false,
    addListenerImpl: async () => ({ remove: async () => {} }),
    downloadFn: async () => {
      callOrder.push('download');
      return { id: 'capgo-200', version: manifest.version };
    },
    setBundleFn: async () => {
      callOrder.push('set');
    },
    nativeOtaBridge: mockNative,
  });

  assert.deepEqual(callOrder, ['download', 'clearActiveOverride', 'set']);
  const persisted = loadPersistedOtaState();
  assert.notEqual(
    persisted.installedWebVersion,
    manifest.version,
    'Must NOT prematurely mark installedWebVersion before verified boot',
  );
  assert.notEqual(persisted.activeMode, 'OTA LIVE');
});

test('FORENSIC 2: Capgo failure resets stale non-builtin Capgo bundle and hands off cleanly to AndroidNativeOTA', async () => {
  installGlobalStorage();
  const manifest = makeManifest();
  let resetCalled = 0;
  let listener: ((detail: AndroidNativeOtaEventDetail) => void) | null = null;
  const phases: string[] = [];

  const mockNative: AndroidNativeOtaBridgeInterface = {
    isAvailable: () => true,
    getStatusJson: () => '{}',
    notifyAppReady: () => true,
    rollbackToBuiltin: () => true,
    clearActiveOverride: () => true,
    clearPendingBundleOnly: () => true,
    startUpdate: () => true,
    downloadAndApply: () => {
      setTimeout(() => {
        listener?.({ type: 'progress', phase: 'downloading', percent: 45, message: 'Downloading... 45%' });
        listener?.({ type: 'applying', phase: 'applying', percent: 97, message: 'Installing Bundle...' });
        listener?.({ type: 'restarting', phase: 'restarting', percent: 100, message: 'Restarting...' });
      }, 5);
      return true;
    },
  };

  await applyOtaUpdate(
    manifest,
    (p) => phases.push(`${p.phase}:${p.percent}`),
    {
      isNativePlatformOverride: true,
      skipReload: true,
      enableHeadProbe: false,
      addListenerImpl: async () => ({ remove: async () => {} }),
      getCurrentBundleFn: async () => ({ bundle: { id: 'old-capgo-198', version: '9.0.198-old' } }),
      resetBundleFn: async () => {
        resetCalled += 1;
      },
      downloadFn: async () => {
        throw new Error('Capgo transient timeout');
      },
      nativeOtaBridge: mockNative,
      addNativeOtaEventListener: (fn) => {
        listener = fn;
        return () => {
          listener = null;
        };
      },
    },
  );

  assert.equal(resetCalled, 1, 'Stale non-builtin Capgo bundle must be reset before Engine 2 takes over');
  assert.ok(phases.some((p) => p === 'downloading:45'));
  assert.ok(phases.some((p) => p === 'restarting:100'));
  assert.notEqual(loadPersistedOtaState().installedWebVersion, manifest.version);
});

test('FORENSIC 3: supersedeStaleStagedBundleIfNeeded calls clearPendingBundleOnly and NEVER clearActiveOverride', async () => {
  installGlobalStorage();
  let pendingCleared = 0;
  let activeCleared = 0;

  const mockNative: AndroidNativeOtaBridgeInterface = {
    isAvailable: () => true,
    getStatusJson: () =>
      JSON.stringify({
        available: true,
        engine: 'AndroidNativeOTA',
        active: true,
        activeBundleId: 'native_198',
        activeVersion: '9.0.198-active',
        pendingVersion: '9.0.199-oldpending',
        bootVerified: true,
        bootAttempts: 0,
        lastRollbackReason: '',
        updating: false,
      }),
    notifyAppReady: () => true,
    rollbackToBuiltin: () => true,
    clearActiveOverride: () => {
      activeCleared += 1;
      return true;
    },
    clearPendingBundleOnly: () => {
      pendingCleared += 1;
      return true;
    },
    startUpdate: () => true,
  };

  const res = await supersedeStaleStagedBundleIfNeeded(makeManifest(), {
    getCurrentBundleFn: async () => ({ bundle: { id: 'builtin', version: 'builtin' } }),
    listBundlesFn: async () => ({ bundles: [] }),
    deleteBundleFn: async () => {},
    nativeOtaBridge: mockNative,
  });

  assert.equal(res.superseded, true);
  assert.equal(res.discardedNativePending, true);
  assert.equal(pendingCleared, 1);
  assert.equal(activeCleared, 0);
});

test('FORENSIC 4: classifyOtaManifest blocks downgrades, ignores same-SHA, and computes cumulative rollup', () => {
  installGlobalStorage();
  const manifest = makeManifest({ version: '9.0.200-abc1234', webVersion: '9.0.200-abc1234', buildNumber: 200, commitSha: 'abc1234' });

  const downgradeRes = classifyOtaManifest(
    manifest,
    '9.0.205-newer99',
    1,
    [],
    '2026-12-19T00:00:00Z',
    { installedMode: 'OTA LIVE', installedSha: '9999999', installedBuildNumber: 205 },
  );
  assert.equal(downgradeRes.status, 'up-to-date');

  const sameShaRes = classifyOtaManifest(
    manifest,
    '9.0.199-abc1234',
    1,
    [],
    '2026-12-19T00:00:00Z',
    { installedMode: 'OTA LIVE', installedSha: 'abc1234', installedBuildNumber: 199 },
  );
  assert.equal(sameShaRes.status, 'up-to-date');

  const rollupRes = classifyOtaManifest(
    manifest,
    '9.0.198-old0000',
    1,
    [],
    '2026-12-19T00:00:00Z',
    { installedMode: 'OTA LIVE', installedSha: '0000000', installedBuildNumber: 198 },
  );
  assert.equal(rollupRes.status, 'update-available');
  assert.equal(rollupRes.rollup?.isCumulative, true);
  assert.ok((rollupRes.rollup?.bundledUpdateCount ?? 0) >= 2);
});

test('FORENSIC 5: verifyPendingOtaUpdate records OTA LIVE ONLY on verified boot, not on rollback', () => {
  installGlobalStorage();
  savePendingOtaVerification({
    targetVersion: '9.0.200-abc1234',
    targetSha: 'abc1234',
    targetBuildNumber: 200,
    requestedAt: new Date().toISOString(),
  });

  const rollbackRes = verifyPendingOtaUpdate({
    runningVersion: '9.0.199-def5678',
    runningSha: 'def5678',
  });
  assert.equal(rollbackRes.status, 'rolled-back');
  assert.notEqual(loadPersistedOtaState().installedWebVersion, '9.0.200-abc1234');

  savePendingOtaVerification({
    targetVersion: '9.0.200-abc1234',
    targetSha: 'abc1234',
    targetBuildNumber: 200,
    requestedAt: new Date().toISOString(),
  });
  const okRes = verifyPendingOtaUpdate({
    runningVersion: '9.0.200-abc1234',
    runningSha: 'abc1234',
  });
  assert.equal(okRes.status, 'verified');
  assert.equal(loadPersistedOtaState().installedWebVersion, '9.0.200-abc1234');
  assert.equal(loadPersistedOtaState().activeMode, 'OTA LIVE');
});

test('FORENSIC 6: version normalization strips leading v and normalizeGitHubRepoUrl enforces lowercase big-big', () => {
  assert.equal(normalizeOtaVersion('v9.0.200-abc1234'), '9.0.200-abc1234');
  const forbidden = ['Big', 'big'].join('-');
  const mixedUrl = `https://github.com/bhattacharyareena1986-create/${forbidden}/releases/latest/download/throne-of-immortals-ota.zip`;
  const normalized = normalizeGitHubRepoUrl(mixedUrl);
  assert.ok(!normalized.includes(forbidden), `Mixed-case slug was not normalized: ${normalized}`);
  assert.ok(normalized.includes('bhattacharyareena1986-create/big-big'));

  const manifest = makeManifest();
  const urls: string[] = [
    manifest.directBundleUrl ?? '',
    manifest.latestBundleUrl ?? '',
    manifest.apkDownloadUrl,
  ];
  for (const url of urls) {
    assert.ok(url.startsWith('https://'));
    assert.ok(!url.includes(forbidden), `Forbidden mixed-case slug found in ${url}`);
    assert.ok(url.includes('bhattacharyareena1986-create/big-big'));
  }
});

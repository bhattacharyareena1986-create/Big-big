import assert from 'node:assert/strict';
import test from 'node:test';
import {
  evaluatePreRestartTrustGates,
  loadOtaTrustReceipt,
  parseOtaBuildProof,
  resetOtaRuntimeMutexesForTest,
  runPostBootRuntimeProofAudit,
  savePendingOtaVerification,
  type OtaBuildProof,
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

function installGlobalStorage() {
  resetOtaRuntimeMutexesForTest();
  const storage = createMemoryStorage();
  (globalThis as unknown as { localStorage: Storage }).localStorage = storage as unknown as Storage;
  return storage;
}

function makeManifest(overrides: Partial<OtaManifest> = {}): OtaManifest {
  const direct =
    'https://github.com/bhattacharyareena1986-create/big-big/releases/download/debug-apk-build-210-1/throne-of-immortals-ota.zip';
  const apk =
    'https://github.com/bhattacharyareena1986-create/big-big/releases/download/debug-apk-build-210-1/app-debug.apk';
  return {
    version: '9.0.210-abc1234',
    webVersion: '9.0.210-abc1234',
    tag: 'debug-apk-build-210-1',
    commitSha: 'abc1234',
    buildNumber: 210,
    minNativeBuildCode: 1,
    nativeBuildCode: 1,
    nativeVersionCode: 1,
    minNativeVersion: '1.0',
    assetName: 'throne-of-immortals-ota.zip',
    bundleFile: 'throne-of-immortals-ota.zip',
    directBundleUrl: direct,
    latestBundleUrl:
      'https://github.com/bhattacharyareena1986-create/big-big/releases/latest/download/throne-of-immortals-ota.zip',
    bundleUrl: direct,
    apkDownloadUrl: apk,
    apkUrl: apk,
    sizeBytes: 22_000_000,
    sizeMB: '20.98',
    sha256: 'f'.repeat(64),
    publishedAt: '2026-12-20T00:00:00Z',
    releasedAt: '2026-12-20T00:00:00Z',
    changelog: ['Trust-verified Rainbow OTA pipeline'],
    history: [],
    ...overrides,
  };
}

function makeProof(overrides: Partial<OtaBuildProof> = {}): OtaBuildProof {
  return {
    version: '9.0.210-abc1234',
    buildNumber: 210,
    gitSha: 'abc1234',
    builtAt: '2026-12-20T00:00:00Z',
    tscPassed: true,
    testsPassed: true,
    otaGuardPassed: true,
    perfGuardPassed: true,
    glbModelsBundled: 10,
    fixesIncluded: ['Trust-verified Rainbow OTA overlay'],
    ...overrides,
  };
}

test('TRUST 1: 5/5 real pre-restart gates pass -> celebrationEligible & shouldRestart true', () => {
  const manifest = makeManifest();
  const res = evaluatePreRestartTrustGates({
    manifest,
    currentBuildNumber: 209,
    downloadedBytes: manifest.sizeBytes,
    computedSha256: manifest.sha256,
    hasRootIndexHtml: true,
    hasSwJs: false,
    buildProof: makeProof(),
    requireBuildProof: true,
    slotCommitted: true,
    pendingTokenSaved: true,
  });

  assert.equal(res.allPassed, true);
  assert.equal(res.celebrationEligible, true);
  assert.equal(res.shouldRestart, true);
  assert.equal(res.failedGate, undefined);
  assert.equal(res.gates.length, 5);
  assert.ok(res.gates.every((g) => g.status === 'pass'));
});

test('TRUST 2: Any single gate failure aborts celebration & restart with exact failing gate', () => {
  const manifest = makeManifest();

  // Case A: Byte mismatch
  const badBytes = evaluatePreRestartTrustGates({
    manifest,
    currentBuildNumber: 209,
    downloadedBytes: manifest.sizeBytes - 1,
    computedSha256: manifest.sha256,
    hasRootIndexHtml: true,
    hasSwJs: false,
    buildProof: makeProof(),
    requireBuildProof: true,
    slotCommitted: true,
    pendingTokenSaved: true,
  });
  assert.equal(badBytes.allPassed, false);
  assert.equal(badBytes.celebrationEligible, false);
  assert.equal(badBytes.shouldRestart, false);
  assert.equal(badBytes.failedGate?.id, 'byte_size_parity');

  // Case B: SHA-256 mismatch
  const badSha = evaluatePreRestartTrustGates({
    manifest,
    currentBuildNumber: 209,
    downloadedBytes: manifest.sizeBytes,
    computedSha256: '0'.repeat(64),
    hasRootIndexHtml: true,
    hasSwJs: false,
    buildProof: makeProof(),
    requireBuildProof: true,
    slotCommitted: true,
    pendingTokenSaved: true,
  });
  assert.equal(badSha.allPassed, false);
  assert.equal(badSha.celebrationEligible, false);
  assert.equal(badSha.shouldRestart, false);
  assert.equal(badSha.failedGate?.id, 'sha256_integrity');

  // Case C: Forbidden sw.js or missing ota-build-proof.json
  const badProof = evaluatePreRestartTrustGates({
    manifest,
    currentBuildNumber: 209,
    downloadedBytes: manifest.sizeBytes,
    computedSha256: manifest.sha256,
    hasRootIndexHtml: true,
    hasSwJs: true,
    buildProof: null,
    requireBuildProof: true,
    slotCommitted: true,
    pendingTokenSaved: true,
  });
  assert.equal(badProof.allPassed, false);
  assert.equal(badProof.celebrationEligible, false);
  assert.equal(badProof.shouldRestart, false);
  assert.equal(badProof.failedGate?.id, 'bundle_root_proof');
});

test('TRUST 3: Monotonic build lock rejects downgrades & equal builds', () => {
  const manifest = makeManifest({ buildNumber: 200 });
  const res = evaluatePreRestartTrustGates({
    manifest,
    currentBuildNumber: 205,
    downloadedBytes: manifest.sizeBytes,
    computedSha256: manifest.sha256,
    hasRootIndexHtml: true,
    hasSwJs: false,
    buildProof: makeProof({ buildNumber: 200 }),
    requireBuildProof: true,
    slotCommitted: true,
    pendingTokenSaved: true,
  });
  assert.equal(res.allPassed, false);
  assert.equal(res.failedGate?.id, 'manifest_schema');
});

test('TRUST 4: Post-boot crypto match invokes confirmBundleReadyFn() and persists receipt', async () => {
  installGlobalStorage();
  savePendingOtaVerification({
    targetVersion: '9.0.210-abc1234',
    targetSha: 'abc1234',
    targetBuildNumber: 210,
    expectedSha256: 'f'.repeat(64),
    previousVersion: '9.0.209-old0000',
    requestedAt: '2026-12-20T00:00:00Z',
  });

  let confirmed = 0;
  let rolledBack = 0;
  const audit = await runPostBootRuntimeProofAudit({
    runningVersion: '9.0.210-abc1234',
    runningSha: 'abc1234',
    runningBuildNumber: 210,
    firstFrameRendered: true,
    safeUiModeActive: false,
    ultraLegendPresetPresent: true,
    ownerPasscodeIntact: true,
    continueHandlerBound: true,
    fetchBuildProofFn: async () => makeProof(),
    requireBuildProof: true,
    confirmBundleReadyFn: () => {
      confirmed += 1;
      return true;
    },
    rollbackFn: () => {
      rolledBack += 1;
      return true;
    },
  });

  assert.equal(audit.status, 'verified');
  assert.equal(audit.allPassed, true);
  assert.equal(confirmed, 1);
  assert.equal(rolledBack, 0);
  assert.ok(audit.bannerMessage.includes('Build #210 Verified Live'));
  const receipt = loadOtaTrustReceipt();
  assert.equal(receipt?.buildNumber, 210);
  assert.equal(receipt?.proofLoaded, true);
  assert.equal(receipt?.buildProof?.glbModelsBundled, 10);
});

test('TRUST 5: Post-boot SHA/version mismatch triggers auto-rollback and skips confirmBundleReadyFn()', async () => {
  installGlobalStorage();
  savePendingOtaVerification({
    targetVersion: '9.0.210-abc1234',
    targetSha: 'abc1234',
    targetBuildNumber: 210,
    requestedAt: '2026-12-20T00:00:00Z',
  });

  let confirmed = 0;
  let rolledBack = 0;
  const audit = await runPostBootRuntimeProofAudit({
    runningVersion: '9.0.208-old9999',
    runningSha: 'old9999',
    runningBuildNumber: 208,
    firstFrameRendered: true,
    safeUiModeActive: false,
    ultraLegendPresetPresent: true,
    ownerPasscodeIntact: true,
    continueHandlerBound: true,
    fetchBuildProofFn: async () => null,
    requireBuildProof: false,
    confirmBundleReadyFn: () => {
      confirmed += 1;
      return true;
    },
    rollbackFn: () => {
      rolledBack += 1;
      return true;
    },
  });

  assert.equal(audit.status, 'rolled-back');
  assert.equal(audit.allPassed, false);
  assert.equal(audit.rolledBack, true);
  assert.equal(confirmed, 0);
  assert.equal(rolledBack, 1);
  assert.ok(audit.bannerMessage.includes('AUTO-ROLLED BACK'));
  assert.equal(parseOtaBuildProof({ version: '' }), null);
});

import assert from 'node:assert/strict';
import test from 'node:test';
import {
  AGENT_21_SUPREME_CONTROLLER,
  classifyOtaError,
  deriveFiveCoreGatesFrom20Layers,
  getOtaOrchestratorSnapshot,
  hasZipMagicHeader,
  issueGreenTickCertificate,
  looksLikeHtmlIntercept,
  orchestrate20LayerOtaVerification,
  OTA_EXECUTION_SQUAD_AGENTS,
  OTA_FORENSIC_VERIFIER_AGENTS,
  reconcileStagedBundleOnResume,
  resetOtaOrchestratorState,
  validateGreenTickCertificate,
  verifyPostBoot20LayerProof,
  type Ota20LayerVerificationInput,
} from '../otaVerificationOrchestrator';
import { parseOtaBuildProof, type OtaManifest } from '../otaUpdateService';

const VALID_SHA = 'a'.repeat(64);
const VALID_INDEX_SHA = 'b'.repeat(64);

function makeValidManifest(overrides: Partial<OtaManifest> = {}): OtaManifest {
  const direct =
    'https://github.com/bhattacharyareena1986-create/big-big/releases/download/debug-apk-build-220-1/throne-of-immortals-ota.zip';
  const apk =
    'https://github.com/bhattacharyareena1986-create/big-big/releases/download/debug-apk-build-220-1/app-debug.apk';
  return {
    version: '9.0.220-deadbee',
    webVersion: '9.0.220-deadbee',
    tag: 'debug-apk-build-220-1',
    commitSha: 'deadbee',
    buildNumber: 220,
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
    sizeBytes: 22_171_668,
    sizeMB: '21.14',
    sha256: VALID_SHA,
    publishedAt: '2026-12-21T00:00:00Z',
    releasedAt: '2026-12-21T00:00:00Z',
    changelog: ['20-Layer Cryptographic Rainbow OTA'],
    history: [],
    ...overrides,
  };
}

function makeValidProofV2(overrides: Record<string, unknown> = {}) {
  return {
    schemaVersion: 2,
    version: '9.0.220-deadbee',
    buildNumber: 220,
    minNativeVersionCode: 1,
    gitSha: 'deadbeef'.repeat(5),
    builtAt: '2026-12-21T00:00:00Z',
    bundleSizeBytes: 24_000_000,
    fileCount: 43,
    entryPoint: 'index.html',
    criticalFiles: [
      { path: 'index.html', sha256: VALID_INDEX_SHA, sizeBytes: 7012 },
    ],
    glbModelsBundled: 10,
    ciGates: {
      typecheckPassed: true,
      unitTestsPassed: true,
      otaGuardPassed: true,
      perfGuardPassed: true,
    },
    fixesIncluded: ['20-Layer orchestrator & schema v2 build proof'],
    ...overrides,
  };
}

function makeBaseInput(overrides: Partial<Ota20LayerVerificationInput> = {}): Ota20LayerVerificationInput {
  const manifest = makeValidManifest();
  return {
    manifest,
    currentBuildNumber: 219,
    installedNativeVersionCode: 1,
    downloadedBytes: manifest.sizeBytes,
    computedSha256: VALID_SHA,
    bundleEntries: ['index.html', 'assets/index.js', 'ota-build-proof.json'],
    hasRootIndexHtml: true,
    hasSwJs: false,
    buildProof: makeValidProofV2(),
    requireBuildProof: true,
    verifiedCriticalFiles: [
      { path: 'index.html', sha256: VALID_INDEX_SHA, sizeBytes: 7012 },
    ],
    slotCommitted: true,
    pendingTokenSaved: true,
    saveDataIsolated: true,
    ownerPasscodeIntact: true,
    ultraLegendPresetPresent: true,
    safeUiRecoveryPresent: true,
    ...overrides,
  };
}

test('20-LAYER 1: All 20 layers pass asynchronously with zero fake timers & Agent 21 approves', async () => {
  const t0 = Date.now();
  const updates: number[] = [];
  const snap = await orchestrate20LayerOtaVerification(makeBaseInput(), (s) => {
    updates.push(s.passedCount);
  });
  const elapsed = Date.now() - t0;

  assert.equal(OTA_EXECUTION_SQUAD_AGENTS.length, 10);
  assert.equal(OTA_FORENSIC_VERIFIER_AGENTS.length, 10);
  assert.equal(AGENT_21_SUPREME_CONTROLLER.id, 'A21');
  assert.equal(snap.totalLayers, 20);
  assert.equal(snap.passedCount, 20);
  assert.equal(snap.failedCount, 0);
  assert.equal(snap.allPassed, true);
  assert.equal(snap.agent21Vetoed, false);
  assert.equal(snap.vetoedByLayer, undefined);
  assert.equal(snap.celebrationEligible, true);
  assert.equal(snap.shouldRestart, true);
  assert.equal(snap.rollbackRequired, false);
  assert.equal(validateGreenTickCertificate(snap.greenTickCertificate), true);
  assert.equal(updates.length, 20);
  assert.ok(elapsed < 1000, `Expected real zero-fake-timer execution < 1000ms, got ${elapsed}ms`);

  const gates5 = deriveFiveCoreGatesFrom20Layers(snap);
  assert.equal(gates5.length, 5);
  assert.ok(gates5.every((g) => g.status === 'pass'));
});

test('20-LAYER 2: Agent 21 vetoes immediately on mixed-case slug (L01), byte mismatch (L07), or SHA mismatch (L08)', async () => {
  const forbidden = ['Big', 'big'].join('-');
  const badSlug = await orchestrate20LayerOtaVerification(
    makeBaseInput({
      manifest: makeValidManifest({
        directBundleUrl: `https://github.com/bhattacharyareena1986-create/${forbidden}/releases/download/tag/throne-of-immortals-ota.zip`,
      }),
    }),
  );
  assert.equal(badSlug.agent21Vetoed, true);
  assert.equal(badSlug.vetoedByLayer?.id, 'L01');
  assert.equal(badSlug.celebrationEligible, false);
  assert.equal(badSlug.shouldRestart, false);
  assert.equal(badSlug.rollbackRequired, true);
  assert.equal(badSlug.greenTickCertificate, null);

  const badBytes = await orchestrate20LayerOtaVerification(
    makeBaseInput({ downloadedBytes: 100 }),
  );
  assert.equal(badBytes.agent21Vetoed, true);
  assert.equal(badBytes.vetoedByLayer?.id, 'L07');

  const badSha = await orchestrate20LayerOtaVerification(
    makeBaseInput({ computedSha256: 'c'.repeat(64) }),
  );
  assert.equal(badSha.agent21Vetoed, true);
  assert.equal(badSha.vetoedByLayer?.id, 'L08');
});

test('20-LAYER 3: Agent 21 vetoes nested dist/, sw.js, failed CI gate, or tampered criticalFiles SHA-256', async () => {
  const nested = await orchestrate20LayerOtaVerification(
    makeBaseInput({ bundleEntries: ['dist/index.html'] }),
  );
  assert.equal(nested.agent21Vetoed, true);
  assert.ok(nested.layers.find((l) => l.id === 'L10')?.status === 'fail');

  const withSw = await orchestrate20LayerOtaVerification(
    makeBaseInput({ bundleEntries: ['index.html', 'sw.js'], hasSwJs: true }),
  );
  assert.equal(withSw.agent21Vetoed, true);
  assert.equal(withSw.vetoedByLayer?.id, 'L11');

  const badCi = await orchestrate20LayerOtaVerification(
    makeBaseInput({
      buildProof: makeValidProofV2({
        ciGates: {
          typecheckPassed: true,
          unitTestsPassed: false,
          otaGuardPassed: true,
          perfGuardPassed: true,
        },
      }),
    }),
  );
  assert.equal(badCi.agent21Vetoed, true);
  assert.equal(badCi.vetoedByLayer?.id, 'L13');

  const tamperedFile = await orchestrate20LayerOtaVerification(
    makeBaseInput({
      verifiedCriticalFiles: [
        { path: 'index.html', sha256: '0'.repeat(64), sizeBytes: 7012 },
      ],
    }),
  );
  assert.equal(tamperedFile.agent21Vetoed, true);
  assert.equal(tamperedFile.vetoedByLayer?.id, 'L14');
});

test('20-LAYER 4: Agent 21 vetoes any DO-NOT-BREAK lock violation (L18 save isolation, L19 Owner Lock, L20 Safe UI)', async () => {
  const badSave = await orchestrate20LayerOtaVerification(
    makeBaseInput({ saveDataIsolated: false }),
  );
  assert.equal(badSave.agent21Vetoed, true);
  assert.equal(badSave.vetoedByLayer?.id, 'L18');

  const badOwner = await orchestrate20LayerOtaVerification(
    makeBaseInput({ ownerPasscodeIntact: false }),
  );
  assert.equal(badOwner.agent21Vetoed, true);
  assert.equal(badOwner.vetoedByLayer?.id, 'L19');

  const badPreset = await orchestrate20LayerOtaVerification(
    makeBaseInput({ ultraLegendPresetPresent: false }),
  );
  assert.equal(badPreset.agent21Vetoed, true);
  assert.equal(badPreset.vetoedByLayer?.id, 'L20');
});

test('20-LAYER 5: parseOtaBuildProof parses schemaVersion 2 with 40-char gitSha, ciGates, and criticalFiles', () => {
  const parsed = parseOtaBuildProof(makeValidProofV2());
  assert.ok(parsed);
  assert.equal(parsed.schemaVersion, 2);
  assert.equal(parsed.gitSha.length, 40);
  assert.equal(parsed.entryPoint, 'index.html');
  assert.equal(parsed.criticalFiles?.length, 1);
  assert.equal(parsed.ciGates?.unitTestsPassed, true);
  assert.equal(parsed.tscPassed, true);
});

test('20-LAYER 6: GreenTickCertificate rejects partial, uncommitted, or tampered certificates', () => {
  assert.equal(
    issueGreenTickCertificate({
      allHardGatesPassed: true,
      manifestSha256: VALID_SHA,
      computedSha256: VALID_SHA,
      stagedIndexHtmlExists: true,
      stagedProofJsonValid: true,
      nativePointerCommitted: false,
      pendingVerificationTokenSaved: true,
      targetVersion: '9.0.220-deadbee',
      targetBuildNumber: 220,
      targetSha: 'deadbee',
    }),
    null,
  );
  assert.equal(
    issueGreenTickCertificate({
      allHardGatesPassed: true,
      manifestSha256: VALID_SHA,
      computedSha256: 'c'.repeat(64),
      stagedIndexHtmlExists: true,
      stagedProofJsonValid: true,
      nativePointerCommitted: true,
      pendingVerificationTokenSaved: true,
      targetVersion: '9.0.220-deadbee',
      targetBuildNumber: 220,
      targetSha: 'deadbee',
    }),
    null,
  );
  const valid = issueGreenTickCertificate({
    allHardGatesPassed: true,
    manifestSha256: VALID_SHA,
    computedSha256: VALID_SHA,
    stagedIndexHtmlExists: true,
    stagedProofJsonValid: true,
    nativePointerCommitted: true,
    pendingVerificationTokenSaved: true,
    targetVersion: '9.0.220-deadbee',
    targetBuildNumber: 220,
    targetSha: 'deadbee',
  });
  assert.ok(valid);
  assert.equal(validateGreenTickCertificate(valid), true);
  assert.equal(validateGreenTickCertificate({ ...valid, targetBuildNumber: 999 }), false);
  assert.equal(validateGreenTickCertificate(null), false);
});

test('20-LAYER 7: 3-Tier Error Classifier never shows Red Cross on transient network or recoverable env errors', () => {
  assert.equal(hasZipMagicHeader(new Uint8Array([0x50, 0x4b, 0x03, 0x04])), true);
  assert.equal(hasZipMagicHeader(new Uint8Array([0x3c, 0x21, 0x44, 0x4f])), false);
  assert.equal(looksLikeHtmlIntercept('<!DOCTYPE html><html>captive</html>'), true);

  const tier1Net = classifyOtaError({ httpStatus: 503, message: 'HTTP 503 Service Unavailable' });
  assert.equal(tier1Net.tier, 'TRANSIENT_NETWORK_RETRYABLE');
  assert.equal(tier1Net.showRedCross, false);
  assert.equal(tier1Net.headline, 'NETWORK INTERRUPTED — TAP TO RETRY');

  const tier1Html = classifyOtaError({
    httpStatus: 200,
    contentType: 'text/html',
    responsePreview: '<!DOCTYPE html><html>VPN block</html>',
    hasZipMagic: false,
  });
  assert.equal(tier1Html.tier, 'TRANSIENT_NETWORK_RETRYABLE');
  assert.equal(tier1Html.showRedCross, false);

  const tier2Storage = classifyOtaError('ENOSPC: no space left on device');
  assert.equal(tier2Storage.tier, 'LOCAL_ENV_RECOVERABLE');
  assert.equal(tier2Storage.showRedCross, false);

  const tier2Subtle = classifyOtaError({ isCryptoSubtleMissing: true, message: 'crypto.subtle missing' });
  assert.equal(tier2Subtle.tier, 'LOCAL_ENV_RECOVERABLE');
  assert.equal(tier2Subtle.showRedCross, false);

  const tier2Clock = classifyOtaError({ isClockSkewOnly: true, message: 'clock skew detected' });
  assert.equal(tier2Clock.tier, 'LOCAL_ENV_RECOVERABLE');
  assert.equal(tier2Clock.showRedCross, false);

  const tier3Sha = classifyOtaError({ failedLayerId: 'L08', message: 'SHA-256 mismatch' });
  assert.equal(tier3Sha.tier, 'HARD_CRYPTO_VETO');
  assert.equal(tier3Sha.showRedCross, true);

  const tier3Slip = classifyOtaError('Zip-Slip path traversal rejected: ../escape.txt');
  assert.equal(tier3Slip.tier, 'HARD_CRYPTO_VETO');
  assert.equal(tier3Slip.showRedCross, true);
});

test('20-LAYER 8: Resume reconciliation restores GreenTickCertificate & post-boot L13-L20 emits VERIFIED LIVE badge', () => {
  resetOtaOrchestratorState();
  const next = reconcileStagedBundleOnResume(
    {
      hasStaged: true,
      pendingVersion: '9.0.220-deadbee',
      pendingSha256: VALID_SHA,
      pendingIndexExists: true,
      pendingProofValid: true,
    },
    {
      targetBuildNumber: 220,
      targetSha: 'deadbee',
      expectedSha256: VALID_SHA,
      pendingTokenSaved: true,
    },
  );
  assert.equal(next.stage, 'celebration');
  assert.equal(validateGreenTickCertificate(next.greenTickCertificate), true);
  assert.equal(getOtaOrchestratorSnapshot().stage, 'celebration');
  resetOtaOrchestratorState();

  const postBoot = verifyPostBoot20LayerProof({
    oldBuildNumber: 219,
    newBuildNumber: 220,
    oldGitSha: '1111111',
    newGitSha: 'deadbee',
    proofJsonLoaded: true,
    bootVerified: true,
    zeroRollbackConfirmed: true,
    coreShellMounted: true,
    saveDataIntact: true,
    ownerLockIntact: true,
  });
  assert.equal(postBoot.allPassed, true);
  assert.equal(postBoot.verifiedLiveBadge, 'VERIFIED LIVE ON DEVICE (20/20)');
  assert.equal(postBoot.checks.length, 8);
});

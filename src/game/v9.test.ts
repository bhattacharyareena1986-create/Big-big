import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_ONLINE_RUNTIME_CONFIG,
  getCallableFunctionUrl,
  getFirebasePublicConfig,
  getFirestoreDocumentUrl,
  isFirebaseClientConfigured,
  isValidFirebaseConfig,
  loadRuntimeConfig,
  ONLINE_CONFIG_STORAGE_KEY,
  requestFirebase,
  resetRuntimeConfigToOffline,
  resolveOnlineConnectionStatus,
  saveRuntimeConfig,
  testFirebaseConnection,
  validateFirebaseRuntimeConfig,
} from '../firebase/firebaseClient';
import {
  extractAudioBase64FromInteractionsPayload,
  GEMINI_TTS_KEY_STORAGE_KEY,
  selectVoiceWithFallback,
  splitUtteranceIntoSafeChunks,
} from './bengaliVoice';
import {
  buildBackupSaveCopy,
  compareVersionedSaveEnvelopes,
  computeSaveContentHash,
  enqueueLocalSaveToOutbox,
  validateCloudSaveEnvelope,
  wrapSaveWithMetadata,
} from './cloudSaveService';
import {
  ATTACHED_ASSETS,
  DEFAULT_CUSTOMIZATION,
  ENEMY_FACTION_META,
  getCharacterPortrait,
  WEAPON_SHEET_META,
  WEAPON_TEMPLATES,
  WORLD_LANDMARKS,
} from './data';
import {
  buildDefaultDlcManifest,
  computeSha256Hex,
  validateDlcManifestEntry,
  verifyDownloadedPayloadIntegrity,
} from './dlcService';
import { onlineService, validateLeaderboardSubmission } from './onlineService';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as THREE from 'three';
import {
  computeSha256Hex as computeAssetSha256Hex,
  formatMegabytes,
  isValidHdPackBaseUrl,
  normalizeHdAssetPath,
  validateGltfSkeleton,
  validateHdManifest,
  verifyBufferSha256,
} from './assetPipeline';
import { computeHelicopterRotorDynamics, computeHelicopterScriptedPose } from './helicopter';
import { computeBlinkClosure } from './models';
import {
  CANONICAL_LANDMARKS,
  computeAlpineTerrainLayerWeights,
  getTerrainHeightAt,
  getTerrainNormalAt,
  isPlayableRoute,
} from './terrain';
import { getWaterRegionAt, getWaterStateAt, isOnRiverBridge } from './water';
import {
  computeBuoyantSwimHeight,
  computeEnemyDirectionalFlinch,
  computeExplosionShakeIntensity,
  computeSlopeSpeedMultiplier,
  computeSniperBallisticDrop,
  groundHeightAt,
  stepGrenadeBallisticBounce,
  stepWeaponSpringInertia,
  WATER_LEVEL,
} from './rules';
import { detectHardwareProfile, GRAPHICS_PRESET_LABELS } from './shaders';
import type { SaveSlotData } from './types';

function makeSampleSave(overrides: Partial<SaveSlotData> = {}): SaveSlotData {
  return {
    schemaVersion: 2,
    slotId: 'autosave',
    savedAt: '2026-12-07T04:00:00.000Z',
    missionId: 'm2_supply',
    missionTitle: 'ACT II: SILENT DEPOT',
    checkpointName: 'Ridge Camp',
    playerX: 12,
    playerZ: 24,
    hp: 90,
    lives: 3,
    credits: 500,
    score: 1800,
    kills: 8,
    intelIds: ['intel_1'],
    completedMissions: ['m1_ashes'],
    storyFlags: ['mira_trusted'],
    dialogueChoices: {},
    squadTrust: { mira: 72, viper: 55, viktor: 48 },
    squadRecruited: { mira: true, viper: true, viktor: true },
    kodaBondXp: 40,
    kodaHunger: 85,
    customization: DEFAULT_CUSTOMIZATION,
    unlockedEndings: [],
    campaignCompleted: false,
    newGamePlus: false,
    timeOfDay: 11.5,
    ...overrides,
  };
}

test('V9 Zero-Config Runtime FirebaseClient: toi_online_config_v1 default offline state, strict URL validator, and central network gate', async () => {
  // In-memory localStorage mock for Node test runner
  const store = new Map<string, string>();
  const prevStorage = (globalThis as unknown as { localStorage?: Storage }).localStorage;
  (globalThis as unknown as { localStorage: Storage }).localStorage = {
    get length() {
      return store.size;
    },
    clear: () => store.clear(),
    getItem: (k: string) => store.get(k) ?? null,
    key: (i: number) => Array.from(store.keys())[i] ?? null,
    removeItem: (k: string) => {
      store.delete(k);
    },
    setItem: (k: string, v: string) => {
      store.set(k, String(v));
    },
  };

  try {
    // 1. Default runtime config is { enabled: false, projectId: "", databaseUrl: "" }
    const defaultCfg = loadRuntimeConfig();
    assert.deepEqual(defaultCfg, DEFAULT_ONLINE_RUNTIME_CONFIG);
    assert.equal(isFirebaseClientConfigured(getFirebasePublicConfig()), false);
    assert.equal(resolveOnlineConnectionStatus(null), 'OFFLINE_MODE');
    assert.equal(getCallableFunctionUrl('requestKavachGuidance'), null);
    assert.equal(getFirestoreDocumentUrl('users/u1/saves/autosave'), null);

    // 2. Corrupted JSON falls back safely to default offline mode
    store.set(ONLINE_CONFIG_STORAGE_KEY, '{corrupted_json!!');
    assert.deepEqual(loadRuntimeConfig(), DEFAULT_ONLINE_RUNTIME_CONFIG);
    store.set(ONLINE_CONFIG_STORAGE_KEY, JSON.stringify(['wrong', 'array', 'type']));
    assert.deepEqual(loadRuntimeConfig(), DEFAULT_ONLINE_RUNTIME_CONFIG);

    // 3. Strict URL validator rejects deceptive hostnames, HTTP, credentials, query/hash, subpaths
    assert.equal(
      isValidFirebaseConfig({
        enabled: true,
        projectId: 'throne-demo',
        databaseUrl: 'https://throne-demo-default-rtdb.firebaseio.com',
      }),
      true,
    );
    assert.equal(
      isValidFirebaseConfig({
        enabled: true,
        projectId: 'throne-demo',
        databaseUrl: 'https://throne-demo-default-rtdb.asia-southeast1.firebasedatabase.app/',
      }),
      true,
    );
    // Disabled config returns false for isValidFirebaseConfig
    assert.equal(
      isValidFirebaseConfig({
        enabled: false,
        projectId: 'throne-demo',
        databaseUrl: 'https://throne-demo-default-rtdb.firebaseio.com',
      }),
      false,
    );
    // Reject HTTP
    assert.equal(
      isValidFirebaseConfig({
        enabled: true,
        projectId: 'throne-demo',
        databaseUrl: 'http://throne-demo-default-rtdb.firebaseio.com',
      }),
      false,
    );
    // Reject deceptive suffix domains
    assert.equal(
      isValidFirebaseConfig({
        enabled: true,
        projectId: 'throne-demo',
        databaseUrl: 'https://attackerfirebaseio.com',
      }),
      false,
    );
    assert.equal(
      isValidFirebaseConfig({
        enabled: true,
        projectId: 'throne-demo',
        databaseUrl: 'https://example.firebaseio.com.attacker.com',
      }),
      false,
    );
    assert.equal(
      isValidFirebaseConfig({
        enabled: true,
        projectId: 'throne-demo',
        databaseUrl: 'https://fake.firebasedatabase.app.attacker.net',
      }),
      false,
    );
    // Reject embedded credentials
    assert.equal(
      isValidFirebaseConfig({
        enabled: true,
        projectId: 'throne-demo',
        databaseUrl: 'https://user:pass@throne-demo.firebaseio.com',
      }),
      false,
    );
    // Reject query parameters & fragments & non-empty subpaths
    assert.equal(
      isValidFirebaseConfig({
        enabled: true,
        projectId: 'throne-demo',
        databaseUrl: 'https://throne-demo.firebaseio.com?auth=secret',
      }),
      false,
    );
    assert.equal(
      isValidFirebaseConfig({
        enabled: true,
        projectId: 'throne-demo',
        databaseUrl: 'https://throne-demo.firebaseio.com#frag',
      }),
      false,
    );
    assert.equal(
      isValidFirebaseConfig({
        enabled: true,
        projectId: 'throne-demo',
        databaseUrl: 'https://throne-demo.firebaseio.com/custom/subpath',
      }),
      false,
    );

    // 4. Saving valid runtime config persists normalized URL under toi_online_config_v1
    const savedRes = saveRuntimeConfig({
      enabled: true,
      projectId: '  Throne-Demo-01 ',
      databaseUrl: 'https://throne-demo-01-default-rtdb.firebaseio.com/',
    });
    assert.equal(savedRes.validation.valid, true);
    assert.equal(savedRes.saved.projectId, 'throne-demo-01');
    assert.equal(savedRes.saved.databaseUrl, 'https://throne-demo-01-default-rtdb.firebaseio.com');
    assert.deepEqual(
      JSON.parse(store.get(ONLINE_CONFIG_STORAGE_KEY) ?? '{}'),
      savedRes.saved,
    );

    // 5. Central network gate blocks calls when disabled/invalid without invoking fetch
    let fetchCalls = 0;
    const prevFetch = globalThis.fetch;
    globalThis.fetch = (async () => {
      fetchCalls += 1;
      return new Response(JSON.stringify({ status: 'ok' }), { status: 200 });
    }) as typeof fetch;

    try {
      const blockedOffline = await requestFirebase('/toi_meta/health.json', {}, {
        enabled: false,
        projectId: 'throne-demo-01',
        databaseUrl: 'https://throne-demo-01-default-rtdb.firebaseio.com',
      });
      assert.equal(blockedOffline.ok, false);
      assert.equal(blockedOffline.status, 'OFFLINE_MODE');
      assert.equal(fetchCalls, 0, 'Must never call fetch when enabled === false');

      const blockedInvalid = await requestFirebase('/toi_meta/health.json', {}, {
        enabled: true,
        projectId: 'throne-demo-01',
        databaseUrl: 'https://attackerfirebaseio.com',
      });
      assert.equal(blockedInvalid.ok, false);
      assert.equal(blockedInvalid.status, 'INVALID_CONFIGURATION');
      assert.equal(fetchCalls, 0, 'Must never call fetch when databaseUrl is invalid');

      // 6. Connection test handles 200 reachable and 401/403 permission denied cleanly
      const prevNavigator = globalThis.navigator;
      Object.defineProperty(globalThis, 'navigator', {
        value: { onLine: true },
        configurable: true,
      });

      const okConn = await testFirebaseConnection(savedRes.saved);
      assert.equal(okConn.ok, true);
      assert.equal(okConn.status, 'DATABASE_REACHABLE');
      assert.equal(fetchCalls, 1);

      globalThis.fetch = (async () => new Response('Permission denied', { status: 401 })) as typeof fetch;
      const deniedConn = await testFirebaseConnection(savedRes.saved);
      assert.equal(deniedConn.ok, false);
      assert.equal(deniedConn.status, 'PERMISSION_DENIED');

      // 7. Reset to offline mode resets toi_online_config_v1 while preserving local profile/achievements
      onlineService.recordGameplayEvent({ type: 'kill', score: 500 });
      const xpBeforeReset = onlineService.getState().profile.xp;
      const resetCfg = onlineService.resetToOffline();
      assert.deepEqual(resetCfg, DEFAULT_ONLINE_RUNTIME_CONFIG);
      assert.deepEqual(loadRuntimeConfig(), DEFAULT_ONLINE_RUNTIME_CONFIG);
      assert.equal(onlineService.getState().profile.xp, xpBeforeReset);
      assert.equal(validateFirebaseRuntimeConfig(resetRuntimeConfigToOffline()).status, 'OFFLINE_MODE');

      if (prevNavigator !== undefined) {
        Object.defineProperty(globalThis, 'navigator', {
          value: prevNavigator,
          configurable: true,
        });
      }
    } finally {
      globalThis.fetch = prevFetch;
    }
  } finally {
    if (prevStorage === undefined) {
      delete (globalThis as unknown as { localStorage?: Storage }).localStorage;
    } else {
      (globalThis as unknown as { localStorage: Storage }).localStorage = prevStorage;
    }
  }
});

test('V9 CloudSaveService: versioned envelope, FNV-1a hash tamper check, 3-way conflict detection, and Keep Both backup slot', () => {
  const localSave = makeSampleSave();
  const env1 = wrapSaveWithMetadata(localSave, 0, 'dev_alpha');
  assert.equal(env1.meta.schemaVersion, 2);
  assert.equal(env1.meta.revision, 1);
  assert.equal(env1.meta.contentHash, computeSaveContentHash(localSave));
  assert.ok(validateCloudSaveEnvelope(env1), 'Valid envelope should pass validation');

  // Tampering with score without matching contentHash must be rejected
  const tampered = {
    meta: { ...env1.meta },
    data: { ...env1.data, score: 999999 },
  };
  assert.equal(validateCloudSaveEnvelope(tampered), null, 'Tampered save payload must be rejected');

  // Same contentHash reports in_sync
  const identical = wrapSaveWithMetadata(localSave, 1, 'dev_beta');
  assert.equal(compareVersionedSaveEnvelopes(env1, identical).status, 'in_sync');

  // Divergent device + score reports explicit conflict (never silent overwrite)
  const cloudSave = makeSampleSave({ missionId: 'm3_bastion', score: 3400 });
  const envCloud = wrapSaveWithMetadata(cloudSave, 1, 'dev_beta');
  const diff = compareVersionedSaveEnvelopes(env1, envCloud);
  assert.equal(diff.status, 'conflict');

  // Keep Both selects first free manual slot ('slot3' -> 'slot2' -> 'slot1')
  const backup1 = buildBackupSaveCopy(localSave, { autosave: localSave, slot1: null, slot2: null, slot3: null });
  assert.equal(backup1.slotId, 'slot3');
  assert.ok(backup1.checkpointName.includes('(Backup)'));

  const backup2 = buildBackupSaveCopy(localSave, { autosave: localSave, slot1: null, slot2: null, slot3: backup1 });
  assert.equal(backup2.slotId, 'slot2');

  // Outbox enqueue succeeds cleanly in Node headless environment
  const queued = enqueueLocalSaveToOutbox(localSave);
  assert.equal(queued.meta.saveSlotId, 'autosave');
});

test('V9 DlcService: HTTPS allowlist, executable rejection, game version guard, and real SHA-256 verification', async () => {
  const payload = new TextEncoder().encode('throne-of-immortals-verified-binary-asset');
  const digest = await computeSha256Hex(payload.buffer);
  assert.equal(digest.length, 64);

  const okIntegrity = await verifyDownloadedPayloadIntegrity(payload.buffer, payload.byteLength, digest);
  assert.equal(okIntegrity.valid, true);

  const badIntegrity = await verifyDownloadedPayloadIntegrity(
    payload.buffer,
    payload.byteLength,
    '0'.repeat(64),
  );
  assert.equal(badIntegrity.valid, false);

  const validRemote = validateDlcManifestEntry({
    packId: 'pack_hd_alpine',
    version: '1.0.0',
    files: ['models/operator.glb', 'audio/gunshot.ogg'],
    expectedBytes: payload.byteLength,
    sha256: digest,
    compatibleGameVersion: '9.0.0',
    downloadUrl: 'https://firebasestorage.googleapis.com/v0/b/throne/o/pack.glb',
    bundledOffline: false,
  });
  assert.equal(validRemote.valid, true);

  // Reject HTTP
  const httpEntry = validateDlcManifestEntry({
    packId: 'pack_http',
    version: '1.0.0',
    files: ['models/operator.glb'],
    expectedBytes: 1024,
    sha256: digest,
    compatibleGameVersion: '9.0.0',
    downloadUrl: 'http://firebasestorage.googleapis.com/v0/b/throne/o/pack.glb',
    bundledOffline: false,
  });
  assert.equal(httpEntry.valid, false);

  // Reject untrusted host
  const evilHost = validateDlcManifestEntry({
    packId: 'pack_evil',
    version: '1.0.0',
    files: ['models/operator.glb'],
    expectedBytes: 1024,
    sha256: digest,
    compatibleGameVersion: '9.0.0',
    downloadUrl: 'https://untrusted.example.com/pack.glb',
    bundledOffline: false,
  });
  assert.equal(evilHost.valid, false);

  // Reject executable/script files
  const scriptFile = validateDlcManifestEntry({
    packId: 'pack_js',
    version: '1.0.0',
    files: ['scripts/payload.js'],
    expectedBytes: 1024,
    sha256: digest,
    compatibleGameVersion: '9.0.0',
    downloadUrl: 'https://firebasestorage.googleapis.com/v0/b/throne/o/payload.js',
    bundledOffline: false,
  });
  assert.equal(scriptFile.valid, false);

  // Reject incompatible major game version
  const oldMajor = validateDlcManifestEntry({
    packId: 'pack_old',
    version: '1.0.0',
    files: ['models/operator.glb'],
    expectedBytes: 1024,
    sha256: digest,
    compatibleGameVersion: '7.0.0',
    downloadUrl: 'https://firebasestorage.googleapis.com/v0/b/throne/o/pack.glb',
    bundledOffline: false,
  });
  assert.equal(oldMajor.valid, false);

  // Default manifest reports truthful offline/not_configured statuses
  const offlineList = buildDefaultDlcManifest(false);
  assert.equal(offlineList[0].status, 'installed');
  assert.equal(offlineList[1].status, 'offline');
});

test('V9 OnlineService honesty: zero fake seed leaderboard players and rejects score <= 0 submissions', () => {
  const initial = onlineService.getState();
  assert.equal(initial.leaderboard.length, 0, 'Leaderboard must not contain fake seeded players');
  assert.equal(initial.liveEvents.length, 0, 'Live events must not fabricate fake server events offline');

  const zeroCheck = validateLeaderboardSubmission({
    callsign: 'AARAV',
    score: 0,
    kills: 0,
    headshots: 0,
    missionId: 'm1_ashes',
    difficulty: 'normal',
  });
  assert.equal(zeroCheck.valid, false, 'Zero-score submission must be rejected');

  const realSubmit = onlineService.submitScoreToLeaderboard({
    score: 1450,
    kills: 5,
    headshots: 2,
    missionId: 'm1_ashes',
    difficulty: 'normal',
  });
  assert.equal(realSubmit.ok, true);
  assert.equal(realSubmit.provisional, true, 'Offline/unconfigured submission must be marked provisional');
  const after = onlineService.getState();
  assert.equal(after.leaderboard.length, 1);
  assert.equal(after.leaderboard[0].provisional, true);
});

test('V11.1 Voice fallback ladder gracefully resolves bn-IN -> bn-BD -> bn -> hi-IN -> en-IN -> default with honest notice', () => {
  const mkVoice = (name: string, lang: string): SpeechSynthesisVoice =>
    ({
      name,
      lang,
      voiceURI: `${name}-${lang}`,
      default: false,
      localService: true,
    }) as SpeechSynthesisVoice;

  const bnExact = selectVoiceWithFallback(
    [mkVoice('Google বাংলা', 'bn-IN'), mkVoice('English', 'en-US')],
    'bn',
    undefined,
    'male',
    'bn-IN',
  );
  assert.equal(bnExact.selected?.lang, 'bn-IN');
  assert.equal(bnExact.isExactLanguageMatch, true);
  assert.equal(bnExact.fallbackNotice, null);

  // Missing Bengali -> falls back gracefully to hi-IN with honest notice
  const hiFallback = selectVoiceWithFallback(
    [mkVoice('Google हिन्दी', 'hi-IN'), mkVoice('English US', 'en-US')],
    'bn',
    undefined,
    'male',
    'bn-IN',
  );
  assert.equal(hiFallback.selected?.lang, 'hi-IN');
  assert.equal(hiFallback.isExactLanguageMatch, false);
  assert.match(hiFallback.fallbackNotice ?? '', /hi-IN/i);

  // Missing Bengali & Hindi -> falls back to en-IN before default
  const enInFallback = selectVoiceWithFallback(
    [mkVoice('English India', 'en-IN'), mkVoice('English US', 'en-US')],
    'bn',
    undefined,
    'female',
    'bn-IN',
  );
  assert.equal(enInFallback.selected?.lang, 'en-IN');
  assert.equal(enInFallback.isExactLanguageMatch, false);

  // Interactions API audio extractor parses official output_audio and outputs[] audio blocks cleanly
  const validWavB64 = 'UklGRiQAAABXQVZFZm10IBAAAAABAAEAgD4AAAB9AAACABAAZGF0YQAAAAA=';
  const sampleAudio = extractAudioBase64FromInteractionsPayload({
    outputs: [{ type: 'audio', data: validWavB64, mime_type: 'audio/wav' }],
  });
  assert.equal(sampleAudio?.base64Audio, validWavB64);
  assert.equal(sampleAudio?.mimeType, 'audio/wav');

  const directOutput = extractAudioBase64FromInteractionsPayload({
    output_audio: { data: validWavB64, mimeType: 'audio/mp3' },
  });
  assert.equal(directOutput?.base64Audio, validWavB64);
  assert.equal(directOutput?.mimeType, 'audio/mp3');
});

test('V11.2 & V11.3 4-Layer Voice Safe Chunking, 5 Graphics Presets, 8 Attached Assets, M98 Spectre & Tactical Physics', () => {
  assert.equal(GEMINI_TTS_KEY_STORAGE_KEY, 'toi_gemini_tts_key_v1');

  const longBengali =
    'কমান্ডার, কভচ ট্যাকটিক্যাল সিস্টেম অনলাইন। ক্রাভনা বেসিনের সমস্ত সেক্টরে শত্রু টহল সক্রিয় রয়েছে। ফুয়েল ডিপো কে-সেভেন এবং ব্যাস্টিয়ন ব্ল্যাক ফোর্ট্রেসের চারপাশে সতর্ক অবস্থান বজায় রাখুন। আপনার স্কোয়াড এবং কোডা আপনার নির্দেশের অপেক্ষায় প্রস্তুত রয়েছে।';
  const chunks = splitUtteranceIntoSafeChunks(longBengali, 180);
  assert.ok(chunks.length >= 2, 'Long Bengali paragraph must be split into <=180 char chunks');
  for (const ch of chunks) {
    assert.ok(ch.length <= 180, `Chunk exceeded 180 chars: ${ch.length}`);
  }

  assert.equal(GRAPHICS_PRESET_LABELS.performance, 'LOW (BATTERY SAVER)');
  assert.equal(GRAPHICS_PRESET_LABELS.balanced, 'MEDIUM (BALANCED)');
  assert.equal(GRAPHICS_PRESET_LABELS.high, 'HIGH (TACTICAL)');
  assert.equal(GRAPHICS_PRESET_LABELS.ultra, 'ULTRA RESOLUTION');
  assert.equal(
    GRAPHICS_PRESET_LABELS.ultra_legend,
    'ULTRA LEGEND RESOLUTION HIGH GRAPHICS MODIFICATION POWERFUL MODEL',
  );

  const pcTier = detectHardwareProfile(false, 'NVIDIA GeForce RTX 4070', 1920, 16, 16384);
  assert.equal(pcTier.tier, 'pc_high');
  assert.equal(pcTier.maxShadowMapSize, 4096);
  assert.equal(pcTier.maxAnisotropy, 16);

  const mobileTier = detectHardwareProfile(true, 'Mali-G57 MC2', 800, 8, 4096);
  assert.equal(mobileTier.tier, 'mobile_arm');
  assert.equal(mobileTier.maxRecommendedDpr, 1.25);

  // V11.3 Attached Assets & M98 Spectre Marksman verification
  assert.equal(WEAPON_TEMPLATES.carbine.name, 'VX-47 Carbine');
  assert.equal(WEAPON_TEMPLATES.sniper.name, 'M98 Spectre Marksman');
  assert.equal(WEAPON_TEMPLATES.pistol.name, 'Kestrel-9 Suppressed');
  assert.equal(WEAPON_TEMPLATES.grenade.name, 'M-84 Frag Charge');
  assert.equal(WEAPON_SHEET_META.sniper.bgPosition, '100% 0%');
  assert.ok(ATTACHED_ASSETS.tacticalGloves.includes('1796789418243'));
  assert.ok(ATTACHED_ASSETS.worldMap.includes('tactical-world-map.webp'));
  assert.equal(getCharacterPortrait('mira'), ATTACHED_ASSETS.portraits.mira);
  assert.equal(getCharacterPortrait('Colonel Vane'), ATTACHED_ASSETS.portraits.vane);
  assert.ok(WORLD_LANDMARKS.some((l) => l.id === 'checkpoint_alpha'));
  assert.ok(WORLD_LANDMARKS.some((l) => l.id === 'checkpoint_bravo'));
  assert.ok(WORLD_LANDMARKS.some((l) => l.id === 'helipad_ridge' || l.id === 'helipad'));

  // V11.3 Tactical Physics helpers verification
  assert.equal(computeSlopeSpeedMultiplier(0, 0, 0, 0), 1.0);
  const springStep = stepWeaponSpringInertia(
    { swayX: 0, swayY: 0, velX: 0, velY: 0, recoilPitch: 0, recoilVel: 0 },
    0.04,
    -0.02,
    0.05,
    0.016,
  );
  assert.ok(springStep.recoilPitch > 0, 'Recoil impulse must produce positive recoilPitch');
  assert.ok(springStep.swayX < 0, 'Positive yaw turn must lag weapon viewmodel in opposite direction');

  const bounce = stepGrenadeBallisticBounce(
    { x: 0, y: 0.12, z: 0 },
    { x: 6, y: -4.5, z: -8 },
    0.02,
    0.14,
  );
  assert.equal(bounce.bounced, true);
  assert.ok(bounce.vy > 0, 'Grenade must rebound upward off ground floor');

  const swimBuoyancy = computeBuoyantSwimHeight(WATER_LEVEL - 1.2, WATER_LEVEL, 0, 0.016);
  assert.ok(swimBuoyancy.verticalVel > 0, 'Submerged swimmer must experience upward buoyant velocity toward surface');

  assert.equal(computeSniperBallisticDrop(25), 0, 'Sniper trajectory must stay flat under 30m');
  assert.ok(
    computeSniperBallisticDrop(90) > computeSniperBallisticDrop(55) && computeSniperBallisticDrop(55) > 0,
    'M98 Spectre ballistic drop must increase monotonically with long range',
  );
  assert.ok(
    computeExplosionShakeIntensity(3, 10) > computeExplosionShakeIntensity(18, 10) &&
      computeExplosionShakeIntensity(18, 10) > 0,
    'Explosion camera shake must decay smoothly with inverse distance',
  );
  assert.equal(computeExplosionShakeIntensity(60, 10), 0);
});

test('V11.4 3-Faction Hostile Enemy Metadata, Reference Assets, and Directional Hit-Flinch / Headshot Stagger Physics', () => {
  assert.ok(ATTACHED_ASSETS.enemies.weaponsSheet.includes('1796809685348'));
  assert.ok(ATTACHED_ASSETS.enemies.armoredGloves.includes('1796809687096'));
  assert.ok(ATTACHED_ASSETS.enemies.ironDirectorate.includes('1796809691634'));
  assert.ok(ATTACHED_ASSETS.enemies.ashMarauders.includes('1796809693039'));

  assert.equal(ENEMY_FACTION_META.iron_directorate.weaponName, 'Iron Directorate MK-IV Assault Rifle');
  assert.equal(ENEMY_FACTION_META.ash_marauders.weaponName, 'Ash Marauder Shock Carbine');
  assert.equal(ENEMY_FACTION_META.obsidian_syndicate.weaponName, 'Obsidian Syndicate Overwatch Sniper');
  assert.equal(ENEMY_FACTION_META.obsidian_syndicate.laserColor, 0x22ecff);

  // Enemy facing -Z (yaw = 0); frontal shot traveling +Z must snap torso backward (+flinchPitch)
  const frontBody = computeEnemyDirectionalFlinch(0, 0, 1, false);
  const frontHead = computeEnemyDirectionalFlinch(0, 0, 1, true);
  assert.ok(frontBody.flinchPitch > 0, 'Frontal impact must pitch torso backward');
  assert.ok(frontHead.flinchPitch > frontBody.flinchPitch, 'Headshot must impart stronger flinch impulse');
  assert.ok(frontHead.headPitch < frontBody.headPitch, 'Headshot must snap head back harder');
  assert.ok(frontHead.staggerSec > frontBody.staggerSec, 'Headshot must trigger longer critical stagger');

  // Shot from behind (traveling -Z) pushes torso forward (-flinchPitch)
  const rearShot = computeEnemyDirectionalFlinch(0, 0, -1, false);
  assert.ok(rearShot.flinchPitch < 0, 'Rear impact must pitch torso forward');

  // Side shots produce opposite lateral roll impulses
  const rightSideShot = computeEnemyDirectionalFlinch(0, 1, 0, false);
  const leftSideShot = computeEnemyDirectionalFlinch(0, -1, 0, false);
  assert.ok(rightSideShot.flinchRoll < 0 && leftSideShot.flinchRoll > 0, 'Lateral shots must produce opposite torso rolls');
});

test('V12 AAA Hybrid HD Asset Pipeline, Alpine Terrain Weights, Helicopter Rotor Physics, and Human Blink Curve', () => {
  // 1. HD Pack URL validation & manifest parsing
  assert.equal(isValidHdPackBaseUrl(''), true);
  assert.equal(isValidHdPackBaseUrl('https://cdn.throneofimmortals.example/hd-pack/'), true);
  assert.equal(isValidHdPackBaseUrl('http://insecure.example/hd/'), false);
  assert.equal(isValidHdPackBaseUrl('https://user:pass@cdn.example.com/hd/'), false);
  assert.equal(
    normalizeHdAssetPath('', 'characters/kaelen_voss.glb'),
    './assets/hd/characters/kaelen_voss.glb',
  );
  assert.equal(
    normalizeHdAssetPath('https://cdn.example.com/pack', 'vehicles/tactical_helicopter.glb'),
    'https://cdn.example.com/pack/vehicles/tactical_helicopter.glb',
  );
  assert.equal(formatMegabytes(512 * 1024 * 1024), 512);

  const parsedManifest = validateHdManifest({
    schemaVersion: 1,
    packId: 'toi_aaa_hd_pack_v1',
    packName: 'Throne of Immortals AAA Pack',
    maxSupportedSizeMb: 1024,
    entries: [
      { id: 'hero', category: 'character', label: 'Hero', path: 'characters/hero.glb', format: 'glb', estimatedMb: 42, bundled: false, optional: true },
      { id: 'bad_url', category: 'character', label: 'Bad', path: 'https://evil.com/x.glb', format: 'glb', estimatedMb: 1, bundled: false, optional: true },
    ],
  });
  assert.ok(parsedManifest !== null);
  assert.equal(parsedManifest.maxSupportedSizeMb, 1024);
  assert.equal(parsedManifest.entries.length, 1, 'Manifest must reject entries with absolute protocol URLs');

  // 2. Alpine 4-layer terrain shader weights + ridged multifractal perimeter mountains
  const cliffW = computeAlpineTerrainLayerWeights(5.0, 0.48);
  assert.ok(cliffW.cliffRock > 0.7, 'Steep vertical cliffs must predominantly blend dark basalt rock');
  const snowW = computeAlpineTerrainLayerWeights(16.0, 0.92, 9.2);
  assert.ok(snowW.mountainSnow > 0.85, 'High alpine elevations must cap with snow');
  const valleyW = computeAlpineTerrainLayerWeights(WATER_LEVEL + 0.1, 0.96);
  assert.ok(valleyW.valleyMud > 0.5, 'Low riverbanks must blend wet valley mud/gravel');
  const sumW = cliffW.cliffRock + cliffW.valleyMud + cliffW.alpineMoss + cliffW.mountainSnow;
  assert.ok(Math.abs(sumW - 1) < 0.001, 'Terrain blend weights must sum to 1.0');

  // Perimeter peaks must rise significantly higher than flat Ashen Clearing safe camp
  const campY = groundHeightAt(0, 0);
  const perimeterPeak = Math.max(
    groundHeightAt(125, 0),
    groundHeightAt(-125, 0),
    groundHeightAt(0, -125),
    groundHeightAt(110, 110),
  );
  assert.ok(perimeterPeak > campY + 12, 'Ridged multifractal alpine mountains must tower over inner basin');

  // 3. Tactical Helicopter rotor spool-up & motion-blur disc cross-fade
  const spool = computeHelicopterRotorDynamics(0.2, 1.0, 0.05);
  assert.ok(spool.nextRpm > 0.2, 'Rotor RPM must ramp upward when target RPM is higher');
  const fullSpin = computeHelicopterRotorDynamics(0.95, 1.0, 0.016);
  assert.ok(fullSpin.blurDiscOpacity > 0.35 && fullSpin.bladeOpacity < 0.45, 'High-RPM rotors must cross-fade into radial motion blur disc');
  assert.ok(fullSpin.downwashStrength > 0.85, 'High-RPM rotors must produce strong ground downwash');

  // 4. Eyelid blink closure curve & Preset 4 / Preset 5 exact label locks
  assert.equal(computeBlinkClosure(0), 0);
  assert.ok(computeBlinkClosure(0.08) > 0.95, 'Blink midpoint must reach full eyelid closure');
  assert.equal(GRAPHICS_PRESET_LABELS.ultra, 'ULTRA RESOLUTION');
  assert.equal(
    GRAPHICS_PRESET_LABELS.ultra_legend,
    'ULTRA LEGEND RESOLUTION HIGH GRAPHICS MODIFICATION POWERFUL MODEL',
  );
});

test('Phase 1-3 Complete Audit: SHA-256 verification, manifests, 7 landmarks, 5-state water machine, skeleton validation & helicopter Bezier paths', async () => {
  // 1. Real SHA-256 cryptographic integrity checks & corrupted hash rejection
  const payload = new TextEncoder().encode('throne-of-immortals-aaa-asset-pack-v1');
  const realHash = await computeAssetSha256Hex(payload);
  assert.ok(realHash && /^[a-f0-9]{64}$/.test(realHash), 'Must compute real 64-char SHA-256 digest');

  const okCheck = await verifyBufferSha256(payload, realHash);
  assert.equal(okCheck.ok, true);
  assert.equal(okCheck.state, 'verified');

  const tamperedCheck = await verifyBufferSha256(payload, '0'.repeat(64));
  assert.equal(tamperedCheck.ok, false, 'Corrupted/mismatched SHA-256 hash must be rejected');
  assert.equal(tamperedCheck.state, 'mismatch');

  const noHashCheck = await verifyBufferSha256(payload, '');
  assert.equal(noHashCheck.ok, true);
  assert.equal(noHashCheck.state, 'unverified_no_hash', 'Must never falsely claim cryptographic verification without a hash');

  // 2. Real project manifest files (public/assets/hd/manifest.json & public/assets/portraits/manifest.json)
  const hdRaw = JSON.parse(readFileSync(join(process.cwd(), 'public/assets/hd/manifest.json'), 'utf8'));
  const hdParsed = validateHdManifest(hdRaw);
  assert.ok(hdParsed !== null && hdParsed.entries.length >= 16, 'HD manifest must parse cleanly with bundled + optional slots');
  assert.equal(hdParsed.decoders.dracoPath, './three/draco/');
  assert.equal(hdParsed.decoders.basisPath, './three/basis/');
  assert.ok(hdParsed.entries.some((e) => e.id === 'ridge_helicopter'));
  assert.ok(hdParsed.entries.some((e) => e.id === 'kaelen_voss'));
  assert.ok(hdParsed.entries.some((e) => e.id === 'boss_vane'));

  const portraitManifest = JSON.parse(
    readFileSync(join(process.cwd(), 'public/assets/portraits/manifest.json'), 'utf8'),
  ) as { portraits: Array<{ characterId: string; present: boolean }> };
  assert.equal(portraitManifest.portraits.length, 8, 'Portrait manifest must map all 4 friendly + 3 enemy + 1 boss characters');

  // 3. Terrain canonical 7 landmarks, surface normals & navigable routes
  assert.equal(CANONICAL_LANDMARKS.length, 7);
  for (const lm of CANONICAL_LANDMARKS) {
    const h = getTerrainHeightAt(lm.x, lm.z);
    const n = getTerrainNormalAt(lm.x, lm.z);
    assert.ok(Number.isFinite(h), `Landmark ${lm.name} height must be finite`);
    assert.ok(n.y > 0.7, `Landmark ${lm.name} must have walkable slope normal`);
    assert.equal(isPlayableRoute(lm.x, lm.z), true, `Landmark ${lm.name} must be protected as playable route`);
  }

  // 4. Water region model, bridge deck exclusion, and 5-state hysteresis machine
  const dockRegion = getWaterRegionAt({ x: 24, z: -36 });
  assert.ok(dockRegion !== null && dockRegion.id === 'mistfall_river_dock');
  assert.equal(getWaterRegionAt({ x: 0, z: 0 }), null, 'Ashen Clearing camp must be dry');

  // Bridge deck at z = -18 must never activate swimming/wading
  assert.equal(isOnRiverBridge(26, -18, WATER_LEVEL + 0.8), true);
  const bridgeState = getWaterStateAt({ x: 26, y: WATER_LEVEL + 0.8, z: -18 }, 'DRY');
  assert.equal(bridgeState.state, 'DRY', 'Walking over Mistfall River bridge must stay DRY');

  // Deep river swimming & diving underwater transitions
  const deepSwim = getWaterStateAt({ x: 26, y: WATER_LEVEL - 1.2, z: -36 }, 'DRY');
  assert.equal(deepSwim.state, 'SWIMMING');
  const deepDive = getWaterStateAt({ x: 26, y: WATER_LEVEL - 2.0, z: -36 }, 'SWIMMING');
  assert.equal(deepDive.state, 'UNDERWATER');
  const exiting = getWaterStateAt({ x: 26, y: WATER_LEVEL - 0.5, z: -36 }, 'SWIMMING');
  assert.ok(
    exiting.state === 'SWIMMING' || exiting.state === 'EXITING_WATER',
    'Water state machine must transition smoothly with hysteresis',
  );

  // 5. Phase 2 GLTF skeleton validator rejects empty/unskinned character GLTFs cleanly
  const emptyGroup = new THREE.Group();
  const emptyCheck = validateGltfSkeleton({ scene: emptyGroup, animations: [] }, true);
  assert.equal(emptyCheck.valid, false, 'Empty GLTF scene must be rejected');

  const staticGroup = new THREE.Group();
  staticGroup.add(new THREE.Mesh(new THREE.BoxGeometry(1, 2, 1), new THREE.MeshStandardMaterial()));
  assert.equal(
    validateGltfSkeleton({ scene: staticGroup, animations: [] }, true).valid,
    false,
    'Unskinned mesh must be rejected when requireSkinned=true',
  );
  assert.equal(
    validateGltfSkeleton({ scene: staticGroup, animations: [] }, false).valid,
    true,
    'Valid static vehicle GLTF must pass when requireSkinned=false',
  );

  // 6. Phase 3 Helicopter cubic Bezier scripted flight path maintains safe terrain clearance
  for (const route of ['valley_patrol', 'river_pass', 'departure'] as const) {
    for (let i = 0; i <= 10; i++) {
      const pose = computeHelicopterScriptedPose(route, i / 10, 48, -64);
      const groundY = Math.max(WATER_LEVEL, getTerrainHeightAt(pose.x, pose.z));
      assert.ok(
        pose.y >= groundY + 7.4,
        `Helicopter route ${route} at t=${i / 10} must stay clear of terrain/water (${pose.y} vs ${groundY})`,
      );
    }
  }
});






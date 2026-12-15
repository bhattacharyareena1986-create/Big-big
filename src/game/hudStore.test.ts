import assert from 'node:assert/strict';
import test from 'node:test';
import {
  __resetHudStoreForTests,
  getLatestHudSnapshot,
  hasCoarseHudTransition,
  initHudStore,
  isHudStoreSuspended,
  publishHudSnapshot,
  setHudStoreSuspended,
} from './hudStore';
import type { HudSnapshot } from './types';
import {
  flushPendingStorageWrites,
  safeDeepClone,
  safeStorageRemove,
  scheduleIdleStorageJson,
  scheduleIdleStorageSet,
} from '../utils/safeStorage';

function makeHud(overrides: Partial<HudSnapshot> = {}): HudSnapshot {
  return {
    phase: 'playing',
    hp: 100,
    maxHp: 100,
    stamina: 100,
    lives: 3,
    maxLives: 3,
    cameraMode: 'tps',
    posture: 'standing',
    ads: false,
    weaponId: 'carbine',
    weaponName: 'VX-47 Carbine',
    weaponRole: 'Assault',
    ammoInMag: 30,
    reserveAmmo: 120,
    reloading: false,
    reloadProgress: 0,
    weaponsSummary: [],
    compassDeg: 0,
    compassLabel: 'N',
    playerX: 0,
    playerZ: 0,
    playerYaw: 0,
    timeOfDay: 12,
    weather: 'clear',
    season: 'autumn',
    musicMood: 'exploration',
    credits: 300,
    score: 0,
    kills: 0,
    intelFound: 0,
    totalIntel: 3,
    missionId: 'm1_ashes',
    missionTitle: 'Act I',
    objectiveText: 'Advance',
    objectiveProgress: '0 / 3',
    objectiveDistance: 50,
    checkpointName: 'Camp',
    koda: {
      name: 'KODA',
      state: 'follow',
      bondXp: 0,
      bondLevel: 1,
      hunger: 100,
      morale: 100,
      lastReaction: 'Alert',
    },
    squad: [],
    interactPrompt: null,
    vehicle: {
      active: false,
      type: 'jeep',
      name: '',
      hp: 0,
      maxHp: 100,
      speedKmh: 0,
      altitude: 0,
      passengers: [],
      canRepair: false,
    },
    nearbyVehicleRepair: null,
    alertLevel: 'clear',
    enemyTelegraphWarning: null,
    hitmarkerTimer: 0,
    headshotMarkerTimer: 0,
    crosshairTargetEnemy: false,
    damageFlash: 0,
    damageIndicatorAngle: 0,
    damageIndicatorTimer: 0,
    medkits: 3,
    maxMedkits: 5,
    healingActive: false,
    healProgress: 0,
    healFlashTimer: 0,
    squadOrder: 'follow',
    squadRadioBanner: null,
    kodaScoutRemainingSec: 0,
    sprinting: false,
    worldEventBanner: null,
    toastMessage: null,
    minimapEntities: [],
    bossHp: 0,
    bossMaxHp: 0,
    bossName: null,
    bossPhase: 0,
    bossPhaseLabel: null,
    activeSubtitle: null,
    trailerSceneIndex: 0,
    trailerSceneTitle: '',
    trailerSceneCaption: '',
    trailerSceneBnText: '',
    trailerProgress: 0,
    completedMissions: [],
    storyFlags: [],
    unlockedEndings: [],
    campaignCompleted: false,
    newGamePlus: false,
    guideBot: {
      enabled: true,
      status: 'ready',
      voiceStatus: 'idle',
      voiceName: null,
      voiceAvailable: false,
      activeMessage: null,
      compassPulseTimer: 0,
      lockedZoneWarningName: null,
    },
    qaMetrics: {
      fps: 60,
      low1PctFps: 60,
      frameTimeMs: 16.7,
      drawCalls: 0,
      triangles: 0,
      geometries: 0,
      textures: 0,
      pixelRatio: 1,
      graphicsQuality: 'balanced',
      lightingMood: 'golden_hour',
      viewportWidth: 1280,
      viewportHeight: 720,
      rendererName: 'WebGL2',
      maxTextureSize: 4096,
      adaptiveScale: 1,
      gpuMemoryNote: 'VRAM: N/A',
      renderPath: 'DIRECT',
      bloomActive: false,
    },
    ...overrides,
  };
}

test('hasCoarseHudTransition ignores high-frequency telemetry (hp, ammo, stamina, distance)', () => {
  const base = makeHud();
  const highFreqTick = makeHud({
    hp: 84,
    stamina: 62,
    ammoInMag: 21,
    objectiveDistance: 43,
    playerX: 12,
    playerZ: -8,
  });
  assert.equal(hasCoarseHudTransition(base, highFreqTick), false);

  const phaseChange = makeHud({ phase: 'paused' });
  assert.equal(hasCoarseHudTransition(base, phaseChange), true);

  const toastChange = makeHud({ toastMessage: 'CHECKPOINT SAVED' });
  assert.equal(hasCoarseHudTransition(base, toastChange), true);
});

test('hudStore suspends notifications cleanly while modals are open and resumes with latest snapshot', () => {
  __resetHudStoreForTests();
  const initial = makeHud({ hp: 100 });
  initHudStore(initial);

  setHudStoreSuspended(true);
  assert.equal(isHudStoreSuspended(), true);

  const updated = makeHud({ hp: 72 });
  publishHudSnapshot(updated);
  assert.equal(getLatestHudSnapshot(initial).hp, 72);

  setHudStoreSuspended(false);
  assert.equal(isHudStoreSuspended(), false);
  assert.equal(getLatestHudSnapshot(initial).hp, 72);
});

test('safeStorage coalesces queued writes and flushes cleanly + safeDeepClone isolates mutations', () => {
  const store = new Map<string, string>();
  const prevLocalStorage = (globalThis as { localStorage?: unknown }).localStorage;
  (globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      store.set(k, String(v));
    },
    removeItem: (k: string) => {
      store.delete(k);
    },
  };

  try {
    scheduleIdleStorageSet('k_raw', 'first');
    scheduleIdleStorageSet('k_raw', 'second');
    scheduleIdleStorageJson('k_json', { level: 5, nested: { ok: true } });
    flushPendingStorageWrites();

    assert.equal(store.get('k_raw'), 'second');
    assert.deepEqual(JSON.parse(store.get('k_json') || '{}'), { level: 5, nested: { ok: true } });

    safeStorageRemove('k_raw');
    assert.equal(store.has('k_raw'), false);

    const orig = { a: 1, b: { c: [1, 2, 3] } };
    const copy = safeDeepClone(orig);
    copy.b.c.push(99);
    assert.deepEqual(orig.b.c, [1, 2, 3]);
    assert.deepEqual(copy.b.c, [1, 2, 3, 99]);
  } finally {
    if (prevLocalStorage === undefined) {
      delete (globalThis as { localStorage?: unknown }).localStorage;
    } else {
      (globalThis as { localStorage?: unknown }).localStorage = prevLocalStorage;
    }
  }
});

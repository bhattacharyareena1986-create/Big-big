import test from 'node:test';
import assert from 'node:assert/strict';
import {
  WATER_LEVEL,
  WORLD_PLAYABLE_RADIUS,
  applyLifeLoss,
  clampToPlayableRadius,
  computeBondInfo,
  computeDifficultyParams,
  evaluateEnding,
  formatCompassBearing,
  groundHeightAt,
  isWaterAt,
  rayIntersectsColliderBoxes,
  resolveWatchtowerFloorY,
  riverCenterX,
  validateSaveSlot,
} from './rules';

test('terrain heightfield creates flat camp plateau, carved river bed, and rising outer mountains', () => {
  const campH = groundHeightAt(0, 0);
  assert.ok(Math.abs(campH - 0.25) < 0.05, `Camp plateau should sit near 0.25, got ${campH}`);

  const rx = riverCenterX(-36);
  const riverH = groundHeightAt(rx, -36);
  assert.ok(riverH < WATER_LEVEL, `River center should be below WATER_LEVEL (${WATER_LEVEL}), got ${riverH}`);
  assert.equal(isWaterAt(rx, -36), true);
  assert.equal(isWaterAt(0, 0), false);

  const rimH = groundHeightAt(WORLD_PLAYABLE_RADIUS + 20, 0);
  assert.ok(rimH > 10, `Outer perimeter ridge should rise naturally above 10m, got ${rimH}`);
});

test('3-lives checkpoint system respawns until lives reach zero', () => {
  const firstLoss = applyLifeLoss(3, 100);
  assert.equal(firstLoss.livesRemaining, 2);
  assert.equal(firstLoss.missionFailed, false);
  assert.equal(firstLoss.respawnHp, 100);

  const secondLoss = applyLifeLoss(2, 100);
  assert.equal(secondLoss.livesRemaining, 1);
  assert.equal(secondLoss.missionFailed, false);

  const finalLoss = applyLifeLoss(1, 100);
  assert.equal(finalLoss.livesRemaining, 0);
  assert.equal(finalLoss.missionFailed, true);
  assert.equal(finalLoss.respawnHp, 0);
});

test('difficulty scaling monotonically increases enemy lethality across 4 tiers', () => {
  const r = computeDifficultyParams('recruit');
  const n = computeDifficultyParams('normal');
  const v = computeDifficultyParams('veteran');
  const real = computeDifficultyParams('realistic');

  assert.ok(r.enemyDamageMul < n.enemyDamageMul);
  assert.ok(n.enemyDamageMul < v.enemyDamageMul);
  assert.ok(v.enemyDamageMul < real.enemyDamageMul);
  assert.equal(real.aimAssistAngleRad, 0);
});

test('ending evaluator resolves all 4 distinct endings based on choices, trust, and hidden clues', () => {
  const highSquad = [
    { id: 'mira' as const, trust: 85 },
    { id: 'viper' as const, trust: 80 },
    { id: 'viktor' as const, trust: 75 },
  ];
  const midSquad = [
    { id: 'mira' as const, trust: 55 },
    { id: 'viper' as const, trust: 58 },
    { id: 'viktor' as const, trust: 45 },
  ];
  const lowSquad = [
    { id: 'mira' as const, trust: 25 },
    { id: 'viper' as const, trust: 30 },
    { id: 'viktor' as const, trust: 15 },
  ];

  assert.equal(
    evaluateEnding({
      squad: highSquad,
      storyFlags: ['spared_viktor', 'broadcast_eclipse_truth'],
      intelFound: 3,
      totalIntel: 3,
      kodaBondLevel: 4,
    }),
    'secret',
  );

  assert.equal(
    evaluateEnding({
      squad: highSquad,
      storyFlags: ['spared_viktor', 'chose_dawn'],
      intelFound: 1,
      totalIntel: 3,
      kodaBondLevel: 2,
    }),
    'good',
  );

  assert.equal(
    evaluateEnding({
      squad: midSquad,
      storyFlags: ['exiled_viktor'],
      intelFound: 1,
      totalIntel: 3,
      kodaBondLevel: 2,
    }),
    'alternative',
  );

  assert.equal(
    evaluateEnding({
      squad: lowSquad,
      storyFlags: ['condemned_viktor', 'chose_ashes'],
      intelFound: 0,
      totalIntel: 3,
      kodaBondLevel: 1,
    }),
    'bad',
  );
});

test('Koda bond progression, compass bearing, playable boundary clamp, and save validation', () => {
  const b1 = computeBondInfo(0);
  const b3 = computeBondInfo(85);
  assert.equal(b1.level, 1);
  assert.equal(b3.level, 3);
  assert.ok(b3.scoutRangeBonus > b1.scoutRangeBonus);

  assert.equal(formatCompassBearing(0).label, 'N');
  assert.equal(formatCompassBearing(-Math.PI / 2).label, 'E');
  assert.equal(formatCompassBearing(Math.PI).label, 'S');

  const clamped = clampToPlayableRadius(200, 0);
  assert.ok(clamped.x < WORLD_PLAYABLE_RADIUS);

  assert.equal(validateSaveSlot(null), null);
  assert.equal(validateSaveSlot({ slotId: 'slot1' }), null);
  const migrated = validateSaveSlot({
    slotId: 'slot1',
    savedAt: '2026-12-01',
    missionId: 'm1_ashes',
    hp: 100,
    lives: 3,
    credits: 250,
  });
  assert.ok(migrated !== null);
  assert.equal(migrated?.schemaVersion, 2);
  assert.ok(Array.isArray(migrated?.completedMissions));
});

import { evaluateNpcEmotion, generateOfflineSquadResponse, requestNpcDynamicDialogue } from './aiMemory';
import { getSquadmatePalette } from './models';
import { INITIAL_SQUAD } from './data';

test('6-layer NPC emotional behaviour engine evaluates distinct states across characters', () => {
  assert.equal(evaluateNpcEmotion('koda', 88, [], 0), 'loyalty');
  assert.equal(evaluateNpcEmotion('mira', 70, [], 3), 'confidence');
  assert.equal(evaluateNpcEmotion('viktor', 50, ['spared_viktor'], 1), 'loyalty');
  assert.equal(evaluateNpcEmotion('viktor', 35, ['condemned_viktor'], 1), 'disappointment');
  assert.equal(evaluateNpcEmotion('viper', 72, [], 1), 'confidence');
});

test('squadmate outfit palette lookup and offline deterministic AI responses work cleanly without allocation bugs', () => {
  const mira0 = getSquadmatePalette('mira', 0);
  const mira1 = getSquadmatePalette('mira', 1);
  assert.notEqual(mira0.coat, mira1.coat);
  assert.equal(getSquadmatePalette('viper', -1).coat, getSquadmatePalette('viper', 1).coat);

  const offlineReply = generateOfflineSquadResponse('mira', 'What do the Eclipse logs say?', {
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
    reserveAmmo: 150,
    reloading: false,
    reloadProgress: 0,
    weaponsSummary: [],
    compassDeg: 0,
    compassLabel: 'N',
    playerX: 0,
    playerZ: 0,
    playerYaw: 0,
    timeOfDay: 8.5,
    weather: 'fog',
    season: 'autumn',
    musicMood: 'exploration',
    credits: 320,
    score: 0,
    kills: 0,
    intelFound: 3,
    totalIntel: 3,
    missionId: 'm1_ashes',
    missionTitle: 'ACT I: ASHES OF ISOLATION',
    objectiveText: 'Test',
    objectiveProgress: '0/3',
    objectiveDistance: 50,
    checkpointName: 'Camp',
    koda: { name: 'KODA', state: 'follow', bondXp: 40, bondLevel: 2, hunger: 80, morale: 90, lastReaction: 'Alert' },
    squad: INITIAL_SQUAD,
    interactPrompt: null,
    vehicle: { active: false, type: 'jeep', name: '', hp: 0, maxHp: 100, speedKmh: 0, altitude: 0, passengers: [], canRepair: false },
    nearbyVehicleRepair: null,
    alertLevel: 'clear',
    enemyTelegraphWarning: null,
    hitmarkerTimer: 0,
    headshotMarkerTimer: 0,
    damageFlash: 0,
    damageIndicatorAngle: 0,
    damageIndicatorTimer: 0,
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
    storyFlags: ['trusted_mira'],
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
      low1PctFps: 58,
      frameTimeMs: 16.6,
      drawCalls: 120,
      triangles: 48000,
      geometries: 80,
      textures: 18,
      pixelRatio: 2,
      graphicsQuality: 'high',
      lightingMood: 'golden_hour',
      viewportWidth: 1280,
      viewportHeight: 720,
      rendererName: 'WebGL2',
      maxTextureSize: 4096,
      adaptiveScale: 1,
      gpuMemoryNote: 'VRAM: N/A',
      renderPath: 'COMPOSER',
      bloomActive: true,
    },
  });
  assert.equal(offlineReply.source, 'offline-deterministic');
  assert.equal(offlineReply.emotion, 'confidence');
  assert.ok(offlineReply.reply.includes('Colonel Vane'));
});

test('rayIntersectsColliderBoxes detects wall occlusion accurately without false positives', () => {
  const boxes = [
    { minX: 4, maxX: 6, minY: 0, maxY: 4, minZ: -2, maxZ: 2 },
  ];
  // Direct hit along +X at t=4
  const hit = rayIntersectsColliderBoxes(0, 1.5, 0, 1, 0, 0, 10, boxes);
  assert.ok(hit !== null && Math.abs(hit - 4) < 1e-4, `Expected hit at 4m, got ${hit}`);

  // Miss beside wall (Z = 5)
  const miss = rayIntersectsColliderBoxes(0, 1.5, 5, 1, 0, 0, 20, boxes);
  assert.equal(miss, null);

  // Target closer than wall (maxDist = 3 < 4)
  const closerThanWall = rayIntersectsColliderBoxes(0, 1.5, 0, 1, 0, 0, 3, boxes);
  assert.equal(closerThanWall, null);

  // Shooting over wall (Y = 5 > maxY 4)
  const overWall = rayIntersectsColliderBoxes(0, 5, 0, 1, 0, 0, 20, boxes);
  assert.equal(overWall, null);
});

test('resolveWatchtowerFloorY supports player on 4.4x4.4 deck and drops to terrain when stepping off or underneath', () => {
  const terrainY = 2.0;
  const ladders = [{ base: { x: 60, y: terrainY, z: 26.45 }, topY: terrainY + 5.05 }];
  const topY = terrainY + 5.05;

  // Standing on center of watchtower deck (60, 24) at deck height -> stays supported
  assert.equal(resolveWatchtowerFloorY(60, 24, topY, terrainY, ladders), topY);

  // Stepping near edge of 4.4x4.4 deck (62.0, 26.0) -> still supported
  assert.equal(resolveWatchtowerFloorY(62.0, 26.0, topY, terrainY, ladders), topY);

  // Stepping outside deck bounds (63.0, 24) -> drops to terrainY
  assert.equal(resolveWatchtowerFloorY(63.0, 24, topY, terrainY, ladders), terrainY);

  // Standing underneath watchtower on ground (currentY = terrainY) -> stays on terrainY
  assert.equal(resolveWatchtowerFloorY(60, 24, terrainY, terrainY, ladders), terrainY);
});

test('requestNpcDynamicDialogue bypasses /api/npc-dialogue immediately on native Capacitor builds', async () => {
  const prevWindow = (globalThis as Record<string, unknown>).window;
  const prevFetch = globalThis.fetch;
  let fetchCalled = false;

  (globalThis as Record<string, unknown>).window = {
    Capacitor: { isNativePlatform: () => true },
  };
  globalThis.fetch = (async () => {
    fetchCalled = true;
    throw new Error('fetch must not be called inside native Capacitor runtime');
  }) as typeof fetch;

  try {
    const t0 = Date.now();
    const res = await requestNpcDynamicDialogue('viper', 'Check perimeter status', {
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
      reserveAmmo: 150,
      reloading: false,
      reloadProgress: 0,
      weaponsSummary: [],
      compassDeg: 0,
      compassLabel: 'N',
      playerX: 0,
      playerZ: 0,
      playerYaw: 0,
      timeOfDay: 8.5,
      weather: 'clear',
      season: 'autumn',
      musicMood: 'exploration',
      credits: 200,
      score: 0,
      kills: 0,
      intelFound: 0,
      totalIntel: 3,
      missionId: 'm1_ashes',
      missionTitle: 'ACT I',
      objectiveText: 'Scout',
      objectiveProgress: '0/1',
      objectiveDistance: 20,
      checkpointName: 'Camp',
      koda: { name: 'KODA', state: 'follow', bondXp: 0, bondLevel: 1, hunger: 100, morale: 100, lastReaction: 'Ready' },
      squad: INITIAL_SQUAD,
      interactPrompt: null,
      vehicle: { active: false, type: 'jeep', name: '', hp: 0, maxHp: 100, speedKmh: 0, altitude: 0, passengers: [], canRepair: false },
      nearbyVehicleRepair: null,
      alertLevel: 'clear',
      enemyTelegraphWarning: null,
      hitmarkerTimer: 0,
      headshotMarkerTimer: 0,
      damageFlash: 0,
      damageIndicatorAngle: 0,
      damageIndicatorTimer: 0,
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
        low1PctFps: 58,
        frameTimeMs: 16.6,
        drawCalls: 120,
        triangles: 48000,
        geometries: 80,
        textures: 18,
        pixelRatio: 1.75,
        graphicsQuality: 'balanced',
        lightingMood: 'golden_hour',
        viewportWidth: 844,
        viewportHeight: 390,
        rendererName: 'WebGL2',
        maxTextureSize: 4096,
        adaptiveScale: 1,
        gpuMemoryNote: 'VRAM: N/A',
        renderPath: 'DIRECT',
        bloomActive: false,
      },
    });
    const elapsedMs = Date.now() - t0;
    assert.equal(fetchCalled, false, 'Native Capacitor runtime must bypass /api/npc-dialogue fetch');
    assert.equal(res.source, 'offline-deterministic');
    assert.ok(elapsedMs < 1000, `Native fast-path should resolve immediately, took ${elapsedMs}ms`);
  } finally {
    globalThis.fetch = prevFetch;
    if (prevWindow === undefined) {
      delete (globalThis as Record<string, unknown>).window;
    } else {
      (globalThis as Record<string, unknown>).window = prevWindow;
    }
  }
});

import {
  KODA_PET_COOLDOWN_MS,
  MISTFALL_BRIDGE_DECK,
  evaluateKodaPetAction,
  evaluateMagneticAimAssist,
  evaluateRiverbankClimbOut,
  isInSwimmableWater,
  isOverBridgeDeck,
  resolveBridgeFloorY,
} from './rules';

test('V11.1 solid bridge deck collision prevents falling into Mistfall River and excludes bridge deck from swimming', () => {
  const decks = [MISTFALL_BRIDGE_DECK];
  const bx = MISTFALL_BRIDGE_DECK.centerX;
  const bz = MISTFALL_BRIDGE_DECK.centerZ;
  // Center of Mistfall River bridge
  assert.equal(isOverBridgeDeck(bx, bz, MISTFALL_BRIDGE_DECK.deckTopY, decks), true);
  const centerFloorY = resolveBridgeFloorY(bx, bz, WATER_LEVEL + 1.3, -2.5, decks);
  assert.ok(
    Math.abs(centerFloorY - MISTFALL_BRIDGE_DECK.deckTopY) < 0.01,
    `Expected solid bridge deck floorY=${MISTFALL_BRIDGE_DECK.deckTopY}, got ${centerFloorY}`,
  );
  // Standing on bridge deck must NEVER trigger swimming!
  assert.equal(isInSwimmableWater(bx, bz, MISTFALL_BRIDGE_DECK.deckTopY, decks), false);

  // Off-bridge in Mistfall River (z = -18, centered in river) enters swimmable water cleanly
  const rx = riverCenterX(-18);
  assert.equal(isOverBridgeDeck(rx, -18, WATER_LEVEL - 0.3, decks), false);
  assert.equal(isInSwimmableWater(rx, -18, WATER_LEVEL - 0.3, decks), true);

  // Smooth riverbank climb-out when swimming east toward the right riverbank from near shore
  const nearEastBankX = rx + 6.4;
  const climbEast = evaluateRiverbankClimbOut(nearEastBankX, -18, 4.0, 0, decks);
  assert.equal(climbEast.canClimbOut, true);
  assert.ok(climbEast.targetY >= WATER_LEVEL - 0.25);

  // Mid-river swimming stays in water (no premature climb-out)
  const midRiver = evaluateRiverbankClimbOut(rx, -18, 0, -4.0, decks);
  assert.equal(midRiver.canClimbOut, false);
});

test('V11.1 Koda 8-second pet cooldown blocks immediate spam and allows petting after 8000ms', () => {
  assert.equal(KODA_PET_COOLDOWN_MS, 8000);
  const first = evaluateKodaPetAction(1000, null);
  assert.equal(first.allowed, true);
  assert.equal(first.remainingMs, 0);

  const spam1 = evaluateKodaPetAction(1500, 1000);
  assert.equal(spam1.allowed, false);
  assert.equal(spam1.remainingSec, 8);

  const spamMid = evaluateKodaPetAction(5200, 1000);
  assert.equal(spamMid.allowed, false);
  assert.equal(spamMid.remainingSec, 4);

  const afterCooldown = evaluateKodaPetAction(9000, 1000);
  assert.equal(afterCooldown.allowed, true);
  assert.equal(afterCooldown.remainingMs, 0);
});

test('V11.1 Virtual Magnetic Aim Assist respects toggle, mobile/desktop cone, occlusion, friendly exclusion, and hysteresis', () => {
  // Disabled -> never locks
  const offRes = evaluateMagneticAimAssist({
    enabled: false,
    isMobile: true,
    originX: 0,
    originY: 1.6,
    originZ: 0,
    forwardX: 0,
    forwardY: 0,
    forwardZ: -1,
    maxRange: 80,
    previousTargetId: null,
    candidates: [
      { id: 'e1', name: 'Trooper', x: 0, y: 1.6, z: -20, alive: true, isHostile: true, occluded: false },
    ],
  });
  assert.equal(offRes, null);

  // Target at ~12 degrees off center: locks on Mobile (14° cone) but NOT on Desktop (10° cone)
  const angle12X = Math.sin((12 * Math.PI) / 180) * 20;
  const angle12Z = -Math.cos((12 * Math.PI) / 180) * 20;
  const candidates12 = [
    { id: 'e_dead', name: 'Dead', x: 0, y: 1.6, z: -15, alive: false, isHostile: true, occluded: false },
    { id: 'ally', name: 'Mira', x: 0, y: 1.6, z: -12, alive: true, isHostile: false, occluded: false },
    { id: 'e_wall', name: 'Occluded', x: 0, y: 1.6, z: -18, alive: true, isHostile: true, occluded: true },
    { id: 'e_12', name: 'Flanker', x: angle12X, y: 1.6, z: angle12Z, alive: true, isHostile: true, occluded: false },
  ];

  const desktopMiss = evaluateMagneticAimAssist({
    enabled: true,
    isMobile: false,
    originX: 0,
    originY: 1.6,
    originZ: 0,
    forwardX: 0,
    forwardY: 0,
    forwardZ: -1,
    maxRange: 80,
    previousTargetId: null,
    candidates: candidates12,
  });
  assert.equal(desktopMiss, null, '12° target should be outside 10° desktop cone');

  const mobileLock = evaluateMagneticAimAssist({
    enabled: true,
    isMobile: true,
    originX: 0,
    originY: 1.6,
    originZ: 0,
    forwardX: 0,
    forwardY: 0,
    forwardZ: -1,
    maxRange: 80,
    previousTargetId: null,
    candidates: candidates12,
  });
  assert.ok(mobileLock !== null, '12° target should lock within 14° mobile cone');
  assert.equal(mobileLock?.id, 'e_12');

  // Lock hysteresis keeps desktop lock alive at 11.5° when previousTargetId matches (10° + 2.2° = 12.2°)
  const angle115X = Math.sin((11.5 * Math.PI) / 180) * 20;
  const angle115Z = -Math.cos((11.5 * Math.PI) / 180) * 20;
  const hysteresisHold = evaluateMagneticAimAssist({
    enabled: true,
    isMobile: false,
    originX: 0,
    originY: 1.6,
    originZ: 0,
    forwardX: 0,
    forwardY: 0,
    forwardZ: -1,
    maxRange: 80,
    previousTargetId: 'e_115',
    candidates: [
      { id: 'e_115', name: 'Scout', x: angle115X, y: 1.6, z: angle115Z, alive: true, isHostile: true, occluded: false },
    ],
  });
  assert.ok(hysteresisHold !== null);
  assert.equal(hysteresisHold?.id, 'e_115');
});

import fs from 'node:fs';
import path from 'node:path';
import {
  QUICK_MEDKIT_CREDIT_COST,
  evaluateQuickMedkitPurchase,
  findSafeExteriorSpawnPoint,
  isPointClearOfColliders,
  sanitizeSaveSlotData,
} from './rules';

test('Dec 19 Fix 4: Mobile aim-assist widens cone to 20° and hysteresis to 4.5° (holds at 23°, drops fresh)', () => {
  const angle18X = Math.sin((18 * Math.PI) / 180) * 20;
  const angle18Z = -Math.cos((18 * Math.PI) / 180) * 20;
  const lock18 = evaluateMagneticAimAssist({
    enabled: true,
    isMobile: true,
    originX: 0,
    originY: 1.6,
    originZ: 0,
    forwardX: 0,
    forwardY: 0,
    forwardZ: -1,
    maxRange: 80,
    previousTargetId: null,
    candidates: [{ id: 'm18', name: 'Raider', x: angle18X, y: 1.6, z: angle18Z, alive: true, isHostile: true, occluded: false }],
  });
  assert.ok(lock18 !== null && lock18.id === 'm18', '18° target must lock within upgraded 20° mobile cone');

  const angle23X = Math.sin((23 * Math.PI) / 180) * 20;
  const angle23Z = -Math.cos((23 * Math.PI) / 180) * 20;
  const freshMiss23 = evaluateMagneticAimAssist({
    enabled: true,
    isMobile: true,
    originX: 0,
    originY: 1.6,
    originZ: 0,
    forwardX: 0,
    forwardY: 0,
    forwardZ: -1,
    maxRange: 80,
    previousTargetId: null,
    candidates: [{ id: 'm23', name: 'Raider', x: angle23X, y: 1.6, z: angle23Z, alive: true, isHostile: true, occluded: false }],
  });
  assert.equal(freshMiss23, null, '23° target must NOT freshly acquire outside 20° cone');

  const hysteresisHold23 = evaluateMagneticAimAssist({
    enabled: true,
    isMobile: true,
    originX: 0,
    originY: 1.6,
    originZ: 0,
    forwardX: 0,
    forwardY: 0,
    forwardZ: -1,
    maxRange: 80,
    previousTargetId: 'm23',
    candidates: [{ id: 'm23', name: 'Raider', x: angle23X, y: 1.6, z: angle23Z, alive: true, isHostile: true, occluded: false }],
  });
  assert.ok(hysteresisHold23 !== null && hysteresisHold23.id === 'm23', '23° locked target must hold inside 20° + 4.5° mobile hysteresis');
});

test('Dec 19 Fix 7: findSafeExteriorSpawnPoint evades cabin AABB colliders and water with >= 1.6m clearance', () => {
  const cabinWall = { minX: -2, maxX: 4, minZ: -2, maxZ: 4, maxY: 5 };
  const spawn = findSafeExteriorSpawnPoint(1, 1, [cabinWall], {
    minClearance: 1.6,
    waterLevel: 0,
    heightFn: () => 2.0,
    cameraCheckDist: 3.2,
  });
  assert.equal(
    isPointClearOfColliders(spawn.x, spawn.z, [cabinWall], 1.6),
    true,
    `Spawn (${spawn.x.toFixed(2)}, ${spawn.z.toFixed(2)}) must stay >= 1.6m clear of cabin wall`,
  );
  assert.ok(spawn.y >= 0.45);
});

test('Dec 19 Fix 8: evaluateQuickMedkitPurchase deducts 50 CR, respects max cap 5, and blocks insufficient credits', () => {
  assert.equal(QUICK_MEDKIT_CREDIT_COST, 50);
  const ok = evaluateQuickMedkitPurchase(410, 0, 5, 50);
  assert.deepEqual(ok, { purchased: true, nextCredits: 360, nextMedkits: 1, reason: 'ok' });

  const full = evaluateQuickMedkitPurchase(410, 5, 5, 50);
  assert.deepEqual(full, { purchased: false, nextCredits: 410, nextMedkits: 5, reason: 'full' });

  const broke = evaluateQuickMedkitPurchase(40, 1, 5, 50);
  assert.deepEqual(broke, { purchased: false, nextCredits: 40, nextMedkits: 1, reason: 'insufficient_credits' });
});

test('Dec 19 Fix 1: sanitizeSaveSlotData recovers malformed missionId, NaN coords, and missing arrays cleanly', () => {
  const clean = sanitizeSaveSlotData(
    {
      missionId: 'nonexistent_mission',
      playerX: Number.NaN,
      playerZ: Infinity,
      hp: -50,
      lives: Number.NaN,
      credits: -999,
      intelIds: null as unknown as string[],
      squadTrust: undefined as unknown as Record<string, number>,
    },
    ['m1_ashes', 'm2_bridge'],
    'm1_ashes',
  );
  assert.equal(clean.missionId, 'm1_ashes');
  assert.equal(Number.isFinite(clean.playerX), true);
  assert.equal(Number.isFinite(clean.playerZ), true);
  assert.equal(clean.hp, 20);
  assert.equal(clean.lives, 3);
  assert.equal(clean.credits, 0);
  assert.deepEqual(clean.intelIds, []);
  assert.deepEqual(clean.squadTrust, { mira: 60, viktor: 55, viper: 50 });
});

test('Dec 19 Fixes 2/3/5/6/8/10: static integration checks for all Android audit patches', () => {
  const root = process.cwd();
  const mainAct = fs.readFileSync(path.join(root, 'android/app/src/main/java/com/throneofimmortals/game/MainActivity.java'), 'utf8');
  assert.ok(mainAct.includes('public void onStop()'), 'MainActivity must override onStop()');
  assert.ok(mainAct.includes('stopTtsSynchronously()'), 'MainActivity must stop TTS synchronously');
  assert.ok(mainAct.includes('EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS'), 'MainActivity STT must set Bengali-friendly silence timeout');

  const voiceSrc = fs.readFileSync(path.join(root, 'src/game/bengaliVoice.ts'), 'utf8');
  assert.ok(voiceSrc.includes("'pagehide'"), 'bengaliVoice must listen to pagehide');
  assert.ok(voiceSrc.includes('window.speechSynthesis?.cancel()'), 'bengaliVoice must cancel speechSynthesis on background');

  const modalsSrc = fs.readFileSync(path.join(root, 'src/components/GameModals.tsx'), 'utf8');
  assert.ok(modalsSrc.includes('graphics-preset-ultra_legend') || modalsSrc.includes("id: 'ultra_legend'"), 'GameModals must expose Preset 5 ULTRA LEGEND card');
  assert.ok(!modalsSrc.includes("preset.id === 'ultra' && currentQ === 'ultra_legend'"), 'ultra_legend must not collapse into ultra');

  const hudSrc = fs.readFileSync(path.join(root, 'src/components/GameHUD.tsx'), 'utf8');
  assert.ok(hudSrc.includes('btn-hud-buy-medkit'), 'GameHUD must render +50 CR medkit quick-buy button');
  assert.ok(hudSrc.includes('aim-assist-lock-diamond'), 'GameHUD must render aim-assist lock diamond pulse');

  const engineSrc = fs.readFileSync(path.join(root, 'src/game/engine.ts'), 'utf8');
  assert.ok(engineSrc.includes('this.touchFireActive'), 'engine must include touchFireActive in aim-assist');
  assert.ok(engineSrc.includes("this.posture === 'swimming' ? amount * 0.5 : amount"), 'engine must halve damage while swimming');
  assert.ok(engineSrc.includes('public buyQuickMedkit(): void'), 'engine must expose buyQuickMedkit()');
});

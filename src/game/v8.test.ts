import test from 'node:test';
import assert from 'node:assert/strict';
import { SoundEngine } from './audio';
import {
  analyzeAudioBufferLoudness,
  BengaliVoiceManager,
  buildNeuralIndexedDbKey,
  buildVoiceCacheKey,
  chunkBengaliScriptIntoClauses,
  classifyVoiceGender,
  computeNeuralCacheKey,
  computeVoiceParityParams,
  describeSpeechRateForStyle,
  formatBengaliNeuralText,
  hashVoiceText,
  hasWavOrMp3Header,
  isValidWavBuffer,
  loadPersistedVoiceSettings,
  NEURAL_VOICE_CONFIG_STORAGE_KEY,
  normalizeBengaliTacticalCodeSwitching,
  normalizeLangTag,
  parseAndroidNativeVoicesJson,
  parseWavHeaderInfo,
  pcm16Base64ToAudioBuffer,
  pcm16LittleEndianToFloat32,
  prepareNarrationText,
  prepareTacticalPronunciation,
  rankVoicesForLanguage,
  REFERENCE_VOICE_STYLE_BLUEPRINT,
  resolveOptionalStudioClipCandidates,
  savePersistedVoiceSettings,
  selectTextForVoiceLanguage,
  stripVoiceProsodyTags,
  TACTICAL_PRONUNCIATION_DICTIONARY,
  VOICE_PREVIEW_CALIBRATION_BN,
  VOICE_PROFILES,
  VOICE_SETTINGS_STORAGE_KEY,
  VOICE_STYLE_BLUEPRINT_VERSION,
  VOICE_TACTICAL_TEST_LINE_BN,
  VOICE_TEST_LINE_BN,
  VoiceClipCache,
  voiceMatchesLanguage,
  type VoiceDescriptor,
  type VoiceSpeakRequest,
} from './bengaliVoice';
import { DEFAULT_CUSTOMIZATION, DEFAULT_SETTINGS, DIALOGUE_NODES, ENDING_CATALOG, MISSION_BN_BRIEFINGS, TRAILER_SCENES } from './data';
import {
  KavachGuideBot,
  RESTRICTED_ZONES,
  canApplyPlayerDamage,
  checkRestrictedZoneBoundary,
} from './guideBot';
import { isValidLocalGltfPath, tryLoadOptionalLocalGltf, tryLoadOptionalLocalGltfWithAnimations } from './models';
import {
  compareSaveConflicts,
  computeRankFromXp,
  formatConnectionStatusLabel,
  onlineService,
  validateLeaderboardSubmission,
} from './onlineService';
import type { SaveSlotData } from './types';

test('normalizeLangTag & voiceMatchesLanguage strictly isolate Bengali from English', () => {
  assert.equal(normalizeLangTag('bn_IN'), 'bn-in');
  assert.equal(voiceMatchesLanguage('bn-IN', 'bn'), true);
  assert.equal(voiceMatchesLanguage('bn_BD', 'bn'), true);
  assert.equal(voiceMatchesLanguage('bn', 'bn'), true);
  assert.equal(voiceMatchesLanguage('en-IN', 'bn'), false);
  assert.equal(voiceMatchesLanguage('en-US', 'bn'), false);
  assert.equal(voiceMatchesLanguage('hi-IN', 'bn'), false);
});

test('rankVoicesForLanguage prefers bn-IN Google/Natural > bn-BD > generic bn and returns null if only English exists', () => {
  const mixed: VoiceDescriptor[] = [
    { voiceURI: 'en1', name: 'Google US English', lang: 'en-US', localService: false },
    { voiceURI: 'bn_bd', name: 'Bengali Bangladesh', lang: 'bn-BD', localService: true },
    { voiceURI: 'bn_in_local', name: 'Bengali India Offline', lang: 'bn-IN', localService: true },
    { voiceURI: 'bn_in_google', name: 'Google বাংলা (ভারত)', lang: 'bn-IN', localService: false },
  ];

  const rankedBn = rankVoicesForLanguage(mixed, 'bn');
  assert.equal(rankedBn.selected?.voiceURI, 'bn_in_google');
  assert.equal(rankedBn.ranked.length, 3);
  assert.equal(rankedBn.ranked[1].voiceURI, 'bn_in_local');
  assert.equal(rankedBn.ranked[2].voiceURI, 'bn_bd');

  // Preferred URI override wins if language matches
  const preferred = rankVoicesForLanguage(mixed, 'bn', 'bn_bd');
  assert.equal(preferred.selected?.voiceURI, 'bn_bd');

  // Strict fallback: English-only list MUST return null for Bengali (never read Bengali via English voice)
  const englishOnly: VoiceDescriptor[] = [
    { voiceURI: 'en1', name: 'Google US English', lang: 'en-US', localService: false },
    { voiceURI: 'en2', name: 'English India', lang: 'en-IN', localService: true },
  ];
  const noBn = rankVoicesForLanguage(englishOnly, 'bn');
  assert.equal(noBn.selected, null);
  assert.equal(noBn.ranked.length, 0);
});

test('selectTextForVoiceLanguage never cross-feeds mismatched language scripts', () => {
  assert.equal(
    selectTextForVoiceLanguage({ bnText: 'স্বাগতম', enText: 'Welcome' }, 'bn'),
    'স্বাগতম',
  );
  assert.equal(
    selectTextForVoiceLanguage({ enText: 'English only line' }, 'bn'),
    null,
  );
  assert.equal(
    selectTextForVoiceLanguage({ bnText: 'স্বাগতম', enText: 'Welcome' }, 'en'),
    'Welcome',
  );
});

test('SoundEngine hard-pauses BGM while voice speaks and resumes smoothly after 400ms delay', async () => {
  const sound = new SoundEngine();
  sound.applySettings({
    ...DEFAULT_SETTINGS,
    masterVolume: 0.8,
    musicVolume: 0.5,
    muted: false,
  });

  const normalGain = sound.getTargetMusicGain();
  assert.ok(normalGain > 0);
  assert.equal(sound.isMusicDucked(), false);

  sound.setVoiceDuck('bengali_voice', true);
  assert.equal(sound.isMusicDucked(), true);
  assert.equal(sound.getTargetMusicGain(), 0);

  // Reference-counted: second token keeps BGM hard-paused after first releases
  sound.setVoiceDuck('dialogue', true);
  sound.setVoiceDuck('bengali_voice', false);
  assert.equal(sound.isMusicDucked(), true);
  assert.equal(sound.getTargetMusicGain(), 0);

  // Releasing final token keeps BGM paused during the 400ms grace window, then restores cleanly
  sound.setVoiceDuck('dialogue', false);
  assert.equal(sound.getTargetMusicGain(), 0);
  await new Promise((r) => setTimeout(r, 450));
  assert.equal(sound.isMusicDucked(), false);
  assert.ok(Math.abs(sound.getTargetMusicGain() - normalGain) < 0.0001);

  sound.setVoiceDuck('stuck', true);
  sound.clearVoiceDucking();
  assert.equal(sound.isMusicDucked(), false);
  sound.dispose();
});

test('Rule C: canApplyPlayerDamage blocks player damage to Koda and friendly/neutral targets, allows hostiles', () => {
  assert.deepEqual(canApplyPlayerDamage('player', 'companion'), {
    allowed: false,
    reason: 'companion_protected',
  });
  assert.deepEqual(canApplyPlayerDamage('player', 'friendly'), {
    allowed: false,
    reason: 'friendly_fire_blocked',
  });
  assert.deepEqual(canApplyPlayerDamage('player', 'neutral'), {
    allowed: false,
    reason: 'friendly_fire_blocked',
  });
  assert.deepEqual(canApplyPlayerDamage('player', 'hostile'), { allowed: true });
  assert.deepEqual(canApplyPlayerDamage('enemy', 'friendly'), { allowed: true });
});

test('Rule D: checkRestrictedZoneBoundary blocks premature Fuel Depot K-7 & Bastion Black and unlocks cleanly', () => {
  // Act I: Fuel Depot K-7 (56, 18, r=20) is locked
  const depotLocked = checkRestrictedZoneBoundary(56, 20, 'm1_ashes', [], false);
  assert.equal(depotLocked.blocked, true);
  assert.equal(depotLocked.zone?.id, 'fuel_depot_k7');
  const pushedDist = Math.hypot(depotLocked.pushX - 56, depotLocked.pushZ - 18);
  assert.ok(pushedDist > 20, 'Pushback coordinate must lie strictly outside locked radius');

  // Act II: Fuel Depot K-7 is unlocked, Bastion Black (-12, -76, r=26) remains locked
  const depotUnlocked = checkRestrictedZoneBoundary(56, 20, 'm2_supply', ['m1_ashes'], false);
  assert.equal(depotUnlocked.blocked, false);

  const bastionLocked = checkRestrictedZoneBoundary(-12, -70, 'm2_supply', ['m1_ashes'], false);
  assert.equal(bastionLocked.blocked, true);
  assert.equal(bastionLocked.zone?.id, 'bastion_black');

  // Act IV or campaignCompleted: Bastion Black is completely open (never blocks Act IV or 4 endings)
  const bastionAct4 = checkRestrictedZoneBoundary(-12, -70, 'm4_throne', ['m1_ashes', 'm2_supply', 'm3_betrayal'], false);
  assert.equal(bastionAct4.blocked, false);

  const bastionFreeRoam = checkRestrictedZoneBoundary(-12, -70, 'm1_ashes', [], true);
  assert.equal(bastionFreeRoam.blocked, false);
});

test('KavachGuideBot Rules A-E: mission brief once, wrong-way >35m/>8s, combat suppression, friendly-fire & cooldowns', () => {
  const spoken: VoiceSpeakRequest[] = [];
  const bot = new KavachGuideBot((req) => {
    spoken.push(req);
    return true;
  });

  bot.resetCampaignState('m1_ashes', [], false);

  // Rule A: Mission start briefing fires once per mission
  const m1First = bot.onMissionStarted('m1_ashes', 1000);
  assert.ok(m1First);
  assert.equal(m1First?.kind, 'briefing');
  assert.equal(bot.onMissionStarted('m1_ashes', 2000), null);

  // Rule A manual Ask Guide responds with live distance and pulses compass
  const manual = bot.requestGuidance('m1_ashes', 42.4, 5000);
  assert.ok(manual);
  assert.equal(manual?.kind, 'guidance');
  assert.ok(manual?.bnText.includes('42'));
  assert.equal(manual?.pulseCompass, true);

  // Rule B: Wrong-way >35m drift sustained >8s triggers alert (suppressed in combat)
  assert.equal(
    bot.evaluateTick(
      {
        phase: 'playing',
        missionId: 'm1_ashes',
        objectiveDistance: 50,
        alertLevel: 'clear',
        hp: 100,
        maxHp: 100,
        ammoInMag: 30,
        reserveAmmo: 90,
        completedMissions: [],
        campaignCompleted: false,
      },
      10_000,
    ),
    null,
  );

  // Drift >35m away -> starts timer at 11_000ms
  assert.equal(
    bot.evaluateTick(
      {
        phase: 'playing',
        missionId: 'm1_ashes',
        objectiveDistance: 92,
        alertLevel: 'clear',
        hp: 100,
        maxHp: 100,
        ammoInMag: 30,
        reserveAmmo: 90,
        completedMissions: [],
        campaignCompleted: false,
      },
      11_000,
    ),
    null,
  );

  // Still drifting at 19_500ms (>=8s sustained) -> fires Bengali wrong-way alert
  const wrongWay = bot.evaluateTick(
    {
      phase: 'playing',
      missionId: 'm1_ashes',
      objectiveDistance: 95,
      alertLevel: 'clear',
      hp: 100,
      maxHp: 100,
      ammoInMag: 30,
      reserveAmmo: 90,
      completedMissions: [],
      campaignCompleted: false,
    },
    19_500,
  );
  assert.ok(wrongWay);
  assert.equal(wrongWay?.kind, 'wrong_way');
  assert.ok(wrongWay?.bnText.includes('ভুল পথে'));

  // Rule C: Koda friendly-fire warning has critical priority & 12s anti-spam cooldown
  const ff1 = bot.onFriendlyFireAttempt('Koda', true, 25_000);
  assert.ok(ff1);
  assert.equal(ff1?.priority, 'critical');
  assert.ok(ff1?.bnText.includes('কোডা'));
  assert.equal(bot.onFriendlyFireAttempt('Koda', true, 30_000), null); // within 12s cooldown
  assert.ok(bot.onFriendlyFireAttempt('Koda', true, 38_000)); // after cooldown

  // Rule D: Zone entry warning + Bengali unlock announcement when transitioning to Act II
  const lockedWarn = bot.onRestrictedZoneEntry(RESTRICTED_ZONES[0], 40_000);
  assert.ok(lockedWarn);
  assert.equal(lockedWarn?.kind, 'locked_zone');

  const unlockedMsg = bot.syncZoneUnlocks('m2_supply', ['m1_ashes'], false, 50_000);
  assert.ok(unlockedMsg);
  assert.equal(unlockedMsg?.kind, 'zone_unlocked');
  assert.ok(unlockedMsg?.bnText.includes('আনলক'));

  // Rule C (Part A): Aiming at Koda / ally triggers target warning with 14s cooldown
  const aimWarn = bot.onFriendlyTargetAimed('Koda', true, 52_000);
  assert.ok(aimWarn);
  assert.equal(aimWarn?.priority, 'critical');
  assert.ok(aimWarn?.bnText.includes('Koda'));
  assert.equal(bot.onFriendlyTargetAimed('Koda', true, 58_000), null); // within 14s cooldown

  // Rule B false-positive guard: driving a vehicle with 42m drift (<55m vehicle threshold) must NOT warn
  assert.equal(
    bot.evaluateTick(
      {
        phase: 'playing',
        missionId: 'm2_supply',
        objectiveDistance: 30,
        alertLevel: 'clear',
        hp: 100,
        maxHp: 100,
        ammoInMag: 10,
        reserveAmmo: 30,
        completedMissions: ['m1_ashes'],
        campaignCompleted: false,
        isInVehicle: true,
      },
      53_000,
    ),
    null,
  );
  assert.equal(
    bot.evaluateTick(
      {
        phase: 'playing',
        missionId: 'm2_supply',
        objectiveDistance: 72,
        alertLevel: 'clear',
        hp: 100,
        maxHp: 100,
        ammoInMag: 10,
        reserveAmmo: 30,
        completedMissions: ['m1_ashes'],
        campaignCompleted: false,
        isInVehicle: true,
      },
      62_500,
    ),
    null,
  );

  // Rule E: Low HP contextual tip with anti-spam cooldown
  const lowHp = bot.evaluateTick(
    {
      phase: 'playing',
      missionId: 'm2_supply',
      objectiveDistance: 40,
      alertLevel: 'combat',
      hp: 18,
      maxHp: 100,
      ammoInMag: 10,
      reserveAmmo: 30,
      completedMissions: ['m1_ashes'],
      campaignCompleted: false,
    },
    70_000,
  );
  assert.ok(lowHp);
  assert.equal(lowHp?.kind, 'combat_tip');
  assert.ok(spoken.length >= 7);
});

test('All story dialogue nodes, missions, and trailer scenes include Bengali localization', () => {
  for (const [id, node] of Object.entries(DIALOGUE_NODES)) {
    assert.ok(node.translations?.bn && node.translations.bn.trim().length > 5, `Missing bn translation on ${id}`);
  }
  for (const scene of TRAILER_SCENES) {
    assert.ok(scene.bnText && scene.bnText.trim().length > 5, `Missing bnText on trailer scene ${scene.title}`);
  }
  assert.equal(Object.keys(MISSION_BN_BRIEFINGS).length, 6);
});

test('BengaliVoiceManager prioritizes AndroidNativeTTS bridge with ducking and clean stop', () => {
  const calls: Array<{ text: string; langTag: string; rate: number; pitch: number }> = [];
  let stopCount = 0;
  let ready = false;
  let bnAvailable = true;
  const duckEvents: Array<{ token: string; active: boolean }> = [];

  const prevWindow = (globalThis as unknown as { window?: unknown }).window;
  (globalThis as unknown as { window: Record<string, unknown> }).window = {
    AndroidNativeTTS: {
      isAvailable: () => ready,
      hasBengaliVoice: () => ready && bnAvailable,
      speak: (text: string, langTag: string, rate: number, pitch: number) => {
        calls.push({ text, langTag, rate, pitch });
        return true;
      },
      stop: () => {
        stopCount += 1;
      },
    },
    setTimeout: () => 1,
    clearTimeout: () => undefined,
  };

  try {
    const mgr = new BengaliVoiceManager();
    mgr.setDuckCallback((token, active) => duckEvents.push({ token, active }));
    mgr.configure({ enabled: true, muted: false, language: 'bn' });

    // Before async TTS init finishes, bridge reports loading and unavailable voice honestly
    const initSnap = mgr.getSnapshot();
    assert.equal(initSnap.supported, true);
    assert.equal(initSnap.status, 'loading');
    assert.equal(initSnap.bengaliVoiceAvailable, false);
    assert.equal(initSnap.selectedVoice, null);

    // Native ready event transitions cleanly to idle with Bengali voice available
    ready = true;
    mgr.handleNativeEvent({ type: 'native-tts-ready', available: true, hasBengaliVoice: true });
    const snap = mgr.getSnapshot();
    assert.equal(snap.supported, true);
    assert.equal(snap.status, 'idle');
    assert.equal(snap.bengaliVoiceAvailable, true);
    assert.equal(snap.selectedVoice?.lang, 'bn-IN');

    // Speak accepts request ('loading' until native onStart fires)
    const ok = mgr.speak({
      id: 'native_test_line_1',
      priority: 'normal',
      bnText: 'মিশন শুরু হলো।',
      enText: 'Mission started.',
    });
    assert.equal(ok, true);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].langTag, 'bn-IN');
    assert.equal(calls[0].text, 'মিশন শুরু হলো।');
    assert.equal(mgr.getSnapshot().status, 'loading');

    // Queue a second line while first is in-flight
    const ok2 = mgr.speak({
      id: 'native_test_line_2',
      priority: 'normal',
      bnText: 'পরবর্তী লক্ষ্য চিহ্নিত হয়েছে।',
      enText: 'Next target marked.',
    });
    assert.equal(ok2, true);
    assert.equal(calls.length, 1);

    // Native onStart -> speaking + music ducking ON
    mgr.handleNativeEvent({ type: 'native-tts-start', utteranceId: 'toi_1', status: 'speaking' });
    assert.equal(mgr.getSnapshot().status, 'speaking');
    assert.ok(duckEvents.some((e) => e.token === 'bengali_voice' && e.active === true));

    // Native onDone -> releases ducking and immediately pumps second queued utterance
    mgr.handleNativeEvent({ type: 'native-tts-done', utteranceId: 'toi_1', status: 'done' });
    assert.equal(calls.length, 2);
    assert.equal(calls[1].text, 'পরবর্তী লক্ষ্য চিহ্নিত হয়েছে।');

    const testRes = mgr.testVoice();
    assert.equal(testRes.started, true);
    assert.equal(testRes.lang, 'bn-IN');

    mgr.stopAll();
    assert.ok(stopCount >= 1);
    assert.equal(mgr.getSnapshot().status, 'idle');
    assert.equal(duckEvents[duckEvents.length - 1]?.active, false);

    // Strict Bengali non-fallback: when Bengali voice is missing on Android, NEVER call bridge.speak or swap to en-US
    bnAvailable = false;
    const callsBeforeMissing = calls.length;
    const missingSnap = mgr.getSnapshot();
    assert.equal(missingSnap.bengaliVoiceAvailable, false);
    assert.equal(missingSnap.selectedVoice, null);
    assert.equal(missingSnap.status, 'unavailable');
    assert.equal(missingSnap.detailedStatus, 'BENGALI_VOICE_MISSING');
    assert.equal(
      missingSnap.statusMessageBn,
      'এই ফোনে বাংলা ভয়েস ডেটা পাওয়া যায়নি। বাংলা সাবটাইটেল চালু থাকবে।',
    );

    const blockedSpeak = mgr.speak({
      id: 'bn_without_voice',
      priority: 'critical',
      bnText: 'সাবধান, সামনে শত্রু!',
      enText: 'Warning, hostiles ahead!',
    });
    assert.equal(blockedSpeak, false);
    assert.equal(calls.length, callsBeforeMissing);

    const blockedTest = mgr.testVoice();
    assert.equal(blockedTest.started, false);
    assert.equal(blockedTest.voiceName, null);
    assert.match(blockedTest.reason, /No Bengali/i);

    // Switching explicitly to English works cleanly via en-US
    mgr.configure({ language: 'en' });
    const enSpeak = mgr.speak({
      id: 'en_explicit',
      priority: 'critical',
      bnText: 'সাবধান।',
      enText: 'Watch your perimeter.',
    });
    assert.equal(enSpeak, true);
    assert.equal(calls[calls.length - 1].langTag, 'en-US');
    assert.equal(calls[calls.length - 1].text, 'Watch your perimeter.');

    mgr.dispose();
  } finally {
    if (prevWindow === undefined) {
      delete (globalThis as unknown as { window?: unknown }).window;
    } else {
      (globalThis as unknown as { window?: unknown }).window = prevWindow;
    }
  }
});

test('Optional local GLTFLoader strictly enforces bundled local paths and never throws on invalid/remote inputs', async () => {
  assert.equal(isValidLocalGltfPath('./models/operator.glb'), true);
  assert.equal(isValidLocalGltfPath('models/rifle_v1.gltf'), true);
  assert.equal(isValidLocalGltfPath('./assets/models/koda.glb'), true);
  assert.equal(isValidLocalGltfPath('https://cdn.example.com/model.glb'), false);
  assert.equal(isValidLocalGltfPath('http://example.com/model.glb'), false);
  assert.equal(isValidLocalGltfPath('//cdn.example.com/model.glb'), false);
  assert.equal(isValidLocalGltfPath('../models/escape.glb'), false);
  assert.equal(isValidLocalGltfPath('data:model/gltf-binary;base64,AAAA'), false);
  assert.equal(isValidLocalGltfPath('./models/script.js'), false);

  assert.equal(await tryLoadOptionalLocalGltf('https://cdn.example.com/model.glb'), null);
  assert.equal(await tryLoadOptionalLocalGltf('./models/missing.glb'), null);
  assert.equal(await tryLoadOptionalLocalGltfWithAnimations('https://cdn.example.com/model.glb'), null);
  assert.equal(await tryLoadOptionalLocalGltfWithAnimations('./models/missing.glb'), null);
});

test('V9 Hybrid OnlineService: rank progression, anti-tamper leaderboard checks, cloud conflict diff, and offline events', () => {
  const rank1 = computeRankFromXp(0);
  const rankMid = computeRankFromXp(1800);
  const rankHigh = computeRankFromXp(9500);
  assert.equal(rank1.level, 1);
  assert.ok(rankMid.level > rank1.level);
  assert.ok(rankHigh.level > rankMid.level);
  assert.notEqual(rank1.rankTitle, rankHigh.rankTitle);

  // Valid leaderboard submission passes
  const validSub = validateLeaderboardSubmission({
    callsign: 'AARAV-09',
    score: 14500,
    kills: 24,
    headshots: 11,
    missionId: 'm4_throne',
    difficulty: 'veteran',
  });
  assert.equal(validSub.valid, true);

  // Tampered score > 500,000 is rejected
  const hugeScore = validateLeaderboardSubmission({
    callsign: 'AARAV-09',
    score: 999999,
    kills: 10,
    headshots: 2,
    missionId: 'm1_ashes',
    difficulty: 'normal',
  });
  assert.equal(hugeScore.valid, false);

  // Tampered headshots > kills + 5 is rejected
  const impossibleHeadshots = validateLeaderboardSubmission({
    callsign: 'AARAV-09',
    score: 4000,
    kills: 5,
    headshots: 18,
    missionId: 'm2_supply',
    difficulty: 'normal',
  });
  assert.equal(impossibleHeadshots.valid, false);

  // Too-short callsign is rejected
  const shortName = validateLeaderboardSubmission({
    callsign: 'A',
    score: 1200,
    kills: 3,
    headshots: 1,
    missionId: 'm1_ashes',
    difficulty: 'recruit',
  });
  assert.equal(shortName.valid, false);

  // Cloud save conflict comparison covers all 4 cases
  const baseSave: SaveSlotData = {
    schemaVersion: 2,
    slotId: 'autosave',
    savedAt: '2026-12-07T02:00:00.000Z',
    missionId: 'm2_supply',
    missionTitle: 'ACT II',
    checkpointName: 'Depot',
    playerX: 10,
    playerZ: 20,
    hp: 95,
    lives: 3,
    credits: 400,
    score: 1200,
    kills: 6,
    intelIds: ['intel_1'],
    completedMissions: ['m1_ashes'],
    storyFlags: [],
    dialogueChoices: {},
    squadTrust: { mira: 65, viper: 55, viktor: 40 },
    squadRecruited: { mira: true, viper: true, viktor: true },
    kodaBondXp: 35,
    kodaHunger: 80,
    customization: DEFAULT_CUSTOMIZATION,
    unlockedEndings: [],
    campaignCompleted: false,
    newGamePlus: false,
    timeOfDay: 10,
  };

  assert.equal(compareSaveConflicts(null, null).status, 'in_sync');
  assert.equal(compareSaveConflicts(baseSave, null).status, 'local_only');
  assert.equal(compareSaveConflicts(null, baseSave).status, 'cloud_only');
  assert.equal(compareSaveConflicts(baseSave, { ...baseSave }).status, 'in_sync');
  const conflict = compareSaveConflicts(baseSave, {
    ...baseSave,
    savedAt: '2026-12-07T03:00:00.000Z',
    missionId: 'm3_betrayal',
    score: 2600,
  });
  assert.equal(conflict.status, 'conflict');

  // Record offline gameplay events, verify challenge progress & DLC pack toggle never throw
  const beforeXp = onlineService.getState().profile.xp;
  onlineService.recordGameplayEvent({ type: 'headshot', score: 240 });
  const afterXp = onlineService.getState().profile.xp;
  assert.ok(afterXp > beforeXp);

  const manifest = onlineService.getState().dlcManifest;
  assert.ok(manifest.length >= 3, 'Expected manifest-driven DLC catalog');
  const bundled = manifest.find((p) => p.bundledOffline);
  assert.ok(bundled && bundled.status === 'installed', 'Bundled PBR pack must report installed');
  const optionalPack = manifest.find((p) => !p.bundledOffline);
  assert.ok(
    optionalPack && (optionalPack.status === 'not_configured' || optionalPack.status === 'offline'),
    'Unconfigured optional DLC must report honest not_configured/offline state',
  );
});

test('V9 SoundEngine headshot tone and optional audio bank degrade gracefully in Node/headless', () => {
  const sound = new SoundEngine();
  assert.doesNotThrow(() => sound.playHeadshot());
  assert.doesNotThrow(() => sound.playUiTone('headshot'));
  assert.doesNotThrow(() => sound.playGunshot('sniper'));
  sound.dispose();
});

test('V9 Zero-Config OnlineService: default OFFLINE MODE (READY) badge and strict URL validator', () => {
  const defaultCfg = onlineService.loadRuntimeConfig();
  assert.deepEqual(defaultCfg, { enabled: false, projectId: '', databaseUrl: '' });
  assert.equal(formatConnectionStatusLabel('OFFLINE_MODE'), 'OFFLINE MODE (READY)');
  assert.equal(formatConnectionStatusLabel('DATABASE_REACHABLE'), 'CLOUD SYNC CONNECTED');
  assert.equal(formatConnectionStatusLabel('AUTHENTICATION_REQUIRED'), 'AUTHENTICATION REQUIRED');
  assert.equal(
    onlineService.isValidFirebaseConfig({
      enabled: true,
      projectId: 'throne-of-immortals',
      databaseUrl: 'https://throne-of-immortals-default-rtdb.firebaseio.com',
    }),
    true,
  );
  assert.equal(
    onlineService.isValidFirebaseConfig({
      enabled: true,
      projectId: 'throne-of-immortals',
      databaseUrl: 'https://attackerfirebaseio.com',
    }),
    false,
  );
  assert.equal(
    onlineService.isValidFirebaseConfig({
      enabled: true,
      projectId: 'disabled',
      databaseUrl: 'offline-local',
    }),
    false,
  );
});

test('Studio Bengali Voice Engine: Male & Female strict parity lock, 0%-150% loudness, and bn-IN gender voice ranking', () => {
  const maleParity = computeVoiceParityParams('male', 1.0, 1.0);
  const femaleParity = computeVoiceParityParams('female', 1.0, 1.0);

  // Strict Parity Lock: identical rate, identical pause cadence, identical loudness/volume
  assert.equal(maleParity.rate, 1.0);
  assert.equal(femaleParity.rate, 1.0);
  assert.equal(maleParity.pauseScale, 1.0);
  assert.equal(femaleParity.pauseScale, 1.0);
  assert.equal(maleParity.utteranceVolume, femaleParity.utteranceVolume);
  assert.equal(maleParity.gainMultiplier, femaleParity.gainMultiplier);
  assert.equal(maleParity.pitch, 0.98);
  assert.equal(femaleParity.pitch, 1.0);

  // 150% loudness boost scales gainMultiplier up to 1.5 while keeping utteranceVolume clamped at 1.0
  const boostedMale = computeVoiceParityParams('male', 1.5, 1.0);
  const boostedFemale = computeVoiceParityParams('female', 1.5, 1.0);
  assert.equal(boostedMale.gainMultiplier, 1.5);
  assert.equal(boostedFemale.gainMultiplier, 1.5);
  assert.equal(boostedMale.utteranceVolume, 1.0);
  assert.equal(boostedFemale.utteranceVolume, 1.0);

  // Gender classification & ranking for bn-IN voices
  assert.equal(classifyVoiceGender('bn-in-x-bnm-network', 'Google বাংলা পুরুষ'), 'male');
  assert.equal(classifyVoiceGender('bn-in-x-bnf-network', 'Google বাংলা মহিলা'), 'female');

  const bnVoices: VoiceDescriptor[] = [
    { voiceURI: 'bn-in-x-bnf-local', name: 'Google বাংলা (ভারত) Female', lang: 'bn-IN', localService: true },
    { voiceURI: 'bn-in-x-bnm-local', name: 'Google বাংলা (ভারত) Male', lang: 'bn-IN', localService: true },
  ];

  const rankedMale = rankVoicesForLanguage(bnVoices, 'bn', '', 'male');
  const rankedFemale = rankVoicesForLanguage(bnVoices, 'bn', '', 'female');
  assert.equal(rankedMale.selected?.voiceURI, 'bn-in-x-bnm-local');
  assert.equal(rankedFemale.selected?.voiceURI, 'bn-in-x-bnf-local');
});

test('Studio Bengali Voice Engine: expressive clause chunking (110ms/240ms/280ms), code-switching polish, and 5-arg AndroidNativeTTS gender parity', () => {
  const normalized = normalizeBengaliTacticalCodeSwitching('Command Post থেকে Sniper Rifle ও Radar তৈরি—কভচ অনলাইন!');
  assert.ok(normalized.includes(' — '), 'Em-dash should be padded for clean studio pause');

  const cinematicClauses = chunkBengaliScriptIntoClauses(
    'কমান্ডার, কভচ ট্যাকটিক্যাল সিস্টেম অনলাইন। আপনি কি প্রস্তুত? মিশনের জন্য এগিয়ে যান!',
    'cinematic_enhanced',
  );
  assert.equal(cinematicClauses.length, 4);
  assert.equal(cinematicClauses[0].pauseAfterMs, 110); // comma pause
  assert.equal(cinematicClauses[1].pauseAfterMs, 240); // danda pause
  assert.equal(cinematicClauses[2].pauseAfterMs, 280); // question mark pause
  assert.equal(cinematicClauses[3].pauseAfterMs, 0); // final clause has 0 trailing delay

  const tacticalClauses = chunkBengaliScriptIntoClauses(
    'কমান্ডার, শত্রু সামনে। কভার নিন!',
    'fast_tactical',
  );
  assert.equal(tacticalClauses[0].pauseAfterMs, 60);
  assert.equal(tacticalClauses[1].pauseAfterMs, 120);

  // Test 5-arg AndroidNativeTTS bridge receiving 'male' vs 'female' with identical rate & volume
  const prevWindow = (globalThis as unknown as { window?: unknown }).window;
  const fiveArgCalls: Array<{
    text: string;
    gender: string;
    rate: number;
    pitch: number;
    volume: number;
  }> = [];

  (globalThis as unknown as { window: unknown }).window = {
    AndroidNativeTTS: {
      isAvailable: () => true,
      hasBengaliVoice: () => true,
      speak: (text: string, gender: string, rate: number, pitch: number, volume: number) => {
        fiveArgCalls.push({ text, gender, rate, pitch, volume });
        return true;
      },
      stop: () => {},
    },
  };

  try {
    const mgr = new BengaliVoiceManager();
    mgr.configure({
      enabled: true,
      language: 'bn',
      gender: 'male',
      volume: 1.0,
      narrationStyle: 'cinematic_enhanced',
      autoDuck: true,
    });
    const maleRes = mgr.testVoice();
    assert.equal(maleRes.started, true);
    assert.equal(fiveArgCalls.length, 1);
    assert.equal(fiveArgCalls[0].text, VOICE_TEST_LINE_BN);
    assert.equal(fiveArgCalls[0].gender, 'male');
    assert.equal(fiveArgCalls[0].rate, 1.0);
    assert.equal(fiveArgCalls[0].pitch, 0.98);

    mgr.configure({ gender: 'female' });
    const femaleRes = mgr.testVoice();
    assert.equal(femaleRes.started, true);
    assert.equal(fiveArgCalls.length, 2);
    assert.equal(fiveArgCalls[1].text, VOICE_TEST_LINE_BN);
    assert.equal(fiveArgCalls[1].gender, 'female');
    assert.equal(fiveArgCalls[1].rate, 1.0);
    assert.equal(fiveArgCalls[1].pitch, 1.0);
    assert.equal(fiveArgCalls[0].volume, fiveArgCalls[1].volume);

    mgr.dispose();
  } finally {
    if (prevWindow === undefined) {
      delete (globalThis as unknown as { window?: unknown }).window;
    } else {
      (globalThis as unknown as { window?: unknown }).window = prevWindow;
    }
  }
});

test('Studio Bengali Voice Engine: toi_voice_settings_v1 localStorage persistence and restoration', () => {
  const store: Record<string, string> = {};
  const prevWindow = (globalThis as unknown as { window?: unknown }).window;
  (globalThis as unknown as { window: unknown }).window = {
    localStorage: {
      getItem: (k: string) => store[k] ?? null,
      setItem: (k: string, v: string) => {
        store[k] = v;
      },
    },
  };
  try {
    savePersistedVoiceSettings({
      enabled: true,
      gender: 'female',
      volume: 1.25,
      narrationStyle: 'fast_tactical',
      autoDuck: false,
      subtitlesEnabled: true,
    });
    assert.ok(store[VOICE_SETTINGS_STORAGE_KEY], 'Expected toi_voice_settings_v1 to be written');
    const restored = loadPersistedVoiceSettings();
    assert.ok(restored);
    assert.equal(restored?.gender, 'female');
    assert.equal(restored?.volume, 1.25);
    assert.equal(restored?.narrationStyle, 'fast_tactical');
    assert.equal(restored?.autoDuck, false);
  } finally {
    if (prevWindow === undefined) {
      delete (globalThis as unknown as { window?: unknown }).window;
    } else {
      (globalThis as unknown as { window?: unknown }).window = prevWindow;
    }
  }
});

test('VOICE_PROFILES & REFERENCE_VOICE_STYLE_BLUEPRINT enforce shared delivery signature across Male & Female', () => {
  const male = VOICE_PROFILES.ref_male_bn;
  const female = VOICE_PROFILES.ref_female_bn;

  assert.equal(male.gender, 'male');
  assert.equal(female.gender, 'female');
  assert.equal(male.lockedRate, female.lockedRate);
  assert.equal(male.lockedRate, 1.0);
  assert.equal(male.calibratedPitch, 0.98);
  assert.equal(female.calibratedPitch, 1.0);
  assert.equal(male.deliverySummary, female.deliverySummary);
  assert.equal(REFERENCE_VOICE_STYLE_BLUEPRINT.version, VOICE_STYLE_BLUEPRINT_VERSION);
  assert.equal(REFERENCE_VOICE_STYLE_BLUEPRINT.sharedDeliverySignature.styleLockDefault, true);
  assert.ok(VOICE_PREVIEW_CALIBRATION_BN.includes('স্বাগতম'));
});

test('rankVoicesForLanguage honors explicit bn-BD vs bn-IN regional locale preference', () => {
  const voices: VoiceDescriptor[] = [
    { voiceURI: 'bn_in', name: 'Google বাংলা (ভারত)', lang: 'bn-IN', localService: true },
    { voiceURI: 'bn_bd', name: 'Google বাংলা (বাংলাদেশ)', lang: 'bn-BD', localService: true },
  ];
  const indiaPref = rankVoicesForLanguage(voices, 'bn', undefined, 'male', 'bn-IN');
  const bdPref = rankVoicesForLanguage(voices, 'bn', undefined, 'male', 'bn-BD');

  assert.equal(indiaPref.selected?.voiceURI, 'bn_in');
  assert.equal(bdPref.selected?.voiceURI, 'bn_bd');
});

test('VoiceClipCache validates RIFF/WAVE headers, enforces LRU bound, and rejects obsolete style versions', () => {
  const makeValidWav = (size = 64): ArrayBuffer => {
    const buf = new ArrayBuffer(size);
    const v = new Uint8Array(buf);
    v.set([0x52, 0x49, 0x46, 0x46], 0); // RIFF
    v.set([0x57, 0x41, 0x56, 0x45], 8); // WAVE
    return buf;
  };

  assert.equal(isValidWavBuffer(makeValidWav(64)), true);
  assert.equal(isValidWavBuffer(new ArrayBuffer(12)), false);
  assert.equal(isValidWavBuffer(new Uint8Array(64).buffer), false);

  const cache = new VoiceClipCache(2);
  const k1 = buildVoiceCacheKey({
    narrationId: 'n1',
    profileId: 'ref_male_bn',
    locale: 'bn-IN',
    narrationStyle: 'cinematic_enhanced',
    text: 'লাইন এক',
  });
  const k2 = buildVoiceCacheKey({
    narrationId: 'n2',
    profileId: 'ref_male_bn',
    locale: 'bn-IN',
    narrationStyle: 'cinematic_enhanced',
    text: 'লাইন দুই',
  });
  const k3 = buildVoiceCacheKey({
    narrationId: 'n3',
    profileId: 'ref_female_bn',
    locale: 'bn-IN',
    narrationStyle: 'cinematic_enhanced',
    text: 'লাইন তিন',
  });

  cache.set({
    key: k1,
    narrationId: 'n1',
    profileId: 'ref_male_bn',
    locale: 'bn-IN',
    styleVersion: VOICE_STYLE_BLUEPRINT_VERSION,
    textHash: hashVoiceText('লাইন এক'),
    encoding: 'audio/wav',
    provider: 'gemini_neural_tts',
    voiceName: 'Charon',
    wavBytes: makeValidWav(64),
    byteLength: 64,
    cachedAt: Date.now(),
  });
  cache.set({
    key: k2,
    narrationId: 'n2',
    profileId: 'ref_male_bn',
    locale: 'bn-IN',
    styleVersion: VOICE_STYLE_BLUEPRINT_VERSION,
    textHash: hashVoiceText('লাইন দুই'),
    encoding: 'audio/wav',
    provider: 'gemini_neural_tts',
    voiceName: 'Charon',
    wavBytes: makeValidWav(64),
    byteLength: 64,
    cachedAt: Date.now(),
  });
  assert.ok(cache.get(k1));
  cache.set({
    key: k3,
    narrationId: 'n3',
    profileId: 'ref_female_bn',
    locale: 'bn-IN',
    styleVersion: VOICE_STYLE_BLUEPRINT_VERSION,
    textHash: hashVoiceText('লাইন তিন'),
    encoding: 'audio/wav',
    provider: 'gemini_neural_tts',
    voiceName: 'Kore',
    wavBytes: makeValidWav(64),
    byteLength: 64,
    cachedAt: Date.now(),
  });

  assert.equal(cache.size(), 2);
  assert.ok(cache.get(k1), 'Recently accessed entry k1 should stay cached');
  assert.equal(cache.get(k2), null, 'LRU entry k2 should be evicted');
  assert.ok(cache.get(k3), 'Newest entry k3 should be cached');

  const staleKey = 'stale:key';
  cache.set({
    key: staleKey,
    narrationId: 'stale',
    profileId: 'ref_male_bn',
    locale: 'bn-IN',
    styleVersion: 'v1-obsolete',
    textHash: 'abc',
    encoding: 'audio/wav',
    provider: 'gemini_neural_tts',
    voiceName: 'Charon',
    wavBytes: makeValidWav(64),
    byteLength: 64,
    cachedAt: Date.now(),
  });
  assert.equal(cache.get(staleKey), null);
});

test('BengaliVoiceManager Style Lock prevents per-call gender/rate/pitch drift and previewVoice uses calibration sentence', async () => {
  const prevWindow = (globalThis as unknown as { window?: unknown }).window;
  const calls: Array<{ text: string; gender: string; rate: number; pitch: number }> = [];
  const store: Record<string, string> = {};

  (globalThis as unknown as { window?: unknown }).window = {
    localStorage: {
      getItem: (k: string) => store[k] ?? null,
      setItem: (k: string, v: string) => {
        store[k] = v;
      },
      removeItem: (k: string) => {
        delete store[k];
      },
    },
    addEventListener: () => {},
    removeEventListener: () => {},
    AndroidNativeTTS: {
      isAvailable: () => true,
      hasBengaliVoice: () => true,
      setPreferredGender: () => true,
      speak: (text: string, gender: string, rate: number, pitch: number, _vol?: number) => {
        calls.push({ text, gender, rate, pitch });
        return true;
      },
      stop: () => {},
    },
  };

  try {
    const mgr = new BengaliVoiceManager();
    mgr.configure({
      enabled: true,
      profileId: 'ref_female_bn',
      locale: 'bn-BD',
      styleLock: true,
      volume: 1.0,
    });

    const snap = mgr.getSnapshot();
    assert.equal(snap.profileId, 'ref_female_bn');
    assert.equal(snap.gender, 'female');
    assert.equal(snap.locale, 'bn-BD');
    assert.equal(snap.styleLock, true);
    assert.equal(snap.activeProvider, 'android_native_tts');

    mgr.speak({
      id: 'drift_test',
      priority: 'critical',
      gender: 'male',
      rate: 1.3,
      pitch: 0.75,
      bnText: 'মিশন শুরু হচ্ছে।',
    });
    assert.equal(calls.length, 1);
    assert.equal(calls[0].gender, 'female');
    assert.equal(calls[0].rate, 1.0);
    assert.equal(calls[0].pitch, 1.0);

    const previewRes = await mgr.previewVoice();
    assert.equal(previewRes.started, true);
    assert.equal(previewRes.provider, 'android_native_tts');
    assert.equal(previewRes.profileId, 'ref_female_bn');
    assert.equal(calls[1].text, VOICE_PREVIEW_CALIBRATION_BN);

    const replayRes = await mgr.replayLastPreview();
    assert.equal(replayRes.started, true);
    assert.equal(calls[2].text, VOICE_PREVIEW_CALIBRATION_BN);

    const restored = loadPersistedVoiceSettings();
    assert.equal(restored.locale, 'bn-BD');
    assert.equal(restored.profileId, 'ref_female_bn');
    assert.equal(restored.styleLock, true);
    mgr.dispose();
  } finally {
    if (prevWindow === undefined) {
      delete (globalThis as unknown as { window?: unknown }).window;
    } else {
      (globalThis as unknown as { window?: unknown }).window = prevWindow;
    }
  }
});

test('Gemini 3.8 Flash Neural Bengali prosody formatter, 24kHz PCM16 decoder, and IndexedDB key builder', () => {
  const formatted = formatBengaliNeuralText(VOICE_TACTICAL_TEST_LINE_BN);
  assert.ok(formatted.includes('। <short pause> '), 'Expected <short pause> after Bengali danda');
  const dashFormatted = formatBengaliNeuralText('রেড জোন — সতর্ক থাকো।');
  assert.ok(dashFormatted.includes('— <short pause> '), 'Expected <short pause> after em-dash');
  assert.ok(!formatted.endsWith('<short pause>'), 'Should not leave a trailing <short pause>');

  // Raw signed 16-bit Little-Endian PCM sample verification (-32768 -> -1.0, 0 -> 0.0, 16384 -> +0.5)
  const pcmBuf = new ArrayBuffer(6);
  const view = new DataView(pcmBuf);
  view.setInt16(0, -32768, true);
  view.setInt16(2, 0, true);
  view.setInt16(4, 16384, true);

  assert.equal(hasWavOrMp3Header(pcmBuf), false, 'Raw PCM16 should not match WAV/MP3 headers');
  const float32 = pcm16LittleEndianToFloat32(pcmBuf);
  assert.equal(float32.length, 3);
  assert.equal(float32[0], -1.0);
  assert.equal(float32[1], 0.0);
  assert.equal(float32[2], 0.5);

  // WAV and MP3 header detection
  const mp3Buf = new Uint8Array([0x49, 0x44, 0x33, 0x03, 0x00, 0x00]).buffer;
  assert.equal(hasWavOrMp3Header(mp3Buf), true);

  // Voice profile primary + fallback voice verification
  assert.equal(VOICE_PROFILES.ref_male_bn.neuralVoiceName, 'Charon');
  assert.equal(VOICE_PROFILES.ref_male_bn.fallbackVoiceName, 'Achird');
  assert.equal(VOICE_PROFILES.ref_female_bn.neuralVoiceName, 'Kore');
  assert.equal(VOICE_PROFILES.ref_female_bn.fallbackVoiceName, 'Aoede');

  const keyMale = buildNeuralIndexedDbKey('male', 'Charon', VOICE_TACTICAL_TEST_LINE_BN);
  const keyFemale = buildNeuralIndexedDbKey('female', 'Kore', VOICE_TACTICAL_TEST_LINE_BN);
  assert.notEqual(keyMale, keyFemale);
  assert.ok(keyMale.includes(':male:Charon:'));
  assert.ok(keyFemale.includes(':female:Kore:'));
});

test('toi_neural_voice_config_v1 persists rate (0.85x-1.15x), useNeuralEngine, and fires voice activity listeners', () => {
  const store: Record<string, string> = {};
  const prevWindow = (globalThis as unknown as { window?: unknown }).window;
  (globalThis as unknown as { window: unknown }).window = {
    localStorage: {
      getItem: (k: string) => store[k] ?? null,
      setItem: (k: string, v: string) => {
        store[k] = v;
      },
    },
    addEventListener: () => {},
    removeEventListener: () => {},
    AndroidNativeTTS: {
      isAvailable: () => true,
      hasBengaliVoice: () => true,
      setPreferredGender: () => true,
      speak: () => true,
      stop: () => {},
    },
  };

  try {
    savePersistedVoiceSettings({
      gender: 'female',
      rate: 1.1,
      useNeuralEngine: false,
      volume: 0.95,
    });
    assert.ok(store[NEURAL_VOICE_CONFIG_STORAGE_KEY], 'Expected toi_neural_voice_config_v1 to be persisted');
    assert.ok(store[VOICE_SETTINGS_STORAGE_KEY], 'Expected legacy key mirror to be persisted');

    const restored = loadPersistedVoiceSettings();
    assert.equal(restored.gender, 'female');
    assert.equal(restored.rate, 1.1);
    assert.equal(restored.useNeuralEngine, false);
    assert.equal(restored.volume, 0.95);

    // Rate clamping boundaries
    const clampedHigh = savePersistedVoiceSettings({ rate: 2.5 });
    assert.equal(clampedHigh.rate, 1.15);
    const clampedLow = savePersistedVoiceSettings({ rate: 0.4 });
    assert.equal(clampedLow.rate, 0.85);

    // Activity listener + stop() alias
    const mgr = new BengaliVoiceManager();
    const activityEvents: boolean[] = [];
    const unsub = mgr.onVoiceActivityChange((speaking) => activityEvents.push(speaking));
    mgr.configure({ enabled: true, gender: 'male', rate: 1.0, useNeuralEngine: false });
    mgr.speak({ id: 'act_test', priority: 'critical', bnText: VOICE_TACTICAL_TEST_LINE_BN });
    assert.equal(mgr.getLastEngineStatus(), 'android-offline');
    mgr.handleNativeEvent({ type: 'native-tts-start' });
    mgr.stop();
    assert.deepEqual(activityEvents, [true, false]);
    unsub();
    mgr.dispose();
  } finally {
    if (prevWindow === undefined) {
      delete (globalThis as unknown as { window?: unknown }).window;
    } else {
      (globalThis as unknown as { window?: unknown }).window = prevWindow;
    }
  }
});

test('V10 pcm16Base64ToAudioBuffer decodes valid 24kHz mono PCM16 and rejects malformed inputs', () => {
  const createMockAudioContext = () => {
    return {
      createBuffer: (channels: number, length: number, sampleRate: number) => {
        const channelData = new Float32Array(length);
        return {
          numberOfChannels: channels,
          length,
          sampleRate,
          duration: length / sampleRate,
          getChannelData: () => channelData,
        } as unknown as AudioBuffer;
      },
    } as unknown as AudioContext;
  };

  const ctx = createMockAudioContext();
  const pcmBytes = new Uint8Array(8);
  const dv = new DataView(pcmBytes.buffer);
  dv.setInt16(0, -32768, true);
  dv.setInt16(2, 0, true);
  dv.setInt16(4, 16384, true);
  dv.setInt16(6, 32767, true);
  const validBase64 = Buffer.from(pcmBytes).toString('base64');

  const decoded = pcm16Base64ToAudioBuffer(ctx, validBase64, 24000);
  assert.equal(decoded.numberOfChannels, 1);
  assert.equal(decoded.sampleRate, 24000);
  assert.equal(decoded.length, 4);
  const samples = decoded.getChannelData(0);
  assert.equal(samples[0], -1.0);
  assert.equal(samples[1], 0.0);
  assert.equal(samples[2], 0.5);
  assert.ok(Math.abs(samples[3] - 32767 / 32768) < 1e-6);

  // Reject empty string
  assert.throws(() => pcm16Base64ToAudioBuffer(ctx, '   ', 24000), /empty/i);
  // Reject malformed base64
  assert.throws(() => pcm16Base64ToAudioBuffer(ctx, '!!!not-base64!!!', 24000), /malformed base64/i);
  // Reject odd byte length (cannot form 16-bit samples)
  const oddBase64 = Buffer.from([0x01, 0x02, 0x03]).toString('base64');
  assert.throws(() => pcm16Base64ToAudioBuffer(ctx, oddBase64, 24000), /odd byte length/i);
  // Reject invalid sample rate
  assert.throws(() => pcm16Base64ToAudioBuffer(ctx, validBase64, 100), /Unsupported PCM16 sample rate/i);
});

test('V10 parseWavHeaderInfo handles standard 44-byte WAV, extra JUNK chunks before data, and rejects corrupt files', () => {
  const buildWav = (extraJunkChunk: boolean): ArrayBuffer => {
    const pcmSamples = 480; // 20ms @ 24kHz
    const dataSize = pcmSamples * 2;
    const junkSize = extraJunkChunk ? 16 : 0; // 8-byte header + 8-byte payload
    const totalSize = 44 + junkSize + dataSize;
    const buf = new ArrayBuffer(totalSize);
    const view = new DataView(buf);
    const writeStr = (off: number, s: string) => {
      for (let i = 0; i < s.length; i += 1) view.setUint8(off + i, s.charCodeAt(i));
    };
    writeStr(0, 'RIFF');
    view.setUint32(4, totalSize - 8, true);
    writeStr(8, 'WAVE');
    writeStr(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true); // PCM
    view.setUint16(22, 1, true); // mono
    view.setUint32(24, 24000, true);
    view.setUint32(28, 48000, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    let offset = 36;
    if (extraJunkChunk) {
      writeStr(offset, 'JUNK');
      view.setUint32(offset + 4, 8, true);
      offset += 16;
    }
    writeStr(offset, 'data');
    view.setUint32(offset + 4, dataSize, true);
    return buf;
  };

  const stdInfo = parseWavHeaderInfo(buildWav(false));
  assert.equal(stdInfo.valid, true);
  assert.equal(stdInfo.sampleRate, 24000);
  assert.equal(stdInfo.channels, 1);
  assert.equal(stdInfo.bitDepth, 16);
  assert.equal(stdInfo.dataOffset, 44);
  assert.equal(stdInfo.dataByteLength, 960);

  const junkInfo = parseWavHeaderInfo(buildWav(true));
  assert.equal(junkInfo.valid, true);
  assert.equal(junkInfo.dataOffset, 60);
  assert.equal(junkInfo.dataByteLength, 960);
  const computedDurationSec = junkInfo.dataByteLength / (junkInfo.sampleRate * junkInfo.channels * (junkInfo.bitDepth / 8));
  assert.ok(Math.abs(computedDurationSec - 0.02) < 1e-4);

  const badInfo = parseWavHeaderInfo(new Uint8Array([1, 2, 3, 4]).buffer);
  assert.equal(badInfo.valid, false);
});

test('V10 prepareNarrationText strips inline prosody tags from subtitles and adapts rate directives', () => {
  const raw = 'কমান্ডার <short pause> রেড জোন সক্রিয়। <breath> সতর্ক থাকো।';
  assert.equal(stripVoiceProsodyTags(raw), 'কমান্ডার রেড জোন সক্রিয়। সতর্ক থাকো।');

  const slowPrepared = prepareNarrationText(raw, {
    gender: 'male',
    rate: 0.85,
    pacingMode: 'cinematic_enhanced',
  });
  assert.ok(!slowPrepared.cleanSubtitleText.includes('<short pause>'));
  assert.ok(!slowPrepared.cleanSubtitleText.includes('<breath>'));
  assert.ok(slowPrepared.synthesisText.includes('। <short pause> '));
  assert.ok(slowPrepared.styleDirective.includes('deliberately slower'));
  assert.ok(slowPrepared.estimatedPhraseBoundaries.length >= 2);

  const fastPrepared = prepareNarrationText(raw, {
    gender: 'female',
    rate: 1.15,
    pacingMode: 'fast_tactical',
  });
  assert.ok(fastPrepared.styleDirective.includes('brisk'));
  assert.notEqual(describeSpeechRateForStyle(0.85), describeSpeechRateForStyle(1.15));

  // Verify subtitle selector never leaks raw tags
  const selected = selectTextForVoiceLanguage(
    { bnText: raw, enText: 'Commander <short pause> active.' },
    'bn'
  );
  assert.ok(selected !== null);
  assert.ok(!selected.includes('<short pause>'));
  assert.ok(!selected.includes('<breath>'));
});

test('V10 analyzeAudioBufferLoudness computes RMS/peak dBFS and caps gain at true-peak ceiling', () => {
  const length = 2400; // 0.1s @ 24kHz
  const quietSamples = new Float32Array(length);
  for (let i = 0; i < length; i += 1) {
    quietSamples[i] = 0.08 * Math.sin((2 * Math.PI * 220 * i) / 24000);
  }
  const quietBuffer = {
    numberOfChannels: 1,
    length,
    sampleRate: 24000,
    duration: 0.1,
    getChannelData: () => quietSamples,
  } as unknown as AudioBuffer;

  const quietStats = analyzeAudioBufferLoudness(quietBuffer);
  assert.equal(quietStats.isEstimated, true);
  assert.ok(quietStats.rmsDbfs < -20 && quietStats.rmsDbfs > -30);
  assert.ok(quietStats.recommendedGain > 1.0 && quietStats.recommendedGain <= 2.85);

  const hotSamples = new Float32Array(length);
  for (let i = 0; i < length; i += 1) {
    hotSamples[i] = 0.96 * Math.sin((2 * Math.PI * 220 * i) / 24000);
  }
  const hotBuffer = {
    numberOfChannels: 1,
    length,
    sampleRate: 24000,
    duration: 0.1,
    getChannelData: () => hotSamples,
  } as unknown as AudioBuffer;

  const hotStats = analyzeAudioBufferLoudness(hotBuffer, -16, -1.0);
  assert.ok(hotStats.peakDbfs > -1.0);
  assert.ok(hotStats.recommendedGain < 1.0, 'Expected gain reduction to respect -1.0 dBFS ceiling');
});

test('V10 computeNeuralCacheKey generates deterministic SHA-256 keys sensitive to all synthesis parameters', async () => {
  const base = {
    gender: 'male' as const,
    voiceId: 'Charon',
    language: 'bn-IN' as const,
    normalizedText: VOICE_TACTICAL_TEST_LINE_BN,
    stylePreset: 'cinematic_enhanced' as const,
    rate: 1.0,
    modelId: 'gemini-3.8-flash-tts',
    styleVersion: VOICE_STYLE_BLUEPRINT_VERSION,
    outputFormat: 'audio/wav',
    sampleRate: 24000,
  };
  const keyA = await computeNeuralCacheKey(base);
  const keyB = await computeNeuralCacheKey({ ...base });
  assert.equal(keyA, keyB);
  assert.ok(keyA.startsWith('sha256-v1:') || keyA.startsWith('fnv1a-v1:'));

  const keyFemale = await computeNeuralCacheKey({ ...base, gender: 'female' as const, voiceId: 'Kore' });
  const keyFast = await computeNeuralCacheKey({ ...base, rate: 1.15 });
  const keyStyle = await computeNeuralCacheKey({ ...base, stylePreset: 'fast_tactical' });
  const keyModel = await computeNeuralCacheKey({ ...base, modelId: 'gemini-3.8-flash-lite-tts' });

  assert.notEqual(keyA, keyFemale);
  assert.notEqual(keyA, keyFast);
  assert.notEqual(keyA, keyStyle);
  assert.notEqual(keyA, keyModel);
});

test('V10 ENDING_CATALOG provides original Bengali epilogues for all four campaign endings with zero prosody tags', () => {
  const endingIds = ['secret', 'good', 'alternative', 'bad'] as const;
  for (const id of endingIds) {
    const ending = ENDING_CATALOG[id];
    assert.ok(ending.bnEpilogue && ending.bnEpilogue.trim().length > 25, `Ending ${id} missing Bengali epilogue`);
    assert.ok(!ending.bnEpilogue.includes('<short pause>'), `Ending ${id} should not contain raw prosody tags`);
    assert.ok(!/ruskin|tunnel|class\s*7/i.test(ending.bnEpilogue), `Ending ${id} must stay 100% original`);
  }
});

test('V10 BengaliVoiceManager queue, cancellation, and rapid skip generation guards prevent stale playback', () => {
  const mgr = new BengaliVoiceManager();
  const events: boolean[] = [];
  mgr.setOnVoiceActivityChange((speaking) => events.push(speaking));

  mgr.configure({ enabled: true, gender: 'male', rate: 1.0, useNeuralEngine: false });
  assert.equal(mgr.getPlaybackState().isSpeaking, false);

  // Enqueue two requests and immediately cancel pending + current
  mgr.enqueue({ id: 'q1', priority: 'normal', bnText: 'প্রথম বার্তা।' });
  mgr.enqueue({ id: 'q2', priority: 'normal', bnText: 'দ্বিতীয় বার্তা।' });
  mgr.cancelPending();
  mgr.cancelCurrent();

  const state = mgr.getPlaybackState();
  assert.equal(state.isSpeaking, false);
  assert.equal(state.queueLength, 0);
  assert.equal(mgr.getLastErrorCode(), 'none');

  mgr.setOnVoiceActivityChange(null);
  mgr.dispose();
});

test('V9.5 TACTICAL_PRONUNCIATION_DICTIONARY and prepareTacticalPronunciation preserve natural code-switching', () => {
  const requiredTerms = [
    'KAVACH',
    'Sniper',
    'Checkpoint',
    'Stealth',
    'Helicopter',
    'Mission',
    'Objective',
    'Tactical',
    'Operation',
    'Extraction',
    'Reload',
    'Mission Control',
  ];
  const dictTerms = new Set(TACTICAL_PRONUNCIATION_DICTIONARY.map((e) => e.term));
  for (const term of requiredTerms) {
    assert.ok(dictTerms.has(term), `Missing required tactical term: ${term}`);
  }
  const sample = 'কমান্ডার, KAVACH Tactical System এখন সক্রিয়। তোমার পরবর্তী Mission Objective-এর জন্য প্রস্তুত হও।';
  const neuralReady = prepareTacticalPronunciation(sample, 'neural');
  assert.ok(neuralReady.includes('KAVACH Tactical System'));
  assert.ok(neuralReady.includes('Mission Objective'));
  const sysReady = prepareTacticalPronunciation(sample, 'system_tts');
  assert.ok(sysReady.includes('কভচ'));
  assert.ok(sysReady.includes('Mission Objective'));
});

test('V9.5 parseAndroidNativeVoicesJson preserves unclassified voices, filters offline network voices, and reports honest gender availability', () => {
  const rawJson = JSON.stringify([
    { name: 'bn-in-x-bnm-local', locale: 'bn-IN', quality: 400, latency: 200, networkRequired: false, installed: true, gender: 'male', features: [] },
    { name: 'bn-in-x-bnf-network', locale: 'bn-IN', quality: 500, latency: 300, networkRequired: true, installed: true, gender: 'female', features: [] },
    { name: 'bn-in-x-unknown', locale: 'bn-IN', quality: 300, latency: 200, networkRequired: false, installed: true, gender: 'unclassified', features: [] },
    { name: 'bn-in-x-missing', locale: 'bn-IN', quality: 400, latency: 200, networkRequired: false, installed: false, gender: 'female', features: ['notInstalled'] },
  ]);

  const onlineVoices = parseAndroidNativeVoicesJson(rawJson, true);
  assert.equal(onlineVoices.length, 3);
  assert.equal(onlineVoices[2].gender, 'unclassified');

  const offlineVoices = parseAndroidNativeVoicesJson(rawJson, false);
  assert.equal(offlineVoices.length, 2, 'Network-required voice must be filtered out while offline');
  assert.equal(offlineVoices.some((v) => v.name === 'bn-in-x-bnf-network'), false);

  // Verify snapshot reflects honest male/female availability & 100% cap on AndroidNativeTTS
  const prevWindow = (globalThis as unknown as { window?: unknown }).window;
  const prevNavDesc = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', {
    value: { onLine: false },
    configurable: true,
    writable: true,
  });
  (globalThis as unknown as { window: unknown }).window = {
    AndroidNativeTTS: {
      isAvailable: () => true,
      hasBengaliVoice: () => true,
      getVoices: () => rawJson,
      speak: () => true,
      stop: () => {},
    },
  };
  try {
    const mgr = new BengaliVoiceManager();
    mgr.configure({ enabled: true, language: 'bn', useNeuralEngine: false });
    const snap = mgr.getSnapshot();
    assert.equal(snap.maleAvailable, true);
    assert.equal(snap.femaleAvailable, false, 'Female voice requires network so must report unavailable offline');
    assert.equal(snap.effectiveVolumeCapPct, 100, 'AndroidNativeTTS must honestly report 100% volume cap');
    assert.equal(snap.discoveredAndroidVoiceCount, 2);
    mgr.dispose();
  } finally {
    if (prevWindow === undefined) delete (globalThis as unknown as { window?: unknown }).window;
    else (globalThis as unknown as { window?: unknown }).window = prevWindow;
    if (prevNavDesc) Object.defineProperty(globalThis, 'navigator', prevNavDesc);
    else delete (globalThis as unknown as { navigator?: unknown }).navigator;
  }
});

test('V9.5 resolveOptionalStudioClipCandidates & toi_voice_settings_v1 canonical schema round-trip', () => {
  assert.deepEqual(resolveOptionalStudioClipCandidates('intro.opening', 'male'), [
    './assets/voice/intro.opening.male.ogg',
    './assets/voice/intro.opening.male.mp3',
  ]);
  assert.deepEqual(resolveOptionalStudioClipCandidates('intro.opening', 'female'), [
    './assets/voice/intro.opening.female.ogg',
    './assets/voice/intro.opening.female.mp3',
  ]);
  assert.deepEqual(resolveOptionalStudioClipCandidates('../etc/passwd', 'male'), []);
  assert.deepEqual(resolveOptionalStudioClipCandidates('https://evil.example/a.ogg', 'female'), []);

  const store: Record<string, string> = {};
  const prevWindow = (globalThis as unknown as { window?: unknown }).window;
  (globalThis as unknown as { window: unknown }).window = {
    localStorage: {
      getItem: (k: string) => store[k] ?? null,
      setItem: (k: string, v: string) => {
        store[k] = v;
      },
    },
  };
  try {
    // Load directly from V9.5 canonical schema fields
    store[VOICE_SETTINGS_STORAGE_KEY] = JSON.stringify({
      enabled: true,
      voiceGender: 'female',
      voiceLanguage: 'bn-BD',
      voiceProvider: 'auto',
      voiceId: 'bn-in-x-bnf-local',
      voiceVolume: 120,
      pacingMode: 'fast_tactical',
      autoDuckAudio: false,
      subtitleSync: true,
      styleLock: true,
    });
    const loaded = loadPersistedVoiceSettings();
    assert.equal(loaded.gender, 'female');
    assert.equal(loaded.locale, 'bn-BD');
    assert.equal(loaded.volume, 1.2);
    assert.equal(loaded.narrationStyle, 'fast_tactical');
    assert.equal(loaded.autoDuck, false);
    assert.equal(loaded.preferredVoiceURI, 'bn-in-x-bnf-local');

    // Save writes canonical aliases cleanly with zero credentials
    savePersistedVoiceSettings(loaded);
    const savedRaw = store[VOICE_SETTINGS_STORAGE_KEY];
    const savedJson = JSON.parse(savedRaw);
    assert.equal(savedJson.voiceGender, 'female');
    assert.equal(savedJson.voiceLanguage, 'bn-BD');
    assert.equal(savedJson.voiceVolume, 120);
    assert.equal(savedJson.pacingMode, 'fast_tactical');
    assert.equal(savedJson.autoDuckAudio, false);
    assert.equal(savedJson.subtitleSync, true);
    assert.equal(/apiKey|AIza|secret/i.test(savedRaw), false);

    // Malformed JSON recovers to safe defaults
    store[NEURAL_VOICE_CONFIG_STORAGE_KEY] = '{broken-json';
    const recovered = loadPersistedVoiceSettings();
    assert.equal(recovered.enabled, true);
    assert.equal(recovered.gender, 'male');
  } finally {
    if (prevWindow === undefined) delete (globalThis as unknown as { window?: unknown }).window;
    else (globalThis as unknown as { window?: unknown }).window = prevWindow;
  }
});


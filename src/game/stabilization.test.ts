import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DEFAULT_CUSTOMIZATION, DEFAULT_SETTINGS, OUTFIT_CATALOG } from './data';
import {
  ARMORY_CAMERA_DISTANCE,
  AUTO_BEST_VERSION,
  applyMedkitHeal,
  BOOT_STAGE_METADATA,
  buildAutoBestSettingsProfile,
  CAMERA_FRIENDLY_HIDE_DIST,
  CAMERA_FRIENDLY_RESTORE_DIST,
  computeArmoryStudioCameraFrame,
  computeCloakSpringStep,
  computeEffectiveRenderPath,
  computeEnemyDeathPhase,
  computeLowHealthVignetteOpacity,
  createBootProgressSnapshot,
  createCloakSpringState,
  ENEMY_DEATH_CONFIG,
  evaluateSettingsGestureGuard,
  MEDKIT_CONFIG,
  migrateAutoBestSettings,
  parseLocalProgressBackup,
  resolveThirdPersonCameraActorCollision,
  selectActiveDynamicLights,
  serializeLocalProgressBackup,
  SETTINGS_DOUBLE_TAP_BADGE_TEXT,
  SETTINGS_DOUBLE_TAP_WINDOW_MS,
  SETTINGS_DRAG_GUARD_PX,
  SETTINGS_POST_SCROLL_LOCKOUT_MS,
  SQUAD_COMMAND_REPLIES,
  WATER_LEVEL,
} from './rules';
import {
  acquireCachedCanvasTexture,
  clearTextureCache,
  getCachedCanvasTexture,
  getCachedTextureRefCount,
  getTextureCacheDiagnostics,
  getTextureCacheStats,
  releaseCachedCanvasTexture,
} from './textureCache';
import {
  buildGermanShepherdModel,
  buildOperatorModel,
  buildSquadmateModel,
  getCachedSculptedChestRigGeometry,
  getCachedSculptedPelvisGeometry,
  getCachedSculptedTorsoGeometry,
  inspectCharacterRigAnatomyAndPbr,
  inspectKodaRigAnatomy,
} from './models';
import {
  CinematicAccessibilityShader,
  computeCasSharpenWeight,
  computeGraphicsPresetConfig,
  GRAPHICS_PRESET_LABELS,
} from './shaders';
import { computeFiveBiomeTerrainWeights, computeTerrainPuddleRoughness } from './terrain';
import {
  AUDIO_SETTINGS_TEST_LINE_BN,
  CHARACTER_VOICE_PROFILES,
  formatActiveVoiceTierBadge,
  resolveCharacterVoiceProfile,
} from './bengaliVoice';
import { shouldUpdateWaterReflection } from './water';

function readPngDimensions(filePath: string): { width: number; height: number } {
  const buf = fs.readFileSync(filePath);
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  assert.ok(buf.length >= 24, `PNG file too small: ${filePath}`);
  assert.ok(buf.subarray(0, 8).equals(sig), `Invalid PNG signature: ${filePath}`);
  return {
    width: buf.readUInt32BE(16),
    height: buf.readUInt32BE(20),
  };
}

test('Authoritative Preset 4 & Preset 5 locks: exact labels, resolutions, adaptive DPR disabled, mobile caps', () => {
  assert.equal(GRAPHICS_PRESET_LABELS.ultra, 'ULTRA RESOLUTION');
  assert.equal(
    GRAPHICS_PRESET_LABELS.ultra_legend,
    'ULTRA LEGEND RESOLUTION HIGH GRAPHICS MODIFICATION POWERFUL MODEL',
  );

  // Preset 4: 1.0x native DPR across mobile & desktop
  for (const dpr of [1.0, 2.0, 2.75, 3.0]) {
    const mob = computeGraphicsPresetConfig('ultra', dpr, false, 16, 4096, true);
    const desk = computeGraphicsPresetConfig('ultra', dpr, false, 16, 4096, false);
    assert.equal(mob.pixelRatio, dpr);
    assert.equal(mob.dprMultiplier, 1.0);
    assert.equal(mob.allowAdaptiveThrottle, false);
    assert.equal(mob.useGtao, false);
    assert.equal(mob.useSmaa, false);
    assert.ok(mob.shadowMapSize <= 2048);

    assert.equal(desk.pixelRatio, dpr);
    assert.equal(desk.dprMultiplier, 1.0);
    assert.equal(desk.allowAdaptiveThrottle, false);
  }

  // Preset 5: up-to-2.25x supersampling locked, mobile GTAO disabled, mobile shadow <= 2048, water <= 512
  const legendMobile = computeGraphicsPresetConfig('ultra_legend', 2.0, false, 16, 4096, true);
  assert.equal(legendMobile.pixelRatio, 2.3);
  assert.equal(legendMobile.allowAdaptiveThrottle, false);
  assert.equal(legendMobile.useGtao, false);
  assert.equal(legendMobile.useSmaa, false);
  assert.equal(legendMobile.shadowMapSize, 2048);
  assert.equal(legendMobile.waterReflectionSize, 512);

  const legendLowDpr = computeGraphicsPresetConfig('ultra_legend', 1.0, false, 16, 4096, true);
  assert.equal(legendLowDpr.pixelRatio, 2.25);
  assert.equal(legendLowDpr.dprMultiplier, 2.25);
  assert.equal(legendLowDpr.allowAdaptiveThrottle, false);
});

test('shouldUpdateWaterReflection enforces pause skip, initial render, 1/3 frame throttle, distance & facing cull', () => {
  // Paused always skips
  const paused = shouldUpdateWaterReflection({
    paused: true,
    hasRenderedInitial: false,
    eligibleFrameCount: 0,
    cameraPos: { x: 24, y: 2, z: -36 },
    cameraForward: { x: 0, y: 0, z: -1 },
  });
  assert.equal(paused.shouldUpdate, false);
  assert.equal(paused.reason, 'paused');

  // Initial frame renders immediately near river
  const first = shouldUpdateWaterReflection({
    paused: false,
    hasRenderedInitial: false,
    eligibleFrameCount: 1,
    cameraPos: { x: 24, y: 2, z: -36 },
    cameraForward: { x: 0, y: 0, z: -1 },
  });
  assert.equal(first.shouldUpdate, true);
  assert.equal(first.reason, 'updated');

  // Every 3rd eligible frame updates when near river
  const f0 = shouldUpdateWaterReflection({
    paused: false,
    hasRenderedInitial: true,
    eligibleFrameCount: 0,
    cameraPos: { x: 24, y: 2, z: -36 },
    cameraForward: { x: 0, y: 0, z: -1 },
  });
  const f1 = shouldUpdateWaterReflection({
    paused: false,
    hasRenderedInitial: true,
    eligibleFrameCount: 1,
    cameraPos: { x: 24, y: 2, z: -36 },
    cameraForward: { x: 0, y: 0, z: -1 },
  });
  const f2 = shouldUpdateWaterReflection({
    paused: false,
    hasRenderedInitial: true,
    eligibleFrameCount: 2,
    cameraPos: { x: 24, y: 2, z: -36 },
    cameraForward: { x: 0, y: 0, z: -1 },
  });
  const f3 = shouldUpdateWaterReflection({
    paused: false,
    hasRenderedInitial: true,
    eligibleFrameCount: 3,
    cameraPos: { x: 24, y: 2, z: -36 },
    cameraForward: { x: 0, y: 0, z: -1 },
  });
  assert.equal(f0.shouldUpdate, true);
  assert.equal(f1.shouldUpdate, false);
  assert.equal(f1.reason, 'throttled');
  assert.equal(f2.shouldUpdate, false);
  assert.equal(f3.shouldUpdate, true);

  // Beyond 120m from Mistfall River culls
  const far = shouldUpdateWaterReflection({
    paused: false,
    hasRenderedInitial: true,
    eligibleFrameCount: 3,
    cameraPos: { x: -140, y: 2, z: 120 },
    cameraForward: { x: 1, y: 0, z: -1 },
  });
  assert.equal(far.shouldUpdate, false);
  assert.equal(far.reason, 'culled_distance');

  // Facing directly away beyond 28m culls
  const away = shouldUpdateWaterReflection({
    paused: false,
    hasRenderedInitial: true,
    eligibleFrameCount: 3,
    cameraPos: { x: -30, y: 2, z: -36 },
    cameraForward: { x: -1, y: 0, z: 0 },
  });
  assert.equal(away.shouldUpdate, false);
  assert.equal(away.reason, 'culled_view');

  // Camera frustum exclusion culls reflection pass immediately
  const outOfFrustum = shouldUpdateWaterReflection({
    paused: false,
    hasRenderedInitial: true,
    eligibleFrameCount: 3,
    cameraPos: { x: -30, y: 2, z: -36 },
    cameraForward: { x: 1, y: 0, z: 0 },
    inFrustum: false,
  });
  assert.equal(outOfFrustum.shouldUpdate, false);
  assert.equal(outOfFrustum.reason, 'culled_view');
  assert.equal(outOfFrustum.statusLabel, 'CULLED FRUSTUM');

  // Returning to face river resumes updates cleanly
  const returned = shouldUpdateWaterReflection({
    paused: false,
    hasRenderedInitial: true,
    eligibleFrameCount: 3,
    cameraPos: { x: -30, y: 2, z: -36 },
    cameraForward: { x: 1, y: 0, z: 0 },
    inFrustum: true,
  });
  assert.equal(returned.shouldUpdate, true);
  assert.equal(returned.reason, 'updated');
});

test('Auto-Best All Settings optimizer and versioned migration apply exact targets and stay idempotent', () => {
  assert.equal(AUTO_BEST_VERSION, 1);

  const customUserSettings = {
    ...DEFAULT_SETTINGS,
    cpuEnhancerEnabled: false,
    leftHanded: true,
    colorblindMode: 'protanopia' as const,
    showQaOverlay: true,
    masterVolume: 0.35,
    voiceVolume: 0.4,
    sfxVolume: 0.5,
    musicVolume: 0.2,
    muted: true,
    subtitlesEnabled: false,
    aimAssist: false,
  };

  const mobileCaps = {
    isMobile: true,
    isSoftwareGl: false,
    maxTextureSize: 4096,
    maxSamples: 4,
    maxAnisotropy: 8,
    devicePixelRatio: 2.75,
    hasBengaliVoice: false,
    maleVoiceAvailable: false,
    femaleVoiceAvailable: false,
  };

  const applied = buildAutoBestSettingsProfile(customUserSettings, mobileCaps);
  assert.equal(applied.settings.autoBestSettings, true);
  assert.equal(applied.settings.cpuEnhancerEnabled, true);
  assert.equal(applied.settings.autoBestVersionApplied, AUTO_BEST_VERSION);
  assert.equal(applied.settings.graphicsQuality, 'high');
  assert.equal(applied.settings.masterVolume, 1.0);
  assert.equal(applied.settings.voiceVolume, 1.0);
  assert.equal(applied.settings.sfxVolume, 0.85);
  assert.equal(applied.settings.musicVolume, 0.55);
  assert.equal(applied.settings.muted, false);
  assert.equal(applied.settings.bengaliVoiceEnabled, true);
  assert.equal(applied.settings.voiceLanguage, 'bn');
  assert.equal(applied.settings.voiceLocale, 'bn-IN');
  assert.equal(applied.settings.voiceAutoDuck, true);
  assert.equal(applied.settings.subtitlesEnabled, true);
  assert.equal(applied.settings.aimAssist, true);
  assert.equal(applied.settings.hudVisibility, 'full');
  // Unrelated preferences preserved
  assert.equal(applied.settings.leftHanded, true);
  assert.equal(applied.settings.colorblindMode, 'protanopia');
  assert.equal(applied.settings.showQaOverlay, true);
  // Honest note when Bengali voice missing
  assert.ok(applied.notes.some((n) => n.toLowerCase().includes('bengali')));
  assert.ok(applied.appliedSummary.some((s) => s.includes('CPU & Game Enhancer: ACTIVE')));

  // Migration skips when disabled
  const disabledMig = migrateAutoBestSettings(
    { ...customUserSettings, autoBestSettings: false, autoBestVersionApplied: 0 },
    mobileCaps,
  );
  assert.equal(disabledMig.migrated, false);
  assert.equal(disabledMig.settings.masterVolume, 0.35);

  // Migration runs once when enabled and outdated version
  const firstMig = migrateAutoBestSettings(
    { ...customUserSettings, autoBestSettings: true, autoBestVersionApplied: 0 },
    mobileCaps,
    AUTO_BEST_VERSION,
  );
  assert.equal(firstMig.migrated, true);
  assert.equal(firstMig.settings.autoBestVersionApplied, AUTO_BEST_VERSION);
  assert.equal(firstMig.settings.masterVolume, 1.0);
  assert.equal(firstMig.settings.leftHanded, true);

  // Second run at same version is strictly idempotent
  const secondMig = migrateAutoBestSettings(firstMig.settings, mobileCaps, AUTO_BEST_VERSION);
  assert.equal(secondMig.migrated, false);
});

test('Android launcher icons, adaptive XMLs, MainActivity TTS, CI workflow, and zero VITE_* env policy', () => {
  const root = process.cwd();

  // 1. Master icon & PWA icons
  const masterIcon = readPngDimensions(path.join(root, 'public/assets/app-icon.png'));
  assert.equal(masterIcon.width, 1024);
  assert.equal(masterIcon.height, 1024);

  const pwa512 = readPngDimensions(path.join(root, 'public/pwa-512x512.png'));
  assert.equal(pwa512.width, 512);
  assert.equal(pwa512.height, 512);

  // 2. All 5 Android mipmap densities
  const densities: Array<[string, number, number]> = [
    ['mipmap-mdpi', 48, 108],
    ['mipmap-hdpi', 72, 162],
    ['mipmap-xhdpi', 96, 216],
    ['mipmap-xxhdpi', 144, 324],
    ['mipmap-xxxhdpi', 192, 432],
  ];
  for (const [dir, legSize, fgSize] of densities) {
    const leg = readPngDimensions(path.join(root, 'android-resources/res', dir, 'ic_launcher.png'));
    const rnd = readPngDimensions(path.join(root, 'android-resources/res', dir, 'ic_launcher_round.png'));
    const fg = readPngDimensions(path.join(root, 'android-resources/res', dir, 'ic_launcher_foreground.png'));
    assert.equal(leg.width, legSize);
    assert.equal(leg.height, legSize);
    assert.equal(rnd.width, legSize);
    assert.equal(rnd.height, legSize);
    assert.equal(fg.width, fgSize);
    assert.equal(fg.height, fgSize);
  }

  // 3. Adaptive XMLs & background color
  const icXml = fs.readFileSync(
    path.join(root, 'android-resources/res/mipmap-anydpi-v26/ic_launcher.xml'),
    'utf8',
  );
  const bgXml = fs.readFileSync(
    path.join(root, 'android-resources/res/values/ic_launcher_background.xml'),
    'utf8',
  );
  assert.ok(icXml.includes('@mipmap/ic_launcher_foreground'));
  assert.ok(icXml.includes('@color/ic_launcher_background'));
  assert.ok(bgXml.toLowerCase().includes('#05070b'));

  // 4. MainActivity.java truthful Bengali check & idempotent bridge
  const mainAct = fs.readFileSync(
    path.join(root, 'android/app/src/main/java/com/throneofimmortals/game/MainActivity.java'),
    'utf8',
  );
  assert.ok(mainAct.includes('private boolean hasInstalledBengaliVoiceLocked()'));
  assert.ok(mainAct.includes('private void ensureNativeTtsBridgeAttached()'));
  assert.ok(mainAct.includes('JS_BRIDGE_NAME = "AndroidNativeTTS"'));
  assert.ok(mainAct.includes('addJavascriptInterface('));

  // 5. GitHub Actions Mode A APK workflow invariants
  const workflow = fs.readFileSync(path.join(root, '.github/workflows/build-apk.yml'), 'utf8');
  assert.ok(workflow.includes('scripts/generate-android-launcher-icons.py'));
  assert.ok(workflow.includes('MainActivity.java'));
  assert.ok(workflow.includes('sensorLandscape'));
  assert.ok(workflow.includes('singleTask'));
  assert.ok(workflow.includes('largeHeap'));
  assert.ok(workflow.includes('android.intent.action.TTS_SERVICE'));

  // 5b. LandscapeGuard native Android skip + sessionStorage Continue Anyway fallback
  const lgSrc = fs.readFileSync(path.join(root, 'src/components/LandscapeGuard.tsx'), 'utf8');
  assert.ok(lgSrc.includes('isNativeAndroidCapacitor'));
  assert.ok(lgSrc.includes('sessionStorage'));
  assert.ok(lgSrc.includes('z-[999]'));
  assert.ok(lgSrc.includes('pointer-events-auto'));

  // 6. Zero import.meta.env.VITE_* anywhere in src/
  const walk = (dir: string): string[] => {
    const out: string[] = [];
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) out.push(...walk(full));
      else if (/\.(ts|tsx)$/.test(entry.name)) out.push(full);
    }
    return out;
  };
  for (const file of walk(path.join(root, 'src'))) {
    if (file.endsWith('stabilization.test.ts')) continue;
    const text = fs.readFileSync(file, 'utf8');
    assert.ok(
      !text.includes('import.meta.env.VITE_'),
      `Forbidden import.meta.env.VITE_ found in ${file}`,
    );
  }
});

test('AAA CAS Sharpening & Wet Riverbank Terrain Puddle Roughness math', () => {
  // CAS weight increases with sharpening strength and adapts cleanly to local contrast without ringing
  const wLow = computeCasSharpenWeight(0.2, 0.8, 0.0);
  const wMid = computeCasSharpenWeight(0.2, 0.8, 0.5);
  const wHigh = computeCasSharpenWeight(0.2, 0.8, 1.0);
  assert.ok(wLow < 0 && wLow > -0.22);
  assert.ok(wMid < wLow, `Expected stronger CAS lobe at 0.5 than 0.0 (${wMid} vs ${wLow})`);
  assert.ok(wHigh < wMid, `Expected stronger CAS lobe at 1.0 than 0.5 (${wHigh} vs ${wMid})`);
  assert.ok(
    CinematicAccessibilityShader.fragmentShader.includes('mnRGB') &&
      CinematicAccessibilityShader.fragmentShader.includes('mxRGB'),
    'CinematicAccessibilityShader must implement 5-tap min/max CAS kernel',
  );

  // Wet Mistfall River mud puddles drop roughness down to 0.08
  const dryRough = computeTerrainPuddleRoughness(0.86, WATER_LEVEL + 6.0, 0.2, 0);
  const wetPuddle = computeTerrainPuddleRoughness(0.86, WATER_LEVEL - 0.15, 0.92, 0);
  const rainSheen = computeTerrainPuddleRoughness(0.86, WATER_LEVEL + 6.0, 0.2, 1.0);
  assert.ok(dryRough > 0.8);
  assert.ok(Math.abs(wetPuddle - 0.08) < 0.005, `Expected ~0.08 puddle roughness, got ${wetPuddle}`);
  assert.ok(rainSheen < dryRough && rainSheen > 0.12);
});

test('Feature 1: Enemy Death Collapse (0.62s) + Rising Soul Wisp (0.2s->4.2s) + Ground Persist (5.0s) + Sink/Dispose', () => {
  assert.equal(ENEMY_DEATH_CONFIG.collapseDurationSec, 0.62);
  assert.equal(ENEMY_DEATH_CONFIG.soulStartSec, 0.2);
  assert.equal(ENEMY_DEATH_CONFIG.soulEndSec, 4.2);
  assert.equal(ENEMY_DEATH_CONFIG.groundPersistSec, 5.0);

  const p0 = computeEnemyDeathPhase(0.0);
  assert.equal(p0.collapseProgress, 0);
  assert.equal(p0.soulActive, false);
  assert.equal(p0.shouldDispose, false);

  const pMid = computeEnemyDeathPhase(0.31);
  assert.ok(pMid.collapseProgress > 0.45 && pMid.collapseProgress < 0.55);
  assert.equal(pMid.soulActive, true);
  assert.ok(pMid.soulOpacity > 0.15 && pMid.soulOpacity <= 0.76);

  const pRise = computeEnemyDeathPhase(2.2);
  assert.equal(pRise.collapseProgress, 1);
  assert.equal(pRise.soulActive, true);
  assert.ok(pRise.soulRiseMeters > 4.5 && pRise.soulRiseMeters < 6.0);
  assert.ok(pRise.soulOpacity > 0.3 && pRise.soulOpacity < 0.55);
  assert.equal(pRise.bodyOpacity, 1);

  const pSink = computeEnemyDeathPhase(5.3);
  assert.equal(pSink.soulActive, false);
  assert.ok(pSink.sinkOffsetMeters > 0 && pSink.bodyOpacity < 0.6 && pSink.bodyOpacity > 0.3);
  assert.equal(pSink.shouldDispose, false);

  const pDone = computeEnemyDeathPhase(5.7);
  assert.equal(pDone.shouldDispose, true);
  assert.equal(pDone.bodyOpacity, 0);
});

test('Feature 2: Smart Low-Health Edge-Only Vignette (HP <= 35%, capped <= 0.42, heartbeat < 20%, zero above 35%)', () => {
  const healthy = computeLowHealthVignetteOpacity(80, 100);
  assert.equal(healthy.active, false);
  assert.equal(healthy.opacity, 0);
  assert.equal(healthy.heartbeatActive, false);

  const justAbove = computeLowHealthVignetteOpacity(36, 100);
  assert.equal(justAbove.active, false);
  assert.equal(justAbove.opacity, 0);

  const low30 = computeLowHealthVignetteOpacity(30, 100);
  assert.equal(low30.active, true);
  assert.ok(low30.opacity > 0 && low30.opacity < 0.25);
  assert.equal(low30.heartbeatActive, false);

  const critical10 = computeLowHealthVignetteOpacity(10, 100);
  assert.equal(critical10.active, true);
  assert.ok(critical10.opacity >= 0.37 && critical10.opacity <= 0.42 + 1e-6);
  assert.equal(critical10.heartbeatActive, true);

  const critical10Peak = computeLowHealthVignetteOpacity(10, 100, Math.PI / (2 * 5.2));
  assert.ok(critical10Peak.opacity <= 0.42 + 1e-6 && critical10Peak.opacity >= 0.41);

  const zeroHp = computeLowHealthVignetteOpacity(0, 100);
  assert.equal(zeroHp.opacity, 0);
});

test('Feature 4: Functional Medkit System (+45 HP clamp, count decrement, full/empty guards)', () => {
  assert.equal(MEDKIT_CONFIG.startCount, 3);
  assert.equal(MEDKIT_CONFIG.maxCount, 5);
  assert.equal(MEDKIT_CONFIG.healAmount, 45);
  assert.equal(MEDKIT_CONFIG.healDurationSec, 1.5);

  const okHeal = applyMedkitHeal(40, 100, 3);
  assert.equal(okHeal.applied, true);
  assert.equal(okHeal.nextHp, 85);
  assert.equal(okHeal.nextMedkits, 2);
  assert.equal(okHeal.healedAmount, 45);

  const clampHeal = applyMedkitHeal(80, 100, 2);
  assert.equal(clampHeal.applied, true);
  assert.equal(clampHeal.nextHp, 100);
  assert.equal(clampHeal.healedAmount, 20);
  assert.equal(clampHeal.nextMedkits, 1);

  const fullGuard = applyMedkitHeal(100, 100, 3);
  assert.equal(fullGuard.applied, false);
  assert.equal(fullGuard.nextMedkits, 3);

  const emptyGuard = applyMedkitHeal(50, 100, 0);
  assert.equal(emptyGuard.applied, false);
  assert.equal(emptyGuard.nextHp, 50);
});

test('Features 6 & 7: Squad Bengali Replies, Permanent Bengali TTS Bridge, Audio Diagnostics & BACKUP_MANIFEST locks', () => {
  const root = process.cwd();

  // Squad Bengali replies present for all 4 tactical orders
  assert.equal(SQUAD_COMMAND_REPLIES.follow.bnText, 'সাথেই আছি কমান্ডার!');
  assert.equal(SQUAD_COMMAND_REPLIES.hold.bnText, 'কভার নিচ্ছি, পেছনটা আমি দেখছি!');
  assert.equal(SQUAD_COMMAND_REPLIES.attack.bnText, 'কমান্ডার, টার্গেটে এগোচ্ছি!');
  assert.equal(SQUAD_COMMAND_REPLIES.koda_scout.bnText, 'কোডা, শত্রু খুঁজে বের কর!');

  // Character voice profiles & active engine tier badge helper
  assert.equal(AUDIO_SETTINGS_TEST_LINE_BN, 'কমান্ডার, বাংলা ভয়েস সিস্টেম একদম ঠিকঠাক কাজ করছে।');
  assert.ok(CHARACTER_VOICE_PROFILES.viper.pitch !== CHARACTER_VOICE_PROFILES.mira.pitch);
  assert.equal(resolveCharacterVoiceProfile('mira')?.gender, 'female');
  assert.equal(formatActiveVoiceTierBadge('android_native_tts'), 'NATIVE ANDROID TTS');
  assert.equal(formatActiveVoiceTierBadge('web_speech'), 'WEB SPEECH');
  assert.equal(formatActiveVoiceTierBadge('subtitle_only'), 'SUBTITLE FALLBACK');

  // MainActivity.java permanent Android TTS upgrades
  const mainAct = fs.readFileSync(
    path.join(root, 'android/app/src/main/java/com/throneofimmortals/game/MainActivity.java'),
    'utf8',
  );
  assert.ok(mainAct.includes('AudioAttributes.USAGE_GAME'));
  assert.ok(mainAct.includes('flushPendingSpeechIfAny()'));
  assert.ok(mainAct.includes('public boolean speak(String text, float rate, float pitch, boolean flush)'));
  assert.ok(mainAct.includes('public String getEngineInfo()'));

  // Organic conifers replaced ConeGeometry pine trees in models.ts
  const modelsSrc = fs.readFileSync(path.join(root, 'src/game/models.ts'), 'utf8');
  assert.ok(modelsSrc.includes('buildOrganicConiferCanopy'));
  assert.ok(modelsSrc.includes('uPlayerPos'));

  // BACKUP_MANIFEST.md exists and marks all 7 features + Shield Header + Graphics Contract LOCKED
  const manifest = fs.readFileSync(path.join(root, 'BACKUP_MANIFEST.md'), 'utf8');
  assert.ok(manifest.includes('FUTURE-PROMPT SHIELD HEADER'));
  assert.ok(manifest.includes('Master Feature Inventory Table'));
  assert.ok(manifest.includes('Graphics & Resolution Contract (Presets 1–5)'));
  assert.ok(manifest.includes('LOCKED'));
  assert.ok(manifest.includes('Enemy Death Collapse'));
  assert.ok(manifest.includes('Smart Low-Health Edge-Only Red Vignette'));
  assert.ok(manifest.includes('Functional Health Medkit System'));
  assert.ok(manifest.includes('Squad Teammate Command Menu'));
  assert.ok(manifest.includes('Permanent 3-Tier Bengali TTS Engine'));
  assert.ok(manifest.includes('Settings & Progress JSON Backup / Restore Utility'));

  // .github/workflows/backup-snapshot.yml exists without breaking build-apk.yml
  const backupWf = fs.readFileSync(path.join(root, '.github/workflows/backup-snapshot.yml'), 'utf8');
  assert.ok(backupWf.includes('workflow_dispatch'));
  assert.ok(backupWf.includes('contents: write'));
  assert.ok(backupWf.includes('throne-of-immortals-backup-'));
  assert.ok(backupWf.includes('retention-days: 90'));
  assert.ok(backupWf.includes('gh release create'));

  // Pure JSON Settings & Progress Backup / Restore round-trip
  const unlockedId = OUTFIT_CATALOG[1].id;
  const customSettings = { ...DEFAULT_SETTINGS, graphicsQuality: 'ultra_legend' as const, masterVolume: 0.9 };
  const customArmory = {
    ...DEFAULT_CUSTOMIZATION,
    unlockedOutfits: [...DEFAULT_CUSTOMIZATION.unlockedOutfits, unlockedId],
  };
  const exportedJson = serializeLocalProgressBackup(
    customSettings,
    customArmory,
    { autosave: null, slot1: null, slot2: null, slot3: null },
    '2026-12-09T23:40:00Z',
  );
  const parsed = parseLocalProgressBackup(exportedJson, DEFAULT_SETTINGS, DEFAULT_CUSTOMIZATION);
  assert.equal(parsed.ok, true);
  if (parsed.ok) {
    assert.equal(parsed.payload.settings.graphicsQuality, 'ultra_legend');
    assert.equal(parsed.payload.settings.masterVolume, 0.9);
    assert.ok(parsed.payload.customization.unlockedOutfits.includes(unlockedId));
  }

  const badJson = parseLocalProgressBackup('{"appId":"wrong.game","schemaVersion":1}', DEFAULT_SETTINGS, DEFAULT_CUSTOMIZATION);
  assert.equal(badJson.ok, false);
});

test('Build V9 Upgrade 1 (C1-C6): Organic human character anatomy, 24-segment LatheGeometry torso, ExtrudeGeometry chest rig, calibrated PBR materials, and articulated squad pivots', () => {
  // C1: Torso uses 24-radial-segment LatheGeometry with 9 anatomical profile points
  const torsoGeo = getCachedSculptedTorsoGeometry();
  assert.equal(torsoGeo.type, 'LatheGeometry');
  assert.equal(torsoGeo.parameters.segments, 24);
  assert.equal(torsoGeo.parameters.points.length, 9);

  // C2: Pelvis uses contoured LatheGeometry and Chest Rig uses beveled ExtrudeGeometry
  const pelvisGeo = getCachedSculptedPelvisGeometry();
  assert.equal(pelvisGeo.type, 'LatheGeometry');
  const chestRigGeo = getCachedSculptedChestRigGeometry();
  assert.equal(chestRigGeo.type, 'ExtrudeGeometry');

  // C3 & C4: shadow_recon default outfit uses calibrated tactical albedos & PBR roughness/envMapIntensity
  const shadowRecon = OUTFIT_CATALOG.find((o) => o.id === 'shadow_recon');
  assert.ok(shadowRecon, 'shadow_recon outfit must exist');
  assert.equal(shadowRecon.coatColor, 0x1e242b);
  assert.equal(shadowRecon.armorColor, 0x2a3038);
  assert.equal(shadowRecon.accentColor, 0xc99a3b);

  const dummyTex = {} as Parameters<typeof buildOperatorModel>[0];
  const kaelenRig = buildOperatorModel(dummyTex, 'shadow_recon', 'bone_respirator', 'matte_carbon', false);

  const inspection = inspectCharacterRigAnatomyAndPbr(kaelenRig);
  assert.equal(inspection.torsoGeometryType, 'LatheGeometry');
  assert.equal(inspection.pelvisGeometryType, 'LatheGeometry');
  assert.equal(inspection.chestRigGeometryType, 'ExtrudeGeometry');
  assert.ok(inspection.torsoRadialSegments >= 24);
  assert.ok(inspection.torsoProfilePointCount >= 8);
  assert.equal(inspection.hasArticulatedJoints, true);
  assert.equal(inspection.usesMeshStandardMaterial, true);
  assert.ok(inspection.coatRoughness >= 0.72 && inspection.coatRoughness <= 0.85);
  assert.ok(inspection.armorRoughness >= 0.28 && inspection.armorRoughness <= 0.42);
  assert.ok(inspection.coatEnvMapIntensity <= 1.15 && inspection.armorEnvMapIntensity <= 1.15);

  // C5 & C6: Squadmate rig preserves live elbow/knee pivots alongside LatheGeometry torso
  const miraRig = buildSquadmateModel(dummyTex, 'mira', 0);
  const miraInspect = inspectCharacterRigAnatomyAndPbr(miraRig);
  assert.equal(miraInspect.torsoGeometryType, 'LatheGeometry');
  assert.equal(miraInspect.hasArticulatedJoints, true);
});

test('Build V9 Upgrade 2 & 4 (G1-G9, A1-A5): Mobile Direct One-Pass fast path, 65m mobile water reflection culling, and cold-start slowFrame removal', () => {
  // G4-G6: Mobile Direct One-Pass fast path when cpuEnhancerEnabled !== false
  const legendMobileCfg = computeGraphicsPresetConfig('ultra_legend', 2.0, false, 16, 4096, true);
  const mobileFastPath = computeEffectiveRenderPath(legendMobileCfg, {
    isMobile: true,
    cpuEnhancerEnabled: true,
    cinematicEffects: true,
    colorblindMode: 'none',
  });
  assert.equal(mobileFastPath.renderPath, 'DIRECT_ONE_PASS');
  assert.equal(mobileFastPath.useComposer, false);
  assert.deepEqual(mobileFastPath.activePasses, ['DirectOnePass']);
  assert.equal(mobileFastPath.toneMappingExposure, 1.02);

  // Desktop or mobile with cpuEnhancerEnabled === false still uses EffectComposer when configured
  const desktopLegendCfg = computeGraphicsPresetConfig('ultra_legend', 2.0, false, 16, 4096, false);
  const desktopPath = computeEffectiveRenderPath(desktopLegendCfg, {
    isMobile: false,
    cpuEnhancerEnabled: true,
    cinematicEffects: true,
    colorblindMode: 'none',
  });
  assert.equal(desktopPath.renderPath, 'COMPOSER');
  assert.equal(desktopPath.useComposer, true);

  // G7: Mobile CPU Enhancer culls water reflection beyond 65m (at z=0, riverCenterX(0)=30, so x=-42 is exactly 72m West)
  const mobileWater72m = shouldUpdateWaterReflection({
    paused: false,
    hasRenderedInitial: true,
    eligibleFrameCount: 3,
    cameraPos: { x: -42, y: 2, z: 0 },
    cameraForward: { x: 1, y: 0, z: 0 },
    cpuEnhancerMobile: true,
  });
  assert.equal(mobileWater72m.shouldUpdate, false);
  assert.equal(mobileWater72m.reason, 'culled_distance');

  const desktopWater72m = shouldUpdateWaterReflection({
    paused: false,
    hasRenderedInitial: true,
    eligibleFrameCount: 3,
    cameraPos: { x: -42, y: 2, z: 0 },
    cameraForward: { x: 1, y: 0, z: 0 },
    cpuEnhancerMobile: false,
  });
  assert.equal(desktopWater72m.shouldUpdate, true);

  // A1-A5: Cold-start slowFrame (e.g. 125ms shader compile spike) never downgrades mobile to 'balanced'
  const coldStartCaps = {
    isMobile: true,
    isSoftwareGl: false,
    maxTextureSize: 4096,
    maxSamples: 4,
    maxAnisotropy: 16,
    devicePixelRatio: 2.75,
    recentFrameTimeMs: 125.0,
    hasBengaliVoice: true,
    maleVoiceAvailable: true,
    femaleVoiceAvailable: true,
  };
  const autoFromDefault = buildAutoBestSettingsProfile(DEFAULT_SETTINGS, coldStartCaps);
  assert.equal(autoFromDefault.settings.graphicsQuality, 'high');
  assert.equal(autoFromDefault.settings.cpuEnhancerEnabled, true);

  // Preserves 'ultra_legend' or 'ultra' if user already selected them on mobile
  const autoFromLegend = buildAutoBestSettingsProfile(
    { ...DEFAULT_SETTINGS, graphicsQuality: 'ultra_legend' },
    coldStartCaps,
  );
  assert.equal(autoFromLegend.settings.graphicsQuality, 'ultra_legend');

  const autoFromUltra = buildAutoBestSettingsProfile(
    { ...DEFAULT_SETTINGS, graphicsQuality: 'ultra' },
    coldStartCaps,
  );
  assert.equal(autoFromUltra.settings.graphicsQuality, 'ultra');
});

test('Build V9 Upgrade 3 (S1-S5): Settings 10px drag guard, 250ms post-scroll lockout, and 1200ms double-tap confirmation state machine', () => {
  assert.equal(SETTINGS_DRAG_GUARD_PX, 10);
  assert.equal(SETTINGS_POST_SCROLL_LOCKOUT_MS, 250);
  assert.equal(SETTINGS_DOUBLE_TAP_WINDOW_MS, 1200);
  assert.equal(SETTINGS_DOUBLE_TAP_BADGE_TEXT, 'Double tap to select this');

  // S1: Pointer movement > 10px is blocked as a scroll drag
  const dragResult = evaluateSettingsGestureGuard({
    deltaX: 3,
    deltaY: 14,
    timeSinceScrollMs: 1000,
    armedKey: null,
    armedExpiresAtMs: 0,
    targetKey: 'graphics-preset-ultra_legend',
    nowMs: 1000,
  });
  assert.equal(dragResult.outcome, 'blocked_drag');
  assert.equal(dragResult.shouldCommit, false);

  // S2: Tap within 250ms of scroll event is blocked and clears any armed state
  const scrollLockoutResult = evaluateSettingsGestureGuard({
    deltaX: 1,
    deltaY: 2,
    timeSinceScrollMs: 140,
    armedKey: 'graphics-preset-ultra_legend',
    armedExpiresAtMs: 2200,
    targetKey: 'graphics-preset-ultra_legend',
    nowMs: 1100,
  });
  assert.equal(scrollLockoutResult.outcome, 'blocked_scroll_lockout');
  assert.equal(scrollLockoutResult.nextArmedKey, null);
  assert.equal(scrollLockoutResult.shouldCommit, false);

  // S3: Single stationary tap after scroll lockout arms the control for 1200ms without committing
  const tap1 = evaluateSettingsGestureGuard({
    deltaX: 2,
    deltaY: 2,
    timeSinceScrollMs: 400,
    armedKey: null,
    armedExpiresAtMs: 0,
    targetKey: 'toggle-cinematic-fx',
    nowMs: 2000,
  });
  assert.equal(tap1.outcome, 'armed_first_tap');
  assert.equal(tap1.nextArmedKey, 'toggle-cinematic-fx');
  assert.equal(tap1.nextArmedExpiresAtMs, 3200);
  assert.equal(tap1.shouldCommit, false);

  // S4: Second stationary tap on same control within 1200ms commits the change
  const tap2Commit = evaluateSettingsGestureGuard({
    deltaX: 1,
    deltaY: 1,
    timeSinceScrollMs: 950,
    armedKey: tap1.nextArmedKey,
    armedExpiresAtMs: tap1.nextArmedExpiresAtMs,
    targetKey: 'toggle-cinematic-fx',
    nowMs: 2950,
  });
  assert.equal(tap2Commit.outcome, 'committed_second_tap');
  assert.equal(tap2Commit.nextArmedKey, null);
  assert.equal(tap2Commit.shouldCommit, true);

  // S5: Second tap arriving after >1200ms re-arms instead of committing
  const tap2Expired = evaluateSettingsGestureGuard({
    deltaX: 0,
    deltaY: 0,
    timeSinceScrollMs: 1500,
    armedKey: tap1.nextArmedKey,
    armedExpiresAtMs: tap1.nextArmedExpiresAtMs,
    targetKey: 'toggle-cinematic-fx',
    nowMs: 3350,
  });
  assert.equal(tap2Expired.outcome, 'armed_first_tap');
  assert.equal(tap2Expired.shouldCommit, false);
});

test('Build V9 Live-Device Fixes (Bugs 1, 4, 5, 7): Progressive boot stages, Armory 2.4m studio framing, sculpted Koda anatomy, and TPS camera friendly collision/hysteresis', () => {
  // Bug 1: Progressive boot stages advance monotonically to ready (100%)
  const stages = [
    'shell_ready',
    'loading_engine',
    'init_renderer',
    'init_textures',
    'init_world',
    'init_characters',
    'compile_shaders',
    'ready',
  ] as const;
  let lastPct = -1;
  for (const s of stages) {
    const snap = createBootProgressSnapshot(s);
    assert.ok(snap.progress > lastPct, `Boot stage ${s} progress ${snap.progress} must increase`);
    assert.equal(snap.stage, s);
    assert.ok(BOOT_STAGE_METADATA[s].label.length > 0);
    lastPct = snap.progress;
  }
  assert.equal(lastPct, 100);

  // Bug 4: Operator Armory close-up studio camera frames 2.4m in front & shifts operator cleanly to the right of left drawer
  assert.equal(ARMORY_CAMERA_DISTANCE, 2.4);
  const studioFrame = computeArmoryStudioCameraFrame({
    anchorX: 10,
    anchorY: 1.5,
    anchorZ: -8,
    baseYaw: 0,
    userOrbitYaw: 0.35,
    distance: ARMORY_CAMERA_DISTANCE,
  });
  const distToAnchor = Math.hypot(studioFrame.camX - 10, studioFrame.camZ - -8);
  assert.ok(distToAnchor >= 2.2 && distToAnchor <= 2.7, `Armory distance expected ~2.4m, got ${distToAnchor.toFixed(2)}`);
  assert.ok(
    studioFrame.lookY > 1.5 + 1.0 && studioFrame.lookY < 1.5 + 1.5,
    'Armory lookAt must target chest-to-head height',
  );
  // For baseYaw=0, character faces -Z, camera is at -Z looking toward +Z, so camera screen-right is -X
  const camRightX = -Math.cos(0);
  const heroScreenRightDot = (10 - studioFrame.lookX) * camRightX;
  assert.ok(
    heroScreenRightDot > 0.4,
    `Hero must project onto right half of screen clear of left Armory drawer, got ${heroScreenRightDot.toFixed(2)}`,
  );
  const kodaScreenRightDot = (studioFrame.kodaOffsetX - 10) * camRightX;
  assert.ok(
    kodaScreenRightDot > 0.4,
    `Koda must stand on open right studio side beside hero, got ${kodaScreenRightDot.toFixed(2)}`,
  );

  // Bug 5: Koda sculpted German Shepherd anatomy (LatheGeometry torso, cupped ears, hocked hindlegs, matte PBR fur)
  const dummyTex = {} as Parameters<typeof buildGermanShepherdModel>[0];
  const kodaRig = buildGermanShepherdModel(dummyTex);
  const kodaInfo = inspectKodaRigAnatomy(kodaRig);
  assert.equal(kodaInfo.hasSculptedTorso, true);
  assert.ok(kodaInfo.torsoRadialSegments >= 20);
  assert.equal(kodaInfo.hasCuppedEars, true);
  assert.equal(kodaInfo.hasBushyTail, true);
  assert.equal(kodaInfo.hasFourArticulatedLegs, true);
  assert.equal(kodaInfo.hasHockedHindLegs, true);
  assert.equal(kodaInfo.hasNonGlossyFurMaterials, true);
  assert.ok(kodaInfo.totalMeshCount <= 14, `Koda mesh count should stay mobile-friendly, got ${kodaInfo.totalMeshCount}`);

  // Bug 7: Third-person camera actor collision push-out & reversible 0.75m / 0.90m friendly visibility guard
  assert.equal(CAMERA_FRIENDLY_HIDE_DIST, 0.75);
  assert.equal(CAMERA_FRIENDLY_RESTORE_DIST, 0.9);
  const actors = [
    { id: 'player', x: 0, y: 0, z: 0, radius: 0.44, height: 1.88, wasHidden: false },
    { id: 'mira', x: 0, y: 0, z: 2.0, radius: 0.44, height: 1.84, wasHidden: false },
  ];
  const hiddenFlags: boolean[] = [false, false];
  // Camera trying to sit right inside Mira's helmet at (0, 1.52, 2.05) must be pushed out & mark Mira hidden
  const insideRes = resolveThirdPersonCameraActorCollision(
    0,
    1.52,
    2.05,
    0,
    1.55,
    0,
    actors,
    hiddenFlags,
    true,
  );
  assert.equal(insideRes.pushedOut, true);
  const distFromMiraAfterPush = Math.hypot(insideRes.camX - 0, insideRes.camZ - 2.0);
  assert.ok(distFromMiraAfterPush >= 0.44, `Camera must be pushed outside friendly capsule, got ${distFromMiraAfterPush}`);
  assert.equal(hiddenFlags[1], true);
  assert.equal(hiddenFlags[0], false);

  // Hysteresis: when Mira was previously hidden and camera moves to 0.82m (between 0.75m and 0.90m), stays hidden
  actors[1].wasHidden = true;
  resolveThirdPersonCameraActorCollision(
    0.82,
    1.44,
    2.0,
    0,
    1.55,
    0,
    actors,
    hiddenFlags,
    true,
  );
  assert.equal(hiddenFlags[1], true);

  // When camera moves clearly past 0.90m (e.g. 1.25m away), Mira is restored cleanly
  resolveThirdPersonCameraActorCollision(
    1.25,
    1.44,
    2.0,
    0,
    1.55,
    0,
    actors,
    hiddenFlags,
    true,
  );
  assert.equal(hiddenFlags[1], false);
});

test('Build V9 Upgrade 5 (V1-V4): Vite 8 vendor chunk splitting and zero duplicate Draco/Basis decoders in dist/assets/', () => {
  const root = process.cwd();
  const viteCfg = fs.readFileSync(path.join(root, 'vite.config.ts'), 'utf8');
  assert.ok(viteCfg.includes('three-vendor'));
  assert.ok(viteCfg.includes('react-vendor'));
  assert.ok(viteCfg.includes('DRACOLoader.js'));
  assert.ok(viteCfg.includes('KTX2Loader.js'));

  const distAssetsDir = path.join(root, 'dist', 'assets');
  if (fs.existsSync(distAssetsDir)) {
    const assetFiles = fs.readdirSync(distAssetsDir);
    assert.ok(assetFiles.some((f) => f.startsWith('three-vendor-') && f.endsWith('.js')));
    assert.ok(assetFiles.some((f) => f.startsWith('react-vendor-') && f.endsWith('.js')));
    assert.ok(
      !assetFiles.some((f) => /draco_decoder|draco_wasm_wrapper|basis_transcoder/i.test(f)),
      `Duplicate decoder assets found in dist/assets/: ${assetFiles.filter((f) => /draco|basis/i.test(f)).join(', ')}`,
    );
    assert.ok(
      !assetFiles.some((f) => f.includes('QuickSourceZipExporter') || f.includes('.test-')),
      'Dev exporter or test bundles must never be emitted into production dist/assets/',
    );
    assert.ok(fs.existsSync(path.join(root, 'dist', 'three', 'draco', 'draco_decoder.js')));
    assert.ok(fs.existsSync(path.join(root, 'dist', 'three', 'basis', 'basis_transcoder.wasm')));
  }
});

test('Master Overhaul: centralized TextureCache reuses textures with zero duplicate GPU allocations', () => {
  clearTextureCache(false);
  let buildCount = 0;
  const fakeTex = { isTexture: true, dispose: () => {} } as unknown as import('three').CanvasTexture;
  const first = getCachedCanvasTexture('test:shared_sprite', () => {
    buildCount += 1;
    return fakeTex;
  });
  const second = getCachedCanvasTexture('test:shared_sprite', () => {
    buildCount += 1;
    return fakeTex;
  });
  assert.strictEqual(first, second);
  assert.equal(buildCount, 1);
  const stats = getTextureCacheStats();
  assert.equal(stats.entries, 1);
  assert.equal(stats.misses, 1);
  assert.equal(stats.hits, 1);
  clearTextureCache(false);
});

test('Master Overhaul: selectActiveDynamicLights enforces 25m range and max active light caps', () => {
  const candidates = [
    { x: 3, z: -2, priority: 1, enabled: true },   // ~3.6m away
    { x: -64, z: 44, priority: 0, enabled: true }, // ~77m away (out of range)
    { x: 10, z: 6, priority: 0, enabled: true },   // ~11.6m away
    { x: 18, z: -12, priority: 0, enabled: true }, // ~21.6m away
  ];

  // Mobile / Enhancer cap = 1
  const mobileMask = selectActiveDynamicLights(candidates, 0, 0, 1, 25);
  assert.deepEqual(mobileMask, [true, false, false, false]);

  // Desktop cap = 2
  const desktopMask = selectActiveDynamicLights(candidates, 0, 0, 2, 25);
  assert.deepEqual(desktopMask, [true, false, true, false]);

  // Far away (>25m from all) -> zero active dynamic point/spot lights
  const farMask = selectActiveDynamicLights(candidates, 200, 200, 2, 25);
  assert.deepEqual(farMask, [false, false, false, false]);
});

test('Master Overhaul: second-order cloak spring-damper solver responds organically and stays bounded', () => {
  const spring = createCloakSpringState();
  // Sprint forward + turn right for 30 frames
  for (let i = 0; i < 30; i++) {
    computeCloakSpringStep(spring, 6.5, 0.08, 0, i * 0.016, 0.016);
  }
  assert.ok(Number.isFinite(spring.pitch) && spring.pitch > 0.25 && spring.pitch <= 0.78);
  assert.ok(Number.isFinite(spring.roll) && spring.roll > 0.05 && spring.roll <= 0.42);

  // Sudden large NaN/extreme inputs stay finite and clamped
  computeCloakSpringStep(spring, 999, -999, -999, 10, 0.5);
  assert.ok(Number.isFinite(spring.pitch) && spring.pitch >= -0.12 && spring.pitch <= 0.78);
  assert.ok(Number.isFinite(spring.roll) && spring.roll >= -0.42 && spring.roll <= 0.42);
});

test('Master Overhaul: AgXToneMapping, calibrated MeshStandardMaterial on non-glass hulls, and 20s startup video/logo timings', () => {
  const root = process.cwd();
  const engineSrc = fs.readFileSync(path.join(root, 'src', 'game', 'engine.ts'), 'utf8');
  assert.ok(engineSrc.includes('THREE.AgXToneMapping'), 'engine.ts must use THREE.AgXToneMapping');
  assert.ok(engineSrc.includes('runCpuEnhancerOptimizationPass'), 'engine.ts must expose runCpuEnhancerOptimizationPass');

  const heliSrc = fs.readFileSync(path.join(root, 'src', 'game', 'helicopter.ts'), 'utf8');
  const heliPhysicalMatches = heliSrc.match(/new THREE\.MeshPhysicalMaterial/g) ?? [];
  assert.equal(heliPhysicalMatches.length, 1, 'helicopter.ts should only use MeshPhysicalMaterial on canopy glass');

  const introSrc = fs.readFileSync(path.join(root, 'src', 'components', 'StartupLogoIntro.tsx'), 'utf8');
  assert.ok(introSrc.includes("STARTUP_INTRO_VIDEO_SRC = './video/intro-video.mp4'"));
  assert.ok(introSrc.includes('STARTUP_VIDEO_DURATION_MS = 15000'));
  assert.ok(introSrc.includes('STARTUP_LOGO_DURATION_MS = 5000'));
  assert.ok(introSrc.includes('data-testid="startup-intro-video"'));
  assert.ok(introSrc.includes('data-testid="startup-logo-progress"'));

  const introVideoPath = path.join(root, 'public', 'video', 'intro-video.mp4');
  assert.ok(fs.existsSync(introVideoPath), 'public/video/intro-video.mp4 must exist');
  const videoHeader = fs.readFileSync(introVideoPath).subarray(4, 8).toString('ascii');
  assert.equal(videoHeader, 'ftyp', 'public/video/intro-video.mp4 must have a valid MP4 ftyp header');

  const modalsSrc = fs.readFileSync(path.join(root, 'src', 'components', 'GameModals.tsx'), 'utf8');
  assert.ok(modalsSrc.includes('data-testid="cpu-enhancer-toast"'));
});

test('Ultimate V9: TextureCache refcounting prevents premature disposal and cleanly disposes at refcount 0', () => {
  clearTextureCache(false);
  let disposedCount = 0;
  let buildCount = 0;
  const makeFakeTex = (w: number, h: number) =>
    ({
      isTexture: true,
      image: { width: w, height: h },
      colorSpace: 'srgb',
      anisotropy: 16,
      wrapS: 1000,
      wrapT: 1000,
      dispose: () => {
        disposedCount += 1;
      },
    }) as unknown as import('three').CanvasTexture;

  const t1 = acquireCachedCanvasTexture('character:iris:128:3b5c78', () => {
    buildCount += 1;
    return makeFakeTex(128, 128);
  });
  const t2 = acquireCachedCanvasTexture('character:iris:128:3b5c78', () => {
    buildCount += 1;
    return makeFakeTex(128, 128);
  });
  const t3 = acquireCachedCanvasTexture('character:iris:128:7a4b2a', () => {
    buildCount += 1;
    return makeFakeTex(128, 128);
  });

  assert.equal(t1, t2, 'Identical keys must share one texture instance');
  assert.notEqual(t1, t3, 'Distinct content keys must produce distinct textures');
  assert.equal(buildCount, 2);
  assert.equal(getCachedTextureRefCount('character:iris:128:3b5c78'), 2);

  // Releasing one consumer must NOT dispose while refCount > 0
  assert.equal(releaseCachedCanvasTexture('character:iris:128:3b5c78', true), false);
  assert.equal(disposedCount, 0);
  assert.equal(getCachedTextureRefCount('character:iris:128:3b5c78'), 1);

  // Releasing final consumer with disposeOnZero=true disposes cleanly
  assert.equal(releaseCachedCanvasTexture('character:iris:128:3b5c78', true), true);
  assert.equal(disposedCount, 1);

  const diag = getTextureCacheDiagnostics();
  assert.equal(diag.entries, 1);
  assert.equal(diag.items[0]?.width, 128);
  assert.equal(diag.items[0]?.semanticType, 'character');

  clearTextureCache(true);
  assert.equal(disposedCount, 2);
});

test('Ultimate V9: 5-biome triplanar PBR terrain weights cover all 5 alpine biomes and sum to 1.0', () => {
  // 1. Shaded woodland floor -> Dark Alpine Forest Soil dominates
  const woodland = computeFiveBiomeTerrainWeights(4.2, 0.96, 0.92, 9.2);
  const sumW =
    woodland.forestSoil +
    woodland.alpineGrass +
    woodland.stratifiedRock +
    woodland.wetRiverbank +
    woodland.snowPeaks;
  assert.ok(Math.abs(sumW - 1) < 1e-6);
  assert.ok(woodland.forestSoil > woodland.alpineGrass);

  // 2. Open low valley meadow -> Alpine Grass dominates
  const meadow = computeFiveBiomeTerrainWeights(2.0, 0.98, 0.1, 9.2);
  assert.ok(meadow.alpineGrass > meadow.forestSoil);

  // 3. Steep cliff face -> Stratified Mountain Rock dominates
  const cliff = computeFiveBiomeTerrainWeights(6.5, 0.52, 0.5, 9.2);
  assert.ok(cliff.stratifiedRock > 0.85);

  // 4. Low river shoreline -> Wet Riverbank dominates
  const bank = computeFiveBiomeTerrainWeights(WATER_LEVEL + 0.1, 0.96, 0.3, 9.2);
  assert.ok(bank.wetRiverbank > 0.7);

  // 5. High summit ridge -> Snow-Dusted Mountain Peaks dominate
  const peak = computeFiveBiomeTerrainWeights(14.5, 0.92, 0.2, 9.2);
  assert.ok(peak.snowPeaks > 0.8);
});

test('Ultimate V9: Preset 5 dual pipeline telemetry, framebuffer check, PMREM sun-disc guard, 5-biome terrain cache key, and Stage 2 readiness gate', () => {
  const root = process.cwd();
  const terrainSrc = fs.readFileSync(path.join(root, 'src', 'game', 'terrain.ts'), 'utf8');
  assert.ok(terrainSrc.includes("customProgramCacheKey = () => 'alpine-5biome-triplanar-pbr-v9'"));
  assert.ok(terrainSrc.includes('#include <normal_fragment_maps>'));

  const pipelineSrc = fs.readFileSync(path.join(root, 'src', 'game', 'assetPipeline.ts'), 'utf8');
  assert.ok(pipelineSrc.includes('skyUniforms.showSunDisc.value = 0'));

  const engineSrc = fs.readFileSync(path.join(root, 'src', 'game', 'engine.ts'), 'utf8');
  assert.ok(engineSrc.includes('FRAMEBUFFER_COMPLETE'));
  assert.ok(engineSrc.includes("'ULTRA_LEGEND_FULL'"));
  assert.ok(engineSrc.includes("'ULTRA_LEGEND_MOBILE_FAST'"));
  assert.ok(engineSrc.includes('prepareSharedProceduralTextureSetAsync'));

  const introSrc = fs.readFileSync(path.join(root, 'src', 'components', 'StartupLogoIntro.tsx'), 'utf8');
  assert.ok(introSrc.includes('stage2MinComplete'));
  assert.ok(introSrc.includes('videoError'));

  const modelsSrc = fs.readFileSync(path.join(root, 'src', 'game', 'models.ts'), 'utf8');
  assert.ok(modelsSrc.includes("acquireCachedCanvasTexture(\n    `character:iris:128:"));
  assert.ok(modelsSrc.includes("'character_portrait'"));
});



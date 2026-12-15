import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  Bone,
  Box3,
  BoxGeometry,
  CylinderGeometry,
  Float32BufferAttribute,
  Group,
  LinearMipmapLinearFilter,
  Mesh,
  MeshStandardMaterial,
  NoColorSpace,
  RepeatWrapping,
  Scene,
  Skeleton,
  SkinnedMesh,
  SphereGeometry,
  SRGBColorSpace,
  Texture,
  Uint16BufferAttribute,
  Vector3,
} from 'three';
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
  buildEnemyModel,
  buildGermanShepherdModel,
  buildOperatorModel,
  buildSquadmateModel,
  clearEnemyModelTemplateCache,
  computeGrassCapacity,
  countVisibleCharacterDrawCalls,
  getCachedSculptedChestRigGeometry,
  getCachedSculptedForearmGeometry,
  getCachedSculptedPelvisGeometry,
  getCachedSculptedShinGeometry,
  getCachedSculptedThighGeometry,
  getCachedSculptedTorsoGeometry,
  getCachedSculptedUpperArmGeometry,
  inspectCharacterRigAnatomyAndPbr,
  inspectKodaRigAnatomy,
} from './models';
import {
  applyMicroDetailPbrShader,
  CinematicAccessibilityShader,
  computeCasSharpenWeight,
  computeGraphicsPresetConfig,
  computePbrAnisotropyForQuality,
  configurePbrTextureChannel,
  detectHardwareProfile,
  ensureUv2Attribute,
  GRAPHICS_PRESET_LABELS,
} from './shaders';
import {
  attachRealGlbAndPurgePrimitives,
  CHARACTER_GLB_ALIAS_TABLE,
  cloneValidatedGltfScene,
  computeAccurateObjectBounds,
  invalidateGlbGenerationToken,
  isGlbGenerationCurrent,
  isValidBinaryAssetBuffer,
  scanSceneZeroBoxDiagnostics,
  stampGlbGenerationToken,
} from './assetPipeline';
import { computeFiveBiomeTerrainWeights, computeTerrainPuddleRoughness } from './terrain';
import {
  AUDIO_SETTINGS_TEST_LINE_BN,
  CHARACTER_VOICE_PROFILES,
  formatActiveVoiceTierBadge,
  resolveCharacterVoiceProfile,
} from './bengaliVoice';
import { buildReflectiveMistfallWater, shouldUpdateWaterReflection } from './water';
import { SoundEngine } from './audio';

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

  // Preset 4: mobile capped cleanly at 1.4x DPR, desktop capped at 2.25x DPR, adaptive throttle disabled
  for (const dpr of [1.0, 2.0, 2.75, 3.0]) {
    const mob = computeGraphicsPresetConfig('ultra', dpr, false, 16, 4096, true);
    const desk = computeGraphicsPresetConfig('ultra', dpr, false, 16, 4096, false);
    assert.equal(mob.pixelRatio, Math.min(dpr, 1.4));
    assert.equal(mob.allowAdaptiveThrottle, false);
    assert.equal(mob.useGtao, false);
    assert.equal(mob.useSmaa, false);
    assert.equal(mob.msaaSamples, 2);
    assert.ok(mob.shadowMapSize <= 2048);

    assert.equal(desk.pixelRatio, Math.min(dpr, 2.25));
    assert.equal(desk.allowAdaptiveThrottle, false);
    assert.equal(desk.msaaSamples, 4);
  }

  // Preset 5: mobile capped at 1.5x DPR + 2x MSAA; desktop supersampled up to 2.5x DPR + 4x MSAA + GTAO
  const legendMobile = computeGraphicsPresetConfig('ultra_legend', 3.0, false, 16, 4096, true);
  assert.equal(legendMobile.pixelRatio, 1.5);
  assert.equal(legendMobile.msaaSamples, 2);
  assert.equal(legendMobile.allowAdaptiveThrottle, false);
  assert.equal(legendMobile.useGtao, false);
  assert.equal(legendMobile.useSmaa, false);
  assert.equal(legendMobile.shadowMapSize, 2048);
  assert.equal(legendMobile.waterReflectionSize, 512);

  const legendLowDprDesktop = computeGraphicsPresetConfig('ultra_legend', 1.0, false, 16, 4096, false);
  assert.equal(legendLowDprDesktop.pixelRatio, 2.25);
  assert.equal(legendLowDprDesktop.dprMultiplier, 2.25);
  assert.equal(legendLowDprDesktop.allowAdaptiveThrottle, false);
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
  // Mobile Direct One-Pass fast path applies strictly to 'performance'/'balanced' when colorblindMode === 'none'
  const balancedMobileCfg = computeGraphicsPresetConfig('balanced', 2.0, false, 16, 4096, true);
  const mobileFastPath = computeEffectiveRenderPath(balancedMobileCfg, {
    isMobile: true,
    cpuEnhancerEnabled: true,
    cinematicEffects: true,
    colorblindMode: 'none',
  });
  assert.equal(mobileFastPath.renderPath, 'DIRECT_ONE_PASS');
  assert.equal(mobileFastPath.useComposer, false);
  assert.deepEqual(mobileFastPath.activePasses, ['DirectOnePass']);
  assert.equal(mobileFastPath.toneMappingExposure, balancedMobileCfg.directExposure);

  // Mobile colorblindMode !== 'none' MUST unlock EffectComposer even on Balanced + CPU Enhancer
  const mobileColorblindPath = computeEffectiveRenderPath(balancedMobileCfg, {
    isMobile: true,
    cpuEnhancerEnabled: true,
    cinematicEffects: false,
    colorblindMode: 'deuteranopia',
  });
  assert.equal(mobileColorblindPath.renderPath, 'COMPOSER');
  assert.equal(mobileColorblindPath.useComposer, true);

  // Mobile High / Ultra / Ultra Legend with cinematicEffects enabled MUST use mobile EffectComposer
  const legendMobileCfg = computeGraphicsPresetConfig('ultra_legend', 2.0, false, 16, 4096, true);
  const mobileLegendPath = computeEffectiveRenderPath(legendMobileCfg, {
    isMobile: true,
    cpuEnhancerEnabled: true,
    cinematicEffects: true,
    colorblindMode: 'none',
  });
  assert.equal(mobileLegendPath.renderPath, 'COMPOSER');
  assert.equal(mobileLegendPath.useComposer, true);

  // Desktop still uses EffectComposer when configured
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

test('Master Overhaul: ACESFilmicToneMapping, calibrated MeshStandardMaterial on non-glass hulls, and 20s startup video/logo timings', () => {
  const root = process.cwd();
  const engineSrc = fs.readFileSync(path.join(root, 'src', 'game', 'engine.ts'), 'utf8');
  assert.ok(engineSrc.includes('THREE.ACESFilmicToneMapping'), 'engine.ts must use THREE.ACESFilmicToneMapping');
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

test('Live-Device Audit Fixes (1-7): <=7 draw calls/character, sculpted Lathe limbs, grass caps, mobile single-pass water, desktop_ultra detection, intro poster & voice/touch sync', () => {
  const dummyTex = {} as Parameters<typeof buildOperatorModel>[0];

  // Fix 1 & 3: Every humanoid rig (Player, Squadmates, Enemies, Boss) bakes into <= 7 visible draw calls
  const heroRig = buildOperatorModel(dummyTex, 'shadow_recon', 'bone_respirator', 'matte_carbon', true);
  const heroDrawStats = countVisibleCharacterDrawCalls(heroRig.root);
  assert.ok(heroDrawStats.drawCalls <= 7, `Hero draw calls must be <= 7, got ${heroDrawStats.drawCalls}`);

  for (const sqId of ['mira', 'viper', 'viktor'] as const) {
    const sqRig = buildSquadmateModel(dummyTex, sqId, 0);
    const stats = countVisibleCharacterDrawCalls(sqRig.root);
    assert.ok(stats.drawCalls <= 7, `Squadmate ${sqId} draw calls must be <= 7, got ${stats.drawCalls}`);
  }

  for (const faction of ['iron_directorate', 'ash_marauders', 'obsidian_syndicate'] as const) {
    const enRig = buildEnemyModel(dummyTex, faction, false);
    const stats = countVisibleCharacterDrawCalls(enRig.root);
    assert.ok(stats.drawCalls <= 7, `Enemy ${faction} draw calls must be <= 7, got ${stats.drawCalls}`);
  }

  const bossRig = buildEnemyModel(dummyTex, 'iron_directorate', true);
  const bossStats = countVisibleCharacterDrawCalls(bossRig.root);
  assert.ok(bossStats.drawCalls <= 7, `Boss draw calls must be <= 7, got ${bossStats.drawCalls}`);

  // Fix 3: Sculpted anatomical LatheGeometry limbs replace robotic cylinders/capsules
  assert.equal(getCachedSculptedUpperArmGeometry().type, 'LatheGeometry');
  assert.equal(getCachedSculptedForearmGeometry().type, 'LatheGeometry');
  assert.equal(getCachedSculptedThighGeometry().type, 'LatheGeometry');
  assert.equal(getCachedSculptedShinGeometry().type, 'LatheGeometry');

  // Fix 1: Platform & preset grass instance caps match tightened <=220k mobile / desktop budgets
  assert.equal(computeGrassCapacity('mobile', 'performance', false), 800);
  assert.equal(computeGrassCapacity('mobile', 'balanced', false), 1400);
  assert.equal(computeGrassCapacity('mobile', 'high', false), 2200);
  assert.equal(computeGrassCapacity('mobile', 'ultra', false), 3200);
  assert.equal(computeGrassCapacity('mobile', 'ultra_legend', false), 3200);
  assert.equal(computeGrassCapacity('desktop_ultra', 'ultra_legend', false), 6500);
  assert.equal(computeGrassCapacity('desktop_standard', 'high', true), 800);

  // Fix 1: Mobile water NEVER instantiates planar reflector double-scene re-render
  const waterTex = { waterNormal: new Texture() } as unknown as Parameters<typeof buildReflectiveMistfallWater>[1];
  const mobileWater = buildReflectiveMistfallWater(
    new Scene(),
    waterTex,
    false,
    { isMobile: true },
  );
  assert.equal(mobileWater.usesPlanarWater, false);
  assert.equal(mobileWater.reflectionResolution, 0);
  mobileWater.dispose();

  // Fix 7: Hardware-aware scaling distinguishes Apple Silicon MacBook / dedicated GPU PCs as desktop_ultra (never mobile!)
  const macbook = detectHardwareProfile(false, 'Apple M3 Pro', 1512, 16, 16384, 12, 2.0, 16384);
  assert.equal(macbook.platformTier, 'desktop_ultra');
  assert.equal(macbook.tier, 'pc_high');
  assert.equal(macbook.maxShadowMapSize, 4096);

  // Hardware-aware guard: low maxRenderbufferSize (< 4096) downgrades desktop_ultra to desktop_standard cleanly
  const lowRbDesktop = detectHardwareProfile(false, 'NVIDIA GeForce RTX 4080', 1920, 16, 16384, 16, 1.5, 2048);
  assert.equal(lowRbDesktop.platformTier, 'desktop_standard');
  assert.equal(lowRbDesktop.maxShadowMapSize, 2048);

  const macSafari = detectHardwareProfile(false, 'Apple GPU', 1440, 16, 16384, 8, 2.0, 16384);
  assert.equal(macSafari.platformTier, 'desktop_ultra');

  const rtxDesktop = detectHardwareProfile(false, 'NVIDIA GeForce RTX 4080', 2560, 16, 16384, 16, 1.5, 16384);
  assert.equal(rtxDesktop.platformTier, 'desktop_ultra');

  const androidPhone = detectHardwareProfile(true, 'Adreno (TM) 740', 844, 16, 4096, 8, 2.75, 4096);
  assert.equal(androidPhone.platformTier, 'mobile');

  // Fix 5 & 6: Intro video poster/controls/no-early-voice, drop-in character index, voice->subtitle sync, QA touch ring reaper
  const root = process.cwd();
  const introSrc = fs.readFileSync(path.join(root, 'src', 'components', 'StartupLogoIntro.tsx'), 'utf8');
  assert.ok(introSrc.includes('STARTUP_VIDEO_POSTER_DATA_URI'));
  assert.ok(introSrc.includes('controls={false}'));
  assert.ok(introSrc.includes('disablePictureInPicture'));
  assert.ok(!introSrc.includes('bengaliVoice.speak('), 'Stage 1/2 startup intro must not invoke bengaliVoice.speak');

  const dropInIndexPath = path.join(root, 'public', 'models', 'characters', 'index.json');
  assert.ok(fs.existsSync(dropInIndexPath), 'public/models/characters/index.json must exist');

  const modalsSrc = fs.readFileSync(path.join(root, 'src', 'components', 'GameModals.tsx'), 'utf8');
  assert.ok(modalsSrc.includes('subtitleLanguageLocked'));
  assert.ok(modalsSrc.includes('toggle-subtitle-voice-sync'));
  assert.ok(modalsSrc.includes('HARDCORE COMBAT (NO AIM ASSIST · DIFFICULTY MODE)'));
  assert.ok(modalsSrc.includes('(Combat difficulty only — graphics presets are in the Graphics tab)'));

  const rainbowSrc = fs.readFileSync(path.join(root, 'src', 'components', 'RainbowKineticText.tsx'), 'utf8');
  assert.ok(!/\bblur-(?:2xl|xl|lg|md)\b/.test(rainbowSrc), 'RainbowKineticText must not use CSS blur-* filters on animated glow layers');
  assert.ok(!rainbowSrc.includes('drop-shadow('), 'RainbowKineticText SVG spiders must not use CSS filter drop-shadow');
  assert.ok(introSrc.includes('STARTUP_STAGE_FAILSAFE_MS = 6000'), 'StartupLogoIntro must enforce 6-second stage fail-safe watchdog');

  const hudSrc = fs.readFileSync(path.join(root, 'src', 'components', 'GameHUD.tsx'), 'utf8');
  assert.ok(hudSrc.includes('export const QA_TOUCH_RING_STALE_MS = 600;'));
  assert.ok(hudSrc.includes('damage-popups-layer'));
});

test('Build V9 Forensic Reconstruction: all 5 presets visually distinct, BGM hard-pauses 400ms on voice, Vite Rolldown & GLB auto-discovery', async () => {
  const presets = ['performance', 'balanced', 'high', 'ultra', 'ultra_legend'] as const;
  const mobileCfgs = presets.map((p) => computeGraphicsPresetConfig(p, 2.75, false, 16, 4096, true));

  // Strictly escalating visual differentiation across all 5 presets (fixes mobile "same/ditto" flattening!)
  for (let i = 1; i < mobileCfgs.length; i++) {
    assert.ok(
      mobileCfgs[i].directExposure > mobileCfgs[i - 1].directExposure,
      `${presets[i]} directExposure (${mobileCfgs[i].directExposure}) must exceed ${presets[i - 1]} (${mobileCfgs[i - 1].directExposure})`,
    );
    assert.ok(
      mobileCfgs[i].sunIntensityBoost > mobileCfgs[i - 1].sunIntensityBoost,
      `${presets[i]} sunIntensityBoost must exceed ${presets[i - 1]}`,
    );
    assert.ok(
      mobileCfgs[i].rimLightIntensity > mobileCfgs[i - 1].rimLightIntensity,
      `${presets[i]} rimLightIntensity must exceed ${presets[i - 1]}`,
    );
    assert.ok(
      mobileCfgs[i].envMapIntensity > mobileCfgs[i - 1].envMapIntensity,
      `${presets[i]} envMapIntensity must exceed ${presets[i - 1]}`,
    );
    assert.ok(
      mobileCfgs[i].microReliefScale > mobileCfgs[i - 1].microReliefScale,
      `${presets[i]} microReliefScale must exceed ${presets[i - 1]}`,
    );
  }
  assert.equal(mobileCfgs[0].shadowMapSize, 512);
  assert.equal(mobileCfgs[1].shadowMapSize, 1024);
  assert.equal(mobileCfgs[3].shadowMapSize, 2048);
  assert.equal(mobileCfgs[4].shadowMapSize, 2048);
  assert.equal(mobileCfgs[3].anisotropy, 16);
  assert.equal(mobileCfgs[4].anisotropy, 16);

  // SoundEngine hard-pauses BGM during voice and waits 400ms before resuming
  const snd = new SoundEngine();
  assert.equal(snd.voiceBgmResumeDelayMs, 400);
  assert.ok(snd.getTargetMusicGain() > 0, 'Music gain should be active before voice speaks');
  snd.setVoiceDuck('narration_1', true);
  assert.equal(snd.getTargetMusicGain(), 0, 'BGM must hard-pause to 0 while voice speaks');
  assert.equal(snd.isMusicDucked(), true);
  snd.setVoiceDuck('narration_1', false);
  assert.equal(snd.getTargetMusicGain(), 0, 'BGM must stay paused immediately after voice ends (400ms grace)');
  await new Promise((r) => setTimeout(r, 450));
  assert.ok(snd.getTargetMusicGain() > 0, 'BGM must resume cleanly after 400ms delay');
  assert.equal(snd.isMusicDucked(), false);
  snd.dispose();

  // Engine, Vite, CI security, Manifest integrity, and World architectural invariants
  const root = process.cwd();
  const engineSrc = fs.readFileSync(path.join(root, 'src', 'game', 'engine.ts'), 'utf8');
  assert.ok(engineSrc.includes('actorContactShadows'));
  assert.ok(engineSrc.includes('trailerLookCurrent.lerp'));
  assert.ok(engineSrc.includes('computeShadowUpdateInterval'));
  const shadersSrc = fs.readFileSync(path.join(root, 'src', 'game', 'shaders.ts'), 'utf8');
  assert.ok(shadersSrc.includes('movedDistSq > 0.35'));
  assert.ok(engineSrc.includes('createResilientWebGLRenderer'));
  assert.ok(engineSrc.includes('beforeTriangles'));
  assert.ok(engineSrc.includes('afterTriangles'));

  const appSrc = fs.readFileSync(path.join(root, 'src', 'App.tsx'), 'utf8');
  assert.ok(appSrc.includes("bootError && activeModal !== 'settings'"));

  const zipExporterSrc = fs.readFileSync(path.join(root, 'src', 'dev', 'QuickSourceZipExporter.tsx'), 'utf8');
  assert.ok(!zipExporterSrc.includes("!**/public/assets/aistudio/**"));

  const ciSrc = fs.readFileSync(path.join(root, '.github', 'workflows', 'build-apk.yml'), 'utf8');
  assert.ok(!ciSrc.includes('"cleartext": True'));
  assert.ok(!ciSrc.includes('"allowMixedContent": True'));
  assert.ok(!ciSrc.includes('"webContentsDebuggingEnabled": True'));

  // Every portrait marked present:true and every HD entry marked bundled:true MUST exist on disk
  const portraitMan = JSON.parse(
    fs.readFileSync(path.join(root, 'public', 'assets', 'portraits', 'manifest.json'), 'utf8'),
  ) as { portraits: Array<{ characterId: string; present: boolean; portraitPath: string }> };
  for (const p of portraitMan.portraits) {
    if (p.present) {
      const rel = p.portraitPath.replace(/^\.\//, '');
      assert.ok(fs.existsSync(path.join(root, 'public', rel)), `Missing portrait on disk: ${rel}`);
    }
  }
  const hdMan = JSON.parse(
    fs.readFileSync(path.join(root, 'public', 'assets', 'hd', 'manifest.json'), 'utf8'),
  ) as {
    entries: Array<{
      id: string;
      bundled: boolean;
      localPath: string;
      expectedBytes?: number;
      sha256?: string | null;
    }>;
  };
  for (const e of hdMan.entries) {
    if (e.bundled) {
      assert.ok(
        e.localPath.startsWith('./assets/hd/') || e.localPath.startsWith('./models/'),
        `Bundled HD entry ${e.id} must use safe relative localPath, got: ${e.localPath}`,
      );
      assert.ok(!e.localPath.includes('..'), `Bundled HD entry ${e.id} must not traverse directories`);
      assert.ok((e.expectedBytes ?? 0) > 0, `Bundled HD entry ${e.id} must declare expectedBytes > 0`);
      if (e.sha256) {
        assert.match(e.sha256, /^[a-f0-9]{64}$/i, `Bundled HD entry ${e.id} sha256 must be 64 hex chars`);
      }
      const rel = e.localPath.replace(/^\.\//, '');
      const fullPath = path.join(root, 'public', rel);
      if (fs.existsSync(fullPath)) {
        const stat = fs.statSync(fullPath);
        assert.equal(
          stat.size,
          e.expectedBytes,
          `Bundled HD binary byte size mismatch for ${rel}: expected ${e.expectedBytes}, got ${stat.size}`,
        );
      }
    }
  }

  const viteSrc = fs.readFileSync(path.join(root, 'vite.config.ts'), 'utf8');
  assert.ok(viteSrc.includes("name: 'game-engine'"));
  assert.ok(viteSrc.includes("name: 'auto-character-glb-manifest'"));
});

test('Zero-Freeze Prime Forensic Repair: cached baked enemy templates, terrain fragment shader branch-skipping, diff-guarded settings/disposal, 5Hz light pooling & live telemetry', async () => {
  clearEnemyModelTemplateCache();
  const fakeTex = new Texture();
  const dummyTex = {
    fabricNormal: fakeTex,
    metalRoughness: fakeTex,
    hazardStripeAlbedo: fakeTex,
    hexGripNormal: fakeTex,
  } as unknown as Parameters<typeof buildEnemyModel>[0];

  // First enemy builds & caches the 7-limb template; subsequent spawns share geometries with independent hit-flash materials
  const firstEnemy = buildEnemyModel(dummyTex, 'iron_directorate', false);
  const tStart = performance.now();
  const clones = Array.from({ length: 10 }, () => buildEnemyModel(dummyTex, 'iron_directorate', false));
  const spawn10Ms = performance.now() - tStart;

  assert.ok(spawn10Ms < 25, `Spawning 10 cached enemy rigs must be <25ms, got ${spawn10Ms.toFixed(2)}ms`);
  assert.equal(firstEnemy.hitMeshes.length, 7);
  assert.equal(clones[0].hitMeshes.length, 7);
  for (let i = 0; i < 7; i++) {
    assert.strictEqual(
      clones[0].hitMeshes[i].geometry,
      firstEnemy.hitMeshes[i].geometry,
      `Limb ${i} must share cached BufferGeometry`,
    );
    assert.equal(
      clones[0].hitMeshes[i].geometry.userData?.sharedCached,
      true,
      `Shared limb ${i} geometry must be marked sharedCached=true`,
    );
    assert.notStrictEqual(
      clones[0].hitMeshes[i].material,
      firstEnemy.hitMeshes[i].material,
      `Limb ${i} must clone material so enemy hit-flash emissive stays independent`,
    );
  }
  const counts = countVisibleCharacterDrawCalls(clones[0].root);
  assert.ok(counts.drawCalls <= 7, `Cached enemy must stay <= 7 DC, got ${counts.drawCalls}`);
  clearEnemyModelTemplateCache();
  fakeTex.dispose();

  // Terrain shader optimization & uTerrainDetail uniform
  const root = process.cwd();
  const terrainSrc = fs.readFileSync(path.join(root, 'src', 'game', 'terrain.ts'), 'utf8');
  assert.ok(terrainSrc.includes('uTerrainDetail'), 'terrain.ts must expose uTerrainDetail preset uniform');
  assert.ok(terrainSrc.includes('if (rockMask > 0.01)'), 'terrain.ts must branch-skip triplanar rock noise on flat ground');
  assert.ok(terrainSrc.includes('if (uTerrainDetail > 0.35 && cliffNormWeight > 0.03)'), 'terrain.ts must gate cliff normal perturbation');
  assert.ok(!terrainSrc.includes('puddleNoiseR'), 'terrain.ts roughnessmap_fragment must reuse standingPuddle without duplicate noise');

  // Engine zero-freeze, disposal safety, 5Hz pooling, and telemetry invariants
  const engineSrc = fs.readFileSync(path.join(root, 'src', 'game', 'engine.ts'), 'utf8');
  assert.ok(engineSrc.includes('disposeRigOwnedResources'), 'engine.ts must dispose non-shared geometries and materials cleanly');
  assert.ok(engineSrc.includes('dynamicLightPoolAccum'), 'engine.ts must throttle dynamic light/shadow pooling to 5Hz');
  assert.ok(engineSrc.includes('recordInputAckMs'), 'engine.ts must record input-to-acknowledgement latency');
  assert.ok(engineSrc.includes('longTaskObserver'), 'engine.ts must observe live browser long tasks');
  assert.ok(engineSrc.includes('animationState:'), 'engine.ts must expose live animationState telemetry');
  assert.ok(engineSrc.includes('const graphicsChanged ='), 'engine.ts applySettings must diff-guard heavy renderer reconfiguration');
  assert.ok(engineSrc.includes('const playerChanged ='), 'engine.ts applyCustomization must diff-guard hero/squad rig rebuilds');

  // App debounced backup & post-paint preset reconfiguration
  const appSrc = fs.readFileSync(path.join(root, 'src', 'App.tsx'), 'utf8');
  assert.ok(appSrc.includes('scheduleLocalProgressBackup'), 'App.tsx must debounce heavy localStorage backup serialization');
  assert.ok(appSrc.includes('recordInputAckMs'), 'App.tsx must report input-to-acknowledgement time to engine');

  // Live QA HUD displays LT, ACK, ANIM, P95
  const hudSrc = fs.readFileSync(path.join(root, 'src', 'components', 'GameHUD.tsx'), 'utf8');
  assert.ok(hudSrc.includes('qa.longTaskCount'), 'GameHUD QA overlay must display live long-task count');
  assert.ok(hudSrc.includes('qa.lastInputAckMs'), 'GameHUD QA overlay must display input-to-acknowledgement time');
  assert.ok(hudSrc.includes('qa.animationState'), 'GameHUD QA overlay must display live animation state');
});

test('Mobile ARM P0/P1/P2 Fixes: Android 11 es2020/chrome83, shared primitive cache, mobile LOW shadow disable, non-glare water, Bengali font, and honest diagnostics', async () => {
  const root = process.cwd();

  // 1. P0 Android 11 build target + inline boot watchdog
  const viteSrc = fs.readFileSync(path.join(root, 'vite.config.ts'), 'utf8');
  assert.ok(viteSrc.includes("target: 'es2020'"), 'vite.config.ts must target es2020 for Android 11 WebView');
  assert.ok(viteSrc.includes("cssTarget: 'chrome83'"), 'vite.config.ts must set cssTarget chrome83');

  const htmlSrc = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  assert.ok(htmlSrc.includes('Noto+Sans+Bengali:wght@400;500;600;700'), 'index.html must load Noto Sans Bengali');
  assert.ok(htmlSrc.includes('unhandledrejection'), 'index.html must include inline boot-error handler');
  assert.ok(htmlSrc.includes('8000'), 'index.html must include 8-second mount watchdog');
  assert.ok(htmlSrc.includes('__TOI_SIGNAL_MOUNTED__'), 'index.html must expose explicit React mount signal');

  const appSrc = fs.readFileSync(path.join(root, 'src', 'App.tsx'), 'utf8');
  assert.ok(appSrc.includes('__TOI_SIGNAL_MOUNTED__'), 'App.tsx must invoke explicit React mount signal');

  const cssSrc = fs.readFileSync(path.join(root, 'src', 'index.css'), 'utf8');
  assert.ok(cssSrc.includes("'Noto Sans Bengali'"), 'index.css must include Noto Sans Bengali fallback');

  // 2. P0 Android 11 CSS compatibility transform unit checks (@layer, @property fallback, inset, dvh)
  const { transformCssForAndroid11 } = await import('../compat/android11CssCompat');
  const sampleTailwindCss =
    '@layer properties{@supports (((-webkit-hyphens:none)) and (not (margin-trim:block))) or ((-moz-orient:inline) and (not (color:rgb(from red r g b)))){*,:before,:after{--tw-border-style:solid}}}' +
    '@layer theme{:root{--spacing:.25rem}}' +
    '@layer base{body{margin:0}}' +
    '@layer components;' +
    '@layer utilities{.inset-2{inset:calc(var(--spacing) * 2)}.max-h-\\[90dvh\\]{max-height:90dvh}.border-amber-400\\/50{border-color:#fcbb0080}@supports (color:color-mix(in lab, red, red)){.border-amber-400\\/50{border-color:color-mix(in oklab, var(--color-amber-400) 50%, transparent)}}}';
  const compat = transformCssForAndroid11(sampleTailwindCss);
  assert.equal(/@layer\b/.test(compat.css), false, 'All @layer wrappers and statements must be unwrapped for Chrome 83');
  assert.equal(compat.stats.unwrappedLayerBlocks, 4);
  assert.equal(compat.stats.removedLayerStatements, 1);
  assert.equal(compat.stats.patchedPropertySupports, true, 'Chrome 83/84 @property fallback must be added');
  assert.ok(compat.css.includes('or (not (content-visibility:auto))'), 'Chrome 83/84 fallback query must be appended');
  assert.ok(
    compat.css.includes('top:calc(var(--spacing) * 2);right:calc(var(--spacing) * 2);bottom:calc(var(--spacing) * 2);left:calc(var(--spacing) * 2)'),
    'Single-value inset shorthand must expand to physical edges for Chrome 83',
  );
  assert.ok(
    compat.css.includes('max-height:90vh;max-height:90dvh'),
    'dvh declaration must be preceded by classic vh fallback',
  );
  // Cascade order must remain intact: properties -> theme -> base -> utilities
  assert.ok(compat.css.indexOf('--spacing:.25rem') < compat.css.indexOf('body{margin:0}'));
  assert.ok(compat.css.indexOf('body{margin:0}') < compat.css.indexOf('.inset-2{'));

  // 3. P0 Shared primitive geometry cache & reference-counted disposal lifecycle
  const {
    acquireSharedPrimitiveCacheUser,
    getSharedBoxGeometry,
    getSharedCylinderGeometry,
    getSharedPrimitiveCacheStats,
    releaseSharedPrimitiveCacheUser,
  } = await import('./models');
  acquireSharedPrimitiveCacheUser();
  acquireSharedPrimitiveCacheUser();
  const b1 = getSharedBoxGeometry(1.23, 0.45, 0.67);
  const b2 = getSharedBoxGeometry(1.23, 0.45, 0.67);
  assert.strictEqual(b1, b2, 'Identical BoxGeometry dimensions must return the exact cached instance');
  assert.equal(b1.userData.sharedCached, true);
  const c1 = getSharedCylinderGeometry(0.2, 0.2, 1.0, 12);
  const c2 = getSharedCylinderGeometry(0.2, 0.2, 1.0, 12);
  assert.strictEqual(c1, c2, 'Identical CylinderGeometry dimensions must return the exact cached instance');
  assert.ok(getSharedPrimitiveCacheStats().hits >= 2);
  // Releasing 1 of 2 users keeps cache intact; releasing final user disposes and clears cache
  assert.equal(releaseSharedPrimitiveCacheUser(), 1);
  assert.ok(getSharedPrimitiveCacheStats().cachedGeometries >= 2);
  assert.equal(releaseSharedPrimitiveCacheUser(), 0);
  assert.equal(getSharedPrimitiveCacheStats().cachedGeometries, 0);

  // 4. P0 Preset-aware mobile shadow cadence & DPR floor
  const { computeShadowUpdateInterval } = await import('./shaders');
  assert.equal(
    computeShadowUpdateInterval({
      isMobile: true,
      graphicsQuality: 'performance',
      phase: 'playing',
      movedDistSq: 2.0,
      cpuEnhancerOn: true,
    }),
    null,
    'Mobile LOW must disable dynamic sun shadow updates',
  );
  assert.equal(
    computeShadowUpdateInterval({
      isMobile: true,
      graphicsQuality: 'balanced',
      phase: 'playing',
      movedDistSq: 2.0,
      cpuEnhancerOn: true,
    }),
    8,
    'Mobile MEDIUM moving must update shadows every 8 frames',
  );
  assert.equal(
    computeShadowUpdateInterval({
      isMobile: true,
      graphicsQuality: 'balanced',
      phase: 'playing',
      movedDistSq: 0.05,
      cpuEnhancerOn: true,
    }),
    20,
    'Mobile MEDIUM stationary must update shadows every 20 frames',
  );
  assert.equal(
    computeShadowUpdateInterval({
      isMobile: true,
      graphicsQuality: 'high',
      phase: 'playing',
      movedDistSq: 2.0,
      cpuEnhancerOn: true,
    }),
    4,
    'Mobile HIGH moving must update shadows every 4 frames (not degraded by MEDIUM cadence)',
  );
  assert.equal(
    computeShadowUpdateInterval({
      isMobile: true,
      graphicsQuality: 'ultra_legend',
      phase: 'playing',
      movedDistSq: 2.0,
      cpuEnhancerOn: true,
    }),
    2,
    'Mobile ULTRA LEGEND moving must keep crisp 2-frame shadow cadence',
  );

  const engineSrc = fs.readFileSync(path.join(root, 'src', 'game', 'engine.ts'), 'utf8');
  assert.ok(engineSrc.includes('const dprFloor = isMobile ? 0.75 : 0.85'), 'Mobile adaptive DPR floor must be 0.75');
  assert.ok(
    engineSrc.includes("const disableMobileLowShadows = isMobile && this.settings.graphicsQuality === 'performance'"),
    'Mobile LOW preset must disable dynamic shadow map in favor of actorContactShadows',
  );
  assert.ok(engineSrc.includes('computeShadowUpdateInterval({'), 'engine.ts must use preset-aware computeShadowUpdateInterval');
  assert.ok(
    engineSrc.includes('if (this.sunLight.castShadow && this.renderer.shadowMap.enabled)'),
    'engine.ts must skip shadow-camera target updates when dynamic shadows are disabled',
  );
  assert.ok(engineSrc.includes('this.elapsed >= 5.0'), 'engine.ts must protect cold-start frames from adaptive DPR throttling');

  // 5. P1 Calibrated MeshStandardMaterial water (zero blinding white glare)
  const waterSrc = fs.readFileSync(path.join(root, 'src', 'game', 'water.ts'), 'utf8');
  assert.ok(!waterSrc.includes('new THREE.MeshPhysicalMaterial'), 'water.ts must not use expensive clearcoat MeshPhysicalMaterial');
  assert.ok(waterSrc.includes('new THREE.MeshStandardMaterial'), 'water.ts must use calibrated MeshStandardMaterial');
  assert.ok(waterSrc.includes('envMapIntensity: 0.72'), 'water.ts must clamp envMapIntensity to 0.72');

  // 6. P1/P2 Settings single-tap presets, ACTIVE badge, WebGL Unavailable diagnostics, and 0% error boot bar
  const modalsSrc = fs.readFileSync(path.join(root, 'src', 'components', 'GameModals.tsx'), 'utf8');
  assert.ok(modalsSrc.includes('0 FPS (N/A) · WEBGL UNAVAILABLE'), 'Diagnostics must report WEBGL UNAVAILABLE when WebGL fails');
  assert.ok(modalsSrc.includes("if (pointerType !== 'touch')"), 'Double-tap confirmation guard must apply only to mobile touch');
  assert.ok(modalsSrc.includes('graphics-preset-active-${preset.id}'), 'Active graphics preset must display explicit ACTIVE badge');

  const introSrc = fs.readFileSync(path.join(root, 'src', 'components', 'StartupLogoIntro.tsx'), 'utf8');
  assert.ok(introSrc.includes("const isBootError = bootProgress?.stage === 'error'"), 'StartupLogoIntro must detect error boot stage');
  assert.ok(introSrc.includes('3D ENGINE STARTUP FAILED'), 'StartupLogoIntro must freeze at 0% on error');
});

test('CI & Git-Sync Immunity Guard: android11CssCompat relocated to src/compat, vite.config clean, .gitignore root-anchored, Node 24 CI', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const root = process.cwd();

  // 1. src/compat/android11CssCompat.ts exists on disk and forbidden src folder is gone
  const compatPath = path.join(root, 'src', 'compat', 'android11CssCompat.ts');
  assert.equal(fs.existsSync(compatPath), true, 'src/compat/android11CssCompat.ts must exist on disk');

  const forbiddenDir = path.join(root, 'src', 'build');
  assert.equal(fs.existsSync(forbiddenDir), false, 'Forbidden src subfolder must not exist on disk');

  // 2. vite.config.ts does not reference the forbidden src subfolder and imports from src/compat
  const viteSrc = fs.readFileSync(path.join(root, 'vite.config.ts'), 'utf8');
  const forbiddenPrefix = ['src', 'build', ''].join('/');
  assert.equal(
    viteSrc.includes(forbiddenPrefix),
    false,
    'vite.config.ts must not reference forbidden build subfolder under src',
  );
  assert.ok(
    viteSrc.includes('./src/compat/android11CssCompat'),
    'vite.config.ts must import transformCssForAndroid11 from ./src/compat/android11CssCompat',
  );

  // 3. .gitignore must not contain an unanchored bare 'build' or 'build/' line
  const gitignoreLines = fs
    .readFileSync(path.join(root, '.gitignore'), 'utf8')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith('#'));

  assert.equal(
    gitignoreLines.some((line) => line === 'build' || line === 'build/' || line === '**/build' || line === '**/build/'),
    false,
    '.gitignore must not contain an unanchored bare build/ rule that hides src/ files from GitHub',
  );
  assert.ok(gitignoreLines.includes('/build/'), '.gitignore should anchor root build output as /build/');

  // 4. GitHub Actions APK workflow uses Node 24 for @capacitor/cli@8.2.0 compatibility
  const workflowSrc = fs.readFileSync(path.join(root, '.github', 'workflows', 'build-apk.yml'), 'utf8');
  assert.ok(workflowSrc.includes("node-version: '24'"), 'build-apk.yml must configure Node.js 24');
});

test('Real-Android & Live-Web Forensic Repair: Safe UI Mode exit, Auto-Best mobile GPU high preset, HARDCORE COMBAT label, and frame-sliced async textures', () => {
  const root = process.cwd();

  // 1. Live Web ENGINE STARTUP RECOVERY always offers CONTINUE IN SAFE UI MODE
  const appSrc = fs.readFileSync(path.join(root, 'src', 'App.tsx'), 'utf8');
  assert.ok(appSrc.includes('data-testid="btn-continue-safe-ui"'), 'App.tsx must render btn-continue-safe-ui');
  assert.ok(appSrc.includes('CONTINUE IN SAFE UI MODE'), 'Recovery overlay must display CONTINUE IN SAFE UI MODE');
  assert.ok(appSrc.includes('handleEnterSafeUiMode'), 'App.tsx must wire handleEnterSafeUiMode to unlock Main Menu');
  assert.ok(appSrc.includes('data-testid="safe-ui-mode-banner"'), 'Safe UI Mode must render non-blocking retry strip');

  // 2. Auto-Best selects High on real mobile GPUs and Performance ONLY on software WebGL
  const realMobileAuto = buildAutoBestSettingsProfile(
    { ...DEFAULT_SETTINGS, graphicsQuality: 'balanced' },
    {
      isMobile: true,
      isSoftwareGl: false,
      maxTextureSize: 4096,
      maxSamples: 4,
      maxAnisotropy: 8,
      devicePixelRatio: 2.75,
      hasBengaliVoice: false,
      maleVoiceAvailable: true,
      femaleVoiceAvailable: true,
    },
  );
  assert.equal(realMobileAuto.settings.graphicsQuality, 'high');

  const swGlAuto = buildAutoBestSettingsProfile(
    { ...DEFAULT_SETTINGS, graphicsQuality: 'high' },
    {
      isMobile: true,
      isSoftwareGl: true,
      maxTextureSize: 4096,
      maxSamples: 0,
      maxAnisotropy: 4,
      devicePixelRatio: 2,
      hasBengaliVoice: false,
      maleVoiceAvailable: true,
      femaleVoiceAvailable: true,
    },
  );
  assert.equal(swGlAuto.settings.graphicsQuality, 'performance');

  // 3. HARDCORE COMBAT difficulty label replaces confusing REALISTIC label
  const modalsSrc = fs.readFileSync(path.join(root, 'src', 'components', 'GameModals.tsx'), 'utf8');
  assert.ok(modalsSrc.includes('HARDCORE COMBAT (NO AIM ASSIST · DIFFICULTY MODE)'));

  // 4. Procedural texture synthesis is genuinely time-sliced across steps
  const texturesSrc = fs.readFileSync(path.join(root, 'src', 'game', 'textures.ts'), 'utf8');
  assert.ok(texturesSrc.includes('createProceduralTextureBuildPlan'));
  assert.ok(texturesSrc.includes('elapsed >= 10'));
});

test('Principal 3D Asset Replacement Engine, Magic-Byte Binary Guard, UV2/PBR Channels & Micro-Detail GLSL Shader', () => {
  // 1. Magic-byte validation prevents Vite SPA HTML fallbacks from crashing GLTF/HDR/Texture loaders
  const encoder = new TextEncoder();
  const glbMagic = new Uint8Array([0x67, 0x6c, 0x54, 0x46, 0x02, 0x00, 0x00, 0x00, 0x20, 0x00, 0x00, 0x00]).buffer;
  const hdrMagic = encoder.encode('#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n').buffer;
  const jpgMagic = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46]).buffer;
  const htmlSpaFallback = encoder.encode('<!doctype html><html><body>SPA</body></html>').buffer;

  assert.equal(isValidBinaryAssetBuffer(glbMagic, 'glb'), true);
  assert.equal(isValidBinaryAssetBuffer(hdrMagic, 'hdr'), true);
  assert.equal(isValidBinaryAssetBuffer(jpgMagic, 'jpg'), true);
  assert.equal(isValidBinaryAssetBuffer(htmlSpaFallback, 'glb'), false);
  assert.equal(isValidBinaryAssetBuffer(htmlSpaFallback, 'hdr'), false);
  assert.equal(isValidBinaryAssetBuffer(htmlSpaFallback, 'jpg'), false);

  // 2. Deterministic attachRealGlbAndPurgePrimitives normalizes height, snaps min.y===0, hides primitives, preserves hooks
  for (const targetH of [1.82, 2.05, 0.8, 2.85, 3.6]) {
    const rootGroup = new Group();
    const fakeBox = new Mesh(new BoxGeometry(1, 2, 1), new MeshStandardMaterial());
    const fakeSphere = new Mesh(new SphereGeometry(0.4, 8, 8), new MeshStandardMaterial());
    const fakeCyl = new Mesh(new CylinderGeometry(0.2, 0.2, 1.5, 8), new MeshStandardMaterial());
    const contactShadow = new Mesh(new BoxGeometry(1, 0.01, 1), new MeshStandardMaterial());
    contactShadow.name = 'contact_shadow';
    const rotorHook = new Group();
    rotorHook.name = 'main_rotor';
    rootGroup.add(fakeBox, fakeSphere, fakeCyl, contactShadow, rotorHook);

    const mockGlb = new Group();
    const glbBody = new Mesh(new BoxGeometry(2.4, 4.0, 1.6), new MeshStandardMaterial());
    glbBody.position.set(3.5, 5.2, -1.8); // Deliberately off-origin so normalization & grounding are tested
    mockGlb.add(glbBody);

    const res = attachRealGlbAndPurgePrimitives(rootGroup, mockGlb, targetH, {
      isSkinned: false,
      name: `test_real_glb_${targetH}`,
      preserveObjects: [rotorHook],
      preserveNamePatterns: [/contact_shadow|rotor/i],
    });

    assert.equal(fakeBox.visible, false, 'Procedural Box placeholder must be hidden');
    assert.equal(fakeSphere.visible, false, 'Procedural Sphere placeholder must be hidden');
    assert.equal(fakeCyl.visible, false, 'Procedural Cylinder placeholder must be hidden');
    assert.equal(contactShadow.visible, true, 'Contact shadow hook must remain visible');
    assert.equal(rotorHook.visible, true, 'Preserved rotor hook must remain visible');
    assert.equal(res.purgedMeshCount, 3);

    const finalBox = new Box3().setFromObject(res.model);
    const finalSize = new Vector3();
    finalBox.getSize(finalSize);
    assert.ok(Math.abs(finalSize.y - targetH) < 0.01, `Expected height ${targetH}, got ${finalSize.y}`);
    assert.ok(Math.abs(finalBox.min.y) < 0.01, `Expected min.y === 0, got ${finalBox.min.y}`);

    let hasUv2 = false;
    let castsShadow = false;
    res.model.traverse((obj) => {
      const m = obj as Mesh;
      if (m.isMesh) {
        if (m.geometry.attributes.uv2) hasUv2 = true;
        if (m.castShadow && m.receiveShadow) castsShadow = true;
      }
    });
    assert.equal(hasUv2, true, 'Attached GLB geometry must have uv2 ensured for aoMap');
    assert.equal(castsShadow, true, 'Attached GLB meshes must enable castShadow & receiveShadow');
  }

  // 3. UV2 copy, PBR texture channel colorSpace/wrapping/anisotropy & GLSL micro-detail shader
  const boxGeo = new BoxGeometry(1, 1, 1);
  assert.equal(boxGeo.attributes.uv2, undefined);
  assert.equal(ensureUv2Attribute(boxGeo), true);
  assert.ok(boxGeo.attributes.uv2, 'ensureUv2Attribute must copy uv -> uv2');
  boxGeo.dispose();

  assert.equal(computePbrAnisotropyForQuality('ultra', 16), 8);
  assert.equal(computePbrAnisotropyForQuality('high', 16), 8);
  assert.equal(computePbrAnisotropyForQuality('balanced', 16), 4);
  assert.equal(computePbrAnisotropyForQuality('performance', 16), 4);
  assert.equal(computePbrAnisotropyForQuality('ultra', 4), 4);

  const diffTex = configurePbrTextureChannel(new Texture(), 'diff', 4, 4, 8);
  const armTex = configurePbrTextureChannel(new Texture(), 'arm', 4, 4, 8);
  const aoTex = configurePbrTextureChannel(new Texture(), 'ao', 4, 4, 8);
  assert.equal(diffTex.colorSpace, SRGBColorSpace);
  assert.equal(armTex.colorSpace, NoColorSpace);
  assert.equal(aoTex.colorSpace, NoColorSpace);
  assert.equal(diffTex.wrapS, RepeatWrapping);
  assert.equal(diffTex.wrapT, RepeatWrapping);
  assert.equal(diffTex.minFilter, LinearMipmapLinearFilter);
  assert.equal(diffTex.anisotropy, 8);
  diffTex.dispose();
  armTex.dispose();
  aoTex.dispose();

  const microMat = applyMicroDetailPbrShader(new MeshStandardMaterial({ color: 0x808080 }), {
    microScale: 5.0,
    microGrainStrength: 0.14,
    fresnelStrength: 0.16,
  });
  const fakeShader = {
    uniforms: {} as Record<string, { value: unknown }>,
    vertexShader: '#include <common>\nvoid main() {\n#include <begin_vertex>\n}',
    fragmentShader:
      '#include <common>\nvoid main() {\n#include <color_fragment>\n#include <normal_fragment_maps>\n#include <dithering_fragment>\n}',
  };
  microMat.onBeforeCompile(fakeShader as never, {} as never);
  assert.ok(fakeShader.vertexShader.includes('vToiWorldPos'));
  assert.ok(fakeShader.fragmentShader.includes('toiMicroNoise'));
  assert.ok(fakeShader.fragmentShader.includes('toiFresnel'));
  microMat.dispose();

  // 4. All 8 character archetypes + all 5 architectural buildings + vehicle + Koda + 4 Poly Haven PBR sets wired
  for (const key of ['kaelen', 'mira', 'viper', 'viktor', 'koda', 'iron_directorate', 'ash_marauders', 'obsidian_syndicate', 'boss_vane']) {
    assert.ok(CHARACTER_GLB_ALIAS_TABLE[key], `CHARACTER_GLB_ALIAS_TABLE must include ${key}`);
  }
  const root = process.cwd();
  const modelsSrc = fs.readFileSync(path.join(root, 'src', 'game', 'models.ts'), 'utf8');
  for (const bId of ['env_house_alpine', 'env_brits_house', 'env_town_house', 'env_large_building', 'env_cinema_hall']) {
    assert.ok(modelsSrc.includes(bId), `models.ts must wire architectural GLB anchor ${bId}`);
  }
  const engineSrc = fs.readFileSync(path.join(root, 'src', 'game', 'engine.ts'), 'utf8');
  assert.ok(engineSrc.includes('tryLoadKodaGlb'), 'engine.ts must invoke tryLoadKodaGlb');
  assert.ok(engineSrc.includes('tryLoadVehicleGlb'), 'engine.ts must invoke tryLoadVehicleGlb');
  assert.ok(engineSrc.includes('tryLoadAllBuildingGlbs'), 'engine.ts must invoke tryLoadAllBuildingGlbs');
  assert.ok(engineSrc.includes('bindPolyHavenPbrTextureSets'), 'engine.ts must invoke bindPolyHavenPbrTextureSets');
  const heliSrc = fs.readFileSync(path.join(root, 'src', 'game', 'helicopter.ts'), 'utf8');
  assert.ok(heliSrc.includes('attachRealGlbAndPurgePrimitives'), 'helicopter.ts must use attachRealGlbAndPurgePrimitives');
  const terrainSrc = fs.readFileSync(path.join(root, 'src', 'game', 'terrain.ts'), 'utf8');
  assert.ok(terrainSrc.includes('ensureUv2Attribute(terrainGeo)'), 'terrain.ts must ensure uv2 for PBR aoMap');
});

test('Second-Pass Deep Audit: SkinnedMesh frustumCulled=false, bone-aware Box3 min.y<=0.002m, zero-box diagnostics, idempotent shaders, dual uv1+uv2, Android WebGL2 material hardening, and async generation-token cancellation', () => {
  // Helper: build a real SkinnedMesh whose bone shifts vertices +3.0m on Y and scales them away from bind pose
  const createDeformedSkinnedRig = (dropNormals = false) => {
    const geo = new BoxGeometry(0.6, 2.0, 0.4);
    if (dropNormals) {
      geo.deleteAttribute('normal');
    }
    const vertCount = geo.attributes.position.count;
    const skinIndices = new Uint16Array(vertCount * 4);
    const skinWeights = new Float32Array(vertCount * 4);
    for (let i = 0; i < vertCount; i++) {
      skinIndices[i * 4] = 0;
      skinWeights[i * 4] = 1.0;
    }
    geo.setAttribute('skinIndex', new Uint16BufferAttribute(skinIndices, 4));
    geo.setAttribute('skinWeight', new Float32BufferAttribute(skinWeights, 4));

    const mapTex = new Texture();
    mapTex.colorSpace = NoColorSpace; // intentionally wrong to verify correction -> SRGBColorSpace
    const emissiveTex = new Texture();
    emissiveTex.colorSpace = NoColorSpace;
    const normalTex = new Texture();
    normalTex.colorSpace = SRGBColorSpace; // intentionally wrong -> NoColorSpace
    const roughTex = new Texture();
    roughTex.colorSpace = SRGBColorSpace;
    const metalTex = new Texture();
    metalTex.colorSpace = SRGBColorSpace;
    const aoTex = new Texture();
    aoTex.colorSpace = SRGBColorSpace;
    aoTex.channel = 0;

    const mat = new MeshStandardMaterial({
      color: 0xffffff,
      map: mapTex,
      emissiveMap: emissiveTex,
      normalMap: normalTex,
      roughnessMap: roughTex,
      metalnessMap: metalTex,
      aoMap: aoTex,
      envMapIntensity: 0.1, // intentionally below [0.65, 1.15] clamp
    });

    const skinned = new SkinnedMesh(geo, mat);
    skinned.name = 'test_skinned_operator';
    skinned.frustumCulled = true; // intentionally true to verify override -> false

    const rootBone = new Bone();
    rootBone.name = 'hips';
    rootBone.position.set(0, 0, 0);
    skinned.add(rootBone);

    const skeleton = new Skeleton([rootBone]);
    skinned.bind(skeleton);

    // Move bone AFTER binding so deformed world bounds differ from raw bind-pose geometry!
    rootBone.position.set(0, 3.0, 0);

    const gltfScene = new Group();
    gltfScene.name = 'mock_gltf_scene';
    gltfScene.add(skinned);
    return {
      gltfScene,
      skinned,
      mat,
      textures: [mapTex, emissiveTex, normalTex, roughTex, metalTex, aoTex],
    };
  };

  // 1. cloneValidatedGltfScene sets SkinnedMesh.frustumCulled = false without double-cloning
  const rawRig = createDeformedSkinnedRig(true);
  const cloned = cloneValidatedGltfScene(rawRig.gltfScene);
  let clonedSkinned: SkinnedMesh | null = null;
  cloned.traverse((child) => {
    if ((child as SkinnedMesh).isSkinnedMesh) {
      clonedSkinned = child as SkinnedMesh;
    }
  });
  assert.ok(clonedSkinned, 'SkeletonUtils clone must preserve SkinnedMesh');
  assert.equal(
    (clonedSkinned as SkinnedMesh).frustumCulled,
    false,
    'cloneValidatedGltfScene must set SkinnedMesh.frustumCulled = false',
  );

  // 2. Bone-aware computeAccurateObjectBounds reflects deformed bone offset (+3.0m)
  const boneBounds = computeAccurateObjectBounds(rawRig.gltfScene);
  assert.ok(
    Math.abs(boneBounds.min.y - 2.0) < 0.05,
    `Bone-deformed min.y should be ~2.0 (box [-1..1] + boneY 3.0), got ${boneBounds.min.y}`,
  );
  assert.ok(
    Math.abs(boneBounds.max.y - 4.0) < 0.05,
    `Bone-deformed max.y should be ~4.0, got ${boneBounds.max.y}`,
  );

  // 3. attachRealGlbAndPurgePrimitives:
  //    - scales to exact targetHeight (1.78m) using bone-aware bounds
  //    - snaps min.y flush at 0 within <= 0.002m
  //    - enforces SkinnedMesh.frustumCulled === false
  //    - computes missing vertex normals
  //    - populates BOTH uv1 and uv2 + aoMap.channel === 1
  //    - enforces SRGBColorSpace on map/emissiveMap, NoColorSpace on normal/rough/metal/ao
  //    - clamps envMapIntensity inside [0.65, 1.15]
  //    - leaves ZERO visible primitive box leaks in scanSceneZeroBoxDiagnostics
  const entityRoot = new Group();
  entityRoot.name = 'player_entity';
  const legacyPlaceholderBox = new Mesh(new BoxGeometry(0.5, 1.8, 0.4), new MeshStandardMaterial());
  legacyPlaceholderBox.name = 'legacy_box_placeholder';
  entityRoot.add(legacyPlaceholderBox);
  const muzzleHook = new Group();
  muzzleHook.name = 'muzzle_hook';
  entityRoot.add(muzzleHook);

  const attachResult = attachRealGlbAndPurgePrimitives(entityRoot, rawRig.gltfScene, 1.78, {
    preserveObjects: [muzzleHook],
  });
  const wrapper = attachResult.model;
  assert.equal(entityRoot.userData.hasRealGlb, true);
  assert.equal(legacyPlaceholderBox.visible, false);
  assert.equal(muzzleHook.visible, true);
  assert.equal(muzzleHook.userData.preserveOnGlbSwap, true);

  const attachedBounds = computeAccurateObjectBounds(wrapper);
  const attachedHeight = attachedBounds.max.y - attachedBounds.min.y;
  assert.ok(
    Math.abs(attachedHeight - 1.78) <= 0.02,
    `Attached skinned height should be ~1.78m, got ${attachedHeight}`,
  );
  assert.ok(
    Math.abs(attachedBounds.min.y) <= 0.002,
    `Attached skinned min.y must be snapped within 0.002m of ground, got ${attachedBounds.min.y}`,
  );

  let verifiedSkinned: SkinnedMesh | null = null;
  wrapper.traverse((child) => {
    if ((child as SkinnedMesh).isSkinnedMesh) {
      verifiedSkinned = child as SkinnedMesh;
    }
  });
  assert.ok(verifiedSkinned, 'Attached wrapper must contain SkinnedMesh');
  const attachedSkinned = verifiedSkinned as SkinnedMesh;
  assert.equal(attachedSkinned.frustumCulled, false, 'Attached SkinnedMesh must have frustumCulled = false');
  assert.ok(
    attachedSkinned.geometry.getAttribute('normal'),
    'Missing vertex normals must be auto-computed for Android WebGL2 PBR',
  );
  assert.ok(
    attachedSkinned.geometry.getAttribute('uv1'),
    'Three.js r187 aoMap channel 1 requires uv1 attribute',
  );
  assert.ok(
    attachedSkinned.geometry.getAttribute('uv2'),
    'Legacy/shader compatibility requires uv2 attribute alongside uv1',
  );

  const attachedMat = attachedSkinned.material as MeshStandardMaterial;
  assert.equal(attachedMat.map?.colorSpace, SRGBColorSpace);
  assert.equal(attachedMat.emissiveMap?.colorSpace, SRGBColorSpace);
  assert.equal(attachedMat.normalMap?.colorSpace, NoColorSpace);
  assert.equal(attachedMat.roughnessMap?.colorSpace, NoColorSpace);
  assert.equal(attachedMat.metalnessMap?.colorSpace, NoColorSpace);
  assert.equal(attachedMat.aoMap?.colorSpace, NoColorSpace);
  assert.equal(attachedMat.aoMap?.channel, 1);
  assert.ok(
    attachedMat.envMapIntensity >= 0.65 && attachedMat.envMapIntensity <= 1.15,
    `envMapIntensity must be clamped to [0.65, 1.15], got ${attachedMat.envMapIntensity}`,
  );

  // 4. Live Zero-Box diagnostic proof (clean scene = 0 leaks; injected stray box = 1 leak)
  const testScene = new Scene();
  testScene.add(entityRoot);
  const cleanDiag = scanSceneZeroBoxDiagnostics(testScene);
  assert.equal(cleanDiag.realGlbLoadedCount, 1);
  assert.equal(cleanDiag.activePrimitiveBoxLeakCount, 0);

  const strayLeakBox = new Mesh(new BoxGeometry(1, 1, 1), new MeshStandardMaterial());
  strayLeakBox.name = 'accidental_box_leak';
  entityRoot.add(strayLeakBox);
  const leakedDiag = scanSceneZeroBoxDiagnostics(testScene);
  assert.equal(leakedDiag.activePrimitiveBoxLeakCount, 1, 'Scanner must detect visible primitive box leak');
  entityRoot.remove(strayLeakBox);
  strayLeakBox.geometry.dispose();
  (strayLeakBox.material as MeshStandardMaterial).dispose();

  // Hot-reload swap must replace old wrapper cleanly with zero leaks
  const rig2 = createDeformedSkinnedRig(false);
  attachRealGlbAndPurgePrimitives(entityRoot, rig2.gltfScene, 1.82, {
    preserveObjects: [muzzleHook],
  });
  const postSwapDiag = scanSceneZeroBoxDiagnostics(testScene);
  assert.equal(postSwapDiag.realGlbLoadedCount, 1);
  assert.equal(postSwapDiag.activePrimitiveBoxLeakCount, 0);

  // 5. Dual uv1 + uv2 directly via ensureUv2Attribute()
  const uvTestGeo = new BoxGeometry(1, 1, 1);
  assert.equal(uvTestGeo.getAttribute('uv1'), undefined);
  assert.equal(uvTestGeo.getAttribute('uv2'), undefined);
  ensureUv2Attribute(uvTestGeo);
  assert.ok(uvTestGeo.getAttribute('uv1'), 'ensureUv2Attribute must populate uv1');
  assert.ok(uvTestGeo.getAttribute('uv2'), 'ensureUv2Attribute must populate uv2');
  uvTestGeo.dispose();

  // 6. Idempotent onBeforeCompile + deterministic customProgramCacheKey + Adreno/Mali safe view normalization
  const idemMat = new MeshStandardMaterial({ color: 0x777777 });
  applyMicroDetailPbrShader(idemMat, { microScale: 4.0, microGrainStrength: 0.1, fresnelStrength: 0.12 });
  const cacheKey1 = idemMat.customProgramCacheKey();
  applyMicroDetailPbrShader(idemMat, { microScale: 4.0, microGrainStrength: 0.1, fresnelStrength: 0.12 });
  const cacheKey2 = idemMat.customProgramCacheKey();
  assert.ok(cacheKey1.includes('toi-pbr-micro-detail-v1'), 'customProgramCacheKey must include deterministic shader tag');
  assert.equal(cacheKey1, cacheKey2, 'Repeated applyMicroDetailPbrShader must keep stable cache key');

  const shaderPayload = {
    uniforms: {} as Record<string, { value: unknown }>,
    vertexShader: '#include <common>\nvoid main() {\n#include <begin_vertex>\n}',
    fragmentShader:
      '#include <common>\nvoid main() {\n#include <color_fragment>\n#include <normal_fragment_maps>\n#include <dithering_fragment>\n}',
  };
  idemMat.onBeforeCompile(shaderPayload as never, {} as never);
  const firstVert = shaderPayload.vertexShader;
  const firstFrag = shaderPayload.fragmentShader;
  idemMat.onBeforeCompile(shaderPayload as never, {} as never);
  assert.equal(shaderPayload.vertexShader, firstVert, 'Second onBeforeCompile call must be idempotent on vertexShader');
  assert.equal(shaderPayload.fragmentShader, firstFrag, 'Second onBeforeCompile call must be idempotent on fragmentShader');
  assert.ok(
    shaderPayload.fragmentShader.includes('toiViewLen'),
    'Micro-detail shader must guard normalize(vViewPosition) against zero-length Adreno/Mali NaN',
  );
  idemMat.dispose();

  // 7. Async generation-token stale-load cancellation
  const raceRoot = new Group();
  const tok1 = stampGlbGenerationToken(raceRoot);
  assert.equal(isGlbGenerationCurrent(raceRoot, tok1), true);
  const tok2 = stampGlbGenerationToken(raceRoot);
  assert.ok(tok2 > tok1);
  assert.equal(isGlbGenerationCurrent(raceRoot, tok1), false, 'Superseded load token must be rejected');
  assert.equal(isGlbGenerationCurrent(raceRoot, tok2), true);
  invalidateGlbGenerationToken(raceRoot);
  assert.equal(isGlbGenerationCurrent(raceRoot, tok2), false, 'Invalidated root must cancel in-flight GLB load');

  // 8. Static source verification for HalfFloatType HDRI, terrain/models idempotent shaders, WebGL context restore & telemetry
  const root = process.cwd();
  const pipelineSrc = fs.readFileSync(path.join(root, 'src', 'game', 'assetPipeline.ts'), 'utf8');
  assert.ok(pipelineSrc.includes('setDataType(THREE.HalfFloatType)'), 'HDRLoader/EXRLoader must use HalfFloatType for Android WebGL2');
  const terrainSrc = fs.readFileSync(path.join(root, 'src', 'game', 'terrain.ts'), 'utf8');
  assert.ok(terrainSrc.includes("if (shader.vertexShader.includes('vTerrainWorldPos'))"));
  assert.ok(terrainSrc.includes("'alpine-5biome-triplanar-pbr-v9'"));
  const modelsSrc = fs.readFileSync(path.join(root, 'src', 'game', 'models.ts'), 'utf8');
  assert.ok(modelsSrc.includes("if (shader.vertexShader.includes('uWindTime')) return;"));
  assert.ok(modelsSrc.includes('toi-wind-sway-v2'));
  const engineSrc = fs.readFileSync(path.join(root, 'src', 'game', 'engine.ts'), 'utf8');
  assert.ok(engineSrc.includes('scanSceneZeroBoxDiagnostics(this.scene)'));
  assert.ok(engineSrc.includes('invalidateGlbGenerationToken'));
  assert.ok(engineSrc.includes('buildAlpineHdriEnvironment(this.renderer)'));
  const overlaySrc = fs.readFileSync(path.join(root, 'src', 'components', 'GeminiLiveTelemetryOverlay.tsx'), 'utf8');
  assert.ok(overlaySrc.includes('gemini-3d-zerobox-row'));

  // Clean up test allocations
  for (const t of [...rawRig.textures, ...rig2.textures]) t.dispose();
  rawRig.skinned.geometry.dispose();
  rawRig.mat.dispose();
  rig2.skinned.geometry.dispose();
  rig2.mat.dispose();
});





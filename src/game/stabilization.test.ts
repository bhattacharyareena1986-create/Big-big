import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DEFAULT_CUSTOMIZATION, DEFAULT_SETTINGS, OUTFIT_CATALOG } from './data';
import {
  AUTO_BEST_VERSION,
  applyMedkitHeal,
  buildAutoBestSettingsProfile,
  computeEnemyDeathPhase,
  computeLowHealthVignetteOpacity,
  ENEMY_DEATH_CONFIG,
  MEDKIT_CONFIG,
  migrateAutoBestSettings,
  parseLocalProgressBackup,
  serializeLocalProgressBackup,
  SQUAD_COMMAND_REPLIES,
  WATER_LEVEL,
} from './rules';
import {
  CinematicAccessibilityShader,
  computeCasSharpenWeight,
  computeGraphicsPresetConfig,
  GRAPHICS_PRESET_LABELS,
} from './shaders';
import { computeTerrainPuddleRoughness } from './terrain';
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



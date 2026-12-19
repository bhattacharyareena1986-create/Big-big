import test from 'node:test';
import assert from 'node:assert/strict';
import {
  COLORBLIND_MODE_INDEX,
  CinematicAccessibilityShader,
  applyGyroDeadzoneAndClamp,
  computeGraphicsPresetConfig,
  computeQaFrameStats,
  createAdaptiveQualityState,
  evaluateAdaptiveQualityStep,
  mapLegacyGraphicsToQuality,
  mapQualityToLegacyGraphics,
  normalizeGraphicsSettings,
  normalizeLightingMood,
} from './shaders';
import { COLORBLIND_HUD_PALETTES, DEFAULT_SETTINGS, LIGHTING_MOOD_CATALOG } from './data';
import type { ColorblindMode, LightingMood } from './types';

test('computeGraphicsPresetConfig maps PC and Mobile performance, balanced, high, and ultra tiers deterministically', () => {
  const perf = computeGraphicsPresetConfig('performance', 3.0, false, 16, 4096, false);
  assert.equal(perf.quality, 'performance');
  assert.equal(perf.pixelRatio, 1.35);
  assert.equal(perf.shadowMapSize, 1024);
  assert.equal(perf.useComposer, false);
  assert.equal(perf.bloomEnabled, false);
  assert.equal(perf.allowAdaptiveThrottle, true);
  assert.equal(perf.anisotropy, 4);

  const balanced = computeGraphicsPresetConfig('balanced', 3.0, false, 16, 4096, false);
  assert.equal(balanced.quality, 'balanced');
  assert.equal(balanced.pixelRatio, 1.75);
  assert.equal(balanced.shadowMapSize, 2048);
  assert.equal(balanced.useComposer, false);
  assert.equal(balanced.bloomEnabled, false);
  assert.equal(balanced.allowAdaptiveThrottle, true);
  assert.equal(balanced.anisotropy, 8);

  const high = computeGraphicsPresetConfig('high', 3.0, false, 16, 4096, false);
  assert.equal(high.quality, 'high');
  assert.equal(high.pixelRatio, 2.0);
  assert.equal(high.shadowMapSize, 2048);
  assert.equal(high.useComposer, true);
  assert.equal(high.msaaSamples, 4);
  assert.equal(high.bloomEnabled, true);
  assert.equal(high.allowAdaptiveThrottle, true);
  assert.equal(high.anisotropy, 12);

  const ultra = computeGraphicsPresetConfig('ultra', 3.0, false, 16, 4096, false);
  assert.equal(ultra.quality, 'ultra');
  assert.equal(ultra.pixelRatio, 2.25);
  assert.equal(ultra.shadowMapSize, 2048);
  assert.equal(ultra.useComposer, true);
  assert.equal(ultra.msaaSamples, 4);
  assert.equal(ultra.useSmaa, false);
  assert.equal(ultra.useGtao, false);
  assert.equal(ultra.allowAdaptiveThrottle, false);
  assert.equal(ultra.bloomEnabled, true);
  assert.equal(ultra.anisotropy, 16);
  assert.equal(ultra.envMapIntensity, 0.42);
  assert.ok(ultra.sharpenAmount > high.sharpenAmount);

  const ultraLowDpr = computeGraphicsPresetConfig('ultra', 1.0, false, 16, 4096, false);
  assert.equal(ultraLowDpr.pixelRatio, 1.0);
  assert.equal(ultraLowDpr.dprMultiplier, 1.0);

  // Mobile Android tiers: sharp capped DPR (<= 1.25) & <= 1024px shadows on direct single-pass render path
  const mobPerf = computeGraphicsPresetConfig('performance', 3.0, false, 16, 4096, true);
  assert.equal(mobPerf.pixelRatio, 1.0);
  assert.equal(mobPerf.shadowMapSize, 512);
  assert.equal(mobPerf.useComposer, false);
  assert.equal(mobPerf.bloomEnabled, false);

  const mobBalanced = computeGraphicsPresetConfig('balanced', 3.0, false, 16, 4096, true);
  assert.equal(mobBalanced.pixelRatio, 1.0);
  assert.equal(mobBalanced.shadowMapSize, 1024);
  assert.equal(mobBalanced.useComposer, false);
  assert.equal(mobBalanced.bloomEnabled, false);

  const mobHigh = computeGraphicsPresetConfig('high', 3.0, false, 16, 4096, true);
  assert.equal(mobHigh.pixelRatio, 1.15);
  assert.equal(mobHigh.shadowMapSize, 1024);
  assert.equal(mobHigh.msaaSamples, 0);
  assert.equal(mobHigh.useComposer, false);
  assert.equal(mobHigh.bloomEnabled, false);
  assert.ok(mobHigh.bloomStrength <= high.bloomStrength);

  const mobUltra = computeGraphicsPresetConfig('ultra', 3.0, false, 16, 4096, true);
  assert.equal(mobUltra.pixelRatio, 1.25);
  assert.equal(mobUltra.shadowMapSize, 1024);
  assert.equal(mobUltra.msaaSamples, 0);
  assert.equal(mobUltra.useGtao, false);
  assert.equal(mobUltra.useSmaa, false);
  assert.equal(mobUltra.allowAdaptiveThrottle, true);
  assert.equal(mobUltra.useComposer, false);
  assert.equal(mobUltra.bloomEnabled, false);
});

test('computeGraphicsPresetConfig enforces software WebGL, device anisotropy, and maxTextureSize caps', () => {
  const swUltra = computeGraphicsPresetConfig('ultra', 2.5, true, 4, 4096);
  assert.equal(swUltra.pixelRatio, 1.0);
  assert.equal(swUltra.useComposer, false);
  assert.equal(swUltra.bloomEnabled, false);
  assert.equal(swUltra.anisotropy, 4);

  const lowTexUltra = computeGraphicsPresetConfig('ultra', 2.5, false, 16, 2048);
  assert.equal(lowTexUltra.shadowMapSize, 2048);

  const tinyTexHigh = computeGraphicsPresetConfig('high', 2.0, false, 8, 1024);
  assert.equal(tinyTexHigh.shadowMapSize, 1024);

  const fallbackDpr = computeGraphicsPresetConfig('high', Number.NaN, false, 2, 4096);
  assert.equal(fallbackDpr.pixelRatio, 1.0);
  assert.equal(fallbackDpr.anisotropy, 2);
});

test('evaluateAdaptiveQualityStep applies hysteresis without frame-to-frame oscillation', () => {
  let state = createAdaptiveQualityState();
  assert.equal(state.dprScale, 1.0);
  assert.equal(state.disableBloom, false);

  // Single slow window should not trigger downscale yet
  let res = evaluateAdaptiveQualityStep(state, 44);
  state = res.next;
  assert.equal(res.changed, false);
  assert.equal(state.tierIndex, 0);

  // Second consecutive slow window steps down to tier 1 (0.85x)
  res = evaluateAdaptiveQualityStep(state, 45);
  state = res.next;
  assert.equal(res.changed, true);
  assert.equal(state.tierIndex, 1);
  assert.equal(state.dprScale, 0.85);
  assert.equal(state.disableBloom, false);

  // Two more slow windows step down to tier 2 (0.80x + bloom off)
  state = evaluateAdaptiveQualityStep(state, 42).next;
  res = evaluateAdaptiveQualityStep(state, 43);
  state = res.next;
  assert.equal(res.changed, true);
  assert.equal(state.tierIndex, 2);
  assert.equal(state.dprScale, 0.80);
  assert.equal(state.disableBloom, true);

  // Recovery requires 3 consecutive fast (<21ms) windows
  state = evaluateAdaptiveQualityStep(state, 16.5).next;
  assert.equal(state.tierIndex, 2);
  state = evaluateAdaptiveQualityStep(state, 16.5).next;
  assert.equal(state.tierIndex, 2);
  res = evaluateAdaptiveQualityStep(state, 16.5);
  state = res.next;
  assert.equal(res.changed, true);
  assert.equal(state.tierIndex, 1);
  assert.equal(state.dprScale, 0.85);
});

test('normalizeGraphicsSettings migrates legacy graphics values, lighting moods, and touch/desktop defaults', () => {
  const touchDefault = normalizeGraphicsSettings({}, true);
  assert.equal(touchDefault.graphicsQuality, 'balanced');
  assert.equal(touchDefault.graphics, 'medium');
  assert.equal(touchDefault.lightingMood, 'golden_hour');
  assert.equal(touchDefault.cinematicEffects, true);
  assert.equal(touchDefault.colorblindMode, 'none');
  assert.equal(touchDefault.showQaOverlay, false);

  const desktopDefault = normalizeGraphicsSettings({}, false);
  assert.equal(desktopDefault.graphicsQuality, 'high');
  assert.equal(desktopDefault.graphics, 'high');
  assert.equal(desktopDefault.lightingMood, 'golden_hour');

  const legacyUltra = normalizeGraphicsSettings({ graphics: 'ultra', lightingMood: 'neon_dusk', showQaOverlay: true }, true);
  assert.equal(legacyUltra.graphicsQuality, 'ultra');
  assert.equal(legacyUltra.graphics, 'ultra');
  assert.equal(legacyUltra.lightingMood, 'neon_dusk');
  assert.equal(legacyUltra.showQaOverlay, true);

  const legacyMedium = normalizeGraphicsSettings({ graphics: 'medium' }, false);
  assert.equal(legacyMedium.graphicsQuality, 'balanced');
  assert.equal(legacyMedium.graphics, 'medium');

  const invalidMode = normalizeGraphicsSettings(
    {
      graphicsQuality: 'high',
      colorblindMode: 'invalid' as ColorblindMode,
      lightingMood: 'unknown' as LightingMood,
      cinematicEffects: false,
    },
    false,
  );
  assert.equal(invalidMode.colorblindMode, 'none');
  assert.equal(invalidMode.lightingMood, 'golden_hour');
  assert.equal(invalidMode.cinematicEffects, false);
});

test('legacy graphics mapping and lightingMood catalog are consistent', () => {
  assert.equal(mapLegacyGraphicsToQuality('low'), 'performance');
  assert.equal(mapLegacyGraphicsToQuality('medium'), 'balanced');
  assert.equal(mapLegacyGraphicsToQuality('high'), 'high');
  assert.equal(mapLegacyGraphicsToQuality('ultra'), 'ultra');
  assert.equal(mapLegacyGraphicsToQuality(undefined), 'high');

  assert.equal(mapQualityToLegacyGraphics('performance'), 'low');
  assert.equal(mapQualityToLegacyGraphics('balanced'), 'medium');
  assert.equal(mapQualityToLegacyGraphics('high'), 'high');
  assert.equal(mapQualityToLegacyGraphics('ultra'), 'ultra');

  const moods: LightingMood[] = ['golden_hour', 'vibrant_day', 'neon_dusk', 'tactical_fog'];
  for (const m of moods) {
    assert.equal(normalizeLightingMood(m), m);
    assert.ok(LIGHTING_MOOD_CATALOG[m].label.length > 0);
    assert.ok(LIGHTING_MOOD_CATALOG[m].sunIntensity > 1);
  }
  assert.equal(normalizeLightingMood('bogus'), 'golden_hour');
});

test('computeQaFrameStats computes accurate FPS, 1% Low FPS, and average frame time', () => {
  const empty = computeQaFrameStats([], 0);
  assert.equal(empty.fps, 60);

  const steady = new Float32Array(60).fill(16.6667);
  const steadyStats = computeQaFrameStats(steady, 60);
  assert.equal(steadyStats.fps, 60);
  assert.equal(steadyStats.low1PctFps, 60);
  assert.equal(steadyStats.frameTimeMs, 16.7);

  // 57 fast frames (16ms) + 3 hitch frames (50ms) -> 1% low should reflect 20 FPS hitches
  const hitched = new Float32Array(60).fill(16.0);
  hitched[57] = 50.0;
  hitched[58] = 50.0;
  hitched[59] = 50.0;
  const hitchStats = computeQaFrameStats(hitched, 60);
  assert.ok(hitchStats.fps >= 55 && hitchStats.fps <= 58);
  assert.equal(hitchStats.low1PctFps, 20);
});

test('applyGyroDeadzoneAndClamp eliminates sub-0.12 degree drift and clamps spikes', () => {
  assert.equal(applyGyroDeadzoneAndClamp(0.05), 0);
  assert.equal(applyGyroDeadzoneAndClamp(-0.119), 0);
  assert.equal(applyGyroDeadzoneAndClamp(0.12), 0);
  assert.equal(applyGyroDeadzoneAndClamp(Number.NaN), 0);
  assert.equal(applyGyroDeadzoneAndClamp(Number.POSITIVE_INFINITY), 0);

  assert.ok(Math.abs(applyGyroDeadzoneAndClamp(1.12) - 1.0) < 1e-9);
  assert.ok(Math.abs(applyGyroDeadzoneAndClamp(-2.12) - -2.0) < 1e-9);
  assert.ok(Math.abs(applyGyroDeadzoneAndClamp(30) - (12 - 0.12)) < 1e-9);
  assert.ok(Math.abs(applyGyroDeadzoneAndClamp(-30) - -(12 - 0.12)) < 1e-9);
});

test('COLORBLIND_HUD_PALETTES and CinematicAccessibilityShader cover all 5 modes and sharpening', () => {
  const modes: ColorblindMode[] = ['none', 'protanopia', 'deuteranopia', 'tritanopia', 'high_contrast'];
  for (let i = 0; i < modes.length; i++) {
    const mode = modes[i];
    assert.equal(COLORBLIND_MODE_INDEX[mode], i);
    const palette = COLORBLIND_HUD_PALETTES[mode];
    assert.ok(palette, `Missing HUD palette for ${mode}`);
    assert.ok(palette.enemy.startsWith('#'));
    assert.ok(palette.boss.startsWith('#'));
    assert.ok(palette.ally.startsWith('#'));
    assert.ok(palette.objective.startsWith('#'));
    assert.ok(palette.healthHigh.startsWith('#'));
    assert.ok(palette.healthLow.startsWith('#'));
    assert.ok(palette.crosshair.startsWith('#'));
    assert.ok(palette.hitmarker.startsWith('#'));
  }

  assert.equal(DEFAULT_SETTINGS.graphicsQuality, 'high');
  assert.equal(DEFAULT_SETTINGS.lightingMood, 'golden_hour');
  assert.equal(DEFAULT_SETTINGS.cinematicEffects, true);
  assert.equal(DEFAULT_SETTINGS.colorblindMode, 'none');
  assert.equal(DEFAULT_SETTINGS.showQaOverlay, false);

  assert.ok('tDiffuse' in CinematicAccessibilityShader.uniforms);
  assert.ok('uCinematicEnabled' in CinematicAccessibilityShader.uniforms);
  assert.ok('uColorblindMode' in CinematicAccessibilityShader.uniforms);
  assert.ok('uSharpenAmount' in CinematicAccessibilityShader.uniforms);
  assert.ok('uResolution' in CinematicAccessibilityShader.uniforms);
  assert.ok('uWarmBoost' in CinematicAccessibilityShader.uniforms);
  assert.ok(CinematicAccessibilityShader.fragmentShader.includes('applyDaltonization'));
});

import { GRAPHICS_PRESET_LABELS, detectHardwareProfile } from './shaders';

test('V11.1 5-preset graphics system: exact labels, ultra_legend peak tier, calibrated non-blowout bloom, and save preservation', () => {
  assert.equal(GRAPHICS_PRESET_LABELS.performance, 'LOW (BATTERY SAVER)');
  assert.equal(GRAPHICS_PRESET_LABELS.balanced, 'MEDIUM (BALANCED)');
  assert.equal(GRAPHICS_PRESET_LABELS.high, 'HIGH (TACTICAL)');
  assert.equal(GRAPHICS_PRESET_LABELS.ultra, 'ULTRA RESOLUTION');
  assert.equal(
    GRAPHICS_PRESET_LABELS.ultra_legend,
    'ULTRA LEGEND RESOLUTION HIGH GRAPHICS MODIFICATION POWERFUL MODEL',
  );

  const pcHw = detectHardwareProfile(false, 'NVIDIA GeForce RTX 4070', 1920, 16, 4096);
  assert.equal(pcHw.tier, 'pc_high');
  assert.equal(pcHw.tierLabel, 'PC HIGH-POWER');
  assert.equal(pcHw.maxShadowMapSize, 4096);
  assert.equal(pcHw.maxAnisotropy, 16);

  const mobHw = detectHardwareProfile(true, 'Mali-G57 MC2', 844, 16, 4096);
  assert.equal(mobHw.tier, 'mobile_arm');
  assert.equal(mobHw.tierLabel, 'MOBILE ARM');
  assert.equal(mobHw.maxRecommendedDpr, 1.25);
  assert.equal(mobHw.maxShadowMapSize, 1024);

  const legendDesktop = computeGraphicsPresetConfig('ultra_legend', 3.0, false, 16, 4096, false);
  assert.equal(legendDesktop.quality, 'ultra_legend');
  assert.equal(legendDesktop.displayLabel, GRAPHICS_PRESET_LABELS.ultra_legend);
  assert.equal(legendDesktop.pixelRatio, 2.5);
  assert.equal(legendDesktop.shadowMapSize, 2048);
  assert.equal(legendDesktop.shadowBias, -0.0005);
  assert.equal(legendDesktop.shadowNormalBias, 0.025);
  assert.equal(legendDesktop.msaaSamples, 4);
  assert.equal(legendDesktop.useSmaa, false);
  assert.equal(legendDesktop.useGtao, true);
  assert.equal(legendDesktop.allowAdaptiveThrottle, false);
  assert.equal(legendDesktop.anisotropy, 16);
  assert.equal(legendDesktop.envMapIntensity, 0.42);
  assert.equal(legendDesktop.waterReflectionSize, 1024);
  assert.equal(legendDesktop.waterDetail, 'legend');
  assert.ok(legendDesktop.bloomThreshold >= 1.65, 'Bloom threshold must be >= 1.65 to prevent white HDR washout');
  assert.ok(legendDesktop.bloomStrength <= 0.08, 'Bloom strength must stay selectively calibrated <= 0.08');
  assert.ok(legendDesktop.bloomRadius <= 0.35, 'Bloom radius must stay <= 0.35');
  assert.ok(legendDesktop.bloomScale <= 0.75, 'Bloom pass must run at reduced resolution');

  const legendDesktopLowDpr = computeGraphicsPresetConfig('ultra_legend', 1.0, false, 16, 4096, false);
  assert.equal(legendDesktopLowDpr.pixelRatio, 2.25);
  assert.equal(legendDesktopLowDpr.dprMultiplier, 2.25);
  assert.equal(legendDesktopLowDpr.allowAdaptiveThrottle, false);

  const legendMobile = computeGraphicsPresetConfig('ultra_legend', 3.0, false, 16, 4096, true);
  assert.equal(legendMobile.pixelRatio, 1.25);
  assert.equal(legendMobile.shadowMapSize, 1024);
  assert.equal(legendMobile.useComposer, false);
  assert.equal(legendMobile.bloomEnabled, false);
  assert.equal(legendMobile.msaaSamples, 0);
  assert.equal(legendMobile.useSmaa, false);
  assert.equal(legendMobile.useGtao, false);
  assert.equal(legendMobile.allowAdaptiveThrottle, true);
  assert.equal(legendMobile.waterReflectionSize, 512);
  assert.ok(legendMobile.bloomScale <= 0.55, 'Mobile bloom pass must run at half resolution');
  assert.ok(legendMobile.bloomThreshold >= 1.65);
  assert.ok(legendMobile.bloomStrength <= 0.08);

  const highMobile = computeGraphicsPresetConfig('high', 3.0, false, 16, 4096, true);
  assert.equal(highMobile.pixelRatio, 1.15);
  assert.equal(highMobile.useComposer, false);
  const balancedMobile = computeGraphicsPresetConfig('balanced', 3.0, false, 16, 4096, true);
  assert.equal(balancedMobile.pixelRatio, 1.0);
  assert.equal(balancedMobile.useComposer, false);

  // Every preset with bloom enabled must respect selective non-glare thresholds and mobile GPU safety caps
  for (const q of ['performance', 'balanced', 'high', 'ultra', 'ultra_legend'] as const) {
    for (const mob of [false, true]) {
      const c = computeGraphicsPresetConfig(q, 3.0, false, 16, 4096, mob);
      assert.ok(c.bloomThreshold >= 1.65, `${q} (mob=${mob}) threshold must be >= 1.65`);
      assert.ok(c.bloomStrength <= 0.08, `${q} (mob=${mob}) strength must be <= 0.08`);
      assert.ok(c.bloomRadius <= 0.35, `${q} (mob=${mob}) radius must be <= 0.35`);
      if (mob) {
        assert.ok(c.pixelRatio <= 1.25, `${q} mobile DPR must stay <= 1.25`);
        assert.ok(c.shadowMapSize <= 1024, `${q} mobile shadowMapSize must stay <= 1024`);
        assert.equal(c.useComposer, false, `${q} mobile must stay on direct render path`);
      }
    }
  }

  // Save migration preserves 'ultra' as 'ultra' and persists 'ultra_legend' cleanly
  const savedUltra = normalizeGraphicsSettings({ graphicsQuality: 'ultra' }, true);
  assert.equal(savedUltra.graphicsQuality, 'ultra');
  assert.equal(mapQualityToLegacyGraphics('ultra'), 'ultra');

  const savedLegend = normalizeGraphicsSettings({ graphicsQuality: 'ultra_legend' }, true);
  assert.equal(savedLegend.graphicsQuality, 'ultra_legend');
  assert.equal(mapQualityToLegacyGraphics('ultra_legend'), 'ultra');
});


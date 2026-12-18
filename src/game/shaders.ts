import * as THREE from 'three';
import type {
  ColorblindMode,
  GameSettings,
  GraphicsPreset,
  GraphicsQualityPreset,
  LightingMood,
} from './types';

export const COLORBLIND_MODE_INDEX: Record<ColorblindMode, number> = {
  none: 0,
  protanopia: 1,
  deuteranopia: 2,
  tritanopia: 3,
  high_contrast: 4,
};

export const GRAPHICS_PRESET_LABELS: Record<GraphicsQualityPreset, string> = {
  performance: 'LOW (BATTERY SAVER)',
  balanced: 'MEDIUM (BALANCED)',
  high: 'HIGH (TACTICAL)',
  ultra: 'ULTRA RESOLUTION',
  ultra_legend: 'ULTRA LEGEND RESOLUTION HIGH GRAPHICS MODIFICATION POWERFUL MODEL',
};

export type HardwarePlatformTier = 'mobile' | 'desktop_standard' | 'desktop_ultra';

export interface HardwareProfileInfo {
  tier: 'pc_high' | 'mobile_arm' | 'software_gl';
  tierLabel: 'PC HIGH-POWER' | 'MOBILE ARM' | 'SOFTWARE GL';
  platformTier: HardwarePlatformTier;
  isMobile: boolean;
  isSoftwareGl: boolean;
  maxRecommendedDpr: number;
  maxShadowMapSize: 512 | 1024 | 2048 | 4096;
  maxAnisotropy: number;
  recommendedPreset: GraphicsQualityPreset;
}

/**
 * Automatic Hardware Tier Detection for Desktop/MacBook (`desktop_ultra` / `desktop_standard`)
 * vs Mobile ARM GPUs (Mali-G57 / Adreno) vs Software WebGL.
 * Recognizes Apple Silicon MacBooks (`Apple M1/M2/M3/M4` or `Apple GPU` on non-touch desktop viewports)
 * and dedicated NVIDIA/AMD/Intel Arc GPUs as `desktop_ultra` for full native DPR (2.0x-2.5x) & 4096px shadows.
 */
export function detectHardwareProfile(
  isMobileTouch: boolean,
  rendererName: string,
  viewportWidth: number,
  maxDeviceAnisotropy = 16,
  maxTextureSize = 4096,
  hardwareConcurrency?: number,
  devicePixelRatio?: number,
  maxRenderbufferSize = maxTextureSize,
): HardwareProfileInfo {
  const lower = (rendererName || '').toLowerCase();
  const isSoftwareGl = /swiftshader|llvmpipe|software|mesa offscreen|microsoft basic render/i.test(lower);
  const isAppleSiliconMac =
    !isMobileTouch &&
    (/apple m\d/i.test(lower) || (/apple gpu/i.test(lower) && viewportWidth >= 1024));
  const isDedicatedDesktopGpu =
    !isMobileTouch &&
    (isAppleSiliconMac ||
      /nvidia|geforce|rtx|gtx|quadro|radeon|rx\s?\d|arc\s?a\d|amd/i.test(lower));
  const isMobileGpu =
    isMobileTouch ||
    (!isAppleSiliconMac && /mali|adreno|powervr|tegra/i.test(lower)) ||
    (viewportWidth > 0 && viewportWidth < 1024 && isMobileTouch);
  const effectiveMaxSurf = Math.min(
    Number.isFinite(maxTextureSize) && maxTextureSize > 0 ? maxTextureSize : 2048,
    Number.isFinite(maxRenderbufferSize) && maxRenderbufferSize > 0 ? maxRenderbufferSize : 2048,
  );

  if (isSoftwareGl) {
    return {
      tier: 'software_gl',
      tierLabel: 'SOFTWARE GL',
      platformTier: isMobileTouch ? 'mobile' : 'desktop_standard',
      isMobile: isMobileTouch,
      isSoftwareGl: true,
      maxRecommendedDpr: 1.0,
      maxShadowMapSize: 512,
      maxAnisotropy: Math.min(4, Math.max(1, maxDeviceAnisotropy)),
      recommendedPreset: 'performance',
    };
  }

  if (isMobileGpu) {
    return {
      tier: 'mobile_arm',
      tierLabel: 'MOBILE ARM',
      platformTier: 'mobile',
      isMobile: true,
      isSoftwareGl: false,
      maxRecommendedDpr: 1.25,
      maxShadowMapSize: 1024,
      maxAnisotropy: Math.min(8, Math.max(1, maxDeviceAnisotropy)),
      recommendedPreset: 'balanced',
    };
  }

  const cores =
    typeof hardwareConcurrency === 'number' && Number.isFinite(hardwareConcurrency)
      ? hardwareConcurrency
      : typeof navigator !== 'undefined' && typeof navigator.hardwareConcurrency === 'number'
        ? navigator.hardwareConcurrency
        : 8;
  const dpr =
    typeof devicePixelRatio === 'number' && Number.isFinite(devicePixelRatio)
      ? devicePixelRatio
      : typeof window !== 'undefined' && typeof window.devicePixelRatio === 'number'
        ? window.devicePixelRatio
        : 1;
  const hasHighGlLimits = effectiveMaxSurf >= 4096 && maxDeviceAnisotropy >= 8;
  const isDesktopUltra =
    hasHighGlLimits && (isDedicatedDesktopGpu || (cores >= 8 && dpr >= 1.5) || cores >= 10);

  return {
    tier: 'pc_high',
    tierLabel: 'PC HIGH-POWER',
    platformTier: isDesktopUltra ? 'desktop_ultra' : 'desktop_standard',
    isMobile: false,
    isSoftwareGl: false,
    maxRecommendedDpr: isDesktopUltra ? 2.5 : 2.0,
    maxShadowMapSize: effectiveMaxSurf >= 4096 ? 4096 : 2048,
    maxAnisotropy: Math.min(16, Math.max(1, maxDeviceAnisotropy)),
    recommendedPreset: isDesktopUltra ? 'ultra' : 'high',
  };
}

export interface GraphicsPresetRuntimeConfig {
  quality: GraphicsQualityPreset;
  displayLabel: string;
  pixelRatio: number;
  dprMultiplier: number;
  shadowMapSize: 512 | 1024 | 2048 | 4096;
  shadowBias: number;
  shadowNormalBias: number;
  useComposer: boolean;
  msaaSamples: 0 | 2 | 4;
  useSmaa: boolean;
  useGtao: boolean;
  allowAdaptiveThrottle: boolean;
  bloomEnabled: boolean;
  bloomStrength: number;
  bloomRadius: number;
  bloomThreshold: number;
  bloomScale: number;
  anisotropy: number;
  envMapIntensity: number;
  waterReflectionSize: 256 | 512 | 1024;
  lodDistanceScale: number;
  rimLightIntensity: number;
  grassRatio: number;
  shrubRatio: number;
  dustCount: number;
  vignetteStrength: number;
  contrastAmount: number;
  saturationAmount: number;
  sharpenAmount: number;
  waterDetail: 'low' | 'medium' | 'high' | 'legend';
  exposureOffset: number;
  warmthBoost: number;
  directExposure: number;
  sunIntensityBoost: number;
  hemiIntensityBoost: number;
  fogDensityScale: number;
  microReliefScale: number;
}

/**
 * Computes deterministic Three.js rendering parameters for all 5 Graphics Quality Presets:
 *   1. performance  — LOW (BATTERY SAVER)
 *   2. balanced     — MEDIUM (BALANCED)
 *   3. high         — HIGH (TACTICAL)
 *   4. ultra        — ULTRA RESOLUTION (unlocked DPR, zero adaptive throttling, 4x MSAA)
 *   5. ultra_legend — ULTRA LEGEND RESOLUTION HIGH GRAPHICS MODIFICATION POWERFUL MODEL
 *                     (maximum supersampled DPR up to 3.0x, zero adaptive throttling, 4096px shadows,
 *                      4x WebGL2 MSAA + SMAA + safe GTAO, 16x anisotropy, 1024px planar water reflections)
 */
export function computeGraphicsPresetConfig(
  quality: GraphicsQualityPreset,
  devicePixelRatio: number,
  isSoftwareGl: boolean,
  maxDeviceAnisotropy: number,
  maxTextureSize = 4096,
  isMobile = false,
): GraphicsPresetRuntimeConfig {
  const safeDpr = Number.isFinite(devicePixelRatio) && devicePixelRatio > 0 ? devicePixelRatio : 1;
  const safeMaxAniso = Math.max(1, Math.floor(maxDeviceAnisotropy || 1));
  const safeMaxTex = Number.isFinite(maxTextureSize) && maxTextureSize > 0 ? maxTextureSize : 2048;
  const clampShadow = (target: 512 | 1024 | 2048 | 4096): 512 | 1024 | 2048 | 4096 => {
    if (target >= 4096 && safeMaxTex >= 4096) return 4096;
    if (target >= 2048 && safeMaxTex >= 2048) return 2048;
    if (target >= 1024 && safeMaxTex >= 1024) return 1024;
    return 512;
  };
  const round2 = (n: number): number => Math.round(n * 100) / 100;

  if (quality === 'performance') {
    const pixelRatio = isSoftwareGl ? 1.0 : round2(Math.min(safeDpr, isMobile ? 0.80 : 1.35));
    return {
      quality: 'performance',
      displayLabel: GRAPHICS_PRESET_LABELS.performance,
      pixelRatio,
      dprMultiplier: round2(pixelRatio / safeDpr),
      shadowMapSize: clampShadow(isMobile ? 512 : 1024),
      shadowBias: -0.0005,
      shadowNormalBias: 0.03,
      useComposer: false,
      msaaSamples: 0,
      useSmaa: false,
      useGtao: false,
      allowAdaptiveThrottle: true,
      bloomEnabled: false,
      bloomStrength: 0,
      bloomRadius: 0.25,
      bloomThreshold: 1.65,
      bloomScale: 0.5,
      anisotropy: Math.min(isMobile ? 2 : 4, safeMaxAniso),
      envMapIntensity: 0.72,
      waterReflectionSize: 256,
      lodDistanceScale: 0.85,
      rimLightIntensity: 0.45,
      grassRatio: isMobile ? 0.35 : 0.44,
      shrubRatio: isMobile ? 0.52 : 0.66,
      dustCount: isMobile ? 36 : 56,
      vignetteStrength: 0.10,
      contrastAmount: 1.03,
      saturationAmount: 1.04,
      sharpenAmount: 0.08,
      waterDetail: 'low',
      exposureOffset: 0.0,
      warmthBoost: 1.0,
      directExposure: 0.95,
      sunIntensityBoost: 1.0,
      hemiIntensityBoost: 1.0,
      fogDensityScale: 1.12,
      microReliefScale: 0.85,
    };
  }

  if (quality === 'balanced') {
    const pixelRatio = isSoftwareGl ? 1.0 : round2(Math.min(safeDpr, isMobile ? 1.00 : 1.75));
    return {
      quality: 'balanced',
      displayLabel: GRAPHICS_PRESET_LABELS.balanced,
      pixelRatio,
      dprMultiplier: round2(pixelRatio / safeDpr),
      shadowMapSize: clampShadow(isMobile ? 1024 : 2048),
      shadowBias: -0.0005,
      shadowNormalBias: 0.03,
      useComposer: false,
      msaaSamples: 0,
      useSmaa: false,
      useGtao: false,
      allowAdaptiveThrottle: true,
      bloomEnabled: false,
      bloomStrength: 0,
      bloomRadius: 0.25,
      bloomThreshold: 1.65,
      bloomScale: 0.5,
      anisotropy: Math.min(isMobile ? 4 : 8, safeMaxAniso),
      envMapIntensity: 0.72,
      waterReflectionSize: 512,
      lodDistanceScale: 1.0,
      rimLightIntensity: 0.45,
      grassRatio: isMobile ? 0.55 : 0.68,
      shrubRatio: isMobile ? 0.76 : 0.85,
      dustCount: isMobile ? 64 : 98,
      vignetteStrength: 0.12,
      contrastAmount: 1.05,
      saturationAmount: 1.06,
      sharpenAmount: 0.14,
      waterDetail: 'medium',
      exposureOffset: 0.0,
      warmthBoost: 1.0,
      directExposure: 0.95,
      sunIntensityBoost: 1.0,
      hemiIntensityBoost: 1.0,
      fogDensityScale: 1.04,
      microReliefScale: 1.05,
    };
  }

  if (quality === 'ultra_legend') {
    // Mobile strictly capped at <= 1.25 DPR, <= 1024 shadows, direct single-pass rendering (zero mobile composer/bloom overhead);
    // Desktop unlocks supersampling up to 2.5x DPR + 2048px shadows + 4x MSAA + GTAO + subtle calibrated bloom.
    const pixelRatio = isSoftwareGl
      ? 1.0
      : isMobile
        ? round2(Math.min(safeDpr, 1.25))
        : round2(Math.max(2.25, Math.min(safeDpr * 1.15, 2.5)));
    return {
      quality: 'ultra_legend',
      displayLabel: GRAPHICS_PRESET_LABELS.ultra_legend,
      pixelRatio,
      dprMultiplier: isSoftwareGl ? 1.0 : round2(pixelRatio / safeDpr),
      shadowMapSize: clampShadow(isMobile ? 1024 : 2048),
      shadowBias: -0.0005,
      shadowNormalBias: 0.03,
      useComposer: !isSoftwareGl && !isMobile,
      msaaSamples: isSoftwareGl || isMobile ? 0 : 4,
      useSmaa: false,
      useGtao: !isSoftwareGl && !isMobile,
      allowAdaptiveThrottle: isMobile,
      bloomEnabled: !isSoftwareGl && !isMobile,
      bloomStrength: isMobile ? 0 : 0.08,
      bloomRadius: 0.25,
      bloomThreshold: 1.65,
      bloomScale: isMobile ? 0.5 : 0.75,
      anisotropy: Math.min(isMobile ? 8 : 16, safeMaxAniso),
      envMapIntensity: 0.72,
      waterReflectionSize: isMobile ? 512 : 1024,
      lodDistanceScale: isMobile ? 1.32 : 1.35,
      rimLightIntensity: 0.45,
      grassRatio: isMobile ? 0.90 : 1.0,
      shrubRatio: isMobile ? 0.90 : 1.0,
      dustCount: isMobile ? 96 : 220,
      vignetteStrength: 0.14,
      contrastAmount: 1.06,
      saturationAmount: 1.08,
      sharpenAmount: isMobile ? 0.18 : 0.24,
      waterDetail: 'legend',
      exposureOffset: 0.0,
      warmthBoost: 1.0,
      directExposure: 0.95,
      sunIntensityBoost: 1.0,
      hemiIntensityBoost: 1.0,
      fogDensityScale: 0.88,
      microReliefScale: 1.48,
    };
  }

  if (quality === 'ultra') {
    // Mobile strictly capped at <= 1.25 DPR, <= 1024 shadows, direct single-pass rendering (zero mobile composer/bloom overhead);
    // Desktop up to 2.25x DPR + 2048px shadows + 4x MSAA + subtle calibrated bloom.
    const pixelRatio = isSoftwareGl
      ? 1.0
      : round2(Math.min(safeDpr, isMobile ? 1.25 : 2.25));
    return {
      quality: 'ultra',
      displayLabel: GRAPHICS_PRESET_LABELS.ultra,
      pixelRatio,
      dprMultiplier: isSoftwareGl ? 1.0 : round2(pixelRatio / safeDpr),
      shadowMapSize: clampShadow(isMobile ? 1024 : 2048),
      shadowBias: -0.0005,
      shadowNormalBias: 0.03,
      useComposer: !isSoftwareGl && !isMobile,
      msaaSamples: isSoftwareGl || isMobile ? 0 : 4,
      useSmaa: false,
      useGtao: false,
      allowAdaptiveThrottle: isMobile,
      bloomEnabled: !isSoftwareGl && !isMobile,
      bloomStrength: isMobile ? 0 : 0.08,
      bloomRadius: 0.25,
      bloomThreshold: 1.65,
      bloomScale: isMobile ? 0.5 : 0.75,
      anisotropy: Math.min(isMobile ? 8 : 16, safeMaxAniso),
      envMapIntensity: 0.72,
      waterReflectionSize: isMobile ? 512 : 1024,
      lodDistanceScale: isMobile ? 1.25 : 1.22,
      rimLightIntensity: 0.45,
      grassRatio: isMobile ? 0.86 : 1.0,
      shrubRatio: isMobile ? 0.88 : 1.0,
      dustCount: isMobile ? 88 : 188,
      vignetteStrength: 0.14,
      contrastAmount: 1.06,
      saturationAmount: 1.08,
      sharpenAmount: isMobile ? 0.18 : 0.22,
      waterDetail: 'high',
      exposureOffset: 0.0,
      warmthBoost: 1.0,
      directExposure: 0.95,
      sunIntensityBoost: 1.0,
      hemiIntensityBoost: 1.0,
      fogDensityScale: 0.92,
      microReliefScale: 1.40,
    };
  }

  const pixelRatio = isSoftwareGl ? 1.0 : round2(Math.min(safeDpr, isMobile ? 1.15 : 2.0));
  return {
    quality: 'high',
    displayLabel: GRAPHICS_PRESET_LABELS.high,
    pixelRatio,
    dprMultiplier: round2(pixelRatio / safeDpr),
    shadowMapSize: clampShadow(isMobile ? 1024 : 2048),
    shadowBias: -0.0005,
    shadowNormalBias: 0.03,
    useComposer: !isSoftwareGl && !isMobile,
    msaaSamples: isSoftwareGl || isMobile ? 0 : 4,
    useSmaa: false,
    useGtao: false,
    allowAdaptiveThrottle: true,
    bloomEnabled: !isSoftwareGl && !isMobile,
    bloomStrength: isMobile ? 0 : 0.08,
    bloomRadius: 0.25,
    bloomThreshold: 1.65,
    bloomScale: isMobile ? 0.5 : 0.75,
    anisotropy: Math.min(isMobile ? 8 : 12, safeMaxAniso),
    envMapIntensity: 0.72,
    waterReflectionSize: 512,
    lodDistanceScale: 1.15,
    rimLightIntensity: 0.45,
    grassRatio: isMobile ? 0.75 : 0.88,
    shrubRatio: isMobile ? 0.82 : 0.94,
    dustCount: isMobile ? 76 : 145,
    vignetteStrength: 0.13,
    contrastAmount: 1.05,
    saturationAmount: 1.07,
    sharpenAmount: isMobile ? 0.16 : 0.20,
    waterDetail: 'high',
    exposureOffset: 0.0,
    warmthBoost: 1.0,
    directExposure: 0.95,
    sunIntensityBoost: 1.0,
    hemiIntensityBoost: 1.0,
    fogDensityScale: 0.96,
    microReliefScale: 1.25,
  };
}

export interface AdaptiveQualityState {
  tierIndex: number; // 0 = full (1.0x), 1 = step-down (0.85x), 2 = conservative (0.80x + bloom off)
  dprScale: number;
  disableBloom: boolean;
  slowStreak: number;
  fastStreak: number;
}

const ADAPTIVE_TIERS: Array<{ dprScale: number; disableBloom: boolean }> = [
  { dprScale: 1.0, disableBloom: false },
  { dprScale: 0.85, disableBloom: false },
  { dprScale: 0.80, disableBloom: true },
];

export function createAdaptiveQualityState(): AdaptiveQualityState {
  return {
    tierIndex: 0,
    dprScale: 1.0,
    disableBloom: false,
    slowStreak: 0,
    fastStreak: 0,
  };
}

/**
 * Controlled hysteresis-based mobile adaptive quality evaluator.
 * Requires 2 consecutive slow sampling windows (>38ms avg) to step down and
 * 3 consecutive fast sampling windows (<21ms avg) to step back up, preventing oscillation.
 */
export function evaluateAdaptiveQualityStep(
  prev: AdaptiveQualityState,
  avgFrameMs: number,
): { next: AdaptiveQualityState; changed: boolean } {
  if (!Number.isFinite(avgFrameMs) || avgFrameMs <= 0) {
    return { next: prev, changed: false };
  }
  let tierIndex = prev.tierIndex;
  let slowStreak = prev.slowStreak;
  let fastStreak = prev.fastStreak;

  if (avgFrameMs > 38) {
    slowStreak += 1;
    fastStreak = 0;
    if (slowStreak >= 2 && tierIndex < ADAPTIVE_TIERS.length - 1) {
      tierIndex += 1;
      slowStreak = 0;
    }
  } else if (avgFrameMs < 21) {
    fastStreak += 1;
    slowStreak = 0;
    if (fastStreak >= 3 && tierIndex > 0) {
      tierIndex -= 1;
      fastStreak = 0;
    }
  } else {
    slowStreak = 0;
    fastStreak = 0;
  }

  const tier = ADAPTIVE_TIERS[tierIndex];
  const changed = tierIndex !== prev.tierIndex;
  return {
    next: {
      tierIndex,
      dprScale: tier.dprScale,
      disableBloom: tier.disableBloom,
      slowStreak,
      fastStreak,
    },
    changed,
  };
}

/**
 * Computes preset-aware dynamic sun shadow-map update interval (in frames).
 * Returns `null` when dynamic sun shadows are disabled (mobile LOW / performance,
 * which relies on instanced actor contact shadows instead).
 */
export function computeShadowUpdateInterval(options: {
  isMobile: boolean;
  graphicsQuality: GraphicsQualityPreset;
  phase: string;
  movedDistSq: number;
  cpuEnhancerOn: boolean;
}): number | null {
  const { isMobile, graphicsQuality, phase, movedDistSq, cpuEnhancerOn } = options;
  if (isMobile) {
    if (graphicsQuality === 'performance') {
      return null;
    }
    const moving = phase === 'playing' && movedDistSq > 0.35;
    if (graphicsQuality === 'balanced') {
      return moving ? 8 : 20;
    }
    if (graphicsQuality === 'high') {
      return moving ? 4 : 12;
    }
    // Mobile 'ultra' and 'ultra_legend' keep crisper, more responsive shadow updates
    return moving ? 2 : 6;
  }
  if (cpuEnhancerOn) {
    if (phase !== 'playing') return 6;
    return movedDistSq > 0.35 ? 2 : 6;
  }
  return movedDistSq > 0.25 ? 1 : 2;
}

/**
 * Maps legacy 4-tier GraphicsPreset values onto the unified 4-tier GraphicsQualityPreset.
 */
export function mapLegacyGraphicsToQuality(graphics: GraphicsPreset | undefined): GraphicsQualityPreset {
  if (graphics === 'low') return 'performance';
  if (graphics === 'medium') return 'balanced';
  if (graphics === 'ultra') return 'ultra';
  return 'high';
}

export function mapQualityToLegacyGraphics(quality: GraphicsQualityPreset): GraphicsPreset {
  if (quality === 'performance') return 'low';
  if (quality === 'balanced') return 'medium';
  if (quality === 'ultra' || quality === 'ultra_legend') return 'ultra';
  return 'high';
}

export function normalizeLightingMood(mood: unknown): LightingMood {
  if (
    mood === 'golden_hour' ||
    mood === 'vibrant_day' ||
    mood === 'neon_dusk' ||
    mood === 'tactical_fog'
  ) {
    return mood;
  }
  return 'golden_hour';
}

export function normalizeGraphicsSettings(
  settings: Partial<GameSettings>,
  defaultTouch: boolean,
): Pick<
  GameSettings,
  'graphics' | 'graphicsQuality' | 'lightingMood' | 'cinematicEffects' | 'colorblindMode' | 'showQaOverlay'
> {
  const quality: GraphicsQualityPreset =
    settings.graphicsQuality === 'performance' ||
    settings.graphicsQuality === 'balanced' ||
    settings.graphicsQuality === 'high' ||
    settings.graphicsQuality === 'ultra' ||
    settings.graphicsQuality === 'ultra_legend'
      ? settings.graphicsQuality
      : settings.graphics
        ? mapLegacyGraphicsToQuality(settings.graphics)
        : defaultTouch
          ? 'balanced'
          : 'high';

  const colorblindMode: ColorblindMode =
    settings.colorblindMode === 'protanopia' ||
    settings.colorblindMode === 'deuteranopia' ||
    settings.colorblindMode === 'tritanopia' ||
    settings.colorblindMode === 'high_contrast'
      ? settings.colorblindMode
      : 'none';

  return {
    graphicsQuality: quality,
    graphics: mapQualityToLegacyGraphics(quality),
    lightingMood: normalizeLightingMood(settings.lightingMood),
    cinematicEffects: settings.cinematicEffects ?? true,
    colorblindMode,
    showQaOverlay: Boolean(settings.showQaOverlay ?? false),
  };
}

/**
 * Pure deterministic QA telemetry calculator computing average FPS, 1% Low FPS,
 * and average frame time (ms) from a ring buffer of frame durations.
 */
export function computeQaFrameStats(
  frameTimesMs: ArrayLike<number>,
  sampleCount: number,
): {
  fps: number;
  low1PctFps: number;
  frameTimeMs: number;
  p95FrameTimeMs: number;
  p99FrameTimeMs: number;
} {
  const count = Math.max(0, Math.min(sampleCount, frameTimesMs.length));
  if (count === 0) {
    return { fps: 60, low1PctFps: 60, frameTimeMs: 16.67, p95FrameTimeMs: 16.67, p99FrameTimeMs: 16.67 };
  }
  const valid: number[] = [];
  let sum = 0;
  for (let i = 0; i < count; i++) {
    const v = frameTimesMs[i];
    if (Number.isFinite(v) && v > 0.1) {
      valid.push(v);
      sum += v;
    }
  }
  if (valid.length === 0) {
    return { fps: 60, low1PctFps: 60, frameTimeMs: 16.67, p95FrameTimeMs: 16.67, p99FrameTimeMs: 16.67 };
  }
  const avgMs = sum / valid.length;
  valid.sort((a, b) => b - a); // descending: worst (slowest) frames first
  const worstSlice = Math.max(1, Math.ceil(valid.length * 0.05));
  let worstSum = 0;
  for (let i = 0; i < worstSlice; i++) {
    worstSum += valid[i];
  }
  const lowMs = worstSum / worstSlice;
  const p95Idx = Math.min(valid.length - 1, Math.floor(valid.length * 0.05));
  const p99Idx = Math.min(valid.length - 1, Math.floor(valid.length * 0.01));
  return {
    fps: Math.max(1, Math.min(240, Math.round(1000 / avgMs))),
    low1PctFps: Math.max(1, Math.min(240, Math.round(1000 / lowMs))),
    frameTimeMs: Math.round(avgMs * 10) / 10,
    p95FrameTimeMs: Math.round(valid[p95Idx] * 10) / 10,
    p99FrameTimeMs: Math.round(valid[p99Idx] * 10) / 10,
  };
}

/**
 * Eliminates sub-degree MEMS gyroscope drift while clamping sudden orientation spikes
 * on mobile landscape sessions.
 */
export function applyGyroDeadzoneAndClamp(
  rawDeltaDeg: number,
  deadzoneDeg = 0.12,
  maxDeltaDeg = 12,
): number {
  if (!Number.isFinite(rawDeltaDeg)) return 0;
  const clamped = Math.max(-maxDeltaDeg, Math.min(maxDeltaDeg, rawDeltaDeg));
  if (Math.abs(clamped) < deadzoneDeg) return 0;
  return clamped > 0 ? clamped - deadzoneDeg : clamped + deadzoneDeg;
}

/**
 * Pure AMD FidelityFX-style Contrast Adaptive Sharpening (CAS) adaptive weight calculator
 * (clamps weight on high-contrast edges so razor-sharp details never produce dark/white ringing halos).
 */
export function computeCasSharpenWeight(
  minLuma: number,
  maxLuma: number,
  sharpenAmount: number,
): number {
  const safeMax = Math.max(0.0001, Math.min(1, maxLuma));
  const safeMin = Math.max(0, Math.min(safeMax, minLuma));
  const amount = Math.max(0, Math.min(1, sharpenAmount));
  const amp = Math.sqrt(Math.max(0, Math.min(safeMin, 1 - safeMax) / safeMax));
  const peak = -(1 / (8 - 3 * amount));
  return amp * peak;
}

/**
 * Custom post-processing ShaderPass operating after OutputPass (sRGB display space):
 * 1. AMD FidelityFX-style Contrast Adaptive Sharpening (CAS) 5-tap min/max kernel
 *    for razor-sharp High / Ultra / Ultra Legend clarity without halo ringing.
 * 2. AgX/ACES-inspired filmic contrast curve, golden-highlight / deep-teal-shadow
 *    split toning, natural vibrant saturation boost, warm atmospheric sun-lift,
 *    and subtle optical edge vignette (toggleable).
 * 3. Scientifically grounded LMS Daltonization matrices for Protanopia, Deuteranopia,
 *    Tritanopia, plus High-Contrast luminance clarity mode (kept strictly separate).
 */
export const CinematicAccessibilityShader = {
  name: 'CinematicAccessibilityShader',
  uniforms: {
    tDiffuse: { value: null },
    uCinematicEnabled: { value: 1.0 },
    uVignetteStrength: { value: 0.19 },
    uContrast: { value: 1.08 },
    uSaturation: { value: 1.14 },
    uSharpenAmount: { value: 0.18 },
    uResolution: { value: { x: 1280, y: 720 } },
    uWarmBoost: { value: 1.0 },
    uColorblindMode: { value: 0 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uCinematicEnabled;
    uniform float uVignetteStrength;
    uniform float uContrast;
    uniform float uSaturation;
    uniform float uSharpenAmount;
    uniform vec2 uResolution;
    uniform float uWarmBoost;
    uniform int uColorblindMode;
    varying vec2 vUv;

    vec3 srgbToLinear(vec3 c) {
      return pow(max(c, vec3(0.0)), vec3(2.2));
    }

    vec3 linearToSrgb(vec3 c) {
      return pow(max(c, vec3(0.0)), vec3(1.0 / 2.2));
    }

    // Hunt-Pointer-Estevez RGB <-> LMS Daltonization
    vec3 applyDaltonization(vec3 linRgb, int mode) {
      mat3 rgb2lms = mat3(
        0.31399022, 0.15537241, 0.01775239,
        0.63951294, 0.75789446, 0.10944209,
        0.04649755, 0.08670142, 0.87256922
      );
      mat3 lms2rgb = mat3(
         5.47221206, -1.12524190,  0.02980165,
        -4.64196010,  2.29317094, -0.19318073,
         0.16963708, -0.16789520,  1.16364789
      );

      vec3 lms = rgb2lms * linRgb;
      vec3 simLms = lms;

      if (mode == 1) {
        simLms.x = 1.05118294 * lms.y - 0.05116099 * lms.z;
      } else if (mode == 2) {
        simLms.y = 0.95130920 * lms.x + 0.04866992 * lms.z;
      } else if (mode == 3) {
        simLms.z = -0.86744736 * lms.x + 1.86727089 * lms.y;
      }

      vec3 simRgb = clamp(lms2rgb * simLms, 0.0, 1.0);
      vec3 err = linRgb - simRgb;

      vec3 shift;
      if (mode == 1) {
        shift = vec3(
          0.0,
          0.7 * err.r + 1.0 * err.g,
          0.7 * err.r + 1.0 * err.b
        );
      } else if (mode == 2) {
        shift = vec3(
          0.65 * err.g + 0.95 * err.r,
          0.0,
          0.75 * err.g + 1.0 * err.b
        );
      } else {
        shift = vec3(
          1.0 * err.r + 0.72 * err.b,
          0.68 * err.b + 1.0 * err.g,
          0.0
        );
      }

      return clamp(linRgb + shift * 0.82, 0.0, 1.0);
    }

    void main() {
      vec4 texel = texture2D(tDiffuse, vUv);
      vec3 col = texel.rgb;

      if (uCinematicEnabled > 0.5) {
        // 1. AMD FidelityFX-style Contrast Adaptive Sharpening (CAS) 5-tap kernel (razor-sharp, zero ringing)
        if (uSharpenAmount > 0.01) {
          vec2 px = 1.0 / max(uResolution, vec2(320.0, 180.0));
          vec3 n = texture2D(tDiffuse, vUv + vec2(0.0, px.y)).rgb;
          vec3 s = texture2D(tDiffuse, vUv - vec2(0.0, px.y)).rgb;
          vec3 e = texture2D(tDiffuse, vUv + vec2(px.x, 0.0)).rgb;
          vec3 w = texture2D(tDiffuse, vUv - vec2(px.x, 0.0)).rgb;

          vec3 mnRGB = min(min(min(n, s), min(e, w)), col);
          vec3 mxRGB = max(max(max(n, s), max(e, w)), col);
          vec3 rcpMRGB = 1.0 / max(mxRGB, vec3(0.0001));
          vec3 ampRGB = sqrt(clamp(min(mnRGB, 1.0 - mxRGB) * rcpMRGB, 0.0, 1.0));

          float casStrength = clamp(uSharpenAmount * 1.45, 0.0, 1.0);
          float peak = -1.0 / mix(8.0, 5.0, casStrength);
          vec3 wRGB = ampRGB * peak;
          vec3 rcpWeight = 1.0 / (1.0 + 4.0 * wRGB);
          vec3 casCol = clamp(((n + s + e + w) * wRGB + col) * rcpWeight, 0.0, 1.0);
          col = mix(col, casCol, clamp(uSharpenAmount * 2.2, 0.0, 1.0));
        }

        // 2. Subtle AgX-harmonized contrast curve without highlight clipping or crushed blacks
        vec3 lifted = max(col, vec3(0.0));
        vec3 sCurve = lifted * lifted * (3.0 - 2.0 * lifted);
        col = mix(col, sCurve, 0.08);
        col = clamp((col - 0.5) * uContrast + 0.5, 0.0, 1.0);

        // 3. Controlled golden-apricot highlights + deep teal-blue shadows split toning (zero white washout)
        float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
        vec3 shadowTint = mix(vec3(0.96, 0.99, 1.03), vec3(0.93, 0.98, 1.05), min(uWarmBoost, 1.2));
        vec3 highlightTint = mix(vec3(1.02, 1.00, 0.97), vec3(1.04, 1.00, 0.94), min(uWarmBoost, 1.2));
        col *= mix(shadowTint, highlightTint, smoothstep(0.18, 0.82, lum));

        // Subtle warm roll-off near bright highlights (prevents additive white glare)
        float warmGlow = smoothstep(0.78, 0.99, lum) * 0.012 * min(uWarmBoost, 1.2);
        col = mix(col, min(vec3(1.0), col + vec3(1.0, 0.76, 0.48) * warmGlow), 0.75);

        // 4. Clean perceptual natural saturation boost (never crushed or grey)
        float gray = dot(col, vec3(0.2126, 0.7152, 0.0722));
        col = mix(vec3(gray), col, uSaturation);

        // 5. Light optical edge vignette (keeps center bright and vibrant)
        vec2 centered = vUv - 0.5;
        float dist = dot(centered, centered) * 2.05;
        float vig = 1.0 - smoothstep(0.28, 1.25, dist) * uVignetteStrength;
        col *= vig;
      }

      if (uColorblindMode >= 1 && uColorblindMode <= 3) {
        vec3 lin = srgbToLinear(clamp(col, 0.0, 1.0));
        lin = applyDaltonization(lin, uColorblindMode);
        col = linearToSrgb(lin);
      } else if (uColorblindMode == 4) {
        // Luminance-preserving clarity boost (max contrast 1.08, saturation 1.06, zero zebra clipping)
        float hcLumBefore = dot(col, vec3(0.2126, 0.7152, 0.0722));
        float hcPivot = clamp((hcLumBefore - 0.5) * 1.08 + 0.5, 0.0, 1.0);
        float hcScale = hcLumBefore > 0.001 ? (hcPivot / hcLumBefore) : 1.0;
        col = clamp(col * min(hcScale, 1.12), 0.0, 1.0);
        float hcLum = dot(col, vec3(0.2126, 0.7152, 0.0722));
        col = mix(vec3(hcLum), col, 1.06);
      }

      gl_FragColor = vec4(clamp(col, 0.0, 1.0), texel.a);
    }
  `,
};

export type PbrTextureChannel = 'diff' | 'arm' | 'ao' | 'normal' | 'roughness';

/**
 * Ensures a BufferGeometry has BOTH `uv1` (Three.js r151+/r187 default `aoMap` channel 1)
 * and `uv2` attributes so Poly Haven 1K AO/ARM maps always render real cavity shading across
 * all Three.js versions without silent black/missing ambient occlusion.
 */
export function ensureUv2Attribute(geometry: THREE.BufferGeometry | null | undefined): boolean {
  if (!geometry || !geometry.attributes) return false;
  const uv = geometry.attributes.uv;
  const existingUv1 = geometry.attributes.uv1;
  const existingUv2 = geometry.attributes.uv2;
  if (existingUv1 && existingUv2) return true;
  const source = uv ?? existingUv1 ?? existingUv2;
  if (!source) return false;
  if (!existingUv1) {
    geometry.setAttribute('uv1', source.clone());
  }
  if (!existingUv2) {
    geometry.setAttribute('uv2', source.clone());
  }
  return true;
}

/**
 * Computes hardware-clamped anisotropy for Poly Haven 1K PBR sets across quality presets:
 * High / Ultra / Ultra Legend -> up to 8x; Balanced / Performance -> up to 4x.
 */
export function computePbrAnisotropyForQuality(
  quality: GraphicsQualityPreset,
  maxDeviceAnisotropy: number,
): number {
  const safeMax = Math.max(1, Math.floor(Number.isFinite(maxDeviceAnisotropy) ? maxDeviceAnisotropy : 1));
  const target = quality === 'ultra' || quality === 'ultra_legend' || quality === 'high' ? 8 : 4;
  return Math.max(1, Math.min(safeMax, target));
}

/**
 * Configures wrapping, mipmapping, trilinear filtering, anisotropy, and exact color space
 * (`SRGBColorSpace` for diffuse/albedo; `NoColorSpace` for ARM/AO/normal/roughness linear data maps).
 */
export function configurePbrTextureChannel(
  texture: THREE.Texture,
  channel: PbrTextureChannel,
  repeatX = 1,
  repeatY = 1,
  anisotropy = 4,
): THREE.Texture {
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(repeatX, repeatY);
  texture.colorSpace = channel === 'diff' ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.anisotropy = Math.max(1, Math.min(16, Math.floor(anisotropy || 1)));
  texture.needsUpdate = true;
  return texture;
}

export interface MicroDetailPbrShaderOptions {
  /** Cache key suffix for WebGL program reuse. */
  cacheKey?: string;
  /** High-frequency surface micro-grain amplitude (0..0.35). */
  microGrainStrength?: number;
  /** World-space frequency for micro-grain & detail normal perturbation. */
  microScale?: number;
  /** View-space micro-normal perturbation amplitude (0..0.35). */
  normalDetailStrength?: number;
  /** Subtle grazing-angle Fresnel rim intensity (0..0.45). */
  fresnelStrength?: number;
  /** Rim tint hex color (warm golden-hour sunlight rim). */
  rimColorHex?: number;
  /** Aerial perspective distance haze strength (0..0.45). */
  aerialStrength?: number;
  /** Aerial perspective warm horizon tint hex color. */
  aerialColorHex?: number;
  /** Aerial perspective start/end distance in meters. */
  aerialStart?: number;
  aerialEnd?: number;
}

/**
 * Injects WebGL2 / Android-safe GLSL micro-detail into any `THREE.MeshStandardMaterial`
 * via `onBeforeCompile`:
 *   1. High-frequency world-space micro-surface grain & detail normal perturbation
 *      (eliminating flat plastic appearance on stone, asphalt, wood, and concrete).
 *   2. Subtle grazing-angle Fresnel rim-lighting for silhouette separation.
 *   3. Warm golden-hour atmospheric aerial perspective blending over long alpine distances.
 */
export function applyMicroDetailPbrShader(
  material: THREE.MeshStandardMaterial,
  options?: MicroDetailPbrShaderOptions,
): THREE.MeshStandardMaterial {
  if (material.userData?.microDetailShaderApplied) {
    return material;
  }

  const microGrainStrength = Math.max(0, Math.min(0.35, options?.microGrainStrength ?? 0.11));
  const microScale = Math.max(0.5, Math.min(24, options?.microScale ?? 3.8));
  const normalDetailStrength = Math.max(0, Math.min(0.35, options?.normalDetailStrength ?? 0.14));
  const fresnelStrength = Math.max(0, Math.min(0.45, options?.fresnelStrength ?? 0.16));
  const rimColor = new THREE.Color(options?.rimColorHex ?? 0xffcfa0);
  const aerialStrength = Math.max(0, Math.min(0.45, options?.aerialStrength ?? 0.24));
  const aerialColor = new THREE.Color(options?.aerialColorHex ?? 0xdc9f76);
  const aerialStart = Math.max(10, options?.aerialStart ?? 52);
  const aerialEnd = Math.max(aerialStart + 20, options?.aerialEnd ?? 195);
  const cacheKey = options?.cacheKey ?? 'toi-pbr-micro-detail-v1';

  const prevOnBeforeCompile = material.onBeforeCompile;
  material.customProgramCacheKey = () => cacheKey;
  material.userData = {
    ...(material.userData ?? {}),
    microDetailShaderApplied: true,
    microDetailCacheKey: cacheKey,
  };

  material.onBeforeCompile = (shader, renderer) => {
    if (typeof prevOnBeforeCompile === 'function') {
      prevOnBeforeCompile(shader, renderer);
    }

    shader.uniforms.uToiMicroGrain = { value: microGrainStrength };
    shader.uniforms.uToiMicroScale = { value: microScale };
    shader.uniforms.uToiNormalDetail = { value: normalDetailStrength };
    shader.uniforms.uToiFresnelStrength = { value: fresnelStrength };
    shader.uniforms.uToiRimColor = { value: rimColor };
    shader.uniforms.uToiAerialStrength = { value: aerialStrength };
    shader.uniforms.uToiAerialColor = { value: aerialColor };
    shader.uniforms.uToiAerialRange = { value: new THREE.Vector2(aerialStart, aerialEnd) };

    if (!shader.vertexShader.includes('vToiWorldPos')) {
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
           varying vec3 vToiWorldPos;`,
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
           vec4 toiWp = vec4(transformed, 1.0);
           #ifdef USE_INSTANCING
             toiWp = instanceMatrix * toiWp;
           #endif
           vToiWorldPos = (modelMatrix * toiWp).xyz;`,
        );
    }

    if (!shader.fragmentShader.includes('toiMicroHash')) {
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
           uniform float uToiMicroGrain;
           uniform float uToiMicroScale;
           uniform float uToiNormalDetail;
           uniform float uToiFresnelStrength;
           uniform vec3 uToiRimColor;
           uniform float uToiAerialStrength;
           uniform vec3 uToiAerialColor;
           uniform vec2 uToiAerialRange;
           varying vec3 vToiWorldPos;

           float toiMicroHash(vec2 p) {
             return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
           }
           float toiMicroNoise(vec2 p) {
             vec2 i = floor(p);
             vec2 f = fract(p);
             f = f * f * (3.0 - 2.0 * f);
             return mix(
               mix(toiMicroHash(i), toiMicroHash(i + vec2(1.0, 0.0)), f.x),
               mix(toiMicroHash(i + vec2(0.0, 1.0)), toiMicroHash(i + vec2(1.0, 1.0)), f.x),
               f.y
             );
           }`,
        )
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
           float toiGrainA = toiMicroNoise(vToiWorldPos.xz * uToiMicroScale + vToiWorldPos.y * 1.7);
           float toiGrainB = toiMicroNoise(vToiWorldPos.xy * (uToiMicroScale * 1.85) - vToiWorldPos.z * 1.3);
           float toiGrain = (toiGrainA * 0.62 + toiGrainB * 0.38) - 0.5;
           diffuseColor.rgb *= (1.0 + toiGrain * uToiMicroGrain * 2.0);`,
        )
        .replace(
          '#include <normal_fragment_maps>',
          `#include <normal_fragment_maps>
           if (uToiNormalDetail > 0.005) {
             float g0 = toiMicroNoise(vToiWorldPos.xz * (uToiMicroScale * 2.1) + vec2(vToiWorldPos.y * 1.4));
             float gx = toiMicroNoise((vToiWorldPos.xz + vec2(0.08, 0.0)) * (uToiMicroScale * 2.1) + vec2(vToiWorldPos.y * 1.4));
             float gz = toiMicroNoise((vToiWorldPos.xz + vec2(0.0, 0.08)) * (uToiMicroScale * 2.1) + vec2(vToiWorldPos.y * 1.4));
             vec3 microPerturb = vec3(g0 - gx, 0.0, g0 - gz) * (uToiNormalDetail * 2.4);
             normal = normalize(normal + (viewMatrix * vec4(microPerturb, 0.0)).xyz);
           }`,
        )
        .replace(
          '#include <dithering_fragment>',
          `#ifdef STANDARD
             float toiViewLen = max(length(vViewPosition), 0.0001);
             vec3 toiViewDir = vViewPosition / toiViewLen;
             float toiNdotV = clamp(dot(normalize(normal), toiViewDir), 0.0, 1.0);
             float toiFresnel = pow(1.0 - toiNdotV, 3.4) * uToiFresnelStrength;
             gl_FragColor.rgb += uToiRimColor * toiFresnel * (0.35 + 0.65 * (1.0 - roughnessFactor));
             float toiAerialT = smoothstep(uToiAerialRange.x, uToiAerialRange.y, toiViewLen) * uToiAerialStrength;
             gl_FragColor.rgb = mix(gl_FragColor.rgb, uToiAerialColor, toiAerialT);
           #endif
           #include <dithering_fragment>`,
        );
    }
  };

  material.needsUpdate = true;
  return material;
}


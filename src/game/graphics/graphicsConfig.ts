import type { GraphicsQualityPreset, LightingMood } from '../types';

export interface GraphicsTierProfile {
  tier: GraphicsQualityPreset;
  dprMobileMax: number;
  dprDesktopMax: number;
  anisotropyMax: number;
  shadowEnabled: boolean;
  shadowMapSizeMobile: 512 | 1024;
  shadowMapSizeDesktop: 512 | 1024 | 2048;
  shadowRadiusMeters: number;
  shadowBias: number;
  shadowNormalBias: number;
  postProcessingEnabled: boolean;
  bloomEnabled: boolean;
  bloomThreshold: number;
  bloomStrength: number;
  bloomRadius: number;
  bloomHalfRes: boolean;
  colorGradingEnabled: boolean;
  planarReflectionEnabled: boolean;
  planarReflectionScale: number;
  planarReflectionMaxRes: number;
  planarReflectionMaxDistMeters: number;
  planarReflectionHalfRate: boolean;
  hdriEnabled: boolean;
  envMapIntensity: number;
  heightFogEnabled: boolean;
  sunShaftCount: number;
  maxParticles: number;
  maxContactShadows: number;
}

export const GRAPHICS_TIER_PROFILES: Record<GraphicsQualityPreset, GraphicsTierProfile> = {
  performance: {
    tier: 'performance',
    dprMobileMax: 1.0,
    dprDesktopMax: 1.25,
    anisotropyMax: 4,
    shadowEnabled: true,
    shadowMapSizeMobile: 512,
    shadowMapSizeDesktop: 1024,
    shadowRadiusMeters: 22,
    shadowBias: -0.0004,
    shadowNormalBias: 0.035,
    postProcessingEnabled: false,
    bloomEnabled: false,
    bloomThreshold: 1.05,
    bloomStrength: 0,
    bloomRadius: 0.45,
    bloomHalfRes: true,
    colorGradingEnabled: false,
    planarReflectionEnabled: false,
    planarReflectionScale: 0,
    planarReflectionMaxRes: 256,
    planarReflectionMaxDistMeters: 0,
    planarReflectionHalfRate: true,
    hdriEnabled: false,
    envMapIntensity: 0.65,
    heightFogEnabled: false,
    sunShaftCount: 0,
    maxParticles: 120,
    maxContactShadows: 16,
  },
  balanced: {
    tier: 'balanced',
    dprMobileMax: 1.15,
    dprDesktopMax: 1.5,
    anisotropyMax: 4,
    shadowEnabled: true,
    shadowMapSizeMobile: 1024,
    shadowMapSizeDesktop: 1024,
    shadowRadiusMeters: 26,
    shadowBias: -0.0004,
    shadowNormalBias: 0.035,
    postProcessingEnabled: false,
    bloomEnabled: false,
    bloomThreshold: 1.05,
    bloomStrength: 0,
    bloomRadius: 0.45,
    bloomHalfRes: true,
    colorGradingEnabled: false,
    planarReflectionEnabled: false,
    planarReflectionScale: 0,
    planarReflectionMaxRes: 256,
    planarReflectionMaxDistMeters: 0,
    planarReflectionHalfRate: true,
    hdriEnabled: true,
    envMapIntensity: 0.72,
    heightFogEnabled: false,
    sunShaftCount: 3,
    maxParticles: 280,
    maxContactShadows: 24,
  },
  high: {
    tier: 'high',
    dprMobileMax: 1.25,
    dprDesktopMax: 1.75,
    anisotropyMax: 8,
    shadowEnabled: true,
    shadowMapSizeMobile: 1024,
    shadowMapSizeDesktop: 2048,
    shadowRadiusMeters: 30,
    shadowBias: -0.0004,
    shadowNormalBias: 0.035,
    postProcessingEnabled: true,
    bloomEnabled: true,
    bloomThreshold: 1.05,
    bloomStrength: 0.28,
    bloomRadius: 0.45,
    bloomHalfRes: true,
    colorGradingEnabled: true,
    planarReflectionEnabled: true,
    planarReflectionScale: 0.35,
    planarReflectionMaxRes: 384,
    planarReflectionMaxDistMeters: 65,
    planarReflectionHalfRate: true,
    hdriEnabled: true,
    envMapIntensity: 0.78,
    heightFogEnabled: true,
    sunShaftCount: 5,
    maxParticles: 550,
    maxContactShadows: 32,
  },
  ultra: {
    tier: 'ultra',
    dprMobileMax: 1.5,
    dprDesktopMax: 2.0,
    anisotropyMax: 16,
    shadowEnabled: true,
    shadowMapSizeMobile: 1024,
    shadowMapSizeDesktop: 2048,
    shadowRadiusMeters: 34,
    shadowBias: -0.0004,
    shadowNormalBias: 0.035,
    postProcessingEnabled: true,
    bloomEnabled: true,
    bloomThreshold: 1.05,
    bloomStrength: 0.38,
    bloomRadius: 0.45,
    bloomHalfRes: true,
    colorGradingEnabled: true,
    planarReflectionEnabled: true,
    planarReflectionScale: 0.5,
    planarReflectionMaxRes: 512,
    planarReflectionMaxDistMeters: 90,
    planarReflectionHalfRate: true,
    hdriEnabled: true,
    envMapIntensity: 0.82,
    heightFogEnabled: true,
    sunShaftCount: 8,
    maxParticles: 900,
    maxContactShadows: 32,
  },
  ultra_legend: {
    tier: 'ultra_legend',
    dprMobileMax: 1.75,
    dprDesktopMax: 2.0,
    anisotropyMax: 16,
    shadowEnabled: true,
    shadowMapSizeMobile: 1024,
    shadowMapSizeDesktop: 2048,
    shadowRadiusMeters: 38,
    shadowBias: -0.0004,
    shadowNormalBias: 0.035,
    postProcessingEnabled: true,
    bloomEnabled: true,
    bloomThreshold: 1.05,
    bloomStrength: 0.45,
    bloomRadius: 0.45,
    bloomHalfRes: true,
    colorGradingEnabled: true,
    planarReflectionEnabled: true,
    planarReflectionScale: 0.5,
    planarReflectionMaxRes: 512,
    planarReflectionMaxDistMeters: 90,
    planarReflectionHalfRate: true,
    hdriEnabled: true,
    envMapIntensity: 0.85,
    heightFogEnabled: true,
    sunShaftCount: 10,
    maxParticles: 1400,
    maxContactShadows: 32,
  },
};

export interface MoodVisualPreset {
  mood: LightingMood;
  exposure: number;
  zenithHex: number;
  horizonHex: number;
  sunGlowHex: number;
  fogHex: number;
  fogDensity: number;
  heightFogFalloff: number;
  envIntensityMultiplier: number;
  liftHex: number;
  gainHex: number;
  gamma: number;
  vibrance: number;
  vignette: number;
  shaftHex: number;
  shaftOpacity: number;
}

export const MOOD_VISUAL_PRESETS: Record<LightingMood, MoodVisualPreset> = {
  golden_hour: {
    mood: 'golden_hour',
    exposure: 1.02,
    zenithHex: 0x264b7e,
    horizonHex: 0xe3945f,
    sunGlowHex: 0xffcf88,
    fogHex: 0xd98f66,
    fogDensity: 0.0032,
    heightFogFalloff: 0.085,
    envIntensityMultiplier: 1.0,
    liftHex: 0x0b0d12,
    gainHex: 0xfff5e8,
    gamma: 1.0,
    vibrance: 0.14,
    vignette: 0.16,
    shaftHex: 0xffcf86,
    shaftOpacity: 0.12,
  },
  vibrant_day: {
    mood: 'vibrant_day',
    exposure: 1.05,
    zenithHex: 0x1e5ea8,
    horizonHex: 0x92c8f4,
    sunGlowHex: 0xfff3d1,
    fogHex: 0xa4c9e8,
    fogDensity: 0.0022,
    heightFogFalloff: 0.065,
    envIntensityMultiplier: 1.05,
    liftHex: 0x060a10,
    gainHex: 0xfefefe,
    gamma: 1.02,
    vibrance: 0.16,
    vignette: 0.12,
    shaftHex: 0xfff1c9,
    shaftOpacity: 0.1,
  },
  neon_dusk: {
    mood: 'neon_dusk',
    exposure: 0.94,
    zenithHex: 0x161b3e,
    horizonHex: 0x944878,
    sunGlowHex: 0xff7da8,
    fogHex: 0x452c4e,
    fogDensity: 0.0038,
    heightFogFalloff: 0.105,
    envIntensityMultiplier: 0.9,
    liftHex: 0x10081a,
    gainHex: 0xf7e6ff,
    gamma: 0.98,
    vibrance: 0.2,
    vignette: 0.2,
    shaftHex: 0xf472b6,
    shaftOpacity: 0.11,
  },
  tactical_fog: {
    mood: 'tactical_fog',
    exposure: 0.96,
    zenithHex: 0x42586c,
    horizonHex: 0x8ea2b2,
    sunGlowHex: 0xd9e4ec,
    fogHex: 0x7e92a2,
    fogDensity: 0.0052,
    heightFogFalloff: 0.12,
    envIntensityMultiplier: 0.85,
    liftHex: 0x0a1014,
    gainHex: 0xeaf1f7,
    gamma: 1.0,
    vibrance: 0.08,
    vignette: 0.18,
    shaftHex: 0xcbd5e1,
    shaftOpacity: 0.09,
  },
};

export function getGraphicsTierProfile(preset: GraphicsQualityPreset = 'high'): GraphicsTierProfile {
  return GRAPHICS_TIER_PROFILES[preset] ?? GRAPHICS_TIER_PROFILES.high;
}

export function getMoodVisualPreset(mood: LightingMood = 'golden_hour'): MoodVisualPreset {
  return MOOD_VISUAL_PRESETS[mood] ?? MOOD_VISUAL_PRESETS.golden_hour;
}

export function computeTierDpr(
  preset: GraphicsQualityPreset,
  rawDevicePixelRatio: number,
  isMobile: boolean,
  isSoftwareGl = false,
): number {
  if (isSoftwareGl) return 1.0;
  const profile = getGraphicsTierProfile(preset);
  const safeDpr = Number.isFinite(rawDevicePixelRatio) && rawDevicePixelRatio > 0 ? rawDevicePixelRatio : 1.0;
  const cap = isMobile ? profile.dprMobileMax : profile.dprDesktopMax;
  return Math.round(Math.min(safeDpr, cap) * 100) / 100;
}

export function computeTierShadowMapSize(
  preset: GraphicsQualityPreset,
  isMobile: boolean,
  maxTextureSize = 4096,
): 512 | 1024 | 2048 {
  const profile = getGraphicsTierProfile(preset);
  const target = isMobile ? profile.shadowMapSizeMobile : profile.shadowMapSizeDesktop;
  const clamped = Math.min(target, maxTextureSize >= 2048 ? 2048 : maxTextureSize >= 1024 ? 1024 : 512);
  if (isMobile) {
    return clamped >= 1024 ? 1024 : 512;
  }
  return clamped >= 2048 ? 2048 : clamped >= 1024 ? 1024 : 512;
}

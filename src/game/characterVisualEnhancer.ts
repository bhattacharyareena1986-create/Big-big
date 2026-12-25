import * as THREE from 'three';
import type { GraphicsQualityPreset } from './types';

/**
 * Next-Level 2x Ultra-HD PBR, Shader, Lighting & Clarity Upgrade Engine
 * for all 3D Character & Koda Models in Throne of Immortals.
 *
 * 100% offline & zero CDN dependencies:
 * - Procedural 1024x1024 (High/Ultra/Ultra Legend) or 512x512 (Balanced/Performance)
 *   Kevlar weave, brushed gunmetal, Boss Vane obsidian-gold, and Koda fur PBR maps
 * - MeshPhysicalMaterial upgrade (clearcoat, sheen, reflectivity, envMapIntensity)
 * - WebGL2-safe, skinning-compatible Fresnel rim-light + micro-contrast GLSL shader
 *   with stable customProgramCacheKey (zero mid-game shader stutter)
 * - Hardware-clamped max anisotropy (up to 16x) + trilinear mipmap sharpening
 * - Zero-overwrite policy: preserves embedded GLB albedo/normal maps (e.g. Voss/Grunt)
 * - Full cache reuse & clean GPU resource disposal
 */

export type CharacterSurfacePack = 'kevlar' | 'gunmetal' | 'obsidian_gold' | 'koda_fur';

export interface CharacterRoleVisualProfile {
  roleKey: string;
  pack: CharacterSurfacePack;
  factionTintHex: number;
  emissiveHex: number;
  emissiveIntensity: number;
  rimWarmHex: number;
  rimCoolHex: number;
  rimStrength: number;
  clearcoat: number;
  clearcoatRoughness: number;
  sheen: number;
  sheenRoughness: number;
  sheenColorHex: number;
  reflectivity: number;
  envMapIntensity: number;
  roughnessMin: number;
  roughnessMax: number;
  metalnessCap: number;
  normalScale: number;
  repeat: number;
  preserveEmbeddedColor: boolean;
}

export interface ProceduralPbrPack {
  pack: CharacterSurfacePack;
  resolution: 512 | 1024;
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
}

export interface EnhanceCharacterOptions {
  preset?: GraphicsQualityPreset;
  maxAnisotropy?: number;
  preserveEmbeddedAlbedo?: boolean;
  skipPhysicalUpgrade?: boolean;
}

export interface EnhanceCharacterReport {
  roleKey: string;
  pack: CharacterSurfacePack;
  resolution: 512 | 1024;
  upgradedMaterials: number;
  physicalMaterialCount: number;
  embeddedMapsPreserved: number;
  proceduralMapsApplied: number;
  rimShaderApplied: number;
  anisotropyApplied: number;
}

export function getProceduralPbrResolution(preset: GraphicsQualityPreset = 'high'): 512 | 1024 {
  if (preset === 'ultra_legend' || preset === 'ultra' || preset === 'high') {
    return 1024;
  }
  return 512;
}

export function isPhysicalMaterialPreset(preset: GraphicsQualityPreset = 'high'): boolean {
  return preset === 'ultra_legend' || preset === 'ultra' || preset === 'high';
}

export function computeCharacterClarityDpr(
  preset: GraphicsQualityPreset,
  rawDevicePixelRatio: number,
  isSoftwareGl = false,
): number {
  if (isSoftwareGl) return 1.0;
  const dpr = Number.isFinite(rawDevicePixelRatio) && rawDevicePixelRatio > 0 ? rawDevicePixelRatio : 1.0;
  switch (preset) {
    case 'ultra_legend':
    case 'ultra':
      return Math.round(Math.min(dpr, 2.0) * 100) / 100;
    case 'high':
      return Math.round(Math.min(dpr, 1.75) * 100) / 100;
    case 'balanced':
      return Math.round(Math.min(dpr, 1.35) * 100) / 100;
    case 'performance':
    default:
      return Math.round(Math.min(dpr, 1.0) * 100) / 100;
  }
}

export const CHARACTER_ROLE_VISUAL_PROFILES: Record<string, CharacterRoleVisualProfile> = {
  hero: {
    roleKey: 'hero',
    pack: 'kevlar',
    factionTintHex: 0x4b5563, // Heroic slate-titanium
    emissiveHex: 0x0ea5e9, // Subtle cyan optic/visor accent
    emissiveIntensity: 0.22,
    rimWarmHex: 0xffd28a,
    rimCoolHex: 0x67e8f9,
    rimStrength: 0.42,
    clearcoat: 0.45,
    clearcoatRoughness: 0.22,
    sheen: 0.22,
    sheenRoughness: 0.75,
    sheenColorHex: 0x94a3b8,
    reflectivity: 0.85,
    envMapIntensity: 1.55,
    roughnessMin: 0.28,
    roughnessMax: 0.74,
    metalnessCap: 0.82,
    normalScale: 0.65,
    repeat: 3,
    preserveEmbeddedColor: true,
  },
  companion_koda: {
    roleKey: 'companion_koda',
    pack: 'koda_fur',
    factionTintHex: 0xc28f5c, // Warm German Shepherd coat
    emissiveHex: 0x000000,
    emissiveIntensity: 0.0,
    rimWarmHex: 0xffe0a3,
    rimCoolHex: 0x93c5fd,
    rimStrength: 0.36,
    clearcoat: 0.0,
    clearcoatRoughness: 0.8,
    sheen: 0.58,
    sheenRoughness: 0.6,
    sheenColorHex: 0xd9a86c,
    reflectivity: 0.35,
    envMapIntensity: 1.15,
    roughnessMin: 0.64,
    roughnessMax: 0.92,
    metalnessCap: 0.08,
    normalScale: 0.72,
    repeat: 4,
    preserveEmbeddedColor: true,
  },
  squad_voss: {
    roleKey: 'squad_voss',
    pack: 'kevlar',
    factionTintHex: 0x3b6e94, // Allied tactical cool-blue
    emissiveHex: 0x38bdf8,
    emissiveIntensity: 0.2,
    rimWarmHex: 0xffd599,
    rimCoolHex: 0x7dd3fc,
    rimStrength: 0.38,
    clearcoat: 0.42,
    clearcoatRoughness: 0.24,
    sheen: 0.22,
    sheenRoughness: 0.75,
    sheenColorHex: 0x93c5fd,
    reflectivity: 0.82,
    envMapIntensity: 1.45,
    roughnessMin: 0.28,
    roughnessMax: 0.74,
    metalnessCap: 0.78,
    normalScale: 0.65,
    repeat: 3,
    preserveEmbeddedColor: true,
  },
  squad_mira: {
    roleKey: 'squad_mira',
    pack: 'kevlar',
    factionTintHex: 0x3d735c, // Allied emerald-recon
    emissiveHex: 0x10b981,
    emissiveIntensity: 0.18,
    rimWarmHex: 0xffe4b5,
    rimCoolHex: 0x6ee7b7,
    rimStrength: 0.38,
    clearcoat: 0.38,
    clearcoatRoughness: 0.26,
    sheen: 0.24,
    sheenRoughness: 0.74,
    sheenColorHex: 0x6ee7b7,
    reflectivity: 0.8,
    envMapIntensity: 1.4,
    roughnessMin: 0.28,
    roughnessMax: 0.76,
    metalnessCap: 0.76,
    normalScale: 0.65,
    repeat: 3,
    preserveEmbeddedColor: true,
  },
  squad_tariq: {
    roleKey: 'squad_tariq',
    pack: 'kevlar',
    factionTintHex: 0x5c6b78, // Allied steel-blue marksman
    emissiveHex: 0x60a5fa,
    emissiveIntensity: 0.18,
    rimWarmHex: 0xffd8a8,
    rimCoolHex: 0x93c5fd,
    rimStrength: 0.38,
    clearcoat: 0.4,
    clearcoatRoughness: 0.25,
    sheen: 0.22,
    sheenRoughness: 0.75,
    sheenColorHex: 0xbfdbfe,
    reflectivity: 0.82,
    envMapIntensity: 1.42,
    roughnessMin: 0.28,
    roughnessMax: 0.75,
    metalnessCap: 0.8,
    normalScale: 0.65,
    repeat: 3,
    preserveEmbeddedColor: true,
  },
  enemy_grunt: {
    roleKey: 'enemy_grunt',
    pack: 'kevlar',
    factionTintHex: 0x6e2b31, // Hostile crimson-gunmetal
    emissiveHex: 0xdc2626,
    emissiveIntensity: 0.28,
    rimWarmHex: 0xff8a65,
    rimCoolHex: 0xf87171,
    rimStrength: 0.44,
    clearcoat: 0.42,
    clearcoatRoughness: 0.24,
    sheen: 0.2,
    sheenRoughness: 0.76,
    sheenColorHex: 0xfca5a5,
    reflectivity: 0.82,
    envMapIntensity: 1.45,
    roughnessMin: 0.28,
    roughnessMax: 0.72,
    metalnessCap: 0.82,
    normalScale: 0.65,
    repeat: 3,
    preserveEmbeddedColor: false,
  },
  enemy_heavy: {
    roleKey: 'enemy_heavy',
    pack: 'gunmetal',
    factionTintHex: 0x471f24, // Heavy charcoal-red armored
    emissiveHex: 0xef4444,
    emissiveIntensity: 0.35,
    rimWarmHex: 0xff9b71,
    rimCoolHex: 0xf43f5e,
    rimStrength: 0.48,
    clearcoat: 0.52,
    clearcoatRoughness: 0.2,
    sheen: 0.14,
    sheenRoughness: 0.7,
    sheenColorHex: 0xfda4af,
    reflectivity: 0.9,
    envMapIntensity: 1.58,
    roughnessMin: 0.25,
    roughnessMax: 0.62,
    metalnessCap: 0.85,
    normalScale: 0.7,
    repeat: 3,
    preserveEmbeddedColor: false,
  },
  boss_vane: {
    roleKey: 'boss_vane',
    pack: 'obsidian_gold',
    factionTintHex: 0x26141a, // Sovereign obsidian
    emissiveHex: 0xd97706, // Gold/crimson core glow
    emissiveIntensity: 1.8,
    rimWarmHex: 0xfbbf24,
    rimCoolHex: 0xf43f5e,
    rimStrength: 0.58,
    clearcoat: 0.62,
    clearcoatRoughness: 0.16,
    sheen: 0.18,
    sheenRoughness: 0.55,
    sheenColorHex: 0xfde68a,
    reflectivity: 0.95,
    envMapIntensity: 1.65,
    roughnessMin: 0.25,
    roughnessMax: 0.56,
    metalnessCap: 0.85,
    normalScale: 0.78,
    repeat: 3,
    preserveEmbeddedColor: false,
  },
};

export function resolveCharacterVisualProfile(characterKey: string): CharacterRoleVisualProfile {
  const k = characterKey.toLowerCase();
  if (CHARACTER_ROLE_VISUAL_PROFILES[k]) return CHARACTER_ROLE_VISUAL_PROFILES[k];
  if (k === 'kaelen') return CHARACTER_ROLE_VISUAL_PROFILES.hero;
  if (k === 'koda') return CHARACTER_ROLE_VISUAL_PROFILES.companion_koda;
  if (k === 'viper') return CHARACTER_ROLE_VISUAL_PROFILES.squad_voss;
  if (k === 'mira') return CHARACTER_ROLE_VISUAL_PROFILES.squad_mira;
  if (k === 'viktor') return CHARACTER_ROLE_VISUAL_PROFILES.squad_tariq;
  if (k === 'iron_directorate' || k === 'obsidian_syndicate') {
    return CHARACTER_ROLE_VISUAL_PROFILES.enemy_grunt;
  }
  if (k === 'ash_marauders') return CHARACTER_ROLE_VISUAL_PROFILES.enemy_heavy;
  return CHARACTER_ROLE_VISUAL_PROFILES.hero;
}

const _pbrPackCache = new Map<string, ProceduralPbrPack>();

function packCacheKey(pack: CharacterSurfacePack, resolution: 512 | 1024): string {
  return `${pack}:${resolution}`;
}

function buildNormalAndRoughnessCanvases(
  pack: CharacterSurfacePack,
  resolution: 512 | 1024,
): { normalCanvas: HTMLCanvasElement; roughCanvas: HTMLCanvasElement } | null {
  if (typeof document === 'undefined') return null;
  const normalCanvas = document.createElement('canvas');
  normalCanvas.width = resolution;
  normalCanvas.height = resolution;
  const nCtx = normalCanvas.getContext('2d');

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = resolution;
  roughCanvas.height = resolution;
  const rCtx = roughCanvas.getContext('2d');

  if (!nCtx || !rCtx) return null;

  // Neutral tangent-space normal base (128, 128, 255)
  nCtx.fillStyle = 'rgb(128, 128, 255)';
  nCtx.fillRect(0, 0, resolution, resolution);

  if (pack === 'kevlar') {
    // Matte ballistic weave (0.72 => ~184) with semi-gloss plate bevels (0.28 => ~72)
    rCtx.fillStyle = 'rgb(184, 184, 184)';
    rCtx.fillRect(0, 0, resolution, resolution);
    const step = resolution === 1024 ? 16 : 10;
    for (let y = 0; y < resolution; y += step) {
      const offset = ((y / step) % 2) * (step / 2);
      for (let x = -step; x < resolution + step; x += step) {
        // Hexagonal Kevlar weave micro-normal highlight
        nCtx.fillStyle = 'rgb(154, 114, 248)';
        nCtx.fillRect(x + offset, y, step / 2 - 1, step / 2 - 1);
        nCtx.fillStyle = 'rgb(104, 146, 248)';
        nCtx.fillRect(x + offset + step / 2, y + step / 2, step / 2 - 1, step / 2 - 1);
        // Subtle weave roughness contrast
        rCtx.fillStyle = 'rgb(168, 168, 168)';
        rCtx.fillRect(x + offset, y, step / 2 - 1, step / 2 - 1);
      }
    }
    // Micro-panel seams & edge-wear specular bevels
    const seamStep = resolution / 4;
    nCtx.strokeStyle = 'rgb(96, 96, 245)';
    nCtx.lineWidth = resolution === 1024 ? 3 : 2;
    rCtx.strokeStyle = 'rgb(74, 74, 74)';
    rCtx.lineWidth = resolution === 1024 ? 4 : 2;
    for (let i = 0; i <= 4; i++) {
      const p = i * seamStep;
      nCtx.beginPath();
      nCtx.moveTo(p, 0);
      nCtx.lineTo(p, resolution);
      nCtx.stroke();
      nCtx.beginPath();
      nCtx.moveTo(0, p);
      nCtx.lineTo(resolution, p);
      nCtx.stroke();

      rCtx.beginPath();
      rCtx.moveTo(p, 0);
      rCtx.lineTo(p, resolution);
      rCtx.stroke();
    }
  } else if (pack === 'gunmetal') {
    // Directional brushed metal (0.24 - 0.38 => 61..97)
    rCtx.fillStyle = 'rgb(82, 82, 82)';
    rCtx.fillRect(0, 0, resolution, resolution);
    const lines = resolution === 1024 ? 900 : 450;
    for (let i = 0; i < lines; i++) {
      const y = (i * 37) % resolution;
      const shade = 112 + ((i * 19) % 34);
      nCtx.fillStyle = `rgb(${shade}, 128, 252)`;
      nCtx.fillRect(0, y, resolution, 1);
      const rVal = 60 + ((i * 17) % 38);
      rCtx.fillStyle = `rgb(${rVal}, ${rVal}, ${rVal})`;
      rCtx.fillRect(0, y, resolution, 2);
    }
  } else if (pack === 'obsidian_gold') {
    // Etched sovereign obsidian plates with sharp metallic trim bevels
    rCtx.fillStyle = 'rgb(96, 96, 96)';
    rCtx.fillRect(0, 0, resolution, resolution);
    const cell = resolution / 8;
    nCtx.strokeStyle = 'rgb(180, 152, 240)';
    nCtx.lineWidth = resolution === 1024 ? 4 : 2;
    rCtx.strokeStyle = 'rgb(52, 52, 52)';
    rCtx.lineWidth = resolution === 1024 ? 5 : 3;
    for (let i = -resolution; i < resolution * 2; i += cell) {
      nCtx.beginPath();
      nCtx.moveTo(i, 0);
      nCtx.lineTo(i + resolution, resolution);
      nCtx.stroke();

      rCtx.beginPath();
      rCtx.moveTo(i, 0);
      rCtx.lineTo(i + resolution, resolution);
      rCtx.stroke();
    }
  } else {
    // Koda directional multi-strand canine fur normal + roughness maps
    rCtx.fillStyle = 'rgb(196, 196, 196)';
    rCtx.fillRect(0, 0, resolution, resolution);
    const strands = resolution === 1024 ? 2200 : 1100;
    for (let i = 0; i < strands; i++) {
      const x = (i * 73) % resolution;
      const y = (i * 41) % resolution;
      const len = 10 + (i % 14);
      const dx = ((i % 7) - 3) * 0.9;
      nCtx.strokeStyle = i % 2 === 0 ? 'rgb(166, 118, 242)' : 'rgb(94, 146, 242)';
      nCtx.lineWidth = resolution === 1024 ? 2 : 1.5;
      nCtx.beginPath();
      nCtx.moveTo(x, y);
      nCtx.lineTo(x + dx, y + len);
      nCtx.stroke();

      const rVal = 158 + ((i * 23) % 58);
      rCtx.strokeStyle = `rgb(${rVal}, ${rVal}, ${rVal})`;
      rCtx.beginPath();
      rCtx.moveTo(x, y);
      rCtx.lineTo(x + dx, y + len);
      rCtx.stroke();
    }
  }

  return { normalCanvas, roughCanvas };
}

export function getOrCreateProceduralPbrPack(
  pack: CharacterSurfacePack,
  resolution: 512 | 1024,
  repeat = 3,
  maxAnisotropy = 16,
): ProceduralPbrPack | null {
  const key = packCacheKey(pack, resolution);
  const cached = _pbrPackCache.get(key);
  if (cached) return cached;

  const canvases = buildNormalAndRoughnessCanvases(pack, resolution);
  if (!canvases) return null;

  const configureMap = (canvas: HTMLCanvasElement): THREE.CanvasTexture => {
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.NoColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeat, repeat);
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.generateMipmaps = true;
    tex.anisotropy = Math.max(1, Math.min(16, Math.floor(maxAnisotropy || 1)));
    tex.userData = { ...(tex.userData ?? {}), sharedCached: true, proceduralPbrPack: pack };
    tex.needsUpdate = true;
    return tex;
  };

  const entry: ProceduralPbrPack = {
    pack,
    resolution,
    normalMap: configureMap(canvases.normalCanvas),
    roughnessMap: configureMap(canvases.roughCanvas),
  };
  _pbrPackCache.set(key, entry);
  return entry;
}

export function getProceduralPbrCacheSize(): number {
  return _pbrPackCache.size;
}

export function disposeCharacterVisualEnhancerCache(): void {
  for (const entry of _pbrPackCache.values()) {
    try {
      entry.normalMap.dispose();
      entry.roughnessMap.dispose();
    } catch {
      // Safe GPU cleanup during context loss or teardown
    }
  }
  _pbrPackCache.clear();
}

export const disposeCharacterVisualCache = disposeCharacterVisualEnhancerCache;

export function hardenTextureSharpness(
  texture: THREE.Texture | null | undefined,
  isColorMap: boolean,
  maxAnisotropy = 16,
): void {
  if (!texture) return;
  texture.colorSpace = isColorMap ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = Math.max(1, Math.min(16, Math.floor(maxAnisotropy || 1)));
  texture.needsUpdate = true;
}

/**
 * WebGL2-safe, skinning-compatible Fresnel rim-light + gentle midtone micro-contrast shader
 * injected via onBeforeCompile with a stable customProgramCacheKey.
 */
export function applyFresnelRimShader(
  material: THREE.MeshStandardMaterial | THREE.MeshPhysicalMaterial,
  profile: CharacterRoleVisualProfile,
): void {
  const cacheKey = `toi_char_rim_v1_${profile.pack}_${profile.roleKey}`;
  const warmColor = new THREE.Color(profile.rimWarmHex);
  const coolColor = new THREE.Color(profile.rimCoolHex);
  const strength = profile.rimStrength;

  material.customProgramCacheKey = () => cacheKey;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uToiRimWarm = { value: warmColor };
    shader.uniforms.uToiRimCool = { value: coolColor };
    shader.uniforms.uToiRimStrength = { value: strength };

    shader.fragmentShader = `
      uniform vec3 uToiRimWarm;
      uniform vec3 uToiRimCool;
      uniform float uToiRimStrength;
      ${shader.fragmentShader}
    `.replace(
      '#include <opaque_fragment>',
      `
      // Linear HDR injection BEFORE <opaque_fragment>, <tonemapping_fragment>, <colorspace_fragment>, and <fog_fragment>
      vec3 toiN = normalize(normal);
      vec3 toiV = normalize(vViewPosition);
      float toiFresnel = pow(1.0 - clamp(dot(toiN, toiV), 0.0, 1.0), 3.2);
      float toiSkyFactor = clamp(toiN.y * 0.5 + 0.5, 0.0, 1.0);
      vec3 toiRimColor = mix(uToiRimWarm, uToiRimCool, toiSkyFactor);
      // Gentle linear-space shadow/midtone micro-contrast lift avoids crushing dark Kevlar armor
      vec3 toiLifted = mix(outgoingLight, sqrt(max(outgoingLight, vec3(0.0))), 0.06);
      outgoingLight = toiLifted + toiRimColor * (toiFresnel * uToiRimStrength);
      #include <opaque_fragment>
      `,
    );
  };
  material.userData.toiRimEnhanced = true;
  material.needsUpdate = true;
}

function upgradeToPhysicalMaterial(
  src: THREE.MeshStandardMaterial,
  profile: CharacterRoleVisualProfile,
): THREE.MeshPhysicalMaterial {
  const phys = new THREE.MeshPhysicalMaterial();
  phys.name = src.name;
  phys.color.copy(src.color);
  phys.map = src.map;
  phys.normalMap = src.normalMap;
  if (src.normalScale) phys.normalScale.copy(src.normalScale);
  phys.roughness = src.roughness;
  phys.roughnessMap = src.roughnessMap;
  phys.metalness = src.metalness;
  phys.metalnessMap = src.metalnessMap;
  phys.aoMap = src.aoMap;
  phys.aoMapIntensity = src.aoMapIntensity;
  phys.emissive.copy(src.emissive);
  phys.emissiveMap = src.emissiveMap;
  phys.emissiveIntensity = src.emissiveIntensity;
  phys.alphaMap = src.alphaMap;
  phys.alphaTest = src.alphaTest;
  phys.transparent = src.transparent;
  phys.opacity = src.opacity;
  phys.side = src.side;
  phys.vertexColors = src.vertexColors;
  phys.depthWrite = src.depthWrite;
  phys.depthTest = src.depthTest;

  // Apply physical clearcoat / sheen realism based on surface pack
  phys.clearcoat = profile.clearcoat;
  phys.clearcoatRoughness = profile.clearcoatRoughness;
  phys.sheen = profile.sheen;
  phys.sheenRoughness = profile.sheenRoughness;
  phys.sheenColor = new THREE.Color(profile.sheenColorHex);
  phys.reflectivity = profile.reflectivity;
  phys.envMapIntensity = profile.envMapIntensity;
  phys.userData = { ...src.userData, toiPhysicalEnhanced: true };
  return phys;
}

/**
 * Enhances all materials across a character or Koda GLB subtree with:
 * - Procedural 2x Normal/Roughness maps (never overwriting embedded GLB maps)
 * - MeshPhysicalMaterial clearcoat/sheen/reflectivity upgrade on High/Ultra/Ultra Legend
 * - Fresnel rim-light + micro-contrast GLSL shader
 * - Max hardware anisotropy + trilinear sharpening
 * - Clean faction tint & emissive accent differentiation
 */
export function enhanceCharacterMaterials(
  root: THREE.Object3D,
  characterKey: string,
  options: EnhanceCharacterOptions = {},
): EnhanceCharacterReport {
  const preset: GraphicsQualityPreset = options.preset ?? 'high';
  const resolution = getProceduralPbrResolution(preset);
  const usePhysical = !options.skipPhysicalUpgrade && isPhysicalMaterialPreset(preset);
  const maxAniso = Math.max(1, Math.min(16, Math.floor(options.maxAnisotropy ?? 16)));
  const profile = resolveCharacterVisualProfile(characterKey);
  const tint = new THREE.Color(profile.factionTintHex);

  const pbrPack = getOrCreateProceduralPbrPack(profile.pack, resolution, profile.repeat, maxAniso);

  const report: EnhanceCharacterReport = {
    roleKey: profile.roleKey,
    pack: profile.pack,
    resolution,
    upgradedMaterials: 0,
    physicalMaterialCount: 0,
    embeddedMapsPreserved: 0,
    proceduralMapsApplied: 0,
    rimShaderApplied: 0,
    anisotropyApplied: maxAniso,
  };

  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh || !mesh.material) return;
    mesh.frustumCulled = false;

    const srcMats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const nextMats = srcMats.map((rawMat) => {
      if (!rawMat) return rawMat;
      const isStd = (rawMat as THREE.MeshStandardMaterial).isMeshStandardMaterial;
      if (!isStd) return rawMat;

      const stdClone = rawMat.clone() as THREE.MeshStandardMaterial;
      const mat: THREE.MeshStandardMaterial | THREE.MeshPhysicalMaterial = usePhysical
        ? upgradeToPhysicalMaterial(stdClone, profile)
        : stdClone;

      if (usePhysical) {
        stdClone.dispose();
        report.physicalMaterialCount += 1;
      }

      // 1) Preserve & sharpen existing embedded maps
      if (mat.map) {
        hardenTextureSharpness(mat.map, true, maxAniso);
        report.embeddedMapsPreserved += 1;
      }
      if (mat.emissiveMap) {
        hardenTextureSharpness(mat.emissiveMap, true, maxAniso);
        report.embeddedMapsPreserved += 1;
      }
      if (mat.normalMap) {
        hardenTextureSharpness(mat.normalMap, false, maxAniso);
        report.embeddedMapsPreserved += 1;
      } else if (pbrPack) {
        mat.normalMap = pbrPack.normalMap;
        mat.normalScale?.set(profile.normalScale, profile.normalScale);
        report.proceduralMapsApplied += 1;
      }

      if (mat.roughnessMap) {
        hardenTextureSharpness(mat.roughnessMap, false, maxAniso);
        report.embeddedMapsPreserved += 1;
      } else if (pbrPack) {
        mat.roughnessMap = pbrPack.roughnessMap;
        report.proceduralMapsApplied += 1;
      }
      if (mat.metalnessMap) hardenTextureSharpness(mat.metalnessMap, false, maxAniso);
      if (mat.aoMap) hardenTextureSharpness(mat.aoMap, false, maxAniso);

      // 2) Calibrate roughness/metalness/envMapIntensity & faction differentiation
      const hasEmbedded = Boolean(mat.map) && (options.preserveEmbeddedAlbedo ?? profile.preserveEmbeddedColor);
      if (!hasEmbedded && mat.color) {
        mat.color.lerp(tint, profile.pack === 'koda_fur' ? 0.35 : 0.58);
      } else if (mat.color && !profile.preserveEmbeddedColor) {
        mat.color.lerp(tint, 0.48);
      }

      if (typeof mat.roughness === 'number') {
        mat.roughness = Math.max(profile.roughnessMin, Math.min(profile.roughnessMax, mat.roughness));
      }
      if (typeof mat.metalness === 'number') {
        mat.metalness = Math.max(0, Math.min(profile.metalnessCap, mat.metalness));
      }
      mat.envMapIntensity = Math.max(1.15, profile.envMapIntensity);

      if (profile.emissiveIntensity > 0 && mat.emissive) {
        mat.emissive.setHex(profile.emissiveHex);
        mat.emissiveIntensity = profile.emissiveIntensity;
      }

      // 3) Lightweight Fresnel rim + cavity micro-contrast shader
      applyFresnelRimShader(mat, profile);
      report.rimShaderApplied += 1;
      report.upgradedMaterials += 1;
      return mat;
    });

    mesh.material = Array.isArray(mesh.material) ? nextMats : nextMats[0];
  });

  return report;
}

/**
 * Generates a high-dynamic-range procedural golden-hour sky + sun lobe + cool zenith fill
 * PMREM environment texture so character armor & visors reflect realistic light from frame 1.
 */
export function createProceduralGoldenHourEnvMap(
  renderer: THREE.WebGLRenderer,
): THREE.Texture | null {
  try {
    const pmrem = new THREE.PMREMGenerator(renderer);
    pmrem.compileEquirectangularShader();

    const envScene = new THREE.Scene();
    const skyGeo = new THREE.SphereGeometry(20, 24, 16);
    const skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          float h = clamp(vDir.y * 0.5 + 0.5, 0.0, 1.0);
          vec3 ground = vec3(0.18, 0.14, 0.11);
          vec3 horizon = vec3(1.15, 0.72, 0.42);
          vec3 zenith = vec3(0.28, 0.48, 0.88);
          vec3 col = h < 0.5
            ? mix(ground, horizon, smoothstep(0.2, 0.5, h))
            : mix(horizon, zenith, smoothstep(0.5, 0.95, h));
          vec3 sunDir = normalize(vec3(0.6, 0.36, 0.7));
          float sun = pow(max(dot(vDir, sunDir), 0.0), 48.0);
          col += vec3(3.2, 2.5, 1.7) * sun;
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    envScene.add(new THREE.Mesh(skyGeo, skyMat));

    const rt = pmrem.fromScene(envScene, 0.04);
    skyGeo.dispose();
    skyMat.dispose();
    pmrem.dispose();
    return rt.texture;
  } catch {
    return null;
  }
}

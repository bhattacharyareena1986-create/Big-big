import * as THREE from 'three';
import { WATER_LEVEL, groundHeightAt } from './rules';
import type { ProceduralTextureSet } from './textures';
import { getCachedCanvasTexture } from './textureCache';
import { ensureUv2Attribute } from './shaders';

export interface AlpineTerrainUniforms {
  uTime: { value: number };
  uSnowLine: { value: number };
  uSeasonSnowBoost: { value: number };
  uSunDir: { value: THREE.Vector3 };
  uRainWetness: { value: number };
  uTerrainDetail: { value: number };
}

export interface AlpineTerrainRig {
  terrainMesh: THREE.Mesh;
  terrainMat: THREE.MeshStandardMaterial;
  uniforms: AlpineTerrainUniforms;
  mistGroup: THREE.Group;
  godRayGroup: THREE.Group;
  update: (
    dt: number,
    elapsed: number,
    sunDir: THREE.Vector3,
    dayFactor: number,
    isWinter: boolean,
    rainWetness?: number,
  ) => void;
  dispose: () => void;
}

export const CANONICAL_LANDMARKS: ReadonlyArray<{
  id: string;
  name: string;
  x: number;
  z: number;
  safeRadius: number;
}> = [
  { id: 'ashen_clearing', name: 'Ashen Clearing', x: 0, z: 0, safeRadius: 18 },
  { id: 'kravna_hollow', name: 'Kravna Hollow', x: -46, z: -28, safeRadius: 16 },
  { id: 'mistfall_river', name: 'Mistfall River & Dock', x: 24, z: -36, safeRadius: 16 },
  { id: 'fuel_depot', name: 'Fuel Depot K-7', x: 56, z: 18, safeRadius: 16 },
  { id: 'bastion_black', name: 'Bastion Black', x: -12, z: -76, safeRadius: 18 },
  { id: 'ridge_helipad', name: 'Ridge Helipad', x: 48, z: -64, safeRadius: 15 },
  { id: 'immortal_crypt', name: 'The Immortal Crypt', x: -64, z: 44, safeRadius: 16 },
];

/**
 * Canonical terrain elevation query guaranteed to match the rendered mesh and gameplay collision.
 */
export function getTerrainHeightAt(x: number, z: number): number {
  return groundHeightAt(x, z);
}

/**
 * Finite-difference surface normal matching the sculpted alpine terrain heightfield.
 */
export function getTerrainNormalAt(x: number, z: number, sampleStep = 0.5): THREE.Vector3 {
  const hL = groundHeightAt(x - sampleStep, z);
  const hR = groundHeightAt(x + sampleStep, z);
  const hD = groundHeightAt(x, z - sampleStep);
  const hU = groundHeightAt(x, z + sampleStep);
  return new THREE.Vector3(hL - hR, 2 * sampleStep, hD - hU).normalize();
}

/**
 * Returns true if world coordinate (x, z) lies within a protected playable landmark or navigable corridor.
 */
export function isPlayableRoute(x: number, z: number): boolean {
  for (const lm of CANONICAL_LANDMARKS) {
    const dx = x - lm.x;
    const dz = z - lm.z;
    if (dx * dx + dz * dz <= lm.safeRadius * lm.safeRadius) {
      return true;
    }
  }
  const n = getTerrainNormalAt(x, z);
  const r = Math.hypot(x, z);
  return r <= 98 && n.y >= 0.72 && groundHeightAt(x, z) < 9.5;
}

export interface FiveBiomeTerrainWeights {
  forestSoil: number;
  alpineGrass: number;
  stratifiedRock: number;
  wetRiverbank: number;
  snowPeaks: number;
}

/**
 * Pure 5-biome elevation, slope, and canopy-aware weight evaluator matching the GPU
 * triplanar PBR terrain shader:
 *   1. Dark Alpine Forest Soil
 *   2. Alpine Grass
 *   3. Stratified Mountain Rock
 *   4. Wet Riverbank
 *   5. Snow-Dusted Mountain Peaks
 */
export function computeFiveBiomeTerrainWeights(
  elevation: number,
  normalY: number,
  forestCanopyFactor = 0.5,
  snowLine = 9.2,
): FiveBiomeTerrainWeights {
  const safeNy = Math.max(0, Math.min(1, normalY));
  const canopy = Math.max(0, Math.min(1, forestCanopyFactor));
  const stratifiedRock = Math.max(0, Math.min(1, (0.83 - safeNy) / 0.25));
  const wetRiverbank =
    Math.max(0, Math.min(1, (WATER_LEVEL + 1.35 - elevation) / 1.65)) * (1 - stratifiedRock * 0.7);
  const snowPeaks =
    Math.max(0, Math.min(1, (elevation - snowLine) / 4.2)) * (0.35 + 0.65 * safeNy);
  const vegetatable = Math.max(0, 1 - Math.min(1, stratifiedRock + wetRiverbank + snowPeaks));
  // Higher canopy / shaded woodland elevation leans toward Dark Alpine Forest Soil; open sunlit meadows lean Alpine Grass
  const soilBias = Math.max(0.12, Math.min(0.88, canopy * 0.72 + Math.max(0, Math.min(1, (elevation - 1.2) / 7.5)) * 0.28));
  const forestSoil = vegetatable * soilBias;
  const alpineGrass = vegetatable * (1 - soilBias);
  const sum = forestSoil + alpineGrass + stratifiedRock + wetRiverbank + snowPeaks || 1;
  return {
    forestSoil: forestSoil / sum,
    alpineGrass: alpineGrass / sum,
    stratifiedRock: stratifiedRock / sum,
    wetRiverbank: wetRiverbank / sum,
    snowPeaks: snowPeaks / sum,
  };
}

/**
 * Computes pure 4-layer elevation & slope weights for alpine terrain material blending
 * (unit-testable legacy reference matching the GPU fragment shader).
 */
export function computeAlpineTerrainLayerWeights(
  elevation: number,
  normalY: number,
  snowLine = 9.2,
): { cliffRock: number; valleyMud: number; alpineMoss: number; mountainSnow: number } {
  const safeNy = Math.max(0, Math.min(1, normalY));
  const cliffRock = Math.max(0, Math.min(1, (0.82 - safeNy) / 0.24));
  const valleyMud = Math.max(0, Math.min(1, (WATER_LEVEL + 1.35 - elevation) / 1.65)) * (1 - cliffRock * 0.7);
  const mountainSnow = Math.max(0, Math.min(1, (elevation - snowLine) / 4.2)) * (0.35 + 0.65 * safeNy);
  const remaining = Math.max(0, 1 - Math.min(1, cliffRock + valleyMud + mountainSnow));
  const sum = cliffRock + valleyMud + remaining + mountainSnow || 1;
  return {
    cliffRock: cliffRock / sum,
    valleyMud: valleyMud / sum,
    alpineMoss: remaining / sum,
    mountainSnow: mountainSnow / sum,
  };
}

/**
 * Pure reference for Mistfall River wet mud puddles & rain sheen roughness (drops to 0.08 in standing puddles).
 */
export function computeTerrainPuddleRoughness(
  baseRoughness: number,
  elevation: number,
  puddleNoise: number,
  rainWetness = 0,
): number {
  const riverBand = Math.max(0, Math.min(1, (WATER_LEVEL + 1.45 - elevation) / 1.55));
  const puddleMask = Math.max(0, Math.min(1, (puddleNoise - 0.56) / 0.24));
  const standingWater = Math.max(riverBand * puddleMask, Math.max(0, Math.min(1, rainWetness)) * puddleMask * 0.85);
  const target = baseRoughness * (1 - standingWater) + 0.08 * standingWater;
  return Math.max(0.08, Math.min(0.95, target - Math.max(0, Math.min(1, rainWetness)) * 0.16));
}

function createSoftCloudSpriteTexture(): THREE.CanvasTexture {
  return getCachedCanvasTexture('terrain:cloud_sprite', () => {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 128;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.clearRect(0, 0, 256, 128);
      const puffs = [
        { x: 90, y: 70, rx: 78, ry: 34, a: 0.34 },
        { x: 145, y: 62, rx: 86, ry: 40, a: 0.38 },
        { x: 185, y: 74, rx: 64, ry: 28, a: 0.26 },
        { x: 64, y: 78, rx: 52, ry: 24, a: 0.22 },
      ];
      for (const p of puffs) {
        const grad = ctx.createRadialGradient(p.x, p.y, 4, p.x, p.y, p.rx);
        grad.addColorStop(0, `rgba(235, 244, 252, ${p.a})`);
        grad.addColorStop(0.55, `rgba(218, 232, 245, ${p.a * 0.45})`);
        grad.addColorStop(1, 'rgba(218, 232, 245, 0)');
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.scale(1, p.ry / p.rx);
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(0, 0, p.rx, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  });
}

function createGodRayTexture(): THREE.CanvasTexture {
  return getCachedCanvasTexture('terrain:god_ray', () => {
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 256;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      const grad = ctx.createLinearGradient(0, 0, 0, 256);
      grad.addColorStop(0, 'rgba(255, 234, 185, 0.30)');
      grad.addColorStop(0.45, 'rgba(255, 212, 145, 0.14)');
      grad.addColorStop(1, 'rgba(255, 198, 128, 0.0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 128, 256);

      // Soft horizontal falloff so shaft edges are feathered
      ctx.globalCompositeOperation = 'destination-in';
      const hGrad = ctx.createLinearGradient(0, 0, 128, 0);
      hGrad.addColorStop(0, 'rgba(255,255,255,0)');
      hGrad.addColorStop(0.28, 'rgba(255,255,255,0.9)');
      hGrad.addColorStop(0.5, 'rgba(255,255,255,1)');
      hGrad.addColorStop(0.72, 'rgba(255,255,255,0.9)');
      hGrad.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = hGrad;
      ctx.fillRect(0, 0, 128, 256);
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  });
}

/**
 * Builds the 320m x 320m sculpted alpine terrain with a 4-layer elevation & slope-blended
 * PBR shader (triplanar granite cliffs, reflective Mistfall River wet mud puddles with roughness 0.08,
 * alpine moss/pine-needle floor, crisp wind-swept snow caps), drifting high-altitude mountain mist clouds,
 * and directional sun god-ray shafts.
 */
export function buildAlpineTerrain(
  scene: THREE.Scene,
  textures: ProceduralTextureSet,
  isSoftwareGl = false,
  isMobile = false,
): AlpineTerrainRig {
  const terrainSize = 320;
  const useMobileFastSingleUv = isMobile || isSoftwareGl;
  const segs = isSoftwareGl ? 64 : isMobile ? 72 : 144;
  const terrainGeo = new THREE.PlaneGeometry(terrainSize, terrainSize, segs, segs);
  terrainGeo.rotateX(-Math.PI / 2);

  const posAttr = terrainGeo.attributes.position;
  for (let i = 0; i < posAttr.count; i++) {
    const vx = posAttr.getX(i);
    const vz = posAttr.getZ(i);
    posAttr.setY(i, groundHeightAt(vx, vz));
  }
  terrainGeo.computeVertexNormals();
  ensureUv2Attribute(terrainGeo);

  // Bake subtle AO & biome tint in vertex colors (full 4-layer detail blended dynamically in fragment shader)
  const normAttr = terrainGeo.attributes.normal;
  const colors = new Float32Array(posAttr.count * 3);
  const tmpCol = new THREE.Color();
  for (let i = 0; i < posAttr.count; i++) {
    const vx = posAttr.getX(i);
    const vy = posAttr.getY(i);
    const vz = posAttr.getZ(i);
    const ny = normAttr.getY(i);
    const w = computeAlpineTerrainLayerWeights(vy, ny, 9.2);
    const micro = 0.92 + 0.08 * Math.sin(vx * 0.14) * Math.cos(vz * 0.14);
    tmpCol.setRGB(
      (w.cliffRock * 0.44 + w.valleyMud * 0.62 + w.alpineMoss * 0.84 + w.mountainSnow * 1.0) * micro,
      (w.cliffRock * 0.46 + w.valleyMud * 0.56 + w.alpineMoss * 0.92 + w.mountainSnow * 1.02) * micro,
      (w.cliffRock * 0.50 + w.valleyMud * 0.48 + w.alpineMoss * 0.78 + w.mountainSnow * 1.06) * micro,
    );
    colors[i * 3] = tmpCol.r;
    colors[i * 3 + 1] = tmpCol.g;
    colors[i * 3 + 2] = tmpCol.b;
  }
  terrainGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

  const uniforms: AlpineTerrainUniforms = {
    uTime: { value: 0 },
    uSnowLine: { value: 9.2 },
    uSeasonSnowBoost: { value: 0.0 },
    uSunDir: { value: new THREE.Vector3(-0.62, 0.28, 0.73).normalize() },
    uRainWetness: { value: 0.0 },
    uTerrainDetail: { value: 1.0 },
  };

  const terrainMat = new THREE.MeshStandardMaterial({
    map: textures.terrainAlbedo,
    normalMap: textures.terrainNormal,
    normalScale: new THREE.Vector2(1.35, 1.35),
    roughnessMap: textures.terrainRoughness,
    aoMap: textures.terrainAo,
    aoMapIntensity: 0.64,
    vertexColors: true,
    color: 0xffffff,
    roughness: 0.86,
    metalness: 0.08,
    envMapIntensity: 1.18,
  });

  terrainMat.customProgramCacheKey = () => 'alpine-5biome-triplanar-pbr-v9';
  terrainMat.userData = {
    ...(terrainMat.userData ?? {}),
    alpineTerrainShaderApplied: true,
    alpineTerrainCacheKey: 'alpine-5biome-triplanar-pbr-v9',
  };

  // 5-Biome Elevation + Slope + Triplanar Stratified Cliff Normal/Albedo + Wet Riverbank Puddle PBR Extension
  terrainMat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uniforms.uTime;
    shader.uniforms.uSnowLine = uniforms.uSnowLine;
    shader.uniforms.uSeasonSnowBoost = uniforms.uSeasonSnowBoost;
    shader.uniforms.uSunDir = uniforms.uSunDir;
    shader.uniforms.uRainWetness = uniforms.uRainWetness;
    shader.uniforms.uTerrainDetail = uniforms.uTerrainDetail;

    if (shader.vertexShader.includes('vTerrainWorldPos')) {
      return;
    }

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
         varying vec3 vTerrainWorldPos;
         varying vec3 vTerrainWorldNormal;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
         vTerrainWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
         vTerrainWorldNormal = normalize(mat3(modelMatrix) * objectNormal);`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
         uniform float uSnowLine;
         uniform float uSeasonSnowBoost;
         uniform float uRainWetness;
         uniform float uTerrainDetail;
         uniform vec3 uSunDir;
         varying vec3 vTerrainWorldPos;
         varying vec3 vTerrainWorldNormal;

         float terrainHash(vec2 p) {
           return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
         }
         float terrainNoise(vec2 p) {
           vec2 i = floor(p);
           vec2 f = fract(p);
           f = f * f * (3.0 - 2.0 * f);
           return mix(
             mix(terrainHash(i), terrainHash(i + vec2(1.0, 0.0)), f.x),
             mix(terrainHash(i + vec2(0.0, 1.0)), terrainHash(i + vec2(1.0, 1.0)), f.x),
             f.y
           );
         }
         // True triplanar granite noise sampling across YZ, XZ, and XY planes (zero UV stretching on steep cliffs)
         float triplanarRockNoise(vec3 wp, vec3 wn, float scale) {
           vec3 w = pow(abs(wn), vec3(4.0));
           w /= max(0.001, w.x + w.y + w.z);
           float nx = terrainNoise(wp.zy * scale);
           float ny = terrainNoise(wp.xz * scale);
           float nz = terrainNoise(wp.xy * scale);
           return nx * w.x + ny * w.y + nz * w.z;
         }`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
         float elev = vTerrainWorldPos.y;
         vec3 wn = normalize(vTerrainWorldNormal);
         float ny = clamp(wn.y, 0.0, 1.0);
         // Dual-octave macro variation breaks up repetitive gravel tiling with minimal ALU
         float macroBiomeN = terrainNoise(vTerrainWorldPos.xz * 0.032 + vec2(1.7, -2.3));
         float macroN = terrainNoise(vTerrainWorldPos.xz * 0.085);
         float detailN = uTerrainDetail > 0.25 ? terrainNoise(vTerrainWorldPos.xz * 0.36) : macroN;

         // Biome 3: Stratified Mountain Rock (branch-guarded so flat valley pixels execute ZERO triplanar calls!)
         float cliffMask = smoothstep(0.87, 0.55, ny);
         float ridgePreMask = smoothstep(5.5, 16.0, elev) * smoothstep(0.92, 0.66, ny);
         float rockMask = clamp(max(cliffMask * 0.95, ridgePreMask), 0.0, 0.97);
         float triMacro = macroN;
         vec3 basaltRock = vec3(0.20, 0.22, 0.24);
         if (rockMask > 0.01) {
           triMacro = ${
             useMobileFastSingleUv
               ? 'terrainNoise(vTerrainWorldPos.xz * 0.24)'
               : `uTerrainDetail > 0.35
             ? triplanarRockNoise(vTerrainWorldPos, wn, 0.24)
             : terrainNoise(vec2(vTerrainWorldPos.x + vTerrainWorldPos.z, elev) * 0.28)`
           };
           float ridgeRockBoost = ridgePreMask * (0.45 + 0.55 * triMacro);
           rockMask = clamp(max(cliffMask * 0.95, ridgeRockBoost), 0.0, 0.97);
           float triCrevice = ${
             useMobileFastSingleUv
               ? 'detailN'
               : `uTerrainDetail > 0.35
             ? triplanarRockNoise(vTerrainWorldPos + vec3(0.0, elev * 0.18, 0.0), wn, 0.92)
             : detailN`
           };
           float triMicro = ${
             useMobileFastSingleUv
               ? 'triCrevice'
               : `uTerrainDetail > 0.72
             ? triplanarRockNoise(vTerrainWorldPos, wn, 2.15)
             : triCrevice`
           };
           float strataBand = smoothstep(0.32, 0.78, sin(elev * 1.55 + triMacro * 4.4) * 0.5 + 0.5);
           vec3 basaltDark = vec3(0.085, 0.10, 0.12);
           vec3 graniteMid = vec3(0.24, 0.26, 0.285);
           vec3 weatheredSlate = vec3(0.34, 0.31, 0.275);
           basaltRock = mix(basaltDark, graniteMid, triCrevice * 0.62 + triMicro * 0.38);
           basaltRock = mix(basaltRock, weatheredSlate, strataBand * 0.44);
           basaltRock *= (0.78 + 0.30 * triMicro);
         }

         // Biome 4: Wet Riverbank (branch-guarded shoreline puddles & pebbles; reused in roughnessmap_fragment)
         float riverBand = smoothstep(0.55, -0.95, elev);
         float mudMask = riverBand * (1.0 - rockMask * 0.65);
         float puddleBasin = 0.0;
         if (riverBand > 0.01 || uRainWetness > 0.01) {
           puddleBasin = smoothstep(0.56, 0.78, terrainNoise(vTerrainWorldPos.xz * 0.21 + vec2(3.1, -1.7)));
         }
         float standingPuddle = clamp(max(riverBand * puddleBasin, uRainWetness * puddleBasin * 0.82), 0.0, 1.0) * smoothstep(0.76, 0.94, ny);
         vec3 wetRiverbank = vec3(0.15, 0.12, 0.095);
         if (mudMask > 0.01) {
           float pebbleN = uTerrainDetail > 0.35 ? terrainNoise(vTerrainWorldPos.xz * 1.45) : detailN;
           vec3 wetStone = mix(vec3(0.11, 0.115, 0.12), vec3(0.22, 0.20, 0.17), pebbleN);
           wetRiverbank = mix(vec3(0.15, 0.12, 0.095), wetStone, smoothstep(0.25, 0.82, detailN));
         }

         // Biome 1 (Dark Alpine Forest Soil) vs Biome 2 (Alpine Grass) smooth macro woodland blending
         float woodlandPatch = smoothstep(0.28, 0.74, macroBiomeN * 0.72 + macroN * 0.28);
         float soilElevBias = smoothstep(1.6, 7.2, elev) * 0.35;
         float forestSoilMask = clamp(woodlandPatch * 0.75 + soilElevBias, 0.08, 0.92);
         vec3 pineHumus = mix(vec3(0.13, 0.105, 0.075), vec3(0.21, 0.165, 0.115), detailN);
         vec3 forestSoil = mix(diffuseColor.rgb * vec3(0.68, 0.64, 0.54), pineHumus, 0.46);
         vec3 lushGrassTint = mix(vec3(0.16, 0.27, 0.12), vec3(0.27, 0.35, 0.16), macroN);
         vec3 alpineGrass = mix(diffuseColor.rgb * vec3(0.78, 0.94, 0.68), lushGrassTint, 0.42);
         vec3 vegetatedFloor = mix(alpineGrass, forestSoil, forestSoilMask);

         // Biome 5: Snow-Dusted Mountain Peaks (slope-dependent accumulation + natural rock protrusion)
         float effectiveSnowLine = uSnowLine + 2.4 - uSeasonSnowBoost * 6.8 - macroN * 2.4;
         float ledgeSnow = smoothstep(0.64, 0.88, ny + triMacro * 0.12);
         float summitSnow = smoothstep(effectiveSnowLine + 7.5, effectiveSnowLine + 14.5, elev) * 0.45;
         float snowMask = smoothstep(effectiveSnowLine, effectiveSnowLine + 4.8, elev) * clamp(ledgeSnow + summitSnow, 0.0, 1.0);
         vec3 snowCap = mix(vec3(0.76, 0.84, 0.94), vec3(0.95, 0.97, 1.0), detailN * 0.55 + 0.45);

         vec3 blended = vegetatedFloor;
         blended = mix(blended, wetRiverbank, mudMask * 0.84);
         blended = mix(blended, basaltRock, rockMask);
         // Wet darkening inside reflective puddles & rain-soaked soil
         blended *= mix(1.0, 0.54, standingPuddle * (1.0 - snowMask));
         blended *= mix(1.0, 0.84, uRainWetness * (1.0 - snowMask));
         blended = mix(blended, snowCap, clamp(snowMask, 0.0, 0.92));
         // High-frequency crisp micro-grain detail breaks up close-range tiling (gated by preset detail)
         if (uTerrainDetail > 0.35) {
           float microGrain = terrainNoise(vTerrainWorldPos.xz * 2.85) - 0.5;
           blended *= (1.0 + microGrain * 0.14 * uTerrainDetail);
         }
         diffuseColor.rgb = blended;`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
         // Fast 2-tap stratified granite cliff normal perturbation gated by preset detail (zero cost on flat valley or LOW)
         float cliffNormWeight = smoothstep(0.86, 0.52, ny);
         if (uTerrainDetail > 0.35 && cliffNormWeight > 0.03) {
           vec3 wpN = vTerrainWorldPos;
           float eps = 0.28;
           float hC = ${useMobileFastSingleUv ? 'terrainNoise(wpN.xz * 0.85)' : 'triplanarRockNoise(wpN, wn, 0.85)'};
           float strataGrad = cos(wpN.y * 1.55) * 0.52;
           float hD = terrainNoise(vec2(wpN.x + wpN.z + eps, wpN.y + eps) * 0.85);
           float diffH = (hC - hD) * 0.72;
           vec3 gradWorld = vec3(diffH * wn.z, strataGrad * 0.38 + diffH * 0.45, -diffH * wn.x) * (0.62 * cliffNormWeight * uTerrainDetail);
           vec3 gradView = (viewMatrix * vec4(gradWorld, 0.0)).xyz;
           normal = normalize(normal + gradView);
         }`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
         // Biome-aware roughness reusing standingPuddle, macroBiomeN, riverBand, ny from color_fragment (ZERO extra noise calls!)
         float dampForestPatch = smoothstep(0.42, 0.78, macroBiomeN) * 0.09;
         float wetRockGlint = smoothstep(0.84, 0.54, ny) * (0.34 + uRainWetness * 0.18);
         float riverWetness = riverBand * 0.38;
         float snowSparkle = smoothstep(uSnowLine, uSnowLine + 3.5, elev) * 0.14;
         float baseRough = clamp(roughnessFactor - dampForestPatch - wetRockGlint - riverWetness - snowSparkle - uRainWetness * 0.16, 0.16, 0.95);
         roughnessFactor = mix(baseRough, 0.08, standingPuddle);`,
      )
      .replace(
        '#include <dithering_fragment>',
        `vec3 terrViewVec = cameraPosition - vTerrainWorldPos;
         float terrCamDist = length(terrViewVec);
         vec3 terrViewDir = terrViewVec / max(terrCamDist, 0.001);
         float terrFresnel = pow(1.0 - max(dot(normalize(vTerrainWorldNormal), terrViewDir), 0.0), 3.2);
         float terrSunAlign = max(dot(-terrViewDir, normalize(uSunDir)), 0.0);
         vec3 terrRimTint = mix(vec3(0.45, 0.62, 0.85), vec3(1.0, 0.78, 0.46), pow(terrSunAlign, 2.5));
         gl_FragColor.rgb += terrRimTint * terrFresnel * (0.045 + 0.045 * uTerrainDetail);
         float terrAerial = clamp((terrCamDist - 42.0) / 175.0, 0.0, 0.46);
         vec3 terrHaze = mix(vec3(0.56, 0.68, 0.82), vec3(0.95, 0.76, 0.54), pow(terrSunAlign, 2.0) * 0.55 + 0.18);
         gl_FragColor.rgb = mix(gl_FragColor.rgb, terrHaze, terrAerial * 0.42);
         #include <dithering_fragment>`,
      );
  };

  const terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
  terrainMesh.name = 'alpine_pbr_terrain';
  terrainMesh.receiveShadow = true;
  scene.add(terrainMesh);

  // Drifting high-altitude alpine mountain mist clouds ringing the jagged ridges (1 InstancedMesh = 1 DC)
  const mistGroup = new THREE.Group();
  mistGroup.name = 'alpine_mist_clouds';
  const mistTex = createSoftCloudSpriteTexture();
  const mistMat = new THREE.MeshBasicMaterial({
    map: mistTex,
    color: 0xdce8f4,
    transparent: true,
    opacity: 0.32,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const mistGeo = new THREE.PlaneGeometry(54, 18);
  const mistCount = 12;
  const mistInstanced = new THREE.InstancedMesh(mistGeo, mistMat, mistCount);
  mistInstanced.renderOrder = 2;
  mistInstanced.frustumCulled = false;
  const mistDummy = new THREE.Object3D();
  const mistEntries: Array<{ angle: number; radius: number; baseY: number; speed: number }> = [];
  for (let i = 0; i < mistCount; i++) {
    const angle = (i / mistCount) * Math.PI * 2 + (i % 3) * 0.14;
    const radius = 104 + (i % 3) * 18;
    const baseY = 17 + (i % 4) * 4.5;
    mistDummy.position.set(Math.cos(angle) * radius, baseY, Math.sin(angle) * radius);
    mistDummy.lookAt(0, baseY - 2, 0);
    mistDummy.updateMatrix();
    mistInstanced.setMatrixAt(i, mistDummy.matrix);
    mistEntries.push({ angle, radius, baseY, speed: 0.012 + (i % 3) * 0.005 });
  }
  mistInstanced.instanceMatrix.needsUpdate = true;
  mistGroup.add(mistInstanced);
  scene.add(mistGroup);

  // Volumetric-feeling directional sun god-ray shafts slanting across the mountain basin (1 InstancedMesh = 1 DC)
  const godRayGroup = new THREE.Group();
  godRayGroup.name = 'alpine_sun_god_rays';
  const rayTex = createGodRayTexture();
  const rayMat = new THREE.MeshBasicMaterial({
    map: rayTex,
    color: 0xffd596,
    transparent: true,
    opacity: 0.22,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
  const rayGeo = new THREE.PlaneGeometry(20, 68);
  const rayOffsets: Array<[number, number, number]> = [
    [-32, 24, -18],
    [18, 26, -34],
    [42, 28, -56],
    [-12, 25, -62],
  ];
  const rayInstanced = new THREE.InstancedMesh(rayGeo, rayMat, rayOffsets.length);
  rayInstanced.renderOrder = 3;
  rayInstanced.frustumCulled = false;
  for (let i = 0; i < rayOffsets.length; i++) {
    const [rx, ry, rz] = rayOffsets[i];
    mistDummy.position.set(rx, ry, rz);
    mistDummy.rotation.set(0, 0.55 + i * 0.35, -0.38);
    mistDummy.updateMatrix();
    rayInstanced.setMatrixAt(i, mistDummy.matrix);
  }
  rayInstanced.instanceMatrix.needsUpdate = true;
  godRayGroup.add(rayInstanced);
  scene.add(godRayGroup);

  const update = (
    dt: number,
    elapsed: number,
    sunDir: THREE.Vector3,
    dayFactor: number,
    isWinter: boolean,
    rainWetness = 0,
  ): void => {
    uniforms.uTime.value = elapsed;
    uniforms.uSunDir.value.copy(sunDir);
    uniforms.uSeasonSnowBoost.value = THREE.MathUtils.damp(
      uniforms.uSeasonSnowBoost.value,
      isWinter ? 1.0 : 0.0,
      2.0,
      dt,
    );
    uniforms.uRainWetness.value = THREE.MathUtils.damp(
      uniforms.uRainWetness.value,
      Math.max(0, Math.min(1, rainWetness)),
      1.8,
      dt,
    );

    // Drift alpine mist clouds gently around peaks (1 draw call)
    for (let i = 0; i < mistEntries.length; i++) {
      const entry = mistEntries[i];
      entry.angle += dt * entry.speed;
      const yBob = Math.sin(elapsed * 0.25 + entry.angle * 2) * 1.1;
      mistDummy.position.set(
        Math.cos(entry.angle) * entry.radius,
        entry.baseY + yBob,
        Math.sin(entry.angle) * entry.radius,
      );
      mistDummy.lookAt(0, entry.baseY - 2, 0);
      mistDummy.updateMatrix();
      mistInstanced.setMatrixAt(i, mistDummy.matrix);
    }
    mistInstanced.instanceMatrix.needsUpdate = true;

    // Scale volumetric sun shafts with sun elevation & daylight
    const sunVis = Math.max(0, Math.min(1, sunDir.y * 2.2)) * Math.max(0.15, dayFactor);
    rayMat.opacity = 0.20 * sunVis;
    godRayGroup.visible = sunVis > 0.06;
  };

  const dispose = (): void => {
    terrainGeo.dispose();
    terrainMat.dispose();
    mistGeo.dispose();
    mistMat.dispose();
    rayGeo.dispose();
    rayMat.dispose();
    // mistTex & rayTex are shared via TextureCache and retained across restarts
    void mistTex;
    void rayTex;
    scene.remove(terrainMesh);
    scene.remove(mistGroup);
    scene.remove(godRayGroup);
  };

  return {
    terrainMesh,
    terrainMat,
    uniforms,
    mistGroup,
    godRayGroup,
    update,
    dispose,
  };
}

export function createTerrain(
  scene: THREE.Scene,
  textures: ProceduralTextureSet,
  isSoftwareGl = false,
): AlpineTerrainRig {
  return buildAlpineTerrain(scene, textures, isSoftwareGl);
}

export function disposeTerrain(rig: AlpineTerrainRig | null | undefined): void {
  rig?.dispose();
}

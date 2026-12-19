import * as THREE from 'three';
import forestGroundUrl from '../assets/images/forest_ground_1796210734631.jpg';
import bunkerConcreteUrl from '../assets/images/bunker_concrete_1796210735893.jpg';
import cabinTimberUrl from '../assets/images/cabin_timber_1796210736923.jpg';
import {
  acquireCachedCanvasTexture,
  clearTextureCache as clearBaseTextureCache,
  getCachedCanvasTexture,
  getCachedTextureRefCount,
  getTextureCacheDiagnostics,
  getTextureCacheStats as getBaseTextureCacheStats,
  recordTextureCacheHit,
  recordTextureCacheMiss,
  releaseCachedCanvasTexture,
  type TextureCacheDiagnostics,
  type TextureCacheEntryMetadata,
  type TextureCacheStats as BaseTextureCacheStats,
} from './textureCache';

export {
  acquireCachedCanvasTexture,
  getCachedCanvasTexture,
  getCachedTextureRefCount,
  getTextureCacheDiagnostics,
  releaseCachedCanvasTexture,
  type TextureCacheDiagnostics,
  type TextureCacheEntryMetadata,
};

export interface ProceduralTextureSet {
  terrainAlbedo: THREE.Texture;
  terrainBump: THREE.CanvasTexture;
  terrainNormal: THREE.CanvasTexture;
  terrainRoughness: THREE.CanvasTexture;
  terrainAo: THREE.CanvasTexture;
  concreteAlbedo: THREE.Texture;
  concreteBump: THREE.CanvasTexture;
  concreteNormal: THREE.CanvasTexture;
  concreteRoughness: THREE.CanvasTexture;
  concreteAo: THREE.CanvasTexture;
  woodAlbedo: THREE.Texture;
  woodBump: THREE.CanvasTexture;
  woodNormal: THREE.CanvasTexture;
  woodRoughness: THREE.CanvasTexture;
  woodAo: THREE.CanvasTexture;
  camoAlbedo: THREE.CanvasTexture;
  camoBump: THREE.CanvasTexture;
  camoNormal: THREE.CanvasTexture;
  camoRoughness: THREE.CanvasTexture;
  barkAlbedo: THREE.CanvasTexture;
  barkNormal: THREE.CanvasTexture;
  barkRoughness: THREE.CanvasTexture;
  foliageAlbedo: THREE.CanvasTexture;
  foliageNormal: THREE.CanvasTexture;
  skullMaskAlbedo: THREE.CanvasTexture;
  roadAlbedo: THREE.CanvasTexture;
  roadNormal: THREE.CanvasTexture;
  waterNormal: THREE.CanvasTexture;
  fabricNormal: THREE.CanvasTexture;
  metalRoughness: THREE.CanvasTexture;
  sandbagAlbedo: THREE.CanvasTexture;
  sandbagNormal: THREE.CanvasTexture;
  crateAlbedo: THREE.CanvasTexture;
  crateNormal: THREE.CanvasTexture;
  carbonWeaveAlbedo: THREE.CanvasTexture;
  carbonWeaveNormal: THREE.CanvasTexture;
  hazardStripeAlbedo: THREE.CanvasTexture;
  hexGripNormal: THREE.CanvasTexture;
  kodaFurAlbedo: THREE.CanvasTexture;
  kodaFurNormal: THREE.CanvasTexture;
  kodaFurRoughness: THREE.CanvasTexture;
  contactShadow: THREE.CanvasTexture;
  setAnisotropy: (anisotropy: number) => void;
  dispose: () => void;
}

export interface TextureCacheStats extends BaseTextureCacheStats {
  sharedSetCount: number;
}

const sharedProceduralTextureSets = new Map<
  string,
  { set: ProceduralTextureSet; rawDispose: () => void }
>();

export function getTextureCacheStats(): TextureCacheStats {
  return {
    ...getBaseTextureCacheStats(),
    sharedSetCount: sharedProceduralTextureSets.size,
  };
}

export function clearTextureCache(disposeTextures = false): void {
  clearBaseTextureCache(disposeTextures);
  if (disposeTextures) {
    for (const entry of sharedProceduralTextureSets.values()) {
      entry.rawDispose();
    }
  }
  sharedProceduralTextureSets.clear();
}

function scheduleMicroSlice(fn: () => void): void {
  if (typeof requestAnimationFrame === 'function') {
    requestAnimationFrame(() => fn());
  } else {
    setTimeout(fn, 0);
  }
}

function makeCanvas(size: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  return [c, ctx];
}

function configureCanvasTexture(
  canvas: HTMLCanvasElement,
  isColor: boolean,
  repeatX: number,
  repeatY: number,
  anisotropy: number,
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = Math.max(1, Math.min(16, anisotropy));
  tex.needsUpdate = true;
  return tex;
}

function wrapMod(i: number, period: number): number {
  return ((i % period) + period) % period;
}

function tileableHash2(ix: number, iy: number, period: number, seed: number): number {
  const x = wrapMod(ix, period);
  const y = wrapMod(iy, period);
  let h = (x * 374761393 + y * 668265263 + seed * 1442695041) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = h ^ (h >>> 16);
  return (h >>> 0) / 4294967295;
}

function tileableValueNoise(u: number, v: number, freq: number, seed: number): number {
  const fx = u * freq;
  const fy = v * freq;
  const ix = Math.floor(fx);
  const iy = Math.floor(fy);
  const tx = fx - ix;
  const ty = fy - iy;
  const sx = tx * tx * (3 - 2 * tx);
  const sy = ty * ty * (3 - 2 * ty);
  const n00 = tileableHash2(ix, iy, freq, seed);
  const n10 = tileableHash2(ix + 1, iy, freq, seed);
  const n01 = tileableHash2(ix, iy + 1, freq, seed);
  const n11 = tileableHash2(ix + 1, iy + 1, freq, seed);
  const nx0 = n00 + (n10 - n00) * sx;
  const nx1 = n01 + (n11 - n01) * sx;
  return nx0 + (nx1 - nx0) * sy;
}

function fbm2D(u: number, v: number, baseFreq: number, octaves: number, seed: number): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let freq = baseFreq;
  for (let o = 0; o < octaves; o++) {
    sum += tileableValueNoise(u, v, freq, seed + o * 71) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2;
  }
  return norm > 0 ? sum / norm : 0.5;
}

function worley2D(u: number, v: number, cells: number, seed: number): number {
  const fx = u * cells;
  const fy = v * cells;
  const cx = Math.floor(fx);
  const cy = Math.floor(fy);
  let minD2 = 9.0;
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const gx = cx + dx;
      const gy = cy + dy;
      const px = gx + tileableHash2(gx, gy, cells, seed + 17);
      const py = gy + tileableHash2(gx, gy, cells, seed + 53);
      const ddx = px - fx;
      const ddy = py - fy;
      const d2 = ddx * ddx + ddy * ddy;
      if (d2 < minD2) minD2 = d2;
    }
  }
  return Math.min(1, Math.sqrt(minD2));
}

function buildNoiseFieldCanvas(
  tileSize: number,
  sampleFn: (u: number, v: number) => [number, number, number],
): HTMLCanvasElement {
  const [c, ctx] = makeCanvas(tileSize);
  const img = ctx.createImageData(tileSize, tileSize);
  const d = img.data;
  for (let y = 0; y < tileSize; y++) {
    const v = y / tileSize;
    for (let x = 0; x < tileSize; x++) {
      const u = x / tileSize;
      const [r, g, b] = sampleFn(u, v);
      const idx = (y * tileSize + x) * 4;
      d[idx] = Math.max(0, Math.min(255, Math.round(r)));
      d[idx + 1] = Math.max(0, Math.min(255, Math.round(g)));
      d[idx + 2] = Math.max(0, Math.min(255, Math.round(b)));
      d[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

/**
 * Generates a tileable tangent-space normal map via a 3x3 Sobel filter
 * over the luminance of a source canvas.
 */
function buildSobelNormalCanvas(
  sourceCanvas: HTMLCanvasElement,
  strength: number,
  targetCanvas?: HTMLCanvasElement,
): HTMLCanvasElement {
  const w = sourceCanvas.width;
  const h = sourceCanvas.height;
  const srcCtx = sourceCanvas.getContext('2d', { willReadFrequently: true })!;
  const srcData = srcCtx.getImageData(0, 0, w, h).data;

  const outCanvas = targetCanvas ?? document.createElement('canvas');
  outCanvas.width = w;
  outCanvas.height = h;
  const outCtx = outCanvas.getContext('2d', { willReadFrequently: true })!;
  const outImg = outCtx.createImageData(w, h);
  const dst = outImg.data;

  const sampleLum = (x: number, y: number): number => {
    const wx = ((x % w) + w) % w;
    const wy = ((y % h) + h) % h;
    const idx = (wy * w + wx) * 4;
    return (0.299 * srcData[idx] + 0.587 * srcData[idx + 1] + 0.114 * srcData[idx + 2]) / 255;
  };

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const tl = sampleLum(x - 1, y - 1);
      const t = sampleLum(x, y - 1);
      const tr = sampleLum(x + 1, y - 1);
      const l = sampleLum(x - 1, y);
      const r = sampleLum(x + 1, y);
      const bl = sampleLum(x - 1, y + 1);
      const b = sampleLum(x, y + 1);
      const br = sampleLum(x + 1, y + 1);

      const dx = (tr + 2 * r + br - (tl + 2 * l + bl)) * strength;
      const dy = (bl + 2 * b + br - (tl + 2 * t + tr)) * strength;
      const dz = 1.0;
      const invLen = 1 / Math.hypot(dx, dy, dz);

      const nx = -dx * invLen;
      const ny = -dy * invLen;
      const nz = dz * invLen;

      const idx = (y * w + x) * 4;
      dst[idx] = Math.round((nx * 0.5 + 0.5) * 255);
      dst[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      dst[idx + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      dst[idx + 3] = 255;
    }
  }

  outCtx.putImageData(outImg, 0, 0);
  return outCanvas;
}

/**
 * Generates a tileable grayscale roughness map from height/albedo luminance.
 */
function buildRoughnessCanvas(
  sourceCanvas: HTMLCanvasElement,
  minRough: number,
  maxRough: number,
  invert: boolean,
  targetCanvas?: HTMLCanvasElement,
): HTMLCanvasElement {
  const w = sourceCanvas.width;
  const h = sourceCanvas.height;
  const srcCtx = sourceCanvas.getContext('2d', { willReadFrequently: true })!;
  const srcData = srcCtx.getImageData(0, 0, w, h).data;

  const outCanvas = targetCanvas ?? document.createElement('canvas');
  outCanvas.width = w;
  outCanvas.height = h;
  const outCtx = outCanvas.getContext('2d', { willReadFrequently: true })!;
  const outImg = outCtx.createImageData(w, h);
  const dst = outImg.data;

  for (let i = 0; i < srcData.length; i += 4) {
    let lum = (0.299 * srcData[i] + 0.587 * srcData[i + 1] + 0.114 * srcData[i + 2]) / 255;
    if (invert) lum = 1 - lum;
    const rough = Math.round((minRough + lum * (maxRough - minRough)) * 255);
    dst[i] = rough;
    dst[i + 1] = rough;
    dst[i + 2] = rough;
    dst[i + 3] = 255;
  }

  outCtx.putImageData(outImg, 0, 0);
  return outCanvas;
}

/**
 * Generates a tileable grayscale Ambient Occlusion (cavity shading) map from surface luminance.
 */
function buildAoCanvas(
  sourceCanvas: HTMLCanvasElement,
  minAo: number,
  targetCanvas?: HTMLCanvasElement,
): HTMLCanvasElement {
  const w = sourceCanvas.width;
  const h = sourceCanvas.height;
  const srcCtx = sourceCanvas.getContext('2d', { willReadFrequently: true })!;
  const srcData = srcCtx.getImageData(0, 0, w, h).data;

  const outCanvas = targetCanvas ?? document.createElement('canvas');
  outCanvas.width = w;
  outCanvas.height = h;
  const outCtx = outCanvas.getContext('2d', { willReadFrequently: true })!;
  const outImg = outCtx.createImageData(w, h);
  const dst = outImg.data;

  for (let i = 0; i < srcData.length; i += 4) {
    const lum = (0.299 * srcData[i] + 0.587 * srcData[i + 1] + 0.114 * srcData[i + 2]) / 255;
    // Soft cavity lift: preserve deep crevices while keeping raised surfaces bright
    const ao = Math.round((minAo + Math.pow(lum, 0.72) * (1 - minAo)) * 255);
    dst[i] = ao;
    dst[i + 1] = ao;
    dst[i + 2] = ao;
    dst[i + 3] = 255;
  }

  outCtx.putImageData(outImg, 0, 0);
  return outCanvas;
}

function loadPbrImageWithDerivedMaps(
  loader: THREE.TextureLoader,
  url: string,
  repeatX: number,
  repeatY: number,
  anisotropy: number,
  normalTex: THREE.CanvasTexture,
  roughnessTex: THREE.CanvasTexture,
  aoTex: THREE.CanvasTexture,
  normalStrength: number,
  minRough: number,
  maxRough: number,
  invertRough: boolean,
  minAo: number,
  targetSampleSize = 512,
): THREE.Texture {
  const tex = loader.load(url, (loadedTex) => {
    try {
      const img = loadedTex.image as HTMLImageElement | undefined;
      if (!img || !img.width || !img.height) return;
      const sampleSize = Math.min(targetSampleSize, Math.max(512, Math.min(img.width, img.height)));
      const [sampleC, sampleCtx] = makeCanvas(sampleSize);
      sampleCtx.drawImage(img, 0, 0, sampleSize, sampleSize);

      // Async micro-batch slicing: spread Sobel normal, roughness & AO upgrades across
      // separate frames so 1024px–2048px pixel derivation never causes a main-thread hitch.
      scheduleMicroSlice(() => {
        try {
          buildSobelNormalCanvas(sampleC, normalStrength, normalTex.image as HTMLCanvasElement);
          normalTex.needsUpdate = true;
        } catch {
          // Keep procedural fallback
        }
        scheduleMicroSlice(() => {
          try {
            buildRoughnessCanvas(sampleC, minRough, maxRough, invertRough, roughnessTex.image as HTMLCanvasElement);
            roughnessTex.needsUpdate = true;
          } catch {
            // Keep procedural fallback
          }
          scheduleMicroSlice(() => {
            try {
              buildAoCanvas(sampleC, minAo, aoTex.image as HTMLCanvasElement);
              aoTex.needsUpdate = true;
            } catch {
              // Keep procedural fallback
            } finally {
              sampleC.width = 0;
              sampleC.height = 0;
            }
          });
        });
      });
    } catch {
      // Keep crisp procedural normal/roughness/AO fallback if canvas readback is unavailable
    }
  });
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = Math.max(1, Math.min(16, anisotropy));
  return tex;
}

/**
 * Loads the 3 bespoke photorealistic PBR albedo maps (forest ground, reinforced military concrete,
 * weathered alpine timber) paired with high-resolution Sobel-derived normal, roughness & AO maps
 * (1024px–2048px on hardware GPUs, 512px on software WebGL), tactical skull-mask texture, riveted military
 * armor camo, pine bark & conifer foliage, dirt trail road surface, scrolling water normals,
 * woven ballistic fabric normals, brushed weapon metal roughness, woven sandbag burlap,
 * stenciled military wood pallet crates, and soft contact shadows.
 */
interface ProceduralTextureBuildPlan {
  steps: Array<() => void>;
  finalize: () => ProceduralTextureSet;
}

function createProceduralTextureBuildPlan(
  maxAnisotropy: number,
  maxTextureSize = 4096,
  isSoftwareGl = false,
): ProceduralTextureBuildPlan {
  const loader = new THREE.TextureLoader();
  const initialAniso = Math.max(1, Math.min(16, maxAnisotropy));
  const isCoarseTouch =
    typeof window !== 'undefined' &&
    Boolean(window.matchMedia?.('(pointer: coarse)').matches);
  const isMobileTex =
    typeof window !== 'undefined' &&
    (isCoarseTouch || navigator.maxTouchPoints > 0 || window.innerWidth <= 1024);
  const pbrDerivedSize = isSoftwareGl || isMobileTex
    ? 256
    : maxTextureSize >= 4096 && !isCoarseTouch
      ? 1024
      : 512;

  const baseDetailSize = isMobileTex || isSoftwareGl ? 256 : 1024;
  const baseDetailScale = baseDetailSize / 512;
  const hiResDetailSize = isMobileTex || isSoftwareGl ? 256 : maxTextureSize >= 2048 ? 1024 : 512;
  const hiScale = hiResDetailSize / 512;
  const noiseSampleSize = isMobileTex || isSoftwareGl ? 96 : 256;

  let tBmpC!: HTMLCanvasElement;
  let cBmpC!: HTMLCanvasElement;
  let wBmpC!: HTMLCanvasElement;
  let mColC!: HTMLCanvasElement;
  let mBmpC!: HTMLCanvasElement;
  let bColC!: HTMLCanvasElement;
  let fColC!: HTMLCanvasElement;
  let skC!: HTMLCanvasElement;
  let rdC!: HTMLCanvasElement;
  let wWaveC!: HTMLCanvasElement;
  let fabC!: HTMLCanvasElement;
  let metC!: HTMLCanvasElement;
  let sbC!: HTMLCanvasElement;
  let crC!: HTMLCanvasElement;
  let cfC!: HTMLCanvasElement;
  let hzC!: HTMLCanvasElement;
  let hxC!: HTMLCanvasElement;
  let kodaFurC!: HTMLCanvasElement;
  let contactShadow!: THREE.CanvasTexture;

  let terrainNormal!: THREE.CanvasTexture;
  let terrainRoughness!: THREE.CanvasTexture;
  let terrainAo!: THREE.CanvasTexture;
  let concreteNormal!: THREE.CanvasTexture;
  let concreteRoughness!: THREE.CanvasTexture;
  let concreteAo!: THREE.CanvasTexture;
  let woodNormal!: THREE.CanvasTexture;
  let woodRoughness!: THREE.CanvasTexture;
  let woodAo!: THREE.CanvasTexture;
  let camoNormal!: THREE.CanvasTexture;
  let camoRoughness!: THREE.CanvasTexture;
  let barkNormal!: THREE.CanvasTexture;
  let barkRoughness!: THREE.CanvasTexture;
  let foliageNormal!: THREE.CanvasTexture;
  let roadNormal!: THREE.CanvasTexture;
  let waterNormal!: THREE.CanvasTexture;
  let fabricNormal!: THREE.CanvasTexture;
  let metalRoughness!: THREE.CanvasTexture;
  let sandbagNormal!: THREE.CanvasTexture;
  let crateNormal!: THREE.CanvasTexture;
  let carbonWeaveNormal!: THREE.CanvasTexture;
  let hexGripNormal!: THREE.CanvasTexture;
  let kodaFurNormal!: THREE.CanvasTexture;
  let kodaFurRoughness!: THREE.CanvasTexture;

  const step0BaseTerrainConcreteWood = () => {
  // 1. Terrain soil / pine needles / pebble multi-octave FBM + Worley height map (512px mobile, 1024px desktop)
  let tBmp: CanvasRenderingContext2D;
  [tBmpC, tBmp] = makeCanvas(baseDetailSize);
  const tNoise = buildNoiseFieldCanvas(noiseSampleSize, (u, v) => {
    const f = fbm2D(u, v, 6, 4, 11);
    const w = 1 - worley2D(u, v, 14, 29);
    const g = Math.round((0.28 + f * 0.44 + w * 0.28) * 255);
    return [g, g, g];
  });
  tBmp.drawImage(tNoise, 0, 0, baseDetailSize, baseDetailSize);
  tBmp.save();
  tBmp.scale(baseDetailScale, baseDetailScale);
  const tBmpDots = isMobileTex ? 600 : 3200;
  for (let i = 0; i < tBmpDots; i++) {
    const x = (i * 137) % 512;
    const y = (i * 269 + ((i * 23) % 89)) % 512;
    const r = 1 + (i % 3);
    const g = 74 + ((i * 29) % 108);
    tBmp.fillStyle = `rgba(${g},${g},${g},0.48)`;
    tBmp.fillRect(x, y, r + 1, r);
  }
  tBmp.restore();

  // 2. Reinforced Concrete Panel FBM + Worley Aggregate Bump Map (512px mobile, 1024px desktop)
  let cBmp: CanvasRenderingContext2D;
  [cBmpC, cBmp] = makeCanvas(hiResDetailSize);
  const cNoise = buildNoiseFieldCanvas(noiseSampleSize, (u, v) => {
    const f = fbm2D(u, v, 8, 4, 41);
    const cell = worley2D(u, v, 18, 61);
    const g = Math.round((0.40 + f * 0.34 - cell * 0.14) * 255);
    return [g, g, g];
  });
  cBmp.drawImage(cNoise, 0, 0, hiResDetailSize, hiResDetailSize);
  cBmp.save();
  cBmp.scale(hiScale, hiScale);
  cBmp.strokeStyle = '#242424';
  cBmp.lineWidth = 6;
  for (let y = 0; y < 512; y += 128) {
    cBmp.beginPath();
    cBmp.moveTo(0, y);
    cBmp.lineTo(512, y);
    cBmp.stroke();
    // Subtle raised bevel lip along panel joints for grazing sunlight
    cBmp.strokeStyle = '#a8a8a8';
    cBmp.lineWidth = 1.5;
    cBmp.beginPath();
    cBmp.moveTo(0, y + 4);
    cBmp.lineTo(512, y + 4);
    cBmp.stroke();
    cBmp.strokeStyle = '#242424';
    cBmp.lineWidth = 6;
  }
  for (let x = 0; x < 512; x += 256) {
    cBmp.beginPath();
    cBmp.moveTo(x, 0);
    cBmp.lineTo(x, 512);
    cBmp.stroke();
  }
  cBmp.fillStyle = '#1c1c1c';
  for (let y = 64; y < 512; y += 128) {
    for (let x = 48; x < 512; x += 160) {
      cBmp.beginPath();
      cBmp.arc(x, y, 5, 0, Math.PI * 2);
      cBmp.fill();
    }
  }
  // Fine weathered hairline stress cracks
  cBmp.strokeStyle = 'rgba(38,38,38,0.65)';
  cBmp.lineWidth = 1.1;
  for (let c = 0; c < 14; c++) {
    let cx = (c * 97 + 24) % 480;
    let cy = (c * 143 + 18) % 480;
    cBmp.beginPath();
    cBmp.moveTo(cx, cy);
    for (let s = 0; s < 5; s++) {
      cx += ((c * 31 + s * 19) % 24) - 10;
      cy += 8 + ((c * 17 + s * 13) % 14);
      cBmp.lineTo(cx, cy);
    }
    cBmp.stroke();
  }
  for (let i = 0; i < 4500; i++) {
    const x = (i * 179) % 512;
    const y = (i * 307) % 512;
    const v = 90 + (i % 68);
    cBmp.fillStyle = `rgb(${v},${v},${v})`;
    cBmp.fillRect(x, y, 2, 2);
  }
  cBmp.restore();

  // 3. Weathered Timber Plank FBM Wood-Grain Bump Map (512px mobile, 1024px desktop)
  let wBmp: CanvasRenderingContext2D;
  [wBmpC, wBmp] = makeCanvas(baseDetailSize);
  const wNoise = buildNoiseFieldCanvas(noiseSampleSize, (u, v) => {
    const ring = fbm2D(u * 0.35, v * 3.2, 6, 4, 83);
    const grain = 0.5 + 0.5 * Math.sin((v * 28 + ring * 6.5) * Math.PI * 2);
    const val = Math.round((0.36 + ring * 0.34 + grain * 0.22) * 255);
    return [val, val, val];
  });
  wBmp.drawImage(wNoise, 0, 0, baseDetailSize, baseDetailSize);
  wBmp.save();
  wBmp.scale(baseDetailScale, baseDetailScale);
  for (let p = 0; p < 8; p++) {
    const y = p * 64;
    wBmp.fillStyle = '#1a1a1a';
    wBmp.fillRect(0, y, 512, 5);
    for (let g = 0; g < 24; g++) {
      const shade = g % 2 === 0 ? 156 : 102;
      wBmp.fillStyle = `rgba(${shade},${shade},${shade},0.35)`;
      wBmp.fillRect(0, y + 5 + g * 2.4, 512, 1.2);
    }
  }
  wBmp.restore();
  };

  const step1CamoBarkFoliage = () => {
  // 4. Military Riveted Armor Camo Albedo + Bump with Multi-Octave Organic FBM Swatches
  let mCol: CanvasRenderingContext2D;
  let mBmp: CanvasRenderingContext2D;
  [mColC, mCol] = makeCanvas(hiResDetailSize);
  [mBmpC, mBmp] = makeCanvas(hiResDetailSize);
  const mNoise = buildNoiseFieldCanvas(noiseSampleSize, (u, v) => {
    const n1 = fbm2D(u, v, 5, 4, 107);
    const n2 = fbm2D(u + 0.31, v + 0.17, 9, 3, 131);
    if (n1 < 0.38) return [42, 51, 40];
    if (n1 < 0.54) return [60, 70, 55];
    if (n2 > 0.62) return [92, 85, 67];
    return [74, 86, 67];
  });
  mCol.drawImage(mNoise, 0, 0, hiResDetailSize, hiResDetailSize);
  const mBmpNoise = buildNoiseFieldCanvas(noiseSampleSize, (u, v) => {
    const grain = fbm2D(u, v, 10, 3, 149);
    const g = Math.round((0.40 + grain * 0.25) * 255);
    return [g, g, g];
  });
  mBmp.drawImage(mBmpNoise, 0, 0, hiResDetailSize, hiResDetailSize);
  mCol.save();
  mBmp.save();
  mCol.scale(hiScale, hiScale);
  mBmp.scale(hiScale, hiScale);
  mCol.strokeStyle = 'rgba(15,18,16,0.58)';
  mCol.lineWidth = 3;
  mBmp.strokeStyle = '#242424';
  mBmp.lineWidth = 4;
  for (let p = 0; p < 512; p += 128) {
    mCol.beginPath();
    mCol.moveTo(0, p);
    mCol.lineTo(512, p);
    mCol.stroke();
    mCol.beginPath();
    mCol.moveTo(p, 0);
    mCol.lineTo(p, 512);
    mCol.stroke();

    // Subtle bare-steel edge-wear highlight along armor panel borders
    mCol.strokeStyle = 'rgba(192,202,190,0.22)';
    mCol.lineWidth = 1.2;
    mCol.beginPath();
    mCol.moveTo(0, p + 2.5);
    mCol.lineTo(512, p + 2.5);
    mCol.stroke();
    mCol.strokeStyle = 'rgba(15,18,16,0.58)';
    mCol.lineWidth = 3;

    mBmp.beginPath();
    mBmp.moveTo(0, p);
    mBmp.lineTo(512, p);
    mBmp.stroke();
    mBmp.beginPath();
    mBmp.moveTo(p, 0);
    mBmp.lineTo(p, 512);
    mBmp.stroke();
  }
  for (let y = 12; y < 512; y += 128) {
    for (let x = 14; x < 512; x += 32) {
      mCol.fillStyle = 'rgba(210,218,202,0.36)';
      mCol.beginPath();
      mCol.arc(x, y, 2.5, 0, Math.PI * 2);
      mCol.fill();
      mBmp.fillStyle = '#e6e6e6';
      mBmp.beginPath();
      mBmp.arc(x, y, 3, 0, Math.PI * 2);
      mBmp.fill();
    }
  }
  mCol.restore();
  mBmp.restore();

  // 5. Furrowed Alpine Pine Bark with Directional FBM + Worley Ridges
  let bCol: CanvasRenderingContext2D;
  [bColC, bCol] = makeCanvas(baseDetailSize);
  const barkNoise = buildNoiseFieldCanvas(noiseSampleSize, (u, v) => {
    const ridge = fbm2D(u * 2.4, v * 0.45, 7, 4, 173);
    const fissure = worley2D(u * 2.0, v * 0.65, 10, 199);
    const t = Math.max(0, Math.min(1, ridge * 0.72 + (1 - fissure) * 0.35));
    return [42 + t * 52, 28 + t * 36, 18 + t * 24];
  });
  bCol.drawImage(barkNoise, 0, 0, baseDetailSize, baseDetailSize);
  bCol.save();
  bCol.scale(baseDetailScale, baseDetailScale);
  for (let i = 0; i < 240; i++) {
    const x = (i * 37) % 512;
    const y = (i * 101) % 512;
    const w = 4 + (i % 9);
    const h = 36 + (i % 86);
    bCol.fillStyle = i % 5 === 0 ? 'rgba(50,58,37,0.45)' : 'rgba(30,20,12,0.38)';
    bCol.fillRect(x, y, w, h);
  }
  bCol.restore();

  // 5b. Alpine Conifer Pine-Needle Cluster Foliage with FBM Canopy Depth
  let fCol: CanvasRenderingContext2D;
  [fColC, fCol] = makeCanvas(baseDetailSize);
  const folNoise = buildNoiseFieldCanvas(noiseSampleSize, (u, v) => {
    const n = fbm2D(u, v, 7, 4, 211);
    const c = worley2D(u, v, 12, 233);
    const t = Math.max(0, Math.min(1, n * 0.68 + (1 - c) * 0.32));
    return [52 + t * 52, 68 + t * 62, 42 + t * 44];
  });
  fCol.drawImage(folNoise, 0, 0, baseDetailSize, baseDetailSize);
  fCol.save();
  fCol.scale(baseDetailScale, baseDetailScale);
  // Layered radiating pine needle clusters + sunlit needle tips
  fCol.lineCap = 'round';
  for (let i = 0; i < 920; i++) {
    const bx = (i * 73 + (i % 11) * 19) % 512;
    const by = (i * 131 + (i % 7) * 23) % 512;
    const baseAngle = ((i * 53) % 360) * (Math.PI / 180);
    const len = 10 + (i % 14);
    fCol.strokeStyle =
      i % 5 === 0
        ? '#cddcb4'
        : i % 3 === 0
          ? '#a8be8f'
          : i % 2 === 0
            ? '#849e72'
            : '#6c855c';
    fCol.lineWidth = i % 5 === 0 ? 1.4 : 1.9;
    for (let n = -2; n <= 2; n++) {
      const a = baseAngle + n * 0.24;
      fCol.beginPath();
      fCol.moveTo(bx, by);
      fCol.lineTo(bx + Math.cos(a) * len, by + Math.sin(a) * len);
      fCol.stroke();
    }
  }
  fCol.restore();
  };

  const step2MaskRoadWater = () => {
  // 6. Iconic Original Carved Tactical Skull-Respirator Faceplate Texture (256px mobile, 512px desktop)
  let sk: CanvasRenderingContext2D;
  [skC, sk] = makeCanvas(baseDetailSize);
  sk.save();
  sk.scale(2 * baseDetailScale, 2 * baseDetailScale);
  sk.fillStyle = '#15181d';
  sk.fillRect(0, 0, 256, 256);
  sk.strokeStyle = 'rgba(70, 82, 96, 0.25)';
  sk.lineWidth = 1;
  for (let y = 0; y < 256; y += 12) {
    for (let x = 0; x < 256; x += 14) {
      sk.strokeRect(x + (y % 24 === 0 ? 0 : 7), y, 10, 10);
    }
  }
  sk.fillStyle = '#d8ceba';
  sk.beginPath();
  sk.moveTo(24, 58);
  sk.lineTo(100, 74);
  sk.lineTo(128, 104);
  sk.lineTo(156, 74);
  sk.lineTo(232, 58);
  sk.lineTo(220, 148);
  sk.lineTo(178, 186);
  sk.lineTo(164, 232);
  sk.lineTo(92, 232);
  sk.lineTo(78, 186);
  sk.lineTo(36, 148);
  sk.closePath();
  sk.fill();

  sk.fillStyle = '#1b1f26';
  sk.beginPath();
  sk.moveTo(128, 86);
  sk.lineTo(112, 134);
  sk.lineTo(144, 134);
  sk.closePath();
  sk.fill();
  sk.beginPath();
  sk.moveTo(42, 118);
  sk.lineTo(90, 140);
  sk.lineTo(72, 166);
  sk.closePath();
  sk.fill();
  sk.beginPath();
  sk.moveTo(214, 118);
  sk.lineTo(166, 140);
  sk.lineTo(184, 166);
  sk.closePath();
  sk.fill();

  sk.fillStyle = '#15181d';
  for (let t = 0; t < 7; t++) {
    const tx = 86 + t * 13;
    sk.fillRect(tx, 168, 7, 46);
  }
  sk.fillStyle = '#8b7f6c';
  sk.fillRect(84, 188, 92, 5);
  sk.fillStyle = '#d4a34a';
  sk.fillRect(114, 224, 28, 6);
  sk.restore();

  // 7. Muddy Alpine Dirt Trail / Road Texture with FBM Loam + Dual Wheel Ruts
  let rd: CanvasRenderingContext2D;
  [rdC, rd] = makeCanvas(baseDetailSize);
  const rdNoise = buildNoiseFieldCanvas(noiseSampleSize, (u, v) => {
    const n = fbm2D(u, v, 8, 4, 251);
    const pebble = 1 - worley2D(u, v, 16, 277);
    const t = Math.max(0, Math.min(1, n * 0.72 + pebble * 0.28));
    return [78 + t * 44, 62 + t * 34, 46 + t * 24];
  });
  rd.drawImage(rdNoise, 0, 0, baseDetailSize, baseDetailSize);
  rd.save();
  rd.scale(baseDetailScale, baseDetailScale);
  const leftEdge = rd.createLinearGradient(0, 0, 88, 0);
  leftEdge.addColorStop(0, 'rgba(62,78,44,0.88)');
  leftEdge.addColorStop(1, 'rgba(99,80,60,0)');
  rd.fillStyle = leftEdge;
  rd.fillRect(0, 0, 88, 512);
  const rightEdge = rd.createLinearGradient(512, 0, 424, 0);
  rightEdge.addColorStop(0, 'rgba(62,78,44,0.88)');
  rightEdge.addColorStop(1, 'rgba(99,80,60,0)');
  rd.fillStyle = rightEdge;
  rd.fillRect(424, 0, 88, 512);
  rd.fillStyle = 'rgba(48,37,26,0.5)';
  rd.fillRect(124, 0, 64, 512);
  rd.fillRect(324, 0, 64, 512);
  const rdDots = isMobileTex ? 1200 : 2200;
  for (let i = 0; i < rdDots; i++) {
    const x = (i * 127) % 512;
    const y = (i * 257) % 512;
    rd.fillStyle = i % 2 === 0 ? 'rgba(154,132,106,0.34)' : 'rgba(42,33,24,0.32)';
    rd.fillRect(x, y, 2 + (i % 4), 2 + (i % 3));
  }
  rd.restore();

  // 8. Tileable Water Ripple Height -> Sobel Normal Map (256px mobile, 1024px desktop hardware GPU, 512px software GL)
  const waterWaveSize = isMobileTex ? 256 : isSoftwareGl ? 512 : maxTextureSize >= 2048 ? 1024 : 512;
  let wWaveCtx: CanvasRenderingContext2D;
  [wWaveC, wWaveCtx] = makeCanvas(waterWaveSize);
  const wImg = wWaveCtx.createImageData(waterWaveSize, waterWaveSize);
  for (let y = 0; y < waterWaveSize; y++) {
    for (let x = 0; x < waterWaveSize; x++) {
      const u = (x / waterWaveSize) * Math.PI * 2;
      const v = (y / waterWaveSize) * Math.PI * 2;
      const hVal =
        0.5 +
        0.18 * Math.sin(u * 3 + v * 2) +
        0.13 * Math.cos(u * 5 - v * 4) +
        0.085 * Math.sin(u * 9 + v * 7) +
        0.055 * Math.cos(u * 15 - v * 11) +
        0.04 * Math.sin(u * 23 + v * 19) +
        0.025 * Math.cos(u * 37 - v * 29);
      const byte = Math.max(0, Math.min(255, Math.round(hVal * 255)));
      const idx = (y * waterWaveSize + x) * 4;
      wImg.data[idx] = byte;
      wImg.data[idx + 1] = byte;
      wImg.data[idx + 2] = byte;
      wImg.data[idx + 3] = 255;
    }
  }
  wWaveCtx.putImageData(wImg, 0, 0);
  };

  const step3FabricMetalSandbag = () => {
  // 9. Woven Ballistic Ripstop Fabric Micro-Weave Height -> Normal Map (256px mobile/software GL, 512px desktop hardware GPU)
  const fabricTexSize = isMobileTex || isSoftwareGl ? 256 : maxTextureSize >= 2048 ? 512 : 256;
  let fabCtx: CanvasRenderingContext2D;
  [fabC, fabCtx] = makeCanvas(fabricTexSize);
  fabCtx.fillStyle = '#7c7c7c';
  fabCtx.fillRect(0, 0, fabricTexSize, fabricTexSize);
  for (let y = 0; y < fabricTexSize; y += 4) {
    for (let x = 0; x < fabricTexSize; x += 4) {
      const alt = ((x + y) / 4) % 2 === 0;
      const ripstop = x % 32 === 0 || y % 32 === 0;
      fabCtx.fillStyle = ripstop ? '#bebebe' : alt ? '#a8a8a8' : '#565656';
      fabCtx.fillRect(x, y, 3, 2);
      fabCtx.fillStyle = ripstop ? '#4a4a4a' : alt ? '#606060' : '#9e9e9e';
      fabCtx.fillRect(x + 1, y + 2, 2, 2);
    }
  }

  // 10. Brushed Gunmetal / Worn Armor Roughness Map (256px mobile, 1024px desktop hardware GPU, 512px software GL)
  const metalTexSize = isMobileTex ? 256 : isSoftwareGl ? 512 : maxTextureSize >= 2048 ? 1024 : 512;
  let metCtx: CanvasRenderingContext2D;
  [metC, metCtx] = makeCanvas(metalTexSize);
  metCtx.fillStyle = '#626262';
  metCtx.fillRect(0, 0, metalTexSize, metalTexSize);
  const scratchCount = metalTexSize >= 1024 ? 3200 : metalTexSize >= 512 ? 1400 : 720;
  for (let i = 0; i < scratchCount; i++) {
    const y = (i * 83) % metalTexSize;
    const x = (i * 173) % metalTexSize;
    const len = 24 + (i % 96);
    const v = 42 + (i % 108);
    metCtx.fillStyle = `rgb(${v},${v},${v})`;
    metCtx.fillRect(x, y, len, 1);
  }
  // Subtle micro edge-wear glossy pits so Sky HDRI catches brushed steel highlights
  for (let i = 0; i < 480; i++) {
    const x = (i * 211) % metalTexSize;
    const y = (i * 317) % metalTexSize;
    metCtx.fillStyle = i % 2 === 0 ? '#2b2b2b' : '#949494';
    metCtx.fillRect(x, y, 3 + (i % 5), 2);
  }

  // 11. Woven Sandbag Burlap Albedo + Normal with FBM Mud Weave (512px mobile, 1024px desktop)
  let sb: CanvasRenderingContext2D;
  [sbC, sb] = makeCanvas(baseDetailSize);
  const sbNoise = buildNoiseFieldCanvas(noiseSampleSize, (u, v) => {
    const n = fbm2D(u, v, 8, 3, 307);
    const t = 0.84 + n * 0.28;
    return [148 * t, 130 * t, 100 * t];
  });
  sb.drawImage(sbNoise, 0, 0, baseDetailSize, baseDetailSize);
  sb.save();
  sb.scale(baseDetailScale, baseDetailScale);
  for (let y = 0; y < 512; y += 6) {
    sb.fillStyle = y % 12 === 0 ? 'rgba(65,54,38,0.22)' : 'rgba(218,200,168,0.16)';
    sb.fillRect(0, y, 512, 3);
  }
  for (let x = 0; x < 512; x += 6) {
    sb.fillStyle = x % 12 === 0 ? 'rgba(65,54,38,0.19)' : 'rgba(220,204,174,0.14)';
    sb.fillRect(x, 0, 3, 512);
  }
  for (let i = 0; i < 1600; i++) {
    const x = (i * 151) % 512;
    const y = (i * 239) % 512;
    sb.fillStyle = i % 2 === 0 ? 'rgba(72,58,40,0.20)' : 'rgba(222,206,178,0.18)';
    sb.fillRect(x, y, 3, 2);
  }
  // Stitched burlap center seam + subtle mud staining near edges
  sb.strokeStyle = 'rgba(54,42,28,0.55)';
  sb.lineWidth = 4;
  sb.setLineDash([12, 8]);
  sb.beginPath();
  sb.moveTo(0, 256);
  sb.lineTo(512, 256);
  sb.stroke();
  sb.setLineDash([]);
  sb.restore();
  };

  const step4CrateCarbonHazardHex = () => {
  // 12. Wooden Military Supply Crate Albedo + Normal with FBM Wood Grain (512px mobile, 1024px desktop)
  let cr: CanvasRenderingContext2D;
  [crC, cr] = makeCanvas(baseDetailSize);
  const crNoise = buildNoiseFieldCanvas(noiseSampleSize, (u, v) => {
    const g = fbm2D(u * 0.4, v * 3.0, 6, 4, 337);
    const t = 0.80 + g * 0.34;
    return [108 * t, 88 * t, 60 * t];
  });
  cr.drawImage(crNoise, 0, 0, baseDetailSize, baseDetailSize);
  cr.save();
  cr.scale(baseDetailScale, baseDetailScale);
  // Horizontal timber slats
  for (let y = 0; y < 512; y += 85) {
    cr.fillStyle = '#2d2316';
    cr.fillRect(0, y, 512, 5);
    for (let g = 0; g < 38; g++) {
      cr.fillStyle = g % 2 === 0 ? 'rgba(148,122,86,0.16)' : 'rgba(42,31,18,0.16)';
      cr.fillRect(0, y + 6 + g * 2, 512, 1);
    }
  }
  // Outer framing timber border + diagonal cross brace
  cr.strokeStyle = '#4e3f2a';
  cr.lineWidth = 34;
  cr.strokeRect(17, 17, 478, 478);
  cr.strokeStyle = '#3c3020';
  cr.lineWidth = 22;
  cr.beginPath();
  cr.moveTo(42, 42);
  cr.lineTo(470, 470);
  cr.stroke();
  // Dark gunmetal corner brackets + bolts
  cr.fillStyle = '#262b30';
  const corners = [
    [0, 0],
    [442, 0],
    [0, 442],
    [442, 442],
  ];
  for (const [cx, cy] of corners) {
    cr.fillRect(cx, cy, 70, 22);
    cr.fillRect(cx, cy, 22, 70);
    cr.fillStyle = '#646d75';
    cr.beginPath();
    cr.arc(cx + 12, cy + 12, 4, 0, Math.PI * 2);
    cr.fill();
    cr.fillStyle = '#262b30';
  }
  // Tactical stencil markings ("UNIT-09 // AMMO")
  cr.fillStyle = 'rgba(232, 186, 74, 0.78)';
  cr.font = 'bold 34px monospace';
  cr.fillText('UNIT-09', 68, 134);
  cr.fillStyle = 'rgba(235, 228, 210, 0.72)';
  cr.font = 'bold 24px monospace';
  cr.fillText('ORDNANCE · K7', 68, 426);
  cr.fillRect(68, 146, 152, 5);
  cr.restore();

  // 12b. Glossy 2x2 Twill Carbon-Fiber Weave Albedo + Normal (256px mobile/software GL, 512px desktop)
  const carbonTexSize = isMobileTex || isSoftwareGl ? 256 : maxTextureSize >= 2048 ? 512 : 256;
  let cf: CanvasRenderingContext2D;
  [cfC, cf] = makeCanvas(carbonTexSize);
  cf.fillStyle = '#181c22';
  cf.fillRect(0, 0, carbonTexSize, carbonTexSize);
  for (let y = 0; y < carbonTexSize; y += 8) {
    for (let x = 0; x < carbonTexSize; x += 8) {
      const diag = ((x + y) / 8) % 2 === 0;
      cf.fillStyle = diag ? '#3a4450' : '#12151a';
      cf.fillRect(x, y, 6, 4);
      cf.fillStyle = diag ? '#161a20' : '#313a45';
      cf.fillRect(x + 2, y + 4, 6, 4);
    }
  }

  // 12c. Weathered Burnt-Amber Hazard Stripe Armor Albedo (256px for Ash Marauders Chest/Pauldrons & Shock Carbine)
  let hz: CanvasRenderingContext2D;
  [hzC, hz] = makeCanvas(256);
  hz.fillStyle = '#5a3d28';
  hz.fillRect(0, 0, 256, 256);
  hz.fillStyle = '#d97622';
  for (let i = -256; i < 512; i += 44) {
    hz.beginPath();
    hz.moveTo(i, 0);
    hz.lineTo(i + 20, 0);
    hz.lineTo(i - 108, 256);
    hz.lineTo(i - 128, 256);
    hz.closePath();
    hz.fill();
  }
  // Scratched rust & soot weathering over hazard stripes
  for (let i = 0; i < 950; i++) {
    const sx = (i * 97) % 256;
    const sy = (i * 151) % 256;
    hz.fillStyle = i % 3 === 0 ? 'rgba(42, 28, 20, 0.42)' : 'rgba(130, 88, 56, 0.28)';
    hz.fillRect(sx, sy, 2 + (i % 5), 2 + (i % 3));
  }

  // 12d. Rugged Hexagonal-Grip Palm Height -> Normal Map (256px for Hostile Armored Tactical Gloves)
  let hx: CanvasRenderingContext2D;
  [hxC, hx] = makeCanvas(256);
  hx.fillStyle = '#484848';
  hx.fillRect(0, 0, 256, 256);
  const hexR = 6;
  const hexDX = hexR * 1.75;
  const hexDY = hexR * 1.5;
  for (let row = 0; row < 32; row++) {
    for (let col = 0; col < 28; col++) {
      const cx = col * hexDX + (row % 2 === 0 ? 0 : hexDX * 0.5);
      const cy = row * hexDY;
      hx.fillStyle = '#d8d8d8';
      hx.beginPath();
      for (let k = 0; k < 6; k++) {
        const a = (Math.PI / 3) * k + Math.PI / 6;
        const px = cx + Math.cos(a) * (hexR - 1.1);
        const py = cy + Math.sin(a) * (hexR - 1.1);
        if (k === 0) hx.moveTo(px, py);
        else hx.lineTo(px, py);
      }
      hx.closePath();
      hx.fill();
    }
  }

  // 12e. KODA Double-Coat German Shepherd Fur Strand Texture (neutral white/silver-shaded base for tan/saddle tinting -> Albedo/Normal/Roughness)
  let kf: CanvasRenderingContext2D;
  [kodaFurC, kf] = makeCanvas(baseDetailSize);
  const kodaBaseNoise = buildNoiseFieldCanvas(noiseSampleSize, (u, v) => {
    const coatClump = fbm2D(u * 2.2, v * 0.55, 10, 4, 409);
    const guardHair = worley2D(u * 3.5, v * 0.85, 14, 439);
    const lum = Math.round((0.68 + coatClump * 0.22 + (1 - guardHair) * 0.14) * 255);
    return [lum, Math.round(lum * 0.97), Math.round(lum * 0.93)];
  });
  kf.drawImage(kodaBaseNoise, 0, 0, baseDetailSize, baseDetailSize);
  kf.save();
  kf.scale(baseDetailScale, baseDetailScale);
  kf.lineCap = 'round';
  const furStrandCount = isMobileTex ? 2600 : 4800;
  for (let i = 0; i < furStrandCount; i++) {
    const sx = (i * 89 + (i % 13) * 19) % 512;
    const sy = (i * 157 + (i % 7) * 23) % 512;
    const len = 10 + (i % 16);
    const lean = ((i % 7) - 3) * 1.1;
    kf.strokeStyle =
      i % 5 === 0
        ? 'rgba(248, 240, 226, 0.42)'
        : i % 3 === 0
          ? 'rgba(132, 118, 102, 0.40)'
          : 'rgba(212, 198, 178, 0.36)';
    kf.lineWidth = i % 4 === 0 ? 1.7 : 1.15;
    kf.beginPath();
    kf.moveTo(sx, sy);
    kf.lineTo(sx + lean, sy + len);
    kf.stroke();
  }
  kf.restore();

  // 13. Soft Radial Contact Shadow Texture
  const [sC, sCtx] = makeCanvas(128);
  const grad = sCtx.createRadialGradient(64, 64, 6, 64, 64, 62);
  grad.addColorStop(0, 'rgba(0,0,0,0.72)');
  grad.addColorStop(0.55, 'rgba(0,0,0,0.34)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  sCtx.fillStyle = grad;
  sCtx.fillRect(0, 0, 128, 128);
  contactShadow = new THREE.CanvasTexture(sC);
  contactShadow.colorSpace = THREE.SRGBColorSpace;
  };

  const step5SobelBatchA = () => {
  // Build Sobel normal, roughness & AO textures (Batch A: Terrain, Concrete, Wood, Camo)
  terrainNormal = configureCanvasTexture(buildSobelNormalCanvas(tBmpC, 2.2), false, 26, 26, initialAniso);
  terrainRoughness = configureCanvasTexture(buildRoughnessCanvas(tBmpC, 0.72, 0.96, true), false, 26, 26, initialAniso);
  terrainAo = configureCanvasTexture(buildAoCanvas(tBmpC, 0.52), false, 26, 26, initialAniso);
  concreteNormal = configureCanvasTexture(buildSobelNormalCanvas(cBmpC, 2.5), false, 2.5, 2.5, initialAniso);
  concreteRoughness = configureCanvasTexture(buildRoughnessCanvas(cBmpC, 0.56, 0.92, true), false, 2.5, 2.5, initialAniso);
  concreteAo = configureCanvasTexture(buildAoCanvas(cBmpC, 0.45), false, 2.5, 2.5, initialAniso);
  woodNormal = configureCanvasTexture(buildSobelNormalCanvas(wBmpC, 2.3), false, 2, 2, initialAniso);
  woodRoughness = configureCanvasTexture(buildRoughnessCanvas(wBmpC, 0.6, 0.92, true), false, 2, 2, initialAniso);
  woodAo = configureCanvasTexture(buildAoCanvas(wBmpC, 0.48), false, 2, 2, initialAniso);
  camoNormal = configureCanvasTexture(buildSobelNormalCanvas(mBmpC, 2.2), false, 1.8, 1.8, initialAniso);
  camoRoughness = configureCanvasTexture(buildRoughnessCanvas(mBmpC, 0.34, 0.72, true), false, 1.8, 1.8, initialAniso);
  };

  const step6SobelBatchB = () => {
  // Build Sobel normal, roughness & AO textures (Batch B: Bark, Foliage, Road, Water, Fabric, Metal, Props, Koda Fur)
  barkNormal = configureCanvasTexture(buildSobelNormalCanvas(bColC, 2.8), false, 2, 3, initialAniso);
  barkRoughness = configureCanvasTexture(buildRoughnessCanvas(bColC, 0.78, 0.98, true), false, 2, 3, initialAniso);
  foliageNormal = configureCanvasTexture(buildSobelNormalCanvas(fColC, 2.5), false, 2, 2, initialAniso);
  roadNormal = configureCanvasTexture(buildSobelNormalCanvas(rdC, 2.1), false, 1, 18, initialAniso);
  waterNormal = configureCanvasTexture(buildSobelNormalCanvas(wWaveC, 2.1), false, 7, 26, initialAniso);
  fabricNormal = configureCanvasTexture(buildSobelNormalCanvas(fabC, 1.45), false, 4, 4, initialAniso);
  metalRoughness = configureCanvasTexture(metC, false, 2, 2, initialAniso);
  sandbagNormal = configureCanvasTexture(buildSobelNormalCanvas(sbC, 2.3), false, 1.5, 1.5, initialAniso);
  crateNormal = configureCanvasTexture(buildSobelNormalCanvas(crC, 2.4), false, 1, 1, initialAniso);
  carbonWeaveNormal = configureCanvasTexture(buildSobelNormalCanvas(cfC, 1.8), false, 3, 3, initialAniso);
  hexGripNormal = configureCanvasTexture(buildSobelNormalCanvas(hxC, 2.1), false, 2, 2, initialAniso);
  kodaFurNormal = configureCanvasTexture(buildSobelNormalCanvas(kodaFurC, 2.35), false, 3, 3, initialAniso);
  kodaFurRoughness = configureCanvasTexture(buildRoughnessCanvas(kodaFurC, 0.74, 0.96, true), false, 3, 3, initialAniso);
  };

  const finalize = (): ProceduralTextureSet => {
  // Load high-res photorealistic albedos and asynchronously upgrade their Sobel normal/roughness/AO maps (512px mobile, 1024px desktop hardware GPU)
  const terrainAlbedo = loadPbrImageWithDerivedMaps(
    loader,
    forestGroundUrl,
    26,
    26,
    initialAniso,
    terrainNormal,
    terrainRoughness,
    terrainAo,
    2.4,
    0.72,
    0.96,
    true,
    0.52,
    pbrDerivedSize,
  );
  const concreteAlbedo = loadPbrImageWithDerivedMaps(
    loader,
    bunkerConcreteUrl,
    2.5,
    2.5,
    initialAniso,
    concreteNormal,
    concreteRoughness,
    concreteAo,
    2.6,
    0.56,
    0.92,
    true,
    0.45,
    pbrDerivedSize,
  );
  const woodAlbedo = loadPbrImageWithDerivedMaps(
    loader,
    cabinTimberUrl,
    2,
    2,
    initialAniso,
    woodNormal,
    woodRoughness,
    woodAo,
    2.3,
    0.6,
    0.92,
    true,
    0.48,
    pbrDerivedSize,
  );

  const terrainBump = configureCanvasTexture(tBmpC, false, 26, 26, initialAniso);
  const concreteBump = configureCanvasTexture(cBmpC, false, 2.5, 2.5, initialAniso);
  const woodBump = configureCanvasTexture(wBmpC, false, 2, 2, initialAniso);
  const camoAlbedo = configureCanvasTexture(mColC, true, 1.8, 1.8, initialAniso);
  const camoBump = configureCanvasTexture(mBmpC, false, 1.8, 1.8, initialAniso);
  const barkAlbedo = configureCanvasTexture(bColC, true, 2, 3, initialAniso);
  const foliageAlbedo = configureCanvasTexture(fColC, true, 2, 2, initialAniso);
  const skullMaskAlbedo = configureCanvasTexture(skC, true, 1, 1, initialAniso);
  skullMaskAlbedo.wrapS = THREE.ClampToEdgeWrapping;
  skullMaskAlbedo.wrapT = THREE.ClampToEdgeWrapping;
  const roadAlbedo = configureCanvasTexture(rdC, true, 1, 18, initialAniso);
  const sandbagAlbedo = configureCanvasTexture(sbC, true, 1.5, 1.5, initialAniso);
  const crateAlbedo = configureCanvasTexture(crC, true, 1, 1, initialAniso);
  const carbonWeaveAlbedo = configureCanvasTexture(cfC, true, 3, 3, initialAniso);
  const hazardStripeAlbedo = configureCanvasTexture(hzC, true, 1.4, 1.4, initialAniso);
  const kodaFurAlbedo = configureCanvasTexture(kodaFurC, true, 3, 3, initialAniso);

  const filterableTextures: THREE.Texture[] = [
    terrainAlbedo,
    terrainBump,
    terrainNormal,
    terrainRoughness,
    terrainAo,
    concreteAlbedo,
    concreteBump,
    concreteNormal,
    concreteRoughness,
    concreteAo,
    woodAlbedo,
    woodBump,
    woodNormal,
    woodRoughness,
    woodAo,
    camoAlbedo,
    camoBump,
    camoNormal,
    camoRoughness,
    barkAlbedo,
    barkNormal,
    barkRoughness,
    foliageAlbedo,
    foliageNormal,
    skullMaskAlbedo,
    roadAlbedo,
    roadNormal,
    waterNormal,
    fabricNormal,
    metalRoughness,
    sandbagAlbedo,
    sandbagNormal,
    crateAlbedo,
    crateNormal,
    carbonWeaveAlbedo,
    carbonWeaveNormal,
    hazardStripeAlbedo,
    hexGripNormal,
    kodaFurAlbedo,
    kodaFurNormal,
    kodaFurRoughness,
  ];

  const hasReadyImageData = (tex: THREE.Texture): boolean => {
    const img = tex.image as
      | (HTMLImageElement & { width?: number; height?: number; complete?: boolean; naturalWidth?: number })
      | HTMLCanvasElement
      | { width?: number; height?: number }
      | undefined;
    if (!img) return false;
    if (typeof HTMLImageElement !== 'undefined' && img instanceof HTMLImageElement) {
      return img.complete && img.naturalWidth > 0;
    }
    return Boolean(img.width && img.height);
  };

  const setAnisotropy = (anisotropy: number) => {
    const clamped = Math.max(1, Math.min(maxAnisotropy || 1, Math.floor(anisotropy)));
    for (const tex of filterableTextures) {
      if (tex.anisotropy !== clamped) {
        tex.anisotropy = clamped;
        if (hasReadyImageData(tex)) {
          tex.needsUpdate = true;
        }
      }
    }
  };

  return {
    terrainAlbedo,
    terrainBump,
    terrainNormal,
    terrainRoughness,
    terrainAo,
    concreteAlbedo,
    concreteBump,
    concreteNormal,
    concreteRoughness,
    concreteAo,
    woodAlbedo,
    woodBump,
    woodNormal,
    woodRoughness,
    woodAo,
    camoAlbedo,
    camoBump,
    camoNormal,
    camoRoughness,
    barkAlbedo,
    barkNormal,
    barkRoughness,
    foliageAlbedo,
    foliageNormal,
    skullMaskAlbedo,
    roadAlbedo,
    roadNormal,
    waterNormal,
    fabricNormal,
    metalRoughness,
    sandbagAlbedo,
    sandbagNormal,
    crateAlbedo,
    crateNormal,
    carbonWeaveAlbedo,
    carbonWeaveNormal,
    hazardStripeAlbedo,
    hexGripNormal,
    kodaFurAlbedo,
    kodaFurNormal,
    kodaFurRoughness,
    contactShadow,
    setAnisotropy,
    dispose: () => {
      for (const tex of filterableTextures) {
        tex.dispose();
      }
      contactShadow.dispose();
    },
  };
  };

  return {
    steps: [
      step0BaseTerrainConcreteWood,
      step1CamoBarkFoliage,
      step2MaskRoadWater,
      step3FabricMetalSandbag,
      step4CrateCarbonHazardHex,
      step5SobelBatchA,
      step6SobelBatchB,
    ],
    finalize,
  };
}

export function createProceduralTextures(
  maxAnisotropy: number,
  maxTextureSize = 4096,
  isSoftwareGl = false,
): ProceduralTextureSet {
  const plan = createProceduralTextureBuildPlan(maxAnisotropy, maxTextureSize, isSoftwareGl);
  for (const step of plan.steps) {
    step();
  }
  return plan.finalize();
}

function registerSharedProceduralTextureSet(
  key: string,
  rawSet: ProceduralTextureSet,
): ProceduralTextureSet {
  const rawDispose = rawSet.dispose;
  const sharedWrapper: ProceduralTextureSet = {
    ...rawSet,
    // Retain shared textures across hot restarts; full cleanup happens via clearTextureCache(true).
    dispose: () => {},
  };
  sharedProceduralTextureSets.set(key, { set: sharedWrapper, rawDispose });
  return sharedWrapper;
}

/**
 * Returns a cached shared ProceduralTextureSet keyed by texture tier so engine retries
 * or restarts reuse all 38 procedural & PBR textures without reallocating GPU memory.
 */
export function getSharedProceduralTextureSet(
  maxAnisotropy: number,
  maxTextureSize = 4096,
  isSoftwareGl = false,
): ProceduralTextureSet {
  const key = `${Math.max(1, Math.min(16, Math.floor(maxAnisotropy || 1)))}_${maxTextureSize >= 4096 ? 4096 : maxTextureSize >= 2048 ? 2048 : 1024}_${isSoftwareGl ? 'sw' : 'hw'}`;
  const cached = sharedProceduralTextureSets.get(key);
  if (cached) {
    recordTextureCacheHit();
    return cached.set;
  }
  recordTextureCacheMiss();
  const rawSet = createProceduralTextures(maxAnisotropy, maxTextureSize, isSoftwareGl);
  return registerSharedProceduralTextureSet(key, rawSet);
}

const inflightProceduralSetPromises = new Map<string, Promise<ProceduralTextureSet>>();

/**
 * Genuine time-sliced asynchronous builder for preparing the shared ProceduralTextureSet
 * during the startup sequence — yields to the browser/WebView between procedural canvas
 * and Sobel normal/roughness/AO chunks so SKIP INTRO taps and video decode never stall at 18%.
 * Deduplicates concurrent requests for the same tier key.
 */
export function prepareSharedProceduralTextureSetAsync(
  maxAnisotropy: number,
  maxTextureSize = 4096,
  isSoftwareGl = false,
  onSliceProgress?: (fraction: number) => void,
): Promise<ProceduralTextureSet> {
  const key = `${Math.max(1, Math.min(16, Math.floor(maxAnisotropy || 1)))}_${maxTextureSize >= 4096 ? 4096 : maxTextureSize >= 2048 ? 2048 : 1024}_${isSoftwareGl ? 'sw' : 'hw'}`;
  const cached = sharedProceduralTextureSets.get(key);
  if (cached) {
    recordTextureCacheHit();
    onSliceProgress?.(1);
    return Promise.resolve(cached.set);
  }
  const inflight = inflightProceduralSetPromises.get(key);
  if (inflight) {
    return inflight;
  }

  const p = new Promise<ProceduralTextureSet>((resolve, reject) => {
    const plan = createProceduralTextureBuildPlan(maxAnisotropy, maxTextureSize, isSoftwareGl);
    const totalSteps = plan.steps.length + 1;
    let stepIndex = 0;
    recordTextureCacheMiss();
    onSliceProgress?.(0.08);

    const runNextChunk = () => {
      scheduleMicroSlice(() => {
        try {
          const sliceStart = typeof performance !== 'undefined' ? performance.now() : Date.now();
          while (stepIndex < plan.steps.length) {
            plan.steps[stepIndex]();
            stepIndex += 1;
            onSliceProgress?.(Math.min(0.92, stepIndex / totalSteps));
            const elapsed = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - sliceStart;
            if (elapsed >= 10 && stepIndex < plan.steps.length) {
              runNextChunk();
              return;
            }
          }
          const rawSet = plan.finalize();
          const shared = registerSharedProceduralTextureSet(key, rawSet);
          onSliceProgress?.(1);
          inflightProceduralSetPromises.delete(key);
          resolve(shared);
        } catch (err) {
          inflightProceduralSetPromises.delete(key);
          reject(err);
        }
      });
    };

    runNextChunk();
  });

  inflightProceduralSetPromises.set(key, p);
  return p;
}

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  ACCESSORY_CATALOG,
  ATTACHED_ASSETS,
  isBundledLocalAssetPresent,
  OUTFIT_CATALOG,
  WEAPON_SKIN_CATALOG,
} from './data';
import {
  BridgeDeckSurface,
  MISTFALL_BRIDGE_DECK,
  WATER_LEVEL,
  groundHeightAt,
  isWaterAt,
  riverCenterX,
} from './rules';
import type { ProceduralTextureSet } from './textures';
import { acquireCachedCanvasTexture } from './textureCache';
import {
  AccessoryId,
  EnemyFaction,
  OutfitId,
  SquadmateId,
  VehicleType,
  WeaponId,
  WeaponSkinId,
} from './types';
import { buildAlpineTerrain, type AlpineTerrainRig } from './terrain';
import { buildReflectiveMistfallWater, type ReflectiveWaterRig } from './water';
import { buildTacticalHelicopterModel, type TacticalHelicopterRig } from './helicopter';
import type {
  BuildingGlbAnchor,
  PolyHavenPbrTargets,
  SkinnedCharacterController,
} from './assetPipeline';
import { applyMicroDetailPbrShader, ensureUv2Attribute } from './shaders';

const SHARED_PRIMITIVE_GEO_CACHE = new Map<string, THREE.BufferGeometry>();
const SHARED_STATIC_MAT_CACHE = new Map<string, THREE.MeshStandardMaterial>();
let _sharedGeoHits = 0;
let _sharedGeoMisses = 0;
let _sharedCacheActiveUsers = 0;

function cacheKeyNum(n: number | undefined): string {
  return n === undefined ? '_' : String(Math.round(n * 10000) / 10000);
}

function acquireSharedGeo<T extends THREE.BufferGeometry>(key: string, factory: () => T): T {
  const existing = SHARED_PRIMITIVE_GEO_CACHE.get(key) as T | undefined;
  if (existing) {
    _sharedGeoHits += 1;
    return existing;
  }
  _sharedGeoMisses += 1;
  const created = factory();
  created.userData.sharedCached = true;
  SHARED_PRIMITIVE_GEO_CACHE.set(key, created);
  return created;
}

export function acquireSharedPrimitiveCacheUser(): number {
  _sharedCacheActiveUsers += 1;
  return _sharedCacheActiveUsers;
}

export function disposeSharedPrimitiveCache(): void {
  for (const geo of SHARED_PRIMITIVE_GEO_CACHE.values()) {
    geo.dispose();
  }
  SHARED_PRIMITIVE_GEO_CACHE.clear();
  for (const mat of SHARED_STATIC_MAT_CACHE.values()) {
    mat.dispose();
  }
  SHARED_STATIC_MAT_CACHE.clear();
}

export function releaseSharedPrimitiveCacheUser(): number {
  _sharedCacheActiveUsers = Math.max(0, _sharedCacheActiveUsers - 1);
  if (_sharedCacheActiveUsers === 0) {
    disposeSharedPrimitiveCache();
  }
  return _sharedCacheActiveUsers;
}

export function getSharedPrimitiveCacheStats(): {
  cachedGeometries: number;
  cachedMaterials: number;
  hits: number;
  misses: number;
  activeUsers: number;
} {
  return {
    cachedGeometries: SHARED_PRIMITIVE_GEO_CACHE.size,
    cachedMaterials: SHARED_STATIC_MAT_CACHE.size,
    hits: _sharedGeoHits,
    misses: _sharedGeoMisses,
    activeUsers: _sharedCacheActiveUsers,
  };
}

export function getSharedBoxGeometry(
  w = 1,
  h = 1,
  d = 1,
  ws?: number,
  hs?: number,
  ds?: number,
): THREE.BoxGeometry {
  const key = `box:${cacheKeyNum(w)},${cacheKeyNum(h)},${cacheKeyNum(d)},${cacheKeyNum(ws)},${cacheKeyNum(hs)},${cacheKeyNum(ds)}`;
  return acquireSharedGeo(key, () => new THREE.BoxGeometry(w, h, d, ws, hs, ds));
}

export function getSharedCylinderGeometry(
  rt = 1,
  rb = 1,
  h = 1,
  rs?: number,
  hs?: number,
  openEnded?: boolean,
  thetaStart?: number,
  thetaLength?: number,
): THREE.CylinderGeometry {
  const key = `cyl:${cacheKeyNum(rt)},${cacheKeyNum(rb)},${cacheKeyNum(h)},${cacheKeyNum(rs)},${cacheKeyNum(hs)},${openEnded ? 1 : 0},${cacheKeyNum(thetaStart)},${cacheKeyNum(thetaLength)}`;
  return acquireSharedGeo(
    key,
    () => new THREE.CylinderGeometry(rt, rb, h, rs, hs, openEnded, thetaStart, thetaLength),
  );
}

/**
 * Shared multi-point sculpted LatheGeometry profile helper (chamfered/tapered/contoured meshes).
 */
export function getSharedLatheProfileGeometry(
  keySuffix: string,
  profilePoints: Array<[number, number]>,
  segments = 12,
  phiStart = 0,
  phiLength = Math.PI * 2,
): THREE.LatheGeometry {
  const key = `lathe:${keySuffix}:${cacheKeyNum(segments)}:${cacheKeyNum(phiStart)}:${cacheKeyNum(phiLength)}`;
  return acquireSharedGeo(key, () => {
    const pts = profilePoints.map(([r, y]) => new THREE.Vector2(Math.max(0.0005, r), y));
    const geo = new THREE.LatheGeometry(pts, segments, phiStart, phiLength);
    geo.computeVertexNormals();
    return geo;
  });
}

/**
 * Contoured LatheGeometry shaft/vessel replacement for rigid cylinders:
 * adds beveled crown/base rims (or flared open shell rims when openEnded=true) and subtle mid-profile contour.
 */
export function getSharedSculptedShaftGeometry(
  rt = 1,
  rb = 1,
  h = 1,
  rs = 12,
  openEnded = false,
  phiStart = 0,
  phiLength = Math.PI * 2,
  midBulge = 1.02,
): THREE.LatheGeometry {
  const halfH = h * 0.5;
  const rMid = (rt + rb) * 0.5 * midBulge;
  const rBottom = Math.max(0.0005, rb);
  const rTop = Math.max(0.0005, rt);
  const key = `shaft:${cacheKeyNum(rt)},${cacheKeyNum(rb)},${cacheKeyNum(h)},${cacheKeyNum(rs)},${openEnded ? 1 : 0},${cacheKeyNum(phiStart)},${cacheKeyNum(phiLength)},${cacheKeyNum(midBulge)}`;
  return acquireSharedGeo(key, () => {
    const pts = openEnded
      ? [
          new THREE.Vector2(rBottom * 0.99, -halfH),
          new THREE.Vector2(rBottom, -halfH * 0.65),
          new THREE.Vector2(rMid, 0),
          new THREE.Vector2(rTop, halfH * 0.65),
          new THREE.Vector2(rTop * 0.99, halfH),
        ]
      : [
          new THREE.Vector2(0.0005, -halfH),
          new THREE.Vector2(rBottom * 0.92, -halfH),
          new THREE.Vector2(rBottom, -halfH * 0.86),
          new THREE.Vector2(rMid, 0),
          new THREE.Vector2(rTop, halfH * 0.86),
          new THREE.Vector2(rTop * 0.92, halfH),
          new THREE.Vector2(0.0005, halfH),
        ];
    const geo = new THREE.LatheGeometry(pts, rs, phiStart, phiLength);
    geo.computeVertexNormals();
    return geo;
  });
}

export function getSharedSphereGeometry(
  r = 1,
  ws?: number,
  hs?: number,
  phiStart?: number,
  phiLength?: number,
  thetaStart?: number,
  thetaLength?: number,
): THREE.SphereGeometry {
  const key = `sph:${cacheKeyNum(r)},${cacheKeyNum(ws)},${cacheKeyNum(hs)},${cacheKeyNum(phiStart)},${cacheKeyNum(phiLength)},${cacheKeyNum(thetaStart)},${cacheKeyNum(thetaLength)}`;
  return acquireSharedGeo(
    key,
    () => new THREE.SphereGeometry(r, ws, hs, phiStart, phiLength, thetaStart, thetaLength),
  );
}

export function getSharedCapsuleGeometry(
  r = 1,
  len = 1,
  capSegs?: number,
  radSegs?: number,
): THREE.CapsuleGeometry {
  const key = `cap:${cacheKeyNum(r)},${cacheKeyNum(len)},${cacheKeyNum(capSegs)},${cacheKeyNum(radSegs)}`;
  return acquireSharedGeo(key, () => new THREE.CapsuleGeometry(r, len, capSegs, radSegs));
}

export function getSharedConeGeometry(
  r = 1,
  h = 1,
  rs?: number,
  hs?: number,
  openEnded?: boolean,
  thetaStart?: number,
  thetaLength?: number,
): THREE.ConeGeometry {
  const key = `cone:${cacheKeyNum(r)},${cacheKeyNum(h)},${cacheKeyNum(rs)},${cacheKeyNum(hs)},${openEnded ? 1 : 0},${cacheKeyNum(thetaStart)},${cacheKeyNum(thetaLength)}`;
  return acquireSharedGeo(
    key,
    () => new THREE.ConeGeometry(r, h, rs, hs, openEnded, thetaStart, thetaLength),
  );
}

export function getSharedTorusGeometry(
  r = 1,
  tube = 0.4,
  rs?: number,
  ts?: number,
  arc?: number,
): THREE.TorusGeometry {
  const key = `tor:${cacheKeyNum(r)},${cacheKeyNum(tube)},${cacheKeyNum(rs)},${cacheKeyNum(ts)},${cacheKeyNum(arc)}`;
  return acquireSharedGeo(key, () => new THREE.TorusGeometry(r, tube, rs, ts, arc));
}

export function getSharedPlaneGeometry(
  w = 1,
  h = 1,
  ws?: number,
  hs?: number,
): THREE.PlaneGeometry {
  const key = `pln:${cacheKeyNum(w)},${cacheKeyNum(h)},${cacheKeyNum(ws)},${cacheKeyNum(hs)}`;
  return acquireSharedGeo(key, () => new THREE.PlaneGeometry(w, h, ws, hs));
}

export function getSharedRingGeometry(
  inner = 0.5,
  outer = 1,
  thetaSegs?: number,
): THREE.RingGeometry {
  const key = `rng:${cacheKeyNum(inner)},${cacheKeyNum(outer)},${cacheKeyNum(thetaSegs)}`;
  return acquireSharedGeo(key, () => new THREE.RingGeometry(inner, outer, thetaSegs));
}

export function getSharedCircleGeometry(r = 1, segs?: number): THREE.CircleGeometry {
  const key = `cir:${cacheKeyNum(r)},${cacheKeyNum(segs)}`;
  return acquireSharedGeo(key, () => new THREE.CircleGeometry(r, segs));
}

function getSharedStaticStandardMaterial(
  key: string,
  params: THREE.MeshStandardMaterialParameters,
): THREE.MeshStandardMaterial {
  const existing = SHARED_STATIC_MAT_CACHE.get(key);
  if (existing) return existing;
  const mat = new THREE.MeshStandardMaterial(params);
  mat.userData.sharedCached = true;
  SHARED_STATIC_MAT_CACHE.set(key, mat);
  return mat;
}

/**
 * Normalizes a BufferGeometry to non-indexed form with uniform (position, normal, uv)
 * attributes so `mergeGeometries` succeeds reliably across Box/Cylinder/Sphere/Capsule primitives.
 */
function normalizeGeoForMerge(
  source: THREE.BufferGeometry,
  matrix: THREE.Matrix4,
): THREE.BufferGeometry | null {
  if (!source.attributes.position) return null;
  const g = source.index ? source.toNonIndexed() : source.clone();
  g.applyMatrix4(matrix);
  const posAttr = g.attributes.position;
  if (!posAttr || posAttr.count === 0) {
    g.dispose();
    return null;
  }
  if (!g.attributes.normal) {
    g.computeVertexNormals();
  }
  if (!g.attributes.uv) {
    const uvs = new Float32Array(posAttr.count * 2);
    g.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  }
  for (const attrName of Object.keys(g.attributes)) {
    if (attrName !== 'position' && attrName !== 'normal' && attrName !== 'uv') {
      g.deleteAttribute(attrName);
    }
  }
  g.clearGroups();
  return g;
}

/**
 * Merges static direct-child `THREE.Mesh` objects inside `group` by material reference,
 * dramatically cutting GPU draw calls and geometry object counts while preserving shadows
 * and keeping animated/toggled objects listed in `skipSet` untouched.
 */
function mergeStaticGroupByMaterial(
  group: THREE.Group,
  skipSet?: Set<THREE.Object3D>,
): THREE.Mesh[] {
  const buckets = new Map<
    THREE.Material,
    { meshes: THREE.Mesh[]; castShadow: boolean; receiveShadow: boolean }
  >();

  for (const child of [...group.children]) {
    if (skipSet?.has(child)) continue;
    const mesh = child as THREE.Mesh;
    if (!mesh.isMesh || !mesh.geometry || Array.isArray(mesh.material)) continue;
    if (mesh.children.length > 0) continue;
    const mat = mesh.material;
    let bucket = buckets.get(mat);
    if (!bucket) {
      bucket = { meshes: [], castShadow: false, receiveShadow: false };
      buckets.set(mat, bucket);
    }
    bucket.meshes.push(mesh);
    if (mesh.castShadow) bucket.castShadow = true;
    if (mesh.receiveShadow) bucket.receiveShadow = true;
  }

  const created: THREE.Mesh[] = [];
  for (const [mat, bucket] of buckets.entries()) {
    if (bucket.meshes.length < 2) {
      if (bucket.meshes.length === 1) created.push(bucket.meshes[0]);
      continue;
    }
    const geos: THREE.BufferGeometry[] = [];
    for (const m of bucket.meshes) {
      m.updateMatrix();
      const norm = normalizeGeoForMerge(m.geometry, m.matrix);
      if (norm) geos.push(norm);
    }
    if (geos.length < 2) {
      geos.forEach((g) => g.dispose());
      bucket.meshes.forEach((m) => created.push(m));
      continue;
    }
    const mergedGeo = mergeGeometries(geos, false);
    geos.forEach((g) => g.dispose());
    if (!mergedGeo) {
      bucket.meshes.forEach((m) => created.push(m));
      continue;
    }
    mergedGeo.computeBoundingSphere();
    for (const m of bucket.meshes) {
      group.remove(m);
      if (!m.geometry.userData?.sharedCached) {
        m.geometry.dispose();
      }
    }
    const mergedMesh = new THREE.Mesh(mergedGeo, mat);
    mergedMesh.castShadow = bucket.castShadow;
    mergedMesh.receiveShadow = bucket.receiveShadow;
    group.add(mergedMesh);
    created.push(mergedMesh);
  }
  return created;
}

/**
 * Normalizes a BufferGeometry with world/local matrix transform and bakes a flat linear vertex color
 * so multiple untextured opaque PBR meshes can merge into a single GPU draw call.
 */
function normalizeGeoWithVertexColor(
  source: THREE.BufferGeometry,
  matrix: THREE.Matrix4,
  color: THREE.Color,
  emissive?: THREE.Color,
  emissiveIntensity = 1,
): THREE.BufferGeometry | null {
  const g = normalizeGeoForMerge(source, matrix);
  if (!g) return null;
  const posAttr = g.attributes.position;
  const count = posAttr.count;
  const colors = new Float32Array(count * 3);
  const eBoost = emissive ? 0.35 * emissiveIntensity : 0;
  const r = Math.min(1, color.r + (emissive ? emissive.r * eBoost : 0));
  const gr = Math.min(1, color.g + (emissive ? emissive.g * eBoost : 0));
  const b = Math.min(1, color.b + (emissive ? emissive.b * eBoost : 0));
  for (let i = 0; i < count; i++) {
    colors[i * 3] = r;
    colors[i * 3 + 1] = gr;
    colors[i * 3 + 2] = b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return g;
}

function isBakeableOpaqueMat(mat: THREE.Material): mat is THREE.MeshStandardMaterial {
  if (!(mat instanceof THREE.MeshStandardMaterial)) return false;
  if (mat.transparent || mat.opacity < 0.99 || mat.alphaMap) return false;
  if (mat.map || mat.emissiveMap) return false;
  return true;
}

/**
 * Merges opaque direct-child MeshStandardMaterial/MeshPhysicalMaterial meshes inside a group into a
 * single vertex-colored Mesh (preserving exact per-part albedo colors and shared normal/roughness detail
 * while cutting articulated limb draw calls to 1 per limb).
 */
function mergeGroupToVertexColorMesh(
  group: THREE.Group,
  skipSet?: Set<THREE.Object3D>,
  skipMaterials?: Set<THREE.Material>,
  outReplacedMeshes?: THREE.Mesh[],
  castShadowOverride?: boolean,
): THREE.Mesh | null {
  const candidates: THREE.Mesh[] = [];
  let castShadow = false;
  let receiveShadow = false;
  let roughSum = 0;
  let metalSum = 0;
  let envSum = 0;
  let hasDoubleSide = false;

  for (const child of [...group.children]) {
    if (skipSet?.has(child)) continue;
    const mesh = child as THREE.Mesh;
    if (!mesh.isMesh || !mesh.visible || !mesh.geometry || Array.isArray(mesh.material)) continue;
    if (mesh.children.length > 0) continue;
    if (skipMaterials?.has(mesh.material)) continue;
    if (!isBakeableOpaqueMat(mesh.material)) continue;
    candidates.push(mesh);
    if (mesh.castShadow) castShadow = true;
    if (mesh.receiveShadow) receiveShadow = true;
    if (mesh.material.side === THREE.DoubleSide) hasDoubleSide = true;
    roughSum += mesh.material.roughness;
    metalSum += mesh.material.metalness;
    envSum += typeof mesh.material.envMapIntensity === 'number' ? mesh.material.envMapIntensity : 0.75;
  }

  if (candidates.length < 2) return null;

  const geos: THREE.BufferGeometry[] = [];
  for (const m of candidates) {
    m.updateMatrix();
    const mat = m.material as THREE.MeshStandardMaterial;
    const norm = normalizeGeoWithVertexColor(
      m.geometry,
      m.matrix,
      mat.color,
      mat.emissive,
      mat.emissiveIntensity,
    );
    if (norm) geos.push(norm);
  }
  if (geos.length < 2) {
    geos.forEach((g) => g.dispose());
    return null;
  }
  const mergedGeo = mergeGeometries(geos, false);
  geos.forEach((g) => g.dispose());
  if (!mergedGeo) return null;
  mergedGeo.computeBoundingSphere();

  for (const m of candidates) {
    if (outReplacedMeshes) outReplacedMeshes.push(m);
    group.remove(m);
    if (!m.geometry.userData?.sharedCached) {
      m.geometry.dispose();
    }
  }

  const avgRough = Math.max(0.35, Math.min(0.92, roughSum / candidates.length));
  const avgMetal = Math.max(0.0, Math.min(0.35, metalSum / candidates.length));
  const avgEnv = Math.max(0.28, Math.min(0.90, envSum / candidates.length));
  const bakedMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: avgRough,
    metalness: avgMetal,
    envMapIntensity: avgEnv,
    side: hasDoubleSide ? THREE.DoubleSide : THREE.FrontSide,
  });
  const mergedMesh = new THREE.Mesh(mergedGeo, bakedMat);
  mergedMesh.castShadow = castShadowOverride !== undefined ? castShadowOverride : castShadow;
  mergedMesh.receiveShadow = receiveShadow;
  group.add(mergedMesh);
  return mergedMesh;
}

const _bakedColorTmp = new THREE.Color();
let _bakeSampleCtx: CanvasRenderingContext2D | null | undefined;

function getBakeSampleCtx(): CanvasRenderingContext2D | null {
  if (_bakeSampleCtx !== undefined) return _bakeSampleCtx;
  if (typeof document === 'undefined') {
    _bakeSampleCtx = null;
    return null;
  }
  const c = document.createElement('canvas');
  c.width = 4;
  c.height = 4;
  _bakeSampleCtx = c.getContext('2d', { willReadFrequently: true });
  return _bakeSampleCtx;
}

/**
 * Computes the true linear albedo color of a MeshStandardMaterial — including sampling the
 * average color of procedural CanvasTextures (`mat.map`) once via a 4x4 scratch canvas and
 * caching it — so vertex-color limb baking preserves rich olive, camo, skin, tan armor, and
 * gunmetal contrast with zero Canvas2D readback warnings.
 */
function sampleMaterialBakedColor(mat: THREE.MeshStandardMaterial): THREE.Color {
  const base = mat.color ? mat.color.clone() : new THREE.Color(0x666c74);
  const map = mat.map;
  if (!map) return base;
  const cached = map.userData?.__bakedAvgColor as THREE.Color | undefined;
  if (cached) {
    return base.multiply(cached);
  }
  const img = map.image as CanvasImageSource & { width?: number; height?: number } | undefined;
  if (img && (img.width ?? 0) > 0 && (img.height ?? 0) > 0) {
    try {
      const ctx = getBakeSampleCtx();
      if (ctx) {
        ctx.clearRect(0, 0, 4, 4);
        ctx.drawImage(img, 0, 0, 4, 4);
        const data = ctx.getImageData(0, 0, 4, 4).data;
        let rSum = 0;
        let gSum = 0;
        let bSum = 0;
        let samples = 0;
        for (let i = 0; i < data.length; i += 4) {
          if (data[i + 3] > 20) {
            rSum += data[i] / 255;
            gSum += data[i + 1] / 255;
            bSum += data[i + 2] / 255;
            samples++;
          }
        }
        if (samples > 0) {
          const avg = new THREE.Color().setRGB(
            rSum / samples,
            gSum / samples,
            bSum / samples,
            THREE.SRGBColorSpace,
          );
          if (!map.userData) map.userData = {};
          map.userData.__bakedAvgColor = avg;
          return base.multiply(avg);
        }
      }
    } catch {
      // Fall back to base material color in non-2D / cross-origin contexts
    }
  }
  return base;
}

/**
 * Recursively bakes all visible opaque meshes inside an articulated limb root (including nested
 * sub-groups like forearmPivot, shinPivot, breatherGroup, or eyeGroup) into ONE single
 * vertex-colored PBR Mesh attached directly to `limbRoot` (preserving empty pivot sub-groups
 * for animation compatibility). Guarantees <= 1 draw call per articulated limb group.
 */
export function bakeLimbSubtreeToSingleMesh(
  limbRoot: THREE.Group,
  skipSet?: Set<THREE.Object3D>,
  options?: { castShadow?: boolean; name?: string; metallic?: boolean },
): THREE.Mesh | null {
  limbRoot.updateMatrixWorld(true);
  const rootInv = new THREE.Matrix4().copy(limbRoot.matrixWorld).invert();
  const relMatrix = new THREE.Matrix4();

  const meshesToBake: THREE.Mesh[] = [];
  const collect = (node: THREE.Object3D) => {
    for (const child of [...node.children]) {
      if (skipSet?.has(child)) continue;
      if (!child.visible) continue;
      const asMesh = child as THREE.Mesh;
      if (asMesh.isMesh && asMesh.geometry && !Array.isArray(asMesh.material)) {
        const mat = asMesh.material as THREE.MeshStandardMaterial;
        const skipBakedMat =
          mat.userData?.skipVertexBake === true || asMesh.userData?.skipVertexBake === true;
        if (!skipBakedMat && !mat.transparent && (mat.opacity === undefined || mat.opacity >= 0.99)) {
          meshesToBake.push(asMesh);
        }
      }
      if (child.children.length > 0) {
        collect(child);
      }
    }
  };
  collect(limbRoot);

  if (meshesToBake.length === 0) return null;

  let castShadow = false;
  let receiveShadow = false;
  let roughSum = 0;
  let metalSum = 0;
  let envSum = 0;
  let hasDoubleSide = false;
  let normalMap: THREE.Texture | null = null;
  let bumpMap: THREE.Texture | null = null;
  let roughnessMap: THREE.Texture | null = null;
  let sharedAlbedoMap: THREE.Texture | null = null;
  let allSameAlbedoMap = true;
  let mappedCount = 0;
  const geos: THREE.BufferGeometry[] = [];

  for (const m of meshesToBake) {
    relMatrix.multiplyMatrices(rootInv, m.matrixWorld);
    const mat = m.material as THREE.MeshStandardMaterial;
    if (mat.map) {
      mappedCount += 1;
      if (!sharedAlbedoMap) {
        sharedAlbedoMap = mat.map;
      } else if (sharedAlbedoMap !== mat.map) {
        allSameAlbedoMap = false;
      }
    } else {
      allSameAlbedoMap = false;
    }
  }
  const isKodaFurBake = Boolean(options?.name && /^koda_/i.test(options.name));
  const preserveAlbedoMap =
    Boolean(sharedAlbedoMap) && (allSameAlbedoMap || (isKodaFurBake && mappedCount > 0));

  for (const m of meshesToBake) {
    relMatrix.multiplyMatrices(rootInv, m.matrixWorld);
    const mat = m.material as THREE.MeshStandardMaterial;
    if (preserveAlbedoMap && mat.map === sharedAlbedoMap) {
      _bakedColorTmp.copy(mat.color ?? _bakedColorTmp.setHex(0xffffff));
    } else {
      _bakedColorTmp.copy(sampleMaterialBakedColor(mat));
    }
    const norm = normalizeGeoWithVertexColor(
      m.geometry,
      relMatrix,
      _bakedColorTmp,
      mat.emissive,
      typeof mat.emissiveIntensity === 'number' ? mat.emissiveIntensity : 0,
    );
    if (!norm) continue;
    geos.push(norm);
    if (m.castShadow) castShadow = true;
    if (m.receiveShadow) receiveShadow = true;
    if (mat.side === THREE.DoubleSide) hasDoubleSide = true;
    if (!normalMap && mat.normalMap) normalMap = mat.normalMap;
    if (!bumpMap && mat.bumpMap) bumpMap = mat.bumpMap;
    if (!roughnessMap && mat.roughnessMap) roughnessMap = mat.roughnessMap;
    roughSum += typeof mat.roughness === 'number' ? mat.roughness : 0.68;
    metalSum += typeof mat.metalness === 'number' ? mat.metalness : 0.04;
    envSum += typeof mat.envMapIntensity === 'number' ? mat.envMapIntensity : 0.30;
  }

  if (geos.length === 0) return null;

  const mergedGeo = geos.length === 1 ? geos[0] : mergeGeometries(geos, false);
  if (geos.length > 1) {
    geos.forEach((g) => g.dispose());
  }
  if (!mergedGeo) return null;
  mergedGeo.computeBoundingSphere();

  for (const m of meshesToBake) {
    if (m.parent) m.parent.remove(m);
    if (!m.geometry.userData?.sharedCached) {
      m.geometry.dispose();
    }
  }

  const count = Math.max(1, meshesToBake.length);
  const isMetallicPart =
    options?.metallic === true ||
    Boolean(options?.name && /weapon|chassis|heli|rotor|skid/i.test(options.name));
  const matParams: THREE.MeshStandardMaterialParameters = {
    color: 0xffffff,
    vertexColors: true,
    roughness: isMetallicPart
      ? Math.max(0.28, Math.min(0.48, roughSum / count))
      : Math.max(0.68, Math.min(0.94, roughSum / count)),
    metalness: isMetallicPart
      ? Math.max(0.35, Math.min(0.78, metalSum / count))
      : Math.max(0.0, Math.min(0.12, metalSum / count)),
    envMapIntensity: isKodaFurBake
      ? Math.max(0.22, Math.min(0.32, envSum / count))
      : isMetallicPart
        ? Math.max(0.38, Math.min(0.65, envSum / count))
        : Math.max(0.24, Math.min(0.42, envSum / count)),
    side: hasDoubleSide ? THREE.DoubleSide : THREE.FrontSide,
  };
  if (preserveAlbedoMap && sharedAlbedoMap) {
    sharedAlbedoMap.colorSpace = THREE.SRGBColorSpace;
    matParams.map = sharedAlbedoMap;
  }
  if (normalMap) {
    matParams.normalMap = normalMap;
    matParams.normalScale = new THREE.Vector2(isKodaFurBake ? 0.88 : 0.54, isKodaFurBake ? 0.88 : 0.54);
  }
  if (bumpMap) {
    matParams.bumpMap = bumpMap;
    matParams.bumpScale = isMetallicPart ? 0.01 : 0.008;
  }
  if (roughnessMap) {
    matParams.roughnessMap = roughnessMap;
  }
  const bakedMat = new THREE.MeshStandardMaterial(matParams);

  const mergedMesh = new THREE.Mesh(mergedGeo, bakedMat);
  mergedMesh.name = options?.name ?? `${limbRoot.name || 'limb'}_baked`;
  mergedMesh.castShadow = options?.castShadow !== undefined ? options.castShadow : castShadow;
  mergedMesh.receiveShadow = receiveShadow;
  limbRoot.add(mergedMesh);
  return mergedMesh;
}

/**
 * Counts currently visible draw calls (Mesh nodes) and rendered triangles under a character root.
 */
export function countVisibleCharacterDrawCalls(root: THREE.Object3D): {
  drawCalls: number;
  triangles: number;
} {
  let drawCalls = 0;
  let triangles = 0;
  const walk = (obj: THREE.Object3D) => {
    if (!obj.visible) return;
    const mesh = obj as THREE.Mesh;
    if (mesh.isMesh && mesh.geometry) {
      drawCalls++;
      const g = mesh.geometry;
      const tris = g.index
        ? g.index.count / 3
        : g.attributes.position
          ? g.attributes.position.count / 3
          : 0;
      triangles += Math.round(tris);
    }
    for (const child of obj.children) {
      walk(child);
    }
  };
  walk(root);
  return { drawCalls, triangles };
}

function getStaticMaterialSignature(mat: THREE.Material): string {
  const m = mat as THREE.MeshStandardMaterial & { map?: THREE.Texture | null };
  const parts: string[] = [mat.type];
  if (m.color) parts.push(`c:${m.color.getHexString()}`);
  if (m.emissive) parts.push(`e:${m.emissive.getHexString()}:${(m.emissiveIntensity ?? 1).toFixed(2)}`);
  if (typeof m.roughness === 'number') parts.push(`r:${m.roughness.toFixed(2)}`);
  if (typeof m.metalness === 'number') parts.push(`m:${m.metalness.toFixed(2)}`);
  parts.push(`o:${mat.opacity.toFixed(2)}:t:${mat.transparent ? 1 : 0}:s:${mat.side}:dw:${mat.depthWrite ? 1 : 0}:vc:${mat.vertexColors ? 1 : 0}`);
  if (m.map) parts.push(`map:${m.map.uuid}`);
  if (m.normalMap) parts.push(`nm:${m.normalMap.uuid}`);
  if (m.roughnessMap) parts.push(`rm:${m.roughnessMap.uuid}`);
  if (m.aoMap) parts.push(`ao:${m.aoMap.uuid}`);
  if (m.bumpMap) parts.push(`bm:${m.bumpMap.uuid}`);
  if (m.alphaMap) parts.push(`am:${m.alphaMap.uuid}`);
  return parts.join('|');
}

export type MobileShadowPriority = 'hero' | 'actor' | 'landmark' | 'prop';

/**
 * Centralized mobile shadow-caster policy.
 * Keeps real shadows enabled on hero, actor, and landmark meshes (and on desktop),
 * while disabling castShadow on small/interior/minor static props on mobile WebView.
 */
export function applyMobileShadowPolicy(
  mesh: THREE.Object3D,
  priority: MobileShadowPriority,
  isMobile: boolean,
): void {
  if (priority === 'hero' || priority === 'actor' || priority === 'landmark') {
    mesh.castShadow = true;
    return;
  }
  mesh.castShadow = !isMobile;
}

/**
 * Cross-world static environment batcher:
 * Traverses the static world scene (strictly skipping dynamic subtrees, InstancedMesh,
 * lights, doors, barrels, intel, vehicles, wildlife, sky, terrain, water), collapses
 * identical textured materials across all buildings/props into 1 draw call per material,
 * and bakes all untextured opaque static meshes into 3 roughness/metalness vertex-color tiers.
 */
function mergeStaticWorldByMaterial(
  scene: THREE.Scene,
  skipRoots: Set<THREE.Object3D>,
  isMobileWorld = false,
): number {
  scene.updateMatrixWorld(true);

  const staticMeshes: THREE.Mesh[] = [];
  const visit = (obj: THREE.Object3D): void => {
    if (skipRoots.has(obj)) return;
    if (
      (obj as THREE.InstancedMesh).isInstancedMesh ||
      (obj as THREE.Points).isPoints ||
      (obj as THREE.Line).isLine ||
      (obj as THREE.Sprite).isSprite
    ) {
      return;
    }
    const mesh = obj as THREE.Mesh;
    if (
      mesh.isMesh &&
      mesh.visible &&
      mesh.geometry &&
      !Array.isArray(mesh.material) &&
      !(mesh.material instanceof THREE.ShaderMaterial) &&
      mesh.children.length === 0
    ) {
      staticMeshes.push(mesh);
      return;
    }
    for (const child of obj.children) {
      visit(child);
    }
  };
  visit(scene);

  // Tier 1: Untextured opaque static meshes -> 3 vertex-colored PBR tiers (matte / semi-metal / metal)
  const vcBuckets = new Map<
    string,
    { meshes: THREE.Mesh[]; roughness: number; metalness: number; castShadow: boolean; receiveShadow: boolean }
  >();
  // Tier 2: Textured or special static meshes -> exact material appearance signature
  const matBuckets = new Map<
    string,
    { material: THREE.Material; meshes: THREE.Mesh[]; castShadow: boolean; receiveShadow: boolean }
  >();

  for (const mesh of staticMeshes) {
    const mat = mesh.material as THREE.Material;
    const worldPos = new THREE.Vector3().setFromMatrixPosition(mesh.matrixWorld);
    const inNearShadowZone = Math.hypot(worldPos.x, worldPos.z) < 38;
    const effectiveCastShadow = mesh.castShadow && inNearShadowZone;
    if (isBakeableOpaqueMat(mat)) {
      const tier =
        mat.metalness >= 0.45
          ? { key: 'vc_metal', roughness: 0.42, metalness: 0.65 }
          : mat.roughness <= 0.62
            ? { key: 'vc_painted', roughness: 0.56, metalness: 0.24 }
            : { key: 'vc_matte', roughness: 0.84, metalness: 0.08 };
      let bucket = vcBuckets.get(tier.key);
      if (!bucket) {
        bucket = {
          meshes: [],
          roughness: tier.roughness,
          metalness: tier.metalness,
          castShadow: false,
          receiveShadow: false,
        };
        vcBuckets.set(tier.key, bucket);
      }
      bucket.meshes.push(mesh);
      if (effectiveCastShadow) bucket.castShadow = true;
      if (mesh.receiveShadow) bucket.receiveShadow = true;
    } else {
      const sig = getStaticMaterialSignature(mat);
      let bucket = matBuckets.get(sig);
      if (!bucket) {
        bucket = { material: mat, meshes: [], castShadow: false, receiveShadow: false };
        matBuckets.set(sig, bucket);
      }
      bucket.meshes.push(mesh);
      if (effectiveCastShadow) bucket.castShadow = true;
      if (mesh.receiveShadow) bucket.receiveShadow = true;
    }
  }

  const batchGroup = new THREE.Group();
  batchGroup.name = 'static_world_batches';

  for (const [key, bucket] of vcBuckets.entries()) {
    if (bucket.meshes.length < 2) continue;
    const geos: THREE.BufferGeometry[] = [];
    for (const m of bucket.meshes) {
      const mat = m.material as THREE.MeshStandardMaterial;
      const norm = normalizeGeoWithVertexColor(
        m.geometry,
        m.matrixWorld,
        mat.color,
        mat.emissive,
        mat.emissiveIntensity,
      );
      if (norm) geos.push(norm);
    }
    if (geos.length < 2) {
      geos.forEach((g) => g.dispose());
      continue;
    }
    const mergedGeo = mergeGeometries(geos, false);
    geos.forEach((g) => g.dispose());
    if (!mergedGeo) continue;
    mergedGeo.computeBoundingSphere();
    for (const m of bucket.meshes) {
      m.parent?.remove(m);
      if (!m.geometry.userData?.sharedCached) {
        m.geometry.dispose();
      }
    }
    const bakedMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      roughness: bucket.roughness,
      metalness: bucket.metalness,
    });
    const mergedMesh = new THREE.Mesh(mergedGeo, bakedMat);
    mergedMesh.name = key;
    mergedMesh.castShadow = isMobileWorld ? bucket.castShadow && batchGroup.children.length < 2 : bucket.castShadow;
    mergedMesh.receiveShadow = bucket.receiveShadow;
    mergedMesh.matrixAutoUpdate = false;
    mergedMesh.updateMatrix();
    batchGroup.add(mergedMesh);
  }

  let matBatchIdx = 0;
  for (const bucket of matBuckets.values()) {
    if (bucket.meshes.length < 2) continue;
    const geos: THREE.BufferGeometry[] = [];
    for (const m of bucket.meshes) {
      const norm = normalizeGeoForMerge(m.geometry, m.matrixWorld);
      if (norm) geos.push(norm);
    }
    if (geos.length < 2) {
      geos.forEach((g) => g.dispose());
      continue;
    }
    const mergedGeo = mergeGeometries(geos, false);
    geos.forEach((g) => g.dispose());
    if (!mergedGeo) continue;
    mergedGeo.computeBoundingSphere();
    ensureUv2Attribute(mergedGeo);
    for (const m of bucket.meshes) {
      m.parent?.remove(m);
      if (!m.geometry.userData?.sharedCached) {
        m.geometry.dispose();
      }
    }
    const mergedMesh = new THREE.Mesh(mergedGeo, bucket.material);
    mergedMesh.name = `static_mat_batch_${matBatchIdx++}`;
    const staticCastAllowed = isMobileWorld
      ? bucket.castShadow && batchGroup.children.filter((c) => c.castShadow).length < 4
      : bucket.castShadow;
    mergedMesh.castShadow = staticCastAllowed;
    mergedMesh.receiveShadow = bucket.receiveShadow;
    mergedMesh.matrixAutoUpdate = false;
    mergedMesh.updateMatrix();
    batchGroup.add(mergedMesh);
  }

  batchGroup.userData.mergedStaticGroupsCount = batchGroup.children.length;
  if (batchGroup.children.length > 0) {
    scene.add(batchGroup);
  }
  return batchGroup.children.length;
}

let _sharedGltfLoader: GLTFLoader | null = null;

const LOCAL_GLTF_PATH_PATTERN = /^(?:\.\/)?(?:assets\/)?models\/[A-Za-z0-9._-]+\.(?:glb|gltf)$/i;

/**
 * Validates that an optional GLTF/GLB asset path is strictly a bundled local relative path
 * (blocks remote URLs, protocol-relative URLs, data/blob URIs, and directory traversal).
 */
export function isValidLocalGltfPath(assetPath: string): boolean {
  if (!assetPath || typeof assetPath !== 'string') return false;
  const trimmed = assetPath.trim();
  if (
    trimmed.includes('..') ||
    trimmed.includes('//') ||
    /^[a-z][a-z0-9+.-]*:/i.test(trimmed)
  ) {
    return false;
  }
  return LOCAL_GLTF_PATH_PATTERN.test(trimmed);
}

export interface LoadedGltfAsset {
  scene: THREE.Group;
  animations: THREE.AnimationClip[];
  mixer: THREE.AnimationMixer | null;
}

/**
 * Optional future local GLTF/GLB asset override hook with AnimationMixer support.
 * Strictly offline-local: rejects remote URLs, never executes at startup unless explicitly requested,
 * and degrades cleanly to `null` (procedural fallback) with zero unhandled rejections.
 */
export async function tryLoadOptionalLocalGltfWithAnimations(
  assetPath: string,
): Promise<LoadedGltfAsset | null> {
  if (!isValidLocalGltfPath(assetPath) || typeof window === 'undefined') return null;
  try {
    if (!_sharedGltfLoader) {
      _sharedGltfLoader = new GLTFLoader();
    }
    const gltf = await _sharedGltfLoader.loadAsync(assetPath.trim());
    gltf.scene.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (mesh.isMesh) {
        mesh.castShadow = true;
        mesh.receiveShadow = true;
      }
    });
    const animations = Array.isArray(gltf.animations) ? gltf.animations : [];
    const mixer = animations.length > 0 ? new THREE.AnimationMixer(gltf.scene) : null;
    return {
      scene: gltf.scene,
      animations,
      mixer,
    };
  } catch {
    return null;
  }
}

export async function tryLoadOptionalLocalGltf(assetPath: string): Promise<THREE.Group | null> {
  const loaded = await tryLoadOptionalLocalGltfWithAnimations(assetPath);
  return loaded ? loaded.scene : null;
}

export const tryLoadOptionalGltfModel = tryLoadOptionalLocalGltf;

/**
 * Cleanly disposes all geometries, materials, and embedded textures inside a loaded GLTF group.
 */
export function disposeGltfGroup(root: THREE.Object3D | null | undefined): void {
  if (!root) return;
  const seenGeos = new Set<THREE.BufferGeometry>();
  const seenMats = new Set<THREE.Material>();
  const seenTex = new Set<THREE.Texture>();

  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.geometry && !seenGeos.has(mesh.geometry)) {
      seenGeos.add(mesh.geometry);
      mesh.geometry.dispose();
    }
    if (mesh.material) {
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const mat of mats) {
        if (!mat || seenMats.has(mat)) continue;
        seenMats.add(mat);
        for (const val of Object.values(mat as unknown as Record<string, unknown>)) {
          if (val && typeof val === 'object' && (val as THREE.Texture).isTexture) {
            const tex = val as THREE.Texture;
            if (!seenTex.has(tex)) {
              seenTex.add(tex);
              tex.dispose();
            }
          }
        }
        mat.dispose();
      }
    }
  });
}

export interface HumanoidRig {
  root: THREE.Group;
  body: THREE.Group;
  head: THREE.Group;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  leftForearm: THREE.Group;
  rightForearm: THREE.Group;
  leftLeg: THREE.Group;
  rightLeg: THREE.Group;
  leftShin: THREE.Group;
  rightShin: THREE.Group;
  weaponGroup: THREE.Group;
  muzzleFlash: THREE.Mesh;
  coatMat: THREE.MeshStandardMaterial;
  armorMat: THREE.MeshStandardMaterial;
  maskMat: THREE.MeshStandardMaterial;
  accentMat: THREE.MeshStandardMaterial;
  weaponBodyMat: THREE.MeshStandardMaterial;
  weaponAccentMat: THREE.MeshStandardMaterial;
  visorMesh: THREE.Mesh;
  hoodMesh: THREE.Mesh;
  crestMesh: THREE.Mesh;
  capeMesh?: THREE.Mesh;
  hpBarGroup?: THREE.Group;
  hpBarFill?: THREE.Mesh;
  hitMeshes: THREE.Mesh[];
  eyelidLeft?: THREE.Mesh;
  eyelidRight?: THREE.Mesh;
  eyeGroup?: THREE.Group;
  blinkTimer?: number;
  nextBlinkAt?: number;
  chestBreathPivot?: THREE.Group;
  skinnedController?: SkinnedCharacterController | null;
}

export interface KodaRig {
  root: THREE.Group;
  bodyGroup: THREE.Group;
  headGroup: THREE.Group;
  tailPivot: THREE.Group;
  frontLeftLeg: THREE.Group;
  frontRightLeg: THREE.Group;
  backLeftLeg: THREE.Group;
  backRightLeg: THREE.Group;
  earLeft: THREE.Mesh;
  earRight: THREE.Mesh;
  skinnedController?: SkinnedCharacterController | null;
}

export interface VehicleRig {
  id: string;
  type: VehicleType;
  name: string;
  root: THREE.Group;
  wheels: THREE.Mesh[];
  mainRotor?: THREE.Group;
  tailRotor?: THREE.Mesh;
  seatOffset: THREE.Vector3;
  kodaOffset: THREE.Vector3;
  hp: number;
  maxHp: number;
  speed: number;
  heading: number;
  altitude: number;
}

export interface DoorObject {
  id: string;
  pivot: THREE.Group;
  worldPos: THREE.Vector3;
  open: boolean;
  currentAngle: number;
  label: string;
}

export interface DestructibleBarrel {
  id: string;
  mesh: THREE.Group;
  pos: THREE.Vector3;
  hp: number;
  exploded: boolean;
}

export interface IntelCollectible {
  id: string;
  title: string;
  mesh: THREE.Group;
  pos: THREE.Vector3;
  collected: boolean;
}

export interface WildlifeActor {
  mesh: THREE.Group;
  type: 'deer' | 'bird';
  pos: THREE.Vector3;
  angle: number;
  speed: number;
  orbitCenter: THREE.Vector3;
  orbitRadius: number;
  wingL?: THREE.Mesh;
  wingR?: THREE.Mesh;
  phase: number;
}

export interface WorldBoxCollider {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  maxY: number;
}

export interface SkyUniforms {
  uTime: { value: number };
  uSunDir: { value: THREE.Vector3 };
  uDayFactor: { value: number };
  uDuskFactor: { value: number };
  uStormFactor: { value: number };
  uZenithColor: { value: THREE.Color };
  uHorizonColor: { value: THREE.Color };
  uSunGlowColor: { value: THREE.Color };
  uCloudLitColor: { value: THREE.Color };
  uCloudShadowColor: { value: THREE.Color };
}

export interface WaterUniforms {
  uTime: { value: number };
  uSunDir: { value: THREE.Vector3 };
  uSunColor: { value: THREE.Color };
  uSkyColor: { value: THREE.Color };
  uDetailLevel: { value: number };
}

export interface FoliageUniforms {
  uTime: { value: number };
  uPlayerPos: { value: THREE.Vector3 };
  uGrassMaxDist: { value: number };
}

export type PlatformTier = 'mobile' | 'desktop_standard' | 'desktop_ultra';

export interface BuiltWorldOptions {
  isMobile?: boolean;
  platformTier?: PlatformTier;
  qualityPreset?: 'performance' | 'balanced' | 'high' | 'ultra' | 'ultra_legend';
}

/**
 * Authoritative grass instance cap per platform tier & graphics preset.
 * Guarantees lush alpine meadows without blowing up mobile triangle budgets.
 */
export function computeGrassCapacity(
  platformTier: PlatformTier,
  qualityPreset: 'performance' | 'balanced' | 'high' | 'ultra' | 'ultra_legend' = 'high',
  isSoftwareGl = false,
): number {
  if (isSoftwareGl) return 800;
  if (platformTier === 'mobile') {
    switch (qualityPreset) {
      case 'performance':
        return 800;
      case 'balanced':
        return 1400;
      case 'high':
        return 2200;
      case 'ultra':
      case 'ultra_legend':
      default:
        return 3200;
    }
  }
  switch (qualityPreset) {
    case 'performance':
      return 1800;
    case 'balanced':
      return 3200;
    case 'high':
      return 4800;
    case 'ultra':
    case 'ultra_legend':
    default:
      return 6500;
  }
}

export interface BuiltWorld {
  skyDome: THREE.Mesh;
  skyUniforms: SkyUniforms;
  terrainMesh: THREE.Mesh;
  waterMesh: THREE.Mesh;
  waterMat: THREE.MeshStandardMaterial | THREE.MeshLambertMaterial;
  waterUniforms: WaterUniforms;
  waterNormalTex: THREE.CanvasTexture;
  foliageUniforms: FoliageUniforms;
  treeTrunks: THREE.InstancedMesh;
  treeFoliageLower: THREE.InstancedMesh;
  treeFoliageMid: THREE.InstancedMesh;
  treeFoliageUpper: THREE.InstancedMesh;
  treeTrunkChunks?: Array<{ mesh: THREE.InstancedMesh; maxCount: number }>;
  treeCanopyChunks?: Array<{ mesh: THREE.InstancedMesh; maxCount: number }>;
  shrubChunks?: Array<{ mesh: THREE.InstancedMesh; maxCount: number }>;
  grassChunks?: Array<{ mesh: THREE.InstancedMesh; maxCount: number }>;
  rockChunks?: Array<{ mesh: THREE.InstancedMesh; maxCount: number }>;
  smallPropObjects?: Array<{ obj: THREE.Object3D; pos: THREE.Vector3 }>;
  buildingCullEntries?: Array<{ obj: THREE.Object3D; x: number; z: number }>;
  shrubsMesh: THREE.InstancedMesh;
  shrubMaxCount: number;
  grassMesh: THREE.InstancedMesh;
  grassMaxCount: number;
  setFoliageDensity: (
    grassRatio: number,
    shrubRatio: number,
    treeRatio?: number,
    maxGrassInstances?: number,
  ) => void;
  foliageMat: THREE.MeshStandardMaterial;
  shrubMat: THREE.MeshStandardMaterial;
  radarDish: THREE.Group;
  campfireLight: THREE.PointLight | null;
  cryptGlow: THREE.PointLight | null;
  campfireFlame: THREE.Mesh;
  doors: DoorObject[];
  barrels: DestructibleBarrel[];
  intelItems: IntelCollectible[];
  vehicles: VehicleRig[];
  wildlife: WildlifeActor[];
  colliders: WorldBoxCollider[];
  bridgeDecks: BridgeDeckSurface[];
  ladderSpots: Array<{ id: string; base: THREE.Vector3; topY: number }>;
  interactables: Array<{
    id: string;
    pos: THREE.Vector3;
    radius: number;
    label: string;
    sublabel?: string;
    actionType: 'camp_fire' | 'camp_bed' | 'camp_radio' | 'camp_crate' | 'supply';
  }>;
  alpineTerrain?: AlpineTerrainRig;
  reflectiveWater?: ReflectiveWaterRig;
  tacticalHeli?: TacticalHelicopterRig;
  reflectionSkipObjects?: THREE.Object3D[];
  buildingAnchors?: BuildingGlbAnchor[];
  pbrTargets?: PolyHavenPbrTargets;
}

function makeContactShadow(tex: THREE.CanvasTexture, radius: number): THREE.Mesh {
  const mat = new THREE.MeshBasicMaterial({
    map: tex,
    transparent: true,
    opacity: 0.5,
    depthWrite: false,
  });
  const mesh = new THREE.Mesh(getSharedCircleGeometry(radius, 20), mat);
  mesh.name = 'contact_shadow';
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = 0.025;
  return mesh;
}

/**
 * Pure eyelid blink closure curve (0 = open, 1 = fully closed over ~0.16s blink pulse).
 */
export function computeBlinkClosure(blinkTimer: number): number {
  if (blinkTimer <= 0) return 0;
  const duration = 0.16;
  const t = Math.max(0, Math.min(1, blinkTimer / duration));
  return Math.sin(t * Math.PI);
}

function getIrisTexture(irisHex: number): THREE.Texture {
  return acquireCachedCanvasTexture(
    `character:iris:128:${irisHex.toString(16)}`,
    () => {
      if (typeof document === 'undefined') {
        const irisColor = new THREE.Color(irisHex);
        const fallback = new THREE.DataTexture(
          new Uint8Array([
            Math.round(irisColor.r * 255),
            Math.round(irisColor.g * 255),
            Math.round(irisColor.b * 255),
            255,
          ]),
          1,
          1,
        );
        fallback.colorSpace = THREE.SRGBColorSpace;
        fallback.needsUpdate = true;
        return fallback;
      }

  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    // Warm off-white sclera with delicate peripheral shading
    const scleraGrad = ctx.createRadialGradient(64, 64, 18, 64, 64, 64);
    scleraGrad.addColorStop(0, '#f4f2ee');
    scleraGrad.addColorStop(0.76, '#e6ded8');
    scleraGrad.addColorStop(1, '#c8b4aa');
    ctx.fillStyle = scleraGrad;
    ctx.fillRect(0, 0, 128, 128);

    const irisColor = new THREE.Color(irisHex);
    const r = Math.round(irisColor.r * 255);
    const g = Math.round(irisColor.g * 255);
    const b = Math.round(irisColor.b * 255);

    // Outer limbal ring + striated iris gradient
    const irisGrad = ctx.createRadialGradient(64, 64, 6, 64, 64, 29);
    irisGrad.addColorStop(0, `rgb(${Math.min(255, r + 48)}, ${Math.min(255, g + 38)}, ${Math.min(255, b + 28)})`);
    irisGrad.addColorStop(0.68, `rgb(${r}, ${g}, ${b})`);
    irisGrad.addColorStop(0.92, `rgb(${Math.max(0, r - 55)}, ${Math.max(0, g - 55)}, ${Math.max(0, b - 55)})`);
    irisGrad.addColorStop(1, 'rgba(18, 16, 16, 0.92)');
    ctx.fillStyle = irisGrad;
    ctx.beginPath();
    ctx.arc(64, 64, 29, 0, Math.PI * 2);
    ctx.fill();

    // Radial iris fiber striations
    ctx.strokeStyle = 'rgba(255, 240, 210, 0.16)';
    ctx.lineWidth = 1;
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(64 + Math.cos(a) * 11, 64 + Math.sin(a) * 11);
      ctx.lineTo(64 + Math.cos(a) * 26, 64 + Math.sin(a) * 26);
      ctx.stroke();
    }

    // Deep glossy pupil + crisp corneal catchlight
    ctx.fillStyle = '#090a0c';
    ctx.beginPath();
    ctx.arc(64, 64, 11.5, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = 'rgba(255, 252, 245, 0.92)';
    ctx.beginPath();
    ctx.arc(57, 56, 3.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(255, 246, 224, 0.45)';
    ctx.beginPath();
    ctx.arc(70, 71, 1.8, 0, Math.PI * 2);
    ctx.fill();
  }
      const tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.needsUpdate = true;
      return tex;
    },
    'character_iris',
  );
}

function createPortraitFaceTexture(
  portraitUrl: string,
  baseSkinHex: number,
  isScarred = false,
): THREE.Texture {
  const cacheKey = `character:portrait:256:${portraitUrl}:${baseSkinHex.toString(16)}:${isScarred ? 1 : 0}`;
  return acquireCachedCanvasTexture(
    cacheKey,
    () => {
      const skin = new THREE.Color(baseSkinHex);
      const sr = Math.round(skin.r * 255);
      const sg = Math.round(skin.g * 255);
      const sb = Math.round(skin.b * 255);

      if (typeof document === 'undefined') {
        const fallback = new THREE.DataTexture(new Uint8Array([sr, sg, sb, 255]), 1, 1);
        fallback.colorSpace = THREE.SRGBColorSpace;
        fallback.needsUpdate = true;
        return fallback;
      }

  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    // Pre-painted warm sculpted skin tone + subtle cheek/jaw shading (zero black-box frame)
    const bgGrad = ctx.createRadialGradient(128, 118, 22, 128, 128, 138);
    bgGrad.addColorStop(0, `rgb(${Math.min(255, sr + 18)}, ${Math.min(255, sg + 14)}, ${Math.min(255, sb + 10)})`);
    bgGrad.addColorStop(0.65, `rgb(${sr}, ${sg}, ${sb})`);
    bgGrad.addColorStop(1, `rgb(${Math.max(0, sr - 38)}, ${Math.max(0, sg - 34)}, ${Math.max(0, sb - 30)})`);
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, 256, 256);

    // Subtle brow shadow, nose bridge highlight, and natural lip contour
    ctx.fillStyle = 'rgba(42, 26, 18, 0.24)';
    ctx.fillRect(62, 86, 48, 9);
    ctx.fillRect(146, 86, 48, 9);
    ctx.fillStyle = 'rgba(135, 76, 68, 0.42)';
    ctx.beginPath();
    ctx.ellipse(128, 184, 24, 7, 0, 0, Math.PI * 2);
    ctx.fill();
    if (isScarred) {
      ctx.strokeStyle = 'rgba(148, 66, 58, 0.65)';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(156, 78);
      ctx.lineTo(176, 148);
      ctx.stroke();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;

  // Asynchronously blend the real attached operator portrait onto the frontal face contour (only when bundled locally)
  if (typeof Image !== 'undefined' && portraitUrl && isBundledLocalAssetPresent(portraitUrl)) {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const c2 = canvas.getContext('2d');
      if (!c2) return;
      c2.save();
      c2.beginPath();
      c2.ellipse(128, 128, 114, 122, 0, 0, Math.PI * 2);
      c2.clip();
      // Crop upper-center facial region from square portrait
      const sx = img.width * 0.24;
      const sy = img.height * 0.10;
      const sw = img.width * 0.52;
      const sh = img.height * 0.54;
      c2.globalAlpha = 0.88;
      c2.drawImage(img, sx, sy, sw, sh, 10, 6, 236, 244);
      c2.restore();

      // Feather perimeter back into base skin tone for seamless 3D head wrapping
      const edge = c2.createRadialGradient(128, 126, 74, 128, 128, 132);
      edge.addColorStop(0, 'rgba(0,0,0,0)');
      edge.addColorStop(0.75, `rgba(${sr}, ${sg}, ${sb}, 0.22)`);
      edge.addColorStop(1, `rgba(${Math.max(0, sr - 26)}, ${Math.max(0, sg - 22)}, ${Math.max(0, sb - 18)}, 0.94)`);
      c2.fillStyle = edge;
      c2.fillRect(0, 0, 256, 256);
      tex.needsUpdate = true;
    };
    img.src = portraitUrl;
  }

      return tex;
    },
    'character_portrait',
  );
}

function attachRealisticEyesAndEyelids(
  head: THREE.Group,
  skinHex: number,
  irisHex: number,
  yPos = 0.166,
  zPos = -0.128,
): { eyeGroup: THREE.Group; eyelidLeft: THREE.Mesh; eyelidRight: THREE.Mesh } {
  const eyeGroup = new THREE.Group();
  eyeGroup.name = 'realistic_eye_group';

  const irisTex = getIrisTexture(irisHex);
  const eyeballMat = new THREE.MeshStandardMaterial({
    map: irisTex,
    roughness: 0.12,
    metalness: 0.04,
    envMapIntensity: 1.25,
  });
  const lidMat = new THREE.MeshStandardMaterial({
    color: skinHex,
    roughness: 0.68,
    metalness: 0.02,
  });

  const makeEye = (ex: number) => {
    const socket = new THREE.Group();
    socket.position.set(ex, yPos, zPos);

    const eyeball = new THREE.Mesh(getSharedSphereGeometry(0.0175, 10, 8), eyeballMat);
    eyeball.rotation.y = Math.PI; // orient textured iris toward -Z front
    socket.add(eyeball);

    // Upper articulated eyelid cap (rotates down on X to close eye during asynchronous blinks)
    const lid = new THREE.Mesh(
      getSharedSphereGeometry(0.0196, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.56),
      lidMat,
    );
    lid.rotation.x = -0.68; // open resting position
    socket.add(lid);

    eyeGroup.add(socket);
    return lid;
  };

  const eyelidLeft = makeEye(-0.042);
  const eyelidRight = makeEye(0.042);
  head.add(eyeGroup);

  return { eyeGroup, eyelidLeft, eyelidRight };
}

function attachAnatomicalHumanFace(
  rig: HumanoidRig,
  opts: {
    portraitUrl: string;
    skinHex: number;
    hairHex: number;
    irisHex: number;
    isScarred?: boolean;
    skinBump?: THREE.Texture | null;
    skinRoughness?: THREE.Texture | null;
  },
): THREE.Object3D[] {
  const skipObjs: THREE.Object3D[] = [];
  const skinMat = new THREE.MeshStandardMaterial({
    color: opts.skinHex,
    bumpMap: opts.skinBump ?? null,
    bumpScale: 0.005,
    roughnessMap: opts.skinRoughness ?? null,
    roughness: 0.62,
    metalness: 0.0,
    envMapIntensity: 0.34,
  });
  const faceTex = createPortraitFaceTexture(opts.portraitUrl, opts.skinHex, opts.isScarred);
  if (faceTex) faceTex.colorSpace = THREE.SRGBColorSpace;
  const portraitFaceMat = new THREE.MeshStandardMaterial({
    map: faceTex,
    bumpMap: opts.skinBump ?? null,
    bumpScale: 0.004,
    roughnessMap: opts.skinRoughness ?? null,
    color: 0xffffff,
    roughness: 0.62,
    metalness: 0.0,
    envMapIntensity: 0.34,
    side: THREE.FrontSide,
  });
  const browMat = new THREE.MeshStandardMaterial({
    color: opts.hairHex,
    roughness: 0.86,
    metalness: 0.02,
    envMapIntensity: 0.30,
  });

  // Sculpted anatomical cheekbones, tapered jaw/chin, ears & nose bridge (replaces blocky head primitives)
  const jawContour = new THREE.Mesh(getSharedSphereGeometry(0.098, 14, 12), skinMat);
  jawContour.scale.set(0.96, 0.84, 0.94);
  jawContour.position.set(0, 0.088, -0.046);
  rig.head.add(jawContour);

  const chinMesh = new THREE.Mesh(getSharedSphereGeometry(0.046, 12, 10), skinMat);
  chinMesh.scale.set(1.02, 0.82, 0.92);
  chinMesh.position.set(0, 0.056, -0.106);
  rig.head.add(chinMesh);

  for (const cx of [-0.068, 0.068]) {
    const cheek = new THREE.Mesh(getSharedSphereGeometry(0.044, 12, 10), skinMat);
    cheek.scale.set(0.92, 0.82, 0.84);
    cheek.position.set(cx, 0.128, -0.092);
    rig.head.add(cheek);

    const ear = new THREE.Mesh(getSharedSphereGeometry(0.024, 10, 8), skinMat);
    ear.scale.set(0.42, 1.35, 0.78);
    ear.position.set(cx * 1.92, 0.145, -0.008);
    rig.head.add(ear);
  }

  const noseBridge = new THREE.Mesh(getSharedCapsuleGeometry(0.013, 0.034, 5, 8), skinMat);
  noseBridge.position.set(0, 0.142, -0.136);
  noseBridge.rotation.x = -0.22;
  rig.head.add(noseBridge);

  // Curved anatomical frontal face mask projecting the high-resolution attached operator portrait
  const faceGeo = getSharedSphereGeometry(
    0.138,
    18,
    14,
    Math.PI * 0.5 - 0.88,
    1.76,
    Math.PI * 0.24,
    Math.PI * 0.56,
  );
  const facePlate = new THREE.Mesh(faceGeo, portraitFaceMat);
  facePlate.rotation.y = Math.PI; // align portrait onto -Z facing front
  facePlate.scale.set(0.96, 1.04, 1.02);
  facePlate.position.set(0, 0.145, -0.008);
  rig.head.add(facePlate);
  skipObjs.push(facePlate);

  // Sculpted expressive brow ridges
  for (const bx of [-0.043, 0.043]) {
    const brow = new THREE.Mesh(getSharedCapsuleGeometry(0.008, 0.036, 4, 6), browMat);
    brow.rotation.z = Math.PI / 2 + (bx < 0 ? 0.12 : -0.12);
    brow.position.set(bx, 0.188, -0.134);
    rig.head.add(brow);
  }

  const eyes = attachRealisticEyesAndEyelids(rig.head, opts.skinHex, opts.irisHex, 0.165, -0.126);
  rig.eyeGroup = eyes.eyeGroup;
  rig.eyelidLeft = eyes.eyelidLeft;
  rig.eyelidRight = eyes.eyelidRight;
  rig.blinkTimer = 0;
  rig.nextBlinkAt = 2.2 + Math.random() * 2.8;
  skipObjs.push(eyes.eyeGroup);

  return skipObjs;
}

const _headWorldPos = new THREE.Vector3();
const _toLookTarget = new THREE.Vector3();

/**
 * Updates realistic asynchronous eye blinking (every 2.8-5.5s), subtle idle breathing,
 * and smooth head/eye look-at tracking toward the player or active combat target.
 */
export function updateHumanoidFaceAndEyes(
  rig: HumanoidRig,
  dt: number,
  elapsed: number,
  lookTargetWorldPos?: THREE.Vector3 | null,
): void {
  // 1. Asynchronous natural blinking (every 2.8 - 5.5s)
  if (rig.eyelidLeft && rig.eyelidRight) {
    if (rig.nextBlinkAt === undefined) {
      rig.nextBlinkAt = elapsed + 2.8 + Math.random() * 2.7;
    }
    if ((rig.blinkTimer ?? 0) > 0) {
      rig.blinkTimer = Math.max(0, (rig.blinkTimer ?? 0) - dt);
    } else if (elapsed >= rig.nextBlinkAt) {
      rig.blinkTimer = 0.16;
      rig.nextBlinkAt = elapsed + 2.8 + Math.random() * 2.7;
    }
    const closure = computeBlinkClosure(rig.blinkTimer ?? 0);
    const lidRotX = -0.68 + closure * 0.96;
    rig.eyelidLeft.rotation.x = lidRotX;
    rig.eyelidRight.rotation.x = lidRotX;
  }

  // 2. Subtle natural head & eye tracking toward nearby player / combat target
  if (lookTargetWorldPos && rig.head) {
    rig.root.getWorldPosition(_headWorldPos);
    _headWorldPos.y += 1.62;
    _toLookTarget.subVectors(lookTargetWorldPos, _headWorldPos);
    const distSq = _toLookTarget.lengthSq();
    if (distSq > 0.4 && distSq < 32 * 32) {
      const targetWorldYaw = Math.atan2(-_toLookTarget.x, -_toLookTarget.z);
      let relYaw = targetWorldYaw - rig.root.rotation.y;
      while (relYaw > Math.PI) relYaw -= Math.PI * 2;
      while (relYaw < -Math.PI) relYaw += Math.PI * 2;
      const clampedYaw = THREE.MathUtils.clamp(relYaw, -0.58, 0.58);
      const horizDist = Math.max(0.5, Math.hypot(_toLookTarget.x, _toLookTarget.z));
      const clampedPitch = THREE.MathUtils.clamp(Math.atan2(_toLookTarget.y, horizDist), -0.28, 0.28);
      rig.head.rotation.y = THREE.MathUtils.lerp(rig.head.rotation.y, clampedYaw, Math.min(1, dt * 5.5));
      rig.head.rotation.x = THREE.MathUtils.lerp(rig.head.rotation.x, clampedPitch, Math.min(1, dt * 5.5));
    } else {
      rig.head.rotation.y = THREE.MathUtils.lerp(rig.head.rotation.y, Math.sin(elapsed * 0.65) * 0.08, Math.min(1, dt * 3.0));
      rig.head.rotation.x = THREE.MathUtils.lerp(rig.head.rotation.x, 0, Math.min(1, dt * 3.0));
    }
  }
}

// =========================================================================
// CACHED SCULPTED ORGANIC HUMAN ANATOMY GEOMETRIES (REUSED ACROSS CHARACTERS)
// =========================================================================

let _cachedSculptedTorsoGeo: THREE.LatheGeometry | null = null;
let _cachedSculptedPelvisGeo: THREE.LatheGeometry | null = null;
let _cachedSculptedChestRigGeo: THREE.ExtrudeGeometry | null = null;
let _cachedSculptedBackPlateGeo: THREE.ExtrudeGeometry | null = null;
let _cachedSculptedPauldronGeo: THREE.LatheGeometry | null = null;
let _cachedSculptedGreaveGeo: THREE.LatheGeometry | null = null;

/**
 * Returns a cached 24-segment anatomical LatheGeometry upper torso with tapered waist,
 * oblique contour, expanded ribcage, pectoral/latissimus flare, and deltoid/clavicle transition.
 */
export function getCachedSculptedTorsoGeometry(): THREE.LatheGeometry {
  if (_cachedSculptedTorsoGeo) return _cachedSculptedTorsoGeo;
  const profilePoints = [
    new THREE.Vector2(0.01, -0.28),
    new THREE.Vector2(0.168, -0.265), // lower waist belt join
    new THREE.Vector2(0.174, -0.18),  // tapered athletic waist
    new THREE.Vector2(0.194, -0.08),  // external obliques
    new THREE.Vector2(0.218, 0.03),   // lower ribcage expansion
    new THREE.Vector2(0.244, 0.14),   // mid-pectoral & latissimus dorsi flare
    new THREE.Vector2(0.252, 0.22),   // upper chest / deltoid shelf
    new THREE.Vector2(0.196, 0.265),  // trapezius shoulder slope
    new THREE.Vector2(0.112, 0.28),   // collar base
  ];
  const geo = new THREE.LatheGeometry(profilePoints, 24);
  geo.computeVertexNormals();
  geo.userData.sharedCached = true;
  geo.userData.anatomicalPart = 'sculpted_torso';
  _cachedSculptedTorsoGeo = geo;
  return geo;
}

/**
 * Returns a cached 20-segment anatomical LatheGeometry pelvis/hip block.
 */
export function getCachedSculptedPelvisGeometry(): THREE.LatheGeometry {
  if (_cachedSculptedPelvisGeo) return _cachedSculptedPelvisGeo;
  const profilePoints = [
    new THREE.Vector2(0.02, -0.085),
    new THREE.Vector2(0.158, -0.072),
    new THREE.Vector2(0.192, -0.025),
    new THREE.Vector2(0.198, 0.025),
    new THREE.Vector2(0.176, 0.072),
    new THREE.Vector2(0.168, 0.085),
  ];
  const geo = new THREE.LatheGeometry(profilePoints, 20);
  geo.computeVertexNormals();
  geo.userData.sharedCached = true;
  geo.userData.anatomicalPart = 'sculpted_pelvis';
  _cachedSculptedPelvisGeo = geo;
  return geo;
}

/**
 * Returns a cached beveled ExtrudeGeometry ballistic chest plate carrier (SAPI-cut octagonal contour).
 */
export function getCachedSculptedChestRigGeometry(): THREE.ExtrudeGeometry {
  if (_cachedSculptedChestRigGeo) return _cachedSculptedChestRigGeo;
  const plateShape = new THREE.Shape();
  plateShape.moveTo(-0.11, -0.17);
  plateShape.lineTo(0.11, -0.17);
  plateShape.lineTo(0.165, -0.115);
  plateShape.lineTo(0.175, 0.045);
  plateShape.lineTo(0.115, 0.165);
  plateShape.lineTo(-0.115, 0.165);
  plateShape.lineTo(-0.175, 0.045);
  plateShape.lineTo(-0.165, -0.115);
  plateShape.closePath();

  const geo = new THREE.ExtrudeGeometry(plateShape, {
    depth: 0.068,
    bevelEnabled: true,
    bevelThickness: 0.016,
    bevelSize: 0.014,
    bevelSegments: 3,
    steps: 2,
  });
  geo.center();
  geo.computeVertexNormals();
  geo.userData.sharedCached = true;
  geo.userData.anatomicalPart = 'sculpted_chest_rig';
  _cachedSculptedChestRigGeo = geo;
  return geo;
}

/**
 * Returns a cached beveled ExtrudeGeometry ergonomic rear ballistic plate carrier.
 */
export function getCachedSculptedBackPlateGeometry(): THREE.ExtrudeGeometry {
  if (_cachedSculptedBackPlateGeo) return _cachedSculptedBackPlateGeo;
  const shape = new THREE.Shape();
  shape.moveTo(-0.105, -0.175);
  shape.lineTo(0.105, -0.175);
  shape.lineTo(0.155, -0.11);
  shape.lineTo(0.162, 0.06);
  shape.lineTo(0.11, 0.17);
  shape.lineTo(-0.11, 0.17);
  shape.lineTo(-0.162, 0.06);
  shape.lineTo(-0.155, -0.11);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.058,
    bevelEnabled: true,
    bevelThickness: 0.014,
    bevelSize: 0.012,
    bevelSegments: 2,
    steps: 1,
  });
  geo.center();
  geo.computeVertexNormals();
  geo.userData.sharedCached = true;
  geo.userData.anatomicalPart = 'sculpted_back_plate';
  _cachedSculptedBackPlateGeo = geo;
  return geo;
}

/**
 * Returns a cached curved shoulder pauldron armor shell (18-segment LatheGeometry arc).
 */
export function getCachedSculptedPauldronGeometry(): THREE.LatheGeometry {
  if (_cachedSculptedPauldronGeo) return _cachedSculptedPauldronGeo;
  const points = [
    new THREE.Vector2(0.088, -0.068),
    new THREE.Vector2(0.108, -0.025),
    new THREE.Vector2(0.112, 0.022),
    new THREE.Vector2(0.092, 0.058),
    new THREE.Vector2(0.048, 0.078),
  ];
  const geo = new THREE.LatheGeometry(points, 18, -Math.PI * 0.68, Math.PI * 1.36);
  geo.computeVertexNormals();
  geo.userData.sharedCached = true;
  geo.userData.anatomicalPart = 'sculpted_pauldron';
  _cachedSculptedPauldronGeo = geo;
  return geo;
}

/**
 * Returns a cached contoured shin greave armor shell (16-segment LatheGeometry front arc).
 */
export function getCachedSculptedGreaveGeometry(): THREE.LatheGeometry {
  if (_cachedSculptedGreaveGeo) return _cachedSculptedGreaveGeo;
  const points = [
    new THREE.Vector2(0.054, -0.11),
    new THREE.Vector2(0.064, -0.04),
    new THREE.Vector2(0.072, 0.04),
    new THREE.Vector2(0.066, 0.11),
  ];
  const geo = new THREE.LatheGeometry(points, 16, Math.PI * 0.55, Math.PI * 0.9);
  geo.computeVertexNormals();
  geo.userData.sharedCached = true;
  geo.userData.anatomicalPart = 'sculpted_greave';
  _cachedSculptedGreaveGeo = geo;
  return geo;
}

let _cachedSculptedUpperArmGeo: THREE.LatheGeometry | null = null;
let _cachedSculptedForearmGeo: THREE.LatheGeometry | null = null;
let _cachedSculptedThighGeo: THREE.LatheGeometry | null = null;
let _cachedSculptedShinGeo: THREE.LatheGeometry | null = null;

/**
 * Anatomically tapered multi-profile upper arm (deltoid cap -> bicep/tricep swell -> elbow taper).
 */
export function getCachedSculptedUpperArmGeometry(): THREE.LatheGeometry {
  if (_cachedSculptedUpperArmGeo) return _cachedSculptedUpperArmGeo;
  const pts = [
    new THREE.Vector2(0.01, -0.14),
    new THREE.Vector2(0.052, -0.125),
    new THREE.Vector2(0.062, -0.04),
    new THREE.Vector2(0.068, 0.04),
    new THREE.Vector2(0.074, 0.105),
    new THREE.Vector2(0.048, 0.14),
    new THREE.Vector2(0.01, 0.145),
  ];
  const geo = new THREE.LatheGeometry(pts, 10);
  geo.computeVertexNormals();
  geo.userData.sharedCached = true;
  geo.userData.anatomicalPart = 'sculpted_upper_arm';
  _cachedSculptedUpperArmGeo = geo;
  return geo;
}

/**
 * Anatomically tapered multi-profile forearm (broad brachioradialis -> slender tactical wrist).
 */
export function getCachedSculptedForearmGeometry(): THREE.LatheGeometry {
  if (_cachedSculptedForearmGeo) return _cachedSculptedForearmGeo;
  const pts = [
    new THREE.Vector2(0.01, -0.12),
    new THREE.Vector2(0.040, -0.11),
    new THREE.Vector2(0.048, -0.02),
    new THREE.Vector2(0.056, 0.06),
    new THREE.Vector2(0.052, 0.11),
    new THREE.Vector2(0.01, 0.12),
  ];
  const geo = new THREE.LatheGeometry(pts, 10);
  geo.computeVertexNormals();
  geo.userData.sharedCached = true;
  geo.userData.anatomicalPart = 'sculpted_forearm';
  _cachedSculptedForearmGeo = geo;
  return geo;
}

/**
 * Anatomically tapered multi-profile thigh (hip/glute flare -> quadriceps belly -> tapered knee).
 */
export function getCachedSculptedThighGeometry(): THREE.LatheGeometry {
  if (_cachedSculptedThighGeo) return _cachedSculptedThighGeo;
  const pts = [
    new THREE.Vector2(0.01, -0.21),
    new THREE.Vector2(0.066, -0.195),
    new THREE.Vector2(0.080, -0.07),
    new THREE.Vector2(0.092, 0.06),
    new THREE.Vector2(0.096, 0.16),
    new THREE.Vector2(0.072, 0.205),
    new THREE.Vector2(0.01, 0.215),
  ];
  const geo = new THREE.LatheGeometry(pts, 12);
  geo.computeVertexNormals();
  geo.userData.sharedCached = true;
  geo.userData.anatomicalPart = 'sculpted_thigh';
  _cachedSculptedThighGeo = geo;
  return geo;
}

/**
 * Anatomically contoured lower leg / calf (knee -> gastrocnemius calf muscle -> tapered ankle).
 */
export function getCachedSculptedShinGeometry(): THREE.LatheGeometry {
  if (_cachedSculptedShinGeo) return _cachedSculptedShinGeo;
  const pts = [
    new THREE.Vector2(0.01, -0.19),
    new THREE.Vector2(0.050, -0.18),
    new THREE.Vector2(0.058, -0.08),
    new THREE.Vector2(0.074, 0.04),
    new THREE.Vector2(0.068, 0.14),
    new THREE.Vector2(0.060, 0.185),
    new THREE.Vector2(0.01, 0.195),
  ];
  const geo = new THREE.LatheGeometry(pts, 10);
  geo.computeVertexNormals();
  geo.userData.sharedCached = true;
  geo.userData.anatomicalPart = 'sculpted_shin';
  _cachedSculptedShinGeo = geo;
  return geo;
}

/**
 * Deterministic inspection helper for testing and verifying C1-C6 character anatomy & PBR calibration.
 */
export function inspectCharacterRigAnatomyAndPbr(rig: HumanoidRig): {
  torsoGeometryType: string;
  torsoRadialSegments: number;
  torsoProfilePointCount: number;
  pelvisGeometryType: string;
  chestRigGeometryType: string;
  hasArticulatedJoints: boolean;
  coatRoughness: number;
  armorRoughness: number;
  accentRoughness: number;
  weaponRoughness: number;
  coatEnvMapIntensity: number;
  armorEnvMapIntensity: number;
  usesMeshStandardMaterial: boolean;
} {
  const torsoGeo = getCachedSculptedTorsoGeometry();
  const pelvisGeo = getCachedSculptedPelvisGeometry();
  const chestRigGeo = getCachedSculptedChestRigGeometry();
  const hasArticulatedJoints = Boolean(
    rig.head &&
      rig.leftArm &&
      rig.leftForearm &&
      rig.rightArm &&
      rig.rightForearm &&
      rig.leftLeg &&
      rig.leftShin &&
      rig.rightLeg &&
      rig.rightShin,
  );
  const usesMeshStandardMaterial =
    rig.coatMat.type === 'MeshStandardMaterial' &&
    rig.armorMat.type === 'MeshStandardMaterial' &&
    rig.accentMat.type === 'MeshStandardMaterial' &&
    rig.weaponBodyMat.type === 'MeshStandardMaterial';

  return {
    torsoGeometryType: torsoGeo.type,
    torsoRadialSegments: torsoGeo.parameters.segments,
    torsoProfilePointCount: torsoGeo.parameters.points.length,
    pelvisGeometryType: pelvisGeo.type,
    chestRigGeometryType: chestRigGeo.type,
    hasArticulatedJoints,
    coatRoughness: rig.coatMat.roughness,
    armorRoughness: rig.armorMat.roughness,
    accentRoughness: rig.accentMat.roughness,
    weaponRoughness: rig.weaponBodyMat.roughness,
    coatEnvMapIntensity: rig.coatMat.envMapIntensity,
    armorEnvMapIntensity: rig.armorMat.envMapIntensity,
    usesMeshStandardMaterial,
  };
}

/**
 * Builds the original masked military operator ("Kaelen Voss" / IMMORTAL-0)
 * with sculpted anatomical proportions, carved bone skull respirator faceplate,
 * draped tactical hood/mantle, MOLLE armor carrier, and detailed assault rifle.
 */
export function buildOperatorModel(
  textures: ProceduralTextureSet,
  outfitId: OutfitId = 'shadow_recon',
  accessoryId: AccessoryId = 'bone_respirator',
  weaponSkinId: WeaponSkinId = 'matte_carbon',
  useSkullMaskTexture = true,
): HumanoidRig {
  const outfit = OUTFIT_CATALOG.find((o) => o.id === outfitId) ?? OUTFIT_CATALOG[0];
  const skin = WEAPON_SKIN_CATALOG.find((s) => s.id === weaponSkinId) ?? WEAPON_SKIN_CATALOG[0];

  const root = new THREE.Group();
  root.name = 'humanoid_root';

  const coatMat = new THREE.MeshStandardMaterial({
    color: outfit.coatColor,
    normalMap: textures.fabricNormal,
    normalScale: new THREE.Vector2(0.62, 0.62),
    roughnessMap: textures.camoRoughness ?? null,
    roughness: 0.84,
    metalness: 0.02,
    envMapIntensity: 0.30,
  });
  const armorMat = new THREE.MeshStandardMaterial({
    color: outfit.armorColor,
    normalMap: textures.camoNormal,
    normalScale: new THREE.Vector2(0.50, 0.50),
    bumpMap: textures.camoBump ?? null,
    bumpScale: 0.012,
    roughnessMap: textures.metalRoughness,
    roughness: 0.32,
    metalness: 0.76,
    envMapIntensity: 0.58,
  });
  if (useSkullMaskTexture && textures.skullMaskAlbedo) {
    textures.skullMaskAlbedo.colorSpace = THREE.SRGBColorSpace;
  }
  const maskMat = new THREE.MeshStandardMaterial({
    map: useSkullMaskTexture ? textures.skullMaskAlbedo : null,
    bumpMap: textures.fabricNormal ?? null,
    bumpScale: 0.008,
    color: useSkullMaskTexture ? 0xffffff : outfit.maskColor,
    roughness: 0.76,
    metalness: 0.02,
    envMapIntensity: 0.28,
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: outfit.accentColor,
    roughnessMap: textures.metalRoughness,
    bumpMap: textures.metalRoughness ?? null,
    bumpScale: 0.008,
    roughness: 0.30,
    metalness: 0.78,
    envMapIntensity: 0.60,
  });
  const darkGearMat = new THREE.MeshStandardMaterial({
    color: 0x181c22,
    normalMap: textures.fabricNormal,
    normalScale: new THREE.Vector2(0.52, 0.52),
    roughnessMap: textures.camoRoughness ?? null,
    roughness: 0.84,
    metalness: 0.08,
    envMapIntensity: 0.34,
  });
  const carbonKnuckleMat = new THREE.MeshStandardMaterial({
    map: textures.carbonWeaveAlbedo,
    normalMap: textures.carbonWeaveNormal,
    normalScale: new THREE.Vector2(0.68, 0.68),
    roughnessMap: textures.metalRoughness ?? null,
    color: 0x262c34,
    roughness: 0.36,
    metalness: 0.72,
    envMapIntensity: 0.52,
  });
  const visorMat = new THREE.MeshPhysicalMaterial({
    color: 0xe8a83c,
    emissive: 0xc97b14,
    emissiveIntensity: 1.05,
    roughness: 0.14,
    metalness: 0.80,
    clearcoat: 1.0,
    clearcoatRoughness: 0.08,
    envMapIntensity: 0.78,
  });
  const weaponBodyMat = new THREE.MeshStandardMaterial({
    color: skin.bodyColor,
    roughnessMap: textures.metalRoughness,
    bumpMap: textures.metalRoughness ?? null,
    bumpScale: 0.008,
    roughness: 0.30,
    metalness: 0.78,
    envMapIntensity: 0.62,
  });
  const weaponAccentMat = new THREE.MeshStandardMaterial({
    color: skin.accentColor,
    roughnessMap: textures.metalRoughness,
    bumpMap: textures.metalRoughness ?? null,
    bumpScale: 0.008,
    roughness: 0.28,
    metalness: 0.80,
    envMapIntensity: 0.65,
  });

  const hitMeshes: THREE.Mesh[] = [];
  const body = new THREE.Group();
  body.position.y = 0.92;
  root.add(body);

  // Sculpted 24-segment anatomical LatheGeometry upper torso (tapered waist -> obliques -> ribcage -> pectorals/lats -> deltoids)
  const torso = new THREE.Mesh(getCachedSculptedTorsoGeometry(), coatMat);
  torso.name = 'anatomical_torso';
  torso.scale.set(1.12, 1, 0.74);
  torso.position.y = 0.3;
  torso.castShadow = true;
  body.add(torso);
  hitMeshes.push(torso);

  // Sculpted 20-segment anatomical LatheGeometry pelvis & hips
  const pelvis = new THREE.Mesh(getCachedSculptedPelvisGeometry(), darkGearMat);
  pelvis.name = 'anatomical_pelvis';
  pelvis.scale.set(1.12, 1, 0.76);
  pelvis.position.y = 0.04;
  body.add(pelvis);

  // Tactical duty belt + gold buckle + side holsters
  const belt = new THREE.Mesh(getSharedSculptedShaftGeometry(0.215, 0.215, 0.075, 16, false, 0, Math.PI * 2, 1.03), darkGearMat);
  belt.scale.set(1.1, 1, 0.78);
  belt.position.y = 0.07;
  body.add(belt);
  const buckle = new THREE.Mesh(getSharedBoxGeometry(0.08, 0.06, 0.04), accentMat);
  buckle.position.set(0, 0.07, -0.175);
  body.add(buckle);

  // Contoured Beveled ExtrudeGeometry Ballistic Chest Plate Carrier (SAPI-cut octagonal contour)
  const frontPlate = new THREE.Mesh(getCachedSculptedChestRigGeometry(), armorMat);
  frontPlate.name = 'ballistic_chest_rig';
  frontPlate.position.set(0, 0.34, -0.132);
  frontPlate.castShadow = true;
  body.add(frontPlate);

  // Curved side cummerbund armor plates wrapping the obliques
  for (const cx of [-1, 1]) {
    const cummerbund = new THREE.Mesh(
      getSharedSculptedShaftGeometry(0.21, 0.195, 0.145, 12, true, cx < 0 ? -Math.PI * 0.78 : Math.PI * 0.22, Math.PI * 0.56, 1.04),
      armorMat,
    );
    cummerbund.scale.set(1.1, 1, 0.76);
    cummerbund.position.set(0, 0.24, 0);
    body.add(cummerbund);
  }

  // Center burnished-gold Unit Immortal shield crest + UNIT IMMORTAL right-chest nameplate
  const immortalShield = new THREE.Mesh(getSharedSculptedShaftGeometry(0.042, 0.024, 0.02, 6, false, 0, Math.PI * 2, 1.06), accentMat);
  immortalShield.rotation.x = Math.PI / 2;
  immortalShield.position.set(0, 0.43, -0.185);
  body.add(immortalShield);
  const unitNameTag = new THREE.Mesh(getSharedBoxGeometry(0.11, 0.028, 0.016), accentMat);
  unitNameTag.position.set(-0.11, 0.44, -0.184);
  body.add(unitNameTag);
  // Left shoulder PTT radio mic module
  const pttMic = new THREE.Mesh(getSharedBoxGeometry(0.052, 0.072, 0.036), darkGearMat);
  pttMic.position.set(0.125, 0.51, -0.155);
  pttMic.rotation.z = -0.22;
  body.add(pttMic);

  const sternumPlate = new THREE.Mesh(getSharedBoxGeometry(0.22, 0.13, 0.028), armorMat);
  sternumPlate.position.set(0, 0.35, -0.176);
  body.add(sternumPlate);
  const chestBevel = new THREE.Mesh(getSharedBoxGeometry(0.26, 0.1, 0.09), armorMat);
  chestBevel.position.set(0, 0.49, -0.12);
  chestBevel.rotation.x = 0.24;
  body.add(chestBevel);
  const backPlate = new THREE.Mesh(getCachedSculptedBackPlateGeometry(), armorMat);
  backPlate.position.set(0, 0.34, 0.132);
  body.add(backPlate);

  // 3 Tactical Magazine Pouches + MOLLE Webbing Ribs + Hip Radio Transceiver
  for (let m = 0; m < 3; m++) {
    const molleRow = new THREE.Mesh(getSharedBoxGeometry(0.35, 0.014, 0.016), darkGearMat);
    molleRow.position.set(0, 0.31 + m * 0.042, -0.184);
    body.add(molleRow);
  }
  const hipRadio = new THREE.Mesh(getSharedBoxGeometry(0.062, 0.135, 0.042), darkGearMat);
  hipRadio.position.set(-0.22, 0.14, -0.02);
  body.add(hipRadio);
  const hipRadioKnob = new THREE.Mesh(getSharedSculptedShaftGeometry(0.01, 0.01, 0.022, 6, false, 0, Math.PI * 2, 1.05), accentMat);
  hipRadioKnob.position.set(-0.22, 0.215, -0.02);
  body.add(hipRadioKnob);
  for (let i = -1; i <= 1; i++) {
    const pouch = new THREE.Mesh(getSharedBoxGeometry(0.095, 0.13, 0.07), darkGearMat);
    pouch.position.set(i * 0.115, 0.23, -0.195);
    body.add(pouch);
    const tab = new THREE.Mesh(getSharedBoxGeometry(0.07, 0.025, 0.075), accentMat);
    tab.position.set(i * 0.115, 0.295, -0.195);
    body.add(tab);
  }
  for (const sx of [-0.14, 0.14]) {
    const strap = new THREE.Mesh(getSharedBoxGeometry(0.065, 0.14, 0.26), darkGearMat);
    strap.position.set(sx, 0.56, 0);
    body.add(strap);
  }

  // Draped Tactical Half-Cape / Recon Mantle
  const capeMat = new THREE.MeshStandardMaterial({
    color: outfit.coatColor,
    normalMap: textures.fabricNormal,
    normalScale: new THREE.Vector2(0.5, 0.5),
    roughness: 0.88,
    metalness: 0.03,
    envMapIntensity: 0.32,
    side: THREE.DoubleSide,
  });
  const capeMesh = new THREE.Mesh(getSharedSculptedShaftGeometry(0.24, 0.36, 0.62, 14, true, -0.75, 1.5, 1.04), capeMat);
  capeMesh.position.set(0, 0.27, 0.04);
  capeMesh.castShadow = true;
  body.add(capeMesh);

  // Tactical Comms Backpack + Radio Antenna
  const pack = new THREE.Mesh(getSharedBoxGeometry(0.3, 0.36, 0.16), armorMat);
  pack.position.set(0, 0.33, 0.23);
  pack.castShadow = true;
  body.add(pack);
  const packRoll = new THREE.Mesh(getSharedSculptedShaftGeometry(0.065, 0.065, 0.32, 12, false, 0, Math.PI * 2, 1.05), coatMat);
  packRoll.rotation.z = Math.PI / 2;
  packRoll.position.set(0, 0.52, 0.23);
  body.add(packRoll);
  const antenna = new THREE.Mesh(getSharedSculptedShaftGeometry(0.006, 0.011, 0.56, 8, false, 0, Math.PI * 2, 1.0), accentMat);
  antenna.position.set(0.13, 0.66, 0.24);
  body.add(antenna);

  // Draped Neck Shemagh / Scarf Collar
  const scarf = new THREE.Mesh(getSharedTorusGeometry(0.16, 0.062, 10, 18), coatMat);
  scarf.rotation.x = Math.PI / 2;
  scarf.position.y = 0.585;
  body.add(scarf);

  // HEAD + SCULPTED CARVED SKULL RESPIRATOR + HOOD COWL + OPTICS
  const head = new THREE.Group();
  head.position.y = 0.64;
  body.add(head);

  const neck = new THREE.Mesh(getSharedSculptedShaftGeometry(0.072, 0.085, 0.12, 14, false, 0, Math.PI * 2, 1.03), darkGearMat);
  neck.position.y = 0.02;
  head.add(neck);

  // Sculpted anatomical cranium sphere + short hair / brow silhouette
  const cranium = new THREE.Mesh(getSharedSphereGeometry(0.132, 16, 14), darkGearMat);
  cranium.scale.set(0.94, 1.08, 1.0);
  cranium.position.set(0, 0.145, 0);
  head.add(cranium);

  // Sculpted curved skull respirator faceplate mapped with skullMaskAlbedo (projected clearly on -Z front)
  const maskGeo = getSharedSculptedShaftGeometry(0.132, 0.11, 0.19, 16, true, Math.PI - 1.15, 2.3, 1.05);
  maskMat.side = THREE.DoubleSide;
  const maskPlate = new THREE.Mesh(maskGeo, maskMat);
  maskPlate.position.set(0, 0.128, -0.022);
  head.add(maskPlate);

  // Side respirator filter canisters (distinct original tactical breathing rig from Attached Image 4)
  const breatherGroup = new THREE.Group();
  breatherGroup.name = 'respirator_breather';
  const chinGuard = new THREE.Mesh(getSharedBoxGeometry(0.09, 0.055, 0.07), darkGearMat);
  chinGuard.position.set(0, 0.055, -0.125);
  breatherGroup.add(chinGuard);
  for (const fx of [-0.088, 0.088]) {
    const filter = new THREE.Mesh(getSharedSculptedShaftGeometry(0.034, 0.036, 0.058, 12, false, 0, Math.PI * 2, 1.04), armorMat);
    filter.rotation.z = fx < 0 ? 0.5 : -0.5;
    filter.rotation.x = Math.PI / 2.4;
    filter.position.set(fx, 0.068, -0.122);
    breatherGroup.add(filter);
  }
  head.add(breatherGroup);

  // Recessed Glowing Tactical Visor / Dual Optics + Metallic Brow Rim + Lifelike Corneal Eyes (visible when skull mask is active)
  visorMat.side = THREE.DoubleSide;
  const visorMesh = new THREE.Mesh(getSharedSculptedShaftGeometry(0.138, 0.138, 0.044, 16, true, Math.PI - 0.85, 1.7, 1.03), visorMat);
  visorMesh.position.set(0, 0.178, -0.018);
  head.add(visorMesh);
  let operatorEyes: { eyeGroup: THREE.Group; eyelidLeft: THREE.Mesh; eyelidRight: THREE.Mesh } | null = null;
  if (useSkullMaskTexture) {
    operatorEyes = attachRealisticEyesAndEyelids(head, 0xc68b67, 0x3b6078, 0.174, -0.122);
  }
  const visorRim = new THREE.Mesh(
    getSharedTorusGeometry(0.134, 0.012, 8, 16, Math.PI * 0.92),
    accentMat,
  );
  visorRim.rotation.x = Math.PI / 2;
  visorRim.rotation.z = Math.PI * 0.54;
  visorRim.position.set(0, 0.205, -0.02);
  head.add(visorRim);

  // Sculpted Tactical FAST Ballistic Helmet Shell + Side ARC Rails + NVG Shroud + Chin Strap (integrated under hood cowl)
  const fastShell = new THREE.Mesh(
    getSharedSphereGeometry(0.146, 18, 14, 0, Math.PI * 2, 0, Math.PI * 0.58),
    armorMat,
  );
  fastShell.scale.set(0.98, 1.02, 1.08);
  fastShell.position.set(0, 0.155, 0.005);
  head.add(fastShell);
  const nvgShroud = new THREE.Mesh(getSharedBoxGeometry(0.056, 0.046, 0.024), accentMat);
  nvgShroud.position.set(0, 0.232, -0.148);
  nvgShroud.rotation.x = -0.25;
  head.add(nvgShroud);
  for (const rx of [-0.142, 0.142]) {
    const arcRail = new THREE.Mesh(getSharedBoxGeometry(0.018, 0.028, 0.11), darkGearMat);
    arcRail.position.set(rx, 0.188, -0.02);
    head.add(arcRail);
    const chinStrap = new THREE.Mesh(getSharedBoxGeometry(0.012, 0.125, 0.018), darkGearMat);
    chinStrap.position.set(rx * 0.78, 0.105, -0.055);
    chinStrap.rotation.z = rx < 0 ? -0.22 : 0.22;
    head.add(chinStrap);
  }

  // Draped Sculpted Open-Front Tactical Hood Cowl
  const hoodMat = new THREE.MeshStandardMaterial({
    color: outfit.coatColor,
    normalMap: textures.fabricNormal,
    normalScale: new THREE.Vector2(0.5, 0.5),
    roughness: 0.86,
    metalness: 0.04,
    envMapIntensity: 0.34,
    side: THREE.DoubleSide,
  });
  const hoodGeo = getSharedSphereGeometry(0.172, 16, 14, -Math.PI * 0.14, Math.PI * 1.28, 0, Math.PI * 0.72);
  const hoodMesh = new THREE.Mesh(hoodGeo, hoodMat);
  hoodMesh.scale.set(1.0, 1.08, 1.12);
  hoodMesh.position.set(0, 0.155, 0.02);
  hoodMesh.rotation.x = -0.16;
  head.add(hoodMesh);

  // Immortal metallic brow crest
  const crestMesh = new THREE.Mesh(getSharedConeGeometry(0.055, 0.14, 4), accentMat);
  crestMesh.rotation.x = -Math.PI / 2;
  crestMesh.position.set(0, 0.255, -0.13);
  crestMesh.visible = accessoryId === 'immortal_crest';
  head.add(crestMesh);

  // SCULPTED ARTICULATED ANATOMICAL ARMS + CURVED PAULDRONS + CARBON-KNUCKLE TACTICAL GLOVES
  const makeArm = (side: -1 | 1) => {
    const armPivot = new THREE.Group();
    armPivot.position.set(side * 0.295, 0.51, 0);

    const pauldron = new THREE.Mesh(getCachedSculptedPauldronGeometry(), armorMat);
    pauldron.rotation.y = side < 0 ? -Math.PI * 0.5 : Math.PI * 0.5;
    pauldron.position.set(side * 0.016, -0.025, 0);
    armPivot.add(pauldron);

    const upperArm = new THREE.Mesh(getCachedSculptedUpperArmGeometry(), coatMat);
    upperArm.position.y = -0.155;
    armPivot.add(upperArm);

    const forearmPivot = new THREE.Group();
    forearmPivot.position.set(0, -0.285, 0);

    const elbowPad = new THREE.Mesh(getSharedSphereGeometry(0.056, 8, 8), armorMat);
    elbowPad.position.set(0, 0, 0.022);
    forearmPivot.add(elbowPad);

    const forearm = new THREE.Mesh(getCachedSculptedForearmGeometry(), coatMat);
    forearm.position.y = -0.115;
    forearmPivot.add(forearm);

    // Sculpted forearm vambrace plate
    const vambrace = new THREE.Mesh(
      getSharedSculptedShaftGeometry(0.056, 0.048, 0.11, 8, true, side < 0 ? -Math.PI * 0.85 : Math.PI * 0.05, Math.PI * 0.8, 1.04),
      armorMat,
    );
    vambrace.position.y = -0.115;
    forearmPivot.add(vambrace);

    // Velcro Wrist Cuff + Molded Carbon-Fiber Knuckle Tactical Glove
    const wristStrap = new THREE.Mesh(getSharedSculptedShaftGeometry(0.048, 0.046, 0.036, 8, false, 0, Math.PI * 2, 1.03), darkGearMat);
    wristStrap.position.y = -0.205;
    forearmPivot.add(wristStrap);

    const glove = new THREE.Mesh(getSharedSphereGeometry(0.046, 8, 8), darkGearMat);
    glove.scale.set(0.86, 1.05, 0.96);
    glove.position.y = -0.242;
    forearmPivot.add(glove);

    const knuckleArmor = new THREE.Mesh(getSharedBoxGeometry(0.058, 0.028, 0.028), carbonKnuckleMat);
    knuckleArmor.position.set(side * 0.004, -0.244, -0.034);
    forearmPivot.add(knuckleArmor);

    armPivot.add(forearmPivot);
    body.add(armPivot);
    return { armPivot, forearmPivot };
  };
  const { armPivot: leftArm, forearmPivot: leftForearm } = makeArm(-1);
  const { armPivot: rightArm, forearmPivot: rightForearm } = makeArm(1);

  // DETAILED TACTICAL VX-47 CARBINE attached to articulated right forearm (matching Attached Image 1)
  const weaponGroup = new THREE.Group();
  weaponGroup.position.set(-0.04, -0.21, -0.22);

  const stock = new THREE.Mesh(getSharedBoxGeometry(0.052, 0.105, 0.22), darkGearMat);
  stock.position.set(0, -0.01, 0.28);
  weaponGroup.add(stock);

  const receiver = new THREE.Mesh(getSharedBoxGeometry(0.068, 0.098, 0.38), weaponBodyMat);
  weaponGroup.add(receiver);

  const handguard = new THREE.Mesh(getSharedSculptedShaftGeometry(0.036, 0.038, 0.26, 10, false, 0, Math.PI * 2, 1.02), weaponAccentMat);
  handguard.rotation.x = Math.PI / 2;
  handguard.position.set(0, 0.01, -0.28);
  weaponGroup.add(handguard);

  const barrel = new THREE.Mesh(getSharedSculptedShaftGeometry(0.016, 0.018, 0.26, 12, false, 0, Math.PI * 2, 1.0), darkGearMat);
  barrel.rotation.x = Math.PI / 2;
  barrel.position.set(0, 0.015, -0.49);
  weaponGroup.add(barrel);

  const suppressor = new THREE.Mesh(getSharedSculptedShaftGeometry(0.025, 0.025, 0.16, 12, false, 0, Math.PI * 2, 1.01), darkGearMat);
  suppressor.rotation.x = Math.PI / 2;
  suppressor.position.set(0, 0.015, -0.60);
  weaponGroup.add(suppressor);
  const muzzleBrake = new THREE.Mesh(getSharedSculptedShaftGeometry(0.028, 0.026, 0.048, 10, false, 0, Math.PI * 2, 1.04), weaponAccentMat);
  muzzleBrake.rotation.x = Math.PI / 2;
  muzzleBrake.position.set(0, 0.015, -0.69);
  weaponGroup.add(muzzleBrake);
  const foregrip = new THREE.Mesh(getSharedBoxGeometry(0.032, 0.085, 0.042), darkGearMat);
  foregrip.position.set(0, -0.052, -0.27);
  foregrip.rotation.x = -0.28;
  weaponGroup.add(foregrip);

  const picRail = new THREE.Mesh(getSharedBoxGeometry(0.032, 0.014, 0.34), weaponAccentMat);
  picRail.position.set(0, 0.056, -0.05);
  weaponGroup.add(picRail);

  const magazine = new THREE.Mesh(getSharedBoxGeometry(0.044, 0.175, 0.072), weaponAccentMat);
  magazine.position.set(0, -0.115, -0.06);
  magazine.rotation.x = 0.22;
  weaponGroup.add(magazine);

  // Cyan-teal metallic Holographic Sight housing from Attached Image 1
  const holoTealMat = new THREE.MeshStandardMaterial({
    color: 0x247d7a,
    roughness: 0.30,
    metalness: 0.78,
    envMapIntensity: 1.0,
  });
  const opticFrame = new THREE.Mesh(getSharedBoxGeometry(0.046, 0.054, 0.11), holoTealMat);
  opticFrame.position.set(0, 0.082, 0.01);
  weaponGroup.add(opticFrame);
  const opticLens = new THREE.Mesh(getSharedSphereGeometry(0.014, 8, 8), visorMat);
  opticLens.position.set(0, 0.084, -0.044);
  weaponGroup.add(opticLens);

  // Muzzle flash star cone (flashes brightly for calibrated HDR bloom on gunfire)
  const muzzleFlash = new THREE.Mesh(
    getSharedConeGeometry(0.11, 0.32, 6),
    new THREE.MeshBasicMaterial({ color: 0xffe49a, transparent: true, opacity: 0.96 }),
  );
  muzzleFlash.rotation.x = -Math.PI / 2;
  muzzleFlash.position.set(0, 0.015, -0.78);
  muzzleFlash.visible = false;
  weaponGroup.add(muzzleFlash);

  rightForearm.add(weaponGroup);
  rightArm.rotation.x = 0.44;
  rightForearm.rotation.x = 0.32;
  leftArm.rotation.x = 0.38;
  leftArm.rotation.z = 0.2;
  leftForearm.rotation.x = 0.34;

  // SCULPTED ARTICULATED ANATOMICAL LEGS (Hip -> Sculpted Lathe Thigh -> Knee Pad -> Sculpted Lathe Shin + Combat Boot)
  const makeLeg = (side: -1 | 1) => {
    const legPivot = new THREE.Group();
    legPivot.position.set(side * 0.13, 0.92, 0);

    const thigh = new THREE.Mesh(getCachedSculptedThighGeometry(), coatMat);
    thigh.position.y = -0.21;
    legPivot.add(thigh);

    const holsterStrap = new THREE.Mesh(getSharedSculptedShaftGeometry(0.088, 0.086, 0.045, 8, false, 0, Math.PI * 2, 1.03), darkGearMat);
    holsterStrap.position.set(0, -0.22, 0);
    legPivot.add(holsterStrap);

    // Tactical drop-leg holstered sidearm on right thigh
    if (side === 1) {
      const holsterBody = new THREE.Mesh(getSharedBoxGeometry(0.055, 0.16, 0.085), armorMat);
      holsterBody.position.set(0.085, -0.24, -0.01);
      holsterBody.rotation.z = -0.08;
      legPivot.add(holsterBody);
      const sidearmGrip = new THREE.Mesh(getSharedBoxGeometry(0.036, 0.08, 0.052), weaponAccentMat);
      sidearmGrip.position.set(0.095, -0.14, 0.02);
      sidearmGrip.rotation.x = 0.35;
      legPivot.add(sidearmGrip);
    }

    const shinPivot = new THREE.Group();
    shinPivot.position.set(0, -0.43, 0);

    const kneePad = new THREE.Mesh(getSharedSphereGeometry(0.068, 8, 8), armorMat);
    kneePad.scale.set(1.0, 1.15, 0.72);
    kneePad.position.set(0, 0, -0.065);
    shinPivot.add(kneePad);

    const shin = new THREE.Mesh(getCachedSculptedShinGeometry(), darkGearMat);
    shin.position.y = -0.2;
    shinPivot.add(shin);

    // Sculpted LatheGeometry shin armor greave
    const shinGreave = new THREE.Mesh(getCachedSculptedGreaveGeometry(), armorMat);
    shinGreave.position.set(0, -0.19, -0.012);
    shinPivot.add(shinGreave);

    // Contoured Tactical Combat Boot (ankle shaft + sloped vamp + sculpted heel/sole/toe)
    const bootShaft = new THREE.Mesh(getSharedSculptedShaftGeometry(0.064, 0.070, 0.135, 8, false, 0, Math.PI * 2, 1.04), darkGearMat);
    bootShaft.scale.set(0.92, 1.0, 1.08);
    bootShaft.position.set(0, -0.375, 0.0);
    shinPivot.add(bootShaft);

    const bootVamp = new THREE.Mesh(getSharedBoxGeometry(0.115, 0.088, 0.21), darkGearMat);
    bootVamp.position.set(0, -0.438, -0.068);
    shinPivot.add(bootVamp);

    const bootSole = new THREE.Mesh(getSharedBoxGeometry(0.122, 0.034, 0.235), armorMat);
    bootSole.position.set(0, -0.478, -0.058);
    shinPivot.add(bootSole);

    legPivot.add(shinPivot);
    root.add(legPivot);
    return { legPivot, shinPivot };
  };
  const { legPivot: leftLeg, shinPivot: leftShin } = makeLeg(-1);
  const { legPivot: rightLeg, shinPivot: rightShin } = makeLeg(1);

  // Merge Player into <= 7 articulated limb draw calls (Head, Torso+Armor, LeftArm, RightArm, LeftLeg, RightLeg, Weapon)
  if (useSkullMaskTexture) {
    // Sculpt 3D bone-white carved skull respirator relief on faceplate before baking Head to 1 draw call
    const boneWhiteMat = new THREE.MeshStandardMaterial({ color: 0xeae3d2, roughness: 0.44, metalness: 0.08 });
    const skullJaw = new THREE.Mesh(getSharedBoxGeometry(0.13, 0.068, 0.042), boneWhiteMat);
    skullJaw.position.set(0, 0.102, -0.128);
    head.add(skullJaw);
    const nasalBridge = new THREE.Mesh(getSharedConeGeometry(0.022, 0.052, 4), boneWhiteMat);
    nasalBridge.position.set(0, 0.148, -0.138);
    head.add(nasalBridge);
    for (const cx of [-0.056, 0.056]) {
      const cheek = new THREE.Mesh(getSharedBoxGeometry(0.042, 0.036, 0.034), boneWhiteMat);
      cheek.position.set(cx, 0.135, -0.122);
      cheek.rotation.y = cx < 0 ? 0.35 : -0.35;
      head.add(cheek);
    }

    // Apply requested accessory visibility before baking so inactive accessories take 0 draw calls
    const hideHood = accessoryId === 'nvg_visor' || accessoryId === 'immortal_crest';
    hoodMesh.visible = !hideHood;
    visorMesh.visible = accessoryId === 'nvg_visor' || accessoryId === 'bone_respirator';
    crestMesh.visible = accessoryId === 'immortal_crest';

    bakeLimbSubtreeToSingleMesh(head, undefined, { castShadow: false, name: 'player_head' });
    const bakedBody = bakeLimbSubtreeToSingleMesh(
      body,
      new Set<THREE.Object3D>([head, leftArm, rightArm]),
      { castShadow: true, name: 'player_torso_armor' },
    );
    bakeLimbSubtreeToSingleMesh(leftArm, undefined, { castShadow: false, name: 'player_left_arm' });
    bakeLimbSubtreeToSingleMesh(rightArm, new Set<THREE.Object3D>([weaponGroup]), {
      castShadow: false,
      name: 'player_right_arm',
    });
    bakeLimbSubtreeToSingleMesh(weaponGroup, new Set<THREE.Object3D>([muzzleFlash]), {
      castShadow: false,
      name: 'player_weapon',
    });
    bakeLimbSubtreeToSingleMesh(leftLeg, undefined, { castShadow: true, name: 'player_left_leg' });
    bakeLimbSubtreeToSingleMesh(rightLeg, undefined, { castShadow: true, name: 'player_right_leg' });

    hitMeshes.length = 0;
    if (bakedBody) hitMeshes.push(bakedBody);
  } else {
    hitMeshes.length = 0;
    for (const child of body.children) {
      if ((child as THREE.Mesh).isMesh && child !== capeMesh) {
        hitMeshes.push(child as THREE.Mesh);
      }
    }
  }

  return {
    root,
    body,
    head,
    leftArm,
    rightArm,
    leftForearm,
    rightForearm,
    leftLeg,
    rightLeg,
    leftShin,
    rightShin,
    weaponGroup,
    muzzleFlash,
    coatMat,
    armorMat,
    maskMat,
    accentMat,
    weaponBodyMat,
    weaponAccentMat,
    visorMesh,
    hoodMesh,
    crestMesh,
    capeMesh,
    hitMeshes,
    eyeGroup: operatorEyes?.eyeGroup,
    eyelidLeft: operatorEyes?.eyelidLeft,
    eyelidRight: operatorEyes?.eyelidRight,
    blinkTimer: 0,
    nextBlinkAt: 2.6 + Math.random() * 2.4,
  };
}

export function applyOperatorAppearance(
  rig: HumanoidRig,
  outfitId: OutfitId,
  accessoryId: AccessoryId,
  weaponSkinId: WeaponSkinId,
): void {
  const outfit = OUTFIT_CATALOG.find((o) => o.id === outfitId) ?? OUTFIT_CATALOG[0];
  const skin = WEAPON_SKIN_CATALOG.find((s) => s.id === weaponSkinId) ?? WEAPON_SKIN_CATALOG[0];
  rig.coatMat.color.setHex(outfit.coatColor);
  rig.armorMat.color.setHex(outfit.armorColor);
  if (!rig.maskMat.map) {
    rig.maskMat.color.setHex(outfit.maskColor);
  }
  rig.accentMat.color.setHex(outfit.accentColor);
  if (rig.capeMesh) {
    (rig.capeMesh.material as THREE.MeshStandardMaterial).color.setHex(outfit.coatColor);
  }
  if (rig.hoodMesh) {
    (rig.hoodMesh.material as THREE.MeshStandardMaterial).color.setHex(outfit.coatColor);
  }
  rig.weaponBodyMat.color.setHex(skin.bodyColor);
  rig.weaponBodyMat.metalness = skin.metalness;
  rig.weaponAccentMat.color.setHex(skin.accentColor);

  const hasValidAcc = ACCESSORY_CATALOG.some((a) => a.id === accessoryId);
  if (hasValidAcc) {
    rig.visorMesh.visible =
      accessoryId === 'nvg_visor' || accessoryId === 'bone_respirator' || accessoryId === 'immortal_crest';
    rig.hoodMesh.visible = accessoryId !== 'nvg_visor';
    rig.crestMesh.visible = accessoryId === 'immortal_crest';
  }
}

/**
 * High-detail First-Person weapon viewmodel rig mounted to camera in FPS mode.
 * Implements Attached Image 1 (VX-47 Carbine, M98 Spectre Marksman, Kestrel-9 Suppressed, M-84 Frag Charge)
 * and Attached Image 2 (Standalone Tactical Combat Gloves ONLY — carbon-fiber knuckle armor, ribbed finger
 * guards, micro-suede palm pads, Velcro wrist strap — ZERO bare hands or sleeves).
 */
export function buildFirstPersonRig(
  weaponSkinId: WeaponSkinId = 'matte_carbon',
  textures?: ProceduralTextureSet,
): {
  root: THREE.Group;
  bodyMat: THREE.MeshStandardMaterial;
  accentMat: THREE.MeshStandardMaterial;
  muzzlePoint: THREE.Object3D;
  muzzleFlash: THREE.Mesh;
  magMesh: THREE.Mesh;
  setWeaponShape: (w: WeaponId) => void;
} {
  const skin = WEAPON_SKIN_CATALOG.find((s) => s.id === weaponSkinId) ?? WEAPON_SKIN_CATALOG[0];
  const root = new THREE.Group();
  const bodyMat = new THREE.MeshStandardMaterial({
    color: skin.bodyColor,
    roughnessMap: textures?.metalRoughness ?? null,
    bumpMap: textures?.metalRoughness ?? null,
    bumpScale: 0.008,
    roughness: 0.30,
    metalness: 0.78,
    envMapIntensity: 0.64,
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: skin.accentColor,
    roughnessMap: textures?.metalRoughness ?? null,
    bumpMap: textures?.metalRoughness ?? null,
    bumpScale: 0.008,
    roughness: 0.28,
    metalness: 0.80,
    envMapIntensity: 0.66,
  });
  const darkPolymerMat = new THREE.MeshStandardMaterial({
    color: 0x15181d,
    normalMap: textures?.fabricNormal ?? null,
    normalScale: new THREE.Vector2(0.45, 0.45),
    roughness: 0.78,
    metalness: 0.08,
    envMapIntensity: 0.36,
  });
  const holoTealMat = new THREE.MeshStandardMaterial({
    color: 0x227f7c,
    roughness: 0.34,
    metalness: 0.65,
    envMapIntensity: 0.52,
  });
  const gloveKevlarMat = new THREE.MeshStandardMaterial({
    color: 0x16191e,
    normalMap: textures?.fabricNormal ?? null,
    normalScale: new THREE.Vector2(0.65, 0.65),
    roughness: 0.84,
    metalness: 0.05,
    envMapIntensity: 0.34,
  });
  const glovePalmSuedeMat = new THREE.MeshStandardMaterial({
    color: 0x20242a,
    normalMap: textures?.fabricNormal ?? null,
    normalScale: new THREE.Vector2(0.75, 0.75),
    roughness: 0.92,
    metalness: 0.02,
    envMapIntensity: 0.28,
  });
  const carbonKnuckleMat = new THREE.MeshPhysicalMaterial({
    map: textures?.carbonWeaveAlbedo ?? null,
    normalMap: textures?.carbonWeaveNormal ?? null,
    normalScale: new THREE.Vector2(0.72, 0.72),
    color: 0x2a333e,
    roughness: 0.38,
    metalness: 0.65,
    clearcoat: 0.65,
    clearcoatRoughness: 0.22,
    envMapIntensity: 0.52,
  });
  const tanStitchMat = new THREE.MeshStandardMaterial({
    color: 0x8f7856,
    roughness: 0.84,
    metalness: 0.04,
    envMapIntensity: 0.32,
  });
  const opticMat = new THREE.MeshStandardMaterial({
    color: 0xffc652,
    emissive: 0xf59e0b,
    emissiveIntensity: 1.7,
    roughness: 0.08,
  });
  const tritiumGreenMat = new THREE.MeshStandardMaterial({
    color: 0x4eff88,
    emissive: 0x22c55e,
    emissiveIntensity: 1.9,
    roughness: 0.1,
  });
  const scopeGlassMat = new THREE.MeshPhysicalMaterial({
    color: 0x1c4b66,
    emissive: 0x0f3246,
    emissiveIntensity: 0.62,
    roughness: 0.05,
    metalness: 0.22,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    reflectivity: 0.95,
  });
  const fragOliveMat = new THREE.MeshStandardMaterial({
    color: 0x455136,
    roughnessMap: textures?.metalRoughness ?? null,
    roughness: 0.54,
    metalness: 0.28,
  });

  // Upper & lower beveled receiver
  const receiver = new THREE.Mesh(getSharedBoxGeometry(0.064, 0.086, 0.44), bodyMat);
  receiver.position.set(0, 0, -0.14);
  root.add(receiver);

  const lowerReceiver = new THREE.Mesh(getSharedBoxGeometry(0.056, 0.052, 0.28), accentMat);
  lowerReceiver.position.set(0, -0.042, -0.12);
  root.add(lowerReceiver);

  // Collapsible skeleton buttstock & contoured pistol grip
  const buttstock = new THREE.Mesh(getSharedBoxGeometry(0.048, 0.105, 0.19), bodyMat);
  buttstock.position.set(0, -0.016, 0.16);
  root.add(buttstock);
  const cheekRest = new THREE.Mesh(getSharedBoxGeometry(0.052, 0.024, 0.13), darkPolymerMat);
  cheekRest.position.set(0, 0.042, 0.15);
  cheekRest.visible = false;
  root.add(cheekRest);

  const pistolGrip = new THREE.Mesh(getSharedBoxGeometry(0.036, 0.115, 0.052), darkPolymerMat);
  pistolGrip.position.set(0, -0.095, 0.01);
  pistolGrip.rotation.x = -0.26;
  root.add(pistolGrip);

  const handguard = new THREE.Mesh(getSharedSculptedShaftGeometry(0.036, 0.039, 0.28, 8, false, 0, Math.PI * 2, 1.03), accentMat);
  handguard.rotation.x = Math.PI / 2;
  handguard.position.set(0, 0.006, -0.45);
  root.add(handguard);

  // Vented barrel shroud slots & side Picatinny accessory rails
  const sideRailL = new THREE.Mesh(getSharedBoxGeometry(0.012, 0.014, 0.24), bodyMat);
  sideRailL.position.set(-0.038, 0.008, -0.45);
  root.add(sideRailL);
  const sideRailR = new THREE.Mesh(getSharedBoxGeometry(0.012, 0.014, 0.24), bodyMat);
  sideRailR.position.set(0.038, 0.008, -0.45);
  root.add(sideRailR);

  const barrel = new THREE.Mesh(getSharedSculptedShaftGeometry(0.015, 0.017, 0.36, 12, false, 0, Math.PI * 2, 1.0), accentMat);
  barrel.rotation.x = Math.PI / 2;
  barrel.position.set(0, 0.012, -0.66);
  root.add(barrel);

  // Sculpted Tactical Suppressor (for VX-47 Carbine & Kestrel-9 Suppressed)
  const suppressor = new THREE.Mesh(getSharedSculptedShaftGeometry(0.025, 0.025, 0.17, 14, false, 0, Math.PI * 2, 1.01), darkPolymerMat);
  suppressor.rotation.x = Math.PI / 2;
  suppressor.position.set(0, 0.012, -0.84);
  root.add(suppressor);

  // Multi-port Sniper Muzzle Brake (for M98 Spectre Marksman)
  const muzzleBrake = new THREE.Mesh(getSharedBoxGeometry(0.034, 0.032, 0.085), bodyMat);
  muzzleBrake.position.set(0, 0.012, -0.94);
  muzzleBrake.visible = false;
  root.add(muzzleBrake);

  // Folding Dual Bipod Assembly (for M98 Spectre Marksman from Attached Image 1)
  const bipodGroup = new THREE.Group();
  bipodGroup.position.set(0, -0.032, -0.54);
  bipodGroup.visible = false;
  const bipodYoke = new THREE.Mesh(getSharedBoxGeometry(0.048, 0.022, 0.036), accentMat);
  bipodGroup.add(bipodYoke);
  for (const bx of [-0.026, 0.026]) {
    const leg = new THREE.Mesh(getSharedSculptedShaftGeometry(0.007, 0.006, 0.16, 8, false, 0, Math.PI * 2, 1.0), bodyMat);
    leg.rotation.x = Math.PI / 2.25;
    leg.rotation.z = bx < 0 ? 0.18 : -0.18;
    leg.position.set(bx * 1.4, -0.024, -0.068);
    bipodGroup.add(leg);
  }
  root.add(bipodGroup);

  // Underbarrel Laser Module + Glowing Tritium Iron Sights (for Kestrel-9 Suppressed from Attached Image 1)
  const pistolLaserGroup = new THREE.Group();
  pistolLaserGroup.position.set(0, -0.038, -0.22);
  pistolLaserGroup.visible = false;
  const laserHousing = new THREE.Mesh(getSharedBoxGeometry(0.034, 0.028, 0.078), darkPolymerMat);
  pistolLaserGroup.add(laserHousing);
  const laserEmitter = new THREE.Mesh(getSharedSphereGeometry(0.0045, 6, 6), tritiumGreenMat);
  laserEmitter.position.set(0, 0, -0.041);
  pistolLaserGroup.add(laserEmitter);
  for (const tx of [-0.011, 0, 0.011]) {
    const tritiumDot = new THREE.Mesh(getSharedSphereGeometry(0.0032, 6, 6), tritiumGreenMat);
    tritiumDot.position.set(tx, 0.088, tx === 0 ? -0.05 : 0.16);
    pistolLaserGroup.add(tritiumDot);
  }
  root.add(pistolLaserGroup);

  const rail = new THREE.Mesh(getSharedBoxGeometry(0.036, 0.014, 0.42), accentMat);
  rail.position.set(0, 0.052, -0.24);
  root.add(rail);

  const chargingHandle = new THREE.Mesh(getSharedBoxGeometry(0.048, 0.014, 0.028), accentMat);
  chargingHandle.position.set(-0.042, 0.024, -0.12);
  root.add(chargingHandle);

  const angledForegrip = new THREE.Mesh(getSharedBoxGeometry(0.034, 0.068, 0.048), darkPolymerMat);
  angledForegrip.position.set(0, -0.048, -0.44);
  angledForegrip.rotation.x = -0.3;
  root.add(angledForegrip);

  // Slotted M-LOK Handguard Cooling Vents + Top-Side PEQ-15 Tactical Laser Designator Module (merged into single static batch)
  const handguardDetailsGroup = new THREE.Group();
  for (let slot = 0; slot < 4; slot++) {
    const sz = -0.35 - slot * 0.056;
    for (const sx of [-0.036, 0.036]) {
      const vent = new THREE.Mesh(getSharedBoxGeometry(0.008, 0.012, 0.034), darkPolymerMat);
      vent.position.set(sx, 0.022, sz);
      handguardDetailsGroup.add(vent);
    }
  }
  const peqBody = new THREE.Mesh(getSharedBoxGeometry(0.034, 0.022, 0.088), darkPolymerMat);
  peqBody.position.set(0.026, 0.044, -0.44);
  handguardDetailsGroup.add(peqBody);
  mergeStaticGroupByMaterial(handguardDetailsGroup);
  root.add(handguardDetailsGroup);
  const peqLaserLens = new THREE.Mesh(getSharedSphereGeometry(0.0042, 6, 6), tritiumGreenMat);
  peqLaserLens.position.set(0.032, 0.044, -0.486);
  root.add(peqLaserLens);

  // Metallic Cyan-Teal Holographic Reflex Sight Hood + Coated Parallax Lens + Glowing Red-Dot Reticle
  const sight = new THREE.Group();
  sight.position.set(0, 0.082, -0.14);
  const sightBase = new THREE.Mesh(getSharedBoxGeometry(0.044, 0.016, 0.095), bodyMat);
  sightBase.position.y = -0.018;
  sight.add(sightBase);
  for (const sx of [-0.02, 0.02]) {
    const wall = new THREE.Mesh(getSharedBoxGeometry(0.007, 0.042, 0.084), holoTealMat);
    wall.position.set(sx, 0.006, 0);
    sight.add(wall);
  }
  const sightTop = new THREE.Mesh(getSharedBoxGeometry(0.046, 0.007, 0.084), holoTealMat);
  sightTop.position.set(0, 0.027, 0);
  sight.add(sightTop);
  const holoGlassMat = new THREE.MeshPhysicalMaterial({
    color: 0x163848,
    roughness: 0.04,
    metalness: 0.15,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    transparent: true,
    opacity: 0.28,
    envMapIntensity: 2.2,
    side: THREE.DoubleSide,
  });
  const holoGlass = new THREE.Mesh(getSharedPlaneGeometry(0.036, 0.032), holoGlassMat);
  holoGlass.position.set(0, 0.006, -0.016);
  sight.add(holoGlass);
  const redDotMat = new THREE.MeshStandardMaterial({
    color: 0xff3b30,
    emissive: 0xff2218,
    emissiveIntensity: 2.4,
    roughness: 0.05,
  });
  const dot = new THREE.Mesh(getSharedSphereGeometry(0.0038, 8, 8), redDotMat);
  dot.position.set(0, 0.006, -0.012);
  sight.add(dot);
  const opticRing = new THREE.Mesh(getSharedTorusGeometry(0.0105, 0.0009, 6, 16), opticMat);
  opticRing.position.set(0, 0.006, -0.012);
  sight.add(opticRing);
  root.add(sight);

  // Long-Range Illuminated Sniper Scope (M98 Spectre Marksman Attached Image 1)
  const sniperScopeGroup = new THREE.Group();
  sniperScopeGroup.position.set(0, 0.092, -0.15);
  sniperScopeGroup.visible = false;
  const scopeTube = new THREE.Mesh(getSharedSculptedShaftGeometry(0.018, 0.018, 0.24, 12, false, 0, Math.PI * 2, 1.02), bodyMat);
  scopeTube.rotation.x = Math.PI / 2;
  sniperScopeGroup.add(scopeTube);
  const objBell = new THREE.Mesh(getSharedSculptedShaftGeometry(0.028, 0.019, 0.075, 14, false, 0, Math.PI * 2, 1.03), bodyMat);
  objBell.rotation.x = Math.PI / 2;
  objBell.position.z = -0.135;
  sniperScopeGroup.add(objBell);
  const eyeBell = new THREE.Mesh(getSharedSculptedShaftGeometry(0.022, 0.024, 0.055, 14, false, 0, Math.PI * 2, 1.03), bodyMat);
  eyeBell.rotation.x = Math.PI / 2;
  eyeBell.position.z = 0.125;
  sniperScopeGroup.add(eyeBell);
  const lensFront = new THREE.Mesh(getSharedCircleGeometry(0.025, 12), scopeGlassMat);
  lensFront.position.z = -0.173;
  lensFront.rotation.y = Math.PI;
  sniperScopeGroup.add(lensFront);
  const elevTurret = new THREE.Mesh(getSharedSculptedShaftGeometry(0.012, 0.012, 0.024, 10, false, 0, Math.PI * 2, 1.05), accentMat);
  elevTurret.position.set(0, 0.024, -0.01);
  sniperScopeGroup.add(elevTurret);
  root.add(sniperScopeGroup);

  const mag = new THREE.Mesh(getSharedBoxGeometry(0.042, 0.16, 0.072), accentMat);
  mag.position.set(0, -0.11, -0.18);
  mag.rotation.x = 0.2;
  root.add(mag);

  // Dedicated 3D M-84 Frag Charge Viewmodel (Attached Image 1 Bottom-Right)
  const grenadeGroup = new THREE.Group();
  grenadeGroup.position.set(0.02, -0.03, -0.24);
  grenadeGroup.visible = false;
  const fragBody = new THREE.Mesh(getSharedSculptedShaftGeometry(0.042, 0.038, 0.105, 14, false, 0, Math.PI * 2, 1.08), fragOliveMat);
  grenadeGroup.add(fragBody);
  for (const gy of [-0.03, -0.01, 0.01, 0.03]) {
    const grooveRing = new THREE.Mesh(getSharedTorusGeometry(0.041, 0.0035, 6, 14), darkPolymerMat);
    grooveRing.rotation.x = Math.PI / 2;
    grooveRing.position.y = gy;
    grenadeGroup.add(grooveRing);
  }
  const fuzeNeck = new THREE.Mesh(getSharedSculptedShaftGeometry(0.018, 0.024, 0.034, 10, false, 0, Math.PI * 2, 1.03), accentMat);
  fuzeNeck.position.y = 0.068;
  grenadeGroup.add(fuzeNeck);
  const spoonLever = new THREE.Mesh(getSharedBoxGeometry(0.014, 0.088, 0.022), accentMat);
  spoonLever.position.set(0.034, 0.024, 0);
  spoonLever.rotation.z = 0.16;
  grenadeGroup.add(spoonLever);
  const pinRing = new THREE.Mesh(getSharedTorusGeometry(0.018, 0.003, 6, 12), tanStitchMat);
  pinRing.position.set(-0.026, 0.072, 0.012);
  grenadeGroup.add(pinRing);
  root.add(grenadeGroup);

  /**
   * Builds a standalone articulated Tactical Combat Glove matching Attached Image 2:
   * - Matte black Kevlar/leather dorsal shell
   * - Molded glossy 2x2 twill carbon-fiber knuckle armor plate across all 4 knuckles
   * - 4 articulated gloved fingers + thumb with ribbed rubber dorsal finger pads
   * - Micro-suede palm grip pad with tan contrast stitching accent
   * - Molded Velcro wrist cuff strap — STRICTLY GLOVES ONLY, zero bare hands or sleeves.
   */
  const buildTacticalCombatGlove = (side: -1 | 1): THREE.Group => {
    const g = new THREE.Group();
    // Dorsal Kevlar/leather hand body
    const palmBody = new THREE.Mesh(getSharedBoxGeometry(0.078, 0.038, 0.092), gloveKevlarMat);
    g.add(palmBody);

    // Micro-suede hexagonal palm pad + tan contrast stitch trim
    const palmPad = new THREE.Mesh(getSharedBoxGeometry(0.072, 0.014, 0.082), glovePalmSuedeMat);
    palmPad.position.set(0, 0.016, 0);
    g.add(palmPad);
    const stitchLine = new THREE.Mesh(getSharedBoxGeometry(0.076, 0.005, 0.008), tanStitchMat);
    stitchLine.position.set(0, -0.017, 0.036);
    g.add(stitchLine);

    // Molded glossy Carbon-Fiber Knuckle Armor Plate across dorsal knuckles
    const knucklePlate = new THREE.Mesh(getSharedBoxGeometry(0.082, 0.018, 0.034), carbonKnuckleMat);
    knucklePlate.position.set(0, -0.016, -0.028);
    g.add(knucklePlate);
    for (let k = -1.5; k <= 1.5; k += 1) {
      const dome = new THREE.Mesh(getSharedSphereGeometry(0.011, 8, 6), carbonKnuckleMat);
      dome.scale.set(1.0, 0.65, 1.15);
      dome.position.set(k * 0.018, -0.023, -0.028);
      g.add(dome);
    }

    // 4 Gloved Fingers curling around weapon grip/handguard + ribbed rubber finger guards
    for (let f = 0; f < 4; f++) {
      const fx = (f - 1.5) * 0.018;
      const fLen = f === 1 || f === 2 ? 0.052 : 0.045;
      const finger = new THREE.Mesh(getSharedCapsuleGeometry(0.0082, fLen, 5, 8), gloveKevlarMat);
      finger.rotation.x = Math.PI / 2 + 0.42;
      finger.position.set(fx, -0.002, -0.064);
      g.add(finger);

      const ribPad = new THREE.Mesh(getSharedBoxGeometry(0.012, 0.006, 0.024), carbonKnuckleMat);
      ribPad.position.set(fx, -0.012, -0.056);
      ribPad.rotation.x = 0.35;
      g.add(ribPad);
    }

    // Gloved Thumb wrapping opposite side of grip
    const thumb = new THREE.Mesh(getSharedCapsuleGeometry(0.0095, 0.044, 5, 8), gloveKevlarMat);
    thumb.rotation.set(0.45, side * -0.45, side * 0.65);
    thumb.position.set(side * -0.044, 0.008, -0.018);
    g.add(thumb);

    // Molded Velcro Wrist Cuff + Strap Tab (terminating cleanly at wrist — ZERO sleeve or skin)
    const wristCuff = new THREE.Mesh(getSharedSculptedShaftGeometry(0.039, 0.041, 0.044, 12, false, 0, Math.PI * 2, 1.04), gloveKevlarMat);
    wristCuff.rotation.x = Math.PI / 2;
    wristCuff.position.set(0, -0.002, 0.062);
    g.add(wristCuff);
    const velcroStrap = new THREE.Mesh(getSharedBoxGeometry(0.084, 0.042, 0.026), carbonKnuckleMat);
    velcroStrap.position.set(0, -0.002, 0.064);
    g.add(velcroStrap);
    const strapTab = new THREE.Mesh(getSharedBoxGeometry(0.026, 0.012, 0.018), tanStitchMat);
    strapTab.position.set(side * 0.022, -0.021, 0.064);
    g.add(strapTab);

    mergeStaticGroupByMaterial(g);
    return g;
  };

  // Merge static sub-assemblies inside optional weapon attachment groups to cut FP geometry count sharply
  mergeStaticGroupByMaterial(bipodGroup);
  mergeStaticGroupByMaterial(pistolLaserGroup);
  mergeStaticGroupByMaterial(sight, new Set<THREE.Object3D>([holoGlass, dot, opticRing]));
  mergeStaticGroupByMaterial(sniperScopeGroup, new Set<THREE.Object3D>([lensFront]));
  mergeStaticGroupByMaterial(grenadeGroup);

  // Standalone Left & Right Tactical Combat Gloves (Attached Image 2 — NO bare hands or sleeves)
  const leftGlove = buildTacticalCombatGlove(-1);
  leftGlove.position.set(-0.044, -0.028, -0.37);
  leftGlove.rotation.set(0.24, 0.28, -1.18);
  leftGlove.scale.setScalar(1.08);
  root.add(leftGlove);

  const rightGlove = buildTacticalCombatGlove(1);
  rightGlove.position.set(0.022, -0.064, -0.015);
  rightGlove.rotation.set(-0.26, -0.14, 0.82);
  rightGlove.scale.setScalar(1.06);
  root.add(rightGlove);

  const muzzlePoint = new THREE.Object3D();
  muzzlePoint.position.set(0, 0.014, -0.94);
  root.add(muzzlePoint);

  const muzzleFlash = new THREE.Mesh(
    getSharedConeGeometry(0.09, 0.28, 6),
    new THREE.MeshBasicMaterial({ color: 0xffd56e, transparent: true, opacity: 0.92 }),
  );
  muzzleFlash.rotation.x = -Math.PI / 2;
  muzzleFlash.position.set(0, 0.014, -1.02);
  muzzleFlash.visible = false;
  root.add(muzzleFlash);

  const setWeaponShape = (w: WeaponId) => {
    if (w === 'pistol') {
      // Kestrel-9 Suppressed (Attached Image 1 Bottom-Left)
      grenadeGroup.visible = false;
      receiver.visible = true;
      receiver.scale.set(0.68, 0.78, 0.52);
      lowerReceiver.visible = false;
      buttstock.visible = false;
      cheekRest.visible = false;
      pistolGrip.visible = true;
      handguard.visible = false;
      sideRailL.visible = false;
      sideRailR.visible = false;
      rail.visible = false;
      chargingHandle.visible = false;
      angledForegrip.visible = false;
      bipodGroup.visible = false;
      pistolLaserGroup.visible = true;
      barrel.visible = true;
      barrel.scale.set(0.75, 0.42, 0.75);
      suppressor.visible = true;
      suppressor.position.set(0, 0.012, -0.46);
      muzzleBrake.visible = false;
      sight.visible = false;
      sniperScopeGroup.visible = false;
      mag.visible = true;
      mag.position.set(0, -0.105, 0.01);
      mag.scale.set(0.66, 0.68, 0.6);
      leftGlove.position.set(-0.022, -0.092, -0.02);
      leftGlove.rotation.set(-0.28, 0.35, -0.22);
      rightGlove.position.set(0.016, -0.088, 0.02);
    } else if (w === 'sniper') {
      // M98 Spectre Marksman (Attached Image 1 Top-Right)
      grenadeGroup.visible = false;
      receiver.visible = true;
      receiver.scale.set(0.96, 1.02, 1.26);
      lowerReceiver.visible = true;
      buttstock.visible = true;
      cheekRest.visible = true;
      pistolGrip.visible = true;
      handguard.visible = true;
      sideRailL.visible = true;
      sideRailR.visible = true;
      rail.visible = true;
      chargingHandle.visible = true;
      angledForegrip.visible = false;
      bipodGroup.visible = true;
      pistolLaserGroup.visible = false;
      barrel.visible = true;
      barrel.scale.set(1.05, 1.48, 1.05);
      suppressor.visible = false;
      muzzleBrake.visible = true;
      sight.visible = false;
      sniperScopeGroup.visible = true;
      mag.visible = true;
      mag.position.set(0, -0.095, -0.16);
      mag.scale.set(1.0, 0.76, 1.15);
      leftGlove.position.set(-0.024, -0.052, -0.44);
      leftGlove.rotation.set(0.18, 0.22, -0.48);
      rightGlove.position.set(0.012, -0.088, 0.025);
    } else if (w === 'grenade') {
      // M-84 Frag Charge held by Standalone Tactical Combat Gloves (Attached Image 1 Bottom-Right & Image 2)
      grenadeGroup.visible = true;
      receiver.visible = false;
      lowerReceiver.visible = false;
      buttstock.visible = false;
      cheekRest.visible = false;
      pistolGrip.visible = false;
      handguard.visible = false;
      sideRailL.visible = false;
      sideRailR.visible = false;
      rail.visible = false;
      chargingHandle.visible = false;
      angledForegrip.visible = false;
      bipodGroup.visible = false;
      pistolLaserGroup.visible = false;
      barrel.visible = false;
      suppressor.visible = false;
      muzzleBrake.visible = false;
      sight.visible = false;
      sniperScopeGroup.visible = false;
      mag.visible = false;
      leftGlove.position.set(-0.048, -0.035, -0.22);
      leftGlove.rotation.set(0.12, 0.42, -0.35);
      rightGlove.position.set(0.036, -0.042, -0.23);
      rightGlove.rotation.set(0.08, -0.35, 0.28);
    } else {
      // VX-47 Carbine (Attached Image 1 Top-Left)
      grenadeGroup.visible = false;
      receiver.visible = true;
      receiver.scale.set(1, 1, 1);
      lowerReceiver.visible = true;
      buttstock.visible = true;
      cheekRest.visible = false;
      pistolGrip.visible = true;
      handguard.visible = true;
      sideRailL.visible = true;
      sideRailR.visible = true;
      rail.visible = true;
      chargingHandle.visible = true;
      angledForegrip.visible = true;
      bipodGroup.visible = false;
      pistolLaserGroup.visible = false;
      barrel.visible = true;
      barrel.scale.set(1, 1, 1);
      suppressor.visible = true;
      suppressor.position.set(0, 0.012, -0.84);
      muzzleBrake.visible = false;
      sight.visible = true;
      sniperScopeGroup.visible = false;
      mag.visible = true;
      mag.position.set(0, -0.11, -0.18);
      mag.scale.set(1, 1, 1);
      leftGlove.position.set(-0.024, -0.056, -0.41);
      leftGlove.rotation.set(0.18, 0.22, -0.48);
      rightGlove.position.set(0.012, -0.088, 0.025);
      rightGlove.rotation.set(-0.34, -0.08, 0.25);
    }
  };

  return { root, bodyMat, accentMat, muzzlePoint, muzzleFlash, magMesh: mag, setWeaponShape };
}

let cachedKodaTorsoGeo: THREE.BufferGeometry | null = null;
let cachedKodaEarOuterGeo: THREE.BufferGeometry | null = null;
let cachedKodaEarInnerGeo: THREE.BufferGeometry | null = null;
let cachedKodaTailGeo: THREE.BufferGeometry | null = null;
let cachedKodaNeckGeo: THREE.BufferGeometry | null = null;
let cachedKodaUpperMuzzleGeo: THREE.BufferGeometry | null = null;
let cachedKodaMuzzleMaskGeo: THREE.BufferGeometry | null = null;
let cachedKodaLowerJawGeo: THREE.BufferGeometry | null = null;
let cachedKodaHarnessVestGeo: THREE.BufferGeometry | null = null;
let cachedKodaBeaconGeo: THREE.BufferGeometry | null = null;

/**
 * Cached 20-segment anatomical German Shepherd torso LatheGeometry:
 * broad deep brisket/chest -> full ribcage -> athletic tucked waist -> muscular sloped croup/haunches.
 * Oriented along +Y (rotated onto Z inside `buildGermanShepherdModel`).
 */
function getCachedKodaTorsoGeometry(): THREE.BufferGeometry {
  if (!cachedKodaTorsoGeo) {
    const pts: THREE.Vector2[] = [
      new THREE.Vector2(0.01, -0.40), // Front prosternum tip
      new THREE.Vector2(0.105, -0.36), // Deep front chest
      new THREE.Vector2(0.168, -0.26), // Broad shoulder & deep brisket
      new THREE.Vector2(0.178, -0.14), // Full athletic ribcage
      new THREE.Vector2(0.162, -0.02), // Mid ribs
      new THREE.Vector2(0.134, 0.11), // Tucked canine waist / flank
      new THREE.Vector2(0.148, 0.23), // Muscular loin & pelvis
      new THREE.Vector2(0.138, 0.34), // Sloped Shepherd hindquarters
      new THREE.Vector2(0.088, 0.41), // Croup taper to tail base
      new THREE.Vector2(0.01, 0.44),
    ];
    cachedKodaTorsoGeo = new THREE.LatheGeometry(pts, 20);
    cachedKodaTorsoGeo.computeVertexNormals();
  }
  return cachedKodaTorsoGeo;
}

/**
 * Cached cupped triangular German Shepherd upright ear shell (organic concave sweep, not a flat cone).
 */
function getCachedKodaEarOuterGeometry(): THREE.BufferGeometry {
  if (!cachedKodaEarOuterGeo) {
    const shape = new THREE.Shape();
    shape.moveTo(-0.044, 0);
    shape.quadraticCurveTo(-0.052, 0.085, -0.016, 0.175);
    shape.quadraticCurveTo(0, 0.195, 0.016, 0.175);
    shape.quadraticCurveTo(0.052, 0.085, 0.044, 0);
    shape.quadraticCurveTo(0, -0.014, -0.044, 0);
    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: 0.018,
      bevelEnabled: true,
      bevelThickness: 0.008,
      bevelSize: 0.006,
      bevelSegments: 2,
      curveSegments: 10,
    });
    geo.translate(0, 0, -0.009);
    // Subtle anatomical cupping around Y axis
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const z = pos.getZ(i);
      const cup = (x * x) * 4.5 * Math.max(0.25, 1 - y * 3.2);
      pos.setZ(i, z - cup);
    }
    geo.computeVertexNormals();
    cachedKodaEarOuterGeo = geo;
  }
  return cachedKodaEarOuterGeo;
}

function getCachedKodaEarInnerGeometry(): THREE.BufferGeometry {
  if (!cachedKodaEarInnerGeo) {
    const shape = new THREE.Shape();
    shape.moveTo(-0.026, 0.014);
    shape.quadraticCurveTo(-0.032, 0.075, -0.009, 0.145);
    shape.quadraticCurveTo(0, 0.158, 0.009, 0.145);
    shape.quadraticCurveTo(0.032, 0.075, 0.026, 0.014);
    shape.closePath();
    cachedKodaEarInnerGeo = new THREE.ShapeGeometry(shape, 8);
  }
  return cachedKodaEarInnerGeo;
}

/**
 * Cached bushy curved German Shepherd saber tail (20-segment LatheGeometry with natural J-curve bend).
 */
function getCachedKodaTailGeometry(): THREE.BufferGeometry {
  if (!cachedKodaTailGeo) {
    const pts: THREE.Vector2[] = [
      new THREE.Vector2(0.044, 0.0),
      new THREE.Vector2(0.052, 0.09),
      new THREE.Vector2(0.050, 0.21),
      new THREE.Vector2(0.042, 0.33),
      new THREE.Vector2(0.028, 0.43),
      new THREE.Vector2(0.010, 0.50),
      new THREE.Vector2(0.002, 0.52),
    ];
    const geo = new THREE.LatheGeometry(pts, 12);
    // Apply classic German Shepherd gentle downward & upward-tip saber curve
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i);
      const z = pos.getZ(i);
      const t = y / 0.52;
      const curveForward = Math.sin(t * Math.PI * 0.85) * 0.065;
      pos.setZ(i, z - curveForward);
    }
    geo.computeVertexNormals();
    cachedKodaTailGeo = geo;
  }
  return cachedKodaTailGeo;
}

function getCachedKodaNeckGeometry(): THREE.BufferGeometry {
  if (!cachedKodaNeckGeo) {
    const pts: THREE.Vector2[] = [
      new THREE.Vector2(0.001, -0.12),
      new THREE.Vector2(0.132, -0.105),
      new THREE.Vector2(0.128, -0.04),
      new THREE.Vector2(0.112, 0.03),
      new THREE.Vector2(0.098, 0.10),
      new THREE.Vector2(0.001, 0.12),
    ];
    cachedKodaNeckGeo = new THREE.LatheGeometry(pts, 14);
    cachedKodaNeckGeo.computeVertexNormals();
  }
  return cachedKodaNeckGeo;
}

function getCachedKodaUpperMuzzleGeometry(): THREE.BufferGeometry {
  if (!cachedKodaUpperMuzzleGeo) {
    const pts: THREE.Vector2[] = [
      new THREE.Vector2(0.001, -0.105),
      new THREE.Vector2(0.068, -0.095),
      new THREE.Vector2(0.062, -0.03),
      new THREE.Vector2(0.050, 0.04),
      new THREE.Vector2(0.038, 0.092),
      new THREE.Vector2(0.024, 0.104),
      new THREE.Vector2(0.001, 0.106),
    ];
    cachedKodaUpperMuzzleGeo = new THREE.LatheGeometry(pts, 14);
    cachedKodaUpperMuzzleGeo.computeVertexNormals();
  }
  return cachedKodaUpperMuzzleGeo;
}

function getCachedKodaMuzzleMaskGeometry(): THREE.BufferGeometry {
  if (!cachedKodaMuzzleMaskGeo) {
    const pts: THREE.Vector2[] = [
      new THREE.Vector2(0.001, -0.072),
      new THREE.Vector2(0.056, -0.064),
      new THREE.Vector2(0.048, 0.0),
      new THREE.Vector2(0.036, 0.062),
      new THREE.Vector2(0.001, 0.072),
    ];
    cachedKodaMuzzleMaskGeo = new THREE.LatheGeometry(pts, 12);
    cachedKodaMuzzleMaskGeo.computeVertexNormals();
  }
  return cachedKodaMuzzleMaskGeo;
}

function getCachedKodaLowerJawGeometry(): THREE.BufferGeometry {
  if (!cachedKodaLowerJawGeo) {
    const pts: THREE.Vector2[] = [
      new THREE.Vector2(0.001, -0.088),
      new THREE.Vector2(0.048, -0.078),
      new THREE.Vector2(0.040, 0.0),
      new THREE.Vector2(0.028, 0.074),
      new THREE.Vector2(0.016, 0.086),
      new THREE.Vector2(0.001, 0.088),
    ];
    cachedKodaLowerJawGeo = new THREE.LatheGeometry(pts, 10);
    cachedKodaLowerJawGeo.computeVertexNormals();
  }
  return cachedKodaLowerJawGeo;
}

function getCachedKodaHarnessVestGeometry(): THREE.BufferGeometry {
  if (!cachedKodaHarnessVestGeo) {
    const pts: THREE.Vector2[] = [
      new THREE.Vector2(0.001, -0.135),
      new THREE.Vector2(0.174, -0.132),
      new THREE.Vector2(0.184, -0.08),
      new THREE.Vector2(0.180, 0.02),
      new THREE.Vector2(0.172, 0.115),
      new THREE.Vector2(0.162, 0.135),
      new THREE.Vector2(0.001, 0.136),
    ];
    cachedKodaHarnessVestGeo = new THREE.LatheGeometry(pts, 16);
    cachedKodaHarnessVestGeo.computeVertexNormals();
  }
  return cachedKodaHarnessVestGeo;
}

function getCachedKodaBeaconGeometry(): THREE.BufferGeometry {
  if (!cachedKodaBeaconGeo) {
    const pts: THREE.Vector2[] = [
      new THREE.Vector2(0.001, -0.014),
      new THREE.Vector2(0.042, -0.014),
      new THREE.Vector2(0.039, 0.002),
      new THREE.Vector2(0.030, 0.011),
      new THREE.Vector2(0.001, 0.015),
    ];
    cachedKodaBeaconGeo = new THREE.LatheGeometry(pts, 12);
    cachedKodaBeaconGeo.computeVertexNormals();
  }
  return cachedKodaBeaconGeo;
}

export interface KodaAnatomyInspection {
  hasSculptedTorso: boolean;
  torsoRadialSegments: number;
  hasCuppedEars: boolean;
  hasBushyTail: boolean;
  hasFourArticulatedLegs: boolean;
  hasHockedHindLegs: boolean;
  hasNonGlossyFurMaterials: boolean;
  totalMeshCount: number;
  totalTriangleCount: number;
}

/**
 * Inspects a built `KodaRig` to verify organic German Shepherd proportions, matte fur PBR bounds,
 * sculpted torso/ear/tail meshes, and low mobile draw-call count in headless unit tests.
 */
export function inspectKodaRigAnatomy(rig: KodaRig): KodaAnatomyInspection {
  let hasSculptedTorso = false;
  let torsoRadialSegments = 0;
  let totalMeshCount = 0;
  let totalTriangleCount = 0;
  let hasNonGlossyFurMaterials = true;

  rig.root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh || !mesh.geometry) return;
    totalMeshCount++;
    const idx = mesh.geometry.index;
    const pos = mesh.geometry.attributes.position;
    if (idx) {
      totalTriangleCount += Math.floor(idx.count / 3);
    } else if (pos) {
      totalTriangleCount += Math.floor(pos.count / 3);
    }
    if (mesh.name === 'anatomical_canine_torso') {
      hasSculptedTorso = mesh.geometry.type === 'LatheGeometry';
      const params = (mesh.geometry as THREE.LatheGeometry).parameters;
      torsoRadialSegments = params?.segments ?? 0;
    }
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const m of mats) {
      const std = m as THREE.MeshStandardMaterial;
      if (std.isMeshStandardMaterial && mesh.name === 'anatomical_canine_torso') {
        if (std.roughness < 0.72 || std.metalness > 0.12) {
          hasNonGlossyFurMaterials = false;
        }
      }
    }
  });

  const earGeoType = (rig.earLeft as THREE.Mesh).geometry?.type ?? '';
  const hasCuppedEars = earGeoType === 'ExtrudeGeometry' && rig.earRight.children.length >= 1;
  const hasBushyTail = rig.tailPivot.children.length >= 1;
  const hasFourArticulatedLegs =
    Boolean(rig.frontLeftLeg) &&
    Boolean(rig.frontRightLeg) &&
    Boolean(rig.backLeftLeg) &&
    Boolean(rig.backRightLeg);
  const hasHockedHindLegs =
    rig.backLeftLeg.userData?.legKind === 'hocked_hind' &&
    rig.backRightLeg.userData?.legKind === 'hocked_hind';

  return {
    hasSculptedTorso,
    torsoRadialSegments,
    hasCuppedEars,
    hasBushyTail,
    hasFourArticulatedLegs,
    hasHockedHindLegs,
    hasNonGlossyFurMaterials,
    totalMeshCount,
    totalTriangleCount,
  };
}

/**
 * Builds KODA — an organic, anatomically sculpted realistic German Shepherd companion
 * with contoured LatheGeometry deep-chest/tucked-waist torso, draped sable-black saddle mantle,
 * sculpted muscular shoulders & hocked hindlegs with toed paws, tapered muzzle with brow stop
 * and lower jaw, expressive amber eyes, cupped upright angled Shepherd ears, bushy saber tail,
 * and tactical K9 harness with matte PBR fur materials.
 */
export function buildGermanShepherdModel(textures: ProceduralTextureSet): KodaRig {
  const root = new THREE.Group();
  root.add(makeContactShadow(textures.contactShadow, 0.72));

  // Realistic double-coat German Shepherd PBR fur materials (anisotropic fur maps — zero fabricNormal on fur)
  const hasKodaAlbedo = Boolean(textures?.kodaFurAlbedo);
  if (textures?.kodaFurAlbedo) {
    textures.kodaFurAlbedo.colorSpace = THREE.SRGBColorSpace;
  }
  const tanFurMat = new THREE.MeshStandardMaterial({
    color: hasKodaAlbedo ? 0xd9b88c : 0x8c5e34,
    map: textures?.kodaFurAlbedo ?? null,
    normalMap: textures?.kodaFurNormal ?? null,
    normalScale: new THREE.Vector2(0.90, 0.90),
    bumpMap: textures?.kodaFurRoughness ?? null,
    bumpScale: 0.012,
    roughnessMap: textures?.kodaFurRoughness ?? null,
    roughness: 0.90,
    metalness: 0.0,
    envMapIntensity: 0.28,
  });
  const creamFurMat = new THREE.MeshStandardMaterial({
    color: hasKodaAlbedo ? 0xcab08a : 0xa68358,
    map: textures?.kodaFurAlbedo ?? null,
    normalMap: textures?.kodaFurNormal ?? null,
    normalScale: new THREE.Vector2(0.82, 0.82),
    bumpMap: textures?.kodaFurRoughness ?? null,
    bumpScale: 0.010,
    roughnessMap: textures?.kodaFurRoughness ?? null,
    roughness: 0.92,
    metalness: 0.0,
    envMapIntensity: 0.26,
  });
  const saddleBlackMat = new THREE.MeshStandardMaterial({
    color: 0x181a1f,
    normalMap: textures?.kodaFurNormal ?? null,
    normalScale: new THREE.Vector2(0.86, 0.86),
    bumpMap: textures?.kodaFurRoughness ?? null,
    bumpScale: 0.010,
    roughnessMap: textures?.kodaFurRoughness ?? null,
    roughness: 0.88,
    metalness: 0.0,
    envMapIntensity: 0.26,
  });
  const innerEarMat = new THREE.MeshStandardMaterial({
    color: 0x5f3f35,
    roughness: 0.90,
    metalness: 0.0,
    envMapIntensity: 0.22,
    side: THREE.DoubleSide,
  });
  const harnessMat = new THREE.MeshStandardMaterial({
    color: 0x262d27,
    normalMap: textures?.fabricNormal ?? null,
    normalScale: new THREE.Vector2(0.60, 0.60),
    roughnessMap: textures?.camoRoughness ?? null,
    roughness: 0.84,
    metalness: 0.05,
    envMapIntensity: 0.30,
  });
  const harnessMetalMat = new THREE.MeshStandardMaterial({
    color: 0x3b424a,
    roughnessMap: textures?.metalRoughness ?? null,
    roughness: 0.28,
    metalness: 0.78,
    envMapIntensity: 0.56,
  });
  const beaconMat = new THREE.MeshStandardMaterial({
    color: 0xf2b544,
    emissive: 0xc77e14,
    emissiveIntensity: 0.85,
    roughness: 0.28,
  });
  const noseMat = new THREE.MeshStandardMaterial({
    color: 0x100e0e,
    roughness: 0.24,
    metalness: 0.02,
    envMapIntensity: 0.35,
  });
  const eyeIrisMat = new THREE.MeshStandardMaterial({
    color: 0x6b3c15,
    roughness: 0.14,
    metalness: 0.12,
  });
  const eyePupilMat = new THREE.MeshStandardMaterial({
    color: 0x0a0807,
    roughness: 0.08,
    metalness: 0.15,
  });

  const bodyGroup = new THREE.Group();
  bodyGroup.position.y = 0.57;
  root.add(bodyGroup);

  // Sculpted 20-segment LatheGeometry canine torso (deep chest -> ribcage -> athletic tucked waist -> sloped croup)
  const ribcage = new THREE.Mesh(getCachedKodaTorsoGeometry(), tanFurMat);
  ribcage.name = 'anatomical_canine_torso';
  ribcage.rotation.x = Math.PI / 2;
  ribcage.scale.set(0.94, 1.05, 1.12);
  ribcage.position.set(0, 0.025, 0.0);
  ribcage.castShadow = true;
  bodyGroup.add(ribcage);

  // Plush cream chest ruff & lower sternum contour
  const chestRuff = new THREE.Mesh(getSharedSphereGeometry(0.158, 12, 10), creamFurMat);
  chestRuff.scale.set(0.92, 1.10, 0.85);
  chestRuff.position.set(0, -0.02, -0.27);
  bodyGroup.add(chestRuff);

  // Characteristic German Shepherd black saddle mantle draped organically along dorsal spine
  const saddle = new THREE.Mesh(getCachedKodaTorsoGeometry(), saddleBlackMat);
  saddle.rotation.x = Math.PI / 2;
  saddle.scale.set(0.92, 0.86, 0.70);
  saddle.position.set(0, 0.105, 0.04);
  saddle.castShadow = true;
  bodyGroup.add(saddle);

  // Muscular shoulder blade masses & sculpted hip croup pads
  for (const sx of [-0.115, 0.115]) {
    const scapula = new THREE.Mesh(getSharedSphereGeometry(0.105, 10, 10), tanFurMat);
    scapula.scale.set(0.76, 1.12, 1.18);
    scapula.position.set(sx, 0.03, -0.22);
    bodyGroup.add(scapula);

    const hipMuscle = new THREE.Mesh(getSharedSphereGeometry(0.112, 10, 10), tanFurMat);
    hipMuscle.scale.set(0.80, 1.06, 1.24);
    hipMuscle.position.set(sx * 0.94, 0.015, 0.27);
    bodyGroup.add(hipMuscle);
  }

  // Fitted Sculpted Tactical K9 Harness Vest + Contoured Side Pouches + D-Ring + Domed Amber Beacon
  const vest = new THREE.Mesh(getCachedKodaHarnessVestGeometry(), harnessMat);
  vest.rotation.x = Math.PI / 2;
  vest.scale.set(0.98, 1.0, 1.12);
  vest.position.set(0, 0.042, -0.07);
  bodyGroup.add(vest);
  for (const px of [-0.176, 0.176]) {
    const pouch = new THREE.Mesh(getSharedCapsuleGeometry(0.034, 0.10, 6, 8), harnessMat);
    pouch.rotation.x = Math.PI / 2;
    pouch.scale.set(0.82, 1.0, 1.35);
    pouch.position.set(px, 0.048, -0.07);
    bodyGroup.add(pouch);
    const molleTrim = new THREE.Mesh(getSharedBoxGeometry(0.048, 0.016, 0.13), saddleBlackMat);
    molleTrim.position.set(px, 0.072, -0.07);
    bodyGroup.add(molleTrim);
  }
  const chestStrap = new THREE.Mesh(getSharedTorusGeometry(0.152, 0.016, 8, 16), harnessMat);
  chestStrap.position.set(0, 0.015, -0.255);
  bodyGroup.add(chestStrap);
  const dRing = new THREE.Mesh(getSharedTorusGeometry(0.024, 0.005, 6, 10), harnessMetalMat);
  dRing.rotation.x = Math.PI / 2;
  dRing.position.set(0, 0.228, 0.03);
  bodyGroup.add(dRing);
  const beacon = new THREE.Mesh(getCachedKodaBeaconGeometry(), beaconMat);
  beacon.position.set(0, 0.236, -0.075);
  bodyGroup.add(beacon);

  // Sculpted Muscular Neck + Anatomical German Shepherd Head + Brow Stop + Tapered Muzzle & Jaw + Cupped Ears
  const headGroup = new THREE.Group();
  headGroup.position.set(0, 0.20, -0.37);
  bodyGroup.add(headGroup);

  const neck = new THREE.Mesh(getCachedKodaNeckGeometry(), tanFurMat);
  neck.rotation.x = 0.56;
  neck.scale.set(0.95, 1.0, 1.05);
  neck.position.set(0, -0.02, 0.055);
  headGroup.add(neck);

  // Dark dorsal neck ruff blending into saddle
  const neckMantle = new THREE.Mesh(getSharedSphereGeometry(0.105, 10, 10), saddleBlackMat);
  neckMantle.scale.set(0.88, 0.92, 1.2);
  neckMantle.position.set(0, 0.035, 0.055);
  headGroup.add(neckMantle);

  const collar = new THREE.Mesh(getSharedTorusGeometry(0.112, 0.020, 8, 16), harnessMat);
  collar.rotation.x = Math.PI / 2 + 0.44;
  collar.position.set(0, -0.012, 0.022);
  headGroup.add(collar);

  // Wedge-shaped German Shepherd cranium with defined brow stop
  const skull = new THREE.Mesh(getSharedSphereGeometry(0.118, 14, 12), saddleBlackMat);
  skull.scale.set(0.92, 0.90, 1.18);
  skull.position.set(0, 0.098, -0.048);
  skull.castShadow = true;
  headGroup.add(skull);

  const browRidge = new THREE.Mesh(getSharedSphereGeometry(0.074, 10, 8), tanFurMat);
  browRidge.scale.set(1.22, 0.55, 0.85);
  browRidge.position.set(0, 0.132, -0.125);
  headGroup.add(browRidge);

  // Tan cheek fur + Shepherd eyebrow pips
  for (const cx of [-0.072, 0.072]) {
    const cheek = new THREE.Mesh(getSharedSphereGeometry(0.056, 10, 8), tanFurMat);
    cheek.scale.set(0.92, 0.88, 1.16);
    cheek.position.set(cx, 0.052, -0.068);
    headGroup.add(cheek);

    const browPip = new THREE.Mesh(getSharedSphereGeometry(0.016, 8, 6), creamFurMat);
    browPip.position.set(cx * 0.62, 0.146, -0.142);
    headGroup.add(browPip);
  }

  // Expressive almond-set warm amber eyes with dark eye rims & pupils
  for (const ex of [-0.050, 0.050]) {
    const eyeRim = new THREE.Mesh(getSharedSphereGeometry(0.021, 10, 8), saddleBlackMat);
    eyeRim.scale.set(1.12, 0.86, 0.72);
    eyeRim.position.set(ex, 0.118, -0.144);
    headGroup.add(eyeRim);

    const iris = new THREE.Mesh(getSharedSphereGeometry(0.016, 10, 8), eyeIrisMat);
    iris.position.set(ex, 0.118, -0.151);
    headGroup.add(iris);

    const pupil = new THREE.Mesh(getSharedSphereGeometry(0.0085, 8, 6), eyePupilMat);
    pupil.position.set(ex, 0.118, -0.163);
    headGroup.add(pupil);
  }

  // Sculpted tapering upper muzzle + black Shepherd muzzle mask + distinct lower jaw
  const upperMuzzle = new THREE.Mesh(getCachedKodaUpperMuzzleGeometry(), tanFurMat);
  upperMuzzle.rotation.x = Math.PI / 2 + 0.09;
  upperMuzzle.scale.set(1.06, 1.0, 0.84);
  upperMuzzle.position.set(0, 0.064, -0.205);
  headGroup.add(upperMuzzle);

  const muzzleMask = new THREE.Mesh(getCachedKodaMuzzleMaskGeometry(), saddleBlackMat);
  muzzleMask.rotation.x = Math.PI / 2 + 0.09;
  muzzleMask.scale.set(1.0, 1.0, 0.76);
  muzzleMask.position.set(0, 0.080, -0.222);
  headGroup.add(muzzleMask);

  const lowerJaw = new THREE.Mesh(getCachedKodaLowerJawGeometry(), creamFurMat);
  lowerJaw.rotation.x = Math.PI / 2 - 0.04;
  lowerJaw.scale.set(0.95, 1.0, 0.56);
  lowerJaw.position.set(0, 0.025, -0.192);
  headGroup.add(lowerJaw);

  // Sculpted wet dark nose leather
  const nose = new THREE.Mesh(getSharedSphereGeometry(0.028, 10, 10), noseMat);
  nose.scale.set(1.22, 0.82, 0.85);
  nose.position.set(0, 0.072, -0.312);
  headGroup.add(nose);

  // Cupped upright alert German Shepherd ears (sculpted dark outer shell + warm inner ear lining)
  const earOuterGeo = getCachedKodaEarOuterGeometry();
  const earInnerGeo = getCachedKodaEarInnerGeometry();

  const earLeft = new THREE.Mesh(earOuterGeo, saddleBlackMat);
  earLeft.name = 'koda_ear_left';
  earLeft.position.set(-0.066, 0.168, -0.028);
  earLeft.rotation.set(-0.12, 0.24, 0.13);
  const earLeftInner = new THREE.Mesh(earInnerGeo, innerEarMat);
  earLeftInner.position.set(0, 0, -0.011);
  earLeft.add(earLeftInner);
  headGroup.add(earLeft);

  const earRight = new THREE.Mesh(earOuterGeo, saddleBlackMat);
  earRight.name = 'koda_ear_right';
  earRight.position.set(0.066, 0.168, -0.028);
  earRight.rotation.set(-0.12, -0.24, -0.13);
  const earRightInner = new THREE.Mesh(earInnerGeo, innerEarMat);
  earRightInner.position.set(0, 0, -0.011);
  earRight.add(earRightInner);
  headGroup.add(earRight);

  // Bushy curved German Shepherd saber tail
  const tailPivot = new THREE.Group();
  tailPivot.position.set(0, 0.065, 0.415);
  const tailMesh = new THREE.Mesh(getCachedKodaTailGeometry(), saddleBlackMat);
  tailMesh.name = 'koda_saber_tail';
  tailMesh.rotation.x = 2.28;
  tailMesh.castShadow = true;
  tailPivot.add(tailMesh);
  const tailPlume = new THREE.Mesh(getSharedCapsuleGeometry(0.028, 0.20, 6, 8), tanFurMat);
  tailPlume.rotation.x = -0.92;
  tailPlume.position.set(0, -0.15, 0.16);
  tailPivot.add(tailPlume);
  bodyGroup.add(tailPivot);

  // 4 Articulated Anatomical Legs (Straight Athletic Forelegs + Angled Hocked Hindlegs + 4-Toed Paws + Paw Pad)
  const makeDogLeg = (x: number, z: number, isBack: boolean) => {
    const pivot = new THREE.Group();
    pivot.position.set(x, 0.53, z);
    pivot.userData.legKind = isBack ? 'hocked_hind' : 'athletic_fore';

    if (isBack) {
      // Muscular upper femur thigh angling forward-down to stifle
      const thigh = new THREE.Mesh(getSharedCapsuleGeometry(0.064, 0.16, 8, 12), tanFurMat);
      thigh.scale.set(0.86, 1.0, 1.18);
      thigh.position.set(0, -0.11, -0.02);
      thigh.rotation.x = 0.28;
      thigh.castShadow = true;
      pivot.add(thigh);

      // Tibia angling back to prominent Shepherd hock joint
      const tibia = new THREE.Mesh(getSharedCapsuleGeometry(0.042, 0.16, 8, 10), tanFurMat);
      tibia.position.set(0, -0.265, 0.032);
      tibia.rotation.x = -0.44;
      tibia.castShadow = true;
      pivot.add(tibia);

      // Hock joint + vertical metatarsal pastern
      const hock = new THREE.Mesh(getSharedSphereGeometry(0.036, 8, 8), creamFurMat);
      hock.position.set(0, -0.355, 0.068);
      pivot.add(hock);

      const pastern = new THREE.Mesh(getSharedCapsuleGeometry(0.029, 0.125, 6, 10), creamFurMat);
      pastern.position.set(0, -0.435, 0.036);
      pastern.rotation.x = 0.22;
      pivot.add(pastern);

      // Sculpted canine hind paw with 4 forward toes + central metatarsal paw pad
      const pawBase = new THREE.Mesh(getSharedSphereGeometry(0.040, 10, 8), tanFurMat);
      pawBase.scale.set(1.04, 0.62, 1.25);
      pawBase.position.set(0, -0.502, 0.008);
      pivot.add(pawBase);
      const pawPad = new THREE.Mesh(getSharedSphereGeometry(0.024, 8, 6), noseMat);
      pawPad.scale.set(1.08, 0.42, 1.12);
      pawPad.position.set(0, -0.517, 0.014);
      pivot.add(pawPad);
      for (const tx of [-0.025, -0.0085, 0.0085, 0.025]) {
        const toe = new THREE.Mesh(getSharedSphereGeometry(0.0135, 6, 6), saddleBlackMat);
        toe.scale.set(0.86, 0.72, 1.30);
        toe.position.set(tx, -0.508, -0.035 + Math.abs(tx) * 0.30);
        pivot.add(toe);
      }
    } else {
      // Sculpted muscular foreleg shoulder + humerus + elbow + vertical radius + pastern
      const upperArm = new THREE.Mesh(getSharedCapsuleGeometry(0.054, 0.165, 8, 12), tanFurMat);
      upperArm.scale.set(0.90, 1.0, 1.06);
      upperArm.position.set(0, -0.125, 0.015);
      upperArm.rotation.x = -0.16;
      upperArm.castShadow = true;
      pivot.add(upperArm);

      const elbow = new THREE.Mesh(getSharedSphereGeometry(0.044, 8, 8), tanFurMat);
      elbow.position.set(0, -0.22, 0.032);
      pivot.add(elbow);

      const forearm = new THREE.Mesh(getSharedCapsuleGeometry(0.035, 0.19, 8, 10), creamFurMat);
      forearm.position.set(0, -0.345, 0.012);
      forearm.rotation.x = 0.08;
      forearm.castShadow = true;
      pivot.add(forearm);

      // Sculpted canine forepaw with 4 forward toes + central metacarpal paw pad
      const pawBase = new THREE.Mesh(getSharedSphereGeometry(0.041, 10, 8), tanFurMat);
      pawBase.scale.set(1.06, 0.64, 1.26);
      pawBase.position.set(0, -0.498, -0.014);
      pivot.add(pawBase);
      const pawPad = new THREE.Mesh(getSharedSphereGeometry(0.024, 8, 6), noseMat);
      pawPad.scale.set(1.08, 0.42, 1.12);
      pawPad.position.set(0, -0.514, -0.008);
      pivot.add(pawPad);
      for (const tx of [-0.026, -0.009, 0.009, 0.026]) {
        const toe = new THREE.Mesh(getSharedSphereGeometry(0.0138, 6, 6), saddleBlackMat);
        toe.scale.set(0.86, 0.72, 1.30);
        toe.position.set(tx, -0.506, -0.054 + Math.abs(tx) * 0.30);
        pivot.add(toe);
      }
    }

    root.add(pivot);
    return pivot;
  };

  const frontLeftLeg = makeDogLeg(-0.112, -0.245, false);
  const frontRightLeg = makeDogLeg(0.112, -0.245, false);
  const backLeftLeg = makeDogLeg(-0.110, 0.275, true);
  const backRightLeg = makeDogLeg(0.110, 0.275, true);

  // Bake each articulated segment into 1 draw call (total <= 13 meshes) while keeping the sculpted
  // `anatomical_canine_torso` LatheGeometry (full kodaFurAlbedo/Normal/Roughness) and upright cupped ears intact
  bakeLimbSubtreeToSingleMesh(bodyGroup, new Set<THREE.Object3D>([ribcage, headGroup, tailPivot]), {
    castShadow: true,
    name: 'koda_body_baked',
  });
  bakeLimbSubtreeToSingleMesh(headGroup, new Set<THREE.Object3D>([earLeft, earRight]), {
    castShadow: true,
    name: 'koda_head_baked',
  });
  bakeLimbSubtreeToSingleMesh(tailPivot, undefined, { castShadow: true, name: 'koda_tail_baked' });
  bakeLimbSubtreeToSingleMesh(frontLeftLeg, undefined, { castShadow: true, name: 'koda_fl_baked' });
  bakeLimbSubtreeToSingleMesh(frontRightLeg, undefined, { castShadow: true, name: 'koda_fr_baked' });
  bakeLimbSubtreeToSingleMesh(backLeftLeg, undefined, { castShadow: true, name: 'koda_bl_baked' });
  bakeLimbSubtreeToSingleMesh(backRightLeg, undefined, { castShadow: true, name: 'koda_br_baked' });

  return {
    root,
    bodyGroup,
    headGroup,
    tailPivot,
    frontLeftLeg,
    frontRightLeg,
    backLeftLeg,
    backRightLeg,
    earLeft,
    earRight,
  };
}

const SQUADMATE_PALETTES: Record<SquadmateId, Array<{ coat: number; armor: number; accent: number; face: number }>> = {
  mira: [
    { coat: 0x3b4634, armor: 0x2a3038, accent: 0xc92c2c, face: 0xc68b67 },
    { coat: 0x3b464c, armor: 0x242c32, accent: 0xe6a145, face: 0xc68b67 },
  ],
  viper: [
    { coat: 0x3b4634, armor: 0x232a1f, accent: 0xc99a3b, face: 0xc68b67 },
    { coat: 0x222b30, armor: 0x171d22, accent: 0x7ab8d6, face: 0xc68b67 },
  ],
  viktor: [
    { coat: 0x1e242b, armor: 0x2a3038, accent: 0xc99a3b, face: 0xc68b67 },
    { coat: 0x322b26, armor: 0x23201d, accent: 0xd15a47, face: 0xc68b67 },
  ],
};

export function getSquadmatePalette(id: SquadmateId, outfitIndex = 0) {
  const list = SQUADMATE_PALETTES[id];
  const safeIdx = ((Math.floor(outfitIndex) % list.length) + list.length) % list.length;
  return list[safeIdx];
}

/**
 * Builds distinct Squadmate 3D models matching Attached Images 5, 6, and 7:
 * - Capt. Mira Vance (NIGHTINGALE): olive combat jacket, crimson medic cross patch on plate carrier,
 *   tied-back hair bun, comms headset with boom mic, rugged tactical tablet pouch.
 * - Sgt. Devraj "Viper" Rao (VIPER-4): olive recon uniform, draped sniper hood & patterned shemagh scarf,
 *   ear-pro headset, marksman rifle with scope & bipod.
 * - Lt. Viktor Orlov (ANVIL): heavy slate composite shoulder/collar armor, tactical helmet with raised
 *   curved polycarbonate blast visor, breaching tool on vest.
 */
export function buildSquadmateModel(
  textures: ProceduralTextureSet,
  id: SquadmateId,
  outfitIndex = 0,
): HumanoidRig {
  const rig = buildOperatorModel(textures, 'shadow_recon', 'tactical_hood', 'matte_carbon', false);
  const pal = getSquadmatePalette(id, outfitIndex);
  rig.coatMat.color.setHex(pal.coat);
  rig.armorMat.color.setHex(pal.armor);
  rig.accentMat.color.setHex(pal.accent);
  rig.maskMat.color.setHex(pal.face);
  if (rig.capeMesh) rig.capeMesh.visible = false;
  rig.hoodMesh.visible = id === 'viper';
  rig.visorMesh.visible = false;
  rig.crestMesh.visible = false;

  const breatherObj = rig.head.getObjectByName('respirator_breather');
  if (breatherObj) breatherObj.visible = false;

  const hatMat = new THREE.MeshStandardMaterial({
    color: id === 'mira' ? 0x1d1714 : id === 'viktor' ? 0x262b32 : 0x3b4634,
    normalMap: textures?.fabricNormal ?? null,
    normalScale: new THREE.Vector2(0.45, 0.45),
    roughness: 0.84,
    metalness: 0.04,
    envMapIntensity: 0.34,
  });
  const darkStrapMat = new THREE.MeshStandardMaterial({
    color: 0x1a1f25,
    normalMap: textures?.fabricNormal ?? null,
    normalScale: new THREE.Vector2(0.4, 0.4),
    roughness: 0.82,
    metalness: 0.08,
    envMapIntensity: 0.34,
  });
  const portraitUrl =
    id === 'mira'
      ? ATTACHED_ASSETS.portraits.mira
      : id === 'viper'
        ? ATTACHED_ASSETS.portraits.viper
        : ATTACHED_ASSETS.portraits.viktor;
  const irisHex = id === 'mira' ? 0x567a48 : id === 'viper' ? 0x4b3422 : 0x4c6e8a;
  const headSkipObjs = attachAnatomicalHumanFace(rig, {
    portraitUrl,
    skinHex: pal.face,
    hairHex: id === 'mira' ? 0x1e1714 : id === 'viktor' ? 0x3b3835 : 0x1a1512,
    irisHex,
    skinBump: textures?.camoBump ?? null,
    skinRoughness: textures?.camoRoughness ?? null,
  });

  // Tactical comms headset earcups + headband + boom mic
  for (const sx of [-0.136, 0.136]) {
    const earcup = new THREE.Mesh(getSharedSculptedShaftGeometry(0.044, 0.044, 0.034, 8, false, 0, Math.PI * 2, 1.05), darkStrapMat);
    earcup.rotation.z = Math.PI / 2;
    earcup.position.set(sx, 0.145, -0.01);
    rig.head.add(earcup);
  }
  const headband = new THREE.Mesh(
    getSharedTorusGeometry(0.142, 0.014, 6, 12, Math.PI),
    darkStrapMat,
  );
  headband.position.set(0, 0.148, -0.01);
  rig.head.add(headband);
  const boomMic = new THREE.Mesh(getSharedSculptedShaftGeometry(0.006, 0.006, 0.13, 6, false, 0, Math.PI * 2, 1.0), darkStrapMat);
  boomMic.rotation.x = Math.PI / 2.2;
  boomMic.rotation.z = 0.28;
  boomMic.position.set(-0.095, 0.095, -0.085);
  rig.head.add(boomMic);

  // MOLLE webbing horizontal strips across plate carrier
  for (const my of [0.33, 0.37, 0.41]) {
    const molleStrip = new THREE.Mesh(getSharedBoxGeometry(0.34, 0.012, 0.02), darkStrapMat);
    molleStrip.position.set(0, my, -0.182);
    rig.body.add(molleStrip);
  }

  if (id === 'mira') {
    // Attached Image 5: Capt. Mira Vance — tied-back dark hair bun, crimson medic cross patch on chest, field tablet
    const hairCap = new THREE.Mesh(
      getSharedSphereGeometry(0.142, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.58),
      hatMat,
    );
    hairCap.position.set(0, 0.162, 0.008);
    rig.head.add(hairCap);
    const hairBun = new THREE.Mesh(getSharedSphereGeometry(0.056, 8, 8), hatMat);
    hairBun.position.set(0, 0.145, 0.148);
    rig.head.add(hairBun);

    // Tan patch background + Crimson Medic Cross on front plate carrier
    const patchBgMat = new THREE.MeshStandardMaterial({ color: 0x807257, roughness: 0.86, envMapIntensity: 0.32 });
    const medicRedMat = new THREE.MeshStandardMaterial({ color: 0xa82424, roughness: 0.80, envMapIntensity: 0.34 });
    const patchBg = new THREE.Mesh(getSharedBoxGeometry(0.086, 0.086, 0.014), patchBgMat);
    patchBg.position.set(0, 0.435, -0.184);
    rig.body.add(patchBg);
    const crossH = new THREE.Mesh(getSharedBoxGeometry(0.062, 0.022, 0.018), medicRedMat);
    crossH.position.set(0, 0.435, -0.186);
    rig.body.add(crossH);
    const crossV = new THREE.Mesh(getSharedBoxGeometry(0.022, 0.062, 0.018), medicRedMat);
    crossV.position.set(0, 0.435, -0.186);
    rig.body.add(crossV);

    // Rugged tactical tablet mounted at hip/vest
    const tabletFrame = new THREE.Mesh(getSharedBoxGeometry(0.17, 0.115, 0.022), darkStrapMat);
    tabletFrame.position.set(-0.14, 0.16, -0.175);
    tabletFrame.rotation.y = 0.25;
    rig.body.add(tabletFrame);

    rig.root.scale.set(0.95, 0.96, 0.95);
  } else if (id === 'viper') {
    // Attached Image 6: Sgt. Devraj "Viper" Rao — draped sniper hood + patterned shemagh collar + long sniper barrel & scope
    const shemaghMat = new THREE.MeshStandardMaterial({ color: 0x574d3c, normalMap: textures?.fabricNormal ?? null, roughness: 0.88, envMapIntensity: 0.30 });
    const shemaghWrap = new THREE.Mesh(getSharedTorusGeometry(0.17, 0.072, 8, 14), shemaghMat);
    shemaghWrap.rotation.x = Math.PI / 2;
    shemaghWrap.position.set(0, 0.58, -0.01);
    rig.body.add(shemaghWrap);

    // Extend Viper's rifle with long marksman scope & bipod
    const viperScope = new THREE.Mesh(getSharedSculptedShaftGeometry(0.02, 0.02, 0.22, 8, false, 0, Math.PI * 2, 1.02), darkStrapMat);
    viperScope.rotation.x = Math.PI / 2;
    viperScope.position.set(0, 0.098, -0.02);
    rig.weaponGroup.add(viperScope);
  } else if (id === 'viktor') {
    // Attached Image 7: Lt. Viktor Orlov (ANVIL) — heavy composite shoulder/collar armor + helmet with raised blast visor
    const helmet = new THREE.Mesh(
      getSharedSphereGeometry(0.148, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.56),
      hatMat,
    );
    helmet.position.set(0, 0.166, 0);
    rig.head.add(helmet);

    // Raised curved clear/slate polycarbonate blast visor mounted on helmet brow
    const blastVisorMat = new THREE.MeshStandardMaterial({
      color: 0x7a96a8,
      roughness: 0.32,
      metalness: 0.65,
      envMapIntensity: 0.55,
    });
    const raisedVisor = new THREE.Mesh(
      getSharedSculptedShaftGeometry(0.156, 0.156, 0.068, 12, true, Math.PI - 1.05, 2.1, 1.03),
      blastVisorMat,
    );
    raisedVisor.position.set(0, 0.232, -0.018);
    raisedVisor.rotation.x = -0.22;
    rig.head.add(raisedVisor);

    // High ballistic neck/collar guard + enlarged heavy shoulder pauldrons
    const ballisticCollar = new THREE.Mesh(
      getSharedSculptedShaftGeometry(0.185, 0.205, 0.11, 12, true, -Math.PI * 0.65, Math.PI * 1.3, 1.04),
      rig.armorMat,
    );
    ballisticCollar.position.set(0, 0.61, 0.02);
    rig.body.add(ballisticCollar);

    for (const sx of [-0.26, 0.26]) {
      const heavyGuard = new THREE.Mesh(getSharedBoxGeometry(0.13, 0.12, 0.22), rig.armorMat);
      heavyGuard.position.set(sx, 0.53, 0);
      heavyGuard.rotation.z = sx < 0 ? 0.25 : -0.25;
      rig.body.add(heavyGuard);
    }

    rig.root.scale.set(1.08, 1.06, 1.08);
  }

  // Bake Squadmate into <= 7 articulated limb draw calls (Head, Torso+Armor, LeftArm, RightArm, LeftLeg, RightLeg, Weapon)
  if (breatherObj) {
    rig.head.remove(breatherObj);
  }
  void headSkipObjs;
  bakeLimbSubtreeToSingleMesh(rig.head, undefined, { castShadow: false, name: `squad_${id}_head` });
  bakeLimbSubtreeToSingleMesh(rig.weaponGroup, new Set<THREE.Object3D>([rig.muzzleFlash]), {
    castShadow: false,
    name: `squad_${id}_weapon`,
  });
  bakeLimbSubtreeToSingleMesh(rig.leftArm, undefined, { castShadow: false, name: `squad_${id}_left_arm` });
  bakeLimbSubtreeToSingleMesh(rig.rightArm, new Set<THREE.Object3D>([rig.weaponGroup]), {
    castShadow: false,
    name: `squad_${id}_right_arm`,
  });
  bakeLimbSubtreeToSingleMesh(rig.leftLeg, undefined, { castShadow: false, name: `squad_${id}_left_leg` });
  bakeLimbSubtreeToSingleMesh(rig.rightLeg, undefined, { castShadow: false, name: `squad_${id}_right_leg` });

  const bakedBody = bakeLimbSubtreeToSingleMesh(
    rig.body,
    new Set<THREE.Object3D>([rig.head, rig.leftArm, rig.rightArm]),
    { castShadow: true, name: `squad_${id}_torso_armor` },
  );
  if (bakedBody) {
    rig.hitMeshes.length = 0;
    rig.hitMeshes.push(bakedBody);
  }

  return rig;
}

/**
 * Builds distinct Enemy Faction models matching Attached Enemy Reference Images 1–5
 * plus Colonel Merek Vane (Main Boss — Attached Image 8):
 * 1. `iron_directorate`: Dark burgundy-charcoal jacket, slate chest plate with sculpted crimson
 *    winged insignia, matte black combat helmet + half-face mask, glowing crimson optical visor
 *    goggles with monocular lens, hostile armored gloves, and Iron Directorate MK-IV Assault Rifle.
 * 2. `ash_marauders`: Weathered brown-rust coat, burnt-amber hazard-striped chest & pauldron armor,
 *    diagonal shell bandolier, olive helmet with raised brow goggles, chunky desert-tan twin-canister
 *    respirator, hostile armored gloves, and Ash Marauder Shock Carbine with drum mag & heat shield.
 * 3. `obsidian_syndicate`: Midnight-obsidian stealth hood & tunic, dark steel segmented armor,
 *    glowing electric-cyan twin rangefinder goggles, hostile armored gloves, and suppressed
 *    Obsidian Syndicate Overwatch Sniper with illuminated scope, bipod & cyan targeting laser box.
 */
interface BakedLimbTemplate {
  geometry: THREE.BufferGeometry;
  material: THREE.MeshStandardMaterial;
  name: string;
  castShadow: boolean;
  receiveShadow: boolean;
  position: THREE.Vector3;
  rotation: THREE.Euler;
  scale: THREE.Vector3;
}

interface NodeTransformSnapshot {
  position: THREE.Vector3;
  rotation: THREE.Euler;
  scale: THREE.Vector3;
}

interface BakedEnemyTemplate {
  bodyTx: NodeTransformSnapshot;
  headTx: NodeTransformSnapshot;
  leftArmTx: NodeTransformSnapshot;
  rightArmTx: NodeTransformSnapshot;
  leftForearmTx: NodeTransformSnapshot;
  rightForearmTx: NodeTransformSnapshot;
  leftLegTx: NodeTransformSnapshot;
  rightLegTx: NodeTransformSnapshot;
  leftShinTx: NodeTransformSnapshot;
  rightShinTx: NodeTransformSnapshot;
  weaponGroupTx: NodeTransformSnapshot;
  muzzleFlashTx: NodeTransformSnapshot;
  limbs: {
    body: BakedLimbTemplate | null;
    head: BakedLimbTemplate | null;
    leftArm: BakedLimbTemplate | null;
    rightArm: BakedLimbTemplate | null;
    leftLeg: BakedLimbTemplate | null;
    rightLeg: BakedLimbTemplate | null;
    weapon: BakedLimbTemplate | null;
  };
  muzzleFlashGeo: THREE.BufferGeometry;
  muzzleFlashMat: THREE.MeshBasicMaterial;
  hpBarBgGeo: THREE.BufferGeometry;
  hpBarFillGeo: THREE.BufferGeometry;
  hpBarColorHex: number;
}

const enemyModelTemplateCache = new Map<string, BakedEnemyTemplate>();

function snapshotTransform(obj: THREE.Object3D): NodeTransformSnapshot {
  return {
    position: obj.position.clone(),
    rotation: obj.rotation.clone(),
    scale: obj.scale.clone(),
  };
}

function applyTransformSnapshot(obj: THREE.Object3D, tx: NodeTransformSnapshot): void {
  obj.position.copy(tx.position);
  obj.rotation.copy(tx.rotation);
  obj.scale.copy(tx.scale);
}

function captureBakedLimbTemplate(mesh: THREE.Mesh | null): BakedLimbTemplate | null {
  if (!mesh || !mesh.geometry) return null;
  if (!mesh.geometry.userData) mesh.geometry.userData = {};
  mesh.geometry.userData.sharedCached = true;
  const mat = (mesh.material as THREE.MeshStandardMaterial).clone();
  return {
    geometry: mesh.geometry,
    material: mat,
    name: mesh.name,
    castShadow: mesh.castShadow,
    receiveShadow: mesh.receiveShadow,
    position: mesh.position.clone(),
    rotation: mesh.rotation.clone(),
    scale: mesh.scale.clone(),
  };
}

function instantiateBakedLimbMesh(tpl: BakedLimbTemplate | null): THREE.Mesh | null {
  if (!tpl) return null;
  const mat = tpl.material.clone();
  const mesh = new THREE.Mesh(tpl.geometry, mat);
  mesh.name = tpl.name;
  mesh.castShadow = tpl.castShadow;
  mesh.receiveShadow = tpl.receiveShadow;
  mesh.position.copy(tpl.position);
  mesh.rotation.copy(tpl.rotation);
  mesh.scale.copy(tpl.scale);
  return mesh;
}

function instantiateEnemyFromTemplate(tpl: BakedEnemyTemplate): HumanoidRig {
  const root = new THREE.Group();
  const body = new THREE.Group();
  applyTransformSnapshot(body, tpl.bodyTx);
  root.add(body);

  const head = new THREE.Group();
  applyTransformSnapshot(head, tpl.headTx);
  body.add(head);

  const leftArm = new THREE.Group();
  applyTransformSnapshot(leftArm, tpl.leftArmTx);
  body.add(leftArm);
  const leftForearm = new THREE.Group();
  applyTransformSnapshot(leftForearm, tpl.leftForearmTx);
  leftArm.add(leftForearm);

  const rightArm = new THREE.Group();
  applyTransformSnapshot(rightArm, tpl.rightArmTx);
  body.add(rightArm);
  const rightForearm = new THREE.Group();
  applyTransformSnapshot(rightForearm, tpl.rightForearmTx);
  rightArm.add(rightForearm);

  const weaponGroup = new THREE.Group();
  applyTransformSnapshot(weaponGroup, tpl.weaponGroupTx);
  rightArm.add(weaponGroup);

  const muzzleFlash = new THREE.Mesh(tpl.muzzleFlashGeo, tpl.muzzleFlashMat.clone());
  applyTransformSnapshot(muzzleFlash, tpl.muzzleFlashTx);
  muzzleFlash.visible = false;
  weaponGroup.add(muzzleFlash);

  const leftLeg = new THREE.Group();
  applyTransformSnapshot(leftLeg, tpl.leftLegTx);
  root.add(leftLeg);
  const leftShin = new THREE.Group();
  applyTransformSnapshot(leftShin, tpl.leftShinTx);
  leftLeg.add(leftShin);

  const rightLeg = new THREE.Group();
  applyTransformSnapshot(rightLeg, tpl.rightLegTx);
  root.add(rightLeg);
  const rightShin = new THREE.Group();
  applyTransformSnapshot(rightShin, tpl.rightShinTx);
  rightLeg.add(rightShin);

  const bodyMesh = instantiateBakedLimbMesh(tpl.limbs.body);
  if (bodyMesh) body.add(bodyMesh);
  const headMesh = instantiateBakedLimbMesh(tpl.limbs.head);
  if (headMesh) head.add(headMesh);
  const leftArmMesh = instantiateBakedLimbMesh(tpl.limbs.leftArm);
  if (leftArmMesh) leftArm.add(leftArmMesh);
  const rightArmMesh = instantiateBakedLimbMesh(tpl.limbs.rightArm);
  if (rightArmMesh) rightArm.add(rightArmMesh);
  const leftLegMesh = instantiateBakedLimbMesh(tpl.limbs.leftLeg);
  if (leftLegMesh) leftLeg.add(leftLegMesh);
  const rightLegMesh = instantiateBakedLimbMesh(tpl.limbs.rightLeg);
  if (rightLegMesh) rightLeg.add(rightLegMesh);
  const weaponMesh = instantiateBakedLimbMesh(tpl.limbs.weapon);
  if (weaponMesh) weaponGroup.add(weaponMesh);

  const hitMeshes: THREE.Mesh[] = [];
  for (const m of [bodyMesh, headMesh, leftArmMesh, rightArmMesh, leftLegMesh, rightLegMesh, weaponMesh]) {
    if (m) hitMeshes.push(m);
  }
  const coatMat =
    (bodyMesh?.material as THREE.MeshStandardMaterial | undefined) ??
    new THREE.MeshStandardMaterial({ color: 0x333333 });

  const dummyMesh = new THREE.Mesh();
  dummyMesh.visible = false;

  const hpBarGroup = new THREE.Group();
  hpBarGroup.position.set(0, 2.15, 0);
  hpBarGroup.visible = false;
  const bg = new THREE.Mesh(
    tpl.hpBarBgGeo,
    new THREE.MeshBasicMaterial({ color: 0x0a0d11, side: THREE.DoubleSide }),
  );
  hpBarGroup.add(bg);
  const hpBarFill = new THREE.Mesh(
    tpl.hpBarFillGeo,
    new THREE.MeshBasicMaterial({ color: tpl.hpBarColorHex, side: THREE.DoubleSide }),
  );
  hpBarFill.position.set(-0.43, 0, 0.008);
  hpBarGroup.add(hpBarFill);
  root.add(hpBarGroup);

  return {
    root,
    body,
    head,
    leftArm,
    rightArm,
    leftForearm,
    rightForearm,
    leftLeg,
    rightLeg,
    leftShin,
    rightShin,
    weaponGroup,
    muzzleFlash,
    coatMat,
    armorMat: coatMat,
    maskMat: coatMat,
    accentMat: coatMat,
    weaponBodyMat: (weaponMesh?.material as THREE.MeshStandardMaterial | undefined) ?? coatMat,
    weaponAccentMat: coatMat,
    visorMesh: dummyMesh,
    hoodMesh: dummyMesh,
    crestMesh: dummyMesh,
    hpBarGroup,
    hpBarFill,
    hitMeshes,
  };
}

export function clearEnemyModelTemplateCache(): void {
  for (const tpl of enemyModelTemplateCache.values()) {
    for (const limb of Object.values(tpl.limbs)) {
      if (!limb) continue;
      limb.geometry.dispose();
      limb.material.dispose();
    }
    tpl.muzzleFlashGeo.dispose();
    tpl.muzzleFlashMat.dispose();
    tpl.hpBarBgGeo.dispose();
    tpl.hpBarFillGeo.dispose();
  }
  enemyModelTemplateCache.clear();
}

export function buildEnemyModel(
  textures: ProceduralTextureSet,
  faction: EnemyFaction,
  isBoss = false,
): HumanoidRig {
  const cacheKey = `${faction}:${isBoss ? 1 : 0}:${textures.fabricNormal?.uuid ?? 'none'}`;
  const cachedTpl = enemyModelTemplateCache.get(cacheKey);
  if (cachedTpl) {
    return instantiateEnemyFromTemplate(cachedTpl);
  }

  const rig = buildOperatorModel(textures, 'shadow_recon', 'nvg_visor', 'matte_carbon', false);

  // Shared faction PBR materials (matte fabric/skin/armor, metalness=0.65 on plates/weapons)
  const matteBlackMat = new THREE.MeshStandardMaterial({
    color: 0x15191f,
    normalMap: textures.fabricNormal,
    roughnessMap: textures.metalRoughness,
    roughness: 0.82,
    metalness: 0.12,
    envMapIntensity: 0.34,
  });
  const gunmetalMat = new THREE.MeshStandardMaterial({
    color: 0x242a32,
    roughnessMap: textures.metalRoughness,
    roughness: 0.40,
    metalness: 0.65,
    envMapIntensity: 0.48,
  });
  const darkSteelMat = new THREE.MeshStandardMaterial({
    color: 0x1a2028,
    roughnessMap: textures.metalRoughness,
    roughness: 0.38,
    metalness: 0.65,
    envMapIntensity: 0.48,
  });
  const crimsonArmorMat = new THREE.MeshStandardMaterial({
    color: 0xa61e24,
    roughness: 0.46,
    metalness: 0.45,
    envMapIntensity: 0.44,
  });
  const hazardArmorMat = new THREE.MeshStandardMaterial({
    map: textures.hazardStripeAlbedo,
    roughnessMap: textures.metalRoughness,
    color: 0xe6e6e6,
    roughness: 0.72,
    metalness: 0.18,
    envMapIntensity: 0.38,
  });
  const rustSteelMat = new THREE.MeshStandardMaterial({
    color: 0x543622,
    roughnessMap: textures.metalRoughness,
    roughness: 0.68,
    metalness: 0.36,
    envMapIntensity: 0.40,
  });
  const copperCoilMat = new THREE.MeshStandardMaterial({
    color: 0xb06430,
    roughness: 0.38,
    metalness: 0.65,
    envMapIntensity: 0.50,
  });
  const brassShellMat = new THREE.MeshStandardMaterial({
    color: 0xb8903e,
    roughness: 0.34,
    metalness: 0.65,
    envMapIntensity: 0.52,
  });
  const desertTanMat = new THREE.MeshStandardMaterial({
    color: 0x827056,
    normalMap: textures.fabricNormal,
    roughness: 0.86,
    metalness: 0.04,
    envMapIntensity: 0.32,
  });
  const oliveHelmetMat = new THREE.MeshStandardMaterial({
    color: 0x414433,
    roughnessMap: textures.metalRoughness,
    roughness: 0.78,
    metalness: 0.10,
    envMapIntensity: 0.36,
  });
  const weatheredSkinMat = new THREE.MeshStandardMaterial({
    color: 0xb58668,
    roughness: 0.80,
    metalness: 0.02,
    envMapIntensity: 0.30,
  });
  const crimsonGlowMat = new THREE.MeshStandardMaterial({
    color: 0xff3b30,
    emissive: 0xd91818,
    emissiveIntensity: 1.5,
    roughness: 0.18,
    metalness: 0.2,
  });
  const cyanGlowMat = new THREE.MeshStandardMaterial({
    color: 0x56f4ff,
    emissive: 0x00d0ff,
    emissiveIntensity: 1.65,
    roughness: 0.16,
    metalness: 0.2,
  });
  const amberGlowMat = new THREE.MeshStandardMaterial({
    color: 0xffa838,
    emissive: 0xd96b14,
    emissiveIntensity: 1.25,
    roughness: 0.22,
    metalness: 0.25,
  });
  const gloveLeatherMat = new THREE.MeshStandardMaterial({
    color: 0x13161b,
    normalMap: textures.hexGripNormal,
    normalScale: new THREE.Vector2(0.82, 0.82),
    roughness: 0.84,
    metalness: 0.05,
    envMapIntensity: 0.32,
  });
  const gloveCompositePlateMat = new THREE.MeshStandardMaterial({
    color: 0x262c34,
    roughnessMap: textures.metalRoughness,
    roughness: 0.38,
    metalness: 0.65,
    envMapIntensity: 0.48,
  });
  const gloveTrimGlowMat =
    faction === 'obsidian_syndicate'
      ? cyanGlowMat
      : faction === 'ash_marauders'
        ? amberGlowMat
        : crimsonGlowMat;

  // Base faction palette on inherited operator mats
  if (faction === 'iron_directorate') {
    rig.coatMat.color.setHex(isBoss ? 0x13161b : 0x3c2427);
    rig.armorMat.color.setHex(isBoss ? 0x22272f : 0x2e343c);
    rig.maskMat.color.setHex(isBoss ? 0xd2a88c : 0x1c2026);
    rig.accentMat.color.setHex(0xc8242b);
    (rig.visorMesh.material as THREE.MeshStandardMaterial).color.setHex(0xff3b30);
    (rig.visorMesh.material as THREE.MeshStandardMaterial).emissive.setHex(0xd91818);
    (rig.visorMesh.material as THREE.MeshStandardMaterial).emissiveIntensity = 1.75;
  } else if (faction === 'ash_marauders') {
    rig.coatMat.color.setHex(0x5b3b24);
    rig.armorMat.color.setHex(0x6e472a);
    rig.maskMat.color.setHex(0x8e7c61);
    rig.accentMat.color.setHex(0xe07b24);
  } else {
    rig.coatMat.color.setHex(0x10151d);
    rig.armorMat.color.setHex(0x1f2834);
    rig.maskMat.color.setHex(0x141920);
    rig.accentMat.color.setHex(0x38ecff);
    (rig.visorMesh.material as THREE.MeshStandardMaterial).color.setHex(0x52f2ff);
    (rig.visorMesh.material as THREE.MeshStandardMaterial).emissive.setHex(0x00c8ff);
    (rig.visorMesh.material as THREE.MeshStandardMaterial).emissiveIntensity = 1.95;
  }

  rig.hoodMesh.visible = faction === 'obsidian_syndicate' && !isBoss;
  if (rig.hoodMesh.visible) {
    (rig.hoodMesh.material as THREE.MeshStandardMaterial).color.setHex(0x111720);
  }
  rig.visorMesh.visible = !isBoss && faction !== 'ash_marauders';
  rig.crestMesh.visible = false;

  // Remove inherited default breather canisters (we replace with exact faction headgear below)
  const breatherObj = rig.head.getObjectByName('respirator_breather') as THREE.Group | undefined;
  if (breatherObj) {
    rig.head.remove(breatherObj);
  }

  // Track unbaked meshes per segment (glowing visors, goggles, textured hazard plates, laser emitter)
  const bodySkip = new Set<THREE.Object3D>([
    rig.head,
    rig.leftArm,
    rig.rightArm,
    ...(rig.capeMesh ? [rig.capeMesh] : []),
  ]);
  const headSkip = new Set<THREE.Object3D>();
  if (rig.visorMesh.visible) {
    headSkip.add(rig.visorMesh);
  }
  const leftForearmSkip = new Set<THREE.Object3D>();
  const rightForearmSkip = new Set<THREE.Object3D>([rig.weaponGroup]);

  // =========================================================================
  // 1. HOSTILE ARMORED TACTICAL GLOVES (Attached Image 2 — GLOVES ONLY, ZERO BARE HANDS)
  // =========================================================================
  const attachHostileArmoredGlove = (
    forearmPivot: THREE.Group,
    side: -1 | 1,
    skipSet: Set<THREE.Object3D>,
  ) => {
    // Cobra-buckle tactical wrist strap terminating cleanly at sleeve cuff
    const wristBuckle = new THREE.Mesh(getSharedBoxGeometry(0.088, 0.036, 0.082), matteBlackMat);
    wristBuckle.position.set(0, -0.205, 0);
    forearmPivot.add(wristBuckle);
    const buckleClasp = new THREE.Mesh(getSharedBoxGeometry(0.034, 0.026, 0.024), gloveCompositePlateMat);
    buckleClasp.position.set(0, -0.205, -0.042);
    forearmPivot.add(buckleClasp);

    // Rugged hex-grip leather glove palm & dorsal shell
    const gloveShell = new THREE.Mesh(getSharedBoxGeometry(0.078, 0.088, 0.068), gloveLeatherMat);
    gloveShell.position.set(0, -0.252, -0.006);
    forearmPivot.add(gloveShell);

    // Sculpted dark gunmetal composite dorsal armor shield + 4 beveled knuckle blocks
    const dorsalPlate = new THREE.Mesh(getSharedBoxGeometry(0.082, 0.044, 0.024), gloveCompositePlateMat);
    dorsalPlate.position.set(side * 0.008, -0.236, -0.038);
    forearmPivot.add(dorsalPlate);
    for (let k = -1.5; k <= 1.5; k += 1) {
      const knuckleBlock = new THREE.Mesh(getSharedBoxGeometry(0.017, 0.022, 0.026), gloveCompositePlateMat);
      knuckleBlock.position.set(k * 0.019 + side * 0.006, -0.264, -0.042);
      forearmPivot.add(knuckleBlock);
    }

    // Glowing crimson (or faction-accent) crevice vent strip on armored glove back (unbaked for real glow)
    const gloveGlowSlit = new THREE.Mesh(getSharedBoxGeometry(0.056, 0.009, 0.014), gloveTrimGlowMat);
    gloveGlowSlit.position.set(side * 0.008, -0.246, -0.047);
    forearmPivot.add(gloveGlowSlit);
    skipSet.add(gloveGlowSlit);

    // Articulated armored finger guards curling around weapon grip
    const fingerCluster = new THREE.Mesh(getSharedBoxGeometry(0.072, 0.042, 0.052), gloveCompositePlateMat);
    fingerCluster.position.set(0, -0.292, -0.014);
    forearmPivot.add(fingerCluster);
  };

  attachHostileArmoredGlove(rig.leftForearm, -1, leftForearmSkip);
  attachHostileArmoredGlove(rig.rightForearm, 1, rightForearmSkip);

  // =========================================================================
  // 2. FACTION-SPECIFIC 3D WEAPON SCULPT (Attached Image 1)
  // =========================================================================
  // Clear inherited operator rifle parts while preserving muzzleFlash
  for (const child of [...rig.weaponGroup.children]) {
    if (child !== rig.muzzleFlash) {
      rig.weaponGroup.remove(child);
    }
  }
  const weaponSkip = new Set<THREE.Object3D>([rig.muzzleFlash]);

  if (faction === 'iron_directorate') {
    // IRON DIRECTORATE MK-IV ASSAULT RIFLE (Image 1 Top):
    // Dark charcoal-slate receiver, angled crimson diagonal stripe, crimson-lit RDS reflex optic,
    // extended 45-rd mag, tactical adjustable stock, dual-port muzzle brake.
    const receiver = new THREE.Mesh(getSharedBoxGeometry(0.068, 0.098, 0.36), gunmetalMat);
    rig.weaponGroup.add(receiver);

    const stock = new THREE.Mesh(getSharedBoxGeometry(0.052, 0.108, 0.24), matteBlackMat);
    stock.position.set(0, -0.012, 0.27);
    rig.weaponGroup.add(stock);
    const stockStripe = new THREE.Mesh(getSharedBoxGeometry(0.056, 0.018, 0.12), crimsonArmorMat);
    stockStripe.position.set(0, 0.024, 0.28);
    rig.weaponGroup.add(stockStripe);

    const handguard = new THREE.Mesh(getSharedBoxGeometry(0.062, 0.076, 0.30), darkSteelMat);
    handguard.position.set(0, 0.008, -0.30);
    rig.weaponGroup.add(handguard);
    // Signature angled crimson diagonal stripe across MK-IV handguard
    const handguardCrimsonBand = new THREE.Mesh(getSharedBoxGeometry(0.068, 0.082, 0.068), crimsonArmorMat);
    handguardCrimsonBand.position.set(0, 0.008, -0.22);
    handguardCrimsonBand.rotation.x = 0.38;
    rig.weaponGroup.add(handguardCrimsonBand);

    const topRail = new THREE.Mesh(getSharedBoxGeometry(0.036, 0.014, 0.56), matteBlackMat);
    topRail.position.set(0, 0.054, -0.14);
    rig.weaponGroup.add(topRail);

    const barrel = new THREE.Mesh(getSharedSculptedShaftGeometry(0.016, 0.018, 0.24, 10, false, 0, Math.PI * 2, 1.0), darkSteelMat);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, 0.014, -0.52);
    rig.weaponGroup.add(barrel);

    const muzzleBrake = new THREE.Mesh(getSharedBoxGeometry(0.036, 0.034, 0.078), gunmetalMat);
    muzzleBrake.position.set(0, 0.014, -0.65);
    rig.weaponGroup.add(muzzleBrake);

    const pistolGrip = new THREE.Mesh(getSharedBoxGeometry(0.04, 0.11, 0.052), matteBlackMat);
    pistolGrip.position.set(0, -0.085, 0.09);
    pistolGrip.rotation.x = -0.28;
    rig.weaponGroup.add(pistolGrip);

    // Extended 45-round curved polymer magazine
    const extMag = new THREE.Mesh(getSharedBoxGeometry(0.044, 0.21, 0.074), matteBlackMat);
    extMag.position.set(0, -0.135, -0.05);
    extMag.rotation.x = 0.22;
    rig.weaponGroup.add(extMag);

    // Hooded Crimson RDS Optic on top rail + glowing crimson lens
    const rdsHood = new THREE.Mesh(getSharedBoxGeometry(0.052, 0.062, 0.115), gunmetalMat);
    rdsHood.position.set(0, 0.088, 0.01);
    rig.weaponGroup.add(rdsHood);
    const rdsCrimsonLens = new THREE.Mesh(getSharedBoxGeometry(0.056, 0.018, 0.036), crimsonGlowMat);
    rdsCrimsonLens.position.set(0, 0.088, -0.035);
    rig.weaponGroup.add(rdsCrimsonLens);
    weaponSkip.add(rdsCrimsonLens);

    rig.muzzleFlash.position.set(0, 0.014, -0.76);
  } else if (faction === 'ash_marauders') {
    // ASH MARAUDER SHOCK CARBINE (Image 1 Middle):
    // Weathered brown-rust receiver with burnt-amber hazard stripes, perforated barrel heat shield,
    // copper shock coil accent, angled foregrip, heavy 60-round contoured drum mag, skeletal tube stock.
    const receiver = new THREE.Mesh(getSharedBoxGeometry(0.078, 0.112, 0.36), rustSteelMat);
    rig.weaponGroup.add(receiver);

    // Hazard-striped upper receiver panel (unbaked to keep hazardStripeAlbedo crisp)
    const hazardPanel = new THREE.Mesh(getSharedBoxGeometry(0.082, 0.052, 0.16), hazardArmorMat);
    hazardPanel.position.set(0, 0.022, 0.04);
    rig.weaponGroup.add(hazardPanel);
    weaponSkip.add(hazardPanel);

    // Skeletal welded metal tube buttstock
    const stockTop = new THREE.Mesh(getSharedSculptedShaftGeometry(0.014, 0.014, 0.24, 8, false, 0, Math.PI * 2, 1.0), rustSteelMat);
    stockTop.rotation.x = Math.PI / 2;
    stockTop.position.set(0, 0.022, 0.28);
    rig.weaponGroup.add(stockTop);
    const stockBot = new THREE.Mesh(getSharedSculptedShaftGeometry(0.012, 0.012, 0.23, 8, false, 0, Math.PI * 2, 1.0), rustSteelMat);
    stockBot.rotation.x = Math.PI / 2 - 0.18;
    stockBot.position.set(0, -0.032, 0.28);
    rig.weaponGroup.add(stockBot);
    const stockButt = new THREE.Mesh(getSharedBoxGeometry(0.046, 0.115, 0.032), matteBlackMat);
    stockButt.position.set(0, -0.012, 0.39);
    rig.weaponGroup.add(stockButt);

    // Heavy shock forend + copper induction coil accent
    const forend = new THREE.Mesh(getSharedBoxGeometry(0.072, 0.088, 0.26), darkSteelMat);
    forend.position.set(0, 0.004, -0.28);
    rig.weaponGroup.add(forend);
    const shockCoil = new THREE.Mesh(getSharedSculptedShaftGeometry(0.03, 0.03, 0.14, 10, false, 0, Math.PI * 2, 1.04), copperCoilMat);
    shockCoil.rotation.x = Math.PI / 2;
    shockCoil.position.set(0, 0.012, -0.32);
    rig.weaponGroup.add(shockCoil);

    // Perforated contoured heat-shield barrel shroud
    const heatShield = new THREE.Mesh(getSharedSculptedShaftGeometry(0.034, 0.036, 0.22, 12, false, 0, Math.PI * 2, 1.02), rustSteelMat);
    heatShield.rotation.x = Math.PI / 2;
    heatShield.position.set(0, 0.016, -0.50);
    rig.weaponGroup.add(heatShield);

    // Angled tactical foregrip
    const angledGrip = new THREE.Mesh(getSharedBoxGeometry(0.038, 0.082, 0.056), matteBlackMat);
    angledGrip.position.set(0, -0.068, -0.26);
    angledGrip.rotation.x = -0.38;
    rig.weaponGroup.add(angledGrip);

    // Heavy 60-round contoured drum magazine
    const drumMag = new THREE.Mesh(getSharedSculptedShaftGeometry(0.095, 0.095, 0.086, 14, false, 0, Math.PI * 2, 1.04), matteBlackMat);
    drumMag.rotation.x = Math.PI / 2;
    drumMag.position.set(0, -0.118, -0.06);
    rig.weaponGroup.add(drumMag);
    const drumHub = new THREE.Mesh(getSharedSculptedShaftGeometry(0.042, 0.042, 0.094, 10, false, 0, Math.PI * 2, 1.05), rustSteelMat);
    drumHub.rotation.x = Math.PI / 2;
    drumHub.position.set(0, -0.118, -0.06);
    rig.weaponGroup.add(drumHub);

    rig.muzzleFlash.position.set(0, 0.016, -0.68);
  } else {
    // OBSIDIAN SYNDICATE OVERWATCH SNIPER (Image 1 Bottom):
    // Midnight-obsidian precision chassis, long sculpted suppressor, illuminated sniper scope
    // with cyan objective ring, top-mounted cyan targeting laser box, dual folding bipod, skeleton stock.
    const chassis = new THREE.Mesh(getSharedBoxGeometry(0.062, 0.086, 0.44), darkSteelMat);
    rig.weaponGroup.add(chassis);

    // Skeleton precision sniper stock with raised cheek rest
    const stockFrame = new THREE.Mesh(getSharedBoxGeometry(0.044, 0.11, 0.26), matteBlackMat);
    stockFrame.position.set(0, -0.018, 0.31);
    rig.weaponGroup.add(stockFrame);
    const cheekRiser = new THREE.Mesh(getSharedBoxGeometry(0.052, 0.028, 0.14), gunmetalMat);
    cheekRiser.position.set(0, 0.048, 0.28);
    rig.weaponGroup.add(cheekRiser);

    // Ventilated precision handguard + long free-floating barrel + long sculpted stealth suppressor
    const shroud = new THREE.Mesh(getSharedBoxGeometry(0.056, 0.064, 0.34), matteBlackMat);
    shroud.position.set(0, 0.012, -0.34);
    rig.weaponGroup.add(shroud);

    const longBarrel = new THREE.Mesh(getSharedSculptedShaftGeometry(0.014, 0.016, 0.34, 10, false, 0, Math.PI * 2, 1.0), gunmetalMat);
    longBarrel.rotation.x = Math.PI / 2;
    longBarrel.position.set(0, 0.016, -0.62);
    rig.weaponGroup.add(longBarrel);

    const suppressor = new THREE.Mesh(getSharedSculptedShaftGeometry(0.028, 0.028, 0.24, 12, false, 0, Math.PI * 2, 1.01), matteBlackMat);
    suppressor.rotation.x = Math.PI / 2;
    suppressor.position.set(0, 0.016, -0.86);
    rig.weaponGroup.add(suppressor);

    // Box sniper magazine
    const boxMag = new THREE.Mesh(getSharedBoxGeometry(0.044, 0.13, 0.088), matteBlackMat);
    boxMag.position.set(0, -0.092, -0.02);
    rig.weaponGroup.add(boxMag);

    // Folding dual front bipod beneath handguard
    for (const bx of [-0.032, 0.032]) {
      const leg = new THREE.Mesh(getSharedSculptedShaftGeometry(0.008, 0.007, 0.19, 8, false, 0, Math.PI * 2, 1.0), gunmetalMat);
      leg.rotation.x = Math.PI / 2.2;
      leg.rotation.z = bx < 0 ? 0.18 : -0.18;
      leg.position.set(bx, -0.038, -0.44);
      rig.weaponGroup.add(leg);
    }

    // Illuminated Long-Range Marksman Scope + glowing electric-cyan objective ring
    const scopeTube = new THREE.Mesh(getSharedSculptedShaftGeometry(0.02, 0.02, 0.29, 10, false, 0, Math.PI * 2, 1.02), matteBlackMat);
    scopeTube.rotation.x = Math.PI / 2;
    scopeTube.position.set(0, 0.095, -0.02);
    rig.weaponGroup.add(scopeTube);
    const scopeFrontBell = new THREE.Mesh(getSharedSculptedShaftGeometry(0.03, 0.02, 0.09, 10, false, 0, Math.PI * 2, 1.03), gunmetalMat);
    scopeFrontBell.rotation.x = Math.PI / 2;
    scopeFrontBell.position.set(0, 0.095, -0.18);
    rig.weaponGroup.add(scopeFrontBell);
    const scopeCyanRing = new THREE.Mesh(getSharedTorusGeometry(0.031, 0.0045, 6, 12), cyanGlowMat);
    scopeCyanRing.position.set(0, 0.095, -0.22);
    rig.weaponGroup.add(scopeCyanRing);
    weaponSkip.add(scopeCyanRing);

    // Top-mounted Cyan Targeting Laser Rangefinder Module on front rail
    const laserBox = new THREE.Mesh(getSharedBoxGeometry(0.044, 0.034, 0.11), gunmetalMat);
    laserBox.position.set(0, 0.062, -0.38);
    rig.weaponGroup.add(laserBox);
    const laserCyanEmitter = new THREE.Mesh(getSharedSphereGeometry(0.011, 8, 8), cyanGlowMat);
    laserCyanEmitter.position.set(0, 0.064, -0.44);
    rig.weaponGroup.add(laserCyanEmitter);
    weaponSkip.add(laserCyanEmitter);

    rig.muzzleFlash.position.set(0, 0.016, -1.04);
  }

  // =========================================================================
  // 3. FACTION-SPECIFIC HEADGEAR, ARMOR PLATES & SILHOUETTE ACCENTS
  // =========================================================================
  if (isBoss) {
    // Colonel Merek Vane (Main Boss — Attached Image 8): unmasked scarred veteran commander face
    // with high-res portrait projection, 3D corneal blinking eyes, silver-streaked hair, crimson cape (1.2x scale)
    const hairMat = new THREE.MeshStandardMaterial({ color: 0x262930, roughness: 0.72 });
    const silverMat = new THREE.MeshStandardMaterial({ color: 0xc8d0d8, roughness: 0.28, metalness: 0.85 });

    const hairCrown = new THREE.Mesh(
      getSharedSphereGeometry(0.144, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.54),
      hairMat,
    );
    hairCrown.position.set(0, 0.168, 0.008);
    rig.head.add(hairCrown);

    const bossFaceSkips = attachAnatomicalHumanFace(rig, {
      portraitUrl: ATTACHED_ASSETS.portraits.vane,
      skinHex: 0xd0a88e,
      hairHex: 0x2e3138,
      irisHex: 0x566470,
      isScarred: true,
      skinBump: textures?.camoBump ?? null,
      skinRoughness: textures?.camoRoughness ?? null,
    });
    for (const s of bossFaceSkips) headSkip.add(s);

    const earpiece = new THREE.Mesh(getSharedBoxGeometry(0.024, 0.042, 0.032), silverMat);
    earpiece.position.set(0.134, 0.138, -0.01);
    rig.head.add(earpiece);

    for (const sx of [-1, 1]) {
      const collarTab = new THREE.Mesh(getSharedBoxGeometry(0.045, 0.068, 0.028), crimsonArmorMat);
      collarTab.position.set(sx * 0.105, 0.585, -0.145);
      collarTab.rotation.z = sx * -0.24;
      rig.body.add(collarTab);

      const shoulderCrest = new THREE.Mesh(getSharedBoxGeometry(0.032, 0.088, 0.088), crimsonArmorMat);
      shoulderCrest.position.set(sx * 0.34, 0.48, 0);
      rig.body.add(shoulderCrest);

      const silverWing = new THREE.Mesh(getSharedBoxGeometry(0.036, 0.028, 0.068), silverMat);
      silverWing.position.set(sx * 0.342, 0.49, 0);
      rig.body.add(silverWing);
    }

    if (rig.capeMesh) {
      rig.capeMesh.visible = true;
      (rig.capeMesh.material as THREE.MeshStandardMaterial).color.setHex(0x6e141c);
    }
    rig.root.scale.set(1.2, 1.2, 1.2);
  } else {
    if (rig.capeMesh) rig.capeMesh.visible = false;

    if (faction === 'iron_directorate') {
      // ATTACHED IMAGE 3: Iron Directorate Scout / Trooper
      // Matte black FAST tactical combat helmet + side accessory rails + front NVG mount
      const helmetShell = new THREE.Mesh(
        getSharedSphereGeometry(0.156, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.56),
        matteBlackMat,
      );
      helmetShell.position.set(0, 0.176, 0.008);
      rig.head.add(helmetShell);
      const nvgShroud = new THREE.Mesh(getSharedBoxGeometry(0.058, 0.056, 0.036), gunmetalMat);
      nvgShroud.position.set(0, 0.252, -0.132);
      nvgShroud.rotation.x = -0.18;
      rig.head.add(nvgShroud);
      for (const rx of [-0.145, 0.145]) {
        const helmetRail = new THREE.Mesh(getSharedBoxGeometry(0.024, 0.034, 0.12), gunmetalMat);
        helmetRail.position.set(rx, 0.192, -0.01);
        rig.head.add(helmetRail);
      }

      // Sculpted matte black vented lower half-face tactical mask
      const lowerMask = new THREE.Mesh(getSharedBoxGeometry(0.148, 0.094, 0.105), matteBlackMat);
      lowerMask.position.set(0, 0.095, -0.092);
      lowerMask.rotation.x = 0.12;
      rig.head.add(lowerMask);

      // Glowing crimson optical visor goggles + right-eye circular monocular optic lens (Image 3)
      const goggleFrame = new THREE.Mesh(getSharedBoxGeometry(0.205, 0.068, 0.066), matteBlackMat);
      goggleFrame.position.set(0, 0.178, -0.118);
      rig.head.add(goggleFrame);
      const goggleVisorGlow = new THREE.Mesh(getSharedBoxGeometry(0.184, 0.048, 0.024), crimsonGlowMat);
      goggleVisorGlow.position.set(0, 0.178, -0.146);
      rig.head.add(goggleVisorGlow);
      headSkip.add(goggleVisorGlow);
      const monocularLens = new THREE.Mesh(getSharedSculptedShaftGeometry(0.026, 0.028, 0.034, 10, false, 0, Math.PI * 2, 1.03), crimsonGlowMat);
      monocularLens.rotation.x = Math.PI / 2;
      monocularLens.position.set(-0.046, 0.178, -0.155);
      rig.head.add(monocularLens);
      headSkip.add(monocularLens);

      // Sculpted Charcoal-Slate Ballistic Chest Plate + Crimson Winged Iron Directorate Insignia
      const chestSlate = new THREE.Mesh(getSharedBoxGeometry(0.35, 0.30, 0.068), gunmetalMat);
      chestSlate.position.set(0, 0.365, -0.155);
      rig.body.add(chestSlate);
      // Crimson winged crest in relief on chest
      const crestCenter = new THREE.Mesh(getSharedBoxGeometry(0.032, 0.11, 0.018), crimsonArmorMat);
      crestCenter.position.set(0, 0.385, -0.19);
      rig.body.add(crestCenter);
      for (const wx of [-1, 1]) {
        const wing = new THREE.Mesh(getSharedBoxGeometry(0.095, 0.042, 0.016), crimsonArmorMat);
        wing.position.set(wx * 0.062, 0.405, -0.19);
        wing.rotation.z = wx * 0.42;
        rig.body.add(wing);
      }
    } else if (faction === 'ash_marauders') {
      // ATTACHED IMAGE 4: Ash Marauder Shock Trooper
      // Olive tactical helmet with raised dust goggles strapped on brow
      const ashHelmet = new THREE.Mesh(
        getSharedSphereGeometry(0.16, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.56),
        oliveHelmetMat,
      );
      ashHelmet.position.set(0, 0.18, 0.008);
      rig.head.add(ashHelmet);
      const browGoggles = new THREE.Mesh(getSharedBoxGeometry(0.19, 0.062, 0.058), matteBlackMat);
      browGoggles.position.set(0, 0.246, -0.116);
      browGoggles.rotation.x = -0.22;
      rig.head.add(browGoggles);

      // Exposed weathered eyes/brow above chunky desert-tan twin-canister respirator
      const browFace = new THREE.Mesh(getSharedBoxGeometry(0.155, 0.068, 0.088), weatheredSkinMat);
      browFace.position.set(0, 0.168, -0.092);
      rig.head.add(browFace);
      const respCore = new THREE.Mesh(getSharedBoxGeometry(0.115, 0.11, 0.115), desertTanMat);
      respCore.position.set(0, 0.095, -0.118);
      rig.head.add(respCore);
      const respCenterIntake = new THREE.Mesh(getSharedSculptedShaftGeometry(0.032, 0.034, 0.052, 10, false, 0, Math.PI * 2, 1.04), matteBlackMat);
      respCenterIntake.rotation.x = Math.PI / 2;
      respCenterIntake.position.set(0, 0.072, -0.175);
      rig.head.add(respCenterIntake);
      for (const fx of [-0.082, 0.082]) {
        const canister = new THREE.Mesh(getSharedSculptedShaftGeometry(0.044, 0.046, 0.064, 12, false, 0, Math.PI * 2, 1.04), desertTanMat);
        canister.rotation.x = Math.PI / 2;
        canister.rotation.z = fx < 0 ? 0.36 : -0.36;
        canister.position.set(fx, 0.078, -0.145);
        rig.head.add(canister);
      }

      // Burnt-amber hazard-striped heavy chest plate & oversized Marauder pauldrons (unbaked for crisp stripes)
      const hazardChest = new THREE.Mesh(getSharedBoxGeometry(0.38, 0.32, 0.086), hazardArmorMat);
      hazardChest.position.set(0, 0.36, -0.155);
      rig.body.add(hazardChest);
      bodySkip.add(hazardChest);

      for (const px of [-1, 1]) {
        const armGroup = px < 0 ? rig.leftArm : rig.rightArm;
        const heavyPauldron = new THREE.Mesh(getSharedBoxGeometry(0.16, 0.19, 0.21), hazardArmorMat);
        heavyPauldron.position.set(px * 0.032, -0.025, 0);
        heavyPauldron.rotation.z = px * -0.14;
        armGroup.add(heavyPauldron);
      }

      // Diagonal brass-and-crimson heavy shotgun/shock shell bandolier across chest (Image 4)
      const bandolierBelt = new THREE.Mesh(getSharedBoxGeometry(0.066, 0.56, 0.024), oliveHelmetMat);
      bandolierBelt.position.set(0.01, 0.35, -0.205);
      bandolierBelt.rotation.z = 0.68;
      rig.body.add(bandolierBelt);
      for (let s = -3; s <= 3; s++) {
        const shell = new THREE.Mesh(getSharedSculptedShaftGeometry(0.012, 0.012, 0.046, 6, false, 0, Math.PI * 2, 1.04), brassShellMat);
        shell.position.set(0.01 - s * 0.046, 0.35 + s * 0.036, -0.22);
        shell.rotation.z = 0.68 + Math.PI / 2;
        rig.body.add(shell);
      }
    } else {
      // ATTACHED IMAGE 5: Obsidian Syndicate Overwatch Sniper
      // Midnight-obsidian draped stealth hood over head/shoulders + dark steel segmented armor
      const hoodShroud = new THREE.Mesh(
        getSharedConeGeometry(0.24, 0.32, 12, 1, true),
        new THREE.MeshStandardMaterial({
          color: 0x101620,
          normalMap: textures.fabricNormal,
          roughness: 0.88,
          metalness: 0.06,
          side: THREE.DoubleSide,
        }),
      );
      hoodShroud.position.set(0, 0.21, 0.018);
      hoodShroud.rotation.x = -0.12;
      rig.head.add(hoodShroud);

      // Matte stealth face mask + glowing electric-cyan twin rangefinder goggles (Image 5)
      const stealthMask = new THREE.Mesh(getSharedBoxGeometry(0.145, 0.095, 0.098), matteBlackMat);
      stealthMask.position.set(0, 0.098, -0.088);
      rig.head.add(stealthMask);

      const goggleBridge = new THREE.Mesh(getSharedBoxGeometry(0.195, 0.058, 0.056), darkSteelMat);
      goggleBridge.position.set(0, 0.178, -0.118);
      rig.head.add(goggleBridge);
      for (const gx of [-0.048, 0.048]) {
        const opticTube = new THREE.Mesh(getSharedSculptedShaftGeometry(0.028, 0.032, 0.048, 10, false, 0, Math.PI * 2, 1.03), darkSteelMat);
        opticTube.rotation.x = Math.PI / 2;
        opticTube.position.set(gx, 0.178, -0.142);
        rig.head.add(opticTube);

        const cyanLens = new THREE.Mesh(getSharedSculptedShaftGeometry(0.022, 0.022, 0.014, 10, false, 0, Math.PI * 2, 1.03), cyanGlowMat);
        cyanLens.rotation.x = Math.PI / 2;
        cyanLens.position.set(gx, 0.178, -0.166);
        rig.head.add(cyanLens);
        headSkip.add(cyanLens);
      }

      // Dark steel segmented stealth chest armor + cyan chest telemetry strip
      const stealthChest = new THREE.Mesh(getSharedBoxGeometry(0.34, 0.29, 0.064), darkSteelMat);
      stealthChest.position.set(0, 0.365, -0.152);
      rig.body.add(stealthChest);
      const cyanChestNode = new THREE.Mesh(getSharedBoxGeometry(0.068, 0.014, 0.016), cyanGlowMat);
      cyanChestNode.position.set(0, 0.44, -0.188);
      rig.body.add(cyanChestNode);
      bodySkip.add(cyanChestNode);

      // Draped stealth mantle capelet across upper shoulders
      const shoulderMantle = new THREE.Mesh(
        getSharedSculptedShaftGeometry(0.24, 0.34, 0.18, 12, true, 0, Math.PI * 2, 1.04),
        new THREE.MeshStandardMaterial({
          color: 0x111720,
          roughness: 0.9,
          side: THREE.DoubleSide,
        }),
      );
      shoulderMantle.position.set(0, 0.54, 0.01);
      rig.body.add(shoulderMantle);
    }
  }

  // =========================================================================
  // 4. 7-LIMB ARTICULATED MERGING (<= 7 Draw Calls per Enemy / Boss Humanoid)
  // =========================================================================
  void headSkip;
  void bodySkip;
  void weaponSkip;
  void leftForearmSkip;
  void rightForearmSkip;
  const bakedBody = bakeLimbSubtreeToSingleMesh(
    rig.body,
    new Set<THREE.Object3D>([rig.head, rig.leftArm, rig.rightArm]),
    { castShadow: true, name: `enemy_${faction}_torso` },
  );
  const bakedHead = bakeLimbSubtreeToSingleMesh(rig.head, undefined, {
    castShadow: false,
    name: `enemy_${faction}_head`,
  });
  const bakedWeapon = bakeLimbSubtreeToSingleMesh(
    rig.weaponGroup,
    new Set<THREE.Object3D>([rig.muzzleFlash]),
    { castShadow: false, name: `enemy_${faction}_weapon` },
  );
  const bakedLeftArm = bakeLimbSubtreeToSingleMesh(rig.leftArm, undefined, {
    castShadow: false,
    name: `enemy_${faction}_left_arm`,
  });
  const bakedRightArm = bakeLimbSubtreeToSingleMesh(
    rig.rightArm,
    new Set<THREE.Object3D>([rig.weaponGroup]),
    { castShadow: false, name: `enemy_${faction}_right_arm` },
  );
  const bakedLeftLeg = bakeLimbSubtreeToSingleMesh(rig.leftLeg, undefined, {
    castShadow: false,
    name: `enemy_${faction}_left_leg`,
  });
  const bakedRightLeg = bakeLimbSubtreeToSingleMesh(rig.rightLeg, undefined, {
    castShadow: false,
    name: `enemy_${faction}_right_leg`,
  });

  rig.hitMeshes.length = 0;
  for (const m of [bakedBody, bakedHead, bakedLeftArm, bakedRightArm, bakedLeftLeg, bakedRightLeg, bakedWeapon]) {
    if (m) rig.hitMeshes.push(m);
  }
  if (bakedBody) {
    rig.coatMat = bakedBody.material as THREE.MeshStandardMaterial;
  }

  // World-space floating tactical HP bar (visible only when damaged!)
  const hpBarGroup = new THREE.Group();
  hpBarGroup.position.set(0, 2.15, 0);
  hpBarGroup.visible = false;
  const hpBarBgGeo = getSharedPlaneGeometry(0.92, 0.1);
  hpBarBgGeo.userData.sharedCached = true;
  const bg = new THREE.Mesh(
    hpBarBgGeo,
    new THREE.MeshBasicMaterial({ color: 0x0a0d11, side: THREE.DoubleSide }),
  );
  hpBarGroup.add(bg);
  const fillGeo = acquireSharedGeo('enemy_hp_bar_fill_0.86x0.065', () => {
    const g = new THREE.PlaneGeometry(0.86, 0.065);
    g.translate(0.43, 0, 0);
    return g;
  });
  const hpBarColorHex = isBoss
    ? 0xff4538
    : faction === 'obsidian_syndicate'
      ? 0x38ecff
      : faction === 'ash_marauders'
        ? 0xeb8c2c
        : 0xe84840;
  const hpBarFill = new THREE.Mesh(
    fillGeo,
    new THREE.MeshBasicMaterial({
      color: hpBarColorHex,
      side: THREE.DoubleSide,
    }),
  );
  hpBarFill.position.set(-0.43, 0, 0.008);
  hpBarGroup.add(hpBarFill);
  rig.root.add(hpBarGroup);
  rig.hpBarGroup = hpBarGroup;
  rig.hpBarFill = hpBarFill;

  // Cache baked 7-limb geometry template so subsequent mission enemy spawns execute in <0.1ms with zero GPU buffer duplication
  if (rig.muzzleFlash.geometry) {
    if (!rig.muzzleFlash.geometry.userData) rig.muzzleFlash.geometry.userData = {};
    rig.muzzleFlash.geometry.userData.sharedCached = true;
  }
  const tpl: BakedEnemyTemplate = {
    bodyTx: snapshotTransform(rig.body),
    headTx: snapshotTransform(rig.head),
    leftArmTx: snapshotTransform(rig.leftArm),
    rightArmTx: snapshotTransform(rig.rightArm),
    leftForearmTx: snapshotTransform(rig.leftForearm),
    rightForearmTx: snapshotTransform(rig.rightForearm),
    leftLegTx: snapshotTransform(rig.leftLeg),
    rightLegTx: snapshotTransform(rig.rightLeg),
    leftShinTx: snapshotTransform(rig.leftShin),
    rightShinTx: snapshotTransform(rig.rightShin),
    weaponGroupTx: snapshotTransform(rig.weaponGroup),
    muzzleFlashTx: snapshotTransform(rig.muzzleFlash),
    limbs: {
      body: captureBakedLimbTemplate(bakedBody),
      head: captureBakedLimbTemplate(bakedHead),
      leftArm: captureBakedLimbTemplate(bakedLeftArm),
      rightArm: captureBakedLimbTemplate(bakedRightArm),
      leftLeg: captureBakedLimbTemplate(bakedLeftLeg),
      rightLeg: captureBakedLimbTemplate(bakedRightLeg),
      weapon: captureBakedLimbTemplate(bakedWeapon),
    },
    muzzleFlashGeo: rig.muzzleFlash.geometry,
    muzzleFlashMat: (rig.muzzleFlash.material as THREE.MeshBasicMaterial).clone(),
    hpBarBgGeo,
    hpBarFillGeo: fillGeo,
    hpBarColorHex,
  };
  enemyModelTemplateCache.set(cacheKey, tpl);

  return rig;
}

/**
 * Builds STRICTLY MILITARY vehicles (Valkyrie-4 Jeep, Bastion-6 Armored Transport,
 * Raptor-9 Patrol Boat, Wraith-Hawk Gunship Helicopter) with detailed armor plating,
 * fenders, bull-bars, interiors, hubbed wheels, and armament accents.
 */
export function buildMilitaryVehicleModel(
  textures: ProceduralTextureSet,
  id: string,
  type: VehicleType,
  x: number,
  z: number,
  heading = 0,
): VehicleRig {
  const root = new THREE.Group();
  const y = type === 'boat' ? WATER_LEVEL : groundHeightAt(x, z);
  root.position.set(x, y, z);
  root.rotation.y = heading;

  const hullMat = new THREE.MeshStandardMaterial({
    map: textures.camoAlbedo,
    normalMap: textures.camoNormal,
    normalScale: new THREE.Vector2(0.78, 0.78),
    roughnessMap: textures.camoRoughness,
    color: 0xffffff,
    roughness: 0.52,
    metalness: 0.44,
    envMapIntensity: 1.15,
  });
  const steelMat = new THREE.MeshStandardMaterial({
    color: 0x242a28,
    roughnessMap: textures.metalRoughness,
    roughness: 0.32,
    metalness: 0.86,
    envMapIntensity: 1.5,
  });
  const alloyMat = new THREE.MeshStandardMaterial({
    color: 0x525c58,
    roughnessMap: textures.metalRoughness,
    roughness: 0.26,
    metalness: 0.9,
    envMapIntensity: 1.65,
  });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x244252,
    roughness: 0.06,
    metalness: 0.22,
    clearcoat: 1.0,
    clearcoatRoughness: 0.06,
    reflectivity: 1.0,
    transparent: true,
    opacity: 0.74,
    envMapIntensity: 1.85,
  });
  const tireMat = new THREE.MeshStandardMaterial({
    color: 0x141618,
    normalMap: textures.fabricNormal,
    normalScale: new THREE.Vector2(0.45, 0.45),
    roughness: 0.92,
    metalness: 0.05,
  });
  const seatMat = new THREE.MeshStandardMaterial({
    color: 0x2a241e,
    normalMap: textures.fabricNormal,
    roughness: 0.88,
  });
  const headlightMat = new THREE.MeshStandardMaterial({
    color: 0xfff1c9,
    emissive: 0xffcf6e,
    emissiveIntensity: 1.65,
  });
  const taillightMat = new THREE.MeshStandardMaterial({
    color: 0xff5242,
    emissive: 0xe6291c,
    emissiveIntensity: 1.4,
  });

  const makeRuggedWheel = (radius: number, width: number) => {
    const wg = new THREE.Group();
    const wheelKey = `veh:wheel:${cacheKeyNum(radius)},${cacheKeyNum(width)}`;
    const cachedGeo = SHARED_PRIMITIVE_GEO_CACHE.get(wheelKey);
    const wheelMat = getSharedStaticStandardMaterial('veh:wheel_vc', {
      color: 0xffffff,
      vertexColors: true,
      roughness: 0.62,
      metalness: 0.35,
      envMapIntensity: 0.85,
    });
    if (cachedGeo) {
      wg.add(new THREE.Mesh(cachedGeo, wheelMat));
      return wg as unknown as THREE.Mesh;
    }
    const tire = new THREE.Mesh(getSharedSculptedShaftGeometry(radius, radius, width, 16, false, 0, Math.PI * 2, 1.05), tireMat);
    tire.rotation.z = Math.PI / 2;
    wg.add(tire);
    const hub = new THREE.Mesh(getSharedSculptedShaftGeometry(radius * 0.56, radius * 0.56, width + 0.03, 10, false, 0, Math.PI * 2, 1.02), alloyMat);
    hub.rotation.z = Math.PI / 2;
    wg.add(hub);
    const cap = new THREE.Mesh(getSharedSculptedShaftGeometry(radius * 0.22, radius * 0.22, width + 0.06, 8, false, 0, Math.PI * 2, 1.04), steelMat);
    cap.rotation.z = Math.PI / 2;
    wg.add(cap);
    const merged = mergeGroupToVertexColorMesh(wg, undefined, undefined, undefined, false);
    if (merged) {
      merged.geometry.userData.sharedCached = true;
      SHARED_PRIMITIVE_GEO_CACHE.set(wheelKey, merged.geometry);
      merged.material = wheelMat;
    }
    return wg as unknown as THREE.Mesh;
  };

  const wheels: THREE.Mesh[] = [];
  let mainRotor: THREE.Group | undefined;
  let tailRotor: THREE.Mesh | undefined;
  let name = 'Valkyrie-4 Military Jeep';
  let maxHp = 220;
  let seatOffset = new THREE.Vector3(-0.45, 1.25, 0.1);
  let kodaOffset = new THREE.Vector3(0.45, 1.15, 0.1);

  if (type === 'jeep') {
    root.add(makeContactShadow(textures.contactShadow, 2.7));
    const lowerTub = new THREE.Mesh(getSharedBoxGeometry(2.05, 0.65, 4.25), hullMat);
    lowerTub.position.y = 0.85;
    lowerTub.castShadow = true;
    root.add(lowerTub);

    const hood = new THREE.Mesh(getSharedBoxGeometry(1.88, 0.42, 1.48), hullMat);
    hood.position.set(0, 1.28, -1.32);
    hood.castShadow = true;
    root.add(hood);

    // Front armored grille + bull-bar bumper + winch
    const bumper = new THREE.Mesh(getSharedBoxGeometry(2.18, 0.22, 0.28), steelMat);
    bumper.position.set(0, 0.72, -2.2);
    root.add(bumper);
    for (const bx of [-0.55, 0.55]) {
      const bullPost = new THREE.Mesh(getSharedSculptedShaftGeometry(0.035, 0.035, 0.62, 8, false, 0, Math.PI * 2, 1.02), steelMat);
      bullPost.position.set(bx, 1.02, -2.26);
      root.add(bullPost);
    }
    const bullBar = new THREE.Mesh(getSharedSculptedShaftGeometry(0.035, 0.035, 1.15, 8, false, 0, Math.PI * 2, 1.01), steelMat);
    bullBar.rotation.z = Math.PI / 2;
    bullBar.position.set(0, 1.28, -2.26);
    root.add(bullBar);

    // Interior tactical bucket seats + steering wheel
    for (const sx of [-0.46, 0.46]) {
      const seat = new THREE.Mesh(getSharedBoxGeometry(0.55, 0.72, 0.48), seatMat);
      seat.position.set(sx, 1.38, 0.28);
      root.add(seat);
    }
    const steerWheel = new THREE.Mesh(getSharedTorusGeometry(0.18, 0.025, 6, 12), steelMat);
    steerWheel.position.set(-0.46, 1.5, -0.35);
    steerWheel.rotation.x = 0.45;
    root.add(steerWheel);

    // Armored windshield frame + glass
    const windshieldFrame = new THREE.Mesh(getSharedBoxGeometry(1.94, 0.72, 0.1), steelMat);
    windshieldFrame.position.set(0, 1.68, -0.52);
    windshieldFrame.rotation.x = 0.24;
    root.add(windshieldFrame);
    const windshield = new THREE.Mesh(getSharedBoxGeometry(1.78, 0.56, 0.12), glassMat);
    windshield.position.set(0, 1.68, -0.52);
    windshield.rotation.x = 0.24;
    root.add(windshield);

    // Roll cage, roof rack & LED lightbar
    const roof = new THREE.Mesh(getSharedBoxGeometry(1.9, 0.12, 2.25), steelMat);
    roof.position.set(0, 2.06, 0.72);
    root.add(roof);
    const lightbar = new THREE.Mesh(getSharedBoxGeometry(1.2, 0.09, 0.12), headlightMat);
    lightbar.position.set(0, 2.15, -0.35);
    root.add(lightbar);

    for (const [px, py, pz] of [
      [-0.88, 1.66, -0.32],
      [0.88, 1.66, -0.32],
      [-0.88, 1.66, 1.72],
      [0.88, 1.66, 1.72],
    ]) {
      const p = new THREE.Mesh(getSharedSculptedShaftGeometry(0.045, 0.045, 0.85, 8, false, 0, Math.PI * 2, 1.02), steelMat);
      p.position.set(px, py, pz);
      root.add(p);
    }

    // Roof-mounted tactical HMG turret + ammo box
    const turretRing = new THREE.Mesh(getSharedSculptedShaftGeometry(0.32, 0.36, 0.14, 12, false, 0, Math.PI * 2, 1.03), steelMat);
    turretRing.position.set(0, 2.18, 0.75);
    root.add(turretRing);
    const turret = new THREE.Mesh(getSharedSculptedShaftGeometry(0.055, 0.075, 1.35, 10, false, 0, Math.PI * 2, 1.01), steelMat);
    turret.rotation.x = Math.PI / 2;
    turret.position.set(0, 2.34, 0.28);
    root.add(turret);

    // Rear-mounted spare tire + taillights + whip comms antenna
    const spareTire = makeRuggedWheel(0.42, 0.28);
    spareTire.rotation.y = Math.PI / 2;
    spareTire.position.set(0, 1.2, 2.24);
    root.add(spareTire);

    const whip = new THREE.Mesh(getSharedSculptedShaftGeometry(0.01, 0.015, 1.9, 6, false, 0, Math.PI * 2, 1.0), steelMat);
    whip.position.set(0.92, 2.2, 1.95);
    root.add(whip);

    for (const side of [-0.68, 0.68]) {
      const hl = new THREE.Mesh(getSharedSculptedShaftGeometry(0.11, 0.11, 0.08, 10, false, 0, Math.PI * 2, 1.04), headlightMat);
      hl.rotation.x = Math.PI / 2;
      hl.position.set(side, 1.18, -2.12);
      root.add(hl);
      const tl = new THREE.Mesh(getSharedBoxGeometry(0.24, 0.12, 0.08), taillightMat);
      tl.position.set(side, 1.08, 2.13);
      root.add(tl);
    }

    // Fender arches + 4 Rugged Hubbed Wheels
    for (const [wx, wz] of [
      [-1.08, -1.32],
      [1.08, -1.32],
      [-1.08, 1.35],
      [1.08, 1.35],
    ]) {
      const fender = new THREE.Mesh(getSharedBoxGeometry(0.38, 0.12, 1.15), steelMat);
      fender.position.set(wx * 0.98, 1.06, wz);
      root.add(fender);
      const w = makeRuggedWheel(0.49, 0.36);
      w.position.set(wx, 0.49, wz);
      root.add(w);
      wheels.push(w);
    }
  } else if (type === 'truck') {
    name = 'Bastion-6 Armored Transport';
    maxHp = 380;
    seatOffset = new THREE.Vector3(-0.55, 1.65, -1.5);
    kodaOffset = new THREE.Vector3(0.55, 1.5, -1.5);
    root.add(makeContactShadow(textures.contactShadow, 3.8));

    const chassis = new THREE.Mesh(getSharedBoxGeometry(2.55, 0.72, 6.4), steelMat);
    chassis.position.y = 0.95;
    root.add(chassis);

    const cab = new THREE.Mesh(getSharedBoxGeometry(2.48, 1.55, 2.15), hullMat);
    cab.position.set(0, 1.98, -1.95);
    cab.castShadow = true;
    root.add(cab);

    // Sloped armored nose glacis + twin headlights
    const nose = new THREE.Mesh(getSharedBoxGeometry(2.42, 0.92, 0.85), hullMat);
    nose.position.set(0, 1.48, -3.1);
    nose.rotation.x = 0.25;
    root.add(nose);

    const armorBox = new THREE.Mesh(getSharedBoxGeometry(2.6, 1.92, 4.05), hullMat);
    armorBox.position.set(0, 2.18, 1.15);
    armorBox.castShadow = true;
    root.add(armorBox);

    // Dual vertical chrome-steel exhaust stacks
    for (const ex of [-1.32, 1.32]) {
      const stack = new THREE.Mesh(getSharedSculptedShaftGeometry(0.08, 0.08, 2.4, 8, false, 0, Math.PI * 2, 1.02), alloyMat);
      stack.position.set(ex, 2.35, -0.82);
      root.add(stack);
    }

    const win = new THREE.Mesh(getSharedBoxGeometry(2.12, 0.56, 0.12), glassMat);
    win.position.set(0, 2.25, -3.02);
    root.add(win);

    for (const side of [-0.88, 0.88]) {
      const hl = new THREE.Mesh(getSharedBoxGeometry(0.32, 0.18, 0.1), headlightMat);
      hl.position.set(side, 1.35, -3.48);
      root.add(hl);
    }

    for (const wz of [-1.95, 0.65, 2.15]) {
      for (const wx of [-1.32, 1.32]) {
        const w = makeRuggedWheel(0.58, 0.42);
        w.position.set(wx, 0.58, wz);
        root.add(w);
        wheels.push(w);
      }
    }
  } else if (type === 'boat') {
    name = 'Raptor-9 Patrol Boat';
    maxHp = 240;
    seatOffset = new THREE.Vector3(0, 0.95, 0.3);
    kodaOffset = new THREE.Vector3(0.55, 0.85, -0.7);

    const hull = new THREE.Mesh(getSharedBoxGeometry(2.28, 0.72, 5.2), steelMat);
    hull.position.y = 0.28;
    hull.castShadow = true;
    root.add(hull);
    // Inflatable tactical sponsons on both sides
    for (const sx of [-1.18, 1.18]) {
      const sponson = new THREE.Mesh(getSharedCapsuleGeometry(0.28, 4.6, 6, 10), hullMat);
      sponson.rotation.x = Math.PI / 2;
      sponson.position.set(sx, 0.42, 0);
      root.add(sponson);
    }
    const bow = new THREE.Mesh(getSharedConeGeometry(1.6, 1.9, 4), hullMat);
    bow.rotation.x = -Math.PI / 2;
    bow.rotation.y = Math.PI / 4;
    bow.scale.set(1, 1, 0.48);
    bow.position.set(0, 0.34, -3.45);
    root.add(bow);

    const consoleBox = new THREE.Mesh(getSharedBoxGeometry(1.25, 0.98, 1.15), hullMat);
    consoleBox.position.set(0, 0.98, -0.2);
    root.add(consoleBox);
    const radarScreen = new THREE.Mesh(
      getSharedBoxGeometry(0.42, 0.26, 0.05),
      new THREE.MeshBasicMaterial({ color: 0x4ee0a2 }),
    );
    radarScreen.position.set(0, 1.25, 0.38);
    root.add(radarScreen);

    const screen = new THREE.Mesh(getSharedBoxGeometry(1.18, 0.55, 0.08), glassMat);
    screen.position.set(0, 1.54, -0.68);
    screen.rotation.x = 0.28;
    root.add(screen);

    // Bow-mounted naval MG + twin outboard motors
    const bowGun = new THREE.Mesh(getSharedSculptedShaftGeometry(0.04, 0.055, 1.1, 8, false, 0, Math.PI * 2, 1.01), steelMat);
    bowGun.rotation.x = Math.PI / 2;
    bowGun.position.set(0, 1.05, -2.65);
    root.add(bowGun);

    for (const ox of [-0.42, 0.42]) {
      const outboard = new THREE.Mesh(getSharedBoxGeometry(0.38, 0.82, 0.48), steelMat);
      outboard.position.set(ox, 0.55, 2.78);
      root.add(outboard);
    }
  } else {
    // Military Wraith-Hawk Gunship Helicopter
    name = 'Wraith-Hawk Gunship';
    maxHp = 320;
    seatOffset = new THREE.Vector3(-0.45, 1.25, -1.2);
    kodaOffset = new THREE.Vector3(0.45, 1.1, 0.2);
    root.add(makeContactShadow(textures.contactShadow, 4.2));

    const fuselage = new THREE.Mesh(getSharedCapsuleGeometry(1.05, 3.2, 8, 12), hullMat);
    fuselage.rotation.x = Math.PI / 2;
    fuselage.scale.set(1.02, 1.0, 0.88);
    fuselage.position.set(0, 1.52, 0);
    fuselage.castShadow = true;
    root.add(fuselage);

    const cockpit = new THREE.Mesh(getSharedSphereGeometry(0.95, 12, 10), glassMat);
    cockpit.scale.set(0.96, 0.72, 1.35);
    cockpit.position.set(0, 1.48, -2.05);
    root.add(cockpit);

    // Stub weapon wings + twin rocket pods + chin cannon
    const wing = new THREE.Mesh(getSharedBoxGeometry(4.6, 0.16, 1.1), steelMat);
    wing.position.set(0, 1.32, -0.2);
    root.add(wing);
    for (const px of [-1.95, 1.95]) {
      const pod = new THREE.Mesh(getSharedSculptedShaftGeometry(0.24, 0.24, 1.45, 10, false, 0, Math.PI * 2, 1.03), alloyMat);
      pod.rotation.x = Math.PI / 2;
      pod.position.set(px, 1.12, -0.35);
      root.add(pod);
    }
    const chinGun = new THREE.Mesh(getSharedSculptedShaftGeometry(0.055, 0.075, 1.35, 8, false, 0, Math.PI * 2, 1.01), steelMat);
    chinGun.rotation.x = Math.PI / 2;
    chinGun.position.set(0, 0.82, -2.85);
    root.add(chinGun);

    const tailBoom = new THREE.Mesh(getSharedSculptedShaftGeometry(0.22, 0.44, 4.8, 10, false, 0, Math.PI * 2, 1.02), hullMat);
    tailBoom.rotation.x = Math.PI / 2;
    tailBoom.position.set(0, 1.75, 4.1);
    root.add(tailBoom);

    const tailFin = new THREE.Mesh(getSharedBoxGeometry(0.16, 1.5, 0.92), steelMat);
    tailFin.position.set(0, 2.3, 6.2);
    tailFin.rotation.x = -0.22;
    root.add(tailFin);

    const hStab = new THREE.Mesh(getSharedBoxGeometry(2.0, 0.08, 0.45), steelMat);
    hStab.position.set(0, 1.75, 5.2);
    root.add(hStab);

    // Landing skids
    for (const sx of [-1.08, 1.08]) {
      const skid = new THREE.Mesh(getSharedSculptedShaftGeometry(0.06, 0.06, 4.4, 8, false, 0, Math.PI * 2, 1.01), steelMat);
      skid.rotation.x = Math.PI / 2;
      skid.position.set(sx, 0.12, -0.1);
      root.add(skid);
      for (const sz of [-1.15, 1.15]) {
        const strut = new THREE.Mesh(getSharedSculptedShaftGeometry(0.04, 0.04, 0.85, 6, false, 0, Math.PI * 2, 1.0), steelMat);
        strut.position.set(sx * 0.88, 0.5, sz);
        root.add(strut);
      }
    }

    // Main rotor mast + hub + 4 aerodynamic blades
    mainRotor = new THREE.Group();
    mainRotor.position.set(0, 2.62, 0.05);
    const mast = new THREE.Mesh(getSharedSculptedShaftGeometry(0.16, 0.22, 0.55, 10, false, 0, Math.PI * 2, 1.02), steelMat);
    mast.position.y = -0.15;
    mainRotor.add(mast);
    const hub = new THREE.Mesh(getSharedSculptedShaftGeometry(0.28, 0.28, 0.14, 12, false, 0, Math.PI * 2, 1.05), alloyMat);
    hub.position.y = 0.12;
    mainRotor.add(hub);
    for (let b = 0; b < 4; b++) {
      const blade = new THREE.Mesh(getSharedBoxGeometry(0.26, 0.035, 4.6), steelMat);
      blade.rotation.y = (b * Math.PI) / 2;
      blade.position.set(Math.sin((b * Math.PI) / 2) * 2.35, 0.14, Math.cos((b * Math.PI) / 2) * 2.35);
      mainRotor.add(blade);
    }
    root.add(mainRotor);

    tailRotor = new THREE.Mesh(getSharedBoxGeometry(0.05, 1.45, 0.14), steelMat);
    tailRotor.position.set(0.18, 2.48, 6.28);
    root.add(tailRotor);
    mergeGroupToVertexColorMesh(mainRotor);
  }

  // Merge static vehicle chassis sub-parts into 1 draw call while keeping wheels & rotors animated
  const vehicleSkip = new Set<THREE.Object3D>(wheels);
  if (mainRotor) vehicleSkip.add(mainRotor);
  if (tailRotor) vehicleSkip.add(tailRotor);
  bakeLimbSubtreeToSingleMesh(root, vehicleSkip, {
    castShadow: true,
    name: `vehicle_${id}_chassis`,
    metallic: true,
  });

  return {
    id,
    type,
    name,
    root,
    wheels,
    mainRotor,
    tailRotor,
    seatOffset,
    kodaOffset,
    hp: maxHp,
    maxHp,
    speed: 0,
    heading,
    altitude: 0,
  };
}

/**
 * Builds a terrain-hugging curved dirt road / tactical trail ribbon between waypoints.
 */
function buildTerrainTrail(
  scene: THREE.Scene,
  textures: ProceduralTextureSet,
  waypoints: Array<[number, number]>,
  width = 3.4,
  sharedMat?: THREE.MeshStandardMaterial,
): { mesh: THREE.Mesh; material: THREE.MeshStandardMaterial; geometry: THREE.BufferGeometry } {
  const pts = waypoints.map(([x, z]) => new THREE.Vector3(x, groundHeightAt(x, z), z));
  const curve = new THREE.CatmullRomCurve3(pts);
  const steps = Math.max(24, waypoints.length * 14);
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const p = curve.getPoint(t);
    const tan = curve.getTangent(t);
    const perpX = -tan.z;
    const perpZ = tan.x;
    const len = Math.hypot(perpX, perpZ) || 1;
    const nx = (perpX / len) * (width * 0.5);
    const nz = (perpZ / len) * (width * 0.5);

    const lx = p.x - nx;
    const lz = p.z - nz;
    const rx = p.x + nx;
    const rz = p.z + nz;
    const ly = Math.max(WATER_LEVEL + 0.06, groundHeightAt(lx, lz) + 0.045);
    const ry = Math.max(WATER_LEVEL + 0.06, groundHeightAt(rx, rz) + 0.045);

    positions.push(lx, ly, lz, rx, ry, rz);
    uvs.push(0, t * 0.65, 1, t * 0.65);

    if (i < steps) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      indices.push(a, b, c, b, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  ensureUv2Attribute(geo);

  const mat =
    sharedMat ??
    applyMicroDetailPbrShader(
      new THREE.MeshStandardMaterial({
        map: textures.roadAlbedo,
        normalMap: textures.roadNormal,
        normalScale: new THREE.Vector2(0.85, 0.85),
        color: 0xffffff,
        roughness: 0.92,
        metalness: 0.02,
        polygonOffset: true,
        polygonOffsetFactor: -2,
      }),
      { microScale: 4.5, microGrainStrength: 0.14, fresnelStrength: 0.12 },
    );
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  scene.add(mesh);
  return { mesh, material: mat, geometry: geo };
}

/**
 * Builds an enterable building with photorealistic timber/concrete PBR walls,
 * framed windows, chimneys/parapets, hinged interactive door, and interior details.
 */
function buildEnterableBuilding(
  scene: THREE.Scene,
  textures: ProceduralTextureSet,
  colliders: WorldBoxCollider[],
  doors: DoorObject[],
  opts: {
    id: string;
    label: string;
    x: number;
    z: number;
    width: number;
    depth: number;
    height: number;
    style: 'wood' | 'concrete';
  },
): { group: THREE.Group; doorPivot: THREE.Group } {
  const { id, label, x, z, width, depth, height, style } = opts;
  const baseY = groundHeightAt(x, z);
  const group = new THREE.Group();
  group.name = `building_${id}`;
  group.position.set(x, baseY, z);

  const wallMat = applyMicroDetailPbrShader(
    new THREE.MeshStandardMaterial({
      map: style === 'wood' ? textures.woodAlbedo : textures.concreteAlbedo,
      normalMap: style === 'wood' ? textures.woodNormal : textures.concreteNormal,
      normalScale: new THREE.Vector2(0.95, 0.95),
      roughnessMap: style === 'wood' ? textures.woodRoughness : textures.concreteRoughness,
      aoMap: style === 'wood' ? textures.woodAo : textures.concreteAo,
      aoMapIntensity: 0.62,
      color: 0xffffff,
      roughness: style === 'wood' ? 0.9 : 0.84,
      metalness: style === 'wood' ? 0.04 : 0.12,
    }),
    { microScale: 3.4, microGrainStrength: 0.12, fresnelStrength: 0.15 },
  );
  const roofMat = new THREE.MeshStandardMaterial({
    color: style === 'wood' ? 0x29211b : 0x353c42,
    roughnessMap: textures.metalRoughness,
    roughness: 0.68,
    metalness: style === 'wood' ? 0.12 : 0.45,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: style === 'wood' ? 0x261a12 : 0x282e34,
    roughness: 0.72,
    metalness: style === 'wood' ? 0.06 : 0.25,
  });
  const windowGlowMat = new THREE.MeshStandardMaterial({
    color: 0xffe0a3,
    emissive: 0xd98a2b,
    emissiveIntensity: 0.95,
    roughness: 0.14,
  });
  const doorMat = new THREE.MeshStandardMaterial({
    map: textures.woodAlbedo,
    normalMap: textures.woodNormal,
    normalScale: new THREE.Vector2(0.8, 0.8),
    color: style === 'wood' ? 0xa37e58 : 0x526069,
    roughness: 0.56,
    metalness: style === 'wood' ? 0.1 : 0.52,
  });

  // Foundation plinth so slopes never show floating corners
  const plinth = new THREE.Mesh(getSharedBoxGeometry(width + 0.3, 0.9, depth + 0.3), trimMat);
  plinth.position.y = -0.35;
  group.add(plinth);

  const floor = new THREE.Mesh(getSharedBoxGeometry(width, 0.16, depth), wallMat);
  floor.position.y = 0.08;
  floor.receiveShadow = true;
  group.add(floor);

  const t = 0.28;
  const backW = new THREE.Mesh(getSharedBoxGeometry(width, height, t), wallMat);
  backW.position.set(0, height / 2, -depth / 2 + t / 2);
  backW.castShadow = true;
  backW.receiveShadow = true;
  group.add(backW);

  const leftW = new THREE.Mesh(getSharedBoxGeometry(t, height, depth), wallMat);
  leftW.position.set(-width / 2 + t / 2, height / 2, 0);
  leftW.castShadow = true;
  leftW.receiveShadow = true;
  group.add(leftW);

  const rightW = new THREE.Mesh(getSharedBoxGeometry(t, height, depth), wallMat);
  rightW.position.set(width / 2 - t / 2, height / 2, 0);
  rightW.castShadow = true;
  rightW.receiveShadow = true;
  group.add(rightW);

  // Shuttered side windows with warm amber glass
  for (const sx of [-width / 2 - 0.04, width / 2 + 0.04]) {
    const winFrame = new THREE.Mesh(getSharedBoxGeometry(0.12, 1.05, 1.25), trimMat);
    winFrame.position.set(sx, 1.75, 0);
    group.add(winFrame);
    const pane = new THREE.Mesh(getSharedBoxGeometry(0.14, 0.84, 1.04), windowGlowMat);
    pane.position.set(sx, 1.75, 0);
    group.add(pane);
  }

  // Front wall with framed doorway
  const doorW = 1.8;
  const doorH = 2.4;
  const sideSeg = (width - doorW) / 2;
  const frontL = new THREE.Mesh(getSharedBoxGeometry(sideSeg, height, t), wallMat);
  frontL.position.set(-width / 2 + sideSeg / 2, height / 2, depth / 2 - t / 2);
  frontL.castShadow = true;
  group.add(frontL);

  const frontR = new THREE.Mesh(getSharedBoxGeometry(sideSeg, height, t), wallMat);
  frontR.position.set(width / 2 - sideSeg / 2, height / 2, depth / 2 - t / 2);
  frontR.castShadow = true;
  group.add(frontR);

  const headerH = Math.max(0.4, height - doorH);
  const header = new THREE.Mesh(getSharedBoxGeometry(doorW, headerH, t), wallMat);
  header.position.set(0, doorH + headerH / 2, depth / 2 - t / 2);
  group.add(header);

  // Porch overhang & amber doorway lantern
  const porchAwning = new THREE.Mesh(getSharedBoxGeometry(doorW + 0.9, 0.12, 0.9), trimMat);
  porchAwning.position.set(0, doorH + 0.2, depth / 2 + 0.35);
  porchAwning.rotation.x = 0.2;
  group.add(porchAwning);

  const doorLamp = new THREE.Mesh(getSharedBoxGeometry(0.22, 0.16, 0.16), windowGlowMat);
  doorLamp.position.set(doorW / 2 + 0.45, doorH - 0.1, depth / 2 + 0.08);
  group.add(doorLamp);

  // Hinged Interactive Door (shares cached merged door geometry across all enterable buildings)
  const doorPivot = new THREE.Group();
  doorPivot.position.set(-doorW / 2, 0.12, depth / 2 - t / 2);
  const doorGeoKey = `bldg:door:${cacheKeyNum(doorW)},${cacheKeyNum(doorH)}`;
  const cachedDoorGeo = SHARED_PRIMITIVE_GEO_CACHE.get(doorGeoKey);
  if (cachedDoorGeo) {
    doorPivot.add(new THREE.Mesh(cachedDoorGeo, doorMat));
  } else {
    const doorSlab = new THREE.Mesh(getSharedBoxGeometry(doorW - 0.08, doorH - 0.08, 0.1), doorMat);
    doorSlab.position.set((doorW - 0.08) / 2, (doorH - 0.08) / 2, 0);
    doorPivot.add(doorSlab);
    const handle = new THREE.Mesh(
      getSharedBoxGeometry(0.12, 0.06, 0.16),
      doorMat,
    );
    handle.position.set(doorW - 0.25, 1.1, 0.05);
    doorPivot.add(handle);
    const mergedDoors = mergeStaticGroupByMaterial(doorPivot);
    if (mergedDoors[0]?.geometry) {
      mergedDoors[0].geometry.userData.sharedCached = true;
      SHARED_PRIMITIVE_GEO_CACHE.set(doorGeoKey, mergedDoors[0].geometry);
    }
  }
  group.add(doorPivot);

  // Architectural Roof (Pitched cabin w/ stone chimney OR concrete bunker w/ parapet walls & AC unit)
  if (style === 'wood') {
    const roof = new THREE.Mesh(getSharedConeGeometry(Math.max(width, depth) * 0.78, 1.9, 4), roofMat);
    roof.rotation.y = Math.PI / 4;
    roof.position.y = height + 0.92;
    roof.castShadow = true;
    group.add(roof);

    const chimney = new THREE.Mesh(getSharedBoxGeometry(0.75, 2.2, 0.75), trimMat);
    chimney.position.set(width * 0.28, height + 1.1, -depth * 0.2);
    group.add(chimney);
  } else {
    const roof = new THREE.Mesh(getSharedBoxGeometry(width + 0.4, 0.3, depth + 0.4), roofMat);
    roof.position.y = height + 0.15;
    roof.castShadow = true;
    group.add(roof);
    // Corrugated metal roof ridges for military bunker silhouette
    const ridgeCount = Math.max(4, Math.floor(width / 1.15));
    for (let r = 0; r < ridgeCount; r++) {
      const rx = -width / 2 + 0.45 + (r / Math.max(1, ridgeCount - 1)) * (width - 0.9);
      const ridge = new THREE.Mesh(getSharedBoxGeometry(0.14, 0.09, depth + 0.2), trimMat);
      ridge.position.set(rx, height + 0.34, 0);
      group.add(ridge);
    }
    // Concrete parapet lip
    const parapet = new THREE.Mesh(getSharedBoxGeometry(width + 0.44, 0.48, 0.22), wallMat);
    parapet.position.set(0, height + 0.45, depth / 2 + 0.1);
    group.add(parapet);
    const ventBox = new THREE.Mesh(getSharedBoxGeometry(1.4, 0.7, 1.2), trimMat);
    ventBox.position.set(-width * 0.26, height + 0.6, -depth * 0.18);
    group.add(ventBox);
  }

  // Interior table & tactical field lamp
  const table = new THREE.Mesh(getSharedBoxGeometry(1.5, 0.75, 0.85), doorMat);
  table.position.set(-width * 0.22, 0.52, -depth * 0.18);
  group.add(table);
  const deskLamp = new THREE.Mesh(getSharedSculptedShaftGeometry(0.08, 0.12, 0.26, 8, false, 0, Math.PI * 2, 1.06), windowGlowMat);
  deskLamp.position.set(-width * 0.22, 1.02, -depth * 0.18);
  group.add(deskLamp);

  mergeGroupToVertexColorMesh(group, new Set<THREE.Object3D>([doorPivot]), new Set<THREE.Material>([wallMat]));
  mergeStaticGroupByMaterial(group, new Set<THREE.Object3D>([doorPivot]));
  scene.add(group);

  doors.push({
    id,
    pivot: doorPivot,
    worldPos: new THREE.Vector3(x, baseY + 1.2, z + depth / 2),
    open: false,
    currentAngle: 0,
    label,
  });

  doorPivot.name = `door_pivot_${id}`;
  colliders.push(
    { minX: x - width / 2, maxX: x + width / 2, minZ: z - depth / 2, maxZ: z - depth / 2 + t + 0.2, maxY: baseY + height },
    { minX: x - width / 2, maxX: x - width / 2 + t + 0.2, minZ: z - depth / 2, maxZ: z + depth / 2, maxY: baseY + height },
    { minX: x + width / 2 - t - 0.2, maxX: x + width / 2, minZ: z - depth / 2, maxZ: z + depth / 2, maxY: baseY + height },
    { minX: x - width / 2, maxX: x - doorW / 2, minZ: z + depth / 2 - t - 0.2, maxZ: z + depth / 2 + 0.2, maxY: baseY + height },
    { minX: x + doorW / 2, maxX: x + width / 2, minZ: z + depth / 2 - t - 0.2, maxZ: z + depth / 2 + 0.2, maxY: baseY + height },
  );
  return { group, doorPivot };
}

/**
 * Builds the entire interconnected open world with custom atmospheric Sky Dome,
 * animated shader-rippled Mistfall River, photorealistic PBR terrain, curved dirt roads,
 * 3-tier organic alpine pines + lush forest ferns & mossy boulders, upgraded Safe Camp,
 * Kravna Hollow, Industrial Fuel Depot K-7, Bastion Black Outpost, Secret Crypt,
 * military vehicles, destructible fuel barrels, collectibles, and ambient wildlife.
 */
export function buildWorldEnvironment(
  scene: THREE.Scene,
  textures: ProceduralTextureSet,
  isSoftwareGl = false,
  options?: BuiltWorldOptions,
): BuiltWorld {
  const isMobileWorld =
    options?.isMobile ?? (options?.platformTier === 'mobile');
  const worldPlatformTier: PlatformTier =
    options?.platformTier ?? (isMobileWorld ? 'mobile' : 'desktop_standard');
  const worldQualityPreset = options?.qualityPreset ?? 'high';
  const colliders: WorldBoxCollider[] = [];
  const doors: DoorObject[] = [];
  const barrels: DestructibleBarrel[] = [];
  const intelItems: IntelCollectible[] = [];
  const vehicles: VehicleRig[] = [];
  const wildlife: WildlifeActor[] = [];
  const ladderSpots: Array<{ id: string; base: THREE.Vector3; topY: number }> = [];
  const interactables: BuiltWorld['interactables'] = [];
  const smallPropObjects: Array<{ obj: THREE.Object3D; pos: THREE.Vector3 }> = [];

  // 0. ATMOSPHERIC PROCEDURAL SKY DOME (500m Seamless Sphere + GTA 6-Inspired Golden Hour Scattering & Volumetric Clouds)
  const skyUniforms: SkyUniforms = {
    uTime: { value: 0 },
    uSunDir: { value: new THREE.Vector3(-0.62, 0.26, 0.74).normalize() },
    uDayFactor: { value: 0.85 },
    uDuskFactor: { value: 0.65 },
    uStormFactor: { value: 0.0 },
    uZenithColor: { value: new THREE.Color(0x1e4d8c) },
    uHorizonColor: { value: new THREE.Color(0xff7a59) },
    uSunGlowColor: { value: new THREE.Color(0xff9d47) },
    uCloudLitColor: { value: new THREE.Color(0xffc78a) },
    uCloudShadowColor: { value: new THREE.Color(0x4b5d82) },
  };
  const skyMat = new THREE.ShaderMaterial({
    uniforms: skyUniforms as unknown as Record<string, THREE.IUniform>,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    vertexShader: /* glsl */ `
      varying vec3 vWorldDir;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldDir = normalize(position);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uSunDir;
      uniform float uDayFactor;
      uniform float uDuskFactor;
      uniform float uStormFactor;
      uniform vec3 uZenithColor;
      uniform vec3 uHorizonColor;
      uniform vec3 uSunGlowColor;
      uniform vec3 uCloudLitColor;
      uniform vec3 uCloudShadowColor;
      varying vec3 vWorldDir;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
      }
      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        float a = hash(i);
        float b = hash(i + vec2(1.0, 0.0));
        float c = hash(i + vec2(0.0, 1.0));
        float d = hash(i + vec2(1.0, 1.0));
        return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
      }
      float fbm(vec2 p) {
        float v = 0.0;
        float amp = 0.54;
        for (int i = 0; i < 4; i++) {
          v += amp * noise(p);
          p = p * 2.04 + vec2(17.3, 9.2);
          amp *= 0.48;
        }
        return v;
      }

      void main() {
        vec3 dir = normalize(vWorldDir);
        vec3 sunDir = normalize(uSunDir);
        float h = clamp(dir.y, 0.0, 1.0);

        // Smooth upper zenith-to-horizon Rayleigh gradient with vibrant mid-sky atmospheric band
        vec3 stormCol = vec3(0.22, 0.26, 0.32);
        float horizonBand = exp(-abs(dir.y) * 6.5);
        vec3 midSky = mix(uHorizonColor, uZenithColor, 0.52) + vec3(0.02, 0.09, 0.14) * uDayFactor;
        vec3 lowerGrad = mix(uHorizonColor, midSky, smoothstep(0.0, 0.24, h));
        vec3 col = mix(lowerGrad, uZenithColor, smoothstep(0.16, 0.72, h));

        // Continuous lower hemisphere blend (eliminates any black seam behind mountains)
        if (dir.y < 0.0) {
          vec3 groundHaze = mix(uHorizonColor * 0.86, uZenithColor * 0.28 + uHorizonColor * 0.50, 0.45);
          col = mix(uHorizonColor, groundHaze, smoothstep(0.0, -0.35, dir.y));
        }

        // Warm atmospheric Mie scattering halo & soft solar corona near the sun
        float sunAmt = max(dot(dir, sunDir), 0.0);
        col += uSunGlowColor * horizonBand * (0.20 + 0.38 * pow(sunAmt, 3.0)) * (1.0 - uStormFactor * 0.7);
        col += uSunGlowColor * pow(sunAmt, 12.0) * (0.55 * (1.0 - uStormFactor * 0.72));
        col += vec3(1.0, 0.96, 0.86) * pow(sunAmt, 220.0) * (1.25 * (1.0 - uStormFactor * 0.82));

        // Multi-layered procedural volumetric-style drifting clouds with golden rim highlights
        if (dir.y > 0.015) {
          vec2 uvBase = dir.xz / (dir.y + 0.24);
          vec2 uvLow = uvBase * 1.25 + vec2(uTime * 0.011, uTime * 0.004);
          vec2 uvHigh = uvBase * 2.15 + vec2(-uTime * 0.007, uTime * 0.009);

          float cLow = fbm(uvLow);
          float cHigh = fbm(uvHigh);
          float cCombined = cLow * 0.68 + cHigh * 0.32;

          float horizonFade = smoothstep(0.015, 0.20, dir.y);
          float cloudMask = smoothstep(0.47 - uStormFactor * 0.14, 0.78, cCombined) * horizonFade;

          // Silver/golden cloud edge rim facing sun
          float cSunOffset = fbm(uvLow + sunDir.xz * 0.14);
          float litEdge = clamp((cLow - cSunOffset) * 2.2 + 0.58 + pow(sunAmt, 4.0) * 0.55, 0.0, 1.0);
          vec3 cloudCol = mix(uCloudShadowColor, uCloudLitColor, litEdge);
          cloudCol += uSunGlowColor * pow(sunAmt, 6.0) * (1.0 - cCombined) * 0.55;
          cloudCol = mix(cloudCol, stormCol, uStormFactor * 0.68);

          col = mix(col, cloudCol, cloudMask * (0.76 + uStormFactor * 0.2));
        }

        col = mix(col, stormCol, uStormFactor * 0.52);

        // Crisp subtle stars when sky approaches night / neon dusk zenith
        if (uDayFactor < 0.38 && dir.y > 0.14) {
          vec2 starUv = floor(dir.xz / max(0.22, dir.y) * 105.0);
          float st = step(0.9945, hash(starUv));
          col += vec3(0.88, 0.92, 1.0) * st * (1.0 - uDayFactor * 2.5) * (1.0 - uStormFactor);
        }

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const skyDome = new THREE.Mesh(getSharedSphereGeometry(500, 36, 24), skyMat);
  skyDome.frustumCulled = false;
  skyDome.renderOrder = -1000;
  scene.add(skyDome);

  // 1. Sculpted 320m x 320m Alpine Mountain Terrain with 4-Layer Elevation & Slope-Blended PBR Shader,
  // drifting high-altitude mountain mist clouds, and directional sun god-ray shafts
  const alpineTerrain = buildAlpineTerrain(scene, textures, isSoftwareGl, isMobileWorld);
  const terrainMesh = alpineTerrain.terrainMesh;

  // Curved Terrain-Hugging Dirt Trails starting cleanly at Camp perimeter -> Kravna Hollow, Bridge -> Depot, and Bastion Black
  const trailRoadMat = applyMicroDetailPbrShader(
    new THREE.MeshStandardMaterial({
      map: textures.roadAlbedo,
      normalMap: textures.roadNormal,
      normalScale: new THREE.Vector2(0.85, 0.85),
      color: 0xffffff,
      roughness: 0.92,
      metalness: 0.02,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    }),
    { microScale: 4.5, microGrainStrength: 0.14, fresnelStrength: 0.12 },
  );
  buildTerrainTrail(
    scene,
    textures,
    [
      [-9, -3],
      [-18, -9],
      [-30, -18],
      [-42, -26],
    ],
    2.3,
    trailRoadMat,
  );
  buildTerrainTrail(
    scene,
    textures,
    [
      [9, -8],
      [15, -22],
      [riverCenterX(-34) - 8, -34],
      [riverCenterX(-34) + 10, -34],
      [42, -12],
      [52, 16],
    ],
    2.3,
    trailRoadMat,
  );
  buildTerrainTrail(
    scene,
    textures,
    [
      [-5, -10],
      [-8, -30],
      [-10, -52],
      [-12, -72],
    ],
    2.3,
    trailRoadMat,
  );

  // 2. Reflective Animated Mistfall River Water (planar reflection on Desktop High/Ultra/Ultra Legend,
  // lightweight animated dual-normal Fresnel + envMap reflection on Mobile so scene is never rendered twice!)
  const reflectiveWater = buildReflectiveMistfallWater(scene, textures, isSoftwareGl, {
    isMobile: isMobileWorld,
  });
  const waterMesh = reflectiveWater.waterMesh;
  const waterMat = reflectiveWater.waterMat;
  const waterUniforms: WaterUniforms = reflectiveWater.waterUniforms;

  // 3. Instanced 3-Tier Organic Alpine Pine Forest (Furrowed Bark Trunks + 3 Layered Needle Boughs)
  const treeCoords: Array<{ x: number; z: number; scale: number; rot: number; leanX: number; leanZ: number }> = [];
  const exclusionZones = [
    { x: 0, z: 0, r: 16.5 },
    { x: -46, z: -28, r: 21 },
    { x: 56, z: 18, r: 20 },
    { x: -12, z: -76, r: 23 },
    { x: 48, z: -64, r: 15 },
    { x: -64, z: 44, r: 13.5 },
    { x: -20, z: -14, r: 7.5 },
    { x: -8, z: -38, r: 8.5 },
    { x: 16, z: -32, r: 8.5 },
  ];

  let seed = 4219;
  const nextRand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  const maxTreeCount = isMobileWorld ? 72 : 250;
  for (let i = 0; i < 480 && treeCoords.length < maxTreeCount; i++) {
    const angle = nextRand() * Math.PI * 2;
    const radius = 16.5 + Math.pow(nextRand(), 0.72) * 116;
    const tx = Math.cos(angle) * radius;
    const tz = Math.sin(angle) * radius;
    if (isWaterAt(tx, tz)) continue;
    const hy = groundHeightAt(tx, tz);
    if (hy < WATER_LEVEL + 0.5 || hy > 16) continue;
    if (exclusionZones.some((ez) => Math.hypot(tx - ez.x, tz - ez.z) < ez.r)) continue;
    treeCoords.push({
      x: tx,
      z: tz,
      scale: 0.84 + nextRand() * 0.52,
      rot: nextRand() * Math.PI * 2,
      leanX: (nextRand() - 0.5) * 0.07,
      leanZ: (nextRand() - 0.5) * 0.07,
    });
  }

  const foliageUniforms: FoliageUniforms = {
    uTime: { value: 0 },
    uPlayerPos: { value: new THREE.Vector3(0, 0, 0) },
    uGrassMaxDist: { value: isMobileWorld ? 48.0 : 92.0 },
  };
  const attachWindSway = (
    mat: THREE.MeshStandardMaterial,
    amplitude: number,
    heightPivot: number,
    enablePlayerBend = false,
    useDynamicGrassDistFade = false,
  ) => {
    if (mat.userData?.windSwayShaderApplied) return;
    const swayKey = `toi-wind-sway-v2:${amplitude.toFixed(4)}:${heightPivot.toFixed(2)}:${enablePlayerBend ? 1 : 0}:${useDynamicGrassDistFade ? 1 : 0}`;
    mat.customProgramCacheKey = () => swayKey;
    mat.userData = {
      ...(mat.userData ?? {}),
      windSwayShaderApplied: true,
      windSwayCacheKey: swayKey,
    };
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uWindTime = foliageUniforms.uTime;
      shader.uniforms.uPlayerPos = foliageUniforms.uPlayerPos;
      shader.uniforms.uGrassMaxDist = foliageUniforms.uGrassMaxDist;
      if (shader.vertexShader.includes('uWindTime')) return;
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
           uniform float uWindTime;
           uniform vec3 uPlayerPos;
           uniform float uGrassMaxDist;`,
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
           vec3 instPos = vec3(0.0);
           #ifdef USE_INSTANCING
             instPos = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
           #endif
           float hWeight = max(0.0, (position.y - ${heightPivot.toFixed(2)}));
           float swayFactor = hWeight * ${amplitude.toFixed(4)};
           float gust = sin(uWindTime * 1.65 + instPos.x * 0.21 + instPos.z * 0.17)
                      + 0.45 * cos(uWindTime * 2.75 + instPos.z * 0.31 - instPos.x * 0.14);
           transformed.x += gust * swayFactor;
           transformed.z += cos(uWindTime * 1.35 + instPos.x * 0.19) * swayFactor * 0.68;
           ${
             enablePlayerBend
               ? `vec2 toBlade = instPos.xz - uPlayerPos.xz;
                  float distSq = dot(toBlade, toBlade);
                  if (distSq < 3.6 && distSq > 0.0001) {
                    float d = sqrt(distSq);
                    float push = (1.0 - d / 1.9) * clamp(hWeight * 2.4, 0.0, 1.0);
                    vec2 dir = toBlade / d;
                    transformed.x += dir.x * push * 0.48;
                    transformed.z += dir.y * push * 0.48;
                    transformed.y -= push * 0.24;
                  }`
               : ''
           }
           ${
             useDynamicGrassDistFade
               ? `float camBladeDist = length(instPos.xz - uPlayerPos.xz);
                  float distScale = 1.0 - smoothstep(uGrassMaxDist * 0.72, uGrassMaxDist, camBladeDist);
                  transformed *= mix(0.001, 1.0, distScale);`
               : ''
           }`,
        );
    };
  };

  const trunkMat = applyMicroDetailPbrShader(
    new THREE.MeshStandardMaterial({
      map: textures.barkAlbedo,
      normalMap: textures.barkNormal,
      normalScale: new THREE.Vector2(1.35, 1.35),
      roughnessMap: textures.barkRoughness,
      color: 0xffffff,
      roughness: 0.94,
      metalness: 0.02,
      envMapIntensity: 0.32,
    }),
    { microScale: 5.5, microGrainStrength: 0.14, fresnelStrength: 0.10 },
  );
  const foliageMat = new THREE.MeshStandardMaterial({
    map: textures.foliageAlbedo,
    normalMap: textures.foliageNormal,
    normalScale: new THREE.Vector2(1.15, 1.15),
    vertexColors: true,
    color: 0xffffff,
    roughness: 0.78,
    metalness: 0.02,
    envMapIntensity: 0.48,
    side: THREE.DoubleSide,
  });
  attachWindSway(foliageMat, 0.028, 2.0);

  // Sculpted Gnarled Root-Flared Tapered Alpine Conifer Trunk + Angled Wood Limbs (merged LatheGeometry InstancedMesh)
  const trunkProfilePts: THREE.Vector2[] = [
    new THREE.Vector2(0.01, -2.7),
    new THREE.Vector2(0.46, -2.68),
    new THREE.Vector2(0.34, -1.65),
    new THREE.Vector2(0.25, -0.35),
    new THREE.Vector2(0.18, 1.15),
    new THREE.Vector2(0.11, 2.65),
    new THREE.Vector2(0.02, 2.72),
  ];
  const trunkBaseGeo = new THREE.LatheGeometry(trunkProfilePts, 10);
  const tp = trunkBaseGeo.attributes.position;
  for (let i = 0; i < tp.count; i++) {
    const ty = tp.getY(i);
    const px = tp.getX(i);
    const pz = tp.getZ(i);
    const hNorm = (ty + 2.7) / 5.4;
    const a = Math.atan2(pz, px);
    let rScale = 1.0 + 0.07 * Math.sin(a * 4.0 + ty * 1.9);
    if (ty < -1.55) {
      const rootT = (-1.55 - ty) / 1.15;
      rScale *= 1.0 + 0.52 * Math.pow(rootT, 1.3) * (0.55 + 0.45 * Math.sin(a * 5.0));
    }
    const bendX = Math.sin(hNorm * Math.PI * 1.1) * 0.16;
    const bendZ = Math.cos(hNorm * Math.PI * 0.9) * 0.10 - 0.10;
    tp.setX(i, px * rScale + bendX);
    tp.setZ(i, pz * rScale + bendZ);
  }
  trunkBaseGeo.translate(0, 2.65, 0);
  trunkBaseGeo.computeVertexNormals();
  const trunkParts: THREE.BufferGeometry[] = [trunkBaseGeo.toNonIndexed()];
  const branchSpecs = [
    { y: 2.55, yaw: 0.35, tilt: 1.05, len: 1.45, r0: 0.09, r1: 0.025 },
    { y: 3.15, yaw: 2.35, tilt: 1.02, len: 1.32, r0: 0.08, r1: 0.022 },
    { y: 3.85, yaw: 4.45, tilt: 0.96, len: 1.12, r0: 0.07, r1: 0.02 },
    { y: 4.55, yaw: 1.35, tilt: 0.88, len: 0.88, r0: 0.055, r1: 0.018 },
  ];
  for (const br of branchSpecs) {
    const bPts = [
      new THREE.Vector2(0.005, -br.len * 0.5),
      new THREE.Vector2(br.r0, -br.len * 0.48),
      new THREE.Vector2((br.r0 + br.r1) * 0.52, 0),
      new THREE.Vector2(br.r1, br.len * 0.48),
      new THREE.Vector2(0.004, br.len * 0.5),
    ];
    const bGeo = new THREE.LatheGeometry(bPts, 5);
    bGeo.translate(0, br.len * 0.5, 0);
    bGeo.rotateZ(br.tilt);
    bGeo.rotateY(br.yaw);
    bGeo.translate(0, br.y, 0);
    bGeo.computeVertexNormals();
    trunkParts.push(bGeo.toNonIndexed());
    bGeo.dispose();
  }
  const trunkGeo = mergeGeometries(trunkParts, false) ?? trunkBaseGeo;
  ensureUv2Attribute(trunkGeo);
  trunkBaseGeo.dispose();
  for (const part of trunkParts) part.dispose();

  // ZERO ConeGeometry: Multi-tier sculpted curved conifer bough fronds + pine-needle cluster cards
  const buildOrganicConiferCanopy = (): THREE.BufferGeometry => {
    const cPos: number[] = [];
    const cNorm: number[] = [];
    const cUv: number[] = [];
    const cCol: number[] = [];
    const cIdx: number[] = [];
    let vBase = 0;

    // 4 sculpted layered whorls of arched drooping pine boughs (~114 tris/tree — ~46% lighter, ZERO ConeGeometry!)
    const tiers = [
      { y: 2.45, boughs: 4, len: 2.65, width: 1.24, droop: 0.62, tilt: 0.14, phase: 0.25 },
      { y: 3.92, boughs: 4, len: 2.22, width: 1.12, droop: 0.48, tilt: 0.21, phase: 1.05 },
      { y: 5.32, boughs: 3, len: 1.72, width: 0.98, droop: 0.34, tilt: 0.28, phase: 1.88 },
      { y: 6.62, boughs: 3, len: 1.15, width: 0.74, droop: 0.18, tilt: 0.42, phase: 2.75 },
    ];

    const pushVertex = (
      x: number,
      y: number,
      z: number,
      nx: number,
      ny: number,
      nz: number,
      u: number,
      v: number,
      r: number,
      g: number,
      b: number,
    ) => {
      cPos.push(x, y, z);
      const nl = Math.hypot(nx, ny, nz) || 1;
      cNorm.push(nx / nl, ny / nl, nz / nl);
      cUv.push(u, v);
      cCol.push(r, g, b);
    };

    for (let t = 0; t < tiers.length; t++) {
      const tier = tiers[t];
      const heightBright = 0.72 + (t / (tiers.length - 1)) * 0.34;
      for (let b = 0; b < tier.boughs; b++) {
        const yaw = (b / tier.boughs) * Math.PI * 2 + tier.phase + Math.sin(b * 2.1 + t) * 0.18;
        const cosY = Math.cos(yaw);
        const sinY = Math.sin(yaw);
        const perpX = -sinY;
        const perpZ = cosY;
        const bLen = tier.len * (0.88 + 0.22 * Math.abs(Math.sin(b * 1.9 + t * 2.3)));
        const bW = tier.width * (0.9 + 0.16 * Math.cos(b * 2.7 + t));
        const yJitter = Math.sin(b * 3.1 + t * 1.7) * 0.16;
        const baseY = tier.y + yJitter;

        // Sculpted curved bough frond with lateral needle wings + vertical volume fin (8 tris/bough)
        const r0 = 0.12;
        const r1 = bLen * 0.56;
        const r2 = bLen;

        const y0 = baseY + 0.14;
        const y1 = baseY + Math.sin(tier.tilt) * r1 * 0.32 - tier.droop * 0.26;
        const y2 = baseY + Math.sin(tier.tilt) * r2 * 0.18 - tier.droop * 0.54 + 0.10;

        const w1 = bW * 0.56;

        // Vertex-color AO: deep shaded interior near trunk -> sunlit spruce tips
        const coreR = 0.48 * heightBright;
        const coreG = 0.56 * heightBright;
        const coreB = 0.46 * heightBright;
        const midR = 0.82 * heightBright;
        const midG = 0.92 * heightBright;
        const midB = 0.78 * heightBright;
        const tipR = 1.04 * heightBright;
        const tipG = 1.14 * heightBright;
        const tipB = 0.95 * heightBright;

        // 0: root
        pushVertex(cosY * r0, y0, sinY * r0, 0, 1, 0, 0.5, 0.0, coreR, coreG, coreB);
        // 1: mid-left, 2: mid-spine (arched up), 3: mid-right
        pushVertex(cosY * r1 - perpX * w1, y1 - 0.15, sinY * r1 - perpZ * w1, -perpX * 0.35, 0.9, -perpZ * 0.35, 0.0, 0.52, midR, midG, midB);
        pushVertex(cosY * r1, y1 + 0.18, sinY * r1, 0, 1, 0, 0.5, 0.55, midR * 1.06, midG * 1.08, midB * 1.04);
        pushVertex(cosY * r1 + perpX * w1, y1 - 0.15, sinY * r1 + perpZ * w1, perpX * 0.35, 0.9, perpZ * 0.35, 1.0, 0.52, midR, midG, midB);
        // 4: bough tip
        pushVertex(cosY * r2, y2, sinY * r2, cosY * 0.35, 0.92, sinY * 0.35, 0.5, 1.0, tipR * 1.04, tipG * 1.08, tipB);
        // 5-6: vertical needle volume cross-fin for rich 3D side silhouettes
        pushVertex(cosY * r1, y1 - 0.28, sinY * r1, perpX, 0.3, perpZ, 0.2, 0.45, coreR * 1.1, coreG * 1.15, coreB);
        pushVertex(cosY * r1, y1 + 0.32, sinY * r1, perpX, 0.55, perpZ, 0.72, 0.72, tipR, tipG, tipB);

        const o = vBase;
        cIdx.push(
          o + 0, o + 1, o + 2,
          o + 0, o + 2, o + 3,
          o + 1, o + 4, o + 2,
          o + 2, o + 4, o + 3,
          // Vertical needle cross-fin along spine
          o + 0, o + 5, o + 6,
          o + 5, o + 4, o + 6,
        );
        vBase += 7;
      }
    }

    // Crown leader spire (2 crossed needle cards at top — zero ConeGeometry)
    for (let c = 0; c < 2; c++) {
      const a = (c / 2) * Math.PI + 0.3;
      const dx = Math.cos(a) * 0.50;
      const dz = Math.sin(a) * 0.50;
      const o = vBase;
      pushVertex(-dx, 7.15, -dz, -dz, 0.4, dx, 0.0, 0.0, 0.85, 0.95, 0.80);
      pushVertex(dx, 7.15, dz, -dz, 0.4, dx, 1.0, 0.0, 0.85, 0.95, 0.80);
      pushVertex(0, 8.95, 0, 0, 1, 0, 0.5, 1.0, 1.08, 1.16, 0.98);
      cIdx.push(o, o + 1, o + 2);
      vBase += 3;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(cPos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(cNorm, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(cUv, 2));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(cCol, 3));
    geo.setIndex(cIdx);
    geo.computeVertexNormals();
    return geo;
  };

  const unifiedCanopyGeo = buildOrganicConiferCanopy();

  // 2-Half Spatial Partitioning on Desktop vs single-chunk InstancedMesh on Mobile to cut 5 static chunk draw calls
  const bucketCount = isMobileWorld ? 1 : 2;
  const getSpatialBucket = (_x: number, z: number): number => (isMobileWorld ? 0 : z >= 0 ? 1 : 0);

  const foliagePalettes: Array<[number, number, number]> = [
    [0.16, 0.34, 0.15],
    [0.11, 0.30, 0.18],
    [0.24, 0.34, 0.14],
    [0.36, 0.27, 0.13],
  ];

  const dummy = new THREE.Object3D();
  const tint = new THREE.Color();

  const treeBuckets: Array<typeof treeCoords> = [[], []];
  treeCoords.forEach((t) => treeBuckets[getSpatialBucket(t.x, t.z)].push(t));
  const treeTrunkChunks: Array<{ mesh: THREE.InstancedMesh; maxCount: number }> = [];
  const treeCanopyChunks: Array<{ mesh: THREE.InstancedMesh; maxCount: number }> = [];
  for (let q = 0; q < bucketCount; q++) {
    const list = treeBuckets[q];
    if (list.length === 0) continue;
    // Sort closest-to-camp first so setFoliageDensity cleanly trims distant outer trees first!
    list.sort((a, b) => Math.hypot(a.x, a.z) - Math.hypot(b.x, b.z));
    const tTrunk = new THREE.InstancedMesh(trunkGeo, trunkMat, list.length);
    const tCanopy = new THREE.InstancedMesh(unifiedCanopyGeo, foliageMat, list.length);
    tTrunk.castShadow = false;
    tCanopy.castShadow = !isMobileWorld;
    list.forEach((t, idx) => {
      const ty = groundHeightAt(t.x, t.z);
      dummy.position.set(t.x, ty - 0.18, t.z);
      dummy.rotation.set(t.leanX, t.rot, t.leanZ);
      dummy.scale.setScalar(t.scale);
      dummy.updateMatrix();
      tTrunk.setMatrixAt(idx, dummy.matrix);
      tCanopy.setMatrixAt(idx, dummy.matrix);
      const pal = foliagePalettes[(idx + q) % foliagePalettes.length];
      const gShift = 0.88 + ((idx + q) % 5) * 0.06;
      tint.setRGB(pal[0] * gShift, pal[1] * gShift * 1.04, pal[2] * gShift * 0.96);
      tCanopy.setColorAt(idx, tint);
    });
    tTrunk.computeBoundingSphere();
    tCanopy.computeBoundingSphere();
    scene.add(tTrunk, tCanopy);
    treeTrunkChunks.push({ mesh: tTrunk, maxCount: list.length });
    treeCanopyChunks.push({ mesh: tCanopy, maxCount: list.length });
  }
  const treeTrunks = treeTrunkChunks[0].mesh;
  const treeFoliageLower = treeCanopyChunks[0].mesh;
  const treeFoliageMid = treeCanopyChunks[0].mesh;
  const treeFoliageUpper = treeCanopyChunks[0].mesh;

  // Lush 2-Half Chunked Instanced Forest Undergrowth Shrubs, Ferns & Wildflower Clusters (low-poly flat-shaded 20 tris/shrub)
  const shrubGeo = new THREE.DodecahedronGeometry(0.68, 0);
  shrubGeo.scale(1.25, 0.65, 1.25);
  const shrubMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.86,
    metalness: 0.01,
    envMapIntensity: 0.36,
    flatShading: true,
  });
  attachWindSway(shrubMat, 0.085, 0.0);
  const shrubCount = isMobileWorld ? 48 : 240;
  const shrubBuckets: Array<Array<{ x: number; y: number; z: number; rot: number; sx: number; sy: number; sz: number; idx: number }>> = [[], []];
  let shrubIdx = 0;
  for (let i = 0; i < 460 && shrubIdx < shrubCount; i++) {
    const a = nextRand() * Math.PI * 2;
    const r = 9.5 + nextRand() * 106;
    const sx = Math.cos(a) * r;
    const sz = Math.sin(a) * r;
    if (isWaterAt(sx, sz)) continue;
    const sy = groundHeightAt(sx, sz);
    if (sy < WATER_LEVEL + 0.35 || sy > 9) continue;
    if (Math.hypot(sx, sz) < 9.2) continue;
    shrubBuckets[getSpatialBucket(sx, sz)].push({
      x: sx,
      y: sy + 0.16,
      z: sz,
      rot: nextRand() * Math.PI * 2,
      sx: 0.75 + nextRand() * 0.9,
      sy: 0.55 + nextRand() * 0.72,
      sz: 0.75 + nextRand() * 0.9,
      idx: shrubIdx,
    });
    shrubIdx++;
  }
  const shrubMaxCount = shrubIdx;
  const shrubChunks: Array<{ mesh: THREE.InstancedMesh; maxCount: number }> = [];
  for (let q = 0; q < bucketCount; q++) {
    const list = shrubBuckets[q];
    if (list.length === 0) continue;
    const sm = new THREE.InstancedMesh(shrubGeo, shrubMat, list.length);
    list.forEach((s, idx) => {
      dummy.position.set(s.x, s.y, s.z);
      dummy.rotation.set(0, s.rot, 0);
      dummy.scale.set(s.sx, s.sy, s.sz);
      dummy.updateMatrix();
      sm.setMatrixAt(idx, dummy.matrix);
      const v = 0.82 + (s.idx % 5) * 0.09;
      if (s.idx % 9 === 0) {
        tint.setRGB(0.56 * v, 0.36 * v, 0.16 * v);
      } else if (s.idx % 11 === 0) {
        tint.setRGB(0.62 * v, 0.48 * v, 0.15 * v);
      } else {
        tint.setRGB(0.16 * v, 0.32 * v, 0.14 * v);
      }
      sm.setColorAt(idx, tint);
    });
    sm.computeBoundingSphere();
    scene.add(sm);
    shrubChunks.push({ mesh: sm, maxCount: list.length });
  }
  const shrubsMesh = shrubChunks[0]?.mesh ?? new THREE.InstancedMesh(shrubGeo, shrubMat, 1);

  // GPU-Instanced Curved 2-Segment Crossed Tapered Alpine Grass Field (6 tris/tuft vs 15 tris, strict platform/preset cap, NO shadow casting/receiving)
  const grassGeo = new THREE.BufferGeometry();
  const gPositions: number[] = [];
  const gNormals: number[] = [];
  const gColors: number[] = [];
  const gIndices: number[] = [];
  const bladeConfigs = [
    { ang: 0.2, ox: 0.0, oz: 0.0, h: 0.46, hw: 0.072, curve: 0.115 },
    { ang: 1.77, ox: 0.04, oz: -0.03, h: 0.41, hw: 0.068, curve: 0.10 },
  ];
  bladeConfigs.forEach((bc, bi) => {
    const c = Math.cos(bc.ang);
    const s = Math.sin(bc.ang);
    const base = bi * 5;
    // 2 curved segments per tapered grass blade (bottom -> mid -> tip = 3 tris/blade, 6 tris/tuft)
    const w0 = bc.hw;
    const w1 = bc.hw * 0.56;
    const y1 = bc.h * 0.52;
    const y2 = bc.h;
    const b1 = bc.curve * 0.42;
    const b2 = bc.curve;
    const nx = -s;
    const nz = c;

    gPositions.push(
      bc.ox - w0 * c, 0, bc.oz - w0 * s,
      bc.ox + w0 * c, 0, bc.oz + w0 * s,
      bc.ox - w1 * c + nx * b1, y1, bc.oz - w1 * s + nz * b1,
      bc.ox + w1 * c + nx * b1, y1, bc.oz + w1 * s + nz * b1,
      bc.ox + nx * b2, y2, bc.oz + nz * b2,
    );
    for (let k = 0; k < 5; k++) {
      gNormals.push(nx * 0.15, 0.98, nz * 0.15);
    }
    // Dark shaded root -> rich mid-green -> golden sunlit alpine tip
    gColors.push(
      0.34, 0.46, 0.24,
      0.34, 0.46, 0.24,
      0.74, 0.90, 0.50,
      0.74, 0.90, 0.50,
      1.14, 1.20, 0.76,
    );
    gIndices.push(
      base + 0, base + 1, base + 2,
      base + 1, base + 3, base + 2,
      base + 2, base + 3, base + 4,
    );
  });
  grassGeo.setAttribute('position', new THREE.Float32BufferAttribute(gPositions, 3));
  grassGeo.setAttribute('normal', new THREE.Float32BufferAttribute(gNormals, 3));
  grassGeo.setAttribute('color', new THREE.Float32BufferAttribute(gColors, 3));
  grassGeo.setIndex(gIndices);
  const grassMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    color: 0xffffff,
    roughness: 0.78,
    metalness: 0.02,
    envMapIntensity: 0.44,
    side: THREE.DoubleSide,
  });
  attachWindSway(grassMat, 0.26, 0.03, true, true);

  // Allocate buffer capacity for the platform's maximum preset (reduced 45% on mobile for crisp FPS & lower vertex overdraw)
  const rawGrassCapacity = computeGrassCapacity(worldPlatformTier, 'ultra_legend', isSoftwareGl);
  const grassCapacity = isMobileWorld ? Math.round(rawGrassCapacity * 0.55) : rawGrassCapacity;
  const grassAttempts = Math.round(grassCapacity * 1.55);
  const grassBuckets: Array<Array<{ x: number; y: number; z: number; rot: number; sc: number; sy: number; idx: number }>> = [[], []];
  let grassIdx = 0;
  for (let i = 0; i < grassAttempts && grassIdx < grassCapacity; i++) {
    const a = nextRand() * Math.PI * 2;
    const r = 8.2 + Math.pow(nextRand(), 0.72) * (isMobileWorld ? 56 : 82);
    const gx = Math.cos(a) * r;
    const gz = Math.sin(a) * r;
    if (isWaterAt(gx, gz)) continue;
    const gy = groundHeightAt(gx, gz);
    if (gy < WATER_LEVEL + 0.25 || gy > 7.8) continue;
    grassBuckets[getSpatialBucket(gx, gz)].push({
      x: gx,
      y: gy - 0.03,
      z: gz,
      rot: nextRand() * Math.PI * 2,
      sc: 0.82 + nextRand() * 0.96,
      sy: 0.74 + nextRand() * 0.88,
      idx: grassIdx,
    });
    grassIdx++;
  }
  const grassMaxCount = grassIdx;
  const grassChunks: Array<{ mesh: THREE.InstancedMesh; maxCount: number }> = [];
  for (let q = 0; q < bucketCount; q++) {
    const list = grassBuckets[q];
    if (list.length === 0) continue;
    // Sort closest-to-camp first so dynamic density reduction trims distant blades cleanly
    list.sort((a, b) => Math.hypot(a.x, a.z) - Math.hypot(b.x, b.z));
    const gm = new THREE.InstancedMesh(grassGeo, grassMat, list.length);
    gm.castShadow = false;
    gm.receiveShadow = false;
    list.forEach((g, idx) => {
      dummy.position.set(g.x, g.y, g.z);
      dummy.rotation.set(0, g.rot, 0);
      dummy.scale.set(g.sc, g.sy, g.sc);
      dummy.updateMatrix();
      gm.setMatrixAt(idx, dummy.matrix);
      const gv = 0.76 + (g.idx % 7) * 0.055;
      const warmShift = (g.idx % 11 === 0) ? 0.14 : 0.0;
      tint.setRGB((0.24 + warmShift) * gv, (0.34 + warmShift * 0.5) * gv, 0.14 * gv);
      gm.setColorAt(idx, tint);
    });
    gm.computeBoundingSphere();
    scene.add(gm);
    grassChunks.push({ mesh: gm, maxCount: list.length });
  }
  const grassMesh = grassChunks[0]?.mesh ?? new THREE.InstancedMesh(grassGeo, grassMat, 1);

  const setFoliageDensity = (
    grassRatio: number,
    shrubRatio: number,
    treeRatio = 1,
    maxGrassInstances?: number,
  ) => {
    const gr = Math.max(0.12, Math.min(1, grassRatio));
    const sr = Math.max(0.15, Math.min(1, shrubRatio));
    const tr = Math.max(0.45, Math.min(1, treeRatio));
    const capRatio =
      typeof maxGrassInstances === 'number' && grassMaxCount > 0
        ? Math.max(0.12, Math.min(1, maxGrassInstances / grassMaxCount))
        : gr;
    const effectiveGrassRatio = Math.min(gr, capRatio);
    for (const c of grassChunks) {
      c.mesh.count = Math.max(1, Math.round(c.maxCount * effectiveGrassRatio));
    }
    for (const c of shrubChunks) {
      c.mesh.count = Math.max(1, Math.round(c.maxCount * sr));
    }
    for (const c of treeTrunkChunks) {
      c.mesh.count = Math.max(1, Math.round(c.maxCount * tr));
    }
    for (const c of treeCanopyChunks) {
      c.mesh.count = Math.max(1, Math.round(c.maxCount * tr));
    }
  };
  // Apply initial preset grass cap immediately so even initial load honors platform/preset cap
  const initialPresetGrassCap = computeGrassCapacity(worldPlatformTier, worldQualityPreset, isSoftwareGl);
  setFoliageDensity(
    1,
    1,
    1,
    isMobileWorld ? Math.round(initialPresetGrassCap * 0.55) : initialPresetGrassCap,
  );

  // 2x2 Chunked Instanced Stratified Beveled Alpine Boulders with Moss/Dirt Top Blending & Ground Contact AO
  const buildStratifiedRockGeometry = (): THREE.BufferGeometry => {
    const geo = new THREE.IcosahedronGeometry(1.16, isMobileWorld ? 1 : 2);
    const pos = geo.attributes.position;
    const colors = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      let x = pos.getX(i);
      let y = pos.getY(i);
      let z = pos.getZ(i);
      const len = Math.hypot(x, y, z) || 1;
      const nx = x / len;
      const ny = y / len;
      const nz = z / len;
      // Stratified sedimentary rock ledges + beveled angular facets
      const strata = Math.sin(ny * 10.5 + nx * 2.1) * 0.085;
      const ridge = Math.abs(Math.sin(nx * 3.7 + nz * 2.9)) * 0.15;
      const crack = Math.cos(nz * 5.2 - nx * 4.3) * 0.075;
      const disp = 0.88 + strata + ridge + crack;
      x *= disp * 1.12;
      z *= disp * 1.04;
      // Flatten underside slightly so boulders seat firmly into terrain with zero floating gap
      y = y < -0.25 ? -0.25 + (y + 0.25) * 0.35 : y * (disp * 0.84);
      pos.setXYZ(i, x, y, z);

      // Vertex-color AO: darkened soil contact base -> weathered slate middle -> mossy sunlit cap
      const topBlend = Math.max(0, Math.min(1, (ny - 0.32) * 1.9));
      const baseAo = Math.max(0.42, Math.min(1.0, (y + 0.72) * 0.92));
      const r = (0.52 * (1 - topBlend) + 0.36 * topBlend) * baseAo;
      const g = (0.54 * (1 - topBlend) + 0.48 * topBlend) * baseAo;
      const b = (0.56 * (1 - topBlend) + 0.30 * topBlend) * baseAo;
      colors[i * 3] = r;
      colors[i * 3 + 1] = g;
      colors[i * 3 + 2] = b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();
    return geo;
  };
  const rockGeo = buildStratifiedRockGeometry();
  ensureUv2Attribute(rockGeo);
  const rockMat = applyMicroDetailPbrShader(
    new THREE.MeshStandardMaterial({
      map: textures.concreteAlbedo,
      normalMap: textures.concreteNormal,
      normalScale: new THREE.Vector2(1.25, 1.25),
      roughnessMap: textures.concreteRoughness,
      vertexColors: true,
      color: 0xffffff,
      roughness: 0.88,
      metalness: 0.05,
      envMapIntensity: 0.58,
    }),
    { microScale: 3.8, microGrainStrength: 0.15, fresnelStrength: 0.18 },
  );
  const rockCount = isMobileWorld ? 24 : 68;
  const rockBuckets: Array<Array<{ x: number; y: number; z: number; rx: number; ry: number; rz: number; sx: number; sy: number; sz: number }>> = [[], []];
  for (let i = 0; i < rockCount; i++) {
    const a = nextRand() * Math.PI * 2;
    const r = 14 + nextRand() * 102;
    const rx = Math.cos(a) * r;
    const rz = Math.sin(a) * r;
    const ry = groundHeightAt(rx, rz);
    rockBuckets[getSpatialBucket(rx, rz)].push({
      x: rx,
      y: ry + 0.18,
      z: rz,
      rx: nextRand(),
      ry: nextRand() * 3,
      rz: nextRand(),
      sx: 0.7 + nextRand() * 1.4,
      sy: 0.5 + nextRand() * 0.9,
      sz: 0.7 + nextRand() * 1.3,
    });
  }
  const rockChunks: Array<{ mesh: THREE.InstancedMesh; maxCount: number }> = [];
  for (let q = 0; q < bucketCount; q++) {
    const list = rockBuckets[q];
    if (list.length === 0) continue;
    const rChunk = new THREE.InstancedMesh(rockGeo, rockMat, list.length);
    rChunk.castShadow = false;
    list.forEach((rk, idx) => {
      dummy.position.set(rk.x, rk.y, rk.z);
      dummy.rotation.set(rk.rx, rk.ry, rk.rz);
      dummy.scale.set(rk.sx, rk.sy, rk.sz);
      dummy.updateMatrix();
      rChunk.setMatrixAt(idx, dummy.matrix);
    });
    rChunk.computeBoundingSphere();
    scene.add(rChunk);
    rockChunks.push({ mesh: rChunk, maxCount: list.length });
  }

  // 4. SAFE CAMP ("Ashen Clearing" around 0,0) — Rich Cinematic Hero Camp Vignette
  const campY = groundHeightAt(0, 0);
  const fireGroup = new THREE.Group();
  fireGroup.position.set(2.8, campY, -2.6);
  const stoneMat = new THREE.MeshStandardMaterial({ color: 0x4c5054, roughness: 0.92, flatShading: true });
  const campfireStoneGeo = new THREE.DodecahedronGeometry(0.24, 0);
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    const st = new THREE.Mesh(campfireStoneGeo, stoneMat);
    st.position.set(Math.cos(a) * 0.7, 0.14, Math.sin(a) * 0.7);
    fireGroup.add(st);
  }
  // Glowing charcoal bed
  const coalBed = new THREE.Mesh(
    getSharedSculptedShaftGeometry(0.55, 0.62, 0.08, 12, false, 0, Math.PI * 2, 1.04),
    new THREE.MeshStandardMaterial({ color: 0x3b1206, emissive: 0xd44510, emissiveIntensity: 1.4 }),
  );
  coalBed.position.y = 0.05;
  fireGroup.add(coalBed);

  const logMat = new THREE.MeshStandardMaterial({ map: textures.barkAlbedo, color: 0x8a6d52, roughness: 0.92 });
  for (let i = 0; i < 4; i++) {
    const lg = new THREE.Mesh(getSharedSculptedShaftGeometry(0.075, 0.09, 1.0, 8, false, 0, Math.PI * 2, 1.04), logMat);
    lg.rotation.z = Math.PI / 2 - 0.15;
    lg.rotation.y = (i * Math.PI) / 4;
    lg.position.y = 0.15;
    fireGroup.add(lg);
  }
  const ironMat = new THREE.MeshStandardMaterial({ color: 0x22262a, roughness: 0.45, metalness: 0.75 });
  // Tripod cooking kettle over campfire
  for (let t = 0; t < 3; t++) {
    const a = (t / 3) * Math.PI * 2 + 0.3;
    const stick = new THREE.Mesh(getSharedSculptedShaftGeometry(0.02, 0.025, 1.55, 6, false, 0, Math.PI * 2, 1.0), ironMat);
    stick.position.set(Math.cos(a) * 0.38, 0.65, Math.sin(a) * 0.38);
    stick.rotation.z = Math.cos(a) * 0.32;
    stick.rotation.x = -Math.sin(a) * 0.32;
    fireGroup.add(stick);
  }
  const pot = new THREE.Mesh(getSharedSphereGeometry(0.22, 10, 8), ironMat);
  pot.scale.set(1, 0.78, 1);
  pot.position.set(0, 0.72, 0);
  fireGroup.add(pot);

  const emberBed = new THREE.Mesh(
    getSharedSculptedShaftGeometry(0.42, 0.5, 0.08, 10, false, 0, Math.PI * 2, 1.04),
    new THREE.MeshStandardMaterial({
      color: 0x2b1610,
      emissive: 0xff4e14,
      emissiveIntensity: 1.35,
      roughness: 0.9,
      metalness: 0.05,
    }),
  );
  emberBed.position.y = 0.05;
  fireGroup.add(emberBed);

  const outerFlameMat = new THREE.MeshStandardMaterial({
    color: 0xff8c24,
    emissive: 0xff7b1c,
    emissiveIntensity: 2.1,
    roughness: 0.35,
    metalness: 0.0,
    transparent: true,
    opacity: 0.88,
    toneMapped: false,
  });
  const campfireFlame = new THREE.Mesh(getSharedConeGeometry(0.3, 0.78, 8), outerFlameMat);
  campfireFlame.position.y = 0.44;
  const innerFlame = new THREE.Mesh(
    getSharedConeGeometry(0.16, 0.5, 7),
    new THREE.MeshStandardMaterial({
      color: 0xffe48c,
      emissive: 0xffd264,
      emissiveIntensity: 2.8,
      roughness: 0.25,
      metalness: 0.0,
      toneMapped: false,
    }),
  );
  innerFlame.position.y = -0.1;
  campfireFlame.add(innerFlame);
  fireGroup.add(campfireFlame);

  // Emissive flame + HDRI IBL replace static PointLight to keep real-time scene lights <= 3
  mergeStaticGroupByMaterial(fireGroup, new Set<THREE.Object3D>([campfireFlame]));
  scene.add(fireGroup);

  // Koda's Water & Ration Bowl beside Campfire
  const bowl = new THREE.Mesh(getSharedSculptedShaftGeometry(0.22, 0.26, 0.1, 12, false, 0, Math.PI * 2, 1.05), ironMat);
  bowl.position.set(1.85, campY + 0.05, 0.4);
  scene.add(bowl);

  // Military A-Frame Shelter Tent with Warm Hanging Lantern
  const tentGroup = new THREE.Group();
  tentGroup.position.set(-6.2, campY, -4.0);
  tentGroup.rotation.y = 0.45;
  const canvasMat = new THREE.MeshStandardMaterial({
    color: 0x354030,
    roughness: 0.92,
    metalness: 0.04,
    envMapIntensity: 0.3,
    side: THREE.DoubleSide,
  });
  const tentFloor = new THREE.Mesh(
    getSharedBoxGeometry(3.3, 0.09, 3.9),
    new THREE.MeshStandardMaterial({ color: 0x262924, roughness: 0.95 }),
  );
  tentFloor.position.y = 0.045;
  tentGroup.add(tentFloor);

  const roofSlopeL = new THREE.Mesh(getSharedBoxGeometry(0.08, 2.58, 3.92), canvasMat);
  roofSlopeL.position.set(-0.84, 1.03, 0);
  roofSlopeL.rotation.z = -0.66;
  applyMobileShadowPolicy(roofSlopeL, 'prop', isMobileWorld);
  roofSlopeL.matrixAutoUpdate = false;
  roofSlopeL.updateMatrix();
  tentGroup.add(roofSlopeL);

  const roofSlopeR = new THREE.Mesh(getSharedBoxGeometry(0.08, 2.58, 3.92), canvasMat);
  roofSlopeR.position.set(0.84, 1.03, 0);
  roofSlopeR.rotation.z = 0.66;
  applyMobileShadowPolicy(roofSlopeR, 'prop', isMobileWorld);
  roofSlopeR.matrixAutoUpdate = false;
  roofSlopeR.updateMatrix();
  tentGroup.add(roofSlopeR);

  const ridgePole = new THREE.Mesh(getSharedSculptedShaftGeometry(0.05, 0.05, 4.2, 8, false, 0, Math.PI * 2, 1.01), logMat);
  ridgePole.rotation.x = Math.PI / 2;
  ridgePole.position.set(0, 2.04, 0);
  tentGroup.add(ridgePole);

  for (const pz of [-1.88, 1.88]) {
    const pole = new THREE.Mesh(getSharedSculptedShaftGeometry(0.045, 0.045, 2.08, 8, false, 0, Math.PI * 2, 1.01), logMat);
    pole.position.set(0, 1.04, pz);
    tentGroup.add(pole);
  }

  // Glowing tactical camp lantern hanging at tent front (opaque emissive PBR so mergeStaticWorldByMaterial batches it)
  const lantern = new THREE.Mesh(
    getSharedSculptedShaftGeometry(0.08, 0.08, 0.22, 8, false, 0, Math.PI * 2, 1.06),
    new THREE.MeshStandardMaterial({
      color: 0xffd782,
      emissive: 0xffc864,
      emissiveIntensity: 1.35,
      roughness: 0.4,
    }),
  );
  lantern.position.set(0, 1.82, 2.02);
  tentGroup.add(lantern);

  const bedroll = new THREE.Mesh(
    getSharedBoxGeometry(1.08, 0.2, 2.24),
    new THREE.MeshStandardMaterial({ color: 0x6b5b47, roughness: 0.92 }),
  );
  bedroll.position.set(-0.45, 0.16, 0.1);
  tentGroup.add(bedroll);
  scene.add(tentGroup);

  // Camp Radio Desk + Comms Whip Mast + Detailed Wooden Pallet Crates + Individual Stacked Sandbag Barricades
  const crateMat = new THREE.MeshStandardMaterial({
    map: textures.crateAlbedo,
    normalMap: textures.crateNormal,
    normalScale: new THREE.Vector2(1.2, 1.2),
    color: 0xffffff,
    roughness: 0.76,
    metalness: 0.14,
  });
  const ammoMetalMat = new THREE.MeshStandardMaterial({
    map: textures.camoAlbedo,
    normalMap: textures.camoNormal,
    roughnessMap: textures.camoRoughness,
    color: 0xffffff,
    roughness: 0.56,
    metalness: 0.36,
  });
  const sandbagMat = new THREE.MeshStandardMaterial({
    map: textures.sandbagAlbedo,
    normalMap: textures.sandbagNormal,
    normalScale: new THREE.Vector2(1.35, 1.35),
    color: 0xffffff,
    roughness: 0.94,
    metalness: 0.02,
  });

  // Helper: Stacked individual pillow sandbags collected into a single InstancedMesh (48 tris/bag vs 220)
  const sandbagGeo = new THREE.CapsuleGeometry(0.16, 0.42, 3, 6);
  sandbagGeo.rotateZ(Math.PI / 2);
  sandbagGeo.scale(1.0, 0.68, 1.12);
  const sandbagMatrices: THREE.Matrix4[] = [];
  const wallParent = new THREE.Object3D();
  const bagChild = new THREE.Object3D();
  wallParent.add(bagChild);
  const buildSandbagWall = (bx: number, bz: number, rot: number, cols = 5, rows = 3) => {
    const by = groundHeightAt(bx, bz);
    wallParent.position.set(bx, by, bz);
    wallParent.rotation.set(0, rot, 0);
    wallParent.updateMatrixWorld(true);
    const bagSpacing = 0.72;
    for (let r = 0; r < rows; r++) {
      const rowCols = cols - (r === rows - 1 ? 1 : 0);
      const xOffset = (r % 2) * 0.24;
      for (let c = 0; c < rowCols; c++) {
        const lx = (c - (rowCols - 1) / 2) * bagSpacing + xOffset;
        const ly = 0.13 + r * 0.21;
        const lz = (c + r) % 2 === 0 ? 0.02 : -0.02;
        bagChild.position.set(lx, ly, lz);
        bagChild.rotation.set(
          0,
          (((c * 17 + r * 31) % 7) - 3) * 0.028,
          (((c * 11 + r * 19) % 5) - 2) * 0.018,
        );
        bagChild.updateMatrixWorld(true);
        sandbagMatrices.push(bagChild.matrixWorld.clone());
      }
    }
  };

  // Helper: Wooden pallet supply crate with metal corner clasps (merged per crate)
  const buildMilitaryCrate = (cx: number, cy: number, cz: number, w: number, h: number, d: number, rotY = 0) => {
    const cg = new THREE.Group();
    cg.position.set(cx, cy, cz);
    cg.rotation.y = rotY;
    for (const pz of [-d * 0.36, 0, d * 0.36]) {
      const runner = new THREE.Mesh(getSharedBoxGeometry(w + 0.12, 0.09, 0.12), logMat);
      runner.position.set(0, 0.045, pz);
      cg.add(runner);
    }
    const body = new THREE.Mesh(getSharedBoxGeometry(w, h, d), crateMat);
    body.position.y = 0.09 + h / 2;
    applyMobileShadowPolicy(body, 'prop', isMobileWorld);
    body.receiveShadow = true;
    body.matrixAutoUpdate = false;
    body.updateMatrix();
    cg.add(body);
    for (const lx of [-w * 0.28, w * 0.28]) {
      const latch = new THREE.Mesh(getSharedBoxGeometry(0.08, 0.16, 0.04), ironMat);
      latch.position.set(lx, 0.09 + h * 0.72, d / 2 + 0.015);
      cg.add(latch);
    }
    mergeStaticGroupByMaterial(cg);
    scene.add(cg);
  };

  // Guy-lines & corner stakes on the camp tent for tactile realism
  for (const [gx, gz] of [
    [-2.05, -1.75],
    [2.05, -1.75],
    [-2.05, 1.75],
    [2.05, 1.75],
  ]) {
    const stake = new THREE.Mesh(getSharedSculptedShaftGeometry(0.025, 0.018, 0.32, 6, false, 0, Math.PI * 2, 1.0), ironMat);
    stake.position.set(gx, 0.14, gz);
    tentGroup.add(stake);
  }
  mergeStaticGroupByMaterial(tentGroup);

  const radioDesk = new THREE.Group();
  radioDesk.position.set(6.2, campY, -1.2);
  const deskBox = new THREE.Mesh(getSharedBoxGeometry(1.45, 0.86, 0.82), crateMat);
  deskBox.position.y = 0.43;
  applyMobileShadowPolicy(deskBox, 'prop', isMobileWorld);
  deskBox.matrixAutoUpdate = false;
  deskBox.updateMatrix();
  radioDesk.add(deskBox);
  const radioUnit = new THREE.Mesh(
    getSharedBoxGeometry(0.66, 0.36, 0.36),
    new THREE.MeshStandardMaterial({ color: 0x20262b, roughness: 0.38, metalness: 0.65 }),
  );
  radioUnit.position.set(0, 1.04, 0);
  radioDesk.add(radioUnit);
  const radioDial = new THREE.Mesh(
    getSharedBoxGeometry(0.26, 0.1, 0.05),
    new THREE.MeshStandardMaterial({ color: 0x55d49a, emissive: 0x2ba871, emissiveIntensity: 1.0 }),
  );
  radioDial.position.set(0, 1.06, 0.185);
  radioDesk.add(radioDial);
  const radioMast = new THREE.Mesh(getSharedSculptedShaftGeometry(0.03, 0.05, 4.4, 8, false, 0, Math.PI * 2, 1.0), ironMat);
  radioMast.position.set(0.6, 2.2, -0.2);
  radioDesk.add(radioMast);
  mergeStaticGroupByMaterial(radioDesk);
  scene.add(radioDesk);

  buildMilitaryCrate(5.6, campY, 3.2, 1.65, 0.82, 1.02, -0.14);
  const ammoCase = new THREE.Mesh(getSharedBoxGeometry(0.7, 0.36, 0.45), ammoMetalMat);
  ammoCase.position.set(5.45, campY + 1.08, 3.15);
  ammoCase.rotation.y = 0.25;
  applyMobileShadowPolicy(ammoCase, 'prop', isMobileWorld);
  ammoCase.matrixAutoUpdate = false;
  ammoCase.updateMatrix();
  scene.add(ammoCase);

  const logBench = new THREE.Mesh(getSharedSculptedShaftGeometry(0.21, 0.23, 2.3, 10, false, 0, Math.PI * 2, 1.04), logMat);
  logBench.rotation.z = Math.PI / 2;
  logBench.rotation.y = 0.42;
  logBench.position.set(3.9, groundHeightAt(3.9, -0.8) + 0.18, -0.8);
  applyMobileShadowPolicy(logBench, 'prop', isMobileWorld);
  logBench.matrixAutoUpdate = false;
  logBench.updateMatrix();
  scene.add(logBench);

  for (const [bx, bz, rot] of [
    [-2.5, -8.5, 0.1],
    [4.2, -8.2, -0.35],
  ]) {
    buildSandbagWall(bx, bz, rot, 5, 3);
  }

  interactables.push(
    {
      id: 'camp_fire',
      pos: new THREE.Vector3(2.8, campY + 0.5, -1.4),
      radius: 3.1,
      label: 'Rest at Campfire / Sit',
      sublabel: 'Open Safe Camp Hub & Heal',
      actionType: 'camp_fire',
    },
    {
      id: 'camp_bed',
      pos: new THREE.Vector3(-5.8, campY + 0.5, -3.5),
      radius: 3.0,
      label: 'Sleep in Shelter Tent',
      sublabel: 'Advance Day/Night & Restore Full Health',
      actionType: 'camp_bed',
    },
    {
      id: 'camp_radio',
      pos: new THREE.Vector3(6.2, campY + 0.8, -1.2),
      radius: 2.8,
      label: 'Camp Music Player',
      sublabel: 'Cycle Soundtrack Tracks',
      actionType: 'camp_radio',
    },
    {
      id: 'camp_crate',
      pos: new THREE.Vector3(5.6, campY + 0.6, 3.2),
      radius: 2.8,
      label: 'Tactical Armory & Save',
      sublabel: 'Refill Ammo & Customize Gear',
      actionType: 'camp_crate',
    },
  );

  // 5. ABANDONED VILLAGE ("Kravna Hollow" around -46, -28)
  const buildingAnchors: BuildingGlbAnchor[] = [];
  const buildingRoots: THREE.Object3D[] = [];
  const buildingCullEntries: Array<{ obj: THREE.Object3D; x: number; z: number }> = [];

  const cabin1 = buildEnterableBuilding(scene, textures, colliders, doors, {
    id: 'door_village_1',
    label: 'Village Cabin Door',
    x: -44,
    z: -24,
    width: 6.5,
    depth: 5.5,
    height: 3.3,
    style: 'wood',
  });
  buildingRoots.push(cabin1.group);
  buildingCullEntries.push(
    { obj: cabin1.group, x: -44, z: -24 },
    { obj: cabin1.doorPivot, x: -44, z: -24 },
  );
  buildingAnchors.push({
    id: 'door_village_1',
    manifestAssetId: 'env_house_alpine',
    group: cabin1.group,
    targetHeightMeters: 5.2,
    footprintWidth: 6.5,
    footprintDepth: 5.5,
    preserveObjects: [cabin1.doorPivot],
  });

  const cabin2 = buildEnterableBuilding(scene, textures, colliders, doors, {
    id: 'door_village_2',
    label: 'Old Clinic Door',
    x: -54,
    z: -32,
    width: 7.0,
    depth: 6.0,
    height: 3.4,
    style: 'wood',
  });
  buildingRoots.push(cabin2.group);
  buildingCullEntries.push(
    { obj: cabin2.group, x: -54, z: -32 },
    { obj: cabin2.doorPivot, x: -54, z: -32 },
  );
  buildingAnchors.push({
    id: 'door_village_2',
    manifestAssetId: 'env_brits_house',
    group: cabin2.group,
    targetHeightMeters: 5.8,
    footprintWidth: 7.0,
    footprintDepth: 6.0,
    preserveObjects: [cabin2.doorPivot],
  });

  const cabin3 = buildEnterableBuilding(scene, textures, colliders, doors, {
    id: 'door_village_3',
    label: 'Watchhouse Door',
    x: -36,
    z: -34,
    width: 5.5,
    depth: 5.0,
    height: 3.2,
    style: 'wood',
  });
  buildingRoots.push(cabin3.group);
  buildingCullEntries.push(
    { obj: cabin3.group, x: -36, z: -34 },
    { obj: cabin3.doorPivot, x: -36, z: -34 },
  );
  buildingAnchors.push({
    id: 'door_village_3',
    manifestAssetId: 'env_town_house',
    group: cabin3.group,
    targetHeightMeters: 6.2,
    footprintWidth: 5.5,
    footprintDepth: 5.0,
    preserveObjects: [cabin3.doorPivot],
  });

  // Village wooden fence posts & cover crates (batched into 1 draw call)
  const fenceGroup = new THREE.Group();
  const fenceMat = new THREE.MeshStandardMaterial({ map: textures.woodAlbedo, color: 0xffffff, roughness: 0.9 });
  for (let i = 0; i < 6; i++) {
    const fx = -52 + i * 3.8;
    const fz = -20;
    const fy = groundHeightAt(fx, fz);
    const post = new THREE.Mesh(getSharedBoxGeometry(0.18, 1.25, 0.18), fenceMat);
    post.position.set(fx, fy + 0.62, fz);
    fenceGroup.add(post);
    if (i < 5) {
      const rail = new THREE.Mesh(getSharedBoxGeometry(3.8, 0.14, 0.1), fenceMat);
      rail.position.set(fx + 1.9, fy + 0.85, fz);
      fenceGroup.add(rail);
    }
  }
  mergeStaticGroupByMaterial(fenceGroup);
  scene.add(fenceGroup);

  // 6. MISTFALL RIVER WOODEN BRIDGE WITH SOLID DECK, APPROACH RAMPS & SUPPORT PILINGS (batched!)
  const bridgeZ = MISTFALL_BRIDGE_DECK.centerZ;
  const bridgeCenterX = MISTFALL_BRIDGE_DECK.centerX;
  const bridgeGroup = new THREE.Group();
  const bridgeMat = new THREE.MeshStandardMaterial({
    map: textures.woodAlbedo,
    bumpMap: textures.woodBump,
    bumpScale: 0.05,
    color: 0xffffff,
    roughness: 0.86,
  });
  const bridgeDeck = new THREE.Mesh(getSharedBoxGeometry(20.5, 0.38, 4.6), bridgeMat);
  bridgeDeck.position.set(bridgeCenterX, WATER_LEVEL + 1.05, bridgeZ);
  bridgeDeck.receiveShadow = true;
  bridgeDeck.castShadow = true;
  bridgeGroup.add(bridgeDeck);

  // Smooth wooden approach ramps matching MISTFALL_BRIDGE_DECK.approachLen at both bridge ends
  for (const side of [-1, 1] as const) {
    const edgeX = bridgeCenterX + side * MISTFALL_BRIDGE_DECK.halfWidth;
    const bankX = edgeX + side * MISTFALL_BRIDGE_DECK.approachLen;
    const bankY = groundHeightAt(bankX, bridgeZ);
    const deckY = MISTFALL_BRIDGE_DECK.deckTopY;
    const dy = deckY - bankY;
    const rampLen = Math.hypot(MISTFALL_BRIDGE_DECK.approachLen, dy);
    const rampMesh = new THREE.Mesh(getSharedBoxGeometry(rampLen, 0.24, 4.55), bridgeMat);
    rampMesh.position.set((edgeX + bankX) * 0.5, (deckY + bankY) * 0.5 - 0.12, bridgeZ);
    rampMesh.rotation.z = side === -1 ? Math.atan2(dy, MISTFALL_BRIDGE_DECK.approachLen) : -Math.atan2(dy, MISTFALL_BRIDGE_DECK.approachLen);
    rampMesh.receiveShadow = true;
    bridgeGroup.add(rampMesh);
  }

  for (const bz of [-2.15, 2.15]) {
    const rail = new THREE.Mesh(getSharedBoxGeometry(20.5, 0.16, 0.16), bridgeMat);
    rail.position.set(bridgeCenterX, WATER_LEVEL + 2.0, bridgeZ + bz);
    bridgeGroup.add(rail);
    for (const bx of [-8.5, -4.2, 0, 4.2, 8.5]) {
      const piling = new THREE.Mesh(getSharedSculptedShaftGeometry(0.18, 0.22, 4.2, 8, false, 0, Math.PI * 2, 1.03), logMat);
      piling.position.set(bridgeCenterX + bx, WATER_LEVEL + 0.2, bridgeZ + bz);
      bridgeGroup.add(piling);
    }
  }
  mergeStaticGroupByMaterial(bridgeGroup);
  scene.add(bridgeGroup);

  // 7. INDUSTRIAL FUEL DEPOT K-7 (around 56, 18)
  const indY = groundHeightAt(56, 18);
  const tankMat = new THREE.MeshStandardMaterial({
    map: textures.concreteAlbedo,
    bumpMap: textures.concreteBump,
    bumpScale: 0.04,
    color: 0xb2bcc2,
    roughness: 0.42,
    metalness: 0.55,
  });
  const hazardMat = new THREE.MeshStandardMaterial({ color: 0xe6ac2e, roughness: 0.45, metalness: 0.2 });
  for (let i = 0; i < 2; i++) {
    const silo = new THREE.Mesh(getSharedSculptedShaftGeometry(3.2, 3.2, 6.4, 18, false, 0, Math.PI * 2, 1.02), tankMat);
    silo.position.set(52 + i * 8, indY + 3.2, 13);
    silo.castShadow = true;
    scene.add(silo);
    const band = new THREE.Mesh(getSharedSculptedShaftGeometry(3.26, 3.26, 0.55, 18, false, 0, Math.PI * 2, 1.02), hazardMat);
    band.position.set(52 + i * 8, indY + 5.2, 13);
    scene.add(band);
    colliders.push({
      minX: 52 + i * 8 - 3.3,
      maxX: 52 + i * 8 + 3.3,
      minZ: 13 - 3.3,
      maxZ: 13 + 3.3,
      maxY: indY + 6.4,
    });
  }
  // Overhead steel pipeline joining the silos
  const pipe = new THREE.Mesh(getSharedSculptedShaftGeometry(0.28, 0.28, 8.2, 10, false, 0, Math.PI * 2, 1.01), ironMat);
  pipe.rotation.z = Math.PI / 2;
  pipe.position.set(56, indY + 5.8, 13);
  scene.add(pipe);

  // Climbable Industrial Watchtower at (60, 24) (batched into 1 draw call!)
  const towerX = 60;
  const towerZ = 24;
  const towerY = groundHeightAt(towerX, towerZ);
  const towerSteel = new THREE.MeshStandardMaterial({ color: 0x353c42, roughness: 0.46, metalness: 0.68 });
  const towerGroup = new THREE.Group();
  const deck = new THREE.Mesh(getSharedBoxGeometry(4.4, 0.28, 4.4), towerSteel);
  deck.position.set(towerX, towerY + 4.8, towerZ);
  deck.castShadow = true;
  towerGroup.add(deck);
  for (const [lx, lz] of [
    [-1.95, -1.95],
    [1.95, -1.95],
    [-1.95, 1.95],
    [1.95, 1.95],
  ]) {
    const leg = new THREE.Mesh(getSharedBoxGeometry(0.24, 5.8, 0.24), towerSteel);
    leg.position.set(towerX + lx, towerY + 2.9, towerZ + lz);
    towerGroup.add(leg);
  }
  for (let r = 0; r < 10; r++) {
    const rung = new THREE.Mesh(getSharedBoxGeometry(0.68, 0.06, 0.06), towerSteel);
    rung.position.set(towerX, towerY + 0.45 + r * 0.45, towerZ + 2.2);
    towerGroup.add(rung);
  }
  mergeStaticGroupByMaterial(towerGroup);
  scene.add(towerGroup);
  ladderSpots.push({
    id: 'ladder_depot',
    base: new THREE.Vector3(towerX, towerY, towerZ + 2.45),
    topY: towerY + 5.05,
  });

  // 5th Architectural Landmark: Fuel Depot Command Hall -> env_cinema_hall (cinema_building.glb)
  const depotHall = buildEnterableBuilding(scene, textures, colliders, doors, {
    id: 'door_depot_hall',
    label: 'Fuel Depot Command Hall',
    x: 48,
    z: 26,
    width: 8.5,
    depth: 7.0,
    height: 3.8,
    style: 'concrete',
  });
  buildingRoots.push(depotHall.group);
  buildingCullEntries.push(
    { obj: depotHall.group, x: 48, z: 26 },
    { obj: depotHall.doorPivot, x: 48, z: 26 },
  );
  buildingAnchors.push({
    id: 'door_depot_hall',
    manifestAssetId: 'env_cinema_hall',
    group: depotHall.group,
    targetHeightMeters: 7.4,
    footprintWidth: 8.5,
    footprintDepth: 7.0,
    preserveObjects: [depotHall.doorPivot],
  });

  // 8. FORTIFIED MILITARY OUTPOST ("Bastion Black" around -12, -76)
  const outY = groundHeightAt(-12, -76);
  const bastionHq = buildEnterableBuilding(scene, textures, colliders, doors, {
    id: 'door_bunker_hq',
    label: 'Bastion Command Bunker',
    x: -12,
    z: -80,
    width: 10.2,
    depth: 7.6,
    height: 3.9,
    style: 'concrete',
  });
  buildingRoots.push(bastionHq.group);
  buildingCullEntries.push(
    { obj: bastionHq.group, x: -12, z: -80 },
    { obj: bastionHq.doorPivot, x: -12, z: -80 },
  );
  buildingAnchors.push({
    id: 'door_bunker_hq',
    manifestAssetId: 'env_large_building',
    group: bastionHq.group,
    targetHeightMeters: 7.2,
    footprintWidth: 10.2,
    footprintDepth: 7.6,
    preserveObjects: [bastionHq.doorPivot],
  });

  // Towering Military Radar Mast (tall spawn-vista landmark)
  const radarTower = new THREE.Group();
  radarTower.position.set(-12, outY, -86);
  const mastBase = new THREE.Mesh(
    getSharedSculptedShaftGeometry(1.6, 2.8, 17.0, 4, false, 0, Math.PI * 2, 1.0),
    new THREE.MeshStandardMaterial({
      map: textures.concreteAlbedo,
      color: 0x7f8890,
      roughness: 0.65,
      metalness: 0.45,
    }),
  );
  mastBase.rotation.y = Math.PI / 4;
  mastBase.position.y = 8.5;
  mastBase.castShadow = true;
  radarTower.add(mastBase);

  const radarDeck = new THREE.Mesh(getSharedSculptedShaftGeometry(2.6, 2.2, 0.5, 10, false, 0, Math.PI * 2, 1.03), towerSteel);
  radarDeck.position.y = 16.9;
  radarTower.add(radarDeck);

  const beaconTop = new THREE.Mesh(
    getSharedSphereGeometry(0.48, 10, 10),
    new THREE.MeshStandardMaterial({
      color: 0xff4538,
      emissive: 0xff3b2d,
      emissiveIntensity: 1.45,
      roughness: 0.35,
    }),
  );
  beaconTop.position.y = 19.6;
  radarTower.add(beaconTop);

  const radarDish = new THREE.Group();
  radarDish.position.set(0, 17.8, 0);
  const dishBowl = new THREE.Mesh(
    getSharedSculptedShaftGeometry(3.6, 0.75, 0.95, 16, false, 0, Math.PI * 2, 0.85),
    new THREE.MeshStandardMaterial({ color: 0xcbd0d6, roughness: 0.32, metalness: 0.65 }),
  );
  dishBowl.rotation.x = Math.PI / 2.5;
  radarDish.add(dishBowl);
  radarTower.add(radarDish);
  scene.add(radarTower);
  buildingCullEntries.push({ obj: radarTower, x: -12, z: -86 });

  // Concrete Jersey Barriers & Stacked Sandbag Barricades around Outpost Perimeter
  const barrierMat = new THREE.MeshStandardMaterial({
    map: textures.concreteAlbedo,
    normalMap: textures.concreteNormal,
    normalScale: new THREE.Vector2(1.1, 1.1),
    roughnessMap: textures.concreteRoughness,
    color: 0xffffff,
    roughness: 0.82,
  });
  for (const [bx, bz, rot] of [
    [-22, -67, 0.25],
    [-4, -64, -0.15],
    [4, -71, -0.5],
  ]) {
    const by = groundHeightAt(bx, bz);
    // Tapered Jersey concrete base + top stacked sandbag crest
    const jerseyBase = new THREE.Mesh(getSharedBoxGeometry(4.8, 0.65, 0.82), barrierMat);
    jerseyBase.position.set(bx, by + 0.32, bz);
    jerseyBase.rotation.y = rot;
    applyMobileShadowPolicy(jerseyBase, 'prop', isMobileWorld);
    jerseyBase.receiveShadow = true;
    jerseyBase.matrixAutoUpdate = false;
    jerseyBase.updateMatrix();
    scene.add(jerseyBase);
    buildSandbagWall(bx, bz, rot, 6, 3);
  }
  // Bastion & Fuel Depot supply pallet crates
  buildMilitaryCrate(-16.5, outY, -73, 1.5, 0.85, 1.0, 0.35);
  buildMilitaryCrate(54.5, indY, 21.5, 1.6, 0.88, 1.05, -0.45);

  // Flush all collected sandbags across camp & outpost into ONE single InstancedMesh!
  if (sandbagMatrices.length > 0) {
    const sandbagsInstanced = new THREE.InstancedMesh(sandbagGeo, sandbagMat, sandbagMatrices.length);
    applyMobileShadowPolicy(sandbagsInstanced, 'prop', isMobileWorld);
    sandbagsInstanced.receiveShadow = true;
    for (let i = 0; i < sandbagMatrices.length; i++) {
      sandbagsInstanced.setMatrixAt(i, sandbagMatrices[i]);
    }
    sandbagsInstanced.computeBoundingSphere();
    sandbagsInstanced.matrixAutoUpdate = false;
    sandbagsInstanced.updateMatrix();
    scene.add(sandbagsInstanced);
  }

  // 9. SECRET MOUNTAIN CRYPT ("The Immortal Crypt" at -64, 44)
  const cryptY = groundHeightAt(-64, 44);
  const cryptGroup = new THREE.Group();
  cryptGroup.position.set(-64, cryptY, 44);
  const stoneCryptMat = applyMicroDetailPbrShader(
    new THREE.MeshStandardMaterial({
      map: textures.concreteAlbedo,
      bumpMap: textures.concreteBump,
      bumpScale: 0.08,
      color: 0x626a74,
      roughness: 0.84,
    }),
    { microScale: 3.6, microGrainStrength: 0.14, fresnelStrength: 0.18 },
  );
  for (const sx of [-2.4, 2.4]) {
    const pillar = new THREE.Mesh(getSharedSculptedShaftGeometry(0.55, 0.68, 4.6, 8, false, 0, Math.PI * 2, 1.04), stoneCryptMat);
    pillar.position.set(sx, 2.3, 0);
    applyMobileShadowPolicy(pillar, 'prop', isMobileWorld);
    pillar.matrixAutoUpdate = false;
    pillar.updateMatrix();
    cryptGroup.add(pillar);
  }
  const lintel = new THREE.Mesh(getSharedBoxGeometry(6.8, 0.95, 1.5), stoneCryptMat);
  lintel.position.set(0, 4.7, 0);
  cryptGroup.add(lintel);
  const altar = new THREE.Mesh(getSharedBoxGeometry(1.9, 1.05, 1.15), stoneCryptMat);
  altar.position.set(0, 0.52, -2.5);
  cryptGroup.add(altar);
  // HDRI IBL & emissive runes replace static crypt PointLight to keep real-time scene lights <= 3
  mergeStaticGroupByMaterial(cryptGroup);
  scene.add(cryptGroup);

  // 10. DESTRUCTIBLE EXPLOSIVE FUEL BARRELS
  const barrelPositions: Array<[string, number, number]> = [
    ['barrel_v1', -41, -28],
    ['barrel_v2', -49, -29],
    ['barrel_d1', 53, 19],
    ['barrel_d2', 57, 21],
    ['barrel_d3', 61, 16],
    ['barrel_o1', -17, -69],
    ['barrel_o2', -6, -71],
    ['barrel_o3', -11, -74],
  ];
  const redBarrelMat = getSharedStaticStandardMaterial('world:barrel_red', { color: 0xb82b24, roughness: 0.38, metalness: 0.5 });
  const stripeMat = getSharedStaticStandardMaterial('world:barrel_stripe', { color: 0xebb73d, roughness: 0.32, metalness: 0.35 });
  const barrelProto = new THREE.Group();
  const barrelCylProto = new THREE.Mesh(getSharedSculptedShaftGeometry(0.42, 0.42, 1.28, 14, false, 0, Math.PI * 2, 1.04), redBarrelMat);
  barrelCylProto.position.y = 0.64;
  barrelProto.add(barrelCylProto);
  const barrelBandProto = new THREE.Mesh(getSharedSculptedShaftGeometry(0.44, 0.44, 0.22, 14, false, 0, Math.PI * 2, 1.03), stripeMat);
  barrelBandProto.position.y = 0.72;
  barrelProto.add(barrelBandProto);
  const sharedBarrelMesh = mergeGroupToVertexColorMesh(barrelProto, undefined, undefined, undefined, false);
  const sharedBarrelGeo = sharedBarrelMesh?.geometry ?? getSharedSculptedShaftGeometry(0.42, 0.42, 1.28, 14, false, 0, Math.PI * 2, 1.04);
  sharedBarrelGeo.userData.sharedCached = true;
  const sharedBarrelMat = (sharedBarrelMesh?.material as THREE.Material | undefined) ?? redBarrelMat;
  for (const [bid, bx, bz] of barrelPositions) {
    const by = groundHeightAt(bx, bz);
    const bg = new THREE.Group();
    bg.position.set(bx, by, bz);
    const bMesh = new THREE.Mesh(sharedBarrelGeo, sharedBarrelMat);
    bg.add(bMesh);
    scene.add(bg);
    barrels.push({
      id: bid,
      mesh: bg,
      pos: new THREE.Vector3(bx, by + 0.64, bz),
      hp: 35,
      exploded: false,
    });
  }

  // 11. HIDDEN ECLIPSE INTEL COLLECTIBLES (all 3 share 1 merged geometry)
  const intelDefs: Array<[string, string, number, number]> = [
    ['intel_village', 'Eclipse Fragment I: Kravna Clinic Manifest', -54, -32],
    ['intel_depot', 'Eclipse Fragment II: Viktor’s Jammed Missile Log', 56, 18],
    ['intel_crypt', 'Eclipse Fragment III: Founder’s Immortal Seal', -64, 41.5],
  ];
  const intelMat = getSharedStaticStandardMaterial('world:intel_gold', {
    color: 0xedb848,
    emissive: 0xc2851a,
    emissiveIntensity: 0.9,
    roughness: 0.18,
    metalness: 0.88,
  });
  const intelProto = new THREE.Group();
  intelProto.add(new THREE.Mesh(new THREE.OctahedronGeometry(0.28, 0), intelMat));
  intelProto.add(new THREE.Mesh(getSharedTorusGeometry(0.4, 0.032, 6, 20), intelMat));
  const mergedIntelList = mergeStaticGroupByMaterial(intelProto);
  const sharedIntelGeo = mergedIntelList[0]?.geometry ?? getSharedTorusGeometry(0.4, 0.032, 6, 20);
  sharedIntelGeo.userData.sharedCached = true;
  for (const [iid, title, ix, iz] of intelDefs) {
    const iy = groundHeightAt(ix, iz);
    const ig = new THREE.Group();
    ig.position.set(ix, iy + 0.95, iz);
    ig.add(new THREE.Mesh(sharedIntelGeo, intelMat));
    scene.add(ig);
    intelItems.push({
      id: iid,
      title,
      mesh: ig,
      pos: new THREE.Vector3(ix, iy + 0.95, iz),
      collected: false,
    });
  }

  // 12. STRICTLY MILITARY VEHICLES (Centerpiece AAA Tactical Helicopter at Ridge Helipad)
  const jeep = buildMilitaryVehicleModel(textures, 'veh_jeep', 'jeep', 10.5, 4.5, -0.6);
  const truck = buildMilitaryVehicleModel(textures, 'veh_truck', 'truck', -26, -68, 0.35);
  const boat = buildMilitaryVehicleModel(textures, 'veh_boat', 'boat', riverCenterX(-26), -26, 0);
  const tacticalHeli = buildTacticalHelicopterModel(textures, 'veh_heli', 48, -64, -2.2);
  vehicles.push(jeep, truck, boat, tacticalHeli);
  vehicles.forEach((v) => scene.add(v.root));

  // Helipad concrete pads (Ridge Helipad at 48,-64 + Ashen Clearing Safe Camp Helipad at 10,-8) with painted H markings & corner beacon lights
  const helipadMat = applyMicroDetailPbrShader(
    new THREE.MeshStandardMaterial({ map: textures.concreteAlbedo, color: 0xffffff, roughness: 0.78 }),
    { microScale: 4.2, microGrainStrength: 0.13, fresnelStrength: 0.12 },
  );
  const hPaintMat = new THREE.MeshBasicMaterial({ color: 0xe6b43c, side: THREE.DoubleSide });
  const beaconMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
  const helipadBatchGroup = new THREE.Group();
  helipadBatchGroup.name = 'helipad_and_checkpoints_batch';
  for (const [hx, hz, padRadius] of [
    [48, -64, 6.8],
    [10, -8, 4.6],
  ] as const) {
    const py = groundHeightAt(hx, hz);
    const helipad = new THREE.Mesh(
      getSharedSculptedShaftGeometry(padRadius, padRadius + 0.3, 0.24, 24, false, 0, Math.PI * 2, 1.01),
      helipadMat,
    );
    helipad.position.set(hx, py + 0.08, hz);
    helipad.receiveShadow = true;
    helipadBatchGroup.add(helipad);
    const hRing = new THREE.Mesh(
      getSharedRingGeometry(padRadius * 0.7, padRadius * 0.78, 28),
      hPaintMat,
    );
    hRing.rotation.x = -Math.PI / 2;
    hRing.position.set(hx, py + 0.21, hz);
    helipadBatchGroup.add(hRing);
    // Painted 'H' bars inside the ring
    const hSpan = padRadius * 0.42;
    for (const barX of [-hSpan * 0.55, hSpan * 0.55]) {
      const vBar = new THREE.Mesh(getSharedBoxGeometry(0.36, 0.02, hSpan * 1.4), hPaintMat);
      vBar.position.set(hx + barX, py + 0.21, hz);
      helipadBatchGroup.add(vBar);
    }
    const cBar = new THREE.Mesh(getSharedBoxGeometry(hSpan * 1.1, 0.02, 0.36), hPaintMat);
    cBar.position.set(hx, py + 0.21, hz);
    helipadBatchGroup.add(cBar);
    // 4 Corner Perimeter Helipad Beacons
    for (const [bx, bz] of [
      [-padRadius * 0.74, -padRadius * 0.74],
      [padRadius * 0.74, -padRadius * 0.74],
      [-padRadius * 0.74, padRadius * 0.74],
      [padRadius * 0.74, padRadius * 0.74],
    ]) {
      const beacon = new THREE.Mesh(getSharedSculptedShaftGeometry(0.12, 0.16, 0.28, 8, false, 0, Math.PI * 2, 1.05), beaconMat);
      beacon.position.set(hx + bx, py + 0.24, hz + bz);
      helipadBatchGroup.add(beacon);
    }
  }
  mergeStaticGroupByMaterial(helipadBatchGroup);
  scene.add(helipadBatchGroup);

  // Checkpoint Alpha (-18, -12) & Checkpoint Bravo (24, 12) Roadblock Boom Barriers, Barbed-Wire Posts & Road Signposts
  for (const [cx, cz, cRot] of [
    [-18, -12, 0.48],
    [24, 12, -0.52],
  ] as const) {
    const cy = groundHeightAt(cx, cz);
    const cpGroup = new THREE.Group();
    cpGroup.position.set(cx, cy, cz);
    cpGroup.rotation.y = cRot;
    const pivotPost = new THREE.Mesh(getSharedBoxGeometry(0.38, 1.35, 0.38), towerSteel);
    pivotPost.position.set(-2.1, 0.68, 0);
    cpGroup.add(pivotPost);
    const boomBar = new THREE.Mesh(getSharedSculptedShaftGeometry(0.065, 0.065, 4.4, 8, false, 0, Math.PI * 2, 1.01), hazardMat);
    boomBar.rotation.z = Math.PI / 2 - 0.12;
    boomBar.position.set(0.1, 1.22, 0);
    cpGroup.add(boomBar);
    // Barbed-wire perimeter posts flanking the checkpoint
    for (const px of [-3.6, -2.7, 2.7, 3.6]) {
      const bPost = new THREE.Mesh(getSharedSculptedShaftGeometry(0.06, 0.07, 1.55, 6, false, 0, Math.PI * 2, 1.02), ironMat);
      bPost.position.set(px, 0.76, -0.6);
      bPost.rotation.x = -0.14;
      cpGroup.add(bPost);
    }
    const wireStrand = new THREE.Mesh(getSharedSculptedShaftGeometry(0.02, 0.02, 7.2, 6, false, 0, Math.PI * 2, 1.0), ironMat);
    wireStrand.rotation.z = Math.PI / 2;
    wireStrand.position.set(0, 1.35, -0.68);
    cpGroup.add(wireStrand);
    // Curbed road shoulders & directional signpost
    for (const sz of [-1.85, 1.85]) {
      const curb = new THREE.Mesh(getSharedBoxGeometry(4.2, 0.18, 0.28), barrierMat);
      curb.position.set(0, 0.09, sz);
      cpGroup.add(curb);
    }
    const signPost = new THREE.Mesh(getSharedSculptedShaftGeometry(0.05, 0.06, 2.1, 6, false, 0, Math.PI * 2, 1.02), logMat);
    signPost.position.set(-2.6, 1.05, 1.4);
    cpGroup.add(signPost);
    const signBoard = new THREE.Mesh(getSharedBoxGeometry(1.15, 0.34, 0.08), crateMat);
    signBoard.position.set(-2.35, 1.85, 1.4);
    cpGroup.add(signBoard);
    bakeLimbSubtreeToSingleMesh(cpGroup, undefined, { castShadow: false, name: 'checkpoint_batch', metallic: false });
    scene.add(cpGroup);
    buildingCullEntries.push({ obj: cpGroup, x: cx, z: cz });
  }

  // Watchtower Floodlight Assembly on Watchtower Ridge (60, 24)
  const floodLamp = new THREE.Mesh(
    getSharedSculptedShaftGeometry(0.24, 0.16, 0.32, 10, false, 0, Math.PI * 2, 1.05),
    new THREE.MeshStandardMaterial({
      color: 0xfff1b8,
      emissive: 0xffe494,
      emissiveIntensity: 1.35,
      roughness: 0.4,
    }),
  );
  floodLamp.rotation.x = Math.PI / 3;
  floodLamp.position.set(towerX - 1.75, towerY + 5.45, towerZ - 1.75);
  scene.add(floodLamp);

  // 13. LIVING WORLD WILDLIFE (Contoured Forest Deer + Soaring Mountain Eagles — shared cached geometries)
  const deerMat = getSharedStaticStandardMaterial('world:deer', { color: 0x7d5d3d, roughness: 0.88 });
  const antlerMat = getSharedStaticStandardMaterial('world:antler', { color: 0xc2b296, roughness: 0.78 });
  const deerProto = new THREE.Group();
  const dBody = new THREE.Mesh(getSharedCapsuleGeometry(0.22, 0.62, 6, 10), deerMat);
  dBody.rotation.x = Math.PI / 2;
  dBody.position.y = 0.88;
  deerProto.add(dBody);
  const dNeck = new THREE.Mesh(getSharedCapsuleGeometry(0.095, 0.34, 6, 8), deerMat);
  dNeck.position.set(0, 1.2, -0.42);
  dNeck.rotation.x = 0.34;
  deerProto.add(dNeck);
  const dHead = new THREE.Mesh(getSharedSphereGeometry(0.12, 8, 8), deerMat);
  dHead.scale.set(0.85, 0.82, 1.45);
  dHead.position.set(0, 1.44, -0.56);
  deerProto.add(dHead);
  for (const ax of [-0.07, 0.07]) {
    const antler = new THREE.Mesh(getSharedSculptedShaftGeometry(0.012, 0.018, 0.28, 5, false, 0, Math.PI * 2, 1.04), antlerMat);
    antler.position.set(ax, 1.62, -0.52);
    antler.rotation.z = ax < 0 ? 0.35 : -0.35;
    deerProto.add(antler);
  }
  for (const [lx, lz] of [
    [-0.14, -0.34],
    [0.14, -0.34],
    [-0.14, 0.34],
    [0.14, 0.34],
  ]) {
    const leg = new THREE.Mesh(getSharedSculptedShaftGeometry(0.036, 0.028, 0.76, 6, false, 0, Math.PI * 2, 1.03), deerMat);
    leg.position.set(lx, 0.38, lz);
    deerProto.add(leg);
  }
  const sharedDeerMerged = mergeGroupToVertexColorMesh(deerProto);
  const sharedDeerGeo = sharedDeerMerged?.geometry ?? getSharedCapsuleGeometry(0.22, 0.62, 6, 10);
  sharedDeerGeo.userData.sharedCached = true;
  const sharedDeerMat = (sharedDeerMerged?.material as THREE.Material | undefined) ?? deerMat;
  for (let i = 0; i < 4; i++) {
    const dg = new THREE.Group();
    dg.add(new THREE.Mesh(sharedDeerGeo, sharedDeerMat));
    const cx = -18 + i * 22;
    const cz = 26 - (i % 2) * 44;
    dg.position.set(cx, groundHeightAt(cx, cz), cz);
    scene.add(dg);
    wildlife.push({
      mesh: dg,
      type: 'deer',
      pos: dg.position.clone(),
      angle: i * 1.4,
      speed: 0.22,
      orbitCenter: new THREE.Vector3(cx, 0, cz),
      orbitRadius: 9 + i * 2,
      phase: i * 1.1,
    });
  }

  const birdMat = getSharedStaticStandardMaterial('world:bird', { color: 0x20252b, roughness: 0.7 });
  const birdCoreGeo = getSharedConeGeometry(0.11, 0.56, 6);
  const birdWingGeo = getSharedBoxGeometry(0.82, 0.035, 0.24);
  for (let i = 0; i < 3; i++) {
    const bg = new THREE.Group();
    const bCore = new THREE.Mesh(birdCoreGeo, birdMat);
    bCore.rotation.x = Math.PI / 2;
    bg.add(bCore);
    const wingL = new THREE.Mesh(birdWingGeo, birdMat);
    wingL.position.x = -0.4;
    bg.add(wingL);
    const wingR = new THREE.Mesh(birdWingGeo, birdMat);
    wingR.position.x = 0.4;
    bg.add(wingR);
    bg.position.set(0, 19 + (i % 3) * 4, -20);
    scene.add(bg);
    wildlife.push({
      mesh: bg,
      type: 'bird',
      pos: bg.position.clone(),
      angle: (i / 3) * Math.PI * 2,
      speed: 0.36 + (i % 3) * 0.07,
      orbitCenter: new THREE.Vector3(-8, 21 + (i % 3) * 4, -26),
      orbitRadius: 28 + i * 7,
      wingL,
      wingR,
      phase: i * 0.9,
    });
  }

  // 14. CROSS-WORLD STATIC MESH BATCHING (collapses all static buildings, camp props, bridge, fences,
  // watchtowers, silos, radar base, and crypt into shared material / vertex-color draw calls)
  const dynamicWorldRoots = new Set<THREE.Object3D>([
    skyDome,
    terrainMesh,
    waterMesh,
    alpineTerrain.mistGroup,
    alpineTerrain.godRayGroup,
    reflectiveWater.foamGroup,
    reflectiveWater.causticsMesh,
    reflectiveWater.bubblesPoints,
    campfireFlame,
    radarDish,
  ]);
  for (const d of doors) dynamicWorldRoots.add(d.pivot);
  for (const br of buildingRoots) dynamicWorldRoots.add(br);
  for (const b of barrels) dynamicWorldRoots.add(b.mesh);
  for (const it of intelItems) dynamicWorldRoots.add(it.mesh);
  for (const v of vehicles) dynamicWorldRoots.add(v.root);
  for (const w of wildlife) dynamicWorldRoots.add(w.mesh);
  const mergedStaticGroupsCount = mergeStaticWorldByMaterial(scene, dynamicWorldRoots, isMobileWorld);
  // Enforce strict mobile shadow-caster budget (<= 14 total dynamic + landmark shadow casters on mobile)
  if (isMobileWorld) {
    let mobileShadowCasters = 0;
    const MAX_MOBILE_SHADOW_CASTERS = 14;
    scene.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh && obj.castShadow) {
        if (mobileShadowCasters < MAX_MOBILE_SHADOW_CASTERS) {
          mobileShadowCasters++;
        } else {
          obj.castShadow = false;
        }
      }
    });
    scene.userData.mobileShadowCasters = mobileShadowCasters;
  }
  scene.userData.mergedStaticGroupsCount = mergedStaticGroupsCount;

  const reflectionSkipObjects: THREE.Object3D[] = [
    ...grassChunks.map((c) => c.mesh),
    ...shrubChunks.map((c) => c.mesh),
    alpineTerrain.mistGroup,
    alpineTerrain.godRayGroup,
    campfireFlame,
  ];
  reflectiveWater.setReflectionSkipObjects?.(reflectionSkipObjects);

  // Track decorative distant prop meshes for CPU & GPU Enhancer distance culling (> 42m)
  if (!isMobileWorld) {
    for (const r of rockChunks) {
      r.mesh.computeBoundingSphere();
      smallPropObjects.push({
        obj: r.mesh,
        pos: r.mesh.boundingSphere ? r.mesh.boundingSphere.center.clone() : new THREE.Vector3(),
      });
    }
    for (const s of shrubChunks) {
      s.mesh.computeBoundingSphere();
      smallPropObjects.push({
        obj: s.mesh,
        pos: s.mesh.boundingSphere ? s.mesh.boundingSphere.center.clone() : new THREE.Vector3(),
      });
    }
  }

  return {
    skyDome,
    skyUniforms,
    terrainMesh,
    waterMesh,
    waterMat,
    waterUniforms,
    waterNormalTex: textures.waterNormal,
    foliageUniforms,
    treeTrunks,
    treeFoliageLower,
    treeFoliageMid,
    treeFoliageUpper,
    treeTrunkChunks,
    treeCanopyChunks,
    shrubChunks,
    grassChunks,
    rockChunks,
    smallPropObjects,
    buildingCullEntries,
    shrubsMesh,
    shrubMaxCount,
    grassMesh,
    grassMaxCount,
    setFoliageDensity,
    foliageMat,
    shrubMat,
    radarDish,
    campfireLight: null,
    cryptGlow: null,
    campfireFlame,
    doors,
    barrels,
    intelItems,
    vehicles,
    wildlife,
    colliders,
    bridgeDecks: [MISTFALL_BRIDGE_DECK],
    ladderSpots,
    interactables,
    alpineTerrain,
    reflectiveWater,
    tacticalHeli,
    reflectionSkipObjects,
    buildingAnchors,
    pbrTargets: {
      terrainMaterials: [alpineTerrain.terrainMat],
      rockMaterials: [rockMat, stoneCryptMat],
      roadMaterials: [trailRoadMat, helipadMat],
      barkMaterials: [trunkMat, logMat],
      geometriesNeedingUv2: [alpineTerrain.terrainMesh.geometry, rockGeo, trunkGeo],
    },
  };
}

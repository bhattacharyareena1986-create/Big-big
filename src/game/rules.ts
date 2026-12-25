import {
  CustomizationState,
  DifficultyLevel,
  EndingId,
  GameSettings,
  GraphicsQualityPreset,
  SaveSlotData,
  SquadMemberState,
} from './types';
import type { GraphicsPresetRuntimeConfig } from './shaders';

export const WORLD_PLAYABLE_RADIUS = 115;
export const WATER_LEVEL = -1.15;

/**
 * Deterministic river centerline X as a function of Z.
 * Curves naturally through the eastern/northern valley around (24, -36).
 */
export function riverCenterX(z: number): number {
  return 24 + Math.sin(z * 0.035) * 14 + Math.cos(z * 0.018) * 6;
}

/**
 * Distance from (x, z) to the Mistfall River channel.
 */
export function riverDistance(x: number, z: number): number {
  const cx = riverCenterX(z);
  return Math.abs(x - cx);
}

const TERRAIN_CACHE_HALF_EXTENT = 160;
const TERRAIN_CACHE_STEP = 1.0;
const TERRAIN_CACHE_GRID_SIZE = (TERRAIN_CACHE_HALF_EXTENT * 2) / TERRAIN_CACHE_STEP + 1;
let terrainHeightGridCache: Float32Array | null = null;

/**
 * Exact analytical terrain elevation formula for any (x, z) world coordinate.
 */
export function computeExactGroundHeightAt(x: number, z: number): number {
  const distFromCenter = Math.hypot(x, z);

  // Base undulating highland terrain
  let h =
    Math.sin(x * 0.042) * Math.cos(z * 0.038) * 2.6 +
    Math.sin(x * 0.095 + 1.1) * Math.sin(z * 0.088 - 0.6) * 0.85 +
    Math.cos((x + z) * 0.025) * 1.4;

  // River bed carving (only carved along the eastern/northern valley corridor)
  const rDist = riverDistance(x, z);
  const riverWidth = 8.2;
  if (rDist < riverWidth + 9) {
    const t = Math.max(0, Math.min(1, (rDist - riverWidth * 0.45) / (riverWidth * 0.55 + 9)));
    const smooth = t * t * (3 - 2 * t);
    const bedDepth = -2.45;
    h = bedDepth * (1 - smooth) + h * smooth;
  }

  // Smooth plateau flattening helper for key settlements/landmarks
  const flattenTo = (px: number, pz: number, innerR: number, outerR: number, targetH: number) => {
    const d = Math.hypot(x - px, z - pz);
    if (d < outerR) {
      const t = Math.max(0, Math.min(1, (d - innerR) / Math.max(0.01, outerR - innerR)));
      const smooth = t * t * (3 - 2 * t);
      h = targetH * (1 - smooth) + h * smooth;
    }
  };

  // Safe Camp (Ashen Clearing) at origin
  flattenTo(0, 0, 14, 24, 0.25);
  // Abandoned Village (Kravna Hollow)
  flattenTo(-46, -28, 16, 26, 0.9);
  // Industrial Fuel Depot K-7
  flattenTo(56, 18, 15, 25, 0.7);
  // Military Outpost (Bastion Black) slightly elevated stronghold
  flattenTo(-12, -76, 18, 30, 2.4);
  // Mountain Ridge Helipad
  flattenTo(48, -64, 11, 20, 3.2);
  // Hidden Crypt Clearing
  flattenTo(-64, 44, 10, 20, 1.8);

  // Multi-octave ridged multifractal alpine mountain peaks outside playable radius (never a floating wall!)
  if (distFromCenter > WORLD_PLAYABLE_RADIUS - 16) {
    const rimT = (distFromCenter - (WORLD_PLAYABLE_RADIUS - 16)) / 40;
    const angle = Math.atan2(z, x);
    // 4-octave ridged multifractal: sharp jagged alpine ridges & granite crags
    const oct1 = 1 - Math.abs(Math.sin(x * 0.024 + z * 0.019) * Math.cos(z * 0.022 - x * 0.015));
    const oct2 = 1 - Math.abs(Math.sin(x * 0.055 - z * 0.048 + 1.4));
    const oct3 = 1 - Math.abs(Math.cos((x + z) * 0.095 - 0.7));
    const oct4 = 1 - Math.abs(Math.sin((x - z) * 0.17 + angle * 3.0));
    const ridged = oct1 * oct1 * 0.52 + oct2 * oct2 * 0.26 + oct3 * 0.14 + oct4 * 0.08;
    const massif = 0.78 + 0.36 * Math.sin(angle * 5.0 + 0.4) + 0.22 * Math.cos(angle * 11.0 - 0.8);
    h += Math.pow(Math.max(0, rimT), 1.52) * 34 * massif * (0.62 + ridged * 0.85);
  }

  return h;
}

function getOrBuildTerrainHeightGrid(): Float32Array {
  if (terrainHeightGridCache) return terrainHeightGridCache;
  const n = TERRAIN_CACHE_GRID_SIZE;
  const grid = new Float32Array(n * n);
  for (let iz = 0; iz < n; iz++) {
    const z = -TERRAIN_CACHE_HALF_EXTENT + iz * TERRAIN_CACHE_STEP;
    const rowOffset = iz * n;
    for (let ix = 0; ix < n; ix++) {
      const x = -TERRAIN_CACHE_HALF_EXTENT + ix * TERRAIN_CACHE_STEP;
      grid[rowOffset + ix] = computeExactGroundHeightAt(x, z);
    }
  }
  terrainHeightGridCache = grid;
  return grid;
}

/**
 * Deterministic continuous terrain elevation for the entire open world.
 * Uses a precomputed bilinear Float32Array height cache inside playable bounds (O(1), zero trig)
 * and falls back seamlessly to exact analytical evaluation outside cached bounds.
 */
export function groundHeightAt(x: number, z: number): number {
  if (
    x <= -TERRAIN_CACHE_HALF_EXTENT ||
    x >= TERRAIN_CACHE_HALF_EXTENT ||
    z <= -TERRAIN_CACHE_HALF_EXTENT ||
    z >= TERRAIN_CACHE_HALF_EXTENT ||
    !Number.isFinite(x) ||
    !Number.isFinite(z)
  ) {
    return computeExactGroundHeightAt(x, z);
  }

  const grid = getOrBuildTerrainHeightGrid();
  const n = TERRAIN_CACHE_GRID_SIZE;
  const gx = (x + TERRAIN_CACHE_HALF_EXTENT) / TERRAIN_CACHE_STEP;
  const gz = (z + TERRAIN_CACHE_HALF_EXTENT) / TERRAIN_CACHE_STEP;
  const ix = Math.min(n - 2, Math.max(0, gx | 0));
  const iz = Math.min(n - 2, Math.max(0, gz | 0));
  const tx = gx - ix;
  const tz = gz - iz;

  const idx00 = iz * n + ix;
  const h00 = grid[idx00];
  const h10 = grid[idx00 + 1];
  const h01 = grid[idx00 + n];
  const h11 = grid[idx00 + n + 1];

  const hx0 = h00 + (h10 - h00) * tx;
  const hx1 = h01 + (h11 - h01) * tx;
  return hx0 + (hx1 - hx0) * tz;
}

/**
 * Returns true if (x, z) is submerged in Mistfall River or its cove.
 */
export function isWaterAt(x: number, z: number): boolean {
  return groundHeightAt(x, z) < WATER_LEVEL - 0.15;
}

export interface DifficultyParams {
  enemyHpMul: number;
  enemyDamageMul: number;
  enemyFireRateMul: number;
  detectionRangeMul: number;
  playerRegenRate: number;
  aimAssistAngleRad: number;
}

export function computeDifficultyParams(level: DifficultyLevel): DifficultyParams {
  switch (level) {
    case 'recruit':
      return {
        enemyHpMul: 0.75,
        enemyDamageMul: 0.65,
        enemyFireRateMul: 0.75,
        detectionRangeMul: 0.8,
        playerRegenRate: 9.0,
        aimAssistAngleRad: 0.11,
      };
    case 'normal':
      return {
        enemyHpMul: 1.0,
        enemyDamageMul: 1.0,
        enemyFireRateMul: 1.0,
        detectionRangeMul: 1.0,
        playerRegenRate: 5.5,
        aimAssistAngleRad: 0.075,
      };
    case 'veteran':
      return {
        enemyHpMul: 1.3,
        enemyDamageMul: 1.4,
        enemyFireRateMul: 1.25,
        detectionRangeMul: 1.2,
        playerRegenRate: 3.0,
        aimAssistAngleRad: 0.04,
      };
    case 'realistic':
      return {
        enemyHpMul: 1.5,
        enemyDamageMul: 1.9,
        enemyFireRateMul: 1.45,
        detectionRangeMul: 1.4,
        playerRegenRate: 1.0,
        aimAssistAngleRad: 0.0,
      };
  }
}

export interface LifeLossResult {
  livesRemaining: number;
  missionFailed: boolean;
  respawnHp: number;
}

/**
 * 3-lives mission rule: losing a life respawns at latest checkpoint with full HP;
 * losing the final life triggers Mission Failed.
 */
export function applyLifeLoss(currentLives: number, maxHp: number): LifeLossResult {
  const nextLives = Math.max(0, Math.floor(currentLives) - 1);
  if (nextLives <= 0) {
    return {
      livesRemaining: 0,
      missionFailed: true,
      respawnHp: 0,
    };
  }
  return {
    livesRemaining: nextLives,
    missionFailed: false,
    respawnHp: maxHp,
  };
}

export interface KodaBondInfo {
  level: number;
  nextLevelXp: number;
  scoutRangeBonus: number;
  attackBonus: number;
}

export function computeBondInfo(bondXp: number): KodaBondInfo {
  const safeXp = Math.max(0, bondXp);
  const level = Math.min(10, 1 + Math.floor(safeXp / 40));
  return {
    level,
    nextLevelXp: level * 40,
    scoutRangeBonus: (level - 1) * 4,
    attackBonus: (level - 1) * 3,
  };
}

export interface EndingEvalInput {
  squad: Pick<SquadMemberState, 'id' | 'trust'>[];
  storyFlags: string[];
  intelFound: number;
  totalIntel: number;
  kodaBondLevel: number;
}

/**
 * Resolves which of the 4 endings is unlocked based on hidden clues, squad trust, and pivotal choices.
 */
export function evaluateEnding(input: EndingEvalInput): EndingId {
  const avgTrust =
    input.squad.length > 0
      ? input.squad.reduce((acc, s) => acc + s.trust, 0) / input.squad.length
      : 50;

  const hasAllIntel = input.intelFound >= input.totalIntel && input.totalIntel > 0;
  const choseSecret = input.storyFlags.includes('broadcast_eclipse_truth');
  const sparedViktor = input.storyFlags.includes('spared_viktor');
  const choseAshes = input.storyFlags.includes('chose_ashes');
  const condemnedViktor = input.storyFlags.includes('condemned_viktor');

  // Secret ending: discovered all 3 hidden Crypt intel clues AND broadcast truth (or high bond + all intel)
  if (hasAllIntel && (choseSecret || (sparedViktor && input.kodaBondLevel >= 3))) {
    return 'secret';
  }

  // Bad ending: ruthless choice or severely broken squad trust
  if (choseAshes || (condemnedViktor && avgTrust < 45) || avgTrust < 38) {
    return 'bad';
  }

  // Good ending: high trust and spared Viktor (or chose dawn with strong squad trust)
  if (avgTrust >= 65 && (sparedViktor || input.storyFlags.includes('chose_dawn'))) {
    return 'good';
  }

  // Alternative ending: lone sentinel
  return 'alternative';
}

export function formatCompassBearing(yawRad: number): { deg: number; label: string } {
  // In Three.js looking along -Z is North (0 deg), +X is East (90 deg)
  const rawDeg = ((-yawRad * 180) / Math.PI) % 360;
  const deg = Math.round((rawDeg + 360) % 360) % 360;
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  const idx = Math.round(deg / 45) % 8;
  return { deg, label: dirs[idx] };
}

export const CURRENT_SAVE_SCHEMA_VERSION = 2;

export function validateSaveSlot(raw: unknown): SaveSlotData | null {
  if (!raw || typeof raw !== 'object') return null;
  const s = raw as Partial<SaveSlotData>;
  if (
    typeof s.slotId !== 'string' ||
    typeof s.missionId !== 'string' ||
    typeof s.savedAt !== 'string' ||
    typeof s.hp !== 'number' ||
    typeof s.lives !== 'number' ||
    typeof s.credits !== 'number'
  ) {
    return null;
  }
  // Safe schema migration (v1 -> v2) preserving all existing campaign progress
  return {
    ...s,
    schemaVersion: CURRENT_SAVE_SCHEMA_VERSION,
    completedMissions: Array.isArray(s.completedMissions) ? s.completedMissions : [],
    storyFlags: Array.isArray(s.storyFlags) ? s.storyFlags : [],
    intelIds: Array.isArray(s.intelIds) ? s.intelIds : [],
    unlockedEndings: Array.isArray(s.unlockedEndings) ? s.unlockedEndings : [],
    kodaBondXp: typeof s.kodaBondXp === 'number' ? s.kodaBondXp : 25,
    kodaHunger: typeof s.kodaHunger === 'number' ? s.kodaHunger : 80,
  } as SaveSlotData;
}

export function clampToPlayableRadius(x: number, z: number): { x: number; z: number } {
  const maxR = WORLD_PLAYABLE_RADIUS - 4;
  const d = Math.hypot(x, z);
  if (d <= maxR) return { x, z };
  const s = maxR / d;
  return { x: x * s, z: z * s };
}

export interface WorldColliderBox {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  maxY: number;
  minY?: number;
}

const COLLIDER_HASH_CELL_SIZE = 12;

interface ColliderSpatialHash {
  colliderCount: number;
  globalMinX: number;
  globalMaxX: number;
  globalMinZ: number;
  globalMaxZ: number;
  cells: Map<number, number[]>;
  seenStamp: Uint32Array;
  stampCounter: number;
}

const colliderSpatialHashCache = new WeakMap<readonly WorldColliderBox[], ColliderSpatialHash>();

function packColliderCellKey(cx: number, cz: number): number {
  return (cx + 2048) * 4096 + (cz + 2048);
}

function getColliderSpatialHash(colliders: readonly WorldColliderBox[]): ColliderSpatialHash {
  const existing = colliderSpatialHashCache.get(colliders);
  if (existing && existing.colliderCount === colliders.length) {
    return existing;
  }

  const cells = new Map<number, number[]>();
  let globalMinX = Infinity;
  let globalMaxX = -Infinity;
  let globalMinZ = Infinity;
  let globalMaxZ = -Infinity;

  for (let i = 0; i < colliders.length; i++) {
    const c = colliders[i];
    if (c.minX < globalMinX) globalMinX = c.minX;
    if (c.maxX > globalMaxX) globalMaxX = c.maxX;
    if (c.minZ < globalMinZ) globalMinZ = c.minZ;
    if (c.maxZ > globalMaxZ) globalMaxZ = c.maxZ;

    const minCx = Math.floor((c.minX - 1e-4) / COLLIDER_HASH_CELL_SIZE);
    const maxCx = Math.floor((c.maxX + 1e-4) / COLLIDER_HASH_CELL_SIZE);
    const minCz = Math.floor((c.minZ - 1e-4) / COLLIDER_HASH_CELL_SIZE);
    const maxCz = Math.floor((c.maxZ + 1e-4) / COLLIDER_HASH_CELL_SIZE);

    for (let cz = minCz; cz <= maxCz; cz++) {
      for (let cx = minCx; cx <= maxCx; cx++) {
        const key = packColliderCellKey(cx, cz);
        let bucket = cells.get(key);
        if (!bucket) {
          bucket = [];
          cells.set(key, bucket);
        }
        bucket.push(i);
      }
    }
  }

  const built: ColliderSpatialHash = {
    colliderCount: colliders.length,
    globalMinX,
    globalMaxX,
    globalMinZ,
    globalMaxZ,
    cells,
    seenStamp: new Uint32Array(Math.max(1, colliders.length)),
    stampCounter: 0,
  };
  colliderSpatialHashCache.set(colliders, built);
  return built;
}

function testRayAgainstCollider(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  maxDist: number,
  c: WorldColliderBox,
): number | null {
  const eps = 1e-8;
  const minY = c.minY ?? -10;
  const maxY = c.maxY;

  let tMin = -Infinity;
  let tMax = maxDist;

  // X slab
  if (Math.abs(dx) < eps) {
    if (ox < c.minX || ox > c.maxX) return null;
  } else {
    const invX = 1 / dx;
    let t1 = (c.minX - ox) * invX;
    let t2 = (c.maxX - ox) * invX;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    if (t1 > tMin) tMin = t1;
    if (t2 < tMax) tMax = t2;
    if (tMin > tMax) return null;
  }

  // Y slab
  if (Math.abs(dy) < eps) {
    if (oy < minY || oy > maxY) return null;
  } else {
    const invY = 1 / dy;
    let t1 = (minY - oy) * invY;
    let t2 = (maxY - oy) * invY;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    if (t1 > tMin) tMin = t1;
    if (t2 < tMax) tMax = t2;
    if (tMin > tMax) return null;
  }

  // Z slab
  if (Math.abs(dz) < eps) {
    if (oz < c.minZ || oz > c.maxZ) return null;
  } else {
    const invZ = 1 / dz;
    let t1 = (c.minZ - oz) * invZ;
    let t2 = (c.maxZ - oz) * invZ;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    if (t1 > tMin) tMin = t1;
    if (t2 < tMax) tMax = t2;
    if (tMin > tMax) return null;
  }

  if (tMax < 0) return null;
  const hitT = tMin >= 0 ? tMin : 0.001;
  return hitT <= maxDist ? hitT : null;
}

/**
 * Zero-allocation 2D spatial hash lookup for nearby collider indices around (x, z).
 * Writes unique collider indices into `out` and returns the count written.
 */
export function queryColliderBoxesNearPoint(
  x: number,
  z: number,
  radius: number,
  colliders: readonly WorldColliderBox[],
  out: number[],
): number {
  out.length = 0;
  if (colliders.length === 0) return 0;

  if (colliders.length <= 16) {
    for (let i = 0; i < colliders.length; i++) {
      out.push(i);
    }
    return colliders.length;
  }

  const hash = getColliderSpatialHash(colliders);
  hash.stampCounter += 1;
  if (hash.stampCounter === 0xffffffff) {
    hash.seenStamp.fill(0);
    hash.stampCounter = 1;
  }
  const stamp = hash.stampCounter;

  const r = Math.max(0, radius) + 0.01;
  const minCx = Math.floor((x - r) / COLLIDER_HASH_CELL_SIZE);
  const maxCx = Math.floor((x + r) / COLLIDER_HASH_CELL_SIZE);
  const minCz = Math.floor((z - r) / COLLIDER_HASH_CELL_SIZE);
  const maxCz = Math.floor((z + r) / COLLIDER_HASH_CELL_SIZE);

  for (let cz = minCz; cz <= maxCz; cz++) {
    for (let cx = minCx; cx <= maxCx; cx++) {
      const bucket = hash.cells.get(packColliderCellKey(cx, cz));
      if (!bucket) continue;
      for (let k = 0; k < bucket.length; k++) {
        const idx = bucket[k];
        if (hash.seenStamp[idx] !== stamp) {
          hash.seenStamp[idx] = stamp;
          out.push(idx);
        }
      }
    }
  }
  return out.length;
}

/**
 * Zero-allocation slab-based AABB ray intersection against world wall colliders,
 * accelerated by a cached 2D DDA spatial hash grid when collider count > 16.
 * Returns the nearest blocking distance in [0, maxDist], or null if unobstructed.
 */
export function rayIntersectsColliderBoxes(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  maxDist: number,
  colliders: readonly WorldColliderBox[],
): number | null {
  if (colliders.length === 0 || maxDist < 0) return null;

  if (colliders.length <= 16) {
    let nearest: number | null = null;
    for (let i = 0; i < colliders.length; i++) {
      const hitT = testRayAgainstCollider(ox, oy, oz, dx, dy, dz, maxDist, colliders[i]);
      if (hitT !== null && (nearest === null || hitT < nearest)) {
        nearest = hitT;
      }
    }
    return nearest;
  }

  const hash = getColliderSpatialHash(colliders);
  const eps = 1e-8;

  // Clip ray [0, maxDist] against global XZ bounds of all colliders
  let tEnter = 0;
  let tExit = maxDist;

  if (Math.abs(dx) < eps) {
    if (ox < hash.globalMinX - 0.01 || ox > hash.globalMaxX + 0.01) return null;
  } else {
    const invX = 1 / dx;
    let tx1 = (hash.globalMinX - 0.01 - ox) * invX;
    let tx2 = (hash.globalMaxX + 0.01 - ox) * invX;
    if (tx1 > tx2) {
      const tmp = tx1;
      tx1 = tx2;
      tx2 = tmp;
    }
    if (tx1 > tEnter) tEnter = tx1;
    if (tx2 < tExit) tExit = tx2;
    if (tEnter > tExit) return null;
  }

  if (Math.abs(dz) < eps) {
    if (oz < hash.globalMinZ - 0.01 || oz > hash.globalMaxZ + 0.01) return null;
  } else {
    const invZ = 1 / dz;
    let tz1 = (hash.globalMinZ - 0.01 - oz) * invZ;
    let tz2 = (hash.globalMaxZ + 0.01 - oz) * invZ;
    if (tz1 > tz2) {
      const tmp = tz1;
      tz1 = tz2;
      tz2 = tmp;
    }
    if (tz1 > tEnter) tEnter = tz1;
    if (tz2 < tExit) tExit = tz2;
    if (tEnter > tExit) return null;
  }

  hash.stampCounter += 1;
  if (hash.stampCounter === 0xffffffff) {
    hash.seenStamp.fill(0);
    hash.stampCounter = 1;
  }
  const stamp = hash.stampCounter;

  const sx = ox + dx * tEnter;
  const sz = oz + dz * tEnter;
  let cx = Math.floor(sx / COLLIDER_HASH_CELL_SIZE);
  let cz = Math.floor(sz / COLLIDER_HASH_CELL_SIZE);

  const ex = ox + dx * tExit;
  const ez = oz + dz * tExit;
  const endCx = Math.floor(ex / COLLIDER_HASH_CELL_SIZE);
  const endCz = Math.floor(ez / COLLIDER_HASH_CELL_SIZE);

  const stepX = dx > eps ? 1 : dx < -eps ? -1 : 0;
  const stepZ = dz > eps ? 1 : dz < -eps ? -1 : 0;
  const tDeltaX = stepX !== 0 ? COLLIDER_HASH_CELL_SIZE / Math.abs(dx) : Infinity;
  const tDeltaZ = stepZ !== 0 ? COLLIDER_HASH_CELL_SIZE / Math.abs(dz) : Infinity;

  let tMaxX =
    stepX === 0
      ? Infinity
      : tEnter + ((stepX > 0 ? (cx + 1) * COLLIDER_HASH_CELL_SIZE : cx * COLLIDER_HASH_CELL_SIZE) - sx) / dx;
  let tMaxZ =
    stepZ === 0
      ? Infinity
      : tEnter + ((stepZ > 0 ? (cz + 1) * COLLIDER_HASH_CELL_SIZE : cz * COLLIDER_HASH_CELL_SIZE) - sz) / dz;

  let nearest: number | null = null;
  const maxSteps = Math.abs(endCx - cx) + Math.abs(endCz - cz) + 4;

  for (let step = 0; step < maxSteps; step++) {
    const bucket = hash.cells.get(packColliderCellKey(cx, cz));
    if (bucket) {
      for (let i = 0; i < bucket.length; i++) {
        const idx = bucket[i];
        if (hash.seenStamp[idx] === stamp) continue;
        hash.seenStamp[idx] = stamp;
        const hitT = testRayAgainstCollider(ox, oy, oz, dx, dy, dz, maxDist, colliders[idx]);
        if (hitT !== null && (nearest === null || hitT < nearest)) {
          nearest = hitT;
        }
      }
    }

    const nextCellT = Math.min(tMaxX, tMaxZ);
    if ((nearest !== null && nextCellT > nearest) || (cx === endCx && cz === endCz)) {
      break;
    }

    if (tMaxX <= tMaxZ) {
      cx += stepX;
      tMaxX += tDeltaX;
    } else {
      cz += stepZ;
      tMaxZ += tDeltaZ;
    }
  }

  return nearest;
}

export interface LadderSpotLike {
  base: { x: number; z: number };
  topY: number;
}

/**
 * Resolves effective floor elevation accounting for elevated watchtower decks.
 * Deck geometry in models.ts is 4.4 x 4.4 centered at (base.x, base.z - 2.45).
 */
export function resolveWatchtowerFloorY(
  x: number,
  z: number,
  currentY: number,
  terrainY: number,
  ladderSpots: readonly LadderSpotLike[],
): number {
  let floorY = terrainY;
  for (let i = 0; i < ladderSpots.length; i++) {
    const lad = ladderSpots[i];
    const deckCenterX = lad.base.x;
    const deckCenterZ = lad.base.z - 2.45;
    if (
      Math.abs(x - deckCenterX) <= 2.25 &&
      Math.abs(z - deckCenterZ) <= 2.25 &&
      currentY >= lad.topY - 0.85
    ) {
      if (lad.topY > floorY) floorY = lad.topY;
    }
  }
  return floorY;
}

export interface BridgeDeckSurface {
  id: string;
  centerX: number;
  centerZ: number;
  halfWidth: number;
  halfDepth: number;
  deckTopY: number;
  approachLen: number;
}

export const MISTFALL_BRIDGE_DECK: BridgeDeckSurface = {
  id: 'mistfall_wooden_bridge',
  centerX: riverCenterX(-34),
  centerZ: -34,
  halfWidth: 10.25,
  halfDepth: 2.3,
  deckTopY: WATER_LEVEL + 1.24,
  approachLen: 2.4,
};

/**
 * Resolves solid walkable bridge deck & smooth approach ramp elevation.
 * Prevents falling through wooden bridges while still allowing swimming underneath
 * if the entity is already submerged well below the deck.
 */
export function resolveBridgeFloorY(
  x: number,
  z: number,
  currentY: number,
  baseFloorY: number,
  bridges: readonly BridgeDeckSurface[] = [MISTFALL_BRIDGE_DECK],
): number {
  let floorY = baseFloorY;
  for (let i = 0; i < bridges.length; i++) {
    const b = bridges[i];
    const dz = Math.abs(z - b.centerZ);
    if (dz > b.halfDepth + 0.12) continue;
    const dx = Math.abs(x - b.centerX);
    if (dx <= b.halfWidth) {
      // On main bridge span: solid floor if entity is near or above deck level (never traps swimmers underneath)
      if (currentY >= b.deckTopY - 1.35 || baseFloorY >= b.deckTopY - 1.2) {
        if (b.deckTopY > floorY) floorY = b.deckTopY;
      }
    } else if (dx <= b.halfWidth + b.approachLen) {
      // Smooth approach ramp joining riverbank terrain to bridge deck
      const rampT = 1 - (dx - b.halfWidth) / Math.max(0.1, b.approachLen);
      const bankX = b.centerX + Math.sign(x - b.centerX) * (b.halfWidth + b.approachLen);
      const bankY = groundHeightAt(bankX, z);
      const rampY = bankY + (b.deckTopY - bankY) * rampT;
      if (currentY >= rampY - 1.25 && rampY > floorY) {
        floorY = rampY;
      }
    }
  }
  return floorY;
}

/**
 * Returns true if (x, z, currentY) is supported by a bridge deck or its approach ramps.
 */
export function isOverBridgeDeck(
  x: number,
  z: number,
  currentY: number,
  bridges: readonly BridgeDeckSurface[] = [MISTFALL_BRIDGE_DECK],
): boolean {
  for (let i = 0; i < bridges.length; i++) {
    const b = bridges[i];
    const dz = Math.abs(z - b.centerZ);
    const dx = Math.abs(x - b.centerX);
    if (dz <= b.halfDepth + 0.12 && dx <= b.halfWidth + b.approachLen && currentY >= b.deckTopY - 0.95) {
      return true;
    }
  }
  return false;
}

/**
 * Bounded swimmable water-volume detection: triggers swimming ONLY inside deep river
 * water and NEVER while crossing solid bridges or dry terrain.
 */
export function isInSwimmableWater(
  x: number,
  z: number,
  currentY: number,
  bridges: readonly BridgeDeckSurface[] = [MISTFALL_BRIDGE_DECK],
): boolean {
  if (isOverBridgeDeck(x, z, currentY, bridges)) return false;
  const bedY = groundHeightAt(x, z);
  return bedY < WATER_LEVEL - 0.34;
}

export interface WaterClimbOutResult {
  canClimbOut: boolean;
  targetX: number;
  targetY: number;
  targetZ: number;
}

/**
 * Evaluates smooth riverbank climb-out when a swimming player presses toward a dry shoreline.
 */
export function evaluateRiverbankClimbOut(
  x: number,
  z: number,
  moveDirX: number,
  moveDirZ: number,
  bridges: readonly BridgeDeckSurface[] = [MISTFALL_BRIDGE_DECK],
): WaterClimbOutResult {
  const len = Math.hypot(moveDirX, moveDirZ);
  if (len < 0.1) {
    return { canClimbOut: false, targetX: x, targetY: WATER_LEVEL, targetZ: z };
  }
  const nx = moveDirX / len;
  const nz = moveDirZ / len;
  const probeDist = 0.95;
  const px = x + nx * probeDist;
  const pz = z + nz * probeDist;
  if (isOverBridgeDeck(px, pz, WATER_LEVEL - 0.5, bridges)) {
    return { canClimbOut: false, targetX: x, targetY: WATER_LEVEL, targetZ: z };
  }
  const bankY = groundHeightAt(px, pz);
  const heightAboveWater = bankY - WATER_LEVEL;
  if (bankY >= WATER_LEVEL - 0.24 && heightAboveWater <= 1.55) {
    return {
      canClimbOut: true,
      targetX: px,
      targetY: bankY,
      targetZ: pz,
    };
  }
  return { canClimbOut: false, targetX: x, targetY: WATER_LEVEL, targetZ: z };
}

export const KODA_PET_COOLDOWN_MS = 8000;

export function evaluateKodaPetAction(
  nowMs: number,
  lastPetMs: number | null,
  cooldownMs = KODA_PET_COOLDOWN_MS,
): { allowed: boolean; remainingMs: number; remainingSec: number } {
  if (lastPetMs === null || !Number.isFinite(lastPetMs)) {
    return { allowed: true, remainingMs: 0, remainingSec: 0 };
  }
  const elapsed = nowMs - lastPetMs;
  if (elapsed < 0 || elapsed >= cooldownMs) {
    return { allowed: true, remainingMs: 0, remainingSec: 0 };
  }
  const remainingMs = Math.max(0, cooldownMs - elapsed);
  return {
    allowed: false,
    remainingMs,
    remainingSec: Math.ceil(remainingMs / 1000),
  };
}

export interface AimAssistCandidate {
  id: string;
  name: string;
  x: number;
  y: number;
  z: number;
  alive: boolean;
  isHostile: boolean;
  occluded?: boolean;
}

export interface AimAssistLockResult {
  id: string;
  name: string;
  x: number;
  y: number;
  z: number;
  angleRad: number;
  distance: number;
  zone: 'slowdown' | 'snap';
  slowdownFactor: number;
}

/**
 * Virtual Magnetic Aim Assist target evaluator with strict hostile/visibility/range gating,
 * 2-zone slowdown (outer cone 20° mobile / 10° desktop) + inner 4.5° magnetic snap core,
 * and lock continuity hysteresis.
 */
export function evaluateMagneticAimAssist(params: {
  enabled: boolean;
  isMobile: boolean;
  originX: number;
  originY: number;
  originZ: number;
  forwardX: number;
  forwardY: number;
  forwardZ: number;
  maxRange: number;
  previousTargetId?: string | null;
  candidates: readonly AimAssistCandidate[];
}): AimAssistLockResult | null {
  if (!params.enabled) return null;
  const fLen = Math.hypot(params.forwardX, params.forwardY, params.forwardZ);
  if (fLen < 1e-5) return null;
  const fx = params.forwardX / fLen;
  const fy = params.forwardY / fLen;
  const fz = params.forwardZ / fLen;

  const baseConeRad = ((params.isMobile ? 20 : 10) * Math.PI) / 180;
  const hysteresisBonusRad = ((params.isMobile ? 4.5 : 2.2) * Math.PI) / 180;
  const snapConeRad = (4.5 * Math.PI) / 180;
  const maxRange = Math.max(4, params.maxRange);

  let best: AimAssistLockResult | null = null;
  let bestScore = Infinity;

  for (let i = 0; i < params.candidates.length; i++) {
    const c = params.candidates[i];
    if (!c.alive || !c.isHostile || c.occluded) continue;
    const dx = c.x - params.originX;
    const dy = c.y - params.originY;
    const dz = c.z - params.originZ;
    const dist = Math.hypot(dx, dy, dz);
    if (dist < 0.75 || dist > maxRange) continue;

    const dot = Math.max(-1, Math.min(1, (dx * fx + dy * fy + dz * fz) / dist));
    const angleRad = Math.acos(dot);
    const isPrev = Boolean(params.previousTargetId && c.id === params.previousTargetId);
    const coneLimit = baseConeRad + (isPrev ? hysteresisBonusRad : 0);
    if (angleRad > coneLimit) continue;

    // Lower score = higher priority: angular proximity dominates, distance secondary, lock continuity rewarded
    const normAngle = angleRad / baseConeRad;
    const normDist = dist / maxRange;
    const score = normAngle * 1.0 + normDist * 0.25 - (isPrev ? 0.18 : 0);
    if (score < bestScore) {
      bestScore = score;
      const zone: 'slowdown' | 'snap' = angleRad <= snapConeRad ? 'snap' : 'slowdown';
      const slowdownFactor = zone === 'snap' ? 0.45 : 0.62;
      best = {
        id: c.id,
        name: c.name,
        x: c.x,
        y: c.y,
        z: c.z,
        angleRad,
        distance: dist,
        zone,
        slowdownFactor,
      };
    }
  }

  return best;
}

/**
 * Computes terrain slope movement multiplier along (moveDirX, moveDirZ):
 * - Uphill grade slows movement smoothly down to 0.84x
 * - Downhill grade grants subtle momentum up to 1.08x
 * - Flat terrain returns 1.0x
 */
export function computeSlopeSpeedMultiplier(
  x: number,
  z: number,
  moveDirX: number,
  moveDirZ: number,
): number {
  const len = Math.hypot(moveDirX, moveDirZ);
  if (len < 0.05) return 1.0;
  const nx = moveDirX / len;
  const nz = moveDirZ / len;
  const step = 0.85;
  const h0 = groundHeightAt(x, z);
  const h1 = groundHeightAt(x + nx * step, z + nz * step);
  const grade = (h1 - h0) / step; // positive = uphill, negative = downhill
  if (grade > 0.04) {
    const t = Math.min(1, (grade - 0.04) / 0.55);
    return 1.0 - t * 0.16; // down to 0.84x
  }
  if (grade < -0.04) {
    const t = Math.min(1, (-grade - 0.04) / 0.55);
    return 1.0 + t * 0.08; // up to 1.08x
  }
  return 1.0;
}

export interface WeaponSpringState {
  swayX: number;
  swayY: number;
  velX: number;
  velY: number;
  recoilPitch: number;
  recoilVel: number;
}

/**
 * Frame-rate-independent spring-damper solver for 1st-person gloved weapon viewmodel
 * rotational lag and progressive recoil recovery.
 */
export function stepWeaponSpringInertia(
  state: WeaponSpringState,
  yawDelta: number,
  pitchDelta: number,
  recoilImpulse: number,
  dt: number,
): WeaponSpringState {
  const safeDt = Math.max(0.001, Math.min(0.05, dt));
  const stiffness = 140;
  const damping = 18;

  let velX = state.velX + (-yawDelta * 1.35 - state.swayX * stiffness - state.velX * damping) * safeDt;
  let velY = state.velY + (-pitchDelta * 1.15 - state.swayY * stiffness - state.velY * damping) * safeDt;
  let swayX = Math.max(-0.075, Math.min(0.075, state.swayX + velX * safeDt));
  let swayY = Math.max(-0.065, Math.min(0.065, state.swayY + velY * safeDt));

  let recoilVel = state.recoilVel + recoilImpulse * 14 + (-state.recoilPitch * 165 - state.recoilVel * 20) * safeDt;
  let recoilPitch = Math.max(0, Math.min(0.32, state.recoilPitch + recoilVel * safeDt));
  if (recoilPitch <= 0.0005 && Math.abs(recoilVel) < 0.005) {
    recoilPitch = 0;
    recoilVel = 0;
  }

  return {
    swayX,
    swayY,
    velX,
    velY,
    recoilPitch,
    recoilVel,
  };
}

export interface GrenadeBounceStepResult {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  bounced: boolean;
}

/**
 * Parabolic ballistic trajectory step with multi-bounce ground restitution (0.42 vertical, 0.68 horizontal friction)
 * for the M-84 Frag Charge.
 */
export function stepGrenadeBallisticBounce(
  pos: { x: number; y: number; z: number },
  vel: { x: number; y: number; z: number },
  dt: number,
  floorY: number,
): GrenadeBounceStepResult {
  const safeDt = Math.max(0.001, Math.min(0.05, dt));
  let vx = vel.x;
  let vy = vel.y - 18.5 * safeDt;
  let vz = vel.z;

  let x = pos.x + vx * safeDt;
  let y = pos.y + vy * safeDt;
  let z = pos.z + vz * safeDt;
  let bounced = false;

  if (y < floorY) {
    y = floorY;
    if (vy < -0.8) {
      bounced = true;
      vy = -vy * 0.42;
    } else {
      vy = 0;
    }
    vx *= 0.68;
    vz *= 0.68;
  }

  return { x, y, z, vx, vy, vz, bounced };
}

/**
 * Computes smooth buoyant water-surface height and vertical velocity for deep-water swimming
 * so the operator bobs realistically at the water surface instead of sinking to the riverbed.
 */
export function computeBuoyantSwimHeight(
  currentY: number,
  waterLevel: number,
  wavePhase: number,
  dt: number,
): { nextY: number; verticalVel: number } {
  const safeDt = Math.max(0.001, Math.min(0.05, dt));
  const surfaceTargetY = waterLevel - 0.58 + Math.sin(wavePhase) * 0.042;
  const verticalVel = (surfaceTargetY - currentY) * 6.8;
  const nextY = currentY + verticalVel * safeDt;
  return { nextY, verticalVel };
}

/**
 * Computes realistic long-range ballistic bullet drop (meters) for the .338 Lapua Magnum
 * M98 Spectre Marksman rifle. Flat trajectory under 30m, smooth gravitational drop beyond.
 */
export function computeSniperBallisticDrop(distanceMeters: number): number {
  if (!Number.isFinite(distanceMeters) || distanceMeters <= 30) return 0;
  const effectiveDist = distanceMeters - 30;
  const muzzleVel = 240; // tuned game-scale ballistic velocity for readable drop at 45m-110m
  const flightTime = effectiveDist / muzzleVel;
  return Math.min(1.8, 0.5 * 9.81 * flightTime * flightTime);
}

/**
 * Computes inverse-distance camera shockwave trauma [0, 1] from an explosion center.
 */
export function computeExplosionShakeIntensity(distanceMeters: number, blastRadius: number): number {
  const safeRadius = Math.max(2, blastRadius);
  const maxFeelRange = safeRadius * 3.6;
  if (!Number.isFinite(distanceMeters) || distanceMeters >= maxFeelRange) return 0;
  if (distanceMeters <= safeRadius * 0.5) return 0.95;
  const norm = 1 - (distanceMeters - safeRadius * 0.5) / (maxFeelRange - safeRadius * 0.5);
  return Math.max(0.12, Math.min(0.95, norm * norm * 0.95));
}

/**
 * Computes directional torso pitch/roll hit-flinch impulses from an incoming shot vector
 * projected into an enemy's local heading frame (Three.js forward = (-sin(yaw), -cos(yaw))).
 */
export function computeEnemyDirectionalFlinch(
  enemyYaw: number,
  shotDirX: number,
  shotDirZ: number,
  isHeadshot: boolean,
): { flinchPitch: number; flinchRoll: number; headPitch: number; staggerSec: number } {
  const len = Math.hypot(shotDirX, shotDirZ);
  const nx = len > 1e-4 ? shotDirX / len : -Math.sin(enemyYaw);
  const nz = len > 1e-4 ? shotDirZ / len : -Math.cos(enemyYaw);
  const fwdX = -Math.sin(enemyYaw);
  const fwdZ = -Math.cos(enemyYaw);
  const rightX = Math.cos(enemyYaw);
  const rightZ = -Math.sin(enemyYaw);

  // If shot travels opposite enemy's forward (front impact), dot < 0 -> snap torso backward (+pitch)
  const frontDot = -(nx * fwdX + nz * fwdZ);
  const sideDot = nx * rightX + nz * rightZ;
  const amp = isHeadshot ? 1.65 : 1.0;

  return {
    flinchPitch: Math.max(-0.34, Math.min(0.42, (frontDot >= 0 ? 0.22 : -0.18) * amp * Math.max(0.45, Math.abs(frontDot)))),
    flinchRoll: Math.max(-0.32, Math.min(0.32, -sideDot * 0.24 * amp)),
    headPitch: isHeadshot ? -0.44 : -0.16,
    staggerSec: isHeadshot ? 0.34 : 0.14,
  };
}

export const AUTO_BEST_VERSION = 1;

export interface AutoBestDeviceCapabilities {
  isMobile: boolean;
  isSoftwareGl: boolean;
  maxTextureSize: number;
  maxSamples: number;
  maxAnisotropy: number;
  devicePixelRatio: number;
  recentFrameTimeMs?: number;
  maleVoiceAvailable?: boolean;
  femaleVoiceAvailable?: boolean;
  hasBengaliVoice?: boolean;
}

export interface AutoBestProfileResult {
  settings: GameSettings;
  appliedSummary: string[];
  notes: string[];
}

export function computeEffectiveRenderPath(
  cfg: GraphicsPresetRuntimeConfig,
  opts: {
    isMobile: boolean;
    isSoftwareGl?: boolean;
    cpuEnhancerEnabled?: boolean;
    cinematicEffects?: boolean;
    colorblindMode?: string;
  },
): {
  renderPath: 'DIRECT' | 'DIRECT_ONE_PASS' | 'COMPOSER';
  useComposer: boolean;
  activePasses: string[];
  toneMappingExposure: number;
} {
  if (opts.isSoftwareGl) {
    return {
      renderPath: 'DIRECT',
      useComposer: false,
      activePasses: ['DirectRender'],
      toneMappingExposure: 0.82,
    };
  }
  const hasColorblindFilter = Boolean(opts.colorblindMode && opts.colorblindMode !== 'none');
  const isLowOrBalancedPreset = cfg.quality === 'performance' || cfg.quality === 'balanced';
  const useMobileDirectFastPath =
    opts.isMobile &&
    opts.cpuEnhancerEnabled !== false &&
    isLowOrBalancedPreset &&
    !hasColorblindFilter;
  if (useMobileDirectFastPath) {
    return {
      renderPath: 'DIRECT_ONE_PASS',
      useComposer: false,
      activePasses: ['DirectOnePass'],
      toneMappingExposure: cfg.directExposure,
    };
  }
  const needsComposer = Boolean(
    (cfg.useComposer && opts.cinematicEffects !== false) || hasColorblindFilter,
  );
  return {
    renderPath: needsComposer ? 'COMPOSER' : 'DIRECT',
    useComposer: needsComposer,
    activePasses: needsComposer
      ? [
          'RenderPass',
          ...(cfg.bloomEnabled && opts.cinematicEffects !== false ? ['UnrealBloomPass'] : []),
          'OutputPass',
          'CinematicPass',
        ]
      : ['DirectRender'],
    toneMappingExposure: Math.max(0.76, Math.min(0.86, 0.82 + cfg.exposureOffset)),
  };
}

export function buildAutoBestSettingsProfile(
  current: GameSettings,
  caps: AutoBestDeviceCapabilities,
  targetVersion = AUTO_BEST_VERSION,
): AutoBestProfileResult {
  const notes: string[] = [];
  const appliedSummary: string[] = [];

  let targetQuality: GraphicsQualityPreset;
  if (caps.isSoftwareGl) {
    targetQuality = 'performance';
    notes.push('Software WebGL detected: Performance preset selected for smooth responsiveness.');
  } else if (caps.isMobile) {
    if (current.graphicsQuality === 'ultra_legend') {
      targetQuality = 'ultra_legend';
    } else if (current.graphicsQuality === 'ultra') {
      targetQuality = 'ultra';
    } else {
      targetQuality = caps.maxTextureSize < 1024 ? 'balanced' : 'high';
    }
    notes.push(
      'Mobile GPU profile selected with DIRECT_ONE_PASS fast path; Preset 4 (ULTRA RESOLUTION) and Preset 5 (ULTRA LEGEND) retain 100% locked full resolution.',
    );
  } else {
    if (current.graphicsQuality === 'ultra_legend') {
      targetQuality = 'ultra_legend';
    } else {
      targetQuality = caps.maxTextureSize >= 4096 && caps.maxSamples >= 4 ? 'ultra' : 'high';
    }
  }

  const legacyGraphics: 'low' | 'medium' | 'high' =
    targetQuality === 'performance' ? 'low' : targetQuality === 'balanced' ? 'medium' : 'high';
  const cinematicEffects = !caps.isSoftwareGl;
  const lightingMood = current.lightingMood || 'golden_hour';

  appliedSummary.push(
    `Graphics: ${targetQuality.toUpperCase()} (${caps.isMobile ? 'DIRECT_ONE_PASS Mobile Fast Path' : cinematicEffects ? 'Cinematic Post ON' : 'Direct Fast Path'})`,
  );
  appliedSummary.push('CPU & Game Enhancer: ACTIVE (Full Res Locked · Draw Calls & Reflections Optimized)');
  appliedSummary.push('Audio: Master 100% · Voice 100% · SFX 85% · Music 55%');
  appliedSummary.push('Voice: Bengali (bn-IN) · Auto-Duck ON · Subtitles ON');
  appliedSummary.push(
    `Controls: Aim Assist ON · Sensitivity ${caps.isMobile ? '1.15× Mobile' : '1.00× Desktop'} · Full HUD`,
  );

  if (caps.hasBengaliVoice === false) {
    notes.push(
      'Bengali TTS voice data was not detected on this device; Bengali subtitles remain enabled.',
    );
  } else if (caps.maleVoiceAvailable === false || caps.femaleVoiceAvailable === false) {
    notes.push(
      'Device does not expose both dedicated Male and Female voice packs; normalized voice parity remains active.',
    );
  }

  const optimized: GameSettings = {
    ...current,
    graphicsQuality: targetQuality,
    graphics: legacyGraphics,
    lightingMood,
    cinematicEffects,
    cpuEnhancerEnabled: true,
    masterVolume: 1.0,
    voiceVolume: 1.0,
    sfxVolume: 0.85,
    musicVolume: 0.55,
    muted: false,
    bengaliVoiceEnabled: true,
    voiceLanguage: 'bn',
    voiceLocale: 'bn-IN',
    voiceAutoDuck: true,
    subtitlesEnabled: true,
    aimAssist: true,
    cameraSensitivity: caps.isMobile ? 1.15 : 1.0,
    fpsSensitivity: caps.isMobile ? 1.05 : 1.0,
    tpsSensitivity: caps.isMobile ? 1.15 : 1.0,
    mobileButtonScale: 1.05,
    mobileButtonOpacity: 0.92,
    hudVisibility: 'full',
    autoHeal: true,
    objectiveMarkers: true,
    guideBotEnabled: true,
    autoBestSettings: true,
    autoBestVersionApplied: targetVersion,
  };

  return {
    settings: optimized,
    appliedSummary,
    notes,
  };
}

export function migrateAutoBestSettings(
  stored: GameSettings,
  caps: AutoBestDeviceCapabilities,
  targetVersion = AUTO_BEST_VERSION,
): { settings: GameSettings; migrated: boolean; notes: string[] } {
  if (stored.autoBestSettings !== true) {
    return { settings: stored, migrated: false, notes: [] };
  }
  const appliedVer = typeof stored.autoBestVersionApplied === 'number' ? stored.autoBestVersionApplied : 0;
  if (appliedVer >= targetVersion) {
    return { settings: stored, migrated: false, notes: [] };
  }
  const result = buildAutoBestSettingsProfile(stored, caps, targetVersion);
  return {
    settings: result.settings,
    migrated: true,
    notes: result.notes,
  };
}

// =========================================================================
// ENEMY DEATH COLLAPSE + RISING SOUL + 5.0S DESPAWN PURE TIMING MODEL
// =========================================================================

export const ENEMY_DEATH_CONFIG = {
  collapseDurationSec: 0.62,
  soulStartSec: 0.2,
  soulEndSec: 4.2,
  soulMaxRiseMeters: 10.2,
  soulPeakOpacity: 0.75,
  groundPersistSec: 5.0,
  sinkDurationSec: 0.6,
  totalDespawnSec: 5.6,
} as const;

export interface EnemyDeathPhaseState {
  collapseProgress: number;
  soulActive: boolean;
  soulOpacity: number;
  soulRiseMeters: number;
  sinkOffsetMeters: number;
  bodyOpacity: number;
  shouldDispose: boolean;
}

export function computeEnemyDeathPhase(deathElapsedSec: number): EnemyDeathPhaseState {
  const t = Math.max(0, deathElapsedSec);
  const cfg = ENEMY_DEATH_CONFIG;
  const collapseProgress = Math.min(1, t / cfg.collapseDurationSec);

  let soulActive = false;
  let soulOpacity = 0;
  let soulRiseMeters = 0;
  if (t >= cfg.soulStartSec && t <= cfg.soulEndSec) {
    soulActive = true;
    const u = (t - cfg.soulStartSec) / (cfg.soulEndSec - cfg.soulStartSec);
    // Smooth rise from 0 -> +10.2m with quick fade-in and gradual fade-out 0.75 -> 0
    soulRiseMeters = u * cfg.soulMaxRiseMeters;
    const fadeIn = Math.min(1, u / 0.12);
    const fadeOut = Math.max(0, 1 - Math.max(0, (u - 0.18) / 0.82));
    soulOpacity = cfg.soulPeakOpacity * fadeIn * fadeOut;
  }

  let sinkOffsetMeters = 0;
  let bodyOpacity = 1;
  if (t > cfg.groundPersistSec) {
    const sinkU = Math.min(1, (t - cfg.groundPersistSec) / cfg.sinkDurationSec);
    sinkOffsetMeters = sinkU * 0.65;
    bodyOpacity = Math.max(0, 1 - sinkU);
  }

  return {
    collapseProgress,
    soulActive,
    soulOpacity,
    soulRiseMeters,
    sinkOffsetMeters,
    bodyOpacity,
    shouldDispose: t >= cfg.totalDespawnSec,
  };
}

// =========================================================================
// FUNCTIONAL HEALTH MEDKIT & SMART LOW-HEALTH VIGNETTE PURE RULES
// =========================================================================

export const MEDKIT_CONFIG = {
  startCount: 3,
  maxCount: 5,
  healDurationSec: 1.5,
  healAmount: 45,
  enemyDropChance: 0.3,
  pickupRadiusMeters: 2.0,
} as const;

export function applyMedkitHeal(
  hp: number,
  maxHp: number,
  medkits: number,
): { nextHp: number; nextMedkits: number; healedAmount: number; applied: boolean } {
  if (medkits <= 0 || hp >= maxHp) {
    return { nextHp: hp, nextMedkits: medkits, healedAmount: 0, applied: false };
  }
  const nextHp = Math.min(maxHp, hp + MEDKIT_CONFIG.healAmount);
  return {
    nextHp,
    nextMedkits: Math.max(0, medkits - 1),
    healedAmount: Math.max(0, nextHp - hp),
    applied: true,
  };
}

export const QUICK_MEDKIT_CREDIT_COST = 50;

export function evaluateQuickMedkitPurchase(
  credits: number,
  medkits: number,
  maxMedkits: number = MEDKIT_CONFIG.maxCount,
  cost: number = QUICK_MEDKIT_CREDIT_COST,
): { purchased: boolean; nextCredits: number; nextMedkits: number; reason: 'ok' | 'full' | 'insufficient_credits' } {
  const safeCredits = Number.isFinite(credits) ? Math.max(0, Math.floor(credits)) : 0;
  const safeMedkits = Number.isFinite(medkits) ? Math.max(0, Math.floor(medkits)) : 0;
  if (safeMedkits >= maxMedkits) {
    return { purchased: false, nextCredits: safeCredits, nextMedkits: safeMedkits, reason: 'full' };
  }
  if (safeCredits < cost) {
    return { purchased: false, nextCredits: safeCredits, nextMedkits: safeMedkits, reason: 'insufficient_credits' };
  }
  return {
    purchased: true,
    nextCredits: safeCredits - cost,
    nextMedkits: Math.min(maxMedkits, safeMedkits + 1),
    reason: 'ok',
  };
}

export function isPointClearOfColliders(
  x: number,
  z: number,
  colliders: readonly WorldColliderBox[],
  minClearance = 1.6,
): boolean {
  for (let i = 0; i < colliders.length; i++) {
    const c = colliders[i];
    if (
      x >= c.minX - minClearance &&
      x <= c.maxX + minClearance &&
      z >= c.minZ - minClearance &&
      z <= c.maxZ + minClearance
    ) {
      return false;
    }
  }
  return true;
}

export function findSafeExteriorSpawnPoint(
  targetX: number,
  targetZ: number,
  colliders: readonly WorldColliderBox[],
  options?: {
    minClearance?: number;
    waterLevel?: number;
    heightFn?: (x: number, z: number) => number;
    cameraCheckDist?: number;
  },
): { x: number; z: number; y: number } {
  const minClearance = Math.max(0.5, options?.minClearance ?? 1.6);
  const waterLevel = options?.waterLevel ?? WATER_LEVEL;
  const heightFn = options?.heightFn ?? groundHeightAt;
  const camDist = options?.cameraCheckDist ?? 0;
  const baseX = Number.isFinite(targetX) ? targetX : 0;
  const baseZ = Number.isFinite(targetZ) ? targetZ : 0;
  const rings = [0, 3, 5, 7, 9, 12, 16];

  for (let rIdx = 0; rIdx < rings.length; rIdx++) {
    const r = rings[rIdx];
    const angleSteps = r === 0 ? 1 : r <= 5 ? 8 : 12;
    for (let aIdx = 0; aIdx < angleSteps; aIdx++) {
      const ang = (aIdx / angleSteps) * Math.PI * 2;
      const candRawX = baseX + Math.cos(ang) * r;
      const candRawZ = baseZ + Math.sin(ang) * r;
      const clamped = clampToPlayableRadius(candRawX, candRawZ);
      const y = heightFn(clamped.x, clamped.z);
      if (!Number.isFinite(y) || y < waterLevel + 0.45) continue;
      if (!isPointClearOfColliders(clamped.x, clamped.z, colliders, minClearance)) continue;
      if (camDist > 0) {
        const camX = clamped.x;
        const camZ = clamped.z + camDist;
        if (!isPointClearOfColliders(camX, camZ, colliders, 0.75)) continue;
      }
      return { x: clamped.x, z: clamped.z, y };
    }
  }

  const fallback = clampToPlayableRadius(baseX, baseZ);
  return { x: fallback.x, z: fallback.z, y: Math.max(waterLevel + 0.45, heightFn(fallback.x, fallback.z)) };
}

export function sanitizeSaveSlotData(
  raw: Partial<SaveSlotData> | null | undefined,
  validMissionIds: readonly string[],
  fallbackMissionId = 'm1_ashes',
): Omit<SaveSlotData, 'customization'> & { customization?: CustomizationState } {
  const missionId =
    raw?.missionId && validMissionIds.includes(raw.missionId)
      ? raw.missionId
      : fallbackMissionId;
  const playerX = Number.isFinite(raw?.playerX) ? Number(raw!.playerX) : 0;
  const playerZ = Number.isFinite(raw?.playerZ) ? Number(raw!.playerZ) : 14;
  const hp = Number.isFinite(raw?.hp) ? Math.max(20, Math.min(100, Number(raw!.hp))) : 100;
  const lives = Number.isFinite(raw?.lives) ? Math.max(1, Math.min(5, Math.floor(Number(raw!.lives)))) : 3;
  const credits = Number.isFinite(raw?.credits) ? Math.max(0, Math.floor(Number(raw!.credits))) : 0;
  const score = Number.isFinite(raw?.score) ? Math.max(0, Math.floor(Number(raw!.score))) : 0;
  const kills = Number.isFinite(raw?.kills) ? Math.max(0, Math.floor(Number(raw!.kills))) : 0;
  const kodaBondXp = Number.isFinite(raw?.kodaBondXp) ? Math.max(0, Number(raw!.kodaBondXp)) : 25;
  const kodaHunger = Number.isFinite(raw?.kodaHunger) ? Math.max(0, Math.min(100, Number(raw!.kodaHunger))) : 80;
  const timeOfDay = Number.isFinite(raw?.timeOfDay) ? ((Number(raw!.timeOfDay) % 24) + 24) % 24 : 9;
  const intelIds = Array.isArray(raw?.intelIds) ? raw!.intelIds.filter((id): id is string => typeof id === 'string') : [];
  const completedMissions = Array.isArray(raw?.completedMissions)
    ? raw!.completedMissions.filter((id): id is string => typeof id === 'string')
    : [];
  const storyFlags = Array.isArray(raw?.storyFlags)
    ? raw!.storyFlags.filter((f): f is string => typeof f === 'string')
    : [];
  const validEndingIds = new Set<string>(['dawn', 'sacrifice', 'vengeance', 'secret']);
  const unlockedEndings: EndingId[] = Array.isArray(raw?.unlockedEndings)
    ? (raw!.unlockedEndings.filter((e) => typeof e === 'string' && validEndingIds.has(e)) as EndingId[])
    : [];
  const rawTrust = raw?.squadTrust && typeof raw.squadTrust === 'object' ? raw.squadTrust : null;
  const squadTrust: SaveSlotData['squadTrust'] = {
    mira: rawTrust && Number.isFinite(rawTrust.mira) ? Number(rawTrust.mira) : 60,
    viktor: rawTrust && Number.isFinite(rawTrust.viktor) ? Number(rawTrust.viktor) : 55,
    viper: rawTrust && Number.isFinite(rawTrust.viper) ? Number(rawTrust.viper) : 50,
  };
  const rawRecruited = raw?.squadRecruited && typeof raw.squadRecruited === 'object' ? raw.squadRecruited : null;
  const squadRecruited: SaveSlotData['squadRecruited'] = {
    mira: Boolean(rawRecruited?.mira ?? true),
    viktor: Boolean(rawRecruited?.viktor ?? true),
    viper: Boolean(rawRecruited?.viper ?? true),
  };
  const dialogueChoices =
    raw?.dialogueChoices && typeof raw.dialogueChoices === 'object' ? { ...raw.dialogueChoices } : {};
  const savedAt =
    typeof raw?.savedAt === 'string' && raw.savedAt.trim().length > 0
      ? raw.savedAt
      : new Date().toISOString();

  return {
    slotId: typeof raw?.slotId === 'string' && raw.slotId ? raw.slotId : 'autosave',
    savedAt,
    missionId,
    missionTitle: typeof raw?.missionTitle === 'string' && raw.missionTitle ? raw.missionTitle : 'Saved Mission',
    checkpointName: typeof raw?.checkpointName === 'string' && raw.checkpointName ? raw.checkpointName : 'Saved Camp',
    playerX,
    playerZ,
    hp,
    lives,
    credits,
    score,
    kills,
    completedMissions,
    intelIds,
    storyFlags,
    dialogueChoices,
    squadTrust,
    squadRecruited,
    kodaBondXp,
    kodaHunger,
    customization: raw?.customization,
    unlockedEndings,
    campaignCompleted: Boolean(raw?.campaignCompleted),
    newGamePlus: Boolean(raw?.newGamePlus),
    timeOfDay,
  };
}

/**
 * Smart Low-Health Edge-Only Vignette Calculator:
 * - Strictly 0 when HP > 35%
 * - Smoothly scales crimson edge glow from 35% -> 10% HP (capped max opacity 0.42)
 * - Adds subtle heartbeat pulse below 20% HP
 */
export function computeLowHealthVignetteOpacity(
  hp: number,
  maxHp: number,
  elapsedSec = 0,
): { active: boolean; opacity: number; heartbeatActive: boolean } {
  const pct = maxHp > 0 ? (hp / maxHp) * 100 : 100;
  if (pct > 35 || pct <= 0) {
    return { active: false, opacity: 0, heartbeatActive: false };
  }
  const severity = Math.max(0, Math.min(1, (35 - pct) / 25)); // 0 at 35%, 1 at <=10%
  const baseOpacity = 0.12 + severity * 0.26; // 0.12 -> 0.38
  const heartbeatActive = pct < 20;
  const pulse = heartbeatActive ? Math.pow(Math.max(0, Math.sin(elapsedSec * 5.2)), 4) * 0.04 : 0;
  return {
    active: true,
    opacity: Math.min(0.42, baseOpacity + pulse),
    heartbeatActive,
  };
}

export const SQUAD_COMMAND_REPLIES: Record<
  'follow' | 'hold' | 'attack' | 'koda_scout',
  { speakerId: 'viktor' | 'mira' | 'viper' | 'kaelen'; speakerName: string; bnText: string; toast: string }
> = {
  follow: {
    speakerId: 'viktor',
    speakerName: 'VIKTOR',
    bnText: 'সাথেই আছি কমান্ডার!',
    toast: 'SQUAD ORDER: FOLLOW FORMATION',
  },
  hold: {
    speakerId: 'mira',
    speakerName: 'MIRA',
    bnText: 'কভার নিচ্ছি, পেছনটা আমি দেখছি!',
    toast: 'SQUAD ORDER: HOLD / COVER',
  },
  attack: {
    speakerId: 'viper',
    speakerName: 'VIPER',
    bnText: 'কমান্ডার, টার্গেটে এগোচ্ছি!',
    toast: 'SQUAD ORDER: ATTACK HOSTILES',
  },
  koda_scout: {
    speakerId: 'kaelen',
    speakerName: 'KAELEN',
    bnText: 'কোডা, শত্রু খুঁজে বের কর!',
    toast: 'KODA SCOUT: ENEMIES MARKED (8s)',
  },
};

// =========================================================================
// PERMANENT LOCAL SETTINGS & PROGRESS JSON BACKUP / RESTORE UTILITY
// =========================================================================

export const LOCAL_BACKUP_STORAGE_KEY = 'toi_local_backup_snapshot_v1';
export const LOCAL_BACKUP_SCHEMA_VERSION = 1 as const;
export const CANONICAL_SAVE_SLOT_IDS = ['autosave', 'slot1', 'slot2', 'slot3'] as const;

export function readLatestSaveSync(
  inMemorySlots?: Record<string, SaveSlotData | null>,
): SaveSlotData | null {
  const candidates: SaveSlotData[] = [];
  for (let i = 0; i < CANONICAL_SAVE_SLOT_IDS.length; i++) {
    const sid = CANONICAL_SAVE_SLOT_IDS[i];
    let slotCandidate: SaveSlotData | null = null;
    try {
      if (typeof localStorage !== 'undefined') {
        const raw = localStorage.getItem(`throne_save_${sid}`);
        if (raw) {
          slotCandidate = validateSaveSlot(JSON.parse(raw));
        }
      }
    } catch {
      slotCandidate = null;
    }
    const mem = inMemorySlots?.[sid] ? validateSaveSlot(inMemorySlots[sid]) : null;
    if (mem && (!slotCandidate || (Date.parse(mem.savedAt || '') || 0) >= (Date.parse(slotCandidate.savedAt || '') || 0))) {
      slotCandidate = mem;
    }
    if (slotCandidate) {
      candidates.push(slotCandidate);
    }
  }
  if (candidates.length === 0) return null;
  candidates.sort((a, b) => (Date.parse(b.savedAt || '') || 0) - (Date.parse(a.savedAt || '') || 0));
  return candidates[0];
}

export interface LocalProgressBackupPayload {
  schemaVersion: 1;
  appId: 'com.throneofimmortals.game';
  exportedAt: string;
  settings: GameSettings;
  customization: CustomizationState;
  saveSlots: Record<string, SaveSlotData | null>;
}

export function serializeLocalProgressBackup(
  settings: GameSettings,
  customization: CustomizationState,
  saveSlots: Record<string, SaveSlotData | null>,
  exportedAt = new Date().toISOString(),
): string {
  const cleanSlots: Record<string, SaveSlotData | null> = {};
  for (const sid of CANONICAL_SAVE_SLOT_IDS) {
    cleanSlots[sid] = saveSlots[sid] ? validateSaveSlot(saveSlots[sid]) : null;
  }
  const payload: LocalProgressBackupPayload = {
    schemaVersion: LOCAL_BACKUP_SCHEMA_VERSION,
    appId: 'com.throneofimmortals.game',
    exportedAt,
    settings: { ...settings },
    customization: JSON.parse(JSON.stringify(customization)) as CustomizationState,
    saveSlots: cleanSlots,
  };
  return JSON.stringify(payload, null, 2);
}

export function parseLocalProgressBackup(
  jsonText: string,
  fallbackSettings: GameSettings,
  fallbackCustomization: CustomizationState,
): { ok: true; payload: LocalProgressBackupPayload; validSaveCount: number } | { ok: false; error: string } {
  const trimmed = (jsonText || '').trim();
  if (!trimmed) {
    return { ok: false, error: 'Backup JSON is empty.' };
  }
  let raw: unknown;
  try {
    raw = JSON.parse(trimmed);
  } catch {
    return { ok: false, error: 'Invalid JSON syntax in backup payload.' };
  }
  if (!raw || typeof raw !== 'object') {
    return { ok: false, error: 'Backup payload must be a JSON object.' };
  }
  const obj = raw as Record<string, unknown>;
  if (obj.appId !== 'com.throneofimmortals.game') {
    return { ok: false, error: 'Backup appId does not match com.throneofimmortals.game.' };
  }
  if (obj.schemaVersion !== LOCAL_BACKUP_SCHEMA_VERSION) {
    return { ok: false, error: `Unsupported backup schemaVersion: ${String(obj.schemaVersion)}.` };
  }

  const rawSettings = obj.settings && typeof obj.settings === 'object' ? (obj.settings as Partial<GameSettings>) : {};
  const mergedSettings: GameSettings = {
    ...fallbackSettings,
    ...rawSettings,
  };

  const rawCustom =
    obj.customization && typeof obj.customization === 'object'
      ? (obj.customization as Partial<CustomizationState>)
      : {};
  const mergedCustomization: CustomizationState = {
    ...fallbackCustomization,
    ...rawCustom,
    unlockedOutfits: Array.isArray(rawCustom.unlockedOutfits)
      ? Array.from(new Set([...fallbackCustomization.unlockedOutfits, ...rawCustom.unlockedOutfits]))
      : fallbackCustomization.unlockedOutfits,
    unlockedSkins: Array.isArray(rawCustom.unlockedSkins)
      ? Array.from(new Set([...fallbackCustomization.unlockedSkins, ...rawCustom.unlockedSkins]))
      : fallbackCustomization.unlockedSkins,
    unlockedAccessories: Array.isArray(rawCustom.unlockedAccessories)
      ? Array.from(new Set([...fallbackCustomization.unlockedAccessories, ...rawCustom.unlockedAccessories]))
      : fallbackCustomization.unlockedAccessories,
    squadOutfits: {
      ...fallbackCustomization.squadOutfits,
      ...(rawCustom.squadOutfits && typeof rawCustom.squadOutfits === 'object' ? rawCustom.squadOutfits : {}),
    },
    presets:
      Array.isArray(rawCustom.presets) && rawCustom.presets.length > 0
        ? rawCustom.presets
        : fallbackCustomization.presets,
  };

  const rawSlots =
    obj.saveSlots && typeof obj.saveSlots === 'object' ? (obj.saveSlots as Record<string, unknown>) : {};
  const cleanSlots: Record<string, SaveSlotData | null> = {};
  let validSaveCount = 0;
  for (const sid of CANONICAL_SAVE_SLOT_IDS) {
    const validated = rawSlots[sid] ? validateSaveSlot(rawSlots[sid]) : null;
    cleanSlots[sid] = validated;
    if (validated) validSaveCount += 1;
  }

  return {
    ok: true,
    validSaveCount,
    payload: {
      schemaVersion: LOCAL_BACKUP_SCHEMA_VERSION,
      appId: 'com.throneofimmortals.game',
      exportedAt: typeof obj.exportedAt === 'string' ? obj.exportedAt : new Date().toISOString(),
      settings: mergedSettings,
      customization: mergedCustomization,
      saveSlots: cleanSlots,
    },
  };
}

// =========================================================================
// SETTINGS SCROLL-GUARD & 1200MS DOUBLE-TAP CONFIRMATION EVALUATOR
// =========================================================================

export const SETTINGS_DRAG_GUARD_PX = 10;
export const SETTINGS_POST_SCROLL_LOCKOUT_MS = 250;
export const SETTINGS_DOUBLE_TAP_WINDOW_MS = 1200;
export const SETTINGS_DOUBLE_TAP_BADGE_TEXT = 'Double tap to select this';

export interface SettingsGestureGuardInput {
  deltaX: number;
  deltaY: number;
  timeSinceScrollMs: number;
  armedKey: string | null;
  armedExpiresAtMs: number;
  targetKey: string;
  nowMs: number;
}

export interface SettingsGestureGuardResult {
  outcome: 'blocked_drag' | 'blocked_scroll_lockout' | 'armed_first_tap' | 'committed_second_tap';
  nextArmedKey: string | null;
  nextArmedExpiresAtMs: number;
  shouldCommit: boolean;
}

/**
 * Pure deterministic evaluator for Settings modal touch gestures:
 * 1. Cancels gesture if pointer moved > 10px (`SETTINGS_DRAG_GUARD_PX`).
 * 2. Blocks and clears armed state if within 250ms (`SETTINGS_POST_SCROLL_LOCKOUT_MS`) of modal scroll.
 * 3. Commits setting change on Tap #2 within 1200ms (`SETTINGS_DOUBLE_TAP_WINDOW_MS`) on the same control.
 * 4. Otherwise arms Tap #1 for 1200ms with badge `"Double tap to select this"`.
 */
export function evaluateSettingsGestureGuard(
  input: SettingsGestureGuardInput,
): SettingsGestureGuardResult {
  const dist = Math.hypot(input.deltaX, input.deltaY);
  if (dist > SETTINGS_DRAG_GUARD_PX) {
    return {
      outcome: 'blocked_drag',
      nextArmedKey: input.armedKey,
      nextArmedExpiresAtMs: input.armedExpiresAtMs,
      shouldCommit: false,
    };
  }
  if (input.timeSinceScrollMs >= 0 && input.timeSinceScrollMs < SETTINGS_POST_SCROLL_LOCKOUT_MS) {
    return {
      outcome: 'blocked_scroll_lockout',
      nextArmedKey: null,
      nextArmedExpiresAtMs: 0,
      shouldCommit: false,
    };
  }
  if (input.armedKey === input.targetKey && input.nowMs <= input.armedExpiresAtMs) {
    return {
      outcome: 'committed_second_tap',
      nextArmedKey: null,
      nextArmedExpiresAtMs: 0,
      shouldCommit: true,
    };
  }
  return {
    outcome: 'armed_first_tap',
    nextArmedKey: input.targetKey,
    nextArmedExpiresAtMs: input.nowMs + SETTINGS_DOUBLE_TAP_WINDOW_MS,
    shouldCommit: false,
  };
}

// =========================================================================
// PROGRESSIVE NON-BLOCKING BOOT PIPELINE (STAGE A / B / C)
// =========================================================================

export type BootStageId =
  | 'shell_ready'
  | 'loading_engine'
  | 'init_renderer'
  | 'init_textures'
  | 'init_world'
  | 'init_characters'
  | 'compile_shaders'
  | 'ready'
  | 'error';

export interface BootProgressSnapshot {
  stage: BootStageId;
  progress: number; // 0..100
  label: string;
  errorMessage?: string;
}

export const BOOT_STAGE_METADATA: Record<BootStageId, { progress: number; label: string }> = {
  shell_ready: { progress: 10, label: 'Initializing Command Interface...' },
  loading_engine: { progress: 22, label: 'Loading 3D Tactical Engine...' },
  init_renderer: { progress: 36, label: 'Configuring WebGL2 Renderer...' },
  init_textures: { progress: 54, label: 'Generating PBR Materials & HDRI Sky...' },
  init_world: { progress: 72, label: 'Streaming Kravna Mountain Basin...' },
  init_characters: { progress: 86, label: 'Deploying Squad & Koda Companion...' },
  compile_shaders: { progress: 95, label: 'Pre-warming Shaders...' },
  ready: { progress: 100, label: 'Tactical Systems Online' },
  error: { progress: 0, label: '3D Engine Startup Failed' },
};

export function createBootProgressSnapshot(
  stage: BootStageId,
  errorMessage?: string,
): BootProgressSnapshot {
  const meta = BOOT_STAGE_METADATA[stage];
  return {
    stage,
    progress: meta.progress,
    label: meta.label,
    ...(errorMessage ? { errorMessage } : {}),
  };
}

// =========================================================================
// OPERATOR ARMORY 3D CLOSE-UP STUDIO CAMERA FRAMING
// =========================================================================

export const ARMORY_CAMERA_DISTANCE = 2.4;
export const ARMORY_CAMERA_HEIGHT_OFFSET = 1.42;
export const ARMORY_LOOK_HEIGHT_OFFSET = 1.24;
export const ARMORY_PANEL_SIDE_OFFSET = 0.68;

export interface ArmoryStudioCameraFrame {
  camX: number;
  camY: number;
  camZ: number;
  lookX: number;
  lookY: number;
  lookZ: number;
  characterFacingYaw: number;
  kodaOffsetX: number;
  kodaOffsetZ: number;
}

/**
 * Computes exact studio portrait framing for the Operator Armory:
 * - Camera positioned 2.4 world units in front of the operator along local forward vector
 * - Camera + look target shifted toward camera screen-left (+character right) so the left-side
 *   Armory panel leaves the hero & Koda unobstructed on the right half of the screen
 * - Targets chest-to-head height (~1.24m) for a crisp close-up studio inspection view
 */
export function computeArmoryStudioCameraFrame(params: {
  anchorX: number;
  anchorY: number;
  anchorZ: number;
  baseYaw: number;
  userOrbitYaw?: number;
  distance?: number;
}): ArmoryStudioCameraFrame {
  const dist = params.distance ?? ARMORY_CAMERA_DISTANCE;
  // Character forward in Three.js for yaw is (-sin(yaw), 0, -cos(yaw)); character right is (cos(yaw), 0, -sin(yaw)).
  // Because the studio camera faces the character along -fwd, camera screen-left = +right and camera screen-right = -right.
  const fwdX = -Math.sin(params.baseYaw);
  const fwdZ = -Math.cos(params.baseYaw);
  const camLeftX = Math.cos(params.baseYaw);
  const camLeftZ = -Math.sin(params.baseYaw);
  const camRightX = -camLeftX;
  const camRightZ = -camLeftZ;

  // Shift camera & look target toward camera screen-left so hero frames cleanly on the right studio viewport
  const sideShift = ARMORY_PANEL_SIDE_OFFSET;
  const camX = params.anchorX + fwdX * dist + camLeftX * sideShift;
  const camY = params.anchorY + ARMORY_CAMERA_HEIGHT_OFFSET;
  const camZ = params.anchorZ + fwdZ * dist + camLeftZ * sideShift;

  const lookX = params.anchorX + camLeftX * (sideShift * 0.92);
  const lookY = params.anchorY + ARMORY_LOOK_HEIGHT_OFFSET;
  const lookZ = params.anchorZ + camLeftZ * (sideShift * 0.92);

  // Face character directly toward camera, plus interactive horizontal drag rotation
  const toCamYaw = Math.atan2(-(camX - params.anchorX), -(camZ - params.anchorZ));
  const characterFacingYaw = toCamYaw + (params.userOrbitYaw ?? 0);

  // Place Koda beside the operator on camera screen-right & slightly forward so both hero & companion stay unobstructed
  const kodaOffsetX = params.anchorX + camRightX * 0.72 + fwdX * 0.28;
  const kodaOffsetZ = params.anchorZ + camRightZ * 0.72 + fwdZ * 0.28;

  return {
    camX,
    camY,
    camZ,
    lookX,
    lookY,
    lookZ,
    characterFacingYaw,
    kodaOffsetX,
    kodaOffsetZ,
  };
}

// =========================================================================
// THIRD-PERSON CAMERA ACTOR COLLISION & 0.75M FRIENDLY MESH VISIBILITY GUARD
// =========================================================================

export const CAMERA_FRIENDLY_HIDE_DIST = 0.75;
export const CAMERA_FRIENDLY_RESTORE_DIST = 0.9;

export interface CameraActorVolume {
  id: string;
  x: number;
  y: number;
  z: number;
  radius: number;
  height: number;
  wasHidden: boolean;
}

export interface CameraActorGuardResult {
  camX: number;
  camY: number;
  camZ: number;
  pushedOut: boolean;
}

/**
 * Pure zero-allocation-friendly third-person camera collision solver against player & friendly squadmates
 * plus reversible 0.75m close-friendly-mesh visibility guard (with 0.90m hysteresis to prevent flicker).
 */
export function resolveThirdPersonCameraActorCollision(
  desiredX: number,
  desiredY: number,
  desiredZ: number,
  pivotX: number,
  pivotY: number,
  pivotZ: number,
  volumes: readonly CameraActorVolume[],
  outHiddenFlags: boolean[],
  guardEnabled: boolean,
): CameraActorGuardResult {
  let camX = desiredX;
  let camY = desiredY;
  let camZ = desiredZ;
  let pushedOut = false;

  if (!guardEnabled) {
    for (let i = 0; i < volumes.length; i++) {
      outHiddenFlags[i] = false;
    }
    return { camX, camY, camZ, pushedOut: false };
  }

  // Pass 1: push camera clear of any actor head/shoulder/backpack bounding capsule
  for (let i = 0; i < volumes.length; i++) {
    const v = volumes[i];
    const minY = v.y;
    const maxY = v.y + v.height;
    const clampedY = camY < minY ? minY : camY > maxY ? maxY : camY;
    const dx = camX - v.x;
    const dy = camY - clampedY;
    const dz = camZ - v.z;
    const distSq = dx * dx + dy * dy + dz * dz;
    const minClear = v.radius;
    if (distSq < minClear * minClear) {
      pushedOut = true;
      const dist = Math.sqrt(distSq);
      if (dist > 1e-4) {
        const push = (minClear - dist) + 0.04;
        camX += (dx / dist) * push;
        camY += (dy / dist) * push * 0.5;
        camZ += (dz / dist) * push;
      } else {
        // Degenerate center overlap: push away from pivot along camera offset or upward
        const px = desiredX - pivotX;
        const pz = desiredZ - pivotZ;
        const pLen = Math.hypot(px, pz);
        if (pLen > 1e-4) {
          camX += (px / pLen) * (minClear + 0.06);
          camZ += (pz / pLen) * (minClear + 0.06);
        } else {
          camY = maxY + 0.18;
        }
      }
    }
  }

  // Pass 2: evaluate 0.75m close-friendly-mesh visibility guard (with 0.90m hysteresis restore)
  for (let i = 0; i < volumes.length; i++) {
    const v = volumes[i];
    // Distance from final camera position to actor head/upper-chest center
    const headY = v.y + v.height * 0.78;
    const dist = Math.hypot(camX - v.x, camY - headY, camZ - v.z);
    if (v.wasHidden) {
      outHiddenFlags[i] = dist < CAMERA_FRIENDLY_RESTORE_DIST;
    } else {
      outHiddenFlags[i] = dist < CAMERA_FRIENDLY_HIDE_DIST;
    }
  }

  return { camX, camY, camZ, pushedOut };
}

export { detectHardwareProfile, type HardwarePlatformTier, type HardwareProfileInfo } from './shaders';

export interface CpuEnhancerPassReport {
  beforeDrawCalls: number;
  afterDrawCalls: number;
  beforeTriangles?: number;
  afterTriangles?: number;
  beforeFrameTimeMs?: number;
  frameTimeMs: number;
  activeDynamicLights: number;
  shadowCastersActive: number;
  renderPath: 'DIRECT' | 'DIRECT_ONE_PASS' | 'COMPOSER';
  textureCacheHits: number;
  fullResLocked: boolean;
}

export interface DynamicLightCandidate {
  x: number;
  z: number;
  priority?: number;
  enabled?: boolean;
}

/**
 * Deterministic distance-based dynamic PointLight/SpotLight pool selector.
 * Keeps at most `maxActive` nearest enabled lights within `maxRange` meters
 * active in the shader pass (1 on mobile/enhancer, 2 on desktop), preserving
 * the primary Sun + Hemisphere + PMREM HDRI lighting at 100%.
 */
export function selectActiveDynamicLights(
  lights: ReadonlyArray<DynamicLightCandidate>,
  camX: number,
  camZ: number,
  maxActive: number,
  maxRange = 25,
): boolean[] {
  const result = new Array<boolean>(lights.length).fill(false);
  const cap = Math.max(0, Math.floor(maxActive));
  if (cap === 0 || lights.length === 0) return result;

  const maxRangeSq = maxRange * maxRange;
  const ranked: Array<{ index: number; score: number }> = [];

  for (let i = 0; i < lights.length; i++) {
    const l = lights[i];
    if (l.enabled === false) continue;
    const dx = l.x - camX;
    const dz = l.z - camZ;
    const distSq = dx * dx + dz * dz;
    if (distSq > maxRangeSq) continue;
    const prioBias = (l.priority ?? 0) * 36;
    ranked.push({ index: i, score: distSq - prioBias });
  }

  ranked.sort((a, b) => a.score - b.score);
  const limit = Math.min(cap, ranked.length);
  for (let i = 0; i < limit; i++) {
    result[ranked[i].index] = true;
  }
  return result;
}

export interface CloakSpringState {
  pitch: number;
  pitchVel: number;
  roll: number;
  rollVel: number;
}

export function createCloakSpringState(): CloakSpringState {
  return { pitch: 0.04, pitchVel: 0, roll: 0, rollVel: 0 };
}

/**
 * Second-order spring-damper physics solver for Kaelen's tactical cloak/cape.
 * Responds organically to sprint velocity, yaw turn inertia, vertical jump/fall drag,
 * and alpine wind gusts while staying strictly bounded against clipping or NaN blowups.
 */
export function computeCloakSpringStep(
  state: CloakSpringState,
  horizSpeed: number,
  yawDelta: number,
  vertVel: number,
  windTime: number,
  dt: number,
): CloakSpringState {
  const safeDt = Math.max(0.001, Math.min(0.05, Number.isFinite(dt) ? dt : 0.016));
  const safeSpeed = Math.max(0, Number.isFinite(horizSpeed) ? horizSpeed : 0);
  const safeYawDelta = Number.isFinite(yawDelta) ? yawDelta : 0;
  const safeVert = Number.isFinite(vertVel) ? vertVel : 0;

  // Wind flutter + sprint lift + falling updraft
  const windGust =
    Math.sin(windTime * 2.9) * 0.045 +
    Math.sin(windTime * 5.7 + 1.1) * 0.022;
  const fallDrag = safeVert < -0.5 ? Math.min(0.28, -safeVert * 0.04) : 0;
  const targetPitch = Math.max(
    -0.08,
    Math.min(0.72, 0.05 + Math.min(0.46, safeSpeed * 0.058) + windGust + fallDrag),
  );

  // Lateral bank on rapid turns + gentle wind sway
  const turnInertia = Math.max(-0.34, Math.min(0.34, safeYawDelta * 2.4));
  const targetRoll = Math.max(
    -0.36,
    Math.min(0.36, turnInertia + Math.cos(windTime * 2.3) * 0.032),
  );

  const stiffness = 36;
  const damping = 9.2;

  const pitchAccel = (targetPitch - state.pitch) * stiffness - state.pitchVel * damping;
  const nextPitchVel = state.pitchVel + pitchAccel * safeDt;
  const nextPitch = Math.max(-0.12, Math.min(0.78, state.pitch + nextPitchVel * safeDt));

  const rollAccel = (targetRoll - state.roll) * stiffness - state.rollVel * damping;
  const nextRollVel = state.rollVel + rollAccel * safeDt;
  const nextRoll = Math.max(-0.42, Math.min(0.42, state.roll + nextRollVel * safeDt));

  state.pitch = nextPitch;
  state.pitchVel = nextPitchVel;
  state.roll = nextRoll;
  state.rollVel = nextRollVel;
  return state;
}



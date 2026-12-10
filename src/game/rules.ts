import {
  CustomizationState,
  DifficultyLevel,
  EndingId,
  GameSettings,
  GraphicsQualityPreset,
  SaveSlotData,
  SquadMemberState,
} from './types';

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

/**
 * Deterministic continuous terrain elevation for the entire open world.
 * Produces flat buildable plateaus for Safe Camp, Village, Outpost, Industrial Depot,
 * Helipad, and Secret Crypt, with rolling forest hills, river basin, and natural perimeter mountains.
 */
export function groundHeightAt(x: number, z: number): number {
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

/**
 * Lightweight zero-allocation slab-based AABB ray intersection against world wall colliders.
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
  let nearest: number | null = null;
  const eps = 1e-8;

  for (let i = 0; i < colliders.length; i++) {
    const c = colliders[i];
    const minY = c.minY ?? -10;
    const maxY = c.maxY;

    let tMin = -Infinity;
    let tMax = maxDist;

    // X slab
    if (Math.abs(dx) < eps) {
      if (ox < c.minX || ox > c.maxX) continue;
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
      if (tMin > tMax) continue;
    }

    // Y slab
    if (Math.abs(dy) < eps) {
      if (oy < minY || oy > maxY) continue;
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
      if (tMin > tMax) continue;
    }

    // Z slab
    if (Math.abs(dz) < eps) {
      if (oz < c.minZ || oz > c.maxZ) continue;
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
      if (tMin > tMax) continue;
    }

    if (tMax < 0) continue;
    const hitT = tMin >= 0 ? tMin : 0.001;
    if (hitT <= maxDist && (nearest === null || hitT < nearest)) {
      nearest = hitT;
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
}

/**
 * Virtual Magnetic Aim Assist target evaluator with strict hostile/visibility/range gating,
 * 14 deg mobile / 10 deg desktop cone limits, and lock continuity hysteresis.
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

  const baseConeRad = ((params.isMobile ? 14 : 10) * Math.PI) / 180;
  const hysteresisBonusRad = (2.2 * Math.PI) / 180;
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
      best = {
        id: c.id,
        name: c.name,
        x: c.x,
        y: c.y,
        z: c.z,
        angleRad,
        distance: dist,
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
    const slowFrame = typeof caps.recentFrameTimeMs === 'number' && caps.recentFrameTimeMs > 42;
    targetQuality = caps.maxTextureSize < 2048 || slowFrame ? 'balanced' : 'high';
    notes.push(
      'Mobile GPU profile selected; Preset 4 (ULTRA RESOLUTION) and Preset 5 (ULTRA LEGEND) remain available at full locked resolution on manual selection.',
    );
  } else {
    targetQuality = caps.maxTextureSize >= 4096 && caps.maxSamples >= 4 ? 'ultra' : 'high';
  }

  const legacyGraphics: 'low' | 'medium' | 'high' =
    targetQuality === 'performance' ? 'low' : targetQuality === 'balanced' ? 'medium' : 'high';
  const cinematicEffects = !caps.isSoftwareGl;
  const lightingMood = current.lightingMood || 'golden_hour';

  appliedSummary.push(
    `Graphics: ${targetQuality.toUpperCase()} (${cinematicEffects ? 'Cinematic Post ON' : 'Direct Fast Path'})`,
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





import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { WATER_LEVEL, groundHeightAt, riverCenterX } from './rules';
import type { ProceduralTextureSet } from './textures';
import { getCachedCanvasTexture } from './textureCache';

export type WaterInteractionState = 'DRY' | 'WADING' | 'SWIMMING' | 'UNDERWATER' | 'EXITING_WATER';

export interface WaterRegion {
  id: string;
  label: string;
  zMin: number;
  zMax: number;
  halfWidth: number;
  surfaceHeight: number;
  swimmable: boolean;
  currentDir: { x: number; z: number };
  shoreExitOffset: number;
}

export interface WaterStateSample {
  state: WaterInteractionState;
  region: WaterRegion | null;
  surfaceHeight: number;
  depth: number;
  underwaterDepth: number;
  isOnBridge: boolean;
  speedMultiplier: number;
}

export const MISTFALL_WATER_REGIONS: ReadonlyArray<WaterRegion> = [
  {
    id: 'mistfall_river_north',
    label: 'Mistfall River — Upper Gorge',
    zMin: -115,
    zMax: -44,
    halfWidth: 10.5,
    surfaceHeight: WATER_LEVEL,
    swimmable: true,
    currentDir: { x: 0.08, z: 0.99 },
    shoreExitOffset: 8.6,
  },
  {
    id: 'mistfall_river_dock',
    label: 'Mistfall River & Dock',
    zMin: -44,
    zMax: 24,
    halfWidth: 11.2,
    surfaceHeight: WATER_LEVEL,
    swimmable: true,
    currentDir: { x: 0.06, z: 0.99 },
    shoreExitOffset: 9.0,
  },
  {
    id: 'mistfall_river_south',
    label: 'Mistfall River — Lower Basin',
    zMin: 24,
    zMax: 115,
    halfWidth: 10.8,
    surfaceHeight: WATER_LEVEL,
    swimmable: true,
    currentDir: { x: 0.05, z: 0.99 },
    shoreExitOffset: 8.8,
  },
];

/**
 * Checks whether (x, z, y) is standing on top of the Mistfall River wooden bridge deck
 * so crossing the bridge never falsely triggers wading or swimming.
 */
export function isOnRiverBridge(x: number, z: number, y?: number): boolean {
  const bridgeZ = -18;
  const bridgeCenterX = riverCenterX(bridgeZ);
  const inDeckFootprint = Math.abs(z - bridgeZ) <= 3.6 && Math.abs(x - bridgeCenterX) <= 10.5;
  if (!inDeckFootprint) return false;
  if (typeof y === 'number') {
    return y >= WATER_LEVEL + 0.12;
  }
  return true;
}

export function getWaterRegionAt(position: { x: number; z: number }): WaterRegion | null {
  for (const region of MISTFALL_WATER_REGIONS) {
    if (position.z < region.zMin || position.z > region.zMax) continue;
    const cx = riverCenterX(position.z);
    if (Math.abs(position.x - cx) <= region.halfWidth) {
      return region;
    }
  }
  return null;
}

export function getWaterSurfaceHeight(position: { x: number; z: number }): number {
  const region = getWaterRegionAt(position);
  return region ? region.surfaceHeight : WATER_LEVEL;
}

export function getWaterDepthAt(position: { x: number; z: number }): number {
  const region = getWaterRegionAt(position);
  if (!region) return 0;
  const bedY = groundHeightAt(position.x, position.z);
  return Math.max(0, region.surfaceHeight - bedY);
}

/**
 * Deterministic 5-state water interaction evaluator with hysteresis thresholds to prevent
 * flicker at shorelines and exclude wooden bridge decks.
 */
export function getWaterStateAt(
  position: { x: number; y: number; z: number },
  previousState: WaterInteractionState = 'DRY',
  eyeHeight = 1.56,
): WaterStateSample {
  const region = getWaterRegionAt(position);
  const onBridge = isOnRiverBridge(position.x, position.z, position.y);
  if (!region || !region.swimmable || onBridge) {
    return {
      state: 'DRY',
      region: onBridge ? null : region,
      surfaceHeight: WATER_LEVEL,
      depth: 0,
      underwaterDepth: 0,
      isOnBridge: onBridge,
      speedMultiplier: 1.0,
    };
  }

  const surfaceHeight = region.surfaceHeight;
  const bedDepth = Math.max(0, surfaceHeight - groundHeightAt(position.x, position.z));
  const submergence = surfaceHeight - position.y;
  const effectiveDepth = Math.max(bedDepth, submergence);
  const eyeY = position.y + eyeHeight;
  const underwaterDepth = Math.max(0, surfaceHeight - eyeY);

  // Hysteresis thresholds
  const enterWading = 0.22;
  const exitWading = 0.12;
  const enterSwimming = 1.02;
  const exitSwimming = 0.78;
  const enterUnderwater = 0.08;
  const exitUnderwater = 0.02;

  let nextState: WaterInteractionState = 'DRY';
  if (underwaterDepth >= enterUnderwater || (previousState === 'UNDERWATER' && underwaterDepth > exitUnderwater)) {
    nextState = 'UNDERWATER';
  } else if (
    effectiveDepth >= enterSwimming ||
    ((previousState === 'SWIMMING' || previousState === 'UNDERWATER') && effectiveDepth >= exitSwimming)
  ) {
    nextState = 'SWIMMING';
  } else if (
    (previousState === 'SWIMMING' || previousState === 'UNDERWATER' || previousState === 'EXITING_WATER') &&
    effectiveDepth >= exitWading &&
    effectiveDepth < exitSwimming
  ) {
    nextState = 'EXITING_WATER';
  } else if (effectiveDepth >= enterWading || (previousState === 'WADING' && effectiveDepth >= exitWading)) {
    nextState = 'WADING';
  } else {
    nextState = 'DRY';
  }

  const speedMultiplier =
    nextState === 'UNDERWATER'
      ? 0.64
      : nextState === 'SWIMMING'
        ? 0.74
        : nextState === 'EXITING_WATER'
          ? 0.82
          : nextState === 'WADING'
            ? 0.86
            : 1.0;

  return {
    state: nextState,
    region,
    surfaceHeight,
    depth: effectiveDepth,
    underwaterDepth,
    isOnBridge: false,
    speedMultiplier,
  };
}

export interface WaterUniformsLike {
  uTime: { value: number };
  uSunDir: { value: THREE.Vector3 };
  uSunColor: { value: THREE.Color };
  uSkyColor: { value: THREE.Color };
  uDetailLevel: { value: number };
}

export type WaterReflectionReason =
  | 'updated'
  | 'paused'
  | 'culled_distance'
  | 'culled_view'
  | 'throttled';

export interface WaterReflectionCheckParams {
  cameraPos: { x: number; y: number; z: number };
  cameraForward: { x: number; y: number; z: number };
  eligibleFrameCount: number;
  hasRenderedInitial: boolean;
  paused?: boolean;
  inFrustum?: boolean;
  throttleInterval?: number;
  maxDistance?: number;
  cpuEnhancerMobile?: boolean;
}

export interface WaterReflectionDecision {
  shouldUpdate: boolean;
  reason: WaterReflectionReason;
  distance: number;
  statusLabel: string;
}

/**
 * Pure deterministic reflection scheduler for Mistfall River planar reflections.
 * - Skips while world rendering is paused.
 * - Culls when camera is >65m (when mobile CPU Enhancer is active) or >90m from Mistfall River or outside frustum.
 * - Culls when camera is >28 units away and facing away from the river bounds.
 * - Always renders the initial visible frame so the reflection texture is valid immediately,
 *   then throttles updates to at most every 3rd eligible world frame.
 */
export function shouldUpdateWaterReflection(
  params: WaterReflectionCheckParams,
): WaterReflectionDecision {
  const maxDistance = params.maxDistance ?? (params.cpuEnhancerMobile ? 65 : 90);
  const throttleInterval = Math.max(1, Math.floor(params.throttleInterval ?? 3));

  const zClamped = Math.max(-115, Math.min(115, params.cameraPos.z));
  const riverX = riverCenterX(zClamped);
  const dx = riverX - params.cameraPos.x;
  const dz = zClamped - params.cameraPos.z;
  const distance = Math.hypot(dx, dz);

  if (params.paused) {
    return { shouldUpdate: false, reason: 'paused', distance, statusLabel: 'PAUSED' };
  }

  if (distance > maxDistance) {
    return {
      shouldUpdate: false,
      reason: 'culled_distance',
      distance,
      statusLabel: `CULLED >${maxDistance}M`,
    };
  }

  if (params.inFrustum === false) {
    return {
      shouldUpdate: false,
      reason: 'culled_view',
      distance,
      statusLabel: 'CULLED FRUSTUM',
    };
  }

  if (distance > 28) {
    const dirLen = Math.hypot(dx, dz);
    const fwdLen = Math.hypot(params.cameraForward.x, params.cameraForward.z);
    if (dirLen > 1e-4 && fwdLen > 1e-4) {
      const dot = (dx * params.cameraForward.x + dz * params.cameraForward.z) / (dirLen * fwdLen);
      if (dot < -0.25) {
        return {
          shouldUpdate: false,
          reason: 'culled_view',
          distance,
          statusLabel: 'CULLED VIEW',
        };
      }
    }
  }

  if (!params.hasRenderedInitial) {
    return { shouldUpdate: true, reason: 'updated', distance, statusLabel: 'ACTIVE 1/3' };
  }

  if (params.eligibleFrameCount % throttleInterval !== 0) {
    return {
      shouldUpdate: false,
      reason: 'throttled',
      distance,
      statusLabel: 'THROTTLED 1/3',
    };
  }

  return { shouldUpdate: true, reason: 'updated', distance, statusLabel: 'ACTIVE 1/3' };
}

export interface WaterReflectionDiagnostics {
  usesPlanarWater: boolean;
  reflectionResolution: number;
  updateCount: number;
  skipCount: number;
  statusLabel: string;
}

export interface ReflectiveWaterRig {
  waterMesh: THREE.Mesh;
  waterMat: THREE.MeshStandardMaterial | THREE.MeshLambertMaterial;
  waterUniforms: WaterUniformsLike;
  foamGroup: THREE.Group;
  causticsMesh: THREE.Mesh;
  bubblesPoints: THREE.Points;
  downwashRippleMesh: THREE.Mesh;
  usesPlanarWater: boolean;
  reflectionResolution: number;
  setReflectionSize: (size: 256 | 512 | 1024) => void;
  setReflectionPaused: (paused: boolean) => void;
  setPlanarReflectionEnabled?: (enabled: boolean) => void;
  setCpuEnhancerMobile?: (active: boolean) => void;
  setReflectionSkipObjects?: (objects: THREE.Object3D[]) => void;
  getReflectionDiagnostics: () => WaterReflectionDiagnostics;
  triggerDownwashRipple: (worldX: number, worldZ: number, strength: number) => void;
  update: (
    dt: number,
    elapsed: number,
    sunDir: THREE.Vector3,
    sunColor: THREE.Color,
    skyColor: THREE.Color,
    cameraPos: THREE.Vector3,
    underwaterFactor: number,
    detailLevel: number,
  ) => void;
  dispose: () => void;
}

import { Water } from 'three/addons/objects/Water.js';

function createShorelineFoamTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  return getCachedCanvasTexture('water:shoreline_foam', () => {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 64;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.clearRect(0, 0, 256, 64);
      const grad = ctx.createLinearGradient(0, 0, 0, 64);
      grad.addColorStop(0, 'rgba(232, 248, 255, 0)');
      grad.addColorStop(0.35, 'rgba(232, 248, 255, 0.48)');
      grad.addColorStop(0.55, 'rgba(255, 255, 255, 0.66)');
      grad.addColorStop(1, 'rgba(232, 248, 255, 0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 256, 64);

      ctx.fillStyle = 'rgba(255, 255, 255, 0.42)';
      for (let i = 0; i < 42; i++) {
        const bx = (i * 53) % 256;
        const by = 18 + ((i * 19) % 28);
        const br = 2 + (i % 5);
        ctx.beginPath();
        ctx.arc(bx, by, br, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.repeat.set(18, 1);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  });
}

function createCausticsTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  return getCachedCanvasTexture('water:caustics', () => {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#000000';
      ctx.fillRect(0, 0, 256, 256);
      ctx.strokeStyle = 'rgba(130, 232, 255, 0.55)';
      ctx.lineWidth = 2.2;
      for (let i = 0; i < 28; i++) {
        const cx = (i * 67) % 256;
        const cy = (i * 97) % 256;
        const r = 14 + (i % 4) * 11;
        ctx.beginPath();
        ctx.ellipse(cx, cy, r, r * 0.65, i * 0.4, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(16, 16);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  });
}

function createDownwashRippleTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  return getCachedCanvasTexture('water:downwash_ripple', () => {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.clearRect(0, 0, 256, 256);
      for (const ring of [
        { r: 44, w: 6, a: 0.35 },
        { r: 78, w: 8, a: 0.52 },
        { r: 108, w: 7, a: 0.34 },
      ]) {
        ctx.strokeStyle = `rgba(215, 246, 255, ${ring.a})`;
        ctx.lineWidth = ring.w;
        ctx.beginPath();
        ctx.arc(128, 128, ring.r, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  });
}

function buildRiverBankFoamGeometry(sideSign: -1 | 1): THREE.BufferGeometry {
  const zMin = -115;
  const zMax = 115;
  const steps = 64;
  const halfRibbon = 1.05;
  const bankOffset = 7.6 * sideSign;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const z = zMin + (zMax - zMin) * t;
    const cx = riverCenterX(z) + bankOffset;
    const y = WATER_LEVEL + 0.032;
    positions.push(cx - halfRibbon, y, z);
    positions.push(cx + halfRibbon, y, z);
    uvs.push(t * 18, 0);
    uvs.push(t * 18, 1);
    if (i < steps) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      indices.push(a, c, b, b, c, d);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds Mistfall River with Three.js `Water` (real planar reflections, animated tileable
 * normal map, Fresnel sky/mountain/helicopter reflection, sun specular sparkle) on hardware GPUs
 * and a smooth Fresnel normal-mapped water surface on software WebGL, plus curved shoreline foam ribbons,
 * underwater caustics shimmer, rising underwater air bubbles, and helicopter downwash ripple rings.
 */
export interface ReflectiveWaterOptions {
  isMobile?: boolean;
  allowPlanarReflection?: boolean;
}

export function buildReflectiveMistfallWater(
  scene: THREE.Scene,
  textures: ProceduralTextureSet,
  isSoftwareGl = false,
  options?: ReflectiveWaterOptions,
): ReflectiveWaterRig {
  const isMobileWater = Boolean(options?.isMobile);
  const initialPlanarAllowed =
    !isSoftwareGl && !isMobileWater && options?.allowPlanarReflection !== false;
  const waterUniforms: WaterUniformsLike = {
    uTime: { value: 0 },
    uSunDir: { value: new THREE.Vector3(-0.62, 0.28, 0.73).normalize() },
    uSunColor: { value: new THREE.Color(0xffc988) },
    uSkyColor: { value: new THREE.Color(0x7eb8e8) },
    uDetailLevel: { value: 1.0 },
  };

  const waterNormals = textures.waterNormal;
  waterNormals.wrapS = THREE.RepeatWrapping;
  waterNormals.wrapT = THREE.RepeatWrapping;

  let waterMesh: THREE.Mesh;
  let planarWater: Water | null = null;
  let usesPlanarWater = false;

  const fallbackNormals = waterNormals.clone();
  fallbackNormals.wrapS = THREE.RepeatWrapping;
  fallbackNormals.wrapT = THREE.RepeatWrapping;
  fallbackNormals.repeat.set(22, 22);
  fallbackNormals.needsUpdate = true;

  const waterMat: THREE.MeshStandardMaterial | THREE.MeshLambertMaterial = isMobileWater
    ? new THREE.MeshLambertMaterial({
        color: 0x0b4358,
        map: fallbackNormals,
        transparent: true,
        opacity: 0.86,
      })
    : new THREE.MeshStandardMaterial({
        color: 0x0b4358,
        normalMap: fallbackNormals,
        normalScale: new THREE.Vector2(0.35, 0.35),
        roughness: 0.24,
        metalness: 0.14,
        transparent: true,
        opacity: 0.88,
        envMapIntensity: 0.72,
      });

  let reflectionResolution = initialPlanarAllowed ? 512 : 0;
  let reflectionPaused = false;
  let cpuEnhancerMobile = isMobileWater;
  let reflectionEligibleFrames = 0;
  let reflectionHasInitial = false;
  let reflectionUpdateCount = 0;
  let reflectionSkipCount = 0;
  let reflectionStatusLabel = initialPlanarAllowed
    ? 'ACTIVE 1/3'
    : isMobileWater
      ? 'FRESNEL_ENV_IBL'
      : 'ENV_IBL';
  const tmpCamForward = new THREE.Vector3();
  const tmpProjScreenMat = new THREE.Matrix4();
  const tmpFrustum = new THREE.Frustum();
  const riverCorridorBox = new THREE.Box3(
    new THREE.Vector3(-4, WATER_LEVEL - 2.5, -120),
    new THREE.Vector3(52, WATER_LEVEL + 1.5, 120),
  );
  let reflectionSkipObjects: THREE.Object3D[] = [];
  const skipVisRestore: boolean[] = [];

  const createPlanarWaterMesh = (size: 256 | 512 | 1024): Water => {
    const waterGeo = new THREE.PlaneGeometry(250, 250);
    const w = new Water(waterGeo, {
      textureWidth: size,
      textureHeight: size,
      waterNormals,
      sunDirection: waterUniforms.uSunDir.value.clone(),
      sunColor: 0xffd28c,
      waterColor: 0x0a3b4e,
      distortionScale: 2.8,
      fog: scene.fog !== undefined,
    });
    w.rotation.x = -Math.PI / 2;
    w.position.y = WATER_LEVEL;
    w.name = 'mistfall_reflective_water';

    const baseOnBeforeRender = w.onBeforeRender;
    reflectionHasInitial = false;
    w.onBeforeRender = function guardedPlanarReflection(
      renderer: THREE.WebGLRenderer,
      sceneArg: THREE.Scene,
      cameraArg: THREE.Camera,
      geometry: THREE.BufferGeometry,
      material: THREE.Material,
      group: THREE.Group,
    ): void {
      cameraArg.getWorldDirection(tmpCamForward);
      tmpProjScreenMat.multiplyMatrices(cameraArg.projectionMatrix, cameraArg.matrixWorldInverse);
      tmpFrustum.setFromProjectionMatrix(tmpProjScreenMat);
      const inFrustum = tmpFrustum.intersectsBox(riverCorridorBox);

      const decision = shouldUpdateWaterReflection({
        cameraPos: cameraArg.position,
        cameraForward: tmpCamForward,
        eligibleFrameCount: reflectionEligibleFrames,
        hasRenderedInitial: reflectionHasInitial,
        paused: reflectionPaused,
        inFrustum,
        throttleInterval: 3,
        cpuEnhancerMobile,
      });

      if (decision.reason === 'updated' || decision.reason === 'throttled') {
        reflectionEligibleFrames += 1;
      }

      reflectionStatusLabel = decision.statusLabel;
      if (!decision.shouldUpdate) {
        reflectionSkipCount += 1;
        return;
      }

      const prevTarget = renderer.getRenderTarget();
      const prevShadowAutoUpdate = renderer.shadowMap.autoUpdate;
      const prevXrEnabled = renderer.xr.enabled;
      const skipCount = reflectionSkipObjects.length;
      for (let i = 0; i < skipCount; i++) {
        const obj = reflectionSkipObjects[i];
        skipVisRestore[i] = obj.visible;
        obj.visible = false;
      }
      try {
        baseOnBeforeRender.call(this, renderer, sceneArg, cameraArg, geometry, material, group);
        reflectionHasInitial = true;
        reflectionUpdateCount += 1;
      } finally {
        for (let i = 0; i < skipCount; i++) {
          reflectionSkipObjects[i].visible = skipVisRestore[i];
        }
        renderer.setRenderTarget(prevTarget);
        renderer.shadowMap.autoUpdate = prevShadowAutoUpdate;
        renderer.xr.enabled = prevXrEnabled;
      }
    };

    return w;
  };

  let fallbackWaterMesh: THREE.Mesh | null = null;
  const ensureFallbackWaterMesh = (): THREE.Mesh => {
    if (!fallbackWaterMesh) {
      const segs = isMobileWater ? 8 : 24;
      const waterGeo = new THREE.PlaneGeometry(250, 250, segs, segs);
      waterGeo.rotateX(-Math.PI / 2);
      fallbackWaterMesh = new THREE.Mesh(waterGeo, waterMat);
      fallbackWaterMesh.position.y = WATER_LEVEL;
      fallbackWaterMesh.receiveShadow = true;
      fallbackWaterMesh.name = 'mistfall_reflective_water';
    }
    return fallbackWaterMesh;
  };

  if (initialPlanarAllowed) {
    planarWater = createPlanarWaterMesh(512);
    scene.add(planarWater);
    waterMesh = planarWater;
    usesPlanarWater = true;
    reflectionResolution = 512;
  } else {
    waterMesh = ensureFallbackWaterMesh();
    scene.add(waterMesh);
    usesPlanarWater = false;
    reflectionResolution = 0;
  }

  const foamTex = createShorelineFoamTexture();
  const foamMat = new THREE.MeshBasicMaterial({
    map: foamTex,
    color: 0xe6f6ff,
    transparent: true,
    opacity: 0.52,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const foamGroup = new THREE.Group();
  foamGroup.name = 'mistfall_shoreline_foam';
  const leftFoamGeo = buildRiverBankFoamGeometry(-1);
  const rightFoamGeo = buildRiverBankFoamGeometry(1);
  const mergedFoamGeo = mergeGeometries([leftFoamGeo, rightFoamGeo], false);
  if (mergedFoamGeo) {
    leftFoamGeo.dispose();
    rightFoamGeo.dispose();
    const foamMesh = new THREE.Mesh(mergedFoamGeo, foamMat);
    foamMesh.renderOrder = 2;
    foamGroup.add(foamMesh);
  } else {
    const mL = new THREE.Mesh(leftFoamGeo, foamMat);
    mL.renderOrder = 2;
    const mR = new THREE.Mesh(rightFoamGeo, foamMat);
    mR.renderOrder = 2;
    foamGroup.add(mL, mR);
  }
  scene.add(foamGroup);

  const causticsTex = createCausticsTexture();
  const causticsMat = new THREE.MeshBasicMaterial({
    map: causticsTex,
    color: 0x7de8ff,
    transparent: true,
    opacity: 0.0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const causticsGeo = new THREE.PlaneGeometry(180, 220);
  causticsGeo.rotateX(-Math.PI / 2);
  const causticsMesh = new THREE.Mesh(causticsGeo, causticsMat);
  causticsMesh.position.set(24, WATER_LEVEL - 1.15, 0);
  causticsMesh.visible = false;
  causticsMesh.renderOrder = 2;
  scene.add(causticsMesh);

  const bubbleCount = 60;
  const bubblePositions = new Float32Array(bubbleCount * 3);
  for (let i = 0; i < bubbleCount; i++) {
    bubblePositions[i * 3] = (Math.random() - 0.5) * 8;
    bubblePositions[i * 3 + 1] = -Math.random() * 2.5;
    bubblePositions[i * 3 + 2] = (Math.random() - 0.5) * 8;
  }
  const bubbleGeo = new THREE.BufferGeometry();
  bubbleGeo.setAttribute('position', new THREE.BufferAttribute(bubblePositions, 3));
  const bubbleMat = new THREE.PointsMaterial({
    color: 0xd8f7ff,
    size: 0.11,
    transparent: true,
    opacity: 0.65,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const bubblesPoints = new THREE.Points(bubbleGeo, bubbleMat);
  bubblesPoints.visible = false;
  bubblesPoints.frustumCulled = false;
  scene.add(bubblesPoints);

  // Rotor downwash water ripple ring (driven by helicopter downwash event API)
  const downwashRippleTex = createDownwashRippleTexture();
  const downwashRippleMat = new THREE.MeshBasicMaterial({
    map: downwashRippleTex,
    color: 0xdaf6ff,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const downwashRippleGeo = new THREE.PlaneGeometry(16, 16);
  downwashRippleGeo.rotateX(-Math.PI / 2);
  const downwashRippleMesh = new THREE.Mesh(downwashRippleGeo, downwashRippleMat);
  downwashRippleMesh.position.set(24, WATER_LEVEL + 0.045, -36);
  downwashRippleMesh.visible = false;
  downwashRippleMesh.renderOrder = 3;
  scene.add(downwashRippleMesh);

  let downwashIntensity = 0;

  const triggerDownwashRipple = (worldX: number, worldZ: number, strength: number): void => {
    const region = getWaterRegionAt({ x: worldX, z: worldZ });
    if (!region || strength <= 0.04) return;
    downwashRippleMesh.position.set(worldX, region.surfaceHeight + 0.045, worldZ);
    downwashIntensity = Math.min(1, Math.max(downwashIntensity, strength));
  };

  const update = (
    dt: number,
    elapsed: number,
    sunDir: THREE.Vector3,
    sunColor: THREE.Color,
    skyColor: THREE.Color,
    cameraPos: THREE.Vector3,
    underwaterFactor: number,
    detailLevel: number,
  ): void => {
    waterUniforms.uTime.value = elapsed;
    waterUniforms.uSunDir.value.copy(sunDir);
    waterUniforms.uSunColor.value.copy(sunColor);
    waterUniforms.uSkyColor.value.copy(skyColor);
    waterUniforms.uDetailLevel.value = detailLevel;

    if (usesPlanarWater && planarWater && planarWater.material && planarWater.material.uniforms) {
      const u = planarWater.material.uniforms;
      if (u.time) u.time.value += dt * 0.65;
      if (u.sunDirection) (u.sunDirection.value as THREE.Vector3).copy(sunDir).normalize();
      if (u.sunColor) (u.sunColor.value as THREE.Color).copy(sunColor);
      if (u.distortionScale) u.distortionScale.value = 1.9 + detailLevel * 1.1;
      if (u.size) u.size.value = 1.65;
    } else {
      // Smooth animated dual-axis normal flow + Fresnel sky/sun shimmer on mobile single-pass water
      fallbackNormals.offset.set(
        elapsed * 0.048 + Math.sin(elapsed * 0.6) * 0.012,
        elapsed * 0.032 + Math.cos(elapsed * 0.45) * 0.01,
      );
      if (waterMat instanceof THREE.MeshStandardMaterial) {
        waterMat.normalScale.set(0.30 + detailLevel * 0.05, 0.30 + detailLevel * 0.05);
        waterMat.envMapIntensity = Math.min(0.72, 0.62 + detailLevel * 0.08);
      }
    }

    if (foamTex) {
      foamTex.offset.x = -elapsed * 0.22;
    }
    foamMat.opacity = 0.42 + Math.sin(elapsed * 2.1) * 0.1;

    // Decay helicopter downwash ripple gracefully
    if (downwashIntensity > 0.02) {
      downwashRippleMesh.visible = true;
      downwashRippleMesh.rotation.y = elapsed * 2.4;
      const pulse = 0.85 + Math.sin(elapsed * 9) * 0.15;
      downwashRippleMesh.scale.setScalar(pulse * (0.75 + downwashIntensity * 0.55));
      downwashRippleMat.opacity = downwashIntensity * 0.52;
      downwashIntensity = Math.max(0, downwashIntensity - dt * 1.8);
    } else {
      downwashRippleMesh.visible = false;
      downwashIntensity = 0;
    }

    const sub = Math.max(0, Math.min(1, underwaterFactor));
    causticsMesh.visible = sub > 0.04;
    if (causticsMesh.visible) {
      if (causticsTex) {
        causticsTex.offset.set(elapsed * 0.06, -elapsed * 0.045);
      }
      causticsMat.opacity = sub * 0.34;
    }

    bubblesPoints.visible = sub > 0.08;
    if (bubblesPoints.visible) {
      bubblesPoints.position.set(cameraPos.x, WATER_LEVEL - 0.1, cameraPos.z);
      for (let i = 0; i < bubbleCount; i++) {
        let y = bubblePositions[i * 3 + 1] + dt * (0.85 + (i % 5) * 0.18);
        if (y > 0) {
          y = -2.2 - Math.random() * 0.6;
          bubblePositions[i * 3] = (Math.random() - 0.5) * 7.5;
          bubblePositions[i * 3 + 2] = (Math.random() - 0.5) * 7.5;
        }
        bubblePositions[i * 3] += Math.sin(elapsed * 3 + i) * dt * 0.14;
        bubblePositions[i * 3 + 1] = y;
      }
      (bubbleGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
      bubbleMat.opacity = sub * 0.72;
    }
  };

  const dispose = (): void => {
    if (planarWater) {
      const internalRt = (planarWater as unknown as { renderTarget?: THREE.WebGLRenderTarget }).renderTarget;
      internalRt?.dispose?.();
    }
    waterMesh.geometry.dispose();
    if (Array.isArray(waterMesh.material)) {
      waterMesh.material.forEach((m) => m.dispose());
    } else {
      waterMesh.material.dispose();
    }
    waterMat.dispose();
    fallbackNormals.dispose();
    foamGroup.traverse((obj) => {
      const m = obj as THREE.Mesh;
      if (m.isMesh && m.geometry) m.geometry.dispose();
    });
    foamMat.dispose();
    causticsGeo.dispose();
    causticsMat.dispose();
    bubbleGeo.dispose();
    bubbleMat.dispose();
    downwashRippleGeo.dispose();
    downwashRippleMat.dispose();
    // foamTex, causticsTex, and downwashRippleTex are shared via TextureCache
    void foamTex;
    void causticsTex;
    void downwashRippleTex;
    scene.remove(waterMesh);
    scene.remove(foamGroup);
    scene.remove(causticsMesh);
    scene.remove(bubblesPoints);
    scene.remove(downwashRippleMesh);
  };

  const rigRef: ReflectiveWaterRig = {
    waterMesh,
    waterMat,
    waterUniforms,
    foamGroup,
    causticsMesh,
    bubblesPoints,
    downwashRippleMesh,
    usesPlanarWater,
    reflectionResolution,
    setReflectionSize: (size: 256 | 512 | 1024) => {
      if (isSoftwareGl || !usesPlanarWater || !planarWater || reflectionResolution === size) return;
      const prev = planarWater;
      const prevTime = prev.material?.uniforms?.time?.value ?? 0;
      const next = createPlanarWaterMesh(size);
      if (next.material?.uniforms?.time) {
        next.material.uniforms.time.value = prevTime;
      }
      scene.remove(prev);
      prev.geometry.dispose();
      prev.material.dispose();
      const internalRt = (prev as unknown as { renderTarget?: THREE.WebGLRenderTarget }).renderTarget;
      internalRt?.dispose?.();
      scene.add(next);
      planarWater = next;
      waterMesh = next;
      reflectionResolution = size;
      rigRef.waterMesh = next;
      rigRef.reflectionResolution = size;
    },
    setReflectionPaused: (paused: boolean) => {
      reflectionPaused = paused;
      if (paused && usesPlanarWater) {
        reflectionStatusLabel = 'PAUSED';
      }
    },
    setPlanarReflectionEnabled: (enabled: boolean) => {
      const wantPlanar = Boolean(enabled && !isSoftwareGl && !isMobileWater);
      if (wantPlanar === usesPlanarWater) return;
      if (!wantPlanar) {
        if (planarWater) {
          scene.remove(planarWater);
          planarWater.geometry.dispose();
          planarWater.material.dispose();
          const internalRt = (planarWater as unknown as { renderTarget?: THREE.WebGLRenderTarget }).renderTarget;
          internalRt?.dispose?.();
          planarWater = null;
        }
        const fb = ensureFallbackWaterMesh();
        if (!fb.parent) scene.add(fb);
        waterMesh = fb;
        usesPlanarWater = false;
        reflectionResolution = 0;
        reflectionStatusLabel = isMobileWater ? 'FRESNEL_ENV_IBL' : 'ENV_IBL';
        rigRef.waterMesh = fb;
        rigRef.usesPlanarWater = false;
        rigRef.reflectionResolution = 0;
      } else {
        if (fallbackWaterMesh && fallbackWaterMesh.parent) {
          scene.remove(fallbackWaterMesh);
        }
        const nextSize: 256 | 512 | 1024 = 512;
        const next = createPlanarWaterMesh(nextSize);
        scene.add(next);
        planarWater = next;
        waterMesh = next;
        usesPlanarWater = true;
        reflectionResolution = nextSize;
        reflectionStatusLabel = 'ACTIVE 1/3';
        rigRef.waterMesh = next;
        rigRef.usesPlanarWater = true;
        rigRef.reflectionResolution = nextSize;
      }
    },
    setCpuEnhancerMobile: (active: boolean) => {
      cpuEnhancerMobile = active;
    },
    setReflectionSkipObjects: (objects: THREE.Object3D[]) => {
      reflectionSkipObjects = [
        foamGroup,
        causticsMesh,
        bubblesPoints,
        downwashRippleMesh,
        ...objects,
      ];
    },
    getReflectionDiagnostics: () => ({
      usesPlanarWater,
      reflectionResolution,
      updateCount: reflectionUpdateCount,
      skipCount: reflectionSkipCount,
      statusLabel: usesPlanarWater ? reflectionStatusLabel : isMobileWater ? 'FRESNEL_ENV_IBL' : 'ENV_IBL',
    }),
    triggerDownwashRipple,
    update,
    dispose,
  };

  return rigRef;
}

// =========================================================================
// Phase 1 §14 Canonical Water Public API
// =========================================================================

export function createWaterSystem(
  scene: THREE.Scene,
  textures: ProceduralTextureSet,
  isSoftwareGl = false,
): ReflectiveWaterRig {
  return buildReflectiveMistfallWater(scene, textures, isSoftwareGl);
}

export function updateWater(
  rig: ReflectiveWaterRig,
  deltaTime: number,
  camera: THREE.Camera,
  elapsed: number,
  sunDir: THREE.Vector3,
  sunColor: THREE.Color,
  skyColor: THREE.Color,
  underwaterFactor = 0,
  detailLevel = 1,
): void {
  rig.update(deltaTime, elapsed, sunDir, sunColor, skyColor, camera.position, underwaterFactor, detailLevel);
}

export function disposeWaterSystem(rig: ReflectiveWaterRig | null | undefined): void {
  rig?.dispose();
}

import * as THREE from 'three';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { EXRLoader } from 'three/addons/loaders/EXRLoader.js';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { Sky } from 'three/addons/objects/Sky.js';
import { clone as cloneSkinnedScene } from 'three/addons/utils/SkeletonUtils.js';

export const HD_PACK_CONFIG_STORAGE_KEY = 'toi_hd_asset_config_v1';
const LEGACY_HD_PACK_CONFIG_KEY = 'toi_hd_pack_config_v1';
export const HD_CACHE_DB_NAME = 'toi_hd_asset_index_v1';
export const HD_CACHE_STORE_NAME = 'asset_index';
export const HD_CACHE_API_NAME = 'toi_hd_assets_v1';
export const LOCAL_HD_MANIFEST_URL = './assets/hd/manifest.json';
export const DEFAULT_DRACO_DECODER_PATH = './three/draco/';
export const DEFAULT_BASIS_TRANSCODER_PATH = './three/basis/';

export type HdAssetFormat = 'glb' | 'gltf' | 'ktx2' | 'hdr' | 'exr' | 'png' | 'jpg' | 'webp';
export type HdAssetCategory =
  | 'environment'
  | 'terrain'
  | 'water'
  | 'characters'
  | 'portraits'
  | 'vehicles'
  | 'lighting'
  | 'textures'
  | 'animations'
  | 'character'
  | 'vehicle'
  | 'weapon'
  | 'texture'
  | 'portrait';

export type HdPackStatus =
  | 'Bundled'
  | 'Cached'
  | 'Online Ready'
  | 'Downloading'
  | 'Verifying'
  | 'Incomplete'
  | 'Unavailable'
  | 'Error';

export type AssetVerificationState = 'verified' | 'unverified_no_hash' | 'mismatch' | 'missing' | 'error';

export interface HdManifestEntry {
  id: string;
  category: HdAssetCategory;
  label: string;
  path: string;
  localPath: string;
  remoteUrl: string;
  format: HdAssetFormat;
  expectedBytes: number;
  estimatedMb: number;
  sha256: string;
  bundled: boolean;
  optional: boolean;
  required: boolean;
  variant: string;
  fallbackId: string;
  qualityTier: string;
  version: string;
}

export interface HdAssetManifest {
  schemaVersion: number;
  packId: string;
  packName: string;
  version: string;
  maxSupportedSizeMb: number;
  decoders: {
    dracoPath: string;
    basisPath: string;
  };
  entries: HdManifestEntry[];
}

export interface HdPackRuntimeConfig {
  remoteBaseUrl: string;
  preferRemoteHd: boolean;
}

export interface HdCacheSummary {
  status: HdPackStatus;
  cachedBytes: number;
  cachedMb: number;
  cachedCount: number;
  verifiedCount: number;
  failedCount: number;
  missingOptionalCount: number;
  bundledCount: number;
  totalOptionalSlots: number;
  remoteBaseUrl: string;
  quotaUsedMb: number | null;
  quotaTotalMb: number | null;
  persistedStorage: boolean | null;
  lastVerifiedAt: string | null;
  lastMessage: string;
  errorDetail: string | null;
}

export interface HdDownloadProgress {
  percent: number | null;
  currentLabel: string;
  currentAssetId: string;
  packId: string;
  state: 'Downloading' | 'Verifying' | 'Cached' | 'Incomplete' | 'Error' | 'Cancelled';
  completedEntries: number;
  totalEntries: number;
  downloadedBytes: number;
  expectedBytes: number;
}

export interface AssetStatusRecord {
  id: string;
  tier: 'tier1_local' | 'tier1_cached' | 'tier1_remote' | 'tier2_fallback';
  verification: AssetVerificationState;
  fallbackId: string;
  lastError: string | null;
}

export interface SkeletonValidationResult {
  valid: boolean;
  hasRoot: boolean;
  skinnedMeshCount: number;
  boneCount: number;
  animationCount: number;
  boundsSize: [number, number, number];
  materialCount: number;
  reason: string | null;
}

export type CharacterAnimState =
  | 'idle'
  | 'walk'
  | 'sprint'
  | 'crouch'
  | 'ads'
  | 'fire'
  | 'flinch'
  | 'swim_surface'
  | 'swim_dive'
  | 'death';

const ALLOWED_ASSET_FORMATS = new Set<string>(['glb', 'gltf', 'ktx2', 'hdr', 'exr', 'png', 'jpg', 'webp']);

/**
 * Pure validation helper for optional custom remote HD Asset Pack URLs.
 * Allows empty string (local-only mode) or strict HTTPS URLs without credentials.
 */
export function isValidHdPackBaseUrl(rawUrl: string): boolean {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) return true;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return false;
    if (parsed.username || parsed.password) return false;
    return parsed.hostname.length >= 3 && parsed.hostname.includes('.');
  } catch {
    return false;
  }
}

export function normalizeHdAssetPath(baseUrl: string, relPath: string): string {
  const cleanRel = relPath.replace(/^\/+/, '');
  if (cleanRel.startsWith('./') || cleanRel.startsWith('../')) {
    if (!(baseUrl || '').trim()) {
      return cleanRel.startsWith('./assets/') ? cleanRel : `./assets/hd/${cleanRel}`;
    }
  }
  const trimmedBase = (baseUrl || '').trim();
  if (!trimmedBase) {
    return `./assets/hd/${cleanRel}`;
  }
  const normalizedBase = trimmedBase.endsWith('/') ? trimmedBase : `${trimmedBase}/`;
  return `${normalizedBase}${cleanRel}`;
}

export function validateHdManifest(raw: unknown): HdAssetManifest | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Partial<HdAssetManifest>;
  if (typeof obj.packId !== 'string' || !Array.isArray(obj.entries)) return null;
  const validEntries: HdManifestEntry[] = [];
  for (const item of obj.entries) {
    if (!item || typeof item !== 'object') continue;
    const e = item as Partial<HdManifestEntry>;
    const relPath = typeof e.path === 'string' ? e.path : typeof e.localPath === 'string' ? e.localPath : '';
    if (typeof e.id !== 'string' || !relPath || typeof e.format !== 'string') continue;
    if (!ALLOWED_ASSET_FORMATS.has(e.format)) continue;
    if (relPath.includes('://') || relPath.startsWith('//')) continue;
    const remoteUrl = typeof e.remoteUrl === 'string' && isValidHdPackBaseUrl(e.remoteUrl) ? e.remoteUrl.trim() : '';
    const estimatedMb = typeof e.estimatedMb === 'number' && Number.isFinite(e.estimatedMb) ? e.estimatedMb : 1;
    const expectedBytes =
      typeof e.expectedBytes === 'number' && Number.isFinite(e.expectedBytes) && e.expectedBytes >= 0
        ? Math.round(e.expectedBytes)
        : Math.round(estimatedMb * 1024 * 1024);
    const sha256 = typeof e.sha256 === 'string' ? e.sha256.trim().toLowerCase() : '';
    validEntries.push({
      id: e.id,
      category: (e.category ?? 'textures') as HdAssetCategory,
      label: typeof e.label === 'string' ? e.label : e.id,
      path: relPath,
      localPath: typeof e.localPath === 'string' && e.localPath ? e.localPath : normalizeHdAssetPath('', relPath),
      remoteUrl,
      format: e.format as HdAssetFormat,
      expectedBytes,
      estimatedMb,
      sha256: /^[a-f0-9]{64}$/.test(sha256) ? sha256 : '',
      bundled: Boolean(e.bundled),
      optional: e.optional !== false,
      required: Boolean(e.required),
      variant: typeof e.variant === 'string' ? e.variant : 'default',
      fallbackId: typeof e.fallbackId === 'string' && e.fallbackId ? e.fallbackId : `tier2_${e.id}`,
      qualityTier: typeof e.qualityTier === 'string' ? e.qualityTier : 'ultra',
      version: typeof e.version === 'string' ? e.version : '1.0.0',
    });
  }
  return {
    schemaVersion: typeof obj.schemaVersion === 'number' ? obj.schemaVersion : 2,
    packId: obj.packId,
    packName: typeof obj.packName === 'string' ? obj.packName : 'AAA HD Resource Pack',
    version: typeof obj.version === 'string' ? obj.version : '1.0.0',
    maxSupportedSizeMb: typeof obj.maxSupportedSizeMb === 'number' ? obj.maxSupportedSizeMb : 1024,
    decoders: {
      dracoPath: obj.decoders?.dracoPath || DEFAULT_DRACO_DECODER_PATH,
      basisPath: obj.decoders?.basisPath || DEFAULT_BASIS_TRANSCODER_PATH,
    },
    entries: validEntries,
  };
}

export function formatMegabytes(bytes: number): number {
  if (!Number.isFinite(bytes) || bytes <= 0) return 0;
  return Math.round((bytes / (1024 * 1024)) * 100) / 100;
}

/**
 * Computes real SHA-256 hex digest using Web Crypto API (crypto.subtle.digest).
 * Returns null if Web Crypto is unavailable in the runtime environment.
 */
export async function computeSha256Hex(buffer: ArrayBuffer | Uint8Array): Promise<string | null> {
  if (typeof crypto === 'undefined' || !crypto.subtle) return null;
  try {
    const view =
      buffer instanceof Uint8Array
        ? new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength)
        : new Uint8Array(buffer);
    const copy = new Uint8Array(view.byteLength);
    copy.set(view);
    const digest = await crypto.subtle.digest('SHA-256', copy.buffer);
    const bytes = new Uint8Array(digest);
    let hex = '';
    for (let i = 0; i < bytes.length; i++) {
      hex += bytes[i].toString(16).padStart(2, '0');
    }
    return hex;
  } catch {
    return null;
  }
}

/**
 * Verifies an ArrayBuffer against an optional manifest SHA-256 digest.
 * Never claims cryptographic verification when the manifest omits a hash.
 */
export async function verifyBufferSha256(
  buffer: ArrayBuffer | Uint8Array,
  expectedSha256: string,
): Promise<{ ok: boolean; state: AssetVerificationState; actualHash: string | null }> {
  const cleanExpected = (expectedSha256 || '').trim().toLowerCase();
  if (!cleanExpected || !/^[a-f0-9]{64}$/.test(cleanExpected)) {
    return { ok: true, state: 'unverified_no_hash', actualHash: null };
  }
  const actual = await computeSha256Hex(buffer);
  if (!actual) {
    return { ok: true, state: 'unverified_no_hash', actualHash: null };
  }
  if (actual !== cleanExpected) {
    return { ok: false, state: 'mismatch', actualHash: actual };
  }
  return { ok: true, state: 'verified', actualHash: actual };
}

/**
 * Validates a loaded Tier-1 GLTF character/vehicle scene before replacing a Tier-2 procedural fallback.
 */
export function validateGltfSkeleton(
  gltf: Pick<GLTF, 'scene' | 'animations'>,
  requireSkinned = false,
): SkeletonValidationResult {
  if (!gltf || !gltf.scene) {
    return {
      valid: false,
      hasRoot: false,
      skinnedMeshCount: 0,
      boneCount: 0,
      animationCount: 0,
      boundsSize: [0, 0, 0],
      materialCount: 0,
      reason: 'Missing glTF root scene.',
    };
  }
  let skinnedMeshCount = 0;
  let boneCount = 0;
  let meshCount = 0;
  const materials = new Set<THREE.Material>();

  gltf.scene.traverse((obj) => {
    if ((obj as THREE.SkinnedMesh).isSkinnedMesh) {
      skinnedMeshCount += 1;
      const sm = obj as THREE.SkinnedMesh;
      if (sm.skeleton && Array.isArray(sm.skeleton.bones)) {
        boneCount = Math.max(boneCount, sm.skeleton.bones.length);
      }
    }
    if ((obj as THREE.Mesh).isMesh) {
      meshCount += 1;
      const m = obj as THREE.Mesh;
      if (Array.isArray(m.material)) {
        m.material.forEach((mat) => mat && materials.add(mat));
      } else if (m.material) {
        materials.add(m.material);
      }
    }
  });

  const box = new THREE.Box3().setFromObject(gltf.scene);
  const size = new THREE.Vector3();
  if (!box.isEmpty()) {
    box.getSize(size);
  }
  const animationCount = Array.isArray(gltf.animations) ? gltf.animations.length : 0;

  if (meshCount === 0) {
    return {
      valid: false,
      hasRoot: true,
      skinnedMeshCount,
      boneCount,
      animationCount,
      boundsSize: [size.x, size.y, size.z],
      materialCount: materials.size,
      reason: 'GLTF scene contains zero renderable meshes.',
    };
  }
  if (requireSkinned && (skinnedMeshCount === 0 || boneCount === 0)) {
    return {
      valid: false,
      hasRoot: true,
      skinnedMeshCount,
      boneCount,
      animationCount,
      boundsSize: [size.x, size.y, size.z],
      materialCount: materials.size,
      reason: 'Character GLTF lacks a valid SkinnedMesh skeleton.',
    };
  }
  const maxDim = Math.max(size.x, size.y, size.z);
  if (!Number.isFinite(maxDim) || maxDim <= 0.001 || maxDim > 2000) {
    return {
      valid: false,
      hasRoot: true,
      skinnedMeshCount,
      boneCount,
      animationCount,
      boundsSize: [size.x, size.y, size.z],
      materialCount: materials.size,
      reason: 'GLTF bounding volume is invalid or extreme.',
    };
  }
  return {
    valid: true,
    hasRoot: true,
    skinnedMeshCount,
    boneCount,
    animationCount,
    boundsSize: [size.x, size.y, size.z],
    materialCount: materials.size,
    reason: null,
  };
}

/**
 * Safely clones a loaded GLTF scene using Three.js SkeletonUtils.clone() so SkinnedMesh
 * instances receive independent skeleton bindings without corrupting shared base assets.
 */
export function cloneValidatedGltfScene(root: THREE.Object3D): THREE.Object3D {
  return cloneSkinnedScene(root);
}

export function loadHdPackConfig(): HdPackRuntimeConfig {
  if (typeof localStorage === 'undefined') {
    return { remoteBaseUrl: '', preferRemoteHd: false };
  }
  try {
    const raw = localStorage.getItem(HD_PACK_CONFIG_STORAGE_KEY) ?? localStorage.getItem(LEGACY_HD_PACK_CONFIG_KEY);
    if (!raw) return { remoteBaseUrl: '', preferRemoteHd: false };
    const parsed = JSON.parse(raw) as Partial<HdPackRuntimeConfig>;
    const url =
      typeof parsed.remoteBaseUrl === 'string' && isValidHdPackBaseUrl(parsed.remoteBaseUrl)
        ? parsed.remoteBaseUrl.trim()
        : '';
    return {
      remoteBaseUrl: url,
      preferRemoteHd: Boolean(parsed.preferRemoteHd && url.length > 0),
    };
  } catch {
    return { remoteBaseUrl: '', preferRemoteHd: false };
  }
}

export function saveHdPackConfig(cfg: HdPackRuntimeConfig): HdPackRuntimeConfig {
  const sanitized: HdPackRuntimeConfig = {
    remoteBaseUrl: isValidHdPackBaseUrl(cfg.remoteBaseUrl) ? cfg.remoteBaseUrl.trim() : '',
    preferRemoteHd: Boolean(cfg.preferRemoteHd && cfg.remoteBaseUrl.trim().length > 0),
  };
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(HD_PACK_CONFIG_STORAGE_KEY, JSON.stringify(sanitized));
    } catch {
      // ignore storage quota error
    }
  }
  return sanitized;
}

/**
 * Tier-1 SkinnedMesh AnimationMixer controller with configurable smooth crossFadeTo transitions.
 */
export class SkinnedCharacterController {
  public readonly mixer: THREE.AnimationMixer;
  private readonly actions = new Map<CharacterAnimState, THREE.AnimationAction>();
  private currentState: CharacterAnimState = 'idle';

  constructor(root: THREE.Object3D, clips: THREE.AnimationClip[]) {
    this.mixer = new THREE.AnimationMixer(root);
    const aliases: Record<CharacterAnimState, RegExp> = {
      idle: /idle|stand|breath/i,
      walk: /walk|patrol|move/i,
      sprint: /sprint|run|dash/i,
      crouch: /crouch|kneel|duck/i,
      ads: /ads|aim|iron/i,
      fire: /fire|shoot|recoil/i,
      flinch: /flinch|hit|stagger/i,
      swim_surface: /swim|tread/i,
      swim_dive: /dive|underwater/i,
      death: /death|ko|die|fall/i,
    };
    for (const [state, pattern] of Object.entries(aliases) as Array<[CharacterAnimState, RegExp]>) {
      const match = clips.find((c) => pattern.test(c.name));
      if (match) {
        const action = this.mixer.clipAction(match);
        if (state === 'death' || state === 'flinch') {
          action.setLoop(THREE.LoopOnce, 1);
          action.clampWhenFinished = state === 'death';
        }
        this.actions.set(state, action);
      }
    }
    const initial = this.actions.get('idle') ?? (clips[0] ? this.mixer.clipAction(clips[0]) : null);
    if (initial) {
      initial.play();
    }
  }

  public hasState(state: CharacterAnimState): boolean {
    return this.actions.has(state);
  }

  public transitionTo(next: CharacterAnimState, fadeSec = 0.2): void {
    if (next === this.currentState) return;
    const prevAction = this.actions.get(this.currentState);
    const nextAction = this.actions.get(next);
    this.currentState = next;
    if (!nextAction) return;
    nextAction.reset();
    nextAction.enabled = true;
    nextAction.play();
    if (prevAction && prevAction !== nextAction) {
      prevAction.crossFadeTo(nextAction, fadeSec, true);
    }
  }

  public update(dt: number): void {
    this.mixer.update(dt);
  }

  public dispose(): void {
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.mixer.getRoot());
  }
}

interface StoredAssetIndexRecord {
  id: string;
  packId: string;
  format: HdAssetFormat;
  cacheKeyUrl: string;
  sizeBytes: number;
  sha256: string;
  verification: AssetVerificationState;
  savedAt: string;
  lastAccessedAt: string;
}

/**
 * AAA Hybrid Tier-1 (Local/Cached/Streamed GLB/KTX2/HDR/EXR) + Tier-2 Procedural Fallback Asset Pipeline.
 * Uses Cache API for binary responses and IndexedDB exclusively for lightweight metadata indexes,
 * supporting large 200 MB - 1 GB packs with zero startup freeze, SHA-256 integrity checks,
 * AbortController cancellation, request deduplication, and safe PMREM disposal.
 */
export class HybridHdAssetPipeline {
  private renderer: THREE.WebGLRenderer | null = null;
  private scene: THREE.Scene | null = null;
  private gltfLoader: GLTFLoader | null = null;
  private dracoLoader: DRACOLoader | null = null;
  private ktx2Loader: KTX2Loader | null = null;
  private rgbeLoader: HDRLoader | null = null;
  private exrLoader: EXRLoader | null = null;
  private currentEnvRenderTarget: THREE.WebGLRenderTarget | null = null;
  private manifest: HdAssetManifest | null = null;
  private dbPromise: Promise<IDBDatabase | null> | null = null;
  private inflightLoads = new Map<string, Promise<unknown>>();
  private assetStatuses = new Map<string, AssetStatusRecord>();
  private gltfRefCounts = new Map<string, { gltf: GLTF; refs: number }>();
  private activeAbortController: AbortController | null = null;
  private lastVerifiedAt: string | null = null;
  private lastMessage = 'Ready — Built-in Tier-2 AAA procedural models and bundled portraits active.';
  private errorDetail: string | null = null;
  private failedCount = 0;
  private activeStatus: HdPackStatus = 'Bundled';
  private listeners = new Set<(summary: HdCacheSummary) => void>();

  public attachRenderer(renderer: THREE.WebGLRenderer, scene?: THREE.Scene): void {
    this.renderer = renderer;
    if (scene) this.scene = scene;
    const dracoPath = this.manifest?.decoders.dracoPath || DEFAULT_DRACO_DECODER_PATH;
    const basisPath = this.manifest?.decoders.basisPath || DEFAULT_BASIS_TRANSCODER_PATH;

    if (!this.dracoLoader) {
      this.dracoLoader = new DRACOLoader();
      this.dracoLoader.setDecoderPath(dracoPath);
    }
    if (!this.ktx2Loader) {
      this.ktx2Loader = new KTX2Loader();
      this.ktx2Loader.setTranscoderPath(basisPath);
      try {
        this.ktx2Loader.detectSupport(renderer);
      } catch {
        // Software WebGL fallback without compressed texture extensions
      }
    }
    if (!this.gltfLoader) {
      this.gltfLoader = new GLTFLoader();
      this.gltfLoader.setDRACOLoader(this.dracoLoader);
      this.gltfLoader.setKTX2Loader(this.ktx2Loader);
    }
    if (!this.rgbeLoader) {
      this.rgbeLoader = new HDRLoader();
    }
    if (!this.exrLoader) {
      this.exrLoader = new EXRLoader();
    }
  }

  /**
   * Builds a physically-based Outdoor Atmospheric Sky/Sun/Mountain HDRI IBL environment map
   * using Three.js `Sky` (Preetham Rayleigh/Mie scattering + volumetric cloud layer) baked
   * via `PMREMGenerator.fromScene(envSkyScene, 0.02)`, or from an optional loaded `.hdr`/`.exr`
   * equirectangular texture. Properly disposes temporary sky meshes and prior PMREM targets.
   */
  public buildAlpineHdriEnvironment(
    renderer: THREE.WebGLRenderer,
    hdrTexture?: THREE.DataTexture | null,
    skyOptions?: {
      sunDirection?: THREE.Vector3;
      turbidity?: number;
      rayleigh?: number;
      mieCoefficient?: number;
      mieDirectionalG?: number;
      groundColorHex?: number;
    },
  ): THREE.Texture {
    const pmrem = new THREE.PMREMGenerator(renderer);
    let nextEnvRT: THREE.WebGLRenderTarget;

    if (hdrTexture) {
      pmrem.compileEquirectangularShader();
      hdrTexture.mapping = THREE.EquirectangularReflectionMapping;
      nextEnvRT = pmrem.fromEquirectangular(hdrTexture);
    } else {
      pmrem.compileCubemapShader();
      const envSkyScene = new THREE.Scene();

      // Real physically-based Preetham atmospheric scattering Sky + volumetric clouds
      const sky = new Sky();
      sky.scale.setScalar(1000);
      const skyUniforms = sky.material.uniforms;
      const sunDir = (skyOptions?.sunDirection ?? new THREE.Vector3(-0.62, 0.28, 0.73))
        .clone()
        .normalize();
      if (skyUniforms.turbidity) skyUniforms.turbidity.value = skyOptions?.turbidity ?? 6.2;
      if (skyUniforms.rayleigh) skyUniforms.rayleigh.value = skyOptions?.rayleigh ?? 2.35;
      if (skyUniforms.mieCoefficient) skyUniforms.mieCoefficient.value = skyOptions?.mieCoefficient ?? 0.0055;
      if (skyUniforms.mieDirectionalG) skyUniforms.mieDirectionalG.value = skyOptions?.mieDirectionalG ?? 0.84;
      if (skyUniforms.sunPosition) {
        (skyUniforms.sunPosition.value as THREE.Vector3).copy(sunDir).multiplyScalar(400);
      }
      if (skyUniforms.cloudCoverage) skyUniforms.cloudCoverage.value = 0.44;
      if (skyUniforms.cloudDensity) skyUniforms.cloudDensity.value = 0.48;
      if (skyUniforms.cloudElevation) skyUniforms.cloudElevation.value = 0.55;
      // Disable harsh analytical sun disc during PMREM mipmap baking to prevent cubemap ringing/artifacts;
      // the smooth calibrated golden sunCard below provides clean specular highlights on armor & wet rock.
      if (skyUniforms.showSunDisc) skyUniforms.showSunDisc.value = 0;
      envSkyScene.add(sky);

      // Warm alpine valley & snow-ridge bounce hemisphere below horizon for grounded metallic reflections
      const groundBounceGeo = new THREE.CircleGeometry(420, 32);
      groundBounceGeo.rotateX(-Math.PI / 2);
      const groundBounceMat = new THREE.MeshBasicMaterial({
        color: skyOptions?.groundColorHex ?? 0x3a3228,
        side: THREE.DoubleSide,
      });
      const groundBounceMesh = new THREE.Mesh(groundBounceGeo, groundBounceMat);
      groundBounceMesh.position.y = -18;
      envSkyScene.add(groundBounceMesh);

      // Calibrated warm golden sun specular card for artifact-free metallic glints across armor, visors & wet rock
      const sunCardGeo = new THREE.SphereGeometry(24, 14, 10);
      const sunCardMat = new THREE.MeshBasicMaterial({
        color: new THREE.Color(1.9, 1.5, 1.05),
        toneMapped: false,
      });
      const sunCard = new THREE.Mesh(sunCardGeo, sunCardMat);
      sunCard.position.copy(sunDir).multiplyScalar(320);
      envSkyScene.add(sunCard);

      nextEnvRT = pmrem.fromScene(envSkyScene, 0.02);

      // Immediately dispose all temporary baking geometry & materials
      sky.geometry.dispose();
      sky.material.dispose();
      groundBounceGeo.dispose();
      groundBounceMat.dispose();
      sunCardGeo.dispose();
      sunCardMat.dispose();
    }

    pmrem.dispose();

    const prevRT = this.currentEnvRenderTarget;
    this.currentEnvRenderTarget = nextEnvRT;
    if (this.scene) {
      this.scene.environment = nextEnvRT.texture;
    }
    if (prevRT && prevRT !== nextEnvRT) {
      prevRT.dispose();
    }
    return nextEnvRT.texture;
  }

  public subscribe(fn: (summary: HdCacheSummary) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private async emitSummary(): Promise<void> {
    if (this.listeners.size === 0) return;
    const summary = await this.getCacheSummary();
    for (const fn of this.listeners) {
      try {
        fn(summary);
      } catch {
        // ignore listener failure
      }
    }
  }

  private openDb(): Promise<IDBDatabase | null> {
    if (typeof indexedDB === 'undefined') return Promise.resolve(null);
    if (this.dbPromise) return this.dbPromise;
    this.dbPromise = new Promise<IDBDatabase | null>((resolve) => {
      try {
        const req = indexedDB.open(HD_CACHE_DB_NAME, 1);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(HD_CACHE_STORE_NAME)) {
            db.createObjectStore(HD_CACHE_STORE_NAME, { keyPath: 'id' });
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
    return this.dbPromise;
  }

  private async putIndexRecord(record: StoredAssetIndexRecord): Promise<void> {
    const db = await this.openDb();
    if (!db) return;
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(HD_CACHE_STORE_NAME, 'readwrite');
        tx.objectStore(HD_CACHE_STORE_NAME).put(record);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
  }

  private async getIndexRecord(id: string): Promise<StoredAssetIndexRecord | null> {
    const db = await this.openDb();
    if (!db) return null;
    return new Promise<StoredAssetIndexRecord | null>((resolve) => {
      try {
        const tx = db.transaction(HD_CACHE_STORE_NAME, 'readonly');
        const req = tx.objectStore(HD_CACHE_STORE_NAME).get(id);
        req.onsuccess = () => resolve((req.result as StoredAssetIndexRecord | undefined) ?? null);
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
  }

  private async listIndexRecords(): Promise<StoredAssetIndexRecord[]> {
    const db = await this.openDb();
    if (!db) return [];
    return new Promise<StoredAssetIndexRecord[]>((resolve) => {
      try {
        const tx = db.transaction(HD_CACHE_STORE_NAME, 'readonly');
        const req = tx.objectStore(HD_CACHE_STORE_NAME).getAll();
        req.onsuccess = () => resolve(Array.isArray(req.result) ? (req.result as StoredAssetIndexRecord[]) : []);
        req.onerror = () => resolve([]);
      } catch {
        resolve([]);
      }
    });
  }

  private async getStorageQuotaInfo(): Promise<{
    quotaUsedMb: number | null;
    quotaTotalMb: number | null;
    persistedStorage: boolean | null;
  }> {
    if (typeof navigator === 'undefined' || !navigator.storage) {
      return { quotaUsedMb: null, quotaTotalMb: null, persistedStorage: null };
    }
    let quotaUsedMb: number | null = null;
    let quotaTotalMb: number | null = null;
    let persistedStorage: boolean | null = null;
    try {
      if (typeof navigator.storage.estimate === 'function') {
        const est = await navigator.storage.estimate();
        if (typeof est.usage === 'number') quotaUsedMb = formatMegabytes(est.usage);
        if (typeof est.quota === 'number') quotaTotalMb = formatMegabytes(est.quota);
      }
      if (typeof navigator.storage.persisted === 'function') {
        persistedStorage = await navigator.storage.persisted();
      }
    } catch {
      // Private browsing / restricted storage estimate
    }
    return { quotaUsedMb, quotaTotalMb, persistedStorage };
  }

  private async requestPersistentStorage(): Promise<boolean | null> {
    if (typeof navigator === 'undefined' || !navigator.storage || typeof navigator.storage.persist !== 'function') {
      return null;
    }
    try {
      return await navigator.storage.persist();
    } catch {
      return null;
    }
  }

  public async loadManifest(forceRefresh = false): Promise<HdAssetManifest | null> {
    if (this.manifest && !forceRefresh) return this.manifest;
    if (typeof fetch === 'undefined') return null;
    try {
      const cfg = loadHdPackConfig();
      const manifestUrl =
        cfg.preferRemoteHd && cfg.remoteBaseUrl
          ? normalizeHdAssetPath(cfg.remoteBaseUrl, 'manifest.json')
          : LOCAL_HD_MANIFEST_URL;
      const resp = await fetch(manifestUrl, { cache: 'no-cache' });
      if (!resp.ok) {
        if (manifestUrl !== LOCAL_HD_MANIFEST_URL) {
          const localResp = await fetch(LOCAL_HD_MANIFEST_URL, { cache: 'no-cache' });
          if (localResp.ok) {
            this.manifest = validateHdManifest(await localResp.json());
          }
        }
        return this.manifest;
      }
      this.manifest = validateHdManifest(await resp.json());
      if (this.manifest) {
        for (const entry of this.manifest.entries) {
          if (!this.assetStatuses.has(entry.id)) {
            this.assetStatuses.set(entry.id, {
              id: entry.id,
              tier: entry.bundled ? 'tier1_local' : 'tier2_fallback',
              verification: entry.sha256 ? 'missing' : 'unverified_no_hash',
              fallbackId: entry.fallbackId,
              lastError: null,
            });
          }
        }
      }
      return this.manifest;
    } catch (err) {
      this.errorDetail = err instanceof Error ? err.message : 'Unable to fetch HD asset manifest.';
      return null;
    }
  }

  public getAssetStatus(assetId: string): AssetStatusRecord {
    const existing = this.assetStatuses.get(assetId);
    if (existing) return existing;
    const entry = this.manifest?.entries.find((e) => e.id === assetId);
    return {
      id: assetId,
      tier: entry?.bundled ? 'tier1_local' : 'tier2_fallback',
      verification: 'unverified_no_hash',
      fallbackId: entry?.fallbackId ?? `tier2_${assetId}`,
      lastError: null,
    };
  }

  public getAssetFallback(assetId: string): string {
    const entry = this.manifest?.entries.find((e) => e.id === assetId);
    return entry?.fallbackId ?? `tier2_${assetId}`;
  }

  public cancelDownload(): void {
    if (this.activeAbortController) {
      this.activeAbortController.abort();
      this.activeAbortController = null;
      this.activeStatus = 'Incomplete';
      this.lastMessage = 'HD Pack download cancelled safely. Existing cached and Tier-2 assets remain active.';
      void this.emitSummary();
    }
  }

  public async getCacheSummary(): Promise<HdCacheSummary> {
    const manifest = await this.loadManifest();
    const cfg = loadHdPackConfig();
    const records = await this.listIndexRecords();
    const cachedBytes = records.reduce((sum, r) => sum + (r.sizeBytes || 0), 0);
    const verifiedCount = records.filter((r) => r.verification === 'verified' || r.verification === 'unverified_no_hash').length;
    const bundledCount = manifest ? manifest.entries.filter((e) => e.bundled).length : 0;
    const totalOptionalSlots = manifest ? manifest.entries.filter((e) => !e.bundled).length : 12;
    const missingOptionalCount = Math.max(
      0,
      totalOptionalSlots - records.filter((r) => manifest?.entries.some((e) => e.id === r.id && !e.bundled)).length,
    );
    const quota = await this.getStorageQuotaInfo();

    let status: HdPackStatus = this.activeStatus;
    if (status !== 'Downloading' && status !== 'Verifying') {
      if (typeof caches === 'undefined' && typeof indexedDB === 'undefined') {
        status = 'Unavailable';
      } else if (this.errorDetail && records.length === 0) {
        status = 'Error';
      } else if (this.failedCount > 0 && records.length > 0) {
        status = 'Incomplete';
      } else if (records.length > 0) {
        status = 'Cached';
      } else if (cfg.remoteBaseUrl.length > 0) {
        status = 'Online Ready';
      } else {
        status = 'Bundled';
      }
    }

    return {
      status,
      cachedBytes,
      cachedMb: formatMegabytes(cachedBytes),
      cachedCount: records.length,
      verifiedCount,
      failedCount: this.failedCount,
      missingOptionalCount,
      bundledCount,
      totalOptionalSlots,
      remoteBaseUrl: cfg.remoteBaseUrl,
      quotaUsedMb: quota.quotaUsedMb,
      quotaTotalMb: quota.quotaTotalMb,
      persistedStorage: quota.persistedStorage,
      lastVerifiedAt: this.lastVerifiedAt,
      lastMessage: this.lastMessage,
      errorDetail: this.errorDetail,
    };
  }

  private resolveEntryUrl(entry: HdManifestEntry, cfg: HdPackRuntimeConfig): string {
    if (entry.bundled) {
      return entry.localPath || normalizeHdAssetPath('', entry.path);
    }
    if (entry.remoteUrl && isValidHdPackBaseUrl(entry.remoteUrl)) {
      return entry.remoteUrl;
    }
    if (cfg.preferRemoteHd && cfg.remoteBaseUrl) {
      return normalizeHdAssetPath(cfg.remoteBaseUrl, entry.path);
    }
    return entry.localPath || normalizeHdAssetPath('', entry.path);
  }

  /**
   * Streams an HTTP response with real byte progress and optional AbortSignal,
   * verifies optional SHA-256 integrity, and stores the binary response into Cache API.
   */
  private async fetchAndCacheEntry(
    entry: HdManifestEntry,
    url: string,
    packId: string,
    cacheHandle: Cache | null,
    signal: AbortSignal,
    onByteProgress: (deltaBytes: number, contentLength: number | null) => void,
  ): Promise<{ ok: boolean; bytes: number; verification: AssetVerificationState; error?: string }> {
    // Check Cache API first — never re-download an already-cached verified asset
    if (cacheHandle) {
      const existingResp = await cacheHandle.match(url).catch(() => undefined);
      const existingRec = await this.getIndexRecord(entry.id);
      if (existingResp && existingRec && existingRec.sizeBytes > 0 && existingRec.verification !== 'mismatch') {
        this.assetStatuses.set(entry.id, {
          id: entry.id,
          tier: 'tier1_cached',
          verification: existingRec.verification,
          fallbackId: entry.fallbackId,
          lastError: null,
        });
        return { ok: true, bytes: existingRec.sizeBytes, verification: existingRec.verification };
      }
    }

    const resp = await fetch(url, { signal, cache: 'no-cache' });
    if (!resp.ok) {
      return { ok: false, bytes: 0, verification: 'missing', error: `HTTP ${resp.status} for ${entry.label}` };
    }

    const contentLengthHeader = resp.headers.get('content-length');
    const contentLength = contentLengthHeader ? Number(contentLengthHeader) : null;
    const validContentLength = contentLength && Number.isFinite(contentLength) && contentLength > 0 ? contentLength : null;
    const contentType = resp.headers.get('content-type') || 'application/octet-stream';

    // Read stream chunk-by-chunk for real byte-level progress without freezing main thread
    const chunks: Uint8Array[] = [];
    let totalBytes = 0;
    if (resp.body && typeof resp.body.getReader === 'function') {
      const reader = resp.body.getReader();
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value && value.byteLength > 0) {
            chunks.push(value);
            totalBytes += value.byteLength;
            onByteProgress(value.byteLength, validContentLength);
          }
        }
      } finally {
        reader.releaseLock();
      }
    } else {
      const ab = await resp.arrayBuffer();
      const arr = new Uint8Array(ab);
      chunks.push(arr);
      totalBytes = arr.byteLength;
      onByteProgress(totalBytes, validContentLength);
    }

    if (totalBytes <= 0) {
      return { ok: false, bytes: 0, verification: 'error', error: `Empty response for ${entry.label}` };
    }

    const combined = new Uint8Array(totalBytes);
    let offset = 0;
    for (const chunk of chunks) {
      combined.set(chunk, offset);
      offset += chunk.byteLength;
    }

    // Real SHA-256 verification when manifest supplies a hash
    const check = await verifyBufferSha256(combined, entry.sha256);
    if (!check.ok) {
      this.assetStatuses.set(entry.id, {
        id: entry.id,
        tier: 'tier2_fallback',
        verification: 'mismatch',
        fallbackId: entry.fallbackId,
        lastError: `SHA-256 mismatch for ${entry.id}`,
      });
      return { ok: false, bytes: 0, verification: 'mismatch', error: `SHA-256 hash mismatch for ${entry.label}` };
    }

    if (cacheHandle) {
      try {
        const cacheResp = new Response(combined.buffer, {
          status: 200,
          headers: {
            'Content-Type': contentType,
            'Content-Length': String(totalBytes),
          },
        });
        await cacheHandle.put(url, cacheResp);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Cache storage quota exceeded';
        return { ok: false, bytes: 0, verification: 'error', error: msg };
      }
    }

    const now = new Date().toISOString();
    await this.putIndexRecord({
      id: entry.id,
      packId,
      format: entry.format,
      cacheKeyUrl: url,
      sizeBytes: totalBytes,
      sha256: check.actualHash ?? entry.sha256,
      verification: check.state,
      savedAt: now,
      lastAccessedAt: now,
    });

    this.assetStatuses.set(entry.id, {
      id: entry.id,
      tier: 'tier1_cached',
      verification: check.state,
      fallbackId: entry.fallbackId,
      lastError: null,
    });

    return { ok: true, bytes: totalBytes, verification: check.state };
  }

  /**
   * Downloads and caches available bundled/remote HD pack assets into Cache API + IndexedDB index,
   * reporting real streamed byte progress with throttled callbacks and AbortController cancellation.
   */
  public async downloadOrVerifyPack(
    onProgress?: (progress: HdDownloadProgress) => void,
    options?: { packId?: string; signal?: AbortSignal },
  ): Promise<HdCacheSummary> {
    if (this.activeAbortController) {
      this.activeAbortController.abort();
    }
    const controller = new AbortController();
    this.activeAbortController = controller;
    if (options?.signal) {
      options.signal.addEventListener('abort', () => controller.abort(), { once: true });
    }

    this.activeStatus = 'Downloading';
    this.errorDetail = null;
    this.failedCount = 0;

    await this.requestPersistentStorage();
    const manifest = await this.loadManifest(true);
    if (!manifest) {
      this.activeAbortController = null;
      this.activeStatus = 'Error';
      this.errorDetail = 'Could not load public/assets/hd/manifest.json.';
      this.lastMessage = 'Manifest load failed; built-in Tier-2 procedural models remain active.';
      await this.emitSummary();
      return this.getCacheSummary();
    }

    const cfg = loadHdPackConfig();
    const targets = manifest.entries.filter((e) => e.bundled || (cfg.preferRemoteHd && cfg.remoteBaseUrl.length > 0));
    const totalEntries = Math.max(1, targets.length);
    const totalExpectedBytes = targets.reduce((sum, e) => sum + (e.expectedBytes > 0 ? e.expectedBytes : 0), 0);
    let completed = 0;
    let downloadedBytes = 0;
    let cachedCount = 0;
    let cryptoVerifiedCount = 0;
    let lastProgressEmitMs = 0;

    let cacheHandle: Cache | null = null;
    if (typeof caches !== 'undefined') {
      try {
        cacheHandle = await caches.open(HD_CACHE_API_NAME);
      } catch {
        cacheHandle = null;
      }
    }

    const emitProgressThrottled = (
      currentLabel: string,
      currentAssetId: string,
      state: HdDownloadProgress['state'],
      force = false,
    ) => {
      const now = performance.now();
      if (!force && now - lastProgressEmitMs < 80) return;
      lastProgressEmitMs = now;
      const percent =
        totalExpectedBytes > 0
          ? Math.min(100, Math.round((downloadedBytes / totalExpectedBytes) * 100))
          : null;
      onProgress?.({
        percent,
        currentLabel,
        currentAssetId,
        packId: options?.packId || manifest.packId,
        state,
        completedEntries: completed,
        totalEntries,
        downloadedBytes,
        expectedBytes: totalExpectedBytes,
      });
    };

    try {
      for (const entry of targets) {
        if (controller.signal.aborted) break;
        const url = this.resolveEntryUrl(entry, cfg);
        emitProgressThrottled(entry.label, entry.id, 'Downloading', true);

        try {
          const result = await this.fetchAndCacheEntry(
            entry,
            url,
            manifest.packId,
            cacheHandle,
            controller.signal,
            (deltaBytes) => {
              downloadedBytes += deltaBytes;
              emitProgressThrottled(entry.label, entry.id, 'Downloading', false);
            },
          );
          if (result.ok) {
            cachedCount += 1;
            if (result.verification === 'verified') cryptoVerifiedCount += 1;
            if (result.bytes > 0 && downloadedBytes < result.bytes) {
              downloadedBytes += result.bytes;
            }
          } else if (!entry.optional || result.verification === 'mismatch') {
            this.failedCount += 1;
            this.errorDetail = result.error ?? `Failed to verify ${entry.label}`;
          }
        } catch (err) {
          if (controller.signal.aborted) break;
          if (!entry.optional) {
            this.failedCount += 1;
            this.errorDetail = err instanceof Error ? err.message : `Failed to download ${entry.label}`;
          }
        }
        completed += 1;
        emitProgressThrottled(entry.label, entry.id, 'Verifying', true);
      }
    } finally {
      this.activeAbortController = null;
    }

    this.lastVerifiedAt = new Date().toLocaleTimeString();
    if (controller.signal.aborted) {
      this.activeStatus = 'Incomplete';
      this.lastMessage = `Download cancelled after ${cachedCount} asset(s). Existing cache preserved.`;
      emitProgressThrottled('Cancelled', '', 'Cancelled', true);
    } else if (this.failedCount > 0 && cachedCount === 0) {
      this.activeStatus = 'Error';
      this.lastMessage = `Verification failed (${this.failedCount} error). Tier-2 procedural models remain active.`;
      emitProgressThrottled('Error', '', 'Error', true);
    } else if (this.failedCount > 0) {
      this.activeStatus = 'Incomplete';
      this.lastMessage = `Cached ${cachedCount} asset(s) (${formatMegabytes(downloadedBytes)} MB); ${this.failedCount} failed.`;
      emitProgressThrottled('Incomplete', '', 'Incomplete', true);
    } else if (cachedCount > 0) {
      this.activeStatus = 'Cached';
      const hashNote =
        cryptoVerifiedCount > 0
          ? `${cryptoVerifiedCount} SHA-256 verified`
          : 'cached locally (SHA-256 verification unavailable for unhashed entries)';
      this.lastMessage = `Cached ${cachedCount} HD asset${cachedCount === 1 ? '' : 's'} (${formatMegabytes(downloadedBytes)} MB) — ${hashNote}.`;
      emitProgressThrottled('Complete', '', 'Cached', true);
    } else {
      this.activeStatus = 'Bundled';
      this.lastMessage =
        'Manifest verified. Tier-2 procedural models active; drop optional .glb/.ktx2/.hdr files under public/assets/hd/.';
      emitProgressThrottled('Complete', '', 'Cached', true);
    }

    await this.emitSummary();
    return this.getCacheSummary();
  }

  public async verifyAsset(assetId: string): Promise<{ ok: boolean; state: AssetVerificationState; error?: string }> {
    const manifest = await this.loadManifest();
    const entry = manifest?.entries.find((e) => e.id === assetId);
    if (!entry) return { ok: false, state: 'missing', error: `Unknown asset id: ${assetId}` };

    const rec = await this.getIndexRecord(assetId);
    if (!rec || typeof caches === 'undefined') {
      return { ok: false, state: 'missing', error: 'Asset not present in local cache.' };
    }
    try {
      const cacheHandle = await caches.open(HD_CACHE_API_NAME);
      const resp = await cacheHandle.match(rec.cacheKeyUrl);
      if (!resp) {
        return { ok: false, state: 'missing', error: 'Cache entry was evicted by browser storage cleanup.' };
      }
      const ab = await resp.arrayBuffer();
      const check = await verifyBufferSha256(ab, entry.sha256);
      return { ok: check.ok, state: check.state, error: check.ok ? undefined : 'SHA-256 hash mismatch.' };
    } catch (err) {
      return { ok: false, state: 'error', error: err instanceof Error ? err.message : 'Verification failed.' };
    }
  }

  public async clearCache(): Promise<HdCacheSummary> {
    this.cancelDownload();
    const db = await this.openDb();
    if (db) {
      await new Promise<void>((resolve) => {
        try {
          const tx = db.transaction(HD_CACHE_STORE_NAME, 'readwrite');
          tx.objectStore(HD_CACHE_STORE_NAME).clear();
          tx.oncomplete = () => resolve();
          tx.onerror = () => resolve();
        } catch {
          resolve();
        }
      });
    }
    if (typeof caches !== 'undefined') {
      await caches.delete(HD_CACHE_API_NAME).catch(() => {});
      // Also clean legacy cache name if present
      await caches.delete('toi-hd-assets-v1').catch(() => {});
    }
    this.failedCount = 0;
    this.errorDetail = null;
    this.activeStatus = 'Bundled';
    this.lastMessage = 'HD Asset Cache cleared. Game saves, voice settings, and Tier-2 models remain untouched.';
    await this.emitSummary();
    return this.getCacheSummary();
  }

  private async readCachedArrayBuffer(assetId: string): Promise<ArrayBuffer | null> {
    if (typeof caches === 'undefined') return null;
    const rec = await this.getIndexRecord(assetId);
    if (!rec) return null;
    try {
      const cacheHandle = await caches.open(HD_CACHE_API_NAME);
      const resp = await cacheHandle.match(rec.cacheKeyUrl);
      if (!resp) return null;
      return await resp.arrayBuffer();
    } catch {
      return null;
    }
  }

  /**
   * Deduplicated cache-first GLTF/GLB loader returning validated GLTF or null (triggering Tier-2 fallback).
   */
  public async tryLoadCachedGltf(
    entryId: string,
    options?: { requireSkinned?: boolean; allowNetwork?: boolean },
  ): Promise<GLTF | null> {
    if (!this.gltfLoader || typeof window === 'undefined') return null;
    const cachedRef = this.gltfRefCounts.get(entryId);
    if (cachedRef) {
      cachedRef.refs += 1;
      return cachedRef.gltf;
    }
    const dedupeKey = `gltf:${entryId}`;
    const inflight = this.inflightLoads.get(dedupeKey) as Promise<GLTF | null> | undefined;
    if (inflight) return inflight;

    const promise = (async (): Promise<GLTF | null> => {
      try {
        let buffer = await this.readCachedArrayBuffer(entryId);
        if (!buffer && options?.allowNetwork) {
          const manifest = await this.loadManifest();
          const entry = manifest?.entries.find((e) => e.id === entryId);
          if (entry && (entry.format === 'glb' || entry.format === 'gltf')) {
            const url = this.resolveEntryUrl(entry, loadHdPackConfig());
            const resp = await fetch(url, { cache: 'force-cache' });
            if (resp.ok) {
              const ab = await resp.arrayBuffer();
              const check = await verifyBufferSha256(ab, entry.sha256);
              if (check.ok) buffer = ab;
            }
          }
        }
        if (!buffer) return null;

        const gltf = await new Promise<GLTF>((resolve, reject) => {
          this.gltfLoader!.parse(buffer!, '', resolve, reject);
        });
        const validation = validateGltfSkeleton(gltf, Boolean(options?.requireSkinned));
        if (!validation.valid) {
          this.assetStatuses.set(entryId, {
            id: entryId,
            tier: 'tier2_fallback',
            verification: 'error',
            fallbackId: this.getAssetFallback(entryId),
            lastError: validation.reason,
          });
          return null;
        }
        this.gltfRefCounts.set(entryId, { gltf, refs: 1 });
        this.assetStatuses.set(entryId, {
          id: entryId,
          tier: 'tier1_cached',
          verification: 'unverified_no_hash',
          fallbackId: this.getAssetFallback(entryId),
          lastError: null,
        });
        return gltf;
      } catch (err) {
        this.assetStatuses.set(entryId, {
          id: entryId,
          tier: 'tier2_fallback',
          verification: 'error',
          fallbackId: this.getAssetFallback(entryId),
          lastError: err instanceof Error ? err.message : 'GLTF parse failed',
        });
        return null;
      } finally {
        this.inflightLoads.delete(dedupeKey);
      }
    })();

    this.inflightLoads.set(dedupeKey, promise);
    return promise;
  }

  /**
   * Cache-first texture loader supporting KTX2 (after detectSupport) and standard sRGB/linear images.
   */
  public async loadTextureAsset(
    assetId: string,
    options?: { isColorTexture?: boolean },
  ): Promise<THREE.Texture | null> {
    if (typeof window === 'undefined') return null;
    const dedupeKey = `tex:${assetId}`;
    const inflight = this.inflightLoads.get(dedupeKey) as Promise<THREE.Texture | null> | undefined;
    if (inflight) return inflight;

    const promise = (async (): Promise<THREE.Texture | null> => {
      try {
        const manifest = await this.loadManifest();
        const entry = manifest?.entries.find((e) => e.id === assetId);
        if (!entry) return null;
        const buffer = await this.readCachedArrayBuffer(assetId);
        if (!buffer) return null;

        const blob = new Blob([buffer]);
        const blobUrl = URL.createObjectURL(blob);
        try {
          if (entry.format === 'ktx2') {
            if (!this.ktx2Loader) return null;
            const tex = await this.ktx2Loader.loadAsync(blobUrl);
            tex.colorSpace = options?.isColorTexture ? THREE.SRGBColorSpace : THREE.NoColorSpace;
            tex.needsUpdate = true;
            return tex;
          }
          const tex = await new THREE.TextureLoader().loadAsync(blobUrl);
          tex.colorSpace = options?.isColorTexture !== false ? THREE.SRGBColorSpace : THREE.NoColorSpace;
          tex.needsUpdate = true;
          return tex;
        } finally {
          URL.revokeObjectURL(blobUrl);
        }
      } catch {
        return null;
      } finally {
        this.inflightLoads.delete(dedupeKey);
      }
    })();

    this.inflightLoads.set(dedupeKey, promise);
    return promise;
  }

  /**
   * Cache-first HDR / EXR environment texture loader for PMREM IBL.
   */
  public async tryLoadCachedHdr(entryId = 'env_alpine_hdri'): Promise<THREE.DataTexture | null> {
    if (typeof window === 'undefined') return null;
    const rec = await this.getIndexRecord(entryId);
    if (!rec || (rec.format !== 'hdr' && rec.format !== 'exr')) return null;
    const buffer = await this.readCachedArrayBuffer(entryId);
    if (!buffer) return null;

    const blobUrl = URL.createObjectURL(new Blob([buffer]));
    try {
      const loader = rec.format === 'exr' ? this.exrLoader : this.rgbeLoader;
      if (!loader) return null;
      const tex = await loader.loadAsync(blobUrl);
      tex.mapping = THREE.EquirectangularReflectionMapping;
      return tex;
    } catch {
      return null;
    } finally {
      URL.revokeObjectURL(blobUrl);
    }
  }

  public async loadEnvironmentAsset(entryId = 'env_alpine_hdri'): Promise<THREE.Texture | null> {
    if (!this.renderer) return null;
    const hdrTex = await this.tryLoadCachedHdr(entryId);
    const envTex = this.buildAlpineHdriEnvironment(this.renderer, hdrTex);
    hdrTex?.dispose();
    return envTex;
  }

  public dispose(): void {
    this.cancelDownload();
    this.currentEnvRenderTarget?.dispose();
    this.currentEnvRenderTarget = null;
    this.dracoLoader?.dispose();
    this.ktx2Loader?.dispose();
    this.dracoLoader = null;
    this.ktx2Loader = null;
    this.gltfLoader = null;
    this.rgbeLoader = null;
    this.exrLoader = null;
    this.renderer = null;
    this.scene = null;
    this.gltfRefCounts.clear();
    this.inflightLoads.clear();
  }
}

export const hdAssetPipeline = new HybridHdAssetPipeline();

// =========================================================================
// Phase 1 §14 Canonical Public Asset Pipeline API (wired to singleton)
// =========================================================================

export function initializeAssetPipeline(renderer: THREE.WebGLRenderer, scene?: THREE.Scene): HybridHdAssetPipeline {
  hdAssetPipeline.attachRenderer(renderer, scene);
  return hdAssetPipeline;
}

export function loadManifest(forceRefresh = false): Promise<HdAssetManifest | null> {
  return hdAssetPipeline.loadManifest(forceRefresh);
}

export function loadGLTFAsset(
  assetId: string,
  options?: { requireSkinned?: boolean; allowNetwork?: boolean },
): Promise<GLTF | null> {
  return hdAssetPipeline.tryLoadCachedGltf(assetId, options);
}

export function loadTextureAsset(
  assetId: string,
  options?: { isColorTexture?: boolean },
): Promise<THREE.Texture | null> {
  return hdAssetPipeline.loadTextureAsset(assetId, options);
}

export function loadEnvironmentAsset(assetId = 'env_alpine_hdri'): Promise<THREE.Texture | null> {
  return hdAssetPipeline.loadEnvironmentAsset(assetId);
}

export function getAssetStatus(assetId: string): AssetStatusRecord {
  return hdAssetPipeline.getAssetStatus(assetId);
}

export function getAssetFallback(assetId: string): string {
  return hdAssetPipeline.getAssetFallback(assetId);
}

export function downloadPack(
  packId: string,
  onProgress?: (progress: HdDownloadProgress) => void,
  options?: { signal?: AbortSignal },
): Promise<HdCacheSummary> {
  return hdAssetPipeline.downloadOrVerifyPack(onProgress, { packId, signal: options?.signal });
}

export function verifyAsset(assetId: string): Promise<{ ok: boolean; state: AssetVerificationState; error?: string }> {
  return hdAssetPipeline.verifyAsset(assetId);
}

export function getCacheStats(): Promise<HdCacheSummary> {
  return hdAssetPipeline.getCacheSummary();
}

export function clearAssetCache(): Promise<HdCacheSummary> {
  return hdAssetPipeline.clearCache();
}

export function disposeAssetPipeline(): void {
  hdAssetPipeline.dispose();
}

// =========================================================================
// OPTIONAL DROP-IN GLB/glTF CHARACTER RIG HOOK (public/models/characters/)
// =========================================================================

export const DROP_IN_CHARACTER_GLB_BASE = './models/characters/';
export const DROP_IN_CHARACTER_INDEX_URL = './models/characters/index.json';

interface DropInCharacterIndex {
  characters?: Record<string, string>;
}

let _dropInIndexPromise: Promise<Record<string, string>> | null = null;
let _dropInGltfLoader: GLTFLoader | null = null;

function getDropInGltfLoader(): GLTFLoader {
  if (!_dropInGltfLoader) {
    const draco = new DRACOLoader();
    draco.setDecoderPath(DEFAULT_DRACO_DECODER_PATH);
    _dropInGltfLoader = new GLTFLoader();
    _dropInGltfLoader.setDRACOLoader(draco);
  }
  return _dropInGltfLoader;
}

/**
 * Fetches the lightweight `public/models/characters/index.json` catalog once (200 OK, zero 404 spam).
 * Drop any `.glb` humanoid file into `public/models/characters/` and map its key (e.g. `"kaelen": "kaelen.glb"`)
 * to replace the procedural character rig automatically with zero TypeScript edits.
 */
export async function loadDropInCharacterIndex(forceRefresh = false): Promise<Record<string, string>> {
  if (typeof window === 'undefined' || typeof fetch !== 'function') return {};
  if (_dropInIndexPromise && !forceRefresh) return _dropInIndexPromise;
  _dropInIndexPromise = (async () => {
    try {
      const resp = await fetch(DROP_IN_CHARACTER_INDEX_URL, { cache: 'no-cache' });
      if (!resp.ok) return {};
      const parsed = (await resp.json()) as DropInCharacterIndex | null;
      if (!parsed || typeof parsed !== 'object' || !parsed.characters || typeof parsed.characters !== 'object') {
        return {};
      }
      return { ...parsed.characters };
    } catch {
      return {};
    }
  })();
  return _dropInIndexPromise;
}

export interface DropInCharacterTargetRig {
  root: THREE.Group;
  body: THREE.Group;
  leftLeg: THREE.Group;
  rightLeg: THREE.Group;
  skinnedController?: SkinnedCharacterController | null;
}

/**
 * Non-blocking GLTFLoader + DRACOLoader drop-in humanoid character hook.
 * If a `.glb` exists for `characterKey` (e.g. `'kaelen'`, `'mira'`, `'viper'`, `'viktor'`,
 * `'iron_directorate'`, `'ash_marauders'`, `'obsidian_syndicate'`), loads it via Draco,
 * normalizes scale to 1.82m humanoid height, binds AnimationMixer, hides the procedural meshes,
 * and attaches the skinned GLB cleanly. Returns `null` silently if no GLB is installed.
 */
export async function tryLoadDropInCharacterGlb(
  characterKey: string,
  targetRig: DropInCharacterTargetRig,
  options?: { targetHeightMeters?: number; explicitUrl?: string },
): Promise<SkinnedCharacterController | null> {
  if (typeof window === 'undefined') return null;
  let glbUrl = options?.explicitUrl;
  if (!glbUrl) {
    const catalog = await loadDropInCharacterIndex();
    const fileName = catalog[characterKey];
    if (!fileName || typeof fileName !== 'string') return null;
    glbUrl =
      fileName.startsWith('./') || fileName.startsWith('/') || fileName.startsWith('http')
        ? fileName
        : `${DROP_IN_CHARACTER_GLB_BASE}${fileName.replace(/^\/+/, '')}`;
  }

  try {
    const loader = getDropInGltfLoader();
    const gltf = await loader.loadAsync(glbUrl);
    if (!gltf?.scene) return null;

    const cloned = cloneSkinnedScene(gltf.scene) as THREE.Group;
    const box = new THREE.Box3().setFromObject(cloned);
    const size = new THREE.Vector3();
    box.getSize(size);
    const targetH = options?.targetHeightMeters ?? 1.82;
    if (size.y > 0.05 && Number.isFinite(size.y)) {
      const scale = targetH / size.y;
      cloned.scale.setScalar(scale);
      box.setFromObject(cloned);
      cloned.position.y -= box.min.y;
    }
    cloned.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (mesh.isMesh) {
        mesh.castShadow = true;
        mesh.receiveShadow = true;
      }
    });

    const controller = new SkinnedCharacterController(cloned, gltf.animations ?? []);
    // Hide procedural fallback limbs cleanly while preserving rig pivots
    targetRig.body.visible = false;
    targetRig.leftLeg.visible = false;
    targetRig.rightLeg.visible = false;
    cloned.name = `dropin_glb_${characterKey}`;
    targetRig.root.add(cloned);
    targetRig.skinnedController = controller;
    return controller;
  } catch {
    return null;
  }
}


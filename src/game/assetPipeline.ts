import * as THREE from 'three';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { EXRLoader } from 'three/addons/loaders/EXRLoader.js';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { Sky } from 'three/addons/objects/Sky.js';
import { clone as cloneSkinnedScene } from 'three/addons/utils/SkeletonUtils.js';
import {
  computePbrAnisotropyForQuality,
  configurePbrTextureChannel,
  ensureUv2Attribute,
} from './shaders';
import type { GraphicsQualityPreset } from './types';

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
  const cloned = cloneSkinnedScene(root);
  cloned.traverse((obj) => {
    const skinned = obj as THREE.SkinnedMesh;
    if (skinned.isSkinnedMesh) {
      skinned.frustumCulled = false;
    }
  });
  return cloned;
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
  private moodEnvRenderTargets = new Map<string, THREE.WebGLRenderTarget>();
  private manifest: HdAssetManifest | null = null;
  private dbPromise: Promise<IDBDatabase | null> | null = null;
  private inflightLoads = new Map<string, Promise<unknown>>();
  private missingLocalAssetUrls = new Set<string>();
  private bundledLocalAssetsUnavailable = false;
  private assetStatuses = new Map<string, AssetStatusRecord>();
  private gltfRefCounts = new Map<string, { gltf: GLTF; refs: number }>();
  private activeAbortController: AbortController | null = null;
  private lastVerifiedAt: string | null = null;
  private lastMessage = 'Ready — Built-in Tier-2 AAA procedural models and bundled portraits active.';
  private errorDetail: string | null = null;
  private failedCount = 0;
  private activeStatus: HdPackStatus = 'Bundled';
  private listeners = new Set<(summary: HdCacheSummary) => void>();

  private isRelativeLocalAssetUrl(url: string): boolean {
    return url.startsWith('./') || url.startsWith('/');
  }

  private shouldSkipMissingLocalFetch(
    entry: HdManifestEntry,
    url: string,
    allowNetwork?: boolean,
  ): boolean {
    if (!this.isRelativeLocalAssetUrl(url)) return false;
    if (this.missingLocalAssetUrls.has(url)) return true;
    if (entry.bundled && !allowNetwork && this.bundledLocalAssetsUnavailable) {
      return true;
    }
    return false;
  }

  private markLocalAssetMissing(
    entry: HdManifestEntry,
    url: string,
    status: number,
    allowNetwork?: boolean,
  ): void {
    if (!this.isRelativeLocalAssetUrl(url)) return;
    this.missingLocalAssetUrls.add(url);
    if (entry.bundled && !allowNetwork && status === 404) {
      this.bundledLocalAssetsUnavailable = true;
    }
  }

  public resetLocalAssetNegativeCache(): void {
    this.missingLocalAssetUrls.clear();
    this.bundledLocalAssetsUnavailable = false;
  }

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
      this.rgbeLoader.setDataType(THREE.HalfFloatType);
    }
    if (!this.exrLoader) {
      this.exrLoader = new EXRLoader();
      this.exrLoader.setDataType(THREE.HalfFloatType);
    }
  }

  /**
   * Builds a physically-based Outdoor Atmospheric Sky/Sun/Mountain HDRI IBL environment map
   * using Three.js `Sky` (Preetham Rayleigh/Mie scattering + volumetric cloud layer) baked
   * via `PMREMGenerator.fromScene(envSkyScene, 0.02)`, or from an optional loaded `.hdr`/`.exr`
   * equirectangular texture. Properly disposes temporary sky meshes and prior PMREM targets.
   */
  public clearEnvironmentCache(): void {
    const disposed = new Set<THREE.WebGLRenderTarget>();
    if (this.currentEnvRenderTarget) {
      disposed.add(this.currentEnvRenderTarget);
      try {
        this.currentEnvRenderTarget.dispose();
      } catch {
        // Safe GPU teardown guard
      }
      this.currentEnvRenderTarget = null;
    }
    for (const rt of this.moodEnvRenderTargets.values()) {
      if (!disposed.has(rt)) {
        disposed.add(rt);
        try {
          rt.dispose();
        } catch {
          // Safe GPU teardown guard
        }
      }
    }
    this.moodEnvRenderTargets.clear();
  }

  public buildAlpineHdriEnvironment(
    renderer: THREE.WebGLRenderer,
    hdrTexture?: THREE.DataTexture | null,
    skyOptions?: {
      moodKey?: string;
      sunDirection?: THREE.Vector3;
      turbidity?: number;
      rayleigh?: number;
      mieCoefficient?: number;
      mieDirectionalG?: number;
      groundColorHex?: number;
    },
  ): THREE.Texture {
    const moodKey = !hdrTexture ? skyOptions?.moodKey : undefined;
    if (moodKey) {
      const cachedRT = this.moodEnvRenderTargets.get(moodKey);
      if (cachedRT) {
        this.currentEnvRenderTarget = cachedRT;
        if (this.scene) {
          this.scene.environment = cachedRT.texture;
        }
        return cachedRT.texture;
      }
    }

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
        color: new THREE.Color(1.25, 1.05, 0.80),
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

    if (moodKey) {
      this.moodEnvRenderTargets.set(moodKey, nextEnvRT);
    }
    const prevRT = this.currentEnvRenderTarget;
    this.currentEnvRenderTarget = nextEnvRT;
    if (this.scene) {
      this.scene.environment = nextEnvRT.texture;
    }
    if (prevRT && prevRT !== nextEnvRT) {
      let isCachedMoodRt = false;
      for (const cached of this.moodEnvRenderTargets.values()) {
        if (cached === prevRT) {
          isCachedMoodRt = true;
          break;
        }
      }
      if (!isCachedMoodRt) {
        prevRT.dispose();
      }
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
    this.resetLocalAssetNegativeCache();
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
        if (!buffer) {
          const manifest = await this.loadManifest();
          const entry = manifest?.entries.find((e) => e.id === entryId);
          const shouldFetch = Boolean(entry && (entry.bundled || options?.allowNetwork));
          if (entry && shouldFetch && (entry.format === 'glb' || entry.format === 'gltf')) {
            const url = this.resolveEntryUrl(entry, loadHdPackConfig());
            const isUnbundledLocal = !entry.bundled && this.isRelativeLocalAssetUrl(url);
            if (!isUnbundledLocal && !this.shouldSkipMissingLocalFetch(entry, url, options?.allowNetwork)) {
              const resp = await fetch(url, { cache: 'force-cache' });
              if (resp.ok) {
                const ab = await resp.arrayBuffer();
                if (isValidBinaryAssetBuffer(ab, entry.format)) {
                  const check = await verifyBufferSha256(ab, entry.sha256);
                  if (check.ok) buffer = ab;
                } else {
                  this.markLocalAssetMissing(entry, url, 404, options?.allowNetwork);
                }
              } else {
                this.markLocalAssetMissing(entry, url, resp.status, options?.allowNetwork);
              }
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
          verification: 'verified',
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
   * Cache-first & bundled-local texture loader supporting KTX2 and 1K Poly Haven PBR JPG/PNG/WebP maps.
   */
  public async loadTextureAsset(
    assetId: string,
    options?: {
      isColorTexture?: boolean;
      allowNetwork?: boolean;
      repeatX?: number;
      repeatY?: number;
      anisotropy?: number;
    },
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
        let buffer = await this.readCachedArrayBuffer(assetId);
        if (!buffer && (entry.bundled || options?.allowNetwork)) {
          const url = this.resolveEntryUrl(entry, loadHdPackConfig());
          const isUnbundledLocal = !entry.bundled && this.isRelativeLocalAssetUrl(url);
          if (!isUnbundledLocal && !this.shouldSkipMissingLocalFetch(entry, url, options?.allowNetwork)) {
            const resp = await fetch(url, { cache: 'force-cache' });
            if (resp.ok) {
              const ab = await resp.arrayBuffer();
              if (isValidBinaryAssetBuffer(ab, entry.format)) {
                const check = await verifyBufferSha256(ab, entry.sha256);
                if (check.ok) buffer = ab;
              } else {
                this.markLocalAssetMissing(entry, url, 404, options?.allowNetwork);
              }
            } else {
              this.markLocalAssetMissing(entry, url, resp.status, options?.allowNetwork);
            }
          }
        }
        if (!buffer) return null;

        const mime =
          entry.format === 'jpg'
            ? 'image/jpeg'
            : entry.format === 'png'
              ? 'image/png'
              : entry.format === 'webp'
                ? 'image/webp'
                : 'application/octet-stream';
        const blob = new Blob([buffer], { type: mime });
        const blobUrl = URL.createObjectURL(blob);
        try {
          let tex: THREE.Texture;
          if (entry.format === 'ktx2') {
            if (!this.ktx2Loader) return null;
            tex = await this.ktx2Loader.loadAsync(blobUrl);
          } else {
            tex = await new THREE.TextureLoader().loadAsync(blobUrl);
          }
          const channel = options?.isColorTexture !== false ? 'diff' : 'arm';
          configurePbrTextureChannel(
            tex,
            channel,
            options?.repeatX ?? 1,
            options?.repeatY ?? 1,
            options?.anisotropy ?? 4,
          );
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

  private lastEnvironmentUsedExternalHdri = false;

  public didLastEnvironmentUseExternalHdri(): boolean {
    return this.lastEnvironmentUsedExternalHdri;
  }

  /**
   * Cache-first & bundled-local HDR / EXR environment texture loader for PMREM IBL.
   * Loads `./assets/hd/environments/alpine_golden_hour.hdr` via Three.js HDRLoader/RGBELoader
   * when present on disk or cached, rejecting HTML SPA fallback responses safely.
   */
  public async tryLoadCachedHdr(entryId = 'env_alpine_hdri'): Promise<THREE.DataTexture | null> {
    if (typeof window === 'undefined') return null;
    let format: 'hdr' | 'exr' = 'hdr';
    let buffer: ArrayBuffer | null = null;

    const rec = await this.getIndexRecord(entryId);
    if (rec && (rec.format === 'hdr' || rec.format === 'exr')) {
      format = rec.format;
      buffer = await this.readCachedArrayBuffer(entryId);
    }

    if (!buffer) {
      const manifest = await this.loadManifest();
      const entry = manifest?.entries.find((e) => e.id === entryId);
      if (entry && entry.bundled && (entry.format === 'hdr' || entry.format === 'exr')) {
        format = entry.format;
        try {
          const url = this.resolveEntryUrl(entry, loadHdPackConfig());
          if (!this.shouldSkipMissingLocalFetch(entry, url, false)) {
            const resp = await fetch(url, { cache: 'force-cache' });
            if (resp.ok) {
              const ab = await resp.arrayBuffer();
              if (isValidBinaryAssetBuffer(ab, entry.format)) {
                const check = await verifyBufferSha256(ab, entry.sha256);
                if (check.ok) buffer = ab;
              } else {
                this.markLocalAssetMissing(entry, url, 404, false);
              }
            } else {
              this.markLocalAssetMissing(entry, url, resp.status, false);
            }
          }
        } catch {
          buffer = null;
        }
      }
    }
    if (!buffer) return null;

    const blobUrl = URL.createObjectURL(new Blob([buffer]));
    try {
      const loader = format === 'exr' ? this.exrLoader : this.rgbeLoader;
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
    if (!hdrTex) {
      this.lastEnvironmentUsedExternalHdri = false;
      return null;
    }
    const envTex = this.buildAlpineHdriEnvironment(this.renderer, hdrTex);
    hdrTex.dispose();
    this.lastEnvironmentUsedExternalHdri = true;
    return envTex;
  }

  public didUseExternalHdri(): boolean {
    return this.lastEnvironmentUsedExternalHdri;
  }

  public dispose(): void {
    this.cancelDownload();
    this.clearEnvironmentCache();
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
  options?: {
    isColorTexture?: boolean;
    allowNetwork?: boolean;
    repeatX?: number;
    repeatY?: number;
    anisotropy?: number;
  },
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
// ZERO-BOX / ZERO-BALL / ZERO-TOY-AIRPLANE 3D GLB REPLACEMENT ENGINE
// =========================================================================

/**
 * Validates binary file magic headers so SPA HTML fallback responses (`<!doctype html>`)
 * from Vite dev/preview servers are rejected cleanly before GLTFLoader/HDRLoader/TextureLoader parsing.
 */
export function isValidBinaryAssetBuffer(buffer: ArrayBuffer | Uint8Array, format: HdAssetFormat): boolean {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  if (bytes.byteLength < 8) return false;
  if (format === 'glb') {
    return bytes[0] === 0x67 && bytes[1] === 0x6c && bytes[2] === 0x54 && bytes[3] === 0x46; // "glTF"
  }
  if (format === 'hdr') {
    const header = String.fromCharCode(...bytes.subarray(0, Math.min(16, bytes.byteLength)));
    return header.startsWith('#?RADIANCE') || header.startsWith('#?RGBE');
  }
  if (format === 'exr') {
    return bytes[0] === 0x76 && bytes[1] === 0x2f && bytes[2] === 0x31 && bytes[3] === 0x01;
  }
  if (format === 'jpg') {
    return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  }
  if (format === 'png') {
    return bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
  }
  if (format === 'webp') {
    return (
      bytes[0] === 0x52 &&
      bytes[1] === 0x49 &&
      bytes[2] === 0x46 &&
      bytes[3] === 0x46 &&
      bytes[8] === 0x57 &&
      bytes[9] === 0x45 &&
      bytes[10] === 0x42 &&
      bytes[11] === 0x50
    );
  }
  if (format === 'ktx2') {
    return bytes[0] === 0xab && bytes[1] === 0x4b && bytes[2] === 0x54 && bytes[3] === 0x58;
  }
  if (format === 'gltf') {
    for (let i = 0; i < Math.min(32, bytes.byteLength); i++) {
      const c = bytes[i];
      if (c === 0x20 || c === 0x09 || c === 0x0a || c === 0x0d) continue;
      return c === 0x7b; // '{'
    }
    return false;
  }
  return true;
}

export interface AttachRealGlbOptions {
  /** Force SkeletonUtils.clone() for skinned character/creature rigs (auto-detected if omitted). */
  isSkinned?: boolean;
  /** Semantic name assigned to the attached GLB wrapper group. */
  name?: string;
  /** Optional Y-axis forward alignment rotation in radians applied before bounding-box normalization. */
  forwardRotationY?: number;
  /** Whether real GLB meshes cast shadows (default: true). */
  castShadow?: boolean;
  /** Whether real GLB meshes receive shadows (default: true). */
  receiveShadow?: boolean;
  /** Non-visual/functional gameplay nodes to preserve intact (rotors, muzzle sockets, lights, hitboxes, doors). */
  preserveObjects?: Iterable<THREE.Object3D | null | undefined>;
  /** Optional name regexes for nodes to preserve during primitive purging. */
  preserveNamePatterns?: RegExp[];
  /** Center X/Z around local origin after scaling (default: true). */
  centerXZ?: boolean;
  /** Minimum calibrated envMapIntensity for GLB PBR materials (default: 0.92). */
  envMapIntensity?: number;
  /** Optional footprint clamp (useful for buildings so they fit compound colliders cleanly). */
  maxFootprint?: { width: number; depth: number };
}

export interface AttachRealGlbResult {
  model: THREE.Object3D;
  box: THREE.Box3;
  scale: number;
  purgedMeshCount: number;
  disposedGeometryCount: number;
  disposedMaterialCount: number;
}

let _globalGlbGenerationSeq = 0;

/**
 * Stamps a fresh monotonic generation token onto an entity root before starting an async GLB load.
 * Any older in-flight async load targeting the same root sees a mismatch and self-cancels cleanly.
 */
export function stampGlbGenerationToken(root: THREE.Object3D): number {
  _globalGlbGenerationSeq += 1;
  root.userData.glbMountGeneration = _globalGlbGenerationSeq;
  return _globalGlbGenerationSeq;
}

/**
 * Invalidates any in-flight async GLB loads targeting `root` (e.g. during respawn, customization swap, or disposal).
 */
export function invalidateGlbGenerationToken(root: THREE.Object3D): number {
  _globalGlbGenerationSeq += 1;
  root.userData.glbMountGeneration = _globalGlbGenerationSeq;
  root.userData.glbDisposed = true;
  return _globalGlbGenerationSeq;
}

/**
 * Returns true ONLY if `token` still matches the active mount generation and `root` has not been disposed.
 */
export function isGlbGenerationCurrent(root: THREE.Object3D, token: number): boolean {
  if (!root || root.userData?.glbDisposed) return false;
  return root.userData?.glbMountGeneration === token;
}

/**
 * Safely disposes all non-shared geometries, materials, and GLB-owned textures in an Object3D subtree.
 */
export function disposeObjectSubtree(root: THREE.Object3D): void {
  const disposedGeos = new Set<THREE.BufferGeometry>();
  const disposedMats = new Set<THREE.Material>();
  const disposedTex = new Set<THREE.Texture>();
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    if (mesh.geometry && !mesh.geometry.userData?.sharedCached && !disposedGeos.has(mesh.geometry)) {
      mesh.geometry.dispose();
      disposedGeos.add(mesh.geometry);
    }
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const mat of mats) {
      if (!mat || mat.userData?.sharedCached || disposedMats.has(mat)) continue;
      const std = mat as THREE.MeshStandardMaterial;
      const texList: Array<THREE.Texture | null | undefined> = [
        std.map,
        std.normalMap,
        std.roughnessMap,
        std.metalnessMap,
        std.aoMap,
        std.emissiveMap,
      ];
      for (const tex of texList) {
        if (tex && tex.userData?.ownedByGlb && !tex.userData?.sharedCached && !disposedTex.has(tex)) {
          tex.dispose();
          disposedTex.add(tex);
        }
      }
      mat.dispose();
      disposedMats.add(mat);
    }
  });
}

/**
 * Computes an accurate world-space `Box3` for both static meshes and `SkinnedMesh` hierarchies.
 * Calls `updateMatrixWorld(true)` first and transforms skinned vertices via `mesh.applyBoneTransform()`
 * + `mesh.localToWorld()` so Armature scaling never produces giant, tiny, knee-sunk, or floating models.
 */
export function computeAccurateObjectBounds(root: THREE.Object3D): THREE.Box3 {
  root.updateMatrixWorld(true);
  const box = new THREE.Box3();
  const vertex = new THREE.Vector3();
  const meshBox = new THREE.Box3();

  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh || !mesh.visible || !mesh.geometry) return;
    const posAttr = mesh.geometry.attributes?.position;
    if (!posAttr || posAttr.count === 0) return;

    const skinned = mesh as THREE.SkinnedMesh;
    if (skinned.isSkinnedMesh && skinned.skeleton && typeof skinned.applyBoneTransform === 'function') {
      try {
        skinned.skeleton.update();
        for (let i = 0; i < posAttr.count; i++) {
          vertex.fromBufferAttribute(posAttr, i);
          skinned.applyBoneTransform(i, vertex);
          skinned.localToWorld(vertex);
          if (Number.isFinite(vertex.x) && Number.isFinite(vertex.y) && Number.isFinite(vertex.z)) {
            box.expandByPoint(vertex);
          }
        }
        return;
      } catch {
        // Fall through to standard world-matrix bounds if mock/incomplete skeleton lacks skinIndex/skinWeight
      }
    }

    if (!mesh.geometry.boundingBox) {
      mesh.geometry.computeBoundingBox();
    }
    if (mesh.geometry.boundingBox) {
      meshBox.copy(mesh.geometry.boundingBox).applyMatrix4(mesh.matrixWorld);
      box.union(meshBox);
    }
  });

  if (box.isEmpty()) {
    box.setFromObject(root);
  }
  return box;
}

function sceneHasSkinnedMesh(obj: THREE.Object3D): boolean {
  let found = false;
  obj.traverse((child) => {
    if ((child as THREE.SkinnedMesh).isSkinnedMesh) found = true;
  });
  return found;
}

function collectPreservedObjectSet(
  rootGroup: THREE.Group,
  preserveObjects?: Iterable<THREE.Object3D | null | undefined>,
  preserveNamePatterns?: RegExp[],
): Set<THREE.Object3D> {
  const preserved = new Set<THREE.Object3D>();
  const markTreeAndAncestors = (obj: THREE.Object3D) => {
    preserved.add(obj);
    obj.userData.preserveOnGlbSwap = true;
    obj.traverse((desc) => {
      preserved.add(desc);
      desc.userData.preserveOnGlbSwap = true;
    });
    let cur = obj.parent;
    while (cur && cur !== rootGroup) {
      preserved.add(cur);
      cur = cur.parent;
    }
  };

  if (preserveObjects) {
    for (const item of preserveObjects) {
      if (item) markTreeAndAncestors(item);
    }
  }

  rootGroup.traverse((child) => {
    if (child === rootGroup) return;
    if ((child as THREE.Light).isLight) {
      markTreeAndAncestors(child);
      return;
    }
    if (child.userData?.preserveOnGlbSwap) {
      markTreeAndAncestors(child);
      return;
    }
    if (preserveNamePatterns && child.name) {
      for (const re of preserveNamePatterns) {
        if (re.test(child.name)) {
          markTreeAndAncestors(child);
          break;
        }
      }
    }
  });

  return preserved;
}

function isProceduralPlaceholderMesh(mesh: THREE.Mesh): boolean {
  if (mesh.userData?.isRealGlbAsset) return false;
  const geoType = mesh.geometry?.type ?? '';
  if (
    geoType === 'BoxGeometry' ||
    geoType === 'SphereGeometry' ||
    geoType === 'CylinderGeometry' ||
    geoType === 'ConeGeometry' ||
    geoType === 'CapsuleGeometry' ||
    geoType === 'LatheGeometry' ||
    geoType === 'ExtrudeGeometry' ||
    geoType === 'DodecahedronGeometry' ||
    geoType === 'IcosahedronGeometry' ||
    geoType === 'TorusGeometry' ||
    geoType === 'BufferGeometry'
  ) {
    return true;
  }
  return true;
}

function hardenGlbMaterialForAndroidWebGL2(
  mat: THREE.Material | null | undefined,
  minEnvIntensity: number,
): void {
  const std = mat as THREE.MeshStandardMaterial | undefined;
  if (!std) return;
  if (std.map) {
    std.map.colorSpace = THREE.SRGBColorSpace;
    std.map.needsUpdate = true;
  }
  if (std.emissiveMap) {
    std.emissiveMap.colorSpace = THREE.SRGBColorSpace;
    std.emissiveMap.needsUpdate = true;
  }
  if (std.normalMap) {
    std.normalMap.colorSpace = THREE.NoColorSpace;
    std.normalMap.needsUpdate = true;
  }
  if (std.roughnessMap) {
    std.roughnessMap.colorSpace = THREE.NoColorSpace;
    std.roughnessMap.needsUpdate = true;
  }
  if (std.metalnessMap) {
    std.metalnessMap.colorSpace = THREE.NoColorSpace;
    std.metalnessMap.needsUpdate = true;
  }
  if (std.aoMap) {
    std.aoMap.colorSpace = THREE.NoColorSpace;
    if (typeof std.aoMap.channel === 'number') {
      std.aoMap.channel = 1;
    }
    std.aoMap.needsUpdate = true;
  }
  if (typeof std.envMapIntensity === 'number') {
    const raw = Number.isFinite(std.envMapIntensity) && std.envMapIntensity > 0 ? std.envMapIntensity : minEnvIntensity;
    std.envMapIntensity = Math.max(0.65, Math.min(1.15, raw));
  }
  std.needsUpdate = true;
}

/**
 * Deterministic Zero-Box / Zero-Ball / Zero-Toy-Airplane GLB Replacement Helper:
 * 1. Single-clones skinned GLBs directly via `SkeletonUtils.clone()` (zero double-cloning) or static assets via `.clone(true)`.
 * 2. Computes bone-aware `Box3` via `computeAccurateObjectBounds()` and uniformly scales to `targetHeight` meters.
 * 3. Shifts local pivot so `min.y === 0` (tolerance <= 0.002m, flush with `groundHeightAt(x, z)`) and centers X/Z.
 * 4. Hardens every GLB mesh for Android WebGL2 (`SkinnedMesh.frustumCulled = false`, missing vertex normals auto-computed,
 *    `uv1`+`uv2` attributes guaranteed, `SRGBColorSpace` on color/emissive maps, `NoColorSpace` on linear PBR data maps,
 *    calibrated `envMapIntensity` in `[0.65, 1.15]`).
 * 5. Recursively purges ALL procedural placeholder primitives on `rootGroup` (`visible = false` + non-shared disposal)
 *    while preserving explicitly whitelisted functional hooks (rotors, hitboxes, muzzle sockets, searchlights, doors, downwash, contact shadows, lights).
 */
export function attachRealGlbAndPurgePrimitives(
  rootGroup: THREE.Group,
  glbScene: THREE.Object3D,
  targetHeight: number,
  options?: AttachRealGlbOptions,
): AttachRealGlbResult {
  // Single-clone only: NEVER double-clone SkeletonUtils.clone(scene.clone())!
  const useSkinnedClone = options?.isSkinned ?? sceneHasSkinnedMesh(glbScene);
  const cloned = (useSkinnedClone ? cloneSkinnedScene(glbScene) : glbScene.clone(true)) as THREE.Object3D;
  const wrapper = new THREE.Group();
  wrapper.name = options?.name ?? 'real_glb_asset';
  wrapper.userData.isRealGlbAsset = true;

  cloned.position.set(0, 0, 0);
  cloned.rotation.set(0, options?.forwardRotationY ?? 0, 0);
  cloned.scale.set(1, 1, 1);
  wrapper.add(cloned);
  wrapper.updateMatrixWorld(true);

  const rawBox = computeAccurateObjectBounds(wrapper);
  const rawSize = new THREE.Vector3();
  rawBox.getSize(rawSize);

  let scale = 1.0;
  if (rawSize.y > 0.001 && Number.isFinite(rawSize.y) && targetHeight > 0.05) {
    scale = targetHeight / rawSize.y;
  }
  if (options?.maxFootprint && rawSize.x > 0.001 && rawSize.z > 0.001) {
    const maxScaleX = options.maxFootprint.width / rawSize.x;
    const maxScaleZ = options.maxFootprint.depth / rawSize.z;
    scale = Math.min(scale, maxScaleX, maxScaleZ);
  }
  if (!Number.isFinite(scale) || scale <= 0) scale = 1.0;

  cloned.scale.setScalar(scale);
  wrapper.updateMatrixWorld(true);

  const scaledBox = computeAccurateObjectBounds(wrapper);
  const center = new THREE.Vector3();
  scaledBox.getCenter(center);

  // Shift local pivot so min.y === 0 (exact ground snap) and optionally center X/Z footprint
  if (Number.isFinite(scaledBox.min.y)) {
    cloned.position.y -= scaledBox.min.y;
  }
  if (options?.centerXZ !== false && Number.isFinite(center.x) && Number.isFinite(center.z)) {
    cloned.position.x -= center.x;
    cloned.position.z -= center.z;
  }
  wrapper.updateMatrixWorld(true);
  let finalBox = computeAccurateObjectBounds(wrapper);

  // Secondary micro-snap pass guarantees |min.y| <= 0.002m even with bone-offset armatures
  if (Number.isFinite(finalBox.min.y) && Math.abs(finalBox.min.y) > 0.001) {
    cloned.position.y -= finalBox.min.y;
    wrapper.updateMatrixWorld(true);
    finalBox = computeAccurateObjectBounds(wrapper);
  }

  const castShadow = options?.castShadow !== false;
  const receiveShadow = options?.receiveShadow !== false;
  const minEnvIntensity = Math.max(0.65, Math.min(1.15, options?.envMapIntensity ?? 0.92));

  wrapper.traverse((obj) => {
    obj.userData.isRealGlbAsset = true;
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.castShadow = castShadow;
    mesh.receiveShadow = receiveShadow;
    if ((mesh as THREE.SkinnedMesh).isSkinnedMesh) {
      mesh.frustumCulled = false;
    }
    if (mesh.geometry) {
      if (!mesh.geometry.attributes?.normal) {
        mesh.geometry.computeVertexNormals();
      }
      ensureUv2Attribute(mesh.geometry);
    }
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const mat of mats) {
      hardenGlbMaterialForAndroidWebGL2(mat, minEnvIntensity);
    }
  });

  // Purge / hide all prior procedural primitive placeholders on rootGroup while preserving functional hooks
  const preservedSet = collectPreservedObjectSet(
    rootGroup,
    options?.preserveObjects,
    options?.preserveNamePatterns,
  );
  let purgedMeshCount = 0;
  let disposedGeometryCount = 0;
  let disposedMaterialCount = 0;
  const disposedGeos = new Set<THREE.BufferGeometry>();
  const disposedMats = new Set<THREE.Material>();

  rootGroup.traverse((child) => {
    if (child === rootGroup || preservedSet.has(child)) return;
    if (child.userData?.isRealGlbAsset) return;
    const mesh = child as THREE.Mesh;
    if (!mesh.isMesh) return;
    if (!isProceduralPlaceholderMesh(mesh)) return;

    mesh.visible = false;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    purgedMeshCount += 1;

    if (mesh.geometry && !mesh.geometry.userData?.sharedCached && !disposedGeos.has(mesh.geometry)) {
      mesh.geometry.dispose();
      disposedGeos.add(mesh.geometry);
      disposedGeometryCount += 1;
    }
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const mat of mats) {
      if (mat && !mat.userData?.sharedCached && !disposedMats.has(mat)) {
        mat.dispose();
        disposedMats.add(mat);
        disposedMaterialCount += 1;
      }
    }
  });

  // Remove & dispose any previously attached real GLB wrapper if hot-reloading
  for (const existing of [...rootGroup.children]) {
    if (existing.userData?.isRealGlbAsset && existing.name === wrapper.name) {
      rootGroup.remove(existing);
      disposeObjectSubtree(existing);
    }
  }

  rootGroup.add(wrapper);
  rootGroup.userData.hasRealGlbModel = true;
  rootGroup.userData.hasRealGlb = true;

  return {
    model: wrapper,
    box: finalBox,
    scale,
    purgedMeshCount,
    disposedGeometryCount,
    disposedMaterialCount,
  };
}

// =========================================================================
// DROP-IN & BUNDLED GLB CHARACTER / KODA / VEHICLE / BUILDING HOOKS
// =========================================================================

export const DROP_IN_CHARACTER_GLB_BASE = './models/characters/';
export const DROP_IN_CHARACTER_INDEX_URL = './models/characters/index.json';

interface DropInCharacterIndex {
  models?: Record<string, string | null>;
  characters?: Record<string, string | null>;
}

let _dropInIndexPromise: Promise<Record<string, string>> | null = null;
let _dropInGltfLoader: GLTFLoader | null = null;
const _directGltfCache = new Map<string, Promise<GLTF | null>>();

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
 * Safely fetches and parses a local/drop-in `.glb` URL with magic-byte validation
 * so SPA HTML fallbacks never throw GLTFLoader JSON/binary errors. Deduplicates in-flight loads.
 */
export function loadValidatedDirectGlbUrl(glbUrl: string): Promise<GLTF | null> {
  if (typeof window === 'undefined' || typeof fetch !== 'function' || !glbUrl) {
    return Promise.resolve(null);
  }
  const existing = _directGltfCache.get(glbUrl);
  if (existing) return existing;

  const p = (async (): Promise<GLTF | null> => {
    try {
      const resp = await fetch(glbUrl, { cache: 'force-cache' });
      if (!resp.ok) return null;
      const ab = await resp.arrayBuffer();
      const fmt: HdAssetFormat = glbUrl.toLowerCase().endsWith('.gltf') ? 'gltf' : 'glb';
      if (!isValidBinaryAssetBuffer(ab, fmt)) return null;
      const loader = getDropInGltfLoader();
      const gltf = await new Promise<GLTF>((resolve, reject) => {
        loader.parse(ab, '', resolve, reject);
      });
      return gltf?.scene ? gltf : null;
    } catch {
      return null;
    }
  })();

  _directGltfCache.set(glbUrl, p);
  return p;
}

/**
 * Fetches `public/models/characters/index.json` once (200 OK, zero 404 spam).
 * Supports both `"models"` (written by Vite auto-discovery plugin) and legacy `"characters"` keys.
 */
export async function loadDropInCharacterIndex(forceRefresh = false): Promise<Record<string, string>> {
  if (typeof window === 'undefined' || typeof fetch !== 'function') return {};
  if (_dropInIndexPromise && !forceRefresh) return _dropInIndexPromise;
  _dropInIndexPromise = (async () => {
    try {
      const resp = await fetch(DROP_IN_CHARACTER_INDEX_URL, { cache: 'no-cache' });
      if (!resp.ok) return {};
      const parsed = (await resp.json()) as DropInCharacterIndex | null;
      if (!parsed || typeof parsed !== 'object') return {};
      const merged: Record<string, string> = {};
      const collect = (src?: Record<string, string | null>) => {
        if (!src || typeof src !== 'object') return;
        for (const [k, v] of Object.entries(src)) {
          if (typeof v === 'string' && v.trim().length > 0) {
            merged[k.toLowerCase()] = v.trim();
          }
        }
      };
      collect(parsed.characters);
      collect(parsed.models);
      return merged;
    } catch {
      return {};
    }
  })();
  return _dropInIndexPromise;
}

export interface CharacterGlbResolutionSpec {
  dropInKeys: string[];
  hdManifestId: string;
  targetHeightMeters: number;
}

export const CHARACTER_GLB_ALIAS_TABLE: Record<string, CharacterGlbResolutionSpec> = {
  kaelen: { dropInKeys: ['hero', 'kaelen'], hdManifestId: 'kaelen_voss', targetHeightMeters: 1.82 },
  hero: { dropInKeys: ['hero', 'kaelen'], hdManifestId: 'kaelen_voss', targetHeightMeters: 1.82 },
  mira: { dropInKeys: ['squad_mira', 'mira'], hdManifestId: 'mira_vance', targetHeightMeters: 1.82 },
  squad_mira: { dropInKeys: ['squad_mira', 'mira'], hdManifestId: 'mira_vance', targetHeightMeters: 1.82 },
  viper: { dropInKeys: ['squad_voss', 'viper'], hdManifestId: 'devraj_viper_rao', targetHeightMeters: 1.82 },
  squad_voss: { dropInKeys: ['squad_voss', 'viper'], hdManifestId: 'devraj_viper_rao', targetHeightMeters: 1.82 },
  viktor: { dropInKeys: ['squad_tariq', 'viktor'], hdManifestId: 'viktor_orlov', targetHeightMeters: 1.82 },
  squad_tariq: { dropInKeys: ['squad_tariq', 'viktor'], hdManifestId: 'viktor_orlov', targetHeightMeters: 1.82 },
  iron_directorate: { dropInKeys: ['enemy_grunt', 'iron_directorate'], hdManifestId: 'iron_directorate_scout', targetHeightMeters: 1.82 },
  enemy_grunt: { dropInKeys: ['enemy_grunt', 'iron_directorate'], hdManifestId: 'iron_directorate_scout', targetHeightMeters: 1.82 },
  ash_marauders: { dropInKeys: ['enemy_heavy', 'ash_marauders'], hdManifestId: 'ash_marauders_trooper', targetHeightMeters: 2.05 },
  enemy_heavy: { dropInKeys: ['enemy_heavy', 'ash_marauders'], hdManifestId: 'ash_marauders_trooper', targetHeightMeters: 2.05 },
  obsidian_syndicate: { dropInKeys: ['enemy_grunt', 'obsidian_syndicate'], hdManifestId: 'obsidian_syndicate_trooper', targetHeightMeters: 1.82 },
  boss_vane: { dropInKeys: ['boss_vane'], hdManifestId: 'boss_vane', targetHeightMeters: 2.05 },
  companion_koda: { dropInKeys: ['companion_koda', 'koda'], hdManifestId: 'companion_koda_wolf', targetHeightMeters: 0.80 },
  koda: { dropInKeys: ['companion_koda', 'koda'], hdManifestId: 'companion_koda_wolf', targetHeightMeters: 0.80 },
};

export interface DropInCharacterTargetRig {
  root: THREE.Group;
  body: THREE.Group;
  leftLeg: THREE.Group;
  rightLeg: THREE.Group;
  muzzleFlash?: THREE.Mesh;
  skinnedController?: SkinnedCharacterController | null;
}

/**
 * Resolves and attaches real `.glb` character rigs across BOTH `public/models/characters/`
 * (hero, squad_voss, squad_mira, squad_tariq, enemy_grunt, enemy_heavy, boss_vane) AND
 * `public/assets/hd/characters/` (kaelen_voss, mira_vance, devraj_viper_rao, viktor_orlov,
 * iron_directorate_scout, ash_marauders_trooper, obsidian_syndicate_trooper, boss_vane).
 * Uses `attachRealGlbAndPurgePrimitives` to normalize height (1.82m humanoids, 2.05m heavy/boss),
 * snap `min.y === 0`, purge procedural primitives, and bind `SkinnedCharacterController`.
 */
export async function tryLoadDropInCharacterGlb(
  characterKey: string,
  targetRig: DropInCharacterTargetRig,
  options?: { targetHeightMeters?: number; explicitUrl?: string; castShadow?: boolean },
): Promise<SkinnedCharacterController | null> {
  if (typeof window === 'undefined') return null;
  const genToken = stampGlbGenerationToken(targetRig.root);
  const spec = CHARACTER_GLB_ALIAS_TABLE[characterKey.toLowerCase()];
  const targetH = options?.targetHeightMeters ?? spec?.targetHeightMeters ?? 1.82;

  let gltf: GLTF | null = null;
  if (options?.explicitUrl) {
    gltf = await loadValidatedDirectGlbUrl(options.explicitUrl);
  }
  if (!gltf) {
    const catalog = await loadDropInCharacterIndex();
    const lookupKeys = spec ? spec.dropInKeys : [characterKey.toLowerCase()];
    for (const key of lookupKeys) {
      const fileName = catalog[key];
      if (!fileName) continue;
      const url =
        fileName.startsWith('./') || fileName.startsWith('/') || fileName.startsWith('http')
          ? fileName
          : `${DROP_IN_CHARACTER_GLB_BASE}${fileName.replace(/^\/+/, '')}`;
      gltf = await loadValidatedDirectGlbUrl(url);
      if (gltf) break;
    }
  }
  if (!gltf && spec?.hdManifestId) {
    gltf = await loadGLTFAsset(spec.hdManifestId, { requireSkinned: false, allowNetwork: true });
  }
  if (!gltf?.scene || !isGlbGenerationCurrent(targetRig.root, genToken)) return null;

  targetRig.skinnedController?.dispose();
  const attached = attachRealGlbAndPurgePrimitives(targetRig.root, gltf.scene, targetH, {
    isSkinned: true,
    name: `dropin_glb_${characterKey}`,
    castShadow: options?.castShadow !== false,
    receiveShadow: true,
    preserveObjects: [targetRig.muzzleFlash],
    preserveNamePatterns: [/contact_shadow|muzzle|hitbox|light/i],
  });

  // Also ensure procedural rig limb pivots are hidden cleanly
  targetRig.body.visible = false;
  targetRig.leftLeg.visible = false;
  targetRig.rightLeg.visible = false;

  const controller = new SkinnedCharacterController(attached.model, gltf.animations ?? []);
  targetRig.skinnedController = controller;
  return controller;
}

export interface KodaTargetRig {
  root: THREE.Group;
  bodyGroup: THREE.Group;
  skinnedController?: SkinnedCharacterController | null;
}

/**
 * Loads `companion_koda.glb` (from drop-in index or HD manifest `companion_koda_wolf`),
 * normalizes Koda to exact 0.80m German Shepherd shoulder/crown height with `min.y === 0`,
 * purges procedural primitive meshes, and attaches a SkinnedCharacterController if animated.
 */
export async function tryLoadKodaGlb(
  kodaRig: KodaTargetRig,
  options?: { castShadow?: boolean },
): Promise<SkinnedCharacterController | null> {
  if (typeof window === 'undefined') return null;
  const genToken = stampGlbGenerationToken(kodaRig.root);
  let gltf: GLTF | null = null;
  const catalog = await loadDropInCharacterIndex();
  const dropFile = catalog.companion_koda ?? catalog.koda;
  if (dropFile) {
    const url =
      dropFile.startsWith('./') || dropFile.startsWith('/') || dropFile.startsWith('http')
        ? dropFile
        : `${DROP_IN_CHARACTER_GLB_BASE}${dropFile.replace(/^\/+/, '')}`;
    gltf = await loadValidatedDirectGlbUrl(url);
  }
  if (!gltf) {
    gltf = await loadGLTFAsset('companion_koda_wolf', { requireSkinned: false, allowNetwork: true });
  }
  if (!gltf?.scene || !isGlbGenerationCurrent(kodaRig.root, genToken)) return null;

  kodaRig.skinnedController?.dispose();
  const attached = attachRealGlbAndPurgePrimitives(kodaRig.root, gltf.scene, 0.80, {
    isSkinned: true,
    name: 'real_glb_companion_koda',
    castShadow: options?.castShadow !== false,
    receiveShadow: true,
    preserveNamePatterns: [/contact_shadow|beacon|light/i],
  });
  kodaRig.bodyGroup.visible = false;
  const controller = new SkinnedCharacterController(attached.model, gltf.animations ?? []);
  kodaRig.skinnedController = controller;
  return controller;
}

/**
 * Loads a real static vehicle `.glb` (e.g., `env_tactical_truck` -> `tactical_truck.glb` at ~2.85m),
 * snaps wheels flush to `min.y === 0`, and purges all procedural box/cylinder vehicle placeholders.
 */
export async function tryLoadVehicleGlb(
  vehicleRoot: THREE.Group,
  manifestAssetId: string,
  targetHeightMeters = 2.85,
  options?: { preserveObjects?: Iterable<THREE.Object3D | null | undefined>; castShadow?: boolean },
): Promise<boolean> {
  if (typeof window === 'undefined') return false;
  const genToken = stampGlbGenerationToken(vehicleRoot);
  const gltf = await loadGLTFAsset(manifestAssetId, { requireSkinned: false, allowNetwork: true });
  if (!gltf?.scene || !isGlbGenerationCurrent(vehicleRoot, genToken)) return false;
  attachRealGlbAndPurgePrimitives(vehicleRoot, gltf.scene, targetHeightMeters, {
    isSkinned: false,
    name: `real_glb_${manifestAssetId}`,
    castShadow: options?.castShadow !== false,
    receiveShadow: true,
    preserveObjects: options?.preserveObjects,
    preserveNamePatterns: [/contact_shadow|light|beacon/i],
  });
  return true;
}

export interface BuildingGlbAnchor {
  id: string;
  manifestAssetId:
    | 'env_house_alpine'
    | 'env_brits_house'
    | 'env_town_house'
    | 'env_large_building'
    | 'env_cinema_hall';
  group: THREE.Group;
  targetHeightMeters: number;
  footprintWidth: number;
  footprintDepth: number;
  preserveObjects?: THREE.Object3D[];
}

/**
 * Loads all 5 real architectural building GLBs (`house_alpine`, `brits_house`, `town_house`,
 * `large_building`, `cinema_building`) onto their compound anchors, snapped flush to
 * `groundHeightAt(x, z)` (`min.y === 0`) while purging overlapping procedural box walls.
 */
export async function tryLoadAllBuildingGlbs(
  anchors: BuildingGlbAnchor[],
  options?: { castShadow?: boolean },
): Promise<number> {
  if (typeof window === 'undefined' || !anchors.length) return 0;
  let loadedCount = 0;
  await Promise.all(
    anchors.map(async (anchor) => {
      const genToken = stampGlbGenerationToken(anchor.group);
      const gltf = await loadGLTFAsset(anchor.manifestAssetId, {
        requireSkinned: false,
        allowNetwork: true,
      });
      if (!gltf?.scene || !isGlbGenerationCurrent(anchor.group, genToken)) return;
      attachRealGlbAndPurgePrimitives(anchor.group, gltf.scene, anchor.targetHeightMeters, {
        isSkinned: false,
        name: `real_glb_${anchor.manifestAssetId}`,
        castShadow: options?.castShadow !== false,
        receiveShadow: true,
        preserveObjects: anchor.preserveObjects,
        preserveNamePatterns: [/door|light|lamp/i],
        maxFootprint: {
          width: anchor.footprintWidth * 1.35,
          depth: anchor.footprintDepth * 1.35,
        },
      });
      loadedCount += 1;
    }),
  );
  return loadedCount;
}

export interface PolyHavenPbrTargets {
  terrainMaterials: THREE.MeshStandardMaterial[];
  rockMaterials: THREE.MeshStandardMaterial[];
  roadMaterials: THREE.MeshStandardMaterial[];
  barkMaterials: THREE.MeshStandardMaterial[];
  geometriesNeedingUv2?: THREE.BufferGeometry[];
}

let _lastBoundPbrSetCount = 0;

export function getLastBoundPbrSetCount(): number {
  return _lastBoundPbrSetCount;
}

export function getActiveHdriMode(): 'external-hdr' | 'procedural-pmrem' {
  return hdAssetPipeline.didUseExternalHdri() ? 'external-hdr' : 'procedural-pmrem';
}

export interface ZeroBoxSceneDiagnostics {
  realGlbLoadedCount: number;
  activePrimitiveBoxLeakCount: number;
  hdriMode: 'external-hdr' | 'procedural-pmrem';
  pbrSetsBoundCount: number;
}

/**
 * Lightweight read-only scene scanner used by GEMINI TESTING diagnostics to prove on real
 * Android devices how many real `.glb` assets loaded and confirm ZERO visible procedural
 * primitive meshes remain inside any `hasRealGlb === true` entity root.
 */
export function scanSceneZeroBoxDiagnostics(scene: THREE.Scene | null | undefined): ZeroBoxSceneDiagnostics {
  let realGlbLoadedCount = 0;
  let activePrimitiveBoxLeakCount = 0;
  if (scene) {
    const glbRoots: THREE.Object3D[] = [];
    scene.traverse((obj) => {
      if (obj.userData?.hasRealGlb || obj.userData?.hasRealGlbModel) {
        glbRoots.push(obj);
      }
    });
    realGlbLoadedCount = glbRoots.length;
    for (const root of glbRoots) {
      root.traverse((child) => {
        if (child === root) return;
        if (child.userData?.isRealGlbAsset || child.userData?.preserveOnGlbSwap) return;
        const mesh = child as THREE.Mesh;
        if (!mesh.isMesh) return;
        // Walk ancestors up to root: if any ancestor is hidden or is a real GLB/preserved subtree, not a leak
        let cur: THREE.Object3D | null = mesh;
        while (cur && cur !== root) {
          if (!cur.visible || cur.userData?.isRealGlbAsset || cur.userData?.preserveOnGlbSwap) {
            return;
          }
          cur = cur.parent;
        }
        if (mesh.visible) {
          activePrimitiveBoxLeakCount += 1;
        }
      });
    }
  }
  return {
    realGlbLoadedCount,
    activePrimitiveBoxLeakCount,
    hdriMode: getActiveHdriMode(),
    pbrSetsBoundCount: _lastBoundPbrSetCount,
  };
}

/**
 * Asynchronously binds all 4 Poly Haven 1K PBR texture sets when bundled/cached:
 *   1. `grass_concrete_pavement` -> terrain albedo/ARM/AO
 *   2. `dark_rock_02`            -> steep cliffs & alpine boulders
 *   3. `aerial_asphalt_01`       -> tactical roads & helipads
 *   4. `bark_brown_02`           -> pine tree trunks & timber logs
 * Enforces SRGBColorSpace on `diff`, NoColorSpace on `arm`/`ao`, `uv1`+`uv2` attribute presence,
 * `RepeatWrapping`, trilinear mipmaps, and hardware-clamped anisotropy.
 */
export async function bindPolyHavenPbrTextureSets(
  targets: PolyHavenPbrTargets,
  maxDeviceAnisotropy: number,
  quality: GraphicsQualityPreset = 'high',
): Promise<number> {
  if (typeof window === 'undefined') return 0;
  const aniso = computePbrAnisotropyForQuality(quality, maxDeviceAnisotropy);
  if (targets.geometriesNeedingUv2) {
    for (const geo of targets.geometriesNeedingUv2) {
      ensureUv2Attribute(geo);
    }
  }

  const sets: Array<{
    prefix: string;
    materials: THREE.MeshStandardMaterial[];
    repeatX: number;
    repeatY: number;
  }> = [
    { prefix: 'tex_grass_concrete_pavement', materials: targets.terrainMaterials, repeatX: 26, repeatY: 26 },
    { prefix: 'tex_dark_rock_02', materials: targets.rockMaterials, repeatX: 2.5, repeatY: 2.5 },
    { prefix: 'tex_aerial_asphalt_01', materials: targets.roadMaterials, repeatX: 1.0, repeatY: 18.0 },
    { prefix: 'tex_bark_brown_02', materials: targets.barkMaterials, repeatX: 2.0, repeatY: 3.0 },
  ];

  let appliedSets = 0;
  await Promise.all(
    sets.map(async (s) => {
      if (!s.materials.length) return;
      const [diffTex, armTex, aoTex] = await Promise.all([
        loadTextureAsset(`${s.prefix}_diff_1k`, {
          isColorTexture: true,
          allowNetwork: true,
          repeatX: s.repeatX,
          repeatY: s.repeatY,
          anisotropy: aniso,
        }),
        loadTextureAsset(`${s.prefix}_arm_1k`, {
          isColorTexture: false,
          allowNetwork: true,
          repeatX: s.repeatX,
          repeatY: s.repeatY,
          anisotropy: aniso,
        }),
        loadTextureAsset(`${s.prefix}_ao_1k`, {
          isColorTexture: false,
          allowNetwork: true,
          repeatX: s.repeatX,
          repeatY: s.repeatY,
          anisotropy: aniso,
        }),
      ]);
      if (!diffTex && !armTex && !aoTex) return;

      for (const mat of s.materials) {
        if (diffTex) mat.map = diffTex;
        if (armTex) {
          mat.roughnessMap = armTex;
          mat.metalnessMap = armTex;
          mat.aoMap = aoTex ?? armTex;
        } else if (aoTex) {
          mat.aoMap = aoTex;
        }
        if (mat.aoMap && typeof mat.aoMap.channel === 'number') {
          mat.aoMap.channel = 1;
        }
        mat.aoMapIntensity = Math.max(0.55, mat.aoMapIntensity || 0.72);
        mat.needsUpdate = true;
      }
      appliedSets += 1;
    }),
  );

  _lastBoundPbrSetCount = appliedSets;
  return appliedSets;
}



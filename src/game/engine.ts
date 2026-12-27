import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { SMAAPass } from 'three/addons/postprocessing/SMAAPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import {
  AtmosphereParticleSystem,
  ContactShadowPool,
  DynamicSkyDome,
  HdriLightingManager,
  MOOD_VISUAL_PRESETS,
  PlanarReflectionSurface,
  ShadowSystemController,
  VolumetricFogSystem,
  calibrateScenePbrMaterials,
  computeTierDpr,
  configureRendererColorManagement,
  createColorGradingPasses,
  createSelectiveBloomPass,
  getGraphicsTierProfile,
  syncColorGradingPass,
  syncSelectiveBloomPass,
} from './graphics';
import {
  bindPolyHavenPbrTextureSets,
  hdAssetPipeline,
  initializeAssetPipeline,
  invalidateGlbGenerationToken,
  scanSceneZeroBoxDiagnostics,
  setActiveVisualEnhancerConfig,
  tryLoadAllBuildingGlbs,
  tryLoadDropInCharacterGlb,
  tryLoadKodaGlb,
  tryLoadVehicleGlb,
} from './assetPipeline';
import {
  createProceduralGoldenHourEnvMap,
  disposeCharacterVisualEnhancerCache,
} from './characterVisualEnhancer';
import { SoundEngine } from './audio';
import { bengaliVoice, isCapacitorAndroidPlatform } from './bengaliVoice';
import { safeDeepClone } from '../utils/safeStorage';
import { disposeHelicopter, tryApplyHelicopterGltfOverride, updateTacticalHelicopter } from './helicopter';
import { getWaterStateAt, type WaterInteractionState } from './water';
import { VfxSystem } from './vfxSystem';
import { sharedCinematicDirector } from './cinematicDirector';
import { setNetworkGameplayActive } from './networkBudget';
import type { EngineTelemetrySnapshot, QaControlProbeResult } from './geminiTelemetryStore';
import {
  KavachGuideBot,
  canApplyPlayerDamage,
  checkRestrictedZoneBoundary,
} from './guideBot';
import {
  CAMP_MUSIC_TRACKS,
  DEFAULT_CUSTOMIZATION,
  DEFAULT_SETTINGS,
  DIALOGUE_NODES,
  ENDING_CATALOG,
  INITIAL_SQUAD,
  LIGHTING_MOOD_CATALOG,
  MISSIONS,
  TRAILER_SCENES,
  WEAPON_SKIN_CATALOG,
  WEAPON_TEMPLATES,
  getTranslatedText,
} from './data';
import {
  BuiltWorld,
  HumanoidRig,
  KodaRig,
  PlatformTier,
  VehicleRig,
  acquireSharedPrimitiveCacheUser,
  applyOperatorAppearance,
  buildEnemyModel,
  buildFirstPersonRig,
  buildGermanShepherdModel,
  buildOperatorModel,
  buildSquadmateModel,
  buildWorldEnvironment,
  clearEnemyModelTemplateCache,
  computeGrassCapacity,
  getSharedBoxGeometry,
  getSharedCapsuleGeometry,
  getSharedRingGeometry,
  getSharedSculptedShaftGeometry,
  getSharedSphereGeometry,
  getSquadmatePalette,
  releaseSharedPrimitiveCacheUser,
  updateHumanoidFaceAndEyes,
} from './models';
import {
  AimAssistCandidate,
  BootProgressSnapshot,
  CameraActorVolume,
  ENEMY_DEATH_CONFIG,
  MEDKIT_CONFIG,
  SQUAD_COMMAND_REPLIES,
  WATER_LEVEL,
  WeaponSpringState,
  applyLifeLoss,
  applyMedkitHeal,
  clampToPlayableRadius,
  computeArmoryStudioCameraFrame,
  computeBondInfo,
  computeBuoyantSwimHeight,
  computeDifficultyParams,
  computeEnemyDeathPhase,
  computeEnemyDirectionalFlinch,
  computeSlopeSpeedMultiplier,
  createBootProgressSnapshot,
  evaluateEnding,
  evaluateKodaPetAction,
  evaluateQuickMedkitPurchase,
  CloakSpringState,
  CpuEnhancerPassReport,
  computeCloakSpringStep,
  createCloakSpringState,
  evaluateMagneticAimAssist,
  evaluateRiverbankClimbOut,
  findSafeExteriorSpawnPoint,
  formatCompassBearing,
  groundHeightAt,
  isInSwimmableWater,
  isOverBridgeDeck,
  isWaterAt,
  queryColliderBoxesNearPoint,
  rayIntersectsColliderBoxes,
  resolveBridgeFloorY,
  resolveThirdPersonCameraActorCollision,
  resolveWatchtowerFloorY,
  sanitizeSaveSlotData,
  selectActiveDynamicLights,
  stepGrenadeBallisticBounce,
  stepWeaponSpringInertia,
  QUICK_MEDKIT_CREDIT_COST,
} from './rules';
import {
  AdaptiveQualityState,
  GRAPHICS_PRESET_LABELS,
  applyGyroDeadzoneAndClamp,
  computeGraphicsPresetConfig,
  computeQaFrameStats,
  computeShadowUpdateInterval,
  createAdaptiveQualityState,
  detectHardwareProfile,
  evaluateAdaptiveQualityStep,
  normalizeGraphicsSettings,
} from './shaders';
import {
  ProceduralTextureSet,
  getCachedCanvasTexture,
  getSharedProceduralTextureSet,
  getTextureCacheStats,
  prepareSharedProceduralTextureSetAsync,
} from './textures';
import { onlineService } from './onlineService';
import {
  CameraMode,
  CustomizationState,
  DamagePopupItem,
  DialogueChoice,
  DialogueHistoryEntry,
  DialogueNode,
  EndingId,
  EnemyFaction,
  GamePhase,
  GameSettings,
  HudSnapshot,
  InteractPrompt,
  KodaState,
  MinimapEntity,
  MissionDef,
  MusicMood,
  PlayerPosture,
  RunSummary,
  SaveSlotData,
  SquadMemberState,
  SquadmateId,
  WeaponId,
  WeaponRuntime,
  WeatherType,
} from './types';

interface EnemyActor {
  id: string;
  name: string;
  faction: EnemyFaction;
  isBoss: boolean;
  rig: HumanoidRig;
  pos: THREE.Vector3;
  yaw: number;
  hp: number;
  maxHp: number;
  state: 'patrol' | 'alert' | 'telegraph' | 'attack' | 'ko';
  patrolOrigin: THREE.Vector3;
  patrolAngle: number;
  strafeDir: number;
  stateTimer: number;
  fireCooldown: number;
  hitFlashTimer: number;
  koTimer: number;
  coverTimer: number;
  bossPhase: number;
  laserLine: THREE.Line;
  dead: boolean;
  gaitPhase: number;
  prevX: number;
  prevZ: number;
  flinchPitch: number;
  flinchRoll: number;
  headStaggerPitch: number;
  staggerTimer: number;
  crouchBlend: number;
  collapsePitch: number;
  collapseRoll: number;
  collapseImpactDone: boolean;
  deathElapsed: number;
  soulSpawned: boolean;
  disposed: boolean;
  aiThrottleAccum: number;
}

interface SoulWispEffect {
  group: THREE.Group;
  coreMat: THREE.MeshBasicMaterial;
  moteMat: THREE.MeshBasicMaterial;
  motes: Array<{ mesh: THREE.Mesh; phase: number; radius: number; speed: number; yOffset: number }>;
  origin: THREE.Vector3;
  elapsed: number;
  duration: number;
}

interface MedkitPickup {
  group: THREE.Group;
  pos: THREE.Vector3;
  age: number;
  collected: boolean;
}

interface SquadActor {
  id: SquadmateId;
  rig: HumanoidRig;
  pos: THREE.Vector3;
  homePos: THREE.Vector3;
  yaw: number;
}

interface ParticleSlot {
  active: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
  scale: number;
  color: THREE.Color;
  gravity: number;
}

interface GrenadeProj {
  mesh: THREE.Mesh;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  fuse: number;
}

export interface EngineCallbacks {
  onHudUpdate: (snap: HudSnapshot) => void;
  onDialogueOpen: (node: DialogueNode, history: DialogueHistoryEntry[]) => void;
  onDialogueClose: () => void;
  onCampOpen: () => void;
  onRunEnd: (summary: RunSummary) => void;
  onAutosave: (data: SaveSlotData) => void;
  onSettingsSync?: (settings: GameSettings) => void;
  onBootProgress?: (progress: BootProgressSnapshot) => void;
}

interface ProgressiveBootBundle {
  sound: SoundEngine;
  isSoftwareGl: boolean;
  webglRendererName: string;
  renderer: THREE.WebGLRenderer;
  maxTextureSize: number;
  hardwareTier: string;
  platformTier: PlatformTier;
  scene: THREE.Scene;
  fog: THREE.FogExp2;
  envMapTex: THREE.Texture | null;
  camera: THREE.PerspectiveCamera;
  tacticalFlashlight: THREE.SpotLight;
  hemiLight: THREE.HemisphereLight;
  sunLight: THREE.DirectionalLight;
  fillLight: THREE.DirectionalLight;
  muzzleFlashLight: THREE.PointLight;
  textures: ProceduralTextureSet;
  world: BuiltWorld;
  playerRig: HumanoidRig;
  fpRig: ReturnType<typeof buildFirstPersonRig>;
  kodaRig: KodaRig;
  squadActors: SquadActor[];
  skipSyncCompile?: boolean;
}

function yieldBootFrame(): Promise<void> {
  return new Promise((resolve) => {
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => resolve());
    } else {
      setTimeout(resolve, 4);
    }
  });
}

interface ResilientWebGLInitResult {
  renderer: THREE.WebGLRenderer;
  isSoftwareGl: boolean;
  webglRendererName: string;
  tier: 'tier1_hw_webgl2' | 'tier2_compat_fallback';
}

/**
 * Progressive 3-Tier WebGL Context Initialization:
 *   - Tier 1: Standard Hardware WebGL2 (`antialias: !software`, `high-performance`, `failIfMajorPerformanceCaveat: false`).
 *   - Tier 2: Safe Compatibility / Software-GL Fallback (`webgl2` -> `webgl` -> `experimental-webgl`, `antialias: false`, `powerPreference: 'default'`, `isSoftwareGl = true`, `pixelRatio = 1.0`, shadows & composer disabled).
 *   - Tier 3: Explicit Diagnostic Error summarizing WebGL2, WebGL1, and software context availability so Boot Recovery UI displays actionable detail.
 */
function createResilientWebGLRenderer(): ResilientWebGLInitResult {
  const probeInfo = (() => {
    let hasWebGL2 = false;
    let hasWebGL1 = false;
    try {
      const probeCanvas = document.createElement('canvas');
      const gl2 = probeCanvas.getContext('webgl2', {
        failIfMajorPerformanceCaveat: false,
      });
      if (gl2) {
        hasWebGL2 = true;
        const ext = gl2.getExtension('WEBGL_debug_renderer_info');
        const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl2.RENDERER;
        const rawGpu = String(gl2.getParameter(param) || 'WebGL2').trim();
        const software = /SwiftShader|llvmpipe|softpipe|Basic Render/i.test(rawGpu);
        const compactName = rawGpu
          .replace(/^ANGLE\s*\(([^,]+,\s*)?/i, '')
          .replace(/\)\s*$/, '')
          .slice(0, 42);
        return { hasWebGL2, hasWebGL1: true, software, name: compactName || 'WebGL2' };
      }
      const gl1 =
        probeCanvas.getContext('webgl', { failIfMajorPerformanceCaveat: false }) ||
        probeCanvas.getContext('experimental-webgl', { failIfMajorPerformanceCaveat: false });
      if (gl1) {
        hasWebGL1 = true;
        const wgl = gl1 as WebGLRenderingContext;
        const ext = wgl.getExtension('WEBGL_debug_renderer_info');
        const param = ext ? ext.UNMASKED_RENDERER_WEBGL : wgl.RENDERER;
        const rawGpu = String(wgl.getParameter(param) || 'WebGL1').trim();
        const software = /SwiftShader|llvmpipe|softpipe|Basic Render/i.test(rawGpu);
        const compactName = rawGpu
          .replace(/^ANGLE\s*\(([^,]+,\s*)?/i, '')
          .replace(/\)\s*$/, '')
          .slice(0, 42);
        return { hasWebGL2, hasWebGL1, software, name: compactName || 'WebGL1' };
      }
      return { hasWebGL2, hasWebGL1, software: !isCapacitorAndroidPlatform(), name: 'WebGL Unavailable' };
    } catch {
      return { hasWebGL2, hasWebGL1, software: !isCapacitorAndroidPlatform(), name: 'WebGL Probe Fallback' };
    }
  })();

  const isMobileGpu =
    isCapacitorAndroidPlatform() ||
    (typeof navigator !== 'undefined' && /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || ''));

  let tier1Error: unknown = null;
  try {
    const renderer = new THREE.WebGLRenderer({
      antialias: !probeInfo.software && !isMobileGpu,
      powerPreference: 'high-performance',
      failIfMajorPerformanceCaveat: false,
      alpha: false,
      depth: true,
      stencil: false,
      preserveDrawingBuffer: probeInfo.software,
    });
    return {
      renderer,
      isSoftwareGl: probeInfo.software,
      webglRendererName: probeInfo.name,
      tier: 'tier1_hw_webgl2',
    };
  } catch (err) {
    tier1Error = err;
  }

  // Tier 2: Safe Compatibility / Software-GL Fallback
  const compatAttrs: WebGLContextAttributes = {
    antialias: false,
    powerPreference: 'default',
    failIfMajorPerformanceCaveat: false,
    alpha: false,
    depth: true,
    stencil: false,
    preserveDrawingBuffer: false,
  };
  const fallbackModes: Array<'webgl2' | 'webgl' | 'experimental-webgl'> = [
    'webgl2',
    'webgl',
    'experimental-webgl',
  ];
  let tier2Error: unknown = null;
  for (const mode of fallbackModes) {
    try {
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext(mode, compatAttrs) as WebGLRenderingContext | WebGL2RenderingContext | null;
      if (!ctx) continue;
      const renderer = new THREE.WebGLRenderer({
        canvas,
        context: ctx,
        antialias: false,
        alpha: false,
        depth: true,
        stencil: false,
        preserveDrawingBuffer: false,
      });
      renderer.setPixelRatio(1.0);
      return {
        renderer,
        isSoftwareGl: true,
        webglRendererName: `${probeInfo.name} (${mode} safe fallback)`,
        tier: 'tier2_compat_fallback',
      };
    } catch (err) {
      tier2Error = err;
    }
  }

  // Tier 3: Explicit Diagnostic Error for Recovery UI
  const t1Msg = tier1Error instanceof Error ? tier1Error.message : String(tier1Error || 'unavailable');
  const t2Msg = tier2Error instanceof Error ? tier2Error.message : String(tier2Error || 'null context');
  throw new Error(
    `WebGL context creation failed across all tiers (WebGL2=${probeInfo.hasWebGL2 ? 'detected' : 'unavailable'}, WebGL1=${probeInfo.hasWebGL1 ? 'detected' : 'unavailable'}, SoftwareFallback=failed). Tier1: ${t1Msg}. Tier2: ${t2Msg}.`,
  );
}

// Reusable scratch objects outside the render loop (zero GC)
const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();
const _v4 = new THREE.Vector3();
const _v5 = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _camGoal = new THREE.Vector3();
const _lookGoal = new THREE.Vector3();
const _upAxis = new THREE.Vector3(0, 1, 0);
const _cryptPos = new THREE.Vector3(-64, 0, 44);
const _dummy = new THREE.Object3D();
const _color = new THREE.Color();
const _skyDay = new THREE.Color(0x7ca2bc);
const _skyDusk = new THREE.Color(0xb86e4b);
const _skyNight = new THREE.Color(0x0d1522);
const _skyStorm = new THREE.Color(0x2d3842);
const _fogColor = new THREE.Color(0x526470);
const _tmpColor = new THREE.Color();

export class ThroneEngine {
  private container: HTMLElement;
  private callbacks: EngineCallbacks;
  public sound: SoundEngine;
  private guideBot = new KavachGuideBot();
  private guideTickAccum = 0;
  private lastNarratedTrailerScene = -1;
  private lockedZoneRing: THREE.Mesh | null = null;
  private lockedZoneRingMat: THREE.MeshBasicMaterial | null = null;

  private isSoftwareGl: boolean;
  private webglRendererName = 'WebGL2';
  private cachedGpuVendor = 'UNKNOWN';
  private bootStartedAtMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
  private bootDurationMs = 0;
  private qaSuppressAutosave = false;
  private maxTextureSize = 2048;
  private hardwareTier = 'PC HIGH-POWER';
  private platformTier: PlatformTier = 'desktop_standard';
  private startupIntroActive = false;
  private deferredShaderWarmupDone = false;
  private deferredShaderWarmupScheduled = false;
  private damagePopups: Array<{
    id: number;
    worldPos: THREE.Vector3;
    amount: number;
    isCrit: boolean;
    age: number;
    maxAge: number;
  }> = [];
  private damagePopupNextId = 1;
  private readonly _projVec = new THREE.Vector3();
  private adaptiveQuality: AdaptiveQualityState = createAdaptiveQualityState();
  private adaptiveEvalAccum = 0;
  private atmosphereInitialized = false;
  private shadowFrameCounter = 0;
  private shadowMapUpdateCount = 0;
  private pendingSunShadowDirty = false;
  private lastShadowPlayerX = 0;
  private lastShadowPlayerZ = 0;
  private lastSunUpdateTimeOfDay = -99;
  private lastSunUpdateMood: GameSettings['lightingMood'] | null = null;
  private completedMissionsCache: string[] = [];
  private completedMissionsCacheSize = -1;
  private readonly campfireGroundY = groundHeightAt(2.8, -2.6);
  private readonly wallColliderQueryScratch: number[] = [];
  private readonly contactShadowCache = new Float32Array(32 * 4);
  private contactShadowLastCount = -1;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private envMapTex: THREE.Texture | null = null;
  private envUsesExternalHdri = false;
  private lastBakedEnvMood: GameSettings['lightingMood'] | null = null;
  private readonly envMoodCache = new Map<GameSettings['lightingMood'], THREE.Texture>();
  private pendingPresetTransitionRafId: number | null = null;
  private presetTransitionToken = 0;
  private composer: EffectComposer | null = null;
  private composerRenderTarget: THREE.WebGLRenderTarget | null = null;
  private smaaPass: SMAAPass | null = null;
  private bloomPass: UnrealBloomPass | null = null;
  private colorGradingPass: ShaderPass | null = null;
  private outputPass: OutputPass | null = null;
  private shadowSystem: ShadowSystemController;
  private hdriLighting: HdriLightingManager;
  private planarReflection: PlanarReflectionSurface | null = null;
  private volumetricFog: VolumetricFogSystem | null = null;
  private atmosphereParticles: AtmosphereParticleSystem | null = null;
  private dynamicSkyDome: DynamicSkyDome | null = null;
  private contactShadowPool: ContactShadowPool | null = null;
  private pbrCalibratedQuality: GameSettings['graphicsQuality'] | null = null;
  private currentMsaaSamples = 0;
  private currentAnisotropy = 4;
  private currentLodScale = 1.0;
  private currentShadowMapSize: 512 | 1024 | 2048 | 4096 = 1024;
  private currentBloomScale = 0.5;
  private currentExposureOffset = 0;
  private currentDirectExposure = 0.95;
  private currentSunIntensityBoost = 1.0;
  private currentHemiIntensityBoost = 1.0;
  private currentFogDensityScale = 1.0;
  private currentMicroReliefScale = 1.0;
  private readonly trailerLookCurrent = new THREE.Vector3(-8, 4, -36);
  private actorContactShadows: THREE.InstancedMesh | null = null;
  private textures: ProceduralTextureSet;
  private world: BuiltWorld;

  private sunLight: THREE.DirectionalLight;
  private hemiLight: THREE.HemisphereLight;
  private fillLight: THREE.DirectionalLight;
  private tacticalFlashlight: THREE.SpotLight;
  private fog: THREE.FogExp2;

  // Hero & Companion & Squad & Enemies
  private playerRig: HumanoidRig;
  private fpRig: ReturnType<typeof buildFirstPersonRig>;
  private kodaRig: KodaRig;
  private squadActors: SquadActor[] = [];
  private enemies: EnemyActor[] = [];
  private grenades: GrenadeProj[] = [];
  private grenadeGeo: THREE.SphereGeometry | null = null;
  private grenadeMat: THREE.MeshStandardMaterial | null = null;
  private sharedEnemyLaserGeo: THREE.BufferGeometry | null = null;
  private sharedEnemyLaserMatDefault: THREE.LineBasicMaterial | null = null;
  private sharedEnemyLaserMatSniper: THREE.LineBasicMaterial | null = null;
  private sharedEnemyLaserMatBoss: THREE.LineBasicMaterial | null = null;

  // Zero-GC Particle Pool, Rain Pool, Sunlit Dust Motes & Bullet Tracer Pool
  private particleMesh: THREE.InstancedMesh;
  private particles: ParticleSlot[] = [];
  private particleCursor = 0;
  private rainMesh: THREE.InstancedMesh;
  private rainPositions: Float32Array;
  private dustPoints: THREE.Points;
  private dustSpriteTex: THREE.CanvasTexture | null = null;
  private dustPositions: Float32Array;
  private readonly dustTimeUniform: { value: number } = { value: 0 };
  private readonly dustCapacity = 220;
  private tracers: Array<{ line: THREE.Line; life: number }> = [];
  private tracerCursor = 0;
  private muzzleFlashTimer = 0;
  private muzzleFlashLight: THREE.PointLight;
  private cameraRoll = 0;
  private lastStrafeInput = 0;
  private lastVehicleSteer = 0;
  private isSprintingNow = false;
  private gaitBlend = 0;
  private weaponSwayX = 0;
  private weaponSwayY = 0;
  private weaponRecoilYaw = 0;
  private weaponSpring: WeaponSpringState = {
    swayX: 0,
    swayY: 0,
    velX: 0,
    velY: 0,
    recoilPitch: 0,
    recoilVel: 0,
  };
  private pendingLookYawDelta = 0;
  private pendingLookPitchDelta = 0;
  private pendingRecoilImpulse = 0;
  private smoothShoulderOffset = 0.65;
  private smoothFollowDist = 4.25;
  private cloakSpring: CloakSpringState = createCloakSpringState();
  private prevPlayerYaw = 0;
  private activeDynamicLightCount = 0;
  private activeShadowCasterCount = 0;

  // Zero-GC QA Performance Telemetry Ring Buffer (120 frames)
  private readonly qaFrameTimes = new Float32Array(120);
  private qaFrameCursor = 0;
  private qaFrameCount = 0;
  private qaLastDrawCalls = 0;
  private qaLastTriangles = 0;
  private useComposerActive = false;
  private readonly renderPauseReasons = new Set<string>();
  private loopScheduled = false;
  private postProcDisposalCount = 0;
  private webglContextState: 'ok' | 'lost' | 'restoring' | 'failed' = 'ok';
  private lastValidGraphicsQuality: GameSettings['graphicsQuality'] = 'high';
  private currentDprMultiplier = 1.0;
  private mobileThermalBloomStep: 0 | 1 | 2 = 0;
  private mobileThermalSlowSec = 0;
  private mobileThermalFastSec = 0;
  private activePassNames: string[] = [];
  private lastKodaPetMs: number | null = null;
  private aimAssistLockedTargetId: string | null = null;
  private aimAssistLockedTargetName: string | null = null;
  private aimAssistLockZone: 'slowdown' | 'snap' = 'slowdown';
  private aimAssistSlowdownFactor = 1.0;
  private aimAssistSnapTimer = 0;
  private touchFireActive = false;
  private readonly aimAssistCandidatesBuf: AimAssistCandidate[] = [];
  private underwaterTint = 0;
  private playerWaterState: WaterInteractionState = 'DRY';
  private readonly _tmpCamFwd = new THREE.Vector3();
  private wasSwimming = false;
  private isWading = false;
  private swimOxygen = 100;
  private swimDiveDepth = 0;
  private swimHolstered = false;
  private crosshairSpread = 0;
  private slideTimer = 0;
  private visionMode: 'off' | 'flashlight' | 'nvg' = 'off';
  private squadOrder: 'follow' | 'hold' | 'attack' = 'follow';
  private squadFireCooldown = 0;
  private kodaScoutTimer = 0;
  private customWaypoint: { x: number; z: number } | null = null;
  private waypointBeamMesh: THREE.Mesh | null = null;
  private vfxSystem: VfxSystem | null = null;
  private texturePrewarmQueue: THREE.Texture[] = [];
  private killFeed: Array<{
    id: string;
    killer: string;
    victim: string;
    weapon: string;
    isHeadshot: boolean;
    ttl: number;
  }> = [];
  private waterRippleTimer = 0;
  private waterRipples: Array<{
    mesh: THREE.Mesh;
    mat: THREE.MeshBasicMaterial;
    age: number;
    maxAge: number;
    active: boolean;
  }> = [];
  private waterRippleCursor = 0;

  // Game State
  private phase: GamePhase = 'trailer';
  private settings: GameSettings = { ...DEFAULT_SETTINGS };
  private customization: CustomizationState = safeDeepClone(DEFAULT_CUSTOMIZATION);
  private squadState: SquadMemberState[] = INITIAL_SQUAD.map((s) => ({ ...s }));
  private weapons: Record<WeaponId, WeaponRuntime> = safeDeepClone(WEAPON_TEMPLATES);
  private currentWeaponId: WeaponId = 'carbine';
  private fencePollActive = false;
  private drsFrameAccumMs = 0;
  private drsFrameCount = 0;
  private safetyGovernorDprDrop = 0;
  private lastGovernorQuality: GameSettings['graphicsQuality'] | null = null;
  private readonly hudMinimapScratch: MinimapEntity[] = [];
  private readonly hudMinimapPool: MinimapEntity[] = [];
  private readonly hudSquadScratch: SquadMemberState[] = INITIAL_SQUAD.map((s) => ({ ...s }));
  private readonly hudWeaponsSummaryScratch: Array<{
    id: WeaponId;
    name: string;
    ammo: number;
    reserve: number;
  }> = (Object.keys(WEAPON_TEMPLATES) as WeaponId[]).map((id) => ({
    id,
    name: WEAPON_TEMPLATES[id].name.split(' ')[0],
    ammo: WEAPON_TEMPLATES[id].ammoInMag,
    reserve: WEAPON_TEMPLATES[id].reserveAmmo,
  }));
  private fireCooldown = 0;
  private reloading = false;
  private reloadTimer = 0;

  // Player Physics & Camera
  private playerPos = new THREE.Vector3(0, 0.25, 5.5);
  private playerVel = new THREE.Vector3();
  private playerYaw = 0; // 0 looks North (-Z)
  private cameraPitch = 0.08;
  private cameraMode: CameraMode = 'tps';
  private posture: PlayerPosture = 'standing';
  private grounded = true;
  private coyoteTimer = 0;
  private jumpBufferTimer = 0;
  private stepDist = 0;
  private gaitPhase = 0;
  private squashScale = new THREE.Vector3(1, 1, 1);

  private hp = 100;
  private maxHp = 100;
  private stamina = 100;
  private lives = 3;
  private maxLives = 3;
  private invulnTimer = 0;
  private outOfCombatTimer = 0;
  private checkpointPos = new THREE.Vector3(0, 0.25, 5.5);
  private checkpointName = 'Ashen Clearing Camp';

  // Koda State
  private kodaPos = new THREE.Vector3(1.8, 0.25, 4.4);
  private kodaYaw = -0.35;
  private kodaState: KodaState = 'follow';
  private kodaBondXp = 25;
  private kodaHunger = 78;
  private kodaMorale = 88;
  private kodaActionTimer = 0;
  private kodaLastReaction = 'Alert and watching the ridge';
  private kodaGait = 0;

  // Vehicle
  private activeVehicle: VehicleRig | null = null;
  private nearbyVehicleRepair: { id: string; name: string; hp: number; maxHp: number } | null = null;

  // Campaign / Story
  private currentMissionId = 'm1_ashes';
  private missionKills = 0;
  private totalKills = 0;
  private score = 0;
  private credits = 320;
  private completedMissions = new Set<string>();
  private triggeredCompletionDialogues = new Set<string>();
  private storyFlags = new Set<string>();
  private dialogueChoices: Record<string, string> = {};
  private dialogueHistory: DialogueHistoryEntry[] = [];
  private activeDialogueNode: DialogueNode | null = null;
  private unlockedEndings = new Set<EndingId>();
  private campaignCompleted = false;
  private newGamePlus = false;
  private isMissionReplay = false;
  private customizationPreviewMode = false;
  // Operator Armory close-up studio camera & zero-recompile reusable 3-point studio lighting
  private armoryPreviewOrbitYaw = 0;
  private armoryTargetOrbitYaw = 0;
  private armoryAnchorPos = new THREE.Vector3();
  private armoryBaseYaw = 0;
  private armorySavedState: {
    phase: GamePhase;
    camPos: THREE.Vector3;
    camQuat: THREE.Quaternion;
    camFov: number;
    playerPos: THREE.Vector3;
    playerYaw: number;
    playerVisible: boolean;
    fpVisible: boolean;
    kodaPos: THREE.Vector3;
    kodaYaw: number;
    kodaState: KodaState;
    sunPos: THREE.Vector3;
    sunTargetPos: THREE.Vector3;
    sunColorHex: number;
    sunIntensity: number;
    fillPos: THREE.Vector3;
    fillColorHex: number;
    fillIntensity: number;
    hemiIntensity: number;
    rimPos: THREE.Vector3;
    rimColorHex: number;
    rimIntensity: number;
    rimDistance: number;
  } | null = null;
  // Zero-allocation Third-Person Camera actor collision & 0.75m close-friendly-mesh visibility guard
  private readonly camActorVolumesBuf: CameraActorVolume[] = [];
  private readonly camActorHiddenBuf: boolean[] = [];
  private readonly friendlyHiddenById = new Map<string, boolean>();
  private readonly hiddenFriendlyOriginalVis = new Map<THREE.Object3D, boolean>();
  // Zero-allocation active mission lookup cache
  private cachedMissionId = '';
  private cachedMission: MissionDef = MISSIONS[0];

  // World Atmosphere & Events (Boots in vibrant GTA 6-style Golden Hour clarity)
  private timeOfDay = 17.25; // 0..24
  private currentWeather: WeatherType = 'clear';
  private weatherTimer = 45;
  private thunderTimer = 12;
  private worldEventTimer = 32;
  private worldEventBanner: string | null = null;
  private worldEventBannerTimer = 0;
  private toastMessage: string | null = null;
  private toastTimer = 0;
  private activeSubtitle: { speaker: string; text: string } | null = null;
  private subtitleTimer = 0;
  private campMusicManual = false;
  private musicMood: MusicMood = 'exploration';

  // Juice & Timing
  private frameId = 0;
  private pendingGlSync: WebGLSync | null = null;
  private destroyed = false;
  private webglContextLost = false;
  private lastTimeMs = 0;
  private elapsed = 0;
  private hitstopTimer = 0;
  private cameraTrauma = 0;
  private fovKick = 0;
  private kodaSlopePitch = 0;
  private hitmarkerTimer = 0;
  private headshotMarkerTimer = 0;
  private damageFlash = 0;
  private damageIndicatorAngle = 0;
  private damageIndicatorTimer = 0;
  private weaponKick = 0;
  private weaponIdleTimer = 0;
  private kodaIdleTimer = 0;
  private hudEmitAccum = 0;
  private lastShadowUpdateAtMs = 0;
  private dynamicLightPoolAccum = 0.25;
  private readonly dynamicLightCandidates: Array<{ x: number; z: number; priority: number; enabled: boolean }> = [
    { x: 2.8, z: -2.6, priority: 1, enabled: true },
    { x: -64, z: 44, priority: 0, enabled: true },
    { x: 48, z: -64, priority: 0, enabled: false },
  ];
  private longTaskObserver: PerformanceObserver | null = null;
  private longTaskCount = 0;
  private maxLongTaskMs = 0;
  private lastInputAckMs = 0;
  private pendingPreviewRenderTimer: number | null = null;

  // Enemy Death Rising Soul Wisps + 3D Medkit Pickups + Functional Healing + Crosshair Target Lock + Squad Radio Banner
  private activeSoulWisps: SoulWispEffect[] = [];
  private medkitPickups: MedkitPickup[] = [];
  private medkits: number = MEDKIT_CONFIG.startCount;
  private maxMedkits: number = MEDKIT_CONFIG.maxCount;
  private healingActive = false;
  private healTimer = 0;
  private healFlashTimer = 0;
  private crosshairTargetEnemy = false;
  private squadRadioBanner: { speaker: string; text: string } | null = null;
  private squadRadioTimer = 0;

  // Trailer & Bezier-Eased Cinematic Camera Sweep State
  private trailerTimer = 0;
  private trailerSceneIdx = 0;
  private missionIntroFlyTimer = 0;
  private missionIntroFlyDuration = 2.8;
  private cinematicSweepKind: 'launch' | 'boss_vane' | 'heli_arrival' = 'launch';
  private cinematicSweepLabel: string | null = null;
  private heliRevealTriggered = false;

  // Input State
  private keysHeld = new Set<string>();
  private keysJustPressed = new Set<string>();
  private mouseDown = false;
  private adsHeld = false;
  private mouseAdsHeld = false;
  private touchAdsToggled = false;
  private touchSprintActive = false;
  private touchVehicleLift: -1 | 0 | 1 = 0;
  private isDraggingLook = false;
  private lastPointerX = 0;
  private lastPointerY = 0;
  private virtualMoveX = 0;
  private virtualMoveY = 0;
  private touchMoveX = 0;
  private touchMoveY = 0;
  private gamepadMoveX = 0;
  private gamepadMoveY = 0;
  private gamepadActive = false;
  private uiModalOpen = false;
  private lastGyroGamma: number | null = null;
  private lastGyroBeta: number | null = null;
  private interactPrompt: InteractPrompt | null = null;
  private enemyTelegraphWarning: string | null = null;

  private get isAdsActive(): boolean {
    return this.mouseAdsHeld || this.touchAdsToggled;
  }

  private raycaster = new THREE.Raycaster();
  private resizeObserver: ResizeObserver;

  /**
   * Frame-sliced non-blocking progressive boot factory (Stage B -> C):
   * Yields back to the browser paint loop between heavy WebGL2, PBR texture, world,
   * character, and async shader compilation steps so React UI renders immediately on frame 1.
   */
  public static async createProgressive(
    container: HTMLElement,
    callbacks: EngineCallbacks,
    autostart: boolean,
    opts?: {
      initialSettings?: GameSettings;
      initialCustomization?: CustomizationState;
      signal?: { cancelled: boolean };
      deferShaderWarmup?: boolean;
    },
  ): Promise<ThroneEngine | null> {
    const emitBoot = (stage: BootProgressSnapshot['stage'], err?: string) => {
      callbacks.onBootProgress?.(createBootProgressSnapshot(stage, err));
    };
    const isCancelled = () => Boolean(opts?.signal?.cancelled);
    let renderer: THREE.WebGLRenderer | null = null;
    let textures: ProceduralTextureSet | null = null;
    let envMapTex: THREE.Texture | null = null;
    let world: BuiltWorld | null = null;

    const cleanupPartial = () => {
      try {
        world?.alpineTerrain?.dispose();
        world?.reflectiveWater?.dispose();
        envMapTex?.dispose();
        textures?.dispose();
        renderer?.dispose();
      } catch {
        // ignore partial cleanup errors
      }
    };

    try {
      emitBoot('init_renderer');
      await yieldBootFrame();
      if (isCancelled()) return null;

      const sound = new SoundEngine();
      const glInitResult = createResilientWebGLRenderer();
      const isSoftwareGl = glInitResult.isSoftwareGl;
      const webglRendererName = glInitResult.webglRendererName;
      renderer = glInitResult.renderer;
      const maxTextureSize = renderer.capabilities.maxTextureSize || 2048;
      const glInit = renderer.getContext();
      const maxRenderbufferSize = glInit
        ? Number(glInit.getParameter(glInit.MAX_RENDERBUFFER_SIZE) || maxTextureSize)
        : maxTextureSize;
      const isMobileInit = Boolean(
        opts?.initialSettings?.mobileControlsEnabled || isCapacitorAndroidPlatform(),
      );
      const hwProfile = detectHardwareProfile(
        isMobileInit,
        webglRendererName,
        container.clientWidth || (typeof window !== 'undefined' ? window.innerWidth : 1280),
        renderer.capabilities.getMaxAnisotropy(),
        maxTextureSize,
        typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 4 : 4,
        typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1,
        maxRenderbufferSize,
      );
      const hardwareTier = hwProfile.tierLabel;
      const platformTier: PlatformTier = hwProfile.platformTier;

      renderer.info.autoReset = false;
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.AgXToneMapping;
      renderer.toneMappingExposure = 1.10;
      renderer.shadowMap.enabled = !isSoftwareGl;
      renderer.shadowMap.autoUpdate = false;
      renderer.shadowMap.needsUpdate = !isSoftwareGl;
      renderer.shadowMap.type = isMobileInit ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;
      renderer.setSize(
        container.clientWidth || window.innerWidth,
        container.clientHeight || window.innerHeight,
      );
      renderer.domElement.style.display = 'block';
      renderer.domElement.style.width = '100%';
      renderer.domElement.style.height = '100%';
      container.innerHTML = '';
      container.appendChild(renderer.domElement);

      const scene = new THREE.Scene();
      scene.background = new THREE.Color(0xd98a64);
      const fog = new THREE.FogExp2(0xd98a64, 0.0034);
      scene.fog = fog;

      const aspect =
        (container.clientWidth || window.innerWidth) /
        Math.max(1, container.clientHeight || window.innerHeight);
      const camera = new THREE.PerspectiveCamera(68, aspect, 0.12, isMobileInit ? 185 : 680);
      scene.add(camera);

      const tacticalFlashlight = new THREE.SpotLight(0xfff4dc, 0, 42, Math.PI / 4.8, 0.45, 1.4);
      tacticalFlashlight.position.set(0.18, -0.1, 0);
      tacticalFlashlight.target.position.set(0, 0, -12);
      if (!isMobileInit) {
        camera.add(tacticalFlashlight);
        camera.add(tacticalFlashlight.target);
      }

      const initPreset = opts?.initialSettings?.graphicsQuality ?? 'balanced';
      const disableMobileIbl = isMobileInit && (initPreset === 'performance' || initPreset === 'balanced');

      const hemiLight = new THREE.HemisphereLight(0x87b8ff, 0x3d3024, disableMobileIbl ? 0.9 : 0.72);
      scene.add(hemiLight);

      const sunLight = new THREE.DirectionalLight(0xfff1d6, disableMobileIbl ? 2.6 : 2.35);
      sunLight.position.set(-46, 28, 52);
      sunLight.castShadow = !isSoftwareGl;
      sunLight.shadow.mapSize.set(isMobileInit ? 512 : 1024, isMobileInit ? 512 : 1024);
      sunLight.shadow.camera.near = 5;
      sunLight.shadow.camera.far = 195;
      const sd = isMobileInit ? 42 : 52;
      sunLight.shadow.camera.left = -sd;
      sunLight.shadow.camera.right = sd;
      sunLight.shadow.camera.top = sd;
      sunLight.shadow.camera.bottom = -sd;
      sunLight.shadow.bias = -0.0004;
      sunLight.shadow.normalBias = 0.025;
      scene.add(sunLight);
      scene.add(sunLight.target);

      const fillLight = new THREE.DirectionalLight(0xffae66, 0.24);
      fillLight.position.set(-40, 25, -45);
      if (!isMobileInit) {
        scene.add(fillLight);
      }

      const muzzleFlashLight = new THREE.PointLight(0xffbc68, 0, 14, 1.8);
      if (!isMobileInit) {
        scene.add(muzzleFlashLight);
      }

      // Slice 2: Procedural PBR Textures & Alpine HDRI IBL
      emitBoot('init_textures');
      await yieldBootFrame();
      if (isCancelled()) {
        cleanupPartial();
        return null;
      }

      initializeAssetPipeline(renderer, scene);
      envMapTex = disableMobileIbl ? null : hdAssetPipeline.buildAlpineHdriEnvironment(renderer);
      scene.environment = disableMobileIbl ? null : envMapTex;
      scene.environmentIntensity = disableMobileIbl ? 0 : 0.90;
      textures = await prepareSharedProceduralTextureSetAsync(
        renderer.capabilities.getMaxAnisotropy(),
        maxTextureSize,
        isSoftwareGl,
      );
      if (isCancelled()) {
        cleanupPartial();
        return null;
      }

      // Slice 3: Open-World Terrain, Sky Dome, River, Settlements & Props
      emitBoot('init_world');
      await yieldBootFrame();
      if (isCancelled()) {
        cleanupPartial();
        return null;
      }

      world = buildWorldEnvironment(scene, textures, isSoftwareGl, {
        isMobile: isMobileInit,
        platformTier,
        qualityPreset: opts?.initialSettings?.graphicsQuality,
      });
      if (world.tacticalHeli) {
        void tryApplyHelicopterGltfOverride(world.tacticalHeli);
      }
      const truckVeh = world.vehicles.find((v) => v.type === 'truck');
      if (truckVeh) {
        void tryLoadVehicleGlb(truckVeh.root, 'env_tactical_truck', 2.85);
      }
      if (world.buildingAnchors?.length) {
        void tryLoadAllBuildingGlbs(world.buildingAnchors);
      }
      if (world.pbrTargets) {
        void bindPolyHavenPbrTextureSets(
          world.pbrTargets,
          renderer.capabilities.getMaxAnisotropy(),
          opts?.initialSettings?.graphicsQuality ?? 'high',
        );
      }

      // Slice 4: Hero Operator, First-Person Rig, Koda & Squadmates
      emitBoot('init_characters');
      await yieldBootFrame();
      if (isCancelled()) {
        cleanupPartial();
        return null;
      }

      const initCustom = opts?.initialCustomization ?? DEFAULT_CUSTOMIZATION;
      const playerRig = buildOperatorModel(
        textures,
        initCustom.outfitId,
        initCustom.accessoryId,
        initCustom.weaponSkinId,
      );
      void tryLoadDropInCharacterGlb('kaelen', playerRig);
      const fpRig = buildFirstPersonRig(initCustom.weaponSkinId, textures);
      const kodaRig = buildGermanShepherdModel(textures);
      void tryLoadKodaGlb(kodaRig, {
        furAlbedo: textures.kodaFurAlbedo,
        furNormal: textures.kodaFurNormal,
      });
      const squadActors: SquadActor[] = [];
      const squadSpawns: Array<{ id: SquadmateId; x: number; z: number; yaw: number }> = [
        { id: 'mira', x: -2.4, z: -0.6, yaw: 0.45 },
        { id: 'viper', x: 4.5, z: -4.2, yaw: -0.7 },
        { id: 'viktor', x: -5.2, z: 2.8, yaw: 0.9 },
      ];
      for (const sp of squadSpawns) {
        const rig = buildSquadmateModel(textures, sp.id, 0);
        void tryLoadDropInCharacterGlb(sp.id, rig);
        const y = groundHeightAt(sp.x, sp.z);
        rig.root.position.set(sp.x, y, sp.z);
        rig.root.rotation.y = sp.yaw;
        scene.add(rig.root);
        squadActors.push({
          id: sp.id,
          rig,
          pos: new THREE.Vector3(sp.x, y, sp.z),
          homePos: new THREE.Vector3(sp.x, y, sp.z),
          yaw: sp.yaw,
        });
      }

      // Slice 5: Assemble Engine + Optional Deferred Shader Warm-Up (never blocks Stage 1 intro video!)
      emitBoot('compile_shaders');
      await yieldBootFrame();
      if (isCancelled()) {
        cleanupPartial();
        return null;
      }

      const engine = new ThroneEngine(container, callbacks, autostart, {
        sound,
        isSoftwareGl,
        webglRendererName,
        renderer,
        maxTextureSize,
        hardwareTier,
        platformTier,
        scene,
        fog,
        envMapTex,
        camera,
        tacticalFlashlight,
        hemiLight,
        sunLight,
        fillLight,
        muzzleFlashLight,
        textures,
        world,
        playerRig,
        fpRig,
        kodaRig,
        squadActors,
        skipSyncCompile: true,
      });

      if (opts?.initialSettings) {
        engine.applySettings(opts.initialSettings);
      }
      if (opts?.initialCustomization) {
        engine.applyCustomization(opts.initialCustomization, 0);
      }

      if (!isSoftwareGl && !engine.destroyed && !opts?.deferShaderWarmup) {
        await engine.runDeferredShaderWarmupNow();
      }

      if (isCancelled()) {
        engine.dispose();
        return null;
      }

      emitBoot('ready');
      return engine;
    } catch (err) {
      cleanupPartial();
      const msg = err instanceof Error ? err.message : 'Unexpected WebGL2 startup failure';
      emitBoot('error', msg);
      throw err;
    }
  }

  constructor(
    container: HTMLElement,
    callbacks: EngineCallbacks,
    autostart: boolean,
    preBuilt?: ProgressiveBootBundle,
  ) {
    this.container = container;
    this.callbacks = callbacks;
    acquireSharedPrimitiveCacheUser();
    this.sound = preBuilt ? preBuilt.sound : new SoundEngine();

    if (preBuilt) {
      this.isSoftwareGl = preBuilt.isSoftwareGl;
      this.webglRendererName = preBuilt.webglRendererName;
      this.renderer = preBuilt.renderer;
      this.maxTextureSize = preBuilt.maxTextureSize;
      this.hardwareTier = preBuilt.hardwareTier;
      this.platformTier = preBuilt.platformTier;
      this.scene = preBuilt.scene;
      this.fog = preBuilt.fog;
      this.envMapTex = preBuilt.envMapTex;
      this.lastBakedEnvMood = this.settings.lightingMood;
      if (this.envMapTex) {
        this.envMoodCache.set(this.lastBakedEnvMood, this.envMapTex);
      }
      this.camera = preBuilt.camera;
      this.tacticalFlashlight = preBuilt.tacticalFlashlight;
      this.hemiLight = preBuilt.hemiLight;
      this.sunLight = preBuilt.sunLight;
      this.fillLight = preBuilt.fillLight;
      this.muzzleFlashLight = preBuilt.muzzleFlashLight;
      this.textures = preBuilt.textures;
      this.world = preBuilt.world;
      this.playerRig = preBuilt.playerRig;
      this.fpRig = preBuilt.fpRig;
      this.kodaRig = preBuilt.kodaRig;
      this.squadActors = preBuilt.squadActors;

      this.playerPos.set(0, groundHeightAt(0, 5.5), 5.5);
      this.playerRig.root.position.copy(this.playerPos);
      this.scene.add(this.playerRig.root);

      this.fpRig.root.position.set(0.24, -0.22, -0.42);
      this.fpRig.root.visible = false;
      this.camera.add(this.fpRig.root);

      this.kodaPos.set(1.7, groundHeightAt(1.7, 4.5), 4.5);
      this.kodaRig.root.position.copy(this.kodaPos);
      this.scene.add(this.kodaRig.root);

      void hdAssetPipeline.loadEnvironmentAsset('env_alpine_hdri').then((upgraded) => {
        if (!upgraded || this.destroyed) return;
        this.envUsesExternalHdri = true;
        this.envMapTex = upgraded;
        this.scene.environment = upgraded;
      });
    } else {
      // Synchronous fallback path (preserves backwards compatibility)
      const glSyncResult = createResilientWebGLRenderer();
      this.isSoftwareGl = glSyncResult.isSoftwareGl;
      this.webglRendererName = glSyncResult.webglRendererName;
      this.renderer = glSyncResult.renderer;
      this.maxTextureSize = this.renderer.capabilities.maxTextureSize || 2048;
      const glSync = this.renderer.getContext();
      const syncMaxRb = glSync
        ? Number(glSync.getParameter(glSync.MAX_RENDERBUFFER_SIZE) || this.maxTextureSize)
        : this.maxTextureSize;
      const syncHw = detectHardwareProfile(
        this.isMobilePlatform(),
        this.webglRendererName,
        container.clientWidth || (typeof window !== 'undefined' ? window.innerWidth : 1280),
        this.renderer.capabilities.getMaxAnisotropy(),
        this.maxTextureSize,
        typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 4 : 4,
        typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1,
        syncMaxRb,
      );
      this.hardwareTier = syncHw.tierLabel;
      this.platformTier = syncHw.platformTier;
      this.renderer.info.autoReset = false;
      this.renderer.outputColorSpace = THREE.SRGBColorSpace;
      this.renderer.toneMapping = THREE.AgXToneMapping;
      this.renderer.toneMappingExposure = 1.10;
      this.renderer.setPixelRatio(this.computeTargetPixelRatio());
      this.renderer.shadowMap.enabled = !this.isSoftwareGl;
      this.renderer.shadowMap.autoUpdate = false;
      this.renderer.shadowMap.needsUpdate = !this.isSoftwareGl;
      this.renderer.shadowMap.type = this.isMobilePlatform() ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;
      this.renderer.setSize(container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight);
      this.renderer.domElement.style.display = 'block';
      this.renderer.domElement.style.width = '100%';
      this.renderer.domElement.style.height = '100%';
      container.innerHTML = '';
      container.appendChild(this.renderer.domElement);

      this.scene = new THREE.Scene();
      this.scene.background = new THREE.Color(0xd98a64);
      this.fog = new THREE.FogExp2(0xd98a64, 0.0034);
      this.scene.fog = this.fog;

      const isMobileSync = this.isMobilePlatform();
      const disableMobileSyncIbl =
        isMobileSync &&
        (this.settings.graphicsQuality === 'performance' || this.settings.graphicsQuality === 'balanced');

      initializeAssetPipeline(this.renderer, this.scene);
      this.envMapTex = disableMobileSyncIbl
        ? null
        : (hdAssetPipeline.buildAlpineHdriEnvironment(this.renderer) ??
            createProceduralGoldenHourEnvMap(this.renderer));
      this.scene.environment = disableMobileSyncIbl ? null : this.envMapTex;
      this.scene.environmentIntensity = disableMobileSyncIbl ? 0 : 0.90;
      this.lastBakedEnvMood = this.settings.lightingMood;
      if (this.envMapTex) {
        this.envMoodCache.set(this.lastBakedEnvMood, this.envMapTex);
      }
      if (!disableMobileSyncIbl) {
        void hdAssetPipeline.loadEnvironmentAsset('env_alpine_hdri').then((upgraded) => {
          if (!upgraded || this.destroyed) return;
          this.envUsesExternalHdri = true;
          this.envMapTex = upgraded;
          this.scene.environment = upgraded;
        });
      }

      const aspect = (container.clientWidth || window.innerWidth) / Math.max(1, container.clientHeight || window.innerHeight);
      this.camera = new THREE.PerspectiveCamera(68, aspect, 0.12, isMobileSync ? 185 : 680);
      this.scene.add(this.camera);

      this.tacticalFlashlight = new THREE.SpotLight(0xfff4dc, 0, 42, Math.PI / 4.8, 0.45, 1.4);
      this.tacticalFlashlight.position.set(0.18, -0.1, 0);
      this.tacticalFlashlight.target.position.set(0, 0, -12);
      if (!isMobileSync) {
        this.camera.add(this.tacticalFlashlight);
        this.camera.add(this.tacticalFlashlight.target);
      }

      this.hemiLight = new THREE.HemisphereLight(0x87b8ff, 0x3d3024, disableMobileSyncIbl ? 0.9 : 0.72);
      this.scene.add(this.hemiLight);

      this.sunLight = new THREE.DirectionalLight(0xfff1d6, disableMobileSyncIbl ? 2.6 : 2.35);
      this.sunLight.position.set(-46, 28, 52);
      this.sunLight.castShadow = !this.isSoftwareGl;
      const initShadowSz = isMobileSync ? 512 : 1024;
      this.sunLight.shadow.mapSize.set(initShadowSz, initShadowSz);
      this.sunLight.shadow.camera.near = 5;
      this.sunLight.shadow.camera.far = 195;
      const sd = isMobileSync ? 42 : 52;
      this.sunLight.shadow.camera.left = -sd;
      this.sunLight.shadow.camera.right = sd;
      this.sunLight.shadow.camera.top = sd;
      this.sunLight.shadow.camera.bottom = -sd;
      this.sunLight.shadow.bias = -0.0004;
      this.sunLight.shadow.normalBias = 0.025;
      this.scene.add(this.sunLight);
      this.scene.add(this.sunLight.target);

      this.fillLight = new THREE.DirectionalLight(0xffae66, 0.24);
      this.fillLight.position.set(-40, 25, -45);
      if (!isMobileSync) {
        this.scene.add(this.fillLight);
      }

      this.muzzleFlashLight = new THREE.PointLight(0xffbc68, 0, 14, 1.8);
      if (!isMobileSync) {
        this.scene.add(this.muzzleFlashLight);
      }

      this.textures = getSharedProceduralTextureSet(
        this.renderer.capabilities.getMaxAnisotropy(),
        this.maxTextureSize,
        this.isSoftwareGl,
      );
      this.world = buildWorldEnvironment(this.scene, this.textures, this.isSoftwareGl, {
        isMobile: this.isMobilePlatform(),
        platformTier: this.platformTier,
        qualityPreset: this.settings.graphicsQuality,
      });
      if (this.world.tacticalHeli) {
        void tryApplyHelicopterGltfOverride(this.world.tacticalHeli);
      }
      const truckVehSync = this.world.vehicles.find((v) => v.type === 'truck');
      if (truckVehSync) {
        void tryLoadVehicleGlb(truckVehSync.root, 'env_tactical_truck', 2.85);
      }
      if (this.world.buildingAnchors?.length) {
        void tryLoadAllBuildingGlbs(this.world.buildingAnchors);
      }
      if (this.world.pbrTargets) {
        void bindPolyHavenPbrTextureSets(
          this.world.pbrTargets,
          this.renderer.capabilities.getMaxAnisotropy(),
          this.settings.graphicsQuality,
        );
      }

      this.playerRig = buildOperatorModel(
        this.textures,
        this.customization.outfitId,
        this.customization.accessoryId,
        this.customization.weaponSkinId,
      );
      void tryLoadDropInCharacterGlb('kaelen', this.playerRig);
      this.playerPos.set(0, groundHeightAt(0, 5.5), 5.5);
      this.playerRig.root.position.copy(this.playerPos);
      this.scene.add(this.playerRig.root);

      this.fpRig = buildFirstPersonRig(this.customization.weaponSkinId, this.textures);
      this.fpRig.root.position.set(0.24, -0.22, -0.42);
      this.fpRig.root.visible = false;
      this.camera.add(this.fpRig.root);

      this.kodaRig = buildGermanShepherdModel(this.textures);
      void tryLoadKodaGlb(this.kodaRig, {
        furAlbedo: this.textures.kodaFurAlbedo,
        furNormal: this.textures.kodaFurNormal,
      });
      this.kodaPos.set(1.7, groundHeightAt(1.7, 4.5), 4.5);
      this.kodaRig.root.position.copy(this.kodaPos);
      this.scene.add(this.kodaRig.root);

      const squadSpawns: Array<{ id: SquadmateId; x: number; z: number; yaw: number }> = [
        { id: 'mira', x: -2.4, z: -0.6, yaw: 0.45 },
        { id: 'viper', x: 4.5, z: -4.2, yaw: -0.7 },
        { id: 'viktor', x: -5.2, z: 2.8, yaw: 0.9 },
      ];
      for (const sp of squadSpawns) {
        const rig = buildSquadmateModel(this.textures, sp.id, 0);
        void tryLoadDropInCharacterGlb(sp.id, rig);
        const y = groundHeightAt(sp.x, sp.z);
        rig.root.position.set(sp.x, y, sp.z);
        rig.root.rotation.y = sp.yaw;
        this.scene.add(rig.root);
        this.squadActors.push({
          id: sp.id,
          rig,
          pos: new THREE.Vector3(sp.x, y, sp.z),
          homePos: new THREE.Vector3(sp.x, y, sp.z),
          yaw: sp.yaw,
        });
      }
    }

    // Zero-GC Particle Pool (140 instances)
    const maxParticles = 140;
    this.particleMesh = new THREE.InstancedMesh(
      new THREE.BoxGeometry(0.14, 0.14, 0.14),
      new THREE.MeshBasicMaterial({ color: 0xffffff }),
      maxParticles,
    );
    this.particleMesh.frustumCulled = false;
    for (let i = 0; i < maxParticles; i++) {
      this.particles.push({
        active: false,
        pos: new THREE.Vector3(0, -100, 0),
        vel: new THREE.Vector3(),
        life: 0,
        maxLife: 1,
        scale: 0,
        color: new THREE.Color(0xffffff),
        gravity: 9.8,
      });
      _dummy.position.set(0, -100, 0);
      _dummy.scale.setScalar(0.001);
      _dummy.updateMatrix();
      this.particleMesh.setMatrixAt(i, _dummy.matrix);
    }
    this.scene.add(this.particleMesh);

    // Pooled 3D Rain Streaks (180 instances)
    const rainCount = 180;
    this.rainMesh = new THREE.InstancedMesh(
      new THREE.BoxGeometry(0.025, 0.72, 0.025),
      new THREE.MeshBasicMaterial({ color: 0xbcd4e6, transparent: true, opacity: 0.45 }),
      rainCount,
    );
    this.rainMesh.frustumCulled = false;
    this.rainMesh.visible = false;
    this.rainPositions = new Float32Array(rainCount * 3);
    for (let i = 0; i < rainCount; i++) {
      this.rainPositions[i * 3] = (Math.random() - 0.5) * 44;
      this.rainPositions[i * 3 + 1] = Math.random() * 22;
      this.rainPositions[i * 3 + 2] = (Math.random() - 0.5) * 44;
    }
    this.scene.add(this.rainMesh);

    // Ambient Floating Sunlit Dust Motes around camera (100% GPU vertex shader drift, zero CPU buffer uploads)
    this.dustPositions = new Float32Array(this.dustCapacity * 3);
    const dustPhases = new Float32Array(this.dustCapacity);
    for (let i = 0; i < this.dustCapacity; i++) {
      this.dustPositions[i * 3] = (Math.random() - 0.5) * 34;
      this.dustPositions[i * 3 + 1] = 0.4 + Math.random() * 7.5;
      this.dustPositions[i * 3 + 2] = (Math.random() - 0.5) * 34;
      dustPhases[i] = i % 62.83185;
    }
    const dustGeo = new THREE.BufferGeometry();
    dustGeo.setAttribute('position', new THREE.BufferAttribute(this.dustPositions, 3));
    dustGeo.setAttribute('aDustPhase', new THREE.BufferAttribute(dustPhases, 1));
    const dustSpriteTex = getCachedCanvasTexture('engine:dust_sprite', () => {
      const dustSpriteCanvas = document.createElement('canvas');
      dustSpriteCanvas.width = 32;
      dustSpriteCanvas.height = 32;
      const dCtx = dustSpriteCanvas.getContext('2d');
      if (dCtx) {
        const grad = dCtx.createRadialGradient(16, 16, 1, 16, 16, 15);
        grad.addColorStop(0, 'rgba(255, 244, 214, 1)');
        grad.addColorStop(0.45, 'rgba(255, 228, 179, 0.55)');
        grad.addColorStop(1, 'rgba(255, 228, 179, 0)');
        dCtx.fillStyle = grad;
        dCtx.fillRect(0, 0, 32, 32);
      }
      const tex = new THREE.CanvasTexture(dustSpriteCanvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.needsUpdate = true;
      return tex;
    });
    this.dustSpriteTex = dustSpriteTex;
    const dustMat = new THREE.PointsMaterial({
      color: 0xffe4b3,
      map: dustSpriteTex,
      size: 0.24,
      transparent: true,
      opacity: 0.34,
      alphaTest: 0.01,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    dustMat.customProgramCacheKey = () => 'toi_dust_gpu_v1';
    dustMat.onBeforeCompile = (shader) => {
      shader.uniforms.uDustTime = this.dustTimeUniform;
      shader.vertexShader =
        'uniform float uDustTime;\nattribute float aDustPhase;\n' +
        shader.vertexShader.replace(
          '#include <begin_vertex>',
          `
          #include <begin_vertex>
          float wrappedDustY = 0.4 + mod(max(0.0, transformed.y - 0.4) + uDustTime * 0.16, 7.6);
          transformed.x += sin(uDustTime * 0.65 + aDustPhase) * 0.34;
          transformed.y = wrappedDustY;
          `,
        );
    };
    this.dustPoints = new THREE.Points(dustGeo, dustMat);
    this.dustPoints.frustumCulled = false;
    this.scene.add(this.dustPoints);

    // Exclude heavy particle/rain/dust systems from the Planar 512px water reflection pass
    if (this.world.reflectionSkipObjects) {
      this.world.reflectionSkipObjects.push(this.particleMesh, this.rainMesh, this.dustPoints);
      this.world.reflectiveWater?.setReflectionSkipObjects?.(this.world.reflectionSkipObjects);
    }

    // Pooled Bullet Tracer Streaks (12 reusable zero-GC lines)
    for (let i = 0; i < 12; i++) {
      const geo = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(),
        new THREE.Vector3(0, 0, -1),
      ]);
      const mat = new THREE.LineBasicMaterial({
        color: 0xffe69c,
        transparent: true,
        opacity: 0.94,
      });
      const line = new THREE.Line(geo, mat);
      line.visible = false;
      line.frustumCulled = false;
      this.scene.add(line);
      this.tracers.push({ line, life: 0 });
    }

    // Shared reusable grenade geometry & material (zero per-throw leaks, disposed on engine teardown)
    this.grenadeGeo = new THREE.SphereGeometry(0.14, 8, 8);
    this.grenadeMat = new THREE.MeshStandardMaterial({ color: 0x3a4734, roughness: 0.5, metalness: 0.5 });

    // Reusable lightweight 3D amber perimeter ring for progression-locked zones (Rule D)
    const ringGeo = new THREE.RingGeometry(0.955, 1.0, 48);
    ringGeo.rotateX(-Math.PI / 2);
    this.lockedZoneRingMat = new THREE.MeshBasicMaterial({
      color: 0xf59e0b,
      transparent: true,
      opacity: 0.45,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.lockedZoneRing = new THREE.Mesh(ringGeo, this.lockedZoneRingMat);
    this.lockedZoneRing.visible = false;
    this.lockedZoneRing.renderOrder = 3;
    this.scene.add(this.lockedZoneRing);

    // Single shared InstancedMesh of grounded soft contact shadows (+1 draw call total for Hero, Koda, Squad & Enemies)
    this.contactShadowPool = new ContactShadowPool(32, this.textures.contactShadow);
    this.actorContactShadows = this.contactShadowPool.mesh;
    this.scene.add(this.actorContactShadows);

    // Modular 10-Pillar Graphics Subsystems
    this.shadowSystem = new ShadowSystemController(this.isMobilePlatform());
    this.hdriLighting = new HdriLightingManager();
    this.volumetricFog = new VolumetricFogSystem();
    this.scene.add(this.volumetricFog.shaftsGroup);
    this.atmosphereParticles = new AtmosphereParticleSystem();
    this.scene.add(this.atmosphereParticles.root);
    this.dynamicSkyDome = new DynamicSkyDome(460);
    this.scene.add(this.dynamicSkyDome.mesh);
    if (this.world.skyDome) {
      this.world.skyDome.visible = false;
    }
    this.planarReflection = new PlanarReflectionSurface({
      width: 140,
      depth: 180,
      waterLevelY: WATER_LEVEL - 0.04,
      tintColorHex: 0x3b5968,
    });
    configureRendererColorManagement(this.renderer, this.settings.lightingMood);

    // Pooled water surface ripple rings (10 reusable zero-GC meshes for swimming & wading FX)
    const waterRingGeo = new THREE.RingGeometry(0.18, 0.27, 20);
    waterRingGeo.rotateX(-Math.PI / 2);
    for (let i = 0; i < 10; i++) {
      const rMat = new THREE.MeshBasicMaterial({
        color: 0xdcf4ff,
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const rMesh = new THREE.Mesh(waterRingGeo, rMat);
      rMesh.visible = false;
      rMesh.renderOrder = 2;
      this.scene.add(rMesh);
      this.waterRipples.push({ mesh: rMesh, mat: rMat, age: 0, maxAge: 1.0, active: false });
    }

    // Custom 3D Gold Waypoint Beacon Beam (toggled via Topographic Tactical Map)
    const beamGeo = getSharedSculptedShaftGeometry(0.28, 0.46, 36, 12, true, 0, Math.PI * 2, 1.0);
    const beamMat = new THREE.MeshBasicMaterial({
      color: 0xfbbf24,
      transparent: true,
      opacity: 0.42,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.waypointBeamMesh = new THREE.Mesh(beamGeo, beamMat);
    this.waypointBeamMesh.visible = false;
    this.waypointBeamMesh.renderOrder = 3;
    this.scene.add(this.waypointBeamMesh);

    // Pooled GPU-InstancedMesh VFX Suite (sparks, dust, shockwaves, slash ribbon, embers, portal, heal pulse)
    this.vfxSystem = new VfxSystem({
      isMobile: isCapacitorAndroidPlatform(),
      isSoftwareGl: this.isSoftwareGl,
      enableEmbers: !this.isSoftwareGl,
      enableSunShafts: !this.isSoftwareGl && !isCapacitorAndroidPlatform(),
    });
    this.scene.add(this.vfxSystem.root);

    // Connect centralized Bengali voice engine & music ducking
    bengaliVoice.initialize();
    bengaliVoice.setDuckCallback((token, active) => this.sound.setVoiceDuck(token, active));
    this.guideBot.setEnabled(this.settings.guideBotEnabled);
    this.guideBot.resetCampaignState(this.currentMissionId, [], false);

    // Spawn initial world enemy patrols across all 3 factions for trailer flyover
    if (!autostart) {
      this.spawnMissionEnemies('m1_ashes');
    }

    // Auto-detect touch devices for mobile controls & default Balanced (Medium) single-pass fast path
    // so mobile devices boot instantly without EffectComposer stall (High / Ultra / Ultra Legend stay selectable)
    const isTouchCapable =
      typeof window !== 'undefined' &&
      ('ontouchstart' in window ||
        navigator.maxTouchPoints > 0 ||
        Boolean(window.matchMedia?.('(pointer: coarse)').matches));
    if (isTouchCapable) {
      this.settings.mobileControlsEnabled = true;
      this.settings.graphicsQuality = 'balanced';
      this.settings.graphics = 'medium';
    }

    // Lazily initialize or bypass Cinematic Post-Processing Pipeline based on active preset & GPU capability
    this.applyGraphicsRuntimePreset(true, { suppressTransitionPause: true });

    // Pre-warm shaders asynchronously via compileAsync so constructor never blocks Android main thread
    if (!this.isSoftwareGl && !preBuilt?.skipSyncCompile) {
      this.warmupShadersAsync();
    }

    // Bind listeners
    this.bindEvents();
    this.initLongTaskObserver();
    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(this.container);

    // Initial phase
    if (autostart) {
      this.startNewGame('m1_ashes', true);
    } else {
      this.setPhase('trailer');
      this.positionTrailerCamera(0);
    }

    // Cache GPU vendor string once safely (never throws if extension unavailable)
    try {
      const gl = this.renderer.getContext();
      const dbg = gl.getExtension('WEBGL_debug_renderer_info');
      if (dbg) {
        const vend = gl.getParameter(dbg.UNMASKED_VENDOR_WEBGL);
        if (typeof vend === 'string' && vend.trim()) {
          this.cachedGpuVendor = vend.trim();
        }
      }
    } catch {
      this.cachedGpuVendor = 'UNKNOWN';
    }

    this.lastTimeMs = performance.now();
    this.bootDurationMs = Math.max(1, Math.round(this.lastTimeMs - this.bootStartedAtMs));
    this.emitHud();
    this.scheduleNextFrame();
  }

  private initPostProcessing(
    width: number,
    height: number,
    targetMsaaSamples: 0 | 2 | 4,
    _enableGtao: boolean,
    _enableSmaa: boolean,
  ): void {
    this.disposePostProcessingResources();
    if (this.isSoftwareGl) return;

    try {
      const safeW = Math.max(1, Math.floor(width));
      const safeH = Math.max(1, Math.floor(height));
      const gl = this.renderer.getContext();
      const isWebGL2 = this.renderer.capabilities.isWebGL2;
      const supportsHalfFloat =
        isWebGL2 ||
        Boolean(gl.getExtension('EXT_color_buffer_half_float')) ||
        Boolean(gl.getExtension('EXT_color_buffer_float'));
      const maxSamples = isWebGL2
        ? Math.min(4, Number((this.renderer.capabilities as unknown as { maxSamples?: number }).maxSamples ?? 4))
        : 0;
      let resolvedSamples = isWebGL2 ? Math.min(targetMsaaSamples, maxSamples) : 0;
      let resolvedTargetType: THREE.TextureDataType = supportsHalfFloat
        ? THREE.HalfFloatType
        : THREE.UnsignedByteType;

      const buildValidatedComposerTarget = (
        type: THREE.TextureDataType,
        samples: number,
      ): THREE.WebGLRenderTarget => {
        const rt = new THREE.WebGLRenderTarget(safeW, safeH, {
          type,
          depthBuffer: true,
          stencilBuffer: false,
          samples,
        });
        // Validate WebGL2 framebuffer completeness immediately so unsupported HalfFloat+MSAA combos
        // fall back cleanly without ever reducing main-scene resolution.
        const prevRt = this.renderer.getRenderTarget();
        this.renderer.setRenderTarget(rt);
        const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
        this.renderer.setRenderTarget(prevRt);
        if (status !== gl.FRAMEBUFFER_COMPLETE) {
          rt.dispose();
          throw new Error(`Framebuffer incomplete: 0x${status.toString(16)}`);
        }
        return rt;
      };

      try {
        this.composerRenderTarget = buildValidatedComposerTarget(resolvedTargetType, resolvedSamples);
      } catch {
        resolvedSamples = 0;
        resolvedTargetType = THREE.UnsignedByteType;
        this.composerRenderTarget = new THREE.WebGLRenderTarget(safeW, safeH, {
          type: resolvedTargetType,
          depthBuffer: true,
          stencilBuffer: false,
          samples: 0,
        });
      }
      this.currentMsaaSamples = resolvedSamples;

      const composer = new EffectComposer(this.renderer, this.composerRenderTarget);
      const pr = this.computeTargetPixelRatio();
      composer.setPixelRatio(pr);
      composer.setSize(safeW, safeH);

      const tierProfile = getGraphicsTierProfile(this.settings.graphicsQuality);
      const passNames: string[] = [];
      const renderPass = new RenderPass(this.scene, this.camera);
      composer.addPass(renderPass);
      passNames.push('RenderPass');

      // Half-resolution selective bloom cap for cool mobile thermals & sustained 60 FPS (zero screen-space AO)
      const halfW = Math.max(1, Math.floor(safeW / 2));
      const halfH = Math.max(1, Math.floor(safeH / 2));
      const bloomPass = createSelectiveBloomPass(halfW * 2, halfH * 2, tierProfile);
      composer.addPass(bloomPass);
      passNames.push('UnrealBloomPass');

      // SMAA Honesty Policy: only attach SMAAPass when hardware WebGL2 MSAA is absent (resolvedSamples === 0)
      if (resolvedSamples === 0) {
        try {
          const smaaPass = new SMAAPass();
          composer.addPass(smaaPass);
          this.smaaPass = smaaPass;
          passNames.push('SMAAPass');
        } catch {
          this.smaaPass = null;
        }
      }

      const { outputPass, gradingPass } = createColorGradingPasses();
      composer.addPass(outputPass);
      composer.addPass(gradingPass);
      passNames.push('OutputPass', 'ColorGradingPass');

      this.composer = composer;
      this.bloomPass = bloomPass;
      this.outputPass = outputPass;
      this.colorGradingPass = gradingPass;
      this.activePassNames = passNames;
    } catch {
      this.disposePostProcessingResources();
    }
  }

  private disposePostProcessing(): void {
    this.disposePostProcessingResources();
  }

  private disposePostProcessingResources(): void {
    const hadResources = Boolean(
      this.composer ||
        this.composerRenderTarget ||
        this.smaaPass ||
        this.bloomPass ||
        this.outputPass ||
        this.colorGradingPass,
    );
    const disposedSet = new Set<unknown>();
    const safeDisposePass = (pass: unknown): void => {
      if (!pass || disposedSet.has(pass)) return;
      disposedSet.add(pass);
      const p = pass as { dispose?: () => void };
      if (typeof p.dispose === 'function') {
        try {
          p.dispose();
        } catch {
          // Safe GPU teardown guard
        }
      }
    };

    if (this.composer && Array.isArray(this.composer.passes)) {
      for (const pass of this.composer.passes) {
        safeDisposePass(pass);
      }
    }
    safeDisposePass(this.smaaPass);
    safeDisposePass(this.bloomPass);
    safeDisposePass(this.outputPass);
    safeDisposePass(this.colorGradingPass);

    this.smaaPass = null;
    this.bloomPass = null;
    this.outputPass = null;
    this.colorGradingPass = null;

    if (this.composer) {
      try {
        this.composer.dispose();
      } catch {
        // Safe GPU teardown guard
      }
      this.composer = null;
    }
    if (this.composerRenderTarget) {
      try {
        this.composerRenderTarget.dispose();
      } catch {
        // Safe GPU teardown guard
      }
      this.composerRenderTarget = null;
    }
    this.currentMsaaSamples = 0;
    this.activePassNames = [];

    if (this.renderer) {
      try {
        this.renderer.setRenderTarget(null);
        this.renderer.setScissorTest(false);
        const w = Math.max(1, Math.floor(this.container.clientWidth || window.innerWidth || 1280));
        const h = Math.max(1, Math.floor(this.container.clientHeight || window.innerHeight || 720));
        this.renderer.setViewport(0, 0, w, h);
      } catch {
        // Ignore if context is already lost
      }
    }

    if (hadResources) {
      this.postProcDisposalCount += 1;
    }
  }

  private cullDistantDynamicActors(): void {
    const cx = this.camera.position.x;
    const cz = this.camera.position.z;
    const isPlaying = this.phase === 'playing';
    const isMobile = this.isMobilePlatform();
    const lodMult = this.currentLodScale;
    const enemyMaxDist = (isPlaying ? (isMobile ? 40 : 56) : 128) * lodMult;
    const propMaxDist = (isPlaying ? (isMobile ? 35 : 50) : 128) * lodMult;
    const enemyMaxDistSq = enemyMaxDist * enemyMaxDist;
    const propMaxDistSq = propMaxDist * propMaxDist;

    for (let i = 0; i < this.enemies.length; i++) {
      const en = this.enemies[i];
      if (en.dead) {
        en.rig.root.visible = false;
        en.laserLine.visible = false;
        continue;
      }
      const dx = en.pos.x - cx;
      const dz = en.pos.z - cz;
      const inRange = dx * dx + dz * dz <= enemyMaxDistSq;
      en.rig.root.visible = inRange;
      if (!inRange) {
        en.laserLine.visible = false;
      }
    }

    for (let i = 0; i < this.world.barrels.length; i++) {
      const b = this.world.barrels[i];
      if (b.exploded) {
        b.mesh.visible = false;
        continue;
      }
      const dx = b.pos.x - cx;
      const dz = b.pos.z - cz;
      b.mesh.visible = dx * dx + dz * dz <= propMaxDistSq;
    }

    for (let i = 0; i < this.world.intelItems.length; i++) {
      const it = this.world.intelItems[i];
      if (it.collected) {
        it.mesh.visible = false;
        continue;
      }
      const dx = it.pos.x - cx;
      const dz = it.pos.z - cz;
      it.mesh.visible = dx * dx + dz * dz <= propMaxDistSq;
    }

    const birdMaxDist = (isPlaying ? (isMobile ? 24 : 50) : 128) * lodMult;
    const birdMaxDistSq = birdMaxDist * birdMaxDist;
    for (let i = 0; i < this.world.wildlife.length; i++) {
      const wl = this.world.wildlife[i];
      const dx = wl.mesh.position.x - cx;
      const dz = wl.mesh.position.z - cz;
      const maxDistSq = wl.type === 'bird' ? birdMaxDistSq : propMaxDistSq;
      wl.mesh.visible = !isPlaying || dx * dx + dz * dz <= maxDistSq;
    }

    const vehicleRange = (isPlaying ? (isMobile ? 36 : 72) : 136) * Math.max(1, lodMult);
    const vehicleMaxDistSq = vehicleRange * vehicleRange;
    for (let i = 0; i < this.world.vehicles.length; i++) {
      const v = this.world.vehicles[i];
      if (v === this.activeVehicle) {
        v.root.visible = true;
        continue;
      }
      if (v === this.world.tacticalHeli && this.world.tacticalHeli.heli.activeRoute !== null) {
        v.root.visible = true;
        continue;
      }
      const dx = v.root.position.x - cx;
      const dz = v.root.position.z - cz;
      v.root.visible = !isPlaying || dx * dx + dz * dz <= vehicleMaxDistSq;
    }

    const buildings = this.world.buildingCullEntries;
    if (buildings && buildings.length > 0) {
      const buildingRange = 48 * Math.max(1, lodMult);
      const buildingMaxDistSq = buildingRange * buildingRange;
      for (let i = 0; i < buildings.length; i++) {
        const b = buildings[i];
        if (!isPlaying || !isMobile) {
          b.obj.visible = true;
          continue;
        }
        const dx = b.x - cx;
        const dz = b.z - cz;
        b.obj.visible = dx * dx + dz * dz <= buildingMaxDistSq;
      }
    }

    // CPU & GPU Enhancer real small-prop & distant debris culling (<= 85m max on mobile, 38m when enhancer active)
    const enhancerOn = this.settings.cpuEnhancerEnabled !== false;
    const smallPropMaxDist = enhancerOn ? 38 : isMobile ? 85 : 140;
    const smallPropMaxDistSq = smallPropMaxDist * smallPropMaxDist;
    const smallProps = this.world.smallPropObjects;
    if (smallProps && smallProps.length > 0) {
      for (let i = 0; i < smallProps.length; i++) {
        const entry = smallProps[i];
        if (!enhancerOn) {
          entry.obj.visible = true;
          continue;
        }
        const dx = entry.pos.x - cx;
        const dz = entry.pos.z - cz;
        entry.obj.visible = dx * dx + dz * dz <= smallPropMaxDistSq;
      }
    }

    // Update single-draw-call grounded contact shadows (dirty-checked so stationary frames skip GPU uploads)
    if (this.actorContactShadows) {
      let idx = 0;
      let anyMatrixChanged = false;
      const cache = this.contactShadowCache;
      const pushContact = (x: number, y: number, z: number, sx: number, sz: number) => {
        if (idx >= 32) return;
        const off = idx * 4;
        const samePos =
          idx < this.contactShadowLastCount &&
          Math.abs(cache[off] - x) <= 0.008 &&
          Math.abs(cache[off + 1] - y) <= 0.008 &&
          Math.abs(cache[off + 2] - z) <= 0.008 &&
          Math.abs(cache[off + 3] - sx) <= 0.002;
        if (samePos) {
          idx += 1;
          return;
        }
        const floorY = resolveBridgeFloorY(x, z, y, groundHeightAt(x, z), this.world.bridgeDecks);
        const heightGap = Math.max(0, y - floorY);
        if (heightGap > 3.2) return;
        const shrink = Math.max(0.42, 1 - heightGap * 0.16);
        cache[off] = x;
        cache[off + 1] = y;
        cache[off + 2] = z;
        cache[off + 3] = sx;
        _dummy.position.set(x, floorY + 0.035, z);
        _dummy.rotation.set(0, 0, 0);
        _dummy.scale.set(sx * shrink, 1, sz * shrink);
        _dummy.updateMatrix();
        this.actorContactShadows!.setMatrixAt(idx++, _dummy.matrix);
        anyMatrixChanged = true;
      };

      if (this.playerRig.root.visible && !this.activeVehicle) {
        pushContact(this.playerPos.x, this.playerPos.y, this.playerPos.z, 1.38, 1.38);
      }
      if (this.kodaRig.root.visible) {
        pushContact(this.kodaPos.x, this.kodaPos.y, this.kodaPos.z, 1.05, 1.32);
      }
      for (let i = 0; i < this.squadActors.length; i++) {
        const sq = this.squadActors[i];
        if (sq.rig.root.visible) {
          pushContact(sq.pos.x, sq.pos.y, sq.pos.z, 1.34, 1.34);
        }
      }
      for (let i = 0; i < this.enemies.length; i++) {
        const en = this.enemies[i];
        if (!en.dead && en.state !== 'ko' && en.rig.root.visible) {
          const s = en.isBoss ? 1.65 : 1.34;
          pushContact(en.pos.x, en.pos.y, en.pos.z, s, s);
        }
      }
      if (idx !== this.contactShadowLastCount) {
        this.contactShadowLastCount = idx;
        this.actorContactShadows.count = idx;
        anyMatrixChanged = true;
      }
      if (anyMatrixChanged) {
        this.actorContactShadows.instanceMatrix.needsUpdate = true;
      }
    }
  }

  private renderFrame(): void {
    if (this.webglContextLost) return;
    // Lock 500m seamless sky dome to active camera every single frame (zero mountain-horizon seam!)
    this.world.skyDome.position.copy(this.camera.position);
    this.dynamicSkyDome?.mesh.position.copy(this.camera.position);
    this.cullDistantDynamicActors();
    this.renderer.info.reset();
    if (!this.isSoftwareGl && this.renderer.shadowMap.enabled && this.renderer.shadowMap.needsUpdate) {
      this.shadowMapUpdateCount += 1;
    }

    const skipMobileMenuComposer =
      this.phase === 'title' &&
      this.isMobilePlatform() &&
      !this.customizationPreviewMode &&
      this.settings.colorblindMode === 'none';

    if (this.useComposerActive && this.composer && !this.isSoftwareGl && !skipMobileMenuComposer) {
      try {
        this.composer.render();
        this.qaLastDrawCalls = this.renderer.info.render.calls;
        this.qaLastTriangles = this.renderer.info.render.triangles;
        return;
      } catch {
        this.disposePostProcessing();
        this.useComposerActive = false;
      }
    }
    this.renderer.render(this.scene, this.camera);
    this.qaLastDrawCalls = this.renderer.info.render.calls;
    this.qaLastTriangles = this.renderer.info.render.triangles;
  }

  private isMobilePlatform(): boolean {
    return Boolean(this.settings.mobileControlsEnabled || isCapacitorAndroidPlatform());
  }

  public setWorldRenderPaused(paused: boolean, reason = 'default'): void {
    this.setRenderPaused(paused, reason);
  }

  public setRenderPaused(paused: boolean, reason = 'default'): void {
    const key = reason || 'default';
    const wasPaused = this.isWorldRenderPaused();
    if (paused) {
      this.renderPauseReasons.add(key);
    } else {
      this.renderPauseReasons.delete(key);
    }
    const nowPaused = this.isWorldRenderPaused();
    this.world?.reflectiveWater?.setReflectionPaused(nowPaused);
    this.atmosphereParticles?.setPaused(nowPaused);
    this.planarReflection?.setPaused(nowPaused || Boolean(this.world?.reflectiveWater?.usesPlanarWater));
    if (!wasPaused && nowPaused) {
      if (this.frameId) {
        cancelAnimationFrame(this.frameId);
        clearTimeout(this.frameId);
        this.frameId = 0;
      }
      this.clearPendingGlSync();
      this.loopScheduled = false;
    } else if (wasPaused && !nowPaused && !this.destroyed) {
      this.lastTimeMs = performance.now();
      this.scheduleNextFrame();
    }
    if (wasPaused !== nowPaused && !this.destroyed) {
      this.emitHud();
    }
  }

  public setStartupIntroActive(active: boolean): void {
    this.startupIntroActive = active;
    this.setRenderPaused(active, 'startup_intro');
    if (active) {
      bengaliVoice.stopAll();
      this.lastNarratedTrailerScene = -1;
    }
  }

  private async runDeferredShaderWarmupNow(): Promise<void> {
    if (this.deferredShaderWarmupDone || this.isSoftwareGl || this.destroyed) return;
    this.deferredShaderWarmupDone = true;
    const asyncRenderer = this.renderer as THREE.WebGLRenderer & {
      compileAsync?: (s: THREE.Object3D, c: THREE.Camera) => Promise<THREE.Object3D>;
    };
    try {
      if (typeof asyncRenderer.compileAsync === 'function') {
        await asyncRenderer.compileAsync(this.scene, this.camera);
      }
      // Never call synchronous blocking renderer.compile() on the main thread (prevents 5-7s Android trailer freeze).
    } catch {
      // Non-fatal: Three.js compiles lazily on draw if compileAsync is interrupted
    }
  }

  public warmupShadersAsync(): void {
    this.scheduleDeferredShaderWarmup();
  }

  public scheduleDeferredShaderWarmup(): void {
    if (this.deferredShaderWarmupDone || this.deferredShaderWarmupScheduled || this.isSoftwareGl || this.destroyed) {
      return;
    }
    this.deferredShaderWarmupScheduled = true;
    const trigger = () => {
      if (this.destroyed) return;
      void this.runDeferredShaderWarmupNow();
    };
    if (typeof window !== 'undefined' && typeof (window as unknown as { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number }).requestIdleCallback === 'function') {
      (window as unknown as { requestIdleCallback: (cb: () => void, opts?: { timeout: number }) => number }).requestIdleCallback(trigger, { timeout: 1400 });
    } else {
      setTimeout(trigger, 120);
    }
  }

  private isTextInputFocused(): boolean {
    if (typeof document === 'undefined') return false;
    const el = document.activeElement as HTMLElement | null;
    if (!el) return false;
    const tag = el.tagName;
    return tag === 'INPUT' || tag === 'TEXTAREA' || el.isContentEditable;
  }

  public isRenderPaused(): boolean {
    return (this.renderPauseReasons.size > 0 || this.isTextInputFocused()) && !this.customizationPreviewMode;
  }

  private isWorldRenderPaused(): boolean {
    if (this.webglContextLost) return true;
    if (typeof document !== 'undefined' && document.hidden) return true;
    if (this.isTextInputFocused()) return true;
    return this.renderPauseReasons.size > 0 && !this.customizationPreviewMode;
  }

  public getHardwareCapabilities(): {
    isMobile: boolean;
    isSoftwareGl: boolean;
    maxTextureSize: number;
    maxSamples: number;
    maxAnisotropy: number;
    devicePixelRatio: number;
    recentFrameTimeMs: number;
  } {
    const stats = computeQaFrameStats(this.qaFrameTimes, this.qaFrameCount);
    const isWebGL2 = Boolean(this.renderer?.capabilities?.isWebGL2);
    const maxSamples = isWebGL2
      ? Math.min(4, Number((this.renderer.capabilities as unknown as { maxSamples?: number }).maxSamples ?? 4))
      : 0;
    return {
      isMobile: this.isMobilePlatform(),
      isSoftwareGl: this.isSoftwareGl,
      maxTextureSize: this.maxTextureSize,
      maxSamples,
      maxAnisotropy: this.renderer ? this.renderer.capabilities.getMaxAnisotropy() : 4,
      devicePixelRatio: typeof window !== 'undefined' && window.devicePixelRatio ? window.devicePixelRatio : 1,
      recentFrameTimeMs: stats.frameTimeMs,
    };
  }

  private applyColorblindCssFilter(hasComposerColorblind: boolean): void {
    const dom = this.renderer?.domElement;
    if (!dom) return;
    if (this.isSoftwareGl || !hasComposerColorblind) {
      if (this.settings.colorblindMode === 'high_contrast') {
        dom.style.filter = 'contrast(1.08) saturate(1.06)';
      } else if (this.settings.colorblindMode === 'protanopia') {
        dom.style.filter = 'contrast(1.06) hue-rotate(-14deg) saturate(1.12)';
      } else if (this.settings.colorblindMode === 'deuteranopia') {
        dom.style.filter = 'contrast(1.06) hue-rotate(16deg) saturate(1.12)';
      } else if (this.settings.colorblindMode === 'tritanopia') {
        dom.style.filter = 'contrast(1.06) hue-rotate(-28deg) saturate(1.10)';
      } else {
        dom.style.filter = '';
      }
    } else if (dom.style.filter) {
      dom.style.filter = '';
    }
  }

  private applyGraphicsRuntimePreset(
    immediate = false,
    options?: { suppressTransitionPause?: boolean },
  ): void {
    if (this.webglContextLost || this.destroyed) return;
    if (this.pendingPresetTransitionRafId !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(this.pendingPresetTransitionRafId);
      this.pendingPresetTransitionRafId = null;
    }
    const transitionToken = ++this.presetTransitionToken;
    const shouldPause = options?.suppressTransitionPause === false;
    if (shouldPause) {
      this.renderPauseReasons.add('preset_transition');
      this.world?.reflectiveWater?.setReflectionPaused(true);
    }

    try {
      const isMobile = this.isMobilePlatform();
      const normalized = normalizeGraphicsSettings(this.settings, isMobile);
      this.settings.graphicsQuality = normalized.graphicsQuality;
      this.settings.graphics = normalized.graphics;
      this.settings.lightingMood = normalized.lightingMood;
      this.settings.cinematicEffects = normalized.cinematicEffects;
      this.settings.colorblindMode = normalized.colorblindMode;
      this.settings.showQaOverlay = normalized.showQaOverlay;

      const cfg = computeGraphicsPresetConfig(
        this.settings.graphicsQuality,
        typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1,
        this.isSoftwareGl,
        this.renderer.capabilities.getMaxAnisotropy(),
        this.maxTextureSize,
        isMobile,
      );
      const tierProfile = getGraphicsTierProfile(this.settings.graphicsQuality);
      setActiveVisualEnhancerConfig(this.settings.graphicsQuality, tierProfile.anisotropyMax);

      const w = Math.max(1, Math.floor(this.container.clientWidth || window.innerWidth || 1280));
      const h = Math.max(1, Math.floor(this.container.clientHeight || window.innerHeight || 720));
      this.currentBloomScale = isMobile ? Math.min(0.35, cfg.bloomScale) : cfg.bloomScale;
      this.currentExposureOffset = cfg.exposureOffset;
      this.currentDirectExposure = cfg.directExposure;
      this.currentSunIntensityBoost = cfg.sunIntensityBoost;
      this.currentHemiIntensityBoost = cfg.hemiIntensityBoost;
      this.currentFogDensityScale = cfg.fogDensityScale;
      this.currentMicroReliefScale = cfg.microReliefScale;
      this.currentLodScale = cfg.lodDistanceScale;
      this.currentAnisotropy = Math.min(tierProfile.anisotropyMax, this.renderer.capabilities.getMaxAnisotropy());
      this.currentDprMultiplier = cfg.dprMultiplier;

      const hasColorblindFilter = this.settings.colorblindMode !== 'none';
      // Mobile permanently uses the direct single-pass forward renderer across all 5 presets (zero EffectComposer GPU stall)
      const useMobileDirectFastPath = isMobile;
      const needsComposer =
        !this.isSoftwareGl &&
        !useMobileDirectFastPath &&
        ((tierProfile.postProcessingEnabled && this.settings.cinematicEffects) || hasColorblindFilter);

      // Frame 0 (Immediate <2ms): ColorManagement, AgX exposure, DPR resize, anisotropy, environmentIntensity, light & terrain uniforms
      configureRendererColorManagement(this.renderer, this.settings.lightingMood);

      const terrainMat = this.world?.terrainMesh?.material as THREE.MeshStandardMaterial | undefined;
      if (terrainMat && terrainMat.normalScale) {
        terrainMat.normalScale.setScalar(0.95 * cfg.microReliefScale);
      }
      if (this.world?.alpineTerrain?.uniforms?.uTerrainDetail) {
        this.world.alpineTerrain.uniforms.uTerrainDetail.value =
          this.settings.graphicsQuality === 'performance'
            ? 0.0
            : this.settings.graphicsQuality === 'balanced'
              ? 0.5
              : this.settings.graphicsQuality === 'high'
                ? 0.85
                : 1.0;
      }

      if (this.lastGovernorQuality !== this.settings.graphicsQuality) {
        this.lastGovernorQuality = this.settings.graphicsQuality;
        this.drsFrameAccumMs = 0;
        this.drsFrameCount = 0;
        this.safetyGovernorDprDrop = 0;
      }
      const canThrottle = cfg.allowAdaptiveThrottle && isMobile && !this.isSoftwareGl;
      if (!cfg.allowAdaptiveThrottle && this.adaptiveQuality.tierIndex !== 0) {
        this.adaptiveQuality = createAdaptiveQualityState();
      }
      const adaptiveScale = canThrottle ? this.adaptiveQuality.dprScale : 1.0;
      const dprFloor = 1.0;
      const rawDpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
      const tierDpr = computeTierDpr(this.settings.graphicsQuality, rawDpr, isMobile, this.isSoftwareGl);
      const effectivePixelRatio = this.isSoftwareGl
        ? 1.0
        : Math.max(
            dprFloor,
            Math.round((tierDpr * adaptiveScale - this.safetyGovernorDprDrop) * 100) / 100,
          );
      const adaptiveBloomAllowed = !(canThrottle && this.adaptiveQuality.disableBloom);
      const disableMobileIblNow =
        isMobile &&
        (this.settings.graphicsQuality === 'performance' || this.settings.graphicsQuality === 'balanced');

      const targetBufW = Math.max(1, Math.floor(w * effectivePixelRatio));
      const targetBufH = Math.max(1, Math.floor(h * effectivePixelRatio));
      const canvasEl = this.renderer.domElement;
      const needsBufferResize =
        Math.abs(this.renderer.getPixelRatio() - effectivePixelRatio) > 0.001 ||
        canvasEl.width !== targetBufW ||
        canvasEl.height !== targetBufH;
      if (needsBufferResize) {
        this.renderer.setRenderTarget(null);
        this.renderer.setPixelRatio(effectivePixelRatio);
        this.renderer.setSize(w, h, false);
      }

      this.textures.setAnisotropy(this.currentAnisotropy);
      if (disableMobileIblNow) {
        this.scene.environment = null;
        this.scene.environmentIntensity = 0;
        this.hemiLight.intensity = 0.9;
        this.sunLight.intensity = 2.6;
      } else {
        this.scene.environmentIntensity = Math.max(0.75, tierProfile.envMapIntensity);
      }

      const moodProfile = LIGHTING_MOOD_CATALOG[this.settings.lightingMood] ?? LIGHTING_MOOD_CATALOG.golden_hour;
      this.fillLight.intensity = Math.max(0.28, cfg.rimLightIntensity * moodProfile.rimMultiplier);

      this.world.waterUniforms.uDetailLevel.value =
        cfg.waterDetail === 'legend'
          ? 1.35
          : cfg.waterDetail === 'high'
            ? 1.0
            : cfg.waterDetail === 'medium'
              ? 0.78
              : 0.55;
      this.dustPoints.geometry.setDrawRange(0, Math.min(this.dustCapacity, cfg.dustCount));
      this.atmosphereParticles?.applyTierAndMood(this.settings.graphicsQuality, this.settings.lightingMood);
      this.volumetricFog?.applyTierAndMood(this.fog, this.settings.graphicsQuality, this.settings.lightingMood, 1.0);
      this.applyColorblindCssFilter(Boolean(needsComposer && this.colorGradingPass));

      const applyHeavyGraphicsResources = () => {
        if (transitionToken !== this.presetTransitionToken || this.destroyed || this.webglContextLost) {
          return;
        }
        try {
          const isWebGL2 = this.renderer.capabilities.isWebGL2;
          const maxSamples = isWebGL2
            ? Math.min(4, Number((this.renderer.capabilities as unknown as { maxSamples?: number }).maxSamples ?? 4))
            : 0;
          const targetResolvedSamples = isWebGL2 ? Math.min(cfg.msaaSamples, maxSamples) : 0;
          const wantsSmaa = targetResolvedSamples === 0;
          const composerTopologyChanged =
            Boolean(this.composer) &&
            (Boolean(this.smaaPass) !== wantsSmaa ||
              this.currentMsaaSamples !== targetResolvedSamples);

          if (needsComposer && (!this.composer || composerTopologyChanged)) {
            this.initPostProcessing(w, h, cfg.msaaSamples, false, wantsSmaa);
          } else if (!needsComposer && this.composer) {
            this.disposePostProcessingResources();
          }
          this.useComposerActive = needsComposer && Boolean(this.composer);
          if (this.composer && needsBufferResize) {
            this.composer.setPixelRatio(effectivePixelRatio);
            this.composer.setSize(w, h);
          }

          if (!disableMobileIblNow && !this.envUsesExternalHdri && this.lastBakedEnvMood !== this.settings.lightingMood) {
            const cachedMoodTex = this.envMoodCache.get(this.settings.lightingMood);
            if (cachedMoodTex) {
              this.envMapTex = cachedMoodTex;
              this.scene.environment = cachedMoodTex;
              this.lastBakedEnvMood = this.settings.lightingMood;
            } else {
              const elevRad = THREE.MathUtils.degToRad(Math.max(4, moodProfile.sunElevation * 58));
              const azimRad = THREE.MathUtils.degToRad(moodProfile.sunAzimuthDeg);
              const sunDir = _v5
                .set(
                  Math.cos(elevRad) * Math.sin(azimRad),
                  Math.sin(elevRad),
                  Math.cos(elevRad) * Math.cos(azimRad),
                )
                .normalize();
              const skyParams =
                this.settings.lightingMood === 'vibrant_day'
                  ? { turbidity: 2.6, rayleigh: 1.5, mieCoefficient: 0.0035, mieDirectionalG: 0.78 }
                  : this.settings.lightingMood === 'neon_dusk'
                    ? { turbidity: 9.5, rayleigh: 3.1, mieCoefficient: 0.009, mieDirectionalG: 0.88 }
                    : this.settings.lightingMood === 'tactical_fog'
                      ? { turbidity: 10.5, rayleigh: 1.1, mieCoefficient: 0.014, mieDirectionalG: 0.72 }
                      : { turbidity: 6.2, rayleigh: 2.35, mieCoefficient: 0.0055, mieDirectionalG: 0.84 };
              this.envMapTex =
                this.hdriLighting.applyMoodEnvironment(
                  this.renderer,
                  this.scene,
                  this.settings.graphicsQuality,
                  this.settings.lightingMood,
                  this.isSoftwareGl,
                ) ??
                hdAssetPipeline.buildAlpineHdriEnvironment(this.renderer, null, {
                  moodKey: this.settings.lightingMood,
                  sunDirection: sunDir,
                  ...skyParams,
                  groundColorHex: moodProfile.hemiGroundHex,
                });
              if (this.envMapTex) {
                this.envMoodCache.set(this.settings.lightingMood, this.envMapTex);
              }
              this.scene.environment = this.envMapTex;
              this.lastBakedEnvMood = this.settings.lightingMood;
            }
          }

          if (!this.isSoftwareGl) {
            // Real grounded shadows enabled on ALL mobile tiers (512x512 on performance, 1024x1024 on balanced+)
            const shadowState = this.shadowSystem.applyTier(
              this.renderer,
              this.sunLight,
              this.settings.graphicsQuality,
              this.isSoftwareGl,
              this.maxTextureSize,
            );
            this.renderer.shadowMap.type = isMobile ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;
            this.currentShadowMapSize = shadowState.shadowMapSize;
          }

          const effectivePlatformTier: PlatformTier = isMobile
            ? 'mobile'
            : this.platformTier === 'mobile'
              ? 'desktop_standard'
              : this.platformTier;
          const treeRatio =
            this.settings.graphicsQuality === 'performance'
              ? 0.62
              : this.settings.graphicsQuality === 'balanced'
                ? 0.78
                : this.settings.graphicsQuality === 'high'
                  ? 0.9
                  : 1.0;
          const grassCap = computeGrassCapacity(
            effectivePlatformTier,
            this.settings.graphicsQuality,
            this.isSoftwareGl,
          );
          this.world.setFoliageDensity(cfg.grassRatio, cfg.shrubRatio, treeRatio, grassCap);
          const enhancerOn = this.settings.cpuEnhancerEnabled !== false;
          if (this.world.foliageUniforms?.uGrassMaxDist) {
            this.world.foliageUniforms.uGrassMaxDist.value = isMobile
              ? this.settings.graphicsQuality === 'ultra' ||
                this.settings.graphicsQuality === 'ultra_legend'
                ? 68
                : this.settings.graphicsQuality === 'high'
                  ? 56
                  : 44
              : 92;
          }
          // Desktop High+ enables canopy shadows when Enhancer is off; mobile leaves canopy shadow casting disabled to protect tile fillrate
          if (this.world.treeCanopyChunks) {
            const canopyCastShadow =
              !this.isSoftwareGl &&
              !isMobile &&
              !enhancerOn &&
              this.settings.graphicsQuality !== 'performance';
            for (let i = 0; i < this.world.treeCanopyChunks.length; i++) {
              this.world.treeCanopyChunks[i].mesh.castShadow = canopyCastShadow;
            }
          }
          // Mobile NEVER executes planar reflector double-scene re-render; Desktop enables planar reflection only on High/Ultra/Ultra Legend
          const allowDesktopPlanarWater =
            !isMobile &&
            !this.isSoftwareGl &&
            (this.settings.graphicsQuality === 'high' ||
              this.settings.graphicsQuality === 'ultra' ||
              this.settings.graphicsQuality === 'ultra_legend');
          this.world.reflectiveWater?.setPlanarReflectionEnabled?.(allowDesktopPlanarWater);
          this.world.reflectiveWater?.setCpuEnhancerMobile?.(useMobileDirectFastPath);
          if (allowDesktopPlanarWater) {
            this.world.reflectiveWater?.setReflectionSize(cfg.waterReflectionSize);
          }
          this.planarReflection?.configure(
            this.settings.graphicsQuality,
            w,
            h,
            isMobile,
            this.isSoftwareGl,
          );
          this.planarReflection?.setPaused(
            this.isWorldRenderPaused() || Boolean(this.world.reflectiveWater?.usesPlanarWater),
          );

          if (this.pbrCalibratedQuality !== this.settings.graphicsQuality && !this.isSoftwareGl) {
            this.pbrCalibratedQuality = this.settings.graphicsQuality;
            calibrateScenePbrMaterials(
              this.scene,
              this.settings.graphicsQuality,
              this.renderer.capabilities.getMaxAnisotropy(),
            );
          }

          if (this.smaaPass) {
            this.smaaPass.enabled = this.useComposerActive && this.currentMsaaSamples === 0;
          }

          if (this.bloomPass) {
            const thermalBloomScaleFactor =
              isMobile && this.mobileThermalBloomStep === 1 ? 0.65 : 1.0;
            const thermalBloomAllowed = !(isMobile && this.mobileThermalBloomStep >= 2);
            syncSelectiveBloomPass(
              this.bloomPass,
              w,
              h,
              tierProfile,
              this.useComposerActive &&
                tierProfile.bloomEnabled &&
                adaptiveBloomAllowed &&
                thermalBloomAllowed &&
                this.settings.cinematicEffects,
              thermalBloomScaleFactor,
            );
          }

          syncColorGradingPass(
            this.colorGradingPass,
            this.settings.graphicsQuality,
            this.settings.lightingMood,
            this.settings.cinematicEffects,
            this.settings.colorblindMode,
          );

          this.applyColorblindCssFilter(Boolean(this.useComposerActive && this.colorGradingPass));
          this.renderer.setRenderTarget(null);
          this.lastValidGraphicsQuality = this.settings.graphicsQuality;
        } catch {
          this.disposePostProcessingResources();
          this.useComposerActive = false;
          this.settings.graphicsQuality = this.lastValidGraphicsQuality;
          this.showToast(`GRAPHICS PRESET FAILED — REVERTED TO ${GRAPHICS_PRESET_LABELS[this.lastValidGraphicsQuality]}`);
          try {
            this.renderer.setRenderTarget(null);
          } catch {
            // Ignore if context lost
          }
        } finally {
          if (shouldPause) {
            this.renderPauseReasons.delete('preset_transition');
            this.world?.reflectiveWater?.setReflectionPaused(this.isWorldRenderPaused());
          }
        }
      };

      if (immediate || typeof requestAnimationFrame !== 'function') {
        applyHeavyGraphicsResources();
      } else {
        this.pendingPresetTransitionRafId = requestAnimationFrame(() => {
          this.pendingPresetTransitionRafId = null;
          applyHeavyGraphicsResources();
        });
      }
    } catch {
      this.disposePostProcessingResources();
      this.useComposerActive = false;
      this.settings.graphicsQuality = this.lastValidGraphicsQuality;
      this.showToast(`GRAPHICS PRESET FAILED — REVERTED TO ${GRAPHICS_PRESET_LABELS[this.lastValidGraphicsQuality]}`);
      if (shouldPause) {
        this.renderPauseReasons.delete('preset_transition');
        this.world?.reflectiveWater?.setReflectionPaused(this.isWorldRenderPaused());
      }
    }
  }

  /**
   * Zero-stutter runtime scaling for thermal / adaptive DPR / bloom toggles.
   * Updates only DPR and bloom resolution/toggle without pausing the loop or rebuilding composer/foliage/shadows.
   */
  private applyAdaptiveRuntimeStep(): void {
    if (this.webglContextLost || this.destroyed || this.isSoftwareGl) return;
    const isMobile = this.isMobilePlatform();
    const w = Math.max(1, Math.floor(this.container.clientWidth || window.innerWidth || 1280));
    const h = Math.max(1, Math.floor(this.container.clientHeight || window.innerHeight || 720));

    const effectivePixelRatio = this.computeTargetPixelRatio(this.settings.graphicsQuality);
    const targetBufW = Math.max(1, Math.floor(w * effectivePixelRatio));
    const targetBufH = Math.max(1, Math.floor(h * effectivePixelRatio));
    const canvasEl = this.renderer.domElement;
    if (
      Math.abs(this.renderer.getPixelRatio() - effectivePixelRatio) > 0.001 ||
      canvasEl.width !== targetBufW ||
      canvasEl.height !== targetBufH
    ) {
      this.renderer.setRenderTarget(null);
      this.renderer.setPixelRatio(effectivePixelRatio);
      this.renderer.setSize(w, h, false);
      if (this.composer) {
        this.composer.setPixelRatio(effectivePixelRatio);
        this.composer.setSize(w, h);
      }
    }

    if (this.bloomPass) {
      const tierProfile = getGraphicsTierProfile(this.settings.graphicsQuality);
      const canThrottle = isMobile && (this.settings.graphicsQuality === 'performance' || this.settings.graphicsQuality === 'balanced' || this.settings.graphicsQuality === 'high');
      const adaptiveBloomAllowed = !(canThrottle && this.adaptiveQuality.disableBloom);
      const thermalBloomScaleFactor = isMobile && this.mobileThermalBloomStep === 1 ? 0.65 : 1.0;
      const thermalBloomAllowed = !(isMobile && this.mobileThermalBloomStep >= 2);
      const halfW = Math.max(1, Math.floor(w / 2));
      const halfH = Math.max(1, Math.floor(h / 2));
      syncSelectiveBloomPass(
        this.bloomPass,
        halfW * 2,
        halfH * 2,
        tierProfile,
        this.useComposerActive &&
          tierProfile.bloomEnabled &&
          adaptiveBloomAllowed &&
          thermalBloomAllowed &&
          this.settings.cinematicEffects,
        thermalBloomScaleFactor,
      );
    }
  }

  private computeTargetPixelRatio(
    quality: GameSettings['graphicsQuality'] = this.settings.graphicsQuality,
  ): number {
    const isMobile = this.isMobilePlatform();
    const cfg = computeGraphicsPresetConfig(
      quality,
      typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1,
      this.isSoftwareGl,
      this.renderer ? this.renderer.capabilities.getMaxAnisotropy() : 4,
      this.maxTextureSize,
      isMobile,
    );
    const adaptiveScale =
      cfg.allowAdaptiveThrottle && isMobile && !this.isSoftwareGl ? this.adaptiveQuality.dprScale : 1.0;
    const dprFloor = 1.0;
    let targetPr = this.isSoftwareGl
      ? 1.0
      : Math.max(
          dprFloor,
          Math.round((cfg.pixelRatio * adaptiveScale - this.safetyGovernorDprDrop) * 100) / 100,
        );
    // Keep title showcase gentle on mobile unless user opens live customization/diagnostics
    if (isMobile && this.phase === 'title' && !this.customizationPreviewMode) {
      targetPr = Math.min(targetPr, 1.35);
    }
    return targetPr;
  }

  private static shortestAngleDelta(current: number, previous: number): number {
    return ((current - previous + 540) % 360) - 180;
  }

  private static dampAngle(current: number, target: number, lambda: number, dt: number): number {
    let diff = ((target - current + Math.PI) % (Math.PI * 2)) - Math.PI;
    if (diff < -Math.PI) diff += Math.PI * 2;
    return current + diff * (1 - Math.exp(-lambda * dt));
  }

  private bindEvents(): void {
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onWindowBlur);
    window.addEventListener('pagehide', this.onPageHide);
    window.addEventListener('resize', this.onWindowResize);
    window.addEventListener('orientationchange', this.onWindowResize);
    document.addEventListener('visibilitychange', this.onVisibilityChange);
    window.addEventListener('deviceorientation', this.onDeviceOrientation);
    window.addEventListener('toi-low-memory', this.onLowMemory);
    window.addEventListener('toi-stt-duck', this.onSttDuckEvent);

    const dom = this.renderer.domElement;
    dom.addEventListener('mousedown', this.onMouseDown);
    window.addEventListener('mouseup', this.onMouseUp);
    window.addEventListener('mousemove', this.onMouseMove);
    dom.addEventListener('contextmenu', this.onContextMenu);
    dom.addEventListener('webglcontextlost', this.onWebGLContextLost);
    dom.addEventListener('webglcontextrestored', this.onWebGLContextRestored);
  }

  private unbindEvents(): void {
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onWindowBlur);
    window.removeEventListener('pagehide', this.onPageHide);
    window.removeEventListener('resize', this.onWindowResize);
    window.removeEventListener('orientationchange', this.onWindowResize);
    document.removeEventListener('visibilitychange', this.onVisibilityChange);
    window.removeEventListener('deviceorientation', this.onDeviceOrientation);
    window.removeEventListener('toi-low-memory', this.onLowMemory);
    window.removeEventListener('toi-stt-duck', this.onSttDuckEvent);

    const dom = this.renderer.domElement;
    dom.removeEventListener('mousedown', this.onMouseDown);
    window.removeEventListener('mouseup', this.onMouseUp);
    window.removeEventListener('mousemove', this.onMouseMove);
    dom.removeEventListener('contextmenu', this.onContextMenu);
    dom.removeEventListener('webglcontextlost', this.onWebGLContextLost);
    dom.removeEventListener('webglcontextrestored', this.onWebGLContextRestored);
  }

  private onSttDuckEvent = (ev: Event): void => {
    const ducked = Boolean((ev as CustomEvent<{ ducked?: boolean } | undefined>).detail?.ducked);
    this.sound.setVoiceDuck('stt_mic', ducked);
  };

  private onLowMemory = (): void => {
    try {
      for (const [mood, tex] of this.envMoodCache.entries()) {
        if (mood !== this.lastBakedEnvMood && tex !== this.envMapTex) {
          tex.dispose();
          this.envMoodCache.delete(mood);
        }
      }
      // Hide & reset pooled particles immediately to reclaim active GPU overdraw
      for (let i = 0; i < this.particles.length; i++) {
        this.particles[i].active = false;
        this.particles[i].life = 0;
      }
      for (let i = 0; i < this.tracers.length; i++) {
        this.tracers[i].life = 0;
        this.tracers[i].line.visible = false;
      }
      // Step down shadow map size once (minimum 512) and cap pixel ratio at 1.0 to avoid Android LMK kill
      if (this.sunLight?.shadow?.mapSize) {
        const curSize = this.sunLight.shadow.mapSize.x || 1024;
        if (curSize > 512) {
          const nextSize = curSize >= 2048 ? 1024 : 512;
          this.sunLight.shadow.mapSize.set(nextSize, nextSize);
          this.sunLight.shadow.map?.dispose();
          this.sunLight.shadow.map = null;
          this.renderer.shadowMap.needsUpdate = true;
        }
      }
      if (this.renderer && this.renderer.getPixelRatio() > 1.0) {
        this.renderer.setPixelRatio(1.0);
        this.currentDprMultiplier = 1.0;
      }
      this.renderer?.renderLists?.dispose();
    } catch {
      // Safe LMK memory trim fallback
    }
  };

  private onWindowResize = () => {
    this.handleResize();
  };

  private onContextMenu = (e: MouseEvent) => e.preventDefault();

  private onWebGLContextLost = (e: Event) => {
    e.preventDefault();
    this.webglContextLost = true;
    this.webglContextState = 'lost';
    disposeCharacterVisualEnhancerCache();
    this.setRenderPaused(true, 'context_lost');
    this.resetAllVirtualInputs();
    this.emitHud();
  };

  public tryRecoverWebGLContext(): boolean {
    if (this.destroyed) return false;
    try {
      const gl = this.renderer?.getContext?.();
      if (!gl) return false;
      if (!gl.isContextLost()) {
        if (this.webglContextLost) {
          this.onWebGLContextRestored();
          return true;
        }
        return false;
      }
      const loseExt = gl.getExtension('WEBGL_lose_context');
      if (loseExt && typeof loseExt.restoreContext === 'function') {
        this.webglContextState = 'restoring';
        this.emitHud();
        loseExt.restoreContext();
        return true;
      }
    } catch {
      // Safe no-op if WebGL driver refuses manual restore
    }
    return false;
  }

  private onWebGLContextRestored = () => {
    this.webglContextState = 'restoring';
    try {
      this.disposePostProcessingResources();
      this.sunLight.shadow.map?.dispose();
      this.sunLight.shadow.map = null;
      this.sunLight.shadow.needsUpdate = true;
      this.envMoodCache.clear();
      hdAssetPipeline.clearEnvironmentCache();
      this.lastBakedEnvMood = null;
      this.envUsesExternalHdri = false;
      this.envMapTex?.dispose();
      this.envMapTex = null;

      // Mark procedural & scene textures for GPU re-upload after WebGL context loss
      this.scene.traverse((obj) => {
        const meshLike = obj as THREE.Mesh;
        const mats = Array.isArray(meshLike.material) ? meshLike.material : meshLike.material ? [meshLike.material] : [];
        for (const mat of mats) {
          if (!mat) continue;
          const m = mat as THREE.MeshStandardMaterial;
          if (m.map) m.map.needsUpdate = true;
          if (m.normalMap) m.normalMap.needsUpdate = true;
          if (m.roughnessMap) m.roughnessMap.needsUpdate = true;
          if (m.aoMap) m.aoMap.needsUpdate = true;
          if (m.bumpMap) m.bumpMap.needsUpdate = true;
          if (m.alphaMap) m.alphaMap.needsUpdate = true;
          if (m.emissiveMap) m.emissiveMap.needsUpdate = true;
          mat.needsUpdate = true;
        }
      });
      for (const value of Object.values(this.textures as unknown as Record<string, unknown>)) {
        if (value instanceof THREE.Texture) {
          value.needsUpdate = true;
        }
      }

      this.envMapTex = hdAssetPipeline.buildAlpineHdriEnvironment(this.renderer);
      this.scene.environment = this.envMapTex;
      if (this.envMapTex) {
        this.envMoodCache.set('golden_hour', this.envMapTex);
      }
      this.webglContextLost = false;
      this.applyGraphicsRuntimePreset(true, { suppressTransitionPause: true });
      this.renderer.setRenderTarget(null);
      this.handleResize();
      this.webglContextState = 'ok';
      this.setRenderPaused(false, 'context_lost');
      this.emitHud();
    } catch {
      this.webglContextLost = true;
      this.webglContextState = 'failed';
      this.setRenderPaused(true, 'context_lost');
      this.emitHud();
    }
  };

  private onPageHide = () => {
    this.resetAllVirtualInputs();
    this.sound.suspend();
    if (this.phase === 'playing') {
      this.pauseGame();
    }
  };

  public resetAllVirtualInputs(): void {
    this.keysHeld.clear();
    this.keysJustPressed.clear();
    this.mouseDown = false;
    this.touchFireActive = false;
    this.mouseAdsHeld = false;
    this.touchAdsToggled = false;
    this.adsHeld = false;
    this.touchSprintActive = false;
    this.touchVehicleLift = 0;
    this.touchMoveX = 0;
    this.touchMoveY = 0;
    this.gamepadMoveX = 0;
    this.gamepadMoveY = 0;
    this.gamepadActive = false;
    this.virtualMoveX = 0;
    this.virtualMoveY = 0;
    this.jumpBufferTimer = 0;
    this.isDraggingLook = false;
    this.lastGyroGamma = null;
    this.lastGyroBeta = null;
  }

  private onWindowBlur = () => {
    this.resetAllVirtualInputs();
  };

  private onVisibilityChange = () => {
    if (document.hidden) {
      this.resetAllVirtualInputs();
      this.setRenderPaused(true, 'visibility');
      bengaliVoice.stopAll();
      this.sound.clearVoiceDucking();
      this.sound.suspend();
      if (this.phase === 'playing') {
        this.pauseGame();
      }
    } else {
      this.lastTimeMs = performance.now();
      this.sound.resume();
      this.setRenderPaused(false, 'visibility');
    }
  };

  private onDeviceOrientation = (e: DeviceOrientationEvent) => {
    if (!this.settings.gyroEnabled || this.phase !== 'playing') return;
    if (
      typeof e.gamma !== 'number' ||
      typeof e.beta !== 'number' ||
      !Number.isFinite(e.gamma) ||
      !Number.isFinite(e.beta)
    ) {
      return;
    }

    if (this.lastGyroGamma === null || this.lastGyroBeta === null) {
      this.lastGyroGamma = e.gamma;
      this.lastGyroBeta = e.beta;
      return;
    }

    const MAX_GYRO_DELTA_DEG = 12;
    const rawDeltaGamma = ThroneEngine.shortestAngleDelta(e.gamma, this.lastGyroGamma);
    const rawDeltaBeta = ThroneEngine.shortestAngleDelta(e.beta, this.lastGyroBeta);
    this.lastGyroGamma = e.gamma;
    this.lastGyroBeta = e.beta;

    const deltaGamma = applyGyroDeadzoneAndClamp(rawDeltaGamma, 0.12, MAX_GYRO_DELTA_DEG);
    const deltaBeta = applyGyroDeadzoneAndClamp(rawDeltaBeta, 0.12, MAX_GYRO_DELTA_DEG);
    if (deltaGamma === 0 && deltaBeta === 0) return;

    const screenAngle =
      typeof window !== 'undefined'
        ? (window.screen?.orientation?.angle ?? (window as unknown as { orientation?: number }).orientation ?? 90)
        : 90;
    const isLandscape = screenAngle === 90 || screenAngle === 270 || screenAngle === -90;
    const landscapeSign = screenAngle === 270 || screenAngle === -90 ? -1 : 1;

    const yawDeltaDeg = isLandscape ? deltaBeta * landscapeSign : deltaGamma;
    const pitchDeltaDeg = isLandscape ? -deltaGamma * landscapeSign : deltaBeta;

    const sens = this.settings.cameraSensitivity;
    this.playerYaw -= yawDeltaDeg * 0.0085 * sens;
    this.cameraPitch = THREE.MathUtils.clamp(
      this.cameraPitch + pitchDeltaDeg * 0.006 * sens,
      -0.75,
      0.85,
    );
  };

  private onKeyDown = (e: KeyboardEvent) => {
    this.sound.unlock();
    const target = e.target as HTMLElement | null;
    const isTypingInInput =
      Boolean(target) &&
      (target!.tagName === 'INPUT' ||
        target!.tagName === 'TEXTAREA' ||
        target!.tagName === 'SELECT' ||
        target!.isContentEditable);
    const code = e.code;

    if (isTypingInInput) {
      if (code === 'Escape') {
        target!.blur();
      }
      return;
    }

    if (this.phase === 'trailer') {
      if (!this.uiModalOpen && (code === 'Escape' || code === 'Space' || code === 'Enter')) {
        e.preventDefault();
        this.skipTrailer();
      }
      return;
    }

    if (this.phase === 'title') {
      if (code === 'Enter' || code === 'Space') {
        if (!this.customizationPreviewMode && !this.uiModalOpen) {
          e.preventDefault();
          this.startNewGame('m1_ashes');
        }
      }
      return;
    }

    if (code === 'KeyP' || code === 'Escape') {
      if (this.phase === 'playing') {
        e.preventDefault();
        this.pauseGame();
        return;
      } else if (this.phase === 'paused') {
        e.preventDefault();
        this.resumeGame();
        return;
      }
    }

    if (code === 'KeyM' && (this.phase === 'playing' || this.phase === 'paused')) {
      this.toggleMute();
      return;
    }

    if (this.phase !== 'playing') return;

    if (!this.keysHeld.has(code)) {
      this.keysJustPressed.add(code);
    }
    this.keysHeld.add(code);

    if (code === 'KeyV') this.toggleCameraMode();
    if (code === 'KeyC') this.toggleCrouch();
    if (code === 'KeyR') this.handleReloadOrRepair();
    if (code === 'KeyE') this.triggerInteract();
    if (code === 'KeyF' && !e.repeat) this.cycleVisionMode();
    if (code === 'KeyG') this.commandKodaCycle();
    if (code === 'KeyH') this.petKoda();
    if (code === 'KeyQ' && !e.repeat) this.useMedkit();
    if (code === 'KeyK' && !e.repeat) this.requestGuideHelp();
    if (code === 'Digit1') this.selectWeapon('carbine');
    if (code === 'Digit2') this.selectWeapon('pistol');
    if (code === 'Digit3') this.selectWeapon('sniper');
    if (code === 'Digit4') this.selectWeapon('grenade');
  };

  private onKeyUp = (e: KeyboardEvent) => {
    if (e.code === 'Space' && this.playerVel.y > 2.2) {
      // Variable jump height cut when Space is released early while ascending
      this.playerVel.y *= 0.45;
    }
    this.keysHeld.delete(e.code);
  };

  private onMouseDown = (e: MouseEvent) => {
    this.sound.unlock();
    if (this.phase !== 'playing') return;
    if (e.button === 0) {
      this.mouseDown = true;
      this.isDraggingLook = true;
      this.lastPointerX = e.clientX;
      this.lastPointerY = e.clientY;
      this.fireCurrentWeapon();
    } else if (e.button === 2) {
      this.mouseAdsHeld = true;
      this.adsHeld = this.isAdsActive;
      this.isDraggingLook = true;
      this.lastPointerX = e.clientX;
      this.lastPointerY = e.clientY;
    }
  };

  private onMouseUp = (e: MouseEvent) => {
    if (e.button === 0) this.mouseDown = false;
    if (e.button === 2) {
      this.mouseAdsHeld = false;
      this.adsHeld = this.isAdsActive;
    }
    if (!this.mouseDown && !this.mouseAdsHeld) this.isDraggingLook = false;
  };

  private onMouseMove = (e: MouseEvent) => {
    if (this.phase !== 'playing') return;
    const locked = document.pointerLockElement === this.renderer.domElement;
    if (locked) {
      this.applyLookDelta(e.movementX, e.movementY);
    } else if (this.isDraggingLook) {
      const dx = e.clientX - this.lastPointerX;
      const dy = e.clientY - this.lastPointerY;
      this.lastPointerX = e.clientX;
      this.lastPointerY = e.clientY;
      this.applyLookDelta(dx, dy);
    }
  };

  private resolveMovementInput(): void {
    this.virtualMoveX = THREE.MathUtils.clamp(this.touchMoveX + this.gamepadMoveX, -1, 1);
    this.virtualMoveY = THREE.MathUtils.clamp(this.touchMoveY + this.gamepadMoveY, -1, 1);
  }

  public applyLookDelta(dx: number, dy: number): void {
    if (this.missionIntroFlyTimer > 0 && (Math.abs(dx) > 1.5 || Math.abs(dy) > 1.5)) {
      this.missionIntroFlyTimer = 0;
    }
    const modeMul =
      this.cameraMode === 'fps'
        ? (this.settings.fpsSensitivity ?? 1.0)
        : (this.settings.tpsSensitivity ?? 1.0);
    const stickyFriction =
      this.settings.aimAssist && this.aimAssistLockedTargetId !== null
        ? this.aimAssistSlowdownFactor
        : 1.0;
    const sens =
      0.0038 *
      this.settings.cameraSensitivity *
      modeMul *
      (this.isAdsActive ? 0.55 : 1.0) *
      stickyFriction;
    const yawDelta = -dx * sens;
    const pitchDelta = -dy * sens;
    this.playerYaw += yawDelta;
    this.cameraPitch = THREE.MathUtils.clamp(this.cameraPitch + pitchDelta, -0.82, 0.92);
    // Feed camera turn deltas into spring-damper weapon viewmodel inertia
    this.pendingLookYawDelta += yawDelta;
    this.pendingLookPitchDelta += pitchDelta;
    this.weaponSwayX = THREE.MathUtils.clamp(this.weaponSwayX - dx * 0.00042, -0.028, 0.028);
    this.weaponSwayY = THREE.MathUtils.clamp(this.weaponSwayY + dy * 0.00034, -0.022, 0.022);
  }

  public setVirtualMove(x: number, y: number): void {
    if (this.missionIntroFlyTimer > 0 && (Math.abs(x) > 0.1 || Math.abs(y) > 0.1)) {
      this.missionIntroFlyTimer = 0;
    }
    this.touchMoveX = THREE.MathUtils.clamp(x, -1, 1);
    this.touchMoveY = THREE.MathUtils.clamp(y, -1, 1);
    this.resolveMovementInput();
  }

  public setTouchFire(active: boolean): void {
    this.sound.unlock();
    if (active && this.missionIntroFlyTimer > 0) {
      this.missionIntroFlyTimer = 0;
    }
    this.touchFireActive = active;
    this.mouseDown = active;
    if (active && this.phase === 'playing') {
      this.aimAssistSnapTimer = 0.18;
      this.fireCurrentWeapon();
    }
  }

  public setTouchAds(active: boolean): void {
    this.sound.unlock();
    this.touchAdsToggled = active;
    this.adsHeld = this.isAdsActive;
    if (active) {
      this.touchSprintActive = false;
      this.aimAssistSnapTimer = 0.22;
    }
    this.emitHud();
  }

  public setTouchSprint(active: boolean): void {
    this.sound.unlock();
    this.touchSprintActive = Boolean(active);
    if (this.touchSprintActive) {
      this.touchAdsToggled = false;
      this.adsHeld = this.isAdsActive;
      if (this.posture === 'crouching') this.posture = 'standing';
    }
    this.emitHud();
  }

  public toggleTouchSprint(): void {
    this.setTouchSprint(!this.touchSprintActive);
  }

  public grantBonusCredits(amount: number, reason?: string): void {
    if (!Number.isFinite(amount) || amount <= 0) return;
    this.credits += Math.round(amount);
    this.sound.playUiTone('pickup');
    if (reason) {
      this.showToast(`${reason} (+${Math.round(amount)} CR)`);
    }
    this.emitHud();
  }

  public setTouchVehicleLift(dir: -1 | 0 | 1): void {
    this.touchVehicleLift = dir > 0 ? 1 : dir < 0 ? -1 : 0;
  }

  public setUiModalOpen(open: boolean): void {
    this.uiModalOpen = Boolean(open);
    if (this.uiModalOpen) {
      this.resetAllVirtualInputs();
    }
  }

  public playLogoIntroCue(stage: 'open' | 'reveal' | 'transition'): void {
    this.sound.playLogoIntroCue(stage);
  }

  public triggerJump(): void {
    this.sound.unlock();
    if (this.missionIntroFlyTimer > 0) {
      this.missionIntroFlyTimer = 0;
    }
    this.jumpBufferTimer = 0.13;
  }

  private handleResize(): void {
    if (this.destroyed) return;
    // Prevent Android WebView soft-keyboard viewport shrinks from triggering WebGL canvas reallocations & focus loss
    if (this.isTextInputFocused() || (this.isWorldRenderPaused() && !this.customizationPreviewMode)) {
      return;
    }
    const w = Math.max(1, Math.floor(this.container.clientWidth || window.innerWidth));
    const h = Math.max(1, Math.floor(this.container.clientHeight || window.innerHeight));
    const targetPr = this.computeTargetPixelRatio();
    const targetBufW = Math.max(1, Math.floor(w * targetPr));
    const targetBufH = Math.max(1, Math.floor(h * targetPr));
    const canvasEl = this.renderer.domElement;
    const nextAspect = w / h;
    const unchanged =
      Math.abs(this.camera.aspect - nextAspect) < 0.0005 &&
      Math.abs(this.renderer.getPixelRatio() - targetPr) <= 0.001 &&
      canvasEl.width === targetBufW &&
      canvasEl.height === targetBufH;
    if (unchanged) return;

    this.camera.aspect = nextAspect;
    this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(targetPr);
    this.renderer.setSize(w, h, false);
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    if (this.composer) {
      this.composer.setPixelRatio(targetPr);
      this.composer.setSize(w, h);
    }
    if (this.bloomPass) {
      const tierProfile = getGraphicsTierProfile(this.settings.graphicsQuality);
      syncSelectiveBloomPass(
        this.bloomPass,
        w,
        h,
        tierProfile,
        Boolean(this.bloomPass.enabled),
      );
    }
    this.planarReflection?.configure(
      this.settings.graphicsQuality,
      w,
      h,
      this.isMobilePlatform(),
      this.isSoftwareGl,
    );
    if (!this.isWorldRenderPaused() && !this.webglContextLost) {
      this.renderFrame();
    }
  }

  // =========================================================================
  // PUBLIC GAME FLOW API
  // =========================================================================

  private setPhase(next: GamePhase): void {
    const prev = this.phase;
    this.phase = next;
    setNetworkGameplayActive(next === 'playing');
    if (prev !== next) {
      bengaliVoice.stopAll();
    }
    if (typeof document !== 'undefined') {
      const bodyState =
        next === 'victory' ? 'gameover' : next === 'dialogue' ? 'playing' : next;
      document.body.dataset.state = bodyState;
    }
    if (next !== 'playing') {
      document.exitPointerLock?.();
      this.resetAllVirtualInputs();
      this.missionIntroFlyTimer = 0;
      this.sound.setVehicleEngine(false, 0);
    }
    if (prev !== next && this.isMobilePlatform() && (prev === 'title' || next === 'title')) {
      this.handleResize();
    }
    this.emitHud();
  }

  public skipTrailer(): void {
    this.sound.unlock();
    bengaliVoice.stopAll();
    this.lastNarratedTrailerScene = -1;
    this.sound.playUiTone('click');
    this.setPhase('title');
    this.sound.setMusicMood('exploration');
    this.stageMenuPose(true);
  }

  public replayTrailer(): void {
    this.sound.unlock();
    bengaliVoice.stopAll();
    this.trailerTimer = 0;
    this.trailerSceneIdx = 0;
    this.lastNarratedTrailerScene = -1;
    this.setPhase('trailer');
    this.sound.setMusicMood('emotional');
  }

  public rotateCustomizationPreview(deltaRadians: number): void {
    if (!this.customizationPreviewMode || !Number.isFinite(deltaRadians)) return;
    this.armoryTargetOrbitYaw += deltaRadians;
  }

  public setCustomizationPreview(enabled: boolean): void {
    const wasPaused = this.isWorldRenderPaused();
    if (enabled) {
      this.restoreFriendlyCameraHiddenMeshes();
      if (!this.customizationPreviewMode) {
        this.armorySavedState = {
          phase: this.phase,
          camPos: this.camera.position.clone(),
          camQuat: this.camera.quaternion.clone(),
          camFov: this.camera.fov,
          playerPos: this.playerPos.clone(),
          playerYaw: this.playerYaw,
          playerVisible: this.playerRig.root.visible,
          fpVisible: this.fpRig.root.visible,
          kodaPos: this.kodaPos.clone(),
          kodaYaw: this.kodaYaw,
          kodaState: this.kodaState,
          sunPos: this.sunLight.position.clone(),
          sunTargetPos: this.sunLight.target.position.clone(),
          sunColorHex: this.sunLight.color.getHex(),
          sunIntensity: this.sunLight.intensity,
          fillPos: this.fillLight.position.clone(),
          fillColorHex: this.fillLight.color.getHex(),
          fillIntensity: this.fillLight.intensity,
          hemiIntensity: this.hemiLight.intensity,
          rimPos: this.muzzleFlashLight.position.clone(),
          rimColorHex: this.muzzleFlashLight.color.getHex(),
          rimIntensity: this.muzzleFlashLight.intensity,
          rimDistance: this.muzzleFlashLight.distance,
        };
      }
      this.customizationPreviewMode = true;
      this.armoryPreviewOrbitYaw = 0;
      this.armoryTargetOrbitYaw = 0;

      if (this.phase === 'title') {
        this.stageMenuPose(false);
        this.armoryAnchorPos.set(0.65, groundHeightAt(0.65, 1.8), 1.8);
        this.armoryBaseYaw = Math.PI - 0.28;
      } else {
        this.armoryAnchorPos.copy(this.playerPos);
        this.armoryBaseYaw = this.playerYaw;
      }

      // Reuse already-compiled scene lights as a balanced 3-Point Studio Portrait Rig (ZERO shader recompile)
      this.sunLight.color.setHex(0xfff1dc);
      this.sunLight.intensity = 1.38;
      this.fillLight.color.setHex(0x9fc4e8);
      this.fillLight.intensity = 0.44;
      this.hemiLight.intensity = 0.48;
      this.muzzleFlashLight.color.setHex(0xf6c978);
      this.muzzleFlashLight.distance = 8.5;
      this.muzzleFlashLight.intensity = 1.35;

      // Snap close-up studio framing immediately
      this.playerRig.root.visible = true;
      this.fpRig.root.visible = false;
      this.camera.fov = 44;
      this.camera.updateProjectionMatrix();
      this.updateArmoryStudioPreview(0.016, true);
      if (!this.isSoftwareGl && this.renderer.shadowMap.enabled) {
        this.renderer.shadowMap.needsUpdate = true;
      }
      this.world?.reflectiveWater?.setReflectionPaused(true);
      this.renderFrame();
    } else if (this.customizationPreviewMode) {
      this.customizationPreviewMode = false;
      if (this.armorySavedState) {
        const s = this.armorySavedState;
        this.armorySavedState = null;
        this.playerPos.copy(s.playerPos);
        this.playerYaw = s.playerYaw;
        this.playerRig.root.position.copy(s.playerPos);
        this.playerRig.root.rotation.y = s.playerYaw;
        this.playerRig.root.visible = s.playerVisible;
        this.fpRig.root.visible = s.fpVisible;
        this.kodaPos.copy(s.kodaPos);
        this.kodaYaw = s.kodaYaw;
        this.kodaState = s.kodaState;
        this.kodaRig.root.position.copy(s.kodaPos);
        this.kodaRig.root.rotation.y = s.kodaYaw;
        this.sunLight.position.copy(s.sunPos);
        this.sunLight.target.position.copy(s.sunTargetPos);
        this.sunLight.target.updateMatrixWorld();
        this.sunLight.color.setHex(s.sunColorHex);
        this.sunLight.intensity = s.sunIntensity;
        this.fillLight.position.copy(s.fillPos);
        this.fillLight.color.setHex(s.fillColorHex);
        this.fillLight.intensity = s.fillIntensity;
        this.hemiLight.intensity = s.hemiIntensity;
        this.muzzleFlashLight.position.copy(s.rimPos);
        this.muzzleFlashLight.color.setHex(s.rimColorHex);
        this.muzzleFlashLight.intensity = s.rimIntensity;
        this.muzzleFlashLight.distance = s.rimDistance;
        this.camera.fov = s.camFov;
        this.camera.updateProjectionMatrix();
        this.camera.position.copy(s.camPos);
        this.camera.quaternion.copy(s.camQuat);
        if (this.phase === 'title') {
          this.stageMenuPose(false);
        }
      }
      const nowPaused = this.isWorldRenderPaused();
      this.world?.reflectiveWater?.setReflectionPaused(nowPaused);
      if (!nowPaused) {
        this.renderFrame();
      }
    }

    const nowPaused = this.isWorldRenderPaused();
    if (wasPaused && !nowPaused && !this.destroyed) {
      this.lastTimeMs = performance.now();
      this.scheduleNextFrame();
    }
  }

  private updateArmoryStudioPreview(dt: number, snap = false): void {
    this.armoryPreviewOrbitYaw = snap
      ? this.armoryTargetOrbitYaw
      : THREE.MathUtils.damp(this.armoryPreviewOrbitYaw, this.armoryTargetOrbitYaw, 10, dt);

    const frame = computeArmoryStudioCameraFrame({
      anchorX: this.armoryAnchorPos.x,
      anchorY: this.armoryAnchorPos.y,
      anchorZ: this.armoryAnchorPos.z,
      baseYaw: this.armoryBaseYaw,
      userOrbitYaw: this.armoryPreviewOrbitYaw,
    });

    // Place hero at anchor & turn cleanly toward studio camera + user drag rotation
    this.playerRig.root.position.copy(this.armoryAnchorPos);
    this.playerRig.root.rotation.y = snap
      ? frame.characterFacingYaw
      : ThroneEngine.dampAngle(this.playerRig.root.rotation.y, frame.characterFacingYaw, 10, dt);
    this.playerRig.body.position.y = 0.92 + Math.sin(this.elapsed * 1.9) * 0.012;
    this.playerRig.head.rotation.y = Math.sin(this.elapsed * 0.55) * 0.08;

    // Position Koda visibly beside operator in studio portrait
    const kodaY = groundHeightAt(frame.kodaOffsetX, frame.kodaOffsetZ);
    this.kodaPos.set(frame.kodaOffsetX, kodaY, frame.kodaOffsetZ);
    this.kodaRig.root.position.copy(this.kodaPos);
    this.kodaYaw = Math.atan2(-(frame.camX - frame.kodaOffsetX), -(frame.camZ - frame.kodaOffsetZ));
    this.kodaRig.root.rotation.y = this.kodaYaw;
    this.kodaState = 'sit';
    this.updateKodaAnimation(dt, false);

    // Reposition existing compiled 3-point lights (Key / Cool Fill / Warm Rim) around hero
    this.sunLight.target.position.set(
      this.armoryAnchorPos.x,
      this.armoryAnchorPos.y + 1.32,
      this.armoryAnchorPos.z,
    );
    this.sunLight.target.updateMatrixWorld();
    const toCamX = frame.camX - this.armoryAnchorPos.x;
    const toCamZ = frame.camZ - this.armoryAnchorPos.z;
    const rightX = -toCamZ;
    const rightZ = toCamX;
    this.sunLight.position.set(
      this.armoryAnchorPos.x + toCamX * 1.35 + rightX * 0.85,
      this.armoryAnchorPos.y + 3.0,
      this.armoryAnchorPos.z + toCamZ * 1.35 + rightZ * 0.85,
    );
    this.fillLight.position.set(
      this.armoryAnchorPos.x + toCamX * 1.0 - rightX * 1.15,
      this.armoryAnchorPos.y + 1.9,
      this.armoryAnchorPos.z + toCamZ * 1.0 - rightZ * 1.15,
    );
    this.muzzleFlashLight.position.set(
      this.armoryAnchorPos.x - toCamX * 0.65 - rightX * 0.35,
      this.armoryAnchorPos.y + 2.25,
      this.armoryAnchorPos.z - toCamZ * 0.65 - rightZ * 0.35,
    );

    // Clamp studio camera above ground safely
    const safeCamY = Math.max(groundHeightAt(frame.camX, frame.camZ) + 0.55, frame.camY);
    _camGoal.set(frame.camX, safeCamY, frame.camZ);
    _lookGoal.set(frame.lookX, frame.lookY, frame.lookZ);
    if (snap) {
      this.camera.position.copy(_camGoal);
    } else {
      this.camera.position.lerp(_camGoal, 1 - Math.exp(-8.5 * dt));
    }
    this.camera.lookAt(_lookGoal);
  }

  private stageMenuPose(snapCamera = false): void {
    // Stage the masked operator facing the camera + Koda sitting faithfully beside the warm Ashen Clearing campfire
    this.activeVehicle = null;
    this.playerPos.set(0.65, groundHeightAt(0.65, 1.8), 1.8);
    // Rotate operator to face South-Southwest (+Z) toward the menu camera so the skull mask & visor are clearly visible!
    this.playerYaw = Math.PI - 0.28;
    this.playerRig.root.position.copy(this.playerPos);
    this.playerRig.root.rotation.y = this.playerYaw;
    this.playerRig.root.visible = true;
    this.fpRig.root.visible = false;

    this.kodaPos.set(2.05, groundHeightAt(2.05, 1.45), 1.45);
    this.kodaYaw = Math.PI - 0.15;
    this.kodaState = 'sit';
    this.kodaRig.root.position.copy(this.kodaPos);
    this.kodaRig.root.rotation.y = this.kodaYaw;

    if (snapCamera) {
      this.camera.position.set(-1.05, 1.72, 5.25);
      this.camera.lookAt(0.15, 1.24, 1.45);
      this.world.skyDome.position.copy(this.camera.position);
      this.renderFrame();
    }
  }

  public startNewGame(
    missionId = 'm1_ashes',
    skipOpeningDialogue = false,
    asNewGamePlus = false,
    isReplay = false,
  ): void {
    this.sound.unlock();
    this.sound.playUiTone('click');
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    this.customizationPreviewMode = false;
    this.isMissionReplay = isReplay;
    this.activeVehicle = null;
    this.posture = 'standing';
    this.hp = this.maxHp;
    this.stamina = 100;
    this.lives = this.maxLives;
    this.invulnTimer = 2.0;
    this.missionKills = 0;
    this.resetAllVirtualInputs();
    this.weapons = safeDeepClone(WEAPON_TEMPLATES);
    this.currentWeaponId = 'carbine';
    this.fpRig.setWeaponShape('carbine');

    if (asNewGamePlus) {
      this.newGamePlus = true;
      this.credits += 400;
    }
    if (!isReplay) {
      this.triggeredCompletionDialogues.delete(missionId);
    }

    this.guideBot.resetCampaignState(
      missionId,
      Array.from(this.completedMissions),
      this.campaignCompleted,
    );
    this.loadMission(missionId, !skipOpeningDialogue);
  }

  public loadMission(missionId: string, playIntroDialogue = true): void {
    const mission = MISSIONS.find((m) => m.id === missionId) ?? MISSIONS[0];
    this.currentMissionId = mission.id;
    this.missionKills = 0;
    this.lives = this.maxLives;
    this.hp = this.maxHp;
    this.medkits = MEDKIT_CONFIG.startCount;
    this.healingActive = false;
    this.healTimer = 0;
    this.healFlashTimer = 0;
    this.activeVehicle = null;
    this.posture = 'standing';

    // Spawn cleanly in Ashen Clearing facing North toward Bastion Black Radar Landmark (clear sightline!)
    this.playerPos.set(0, groundHeightAt(0, 5.5), 5.5);
    this.playerVel.set(0, 0, 0);
    this.playerYaw = 0;
    this.cameraPitch = 0.06;
    this.checkpointPos.copy(this.playerPos);
    this.checkpointName = `${mission.title} · Camp`;

    this.kodaPos.set(1.8, groundHeightAt(1.8, 4.4), 4.4);
    this.kodaState = 'follow';

    if (mission.timeOfDay !== undefined) this.timeOfDay = mission.timeOfDay;
    if (mission.weather) this.currentWeather = mission.weather;

    this.spawnMissionEnemies(mission.id);
    this.setPhase('playing');
    this.showToast(
      this.isMissionReplay
        ? `MISSION REPLAY: ${mission.title} (CAMPAIGN SAVE PROTECTED)`
        : `MISSION STARTED: ${mission.title}`,
    );
    this.sound.setMusicMood(mission.bossMission ? 'boss' : 'exploration');
    if (!this.isMissionReplay && !this.qaSuppressAutosave) {
      this.callbacks.onAutosave(this.exportSaveSlot('autosave'));
    }

    // Reset camera cleanly behind player & launch skippable Bezier-eased cinematic camera sweep
    this.snapGameplayCamera();
    if (playIntroDialogue) {
      this.cinematicSweepKind = mission.bossMission ? 'boss_vane' : 'launch';
      this.cinematicSweepLabel = mission.bossMission
        ? 'COLONEL MEREK VANE — THE THRONE'
        : `OPERATION: ${mission.title.toUpperCase()}`;
      this.missionIntroFlyDuration = mission.bossMission ? 3.2 : 2.8;
      this.missionIntroFlyTimer = this.missionIntroFlyDuration;
    } else {
      this.missionIntroFlyTimer = 0;
      this.cinematicSweepLabel = null;
    }

    // KAVACH Guide Bot: sync zone unlocks & trigger once-per-mission Bengali briefing (Rule A & D)
    this.guideBot.syncZoneUnlocks(
      mission.id,
      Array.from(this.completedMissions),
      this.campaignCompleted,
    );
    this.guideBot.onMissionStarted(mission.id);

    if (playIntroDialogue && mission.dialogueOnStart && DIALOGUE_NODES[mission.dialogueOnStart]) {
      const startNode = DIALOGUE_NODES[mission.dialogueOnStart];
      this.showSubtitle(
        startNode.speaker,
        getTranslatedText(startNode.text, startNode.translations, this.settings.subtitleLanguage),
        5.5,
      );
      bengaliVoice.speak({
        id: `mission_intro_${mission.id}_${startNode.id}`,
        priority: 'normal',
        bnText: startNode.translations?.bn,
        enText: startNode.text,
        hiText: startNode.translations?.hi,
        speakerId: startNode.speakerId,
      });
    }
  }

  public skipCinematicSweep(): void {
    const directorWasActive = sharedCinematicDirector.isActive();
    if (directorWasActive) {
      sharedCinematicDirector.skip();
    }
    if (this.missionIntroFlyTimer > 0 || directorWasActive) {
      this.missionIntroFlyTimer = 0;
      this.cinematicSweepLabel = null;
      this.hitstopTimer = 0;
      this.snapGameplayCamera();
      this.emitHud();
    }
  }

  public requestGuideHelp(): void {
    this.sound.unlock();
    this.sound.playUiTone('click');
    const mission = MISSIONS.find((m) => m.id === this.currentMissionId) ?? MISSIONS[0];
    const objDist = Math.hypot(
      mission.targetPos.x - this.playerPos.x,
      mission.targetPos.z - this.playerPos.z,
    );
    this.guideBot.requestGuidance(mission.id, objDist);
    this.emitHud();

    // Optional non-blocking online KAVACH tactical enhancement (gracefully no-ops offline)
    const curW = this.weapons[this.currentWeaponId];
    void onlineService
      .requestOnlineKavachTip({
        missionTitle: mission.title,
        objectiveText: mission.objectiveText,
        hp: Math.round(this.hp),
        ammo: curW.ammoInMag,
        language: this.settings.subtitleLanguage === 'en' ? 'en' : 'bn',
      })
      .then((res) => {
        if (!res || this.destroyed || this.phase !== 'playing') return;
        const tipLine = this.settings.subtitleLanguage === 'en' ? res.enText : res.bnText;
        if (!tipLine) return;
        this.showSubtitle('KAVACH LIVE INTEL', tipLine, 4.8);
        this.emitHud();
      });
  }

  public pauseGame(): void {
    this.resetAllVirtualInputs();
    if (this.phase === 'playing') {
      bengaliVoice.stopAll();
      this.sound.clearVoiceDucking();
      this.sound.setVehicleEngine(false, 0);
      this.setPhase('paused');
    }
  }

  public resumeGame(): void {
    this.resetAllVirtualInputs();
    if (this.phase === 'paused') {
      if (document.activeElement instanceof HTMLElement) {
        document.activeElement.blur();
      }
      this.setPhase('playing');
    }
  }

  public returnToTitle(): void {
    this.resetAllVirtualInputs();
    bengaliVoice.stopAll();
    this.sound.stopSpeech();
    this.sound.setVehicleEngine(false, 0);
    this.activeVehicle = null;
    this.activeDialogueNode = null;
    this.callbacks.onDialogueClose();
    this.setPhase('title');
    this.stageMenuPose(true);
    this.sound.setMusicMood('exploration');
  }

  private findSafeExteriorSpawn(targetX: number, targetZ: number, minClearance = 1.6): { x: number; z: number; y: number } {
    return findSafeExteriorSpawnPoint(targetX, targetZ, this.world?.colliders ?? [], {
      minClearance,
      waterLevel: WATER_LEVEL,
      heightFn: groundHeightAt,
      cameraCheckDist: this.cameraMode === 'tps' ? 3.2 : 0,
    });
  }

  public restartCheckpoint(): void {
    this.resetAllVirtualInputs();
    this.hp = this.maxHp;
    this.stamina = 100;
    this.activeVehicle = null;
    this.sound.setVehicleEngine(false, 0);
    this.posture = 'standing';
    const safeSpawn = this.findSafeExteriorSpawn(this.checkpointPos.x, this.checkpointPos.z, 1.6);
    this.playerPos.set(safeSpawn.x, safeSpawn.y, safeSpawn.z);
    this.checkpointPos.copy(this.playerPos);
    this.playerVel.set(0, 0, 0);
    this.invulnTimer = 2.0;
    this.playerRig.root.visible = this.cameraMode === 'tps';
    this.fpRig.root.visible = this.cameraMode === 'fps';
    this.setPhase('playing');
    this.snapGameplayCamera();
    this.showToast(`RESPAWNED AT ${this.checkpointName.toUpperCase()}`);
  }

  public fastTravelTo(x: number, z: number, label: string): void {
    this.resetAllVirtualInputs();
    this.sound.unlock();
    this.activeVehicle = null;
    this.sound.setVehicleEngine(false, 0);
    this.posture = 'standing';
    const safeSpawn = this.findSafeExteriorSpawn(x, z, 1.6);
    this.playerPos.set(safeSpawn.x, safeSpawn.y, safeSpawn.z);
    this.playerVel.set(0, 0, 0);
    this.checkpointPos.copy(this.playerPos);
    this.checkpointName = label;
    const kodaSpawn = this.findSafeExteriorSpawn(safeSpawn.x + 1.8, safeSpawn.z + 1.2, 0.9);
    this.kodaPos.set(kodaSpawn.x, kodaSpawn.y, kodaSpawn.z);
    this.kodaState = 'follow';
    this.playerRig.root.visible = this.cameraMode === 'tps';
    this.fpRig.root.visible = this.cameraMode === 'fps';
    this.setPhase('playing');
    this.snapGameplayCamera();
    this.vfxSystem?.triggerFastTravelPortal(safeSpawn.x, safeSpawn.y, safeSpawn.z);
    sharedCinematicDirector.startSectorFlyover(safeSpawn.x, safeSpawn.y, safeSpawn.z, label, {
      subtitle: 'SECTOR ARRIVAL',
      durationMs: 2900,
      onComplete: () => {
        if (!this.destroyed) {
          this.snapGameplayCamera();
        }
      },
    });
    if (!this.isSoftwareGl && this.renderer.shadowMap.enabled) {
      this.renderer.shadowMap.needsUpdate = true;
    }
    this.sound.playUiTone('pickup');
    this.showToast(`FAST TRAVELED TO ${label.toUpperCase()}`);
    if (!this.isMissionReplay) {
      this.callbacks.onAutosave(this.exportSaveSlot('autosave'));
    }
    this.emitHud();
  }

  public toggleCameraMode(): void {
    this.cameraMode = this.cameraMode === 'tps' ? 'fps' : 'tps';
    this.playerRig.root.visible = this.cameraMode === 'tps' && !this.activeVehicle;
    this.fpRig.root.visible = this.cameraMode === 'fps' && !this.activeVehicle;
    this.sound.playUiTone('click');
    this.showToast(this.cameraMode === 'fps' ? 'FIRST-PERSON CAMERA' : 'THIRD-PERSON CAMERA');
    this.emitHud();
  }

  public toggleCrouch(): void {
    if (this.activeVehicle || this.posture === 'swimming') return;
    // Tactical Sprint-Slide: pressing Crouch while sprinting triggers a 0.65s momentum slide
    if ((this.isSprintingNow || this.touchSprintActive) && this.grounded && this.slideTimer <= 0) {
      this.slideTimer = 0.65;
      this.posture = 'crouching';
      const sinY = Math.sin(this.playerYaw);
      const cosY = Math.cos(this.playerYaw);
      this.playerVel.x = -sinY * 10.4;
      this.playerVel.z = -cosY * 10.4;
      this.sound.playFootstep('dirt');
      _v1.set(this.playerPos.x, this.playerPos.y + 0.12, this.playerPos.z);
      this.spawnBurst(_v1, 0xb8a487, 8);
      this.emitHud();
      return;
    }
    this.posture = this.posture === 'crouching' ? 'standing' : 'crouching';
    this.sound.playUiTone('click');
    this.emitHud();
  }

  public cycleVisionMode(): void {
    this.sound.unlock();
    const order: Array<'off' | 'flashlight' | 'nvg'> = ['off', 'flashlight', 'nvg'];
    this.visionMode = order[(order.indexOf(this.visionMode) + 1) % order.length];
    this.tacticalFlashlight.intensity = this.visionMode === 'flashlight' ? 12.5 : 0;
    this.sound.playUiTone('click');
    this.showToast(
      this.visionMode === 'flashlight'
        ? 'TACTICAL FLASHLIGHT: ON'
        : this.visionMode === 'nvg'
          ? 'NIGHT VISION (NVG): ACTIVE'
          : 'TACTICAL OPTICS: OFF',
    );
    this.emitHud();
  }

  public setCustomWaypoint(x: number | null, z?: number): void {
    this.sound.unlock();
    if (x === null || typeof z !== 'number' || !Number.isFinite(x) || !Number.isFinite(z)) {
      this.customWaypoint = null;
      if (this.waypointBeamMesh) this.waypointBeamMesh.visible = false;
      this.sound.playUiTone('click');
      this.showToast('CUSTOM WAYPOINT CLEARED');
      this.emitHud();
      return;
    }
    const clamped = clampToPlayableRadius(x, z);
    this.customWaypoint = { x: Math.round(clamped.x), z: Math.round(clamped.z) };
    if (this.waypointBeamMesh) {
      const wy = groundHeightAt(clamped.x, clamped.z);
      this.waypointBeamMesh.position.set(clamped.x, wy + 18, clamped.z);
      this.waypointBeamMesh.visible = true;
    }
    this.sound.playUiTone('pickup');
    this.showToast(`GOLD WAYPOINT BEACON SET (${Math.round(clamped.x)}m, ${Math.round(clamped.z)}m)`);
    this.emitHud();
  }

  public orderSquad(order: 'follow' | 'hold' | 'attack'): void {
    this.sound.unlock();
    this.squadOrder = order;
    if (order === 'follow') {
      this.kodaState = 'follow';
    } else if (order === 'hold') {
      this.kodaState = 'sit';
    } else {
      this.kodaState = 'attack';
    }
    this.sound.playUiTone('click');
    const reply = SQUAD_COMMAND_REPLIES[order];
    this.squadRadioBanner = { speaker: reply.speakerName, text: reply.bnText };
    this.squadRadioTimer = 2.6;
    this.showToast(reply.toast);
    if (!this.settings.muted && this.settings.bengaliVoiceEnabled) {
      bengaliVoice.speak({
        id: `squad_cmd_${order}_${Date.now()}`,
        priority: 'critical',
        bnText: reply.bnText,
        speakerId: reply.speakerId,
      });
    }
    this.emitHud();
  }

  public triggerKodaScoutCommand(): void {
    this.sound.unlock();
    this.commandKoda('scout');
    const reply = SQUAD_COMMAND_REPLIES.koda_scout;
    this.squadRadioBanner = { speaker: reply.speakerName, text: reply.bnText };
    this.squadRadioTimer = 2.6;
    if (!this.settings.muted && this.settings.bengaliVoiceEnabled) {
      bengaliVoice.speak({
        id: `squad_cmd_koda_scout_${Date.now()}`,
        priority: 'critical',
        bnText: reply.bnText,
        speakerId: reply.speakerId,
      });
    }
    this.emitHud();
  }

  public useMedkit(): void {
    this.sound.unlock();
    if (this.phase !== 'playing') return;
    if (this.healingActive) return;
    if (this.hp >= this.maxHp) {
      this.sound.playUiTone('click');
      this.showToast('HEALTH ALREADY FULL');
      this.emitHud();
      return;
    }
    if (this.medkits <= 0) {
      this.sound.playUiTone('click');
      this.showToast('NO MEDKITS REMAINING');
      this.emitHud();
      return;
    }
    this.healingActive = true;
    this.healTimer = MEDKIT_CONFIG.healDurationSec;
    this.sound.playUiTone('pickup');
    this.showToast('APPLYING TACTICAL MEDKIT...');
    this.emitHud();
  }

  public buyQuickMedkit(): void {
    this.sound.unlock();
    if (this.phase !== 'playing') return;
    const res = evaluateQuickMedkitPurchase(
      this.credits,
      this.medkits,
      this.maxMedkits,
      QUICK_MEDKIT_CREDIT_COST,
    );
    if (!res.purchased) {
      this.sound.playUiTone('click');
      if (res.reason === 'full') {
        this.showToast(`MEDKITS FULL (${this.medkits}/${this.maxMedkits})`);
      } else {
        this.showToast(`NEED ${QUICK_MEDKIT_CREDIT_COST} CR FOR MEDKIT`);
      }
      this.emitHud();
      return;
    }
    this.credits = res.nextCredits;
    this.medkits = res.nextMedkits;
    this.sound.playUiTone('pickup');
    this.showToast(`MEDKIT PURCHASED (-${QUICK_MEDKIT_CREDIT_COST} CR)`);
    if (!this.isMissionReplay) {
      this.callbacks.onAutosave(this.exportSaveSlot('autosave'));
    }
    this.emitHud();
  }

  public selectWeapon(id: WeaponId): void {
    if (this.currentWeaponId === id) return;
    const prevWeaponId = this.currentWeaponId;
    this.currentWeaponId = id;
    this.reloading = false;
    if (id === 'grenade' || prevWeaponId === 'sniper') {
      this.touchAdsToggled = false;
      this.adsHeld = this.isAdsActive;
    }
    this.fpRig.setWeaponShape(id);
    this.sound.playUiTone('click');
    this.emitHud();
  }

  public handleReloadOrRepair(): void {
    if (this.nearbyVehicleRepair && !this.activeVehicle) {
      const veh = this.world.vehicles.find((v) => v.id === this.nearbyVehicleRepair?.id);
      if (veh && veh.hp < veh.maxHp) {
        veh.hp = Math.min(veh.maxHp, veh.hp + 75);
        this.sound.playUiTone('pickup');
        this.spawnBurst(veh.root.position, 0x55d49a, 12);
        this.showToast(`REPAIRED ${veh.name.toUpperCase()} (${Math.round(veh.hp)}/${veh.maxHp})`);
        this.emitHud();
        return;
      }
    }
    const w = this.weapons[this.currentWeaponId];
    if (!this.reloading && w.ammoInMag < w.magSize && w.reserveAmmo > 0) {
      this.reloading = true;
      this.reloadTimer = w.reloadTime;
      this.sound.playUiTone('reload');
      this.emitHud();
    }
  }

  public toggleMute(): void {
    this.settings.muted = !this.settings.muted;
    if (this.settings.muted) {
      bengaliVoice.stopAll();
    }
    this.sound.applySettings(this.settings);
    this.callbacks.onSettingsSync?.(this.getSettings());
    this.emitHud();
  }

  private initLongTaskObserver(): void {
    if (typeof window === 'undefined' || typeof PerformanceObserver === 'undefined') return;
    try {
      const supported = (PerformanceObserver as unknown as { supportedEntryTypes?: string[] }).supportedEntryTypes;
      if (Array.isArray(supported) && !supported.includes('longtask')) return;
      const obs = new PerformanceObserver((list) => {
        const entries = list.getEntries();
        for (let i = 0; i < entries.length; i++) {
          const dur = entries[i].duration;
          if (Number.isFinite(dur) && dur >= 50) {
            this.longTaskCount += 1;
            if (dur > this.maxLongTaskMs) {
              this.maxLongTaskMs = Math.round(dur * 10) / 10;
            }
          }
        }
      });
      obs.observe({ type: 'longtask', buffered: true });
      this.longTaskObserver = obs;
    } catch {
      // Long Task API unavailable in this environment
    }
  }

  public recordInputAckMs(ms: number): void {
    if (Number.isFinite(ms) && ms >= 0) {
      this.lastInputAckMs = Math.round(ms * 10) / 10;
    }
  }

  private disposeRigOwnedResources(root: THREE.Object3D): void {
    invalidateGlbGenerationToken(root);
    const disposedGeos = new Set<THREE.BufferGeometry>();
    const disposedMats = new Set<THREE.Material>();
    const disposedTex = new Set<THREE.Texture>();
    root.traverse((obj) => {
      const m = obj as THREE.Mesh;
      if (m.isMesh) {
        if (m.geometry && !m.geometry.userData?.sharedCached && !disposedGeos.has(m.geometry)) {
          disposedGeos.add(m.geometry);
          m.geometry.dispose();
        }
        if (m.material) {
          const mats = Array.isArray(m.material) ? m.material : [m.material];
          for (let i = 0; i < mats.length; i++) {
            const mat = mats[i];
            if (mat && !mat.userData?.sharedCached && !disposedMats.has(mat)) {
              const std = mat as THREE.MeshStandardMaterial;
              for (const tex of [std.map, std.normalMap, std.roughnessMap, std.metalnessMap, std.aoMap, std.emissiveMap]) {
                if (tex && tex.userData?.ownedByGlb && !tex.userData?.sharedCached && !disposedTex.has(tex)) {
                  disposedTex.add(tex);
                  tex.dispose();
                }
              }
              disposedMats.add(mat);
              mat.dispose();
            }
          }
        }
      }
    });
  }

  public applySettings(next: GameSettings): void {
    const prev = this.settings;
    const prevGyroEnabled = prev.gyroEnabled;
    const prevQuality = prev.graphicsQuality;
    const normalized = normalizeGraphicsSettings(next, next.mobileControlsEnabled);
    const merged: GameSettings = {
      ...next,
      ...normalized,
    };

    const graphicsChanged =
      prev.graphicsQuality !== merged.graphicsQuality ||
      prev.graphics !== merged.graphics ||
      prev.lightingMood !== merged.lightingMood ||
      prev.cinematicEffects !== merged.cinematicEffects ||
      prev.colorblindMode !== merged.colorblindMode ||
      prev.mobileControlsEnabled !== merged.mobileControlsEnabled ||
      prev.cpuEnhancerEnabled !== merged.cpuEnhancerEnabled ||
      prev.season !== merged.season;

    const paletteChanged =
      prev.season !== merged.season ||
      prev.lightingMood !== merged.lightingMood ||
      prev.weatherOverride !== merged.weatherOverride;

    this.settings = merged;

    if (normalized.graphicsQuality !== prevQuality || !next.mobileControlsEnabled) {
      this.adaptiveQuality = createAdaptiveQualityState();
      this.adaptiveEvalAccum = 0;
    }
    if (!next.gyroEnabled || next.gyroEnabled !== prevGyroEnabled) {
      this.lastGyroGamma = null;
      this.lastGyroBeta = null;
    }
    this.guideBot.setEnabled(this.settings.guideBotEnabled);
    this.sound.applySettings(this.settings);

    if (next.weatherOverride !== 'dynamic') {
      this.currentWeather = next.weatherOverride;
    }

    if (graphicsChanged) {
      this.applyGraphicsRuntimePreset();
      this.updateDynamicLightAndShadowPool(0, true);
    }
    if (paletteChanged) {
      this.applySeasonPalette();
    }
    if (graphicsChanged && !this.destroyed && !this.webglContextLost && !this.isSoftwareGl && this.isWorldRenderPaused()) {
      // On real hardware GPUs, schedule 1 cancellable confirmation preview frame after 90ms so rapid preset taps never block UI paint
      if (this.pendingPreviewRenderTimer !== null) {
        window.clearTimeout(this.pendingPreviewRenderTimer);
      }
      this.pendingPreviewRenderTimer = window.setTimeout(() => {
        this.pendingPreviewRenderTimer = null;
        if (!this.destroyed && !this.webglContextLost && this.isWorldRenderPaused()) {
          this.renderFrame();
          this.emitHud();
        }
      }, 90);
    }
    this.emitHud();
  }

  public applyCustomization(next: CustomizationState, spendCredits = 0): void {
    if (spendCredits > 0 && this.credits >= spendCredits) {
      this.credits -= spendCredits;
    }
    const prev = this.customization;
    const playerChanged =
      prev.outfitId !== next.outfitId ||
      prev.accessoryId !== next.accessoryId ||
      prev.weaponSkinId !== next.weaponSkinId;

    this.customization = safeDeepClone(next);

    if (playerChanged) {
      this.playerRig.skinnedController?.dispose();
      this.playerRig.skinnedController = null;
      const oldPlayerRoot = this.playerRig.root;
      const oldPlayerPos = oldPlayerRoot.position.clone();
      const oldPlayerRot = oldPlayerRoot.rotation.clone();
      const oldPlayerVis = oldPlayerRoot.visible;
      this.scene.remove(oldPlayerRoot);
      this.disposeRigOwnedResources(oldPlayerRoot);

      this.playerRig = buildOperatorModel(
        this.textures,
        next.outfitId,
        next.accessoryId,
        next.weaponSkinId,
      );
      this.playerRig.root.position.copy(oldPlayerPos);
      this.playerRig.root.rotation.copy(oldPlayerRot);
      this.playerRig.root.visible = oldPlayerVis;
      this.scene.add(this.playerRig.root);
      void tryLoadDropInCharacterGlb('kaelen', this.playerRig);
      applyOperatorAppearance(
        this.playerRig,
        next.outfitId,
        next.accessoryId,
        next.weaponSkinId,
      );
      const skin = WEAPON_SKIN_CATALOG.find((s) => s.id === next.weaponSkinId) ?? WEAPON_SKIN_CATALOG[0];
      this.fpRig.bodyMat.color.setHex(skin.bodyColor);
      this.fpRig.accentMat.color.setHex(skin.accentColor);
    }

    // Rebuild ONLY squadmate rigs whose outfit index actually changed, disposing replaced GPU resources cleanly
    for (const sa of this.squadActors) {
      const prevIdx = prev.squadOutfits[sa.id] ?? 0;
      const idx = next.squadOutfits[sa.id] ?? 0;
      if (idx === prevIdx) continue;
      sa.rig.skinnedController?.dispose();
      sa.rig.skinnedController = null;
      const oldSquadRoot = sa.rig.root;
      const oldPos = oldSquadRoot.position.clone();
      const oldRotY = oldSquadRoot.rotation.y;
      const oldVis = oldSquadRoot.visible;
      this.scene.remove(oldSquadRoot);
      this.disposeRigOwnedResources(oldSquadRoot);
      sa.rig = buildSquadmateModel(this.textures, sa.id, idx);
      sa.rig.root.position.copy(oldPos);
      sa.rig.root.rotation.y = oldRotY;
      sa.rig.root.visible = oldVis;
      this.scene.add(sa.rig.root);
      void tryLoadDropInCharacterGlb(sa.id, sa.rig);
    }
    this.sound.playUiTone('click');
    this.emitHud();
  }

  public getCustomization(): CustomizationState {
    return safeDeepClone(this.customization);
  }

  public getSettings(): GameSettings {
    return { ...this.settings };
  }

  public getDialogueHistory(): DialogueHistoryEntry[] {
    return [...this.dialogueHistory];
  }

  // =========================================================================
  // KODA COMPANION INTERACTIONS
  // =========================================================================

  public petKoda(): void {
    this.sound.unlock();
    const nowMs = performance.now();
    const petCheck = evaluateKodaPetAction(nowMs, this.lastKodaPetMs);
    if (!petCheck.allowed) {
      this.sound.playUiTone('click');
      this.showToast(`Koda is resting — pet again in ${petCheck.remainingSec}s`);
      this.emitHud();
      return;
    }
    this.lastKodaPetMs = nowMs;
    this.kodaState = 'pet';
    this.kodaActionTimer = 2.6;
    this.kodaBondXp += 16;
    this.kodaMorale = Math.min(100, this.kodaMorale + 14);
    this.kodaLastReaction = 'Tail wagging happily after petting';
    this.sound.playDogSound('happy');
    this.spawnBurst(this.kodaPos, 0xf2c66d, 10);
    const b = computeBondInfo(this.kodaBondXp);
    const { newlyUnlocked } = onlineService.recordGameplayEvent({ type: 'koda' });
    this.showToast(
      newlyUnlocked.length > 0
        ? `ACHIEVEMENT UNLOCKED: ${newlyUnlocked[0].title.toUpperCase()}!`
        : `PETTED KODA · BOND LV.${b.level} (+16 XP)`,
    );
    this.emitHud();
  }

  public feedKoda(): void {
    this.sound.unlock();
    this.kodaState = 'feed';
    this.kodaActionTimer = 2.8;
    this.kodaHunger = Math.min(100, this.kodaHunger + 35);
    this.kodaBondXp += 20;
    this.kodaMorale = Math.min(100, this.kodaMorale + 18);
    this.kodaLastReaction = 'Enjoying field rations · Energized!';
    this.sound.playDogSound('happy');
    this.spawnBurst(this.kodaPos, 0x6dd49a, 10);
    const b = computeBondInfo(this.kodaBondXp);
    const { newlyUnlocked } = onlineService.recordGameplayEvent({ type: 'koda' });
    this.showToast(
      newlyUnlocked.length > 0
        ? `ACHIEVEMENT UNLOCKED: ${newlyUnlocked[0].title.toUpperCase()}!`
        : `FED KODA · BOND LV.${b.level} (+20 XP)`,
    );
    this.emitHud();
  }

  public commandKoda(state: KodaState): void {
    this.sound.unlock();
    this.kodaState = state;
    if (state === 'scout') {
      this.kodaScoutTimer = 8.0;
      for (const en of this.enemies) {
        if (!en.dead && en.state !== 'ko' && en.rig.hpBarGroup) {
          en.rig.hpBarGroup.visible = true;
        }
      }
    }
    this.sound.playDogSound(state === 'scout' || state === 'attack' ? 'alert' : 'bark');
    const labels: Record<KodaState, string> = {
      follow: 'Koda: Heeling beside you',
      sit: 'Koda: Holding position (Sit)',
      sleep: 'Koda: Resting by camp',
      scout: 'Koda: Scouting enemies & hidden intel (8s ping)',
      attack: 'Koda: Engaging nearest hostile!',
      ride: 'Koda: Riding in vehicle',
      pet: 'Koda: Bonding',
      feed: 'Koda: Eating rations',
    };
    this.kodaLastReaction = labels[state];
    this.showToast(labels[state].toUpperCase());
    this.emitHud();
  }

  public commandKodaCycle(): void {
    const order: KodaState[] = ['follow', 'scout', 'attack', 'sit', 'sleep'];
    const idx = order.indexOf(this.kodaState);
    this.commandKoda(order[(idx + 1) % order.length]);
  }

  // =========================================================================
  // SAFE CAMP ACTIONS
  // =========================================================================

  public campRestAndSleep(): void {
    this.timeOfDay = (this.timeOfDay + 6) % 24;
    this.hp = this.maxHp;
    this.stamina = 100;
    this.posture = 'sleeping';
    this.kodaState = 'sleep';
    this.refillAllAmmo();
    this.sound.playUiTone('pickup');
    this.showToast(`RESTED AT CAMP · TIME ${Math.floor(this.timeOfDay)}:00 · FULL HP & AMMO`);
    this.callbacks.onAutosave(this.exportSaveSlot('autosave'));
    this.emitHud();
  }

  public cycleCampMusic(trackIdx?: number): void {
    this.sound.unlock();
    const nextIdx =
      trackIdx !== undefined
        ? trackIdx % CAMP_MUSIC_TRACKS.length
        : (this.settings.campTrackIndex + 1) % CAMP_MUSIC_TRACKS.length;
    this.settings.campTrackIndex = nextIdx;
    this.campMusicManual = true;
    const tr = CAMP_MUSIC_TRACKS[nextIdx];
    this.musicMood = tr.mood;
    this.sound.setMusicMood(tr.mood);
    this.sound.playUiTone('click');
    this.showToast(`CAMP RADIO: ${tr.name}`);
    this.callbacks.onSettingsSync?.(this.getSettings());
    this.emitHud();
  }

  public refillAllAmmo(): void {
    for (const key of Object.keys(this.weapons) as WeaponId[]) {
      const tpl = WEAPON_TEMPLATES[key];
      this.weapons[key].ammoInMag = tpl.magSize;
      this.weapons[key].reserveAmmo = tpl.reserveAmmo;
    }
    this.sound.playUiTone('reload');
    this.emitHud();
  }

  // =========================================================================
  // INTERACTIVE CINEMATIC DIALOGUE SYSTEM
  // =========================================================================

  public openDialogue(nodeId: string): void {
    const node = DIALOGUE_NODES[nodeId];
    if (!node) return;
    this.resetAllVirtualInputs();
    bengaliVoice.stopAll();
    this.activeDialogueNode = node;
    this.setPhase('dialogue');
    this.sound.setMusicMood(node.emotion === 'betrayal' ? 'mystery' : 'emotional');

    const localized = getTranslatedText(node.text, node.translations, this.settings.subtitleLanguage);
    bengaliVoice.speak({
      id: `dialogue_${node.id}_${Date.now()}`,
      priority: 'critical',
      bnText: node.translations?.bn,
      enText: node.text,
      hiText: node.translations?.hi,
      speakerId: node.speakerId,
    });

    this.dialogueHistory.push({
      speaker: node.speaker,
      text: localized,
      timestamp: `${Math.floor(this.timeOfDay).toString().padStart(2, '0')}:00`,
    });
    if (this.dialogueHistory.length > 40) this.dialogueHistory.shift();

    this.callbacks.onDialogueOpen(node, [...this.dialogueHistory]);
  }

  public advanceDialogue(choice?: DialogueChoice): void {
    this.resetAllVirtualInputs();
    this.sound.stopSpeech();
    const current = this.activeDialogueNode;
    if (!current) return;

    if (choice) {
      this.dialogueChoices[current.id] = choice.id;
      if (choice.flag) this.storyFlags.add(choice.flag);
      if (choice.bondDelta) this.kodaBondXp += choice.bondDelta;
      if (choice.trustDelta) {
        for (const [sid, delta] of Object.entries(choice.trustDelta)) {
          const sm = this.squadState.find((s) => s.id === sid);
          if (sm && typeof delta === 'number') {
            sm.trust = THREE.MathUtils.clamp(sm.trust + delta, 0, 100);
            if (sid === 'viktor' && delta < -30) sm.betrayed = true;
          }
        }
      }
      if (this.dialogueHistory.length > 0) {
        this.dialogueHistory[this.dialogueHistory.length - 1].choiceMade = getTranslatedText(
          choice.text,
          choice.translations,
          this.settings.subtitleLanguage,
        );
      }
      this.sound.playUiTone('click');

      if (choice.nextNodeId && DIALOGUE_NODES[choice.nextNodeId]) {
        this.openDialogue(choice.nextNodeId);
        return;
      }

      // Check if this was the final Colonel Vane ending decision!
      if (current.id === 'm4_vane_confront') {
        this.activeDialogueNode = null;
        this.callbacks.onDialogueClose();
        this.triggerCampaignFinale();
        return;
      }
    } else if (current.nextNodeId && DIALOGUE_NODES[current.nextNodeId]) {
      this.openDialogue(current.nextNodeId);
      return;
    }

    // Complete dialogue node
    const evt = current.onCompleteEvent;
    this.activeDialogueNode = null;
    this.callbacks.onDialogueClose();
    this.setPhase('playing');
    this.sound.setMusicMood('exploration');

    if (evt === 'unlock_m3') {
      this.loadMission('m3_betrayal', false);
      this.openDialogue('m3_viktor_betrayal');
    } else if (evt === 'unlock_m4') {
      this.loadMission('m4_throne', false);
    } else if (evt === 'spawn_m3_ambush') {
      this.showToast('OBSIDIAN SYNDICATE AMBUSH AT MISTFALL RIVER!');
    }
    this.callbacks.onAutosave(this.exportSaveSlot('autosave'));
    this.emitHud();
  }

  /**
   * Safely dismisses any active interactive dialogue without soft-locking gameplay
   * (used by top-right CLOSE button, Escape key, and Android hardware Back).
   */
  public closeDialogue(): void {
    this.resetAllVirtualInputs();
    bengaliVoice.stopAll();
    this.sound.stopSpeech();
    this.activeDialogueNode = null;
    this.callbacks.onDialogueClose();
    if (this.phase === 'dialogue') {
      this.setPhase('playing');
      this.sound.setMusicMood('exploration');
    }
    this.emitHud();
  }

  // =========================================================================
  // INTERACTIONS (DOORS, VEHICLES, SQUAD, KODA, INTEL, CAMP, LADDERS)
  // =========================================================================

  public triggerInteract(): void {
    if (this.phase !== 'playing') return;
    this.sound.unlock();

    // Exit vehicle if currently driving
    if (this.activeVehicle) {
      this.exitVehicle();
      return;
    }

    const p = this.interactPrompt;
    if (!p) return;

    if (p.actionType === 'door') {
      const door = this.world.doors.find((d) => d.id === p.id);
      if (door) {
        door.open = !door.open;
        this.sound.playUiTone('click');
        this.showToast(door.open ? `OPENED ${door.label.toUpperCase()}` : `CLOSED ${door.label.toUpperCase()}`);
      }
    } else if (p.actionType === 'vehicle') {
      const veh = this.world.vehicles.find((v) => v.id === p.id);
      if (veh) this.enterVehicle(veh);
    } else if (p.actionType === 'koda') {
      this.petKoda();
    } else if (p.actionType === 'squad') {
      const sid = p.id as SquadmateId;
      const introMiraDone =
        Boolean(this.dialogueChoices.intro_mira_1) ||
        this.storyFlags.has('trusted_mira') ||
        this.storyFlags.has('guarded_past') ||
        this.storyFlags.has('ruthless_oath') ||
        this.completedMissions.has('m1_ashes');
      const viperBriefDone =
        Boolean(this.dialogueChoices.m2_viper_brief) ||
        this.storyFlags.has('viper_loyal') ||
        this.completedMissions.has('m2_supply');
      const viktorConfrontDone =
        Boolean(this.dialogueChoices.m3_viktor_betrayal) ||
        this.storyFlags.has('spared_viktor') ||
        this.storyFlags.has('exiled_viktor') ||
        this.storyFlags.has('condemned_viktor') ||
        this.completedMissions.has('m3_betrayal');

      if (sid === 'mira' && !introMiraDone) {
        this.openDialogue('intro_mira_1');
      } else if (
        sid === 'viper' &&
        !viperBriefDone &&
        (this.currentMissionId === 'm2_supply' || this.completedMissions.has('m1_ashes'))
      ) {
        this.openDialogue('m2_viper_brief');
      } else if (
        sid === 'viktor' &&
        !viktorConfrontDone &&
        (this.currentMissionId === 'm3_betrayal' || this.completedMissions.has('m2_supply'))
      ) {
        this.openDialogue('m3_viktor_betrayal');
      } else {
        // Story beat already completed or not yet unlocked: route to contextual squad sitrep + Camp Hub
        const sm = this.squadState.find((s) => s.id === sid);
        const intelFound = this.world.intelItems.filter((it) => it.collected).length;
        const contextualLine =
          sid === 'mira'
            ? intelFound >= 3
              ? 'All three Operation Eclipse dossiers are decrypted, Ash. Ready to broadcast when you hit Bastion Black.'
              : `Stay sharp out there, Ash. We have ${intelFound}/${this.world.intelItems.length} Crypt dossiers logged at camp.`
            : sid === 'viper'
              ? 'Vehicles are fueled and optics are zeroed. Say the word in the Camp Hub when you want a tactical rundown.'
              : this.storyFlags.has('spared_viktor')
                ? 'My Bastion Black cipher codes are active, Ash. I will not waste the second chance you gave me.'
                : this.storyFlags.has('exiled_viktor') || this.storyFlags.has('condemned_viktor')
                  ? 'Keep your eyes on Bastion Black, Ash. Whatever trust remained is gone.'
                  : 'Perimeter sensors are steady around Ashen Clearing. Check the Camp Hub if you need a sitrep.';
        this.speakCustomLine(sid, sm?.name ?? sid, contextualLine);
        this.callbacks.onCampOpen();
        this.setPhase('paused');
      }
    } else if (p.actionType === 'camp_fire') {
      this.posture = 'sitting';
      this.hp = Math.min(this.maxHp, this.hp + 35);
      this.callbacks.onCampOpen();
      this.setPhase('paused');
    } else if (p.actionType === 'camp_bed') {
      this.campRestAndSleep();
    } else if (p.actionType === 'camp_radio') {
      this.cycleCampMusic();
    } else if (p.actionType === 'camp_crate') {
      this.refillAllAmmo();
      this.callbacks.onCampOpen();
      this.setPhase('paused');
    } else if (p.actionType === 'intel') {
      const item = this.world.intelItems.find((it) => it.id === p.id);
      if (item && !item.collected) {
        item.collected = true;
        item.mesh.visible = false;
        this.credits += 120;
        this.score += 300;
        this.sound.playUiTone('pickup');
        this.spawnBurst(item.pos, 0xffd26b, 18);
        const foundCount = this.world.intelItems.filter((it) => it.collected).length;
        const { newlyUnlocked } = onlineService.recordGameplayEvent({ type: 'intel', score: this.score });
        this.showToast(
          newlyUnlocked.length > 0
            ? `ACHIEVEMENT UNLOCKED: ${newlyUnlocked[0].title.toUpperCase()}!`
            : `INTEL RECOVERED (${foundCount}/${this.world.intelItems.length}): ${item.title}`,
        );
        this.checkMissionCompletion();
      }
    } else if (p.actionType === 'ladder') {
      const lad = this.world.ladderSpots.find((l) => l.id === p.id);
      if (lad) {
        this.posture = 'climbing';
        this.playerVel.set(0, 0, 0);
        if (this.playerPos.y >= lad.topY - 1.2) {
          this.playerPos.set(lad.base.x, lad.base.y, lad.base.z + 0.65);
          this.grounded = true;
          this.posture = 'standing';
          this.sound.playFootstep('stone');
          this.showToast('DESCENDED INDUSTRIAL WATCHTOWER');
        } else {
          // Place cleanly on the 4.4x4.4 watchtower deck centered at (lad.base.x, lad.base.z - 2.45)
          this.playerPos.set(lad.base.x, lad.topY, lad.base.z - 1.65);
          this.grounded = true;
          this.posture = 'standing';
          this.sound.playFootstep('stone');
          this.showToast('CLIMBED INDUSTRIAL WATCHTOWER');
        }
      }
    }
    this.emitHud();
  }

  private enterVehicle(veh: VehicleRig): void {
    this.activeVehicle = veh;
    this.mouseAdsHeld = false;
    this.touchAdsToggled = false;
    this.adsHeld = false;
    this.touchVehicleLift = 0;
    this.posture = 'driving';
    this.playerRig.root.visible = false;
    this.fpRig.root.visible = false;
    this.kodaState = 'ride';
    this.sound.playUiTone('click');
    this.showToast(`BOARDED ${veh.name.toUpperCase()} · KODA ABOARD · [E] EXIT`);
    this.emitHud();
  }

  private exitVehicle(): void {
    if (!this.activeVehicle) return;
    const veh = this.activeVehicle;
    const exitX = veh.root.position.x + Math.cos(veh.heading) * 2.8;
    const exitZ = veh.root.position.z - Math.sin(veh.heading) * 2.8;
    this.playerPos.set(exitX, Math.max(groundHeightAt(exitX, exitZ), WATER_LEVEL), exitZ);
    this.kodaPos.set(exitX + 1.4, groundHeightAt(exitX + 1.4, exitZ), exitZ);
    this.activeVehicle = null;
    this.touchVehicleLift = 0;
    this.posture = 'standing';
    this.kodaState = 'follow';
    this.playerRig.root.visible = this.cameraMode === 'tps';
    this.fpRig.root.visible = this.cameraMode === 'fps';
    this.sound.setVehicleEngine(false, 0);
    this.sound.playUiTone('click');
    this.showToast(`EXITED ${veh.name.toUpperCase()}`);
    this.emitHud();
  }

  // =========================================================================
  // COMBAT, WEAPONS & DESTRUCTIBLE BARRELS
  // =========================================================================

  public fireCurrentWeapon(): void {
    if (this.phase !== 'playing' || this.activeVehicle || this.reloading || this.fireCooldown > 0) return;
    if (this.swimHolstered) {
      this.showToast('WEAPON HOLSTERED WHILE SWIMMING — SURFACE OR SWITCH TO SIDEARM');
      return;
    }
    const w = this.weapons[this.currentWeaponId];
    if (w.ammoInMag <= 0) {
      this.handleReloadOrRepair();
      return;
    }

    w.ammoInMag--;
    this.fireCooldown = 1 / w.fireRate;
    this.weaponKick = Math.min(0.18, this.weaponKick + w.recoil * 2.5);
    this.cameraTrauma = Math.min(1, this.cameraTrauma + w.recoil * 4.5);
    this.fovKick = Math.min(4.2, this.fovKick + (this.currentWeaponId === 'sniper' ? 3.5 : 1.5));

    if (this.currentWeaponId === 'grenade') {
      this.throwGrenade();
      this.emitHud();
      return;
    }

    // Subtle comfortable vertical + horizontal camera recoil kick + spring-damper viewmodel impulse
    const pitchKick = w.recoil * (this.isAdsActive ? 0.45 : 0.75);
    const yawKick = (Math.random() - 0.5) * w.recoil * (this.isAdsActive ? 0.4 : 0.75);
    this.cameraPitch = THREE.MathUtils.clamp(this.cameraPitch + pitchKick, -0.82, 0.92);
    this.playerYaw += yawKick;
    this.weaponRecoilYaw = THREE.MathUtils.clamp(this.weaponRecoilYaw + yawKick * 2.2, -0.08, 0.08);
    this.pendingRecoilImpulse += w.recoil * (this.isAdsActive ? 0.85 : 1.25);

    this.sound.playGunshot(
      this.currentWeaponId === 'pistol'
        ? 'pistol'
        : this.currentWeaponId === 'sniper'
          ? 'sniper'
          : 'carbine',
    );

    // Compute aim ray from camera center (+ subtle aim assist if enabled & allowed by difficulty)
    const diff = computeDifficultyParams(this.settings.difficulty);
    this.camera.getWorldDirection(_dir);
    _v1.copy(this.camera.position);

    if (this.settings.aimAssist && diff.aimAssistAngleRad > 0) {
      let hasBestTarget = false;
      let bestAngle = diff.aimAssistAngleRad;
      for (const en of this.enemies) {
        if (en.dead || en.state === 'ko') continue;
        _v2.set(en.pos.x, en.pos.y + 1.25, en.pos.z).sub(_v1);
        const dist = _v2.length();
        if (dist > w.range || dist < 0.01) continue;
        _v2.divideScalar(dist);
        const ang = Math.acos(THREE.MathUtils.clamp(_dir.dot(_v2), -1, 1));
        if (ang < bestAngle && this.rayIntersectsWall(_v1, _v2, dist) === null) {
          bestAngle = ang;
          _v5.set(en.pos.x, en.pos.y + 1.25, en.pos.z);
          hasBestTarget = true;
        }
      }
      if (hasBestTarget) {
        _dir.copy(_v5).sub(_v1).normalize();
      }
    }

    // Stylized fictional hit-effect spread (tightened to 25% when ADS is active)
    const effectiveSpread = w.spread * (this.isAdsActive ? 0.25 : 1.0);
    if (effectiveSpread > 0) {
      _dir.x += (Math.random() - 0.5) * 2 * effectiveSpread;
      _dir.y += (Math.random() - 0.5) * 2 * effectiveSpread;
      _dir.z += (Math.random() - 0.5) * 2 * effectiveSpread;
      _dir.normalize();
    }

    // Muzzle flash cone + emissive dynamic PointLight + tracer streak from weapon barrel tip
    this.muzzleFlashTimer = 0.055;
    this.playerRig.muzzleFlash.visible = this.cameraMode === 'tps';
    this.fpRig.muzzleFlash.visible = this.cameraMode === 'fps';
    this.playerRig.muzzleFlash.rotation.z = Math.random() * Math.PI * 2;
    this.fpRig.muzzleFlash.rotation.z = Math.random() * Math.PI * 2;

    if (this.cameraMode === 'fps') {
      this.fpRig.muzzlePoint.getWorldPosition(_v4);
    } else {
      this.playerRig.muzzleFlash.getWorldPosition(_v4);
    }
    this.muzzleFlashLight.position.copy(_v4);
    this.muzzleFlashLight.intensity = 9.5;
    for (let i = 0; i < 4; i++) {
      _v3.set(
        _dir.x * 6.5 + (Math.random() - 0.5) * 2.5,
        _dir.y * 6.5 + (Math.random() - 0.5) * 2.0,
        _dir.z * 6.5 + (Math.random() - 0.5) * 2.5,
      );
      this.spawnSingleParticle(_v4, _v3, 0xffd26b, 0.13, 0.25, 4);
    }
    // Spinning brass shell casing ejection from receiver port
    const ejectSin = Math.sin(this.playerYaw);
    const ejectCos = Math.cos(this.playerYaw);
    _v3.set(
      ejectCos * (2.2 + Math.random() * 1.1) - ejectSin * 0.4,
      1.6 + Math.random() * 0.9,
      -ejectSin * (2.2 + Math.random() * 1.1) - ejectCos * 0.4,
    );
    this.spawnSingleParticle(_v4, _v3, 0xe8b84b, 0.48, 0.24, 11.5);

    // Occlusion check: nearest solid world wall collider blocks hits behind it
    const wallHitDist = this.rayIntersectsWall(_v1, _dir, w.range);
    let hitBarrel: (typeof this.world.barrels)[number] | null = null;
    let closestT = wallHitDist !== null ? wallHitDist : w.range;
    let hitEnemy: EnemyActor | null = null;
    let hitFriendly: { name: string; isKoda: boolean; pos: THREE.Vector3 } | null = null;

    // Rule C: Check companion (Koda) and allied squadmates for friendly-fire protection
    _v2.set(this.kodaPos.x, this.kodaPos.y + 0.55, this.kodaPos.z).sub(_v1);
    const kodaProj = _v2.dot(_dir);
    if (kodaProj > 0 && kodaProj < closestT) {
      const kodaPerpSq = _v2.lengthSq() - kodaProj * kodaProj;
      if (kodaPerpSq < 0.62 * 0.62) {
        closestT = kodaProj;
        hitFriendly = { name: 'Koda', isKoda: true, pos: this.kodaPos };
      }
    }

    for (const sa of this.squadActors) {
      _v2.set(sa.pos.x, sa.pos.y + 1.15, sa.pos.z).sub(_v1);
      const proj = _v2.dot(_dir);
      if (proj > 0 && proj < closestT) {
        const perpSq = _v2.lengthSq() - proj * proj;
        if (perpSq < 0.72 * 0.72) {
          closestT = proj;
          const member = this.squadState.find((s) => s.id === sa.id);
          hitFriendly = { name: member?.name ?? sa.id.toUpperCase(), isKoda: false, pos: sa.pos };
        }
      }
    }

    for (const b of this.world.barrels) {
      if (b.exploded) continue;
      _v2.copy(b.pos).sub(_v1);
      const proj = _v2.dot(_dir);
      if (proj > 0 && proj < closestT) {
        const perpSq = _v2.lengthSq() - proj * proj;
        if (perpSq < 0.72 * 0.72) {
          closestT = proj;
          hitBarrel = b;
          hitEnemy = null;
          hitFriendly = null;
        }
      }
    }

    let isHeadshotHit = false;
    for (const en of this.enemies) {
      if (en.dead || en.state === 'ko') continue;

      // Test dedicated head hitbox sphere first for 2.0x precision headshot multiplier
      const headY = en.isBoss ? 1.98 : 1.66;
      const headRadius = en.isBoss ? 0.34 : 0.27;
      _v2.set(en.pos.x, en.pos.y + headY, en.pos.z).sub(_v1);
      const headProj = _v2.dot(_dir);
      if (headProj > 0 && headProj < closestT) {
        const headPerpSq = _v2.lengthSq() - headProj * headProj;
        if (headPerpSq < headRadius * headRadius) {
          closestT = headProj;
          hitEnemy = en;
          isHeadshotHit = true;
          hitBarrel = null;
          hitFriendly = null;
          continue;
        }
      }

      _v2.set(en.pos.x, en.pos.y + 1.15, en.pos.z).sub(_v1);
      const proj = _v2.dot(_dir);
      if (proj > 0 && proj < closestT) {
        const perpSq = _v2.lengthSq() - proj * proj;
        const radius = en.isBoss ? 0.95 : 0.78;
        if (perpSq < radius * radius) {
          closestT = proj;
          hitEnemy = en;
          isHeadshotHit = false;
          hitBarrel = null;
          hitFriendly = null;
        }
      }
    }

    const tracerEnd = _v3.copy(_v1).addScaledVector(_dir, Math.min(closestT, 52));
    this.spawnTracer(_v4, tracerEnd, this.currentWeaponId === 'sniper' ? 0xfff0b3 : 0xffcb66);

    if (hitFriendly) {
      const gate = canApplyPlayerDamage('player', hitFriendly.isKoda ? 'companion' : 'friendly');
      if (!gate.allowed) {
        // Cancel friendly damage completely & alert via KAVACH (Rule C)
        _v5.set(hitFriendly.pos.x, hitFriendly.pos.y + 1.0, hitFriendly.pos.z);
        this.spawnBurst(_v5, 0xf59e0b, 6);
        this.sound.playUiTone('click');
        this.guideBot.onFriendlyFireAttempt(hitFriendly.name, hitFriendly.isKoda);
      }
    } else if (hitBarrel) {
      hitBarrel.hp -= w.damage;
      this.hitmarkerTimer = 0.16;
      this.sound.playUiTone('hit');
      this.spawnBurst(hitBarrel.pos, 0xff9436, 8);
      if (hitBarrel.hp <= 0) {
        this.detonateExplosion(hitBarrel.pos, 10.5, 160);
        hitBarrel.exploded = true;
        hitBarrel.mesh.visible = false;
      }
    } else if (hitEnemy) {
      this.damageEnemy(hitEnemy, w.damage, isHeadshotHit, _dir.x, _dir.z);
    } else if (wallHitDist !== null) {
      // Wall impact concrete dust + metallic ricochet sparks
      _v5.copy(_v1).addScaledVector(_dir, wallHitDist);
      this.spawnBurst(_v5, 0xd8cdb8, 5);
      this.spawnBurst(_v5, 0xffd27a, 4);
    } else {
      // Impact spark on world distance
      this.spawnBurst(tracerEnd, 0xc9beaa, 4);
    }

    if (w.ammoInMag === 0 && w.reserveAmmo > 0) {
      this.handleReloadOrRepair();
    }
    this.emitHud();
  }

  private spawnTracer(from: THREE.Vector3, to: THREE.Vector3, hex: number): void {
    const slot = this.tracers[this.tracerCursor];
    this.tracerCursor = (this.tracerCursor + 1) % this.tracers.length;
    const pos = slot.line.geometry.attributes.position as THREE.BufferAttribute;
    pos.setXYZ(0, from.x, from.y, from.z);
    pos.setXYZ(1, to.x, to.y, to.z);
    pos.needsUpdate = true;
    (slot.line.material as THREE.LineBasicMaterial).color.setHex(hex);
    (slot.line.material as THREE.LineBasicMaterial).opacity = 0.92;
    slot.line.visible = true;
    slot.life = 0.08;
  }

  private throwGrenade(): void {
    if (!this.grenadeGeo || !this.grenadeMat) return;
    this.camera.getWorldDirection(_dir);
    const mesh = new THREE.Mesh(this.grenadeGeo, this.grenadeMat);
    const start = new THREE.Vector3(this.playerPos.x, this.playerPos.y + 1.5, this.playerPos.z);
    mesh.position.copy(start);
    this.scene.add(mesh);
    const vel = new THREE.Vector3(_dir.x * 17, _dir.y * 17 + 5.5, _dir.z * 17);
    this.grenades.push({ mesh, pos: start, vel, fuse: 1.8 });
    this.sound.playUiTone('click');
  }

  private detonateExplosion(center: THREE.Vector3, radius: number, maxDamage: number): void {
    this.sound.playExplosion();
    this.hitstopTimer = 0.055;
    this.cameraTrauma = Math.min(1, this.cameraTrauma + 0.85);
    this.spawnBurst(center, 0xff6e24, 24);
    this.spawnBurst(center, 0xffd066, 14);

    for (const en of this.enemies) {
      if (en.dead || en.state === 'ko') continue;
      const d = en.pos.distanceTo(center);
      if (d < radius) {
        const dmg = maxDamage * (1 - d / radius);
        this.damageEnemy(en, dmg, false, en.pos.x - center.x, en.pos.z - center.z);
      }
    }
    // Chain-react nearby fuel barrels
    for (const b of this.world.barrels) {
      if (!b.exploded && b.pos.distanceTo(center) < radius * 0.75) {
        b.exploded = true;
        b.mesh.visible = false;
        this.spawnBurst(b.pos, 0xff5a1f, 16);
      }
    }
  }

  private damageEnemy(
    en: EnemyActor,
    amount: number,
    isHeadshot = false,
    shotDirX?: number,
    shotDirZ?: number,
  ): void {
    const finalDamage = Math.round(isHeadshot ? amount * 2.0 : amount);
    en.hp -= finalDamage;
    en.hitFlashTimer = 0.12;
    this.hitmarkerTimer = isHeadshot ? 0.28 : 0.18;

    const impX = shotDirX !== undefined ? shotDirX : en.pos.x - this.playerPos.x;
    const impZ = shotDirZ !== undefined ? shotDirZ : en.pos.z - this.playerPos.z;
    const impLen = Math.hypot(impX, impZ) || 1;
    const exitX = impX / impLen;
    const exitZ = impZ / impLen;
    const hitY = en.pos.y + (isHeadshot ? (en.isBoss ? 1.98 : 1.66) : 1.24);
    _v4.set(en.pos.x, hitY, en.pos.z);

    // Visceral zero-GC directional crimson blood mist + droplet burst (18–24 radial exit particles)
    const bloodCount = isHeadshot ? 24 : 18;
    const bloodPalette = [0x8a0812, 0xc4121f, 0x5e040a, 0xd61e2a];
    for (let i = 0; i < bloodCount; i++) {
      const speed = (isHeadshot ? 4.8 : 3.6) + Math.random() * 4.6;
      const spreadX = (Math.random() - 0.5) * 3.8;
      const spreadZ = (Math.random() - 0.5) * 3.8;
      _v3.set(
        exitX * speed + spreadX,
        1.1 + Math.random() * (isHeadshot ? 4.2 : 2.9),
        exitZ * speed + spreadZ,
      );
      this.spawnSingleParticle(
        _v4,
        _v3,
        bloodPalette[i % bloodPalette.length],
        0.28 + Math.random() * 0.17,
        (isHeadshot ? 1.05 : 0.9) + Math.random() * 0.85,
        14.5,
      );
    }

    if (isHeadshot) {
      this.headshotMarkerTimer = 0.32;
      this.sound.playHeadshot();
      // Intense red-gold critical burst on headshots
      for (let i = 0; i < 14; i++) {
        _v3.set(
          exitX * 3.5 + (Math.random() - 0.5) * 7.2,
          2.2 + Math.random() * 5.2,
          exitZ * 3.5 + (Math.random() - 0.5) * 7.2,
        );
        this.spawnSingleParticle(
          _v4,
          _v3,
          i % 3 === 0 ? 0xfff4c2 : 0xffc838,
          0.24 + Math.random() * 0.18,
          0.75 + Math.random() * 0.65,
          10.5,
        );
      }
    } else {
      this.sound.playUiTone('hit');
      // Bright gold/white metallic armor spark flash on body armor impacts
      for (let i = 0; i < 10; i++) {
        _v3.set(
          -exitX * (2.2 + Math.random() * 3.4) + (Math.random() - 0.5) * 5.2,
          1.4 + Math.random() * 3.8,
          -exitZ * (2.2 + Math.random() * 3.4) + (Math.random() - 0.5) * 5.2,
        );
        this.spawnSingleParticle(
          _v4,
          _v3,
          i % 2 === 0 ? 0xfff6c8 : 0xffb830,
          0.18 + Math.random() * 0.14,
          0.55 + Math.random() * 0.45,
          12.0,
        );
      }
    }

    // Crisp red emissive hit-flash across hit character limbs
    for (let i = 0; i < en.rig.hitMeshes.length; i++) {
      const m = en.rig.hitMeshes[i] as THREE.Mesh;
      const mat = m.material as THREE.MeshStandardMaterial | undefined;
      if (mat && mat.emissive) {
        mat.emissive.setHex(isHeadshot ? 0xd6241c : 0xb81d18);
      }
    }

    // Floating world-space damage number popup (-38 / CRIT -76)
    if (this.damagePopups.length >= 10) {
      this.damagePopups.shift();
    }
    this.damagePopups.push({
      id: this.damagePopupNextId++,
      worldPos: new THREE.Vector3(
        en.pos.x + (Math.random() - 0.5) * 0.28,
        hitY + 0.35,
        en.pos.z + (Math.random() - 0.5) * 0.28,
      ),
      amount: finalDamage,
      isCrit: isHeadshot,
      age: 0,
      maxAge: isHeadshot ? 0.95 : 0.78,
    });

    if (en.rig.hpBarGroup && en.rig.hpBarFill) {
      en.rig.hpBarGroup.visible = en.hp > 0;
      en.rig.hpBarFill.scale.x = Math.max(0.01, en.hp / Math.max(1, en.maxHp));
    }

    // Directional physical hit-flinch & headshot critical stagger impulse
    const flinch = computeEnemyDirectionalFlinch(en.yaw, impX, impZ, isHeadshot);
    en.flinchPitch = flinch.flinchPitch;
    en.flinchRoll = flinch.flinchRoll;
    en.headStaggerPitch = flinch.headPitch;
    en.staggerTimer = Math.max(en.staggerTimer, flinch.staggerSec);
    en.rig.body.rotation.x = flinch.flinchPitch;
    en.rig.body.rotation.z = flinch.flinchRoll;
    en.rig.head.rotation.x = flinch.headPitch;

    if (en.hp <= 0) {
      en.hp = 0;
      en.state = 'ko';
      en.koTimer = ENEMY_DEATH_CONFIG.collapseDurationSec;
      en.deathElapsed = 0;
      en.soulSpawned = false;
      en.disposed = false;
      en.collapsePitch = flinch.flinchPitch >= 0 ? Math.PI / 2.04 : -Math.PI / 2.04;
      en.collapseRoll = flinch.flinchRoll * 0.85;
      en.collapseImpactDone = false;
      en.laserLine.visible = false;
      if (en.rig.hpBarGroup) en.rig.hpBarGroup.visible = false;
      // 30% chance to drop a glowing 3D green-cross Tactical Medkit on the terrain
      if (Math.random() < MEDKIT_CONFIG.enemyDropChance) {
        this.spawnMedkitDrop(en.pos);
      }
      this.hitstopTimer = en.isBoss ? 0.075 : isHeadshot ? 0.045 : 0.04;
      this.cameraTrauma = Math.min(1, this.cameraTrauma + (en.isBoss ? 0.65 : isHeadshot ? 0.34 : 0.28));
      this.sound.playUiTone('kill');
      this.missionKills++;
      this.totalKills++;
      const scoreGain = (en.isBoss ? 1200 : 150) + (isHeadshot ? 75 : 0);
      const creditGain = (en.isBoss ? 300 : 45) + (isHeadshot ? 30 : 0);
      this.score += scoreGain;
      this.credits += creditGain;
      this.kodaBondXp += isHeadshot ? 10 : 6;
      this.killFeed.unshift({
        id: `${en.id}_${Math.round(this.elapsed * 1000)}`,
        killer: 'IMMORTAL-ZERO',
        victim: en.name.toUpperCase(),
        weapon: this.weapons[this.currentWeaponId].name.toUpperCase(),
        isHeadshot,
        ttl: 3.5,
      });
      if (this.killFeed.length > 4) this.killFeed.length = 4;
      const { newlyUnlocked } = onlineService.recordGameplayEvent({
        type: en.isBoss ? 'boss_kill' : isHeadshot ? 'headshot' : 'kill',
        score: this.score,
      });
      if (newlyUnlocked.length > 0) {
        this.showToast(`ACHIEVEMENT UNLOCKED: ${newlyUnlocked[0].title.toUpperCase()}!`);
      } else {
        this.showToast(
          en.isBoss
            ? `DEFEATED ${en.name.toUpperCase()}!`
            : isHeadshot
              ? `2.0× HEADSHOT ELIMINATION (+${creditGain} CR)`
              : `HOSTILE NEUTRALIZED (+${creditGain} CR)`,
        );
      }
      this.checkMissionCompletion();
    } else {
      if (en.state === 'patrol') {
        en.state = 'alert';
      }
      // Headshot critical stagger interrupts active sniper/heavy telegraph aim
      if (isHeadshot && en.state === 'telegraph') {
        en.stateTimer += 0.22;
      }
      // Smart tactical cover/flank repositioning when taking sustained fire
      if (!en.isBoss && en.coverTimer <= 0) {
        en.coverTimer = 1.45;
        en.strafeDir = Math.random() > 0.5 ? 1 : -1;
      }
    }
  }

  private damagePlayer(amount: number, attackerPos?: THREE.Vector3): void {
    if (this.invulnTimer > 0 || this.missionIntroFlyTimer > 0 || this.phase !== 'playing') return;

    // Coordinate-invariant directional damage arc relative to player heading
    if (attackerPos) {
      const dx = attackerPos.x - this.playerPos.x;
      const dz = attackerPos.z - this.playerPos.z;
      const sinY = Math.sin(this.playerYaw);
      const cosY = Math.cos(this.playerYaw);
      const forwardDot = dx * -sinY + dz * -cosY;
      const rightDot = dx * cosY + dz * -sinY;
      this.damageIndicatorAngle = Math.atan2(rightDot, forwardDot);
      this.damageIndicatorTimer = 1.35;
    }

    if (this.activeVehicle) {
      this.activeVehicle.hp = Math.max(0, this.activeVehicle.hp - amount * 0.75);
      this.cameraTrauma = Math.min(1, this.cameraTrauma + 0.25);
      if (this.activeVehicle.hp <= 0) {
        const pos = this.activeVehicle.root.position.clone();
        this.exitVehicle();
        this.detonateExplosion(pos, 6, 40);
      }
      this.emitHud();
      return;
    }

    const effectiveDamage = this.posture === 'swimming' ? amount * 0.5 : amount;
    this.hp = Math.max(0, this.hp - effectiveDamage);
    this.outOfCombatTimer = 0;
    this.damageFlash = 0.45;
    this.cameraTrauma = Math.min(1, this.cameraTrauma + 0.35);
    this.sound.playUiTone('damage');

    if (this.hp <= 0) {
      try {
        const res = applyLifeLoss(this.lives, this.maxHp);
        this.lives = res.livesRemaining;
        if (res.missionFailed) {
          this.setPhase('gameover');
          this.callbacks.onRunEnd(this.buildRunSummary(false));
        } else {
          this.hp = res.respawnHp;
          const safeRespawn = this.findSafeExteriorSpawn(this.checkpointPos.x, this.checkpointPos.z, 1.6);
          this.playerPos.set(safeRespawn.x, safeRespawn.y, safeRespawn.z);
          this.checkpointPos.copy(this.playerPos);
          this.playerVel.set(0, 0, 0);
          this.invulnTimer = 2.6;
          this.showToast(`LIFE LOST (${this.lives}/${this.maxLives} REMAINING) · RESPAWNED AT CHECKPOINT`);
          this.snapGameplayCamera();
        }
      } catch (err) {
        console.error('[ThroneOfImmortals] damagePlayer life/respawn transition failed:', err);
        this.hp = Math.max(1, this.maxHp * 0.5);
        this.invulnTimer = 2.6;
        try {
          this.setPhase('gameover');
          this.callbacks.onRunEnd(this.buildRunSummary(false));
        } catch {
          // Safe fallback to prevent crash on unrecoverable death transition
        }
      }
    }
    this.emitHud();
  }

  // =========================================================================
  // ENEMY SPAWNING & MISSION COMPLETION
  // =========================================================================

  private clearSoulWispsAndMedkits(): void {
    for (const w of this.activeSoulWisps) {
      this.scene.remove(w.group);
      w.group.traverse((obj) => {
        const m = obj as THREE.Mesh;
        if (m.isMesh && m.geometry && !m.geometry.userData?.sharedCached) m.geometry.dispose();
      });
      w.coreMat.dispose();
      w.moteMat.dispose();
    }
    this.activeSoulWisps = [];

    for (const mk of this.medkitPickups) {
      this.scene.remove(mk.group);
      mk.group.traverse((obj) => {
        const m = obj as THREE.Mesh;
        if (m.isMesh) {
          if (m.geometry && !m.geometry.userData?.sharedCached) m.geometry.dispose();
          if (Array.isArray(m.material)) {
            m.material.forEach((mat) => mat.dispose());
          } else if (m.material) {
            m.material.dispose();
          }
        }
      });
    }
    this.medkitPickups = [];
  }

  private spawnEnemySoulWisp(origin: THREE.Vector3): void {
    const group = new THREE.Group();
    const groundY = resolveBridgeFloorY(
      origin.x,
      origin.z,
      origin.y,
      groundHeightAt(origin.x, origin.z),
      this.world.bridgeDecks,
    );
    const startPos = new THREE.Vector3(origin.x, groundY + 0.35, origin.z);
    group.position.copy(startPos);

    const coreMat = new THREE.MeshBasicMaterial({
      color: 0x9cf4ff,
      transparent: true,
      opacity: 0.0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const moteMat = new THREE.MeshBasicMaterial({
      color: 0xdffbff,
      transparent: true,
      opacity: 0.0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });

    // Translucent humanoid spirit silhouette core (torso + head wisps)
    const torsoCore = new THREE.Mesh(getSharedCapsuleGeometry(0.18, 0.48, 6, 10), coreMat);
    torsoCore.position.y = 0.34;
    group.add(torsoCore);
    const headCore = new THREE.Mesh(getSharedSphereGeometry(0.14, 10, 8), coreMat);
    headCore.position.y = 0.78;
    group.add(headCore);
    const halo = new THREE.Mesh(getSharedSphereGeometry(0.32, 10, 8), moteMat);
    halo.position.y = 0.46;
    halo.scale.set(0.9, 1.35, 0.9);
    group.add(halo);

    // 10 gentle rising spirit motes swirling around the ascending soul
    const motes: SoulWispEffect['motes'] = [];
    const moteGeo = getSharedSphereGeometry(0.045, 6, 6);
    for (let i = 0; i < 10; i++) {
      const m = new THREE.Mesh(moteGeo, moteMat);
      const phase = (i / 10) * Math.PI * 2;
      const radius = 0.24 + (i % 4) * 0.14;
      const yOffset = (i - 4) * 0.14;
      m.position.set(Math.cos(phase) * radius, 0.3 + yOffset, Math.sin(phase) * radius);
      group.add(m);
      motes.push({ mesh: m, phase, radius, speed: 1.4 + (i % 3) * 0.55, yOffset });
    }

    this.scene.add(group);
    this.activeSoulWisps.push({
      group,
      coreMat,
      moteMat,
      motes,
      origin: startPos,
      elapsed: 0,
      duration: ENEMY_DEATH_CONFIG.soulEndSec - ENEMY_DEATH_CONFIG.soulStartSec,
    });
  }

  private spawnMedkitDrop(pos: THREE.Vector3): void {
    const groundY = resolveBridgeFloorY(
      pos.x,
      pos.z,
      pos.y,
      groundHeightAt(pos.x, pos.z),
      this.world.bridgeDecks,
    );
    const group = new THREE.Group();
    const dropPos = new THREE.Vector3(pos.x + 0.45, groundY + 0.28, pos.z + 0.35);
    group.position.copy(dropPos);

    const caseMat = new THREE.MeshStandardMaterial({
      color: 0xeaf2f0,
      roughness: 0.35,
      metalness: 0.25,
      emissive: 0x10b981,
      emissiveIntensity: 0.28,
    });
    const crossMat = new THREE.MeshBasicMaterial({ color: 0x22c55e });
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0x34d399,
      transparent: true,
      opacity: 0.55,
      side: THREE.DoubleSide,
      depthWrite: false,
    });

    const box = new THREE.Mesh(getSharedBoxGeometry(0.42, 0.22, 0.32), caseMat);
    group.add(box);
    const crossH = new THREE.Mesh(getSharedBoxGeometry(0.18, 0.025, 0.055), crossMat);
    crossH.position.y = 0.122;
    group.add(crossH);
    const crossV = new THREE.Mesh(getSharedBoxGeometry(0.055, 0.025, 0.18), crossMat);
    crossV.position.y = 0.122;
    group.add(crossV);
    const glowRing = new THREE.Mesh(getSharedRingGeometry(0.32, 0.44, 18), ringMat);
    glowRing.rotation.x = -Math.PI / 2;
    glowRing.position.y = -0.18;
    group.add(glowRing);

    this.scene.add(group);
    this.medkitPickups.push({
      group,
      pos: dropPos,
      age: 0,
      collected: false,
    });
  }

  private updateSoulWispsAndMedkits(dt: number): void {
    // 1. Update rising translucent Soul Wisps (drifting +10.2m vertically with gentle sinusoidal sway)
    for (let i = this.activeSoulWisps.length - 1; i >= 0; i--) {
      const w = this.activeSoulWisps[i];
      w.elapsed += dt;
      const u = Math.min(1, w.elapsed / Math.max(0.01, w.duration));
      const fadeIn = Math.min(1, u / 0.12);
      const fadeOut = Math.max(0, 1 - Math.max(0, (u - 0.18) / 0.82));
      const alpha = ENEMY_DEATH_CONFIG.soulPeakOpacity * fadeIn * fadeOut;

      w.coreMat.opacity = alpha;
      w.moteMat.opacity = alpha * 0.82;
      const riseY = u * ENEMY_DEATH_CONFIG.soulMaxRiseMeters;
      const swayX = Math.sin(w.elapsed * 1.9 + w.origin.x) * 0.42;
      const swayZ = Math.cos(w.elapsed * 1.55 + w.origin.z) * 0.42;
      w.group.position.set(w.origin.x + swayX, w.origin.y + riseY, w.origin.z + swayZ);
      w.group.rotation.y += dt * 0.7;

      for (const m of w.motes) {
        const a = m.phase + w.elapsed * m.speed;
        const spread = m.radius * (1 + u * 0.75);
        m.mesh.position.set(Math.cos(a) * spread, 0.3 + m.yOffset + u * 0.9, Math.sin(a) * spread);
      }

      if (w.elapsed >= w.duration) {
        this.scene.remove(w.group);
        w.group.traverse((obj) => {
          const mesh = obj as THREE.Mesh;
          if (mesh.isMesh && mesh.geometry && !mesh.geometry.userData?.sharedCached) mesh.geometry.dispose();
        });
        w.coreMat.dispose();
        w.moteMat.dispose();
        this.activeSoulWisps.splice(i, 1);
      }
    }

    // 2. Update glowing 3D Medkit drops (hover + spin + auto-pickup within 2.0m)
    for (let i = this.medkitPickups.length - 1; i >= 0; i--) {
      const mk = this.medkitPickups[i];
      mk.age += dt;
      mk.group.rotation.y += dt * 1.8;
      mk.group.position.y = mk.pos.y + Math.sin(mk.age * 3.4) * 0.08;

      const dist = Math.hypot(this.playerPos.x - mk.pos.x, this.playerPos.z - mk.pos.z);
      if (dist <= MEDKIT_CONFIG.pickupRadiusMeters && this.medkits < this.maxMedkits) {
        this.medkits = Math.min(this.maxMedkits, this.medkits + 1);
        mk.collected = true;
        this.sound.playUiTone('pickup');
        this.spawnBurst(mk.pos, 0x22c55e, 10);
        this.showToast(`MEDKIT COLLECTED (${this.medkits}/${this.maxMedkits})`);
        this.emitHud();
      }

      if (mk.collected || mk.age > 45) {
        this.scene.remove(mk.group);
        mk.group.traverse((obj) => {
          const mesh = obj as THREE.Mesh;
          if (mesh.isMesh) {
            if (mesh.geometry && !mesh.geometry.userData?.sharedCached) mesh.geometry.dispose();
            if (Array.isArray(mesh.material)) {
              mesh.material.forEach((mat) => mat.dispose());
            } else if (mesh.material) {
              mesh.material.dispose();
            }
          }
        });
        this.medkitPickups.splice(i, 1);
      }
    }
  }

  private updateCrosshairTargetEnemy(): void {
    if (this.phase !== 'playing' || this.activeVehicle) {
      this.crosshairTargetEnemy = false;
      return;
    }
    this.camera.getWorldPosition(_v1);
    this.camera.getWorldDirection(_dir);
    let locked = false;
    const maxRange = this.weapons[this.currentWeaponId]?.range ?? 75;
    for (const en of this.enemies) {
      if (en.dead || en.state === 'ko') continue;
      _v2.set(en.pos.x, en.pos.y + 1.25, en.pos.z).sub(_v1);
      const proj = _v2.dot(_dir);
      if (proj > 0.5 && proj < maxRange) {
        const perpSq = _v2.lengthSq() - proj * proj;
        const r = en.isBoss ? 0.95 : 0.78;
        if (perpSq < r * r && this.rayIntersectsWall(_v1, _dir, proj) === null) {
          locked = true;
          break;
        }
      }
    }
    this.crosshairTargetEnemy = locked;
  }

  private ensureSharedEnemyLaserResources(): {
    geo: THREE.BufferGeometry;
    defaultMat: THREE.LineBasicMaterial;
    sniperMat: THREE.LineBasicMaterial;
    bossMat: THREE.LineBasicMaterial;
  } {
    if (!this.sharedEnemyLaserGeo) {
      const geo = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(0, 0, 1),
      ]);
      geo.userData.sharedCached = true;
      this.sharedEnemyLaserGeo = geo;
    }
    if (!this.sharedEnemyLaserMatDefault) {
      const mat = new THREE.LineBasicMaterial({ color: 0xff4538, transparent: true, opacity: 0.85 });
      mat.userData.sharedCached = true;
      this.sharedEnemyLaserMatDefault = mat;
    }
    if (!this.sharedEnemyLaserMatSniper) {
      const mat = new THREE.LineBasicMaterial({ color: 0x22ecff, transparent: true, opacity: 0.9 });
      mat.userData.sharedCached = true;
      this.sharedEnemyLaserMatSniper = mat;
    }
    if (!this.sharedEnemyLaserMatBoss) {
      const mat = new THREE.LineBasicMaterial({ color: 0xff1e42, transparent: true, opacity: 0.92 });
      mat.userData.sharedCached = true;
      this.sharedEnemyLaserMatBoss = mat;
    }
    return {
      geo: this.sharedEnemyLaserGeo,
      defaultMat: this.sharedEnemyLaserMatDefault,
      sniperMat: this.sharedEnemyLaserMatSniper,
      bossMat: this.sharedEnemyLaserMatBoss,
    };
  }

  private clearEnemies(): void {
    this.clearSoulWispsAndMedkits();
    for (const en of this.enemies) {
      en.rig.skinnedController?.dispose();
      en.rig.skinnedController = null;
      this.scene.remove(en.rig.root);
      this.scene.remove(en.laserLine);
      this.disposeRigOwnedResources(en.rig.root);
      if (en.laserLine.geometry && !en.laserLine.geometry.userData?.sharedCached) {
        en.laserLine.geometry.dispose();
      }
      if (en.laserLine.material && !(en.laserLine.material as THREE.Material).userData?.sharedCached) {
        (en.laserLine.material as THREE.Material).dispose();
      }
    }
    this.enemies = [];
  }

  private spawnMissionEnemies(missionId: string): void {
    this.clearEnemies();
    const diff = computeDifficultyParams(this.settings.difficulty);
    const ngMul = this.newGamePlus ? 1.25 : 1.0;
    const sharedLasers = this.ensureSharedEnemyLaserResources();

    const addEnemy = (
      id: string,
      name: string,
      faction: EnemyFaction,
      x: number,
      z: number,
      isBoss = false,
    ) => {
      const rig = buildEnemyModel(this.textures, faction, isBoss);
      void tryLoadDropInCharacterGlb(isBoss ? 'boss_vane' : faction, rig);
      const y = groundHeightAt(x, z);
      rig.root.position.set(x, y, z);
      this.scene.add(rig.root);

      // Pooled/shared unit laser telegraph beam (zero per-enemy BufferGeometry / LineBasicMaterial leaks)
      const laserLine = new THREE.Line(
        sharedLasers.geo,
        faction === 'obsidian_syndicate' ? sharedLasers.sniperMat : sharedLasers.defaultMat,
      );
      laserLine.visible = false;
      this.scene.add(laserLine);

      const baseHp = isBoss ? 360 : faction === 'ash_marauders' ? 115 : faction === 'obsidian_syndicate' ? 85 : 100;
      const maxHp = Math.round(baseHp * diff.enemyHpMul * ngMul);

      this.enemies.push({
        id,
        name,
        faction,
        isBoss,
        rig,
        pos: new THREE.Vector3(x, y, z),
        yaw: Math.random() * Math.PI * 2,
        hp: maxHp,
        maxHp,
        state: 'patrol',
        patrolOrigin: new THREE.Vector3(x, y, z),
        patrolAngle: Math.random() * Math.PI * 2,
        strafeDir: Math.random() > 0.5 ? 1 : -1,
        stateTimer: 1.5,
        fireCooldown: 1.2 + Math.random(),
        hitFlashTimer: 0,
        koTimer: 0,
        coverTimer: 0,
        bossPhase: 1,
        laserLine,
        dead: false,
        gaitPhase: Math.random() * Math.PI * 2,
        prevX: x,
        prevZ: z,
        flinchPitch: 0,
        flinchRoll: 0,
        headStaggerPitch: 0,
        staggerTimer: 0,
        crouchBlend: 0,
        collapsePitch: Math.PI / 2.04,
        collapseRoll: 0,
        collapseImpactDone: false,
        deathElapsed: 0,
        soulSpawned: false,
        disposed: false,
        aiThrottleAccum: 0,
      });
    };

    if (missionId === 'm1_ashes') {
      // Kravna Hollow Scouts (Iron Directorate) + ambient outpost guards
      addEnemy('e1', 'Directorate Scout', 'iron_directorate', -38, -22);
      addEnemy('e2', 'Directorate Flanker', 'iron_directorate', -46, -29);
      addEnemy('e3', 'Directorate Recon', 'iron_directorate', -50, -24);
      addEnemy('e4', 'Ash Raider', 'ash_marauders', 48, 16);
      addEnemy('e5', 'Obsidian Overwatch', 'obsidian_syndicate', -12, -64);
    } else if (missionId === 'm2_supply') {
      addEnemy('e1', 'Ash Breacher', 'ash_marauders', 50, 16);
      addEnemy('e2', 'Ash Charger', 'ash_marauders', 56, 22);
      addEnemy('e3', 'Ash Enforcer', 'ash_marauders', 61, 15);
      addEnemy('e4', 'Directorate Liaison', 'iron_directorate', 54, 10);
      addEnemy('e5', 'Obsidian Spotter', 'obsidian_syndicate', 46, 24);
    } else if (missionId === 'm3_betrayal') {
      addEnemy('e1', 'Obsidian Sniper I', 'obsidian_syndicate', 16, -28);
      addEnemy('e2', 'Obsidian Sniper II', 'obsidian_syndicate', 26, -38);
      addEnemy('e3', 'Directorate Hunter', 'iron_directorate', 12, -36);
      addEnemy('e4', 'Ash Shock Trooper', 'ash_marauders', 22, -24);
    } else if (missionId === 'm4_throne') {
      addEnemy('e1', 'Directorate Guard I', 'iron_directorate', -18, -68);
      addEnemy('e2', 'Directorate Guard II', 'iron_directorate', -5, -69);
      addEnemy('e3', 'Obsidian Marksman', 'obsidian_syndicate', -20, -76);
      addEnemy('e4', 'Ash Vanguard', 'ash_marauders', -4, -75);
      addEnemy('boss_vane', 'Colonel Merek Vane', 'iron_directorate', -12, -73, true);
    } else {
      // Side / Hidden / Free-roam patrol mix across valley
      addEnemy('e1', 'River Raider I', 'ash_marauders', 18, -32);
      addEnemy('e2', 'River Raider II', 'iron_directorate', 28, -40);
      addEnemy('e3', 'Ridge Sniper', 'obsidian_syndicate', 32, -26);
      addEnemy('e4', 'Crypt Stalker', 'obsidian_syndicate', -58, 40);
    }
  }

  private checkMissionCompletion(): void {
    const mission = MISSIONS.find((m) => m.id === this.currentMissionId);
    if (!mission) return;

    const intelFound = this.world.intelItems.filter((it) => it.collected).length;
    const bossAlive = this.enemies.some((e) => e.isBoss && !e.dead && e.state !== 'ko');

    let done = false;
    if (mission.bossMission) {
      done = !bossAlive && this.missionKills >= (mission.requiredKills ?? 1);
    } else if (mission.requiredIntel) {
      done = intelFound >= mission.requiredIntel;
    } else if (mission.requiredKills) {
      done = this.missionKills >= mission.requiredKills;
    }

    if (!done) return;

    if (!this.completedMissions.has(mission.id)) {
      this.completedMissions.add(mission.id);
      this.credits += mission.rewardCredits;
      if (mission.unlocksOutfit && !this.customization.unlockedOutfits.includes(mission.unlocksOutfit)) {
        this.customization.unlockedOutfits.push(mission.unlocksOutfit);
      }
      if (mission.unlocksSkin && !this.customization.unlockedSkins.includes(mission.unlocksSkin)) {
        this.customization.unlockedSkins.push(mission.unlocksSkin);
      }
      onlineService.recordGameplayEvent({ type: 'mission_complete', score: this.score });
    }

    if (!this.isMissionReplay) {
      this.callbacks.onAutosave(this.exportSaveSlot('autosave'));
    }

    if (
      mission.dialogueOnComplete &&
      DIALOGUE_NODES[mission.dialogueOnComplete] &&
      !this.triggeredCompletionDialogues.has(mission.id)
    ) {
      this.triggeredCompletionDialogues.add(mission.id);
      this.openDialogue(mission.dialogueOnComplete);
    } else {
      this.showToast(`MISSION COMPLETE: ${mission.title} (+${mission.rewardCredits} CR)`);
    }
  }

  private triggerCampaignFinale(): void {
    const intelFound = this.world.intelItems.filter((it) => it.collected).length;
    const bondInfo = computeBondInfo(this.kodaBondXp);
    const endingId = evaluateEnding({
      squad: this.squadState,
      storyFlags: Array.from(this.storyFlags),
      intelFound,
      totalIntel: this.world.intelItems.length,
      kodaBondLevel: bondInfo.level,
    });
    this.unlockedEndings.add(endingId);
    this.campaignCompleted = true;
    const endDef = ENDING_CATALOG[endingId];
    if (!this.customization.unlockedOutfits.includes(endDef.rewardOutfit)) {
      this.customization.unlockedOutfits.push(endDef.rewardOutfit);
    }
    this.callbacks.onAutosave(this.exportSaveSlot('autosave'));
    this.setPhase('victory');
    this.sound.setMusicMood('emotional');
    bengaliVoice.stopAll();
    bengaliVoice.speak({
      id: `ending_${endingId}`,
      priority: 'critical',
      bnText: endDef.bnEpilogue,
      enText: endDef.epilogue,
      speakerId: 'narrator',
    });
    this.callbacks.onRunEnd(this.buildRunSummary(true, endingId));
  }

  private buildRunSummary(victory: boolean, endingId?: EndingId): RunSummary {
    const mission = MISSIONS.find((m) => m.id === this.currentMissionId) ?? MISSIONS[0];
    const intelFound = this.world.intelItems.filter((it) => it.collected).length;
    const avgTrust = Math.round(
      this.squadState.reduce((acc, s) => acc + s.trust, 0) / Math.max(1, this.squadState.length),
    );
    const endDef = endingId ? ENDING_CATALOG[endingId] : undefined;
    return {
      victory,
      endingId,
      endingTitle: endDef?.title,
      endingEpilogue: endDef?.epilogue,
      missionTitle: mission.title,
      kills: this.totalKills,
      score: this.score,
      intelFound,
      totalIntel: this.world.intelItems.length,
      kodaBondLevel: computeBondInfo(this.kodaBondXp).level,
      avgSquadTrust: avgTrust,
      livesRemaining: this.lives,
      creditsEarned: this.credits,
    };
  }

  // =========================================================================
  // SAVE / LOAD SERIALIZATION (OFFLINE LOCALSTORAGE)
  // =========================================================================

  public speakCustomLine(speakerId: string, speakerName: string, text: string): void {
    this.sound.unlock();
    this.showSubtitle(speakerName, text, 6.0);
    this.sound.speakDialogue(speakerId, text, this.settings.voiceLanguage);
  }

  public exportSaveSlot(slotId: string): SaveSlotData {
    const mission = MISSIONS.find((m) => m.id === this.currentMissionId) ?? MISSIONS[0];
    return {
      schemaVersion: 2,
      slotId,
      savedAt: new Date().toLocaleString(),
      missionId: this.currentMissionId,
      missionTitle: mission.title,
      checkpointName: this.checkpointName,
      playerX: this.playerPos.x,
      playerZ: this.playerPos.z,
      hp: Math.round(this.hp),
      lives: this.lives,
      credits: this.credits,
      score: this.score,
      kills: this.totalKills,
      intelIds: this.world.intelItems.filter((i) => i.collected).map((i) => i.id),
      completedMissions: Array.from(this.completedMissions),
      storyFlags: Array.from(this.storyFlags),
      dialogueChoices: { ...this.dialogueChoices },
      squadTrust: {
        mira: this.squadState.find((s) => s.id === 'mira')?.trust ?? 55,
        viper: this.squadState.find((s) => s.id === 'viper')?.trust ?? 60,
        viktor: this.squadState.find((s) => s.id === 'viktor')?.trust ?? 45,
      },
      squadRecruited: { mira: true, viper: true, viktor: true },
      kodaBondXp: this.kodaBondXp,
      kodaHunger: this.kodaHunger,
      customization: this.getCustomization(),
      unlockedEndings: Array.from(this.unlockedEndings),
      campaignCompleted: this.campaignCompleted,
      newGamePlus: this.newGamePlus,
      timeOfDay: this.timeOfDay,
    };
  }

  public loadSaveSlot(save: SaveSlotData): void {
    this.resetAllVirtualInputs();
    this.sound.unlock();
    const validMissionIds = MISSIONS.map((m) => m.id);
    const clean = sanitizeSaveSlotData(save, validMissionIds, 'm1_ashes');
    this.currentMissionId = clean.missionId;
    this.checkpointName = clean.checkpointName || 'Saved Camp';
    this.hp = Math.max(20, clean.hp);
    this.lives = Math.max(1, clean.lives);
    this.credits = clean.credits;
    this.score = clean.score;
    this.totalKills = clean.kills;
    this.completedMissions = new Set(clean.completedMissions);
    this.triggeredCompletionDialogues = new Set(clean.completedMissions);
    this.storyFlags = new Set(clean.storyFlags);
    this.dialogueChoices = { ...clean.dialogueChoices };
    this.kodaBondXp = clean.kodaBondXp;
    this.kodaHunger = clean.kodaHunger;
    this.unlockedEndings = new Set(clean.unlockedEndings);
    this.campaignCompleted = clean.campaignCompleted;
    this.newGamePlus = clean.newGamePlus;
    this.timeOfDay = clean.timeOfDay;

    for (const sm of this.squadState) {
      if (clean.squadTrust[sm.id] !== undefined && Number.isFinite(clean.squadTrust[sm.id])) {
        sm.trust = clean.squadTrust[sm.id];
      }
    }
    if (this.world?.intelItems) {
      for (const it of this.world.intelItems) {
        it.collected = clean.intelIds.includes(it.id);
        it.mesh.visible = !it.collected;
      }
    }
    if (clean.customization) {
      try {
        this.applyCustomization(clean.customization, 0);
      } catch {
        // Non-fatal: keep default customization if saved cosmetic data is malformed
      }
    }

    this.isMissionReplay = false;
    this.activeVehicle = null;
    this.sound.setVehicleEngine(false, 0);
    this.posture = 'standing';
    const safeSpawn = this.findSafeExteriorSpawn(clean.playerX, clean.playerZ, 1.6);
    this.playerPos.set(safeSpawn.x, safeSpawn.y, safeSpawn.z);
    this.playerVel.set(0, 0, 0);
    this.checkpointPos.copy(this.playerPos);
    const kodaSpawn = this.findSafeExteriorSpawn(safeSpawn.x + 1.8, safeSpawn.z + 1.2, 0.9);
    this.kodaPos.set(kodaSpawn.x, kodaSpawn.y, kodaSpawn.z);
    this.playerRig.root.visible = this.cameraMode === 'tps';
    this.fpRig.root.visible = this.cameraMode === 'fps';
    this.spawnMissionEnemies(this.currentMissionId);
    this.setPhase('playing');
    this.snapGameplayCamera();
    this.showToast(`LOADED SAVE: ${clean.missionTitle}`);
    this.emitHud();
  }

  // =========================================================================
  // MAIN SIMULATION LOOP (PACED FOR SOFTWARE WEBGL, 60FPS ON GPU)
  // =========================================================================

  private scheduleNextFrame(): void {
    if (this.destroyed || this.loopScheduled || this.isWorldRenderPaused()) return;
    this.loopScheduled = true;
    if (this.isSoftwareGl) {
      this.afterDraw(() => this.tick());
    } else {
      this.frameId = requestAnimationFrame(() => this.tick());
    }
  }

  private clearPendingGlSync(): void {
    this.fencePollActive = false;
    if (!this.pendingGlSync) return;
    try {
      const gl = this.renderer?.getContext() as WebGL2RenderingContext | undefined;
      if (gl && typeof gl.deleteSync === 'function') {
        gl.deleteSync(this.pendingGlSync);
      }
    } catch {
      // ignore if context lost
    }
    this.pendingGlSync = null;
  }

  private afterDraw(cb: () => void): void {
    if (this.destroyed || this.isWorldRenderPaused()) {
      this.loopScheduled = false;
      this.fencePollActive = false;
      return;
    }
    // Strictly skip gl.fenceSync polling on hardware-accelerated WebGL to prevent GPU pipeline stalls
    if (!this.isSoftwareGl) {
      this.frameId = requestAnimationFrame(cb);
      return;
    }
    // Prevent overlapping fence polls if multiple ticks race
    if (this.fencePollActive) {
      return;
    }
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (!gl || typeof gl.fenceSync !== 'function') {
      this.frameId = window.setTimeout(cb, 85);
      return;
    }
    this.clearPendingGlSync();
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    this.pendingGlSync = sync;
    this.fencePollActive = true;
    const startedAtMs = performance.now();
    const MAX_FENCE_WAIT_MS = 100;
    gl.flush();
    const poll = () => {
      if (this.destroyed || this.isWorldRenderPaused()) {
        this.clearPendingGlSync();
        this.loopScheduled = false;
        return;
      }
      const timedOut = performance.now() - startedAtMs >= MAX_FENCE_WAIT_MS;
      const state = !timedOut && sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 6);
      } else {
        if (this.pendingGlSync === sync) {
          this.clearPendingGlSync();
        } else {
          this.fencePollActive = false;
          if (sync) {
            try {
              gl.deleteSync(sync);
            } catch {
              // ignore if context lost
            }
          }
        }
        const idleDelay = this.customizationPreviewMode ? 220 : 80;
        this.frameId = window.setTimeout(cb, idleDelay);
      }
    };
    this.frameId = window.setTimeout(poll, 6);
  }

  private tick(): void {
    this.loopScheduled = false;
    if (this.destroyed || this.isWorldRenderPaused()) return;
    const now = performance.now();
    const rawDtMs = Math.max(1, now - this.lastTimeMs);
    const rawDt = rawDtMs / 1000;
    this.lastTimeMs = now;
    // Record real frame duration into zero-GC QA ring buffer
    this.qaFrameTimes[this.qaFrameCursor] = rawDtMs;
    this.qaFrameCursor = (this.qaFrameCursor + 1) % this.qaFrameTimes.length;
    if (this.qaFrameCount < this.qaFrameTimes.length) this.qaFrameCount++;

    const dt = Math.min(0.05, Math.max(0.001, rawDt)); // Strictly clamped dt prevents tunneling & zero-division
    this.elapsed += dt;

    // Visual timers always tick in real dt even during hitstop
    if (this.hitmarkerTimer > 0) this.hitmarkerTimer = Math.max(0, this.hitmarkerTimer - dt);
    if (this.headshotMarkerTimer > 0) this.headshotMarkerTimer = Math.max(0, this.headshotMarkerTimer - dt);
    if (this.damageFlash > 0) this.damageFlash = Math.max(0, this.damageFlash - dt * 1.8);
    if (this.damageIndicatorTimer > 0) this.damageIndicatorTimer = Math.max(0, this.damageIndicatorTimer - dt);
    if (this.cameraTrauma > 0) this.cameraTrauma = Math.max(0, this.cameraTrauma - dt * 1.9);
    if (this.fovKick > 0.01) this.fovKick = THREE.MathUtils.damp(this.fovKick, 0, 12, dt);
    else this.fovKick = 0;
    if (this.weaponKick > 0) this.weaponKick = THREE.MathUtils.damp(this.weaponKick, 0, 14, dt);
    this.weaponSpring = stepWeaponSpringInertia(
      this.weaponSpring,
      this.pendingLookYawDelta,
      this.pendingLookPitchDelta,
      this.pendingRecoilImpulse,
      dt,
    );
    this.pendingLookYawDelta = 0;
    this.pendingLookPitchDelta = 0;
    this.pendingRecoilImpulse = 0;
    this.weaponSwayX = THREE.MathUtils.damp(this.weaponSwayX, this.weaponSpring.swayX, 18, dt);
    this.weaponSwayY = THREE.MathUtils.damp(this.weaponSwayY, this.weaponSpring.swayY, 18, dt);
    this.weaponRecoilYaw = THREE.MathUtils.damp(this.weaponRecoilYaw, 0, 14, dt);
    if (!this.customizationPreviewMode) {
      if (this.muzzleFlashLight.intensity > 0.01) {
        this.muzzleFlashLight.intensity = THREE.MathUtils.damp(this.muzzleFlashLight.intensity, 0, 34, dt);
      } else {
        this.muzzleFlashLight.intensity = 0;
      }
    }
    if (this.muzzleFlashTimer > 0) {
      this.muzzleFlashTimer -= dt;
      if (this.muzzleFlashTimer <= 0) {
        this.playerRig.muzzleFlash.visible = false;
        this.fpRig.muzzleFlash.visible = false;
      }
    }
    for (const tr of this.tracers) {
      if (tr.life > 0) {
        tr.life -= dt;
        (tr.line.material as THREE.LineBasicMaterial).opacity = Math.max(0, tr.life / 0.08);
        if (tr.life <= 0) tr.line.visible = false;
      }
    }
    if (this.toastTimer > 0) {
      this.toastTimer -= dt;
      if (this.toastTimer <= 0) this.toastMessage = null;
    }
    if (this.worldEventBannerTimer > 0) {
      this.worldEventBannerTimer -= dt;
      if (this.worldEventBannerTimer <= 0) this.worldEventBanner = null;
    }
    if (this.subtitleTimer > 0) {
      this.subtitleTimer -= dt;
      if (this.subtitleTimer <= 0) this.activeSubtitle = null;
    }
    if (this.squadRadioTimer > 0) {
      this.squadRadioTimer -= dt;
      if (this.squadRadioTimer <= 0) this.squadRadioBanner = null;
    }
    if (this.healFlashTimer > 0) {
      this.healFlashTimer = Math.max(0, this.healFlashTimer - dt);
    }
    if (this.healingActive && this.phase === 'playing') {
      this.healTimer -= dt;
      if (this.healTimer <= 0) {
        this.healingActive = false;
        this.healTimer = 0;
        const healRes = applyMedkitHeal(this.hp, this.maxHp, this.medkits);
        if (healRes.applied) {
          this.hp = healRes.nextHp;
          this.medkits = healRes.nextMedkits;
          this.healFlashTimer = 0.65;
          this.damageFlash = 0;
          this.sound.playUiTone('pickup');
          this.spawnBurst(this.playerPos, 0x34d399, 12);
          this.vfxSystem?.triggerMedkitHealPulse(this.playerPos.x, this.playerPos.y, this.playerPos.z, '+50 CR');
          this.showToast(`MEDKIT APPLIED (+${Math.round(healRes.healedAmount)} HP · ${this.medkits} LEFT)`);
        }
        this.emitHud();
      }
    }
    if (this.phase !== 'title' && this.phase !== 'trailer') {
      this.updateSoulWispsAndMedkits(dt);
      this.updateCrosshairTargetEnemy();
    }
    if (this.kodaScoutTimer > 0) {
      this.kodaScoutTimer = Math.max(0, this.kodaScoutTimer - dt);
    }
    for (let i = this.killFeed.length - 1; i >= 0; i--) {
      this.killFeed[i].ttl -= dt;
      if (this.killFeed[i].ttl <= 0) {
        this.killFeed.splice(i, 1);
      }
    }
    if (this.waypointBeamMesh && this.waypointBeamMesh.visible) {
      const mat = this.waypointBeamMesh.material as THREE.MeshBasicMaterial;
      mat.opacity = 0.34 + Math.sin(this.elapsed * 3.8) * 0.14;
      if (this.customWaypoint && Math.hypot(this.playerPos.x - this.customWaypoint.x, this.playerPos.z - this.customWaypoint.z) < 4.5) {
        this.customWaypoint = null;
        this.waypointBeamMesh.visible = false;
        this.sound.playUiTone('pickup');
        this.showToast('ARRIVED AT CUSTOM WAYPOINT');
      }
    }

    // Hitstop pauses or dilates gameplay simulation briefly for crunchy heavy impacts
    let simDt = dt;
    if (this.hitstopTimer > 0) {
      this.hitstopTimer = Math.max(0, this.hitstopTimer - dt);
      simDt = 0;
    } else if (this.vfxSystem?.isHitStopActive()) {
      simDt = dt * this.vfxSystem.getTimeScale();
    } else if (sharedCinematicDirector.isActive()) {
      simDt = dt * sharedCinematicDirector.getTimeScale();
    }

    // Chunked non-blocking rAF-budgeted (<= 8ms) texture pre-warm (zero main-thread shader stall)
    if (this.texturePrewarmQueue.length > 0 && !this.isSoftwareGl) {
      const prewarmStartMs = performance.now();
      while (this.texturePrewarmQueue.length > 0 && performance.now() - prewarmStartMs < 8) {
        const tex = this.texturePrewarmQueue.shift();
        if (tex) {
          try {
            this.renderer.initTexture(tex);
          } catch {
            // Non-fatal texture warm-up skip
          }
        }
      }
    }

    // Operator Armory Preview fast-path: pause world simulation & water reflections, render ONLY studio character turntable
    if (this.customizationPreviewMode) {
      this.updateArmoryStudioPreview(dt, false);
      this.keysJustPressed.clear();
      this.renderFrame();
      this.hudEmitAccum += dt;
      if (this.hudEmitAccum >= 0.16) {
        this.hudEmitAccum = 0;
        this.emitHud();
      }
      this.scheduleNextFrame();
      return;
    }

    this.updateAtmosphereAndLivingWorld(dt);
    this.updateParticles(dt);
    this.atmosphereParticles?.update(dt, this.playerPos);
    this.vfxSystem?.update(dt, this.playerPos.x, this.playerPos.y, this.playerPos.z);

    this.guideBot.stepTimers(dt);

    if (this.phase === 'trailer') {
      this.updateTrailer(dt);
    } else if (this.phase === 'title') {
      this.updateMainMenuShowcase(dt);
    } else if (this.phase === 'dialogue') {
      this.updateDialogueCamera(dt);
      this.updateKodaAnimation(dt, false);
    } else if (this.phase === 'playing') {
      if (simDt > 0) {
        this.pollGamepad(simDt);
        this.updatePlayer(simDt);
        this.updateKoda(simDt);
        this.updateSquad(simDt);
        this.updateEnemies(simDt);
        this.updateAimAssist(simDt);
        this.updateWaterRipples(simDt);
        this.updateGrenades(simDt);
        this.updateDoorsAndCollectibles(simDt);
        this.updateInteractPrompt();
        this.updateRandomWorldEvents(simDt);

        // Throttled 0.35s KAVACH Guide Bot monitor (Rules B, D unlock, E tips)
        this.guideTickAccum += simDt;
        if (this.guideTickAccum >= 0.35) {
          this.guideTickAccum = 0;
          const activeMission = this.getActiveMission();
          const objDist = Math.hypot(
            activeMission.targetPos.x - this.playerPos.x,
            activeMission.targetPos.z - this.playerPos.z,
          );
          const curW = this.weapons[this.currentWeaponId];
          let hasBoss = false;
          let inCombat = false;
          for (let ei = 0; ei < this.enemies.length; ei++) {
            const e = this.enemies[ei];
            if (!e.dead && e.state !== 'ko') {
              if (e.isBoss) hasBoss = true;
              if (e.state !== 'patrol') inCombat = true;
            }
          }
          if (this.completedMissions.size !== this.completedMissionsCacheSize) {
            this.completedMissionsCache = Array.from(this.completedMissions);
            this.completedMissionsCacheSize = this.completedMissions.size;
          }
          this.guideBot.evaluateTick({
            phase: this.phase,
            missionId: this.currentMissionId,
            objectiveDistance: objDist,
            alertLevel: hasBoss ? 'boss' : inCombat ? 'combat' : 'clear',
            hp: this.hp,
            maxHp: this.maxHp,
            ammoInMag: curW.ammoInMag,
            reserveAmmo: curW.reserveAmmo,
            completedMissions: this.completedMissionsCache,
            campaignCompleted: this.campaignCompleted,
            isInVehicle: this.activeVehicle !== null,
          });

          // Rule C (Part A): Target awareness when aiming directly at Koda or an allied squadmate
          if (this.isAdsActive && !this.activeVehicle) {
            this.camera.getWorldPosition(_v1);
            this.camera.getWorldDirection(_dir);
            let aimedName: string | null = null;
            let aimedIsKoda = false;
            let aimedBestT = 32;

            // Check Koda companion
            _v2.set(this.kodaPos.x, this.kodaPos.y + 0.55, this.kodaPos.z).sub(_v1);
            const kProj = _v2.dot(_dir);
            if (kProj > 1.2 && kProj < aimedBestT) {
              const kPerpSq = _v2.lengthSq() - kProj * kProj;
              if (kPerpSq < 0.55 * 0.55) {
                aimedBestT = kProj;
                aimedName = 'Koda';
                aimedIsKoda = true;
              }
            }

            // Check allied squadmates
            for (let si = 0; si < this.squadActors.length; si++) {
              const sa = this.squadActors[si];
              _v2.set(sa.pos.x, sa.pos.y + 1.1, sa.pos.z).sub(_v1);
              const sProj = _v2.dot(_dir);
              if (sProj > 1.2 && sProj < aimedBestT) {
                const sPerpSq = _v2.lengthSq() - sProj * sProj;
                if (sPerpSq < 0.65 * 0.65) {
                  const member = this.getSquadMemberState(sa.id);
                  aimedBestT = sProj;
                  aimedName = member?.name ?? sa.id.toUpperCase();
                  aimedIsKoda = false;
                }
              }
            }

            if (aimedName) {
              const gate = canApplyPlayerDamage('player', aimedIsKoda ? 'companion' : 'friendly');
              if (!gate.allowed) {
                this.guideBot.onFriendlyTargetAimed(aimedName, aimedIsKoda);
              }
            }
          }
        }
      }
      this.updateGameplayCamera(dt);
      sharedCinematicDirector.update(dt, this.camera);
    }

    // Preset-aware throttled shadow-map cadence:
    // - Mobile LOW (performance): disabled (relies on instanced actorContactShadows)
    // - Mobile MEDIUM (balanced): every 8 frames moving (>0.35m²) / 20 frames stationary
    // - Mobile HIGH: every 4 frames moving / 12 frames stationary
    // - Mobile ULTRA / ULTRA LEGEND: every 2 frames moving / 6 frames stationary
    this.shadowFrameCounter = (this.shadowFrameCounter + 1) & 0x3fffffff;
    if (!this.isSoftwareGl && this.renderer.shadowMap.enabled && this.sunLight.castShadow) {
      const cpuEnhancerOn = this.settings.cpuEnhancerEnabled !== false;
      const isMobile = this.isMobilePlatform();
      const movedDistSq =
        (this.playerPos.x - this.lastShadowPlayerX) * (this.playerPos.x - this.lastShadowPlayerX) +
        (this.playerPos.z - this.lastShadowPlayerZ) * (this.playerPos.z - this.lastShadowPlayerZ);
      const interval = computeShadowUpdateInterval({
        isMobile,
        graphicsQuality: this.settings.graphicsQuality,
        phase: this.phase,
        movedDistSq,
        cpuEnhancerOn,
      });
      const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
      const shadowCadenceReady =
        !isMobile || nowMs - this.lastShadowUpdateAtMs >= 100 || movedDistSq > 2.25;
      const shouldUpdateShadow =
        this.pendingSunShadowDirty ||
        (shadowCadenceReady && interval !== null && this.shadowFrameCounter % interval === 0);
      if (shouldUpdateShadow) {
        if (this.shadowSystem.snapShadowFrustumToPlayer(this.sunLight, this.playerPos.x, this.playerPos.y, this.playerPos.z)) {
          this.pendingSunShadowDirty = true;
        }
        this.pendingSunShadowDirty = false;
        this.lastShadowUpdateAtMs = nowMs;
        this.lastShadowPlayerX = this.playerPos.x;
        this.lastShadowPlayerZ = this.playerPos.z;
        this.renderer.shadowMap.needsUpdate = true;
      }
    }

    this.keysJustPressed.clear();
    this.renderFrame();

    // Gentle mobile thermal guard (never fires during cold-start warmup < 5.0s)
    if (
      this.phase === 'playing' &&
      this.elapsed >= 5.0 &&
      this.isMobilePlatform() &&
      !this.isSoftwareGl &&
      this.qaFrameCount >= 24
    ) {
      const stats = computeQaFrameStats(this.qaFrameTimes, this.qaFrameCount);
      if (stats.frameTimeMs > 28) {
        this.mobileThermalSlowSec += dt;
        this.mobileThermalFastSec = 0;
        if (this.mobileThermalSlowSec >= 3.0 && this.mobileThermalBloomStep < 2) {
          this.mobileThermalSlowSec = 0;
          this.mobileThermalBloomStep = (this.mobileThermalBloomStep + 1) as 1 | 2;
          this.applyAdaptiveRuntimeStep();
        }
      } else if (stats.frameTimeMs < 20) {
        this.mobileThermalFastSec += dt;
        this.mobileThermalSlowSec = Math.max(0, this.mobileThermalSlowSec - dt * 0.5);
        if (this.mobileThermalFastSec >= 4.5 && this.mobileThermalBloomStep > 0) {
          this.mobileThermalFastSec = 0;
          this.mobileThermalBloomStep = (this.mobileThermalBloomStep - 1) as 0 | 1;
          this.applyAdaptiveRuntimeStep();
        }
      } else {
        this.mobileThermalSlowSec = Math.max(0, this.mobileThermalSlowSec - dt * 0.25);
        this.mobileThermalFastSec = 0;
      }
    }

    // Rolling 3-second <28 FPS safety governor (0.15 DPR step down, 1.00x floor) + adaptive quality hysteresis
    if (
      this.phase === 'playing' &&
      this.elapsed >= 5.0 &&
      !this.isSoftwareGl
    ) {
      this.drsFrameAccumMs += rawDtMs;
      this.drsFrameCount += 1;
      if (this.drsFrameAccumMs >= 3000) {
        const avg3sFps = (this.drsFrameCount * 1000) / Math.max(1, this.drsFrameAccumMs);
        this.drsFrameAccumMs = 0;
        this.drsFrameCount = 0;
        if (avg3sFps < 28) {
          const curPr = this.computeTargetPixelRatio(this.settings.graphicsQuality);
          if (curPr > 1.0) {
            const maxDrop = Math.max(0, Math.round((curPr - 1.0) * 100) / 100);
            const nextStep = Math.min(0.15, maxDrop);
            if (nextStep > 0) {
              this.safetyGovernorDprDrop =
                Math.round((this.safetyGovernorDprDrop + nextStep) * 100) / 100;
              this.applyAdaptiveRuntimeStep();
            }
          }
        }
      }

      const presetCfgForGov = computeGraphicsPresetConfig(
        this.settings.graphicsQuality,
        typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1,
        this.isSoftwareGl,
        this.renderer ? this.renderer.capabilities.getMaxAnisotropy() : 4,
        this.maxTextureSize,
        this.isMobilePlatform(),
      );
      if (presetCfgForGov.allowAdaptiveThrottle && this.isMobilePlatform()) {
        this.adaptiveEvalAccum += dt;
        if (this.adaptiveEvalAccum >= 4.5 && this.qaFrameCount >= 30) {
          this.adaptiveEvalAccum = 0;
          const stats = computeQaFrameStats(this.qaFrameTimes, this.qaFrameCount);
          const res = evaluateAdaptiveQualityStep(this.adaptiveQuality, stats.frameTimeMs);
          this.adaptiveQuality = res.next;
          if (res.changed) {
            this.applyAdaptiveRuntimeStep();
          }
        }
      }
    }

    if (!this.isWorldRenderPaused()) {
      this.hudEmitAccum += dt;
      const hudEmitInterval = this.phase === 'title' || this.phase === 'trailer' ? 0.35 : 0.18;
      if (this.hudEmitAccum >= hudEmitInterval) {
        this.hudEmitAccum = 0;
        this.emitHud();
      }
    }

    this.scheduleNextFrame();
  }

  private getActiveMission(): MissionDef {
    if (this.cachedMissionId !== this.currentMissionId) {
      this.cachedMissionId = this.currentMissionId;
      let found = MISSIONS[0];
      for (let i = 0; i < MISSIONS.length; i++) {
        if (MISSIONS[i].id === this.currentMissionId) {
          found = MISSIONS[i];
          break;
        }
      }
      this.cachedMission = found;
    }
    return this.cachedMission;
  }

  private getSquadMemberState(id: SquadmateId): SquadMemberState | null {
    for (let i = 0; i < this.squadState.length; i++) {
      if (this.squadState[i].id === id) return this.squadState[i];
    }
    return null;
  }

  private setFriendlyActorCloseHidden(id: string, rig: HumanoidRig, hidden: boolean): void {
    const prev = this.friendlyHiddenById.get(id) ?? false;
    if (prev === hidden) return;
    this.friendlyHiddenById.set(id, hidden);
    const targets: Array<THREE.Object3D | undefined> = [rig.head, rig.capeMesh, rig.body];
    for (let i = 0; i < targets.length; i++) {
      const obj = targets[i];
      if (!obj) continue;
      if (hidden) {
        if (!this.hiddenFriendlyOriginalVis.has(obj)) {
          this.hiddenFriendlyOriginalVis.set(obj, obj.visible);
        }
        obj.visible = false;
      } else {
        const orig = this.hiddenFriendlyOriginalVis.get(obj);
        if (orig !== undefined) {
          obj.visible = orig;
          this.hiddenFriendlyOriginalVis.delete(obj);
        }
      }
    }
  }

  private restoreFriendlyCameraHiddenMeshes(): void {
    if (this.hiddenFriendlyOriginalVis.size === 0 && this.friendlyHiddenById.size === 0) return;
    this.hiddenFriendlyOriginalVis.forEach((origVis, obj) => {
      obj.visible = origVis;
    });
    this.hiddenFriendlyOriginalVis.clear();
    this.friendlyHiddenById.clear();
  }

  // =========================================================================
  // TRAILER, MAIN MENU & DIALOGUE CAMERAS
  // =========================================================================

  private positionTrailerCamera(idx: number): void {
    const shots: Array<{ pos: [number, number, number]; look: [number, number, number] }> = [
      { pos: [-18, 12, 24], look: [-8, 4, -36] }, // Valley dawn reveal
      { pos: [28, 14, -18], look: [-12, 8, -76] }, // River & Bastion Black radar
      { pos: [-1.4, 2.0, 4.4], look: [0.5, 1.5, 1.8] }, // Masked protagonist close-up
      { pos: [3.6, 1.4, 3.2], look: [1.8, 0.8, 1.2] }, // Koda German Shepherd
      { pos: [4.2, 2.5, 4.8], look: [-2.4, 1.4, -0.8] }, // Squad around camp
      { pos: [-5.5, 4.2, 10.5], look: [0.5, 2.0, -6] }, // Final title sweep
    ];
    const s = shots[idx % shots.length];
    this.camera.position.set(...s.pos);
    this.trailerLookCurrent.set(...s.look);
    this.camera.lookAt(this.trailerLookCurrent);
  }

  private updateTrailer(dt: number): void {
    this.stageMenuPose();
    this.trailerTimer += dt;
    const sceneDef = TRAILER_SCENES[this.trailerSceneIdx];
    const t = Math.min(1, this.trailerTimer / sceneDef.duration);

    if (!this.startupIntroActive && this.trailerSceneIdx !== this.lastNarratedTrailerScene) {
      this.lastNarratedTrailerScene = this.trailerSceneIdx;
      // Enqueue scene narration without flushing/cutting off active speech mid-sentence
      bengaliVoice.enqueue({
        id: `trailer_scene_${this.trailerSceneIdx}`,
        priority: 'normal',
        bnText: sceneDef.bnText,
        hiText: sceneDef.hiText,
        enText: `${sceneDef.title}. ${sceneDef.caption}`,
        speakerId: 'narrator',
      });
    }

    // Smooth cinematic dolly across each trailer storyboard scene
    const idx = this.trailerSceneIdx;
    if (idx === 0) {
      _camGoal.set(-22 + t * 14, 13 - t * 3, 28 - t * 10);
      _lookGoal.set(-10, 4, -40);
    } else if (idx === 1) {
      _camGoal.set(34 - t * 14, 14 - t * 2, -16 - t * 14);
      _lookGoal.set(-12, 7, -76);
    } else if (idx === 2) {
      _camGoal.set(-1.6 + t * 1.4, 1.95, 4.6 - t * 0.8);
      _lookGoal.set(0.5, 1.45, 1.8);
    } else if (idx === 3) {
      _camGoal.set(3.8 - t * 0.9, 1.35, 3.4 - t * 0.7);
      _lookGoal.set(1.9, 0.82, 1.2);
    } else if (idx === 4) {
      _camGoal.set(5.4 - t * 2.5, 2.5, 5.2 - t * 1.6);
      _lookGoal.set(-2.2, 1.35, -0.8);
    } else {
      _camGoal.set(-5.0 + t * 3.8, 3.4 + t * 1.2, 9.2 + t * 2.2);
      _lookGoal.set(0.6, 1.8, -4.0);
    }

    // Smooth frame-rate-independent exponential damping on BOTH camera position and lookAt target (zero abrupt cuts/stutter)
    const camAlpha = 1 - Math.exp(-3.2 * dt);
    const lookAlpha = 1 - Math.exp(-3.8 * dt);
    this.camera.position.lerp(_camGoal, camAlpha);
    this.trailerLookCurrent.lerp(_lookGoal, lookAlpha);
    this.camera.lookAt(this.trailerLookCurrent);
    this.updateKodaAnimation(dt, false);

    // Hero idle breathing
    this.playerRig.body.position.y = 0.92 + Math.sin(this.elapsed * 2.2) * 0.015;
    this.playerRig.head.rotation.y = Math.sin(this.elapsed * 0.8) * 0.14;

    const maxSceneHoldSec = sceneDef.duration + 12.0;
    const voiceState = bengaliVoice.getPlaybackState();
    const voiceBusy = bengaliVoice.isSpeaking() || voiceState.queueLength > 0;
    const waitingForSpeech =
      !this.startupIntroActive && voiceBusy && this.trailerTimer < maxSceneHoldSec;
    if (this.trailerTimer >= sceneDef.duration && !waitingForSpeech) {
      this.trailerTimer = 0;
      this.trailerSceneIdx++;
      if (this.trailerSceneIdx >= TRAILER_SCENES.length) {
        this.skipTrailer();
      }
    }
  }

  private updateMainMenuShowcase(dt: number): void {
    // Frame the Masked Operator + Koda prominently on the right third so Left third has calm negative space for Title & Menu!
    if (this.customizationPreviewMode) {
      const orbitA = this.elapsed * 0.42;
      _camGoal.set(0.65 + Math.sin(orbitA) * 2.85, 1.75, 1.8 + Math.cos(orbitA) * 2.85);
      _lookGoal.set(0.65, 1.28, 1.8);
    } else {
      _camGoal.set(-1.05 + Math.sin(this.elapsed * 0.35) * 0.25, 1.72, 5.25);
      _lookGoal.set(0.15, 1.24, 1.45);
    }
    this.camera.position.lerp(_camGoal, 1 - Math.exp(-4.5 * dt));
    this.camera.lookAt(_lookGoal);

    // Subtle heroic breathing & gaze movement (drive real SkinnedMesh AnimationMixer when active)
    if (this.playerRig.skinnedController) {
      this.playerRig.skinnedController.syncLocomotionSpeed(0, false);
      this.playerRig.skinnedController.update(Math.min(dt, 0.05));
    } else {
      this.playerRig.body.position.y = 0.92 + Math.sin(this.elapsed * 2.0) * 0.016;
      this.playerRig.head.rotation.y = Math.sin(this.elapsed * 0.65) * 0.16;
    }
    this.updateKodaAnimation(dt, false, 0);
  }

  private updateDialogueCamera(dt: number): void {
    const speakerId = this.activeDialogueNode?.speakerId;
    let targetPos = this.playerPos;
    if (speakerId === 'koda') {
      targetPos = this.kodaPos;
    } else if (speakerId === 'mira' || speakerId === 'viper' || speakerId === 'viktor') {
      for (let i = 0; i < this.squadActors.length; i++) {
        if (this.squadActors[i].id === speakerId) {
          targetPos = this.squadActors[i].pos;
          break;
        }
      }
    }
    _camGoal.set(targetPos.x + 1.5, targetPos.y + 1.65, targetPos.z + 2.35);
    _lookGoal.set(targetPos.x, targetPos.y + 1.4, targetPos.z);
    this.camera.position.lerp(_camGoal, 1 - Math.exp(-4.5 * dt));
    this.camera.lookAt(_lookGoal);
  }

  // =========================================================================
  // PLAYER MOVEMENT, VEHICLE DRIVING & DUAL CAMERA (TPS + FPS)
  // =========================================================================

  private pollGamepad(dt: number): void {
    if (typeof navigator === 'undefined' || !navigator.getGamepads) return;
    const pads = navigator.getGamepads();
    const gp = pads?.[0];
    if (!gp) {
      if (this.gamepadActive) {
        this.gamepadActive = false;
        this.gamepadMoveX = 0;
        this.gamepadMoveY = 0;
        this.resolveMovementInput();
      }
      return;
    }
    const lx = Math.abs(gp.axes[0] ?? 0) > 0.18 ? gp.axes[0] : 0;
    const ly = Math.abs(gp.axes[1] ?? 0) > 0.18 ? gp.axes[1] : 0;
    const rx = Math.abs(gp.axes[2] ?? 0) > 0.18 ? gp.axes[2] : 0;
    const ry = Math.abs(gp.axes[3] ?? 0) > 0.18 ? gp.axes[3] : 0;

    if (lx !== 0 || ly !== 0) {
      this.gamepadActive = true;
      this.gamepadMoveX = lx;
      this.gamepadMoveY = -ly;
      this.resolveMovementInput();
    } else if (this.gamepadActive) {
      this.gamepadActive = false;
      this.gamepadMoveX = 0;
      this.gamepadMoveY = 0;
      this.resolveMovementInput();
    }

    if (rx || ry) {
      this.applyLookDelta(rx * 650 * dt, ry * 480 * dt);
    }
    if (gp.buttons[7]?.pressed) this.fireCurrentWeapon();
    if (gp.buttons[0]?.pressed) this.jumpBufferTimer = 0.1;
  }

  private updatePlayer(dt: number): void {
    if (this.invulnTimer > 0) this.invulnTimer = Math.max(0, this.invulnTimer - dt);
    if (this.fireCooldown > 0) this.fireCooldown = Math.max(0, this.fireCooldown - dt);

    // Reload timer
    if (this.reloading) {
      this.reloadTimer -= dt;
      if (this.reloadTimer <= 0) {
        const w = this.weapons[this.currentWeaponId];
        const needed = w.magSize - w.ammoInMag;
        const take = Math.min(needed, w.reserveAmmo);
        w.ammoInMag += take;
        w.reserveAmmo -= take;
        this.reloading = false;
        this.sound.playUiTone('reload');
      }
    }

    // Auto-fire for carbine when holding mouse / fire trigger
    if (this.mouseDown && this.currentWeaponId === 'carbine' && this.fireCooldown <= 0 && !this.activeVehicle) {
      this.fireCurrentWeapon();
    }

    // Out-of-combat health regeneration (controlled by difficulty & assist setting)
    this.outOfCombatTimer += dt;
    if (this.settings.autoHeal && this.outOfCombatTimer > 4.5 && this.hp < this.maxHp) {
      const diff = computeDifficultyParams(this.settings.difficulty);
      this.hp = Math.min(this.maxHp, this.hp + diff.playerRegenRate * dt);
    }

    // Movement Input Vector
    let moveForward = this.virtualMoveY;
    let moveRight = this.virtualMoveX;
    if (this.keysHeld.has('KeyW') || this.keysHeld.has('ArrowUp')) moveForward += 1;
    if (this.keysHeld.has('KeyS') || this.keysHeld.has('ArrowDown')) moveForward -= 1;
    if (this.keysHeld.has('KeyD') || this.keysHeld.has('ArrowRight')) moveRight += 1;
    if (this.keysHeld.has('KeyA') || this.keysHeld.has('ArrowLeft')) moveRight -= 1;

    // Keyboard turn fallback (Q / E not needed, ArrowLeft/Right strafe, mouse/touch looks)
    if (this.keysJustPressed.has('Space')) {
      this.jumpBufferTimer = 0.13;
    }

    // Cancel mission intro fly-through immediately if player moves or jumps
    if (
      this.missionIntroFlyTimer > 0 &&
      (Math.abs(moveForward) > 0.1 || Math.abs(moveRight) > 0.1 || this.keysJustPressed.has('Space'))
    ) {
      this.missionIntroFlyTimer = 0;
    }

    // VEHICLE DRIVING / BOATING / HELICOPTER FLIGHT
    if (this.activeVehicle) {
      this.updateActiveVehicle(dt, moveForward, moveRight);
      return;
    }

    // Stand up from sitting/sleeping when moving
    if ((this.posture === 'sitting' || this.posture === 'sleeping') && (Math.abs(moveForward) > 0.1 || Math.abs(moveRight) > 0.1)) {
      this.posture = 'standing';
    }

    if (this.isAdsActive || this.stamina < 4) {
      this.touchSprintActive = false;
    }
    const keyboardSprint =
      (this.keysHeld.has('ShiftLeft') || this.keysHeld.has('ShiftRight')) && moveForward > 0.2;
    const mobileAutoSprint = this.virtualMoveY > 0.85;
    const toggleSprintMoving = this.touchSprintActive && (Math.abs(moveForward) > 0.12 || Math.abs(moveRight) > 0.12);
    const sprinting = (keyboardSprint || mobileAutoSprint || toggleSprintMoving) && this.stamina > 5 && !this.isAdsActive;
    this.isSprintingNow = sprinting;
    if (sprinting) {
      this.stamina = Math.max(0, this.stamina - 18 * dt);
      if (this.posture === 'crouching') this.posture = 'standing';
    } else {
      this.stamina = Math.min(100, this.stamina + 14 * dt);
    }

    if (this.slideTimer > 0) {
      this.slideTimer = Math.max(0, this.slideTimer - dt);
      if (Math.random() < dt * 16) {
        _v1.set(this.playerPos.x, this.playerPos.y + 0.08, this.playerPos.z);
        this.spawnBurst(_v1, 0xb59f82, 2);
      }
    }

    const inSwimmable = isInSwimmableWater(
      this.playerPos.x,
      this.playerPos.z,
      this.playerPos.y,
      this.world.bridgeDecks,
    );
    if (inSwimmable && this.playerPos.y <= WATER_LEVEL + 0.12) {
      if (this.posture !== 'swimming' && !this.wasSwimming) {
        this.sound.playFootstep('water');
        this.spawnWaterRipple(this.playerPos.x, this.playerPos.z, 1.35);
        _v1.set(this.playerPos.x, WATER_LEVEL + 0.08, this.playerPos.z);
        this.spawnBurst(_v1, 0xcfeefe, 6);
      }
      this.posture = 'swimming';
      this.wasSwimming = true;
      this.slideTimer = 0;
    } else if (this.posture === 'swimming' && !inSwimmable) {
      this.posture = 'standing';
      this.wasSwimming = false;
    } else if (!inSwimmable) {
      this.wasSwimming = false;
    }

    // Phase 1/2 formal 5-state water region evaluation (DRY / WADING / SWIMMING / UNDERWATER / EXITING_WATER)
    const waterSample = getWaterStateAt(
      {
        x: this.playerPos.x,
        y: this.playerPos.y - this.swimDiveDepth,
        z: this.playerPos.z,
      },
      this.playerWaterState,
    );
    this.playerWaterState = waterSample.state;
    this.isWading =
      this.posture !== 'swimming' &&
      (waterSample.state === 'WADING' || waterSample.state === 'EXITING_WATER') &&
      !isOverBridgeDeck(this.playerPos.x, this.playerPos.z, this.playerPos.y, this.world.bridgeDecks);
    const diveInput =
      this.posture === 'swimming'
        ? (this.keysHeld.has('KeyC') || this.keysHeld.has('ControlLeft') ? 1 : 0) -
          (this.keysHeld.has('Space') ? 1 : 0)
        : 0;
    if (this.posture === 'swimming') {
      if (diveInput !== 0) {
        this.swimDiveDepth = THREE.MathUtils.clamp(this.swimDiveDepth + diveInput * dt * 2.1, 0, 2.25);
      } else {
        // Gentle positive buoyancy drift toward surface when not actively diving
        this.swimDiveDepth = Math.max(0, this.swimDiveDepth - dt * 0.28);
      }
      const submergedNow = this.swimDiveDepth > 0.48;
      if (submergedNow) {
        this.swimOxygen = Math.max(0, this.swimOxygen - dt * 9.5);
        if (this.swimOxygen <= 0.1) {
          this.damagePlayer(dt * 8.5);
        }
      } else {
        this.swimOxygen = Math.min(100, this.swimOxygen + dt * 16);
      }
    } else {
      this.swimDiveDepth = 0;
      this.swimOxygen = Math.min(100, this.swimOxygen + dt * 24);
    }

    const rawBaseSpeed =
      this.slideTimer > 0
        ? 10.2
        : this.posture === 'swimming'
          ? 4.4
          : this.posture === 'crouching'
            ? 3.4
            : sprinting
              ? 9.2
              : 5.9;
    const baseSpeed = this.isWading ? rawBaseSpeed * 0.84 : rawBaseSpeed;

    const len = Math.hypot(moveForward, moveRight);
    const nf = len > 1 ? moveForward / len : moveForward;
    const nr = len > 1 ? moveRight / len : moveRight;
    this.lastStrafeInput = nr;

    // Forward vector is (-sin(yaw), 0, -cos(yaw)); Right is (cos(yaw), 0, -sin(yaw))
    const sinY = Math.sin(this.playerYaw);
    const cosY = Math.cos(this.playerYaw);
    const moveDirX = -sinY * nf + cosY * nr;
    const moveDirZ = -cosY * nf - sinY * nr;
    const slopeMul =
      this.grounded && this.posture !== 'swimming' && this.slideTimer <= 0
        ? computeSlopeSpeedMultiplier(this.playerPos.x, this.playerPos.z, moveDirX, moveDirZ)
        : 1.0;
    const wishX = moveDirX * baseSpeed * slopeMul;
    const wishZ = moveDirZ * baseSpeed * slopeMul;

    const accel = this.grounded ? 14 : 5;
    this.playerVel.x = THREE.MathUtils.damp(this.playerVel.x, wishX, accel, dt);
    this.playerVel.z = THREE.MathUtils.damp(this.playerVel.z, wishZ, accel, dt);

    // Coyote time & Jump buffer
    if (this.grounded) {
      this.coyoteTimer = 0.11;
    } else {
      this.coyoteTimer = Math.max(0, this.coyoteTimer - dt);
    }
    if (this.jumpBufferTimer > 0) {
      this.jumpBufferTimer = Math.max(0, this.jumpBufferTimer - dt);
      if (this.coyoteTimer > 0 && this.posture !== 'swimming') {
        this.playerVel.y = 7.4;
        this.grounded = false;
        this.coyoteTimer = 0;
        this.jumpBufferTimer = 0;
        this.squashScale.set(0.86, 1.18, 0.86);
        this.sound.playFootstep('dirt');
      }
    }

    // Gravity or water surface buoyancy + smooth riverbank climb-out
    if (this.posture === 'swimming') {
      const climbCheck = evaluateRiverbankClimbOut(
        this.playerPos.x,
        this.playerPos.z,
        wishX,
        wishZ,
        this.world.bridgeDecks,
      );
      if (climbCheck.canClimbOut) {
        this.posture = 'standing';
        this.wasSwimming = false;
        this.playerPos.y = Math.max(this.playerPos.y, climbCheck.targetY);
        this.playerVel.y = 1.4;
        this.grounded = true;
        this.sound.playFootstep('water');
      } else {
        const targetWaterY = WATER_LEVEL - this.swimDiveDepth;
        const riverBedY = groundHeightAt(this.playerPos.x, this.playerPos.z) + 0.35;
        const buoyancy = computeBuoyantSwimHeight(
          this.playerPos.y,
          Math.max(riverBedY, targetWaterY),
          this.elapsed * 3.1,
          dt,
        );
        this.playerVel.y = THREE.MathUtils.damp(this.playerVel.y, buoyancy.verticalVel, 9, dt);
        this.grounded = false;
      }
    } else {
      this.playerVel.y -= 19.5 * dt;
    }

    // Integrate & resolve building wall colliders + Rule D restricted zone guardrails
    const nextX = this.playerPos.x + this.playerVel.x * dt;
    const nextZ = this.playerPos.z + this.playerVel.z * dt;
    const clamped = clampToPlayableRadius(nextX, nextZ);
    const resolved = this.resolveWallCollision(clamped.x, clamped.z, 0.55);
    const zoneGuard = this.applyRestrictedZoneGuardrail(resolved.x, resolved.z);
    if (zoneGuard.blocked) {
      this.playerVel.x *= 0.25;
      this.playerVel.z *= 0.25;
    }
    this.playerPos.x = zoneGuard.x;
    this.playerPos.z = zoneGuard.z;
    this.playerPos.y += this.playerVel.y * dt;

    // Ground, Watchtower Platform & Solid Bridge Deck snap
    const terrainY = groundHeightAt(this.playerPos.x, this.playerPos.z);
    const towerFloorY = resolveWatchtowerFloorY(
      this.playerPos.x,
      this.playerPos.z,
      this.playerPos.y,
      terrainY,
      this.world.ladderSpots,
    );
    const floorY = resolveBridgeFloorY(
      this.playerPos.x,
      this.playerPos.z,
      this.playerPos.y,
      towerFloorY,
      this.world.bridgeDecks,
    );
    if (this.posture !== 'swimming' && this.playerPos.y <= floorY) {
      if (!this.grounded && this.playerVel.y < -3.5) {
        this.squashScale.set(1.2, 0.8, 1.2);
        this.sound.playFootstep('dirt');
        _v1.set(this.playerPos.x, floorY + 0.08, this.playerPos.z);
        this.spawnBurst(_v1, 0x9c8b72, 5);
      }
      this.playerPos.y = floorY;
      this.playerVel.y = 0;
      this.grounded = true;
    }

    // Smooth underwater tint, submerged audio low-pass muffle & weapon auto-holstering when swimming/diving
    const submerged01 =
      this.posture === 'swimming'
        ? THREE.MathUtils.clamp((WATER_LEVEL - (this.playerPos.y + 0.85)) / 1.45, 0, 1)
        : 0;
    const targetTint =
      this.posture === 'swimming' ? Math.max(0.28, submerged01 * 0.88) : 0;
    this.underwaterTint = THREE.MathUtils.damp(this.underwaterTint, targetTint, 7, dt);
    this.sound.setUnderwaterMuffle(submerged01);
    this.swimHolstered =
      this.posture === 'swimming' && (submerged01 > 0.25 || this.currentWeaponId !== 'pistol');
    this.playerRig.weaponGroup.visible = !this.swimHolstered;

    // Gait-synced leg/arm procedural animations, footstep dust puffs, water ripples & footstep SFX
    const horizSpeed = Math.hypot(this.playerVel.x, this.playerVel.z);
    const targetSpread = this.isAdsActive
      ? 0.08 + this.weaponKick * 1.4
      : Math.min(1, 0.18 + horizSpeed * 0.065 + this.weaponKick * 4.2 + (this.posture === 'crouching' ? -0.08 : 0));
    this.crosshairSpread = THREE.MathUtils.damp(this.crosshairSpread, Math.max(0.06, targetSpread), 14, dt);
    this.stepDist += horizSpeed * dt;
    if (this.posture === 'swimming' || (this.isWading && horizSpeed > 0.4)) {
      this.waterRippleTimer -= dt;
      if (this.waterRippleTimer <= 0) {
        this.waterRippleTimer = horizSpeed > 0.6 ? 0.36 : 0.95;
        this.spawnWaterRipple(this.playerPos.x, this.playerPos.z, horizSpeed > 0.6 ? 1.15 : 0.85);
      }
    }
    if (horizSpeed > 0.35) {
      this.gaitPhase += horizSpeed * dt * 2.1;
      if (this.stepDist > (sprinting ? 2.4 : 1.9)) {
        this.stepDist = 0;
        const onWater = this.posture === 'swimming';
        this.sound.playFootstep(onWater ? 'water' : 'dirt');
        if (onWater) {
          _v1.set(this.playerPos.x, WATER_LEVEL + 0.05, this.playerPos.z);
          this.spawnBurst(_v1, 0xd4f1ff, 3);
        } else if (this.grounded) {
          for (let d = 0; d < 2; d++) {
            _v1.set(
              this.playerPos.x + (Math.random() - 0.5) * 0.25,
              this.playerPos.y + 0.06,
              this.playerPos.z + (Math.random() - 0.5) * 0.25,
            );
            _v2.set((Math.random() - 0.5) * 0.9, 0.65 + Math.random() * 0.45, (Math.random() - 0.5) * 0.9);
            this.spawnSingleParticle(_v1, _v2, 0xa8987e, 0.42, 0.55, 2.0);
          }
        }
      }
    }

    // Squash & stretch recovery
    this.squashScale.x = THREE.MathUtils.damp(this.squashScale.x, 1, 12, dt);
    this.squashScale.y = THREE.MathUtils.damp(this.squashScale.y, 1, 12, dt);
    this.squashScale.z = THREE.MathUtils.damp(this.squashScale.z, 1, 12, dt);

    // Smooth Damped Articulated Operator 3D Rig Transform (Elbows, Knees, Breathing & Swimming Crawl)
    this.playerRig.root.position.copy(this.playerPos);
    this.playerRig.root.rotation.y = this.playerYaw;
    this.playerRig.root.scale.copy(this.squashScale);

    const idleBreath = Math.sin(this.elapsed * 2.15) * 0.014;
    const idleReadySway = Math.sin(this.elapsed * 1.35) * 0.024;
    const isSwimming = this.posture === 'swimming';
    const isCrouching = this.posture === 'crouching';
    this.gaitBlend = THREE.MathUtils.damp(this.gaitBlend, horizSpeed > 0.2 ? Math.min(1, horizSpeed / 3.2) : 0, 9.5, dt);
    const targetSwing = Math.sin(this.gaitPhase) * Math.min(0.76, horizSpeed * 0.092) * this.gaitBlend;

    if (this.playerRig.skinnedController) {
      this.playerRig.skinnedController.syncLocomotionSpeed(horizSpeed, false);
      this.playerRig.skinnedController.update(Math.min(dt, 0.05));
    } else if (isSwimming) {
      const swimStroke = this.elapsed * (horizSpeed > 0.5 ? 6.2 : 2.8);
      const kick = Math.sin(swimStroke * 1.45) * (horizSpeed > 0.5 ? 0.52 : 0.22);
      const strokeL = Math.sin(swimStroke) * (horizSpeed > 0.5 ? 1.15 : 0.35);
      const strokeR = Math.sin(swimStroke + Math.PI) * (horizSpeed > 0.5 ? 1.15 : 0.35);

      this.playerRig.body.position.y = THREE.MathUtils.damp(
        this.playerRig.body.position.y,
        0.72 + Math.sin(swimStroke) * 0.035,
        10,
        dt,
      );
      this.playerRig.body.rotation.x = THREE.MathUtils.damp(this.playerRig.body.rotation.x, -1.05, 8, dt);
      this.playerRig.body.rotation.y = THREE.MathUtils.damp(
        this.playerRig.body.rotation.y,
        Math.sin(swimStroke) * 0.16,
        10,
        dt,
      );
      this.playerRig.body.rotation.z = THREE.MathUtils.damp(
        this.playerRig.body.rotation.z,
        -nr * 0.12 + Math.cos(swimStroke) * 0.1,
        10,
        dt,
      );
      this.playerRig.leftLeg.rotation.x = THREE.MathUtils.damp(this.playerRig.leftLeg.rotation.x, 1.05 + kick, 12, dt);
      this.playerRig.rightLeg.rotation.x = THREE.MathUtils.damp(this.playerRig.rightLeg.rotation.x, 1.05 - kick, 12, dt);
      this.playerRig.leftShin.rotation.x = THREE.MathUtils.damp(
        this.playerRig.leftShin.rotation.x,
        Math.max(0.12, -kick * 0.65 + 0.28),
        12,
        dt,
      );
      this.playerRig.rightShin.rotation.x = THREE.MathUtils.damp(
        this.playerRig.rightShin.rotation.x,
        Math.max(0.12, kick * 0.65 + 0.28),
        12,
        dt,
      );
      this.playerRig.leftArm.rotation.x = THREE.MathUtils.damp(this.playerRig.leftArm.rotation.x, 1.35 + strokeL, 12, dt);
      this.playerRig.rightArm.rotation.x = THREE.MathUtils.damp(this.playerRig.rightArm.rotation.x, 1.35 + strokeR, 12, dt);
      this.playerRig.leftForearm.rotation.x = THREE.MathUtils.damp(
        this.playerRig.leftForearm.rotation.x,
        -0.45 - Math.max(0, strokeL) * 0.35,
        12,
        dt,
      );
      this.playerRig.rightForearm.rotation.x = THREE.MathUtils.damp(
        this.playerRig.rightForearm.rotation.x,
        -0.45 - Math.max(0, strokeR) * 0.35,
        12,
        dt,
      );
      this.playerRig.head.rotation.x = THREE.MathUtils.damp(this.playerRig.head.rotation.x, 0.82, 10, dt);
      this.playerRig.head.rotation.y = THREE.MathUtils.damp(
        this.playerRig.head.rotation.y,
        -nr * 0.18 + Math.sin(swimStroke) * 0.12,
        10,
        dt,
      );
    } else {
      const targetBodyY = isCrouching
        ? 0.64 + idleBreath * 0.6
        : this.posture === 'sitting'
          ? 0.56 + idleBreath * 0.5
          : 0.92 + Math.abs(targetSwing) * 0.052 + idleBreath;
      const crouchHipBend = isCrouching ? -0.42 : 0;
      const leftKneeBend = isCrouching
        ? 0.78 + Math.max(0, -targetSwing) * 0.35
        : 0.05 + Math.max(0, -Math.cos(this.gaitPhase) * Math.min(0.68, horizSpeed * 0.088)) * this.gaitBlend;
      const rightKneeBend = isCrouching
        ? 0.78 + Math.max(0, targetSwing) * 0.35
        : 0.05 + Math.max(0, Math.cos(this.gaitPhase) * Math.min(0.68, horizSpeed * 0.088)) * this.gaitBlend;

      this.playerRig.leftLeg.rotation.x = THREE.MathUtils.damp(
        this.playerRig.leftLeg.rotation.x,
        targetSwing + crouchHipBend,
        14,
        dt,
      );
      this.playerRig.rightLeg.rotation.x = THREE.MathUtils.damp(
        this.playerRig.rightLeg.rotation.x,
        -targetSwing + crouchHipBend,
        14,
        dt,
      );
      this.playerRig.leftShin.rotation.x = THREE.MathUtils.damp(
        this.playerRig.leftShin.rotation.x,
        leftKneeBend,
        14,
        dt,
      );
      this.playerRig.rightShin.rotation.x = THREE.MathUtils.damp(
        this.playerRig.rightShin.rotation.x,
        rightKneeBend,
        14,
        dt,
      );
      this.playerRig.body.position.y = THREE.MathUtils.damp(this.playerRig.body.position.y, targetBodyY, 12, dt);
      this.playerRig.body.rotation.x = THREE.MathUtils.damp(
        this.playerRig.body.rotation.x,
        sprinting ? -0.15 : isCrouching ? -0.22 : -0.055 * this.gaitBlend,
        10,
        dt,
      );
      // Smooth frame-rate-independent torso counter-twist & lateral turn lean while strafing/running
      this.playerRig.body.rotation.y = THREE.MathUtils.damp(
        this.playerRig.body.rotation.y,
        targetSwing * 0.14 + idleReadySway * (1 - this.gaitBlend),
        10,
        dt,
      );
      this.playerRig.body.rotation.z = THREE.MathUtils.damp(
        this.playerRig.body.rotation.z,
        -nr * 0.068,
        10,
        dt,
      );
      this.playerRig.rightArm.rotation.x = THREE.MathUtils.damp(
        this.playerRig.rightArm.rotation.x,
        0.52 + this.cameraPitch * 0.45 + this.weaponKick * 2.2 + idleReadySway * 0.45,
        18,
        dt,
      );
      this.playerRig.rightForearm.rotation.x = THREE.MathUtils.damp(
        this.playerRig.rightForearm.rotation.x,
        this.isAdsActive ? 0.48 : 0.28 + this.weaponKick * 1.4,
        18,
        dt,
      );
      this.playerRig.leftArm.rotation.x = THREE.MathUtils.damp(
        this.playerRig.leftArm.rotation.x,
        0.44 + this.cameraPitch * 0.38 - targetSwing * 0.34 - idleReadySway * 0.35,
        16,
        dt,
      );
      this.playerRig.leftForearm.rotation.x = THREE.MathUtils.damp(
        this.playerRig.leftForearm.rotation.x,
        this.isAdsActive ? 0.56 : 0.36 + Math.abs(targetSwing) * 0.20,
        16,
        dt,
      );
      this.playerRig.head.rotation.x = THREE.MathUtils.damp(
        this.playerRig.head.rotation.x,
        THREE.MathUtils.clamp(-this.cameraPitch * 0.42, -0.35, 0.35),
        12,
        dt,
      );
      this.playerRig.head.rotation.y = THREE.MathUtils.damp(
        this.playerRig.head.rotation.y,
        -nr * 0.14 + this.weaponSwayX * 4.5,
        10,
        dt,
      );
    }
    if (this.playerRig.capeMesh) {
      let yawDelta = this.playerYaw - this.prevPlayerYaw;
      while (yawDelta > Math.PI) yawDelta -= Math.PI * 2;
      while (yawDelta < -Math.PI) yawDelta += Math.PI * 2;
      this.prevPlayerYaw = this.playerYaw;
      computeCloakSpringStep(
        this.cloakSpring,
        horizSpeed,
        yawDelta,
        this.playerVel.y,
        this.elapsed,
        dt,
      );
      this.playerRig.capeMesh.rotation.x = this.cloakSpring.pitch;
      this.playerRig.capeMesh.rotation.z = this.cloakSpring.roll;
    } else {
      this.prevPlayerYaw = this.playerYaw;
    }
    updateHumanoidFaceAndEyes(this.playerRig, dt, this.elapsed);

    // First-Person Viewmodel Idle Breathing, Gait Sway, Turn Inertia, ADS Settle, Idle Inspect Flourish & Punchy Recoil Recovery
    const isCalmWeaponIdle =
      horizSpeed < 0.15 &&
      !this.isAdsActive &&
      !this.reloading &&
      this.weaponKick < 0.01 &&
      !this.mouseDown &&
      Math.abs(this.weaponSwayX) < 0.012 &&
      Math.abs(this.weaponSwayY) < 0.012;
    if (isCalmWeaponIdle) {
      this.weaponIdleTimer = Math.min(30, this.weaponIdleTimer + dt);
    } else {
      this.weaponIdleTimer = 0;
    }
    const inspectBlend =
      this.weaponIdleTimer > 2.5
        ? Math.min(1, (this.weaponIdleTimer - 2.5) / 0.85)
        : 0;
    const inspectWave = this.elapsed * 0.9;
    const inspectPitch = inspectBlend * (Math.sin(inspectWave) * 0.032 + 0.018);
    const inspectYaw = inspectBlend * (Math.sin(inspectWave * 0.65) * 0.068 - 0.032);
    const inspectRoll = inspectBlend * (Math.cos(inspectWave * 0.65) * 0.085 + 0.055);
    const inspectLiftY = inspectBlend * (Math.sin(inspectWave * 1.1) * 0.008 + 0.009);

    const swayMul = this.isAdsActive ? 0.25 : 1.0;
    const idleSwayX = Math.sin(this.elapsed * 1.45) * 0.0045 * swayMul;
    const idleSwayY = Math.cos(this.elapsed * 2.15) * 0.004 * swayMul;
    const bobX = Math.cos(this.gaitPhase) * Math.min(0.015, horizSpeed * 0.0022) * swayMul;
    const bobY = Math.abs(Math.sin(this.gaitPhase)) * Math.min(0.018, horizSpeed * 0.0028) * swayMul;
    const adsX = this.isAdsActive ? 0.0 : 0.21;
    const adsY = this.isAdsActive ? -0.14 : -0.185;
    const adsZ = this.isAdsActive ? -0.34 : -0.46;
    this.fpRig.root.position.x = THREE.MathUtils.damp(
      this.fpRig.root.position.x,
      adsX + bobX + idleSwayX + this.weaponSwayX * swayMul,
      15,
      dt,
    );
    this.fpRig.root.position.y = THREE.MathUtils.damp(
      this.fpRig.root.position.y,
      adsY - bobY + idleSwayY + inspectLiftY + this.weaponSwayY * swayMul - (this.reloading ? 0.16 : 0),
      15,
      dt,
    );
    this.fpRig.root.position.z = THREE.MathUtils.damp(
      this.fpRig.root.position.z,
      adsZ + this.weaponKick * 1.25,
      18,
      dt,
    );
    this.fpRig.root.rotation.x = THREE.MathUtils.damp(
      this.fpRig.root.rotation.x,
      this.weaponKick * 1.65 - (this.reloading ? 0.55 : 0) + inspectPitch,
      16,
      dt,
    );
    this.fpRig.root.rotation.y = THREE.MathUtils.damp(
      this.fpRig.root.rotation.y,
      this.weaponRecoilYaw + this.weaponSwayX * 1.4 * swayMul + inspectYaw,
      14,
      dt,
    );
    this.fpRig.root.rotation.z = THREE.MathUtils.damp(
      this.fpRig.root.rotation.z,
      -nr * 0.045 * swayMul - this.weaponSwayX * 1.2 + inspectRoll,
      10,
      dt,
    );

    // Visible Magazine-Drop/Insert Reload Animation on 1st-Person Weapon Viewmodel
    if (this.reloading) {
      const curW = this.weapons[this.currentWeaponId];
      const reloadPhase = 1 - Math.max(0, this.reloadTimer / Math.max(0.1, curW.reloadTime));
      let magDropOffset = 0;
      if (reloadPhase < 0.45) {
        magDropOffset = Math.sin((reloadPhase / 0.45) * (Math.PI / 2)) * 0.22;
      } else if (reloadPhase < 0.85) {
        magDropOffset = (1 - (reloadPhase - 0.45) / 0.4) * 0.22;
      }
      this.fpRig.magMesh.position.y = -0.11 - magDropOffset;
    } else {
      this.fpRig.magMesh.position.y = THREE.MathUtils.damp(this.fpRig.magMesh.position.y, -0.11, 18, dt);
    }
  }

  private updateActiveVehicle(dt: number, throttle: number, steer: number): void {
    const veh = this.activeVehicle!;
    this.lastVehicleSteer = steer;
    this.isSprintingNow = false;
    const maxSpeed =
      veh.type === 'helicopter' ? 24 : veh.type === 'jeep' ? 19 : veh.type === 'boat' ? 15 : 13;
    const accel = veh.type === 'helicopter' ? 10 : 12;

    veh.speed = THREE.MathUtils.damp(veh.speed, throttle * maxSpeed, accel * 0.25, dt);
    if (Math.abs(veh.speed) > 0.4 || veh.type === 'helicopter') {
      const turnDir = veh.speed >= -0.1 ? 1 : -1;
      veh.heading -= steer * (veh.type === 'helicopter' ? 1.6 : 1.9) * dt * turnDir;
    }

    const vx = -Math.sin(veh.heading) * veh.speed;
    const vz = -Math.cos(veh.heading) * veh.speed;
    const clampedPos = clampToPlayableRadius(veh.root.position.x + vx * dt, veh.root.position.z + vz * dt);
    const zoneGuard = this.applyRestrictedZoneGuardrail(clampedPos.x, clampedPos.z);
    if (zoneGuard.blocked) {
      veh.speed *= -0.25;
    }
    const nextPos = { x: zoneGuard.x, z: zoneGuard.z };

    if (veh.type === 'boat') {
      if (isWaterAt(nextPos.x, nextPos.z)) {
        veh.root.position.x = nextPos.x;
        veh.root.position.z = nextPos.z;
      } else {
        veh.speed *= 0.4;
      }
      veh.root.position.y = WATER_LEVEL + Math.sin(this.elapsed * 3.2) * 0.08;
      veh.altitude = 0;
    } else if (veh.type === 'helicopter') {
      veh.root.position.x = nextPos.x;
      veh.root.position.z = nextPos.z;
      const groundY = groundHeightAt(nextPos.x, nextPos.z);
      const lift =
        this.keysHeld.has('Space') || this.touchVehicleLift > 0
          ? 10
          : this.keysHeld.has('KeyC') || this.touchVehicleLift < 0
            ? -8
            : 0;
      const targetAlt = Math.max(
        0,
        Math.min(26, veh.altitude + lift * dt + (Math.abs(throttle) > 0.1 && veh.altitude < 4 ? 5 * dt : 0)),
      );
      veh.altitude = targetAlt;
      veh.root.position.y = groundY + veh.altitude;
      veh.root.rotation.x = THREE.MathUtils.damp(veh.root.rotation.x, -throttle * 0.18, 6, dt);
      veh.root.rotation.z = THREE.MathUtils.damp(veh.root.rotation.z, -steer * 0.22, 6, dt);
      if (veh.mainRotor) veh.mainRotor.rotation.y += dt * 22;
      if (veh.tailRotor) veh.tailRotor.rotation.x += dt * 28;
    } else {
      // Ground military jeep / armored truck with building wall + solid bridge deck support
      const resolvedVeh = this.resolveWallCollision(nextPos.x, nextPos.z, 1.8, veh.root.position.y);
      const canDriveThere =
        !isWaterAt(resolvedVeh.x, resolvedVeh.z) ||
        isOverBridgeDeck(resolvedVeh.x, resolvedVeh.z, Math.max(veh.root.position.y, WATER_LEVEL + 0.5), this.world.bridgeDecks);
      if (canDriveThere) {
        const hitWall =
          Math.abs(resolvedVeh.x - nextPos.x) > 0.02 || Math.abs(resolvedVeh.z - nextPos.z) > 0.02;
        veh.root.position.x = resolvedVeh.x;
        veh.root.position.z = resolvedVeh.z;
        if (hitWall) {
          veh.speed *= 0.35;
        }
      } else {
        veh.speed *= 0.5;
      }
      veh.root.position.y = resolveBridgeFloorY(
        veh.root.position.x,
        veh.root.position.z,
        veh.root.position.y,
        groundHeightAt(veh.root.position.x, veh.root.position.z),
        this.world.bridgeDecks,
      );
      veh.altitude = 0;
      for (const w of veh.wheels) {
        w.rotation.x -= veh.speed * dt * 1.4;
      }
      // Ramming enemy with armored vehicle!
      if (Math.abs(veh.speed) > 7.5) {
        for (const en of this.enemies) {
          if (!en.dead && en.state !== 'ko' && en.pos.distanceTo(veh.root.position) < 2.6) {
            this.damageEnemy(en, 140);
          }
        }
      }
    }

    veh.root.rotation.y = veh.heading;
    this.playerPos.copy(veh.root.position);
    this.playerYaw = veh.heading;
    this.sound.setVehicleEngine(true, Math.abs(veh.speed) / maxSpeed, veh.type === 'helicopter');
  }

  private rayIntersectsWall(origin: THREE.Vector3, dir: THREE.Vector3, maxDist: number): number | null {
    return rayIntersectsColliderBoxes(
      origin.x,
      origin.y,
      origin.z,
      dir.x,
      dir.y,
      dir.z,
      maxDist,
      this.world.colliders,
    );
  }

  private resolveWallCollision(
    x: number,
    z: number,
    radius: number,
    entityY = this.playerPos.y,
  ): { x: number, z: number } {
    let rx = x;
    let rz = z;
    const hitIndices = this.wallColliderQueryScratch;
    const count = queryColliderBoxesNearPoint(
      rx,
      rz,
      radius + 1.5,
      this.world.colliders,
      hitIndices,
    );
    for (let i = 0; i < count; i++) {
      const c = this.world.colliders[hitIndices[i]];
      if (entityY > c.maxY) continue;
      if (rx + radius > c.minX && rx - radius < c.maxX && rz + radius > c.minZ && rz - radius < c.maxZ) {
        const dLeft = Math.abs(rx - (c.minX - radius));
        const dRight = Math.abs(rx - (c.maxX + radius));
        const dFront = Math.abs(rz - (c.minZ - radius));
        const dBack = Math.abs(rz - (c.maxZ + radius));
        const m = Math.min(dLeft, dRight, dFront, dBack);
        if (m === dLeft) rx = c.minX - radius;
        else if (m === dRight) rx = c.maxX + radius;
        else if (m === dFront) rz = c.minZ - radius;
        else rz = c.maxZ + radius;
      }
    }
    return { x: rx, z: rz };
  }

  private snapGameplayCamera(): void {
    const sinY = Math.sin(this.playerYaw);
    const cosY = Math.cos(this.playerYaw);
    this.camera.position.set(
      this.playerPos.x + sinY * 4.4 + cosY * 0.65,
      this.playerPos.y + 2.2,
      this.playerPos.z + cosY * 4.4 - sinY * 0.65,
    );
    this.camera.lookAt(this.playerPos.x - sinY * 14, this.playerPos.y + 1.45, this.playerPos.z - cosY * 14);
  }

  private updateGameplayCamera(dt: number): void {
    const shake = this.cameraTrauma * this.cameraTrauma;
    const shakeX = (Math.random() - 0.5) * shake * 0.28;
    const shakeY = (Math.random() - 0.5) * shake * 0.24;

    const baseTargetFov = this.isAdsActive
      ? this.currentWeaponId === 'sniper'
        ? 26
        : this.currentWeaponId === 'pistol'
          ? 48
          : 42
      : this.activeVehicle
        ? this.activeVehicle.type === 'helicopter'
          ? 66
          : 64
        : this.isSprintingNow || this.slideTimer > 0
          ? 63
          : 58;
    const targetFov = baseTargetFov + this.fovKick;
    if (Math.abs(this.camera.fov - targetFov) > 0.05) {
      this.camera.fov = THREE.MathUtils.damp(this.camera.fov, targetFov, 13, dt);
      this.camera.updateProjectionMatrix();
    }

    const targetRoll = this.activeVehicle
      ? -this.lastVehicleSteer * (this.activeVehicle.type === 'helicopter' ? 0.065 : 0.025)
      : this.slideTimer > 0
        ? 0.065
        : this.isAdsActive
          ? 0
          : -this.lastStrafeInput * 0.022;
    this.cameraRoll = THREE.MathUtils.damp(this.cameraRoll, targetRoll, 9, dt);

    const sinY = Math.sin(this.playerYaw);
    const cosY = Math.cos(this.playerYaw);

    // Skippable Bezier-eased cinematic camera sweeps (Mission Launch, Boss Vane Reveal, Ridge Helipad Arrival)
    if (this.missionIntroFlyTimer > 0 && !this.activeVehicle) {
      this.missionIntroFlyTimer = Math.max(0, this.missionIntroFlyTimer - dt);
      if (this.missionIntroFlyTimer <= 0) {
        this.cinematicSweepLabel = null;
      }
      const rawT = 1 - this.missionIntroFlyTimer / Math.max(0.1, this.missionIntroFlyDuration);
      // Cubic smoothstep ease-in-out
      const t = rawT * rawT * (3 - 2 * rawT);
      const invT = 1 - t;
      const endX = this.playerPos.x + sinY * 4.25 + cosY * 0.65;
      const endY = this.playerPos.y + 2.22;
      const endZ = this.playerPos.z + cosY * 4.25 - sinY * 0.65;

      let p0x = this.playerPos.x + sinY * 11.2 + 2.2;
      let p0y = this.playerPos.y + 6.8;
      let p0z = this.playerPos.z + cosY * 11.2 + 1.4;
      let p1x = this.playerPos.x + sinY * 7.6 - 4.4;
      let p1y = this.playerPos.y + 4.9;
      let p1z = this.playerPos.z + cosY * 7.2 + 1.6;
      let lookX = this.playerPos.x - sinY * (10 * t);
      let lookY = this.playerPos.y + THREE.MathUtils.lerp(2.4, 1.55, t);
      let lookZ = this.playerPos.z - cosY * (14 * t + 4);

      if (this.cinematicSweepKind === 'heli_arrival' && this.world.tacticalHeli) {
        const hp = this.world.tacticalHeli.root.position;
        p0x = hp.x + 12.5;
        p0y = hp.y + 7.2;
        p0z = hp.z + 11.5;
        p1x = hp.x - 7.5;
        p1y = hp.y + 4.4;
        p1z = hp.z + 8.5;
        lookX = THREE.MathUtils.lerp(hp.x, this.playerPos.x - sinY * 12, t * t);
        lookY = THREE.MathUtils.lerp(hp.y + 2.1, this.playerPos.y + 1.6, t * t);
        lookZ = THREE.MathUtils.lerp(hp.z, this.playerPos.z - cosY * 12, t * t);
      } else if (this.cinematicSweepKind === 'boss_vane') {
        let boss: EnemyActor | null = null;
        for (let ei = 0; ei < this.enemies.length; ei++) {
          const e = this.enemies[ei];
          if (e.isBoss && !e.dead) {
            boss = e;
            break;
          }
        }
        if (boss) {
          p0x = boss.pos.x + 6.5;
          p0y = boss.pos.y + 4.8;
          p0z = boss.pos.z + 9.2;
          p1x = (boss.pos.x + this.playerPos.x) * 0.5 - 5.0;
          p1y = Math.max(boss.pos.y, this.playerPos.y) + 6.0;
          p1z = (boss.pos.z + this.playerPos.z) * 0.5;
          lookX = THREE.MathUtils.lerp(boss.pos.x, this.playerPos.x - sinY * 12, t * t);
          lookY = THREE.MathUtils.lerp(boss.pos.y + 1.8, this.playerPos.y + 1.55, t * t);
          lookZ = THREE.MathUtils.lerp(boss.pos.z, this.playerPos.z - cosY * 12, t * t);
        }
      }

      // Quadratic Bezier curve P(t) = (1-t)^2 P0 + 2(1-t)t P1 + t^2 Pend
      const bx = invT * invT * p0x + 2 * invT * t * p1x + t * t * endX;
      const by = invT * invT * p0y + 2 * invT * t * p1y + t * t * endY;
      const bz = invT * invT * p0z + 2 * invT * t * p1z + t * t * endZ;
      this.restoreFriendlyCameraHiddenMeshes();
      this.playerRig.root.visible = true;
      this.fpRig.root.visible = false;
      this.camera.position.set(bx, by, bz);
      this.camera.lookAt(lookX, lookY, lookZ);
      return;
    }

    if (this.activeVehicle) {
      this.restoreFriendlyCameraHiddenMeshes();
      const dist = this.activeVehicle.type === 'helicopter' ? 11.5 : 7.8;
      const height = this.activeVehicle.type === 'helicopter' ? 4.4 : 3.2;
      _camGoal.set(
        this.activeVehicle.root.position.x + sinY * dist + shakeX,
        this.activeVehicle.root.position.y + height + shakeY,
        this.activeVehicle.root.position.z + cosY * dist,
      );
      _lookGoal.set(
        this.activeVehicle.root.position.x - sinY * 8,
        this.activeVehicle.root.position.y + 1.5,
        this.activeVehicle.root.position.z - cosY * 8,
      );
      this.camera.position.lerp(_camGoal, 1 - Math.exp(-7 * dt));
      this.camera.lookAt(_lookGoal);
      if (Math.abs(this.cameraRoll) > 0.0005) {
        this.camera.rotateZ(this.cameraRoll);
      }
      return;
    }

    const sniperScoped = this.isAdsActive && this.currentWeaponId === 'sniper' && !this.activeVehicle;
    this.playerRig.root.visible = this.cameraMode === 'tps' && !sniperScoped;
    this.fpRig.root.visible = this.cameraMode === 'fps' && !sniperScoped && !this.swimHolstered;

    if (this.cameraMode === 'fps') {
      this.restoreFriendlyCameraHiddenMeshes();
      const eyeH =
        this.slideTimer > 0
          ? 0.86
          : this.posture === 'crouching'
            ? 1.18
            : this.posture === 'swimming'
              ? 1.1
              : 1.62;
      this.camera.position.set(this.playerPos.x + shakeX * 0.3, this.playerPos.y + eyeH + shakeY * 0.3, this.playerPos.z);
      _lookGoal.set(
        this.camera.position.x - sinY * Math.cos(this.cameraPitch) * 12,
        this.camera.position.y + Math.sin(this.cameraPitch) * 12,
        this.camera.position.z - cosY * Math.cos(this.cameraPitch) * 12,
      );
      this.camera.lookAt(_lookGoal);
    } else {
      // Smooth damped over-the-shoulder Third-Person Camera with wall, actor collision & 0.75m friendly mesh guard
      const targetShoulder = this.isAdsActive ? 0.48 : 0.62;
      const targetDist = this.isAdsActive ? 1.85 : 3.2;
      this.smoothShoulderOffset = THREE.MathUtils.damp(this.smoothShoulderOffset, targetShoulder, 12, dt);
      this.smoothFollowDist = THREE.MathUtils.damp(this.smoothFollowDist, targetDist, 12, dt);
      const shoulderOffset = this.smoothShoulderOffset;
      const followDist = this.smoothFollowDist;
      const pivotY =
        this.playerPos.y + (this.slideTimer > 0 ? 1.02 : this.posture === 'crouching' ? 1.25 : 1.68);
      const desiredX = this.playerPos.x + sinY * followDist + cosY * shoulderOffset;
      const desiredZ = this.playerPos.z + cosY * followDist - sinY * shoulderOffset;
      const terrainFloor = groundHeightAt(desiredX, desiredZ) + 0.55;
      const desiredY = Math.max(terrainFloor, pivotY + 0.55 - Math.sin(this.cameraPitch) * followDist * 0.7);

      // Zero-allocation wall raycast pull-in so camera never passes through structures
      const rayDx = desiredX - this.playerPos.x;
      const rayDy = desiredY - pivotY;
      const rayDz = desiredZ - this.playerPos.z;
      const rayLen = Math.hypot(rayDx, rayDy, rayDz);
      let safeX = desiredX;
      let safeY = desiredY;
      let safeZ = desiredZ;
      if (rayLen > 0.25) {
        const wallHit = rayIntersectsColliderBoxes(
          this.playerPos.x,
          pivotY,
          this.playerPos.z,
          rayDx / rayLen,
          rayDy / rayLen,
          rayDz / rayLen,
          rayLen,
          this.world.colliders,
        );
        if (wallHit !== null && wallHit < rayLen) {
          const pullDist = Math.max(0.55, wallHit - 0.32);
          const scale = pullDist / rayLen;
          safeX = this.playerPos.x + rayDx * scale;
          safeY = Math.max(groundHeightAt(safeX, this.playerPos.z + rayDz * scale) + 0.48, pivotY + rayDy * scale);
          safeZ = this.playerPos.z + rayDz * scale;
        }
      }

      // Populate reusable actor volume buffer (player + friendly squadmates only; enemies untouched)
      const volCount = 1 + this.squadActors.length;
      while (this.camActorVolumesBuf.length < volCount) {
        this.camActorVolumesBuf.push({ id: '', x: 0, y: 0, z: 0, radius: 0.62, height: 1.85, wasHidden: false });
        this.camActorHiddenBuf.push(false);
      }
      this.camActorVolumesBuf.length = volCount;
      this.camActorHiddenBuf.length = volCount;

      const pVol = this.camActorVolumesBuf[0];
      pVol.id = 'player';
      pVol.x = this.playerPos.x;
      pVol.y = this.playerPos.y;
      pVol.z = this.playerPos.z;
      pVol.radius = 0.62;
      pVol.height = this.posture === 'crouching' ? 1.38 : 1.88;
      pVol.wasHidden = this.friendlyHiddenById.get('player') ?? false;

      for (let si = 0; si < this.squadActors.length; si++) {
        const sa = this.squadActors[si];
        const sVol = this.camActorVolumesBuf[1 + si];
        sVol.id = sa.id;
        sVol.x = sa.pos.x;
        sVol.y = sa.pos.y;
        sVol.z = sa.pos.z;
        sVol.radius = 0.64;
        sVol.height = 1.88;
        sVol.wasHidden = this.friendlyHiddenById.get(sa.id) ?? false;
      }

      const guardRes = resolveThirdPersonCameraActorCollision(
        safeX,
        safeY,
        safeZ,
        this.playerPos.x,
        pivotY,
        this.playerPos.z,
        this.camActorVolumesBuf,
        this.camActorHiddenBuf,
        !this.customizationPreviewMode && !sniperScoped,
      );

      const finalTerrainFloor = groundHeightAt(guardRes.camX, guardRes.camZ) + 0.48;
      _camGoal.set(
        guardRes.camX + shakeX,
        Math.max(finalTerrainFloor, guardRes.camY) + shakeY,
        guardRes.camZ,
      );
      this.camera.position.lerp(_camGoal, 1 - Math.exp(-14 * dt));

      // Apply reversible 0.75m close-friendly-mesh visibility guard (never affects enemies/world/Armory)
      this.setFriendlyActorCloseHidden('player', this.playerRig, Boolean(this.camActorHiddenBuf[0]));
      for (let si = 0; si < this.squadActors.length; si++) {
        const sa = this.squadActors[si];
        this.setFriendlyActorCloseHidden(sa.id, sa.rig, Boolean(this.camActorHiddenBuf[1 + si]));
      }

      _lookGoal.set(
        this.playerPos.x - sinY * 18 + cosY * (shoulderOffset * 0.4),
        pivotY + Math.sin(this.cameraPitch) * 14,
        this.playerPos.z - cosY * 18 - sinY * (shoulderOffset * 0.4),
      );
      this.camera.lookAt(_lookGoal);
    }

    if (Math.abs(this.cameraRoll) > 0.0005) {
      this.camera.rotateZ(this.cameraRoll);
    }

    // Keep shadow frustum centered near player on hardware GPU (skipped entirely when shadows are disabled on mobile LOW)
    if (this.sunLight.castShadow && this.renderer.shadowMap.enabled) {
      const qx = Math.round(this.playerPos.x * 2) * 0.5;
      const qy = Math.round(this.playerPos.y * 2) * 0.5;
      const qz = Math.round(this.playerPos.z * 2) * 0.5;
      if (
        this.sunLight.target.position.x !== qx ||
        this.sunLight.target.position.y !== qy ||
        this.sunLight.target.position.z !== qz
      ) {
        this.sunLight.target.position.set(qx, qy, qz);
        this.sunLight.target.updateMatrixWorld();
      }
    }
  }

  // =========================================================================
  // KODA GERMAN SHEPHERD AI & ANIMATION
  // =========================================================================

  private updateKoda(dt: number): void {
    this.kodaHunger = Math.max(15, this.kodaHunger - dt * 0.14);
    if (this.kodaActionTimer > 0) {
      this.kodaActionTimer -= dt;
      if (this.kodaActionTimer <= 0 && (this.kodaState === 'pet' || this.kodaState === 'feed')) {
        this.kodaState = 'follow';
      }
    }

    if (this.activeVehicle) {
      this.kodaState = 'ride';
      _v1.copy(this.activeVehicle.kodaOffset).applyAxisAngle(_upAxis, this.activeVehicle.heading);
      this.kodaPos.copy(this.activeVehicle.root.position).add(_v1);
      this.kodaYaw = this.activeVehicle.heading;
      this.kodaRig.root.position.copy(this.kodaPos);
      this.kodaRig.root.rotation.y = this.kodaYaw;
      this.updateKodaAnimation(dt, false);
      return;
    }

    let moving = false;
    let targetX = this.playerPos.x + Math.cos(this.playerYaw) * 1.8 + Math.sin(this.playerYaw) * 1.1;
    let targetZ = this.playerPos.z - Math.sin(this.playerYaw) * 1.8 + Math.cos(this.playerYaw) * 1.1;
    let moveSpeed = 6.4;

    if (this.kodaState === 'attack' || this.kodaState === 'scout') {
      const bond = computeBondInfo(this.kodaBondXp);
      const searchR = 28 + bond.scoutRangeBonus;
      let nearestEn: EnemyActor | null = null;
      let bestD = searchR;
      for (const en of this.enemies) {
        if (en.dead || en.state === 'ko') continue;
        const d = en.pos.distanceTo(this.playerPos);
        if (d < bestD) {
          bestD = d;
          nearestEn = en;
        }
      }
      if (nearestEn) {
        targetX = nearestEn.pos.x;
        targetZ = nearestEn.pos.z;
        moveSpeed = 8.4;
        if (this.kodaState === 'attack' && this.kodaPos.distanceTo(nearestEn.pos) < 1.9) {
          if (Math.random() < dt * 1.4) {
            this.damageEnemy(nearestEn, 18 + bond.attackBonus);
            this.sound.playDogSound('bark');
          }
        }
      }
    }

    let actualSpeed = 0;
    if (this.kodaState === 'follow' || this.kodaState === 'attack' || this.kodaState === 'scout') {
      const dx = targetX - this.kodaPos.x;
      const dz = targetZ - this.kodaPos.z;
      const dist = Math.hypot(dx, dz);
      if (dist > 1.35) {
        moving = true;
        actualSpeed = Math.min(moveSpeed, dist * 3.2);
        this.kodaPos.x += (dx / dist) * actualSpeed * dt;
        this.kodaPos.z += (dz / dist) * actualSpeed * dt;
        this.kodaYaw = Math.atan2(-dx, -dz);
        this.kodaGait += actualSpeed * dt * 2.8;
      }
    }

    const kodaGroundY = resolveBridgeFloorY(
      this.kodaPos.x,
      this.kodaPos.z,
      this.kodaPos.y,
      groundHeightAt(this.kodaPos.x, this.kodaPos.z),
      this.world.bridgeDecks,
    );
    const kodaFwdX = -Math.sin(this.kodaYaw);
    const kodaFwdZ = -Math.cos(this.kodaYaw);
    const hAhead = groundHeightAt(this.kodaPos.x + kodaFwdX * 0.45, this.kodaPos.z + kodaFwdZ * 0.45);
    const hBehind = groundHeightAt(this.kodaPos.x - kodaFwdX * 0.45, this.kodaPos.z - kodaFwdZ * 0.45);
    const slopeTarget = THREE.MathUtils.clamp(Math.atan2(hAhead - hBehind, 0.9), -0.36, 0.36);
    this.kodaSlopePitch = THREE.MathUtils.damp(this.kodaSlopePitch, slopeTarget, 9, dt);
    this.kodaPos.y = Math.max(kodaGroundY, WATER_LEVEL - 0.15);
    this.kodaRig.root.position.copy(this.kodaPos);
    this.kodaRig.root.rotation.y = this.kodaYaw;
    this.kodaRig.root.rotation.x = this.kodaSlopePitch;
    this.updateKodaAnimation(dt, moving, actualSpeed);
  }

  private updateKodaAnimation(dt: number, moving: boolean, moveSpeed?: number): void {
    const kr = this.kodaRig;
    if (kr.skinnedController) {
      const resolvedSpeed =
        moveSpeed !== undefined
          ? moveSpeed
          : moving
            ? this.kodaState === 'attack' || this.kodaState === 'scout'
              ? 6.4
              : 2.8
            : 0;
      kr.skinnedController.syncLocomotionSpeed(resolvedSpeed, true);
      kr.skinnedController.update(Math.min(dt, 0.05));
      return;
    }
    // Expressive ear perk on enemy alert vs playful pet/feed tail wag & idle personality micro-emotes
    const enemyAlert = this.enemies.some(
      (e) => !e.dead && e.state !== 'ko' && e.pos.distanceTo(this.kodaPos) < 26,
    );
    const kodaCalmIdle =
      !moving &&
      !enemyAlert &&
      (this.phase === 'title' || this.kodaState === 'follow' || this.kodaState === 'sit');
    if (kodaCalmIdle) {
      this.kodaIdleTimer = Math.min(60, this.kodaIdleTimer + dt);
    } else {
      this.kodaIdleTimer = 0;
    }
    const emoteActive = this.kodaIdleTimer > 5.0;
    const emoteCycle = emoteActive ? (this.kodaIdleTimer - 5.0) % 9.0 : 0;
    const curiousTiltActive = emoteActive && emoteCycle < 3.0;
    const happyWagActive = emoteActive && emoteCycle >= 3.0 && emoteCycle < 6.0;
    const earFlickActive = emoteActive && emoteCycle >= 6.0;

    const wagSpeed =
      this.kodaState === 'pet' || this.kodaState === 'feed'
        ? 14
        : happyWagActive
          ? 10.5
          : 5.5;
    const wagAmp =
      this.kodaState === 'pet' ? 0.55 : happyWagActive ? 0.42 : 0.25;
    const wagTarget = Math.sin(this.elapsed * wagSpeed) * wagAmp;
    kr.tailPivot.rotation.y = THREE.MathUtils.damp(kr.tailPivot.rotation.y, wagTarget, 12, dt);

    const earPerk = enemyAlert || this.kodaState === 'scout' || this.kodaState === 'attack' ? -0.09 : 0.04;
    const earTwitch =
      Math.sin(this.elapsed * (enemyAlert ? 5.2 : earFlickActive ? 8.5 : 2.4)) *
      (earFlickActive ? 0.13 : 0.06);
    kr.earLeft.rotation.z = THREE.MathUtils.damp(kr.earLeft.rotation.z, 0.14 + earPerk + earTwitch, 10, dt);
    kr.earRight.rotation.z = THREE.MathUtils.damp(
      kr.earRight.rotation.z,
      -0.14 - earPerk - (earFlickActive ? earTwitch * 0.45 : earTwitch),
      10,
      dt,
    );

    let bodyY = 0.56;
    let bodyRotX = 0;
    let headRotX = 0;
    let headRotY = 0;
    let headRotZ = 0;
    let fl = 0;
    let fr = 0;
    let bl = 0;
    let br = 0;

    if (this.kodaState === 'sleep') {
      bodyY = 0.24 + Math.sin(this.elapsed * 1.4) * 0.008;
      bodyRotX = 0;
      headRotX = 0.38;
      fl = -1.2;
      fr = -1.2;
      bl = 1.2;
      br = 1.2;
    } else if (this.kodaState === 'sit' || this.kodaState === 'ride') {
      bodyY = 0.45 + Math.sin(this.elapsed * 2.1) * 0.008;
      bodyRotX = 0.34;
      headRotX = -0.22;
      headRotY = Math.sin(this.elapsed * 0.9) * 0.22;
      if (curiousTiltActive) {
        headRotZ = Math.sin((emoteCycle / 3.0) * Math.PI) * 0.24;
      }
      fl = 0;
      fr = 0;
      bl = -0.95;
      br = -0.95;
    } else {
      bodyY = 0.56 + (moving ? Math.abs(Math.sin(this.kodaGait)) * 0.05 : Math.sin(this.elapsed * 2.5) * 0.012);
      bodyRotX = this.kodaState === 'feed' ? -0.35 : 0;
      headRotX = this.kodaState === 'feed' ? -0.45 + Math.sin(this.elapsed * 8) * 0.1 : 0;
      if (curiousTiltActive && this.kodaState !== 'feed') {
        headRotY = Math.sin(this.elapsed * 1.2) * 0.18;
        headRotZ = Math.sin((emoteCycle / 3.0) * Math.PI) * 0.22;
      }
      const legA = moving ? Math.sin(this.kodaGait) * 0.62 : 0;
      fl = legA;
      fr = -legA;
      bl = -legA;
      br = legA;
    }

    kr.bodyGroup.position.y = THREE.MathUtils.damp(kr.bodyGroup.position.y, bodyY, 9, dt);
    kr.bodyGroup.rotation.x = THREE.MathUtils.damp(kr.bodyGroup.rotation.x, bodyRotX, 9, dt);
    kr.headGroup.rotation.x = THREE.MathUtils.damp(kr.headGroup.rotation.x, headRotX, 10, dt);
    kr.headGroup.rotation.y = THREE.MathUtils.damp(kr.headGroup.rotation.y, headRotY, 8, dt);
    kr.headGroup.rotation.z = THREE.MathUtils.damp(kr.headGroup.rotation.z, headRotZ, 8, dt);
    kr.frontLeftLeg.rotation.x = THREE.MathUtils.damp(kr.frontLeftLeg.rotation.x, fl, 12, dt);
    kr.frontRightLeg.rotation.x = THREE.MathUtils.damp(kr.frontRightLeg.rotation.x, fr, 12, dt);
    kr.backLeftLeg.rotation.x = THREE.MathUtils.damp(kr.backLeftLeg.rotation.x, bl, 12, dt);
    kr.backRightLeg.rotation.x = THREE.MathUtils.damp(kr.backRightLeg.rotation.x, br, 12, dt);
  }

  private updateSquad(dt: number): void {
    if (this.squadFireCooldown > 0) {
      this.squadFireCooldown = Math.max(0, this.squadFireCooldown - dt);
    }
    const sinY = Math.sin(this.playerYaw);
    const cosY = Math.cos(this.playerYaw);
    const formationOffsets: Array<[number, number]> = [
      [-2.2, 2.2],
      [2.2, 2.4],
      [0.0, 3.2],
    ];

    for (let idx = 0; idx < this.squadActors.length; idx++) {
      const sa = this.squadActors[idx];
      let moving = false;
      if (this.squadOrder === 'follow' && !this.activeVehicle) {
        const [ox, oz] = formationOffsets[idx % formationOffsets.length];
        const goalX = this.playerPos.x + cosY * ox + sinY * oz;
        const goalZ = this.playerPos.z - sinY * ox + cosY * oz;
        const dx = goalX - sa.pos.x;
        const dz = goalZ - sa.pos.z;
        const dist = Math.hypot(dx, dz);
        if (dist > 2.4 && dist < 48) {
          moving = true;
          const spd = Math.min(5.2, dist * 1.8);
          sa.pos.x += (dx / dist) * spd * dt;
          sa.pos.z += (dz / dist) * spd * dt;
          sa.pos.y = groundHeightAt(sa.pos.x, sa.pos.z);
          sa.rig.root.position.copy(sa.pos);
          sa.yaw = Math.atan2(-dx, -dz);
        }
      } else if (this.squadOrder === 'attack') {
        let nearestEn: EnemyActor | null = null;
        let bestD = 28;
        for (const en of this.enemies) {
          if (en.dead || en.state === 'ko') continue;
          const d = en.pos.distanceTo(sa.pos);
          if (d < bestD) {
            bestD = d;
            nearestEn = en;
          }
        }
        if (nearestEn) {
          const dx = nearestEn.pos.x - sa.pos.x;
          const dz = nearestEn.pos.z - sa.pos.z;
          sa.yaw = Math.atan2(-dx, -dz);
          if (bestD > 9.5) {
            moving = true;
            sa.pos.x += (dx / bestD) * 4.2 * dt;
            sa.pos.z += (dz / bestD) * 4.2 * dt;
            sa.pos.y = groundHeightAt(sa.pos.x, sa.pos.z);
            sa.rig.root.position.copy(sa.pos);
          }
          if (this.squadFireCooldown <= 0) {
            this.squadFireCooldown = 0.85;
            this.spawnTracer(
              _v1.set(sa.pos.x, sa.pos.y + 1.35, sa.pos.z),
              _v2.set(nearestEn.pos.x, nearestEn.pos.y + 1.2, nearestEn.pos.z),
              0x93c5fd,
            );
            this.damageEnemy(nearestEn, 14, false);
          }
        }
      }

      if (sa.rig.skinnedController) {
        sa.rig.skinnedController.syncLocomotionSpeed(moving ? 4.2 : 0, false);
        sa.rig.skinnedController.update(Math.min(dt, 0.05));
      } else {
        const swing = moving ? Math.sin(this.elapsed * 7.2 + idx) * 0.38 : 0;
        sa.rig.leftLeg.rotation.x = THREE.MathUtils.damp(sa.rig.leftLeg.rotation.x, swing, 10, dt);
        sa.rig.rightLeg.rotation.x = THREE.MathUtils.damp(sa.rig.rightLeg.rotation.x, -swing, 10, dt);
        sa.rig.body.position.y = 0.92 + Math.sin(this.elapsed * 2.1 + sa.pos.x) * 0.015;
        sa.rig.leftForearm.rotation.x = THREE.MathUtils.damp(sa.rig.leftForearm.rotation.x, 0.24, 8, dt);
        sa.rig.rightForearm.rotation.x = THREE.MathUtils.damp(sa.rig.rightForearm.rotation.x, 0.32, 8, dt);
      }
      // Smoothly turn toward player when close & idle + live blinking & head/eye tracking
      const dist = sa.pos.distanceTo(this.playerPos);
      if (!moving && this.squadOrder !== 'attack' && dist < 10) {
        const targetYaw = Math.atan2(-(this.playerPos.x - sa.pos.x), -(this.playerPos.z - sa.pos.z));
        sa.rig.root.rotation.y = ThroneEngine.dampAngle(sa.rig.root.rotation.y, targetYaw, 6, dt);
      } else {
        sa.rig.root.rotation.y = ThroneEngine.dampAngle(sa.rig.root.rotation.y, sa.yaw, 6, dt);
      }
      _v4.set(this.playerPos.x, this.playerPos.y + 1.62, this.playerPos.z);
      updateHumanoidFaceAndEyes(sa.rig, dt, this.elapsed, _v4);
    }
  }

  // =========================================================================
  // 3-FACTION ENEMY AI (ATTACK TOKEN POOL + VISIBLE TELEGRAPHS + KO TOPPLE)
  // =========================================================================

  private updateEnemies(dt: number): void {
    const diff = computeDifficultyParams(this.settings.difficulty);
    let activeAttackers = 0;
    let anyCombat = false;
    let bossActive = false;
    this.enemyTelegraphWarning = null;

    for (let i = 0; i < this.enemies.length; i++) {
      const en = this.enemies[i];
      if (en.dead) continue;

      if (en.isBoss && en.state !== 'ko') {
        _v4.set(this.playerPos.x, this.playerPos.y + 1.62, this.playerPos.z);
        updateHumanoidFaceAndEyes(en.rig, dt, this.elapsed, _v4);
      }

      // Crisp red emissive hit-flash across all hit meshes, decaying cleanly back to zero
      if (en.hitFlashTimer > 0) {
        en.hitFlashTimer -= dt;
        const aliveFlash = en.hitFlashTimer > 0;
        const flashHex = aliveFlash ? 0xb81d18 : 0x000000;
        for (let hi = 0; hi < en.rig.hitMeshes.length; hi++) {
          const hm = en.rig.hitMeshes[hi] as THREE.Mesh;
          const mat = hm.material as THREE.MeshStandardMaterial | undefined;
          if (mat && mat.emissive) {
            mat.emissive.setHex(flashHex);
          }
        }
        en.rig.coatMat.emissive.setHex(flashHex);
      }

      // Feature 1: Smooth 0.62s collapse-to-ground + rising translucent Soul Wisp + 5.0s ground persistence + 0.6s sink/fade despawn
      if (en.state === 'ko') {
        if (en.disposed) continue;
        en.deathElapsed += dt;
        en.koTimer = Math.max(0, ENEMY_DEATH_CONFIG.collapseDurationSec - en.deathElapsed);
        const phase = computeEnemyDeathPhase(en.deathElapsed);

        // Smooth knee buckle + torso collapse onto terrain surface + weapon drop tilt
        en.rig.root.rotation.x = THREE.MathUtils.damp(en.rig.root.rotation.x, en.collapsePitch, 8.8, dt);
        en.rig.root.rotation.z = THREE.MathUtils.damp(en.rig.root.rotation.z, en.collapseRoll, 7.5, dt);
        if (en.rig.skinnedController) {
          en.rig.skinnedController.transitionTo('death');
          en.rig.skinnedController.update(Math.min(dt, 0.05));
        } else {
          en.rig.leftArm.rotation.x = THREE.MathUtils.damp(en.rig.leftArm.rotation.x, -0.62, 8.5, dt);
          en.rig.leftArm.rotation.z = THREE.MathUtils.damp(en.rig.leftArm.rotation.z, 0.48, 8.5, dt);
          en.rig.rightArm.rotation.x = THREE.MathUtils.damp(en.rig.rightArm.rotation.x, -0.44, 8.5, dt);
          en.rig.rightArm.rotation.z = THREE.MathUtils.damp(en.rig.rightArm.rotation.z, -0.52, 8.5, dt);
          en.rig.leftLeg.rotation.x = THREE.MathUtils.damp(en.rig.leftLeg.rotation.x, 0.34, 8.5, dt);
          en.rig.rightLeg.rotation.x = THREE.MathUtils.damp(en.rig.rightLeg.rotation.x, -0.18, 8.5, dt);
          en.rig.leftShin.rotation.x = THREE.MathUtils.damp(en.rig.leftShin.rotation.x, 0.62, 8.5, dt);
          en.rig.rightShin.rotation.x = THREE.MathUtils.damp(en.rig.rightShin.rotation.x, 0.38, 8.5, dt);
          en.rig.head.rotation.x = THREE.MathUtils.damp(en.rig.head.rotation.x, -0.28, 9.5, dt);
        }

        const groundY = resolveBridgeFloorY(
          en.pos.x,
          en.pos.z,
          en.pos.y,
          groundHeightAt(en.pos.x, en.pos.z),
          this.world.bridgeDecks,
        );
        const settleLift = Math.max(0.12, (1 - phase.collapseProgress) * 0.28);
        const targetY = groundY + settleLift - phase.sinkOffsetMeters;
        en.rig.root.position.y = THREE.MathUtils.damp(en.rig.root.position.y, targetY, 10.5, dt);

        // Ground impact dust puff halfway through collapse
        if (en.deathElapsed >= 0.32 && !en.collapseImpactDone) {
          en.collapseImpactDone = true;
          _v4.set(en.pos.x, groundY + 0.16, en.pos.z);
          this.spawnBurst(_v4, 0x9b9284, 7);
        }

        // Spawn rising translucent Soul Wisp at t = 0.2s
        if (en.deathElapsed >= ENEMY_DEATH_CONFIG.soulStartSec && !en.soulSpawned) {
          en.soulSpawned = true;
          this.spawnEnemySoulWisp(en.pos);
        }

        // Smooth fade/sink over 0.6s after 5.0s ground persistence
        if (phase.bodyOpacity < 0.99) {
          en.rig.root.scale.setScalar(Math.max(0.05, 0.85 + phase.bodyOpacity * 0.15));
        }

        // Clean GPU disposal after 5.6s total (preserves shared cached template geometries, disposes per-enemy materials)
        if (phase.shouldDispose) {
          en.dead = true;
          en.disposed = true;
          en.rig.skinnedController?.dispose();
          en.rig.skinnedController = null;
          en.rig.root.visible = false;
          this.scene.remove(en.rig.root);
          this.scene.remove(en.laserLine);
          this.disposeRigOwnedResources(en.rig.root);
          if (en.laserLine.geometry && !en.laserLine.geometry.userData?.sharedCached) {
            en.laserLine.geometry.dispose();
          }
          if (en.laserLine.material && !(en.laserLine.material as THREE.Material).userData?.sharedCached) {
            (en.laserLine.material as THREE.Material).dispose();
          }
        }
        continue;
      }

      if (en.staggerTimer > 0) {
        en.staggerTimer = Math.max(0, en.staggerTimer - dt);
      }
      const staggerMoveScale = en.staggerTimer > 0 ? 0.25 : 1.0;

      const dx = this.playerPos.x - en.pos.x;
      const dz = this.playerPos.z - en.pos.z;
      const dist = Math.hypot(dx, dz);
      const detectR = (en.faction === 'obsidian_syndicate' ? 46 : 32) * diff.detectionRangeMul;

      // CPU & GPU Enhancer: throttle distant (>48m) non-boss enemy AI & animation updates to 12Hz
      if (this.settings.cpuEnhancerEnabled !== false && dist > 48 && !en.isBoss) {
        en.aiThrottleAccum += dt;
        if (en.aiThrottleAccum < 1 / 12) {
          continue;
        }
        en.aiThrottleAccum = 0;
      } else {
        en.aiThrottleAccum = 0;
      }

      if (dist < detectR) {
        anyCombat = true;
        if (en.isBoss) {
          bossActive = true;
          const hpRatio = en.hp / Math.max(1, en.maxHp);
          const nextPhase = hpRatio <= 0.3 ? 3 : hpRatio <= 0.65 ? 2 : 1;
          if (nextPhase > en.bossPhase) {
            en.bossPhase = nextPhase;
            en.strafeDir *= -1;
            en.fireCooldown = 0.55;
            this.cameraTrauma = Math.min(1, this.cameraTrauma + 0.35);
            this.sound.playUiTone('telegraph');
            this.showToast(
              nextPhase === 2
                ? 'COLONEL VANE · PHASE II: FLANK BARRAGE!'
                : 'COLONEL VANE · PHASE III: IMMORTAL FURY!',
            );
          }
        }
        en.yaw = Math.atan2(-dx, -dz);

        // Tactical cover/flank burst when taking fire (non-boss infantry)
        if (en.coverTimer > 0) {
          en.coverTimer = Math.max(0, en.coverTimer - dt);
          const flankX = (-dz / Math.max(0.1, dist)) * en.strafeDir;
          const flankZ = (dx / Math.max(0.1, dist)) * en.strafeDir;
          en.pos.x += (flankX * 4.4 - (dx / Math.max(0.1, dist)) * 1.1) * dt * staggerMoveScale;
          en.pos.z += (flankZ * 4.4 - (dz / Math.max(0.1, dist)) * 1.1) * dt * staggerMoveScale;
        } else if (en.isBoss) {
          // Distinct 3-Phase Boss Movement & Aggression
          en.stateTimer -= dt;
          if (en.stateTimer <= 0) {
            en.strafeDir *= -1;
            en.stateTimer = en.bossPhase === 3 ? 1.1 : en.bossPhase === 2 ? 1.55 : 2.1;
          }
          const perpX = (-dz / Math.max(0.1, dist)) * en.strafeDir;
          const perpZ = (dx / Math.max(0.1, dist)) * en.strafeDir;
          const strafeSpd = en.bossPhase === 3 ? 4.4 : en.bossPhase === 2 ? 3.5 : 2.3;
          const desiredMin = en.bossPhase === 3 ? 6.5 : 10.5;
          const radSpeed = dist > desiredMin + 6 ? (en.bossPhase === 3 ? 4.2 : 3.0) : dist < desiredMin ? -1.8 : 0;
          en.pos.x += ((dx / Math.max(0.1, dist)) * radSpeed + perpX * strafeSpd) * dt * staggerMoveScale;
          en.pos.z += ((dz / Math.max(0.1, dist)) * radSpeed + perpZ * strafeSpd) * dt * staggerMoveScale;
        } else if (en.faction === 'ash_marauders') {
          // Policy 1: Aggressive Rusher / Charger
          if (dist > 4.2) {
            const spd = 4.6 * staggerMoveScale;
            en.pos.x += (dx / dist) * spd * dt;
            en.pos.z += (dz / dist) * spd * dt;
          }
        } else if (en.faction === 'iron_directorate') {
          // Policy 2: Tactical Flanker (maintains mid-range 11-18m and strafes laterally)
          en.stateTimer -= dt;
          if (en.stateTimer <= 0) {
            en.strafeDir *= -1;
            en.stateTimer = 2.0 + Math.random() * 1.5;
          }
          const perpX = (-dz / Math.max(0.1, dist)) * en.strafeDir;
          const perpZ = (dx / Math.max(0.1, dist)) * en.strafeDir;
          const radSpeed = dist > 18 ? 2.8 : dist < 9 ? -2.2 : 0;
          en.pos.x += ((dx / dist) * radSpeed + perpX * 2.5) * dt * staggerMoveScale;
          en.pos.z += ((dz / dist) * radSpeed + perpZ * 2.5) * dt * staggerMoveScale;
        } else {
          // Policy 3: Obsidian Syndicate Overwatch Sniper (holds distance 22-36m, kneels to aim, backpedals if rushed)
          if (dist < 18 && en.state !== 'telegraph') {
            en.pos.x -= (dx / dist) * 2.4 * dt * staggerMoveScale;
            en.pos.z -= (dz / dist) * 2.4 * dt * staggerMoveScale;
          }
        }

        // Line-of-sight wall occlusion check before telegraphing or firing
        _v4.set(en.pos.x, en.pos.y + 1.45, en.pos.z);
        _v5.set(this.playerPos.x, this.playerPos.y + 1.25, this.playerPos.z);
        const losDist = _v4.distanceTo(_v5);
        _dir.copy(_v5).sub(_v4).divideScalar(Math.max(0.001, losDist));
        const hasLineOfSight = this.rayIntersectsWall(_v4, _dir, losDist) === null;

        // Attack Token Pool (max 3 simultaneous attackers so gunfights stay tactical & fair)
        en.fireCooldown -= dt * diff.enemyFireRateMul;
        if (!hasLineOfSight) {
          en.laserLine.visible = false;
          if (en.state === 'telegraph') {
            en.state = 'alert';
          }
        } else if (en.state === 'telegraph') {
          en.stateTimer -= dt;
          // Anchor pooled unit laser telegraph beam via transform (zero per-frame geometry buffer mutation)
          if (en.rig.muzzleFlash) {
            en.rig.muzzleFlash.getWorldPosition(_v3);
          } else {
            _v3.set(en.pos.x, en.pos.y + 1.42 - en.crouchBlend * 0.24, en.pos.z);
          }
          _v4.set(this.playerPos.x, this.playerPos.y + 1.22, this.playerPos.z);
          const beamLen = Math.max(0.1, _v3.distanceTo(_v4));
          en.laserLine.position.copy(_v3);
          en.laserLine.lookAt(_v4);
          en.laserLine.scale.set(1, 1, beamLen);
          const sharedLasers = this.ensureSharedEnemyLaserResources();
          if (en.faction === 'obsidian_syndicate') {
            en.laserLine.material = sharedLasers.sniperMat;
            sharedLasers.sniperMat.opacity = 0.78 + Math.sin(this.elapsed * 32) * 0.18;
          } else if (en.isBoss && en.bossPhase >= 3) {
            en.laserLine.material = sharedLasers.bossMat;
          } else {
            en.laserLine.material = sharedLasers.defaultMat;
          }
          en.laserLine.visible = true;
          this.enemyTelegraphWarning =
            en.faction === 'obsidian_syndicate'
              ? 'SNIPER LOCK — TAKE COVER!'
              : en.isBoss
                ? en.bossPhase === 3
                  ? 'COLONEL VANE FURY BARRAGE!'
                  : 'COLONEL VANE TARGETING!'
                : 'INCOMING HEAVY FIRE!';

          if (en.stateTimer <= 0) {
            en.laserLine.visible = false;
            en.state = 'alert';
            en.fireCooldown = en.isBoss
              ? en.bossPhase === 3
                ? 0.95
                : en.bossPhase === 2
                  ? 1.2
                  : 1.65
              : en.faction === 'obsidian_syndicate'
                ? 2.8
                : 1.7;
            this.sound.playGunshot(en.faction === 'obsidian_syndicate' ? 'sniper' : 'enemy');
            this.spawnTracer(
              _v1.copy(_v3),
              _v2.set(this.playerPos.x, this.playerPos.y + 1.2, this.playerPos.z),
              en.faction === 'obsidian_syndicate' ? 0x62ecff : en.isBoss && en.bossPhase === 3 ? 0xff2a5f : 0xff6b52,
            );
            // Hit check with fair evasion chance when sprinting/crouching
            const playerSpeed = Math.hypot(this.playerVel.x, this.playerVel.z);
            const hitChance = Math.max(0.32, 0.78 - playerSpeed * 0.045);
            if (Math.random() < hitChance) {
              const baseDmg = en.isBoss
                ? en.bossPhase === 3
                  ? 26
                  : 22
                : en.faction === 'obsidian_syndicate'
                  ? 20
                  : 12;
              this.damagePlayer(baseDmg * diff.enemyDamageMul, en.pos);
            }
          }
        } else if (en.fireCooldown <= 0 && activeAttackers < 3) {
          activeAttackers++;
          en.state = 'telegraph';
          en.stateTimer = en.isBoss
            ? en.bossPhase === 3
              ? 0.34
              : 0.45
            : en.faction === 'obsidian_syndicate'
              ? 0.7
              : 0.45;
          this.sound.playUiTone('telegraph');
        }
      } else {
        // Patrol loop around origin
        en.laserLine.visible = false;
        en.state = 'patrol';
        en.patrolAngle += dt * 0.45;
        const px = en.patrolOrigin.x + Math.cos(en.patrolAngle) * 3.5;
        const pz = en.patrolOrigin.z + Math.sin(en.patrolAngle) * 3.5;
        const pdx = px - en.pos.x;
        const pdz = pz - en.pos.z;
        en.pos.x += pdx * dt * 1.4;
        en.pos.z += pdz * dt * 1.4;
        en.yaw = Math.atan2(-pdx, -pdz);
      }

      // Resolve world wall collisions + solid bridge decks so NPCs never clip through structures or fall through bridge
      const resolvedEnemy = this.resolveWallCollision(en.pos.x, en.pos.z, 0.55, en.pos.y);
      en.pos.x = resolvedEnemy.x;
      en.pos.z = resolvedEnemy.z;
      en.pos.y = resolveBridgeFloorY(
        en.pos.x,
        en.pos.z,
        en.pos.y,
        groundHeightAt(en.pos.x, en.pos.z),
        this.world.bridgeDecks,
      );
      en.rig.root.position.copy(en.pos);
      en.rig.root.rotation.y = ThroneEngine.dampAngle(en.rig.root.rotation.y, en.yaw, 9, dt);
      en.rig.root.rotation.x = THREE.MathUtils.damp(en.rig.root.rotation.x, 0, 10, dt);
      en.rig.root.rotation.z = THREE.MathUtils.damp(en.rig.root.rotation.z, 0, 10, dt);

      // Measure actual planar velocity for physically grounded patrol walk, tactical sprint, flank strafe & crouch-to-fire
      const safeDt = Math.max(0.001, dt);
      const vx = (en.pos.x - en.prevX) / safeDt;
      const vz = (en.pos.z - en.prevZ) / safeDt;
      en.prevX = en.pos.x;
      en.prevZ = en.pos.z;

      const moveSpeed = Math.hypot(vx, vz);
      const sinY = Math.sin(en.yaw);
      const cosY = Math.cos(en.yaw);
      const fwdSpeed = vx * -sinY + vz * -cosY;
      const latSpeed = vx * cosY + vz * -sinY;

      const isSprinting = moveSpeed > 3.35 && en.state !== 'patrol';
      const isAiming = en.state === 'telegraph' || en.state === 'alert';
      const crouchTarget =
        (en.faction === 'obsidian_syndicate' && en.state === 'telegraph') ||
        (!en.isBoss && en.coverTimer > 0.25)
          ? 1
          : 0;
      en.crouchBlend = THREE.MathUtils.damp(en.crouchBlend, crouchTarget, 9, dt);

      if (moveSpeed > 0.15) {
        en.gaitPhase += dt * (2.6 + Math.min(5.5, moveSpeed) * 1.9);
      }
      const strideScale = Math.min(1, moveSpeed / 3.6);
      const walkSwing = Math.sin(en.gaitPhase) * (isSprinting ? 0.58 : 0.38) * strideScale * (1 - en.crouchBlend * 0.55);
      const kneeLiftL = Math.max(0.06, -Math.cos(en.gaitPhase) * (isSprinting ? 0.62 : 0.36) * strideScale);
      const kneeLiftR = Math.max(0.06, Math.cos(en.gaitPhase) * (isSprinting ? 0.62 : 0.36) * strideScale);
      const strafeRollLeg = Math.max(-0.22, Math.min(0.22, (latSpeed / 4.2) * 0.18));

      if (en.rig.skinnedController) {
        if (en.staggerTimer > 0) {
          en.rig.skinnedController.transitionTo('flinch');
        } else {
          en.rig.skinnedController.syncLocomotionSpeed(moveSpeed, false);
        }
        en.rig.skinnedController.update(Math.min(dt, 0.05));
        en.flinchPitch = THREE.MathUtils.damp(en.flinchPitch, 0, 9.5, dt);
        en.flinchRoll = THREE.MathUtils.damp(en.flinchRoll, 0, 9.5, dt);
        en.headStaggerPitch = THREE.MathUtils.damp(en.headStaggerPitch, 0, 8.5, dt);
        if (en.rig.hpBarGroup && en.rig.hpBarGroup.visible) {
          en.rig.hpBarGroup.lookAt(this.camera.position);
        }
        continue;
      }

      // Legs & Knees: blend walking/sprinting/flanking with crouch-to-fire kneeling stance
      const targetLeftHipX = THREE.MathUtils.lerp(walkSwing, -0.68, en.crouchBlend);
      const targetRightHipX = THREE.MathUtils.lerp(-walkSwing, 0.36, en.crouchBlend);
      const targetLeftKneeX = THREE.MathUtils.lerp(kneeLiftL, 0.92, en.crouchBlend);
      const targetRightKneeX = THREE.MathUtils.lerp(kneeLiftR, 1.08, en.crouchBlend);
      en.rig.leftLeg.rotation.x = THREE.MathUtils.damp(en.rig.leftLeg.rotation.x, targetLeftHipX, 13, dt);
      en.rig.rightLeg.rotation.x = THREE.MathUtils.damp(en.rig.rightLeg.rotation.x, targetRightHipX, 13, dt);
      en.rig.leftLeg.rotation.z = THREE.MathUtils.damp(en.rig.leftLeg.rotation.z, strafeRollLeg, 10, dt);
      en.rig.rightLeg.rotation.z = THREE.MathUtils.damp(en.rig.rightLeg.rotation.z, strafeRollLeg, 10, dt);
      en.rig.leftShin.rotation.x = THREE.MathUtils.damp(en.rig.leftShin.rotation.x, targetLeftKneeX, 13, dt);
      en.rig.rightShin.rotation.x = THREE.MathUtils.damp(en.rig.rightShin.rotation.x, targetRightKneeX, 13, dt);

      // Arms & Forearms: shoulder-aimed rifle stance vs sprint brace vs patrol carry
      const rightShoulderTarget = en.state === 'telegraph' ? 0.58 : isAiming ? 0.42 : isSprinting ? 0.24 : 0.12;
      const rightForearmTarget = en.state === 'telegraph' ? 0.62 : isAiming ? 0.44 : 0.26;
      const leftShoulderTarget =
        en.state === 'telegraph'
          ? 0.66
          : isAiming
            ? 0.48
            : isSprinting
              ? 0.34 - walkSwing * 0.45
              : 0.2 - walkSwing * 0.25;
      const leftForearmTarget = en.state === 'telegraph' ? 0.58 : isAiming ? 0.46 : 0.28;
      en.rig.rightArm.rotation.x = THREE.MathUtils.damp(en.rig.rightArm.rotation.x, rightShoulderTarget, 12, dt);
      en.rig.rightArm.rotation.z = THREE.MathUtils.damp(en.rig.rightArm.rotation.z, 0, 10, dt);
      en.rig.rightForearm.rotation.x = THREE.MathUtils.damp(en.rig.rightForearm.rotation.x, rightForearmTarget, 12, dt);
      en.rig.leftArm.rotation.x = THREE.MathUtils.damp(en.rig.leftArm.rotation.x, leftShoulderTarget, 12, dt);
      en.rig.leftArm.rotation.z = THREE.MathUtils.damp(en.rig.leftArm.rotation.z, isAiming ? -0.18 : 0, 10, dt);
      en.rig.leftForearm.rotation.x = THREE.MathUtils.damp(en.rig.leftForearm.rotation.x, leftForearmTarget, 12, dt);

      // Smoothly decay directional hit-flinch & headshot critical stagger back to 0
      en.flinchPitch = THREE.MathUtils.damp(en.flinchPitch, 0, 9.5, dt);
      en.flinchRoll = THREE.MathUtils.damp(en.flinchRoll, 0, 9.5, dt);
      en.headStaggerPitch = THREE.MathUtils.damp(en.headStaggerPitch, 0, 8.5, dt);

      // Torso height, sprint lean, flank strafe bank, and patrol head scanning
      const baseBodyY = THREE.MathUtils.lerp(0.92, 0.69, en.crouchBlend);
      const bobY = Math.abs(walkSwing) * (isSprinting ? 0.048 : 0.026);
      en.rig.body.position.y = THREE.MathUtils.damp(en.rig.body.position.y, baseBodyY + bobY, 12, dt);

      const locomotionPitch =
        (isSprinting ? -0.15 : fwdSpeed > 0.6 ? -0.05 : 0) - en.crouchBlend * 0.14;
      const locomotionRoll = Math.max(-0.14, Math.min(0.14, -(latSpeed / 4.2) * 0.12));
      en.rig.body.rotation.x = THREE.MathUtils.damp(
        en.rig.body.rotation.x,
        locomotionPitch + en.flinchPitch,
        14,
        dt,
      );
      en.rig.body.rotation.z = THREE.MathUtils.damp(
        en.rig.body.rotation.z,
        locomotionRoll + en.flinchRoll,
        14,
        dt,
      );
      en.rig.head.rotation.x = THREE.MathUtils.damp(
        en.rig.head.rotation.x,
        en.headStaggerPitch + (en.state === 'telegraph' ? 0.06 : 0),
        14,
        dt,
      );
      const patrolHeadScan = en.state === 'patrol' ? Math.sin(this.elapsed * 1.25 + en.patrolAngle) * 0.28 : 0;
      en.rig.head.rotation.y = THREE.MathUtils.damp(en.rig.head.rotation.y, patrolHeadScan, 8, dt);

      if (en.rig.hpBarGroup && en.rig.hpBarGroup.visible) {
        en.rig.hpBarGroup.lookAt(this.camera.position);
      }
    }

    // Adaptive Music Mood transitions
    if (!this.campMusicManual) {
      const nextMood: MusicMood = bossActive
        ? 'boss'
        : anyCombat
          ? 'combat'
          : this.playerPos.distanceTo(_cryptPos) < 26
            ? 'mystery'
            : 'exploration';
      this.musicMood = nextMood;
      this.sound.setMusicMood(nextMood);
    }
  }

  private updateAimAssist(dt: number): void {
    if (!this.settings.aimAssist || this.activeVehicle || this.phase !== 'playing') {
      this.aimAssistLockedTargetId = null;
      this.aimAssistLockedTargetName = null;
      this.aimAssistLockZone = 'slowdown';
      this.aimAssistSlowdownFactor = 1.0;
      return;
    }

    const diff = computeDifficultyParams(this.settings.difficulty);
    if (diff.aimAssistAngleRad <= 0) {
      this.aimAssistLockedTargetId = null;
      this.aimAssistLockedTargetName = null;
      this.aimAssistLockZone = 'slowdown';
      this.aimAssistSlowdownFactor = 1.0;
      return;
    }

    const curW = this.weapons[this.currentWeaponId];
    this.camera.getWorldPosition(_v1);
    this.camera.getWorldDirection(_dir);

    this.aimAssistCandidatesBuf.length = 0;
    for (const en of this.enemies) {
      if (en.dead || en.state === 'ko') continue;
      const aimY = en.pos.y + (en.isBoss ? 1.42 : 1.24);
      _v2.set(en.pos.x - _v1.x, aimY - _v1.y, en.pos.z - _v1.z);
      const dist = _v2.length();
      if (dist < 1.2 || dist > curW.range) continue;
      _v3.copy(_v2).divideScalar(dist);
      const occluded = this.rayIntersectsWall(_v1, _v3, dist) !== null;
      this.aimAssistCandidatesBuf.push({
        id: en.id,
        name: en.name,
        x: en.pos.x,
        y: aimY,
        z: en.pos.z,
        alive: true,
        isHostile: true,
        occluded,
      });
    }

    const lock = evaluateMagneticAimAssist({
      enabled: this.settings.aimAssist,
      isMobile: this.isMobilePlatform(),
      originX: _v1.x,
      originY: _v1.y,
      originZ: _v1.z,
      forwardX: _dir.x,
      forwardY: _dir.y,
      forwardZ: _dir.z,
      maxRange: curW.range,
      previousTargetId: this.aimAssistLockedTargetId,
      candidates: this.aimAssistCandidatesBuf,
    });

    if (!lock) {
      this.aimAssistLockedTargetId = null;
      this.aimAssistLockedTargetName = null;
      this.aimAssistLockZone = 'slowdown';
      this.aimAssistSlowdownFactor = 1.0;
      this.aimAssistSnapTimer = 0;
      return;
    }

    if (this.aimAssistLockedTargetId !== lock.id) {
      this.aimAssistSnapTimer = 0.18;
    } else if (this.aimAssistSnapTimer > 0) {
      this.aimAssistSnapTimer = Math.max(0, this.aimAssistSnapTimer - dt);
    }

    this.aimAssistLockedTargetId = lock.id;
    this.aimAssistLockedTargetName = lock.name;
    this.aimAssistLockZone = lock.zone;
    this.aimAssistSlowdownFactor = lock.slowdownFactor;

    const toX = lock.x - _v1.x;
    const toY = lock.y - _v1.y;
    const toZ = lock.z - _v1.z;
    const desiredYaw = Math.atan2(-toX, -toZ);
    const desiredPitch = Math.atan2(toY, Math.max(0.01, Math.hypot(toX, toZ)));

    // 2-Zone Magnetic Aim Assist: gentle outer cone slowdown tracking + tight 4.5° inner magnetic snap core
    const isMobile = this.isMobilePlatform();
    const activelyEngaging = this.isAdsActive || this.mouseDown || this.touchFireActive;
    const zoneScale = this.aimAssistLockZone === 'snap' ? 1.0 : 0.38;
    const baseLambda = (isMobile
      ? activelyEngaging
        ? 11.5
        : 5.2
      : activelyEngaging
        ? 7.5
        : 3.4) * zoneScale;
    const snapBoost =
      this.aimAssistLockZone === 'snap' && this.aimAssistSnapTimer > 0 && activelyEngaging
        ? 1.45
        : 1.0;
    const pullLambda = baseLambda * snapBoost;
    this.playerYaw = ThroneEngine.dampAngle(this.playerYaw, desiredYaw, pullLambda, dt);
    this.cameraPitch = THREE.MathUtils.clamp(
      THREE.MathUtils.damp(this.cameraPitch, desiredPitch, pullLambda * 0.85, dt),
      -0.82,
      0.92,
    );
  }

  private spawnWaterRipple(x: number, z: number, scale = 1.0): void {
    if (this.waterRipples.length === 0) return;
    const slot = this.waterRipples[this.waterRippleCursor];
    this.waterRippleCursor = (this.waterRippleCursor + 1) % this.waterRipples.length;
    slot.active = true;
    slot.age = 0;
    slot.maxAge = 0.95;
    slot.mesh.position.set(x, WATER_LEVEL + 0.06, z);
    slot.mesh.scale.setScalar(scale * 0.8);
    slot.mat.opacity = 0.52;
    slot.mesh.visible = true;
  }

  private updateWaterRipples(dt: number): void {
    for (let i = 0; i < this.waterRipples.length; i++) {
      const r = this.waterRipples[i];
      if (!r.active) continue;
      r.age += dt;
      if (r.age >= r.maxAge) {
        r.active = false;
        r.mesh.visible = false;
        r.mat.opacity = 0;
        continue;
      }
      const p = r.age / r.maxAge;
      r.mesh.scale.setScalar(0.85 + p * 3.8);
      r.mat.opacity = (1 - p) * 0.48;
    }
  }

  private updateGrenades(dt: number): void {
    for (let i = this.grenades.length - 1; i >= 0; i--) {
      const g = this.grenades[i];
      g.fuse -= dt;
      const gy = groundHeightAt(g.pos.x, g.pos.z) + 0.14;
      const step = stepGrenadeBallisticBounce(g.pos, g.vel, dt, gy);
      g.pos.set(step.x, step.y, step.z);
      g.vel.set(step.vx, step.vy, step.vz);
      if (step.bounced) {
        this.sound.playUiTone('click');
      }
      g.mesh.position.copy(g.pos);
      g.mesh.rotation.x += g.vel.z * dt * 1.6;
      g.mesh.rotation.z -= g.vel.x * dt * 1.6;
      if (g.fuse <= 0) {
        this.detonateExplosion(g.pos, 9.5, 145);
        this.scene.remove(g.mesh);
        this.grenades.splice(i, 1);
      }
    }
  }

  // =========================================================================
  // DOORS, COLLECTIBLES, ATMOSPHERE, WEATHER, SEASONS & WILDLIFE
  // =========================================================================

  private updateDoorsAndCollectibles(dt: number): void {
    for (const d of this.world.doors) {
      const targetAngle = d.open ? -Math.PI * 0.62 : 0;
      d.currentAngle = THREE.MathUtils.damp(d.currentAngle, targetAngle, 9, dt);
      d.pivot.rotation.y = d.currentAngle;
    }
    for (const it of this.world.intelItems) {
      if (!it.collected) {
        it.mesh.rotation.y += dt * 1.8;
        it.mesh.position.y = it.pos.y + Math.sin(this.elapsed * 2.5) * 0.12;
      }
    }
  }

  private updateInteractPrompt(): void {
    if (this.activeVehicle) {
      this.interactPrompt = {
        id: this.activeVehicle.id,
        label: `Exit ${this.activeVehicle.name}`,
        actionType: 'vehicle',
      };
      this.nearbyVehicleRepair = null;
      return;
    }

    let best: InteractPrompt | null = null;
    let bestDist = 4.6;
    this.nearbyVehicleRepair = null;

    // 1. Collectibles (Intel)
    for (const it of this.world.intelItems) {
      if (it.collected) continue;
      const d = it.pos.distanceTo(this.playerPos);
      if (d < 3.0 && d < bestDist) {
        bestDist = d;
        best = { id: it.id, label: 'Collect Classified Intel', sublabel: it.title, actionType: 'intel' };
      }
    }

    // 2. Doors
    for (const door of this.world.doors) {
      const d = door.worldPos.distanceTo(this.playerPos);
      if (d < 3.2 && d < bestDist) {
        bestDist = d;
        best = { id: door.id, label: door.open ? `Close ${door.label}` : `Open ${door.label}`, actionType: 'door' };
      }
    }

    // 3. Military Vehicles
    for (const veh of this.world.vehicles) {
      const d = veh.root.position.distanceTo(this.playerPos);
      if (d < 4.5) {
        if (veh.hp < veh.maxHp) {
          this.nearbyVehicleRepair = { id: veh.id, name: veh.name, hp: Math.round(veh.hp), maxHp: veh.maxHp };
        }
        if (d < bestDist) {
          bestDist = d;
          best = {
            id: veh.id,
            label: `Board ${veh.name}`,
            sublabel: veh.hp < veh.maxHp ? '[R] Repair Vehicle' : 'Military Transport · Koda Boards Automatically',
            actionType: 'vehicle',
          };
        }
      }
    }

    // 4. Squadmates
    for (const sa of this.squadActors) {
      const d = sa.pos.distanceTo(this.playerPos);
      if (d < 3.4 && d < bestDist) {
        const sm = this.squadState.find((s) => s.id === sa.id);
        bestDist = d;
        best = {
          id: sa.id,
          label: `Talk to ${sm?.name ?? sa.id}`,
          sublabel: `${sm?.role ?? ''} · Trust ${sm?.trust ?? 50}%`,
          actionType: 'squad',
        };
      }
    }

    // 5. Camp & World Interactables
    for (const inter of this.world.interactables) {
      const d = inter.pos.distanceTo(this.playerPos);
      if (d < inter.radius && d < bestDist) {
        bestDist = d;
        best = { id: inter.id, label: inter.label, sublabel: inter.sublabel, actionType: inter.actionType };
      }
    }

    // 6. Climbable Ladder (base to climb up, top to descend)
    for (const lad of this.world.ladderSpots) {
      const dBase = lad.base.distanceTo(this.playerPos);
      if (dBase < 2.6 && dBase < bestDist) {
        bestDist = dBase;
        best = { id: lad.id, label: 'Climb Watchtower Ladder', actionType: 'ladder' };
      } else if (Math.abs(this.playerPos.y - lad.topY) < 1.2) {
        const dTop = Math.hypot(this.playerPos.x - lad.base.x, this.playerPos.z - (lad.base.z - 0.6));
        if (dTop < 2.4 && dTop < bestDist) {
          bestDist = dTop;
          best = { id: lad.id, label: 'Descend Watchtower Ladder', actionType: 'ladder' };
        }
      }
    }

    // 7. Koda Petting prompt if very close & nothing else closer
    const kodaDist = this.kodaPos.distanceTo(this.playerPos);
    if (!best && kodaDist < 2.5) {
      best = { id: 'koda', label: 'Pet Koda (German Shepherd)', sublabel: 'Boost Bond & Morale', actionType: 'koda' };
    }

    this.interactPrompt = best;
  }

  private applySeasonPalette(): void {
    if (this.settings.season === 'winter') {
      this.world.foliageMat.color.setHex(0xc4d4de);
      this.world.shrubMat.color.setHex(0xb8c8d4);
    } else if (this.settings.season === 'spring') {
      this.world.foliageMat.color.setHex(0xbad4b0);
      this.world.shrubMat.color.setHex(0xb0d4a4);
    } else {
      this.world.foliageMat.color.setHex(0xd4c8b0);
      this.world.shrubMat.color.setHex(0xc9b898);
    }
  }

  private updateAtmosphereAndLivingWorld(dt: number): void {
    // Advance Day/Night smoothly (1 full cycle ~ 10 mins real time)
    if (this.phase === 'playing') {
      this.timeOfDay = (this.timeOfDay + dt * 0.04) % 24;
    }

    // Dynamic weather transitions
    if (this.settings.weatherOverride === 'dynamic' && this.phase === 'playing') {
      this.weatherTimer -= dt;
      if (this.weatherTimer <= 0) {
        const list: WeatherType[] = ['clear', 'fog', 'rain', 'storm'];
        this.currentWeather = list[(list.indexOf(this.currentWeather) + 1) % list.length];
        this.weatherTimer = 55;
        if (!this.isSoftwareGl && this.renderer.shadowMap.enabled) {
          this.pendingSunShadowDirty = true;
        }
      }
    }

    // Resolve active Lighting Mood Profile (GTA 6 Golden Hour default, Vibrant Day, Neon Dusk, Tactical Fog)
    const mood = LIGHTING_MOOD_CATALOG[this.settings.lightingMood] ?? LIGHTING_MOOD_CATALOG.golden_hour;
    const sunElev = THREE.MathUtils.clamp(mood.sunElevation + Math.sin(((this.timeOfDay - 6) / 24) * Math.PI * 2) * 0.06, 0.09, 0.85);
    const moodChanged = !this.atmosphereInitialized || this.lastSunUpdateMood !== this.settings.lightingMood;
    if (
      moodChanged ||
      Math.abs(this.timeOfDay - this.lastSunUpdateTimeOfDay) >= 0.025
    ) {
      const azRad = THREE.MathUtils.degToRad(mood.sunAzimuthDeg + Math.sin(this.timeOfDay * 0.18) * 14);
      const horizR = Math.cos(Math.asin(sunElev));
      this.sunLight.position.set(Math.sin(azRad) * horizR * 82, sunElev * 82, Math.cos(azRad) * horizR * 82);
      this.lastSunUpdateTimeOfDay = this.timeOfDay;
      this.lastSunUpdateMood = this.settings.lightingMood;
      if (moodChanged && !this.isSoftwareGl && this.renderer.shadowMap.enabled) {
        this.pendingSunShadowDirty = true;
      }
    }

    const dayFactor = this.settings.lightingMood === 'neon_dusk' ? 0.34 : THREE.MathUtils.clamp(0.45 + sunElev * 0.9, 0.25, 1.0);
    const duskFactor =
      this.settings.lightingMood === 'golden_hour'
        ? 0.92
        : this.settings.lightingMood === 'neon_dusk'
          ? 0.85
          : 0.12;
    const stormFactor =
      this.currentWeather === 'storm'
        ? 0.9
        : this.currentWeather === 'rain'
          ? 0.52
          : this.currentWeather === 'fog' && this.settings.lightingMood === 'tactical_fog'
            ? 0.32
            : 0.0;

    // Smoothly interpolate Sky Dome, Sun/Hemi/Rim Lighting & Fog between Lighting Moods (instant on boot frame 0)
    const moodBlend = this.atmosphereInitialized ? 1 - Math.exp(-3.6 * dt) : 1;
    this.atmosphereInitialized = true;

    this.world.skyDome.position.copy(this.camera.position);
    this.dynamicSkyDome?.update(
      this.elapsed,
      this.sunLight.position,
      this.camera.position,
      this.settings.lightingMood,
      moodBlend,
      this.currentWeather === 'storm' ? 0.92 : this.currentWeather === 'rain' ? 0.72 : 0.42,
    );
    this.volumetricFog?.update(this.elapsed, this.sunLight.position, this.playerPos);
    this.world.skyUniforms.uTime.value = this.elapsed;
    this.world.skyUniforms.uSunDir.value.copy(this.sunLight.position).normalize();
    this.world.skyUniforms.uDayFactor.value = THREE.MathUtils.lerp(this.world.skyUniforms.uDayFactor.value, dayFactor, moodBlend);
    this.world.skyUniforms.uDuskFactor.value = THREE.MathUtils.lerp(this.world.skyUniforms.uDuskFactor.value, duskFactor, moodBlend);
    this.world.skyUniforms.uStormFactor.value = THREE.MathUtils.lerp(this.world.skyUniforms.uStormFactor.value, stormFactor, moodBlend);
    _tmpColor.setHex(mood.zenithHex);
    this.world.skyUniforms.uZenithColor.value.lerp(_tmpColor, moodBlend);
    _tmpColor.setHex(mood.horizonHex);
    this.world.skyUniforms.uHorizonColor.value.lerp(_tmpColor, moodBlend);
    _tmpColor.setHex(mood.sunGlowHex);
    this.world.skyUniforms.uSunGlowColor.value.lerp(_tmpColor, moodBlend);
    _tmpColor.setHex(mood.cloudLitHex);
    this.world.skyUniforms.uCloudLitColor.value.lerp(_tmpColor, moodBlend);
    _tmpColor.setHex(mood.cloudShadowHex);
    this.world.skyUniforms.uCloudShadowColor.value.lerp(_tmpColor, moodBlend);

    this.world.waterUniforms.uTime.value = this.elapsed;
    this.world.waterUniforms.uSunDir.value.copy(this.sunLight.position).normalize();
    _tmpColor.setHex(mood.sunGlowHex);
    this.world.waterUniforms.uSunColor.value.lerp(_tmpColor, moodBlend);
    this.world.foliageUniforms.uTime.value = this.elapsed;
    this.world.foliageUniforms.uPlayerPos.value.copy(this.playerPos);
    this.world.waterNormalTex.offset.x = (this.elapsed * 0.044) % 1;
    this.world.waterNormalTex.offset.y = (this.elapsed * 0.029) % 1;

    // Gentle sunlit floating dust motes anchored around camera (GPU vertex-shader driven)
    this.dustPoints.position.set(this.camera.position.x, Math.max(0, this.camera.position.y - 2.4), this.camera.position.z);
    const dustMat = this.dustPoints.material as THREE.PointsMaterial;
    _tmpColor.setHex(mood.dustHex);
    dustMat.color.lerp(_tmpColor, moodBlend);
    dustMat.opacity = (0.28 + dayFactor * 0.28) * (1 - stormFactor * 0.65);
    this.dustTimeUniform.value = this.elapsed;

    const weatherDensityBoost =
      this.currentWeather === 'storm'
        ? 0.0042
        : this.currentWeather === 'rain'
          ? 0.0024
          : this.currentWeather === 'fog'
            ? 0.0018
            : 0;
    this.volumetricFog?.applyTierAndMood(
      this.fog,
      this.settings.graphicsQuality,
      this.settings.lightingMood,
      moodBlend,
      weatherDensityBoost * this.currentFogDensityScale,
    );
    if (this.currentWeather === 'rain' || this.currentWeather === 'storm') {
      this.fog.color.lerp(_skyStorm, 0.45 * moodBlend);
    }
    this.scene.background = this.fog.color;

    // Mood-calibrated AgX exposure clamped strictly inside [0.92, 1.08]
    const moodVisual = MOOD_VISUAL_PRESETS[this.settings.lightingMood] ?? MOOD_VISUAL_PRESETS.golden_hour;
    const targetExposure = THREE.MathUtils.clamp(moodVisual.exposure, 0.92, 1.08);
    this.renderer.toneMappingExposure = THREE.MathUtils.lerp(this.renderer.toneMappingExposure, targetExposure, moodBlend);
    this.sunLight.intensity = THREE.MathUtils.lerp(
      this.sunLight.intensity,
      mood.sunIntensity * this.currentSunIntensityBoost * (this.currentWeather === 'storm' ? 0.62 : 1.0),
      moodBlend,
    );
    _tmpColor.setHex(mood.sunLightHex);
    this.sunLight.color.lerp(_tmpColor, moodBlend);
    _tmpColor.setHex(mood.hemiSkyHex);
    this.hemiLight.color.lerp(_tmpColor, moodBlend);
    _tmpColor.setHex(mood.hemiGroundHex);
    this.hemiLight.groundColor.lerp(_tmpColor, moodBlend);
    this.hemiLight.intensity = THREE.MathUtils.lerp(
      this.hemiLight.intensity,
      mood.hemiIntensity * this.currentHemiIntensityBoost * (this.currentWeather === 'storm' ? 0.78 : 1.0),
      moodBlend,
    );
    _tmpColor.setHex(mood.rimHex);
    this.fillLight.color.lerp(_tmpColor, moodBlend);
    _tmpColor.setHex(mood.horizonHex);
    this.world.waterUniforms.uSkyColor.value.lerp(_tmpColor, moodBlend);

    // Rain Streaks & Thunderclaps
    const raining = this.currentWeather === 'rain' || this.currentWeather === 'storm';
    this.sound.setRain(raining && this.phase === 'playing');
    this.rainMesh.visible = raining;
    if (raining) {
      const cx = this.camera.position.x;
      const cz = this.camera.position.z;
      const count = 180;
      for (let i = 0; i < count; i++) {
        let rx = this.rainPositions[i * 3];
        let ry = this.rainPositions[i * 3 + 1] - dt * 26;
        let rz = this.rainPositions[i * 3 + 2];
        if (ry < 0) {
          ry = 18 + Math.random() * 6;
          rx = (Math.random() - 0.5) * 40;
          rz = (Math.random() - 0.5) * 40;
        }
        this.rainPositions[i * 3] = rx;
        this.rainPositions[i * 3 + 1] = ry;
        this.rainPositions[i * 3 + 2] = rz;
        _dummy.position.set(cx + rx, ry, cz + rz);
        _dummy.rotation.set(0.08, 0, 0.05);
        _dummy.scale.setScalar(1);
        _dummy.updateMatrix();
        this.rainMesh.setMatrixAt(i, _dummy.matrix);
      }
      this.rainMesh.instanceMatrix.needsUpdate = true;

      if (this.currentWeather === 'storm') {
        this.thunderTimer -= dt;
        if (this.thunderTimer <= 0) {
          this.thunderTimer = 10 + Math.random() * 14;
          this.sunLight.intensity = 2.0;
          this.sound.playThunder();
        }
      }
    }

    // Campfire flickering + throttled 5Hz dynamic light & selective shadow pooling
    if (this.world.campfireLight) {
      this.world.campfireLight.intensity = 5.1 + Math.sin(this.elapsed * 14) * 0.85 + Math.cos(this.elapsed * 23) * 0.45;
    }
    this.updateDynamicLightAndShadowPool(dt, false);
    this.world.campfireFlame.scale.set(
      1 + Math.sin(this.elapsed * 16) * 0.13,
      1 + Math.cos(this.elapsed * 19) * 0.2,
      1 + Math.sin(this.elapsed * 14) * 0.13,
    );
    this.world.campfireFlame.rotation.y += dt * 1.4;
    if (Math.random() < dt * 8) {
      _v1.set(
        2.8 + (Math.random() - 0.5) * 0.4,
        this.campfireGroundY + 0.5,
        -2.6 + (Math.random() - 0.5) * 0.4,
      );
      _v2.set((Math.random() - 0.5) * 0.45, 1.85 + Math.random() * 1.2, (Math.random() - 0.5) * 0.45);
      this.spawnSingleParticle(_v1, _v2, 0xffa940, 0.9, 0.72, -0.5);
    }
    if (Math.random() < dt * 3.5) {
      _v1.set(
        2.8 + (Math.random() - 0.5) * 0.35,
        this.campfireGroundY + 1.05,
        -2.6 + (Math.random() - 0.5) * 0.35,
      );
      _v2.set(0.18 + (Math.random() - 0.5) * 0.25, 0.9 + Math.random() * 0.45, (Math.random() - 0.5) * 0.25);
      this.spawnSingleParticle(_v1, _v2, 0x8d959e, 1.65, 1.5, -0.12);
    }

    // Rotate Bastion Black Radar Landmark + Alpine Terrain Mist/God-Rays + Reflective Mistfall Water + Tactical Helicopter
    this.world.radarDish.rotation.y += dt * 0.65;
    this.world.alpineTerrain?.update(
      dt,
      this.elapsed,
      this.world.skyUniforms.uSunDir.value,
      dayFactor,
      this.settings.season === 'winter',
      this.currentWeather === 'storm' ? 1.0 : this.currentWeather === 'rain' ? 0.72 : 0,
    );
    this.world.reflectiveWater?.update(
      dt,
      this.elapsed,
      this.world.waterUniforms.uSunDir.value,
      this.world.waterUniforms.uSunColor.value,
      this.world.waterUniforms.uSkyColor.value,
      this.camera.position,
      this.underwaterTint,
      this.world.waterUniforms.uDetailLevel.value,
    );
    if (this.world.tacticalHeli) {
      const heli = this.world.tacticalHeli;
      const isPilotingHeli = this.activeVehicle === heli;
      const playerHeliDist = this.playerPos.distanceTo(heli.root.position);
      const fwdIn = isPilotingHeli
        ? (this.keysHeld.has('KeyW') ? 1 : 0) - (this.keysHeld.has('KeyS') ? 1 : 0)
        : 0;
      const turnIn = isPilotingHeli
        ? (this.keysHeld.has('KeyD') ? 1 : 0) - (this.keysHeld.has('KeyA') ? 1 : 0)
        : 0;
      const enableHeliSpotlight =
        this.settings.graphics !== 'low' && this.settings.graphics !== 'medium';
      updateTacticalHelicopter(heli, dt, this.elapsed, isPilotingHeli, turnIn, fwdIn, playerHeliDist, {
        enableSpotlight: enableHeliSpotlight,
        onDownwash: (wx, wz, strength) => {
          this.world.reflectiveWater?.triggerDownwashRipple(wx, wz, strength);
        },
      });
      const proximity01 = Math.max(0, Math.min(1, 1 - playerHeliDist / 65));
      this.camera.getWorldDirection(this._tmpCamFwd);
      this.sound.setHelicopterSpatialAudio(
        this.phase === 'playing' ? proximity01 : 0,
        heli.heli.rpmNorm,
        heli.root.position,
        this.camera.position,
        this._tmpCamFwd,
      );
      if (this.phase === 'playing' && !isPilotingHeli && playerHeliDist < 12 && heli.heli.rpmNorm > 0.45) {
        this.cameraTrauma = Math.max(this.cameraTrauma, 0.08 * (1 - playerHeliDist / 12) * heli.heli.rpmNorm);
      }
      if (
        this.phase === 'playing' &&
        !this.heliRevealTriggered &&
        !isPilotingHeli &&
        this.missionIntroFlyTimer <= 0 &&
        !this.enemies.some((e) => !e.dead && (e.state === 'attack' || e.state === 'telegraph')) &&
        playerHeliDist < 26
      ) {
        this.heliRevealTriggered = true;
        this.cinematicSweepKind = 'heli_arrival';
        this.cinematicSweepLabel = 'RIDGE HELIPAD — ARMORED ASSAULT CHOPPER';
        this.missionIntroFlyDuration = 2.6;
        this.missionIntroFlyTimer = 2.6;
      }
    }

    for (const wl of this.world.wildlife) {
      wl.angle += wl.speed * dt;
      const wx = wl.orbitCenter.x + Math.cos(wl.angle) * wl.orbitRadius;
      const wz = wl.orbitCenter.z + Math.sin(wl.angle) * wl.orbitRadius;
      if (wl.type === 'bird') {
        wl.mesh.position.set(wx, wl.orbitCenter.y + Math.sin(this.elapsed * 1.2 + wl.phase) * 1.5, wz);
        wl.mesh.rotation.y = -wl.angle;
        const flap = Math.sin(this.elapsed * 8.5 + wl.phase) * 0.48;
        if (wl.wingL) wl.wingL.rotation.z = flap;
        if (wl.wingR) wl.wingR.rotation.z = -flap;
      } else {
        const wy = Math.max(WATER_LEVEL + 0.2, groundHeightAt(wx, wz));
        wl.mesh.position.set(wx, wy, wz);
        wl.mesh.rotation.y = -wl.angle;
      }
    }
  }

  private updateRandomWorldEvents(dt: number): void {
    this.worldEventTimer -= dt;
    if (this.worldEventTimer <= 0) {
      this.worldEventTimer = 65;
      const events = [
        'WORLD EVENT: Iron Directorate recon drone spotted over Mistfall River!',
        'WORLD EVENT: Supply cache air-dropped near Kravna Hollow (+50 CR Bonus)',
        'WORLD EVENT: Koda picked up a fresh Ash Marauder trail east of camp.',
      ];
      const idx = Math.floor(Math.random() * events.length);
      this.worldEventBanner = events[idx];
      this.worldEventBannerTimer = 6.0;
      if (idx === 1) this.credits += 50;
      this.sound.playUiTone('pickup');
    }
  }

  // =========================================================================
  // POOLED PARTICLE SYSTEM (ZERO GC)
  // =========================================================================

  private spawnSingleParticle(
    pos: THREE.Vector3,
    vel: THREE.Vector3,
    hex: number,
    life: number,
    scale = 1,
    gravity = 9.8,
  ): void {
    const slot = this.particles[this.particleCursor];
    this.particleCursor = (this.particleCursor + 1) % this.particles.length;
    slot.active = true;
    slot.pos.copy(pos);
    slot.vel.copy(vel);
    slot.life = life;
    slot.maxLife = life;
    slot.scale = scale;
    slot.color.setHex(hex);
    slot.gravity = gravity;
  }

  private spawnBurst(origin: THREE.Vector3, hex: number, count: number): void {
    this.atmosphereParticles?.spawnBurst(origin.x, origin.y, origin.z, hex, Math.min(12, count));
    for (let i = 0; i < count; i++) {
      _v3.set(
        (Math.random() - 0.5) * 9,
        2.5 + Math.random() * 6.5,
        (Math.random() - 0.5) * 9,
      );
      this.spawnSingleParticle(origin, _v3, hex, 0.35 + Math.random() * 0.45, 0.8 + Math.random() * 0.9, 14);
    }
  }

  private updateParticles(dt: number): void {
    let anyDirty = false;
    for (let i = 0; i < this.particles.length; i++) {
      const p = this.particles[i];
      if (!p.active) continue;
      anyDirty = true;
      p.life -= dt;
      if (p.life <= 0) {
        p.active = false;
        _dummy.position.set(0, -100, 0);
        _dummy.scale.setScalar(0.001);
        _dummy.updateMatrix();
        this.particleMesh.setMatrixAt(i, _dummy.matrix);
        continue;
      }
      p.vel.y -= p.gravity * dt;
      p.pos.addScaledVector(p.vel, dt);
      const t = p.life / p.maxLife;
      _dummy.position.copy(p.pos);
      _dummy.scale.setScalar(p.scale * t);
      _dummy.rotation.set(t * 4, t * 3, 0);
      _dummy.updateMatrix();
      this.particleMesh.setMatrixAt(i, _dummy.matrix);
      _color.copy(p.color);
      this.particleMesh.setColorAt(i, _color);
    }
    if (anyDirty) {
      this.particleMesh.instanceMatrix.needsUpdate = true;
      if (this.particleMesh.instanceColor) this.particleMesh.instanceColor.needsUpdate = true;
    }

    // Advance floating world-space damage popups cleanly
    for (let i = this.damagePopups.length - 1; i >= 0; i--) {
      const dp = this.damagePopups[i];
      dp.age += dt;
      dp.worldPos.y += dt * (dp.isCrit ? 1.05 : 0.78);
      if (dp.age >= dp.maxAge) {
        this.damagePopups.splice(i, 1);
      }
    }
  }

  // =========================================================================
  // HUD SNAPSHOT EMISSION (THROTTLED <= 10Hz)
  // =========================================================================

  private showToast(msg: string): void {
    this.toastMessage = msg;
    this.toastTimer = 3.6;
  }

  private showSubtitle(speaker: string, text: string, duration = 4.5): void {
    this.activeSubtitle = { speaker, text };
    this.subtitleTimer = duration;
  }

  private applyRestrictedZoneGuardrail(x: number, z: number): { x: number; z: number; blocked: boolean } {
    const check = checkRestrictedZoneBoundary(
      x,
      z,
      this.currentMissionId,
      Array.from(this.completedMissions),
      this.campaignCompleted,
    );

    if (check.nearWarning && check.zone && this.lockedZoneRing && this.lockedZoneRingMat) {
      const groundY = groundHeightAt(check.zone.x, check.zone.z);
      this.lockedZoneRing.visible = true;
      this.lockedZoneRing.position.set(check.zone.x, groundY + 0.35, check.zone.z);
      this.lockedZoneRing.scale.set(check.zone.radius, 1, check.zone.radius);
      this.lockedZoneRingMat.opacity =
        (check.blocked ? 0.62 : 0.32) + Math.sin(this.elapsed * 5.0) * 0.1;
      this.guideBot.setLockedZoneWarning(check.zone.name);
    } else {
      if (this.lockedZoneRing) this.lockedZoneRing.visible = false;
      this.guideBot.setLockedZoneWarning(null);
    }

    if (check.blocked && check.zone) {
      this.guideBot.onRestrictedZoneEntry(check.zone);
      return { x: check.pushX, z: check.pushZ, blocked: true };
    }
    return { x, z, blocked: false };
  }

  private emitHud(): void {
    const mission = this.getActiveMission();
    const w = this.weapons[this.currentWeaponId];
    const compass = formatCompassBearing(this.playerYaw);
    const bond = computeBondInfo(this.kodaBondXp);
    let intelFound = 0;
    for (let i = 0; i < this.world.intelItems.length; i++) {
      if (this.world.intelItems[i].collected) intelFound++;
    }
    const objDist = Math.round(
      Math.hypot(mission.targetPos.x - this.playerPos.x, mission.targetPos.z - this.playerPos.z),
    );
    let boss: EnemyActor | undefined;
    let anyCombat = false;
    for (let i = 0; i < this.enemies.length; i++) {
      const e = this.enemies[i];
      if (!e.dead && e.state !== 'ko') {
        if (e.isBoss && !boss) boss = e;
        if (e.state !== 'patrol') anyCombat = true;
      }
    }

    const minimapEntities = this.hudMinimapScratch;
    const minimapPool = this.hudMinimapPool;
    let mmCount = 0;
    const writeMinimapEntity = (
      id: string,
      x: number,
      z: number,
      type: MinimapEntity['type'],
      label?: string,
    ): void => {
      let slot = minimapPool[mmCount];
      if (!slot) {
        slot = { id, x, z, type, label };
        minimapPool[mmCount] = slot;
      } else {
        slot.id = id;
        slot.x = x;
        slot.z = z;
        slot.type = type;
        slot.label = label;
      }
      minimapEntities[mmCount] = slot;
      mmCount += 1;
    };

    writeMinimapEntity('obj', mission.targetPos.x, mission.targetPos.z, 'objective', mission.title);
    writeMinimapEntity('koda', this.kodaPos.x, this.kodaPos.z, 'koda', 'Koda');
    for (let i = 0; i < this.squadActors.length; i++) {
      const sa = this.squadActors[i];
      writeMinimapEntity(sa.id, sa.pos.x, sa.pos.z, 'squad');
    }
    for (let i = 0; i < this.world.vehicles.length; i++) {
      const v = this.world.vehicles[i];
      writeMinimapEntity(v.id, v.root.position.x, v.root.position.z, 'vehicle');
    }
    for (let i = 0; i < this.world.intelItems.length; i++) {
      const it = this.world.intelItems[i];
      if (!it.collected) writeMinimapEntity(it.id, it.pos.x, it.pos.z, 'intel');
    }
    for (let i = 0; i < this.enemies.length; i++) {
      const e = this.enemies[i];
      if (!e.dead && e.state !== 'ko') {
        writeMinimapEntity(e.id, e.pos.x, e.pos.z, e.isBoss ? 'boss' : 'enemy');
      }
    }
    minimapEntities.length = mmCount;

    for (let i = 0; i < this.hudWeaponsSummaryScratch.length; i++) {
      const entry = this.hudWeaponsSummaryScratch[i];
      const wRef = this.weapons[entry.id];
      if (wRef) {
        entry.ammo = wRef.ammoInMag;
        entry.reserve = wRef.reserveAmmo;
      }
    }

    const trScene = TRAILER_SCENES[Math.min(this.trailerSceneIdx, TRAILER_SCENES.length - 1)];
    let totalTrailerDur = 0;
    let elapsedBefore = 0;
    for (let i = 0; i < TRAILER_SCENES.length; i++) {
      const d = TRAILER_SCENES[i].duration;
      totalTrailerDur += d;
      if (i < this.trailerSceneIdx) elapsedBefore += d;
    }

    const objProg = mission.requiredIntel
      ? `${intelFound} / ${mission.requiredIntel} Intel`
      : mission.requiredKills
        ? `${Math.min(this.missionKills, mission.requiredKills)} / ${mission.requiredKills} Hostiles`
        : 'Explore';

    this.callbacks.onHudUpdate({
      phase: this.phase,
      hp: Math.round(this.hp),
      maxHp: this.maxHp,
      stamina: Math.round(this.stamina),
      lives: this.lives,
      maxLives: this.maxLives,
      cameraMode: this.cameraMode,
      posture: this.posture,
      ads: this.isAdsActive,
      weaponId: this.currentWeaponId,
      weaponName: w.name,
      weaponRole: w.role,
      ammoInMag: w.ammoInMag,
      reserveAmmo: w.reserveAmmo,
      reloading: this.reloading,
      reloadProgress: this.reloading ? 1 - Math.max(0, this.reloadTimer / w.reloadTime) : 0,
      weaponsSummary: this.hudWeaponsSummaryScratch,
      compassDeg: compass.deg,
      compassLabel: compass.label,
      playerX: Math.round(this.playerPos.x),
      playerZ: Math.round(this.playerPos.z),
      playerYaw: this.playerYaw,
      timeOfDay: this.timeOfDay,
      weather: this.currentWeather,
      season: this.settings.season,
      musicMood: this.musicMood,
      credits: this.credits,
      score: this.score,
      kills: this.totalKills,
      intelFound,
      totalIntel: this.world.intelItems.length,
      missionId: mission.id,
      missionTitle: mission.title,
      objectiveText: mission.objectiveText,
      objectiveProgress: objProg,
      objectiveDistance: objDist,
      checkpointName: this.checkpointName,
      koda: {
        name: 'KODA',
        state: this.kodaState,
        bondXp: this.kodaBondXp,
        bondLevel: bond.level,
        hunger: Math.round(this.kodaHunger),
        morale: Math.round(this.kodaMorale),
        lastReaction: this.kodaLastReaction,
      },
      squad: (() => {
        this.hudSquadScratch.length = this.squadState.length;
        for (let i = 0; i < this.squadState.length; i++) {
          const src = this.squadState[i];
          let dst = this.hudSquadScratch[i];
          if (!dst) {
            dst = { ...src };
            this.hudSquadScratch[i] = dst;
          } else {
            dst.id = src.id;
            dst.name = src.name;
            dst.callsign = src.callsign;
            dst.role = src.role;
            dst.bio = src.bio;
            dst.trust = src.trust;
            dst.recruited = src.recruited;
            dst.betrayed = src.betrayed;
            dst.personalMissionDone = src.personalMissionDone;
            dst.outfitIndex = src.outfitIndex;
          }
        }
        return this.hudSquadScratch;
      })(),
      interactPrompt: this.interactPrompt,
      vehicle: this.activeVehicle
        ? {
            active: true,
            type: this.activeVehicle.type,
            name: this.activeVehicle.name,
            hp: Math.round(this.activeVehicle.hp),
            maxHp: this.activeVehicle.maxHp,
            speedKmh: Math.round(Math.abs(this.activeVehicle.speed) * 3.6),
            altitude: Math.round(this.activeVehicle.altitude),
            passengers: ['Koda (K9)'],
            canRepair: false,
          }
        : {
            active: false,
            type: 'jeep',
            name: '',
            hp: 0,
            maxHp: 100,
            speedKmh: 0,
            altitude: 0,
            passengers: [],
            canRepair: false,
          },
      nearbyVehicleRepair: this.nearbyVehicleRepair,
      alertLevel: boss ? 'boss' : anyCombat ? 'combat' : 'clear',
      enemyTelegraphWarning: this.enemyTelegraphWarning,
      hitmarkerTimer: this.hitmarkerTimer,
      headshotMarkerTimer: this.headshotMarkerTimer,
      damageFlash: this.damageFlash,
      damageIndicatorAngle: this.damageIndicatorAngle,
      damageIndicatorTimer: this.damageIndicatorTimer,
      sprinting: this.isSprintingNow || this.touchSprintActive,
      worldEventBanner: this.worldEventBanner,
      toastMessage: this.toastMessage,
      minimapEntities,
      bossHp: boss ? Math.round(boss.hp) : 0,
      bossMaxHp: boss ? boss.maxHp : 0,
      bossName: boss ? boss.name : null,
      bossPhase: boss ? boss.bossPhase : 0,
      bossPhaseLabel: boss
        ? boss.bossPhase === 3
          ? 'PHASE III · IMMORTAL FURY'
          : boss.bossPhase === 2
            ? 'PHASE II · FLANK BARRAGE'
            : 'PHASE I · OVERWATCH'
        : null,
      activeSubtitle: this.settings.subtitlesEnabled ? this.activeSubtitle : null,
      trailerSceneIndex: this.trailerSceneIdx,
      trailerSceneTitle: trScene.title,
      trailerSceneCaption: trScene.caption,
      trailerSceneBnText: trScene.bnText,
      trailerSceneHiText: trScene.hiText,
      trailerProgress: Math.min(1, (elapsedBefore + this.trailerTimer) / Math.max(1, totalTrailerDur)),
      damagePopups: this.damagePopups
        .map((dp): DamagePopupItem | null => {
          this._projVec.copy(dp.worldPos).project(this.camera);
          if (this._projVec.z < -1 || this._projVec.z > 1) return null;
          const sx = (this._projVec.x + 1) * 0.5;
          const sy = (1 - this._projVec.y) * 0.5;
          if (sx < 0.02 || sx > 0.98 || sy < 0.04 || sy > 0.96) return null;
          return {
            id: dp.id,
            x: Math.round(sx * 1000) / 1000,
            y: Math.round(sy * 1000) / 1000,
            amount: dp.amount,
            isCrit: dp.isCrit,
            ageSec: Math.round(dp.age * 100) / 100,
            maxAgeSec: dp.maxAge,
          };
        })
        .filter((item): item is DamagePopupItem => item !== null),
      completedMissions: Array.from(this.completedMissions),
      storyFlags: Array.from(this.storyFlags),
      unlockedEndings: Array.from(this.unlockedEndings),
      campaignCompleted: this.campaignCompleted,
      newGamePlus: this.newGamePlus,
      isReplayMode: this.isMissionReplay,
      guideBot: this.guideBot.getHudState(bengaliVoice.getSnapshot()),
      aimAssistLocked: Boolean(this.settings.aimAssist && this.aimAssistLockedTargetId),
      aimAssistTargetName: this.aimAssistLockedTargetName,
      kodaPetCooldownSec: evaluateKodaPetAction(performance.now(), this.lastKodaPetMs).remainingSec,
      underwaterTint: Math.round(this.underwaterTint * 100) / 100,
      visionMode: this.visionMode,
      isSliding: this.slideTimer > 0,
      isWading: this.isWading,
      swimOxygen: Math.round(this.swimOxygen),
      kodaScoutActive: this.kodaScoutTimer > 0,
      killFeed: this.killFeed.map((kf) => ({
        id: kf.id,
        killer: kf.killer,
        victim: kf.victim,
        weapon: kf.weapon,
        isHeadshot: kf.isHeadshot,
      })),
      customWaypoint: this.customWaypoint
        ? {
            x: this.customWaypoint.x,
            z: this.customWaypoint.z,
            distance: Math.round(
              Math.hypot(this.customWaypoint.x - this.playerPos.x, this.customWaypoint.z - this.playerPos.z),
            ),
          }
        : null,
      cinematicSweepLabel: this.missionIntroFlyTimer > 0 ? this.cinematicSweepLabel : null,
      crosshairSpread: Math.round(this.crosshairSpread * 100) / 100,
      crosshairTargetEnemy: this.crosshairTargetEnemy,
      swimHolstered: this.swimHolstered,
      medkits: this.medkits,
      maxMedkits: this.maxMedkits,
      healingActive: this.healingActive,
      healProgress: this.healingActive
        ? Math.max(0, Math.min(1, 1 - this.healTimer / MEDKIT_CONFIG.healDurationSec))
        : 0,
      healFlashTimer: Math.round(this.healFlashTimer * 100) / 100,
      squadOrder: this.squadOrder,
      squadRadioBanner: this.squadRadioBanner,
      kodaScoutRemainingSec: Math.ceil(this.kodaScoutTimer),
      qaMetrics: (() => {
        const frameStats = computeQaFrameStats(this.qaFrameTimes, this.qaFrameCount);
        const vpW = this.container.clientWidth || (typeof window !== 'undefined' ? window.innerWidth : 1280);
        const vpH = this.container.clientHeight || (typeof window !== 'undefined' ? window.innerHeight : 720);
        const screenW = typeof window !== 'undefined' && window.screen ? window.screen.width : Math.round(vpW);
        const screenH = typeof window !== 'undefined' && window.screen ? window.screen.height : Math.round(vpH);
        const rawDpr = typeof window !== 'undefined' && window.devicePixelRatio ? window.devicePixelRatio : 1;
        const activePr = Math.round(this.renderer.getPixelRatio() * 100) / 100;
        const bufW = this.renderer.domElement.width || Math.round(vpW * activePr);
        const bufH = this.renderer.domElement.height || Math.round(vpH * activePr);
        const postW = this.composerRenderTarget ? this.composerRenderTarget.width : bufW;
        const postH = this.composerRenderTarget ? this.composerRenderTarget.height : bufH;
        const adaptiveLocked =
          this.settings.graphicsQuality === 'ultra' || this.settings.graphicsQuality === 'ultra_legend';
        const voiceSnap = bengaliVoice.getSnapshot();
        const activeVoiceLayer =
          voiceSnap.activeProvider === 'gemini_neural_tts'
            ? 'Direct / Server Gemini Neural'
            : voiceSnap.activeProvider === 'cached_studio_audio'
              ? 'IndexedDB Cached Neural'
              : voiceSnap.activeProvider === 'android_native_tts'
                ? 'Android Native TTS'
                : 'Browser Speech Synthesis';
        const waterDiag = this.world.reflectiveWater?.getReflectionDiagnostics();
        const renderTargetCount =
          (this.composerRenderTarget ? 1 : 0) +
          (this.composer ? 2 : 0) +
          (this.world.reflectiveWater?.usesPlanarWater ? 1 : 0) +
          (this.sunLight.shadow.map ? 1 : 0);
        const shadowCastingLights = this.sunLight.castShadow ? 1 : 0;
        const isMobileDirectFastPath =
          !this.useComposerActive && this.isMobilePlatform() && this.settings.cpuEnhancerEnabled !== false;
        const backbufferSamples = (() => {
          try {
            const gl = this.renderer.getContext();
            const attrs = gl.getContextAttributes?.();
            if (!attrs?.antialias) return 0;
            const samples = Number(gl.getParameter(gl.SAMPLES));
            return Number.isFinite(samples) && samples > 0 ? samples : 0;
          } catch {
            return 0;
          }
        })();
        const targetCfg = computeGraphicsPresetConfig(
          this.settings.graphicsQuality,
          rawDpr,
          this.isSoftwareGl,
          this.renderer ? this.renderer.capabilities.getMaxAnisotropy() : 4,
          this.maxTextureSize,
          this.isMobilePlatform(),
        );
        const targetPr = Math.round(targetCfg.pixelRatio * 100) / 100;
        return {
          fps: frameStats.fps,
          low1PctFps: frameStats.low1PctFps,
          frameTimeMs: frameStats.frameTimeMs,
          drawCalls: this.qaLastDrawCalls,
          triangles: this.qaLastTriangles,
          geometries: this.renderer.info.memory.geometries,
          textures: this.renderer.info.memory.textures,
          pixelRatio: activePr,
          targetPixelRatio: targetPr,
          devicePixelRatio: Math.round(rawDpr * 100) / 100,
          dprMultiplier: this.currentDprMultiplier,
          graphicsQuality: this.settings.graphicsQuality,
          presetLabel: GRAPHICS_PRESET_LABELS[this.settings.graphicsQuality],
          lightingMood: this.settings.lightingMood,
          viewportWidth: Math.round(vpW),
          viewportHeight: Math.round(vpH),
          screenWidth: Math.round(screenW),
          screenHeight: Math.round(screenH),
          bufferWidth: Math.round(bufW),
          bufferHeight: Math.round(bufH),
          postProcWidth: Math.round(postW),
          postProcHeight: Math.round(postH),
          rendererName: this.webglRendererName,
          maxTextureSize: this.maxTextureSize,
          adaptiveScale:
            !adaptiveLocked && this.isMobilePlatform() && !this.isSoftwareGl
              ? this.adaptiveQuality.dprScale
              : 1,
          adaptiveLocked,
          gpuMemoryNote: 'VRAM: N/A',
          renderPath: this.useComposerActive ? 'COMPOSER' : isMobileDirectFastPath ? 'DIRECT_ONE_PASS' : 'DIRECT',
          activePipeline:
            this.settings.graphicsQuality === 'ultra_legend'
              ? this.useComposerActive
                ? 'ULTRA_LEGEND_FULL'
                : 'ULTRA_LEGEND_MOBILE_FAST'
              : this.useComposerActive
                ? 'COMPOSER'
                : isMobileDirectFastPath
                  ? 'DIRECT_ONE_PASS'
                  : 'DIRECT',
          composerActive: this.useComposerActive,
          activePasses: this.useComposerActive
            ? [...this.activePassNames]
            : isMobileDirectFastPath
              ? ['DirectOnePass']
              : ['DirectForward'],
          renderTargetCount,
          reflectionUpdateCount: waterDiag?.updateCount ?? 0,
          reflectionStatus: waterDiag?.statusLabel ?? 'ENV_IBL',
          shadowCastingLights,
          shadowMapUpdates: this.shadowMapUpdateCount,
          disposalCount: this.postProcDisposalCount,
          contextState: this.webglContextState,
          renderPaused: this.isWorldRenderPaused(),
          p95FrameTimeMs: frameStats.p95FrameTimeMs,
          p99FrameTimeMs: frameStats.p99FrameTimeMs,
          longTaskCount: this.longTaskCount,
          maxLongTaskMs: this.maxLongTaskMs,
          lastInputAckMs: this.lastInputAckMs,
          animationState:
            this.phase === 'trailer'
              ? 'TRAILER'
              : this.phase === 'paused' || this.isWorldRenderPaused()
                ? 'PAUSED'
                : this.activeVehicle
                  ? 'DRIVE'
                  : this.posture === 'swimming'
                    ? 'SWIM'
                    : this.posture === 'crouching'
                      ? 'CROUCH'
                      : this.isSprintingNow || this.touchSprintActive
                        ? 'SPRINT'
                        : Math.hypot(this.playerVel.x, this.playerVel.z) > 0.35
                          ? 'WALK'
                          : 'IDLE',
          bloomActive: Boolean(this.useComposerActive && this.bloomPass?.enabled),
          msaaSamples: this.useComposerActive ? this.currentMsaaSamples : backbufferSamples,
          smaaActive: Boolean(this.useComposerActive && this.smaaPass?.enabled),
          aoActive: Boolean(this.actorContactShadows && this.actorContactShadows.count > 0),
          anisotropy: this.currentAnisotropy,
          envMapIntensity: Math.round((this.scene.environmentIntensity ?? 1) * 100) / 100,
          waterReflectionRes: this.world.reflectiveWater?.reflectionResolution ?? 0,
          waterReflectionMode: this.world.reflectiveWater?.usesPlanarWater ? 'PLANAR' : 'ENV_IBL',
          environmentSource: this.envUsesExternalHdri ? 'HDRI (.hdr/.exr)' : 'Sky.js PMREM',
          shadowMapSize: this.currentShadowMapSize,
          bloomScale: this.currentBloomScale,
          toneMapping: 'AgX',
          hardwareTier: this.hardwareTier,
          activeVoiceLayer,
        };
      })(),
    });
  }

  /**
   * Throttled 5Hz zero-allocation dynamic PointLight/SpotLight pooling + direct hitMesh
   * distance-selective shadow casting (ZERO per-frame scene-graph traverse()).
   */
  private updateDynamicLightAndShadowPool(dt = 0, forceImmediate = false): void {
    if (!forceImmediate) {
      this.dynamicLightPoolAccum += dt;
      if (this.dynamicLightPoolAccum < 0.2) return;
      this.dynamicLightPoolAccum = 0;
    } else {
      this.dynamicLightPoolAccum = 0;
    }

    const camX = this.camera.position.x;
    const camZ = this.camera.position.z;
    const enhancerOn = this.settings.cpuEnhancerEnabled !== false;
    const isMobile = this.isMobilePlatform();
    const maxActiveLights = isMobile || enhancerOn ? 1 : 2;

    this.dynamicLightCandidates[0].enabled = Boolean(this.world.campfireLight);
    this.dynamicLightCandidates[1].enabled = Boolean(this.world.cryptGlow);
    const heliSpot = this.world.tacticalHeli?.heli.searchlightSpot ?? null;
    const heliPos = this.world.tacticalHeli?.root.position;
    const heliCand = this.dynamicLightCandidates[2];
    heliCand.x = heliPos ? heliPos.x : 48;
    heliCand.z = heliPos ? heliPos.z : -64;
    heliCand.priority = this.world.tacticalHeli?.heli.flightState === 'PARKED' ? 0 : 2;
    heliCand.enabled = Boolean(heliSpot);

    const mask = selectActiveDynamicLights(this.dynamicLightCandidates, camX, camZ, maxActiveLights, 25);
    if (this.world.campfireLight) {
      this.world.campfireLight.visible = mask[0];
    }
    if (this.world.cryptGlow) {
      this.world.cryptGlow.visible = mask[1];
    }
    if (heliSpot) {
      heliSpot.visible = mask[2];
    }
    this.activeDynamicLightCount =
      (this.world.campfireLight && mask[0] ? 1 : 0) +
      (this.world.cryptGlow && mask[1] ? 1 : 0) +
      (heliSpot && mask[2] ? 1 : 0) +
      (this.tacticalFlashlight.intensity > 0.01 ? 1 : 0) +
      (this.muzzleFlashLight.intensity > 0.01 ? 1 : 0);

    // Direct hitMeshes shadow toggle (zero per-frame traverse(), preserving 2048px crisp hero/Koda/near-actor shadows)
    const shadowRadius = enhancerOn ? 24 : 28;
    const shadowRadiusSq = shadowRadius * shadowRadius;
    const setRigMeshesCastShadow = (rig: HumanoidRig, allowCast: boolean) => {
      const meshes = rig.hitMeshes;
      for (let i = 0; i < meshes.length; i++) {
        meshes[i].castShadow = allowCast;
      }
    };
    let activeCasters = 2; // Player + Koda always cast crisp shadows
    for (let i = 0; i < this.enemies.length; i++) {
      const enemy = this.enemies[i];
      const dx = enemy.pos.x - camX;
      const dz = enemy.pos.z - camZ;
      const allowCast =
        !this.isSoftwareGl &&
        !enemy.dead &&
        dx * dx + dz * dz <= shadowRadiusSq;
      setRigMeshesCastShadow(enemy.rig, allowCast);
      if (allowCast) activeCasters += 1;
    }
    for (let i = 0; i < this.squadActors.length; i++) {
      const sq = this.squadActors[i];
      const dx = sq.pos.x - camX;
      const dz = sq.pos.z - camZ;
      const allowCast =
        !this.isSoftwareGl && dx * dx + dz * dz <= shadowRadiusSq;
      setRigMeshesCastShadow(sq.rig, allowCast);
      if (allowCast) activeCasters += 1;
    }
    this.activeShadowCasterCount = activeCasters;
  }

  /**
   * Executes an immediate CPU & GPU optimization pass without lowering resolution, DPR,
   * 2048px shadows, or 16x AF — returning true live before/after draw-call & triangle telemetry.
   */
  public runCpuEnhancerOptimizationPass(): CpuEnhancerPassReport {
    const prevEnhancer = this.settings.cpuEnhancerEnabled;
    if (this.qaLastDrawCalls === 0 && !this.destroyed) {
      this.renderFrame();
    }
    let beforeDrawCalls = this.qaLastDrawCalls;
    let beforeTriangles = this.qaLastTriangles;
    const beforeStats = computeQaFrameStats(this.qaFrameTimes, this.qaFrameCount);
    const beforeFrameTimeMs = beforeStats.frameTimeMs;

    // Measure true un-enhanced baseline when Enhancer was already enabled so telemetry reports genuine saved DC/tris
    if (prevEnhancer !== false && !this.destroyed) {
      this.settings.cpuEnhancerEnabled = false;
      this.applyGraphicsRuntimePreset(true, { suppressTransitionPause: true });
      this.updateDynamicLightAndShadowPool(0, true);
      if (!this.isSoftwareGl) {
        this.renderer.shadowMap.needsUpdate = true;
      }
      this.renderFrame();
      beforeDrawCalls = Math.max(beforeDrawCalls, this.qaLastDrawCalls);
      beforeTriangles = Math.max(beforeTriangles, this.qaLastTriangles);
    }

    this.settings.cpuEnhancerEnabled = true;
    this.applyGraphicsRuntimePreset(true, { suppressTransitionPause: true });
    this.updateDynamicLightAndShadowPool(0, true);
    if (!this.isSoftwareGl) {
      this.renderer.shadowMap.needsUpdate = true;
    }
    const t0 = performance.now();
    if (!this.destroyed) {
      this.renderFrame();
    }
    const measuredPassMs = Math.max(0.1, Math.round((performance.now() - t0) * 10) / 10);
    const afterDrawCalls = this.qaLastDrawCalls;
    const afterTriangles = this.qaLastTriangles;
    const frameStats = computeQaFrameStats(this.qaFrameTimes, this.qaFrameCount);
    const isMobileDirectFastPath = !this.useComposerActive && this.isMobilePlatform();
    const renderPath: 'DIRECT' | 'DIRECT_ONE_PASS' | 'COMPOSER' = this.useComposerActive
      ? 'COMPOSER'
      : isMobileDirectFastPath
        ? 'DIRECT_ONE_PASS'
        : 'DIRECT';
    const cacheStats = getTextureCacheStats();
    return {
      beforeDrawCalls,
      afterDrawCalls,
      beforeTriangles,
      afterTriangles,
      beforeFrameTimeMs,
      frameTimeMs: frameStats.frameTimeMs > 0 ? frameStats.frameTimeMs : measuredPassMs,
      activeDynamicLights: this.activeDynamicLightCount,
      shadowCastersActive: this.activeShadowCasterCount,
      renderPath,
      textureCacheHits: cacheStats.hits,
      fullResLocked: true,
    };
  }

  public dispose(): void {
    this.destroyed = true;
    this.restoreFriendlyCameraHiddenMeshes();
    this.armorySavedState = null;
    bengaliVoice.stopAll();
    bengaliVoice.setDuckCallback(null);
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    this.frameId = 0;
    if (this.pendingPresetTransitionRafId !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(this.pendingPresetTransitionRafId);
      this.pendingPresetTransitionRafId = null;
    }
    this.presetTransitionToken += 1;
    this.clearPendingGlSync();
    if (this.pendingPreviewRenderTimer !== null) {
      window.clearTimeout(this.pendingPreviewRenderTimer);
      this.pendingPreviewRenderTimer = null;
    }
    this.resizeObserver.disconnect();
    this.longTaskObserver?.disconnect();
    this.longTaskObserver = null;
    this.unbindEvents();
    for (const g of this.grenades) {
      this.scene.remove(g.mesh);
    }
    this.grenades = [];
    if (this.grenadeGeo) {
      this.grenadeGeo.dispose();
      this.grenadeGeo = null;
    }
    if (this.grenadeMat) {
      this.grenadeMat.dispose();
      this.grenadeMat = null;
    }

    // Dispose skinned animation mixers & cancel any pending async GLB mounts before scene teardown
    this.playerRig?.skinnedController?.dispose();
    if (this.playerRig?.root) invalidateGlbGenerationToken(this.playerRig.root);
    this.kodaRig?.skinnedController?.dispose();
    if (this.kodaRig?.root) invalidateGlbGenerationToken(this.kodaRig.root);
    for (const sa of this.squadActors) {
      sa.rig.skinnedController?.dispose();
      invalidateGlbGenerationToken(sa.rig.root);
    }
    for (const en of this.enemies) {
      en.rig.skinnedController?.dispose();
      invalidateGlbGenerationToken(en.rig.root);
    }
    if (this.world.buildingAnchors) {
      for (const anchor of this.world.buildingAnchors) {
        invalidateGlbGenerationToken(anchor.group);
      }
    }
    for (const v of this.world.vehicles) {
      invalidateGlbGenerationToken(v.root);
    }

    // Dispose post-processing pipeline, environment map, and all scene geometries/materials cleanly
    this.disposePostProcessing();
    this.envMoodCache.clear();
    if (this.envMapTex) {
      this.envMapTex.dispose();
      this.envMapTex = null;
    }
    // dustSpriteTex is shared via TextureCache and retained across restarts
    this.dustSpriteTex = null;
    const disposedGeos = new Set<THREE.BufferGeometry>();
    const disposedMats = new Set<THREE.Material>();
    this.scene.traverse((obj) => {
      const meshLike = obj as THREE.Mesh;
      if (
        meshLike.geometry &&
        !meshLike.geometry.userData?.sharedCached &&
        !disposedGeos.has(meshLike.geometry)
      ) {
        disposedGeos.add(meshLike.geometry);
        meshLike.geometry.dispose();
      }
      if (meshLike.material) {
        const mats = Array.isArray(meshLike.material) ? meshLike.material : [meshLike.material];
        for (const m of mats) {
          if (m && !m.userData?.sharedCached && !disposedMats.has(m)) {
            disposedMats.add(m);
            m.dispose();
          }
        }
      }
    });
    this.sharedEnemyLaserGeo?.dispose();
    this.sharedEnemyLaserGeo = null;
    this.sharedEnemyLaserMatDefault?.dispose();
    this.sharedEnemyLaserMatDefault = null;
    this.sharedEnemyLaserMatSniper?.dispose();
    this.sharedEnemyLaserMatSniper = null;
    this.sharedEnemyLaserMatBoss?.dispose();
    this.sharedEnemyLaserMatBoss = null;
    clearEnemyModelTemplateCache();
    releaseSharedPrimitiveCacheUser();
    this.world.alpineTerrain?.dispose();
    this.world.reflectiveWater?.dispose();
    disposeHelicopter(this.world.tacticalHeli, this.scene);
    this.envMapTex = null;
    this.shadowSystem?.dispose(this.sunLight);
    this.hdriLighting?.dispose();
    this.planarReflection?.dispose();
    this.planarReflection = null;
    this.volumetricFog?.dispose();
    this.volumetricFog = null;
    this.atmosphereParticles?.dispose();
    this.atmosphereParticles = null;
    this.dynamicSkyDome?.dispose();
    this.dynamicSkyDome = null;
    this.contactShadowPool?.dispose();
    this.contactShadowPool = null;
    this.actorContactShadows = null;
    this.vfxSystem?.dispose();
    this.vfxSystem = null;
    disposeCharacterVisualEnhancerCache();
    sharedCinematicDirector.skip();
    this.texturePrewarmQueue.length = 0;
    setNetworkGameplayActive(false);
    hdAssetPipeline.dispose();
    this.sunLight.shadow.map?.dispose();
    this.sound.dispose();
    this.textures.dispose();
    this.renderer.renderLists?.dispose();
    this.renderer.dispose();
    try {
      this.renderer.forceContextLoss();
    } catch {
      // Safe fallback if WebGL context is already lost or unavailable
    }
  }

  public setQaSuppressAutosave(suppress: boolean): void {
    this.qaSuppressAutosave = Boolean(suppress);
  }

  public getCanvasElement(): HTMLCanvasElement | null {
    return this.renderer?.domElement ?? null;
  }

  public getGeminiTelemetrySnapshot(): EngineTelemetrySnapshot {
    const stats = computeQaFrameStats(this.qaFrameTimes, this.qaFrameCount);
    const isWebGL2 = Boolean(this.renderer?.capabilities?.isWebGL2);
    let activeEnemies = 0;
    for (let i = 0; i < this.enemies.length; i++) {
      if (!this.enemies[i].dead) activeEnemies++;
    }
    const zeroBox = scanSceneZeroBoxDiagnostics(this.scene);
    return {
      phase: this.phase,
      fps: stats.fps,
      frameTimeMs: stats.frameTimeMs,
      drawCalls: this.qaLastDrawCalls,
      triangles: this.qaLastTriangles,
      geometries: this.renderer?.info?.memory?.geometries ?? 0,
      textures: this.renderer?.info?.memory?.textures ?? 0,
      pixelRatio: this.renderer ? this.renderer.getPixelRatio() : 1,
      canvasWidth: this.renderer?.domElement?.width ?? 0,
      canvasHeight: this.renderer?.domElement?.height ?? 0,
      graphicsQuality: this.settings.graphicsQuality,
      useComposerActive: Boolean(this.useComposerActive),
      isSoftwareGl: Boolean(this.isSoftwareGl),
      webglVersion: this.renderer ? (isWebGL2 ? 'WebGL2' : 'WebGL1') : 'NONE',
      gpuRenderer: this.webglRendererName || 'UNKNOWN',
      gpuVendor: this.cachedGpuVendor || 'UNKNOWN',
      maxTextureSize: this.maxTextureSize,
      bootDurationMs: this.bootDurationMs,
      activeEnemiesCount: activeEnemies,
      renderPaused: this.isWorldRenderPaused(),
      webglContextLost: Boolean(this.webglContextLost),
      realGlbLoadedCount: zeroBox.realGlbLoadedCount,
      activePrimitiveBoxLeakCount: zeroBox.activePrimitiveBoxLeakCount,
      hdriMode: this.envUsesExternalHdri ? 'external-hdr' : zeroBox.hdriMode,
      pbrSetsBoundCount: zeroBox.pbrSetsBoundCount,
    };
  }

  public async runQaMovementPulse(durationMs = 450): Promise<QaControlProbeResult> {
    if (this.destroyed || this.phase !== 'playing') {
      return { passed: false, latencyMs: 0, detail: `Cannot move in phase "${this.phase}"` };
    }
    const t0 = performance.now();
    this.missionIntroFlyTimer = 0;
    const startX = this.playerPos.x;
    const startZ = this.playerPos.z;
    const startYaw = this.playerYaw;

    this.setVirtualMove(0, 1);
    this.applyLookDelta(24, 0);
    await new Promise<void>((resolve) => window.setTimeout(resolve, Math.max(120, durationMs)));
    this.setVirtualMove(0, 0);

    const deltaMeters = Math.hypot(this.playerPos.x - startX, this.playerPos.z - startZ);
    const yawDelta = Math.abs(this.playerYaw - startYaw);
    const latencyMs = Math.round((performance.now() - t0) * 10) / 10;
    const passed = deltaMeters > 0.05 && yawDelta > 0.01;
    return {
      passed,
      latencyMs,
      detail: `Moved ${deltaMeters.toFixed(2)}m | Yaw delta ${(yawDelta * (180 / Math.PI)).toFixed(1)}deg`,
    };
  }

  public runQaActionProbe(
    action: 'fire' | 'aim' | 'reload' | 'swap' | 'koda_command' | 'pause',
  ): QaControlProbeResult {
    const t0 = performance.now();
    if (this.destroyed) {
      return { passed: false, latencyMs: 0, detail: 'Engine destroyed' };
    }

    if (action === 'fire') {
      const curW = this.weapons[this.currentWeaponId];
      const beforeAmmo = curW.ammoInMag;
      this.setTouchFire(true);
      this.setTouchFire(false);
      const afterAmmo = this.weapons[this.currentWeaponId].ammoInMag;
      const fired = afterAmmo < beforeAmmo || this.weaponKick > 0.001;
      return {
        passed: fired,
        latencyMs: Math.round((performance.now() - t0) * 10) / 10,
        detail: `Ammo ${beforeAmmo}->${afterAmmo} | Kick ${this.weaponKick.toFixed(3)}`,
      };
    }

    if (action === 'aim') {
      const before = this.isAdsActive;
      this.setTouchAds(!before);
      const changed = this.isAdsActive !== before;
      this.setTouchAds(before);
      return {
        passed: changed,
        latencyMs: Math.round((performance.now() - t0) * 10) / 10,
        detail: `ADS toggled ${before} -> ${!before} -> ${this.isAdsActive}`,
      };
    }

    if (action === 'reload') {
      const curW = this.weapons[this.currentWeaponId];
      if (curW.ammoInMag >= curW.magSize && curW.ammoInMag > 1) {
        curW.ammoInMag -= 1;
      }
      this.handleReloadOrRepair();
      const started = this.reloading;
      // Clear reload lock immediately so subsequent probes aren't blocked
      this.reloading = false;
      this.reloadTimer = 0;
      return {
        passed: started,
        latencyMs: Math.round((performance.now() - t0) * 10) / 10,
        detail: started ? `Reload initiated on ${curW.name}` : 'Reload did not initiate',
      };
    }

    if (action === 'swap') {
      const prevId = this.currentWeaponId;
      const nextId: WeaponId = prevId === 'carbine' ? 'pistol' : 'carbine';
      this.selectWeapon(nextId);
      const swapped = this.currentWeaponId === nextId;
      this.selectWeapon(prevId);
      return {
        passed: swapped,
        latencyMs: Math.round((performance.now() - t0) * 10) / 10,
        detail: `Swapped ${prevId} -> ${nextId} -> ${this.currentWeaponId}`,
      };
    }

    if (action === 'koda_command') {
      const prev = this.kodaState;
      const next: KodaState = prev === 'sit' ? 'follow' : 'sit';
      this.commandKoda(next);
      const changed = this.kodaState === next;
      this.commandKoda(prev);
      return {
        passed: changed,
        latencyMs: Math.round((performance.now() - t0) * 10) / 10,
        detail: `Koda state ${prev} -> ${next} -> ${this.kodaState}`,
      };
    }

    // pause
    const wasPhase = this.phase;
    this.pauseGame();
    const pausedOk = this.phase === 'paused';
    if (wasPhase === 'playing') this.resumeGame();
    return {
      passed: pausedOk,
      latencyMs: Math.round((performance.now() - t0) * 10) / 10,
      detail: `Pause state verified (${wasPhase} -> paused -> ${this.phase})`,
    };
  }
}

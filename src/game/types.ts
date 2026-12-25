export type GamePhase =
  | 'trailer'
  | 'title'
  | 'playing'
  | 'dialogue'
  | 'paused'
  | 'gameover'
  | 'victory';

export type CameraMode = 'tps' | 'fps';
export type GraphicsPreset = 'low' | 'medium' | 'high' | 'ultra';
export type GraphicsQualityPreset = 'performance' | 'balanced' | 'high' | 'ultra' | 'ultra_legend';
export type LightingMood = 'golden_hour' | 'vibrant_day' | 'neon_dusk' | 'tactical_fog';
export type ColorblindMode = 'none' | 'protanopia' | 'deuteranopia' | 'tritanopia' | 'high_contrast';
export type DifficultyLevel = 'recruit' | 'normal' | 'veteran' | 'realistic';
export type VoiceLanguage = 'bn' | 'en' | 'hi';
export type SubtitleLanguage = 'bn' | 'en' | 'hi' | 'es' | 'fr';
export type SubtitleSize = 'small' | 'medium' | 'large';
export type VoicePriority = 'critical' | 'normal' | 'ambient';
export type VoiceEngineStatus = 'idle' | 'loading' | 'speaking' | 'queued' | 'unavailable' | 'error';
export type GuideBotStatus = 'ready' | 'speaking' | 'guidance' | 'warning' | 'muted' | 'unavailable';
export type GuideMessageKind =
  | 'briefing'
  | 'guidance'
  | 'wrong_way'
  | 'friendly_fire'
  | 'locked_zone'
  | 'zone_unlocked'
  | 'combat_tip';

export interface GuideMessage {
  id: string;
  ruleId: string;
  kind: GuideMessageKind;
  priority: VoicePriority;
  speaker: string;
  bnText: string;
  enText: string;
  clipId?: string;
  createdAt: number;
  expiresAt: number;
  pulseCompass?: boolean;
}

export interface GuideHudState {
  enabled: boolean;
  status: GuideBotStatus;
  voiceStatus: VoiceEngineStatus;
  voiceName: string | null;
  voiceAvailable: boolean;
  activeMessage: GuideMessage | null;
  compassPulseTimer: number;
  lockedZoneWarningName: string | null;
}
export type WeatherType = 'clear' | 'fog' | 'rain' | 'storm';
export type SeasonType = 'autumn' | 'winter' | 'spring';
export type MusicMood = 'exploration' | 'combat' | 'mystery' | 'emotional' | 'boss' | 'camp';
export type HudVisibility = 'full' | 'minimal' | 'immersive';
export type MobileControlPreset = 'default' | 'tactical' | 'claw';

export interface MobileHudLayoutConfig {
  joystickOffsetX: number; // px offset from ergonomic default
  joystickOffsetY: number;
  fireOffsetX: number;
  fireOffsetY: number;
  clusterOffsetX: number;
  clusterOffsetY: number;
  joystickScale: number; // 0.75..1.35
  fireScale: number; // 0.75..1.35
  clusterScale: number; // 0.75..1.35
}

export type WeaponId = 'carbine' | 'pistol' | 'sniper' | 'grenade';
export type OutfitId = 'shadow_recon' | 'alpine_ghost' | 'obsidian_ranger' | 'crimson_vanguard';
export type WeaponSkinId = 'matte_carbon' | 'desert_sand' | 'arctic_digital' | 'burnished_gold';
export type AccessoryId = 'bone_respirator' | 'nvg_visor' | 'tactical_hood' | 'immortal_crest';
export type VehicleType = 'jeep' | 'truck' | 'boat' | 'helicopter';
export type EnemyFaction = 'iron_directorate' | 'ash_marauders' | 'obsidian_syndicate';
export type SquadmateId = 'mira' | 'viper' | 'viktor';
export type KodaState = 'follow' | 'sit' | 'sleep' | 'scout' | 'attack' | 'ride' | 'pet' | 'feed';
export type EndingId = 'good' | 'bad' | 'alternative' | 'secret';
export type PlayerPosture = 'standing' | 'crouching' | 'swimming' | 'climbing' | 'sitting' | 'sleeping' | 'driving';

export interface QaTelemetrySnapshot {
  fps: number;
  low1PctFps: number;
  frameTimeMs: number;
  drawCalls: number;
  triangles: number;
  geometries: number;
  textures: number;
  pixelRatio: number;
  targetPixelRatio?: number;
  devicePixelRatio?: number;
  graphicsQuality: GraphicsQualityPreset;
  presetLabel?: string;
  lightingMood: LightingMood;
  viewportWidth: number;
  viewportHeight: number;
  screenWidth?: number;
  screenHeight?: number;
  bufferWidth?: number;
  bufferHeight?: number;
  postProcWidth?: number;
  postProcHeight?: number;
  rendererName: string;
  maxTextureSize: number;
  adaptiveScale: number;
  adaptiveLocked?: boolean;
  gpuMemoryNote: string;
  renderPath: 'DIRECT' | 'DIRECT_ONE_PASS' | 'COMPOSER';
  activePipeline?:
    | 'ULTRA_LEGEND_FULL'
    | 'ULTRA_LEGEND_MOBILE_FAST'
    | 'COMPOSER'
    | 'DIRECT_ONE_PASS'
    | 'DIRECT';
  bloomActive: boolean;
  msaaSamples?: number;
  smaaActive?: boolean;
  aoActive?: boolean;
  anisotropy?: number;
  envMapIntensity?: number;
  waterReflectionRes?: number;
  waterReflectionMode?: 'PLANAR' | 'ENV_IBL';
  environmentSource?: string;
  shadowMapSize?: number;
  bloomScale?: number;
  toneMapping?: string;
  hardwareTier?: string;
  activeVoiceLayer?: string;
  dprMultiplier?: number;
  composerActive?: boolean;
  activePasses?: string[];
  renderTargetCount?: number;
  reflectionUpdateCount?: number;
  reflectionStatus?: string;
  shadowCastingLights?: number;
  shadowMapUpdates?: number;
  disposalCount?: number;
  contextState?: 'ok' | 'lost' | 'restoring' | 'failed';
  renderPaused?: boolean;
  p95FrameTimeMs?: number;
  p99FrameTimeMs?: number;
  longTaskCount?: number;
  maxLongTaskMs?: number;
  lastInputAckMs?: number;
  animationState?: string;
}

export type VoiceGender = 'male' | 'female';
export type VoiceNarrationStyle = 'cinematic_enhanced' | 'fast_tactical';
export type VoiceLocale = 'bn-IN' | 'bn-BD' | 'en-US' | 'hi-IN';
export type VoiceProfileId = 'ref_male_bn' | 'ref_female_bn';
export type VoiceProviderId =
  | 'gemini_neural_tts'
  | 'cached_studio_audio'
  | 'android_native_tts'
  | 'web_speech'
  | 'subtitle_only';
export type VoiceRuntimeEngineStatus =
  | 'neural-live'
  | 'neural-cached'
  | 'android-offline'
  | 'web-offline'
  | 'idle';
export type VoiceEngineErrorCode =
  | 'none'
  | 'missing-api-key'
  | 'invalid-api-key'
  | 'quota-exceeded'
  | 'network-unavailable'
  | 'audio-unavailable'
  | 'bengali-voice-unavailable'
  | 'indexeddb-unavailable'
  | 'decoding-failed'
  | 'playback-failed'
  | 'aborted';
export type VoiceLiveStatusLabel =
  | 'IDLE'
  | 'SYNTHESIZING...'
  | 'PLAYING (NEURAL)'
  | 'PLAYING (CACHED)'
  | 'PLAYING (OFFLINE FALLBACK)'
  | 'VOICE UNAVAILABLE'
  | 'QUOTA EXCEEDED'
  | 'NETWORK ERROR'
  | 'PLAYBACK ERROR';

export interface GameSettings {
  graphics: GraphicsPreset;
  graphicsQuality: GraphicsQualityPreset;
  lightingMood: LightingMood;
  cinematicEffects: boolean;
  colorblindMode: ColorblindMode;
  showQaOverlay: boolean;
  difficulty: DifficultyLevel;
  aimAssist: boolean;
  autoHeal: boolean;
  objectiveMarkers: boolean;
  voiceLanguage: VoiceLanguage;
  voiceLocale?: VoiceLocale;
  voiceProfileId?: VoiceProfileId;
  voiceStyleLock?: boolean;
  voiceRate?: number;
  useNeuralEngine?: boolean;
  subtitleLanguage: SubtitleLanguage;
  subtitleLanguageLocked?: boolean;
  bengaliVoiceEnabled: boolean;
  voiceGender?: VoiceGender;
  voiceNarrationStyle?: VoiceNarrationStyle;
  voiceAutoDuck?: boolean;
  guideBotEnabled: boolean;
  preferredVoiceURI?: string;
  subtitlesEnabled: boolean;
  subtitleSize: SubtitleSize;
  subtitleBgOpacity: number;
  masterVolume: number;
  musicVolume: number;
  sfxVolume: number;
  voiceVolume: number;
  ambienceVolume: number;
  muted: boolean;
  musicPaused?: boolean;
  cameraSensitivity: number;
  fpsSensitivity: number;
  tpsSensitivity: number;
  gyroEnabled: boolean;
  leftHanded: boolean;
  mobileControlsEnabled: boolean;
  mobileControlPreset: MobileControlPreset;
  mobileButtonScale: number;
  mobileButtonOpacity: number;
  hudVisibility: HudVisibility;
  season: SeasonType;
  weatherOverride: WeatherType | 'dynamic';
  campTrackIndex: number;
  skipLogoIntro?: boolean;
  hudLayout?: MobileHudLayoutConfig;
  autoBestSettings?: boolean;
  autoBestVersionApplied?: number;
  cpuEnhancerEnabled?: boolean;
}

export interface CustomizationState {
  outfitId: OutfitId;
  weaponSkinId: WeaponSkinId;
  accessoryId: AccessoryId;
  unlockedOutfits: OutfitId[];
  unlockedSkins: WeaponSkinId[];
  unlockedAccessories: AccessoryId[];
  squadOutfits: Record<SquadmateId, number>;
  activePresetIndex: number;
  presets: Array<{
    name: string;
    outfitId: OutfitId;
    weaponSkinId: WeaponSkinId;
    accessoryId: AccessoryId;
  }>;
}

export interface SquadMemberState {
  id: SquadmateId;
  name: string;
  callsign: string;
  role: string;
  bio: string;
  trust: number; // 0 to 100
  recruited: boolean;
  betrayed: boolean;
  personalMissionDone: boolean;
  outfitIndex: number;
}

export interface KodaCompanionState {
  name: string;
  state: KodaState;
  bondXp: number;
  bondLevel: number;
  hunger: number; // 0 to 100 (100 = full)
  morale: number; // 0 to 100
  lastReaction: string;
}

export interface WeaponRuntime {
  id: WeaponId;
  name: string;
  role: string;
  magSize: number;
  ammoInMag: number;
  reserveAmmo: number;
  damage: number;
  fireRate: number; // shots per sec
  range: number;
  reloadTime: number;
  recoil: number;
  spread: number;
}

export interface DialogueChoice {
  id: string;
  text: string;
  translations?: Partial<Record<SubtitleLanguage, string>>;
  tone: 'trust' | 'ruthless' | 'tactical' | 'secret';
  trustDelta?: Partial<Record<SquadmateId, number>>;
  bondDelta?: number;
  flag?: string;
  nextNodeId?: string;
  consequenceNote: string;
}

export interface DialogueNode {
  id: string;
  speaker: string;
  speakerId: SquadmateId | 'protagonist' | 'koda' | 'vane' | 'radio';
  speakerRole: string;
  text: string;
  translations?: Partial<Record<SubtitleLanguage, string>>;
  emotion: 'calm' | 'tense' | 'emotional' | 'betrayal' | 'urgent';
  nextNodeId?: string;
  choices?: DialogueChoice[];
  onCompleteEvent?: string;
}

export interface DialogueHistoryEntry {
  speaker: string;
  text: string;
  choiceMade?: string;
  timestamp: string;
}

export interface MissionDef {
  id: string;
  number: number;
  category: 'main' | 'side' | 'exploration' | 'hidden' | 'challenge';
  title: string;
  subtitle: string;
  description: string;
  objectiveText: string;
  targetPos: { x: number; z: number };
  rewardCredits: number;
  unlocksOutfit?: OutfitId;
  unlocksSkin?: WeaponSkinId;
  weather?: WeatherType;
  timeOfDay?: number; // 0..24
  dialogueOnStart?: string;
  dialogueOnComplete?: string;
  requiredKills?: number;
  requiredIntel?: number;
  bossMission?: boolean;
}

export interface WorldLandmark {
  id: string;
  name: string;
  type: 'camp' | 'village' | 'outpost' | 'industrial' | 'river' | 'crypt' | 'helipad';
  x: number;
  z: number;
  color: string;
}

export interface MinimapEntity {
  id: string;
  x: number;
  z: number;
  type: 'enemy' | 'boss' | 'squad' | 'koda' | 'vehicle' | 'intel' | 'objective';
  label?: string;
}

export interface InteractPrompt {
  id: string;
  label: string;
  sublabel?: string;
  actionType:
    | 'door'
    | 'vehicle'
    | 'koda'
    | 'squad'
    | 'camp_fire'
    | 'camp_bed'
    | 'camp_radio'
    | 'camp_crate'
    | 'intel'
    | 'ladder'
    | 'supply';
}

export interface VehicleHudState {
  active: boolean;
  type: VehicleType;
  name: string;
  hp: number;
  maxHp: number;
  speedKmh: number;
  altitude: number;
  passengers: string[];
  canRepair: boolean;
}

export interface DamagePopupItem {
  id: number;
  x: number; // normalized 0..1 screen X
  y: number; // normalized 0..1 screen Y
  amount: number;
  isCrit: boolean;
  ageSec: number;
  maxAgeSec: number;
}

export interface HudSnapshot {
  phase: GamePhase;
  hp: number;
  maxHp: number;
  stamina: number;
  lives: number;
  maxLives: number;
  cameraMode: CameraMode;
  posture: PlayerPosture;
  ads: boolean;
  weaponId: WeaponId;
  weaponName: string;
  weaponRole: string;
  ammoInMag: number;
  reserveAmmo: number;
  reloading: boolean;
  reloadProgress: number;
  weaponsSummary: Array<{ id: WeaponId; name: string; ammo: number; reserve: number }>;
  compassDeg: number;
  compassLabel: string;
  playerX: number;
  playerZ: number;
  playerYaw: number;
  timeOfDay: number; // 0..24
  weather: WeatherType;
  season: SeasonType;
  musicMood: MusicMood;
  credits: number;
  score: number;
  kills: number;
  intelFound: number;
  totalIntel: number;
  missionId: string;
  missionTitle: string;
  objectiveText: string;
  objectiveProgress: string;
  objectiveDistance: number;
  checkpointName: string;
  koda: KodaCompanionState;
  squad: SquadMemberState[];
  interactPrompt: InteractPrompt | null;
  vehicle: VehicleHudState;
  nearbyVehicleRepair: { id: string; name: string; hp: number; maxHp: number } | null;
  alertLevel: 'clear' | 'suspicious' | 'combat' | 'boss';
  enemyTelegraphWarning: string | null;
  hitmarkerTimer: number;
  headshotMarkerTimer: number;
  damageFlash: number;
  damageIndicatorAngle: number; // radians relative to player forward (0 = front, PI = behind)
  damageIndicatorTimer: number;
  sprinting: boolean;
  worldEventBanner: string | null;
  toastMessage: string | null;
  minimapEntities: MinimapEntity[];
  bossHp: number;
  bossMaxHp: number;
  bossName: string | null;
  bossPhase: number;
  bossPhaseLabel: string | null;
  activeSubtitle: { speaker: string; text: string } | null;
  trailerSceneIndex: number;
  trailerSceneTitle: string;
  trailerSceneCaption: string;
  trailerSceneBnText: string;
  trailerSceneHiText?: string;
  trailerProgress: number;
  damagePopups?: DamagePopupItem[];
  completedMissions: string[];
  storyFlags: string[];
  unlockedEndings: EndingId[];
  campaignCompleted: boolean;
  newGamePlus: boolean;
  isReplayMode?: boolean;
  aimAssistLocked?: boolean;
  aimAssistTargetName?: string | null;
  kodaPetCooldownSec?: number;
  underwaterTint?: number;
  visionMode?: 'off' | 'flashlight' | 'nvg';
  isSliding?: boolean;
  isWading?: boolean;
  swimOxygen?: number;
  kodaScoutActive?: boolean;
  killFeed?: Array<{ id: string; killer: string; victim: string; weapon: string; isHeadshot: boolean }>;
  customWaypoint?: { x: number; z: number; distance: number } | null;
  cinematicSweepLabel?: string | null;
  crosshairSpread?: number;
  crosshairTargetEnemy?: boolean;
  swimHolstered?: boolean;
  medkits?: number;
  maxMedkits?: number;
  healingActive?: boolean;
  healProgress?: number;
  healFlashTimer?: number;
  squadOrder?: 'follow' | 'hold' | 'attack';
  squadRadioBanner?: { speaker: string; text: string } | null;
  kodaScoutRemainingSec?: number;
  guideBot: GuideHudState;
  qaMetrics: QaTelemetrySnapshot;
}

export interface SaveSlotData {
  schemaVersion?: number;
  slotId: string; // 'autosave' | 'slot1' | 'slot2' | 'slot3'
  savedAt: string;
  missionId: string;
  missionTitle: string;
  checkpointName: string;
  playerX: number;
  playerZ: number;
  hp: number;
  lives: number;
  credits: number;
  score: number;
  kills: number;
  intelIds: string[];
  completedMissions: string[];
  storyFlags: string[];
  dialogueChoices: Record<string, string>;
  squadTrust: Record<SquadmateId, number>;
  squadRecruited: Record<SquadmateId, boolean>;
  kodaBondXp: number;
  kodaHunger: number;
  customization: CustomizationState;
  unlockedEndings: EndingId[];
  campaignCompleted: boolean;
  newGamePlus: boolean;
  timeOfDay: number;
}

export interface RunSummary {
  victory: boolean;
  endingId?: EndingId;
  endingTitle?: string;
  endingEpilogue?: string;
  missionTitle: string;
  kills: number;
  score: number;
  intelFound: number;
  totalIntel: number;
  kodaBondLevel: number;
  avgSquadTrust: number;
  livesRemaining: number;
  creditsEarned: number;
}

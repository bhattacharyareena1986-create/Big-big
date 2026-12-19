import {
  AccessoryId,
  ColorblindMode,
  CustomizationState,
  DialogueNode,
  EndingId,
  GameSettings,
  LightingMood,
  MissionDef,
  MobileHudLayoutConfig,
  OutfitId,
  SquadMemberState,
  SubtitleLanguage,
  WeaponId,
  WeaponRuntime,
  WeaponSkinId,
  WorldLandmark,
} from './types';

export const DEFAULT_HUD_LAYOUT: MobileHudLayoutConfig = {
  joystickOffsetX: 0,
  joystickOffsetY: 0,
  fireOffsetX: 0,
  fireOffsetY: 0,
  clusterOffsetX: 0,
  clusterOffsetY: 0,
  joystickScale: 1.0,
  fireScale: 1.0,
  clusterScale: 1.0,
};

export const DEFAULT_SETTINGS: GameSettings = {
  graphics: 'high',
  graphicsQuality: 'high',
  lightingMood: 'golden_hour',
  cinematicEffects: true,
  colorblindMode: 'none',
  showQaOverlay: false,
  difficulty: 'normal',
  aimAssist: true,
  autoHeal: true,
  objectiveMarkers: true,
  voiceLanguage: 'bn',
  voiceLocale: 'bn-IN',
  voiceProfileId: 'ref_male_bn',
  voiceStyleLock: true,
  voiceRate: 1.0,
  useNeuralEngine: true,
  subtitleLanguage: 'bn',
  bengaliVoiceEnabled: true,
  voiceGender: 'male',
  voiceNarrationStyle: 'cinematic_enhanced',
  voiceAutoDuck: true,
  guideBotEnabled: true,
  subtitlesEnabled: true,
  subtitleSize: 'medium',
  subtitleBgOpacity: 0.9,
  masterVolume: 0.75,
  musicVolume: 0.55,
  sfxVolume: 0.85,
  voiceVolume: 0.95,
  ambienceVolume: 0.75,
  muted: false,
  musicPaused: false,
  cameraSensitivity: 1.0,
  fpsSensitivity: 1.0,
  tpsSensitivity: 1.0,
  gyroEnabled: false,
  leftHanded: false,
  mobileControlsEnabled: false,
  mobileControlPreset: 'default',
  mobileButtonScale: 1.0,
  mobileButtonOpacity: 0.88,
  hudVisibility: 'full',
  season: 'autumn',
  weatherOverride: 'dynamic',
  campTrackIndex: 0,
  skipLogoIntro: false,
  autoBestSettings: false,
  autoBestVersionApplied: 0,
  cpuEnhancerEnabled: true,
  hudLayout: { ...DEFAULT_HUD_LAYOUT },
};

export const DEFAULT_CUSTOMIZATION: CustomizationState = {
  outfitId: 'shadow_recon',
  weaponSkinId: 'matte_carbon',
  accessoryId: 'bone_respirator',
  unlockedOutfits: ['shadow_recon', 'alpine_ghost'],
  unlockedSkins: ['matte_carbon', 'desert_sand'],
  unlockedAccessories: ['bone_respirator', 'tactical_hood'],
  squadOutfits: { mira: 0, viper: 0, viktor: 0 },
  activePresetIndex: 0,
  presets: [
    {
      name: 'Preset 1 · Ash Recon',
      outfitId: 'shadow_recon',
      weaponSkinId: 'matte_carbon',
      accessoryId: 'bone_respirator',
    },
    {
      name: 'Preset 2 · Ridge Ghost',
      outfitId: 'alpine_ghost',
      weaponSkinId: 'desert_sand',
      accessoryId: 'tactical_hood',
    },
    {
      name: 'Preset 3 · Nightstalker',
      outfitId: 'shadow_recon',
      weaponSkinId: 'desert_sand',
      accessoryId: 'bone_respirator',
    },
  ],
};

export const OUTFIT_CATALOG: Array<{
  id: OutfitId;
  name: string;
  desc: string;
  cost: number;
  coatColor: number;
  armorColor: number;
  accentColor: number;
  maskColor: number;
}> = [
  {
    id: 'shadow_recon',
    name: 'Shadow Recon Parka',
    desc: 'Weatherproof charcoal stealth cloak with carved bone-ivory respirator mask.',
    cost: 0,
    coatColor: 0x1e242b,
    armorColor: 0x2a3038,
    accentColor: 0xc99a3b,
    maskColor: 0xd8d1c2,
  },
  {
    id: 'alpine_ghost',
    name: 'Alpine Frost Shroud',
    desc: 'High-altitude snow camo fatigues with slate composite chest plating.',
    cost: 0,
    coatColor: 0x7b8691,
    armorColor: 0x3a444e,
    accentColor: 0x8cc3d4,
    maskColor: 0xe8e6df,
  },
  {
    id: 'obsidian_ranger',
    name: 'Obsidian Nightstalker',
    desc: 'Black-ops matte carbon weave built for silent mountain infiltration.',
    cost: 350,
    coatColor: 0x111418,
    armorColor: 0x1e2228,
    accentColor: 0xd89b3c,
    maskColor: 0xc8bfa8,
  },
  {
    id: 'crimson_vanguard',
    name: 'Immortal Sovereign Plate',
    desc: 'Legendary Unit Immortal heavy tactical shroud with burnished gold trim.',
    cost: 650,
    coatColor: 0x26181a,
    armorColor: 0x3b2224,
    accentColor: 0xe3b14d,
    maskColor: 0xf0e4c8,
  },
];

export const WEAPON_SKIN_CATALOG: Array<{
  id: WeaponSkinId;
  name: string;
  cost: number;
  bodyColor: number;
  accentColor: number;
  metalness: number;
}> = [
  { id: 'matte_carbon', name: 'Matte Carbon', cost: 0, bodyColor: 0x1e2227, accentColor: 0x4b535c, metalness: 0.65 },
  { id: 'desert_sand', name: 'Kravna Sand', cost: 0, bodyColor: 0x7b6a50, accentColor: 0x36312a, metalness: 0.35 },
  { id: 'arctic_digital', name: 'Arctic Digital', cost: 250, bodyColor: 0x9aa6b2, accentColor: 0x2d3842, metalness: 0.45 },
  { id: 'burnished_gold', name: 'Immortal Gold', cost: 500, bodyColor: 0x201d19, accentColor: 0xd4a445, metalness: 0.88 },
];

export const ACCESSORY_CATALOG: Array<{
  id: AccessoryId;
  name: string;
  desc: string;
  cost: number;
}> = [
  { id: 'bone_respirator', name: 'Carved Bone Respirator', desc: 'Signature half-skull tactical filter mask.', cost: 0 },
  { id: 'tactical_hood', name: 'Storm Recon Hood & Scarf', desc: 'Reinforced deep cowl for forest camouflage.', cost: 0 },
  { id: 'nvg_visor', name: 'Amber Optics Visor', desc: 'Low-light tactical rangefinder goggles.', cost: 200 },
  { id: 'immortal_crest', name: 'Immortal Crown Plate', desc: 'Engraved titanium brow crest of Unit Immortal.', cost: 450 },
];

export const ATTACHED_ASSETS = {
  weaponsSheet:
    'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" id="asset-1796789411297"><rect width="256" height="256" fill="%23080b0e"/><rect x="8" y="8" width="240" height="240" fill="none" stroke="%23facc15" stroke-width="2"/><path d="M40 128h176M80 88l48 80 48-80" stroke="%23facc15" stroke-width="3" fill="none"/><text x="128" y="210" fill="%23facc15" font-size="12" font-family="sans-serif" text-anchor="middle">OPERATOR ARSENAL</text></svg>',
  tacticalGloves:
    'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" id="asset-1796789418243"><rect width="256" height="256" fill="%23080b0e"/><rect x="8" y="8" width="240" height="240" fill="none" stroke="%23facc15" stroke-width="2"/><path d="M80 64v80l48 48 48-48V64" stroke="%23facc15" stroke-width="3" fill="none"/><text x="128" y="210" fill="%23facc15" font-size="12" font-family="sans-serif" text-anchor="middle">TACTICAL GLOVES</text></svg>',
  worldMap: './assets/tactical-world-map.webp',
  portraits: {
    protagonist:
      'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" id="asset-1796789434731"><rect width="256" height="256" fill="%23080b0e"/><circle cx="128" cy="100" r="52" fill="%231f2937" stroke="%23facc15" stroke-width="3"/><path d="M56 220c0-40 32-72 72-72s72 32 72 72" fill="%23111827" stroke="%23facc15" stroke-width="3"/><text x="128" y="244" fill="%23facc15" font-size="12" font-family="sans-serif" text-anchor="middle">OPERATOR KAELEN</text></svg>',
    kaelen:
      'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" id="asset-1796789434731-kaelen"><rect width="256" height="256" fill="%23080b0e"/><circle cx="128" cy="100" r="52" fill="%231f2937" stroke="%23facc15" stroke-width="3"/><path d="M56 220c0-40 32-72 72-72s72 32 72 72" fill="%23111827" stroke="%23facc15" stroke-width="3"/><text x="128" y="244" fill="%23facc15" font-size="12" font-family="sans-serif" text-anchor="middle">OPERATOR KAELEN</text></svg>',
    mira:
      'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" id="asset-1796789437386"><rect width="256" height="256" fill="%23080b0e"/><circle cx="128" cy="100" r="52" fill="%231f2937" stroke="%2362d69f" stroke-width="3"/><path d="M56 220c0-40 32-72 72-72s72 32 72 72" fill="%23111827" stroke="%2362d69f" stroke-width="3"/><text x="128" y="244" fill="%2362d69f" font-size="12" font-family="sans-serif" text-anchor="middle">MIRA NIGHTINGALE</text></svg>',
    viper:
      'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" id="asset-1796789440098"><rect width="256" height="256" fill="%23080b0e"/><circle cx="128" cy="100" r="52" fill="%231f2937" stroke="%2338bdf8" stroke-width="3"/><path d="M56 220c0-40 32-72 72-72s72 32 72 72" fill="%23111827" stroke="%2338bdf8" stroke-width="3"/><text x="128" y="244" fill="%2338bdf8" font-size="12" font-family="sans-serif" text-anchor="middle">DEVRAJ VIPER</text></svg>',
    viktor:
      'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" id="asset-1796789444528"><rect width="256" height="256" fill="%23080b0e"/><circle cx="128" cy="100" r="52" fill="%231f2937" stroke="%23f59e0b" stroke-width="3"/><path d="M56 220c0-40 32-72 72-72s72 32 72 72" fill="%23111827" stroke="%23f59e0b" stroke-width="3"/><text x="128" y="244" fill="%23f59e0b" font-size="12" font-family="sans-serif" text-anchor="middle">VIKTOR ANVIL</text></svg>',
    vane:
      'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" id="asset-1796789447444"><rect width="256" height="256" fill="%23080b0e"/><circle cx="128" cy="100" r="52" fill="%231f2937" stroke="%23ef4444" stroke-width="3"/><path d="M56 220c0-40 32-72 72-72s72 32 72 72" fill="%23111827" stroke="%23ef4444" stroke-width="3"/><text x="128" y="244" fill="%23ef4444" font-size="12" font-family="sans-serif" text-anchor="middle">COLONEL VANE</text></svg>',
  },
  enemies: {
    weaponsSheet:
      'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" id="asset-1796809685348"><rect width="256" height="256" fill="%23080b0e"/><rect x="8" y="8" width="240" height="240" fill="none" stroke="%23ef4444" stroke-width="2"/><path d="M40 96h176M80 160l48-80 48 80" stroke="%23ef4444" stroke-width="3" fill="none"/><text x="128" y="210" fill="%23ef4444" font-size="12" font-family="sans-serif" text-anchor="middle">HOSTILE WEAPONS</text></svg>',
    armoredGloves:
      'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" id="asset-1796809687096"><rect width="256" height="256" fill="%23080b0e"/><rect x="8" y="8" width="240" height="240" fill="none" stroke="%23ef4444" stroke-width="2"/><path d="M80 64v80l48 48 48-48V64" stroke="%23ef4444" stroke-width="3" fill="none"/><text x="128" y="210" fill="%23ef4444" font-size="12" font-family="sans-serif" text-anchor="middle">ARMORED GLOVES</text></svg>',
    ironDirectorate:
      'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" id="asset-1796809691634"><rect width="256" height="256" fill="%23080b0e"/><polygon points="128,40 200,90 200,180 128,220 56,180 56,90" fill="%231f1315" stroke="%23ef4444" stroke-width="3"/><text x="128" y="140" fill="%23ef4444" font-size="12" font-family="sans-serif" text-anchor="middle">IRON DIRECTORATE</text></svg>',
    ashMarauders:
      'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" id="asset-1796809693039"><rect width="256" height="256" fill="%23080b0e"/><polygon points="128,40 200,90 200,180 128,220 56,180 56,90" fill="%23261a10" stroke="%23f97316" stroke-width="3"/><text x="128" y="140" fill="%23f97316" font-size="12" font-family="sans-serif" text-anchor="middle">ASH MARAUDERS</text></svg>',
  },
} as const;

export const ENEMY_FACTION_META = {
  iron_directorate: {
    label: 'Iron Directorate',
    role: 'Scout / Tactical Trooper',
    weaponName: 'Iron Directorate MK-IV Assault Rifle',
    visorColor: 0xff3028,
    laserColor: 0xff3b30,
    glovesSpec: 'Dark Gunmetal Composite Knuckle Plates · Crimson Trim · Hex-Grip Palm',
  },
  ash_marauders: {
    label: 'Ash Marauders',
    role: 'Heavy Shock Trooper',
    weaponName: 'Ash Marauder Shock Carbine',
    visorColor: 0xeb8c2c,
    laserColor: 0xff7b2c,
    glovesSpec: 'Dark Gunmetal Composite Knuckle Plates · Burnt-Amber Trim · Hex-Grip Palm',
  },
  obsidian_syndicate: {
    label: 'Obsidian Syndicate',
    role: 'Overwatch Stealth Sniper',
    weaponName: 'Obsidian Syndicate Overwatch Sniper',
    visorColor: 0x38ecff,
    laserColor: 0x22ecff,
    glovesSpec: 'Dark Gunmetal Composite Knuckle Plates · Electric-Cyan Trim · Hex-Grip Palm',
  },
} as const;

export const WEAPON_SHEET_META: Record<
  WeaponId,
  {
    code: string;
    caliber: string;
    specLine: string;
    bgPosition: string;
  }
> = {
  carbine: {
    code: '01 // PRIMARY',
    caliber: 'CAL. 5.56×45mm NATO',
    specLine: 'SUPPRESSED · HOLO OPTIC · ANGLED GRIP',
    bgPosition: '0% 0%',
  },
  sniper: {
    code: '02 // MARKSMAN',
    caliber: 'CAL. .338 LAPUA MAGNUM',
    specLine: 'FLUTED BARREL · DUAL BIPOD · ILLUMINATED OPTIC',
    bgPosition: '100% 0%',
  },
  pistol: {
    code: '03 // SIDEARM',
    caliber: 'CAL. 9×19mm PARABELLUM',
    specLine: 'INTEGRAL SUPPRESSOR · UNDERBARREL LASER · TRITIUM SIGHTS',
    bgPosition: '0% 100%',
  },
  grenade: {
    code: '04 // ORDNANCE',
    caliber: 'COMP-B HIGH EXPLOSIVE',
    specLine: 'FUSE DELAY: 4.2S · RADIUS: 15M · WEIGHT: 420G',
    bgPosition: '100% 100%',
  },
};

export function getCharacterPortrait(speakerIdOrName?: string): string | null {
  if (!speakerIdOrName) return ATTACHED_ASSETS.portraits.protagonist;
  const key = speakerIdOrName.toLowerCase();
  if (key.includes('mira') || key.includes('nightingale')) return ATTACHED_ASSETS.portraits.mira;
  if (key.includes('viper') || key.includes('devraj') || key.includes('rao')) return ATTACHED_ASSETS.portraits.viper;
  if (key.includes('viktor') || key.includes('orlov') || key.includes('anvil')) return ATTACHED_ASSETS.portraits.viktor;
  if (key.includes('vane') || key.includes('colonel') || key.includes('directorate')) return ATTACHED_ASSETS.portraits.vane;
  if (key.includes('protagonist') || key.includes('kaelen') || key.includes('ash') || key.includes('immortal')) {
    return ATTACHED_ASSETS.portraits.protagonist;
  }
  return null;
}

/**
 * Returns true only for local assets physically bundled in `public/` (or data/remote URLs).
 * Unbundled optional `./assets/aistudio/*.webp` drop-in paths return false so UI components
 * render crisp tactical fallbacks with ZERO 404 network errors.
 */
export function isBundledLocalAssetPresent(url: string | null | undefined): boolean {
  if (!url || typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('data:')) return true;
  if (trimmed.includes('/assets/aistudio/') || trimmed.startsWith('./assets/aistudio/')) {
    return false;
  }
  return true;
}

export function getOperatorCallsignMonogram(speakerIdOrName?: string): {
  code: string;
  accent: string;
  sublabel: string;
} {
  const key = (speakerIdOrName || '').toLowerCase();
  if (key.includes('mira') || key.includes('nightingale')) {
    return { code: 'MV', accent: '#62d69f', sublabel: 'NIGHTINGALE' };
  }
  if (key.includes('viper') || key.includes('devraj') || key.includes('rao')) {
    return { code: 'DR', accent: '#38bdf8', sublabel: 'VIPER-4' };
  }
  if (key.includes('viktor') || key.includes('orlov') || key.includes('anvil')) {
    return { code: 'VO', accent: '#f59e0b', sublabel: 'ANVIL' };
  }
  if (key.includes('vane') || key.includes('colonel') || key.includes('directorate')) {
    return { code: 'MV', accent: '#ef4444', sublabel: 'DIRECTORATE' };
  }
  if (key.includes('protagonist') || key.includes('kaelen') || key.includes('ash') || key.includes('immortal')) {
    return { code: 'KV-0', accent: '#cfa253', sublabel: 'IMMORTAL-0' };
  }
  const letters = (speakerIdOrName || 'HQ')
    .replace(/[^A-Za-z0-9 ]/g, '')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? '')
    .join('');
  return { code: letters || 'HQ', accent: '#cfa253', sublabel: 'TAC-NET' };
}

export const WEAPON_TEMPLATES: Record<WeaponId, WeaponRuntime> = {
  carbine: {
    id: 'carbine',
    name: 'VX-47 Carbine',
    role: 'Tactical Assault Rifle · 5.56×45mm NATO',
    magSize: 30,
    ammoInMag: 30,
    reserveAmmo: 150,
    damage: 28,
    fireRate: 7.5,
    range: 95,
    reloadTime: 1.5,
    recoil: 0.022,
    spread: 0.015,
  },
  pistol: {
    id: 'pistol',
    name: 'Kestrel-9 Suppressed',
    role: 'Compact Tactical Pistol · 9×19mm',
    magSize: 15,
    ammoInMag: 15,
    reserveAmmo: 90,
    damage: 34,
    fireRate: 4.5,
    range: 65,
    reloadTime: 1.1,
    recoil: 0.014,
    spread: 0.008,
  },
  sniper: {
    id: 'sniper',
    name: 'M98 Spectre Marksman',
    role: 'Long-Range Sniper Rifle · .338 Lapua',
    magSize: 6,
    ammoInMag: 6,
    reserveAmmo: 36,
    damage: 98,
    fireRate: 1.1,
    range: 185,
    reloadTime: 2.1,
    recoil: 0.055,
    spread: 0.0025,
  },
  grenade: {
    id: 'grenade',
    name: 'M-84 Frag Charge',
    role: 'Tactical Fragmentation Grenade · Comp-B',
    magSize: 3,
    ammoInMag: 3,
    reserveAmmo: 6,
    damage: 145,
    fireRate: 0.7,
    range: 36,
    reloadTime: 1.0,
    recoil: 0.03,
    spread: 0.01,
  },
};

export const INITIAL_SQUAD: SquadMemberState[] = [
  {
    id: 'mira',
    name: 'Capt. Mira Vance',
    callsign: 'NIGHTINGALE',
    role: 'Field Medic & Intelligence',
    bio: 'Former combat surgeon left behind during Operation Eclipse. Compassionate yet haunted by classified files she smuggled out.',
    trust: 55,
    recruited: true,
    betrayed: false,
    personalMissionDone: false,
    outfitIndex: 0,
  },
  {
    id: 'viper',
    name: 'Sgt. Devraj "Viper" Rao',
    callsign: 'VIPER-4',
    role: 'Recon Marksman & Tracker',
    bio: 'Mountain warfare specialist with razor-sharp humor. Rescued Koda as a pup and fiercely protects the squad.',
    trust: 60,
    recruited: true,
    betrayed: false,
    personalMissionDone: false,
    outfitIndex: 0,
  },
  {
    id: 'viktor',
    name: 'Lt. Viktor Orlov',
    callsign: 'ANVIL',
    role: 'Heavy Breacher & Demolitions',
    bio: 'Stoic armored-convoy veteran. Carries an encrypted beacon—and a secret debt to the Iron Directorate.',
    trust: 45,
    recruited: true,
    betrayed: false,
    personalMissionDone: false,
    outfitIndex: 0,
  },
];

export const WORLD_LANDMARKS: WorldLandmark[] = [
  { id: 'camp', name: 'Ashen Clearing (Safe Camp)', type: 'camp', x: 0, z: 0, color: '#e2a84b' },
  { id: 'village', name: 'Kravna Hollow (Village)', type: 'village', x: -46, z: -28, color: '#a89a84' },
  { id: 'river', name: 'Mistfall River & Dock', type: 'river', x: 24, z: -28, color: '#4f9bb5' },
  { id: 'industrial', name: 'Fuel Depot K-7', type: 'industrial', x: 56, z: 18, color: '#d47c3c' },
  { id: 'outpost', name: 'Bastion Black (Outpost)', type: 'outpost', x: -12, z: -76, color: '#d4524c' },
  { id: 'helipad', name: 'Ridge Helipad', type: 'helipad', x: 48, z: -64, color: '#7fa878' },
  { id: 'crypt', name: 'The Immortal Crypt', type: 'crypt', x: -64, z: 44, color: '#b48ce2' },
  { id: 'checkpoint_alpha', name: 'Checkpoint Alpha', type: 'outpost', x: -18, z: -12, color: '#d99b38' },
  { id: 'checkpoint_bravo', name: 'Checkpoint Bravo', type: 'outpost', x: 24, z: 12, color: '#d99b38' },
];

export const MISSIONS: MissionDef[] = [
  {
    id: 'm1_ashes',
    number: 1,
    category: 'main',
    title: 'ACT I: ASHES OF ISOLATION',
    subtitle: 'Survive the Valley & Meet Capt. Mira Vance',
    description:
      'Stranded in the Kravna mountains after your extraction chopper went down, bond with Koda at Ashen Clearing, speak with Capt. Mira Vance, and clear the Iron Directorate scouts approaching Kravna Hollow.',
    objectiveText: 'Speak with Capt. Mira Vance at camp or clear Iron Directorate scouts in Kravna Hollow',
    targetPos: { x: -46, z: -28 },
    rewardCredits: 250,
    weather: 'clear',
    timeOfDay: 17.25,
    dialogueOnStart: 'intro_mira_1',
    dialogueOnComplete: 'm1_complete',
    requiredKills: 3,
  },
  {
    id: 'm2_supply',
    number: 2,
    category: 'main',
    title: 'ACT II: FUEL & SHADOWS',
    subtitle: 'Sabotage Fuel Depot K-7 with Viper',
    description:
      'Ash Marauders seized Industrial Fuel Depot K-7. Take the Valkyrie-4 Military Jeep or go on foot, detonate their fuel reserves, and recover encrypted comms.',
    objectiveText: 'Eliminate Ash Marauders at Fuel Depot K-7 & recover the Blackbox Intel',
    targetPos: { x: 56, z: 18 },
    rewardCredits: 350,
    unlocksSkin: 'arctic_digital',
    weather: 'rain',
    timeOfDay: 14.5,
    dialogueOnStart: 'm2_viper_brief',
    dialogueOnComplete: 'm2_betrayal_hint',
    requiredKills: 4,
  },
  {
    id: 'm3_betrayal',
    number: 3,
    category: 'main',
    title: 'ACT III: THE FRACTURED OATH',
    subtitle: 'Confront Viktor Orlov’s Secret',
    description:
      'Koda tracked an encrypted Directorate signal straight back to Lt. Viktor Orlov. Decide how to confront the betrayal before Bastion Black launches a night raid.',
    objectiveText: 'Confront Lt. Viktor Orlov and survive the Obsidian Syndicate ambush',
    targetPos: { x: 18, z: -34 },
    rewardCredits: 450,
    unlocksOutfit: 'obsidian_ranger',
    weather: 'storm',
    timeOfDay: 20.5,
    dialogueOnStart: 'm3_viktor_betrayal',
    dialogueOnComplete: 'm3_aftermath',
    requiredKills: 4,
  },
  {
    id: 'm4_throne',
    number: 4,
    category: 'main',
    title: 'ACT IV: THRONE OF IMMORTALS',
    subtitle: 'Assault Bastion Black & Defeat Colonel Vane',
    description:
      'Infiltrate the fortified radar stronghold Bastion Black, break through the Directorate elite guard, and face Colonel Merek Vane. Your choices and hidden clues decide the ending.',
    objectiveText: 'Assault Bastion Black and defeat Colonel Merek Vane',
    targetPos: { x: -12, z: -76 },
    rewardCredits: 700,
    unlocksOutfit: 'crimson_vanguard',
    unlocksSkin: 'burnished_gold',
    weather: 'clear',
    timeOfDay: 17.5,
    dialogueOnStart: 'm4_final_brief',
    dialogueOnComplete: 'm4_vane_confront',
    requiredKills: 5,
    bossMission: true,
  },
  {
    id: 'side_koda',
    number: 5,
    category: 'side',
    title: 'SIDE OP: LOYAL HEARTS',
    subtitle: 'Koda’s River Patrol & Supply Rescue',
    description:
      'Pilot the Raptor-9 Military Patrol Boat along Mistfall River, rescue medical caches for Mira, and strengthen your bond with Koda.',
    objectiveText: 'Feed or pet Koda, cross Mistfall River, and neutralize 3 river raiders',
    targetPos: { x: 24, z: -36 },
    rewardCredits: 280,
    weather: 'clear',
    timeOfDay: 11.0,
    requiredKills: 3,
  },
  {
    id: 'hidden_crypt',
    number: 6,
    category: 'hidden',
    title: 'HIDDEN OP: THE IMMORTAL CRYPT',
    subtitle: 'Uncover Your True Identity',
    description:
      'Find all 3 classified Operation Eclipse Intel Fragments hidden across Kravna Hollow, Fuel Depot K-7, and the Mountain Crypt to unlock the Secret Ending.',
    objectiveText: 'Locate the 3 Hidden Eclipse Intel Fragments across the valley',
    targetPos: { x: -64, z: 44 },
    rewardCredits: 500,
    weather: 'fog',
    timeOfDay: 6.5,
    requiredIntel: 3,
  },
];

export const DIALOGUE_NODES: Record<string, DialogueNode> = {
  intro_mira_1: {
    id: 'intro_mira_1',
    speaker: 'Capt. Mira Vance',
    speakerId: 'mira',
    speakerRole: 'Field Medic · Nightingale',
    emotion: 'tense',
    text: 'Easy, operator. Your chopper went down two klicks east. Koda dragged you half the way to Ashen Clearing before I patched your ribs. Who sent you here?',
    translations: {
      bn: 'শান্ত হও, অপারেটর। তোমার হেলিকপ্টার পূর্ব দিকে দুই কিলোমিটার দূরে ভেঙে পড়েছে। কোডা তোমাকে অর্ধেক পথ টেনে অ্যাশেন ক্লিয়ারিংয়ে নিয়ে এসেছে। তোমাকে এখানে কে পাঠিয়েছে?',
      hi: 'शांत हो जाओ, ऑपरेटर। तुम्हारा हेलीकॉप्टर दो किलोमीटर पूर्व में गिरा था। कोडा तुम्हें यहाँ तक खींच लाया। तुम्हें यहाँ किसने भेजा?',
      es: 'Tranquilo, operador. Tu helicóptero cayó a dos kilómetros. Koda te trajo hasta el campamento. ¿Quién te envió?',
      fr: 'Doucement, opérateur. Votre hélicoptère s’est écrasé à deux kilomètres. Koda vous a ramené au camp. Qui vous envoie ?',
    },
    choices: [
      {
        id: 'mira_trust',
        text: '“Call me Ash. If Koda trusts you, you have my rifle too.”',
        translations: {
          bn: '“আমাকে অ্যাশ বলে ডাকো। কোডা যদি তোমাকে বিশ্বাস করে, তবে আমার রাইফেলও তোমার পাশে আছে।”',
          hi: '“मुझे ऐश कहो। अगर कोडा तुम पर भरोसा करता है, तो मेरा साथ तुम्हारा है।”',
          es: '“Llámame Ash. Si Koda confía en ti, cuentas conmigo.”',
          fr: '“Appelez-moi Ash. Si Koda vous fait confiance, vous avez mon arme.”',
        },
        tone: 'trust',
        trustDelta: { mira: 15, viper: 5 },
        bondDelta: 15,
        flag: 'trusted_mira',
        nextNodeId: 'intro_mira_reply_trust',
        consequenceNote: '+15 Mira Trust · +15 Koda Bond',
      },
      {
        id: 'mira_tactical',
        text: '“My past is classified. Give me a sitrep on the hostiles in the valley.”',
        translations: {
          bn: '“আমার অতীত গোপন। এই উপত্যকার শত্রুদের বর্তমান অবস্থান জানাও।”',
          hi: '“मेरा अतीत गोपनीय है। घाटी में दुश्मनों की स्थिति बताओ।”',
          es: '“Mi pasado es clasificado. Dame un informe de los hostiles.”',
          fr: '“Mon passé est classifié. Donnez-moi la situation tactique.”',
        },
        tone: 'tactical',
        trustDelta: { mira: 5, viktor: 10 },
        flag: 'guarded_past',
        nextNodeId: 'intro_mira_reply_tact',
        consequenceNote: '+5 Mira · +10 Viktor Trust',
      },
      {
        id: 'mira_ruthless',
        text: '“Patch my gear, not my conscience. Everyone who left me out here pays.”',
        translations: {
          bn: '“আমার দয়ার দরকার নেই। যারা আমাকে এখানে মরতে ফেলে গেছে, তাদের সবাইকে মূল্য চোকাতে হবে।”',
          hi: '“मुझे दया नहीं चाहिए। जिसने मुझे यहाँ मरने के लिए छोड़ा, वह कीमत चुकाएगा।”',
          es: '“No necesito lástima. Quien me abandonó aquí lo pagará.”',
          fr: '“Je n’ai pas besoin de pitié. Ceux qui m’ont trahi paieront.”',
        },
        tone: 'ruthless',
        trustDelta: { mira: -12, viktor: -5 },
        flag: 'ruthless_oath',
        nextNodeId: 'intro_mira_reply_cold',
        consequenceNote: '-12 Mira Trust · Ruthless Path',
      },
    ],
  },
  intro_mira_reply_trust: {
    id: 'intro_mira_reply_trust',
    speaker: 'Capt. Mira Vance',
    speakerId: 'mira',
    speakerRole: 'Field Medic · Nightingale',
    emotion: 'emotional',
    text: 'Good to hear a human voice under that carved mask. Iron Directorate scouts are combing Kravna Hollow to the northwest. Take Koda—he smells their patrols before our scopes see them.',
    translations: {
      bn: 'এই মুখোশের আড়ালে মানুষের কণ্ঠস্বর শুনে ভালো লাগল। উত্তর-পশ্চিমের ক্রাভনা হলো গ্রামে আয়রন ডিরেক্টরেটের স্কাউটরা ঢুকে পড়েছে। কোডাকে সাথে নাও—ও আগেই শত্রুর গন্ধ টের পায়।',
      hi: 'इस मुखौटे के पीछे इंसानियत देखकर अच्छा लगा। आयरन डायरेक्टोरेट के स्काउट्स उत्तर-पश्चिम के गाँव में हैं। कोडा को साथ ले जाओ।',
    },
    onCompleteEvent: 'start_m1',
  },
  intro_mira_reply_tact: {
    id: 'intro_mira_reply_tact',
    speaker: 'Capt. Mira Vance',
    speakerId: 'mira',
    speakerRole: 'Field Medic · Nightingale',
    emotion: 'calm',
    text: 'Fair enough. Three factions hold this basin: Iron Directorate at Bastion Black, Ash Marauders at the Fuel Depot, and Obsidian snipers on the ridge. Clear Kravna Hollow first.',
    translations: {
      bn: 'ঠিক আছে। এই উপত্যকায় তিনটি শত্রু দল রয়েছে—ব্যাস্টিয়ন ব্ল্যাকে আয়রন ডিরেক্টরেট, ফুয়েল ডিপোতে অ্যাশ মারাউডার্স, আর পাহাড়ে অবসিডিয়ান স্নাইপার। আগে ক্রাভনা হলো গ্রাম মুক্ত করো।',
      hi: 'ठीक है। घाटी में तीन दुश्मन गुट हैं। पहले क्रावना हॉलो गाँव को साफ़ करो।',
    },
    onCompleteEvent: 'start_m1',
  },
  intro_mira_reply_cold: {
    id: 'intro_mira_reply_cold',
    speaker: 'Capt. Mira Vance',
    speakerId: 'mira',
    speakerRole: 'Field Medic · Nightingale',
    emotion: 'tense',
    text: 'Careful, Ash. Vengeance turns good soldiers into the very monsters running Bastion Black. Either way, Directorate scouts are closing on Kravna Hollow—move out.',
    translations: {
      bn: 'সাবধান অ্যাশ। অন্ধ প্রতিশোধ ভালো সৈনিককেও ব্যাস্টিয়ন ব্ল্যাকের দানবে পরিণত করে। যাই হোক, ডিরেক্টরেটের স্কাউটরা ক্রাভনা হলোর দিকে আসছে—এগিয়ে যাও।',
      hi: 'सावधान ऐश। बदला अच्छे सैनिकों को भी राक्षस बना देता है। क्रावना हॉलो की ओर बढ़ो।',
    },
    onCompleteEvent: 'start_m1',
  },

  m1_complete: {
    id: 'm1_complete',
    speaker: 'Sgt. Devraj "Viper" Rao',
    speakerId: 'viper',
    speakerRole: 'Recon Marksman · Viper-4',
    emotion: 'calm',
    text: 'Clean work in Kravna Hollow, masked man! Koda looks proud—look at that tail wag. I intercepted a Directorate cipher pointing straight at Fuel Depot K-7.',
    translations: {
      bn: 'ক্রাভনা হলোতে অসাধারণ কাজ করেছো! কোডাও দারুণ খুশি। আমি ডিরেক্টরেটের একটি গোপন সংকেত ধরেছি—সব পথ ফুয়েল ডিপো কে-৭ এর দিকে নির্দেশ করছে।',
      hi: 'क्रावना हॉलो में शानदार काम किया! कोडा भी खुश है। मैंने फ्यूल डिपो K-7 का एक सीक्रेट सिग्नल पकड़ा है।',
    },
    nextNodeId: 'm2_viper_brief',
  },

  m2_viper_brief: {
    id: 'm2_viper_brief',
    speaker: 'Sgt. Devraj "Viper" Rao',
    speakerId: 'viper',
    speakerRole: 'Recon Marksman · Viper-4',
    emotion: 'urgent',
    text: 'Ash Marauders are guarding volatile fuel barrels at Depot K-7 east of camp. Take the Valkyrie-4 Military Jeep—Koda will ride shotgun—or flank on foot. Your call, boss.',
    translations: {
      bn: 'ক্যাম্পের পূর্ব দিকে ফুয়েল ডিপো কে-৭ এখন অ্যাশ মারাউডার্সের দখলে। ভ্যালকিরি-৪ মিলিটারি জিপ নিয়ে যাও—কোডা পাশে বসবে—অথবা পায়ে হেঁটে ঘিরে ফেলো। সিদ্ধান্ত তোমার।',
      hi: 'ऐश माराउडर्स ने फ्यूल डिपो K-7 पर कब्ज़ा कर लिया है। मिलिट्री जीप ले जाओ या पैदल हमला करो।',
    },
    choices: [
      {
        id: 'viper_team',
        text: '“Watch my flanks from the ridge, Viper. We hit them together.”',
        translations: {
          bn: '“পাহাড়ের ধার থেকে আমার পাশ সামলাও, ভাইপার। আমরা একসাথে আক্রমণ করব।”',
        },
        tone: 'trust',
        trustDelta: { viper: 15, mira: 5 },
        bondDelta: 10,
        flag: 'viper_loyal',
        consequenceNote: '+15 Viper Trust · Coordinated Assault',
      },
      {
        id: 'viper_solo',
        text: '“Stay back and keep camp safe. Koda and I handle the depot alone.”',
        translations: {
          bn: '“তুমি ক্যাম্প নিরাপদ রাখো। কোডা আর আমি একাই ডিপো সামলে নেব।”',
        },
        tone: 'tactical',
        trustDelta: { viper: 5, viktor: 8 },
        consequenceNote: '+5 Viper · +8 Viktor Trust',
      },
    ],
  },

  m2_betrayal_hint: {
    id: 'm2_betrayal_hint',
    speaker: 'Ash (Protagonist)',
    speakerId: 'protagonist',
    speakerRole: 'IMMORTAL-0',
    emotion: 'betrayal',
    text: 'The Depot blackbox wasn’t transmitting to Marauders. The encryption signature belongs to our own camp… Lt. Viktor Orlov has been feeding our coordinates to Colonel Vane.',
    translations: {
      bn: 'ডিপোর ব্ল্যাকবক্স মারাউডার্সের সাথে নয়, আমাদের নিজেদের ক্যাম্পের সিগন্যালে যুক্ত ছিল… লেফটেন্যান্ট ভিক্টর অরলভ কর্নেল ভেনের কাছে আমাদের অবস্থান পাচার করছিল।',
      hi: 'डिपो का ब्लैकबॉक्स हमारे अपने कैंप के सिग्नल से जुड़ा है... लेफ्टिनेंट विक्टर ओर्लोव कर्नल वेन को हमारी लोकेशन भेज रहा है।',
    },
    onCompleteEvent: 'unlock_m3',
  },

  m3_viktor_betrayal: {
    id: 'm3_viktor_betrayal',
    speaker: 'Lt. Viktor Orlov',
    speakerId: 'viktor',
    speakerRole: 'Heavy Breacher · Anvil',
    emotion: 'betrayal',
    text: 'Lower the rifle, Ash! Vane has my sister locked inside Bastion Black! I never wanted you dead—I jammed the missile lock on your chopper so you’d survive the crash! What will you do now?',
    translations: {
      bn: 'রাইফেল নামাও অ্যাশ! ভেন আমার বোনকে ব্যাস্টিয়ন ব্ল্যাকে বন্দী করে রেখেছে! আমি কখনো তোমার মৃত্যু চাইনি—তোমাকে বাঁচাতেই মিসাইল লক জ্যাম করে দিয়েছিলাম! এখন তুমি কী করবে?',
      hi: 'राइफल नीचे करो ऐश! वेन ने मेरी बहन को बैस्टियन ब्लैक में कैद कर रखा है! मैंने तुम्हें बचाने के लिए मिसाइल लॉक जाम किया था!',
    },
    choices: [
      {
        id: 'viktor_forgive',
        text: '“Give me the Bastion codes. We save your sister—and end Vane together.”',
        translations: {
          bn: '“ব্যাস্টিয়নের কোড দাও। আমরা তোমার বোনকে উদ্ধার করব—আর একসাথে ভেনকে শেষ করব।”',
          hi: '“मुझे बैस्टियन के कोड दो। हम तुम्हारी बहन को बचाएँगे और वेन को खत्म करेंगे।”',
        },
        tone: 'trust',
        trustDelta: { viktor: 35, mira: 15, viper: 10 },
        flag: 'spared_viktor',
        nextNodeId: 'm3_viktor_redeemed',
        consequenceNote: 'Redemption Path · +35 Viktor Trust (Unlocks Good Ending route)',
      },
      {
        id: 'viktor_exile',
        text: '“Drop your weapon and leave the valley. You’re no longer part of my squad.”',
        translations: {
          bn: '“অস্ত্র নামিয়ে উপত্যকা ছেড়ে চলে যাও। তুমি আর আমার দলের কেউ নও।”',
        },
        tone: 'tactical',
        trustDelta: { viktor: -25, viper: 5 },
        flag: 'exiled_viktor',
        nextNodeId: 'm3_viktor_exiled',
        consequenceNote: 'Lone Path · Viktor Exiled',
      },
      {
        id: 'viktor_ruthless',
        text: '“Some betrayals don’t get a second chance. Tell Vane I’m coming.”',
        translations: {
          bn: '“কিছু বিশ্বাসঘাতকতার কোনো ক্ষমা নেই। ভেনকে জানিয়ে দাও, আমি আসছি।”',
        },
        tone: 'ruthless',
        trustDelta: { viktor: -45, mira: -20, viper: -10 },
        flag: 'condemned_viktor',
        nextNodeId: 'm3_viktor_broken',
        consequenceNote: 'Ruthless Path · Heavy Trust Loss',
      },
    ],
  },
  m3_viktor_redeemed: {
    id: 'm3_viktor_redeemed',
    speaker: 'Lt. Viktor Orlov',
    speakerId: 'viktor',
    speakerRole: 'Heavy Breacher · Anvil',
    emotion: 'emotional',
    text: 'I don’t deserve your mercy, Ash… but I owe you my life. Watch out—Obsidian Syndicate snipers just crossed Mistfall River! Taking defensive positions!',
    translations: {
      bn: 'আমি তোমার ক্ষমার যোগ্য নই অ্যাশ… কিন্তু আজ থেকে আমার জীবন তোমার। সাবধান—অবসিডিয়ান সিন্ডিকেটের স্নাইপাররা মিস্টফল নদী পার হয়ে এসেছে! প্রতিরক্ষার অবস্থান নাও!',
      hi: 'मैं तुम्हारी माफी के लायक नहीं हूँ ऐश... लेकिन अब मेरी जान तुम्हारी है। सावधान, दुश्मन नदी पार कर चुके हैं!',
    },
    onCompleteEvent: 'spawn_m3_ambush',
  },
  m3_viktor_exiled: {
    id: 'm3_viktor_exiled',
    speaker: 'Lt. Viktor Orlov',
    speakerId: 'viktor',
    speakerRole: 'Heavy Breacher · Anvil',
    emotion: 'tense',
    text: 'Take the gate cipher then. If you make it past Vane’s obsidian snipers coming down the river right now… tell Mira I’m sorry.',
    translations: {
      bn: 'তবে গেটের কোডটা রাখো। নদীর ধার দিয়ে আসা ভেনের অবসিডিয়ান স্নাইপারদের সামলে ফিরতে পারলে… মিরাকে বলো আমি দুঃখিত।',
    },
    onCompleteEvent: 'spawn_m3_ambush',
  },
  m3_viktor_broken: {
    id: 'm3_viktor_broken',
    speaker: 'Lt. Viktor Orlov',
    speakerId: 'viktor',
    speakerRole: 'Heavy Breacher · Anvil',
    emotion: 'betrayal',
    text: 'Then let this valley burn! Vane’s Syndicate killers are already on your scent—let’s see if legends bleed!',
    translations: {
      bn: 'তাহলে এই উপত্যকা পুড়ে ছাই হোক! ভেনের সিন্ডিকেট ঘাতকেরা ইতিমধ্যেই তোমার পিছু নিয়েছে—দেখা যাক কিংবদন্তিরা রক্তাক্ত হয় কিনা!',
    },
    onCompleteEvent: 'spawn_m3_ambush',
  },

  m3_aftermath: {
    id: 'm3_aftermath',
    speaker: 'Capt. Mira Vance',
    speakerId: 'mira',
    speakerRole: 'Field Medic · Nightingale',
    emotion: 'emotional',
    text: 'The ambush is broken. Bastion Black’s outer radar is vulnerable. Before you storm Colonel Vane’s stronghold, check the Mountain Crypt if you want the truth about Operation Eclipse.',
    translations: {
      bn: 'অতর্কিত হামলা ব্যর্থ হয়েছে। ব্যাস্টিয়ন ব্ল্যাকের পথ এখন খোলা। কর্নেল ভেনের দুর্গে ঢোকার আগে অপারেশন এক্লিপ্সের সত্য জানতে চাইলে মাউন্টেন ক্রিপ্ট ঘুরে দেখো।',
      hi: 'हमला नाकाम हो गया। बैस्टियन ब्लैक का रास्ता खुला है। कर्नल वेन से लड़ने से पहले माउंटेन क्रिप्ट के सुराग ज़रूर देख लेना।',
    },
    onCompleteEvent: 'unlock_m4',
  },

  m4_final_brief: {
    id: 'm4_final_brief',
    speaker: 'Colonel Merek Vane (Radio)',
    speakerId: 'vane',
    speakerRole: 'Iron Directorate Commander',
    emotion: 'betrayal',
    text: 'Ah, Immortal-Zero rises from the grave. You wear that skull mask to hide who built this program, Kaelen. Bring your dog and your fractured squad to Bastion Black. Let’s finish what Eclipse started.',
    translations: {
      bn: 'অবশেষে ইমর্টাল-জিরো কবর থেকে ফিরে এলো! তোমার কুকুর আর ভাঙা দল নিয়ে ব্যাস্টিয়ন ব্ল্যাকে এসো, কেলেন। আজ অপারেশন এক্লিপ্সের চূড়ান্ত হিসাব হবে।',
      hi: 'आखिरकार इम्मोर्टल-ज़ीरो कब्र से लौट आया। अपने कुत्ते और टूटी हुई टीम के साथ बैस्टियन ब्लैक आओ। आज खेल खत्म होगा।',
    },
    onCompleteEvent: 'begin_boss_assault',
  },

  m4_vane_confront: {
    id: 'm4_vane_confront',
    speaker: 'Colonel Merek Vane',
    speakerId: 'vane',
    speakerRole: 'Fallen Commander',
    emotion: 'emotional',
    text: 'You really did it… Look around, Kaelen. The Iron Directorate falls tonight. Now claim the Throne of Immortals—or burn it to ash.',
    translations: {
      bn: 'তুমি সত্যিই করে দেখালে কেলেন… আয়রন ডিরেক্টরেট আজ রাতেই ধ্বংস হলো। এখন থ্রোন অব ইমর্টালস দখল করো—নয়তো ছাই করে দাও।',
      hi: 'तुमने कर दिखाया केलन। आयरन डायरेक्टोरेट आज खत्म हो गया। अब फैसला तुम्हारा है।',
    },
    choices: [
      {
        id: 'end_noble',
        text: '“No thrones. No shadows. We rebuild with the squad who stood beside us.”',
        translations: {
          bn: '“কোনো সিংহাসন নয়, কোনো ছায়া নয়। যারা পাশে ছিল, তাদের নিয়েই নতুন সূচনা হবে।”',
        },
        tone: 'trust',
        trustDelta: { mira: 15, viper: 15, viktor: 10 },
        flag: 'chose_dawn',
        consequenceNote: 'Honor & Brotherhood Ending Choice',
      },
      {
        id: 'end_vengeance',
        text: '“Some betrayals create legends. I take the Directorate’s command—alone.”',
        translations: {
          bn: '“কিছু বিশ্বাসঘাতকতা কিংবদন্তি গড়ে। ডিরেক্টরেটের নেতৃত্ব আমি একাই নেব।”',
        },
        tone: 'ruthless',
        trustDelta: { mira: -20, viper: -20 },
        flag: 'chose_ashes',
        consequenceNote: 'Ruthless Dominion Ending Choice',
      },
      {
        id: 'end_secret_crypt',
        text: '“Operation Eclipse ends here. Broadcast the Crypt files to the world.”',
        translations: {
          bn: '“অপারেশন এক্লিপ্স এখানেই শেষ। ক্রিপ্টের গোপন নথি পুরো বিশ্বে ছড়িয়ে দাও।”',
        },
        tone: 'secret',
        bondDelta: 25,
        flag: 'broadcast_eclipse_truth',
        consequenceNote: 'Requires 3 Crypt Intel Fragments for Secret Ending',
      },
    ],
  },

  koda_bond_scene: {
    id: 'koda_bond_scene',
    speaker: 'Koda (German Shepherd)',
    speakerId: 'koda',
    speakerRole: 'K9 Companion · Loyal Tracker',
    emotion: 'emotional',
    text: '*Koda presses his head gently against your gloved hand, ears perked toward the pine ridge, letting out a warm, low woof before sitting watch beside your rifle.*',
    translations: {
      bn: '*কোডা পরম মমতায় তোমার হাতে মাথা ঠেকায় এবং পাহাড়ের দিকে কান খাড়া করে বিশ্বস্ত প্রহরীর মতো পাশে বসে পড়ে।*',
      hi: '*कोडा प्यार से अपना सिर तुम्हारे हाथ पर रखता है और वफ़ादारी से तुम्हारे साथ खड़ा हो जाता है।*',
    },
  },
};

export const ENDING_CATALOG: Record<
  EndingId,
  { title: string; subtitle: string; epilogue: string; bnEpilogue: string; rewardOutfit: OutfitId }
> = {
  secret: {
    title: 'SECRET ENDING: THRONE OF IMMORTALS',
    subtitle: 'The Truth of Operation Eclipse Revealed',
    epilogue:
      'With all three Eclipse Crypt fragments broadcast across every military frequency, the shadow tribunal collapses overnight. Your true identity as Kaelen Voss—the founder betrayed by Vane—is cleared. Standing above Mistfall Valley with Mira, Viper, a redeemed Viktor, and Koda at your side, you remove the carved mask for the first time in years. Some betrayals create legends—and legends endure.',
    bnEpilogue:
      'তিনটি এক্লিপস ক্রিপ্ট ফ্র্যাগমেন্ট প্রতিটি সামরিক ফ্রিকোয়েন্সিতে সম্প্রচারিত হওয়ার সাথে সাথে ছায়া ট্রাইব্যুনাল ভেঙে পড়ে। কমান্ডার কেলেন ভস হিসেবে তোমার প্রকৃত পরিচয় পুনরুদ্ধার হয়েছে। মীরা, ভাইপার, ভিক্টর আর কোডাকে পাশে নিয়ে তুমি বহু বছর পর মুখোশ খুলে রাখলে। কিছু বিশ্বাসঘাতকতাই কিংবদন্তি তৈরি করে—আর কিংবদন্তি কখনো মরে না।',
    rewardOutfit: 'crimson_vanguard',
  },
  good: {
    title: 'GOOD ENDING: DAWN OF THE IMMORTALS',
    subtitle: 'Trust Triumphs Over Betrayal',
    epilogue:
      'Bastion Black falls as dawn breaks through the mountain mist. Viktor’s sister is freed, Mira secures the valley’s medical lines, and Viper fires a golden flare over Ashen Clearing. Beside the campfire, Koda rests at your boots while your squad shares a quiet silence earned in blood and loyalty.',
    bnEpilogue:
      'পাহাড়ি কুয়াশা ভেদ করে ভোরের আলো নামতেই বাস্টিয়ন ব্ল্যাক পতন ঘটে। ভিক্টরের বোন মুক্ত, মীরা উপত্যকার চিকিৎসা লাইন সুরক্ষিত করেছে, আর ভাইপার অ্যাশেন ক্লিয়ারিংয়ের আকাশে সোনালি ফ্লেয়ার ছুড়েছে। ক্যাম্পফায়ারের পাশে কোডা আর তোমার স্কোয়াডের সাথে শান্তির নতুন সকাল শুরু হলো।',
    rewardOutfit: 'crimson_vanguard',
  },
  alternative: {
    title: 'ALTERNATIVE ENDING: THE LONE SENTINEL',
    subtitle: 'Into the Mountain Storm',
    epilogue:
      'Colonel Vane is defeated and the valley is finally free, yet too many unspoken scars divide the survivors. Before sunrise, you leave your dog tags by the dying embers of Ashen Clearing. With Koda trotting faithfully at your heel, the masked operator disappears into the snow-swept peaks—watching from the shadows.',
    bnEpilogue:
      'কর্নেল ভেইন পরাজিত হয়েছে এবং উপত্যকা আজ মুক্ত, তবু অব্যক্ত ক্ষতগুলো জীবিতদের মধ্যে দূরত্ব তৈরি করেছে। সূর্যোদয়ের আগেই তুমি ডগ ট্যাগ ক্যাম্পের নিভন্ত আগুনের পাশে রেখে দিলে। বিশ্বস্ত কোডাকে সাথে নিয়ে মুখোশধারী কমান্ডার তুষারঢাকা পাহাড়ে মিলিয়ে গেল—ছায়া থেকে নজরদারি করতে।',
    rewardOutfit: 'obsidian_ranger',
  },
  bad: {
    title: 'BAD ENDING: CROWN OF ASHES',
    subtitle: 'The Price of Unchecked Vengeance',
    epilogue:
      'Vane lies defeated in the burning radar tower, but the ruthless path you carved shattered the squad’s trust. Mira and Viper evacuate the valley without looking back. Alone atop Bastion Black in the pouring rain, only Koda remains beside you—guarding a silent, hollow throne of ashes.',
    bnEpilogue:
      'জ্বলন্ত রাডার টাওয়ারে ভেইন পরাজিত, কিন্তু নির্মম প্রতিশোধের পথে স্কোয়াডের বিশ্বাস ভেঙে গেছে। মীরা আর ভাইপার পেছনে না তাকিয়েই উপত্যকা ছেড়ে চলে গেছে। ঝুম বৃষ্টির মধ্যে বাস্টিয়ন ব্ল্যাকের চূড়ায় কেবল কোডাই তোমার পাশে—এক নীরব ছাইয়ের সিংহাসনের প্রহরী হয়ে।',
    rewardOutfit: 'obsidian_ranger',
  },
};

export const STARTUP_INTRO_BEATS = {
  open: {
    id: 'startup_intro_open',
    speaker: 'NARRATOR · KAVACH',
    bnText: 'রক্ত আর বিশ্বাসঘাতকতার ছাই থেকে জন্ম নেয় অমর কিংবদন্তি…',
    enText: 'From the ashes of betrayal, an immortal legend rises…',
    hiText: 'रक्त और विश्वासघात की राख से एक अमर किंवदंती जन्म लेती है…',
  },
  reveal: {
    id: 'startup_intro_reveal',
    speaker: 'NARRATOR · KAVACH',
    bnText: 'থ্রোন অব ইমর্টালস — কিছু বিশ্বাসঘাতকতাই কিংবদন্তি তৈরি করে।',
    enText: 'Throne of Immortals — Some betrayals create legends.',
    hiText: 'थ्रोन ऑफ़ इम्मोर्टल्स — कुछ विश्वासघात ही किंवदंतियाँ रचते हैं।',
  },
} as const;

export const MISSION_BN_BRIEFINGS: Record<
  string,
  {
    destinationBn: string;
    destinationEn: string;
    briefingBn: string;
    briefingEn: string;
    guidanceBn: string;
    guidanceEn: string;
  }
> = {
  m1_ashes: {
    destinationBn: 'ক্রাভনা হলো গ্রাম',
    destinationEn: 'Kravna Hollow',
    briefingBn: 'মিশন শুরু: অ্যাক্ট ১। ক্যাম্পে ক্যাপ্টেন মিরার সাথে কথা বলো অথবা উত্তর-পশ্চিমের ক্রাভনা হলো গ্রামে গিয়ে ৩ জন শত্রু স্কাউটকে নিষ্ক্রিয় করো।',
    briefingEn: 'Mission start: Act I. Speak with Capt. Mira at camp or eliminate 3 Iron Directorate scouts in Kravna Hollow.',
    guidanceBn: 'উত্তর-পশ্চিমের ক্রাভনা হলো গ্রামের দিকে এগিয়ে যাও এবং ৩ জন শত্রু স্কাউটকে পরাস্ত করো।',
    guidanceEn: 'Move northwest to Kravna Hollow and clear 3 Iron Directorate scouts.',
  },
  m2_supply: {
    destinationBn: 'ফুয়েল ডিপো কে-৭',
    destinationEn: 'Fuel Depot K-7',
    briefingBn: 'মিশন শুরু: অ্যাক্ট ২। পূর্ব দিকের ফুয়েল ডিপো কে-৭ আনলক হয়েছে। অ্যাশ মারাউডার্সদের সরিয়ে গোপন ব্ল্যাকবক্স উদ্ধার করো।',
    briefingEn: 'Mission start: Act II. Fuel Depot K-7 to the east is unlocked. Clear the Ash Marauders and recover the blackbox.',
    guidanceBn: 'পূর্ব দিকের ফুয়েল ডিপো কে-৭ এ যাও এবং শত্রু বাহিনীর ঘাঁটি ধ্বংস করো।',
    guidanceEn: 'Advance east to Fuel Depot K-7 and eliminate the Ash Marauders.',
  },
  m3_betrayal: {
    destinationBn: 'মিস্টফল নদীর ঘাট',
    destinationEn: 'Mistfall River',
    briefingBn: 'মিশন শুরু: অ্যাক্ট ৩। বিশ্বাসঘাতকতার মুখোশ খোলার সময় এসেছে। মিস্টফল নদীর তীরে অ্যাম্বুশ প্রতিহত করো।',
    briefingEn: 'Mission start: Act III. Confront Viktor Orlov’s secret and survive the Syndicate ambush by Mistfall River.',
    guidanceBn: 'মিস্টফল নদীর তীরে অবস্থান নাও এবং অবসিডিয়ান সিন্ডিকেটের অতর্কিত হামলা প্রতিহত করো।',
    guidanceEn: 'Hold position near Mistfall River and defeat the Obsidian Syndicate ambush.',
  },
  m4_throne: {
    destinationBn: 'ব্যাস্টিয়ন ব্ল্যাক দুর্গ',
    destinationEn: 'Bastion Black',
    briefingBn: 'চূড়ান্ত অভিযান: অ্যাক্ট ৪। ব্যাস্টিয়ন ব্ল্যাক এখন উন্মুক্ত! উত্তর দিকের দুর্গে প্রবেশ করে কর্নেল মেরেক ভেনকে পরাজিত করো।',
    briefingEn: 'Final operation: Act IV. Bastion Black is open! Storm the northern stronghold and defeat Colonel Merek Vane.',
    guidanceBn: 'উত্তরের ব্যাস্টিয়ন ব্ল্যাক দুর্গে আক্রমণ চালাও এবং কর্নেল মেরেক ভেনকে পরাস্ত করো।',
    guidanceEn: 'Assault Bastion Black to the north and defeat Colonel Merek Vane.',
  },
  side_koda: {
    destinationBn: 'মিস্টফল নদী ও ডক',
    destinationEn: 'Mistfall River & Dock',
    briefingBn: 'সাইড মিশন: কোডার সাথে মিস্টফল নদী টহল দাও এবং ৩ জন নদী দস্যুকে নিষ্ক্রিয় করো।',
    briefingEn: 'Side operation: Patrol Mistfall River with Koda and neutralize 3 river raiders.',
    guidanceBn: 'মিস্টফল নদীর ডকে যাও, কোডাকে সাথে রাখো এবং ৩ জন শত্রুকে হটাও।',
    guidanceEn: 'Head to Mistfall River dock with Koda and eliminate 3 river raiders.',
  },
  hidden_crypt: {
    destinationBn: 'দ্য ইমর্টাল ক্রিপ্ট',
    destinationEn: 'The Immortal Crypt',
    briefingBn: 'গোপন অভিযান: পুরো উপত্যকা জুড়ে লুকানো ৩টি অপারেশন এক্লিপ্স ইন্টেল সংগ্রহ করো।',
    briefingEn: 'Hidden operation: Locate all 3 classified Operation Eclipse intel fragments across the valley.',
    guidanceBn: 'ক্রাভনা হলো, ফুয়েল ডিপো এবং ইমর্টাল ক্রিপ্ট থেকে ৩টি গোপন ইন্টেল সংগ্রহ করো।',
    guidanceEn: 'Collect the 3 hidden Eclipse intel fragments from Kravna Hollow, Fuel Depot, and the Crypt.',
  },
};

export const TRAILER_SCENES = [
  {
    title: 'SOME BETRAYALS CREATE LEGENDS',
    caption: 'Kravna Mountain Basin · 05:40 HRS · Signal Lost',
    bnText: 'ক্রাভনা পর্বত উপত্যকা। ভোর ৫টা ৪০ মিনিট। সিগন্যাল বিচ্ছিন্ন—বিশ্বাসঘাতকতার ছাই থেকেই জন্ম নেয় কিংবদন্তি।',
    hiText: 'क्रावना पर्वत घाटी। सुबह 5:40 बजे। सिग्नल टूटा—विश्वासघात की राख से ही किंवदंती जन्म लेती है।',
    duration: 9.0,
  },
  {
    title: 'THE VALLEY OF SHADOWS',
    caption: 'Dense forests, mist-covered rivers, abandoned villages & hostile outposts.',
    bnText: 'কুয়াশাচ্ছন্ন নদী, ঘন অরণ্য আর শত্রু-অধিকৃত দুর্গের ভেতর বেঁচে থাকার লড়াই।',
    hiText: 'कोहरे से ढकी नदियाँ, घने जंगल और शत्रु चौकियों के बीच जीवित रहने का संघर्ष।',
    duration: 8.4,
  },
  {
    title: 'CALLSIGN: IMMORTAL-ZERO',
    caption: 'An operator erased by his own command. A past carved in bone and steel.',
    bnText: 'কলসাইন ইমর্টাল-জিরো—নিজের কমান্ডের হাতে মুছে ফেলা এক অপ্রতিরোধ্য যোদ্ধা।',
    hiText: 'कॉलसाइन इम्मोर्टल-ज़ीरो—अपने ही कमांड द्वारा मिटाया गया एक अजेय योद्धा।',
    duration: 8.6,
  },
  {
    title: 'NEVER ALONE — KODA',
    caption: 'Through isolation and fire, one bond cannot be broken.',
    bnText: 'আগুন আর একাকিত্বের মাঝেও এক অটুট বন্ধন—তোমার বিশ্বস্ত সঙ্গী কোডা।',
    hiText: 'आग और अकेलेपन के बीच भी एक अटूट बंधन—तुम्हारा वफ़ादार साथी कोडा।',
    duration: 8.2,
  },
  {
    title: 'BUILD A SQUAD · QUESTION TRUST',
    caption: 'Nightingale. Viper. Anvil. Every choice reshapes loyalty and survival.',
    bnText: 'মিরা, ভাইপার আর ভিক্টর—তোমার প্রতিটি সিদ্ধান্ত নির্ধারণ করবে আনুগত্য আর পরিণতি।',
    hiText: 'मीरा, वाइपर और विक्टर—तुम्हारा हर निर्णय वफ़ादारी और परिणाम तय करेगा।',
    duration: 8.5,
  },
  {
    title: 'THRONE OF IMMORTALS',
    caption: 'SOME BETRAYALS CREATE LEGENDS.',
    bnText: 'থ্রোন অব ইমর্টালস—সত্য উন্মোচন করো, নয়তো ছাইয়ের সিংহাসনে বসো।',
    hiText: 'थ्रोन ऑफ़ इम्मोर्टल्स—सत्य उजागर करो, वरना राख के सिंहासन पर बैठो।',
    duration: 8.8,
  },
];

export const CAMP_MUSIC_TRACKS = [
  { name: 'Ashen Clearing (Acoustic Ambient)', mood: 'exploration' as const },
  { name: 'Mistfall Lament (Emotional Strings)', mood: 'emotional' as const },
  { name: 'Crypt Echoes (Suspenseful Drone)', mood: 'mystery' as const },
  { name: 'Bastion Assault (Cinematic Brass)', mood: 'combat' as const },
  { name: 'Throne of Immortals Theme (Epic)', mood: 'boss' as const },
];

export interface ColorblindHudPalette {
  label: string;
  description: string;
  enemy: string;
  boss: string;
  ally: string;
  koda: string;
  objective: string;
  intel: string;
  vehicle: string;
  healthHigh: string;
  healthLow: string;
  healthGhost: string;
  crosshair: string;
  crosshairDot: string;
  hitmarker: string;
  damageFlashRgba: string;
  warningBg: string;
  warningBorder: string;
  warningText: string;
}

export const COLORBLIND_HUD_PALETTES: Record<ColorblindMode, ColorblindHudPalette> = {
  none: {
    label: 'Standard (Off)',
    description: 'Default cinematic palette with warm gold objectives and crimson hostiles.',
    enemy: '#e25444',
    boss: '#ff2e2e',
    ally: '#6ad198',
    koda: '#72d2f0',
    objective: '#f5c762',
    intel: '#c58cff',
    vehicle: '#a7b6c4',
    healthHigh: '#6ad198',
    healthLow: '#dc4b3e',
    healthGhost: '#c48358',
    crosshair: '#e8e2d5',
    crosshairDot: '#f2d38a',
    hitmarker: '#ff4a3b',
    damageFlashRgba: '195, 36, 26',
    warningBg: 'rgba(127, 29, 29, 0.92)',
    warningBorder: '#f87171',
    warningText: '#fee2e2',
  },
  protanopia: {
    label: 'Protanopia (Red-Weak)',
    description: 'High-luminance orange-vermilion hostiles vs sky-blue allies & yellow objectives.',
    enemy: '#ff9500',
    boss: '#ff5e00',
    ally: '#38bdf8',
    koda: '#e0f2fe',
    objective: '#fde047',
    intel: '#f472b6',
    vehicle: '#cbd5e1',
    healthHigh: '#38bdf8',
    healthLow: '#ff9500',
    healthGhost: '#fbbf24',
    crosshair: '#f8fafc',
    crosshairDot: '#fde047',
    hitmarker: '#ff9500',
    damageFlashRgba: '245, 130, 16',
    warningBg: 'rgba(154, 52, 18, 0.94)',
    warningBorder: '#fb923c',
    warningText: '#ffedd5',
  },
  deuteranopia: {
    label: 'Deuteranopia (Green-Weak)',
    description: 'Amber-magenta hostiles separated cleanly from cyan allies & bright gold markers.',
    enemy: '#f97316',
    boss: '#e11d48',
    ally: '#22d3ee',
    koda: '#bae6fd',
    objective: '#facc15',
    intel: '#d946ef',
    vehicle: '#cbd5e1',
    healthHigh: '#22d3ee',
    healthLow: '#f97316',
    healthGhost: '#fb923c',
    crosshair: '#f8fafc',
    crosshairDot: '#facc15',
    hitmarker: '#f97316',
    damageFlashRgba: '234, 88, 12',
    warningBg: 'rgba(154, 52, 18, 0.94)',
    warningBorder: '#fb923c',
    warningText: '#ffedd5',
  },
  tritanopia: {
    label: 'Tritanopia (Blue-Weak)',
    description: 'Crimson-rose hostiles paired with vivid turquoise allies & stark white-peach markers.',
    enemy: '#ff3b5c',
    boss: '#ff004c',
    ally: '#2dd4bf',
    koda: '#99f6e4',
    objective: '#ffb4a2',
    intel: '#f8fafc',
    vehicle: '#d1d5db',
    healthHigh: '#2dd4bf',
    healthLow: '#ff3b5c',
    healthGhost: '#fb7185',
    crosshair: '#ffffff',
    crosshairDot: '#2dd4bf',
    hitmarker: '#ff3b5c',
    damageFlashRgba: '225, 29, 72',
    warningBg: 'rgba(136, 19, 55, 0.94)',
    warningBorder: '#fb7185',
    warningText: '#ffe4e6',
  },
  high_contrast: {
    label: 'High Contrast',
    description: 'Maximum luminance separation for bright outdoor mobile play & low-vision clarity.',
    enemy: '#ff2a55',
    boss: '#ff00ff',
    ally: '#00f5d4',
    koda: '#7bf1a8',
    objective: '#ffe600',
    intel: '#ffffff',
    vehicle: '#e2e8f0',
    healthHigh: '#00f5d4',
    healthLow: '#ff2a55',
    healthGhost: '#ffe600',
    crosshair: '#ffffff',
    crosshairDot: '#ffe600',
    hitmarker: '#ff2a55',
    damageFlashRgba: '255, 42, 85',
    warningBg: 'rgba(112, 0, 38, 0.96)',
    warningBorder: '#ff4d79',
    warningText: '#ffffff',
  },
};

export interface LightingMoodProfile {
  id: LightingMood;
  label: string;
  tagline: string;
  zenithHex: number;
  horizonHex: number;
  sunGlowHex: number;
  cloudLitHex: number;
  cloudShadowHex: number;
  fogHex: number;
  fogDensity: number;
  sunLightHex: number;
  sunIntensity: number;
  sunElevation: number; // 0..1
  sunAzimuthDeg: number;
  hemiSkyHex: number;
  hemiGroundHex: number;
  hemiIntensity: number;
  rimHex: number;
  rimMultiplier: number;
  dustHex: number;
  exposure: number;
}

export const LIGHTING_MOOD_CATALOG: Record<LightingMood, LightingMoodProfile> = {
  golden_hour: {
    id: 'golden_hour',
    label: 'Golden Hour',
    tagline: 'GTA 6-inspired warm golden-apricot sunset, cerulean zenith & sunlit valley haze.',
    zenithHex: 0x2278d4,
    horizonHex: 0xffc670,
    sunGlowHex: 0xffd882,
    cloudLitHex: 0xffecc4,
    cloudShadowHex: 0x5c7ea8,
    fogHex: 0xd4aa7e,
    fogDensity: 0.0029,
    sunLightHex: 0xffc06c,
    sunIntensity: 1.22,
    sunElevation: 0.28,
    sunAzimuthDeg: -142,
    hemiSkyHex: 0x7cb8e8,
    hemiGroundHex: 0x453525,
    hemiIntensity: 0.34,
    rimHex: 0xffb45c,
    rimMultiplier: 0.45,
    dustHex: 0xffe0a4,
    exposure: 0.78,
  },
  vibrant_day: {
    id: 'vibrant_day',
    label: 'Vibrant Day',
    tagline: 'Crisp highland alpine sun, azure skies, emerald forests & sparkling water.',
    zenithHex: 0x165cb0,
    horizonHex: 0x8eceef,
    sunGlowHex: 0xffeab8,
    cloudLitHex: 0xf6f8fb,
    cloudShadowHex: 0x5e7e9e,
    fogHex: 0x92bdd9,
    fogDensity: 0.0027,
    sunLightHex: 0xffedd0,
    sunIntensity: 1.25,
    sunElevation: 0.56,
    sunAzimuthDeg: 28,
    hemiSkyHex: 0x8cc6f2,
    hemiGroundHex: 0x3e4c32,
    hemiIntensity: 0.36,
    rimHex: 0x7ac6f5,
    rimMultiplier: 0.40,
    dustHex: 0xfff0c8,
    exposure: 0.78,
  },
  neon_dusk: {
    id: 'neon_dusk',
    label: 'Neon Dusk',
    tagline: 'Electric magenta-violet twilight, warm amber horizon & dramatic rim shadows.',
    zenithHex: 0x16143b,
    horizonHex: 0xd94e7a,
    sunGlowHex: 0xff7e5f,
    cloudLitHex: 0xff8fab,
    cloudShadowHex: 0x2a2452,
    fogHex: 0x52365d,
    fogDensity: 0.0044,
    sunLightHex: 0xff8b6b,
    sunIntensity: 1.15,
    sunElevation: 0.14,
    sunAzimuthDeg: -56,
    hemiSkyHex: 0x6a5ca8,
    hemiGroundHex: 0x2d2438,
    hemiIntensity: 0.32,
    rimHex: 0x5eead4,
    rimMultiplier: 0.50,
    dustHex: 0xffb3c7,
    exposure: 0.78,
  },
  tactical_fog: {
    id: 'tactical_fog',
    label: 'Tactical Fog',
    tagline: 'Classic stealth mountain mist with steel-blue atmosphere & crisp silhouettes.',
    zenithHex: 0x2e455c,
    horizonHex: 0x89a1b2,
    sunGlowHex: 0xffe0b4,
    cloudLitHex: 0xc8d6e0,
    cloudShadowHex: 0x495b6c,
    fogHex: 0x6a8090,
    fogDensity: 0.0072,
    sunLightHex: 0xe2eaf2,
    sunIntensity: 1.15,
    sunElevation: 0.34,
    sunAzimuthDeg: 18,
    hemiSkyHex: 0x8ea8bd,
    hemiGroundHex: 0x3b443c,
    hemiIntensity: 0.34,
    rimHex: 0x9ec5e6,
    rimMultiplier: 0.42,
    dustHex: 0xd8e6f0,
    exposure: 0.78,
  },
};

export function getTranslatedText(
  text: string,
  translations: Partial<Record<SubtitleLanguage, string>> | undefined,
  lang: SubtitleLanguage,
): string {
  if (lang === 'en' || !translations) return text;
  return translations[lang] ?? text;
}

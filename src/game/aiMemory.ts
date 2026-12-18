import { HudSnapshot, SquadmateId } from './types';

/**
 * Part 5 — Multi-Layer Game AI System (Layers 1 to 6):
 * - Layer 1: Character Behaviour AI (Unique personality, preferred style, goals, interaction preferences)
 * - Layer 2: Context Awareness (Location, chapter, recent choices, relationship state, current mission)
 * - Layer 3: Structured 4-Tier Memory System (Short-Term, Long-Term, Character, World/Mission)
 * - Layer 4: Controlled Emotional Behaviour Engine (8 states: trust, concern, confidence, uncertainty, happiness, disappointment, curiosity, loyalty)
 * - Layer 5: Optional Controlled Server-Side Gemini API Dialogue Assistance (validated structured output, canonical lore protection, local cache)
 * - Layer 6: 100% Offline Deterministic Intelligence (rich, personality-authentic fallback when offline or without external API)
 */

export type NpcEmotionState =
  | 'trust'
  | 'concern'
  | 'confidence'
  | 'uncertainty'
  | 'happiness'
  | 'disappointment'
  | 'curiosity'
  | 'loyalty';

export interface NpcCharacterBehaviorProfile {
  id: SquadmateId | 'koda';
  name: string;
  callsign: string;
  role: string;
  personalityTraits: string[];
  dialogueStyle: string;
  currentGoal: string;
  interactionPreference: string;
  characterMemory: string[];
}

export interface NpcMultiLayerState {
  profile: NpcCharacterBehaviorProfile;
  emotion: NpcEmotionState;
  shortTermMemory: string[];
  longTermMemory: string[];
  worldAndMissionMemory: string[];
  suggestedPrompts: string[];
}

export interface DynamicDialogueReply {
  speakerId: SquadmateId | 'koda';
  speakerName: string;
  reply: string;
  emotion: NpcEmotionState;
  memoryRecorded: string;
  source: 'gemini-cloud' | 'offline-deterministic';
}

export const NPC_BEHAVIOR_PROFILES: Record<SquadmateId | 'koda', NpcCharacterBehaviorProfile> = {
  mira: {
    id: 'mira',
    name: 'Capt. Mira Vance',
    callsign: 'SPECTRE-2',
    role: 'Recon & Cryptography Officer',
    personalityTraits: ['Analytical', 'Vigilant', 'Protective of squad & Koda'],
    dialogueStyle: 'Precise military intelligence cadence with guarded warmth',
    currentGoal: 'Decrypt Operation Eclipse logs and expose Colonel Vane’s false-flag order',
    interactionPreference: 'Values hard evidence, Crypt intel clues, and tactical discipline',
    characterMemory: [
      'Survived the Night of Ash ambush at Sector Zero alongside Kaelen Voss.',
      'Intercepted encrypted Iron Directorate transmissions pointing to Bastion Black.',
    ],
  },
  viper: {
    id: 'viper',
    name: 'Sgt. Devraj "Viper" Rao',
    callsign: 'VIPER-4',
    role: 'Heavy Ordnance & Vehicle Specialist',
    personalityTraits: ['Pragmatic', 'Fiercely loyal', 'Dry battlefield humor'],
    dialogueStyle: 'Direct, grounded engineering and combat-readiness reports',
    currentGoal: 'Keep the Nomad 4x4, Goliath Truck, and Wraith-Hawk Gunship combat-ready',
    interactionPreference: 'Respects decisive action, vehicle maintenance, and frontline courage',
    characterMemory: [
      'Extracted Koda from an Ash Marauder blockade near Kravna Hollow.',
      'Rebuilt the Ashen Clearing perimeter defense grid from salvaged depot parts.',
    ],
  },
  viktor: {
    id: 'viktor',
    name: 'Lt. Viktor Orlov',
    callsign: 'WARDEN-7',
    role: 'Former Directorate Defector',
    personalityTraits: ['Haunted', 'Remorseful', 'Secretive under pressure'],
    dialogueStyle: 'Low, conflicted confessions carrying the weight of past betrayal',
    currentGoal: 'Atone for transmitting the Sector Zero coordinates under Colonel Vane’s coercion',
    interactionPreference: 'Responds deeply to mercy and trust; turns fatalistic if condemned',
    characterMemory: [
      'Coerced by Colonel Merek Vane into leaking Unit Immortal’s extraction route.',
      'Holds the master security cipher to the Immortal Crypt and Bastion Black command bunker.',
    ],
  },
  koda: {
    id: 'koda',
    name: 'KODA',
    callsign: 'K9-ALPHA',
    role: 'Service German Shepherd Companion',
    personalityTraits: ['Unwavering loyalty', 'Acute environmental scent-tracking', 'Expressive'],
    dialogueStyle: 'Expressive canine vocalizations, posture shifts, and scent alerts',
    currentGoal: 'Guard Kaelen Voss, track hidden Crypt caches, and bolster camp morale',
    interactionPreference: 'Thrives on petting, regular feeding, and joint wilderness scouting',
    characterMemory: [
      'Found Kaelen Voss unconscious in the snow after the Night of Ash.',
      'Never leaves Kaelen’s flank across forest, river, or vehicle deployments.',
    ],
  },
};

/**
 * Pure deterministic evaluator computing Layer 4 Emotional State from relationship trust,
 * story flags, Koda bond, and mission progress.
 */
export function evaluateNpcEmotion(
  id: SquadmateId | 'koda',
  trustOrBond: number,
  storyFlags: string[],
  intelFound: number,
): NpcEmotionState {
  if (id === 'koda') {
    if (trustOrBond >= 80) return 'loyalty';
    if (trustOrBond >= 55) return 'happiness';
    if (trustOrBond >= 35) return 'curiosity';
    return 'concern';
  }

  if (id === 'viktor') {
    if (storyFlags.includes('spared_viktor')) return 'loyalty';
    if (storyFlags.includes('condemned_viktor')) return 'disappointment';
    if (trustOrBond < 45) return 'uncertainty';
    return 'concern';
  }

  if (id === 'mira') {
    if (intelFound >= 3) return 'confidence';
    if (trustOrBond >= 80) return 'loyalty';
    if (trustOrBond >= 62) return 'trust';
    if (trustOrBond < 45) return 'concern';
    return 'curiosity';
  }

  // Viper
  if (trustOrBond >= 80) return 'loyalty';
  if (trustOrBond >= 65) return 'confidence';
  if (trustOrBond >= 50) return 'trust';
  if (trustOrBond < 40) return 'disappointment';
  return 'concern';
}

/**
 * Builds the 6-Layer NPC Memory & Context snapshot for inspection and dialogue generation.
 */
export function buildNpcMultiLayerState(
  id: SquadmateId | 'koda',
  hud: HudSnapshot,
  customShortTermLog: string[] = [],
): NpcMultiLayerState {
  const profile = NPC_BEHAVIOR_PROFILES[id];
  const sq = hud.squad.find((s) => s.id === id);
  const trustMetric = id === 'koda' ? hud.koda.bondLevel * 20 + hud.koda.morale * 0.3 : (sq?.trust ?? 65);
  const emotion = evaluateNpcEmotion(id, trustMetric, hud.storyFlags, hud.intelFound);

  const shortTermMemory: string[] = [
    ...customShortTermLog.slice(-3),
    `Active Operation: ${hud.missionTitle} (${hud.objectiveProgress})`,
    `Current Conditions: ${hud.weather.toUpperCase()} · ${hud.season.toUpperCase()} · Koda Bond LV.${hud.koda.bondLevel}`,
  ];

  const longTermMemory: string[] = [];
  if (hud.storyFlags.includes('trusted_mira')) {
    longTermMemory.push('Kaelen shared the encrypted Night of Ash black-box coordinates with Capt. Mira.');
  }
  if (hud.storyFlags.includes('spared_viktor')) {
    longTermMemory.push('Kaelen chose mercy and spared Lt. Viktor Orlov after the Fuel Depot confession.');
  } else if (hud.storyFlags.includes('condemned_viktor')) {
    longTermMemory.push('Kaelen locked Lt. Viktor Orlov under armed guard for his involvement in Sector Zero.');
  }
  if (hud.intelFound > 0) {
    longTermMemory.push(`Recovered ${hud.intelFound} of ${hud.totalIntel} classified Operation Eclipse dossiers.`);
  }
  if (longTermMemory.length === 0) {
    longTermMemory.push('Squad trust is still being forged in the wake of the Kravna Basin ambush.');
  }

  const worldAndMissionMemory: string[] = [
    `Completed Operations: ${hud.completedMissions.length > 0 ? hud.completedMissions.join(', ') : 'Campaign Opening (Act I)'}`,
    `Endings Unlocked: ${hud.unlockedEndings.length} / 4`,
  ];

  const suggestedPrompts =
    id === 'mira'
      ? [
          'What do the decrypted Operation Eclipse logs reveal about Colonel Vane?',
          'How should we approach the next sector without alerting Iron Directorate patrols?',
          'How is Koda holding up in this weather?',
        ]
      : id === 'viper'
        ? [
            'Which military vehicle is best suited for our current objective?',
            'Give me a tactical assessment of the enemy factions in Kravna Basin.',
            'Do you trust Viktor Orlov after what happened at the depot?',
          ]
        : id === 'viktor'
          ? [
              'Tell me the truth about why Colonel Vane ordered the Night of Ash betrayal.',
              'What defenses are waiting inside Bastion Black?',
              'How do we unlock the Immortal Crypt?',
            ]
          : [
              'Check Koda’s scent trail and perimeter alertness.',
              'Offer Koda praise and check companion bond.',
            ];

  return {
    profile,
    emotion,
    shortTermMemory,
    longTermMemory,
    worldAndMissionMemory,
    suggestedPrompts,
  };
}

/**
 * Layer 6 — 100% Offline Deterministic NPC Dialogue Generator.
 * Guarantees instant, canon-accurate, personality-authentic dialogue when offline
 * or when the optional server-side Gemini endpoint is unavailable.
 */
export function generateOfflineSquadResponse(
  id: SquadmateId | 'koda',
  playerPrompt: string,
  hud: HudSnapshot,
): DynamicDialogueReply {
  const layerState = buildNpcMultiLayerState(id, hud);
  const q = playerPrompt.toLowerCase();
  let reply = '';

  if (id === 'koda') {
    reply =
      hud.koda.bondLevel >= 3
        ? '*Koda presses his muzzle against your gauntlet with an eager low bark (Bond LV.' +
          hud.koda.bondLevel +
          '), ears locked toward the northern tree line for hidden Crypt trails.*'
        : '*Koda gives an attentive two-note bark, tail wagging beside the Ashen Clearing fire as he watches your next move.*';
  } else if (id === 'mira') {
    if (q.includes('eclipse') || q.includes('vane') || q.includes('log') || q.includes('crypt')) {
      reply =
        hud.intelFound >= 2
          ? `With ${hud.intelFound}/${hud.totalIntel} Crypt dossiers recovered, the pattern is undeniable, Ash. Colonel Vane staged the Sector Zero ambush to erase Unit Immortal and seize the basin warheads.`
          : `The signal traces all lead back to Colonel Vane’s command bunker at Bastion Black. Recover all ${hud.totalIntel} Crypt dossiers in the northwest ruins so we can broadcast the truth.`;
    } else if (q.includes('koda') || q.includes('weather')) {
      reply = `Koda’s bond is at Level ${hud.koda.bondLevel} and he hasn't taken his eyes off your flank. Even in this ${hud.weather} front, his scent-tracking gives us a 30-meter early warning.`;
    } else {
      reply = `My telemetry on ${hud.missionTitle} shows Iron Directorate patrols shifting along the ridge. Stay low, use the pine cover, and let’s keep our trust intact.`;
    }
  } else if (id === 'viper') {
    if (q.includes('vehicle') || q.includes('jeep') || q.includes('heli') || q.includes('truck') || q.includes('boat')) {
      reply =
        'The Nomad 4x4 Jeep outside camp is primed for fast forest trails, the River Patrol Boat handles Mistfall River, and the Wraith-Hawk Gunship at the northeast helipad owns the skies.';
    } else if (q.includes('viktor') || q.includes('betray')) {
      reply = hud.storyFlags.includes('spared_viktor')
        ? 'You spared Viktor at Fuel Depot K-7, Ash. I still keep one eye on him, but his cipher codes for Bastion Black are genuine.'
        : 'Viktor leaked our extraction route under Vane’s threat. Whether you spare him or lock him down when we hit Fuel Depot K-7 is your call, Commander.';
    } else {
      reply = `Iron Directorate regulars hold the roads, Ash Marauders ambush in the timber, and Obsidian Syndicate snipers guard Bastion Black. Keep your VX-47 Carbine loaded and Koda close.`;
    }
  } else {
    // Viktor Orlov
    if (q.includes('betray') || q.includes('vane') || q.includes('why')) {
      reply =
        'Vane held my family at Sector Zero and forced me to transmit your extraction grid. I never knew he intended to wipe out Unit Immortal—I stayed behind in Kravna Basin to help you bring him down.';
    } else if (q.includes('crypt') || q.includes('secret')) {
      reply =
        'The Immortal Crypt lies at (-64, 44) beyond the western pines. Collect all three black-box dossiers before confronting Vane if you want to expose Operation Eclipse to the world.';
    } else {
      reply = hud.storyFlags.includes('spared_viktor')
        ? 'You gave me a second chance when I deserved a firing squad, Ash. My Bastion Black override key is yours until the end.'
        : 'Every hour in this valley reminds me of what we lost on the Night of Ash. Let me prove my loyalty against Vane’s guards.';
    }
  }

  return {
    speakerId: id,
    speakerName: layerState.profile.name,
    reply,
    emotion: layerState.emotion,
    memoryRecorded: `Discussed: "${playerPrompt.slice(0, 48)}"`,
    source: 'offline-deterministic',
  };
}

const MAX_DIALOGUE_CACHE = 60;
const dialogueCache = new Map<string, DynamicDialogueReply>();

function setBoundedCache(key: string, value: DynamicDialogueReply): void {
  if (dialogueCache.size >= MAX_DIALOGUE_CACHE) {
    const oldestKey = dialogueCache.keys().next().value;
    if (oldestKey !== undefined) dialogueCache.delete(oldestKey);
  }
  dialogueCache.set(key, value);
}

/**
 * Layer 5 & 6 Coordinator: Queries `/api/npc-dialogue` (server-side Gemini API with structured schema)
 * when online, with a strict timeout and automatic fallback to Layer 6 deterministic intelligence.
 */
let staticHostApiUnavailable = false;

export async function requestNpcDynamicDialogue(
  id: SquadmateId | 'koda',
  playerPrompt: string,
  hud: HudSnapshot,
): Promise<DynamicDialogueReply> {
  const cleanPrompt = playerPrompt.trim() || 'Status report on our current mission.';
  const cacheKey = `${id}::${hud.missionId}::${hud.intelFound}::${hud.storyFlags.join(',')}::${cleanPrompt.toLowerCase()}`;
  const cached = dialogueCache.get(cacheKey);
  if (cached) return cached;

  // Native Capacitor APK, Koda, offline browser, or static host without /api: return instant deterministic dialogue
  const isNativeCapacitor =
    typeof window !== 'undefined' &&
    Boolean(
      (
        window as unknown as {
          Capacitor?: {
            isNativePlatform?: () => boolean;
          };
        }
      ).Capacitor?.isNativePlatform?.(),
    );

  if (
    staticHostApiUnavailable ||
    isNativeCapacitor ||
    id === 'koda' ||
    (typeof navigator !== 'undefined' && !navigator.onLine)
  ) {
    const local = generateOfflineSquadResponse(id, cleanPrompt, hud);
    setBoundedCache(cacheKey, local);
    return local;
  }

  const layerState = buildNpcMultiLayerState(id, hud);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 7000);

  try {
    const res = await fetch('/api/npc-dialogue', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        speakerId: id,
        emotion: layerState.emotion,
        shortTermMemory: layerState.shortTermMemory,
        longTermMemory: layerState.longTermMemory,
        playerPrompt: cleanPrompt,
      }),
    });
    clearTimeout(timeout);

    if (!res.ok) {
      if (res.status === 404) {
        staticHostApiUnavailable = true;
      }
      const fallback = generateOfflineSquadResponse(id, cleanPrompt, hud);
      setBoundedCache(cacheKey, fallback);
      return fallback;
    }

    const data = (await res.json()) as {
      reply?: string;
      emotion?: NpcEmotionState;
      memoryTag?: string;
    };

    if (data && typeof data.reply === 'string' && data.reply.trim().length > 8) {
      const validEmotions: NpcEmotionState[] = [
        'trust',
        'concern',
        'confidence',
        'uncertainty',
        'happiness',
        'disappointment',
        'curiosity',
        'loyalty',
      ];
      const safeEmotion =
        data.emotion && validEmotions.includes(data.emotion) ? data.emotion : layerState.emotion;

      const result: DynamicDialogueReply = {
        speakerId: id,
        speakerName: layerState.profile.name,
        reply: data.reply.trim(),
        emotion: safeEmotion,
        memoryRecorded: data.memoryTag || `Asked: "${cleanPrompt.slice(0, 44)}"`,
        source: 'gemini-cloud',
      };
      setBoundedCache(cacheKey, result);
      return result;
    }
  } catch {
    clearTimeout(timeout);
  }

  const fallback = generateOfflineSquadResponse(id, cleanPrompt, hud);
  setBoundedCache(cacheKey, fallback);
  return fallback;
}

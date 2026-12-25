import { bengaliVoice, type VoiceAvailabilitySnapshot, type VoiceSpeakRequest } from './bengaliVoice';
import { MISSION_BN_BRIEFINGS, MISSIONS, WORLD_LANDMARKS } from './data';
import { MISTFALL_BRIDGE_DECK } from './rules';
import type {
  GamePhase,
  GuideBotStatus,
  GuideHudState,
  GuideMessage,
  GuideMessageKind,
  VoiceLanguage,
  VoicePriority,
} from './types';

export interface RestrictedZoneDef {
  id: string;
  name: string;
  nameBn: string;
  x: number;
  z: number;
  radius: number;
  unlockCondition: string;
  unlockConditionBn: string;
  isUnlocked: (
    missionId: string,
    completedMissions: readonly string[],
    campaignCompleted: boolean,
  ) => boolean;
}

export const RESTRICTED_ZONES: readonly RestrictedZoneDef[] = [
  {
    id: 'fuel_depot_k7',
    name: 'Fuel Depot K-7',
    nameBn: 'ফুয়েল ডিপো কে-৭',
    x: 56,
    z: 18,
    radius: 20,
    unlockCondition: 'Complete Act I (Ashes of Isolation)',
    unlockConditionBn: 'অ্যাক্ট ১ সম্পূর্ণ করলে',
    isUnlocked: (missionId, completedMissions, campaignCompleted) =>
      campaignCompleted ||
      missionId !== 'm1_ashes' ||
      completedMissions.includes('m1_ashes'),
  },
  {
    id: 'bastion_black',
    name: 'Bastion Black',
    nameBn: 'ব্যাস্টিয়ন ব্ল্যাক',
    x: -12,
    z: -76,
    radius: 26,
    unlockCondition: 'Complete Act III (The Fractured Oath)',
    unlockConditionBn: 'অ্যাক্ট ৩ সম্পূর্ণ করলে',
    isUnlocked: (missionId, completedMissions, campaignCompleted) =>
      campaignCompleted ||
      missionId === 'm4_throne' ||
      completedMissions.includes('m3_betrayal'),
  },
];

export type DamageSourceKind = 'player' | 'enemy' | 'environment';
export type TargetAffiliation = 'hostile' | 'friendly' | 'neutral' | 'companion';

export interface FriendlyFireCheckResult {
  allowed: boolean;
  reason?: 'companion_protected' | 'friendly_fire_blocked';
}

/**
 * Rule C pure damage gate: blocks player-originated damage against friendly/neutral NPCs
 * and Koda, while allowing normal combat against hostile targets.
 */
export function canApplyPlayerDamage(
  source: DamageSourceKind,
  targetAffiliation: TargetAffiliation,
): FriendlyFireCheckResult {
  if (source !== 'player') return { allowed: true };
  if (targetAffiliation === 'hostile') return { allowed: true };
  if (targetAffiliation === 'companion') {
    return { allowed: false, reason: 'companion_protected' };
  }
  return { allowed: false, reason: 'friendly_fire_blocked' };
}

export interface RestrictedZoneCheckResult {
  blocked: boolean;
  nearWarning: boolean;
  zone: RestrictedZoneDef | null;
  pushX: number;
  pushZ: number;
  distanceToCenter: number;
}

/**
 * Rule D pure zone guardrail: checks whether `(x, z)` violates any progression-locked zone
 * and computes a smooth outward pushback coordinate outside the perimeter.
 */
export function checkRestrictedZoneBoundary(
  x: number,
  z: number,
  missionId: string,
  completedMissions: readonly string[],
  campaignCompleted: boolean,
): RestrictedZoneCheckResult {
  let nearestWarningZone: RestrictedZoneDef | null = null;
  let nearestWarningDist = Infinity;

  for (const zone of RESTRICTED_ZONES) {
    if (zone.isUnlocked(missionId, completedMissions, campaignCompleted)) continue;

    const dx = x - zone.x;
    const dz = z - zone.z;
    const dist = Math.hypot(dx, dz);

    if (dist < zone.radius) {
      const nx = dist > 0.001 ? dx / dist : 0;
      const nz = dist > 0.001 ? dz / dist : 1;
      const safeRadius = zone.radius + 1.35;
      return {
        blocked: true,
        nearWarning: true,
        zone,
        pushX: zone.x + nx * safeRadius,
        pushZ: zone.z + nz * safeRadius,
        distanceToCenter: dist,
      };
    }

    if (dist < zone.radius + 14 && dist < nearestWarningDist) {
      nearestWarningDist = dist;
      nearestWarningZone = zone;
    }
  }

  return {
    blocked: false,
    nearWarning: nearestWarningZone !== null,
    zone: nearestWarningZone,
    pushX: x,
    pushZ: z,
    distanceToCenter: nearestWarningDist,
  };
}

export interface GuideTickContext {
  phase: GamePhase;
  missionId: string;
  objectiveDistance: number;
  alertLevel: 'clear' | 'suspicious' | 'combat' | 'boss';
  hp: number;
  maxHp: number;
  ammoInMag: number;
  reserveAmmo: number;
  completedMissions: readonly string[];
  campaignCompleted: boolean;
  isInVehicle?: boolean;
}

type SpeakFn = (req: VoiceSpeakRequest) => boolean;

const MESSAGE_DURATION_MS: Record<GuideMessageKind, number> = {
  briefing: 8500,
  guidance: 7500,
  wrong_way: 6800,
  friendly_fire: 5800,
  locked_zone: 6800,
  zone_unlocked: 6800,
  combat_tip: 6200,
};

export class KavachGuideBot {
  private enabled = true;
  private activeMessage: GuideMessage | null = null;
  private compassPulseTimer = 0;
  private lockedZoneWarningName: string | null = null;

  private briefedMissions = new Set<string>();
  private knownLockedZones = new Set<string>();
  private ruleCooldowns = new Map<string, number>();

  // Wrong-way drift tracking (Rule B: >35m drift sustained >8s outside combat)
  private wrongWayMissionId = '';
  private bestObjectiveDist = Infinity;
  private wrongWayStartMs: number | null = null;

  private speaker: SpeakFn;

  constructor(speaker?: SpeakFn) {
    this.speaker = speaker ?? ((req) => bengaliVoice.speak(req));
  }

  public setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled) {
      this.activeMessage = null;
      this.compassPulseTimer = 0;
      this.lockedZoneWarningName = null;
    }
  }

  public isEnabled(): boolean {
    return this.enabled;
  }

  public resetCampaignState(
    missionId: string,
    completedMissions: readonly string[],
    campaignCompleted: boolean,
  ): void {
    this.briefedMissions.clear();
    this.ruleCooldowns.clear();
    this.activeMessage = null;
    this.compassPulseTimer = 0;
    this.lockedZoneWarningName = null;
    this.wrongWayMissionId = missionId;
    this.bestObjectiveDist = Infinity;
    this.wrongWayStartMs = null;

    this.knownLockedZones.clear();
    for (const zone of RESTRICTED_ZONES) {
      if (!zone.isUnlocked(missionId, completedMissions, campaignCompleted)) {
        this.knownLockedZones.add(zone.id);
      }
    }
  }

  public setLockedZoneWarning(zoneName: string | null): void {
    this.lockedZoneWarningName = zoneName;
  }

  public stepTimers(dt: number, nowMs = Date.now()): void {
    if (this.compassPulseTimer > 0) {
      this.compassPulseTimer = Math.max(0, this.compassPulseTimer - dt);
    }
    if (this.activeMessage && nowMs >= this.activeMessage.expiresAt) {
      this.activeMessage = null;
    }
  }

  /**
   * Rule A (Part 1): Automatic mission briefing spoken once per mission start.
   */
  public onMissionStarted(missionId: string, nowMs = Date.now()): GuideMessage | null {
    this.wrongWayMissionId = missionId;
    this.bestObjectiveDist = Infinity;
    this.wrongWayStartMs = null;

    if (!this.enabled) return null;
    if (this.briefedMissions.has(missionId)) return null;
    this.briefedMissions.add(missionId);

    const brief = MISSION_BN_BRIEFINGS[missionId];
    if (!brief) return null;

    return this.emitMessage(
      {
        ruleId: `mission_brief_${missionId}`,
        kind: 'briefing',
        priority: 'normal',
        bnText: brief.briefingBn,
        enText: brief.briefingEn,
        pulseCompass: true,
      },
      nowMs,
      0,
    );
  }

  /**
   * Rule A (Part 2): Manual on-demand guidance via HUD Ask Guide button or `KeyK`.
   */
  public requestGuidance(
    missionId: string,
    objectiveDistance: number,
    nowMs = Date.now(),
  ): GuideMessage | null {
    if (!this.enabled) return null;
    const brief = MISSION_BN_BRIEFINGS[missionId];
    const distRounded = Math.max(0, Math.round(objectiveDistance));

    const bnText = brief
      ? `${brief.guidanceBn} লক্ষ্যবস্তু (${brief.destinationBn}) এখন প্রায় ${distRounded} মিটার দূরে।`
      : `বর্তমান লক্ষ্যের দিকে এগিয়ে যাও। লক্ষ্যবস্তু এখন প্রায় ${distRounded} মিটার দূরে।`;

    const enText = brief
      ? `${brief.guidanceEn} Target (${brief.destinationEn}) is approximately ${distRounded}m away.`
      : `Advance toward your active waypoint, approximately ${distRounded} meters away.`;

    return this.emitMessage(
      {
        ruleId: 'manual_ask_guide',
        kind: 'guidance',
        priority: 'critical',
        bnText,
        enText,
        pulseCompass: true,
      },
      nowMs,
      1800,
    );
  }

  /**
   * Rule C: Friendly-fire & Koda protection alert.
   */
  public onFriendlyFireAttempt(
    targetName: string,
    isKoda: boolean,
    nowMs = Date.now(),
  ): GuideMessage | null {
    if (!this.enabled) return null;
    const ruleId = isKoda ? 'friendly_fire_koda' : `friendly_fire_${targetName.toLowerCase()}`;
    const bnText = isKoda
      ? 'সতর্ক হও! কোডা তোমার বিশ্বস্ত সঙ্গী—ওর দিকে গুলি চালিও না। কেবল শত্রুদের নিশানা করো।'
      : `সাবধান! ${targetName} তোমার দলের সদস্য—মিত্রদের ওপর গুলি চালিও না। কেবল শত্রুদের আক্রমণ করো।`;
    const enText = isKoda
      ? 'Hold fire! Koda is your loyal companion—do not shoot him. Engage hostiles only.'
      : `Hold fire! ${targetName} is an ally—friendly fire is blocked. Target hostiles only.`;

    return this.emitMessage(
      {
        ruleId,
        kind: 'friendly_fire',
        priority: 'critical',
        bnText,
        enText,
        pulseCompass: false,
      },
      nowMs,
      12_000,
    );
  }

  /**
   * Rule C (Target Awareness): Warn calmly when player holds aim on Koda or an ally before firing.
   */
  public onFriendlyTargetAimed(
    targetName: string,
    isKoda: boolean,
    nowMs = Date.now(),
  ): GuideMessage | null {
    if (!this.enabled) return null;
    const ruleId = isKoda ? 'friendly_aim_koda' : `friendly_aim_${targetName.toLowerCase()}`;
    const bnText = isKoda
      ? 'সাবধান! Koda তোমার সঙ্গী। ওকে লক্ষ্য কোরো না!'
      : `সাবধান! ${targetName} শত্রু নয়—নিজের সঙ্গী বা নিরীহ কাউকে আক্রমণ কোরো না!`;
    const enText = isKoda
      ? 'Careful! Koda is your companion—do not aim at him.'
      : `Careful! ${targetName} is not a hostile—do not target allies or neutrals.`;

    return this.emitMessage(
      {
        ruleId,
        kind: 'friendly_fire',
        priority: 'critical',
        bnText,
        enText,
        pulseCompass: false,
      },
      nowMs,
      14_000,
    );
  }

  /**
   * Rule D (Part 1): Locked zone entry warning.
   */
  public onRestrictedZoneEntry(
    zone: RestrictedZoneDef,
    nowMs = Date.now(),
  ): GuideMessage | null {
    this.lockedZoneWarningName = zone.name;
    if (!this.enabled) return null;

    const bnText = `${zone.nameBn} এলাকাটি এখন লক করা আছে। ${zone.unlockConditionBn} এই এলাকা খুলে যাবে—আগে বর্তমান মিশন সম্পূর্ণ করো।`;
    const enText = `${zone.name} is currently locked. ${zone.unlockCondition} to unlock access—complete your current mission first.`;

    return this.emitMessage(
      {
        ruleId: `locked_zone_${zone.id}`,
        kind: 'locked_zone',
        priority: 'critical',
        bnText,
        enText,
        pulseCompass: true,
      },
      nowMs,
      16_000,
    );
  }

  /**
   * Rule D (Part 2): Announce once when a previously locked zone becomes unlocked.
   */
  public syncZoneUnlocks(
    missionId: string,
    completedMissions: readonly string[],
    campaignCompleted: boolean,
    nowMs = Date.now(),
  ): GuideMessage | null {
    let unlockedZone: RestrictedZoneDef | null = null;
    for (const zone of RESTRICTED_ZONES) {
      const unlocked = zone.isUnlocked(missionId, completedMissions, campaignCompleted);
      if (unlocked && this.knownLockedZones.has(zone.id)) {
        this.knownLockedZones.delete(zone.id);
        unlockedZone = zone;
      } else if (!unlocked) {
        this.knownLockedZones.add(zone.id);
      }
    }

    if (!unlockedZone || !this.enabled) return null;
    if (this.lockedZoneWarningName === unlockedZone.name) {
      this.lockedZoneWarningName = null;
    }

    return this.emitMessage(
      {
        ruleId: `zone_unlocked_${unlockedZone.id}`,
        kind: 'zone_unlocked',
        priority: 'normal',
        bnText: `${unlockedZone.nameBn} এখন আনলক হয়েছে! তুমি এখন নতুন এই এলাকায় প্রবেশ করতে পারো।`,
        enText: `${unlockedZone.name} is now unlocked! You may advance into the sector.`,
        pulseCompass: true,
      },
      nowMs,
      5_000,
    );
  }

  /**
   * Periodic lightweight tick (~0.35s) evaluating Rule B (Wrong-Way) and Rule E (Combat Tips).
   */
  public evaluateTick(ctx: GuideTickContext, nowMs = Date.now()): GuideMessage | null {
    if (!this.enabled || ctx.phase !== 'playing') {
      this.wrongWayStartMs = null;
      return null;
    }

    // Rule D unlock detection
    const unlockMsg = this.syncZoneUnlocks(
      ctx.missionId,
      ctx.completedMissions,
      ctx.campaignCompleted,
      nowMs,
    );
    if (unlockMsg) return unlockMsg;

    // Rule B: Wrong-way detection (>35m farther from objective sustained >8s outside combat)
    const wrongWayMsg = this.evaluateWrongWay(ctx, nowMs);
    if (wrongWayMsg) return wrongWayMsg;

    // Rule E: Contextual low HP & empty ammo tips with generous cooldowns
    const tipMsg = this.evaluateCombatTips(ctx, nowMs);
    if (tipMsg) return tipMsg;

    return null;
  }

  private evaluateWrongWay(ctx: GuideTickContext, nowMs: number): GuideMessage | null {
    const inCombat = ctx.alertLevel === 'combat' || ctx.alertLevel === 'boss';
    if (inCombat || ctx.objectiveDistance <= 16) {
      this.wrongWayStartMs = null;
      if (ctx.missionId !== this.wrongWayMissionId) {
        this.wrongWayMissionId = ctx.missionId;
        this.bestObjectiveDist = ctx.objectiveDistance;
      } else if (ctx.objectiveDistance < this.bestObjectiveDist) {
        this.bestObjectiveDist = ctx.objectiveDistance;
      }
      return null;
    }

    if (ctx.missionId !== this.wrongWayMissionId || !Number.isFinite(this.bestObjectiveDist)) {
      this.wrongWayMissionId = ctx.missionId;
      this.bestObjectiveDist = ctx.objectiveDistance;
      this.wrongWayStartMs = null;
      return null;
    }

    // Moving closer resets best distance and clears wrong-way timer
    if (ctx.objectiveDistance < this.bestObjectiveDist - 2.5) {
      this.bestObjectiveDist = ctx.objectiveDistance;
      this.wrongWayStartMs = null;
      return null;
    }

    const driftMeters = ctx.objectiveDistance - this.bestObjectiveDist;
    const driftThreshold = ctx.isInVehicle ? 55 : 35;
    if (driftMeters > driftThreshold) {
      if (this.wrongWayStartMs === null) {
        this.wrongWayStartMs = nowMs;
      } else if (nowMs - this.wrongWayStartMs >= 8000) {
        // Reset baseline so it won't re-trigger immediately on next tick
        this.bestObjectiveDist = ctx.objectiveDistance;
        this.wrongWayStartMs = null;

        const brief = MISSION_BN_BRIEFINGS[ctx.missionId];
        const destBn = brief?.destinationBn ?? 'সক্রিয় লক্ষ্যবস্তু';
        const destEn = brief?.destinationEn ?? 'active objective';

        return this.emitMessage(
          {
            ruleId: 'wrong_way_alert',
            kind: 'wrong_way',
            priority: 'normal',
            bnText: `তুমি ভুল পথে যাচ্ছো! ঘুরে দাঁড়াও এবং কম্পাসের সোনালি চিহ্ন অনুসরণ করে ${destBn}-এর দিকে যাও।`,
            enText: `You are heading the wrong way! Turn around and follow the gold compass marker toward ${destEn}.`,
            pulseCompass: true,
          },
          nowMs,
          18_000,
        );
      }
    } else {
      this.wrongWayStartMs = null;
    }

    return null;
  }

  private evaluateCombatTips(ctx: GuideTickContext, nowMs: number): GuideMessage | null {
    if (ctx.maxHp > 0 && ctx.hp > 0 && ctx.hp / ctx.maxHp < 0.25) {
      const lowHpMsg = this.emitMessage(
        {
          ruleId: 'combat_tip_low_hp',
          kind: 'combat_tip',
          priority: 'ambient',
          bnText: 'তোমার স্বাস্থ্য অনেক কমে গেছে! দ্রুত কভারের আড়ালে যাও এবং নিজেকে সামলে নাও।',
          enText: 'Critical health! Take cover immediately and allow recovery.',
          pulseCompass: false,
        },
        nowMs,
        24_000,
      );
      if (lowHpMsg) return lowHpMsg;
    }

    if (ctx.ammoInMag === 0 && ctx.reserveAmmo === 0) {
      return this.emitMessage(
        {
          ruleId: 'combat_tip_empty_ammo',
          kind: 'combat_tip',
          priority: 'ambient',
          bnText: 'এই অস্ত্রের গুলি শেষ হয়ে গেছে! অন্য অস্ত্র বেছে নাও অথবা সাপ্লাই ক্রেট থেকে গোলাবারুদ নাও।',
          enText: 'Weapon out of ammunition! Switch weapons or resupply at a crate.',
          pulseCompass: false,
        },
        nowMs,
        22_000,
      );
    }

    return null;
  }

  private emitMessage(
    spec: {
      ruleId: string;
      kind: GuideMessageKind;
      priority: VoicePriority;
      bnText: string;
      enText: string;
      pulseCompass: boolean;
    },
    nowMs: number,
    cooldownMs: number,
  ): GuideMessage | null {
    const lastFired = this.ruleCooldowns.get(spec.ruleId) ?? -Infinity;
    if (cooldownMs > 0 && nowMs - lastFired < cooldownMs) {
      return null;
    }
    this.ruleCooldowns.set(spec.ruleId, nowMs);

    const duration = MESSAGE_DURATION_MS[spec.kind];
    const msg: GuideMessage = {
      id: `${spec.ruleId}_${nowMs}`,
      ruleId: spec.ruleId,
      kind: spec.kind,
      priority: spec.priority,
      speaker: 'KAVACH · Tactical AI',
      bnText: spec.bnText,
      enText: spec.enText,
      createdAt: nowMs,
      expiresAt: nowMs + duration,
      pulseCompass: spec.pulseCompass,
    };

    this.activeMessage = msg;
    if (spec.pulseCompass) {
      this.compassPulseTimer = Math.max(this.compassPulseTimer, 4.5);
    }

    this.speaker({
      id: msg.id,
      ruleId: msg.ruleId,
      priority: msg.priority,
      bnText: msg.bnText,
      enText: msg.enText,
      speakerId: 'kavach',
      expiresAt: msg.expiresAt,
    });

    return msg;
  }

  public getHudState(voiceSnap: VoiceAvailabilitySnapshot, nowMs = Date.now()): GuideHudState {
    const msg =
      this.activeMessage && nowMs < this.activeMessage.expiresAt ? this.activeMessage : null;

    let status: GuideBotStatus = 'ready';
    if (!this.enabled) {
      status = 'muted';
    } else if (voiceSnap.muted || !voiceSnap.enabled) {
      status = msg && (msg.kind === 'friendly_fire' || msg.kind === 'locked_zone' || msg.kind === 'wrong_way')
        ? 'warning'
        : 'muted';
    } else if (voiceSnap.status === 'speaking') {
      status = 'speaking';
    } else if (
      msg &&
      (msg.kind === 'friendly_fire' || msg.kind === 'locked_zone' || msg.kind === 'wrong_way')
    ) {
      status = 'warning';
    } else if (msg) {
      status = 'guidance';
    } else if (!voiceSnap.supported || (!voiceSnap.selectedVoice && voiceSnap.allVoicesCount > 0)) {
      status = 'unavailable';
    }

    return {
      enabled: this.enabled,
      status,
      voiceStatus: voiceSnap.status,
      voiceName: voiceSnap.selectedVoice?.name ?? null,
      voiceAvailable: voiceSnap.selectedVoice !== null,
      activeMessage: msg,
      compassPulseTimer: this.compassPulseTimer,
      lockedZoneWarningName: this.lockedZoneWarningName,
    };
  }
}

// ============================================================================
// MODULE 1 & MODULE 2: CANONICAL KRAVNA BASIN NAVIGATION & 1-ON-1 VOICE AI
// ============================================================================

export interface NavLandmarkMeta {
  id: string;
  x: number;
  z: number;
  nameEn: string;
  nameBn: string;
  nameHi: string;
  safeRouteEn: string;
  safeRouteBn: string;
  safeRouteHi: string;
  restrictedZoneId?: string;
  aliases: readonly string[];
}

const BRIDGE_X = Math.round(MISTFALL_BRIDGE_DECK.centerX * 10) / 10;
const BRIDGE_Z = MISTFALL_BRIDGE_DECK.centerZ;

const LANDMARK_LOCALIZATION: Record<
  string,
  Omit<NavLandmarkMeta, 'id' | 'x' | 'z'>
> = {
  camp: {
    nameEn: 'Ashen Clearing (Safe Camp)',
    nameBn: 'অ্যাশেন ক্লিয়ারিং (সেফ ক্যাম্প)',
    nameHi: 'एशेन क्लियरिंग (सेफ कैंप)',
    safeRouteEn: 'Follow the central valley trail straight to the campfire beacon.',
    safeRouteBn: 'কেন্দ্রীয় উপত্যকার রাস্তা ধরে সোজা ক্যাম্পফায়ার বেকনের দিকে যাও।',
    safeRouteHi: 'मध्य घाटी के रास्ते से सीधे कैंपफायर बीकन की ओर जाओ।',
    aliases: ['camp', 'base', 'safe', 'clearing', 'ashen', 'ক্যাম্প', 'ঘাঁটি', 'বেস', 'সেফ', 'कैंप', 'बेस'],
  },
  village: {
    nameEn: 'Kravna Hollow (Village)',
    nameBn: 'ক্রাভনা হলো (গ্রাম)',
    nameHi: 'क्रावना हॉलो (गाँव)',
    safeRouteEn: 'Head northwest past Checkpoint Alpha along the ridge road to stay in cover.',
    safeRouteBn: 'চেকপয়েন্ট আলফা পেরিয়ে উত্তর-পশ্চিমের পাহাড়ি রাস্তা ধরে কভার নিয়ে যাও।',
    safeRouteHi: 'चेकपॉइंट अल्फा के पास से उत्तर-पश्चिम पहाड़ी रास्ते से कवर लेकर जाओ।',
    aliases: [
      'village', 'gram', 'graam', 'kravna', 'hollow', 'ashfall', 'gaon', 'gaav',
      'গ্রাম', 'গ্রামে', 'ক্রাভনা', 'হলো', 'गाँव', 'गांव', 'क्रावना',
    ],
  },
  river: {
    nameEn: 'Mistfall River & Dock',
    nameBn: 'মিস্টফল নদী ও ডক',
    nameHi: 'मिस्टफॉल नदी और डॉक',
    safeRouteEn: 'Move northeast from camp and cross via the Mistfall Wooden Bridge at (16, -34).',
    safeRouteBn: 'ক্যাম্প থেকে উত্তর-পূর্বে এগিয়ে মিস্টফল কাঠের সেতু (১৬, -৩৪) দিয়ে নদী পার হও।',
    safeRouteHi: 'कैंप से उत्तर-पूर्व बढ़ो और मिस्टफॉल लकड़ी के पुल (16, -34) से नदी पार करो।',
    aliases: [
      'river', 'dock', 'mistfall', 'nodi', 'nadi', 'water', 'boat', 'ghat',
      'নদী', 'নদিতে', 'ডক', 'মিস্টফল', 'জল', 'नदी', 'डॉक', 'पानी',
    ],
  },
  industrial: {
    nameEn: 'Fuel Depot K-7',
    nameBn: 'ফুয়েল ডিপো কে-৭',
    nameHi: 'फ्यूल डिपो के-7',
    safeRouteEn: 'Advance east past Checkpoint Bravo; watch for sniper sightlines near the tanks.',
    safeRouteBn: 'চেকপয়েন্ট ব্রাভো পেরিয়ে পূর্ব দিকে এগোও; তেলের ট্যাঙ্কের পাশে স্নাইপার থেকে সতর্ক থেকো।',
    safeRouteHi: 'चेकपॉइंट ब्रावो के बाद पूर्व की ओर बढ़ो; टैंकों के पास स्नाइपर से सावधान रहो।',
    restrictedZoneId: 'fuel_depot_k7',
    aliases: [
      'fuel', 'depot', 'k7', 'k-7', 'industrial', 'factory', 'refinery', 'oil',
      'ফুয়েল', 'ডিপো', 'কারখানা', 'ইন্ডাস্ট্রিয়াল', 'फ्यूल', 'डिपो', 'फैक्ट्री',
    ],
  },
  outpost: {
    nameEn: 'Bastion Black (Fortress)',
    nameBn: 'ব্যাস্টিয়ন ব্ল্যাক (দুর্গ)',
    nameHi: 'बैस्टियन ब्लैक (किला)',
    safeRouteEn: 'Push north from Kravna Hollow or northwest across Mistfall Bridge; flank the outer wall.',
    safeRouteBn: 'ক্রাভনা হলো থেকে উত্তরে বা মিস্টফল সেতু পেরিয়ে উত্তর-পশ্চিমে গিয়ে দুর্গের পাশ দিয়ে আক্রমণ করো।',
    safeRouteHi: 'क्रावना हॉलो से उत्तर या मिस्टफॉल पुल पार कर उत्तर-पश्चिम से किले पर हमला करो।',
    restrictedZoneId: 'bastion_black',
    aliases: [
      'bastion', 'black', 'fortress', 'outpost', 'boss', 'viktor', 'kestrel', 'durgo', 'kila',
      'ব্যাস্টিয়ন', 'দুর্গ', 'বস', 'ভিক্টর', 'আউটপোস্ট', 'किला', 'बॉस', 'विक्टर', 'बैस्टियन',
    ],
  },
  helipad: {
    nameEn: 'Ridge Helipad',
    nameBn: 'রিজ হেলিপ্যাড',
    nameHi: 'रिज हेलीपैड',
    safeRouteEn: 'Cross Mistfall Bridge northeast and climb the eastern alpine ridge to the landing pad.',
    safeRouteBn: 'মিস্টফল সেতু পেরিয়ে উত্তর-পূর্বে পাহাড়ের চূড়ায় হেলিপ্যাডের দিকে ওঠো।',
    safeRouteHi: 'मिस्टफॉल पुल पार कर उत्तर-पूर्व पहाड़ी चोटी पर हेलीपैड की ओर चढ़ो।',
    aliases: [
      'helipad', 'helicopter', 'chopper', 'ridge', 'extraction', 'heli',
      'হেলিপ্যাড', 'হেলিকপ্টার', 'রিজ', 'हेलीपैड', 'हेलीकॉप्टर',
    ],
  },
  crypt: {
    nameEn: 'Immortal Crypt (Ancient Ruins)',
    nameBn: 'ইমমর্টাল ক্রিপ্ট (প্রাচীন ধ্বংসাবশেষ)',
    nameHi: 'इम्मोर्टल क्रिप्ट (प्राचीन खंडहर)',
    safeRouteEn: 'Travel southwest from Ashen Clearing through the pine ridge into the sunken stone vault.',
    safeRouteBn: 'অ্যাশেন ক্লিয়ারিং থেকে দক্ষিণ-পশ্চিমের পাইন বন পেরিয়ে পাথরের প্রাচীন ক্রিপ্টে যাও।',
    safeRouteHi: 'एशेन क्लियरिंग से दक्षिण-पश्चिम पाइन जंगल पार कर प्राचीन पत्थर के खंडहर में जाओ।',
    aliases: [
      'crypt', 'ruins', 'immortal', 'relic', 'vault', 'ancient', 'temple',
      'ক্রিপ্ট', 'ধ্বংসাবশেষ', 'প্রাচীন', 'রেলিক', 'खंडहर', 'क्रिप्ट', 'मंदिर',
    ],
  },
  checkpoint_alpha: {
    nameEn: 'Checkpoint Alpha',
    nameBn: 'চেকপয়েন্ট আলফা',
    nameHi: 'चेकपॉइंट अल्फा',
    safeRouteEn: 'A short run northwest of Ashen Clearing along the main village approach road.',
    safeRouteBn: 'অ্যাশেন ক্লিয়ারিং থেকে অল্প উত্তর-পশ্চিমে গ্রামের প্রধান রাস্তায় চেকপয়েন্ট আলফা।',
    safeRouteHi: 'एशेन क्लियरिंग से थोड़ा उत्तर-पश्चिम गाँव के मुख्य रास्ते पर चेकपॉइंट अल्फा है।',
    aliases: ['alpha', 'checkpoint alpha', 'আলফা', 'চেকপয়েন্ট আলফা', 'अल्फा'],
  },
  checkpoint_bravo: {
    nameEn: 'Checkpoint Bravo',
    nameBn: 'চেকপয়েন্ট ব্রাভো',
    nameHi: 'चेकपॉइंट ब्रावो',
    safeRouteEn: 'Head southeast from Ashen Clearing toward the eastern river crossing road.',
    safeRouteBn: 'অ্যাশেন ক্লিয়ারিং থেকে দক্ষিণ-পূর্বে পূর্ব দিকের রাস্তায় চেকপয়েন্ট ব্রাভো।',
    safeRouteHi: 'एशेन क्लियरिंग से दक्षिण-पूर्व की ओर पूर्वी सड़क पर चेकपॉइंट ब्रावो है।',
    aliases: ['bravo', 'checkpoint bravo', 'ব্রাভো', 'চেকপয়েন্ট ব্রাভো', 'ब्रावो'],
  },
};

export const NAV_LANDMARKS: readonly NavLandmarkMeta[] = [
  ...WORLD_LANDMARKS.map((lm) => {
    const loc = LANDMARK_LOCALIZATION[lm.id];
    return {
      id: lm.id,
      x: lm.x,
      z: lm.z,
      nameEn: loc?.nameEn ?? lm.name,
      nameBn: loc?.nameBn ?? lm.name,
      nameHi: loc?.nameHi ?? lm.name,
      safeRouteEn: loc?.safeRouteEn ?? 'Follow the gold waypoint beacon on your compass.',
      safeRouteBn: loc?.safeRouteBn ?? 'কম্পাসের সোনালি চিহ্ন অনুসরণ করে এগিয়ে যাও।',
      safeRouteHi: loc?.safeRouteHi ?? 'कम्पास के सुनहरे निशान का पीछा करते हुए आगे बढ़ो।',
      restrictedZoneId: loc?.restrictedZoneId,
      aliases: loc?.aliases ?? [lm.id, lm.name.toLowerCase()],
    };
  }),
  {
    id: 'mistfall_bridge',
    x: BRIDGE_X,
    z: BRIDGE_Z,
    nameEn: 'Mistfall Wooden Bridge',
    nameBn: 'মিস্টফল কাঠের সেতু',
    nameHi: 'मिस्टफॉल लकड़ी का पुल',
    safeRouteEn: 'Head north-northeast from Ashen Clearing directly onto the timber bridge deck.',
    safeRouteBn: 'অ্যাশেন ক্লিয়ারিং থেকে উত্তর-উত্তর-পূর্বে সোজা কাঠের সেতুতে উঠে যাও।',
    safeRouteHi: 'एशेन क्लियरिंग से उत्तर-पूर्व दिशा में सीधे लकड़ी के पुल पर पहुँचो।',
    aliases: [
      'mistfall wooden bridge',
      'mistfall bridge',
      'wooden bridge',
      'মিস্টফল সেতু',
      'মিস্টফল ব্রিজ',
      'मिस्टफॉल पुल',
      'bridge',
      'setu',
      'pul',
      'brij',
      'সেতু',
      'ব্রিজ',
      'পুল',
      'पुल',
      'ब्रिज',
    ],
  },
];

export interface NavigationVector {
  distanceMeters: number;
  bearingDeg: number;
  relativeArrowDeg: number;
  cardinalEn: string;
  cardinalBn: string;
  cardinalHi: string;
}

const CARDINAL_8 = [
  { en: 'North', bn: 'উত্তরে', hi: 'उत्तर में' },
  { en: 'Northeast', bn: 'উত্তর-পূর্বে', hi: 'उत्तर-पूर्व में' },
  { en: 'East', bn: 'পূর্বে', hi: 'पूर्व में' },
  { en: 'Southeast', bn: 'দক্ষিণ-পূর্বে', hi: 'दक्षिण-पूर्व में' },
  { en: 'South', bn: 'দক্ষিণে', hi: 'दक्षिण में' },
  { en: 'Southwest', bn: 'দক্ষিণ-পশ্চিমে', hi: 'दक्षिण-पश्चिम में' },
  { en: 'West', bn: 'পশ্চিমে', hi: 'पश्चिम में' },
  { en: 'Northwest', bn: 'উত্তর-পশ্চিমে', hi: 'उत्तर-पश्चिम में' },
] as const;

export function computeNavigationVector(
  fromX: number,
  fromZ: number,
  toX: number,
  toZ: number,
  playerYaw: number,
): NavigationVector {
  const dx = toX - fromX;
  const dz = toZ - fromZ;
  const distanceMeters = Math.max(0, Math.round(Math.hypot(dx, dz)));
  // World coordinate system: North = -Z, East = +X; playerYaw = 0 faces North, turning right decreases yaw
  const bearingDeg = ((Math.atan2(dx, -dz) * 180) / Math.PI + 360) % 360;
  const playerHeadingDeg = (((-playerYaw * 180) / Math.PI) % 360 + 360) % 360;
  const relativeArrowDeg = ((bearingDeg - playerHeadingDeg + 540) % 360) - 180;
  const idx = Math.round(bearingDeg / 45) % 8;
  const dir = CARDINAL_8[idx];
  return {
    distanceMeters,
    bearingDeg,
    relativeArrowDeg,
    cardinalEn: dir.en,
    cardinalBn: dir.bn,
    cardinalHi: dir.hi,
  };
}

export function resolveNavLandmarkByCoords(x: number, z: number): NavLandmarkMeta | null {
  let best: NavLandmarkMeta | null = null;
  let bestDist = 10;
  for (const lm of NAV_LANDMARKS) {
    const d = Math.hypot(lm.x - x, lm.z - z);
    if (d < bestDist) {
      bestDist = d;
      best = lm;
    }
  }
  return best;
}

const BN_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'] as const;

export function toBengaliDigits(num: number): string {
  return String(Math.max(0, Math.round(num))).replace(/[0-9]/g, (d) => BN_DIGITS[Number(d)] ?? d);
}

export function formatLiveGuidanceText(
  nameEn: string,
  nameBn: string,
  nameHi: string,
  nav: NavigationVector,
  lang: VoiceLanguage,
): string {
  if (lang === 'bn') {
    return `এখানে যাও: ${nameBn} · ${toBengaliDigits(nav.distanceMeters)} মিটার ${nav.cardinalBn}`;
  }
  if (lang === 'hi') {
    return `यहाँ जाओ: ${nameHi} · ${nav.distanceMeters} मीटर ${nav.cardinalHi}`;
  }
  return `HEAD TO: ${nameEn} · ${nav.distanceMeters}m ${nav.cardinalEn}`;
}

export function getVoiceCompanionGreeting(lang: VoiceLanguage): {
  bnText: string;
  hiText: string;
  enText: string;
  displayText: string;
} {
  const bnText = 'তোমার প্রশ্নটা কী? বা তোমার প্রবলেমটা কী হয়েছে বলো?';
  const hiText = 'तुम्हारा सवाल क्या है? या क्या प्रॉब्लम हुई है बताओ?';
  const enText = 'What is your question? Tell me your problem and I will guide you.';
  const displayText = lang === 'bn' ? bnText : lang === 'hi' ? hiText : enText;
  return { bnText, hiText, enText, displayText };
}

export interface VoiceCompanionQuickChip {
  id: string;
  label: string;
  query: string;
}

export function getVoiceCompanionQuickChips(lang: VoiceLanguage): readonly VoiceCompanionQuickChip[] {
  if (lang === 'bn') {
    return [
      { id: 'village', label: 'গ্রাম কোথায়?', query: 'গ্রাম কোথায়?' },
      { id: 'mission', label: 'এখন কী করব?', query: 'এখন কী করব?' },
      { id: 'koda', label: 'কোডা ও গাড়ি কোথায়?', query: 'কোডা কোথায়?' },
      { id: 'bridge', label: 'নদী ও সেতু কোথায়?', query: 'নদী ও সেতু কোথায়?' },
      { id: 'problem', label: 'হেলথ / ল্যাগ সমস্যা', query: 'আমার প্রবলেম হচ্ছে হেলথ ও ল্যাগ' },
    ];
  }
  if (lang === 'hi') {
    return [
      { id: 'village', label: 'गाँव कहाँ है?', query: 'गाँव कहाँ है?' },
      { id: 'mission', label: 'अभी क्या करूँ?', query: 'अभी क्या करूँ?' },
      { id: 'koda', label: 'कोडा कहाँ है?', query: 'कोडा कहाँ है?' },
      { id: 'bridge', label: 'नदी और पुल कहाँ हैं?', query: 'नदी और पुल कहाँ हैं?' },
      { id: 'problem', label: 'हेल्थ / लैग प्रॉब्लम', query: 'मेरा हेल्थ कम है और लैग हो रहा है' },
    ];
  }
  return [
    { id: 'village', label: 'Where is the Village?', query: 'Where is the village?' },
    { id: 'mission', label: 'What should I do now?', query: 'What should I do now?' },
    { id: 'koda', label: 'Where is Koda?', query: 'Where is Koda?' },
    { id: 'bridge', label: 'Where is the River Bridge?', query: 'Where is Mistfall Bridge?' },
    { id: 'problem', label: 'Low HP / Lag Help', query: 'I have a problem with health and lag' },
  ];
}

export interface VoiceCompanionContext {
  playerX: number;
  playerZ: number;
  playerYaw: number;
  missionId: string;
  completedMissions: readonly string[];
  campaignCompleted: boolean;
  hp: number;
  maxHp: number;
  ammoInMag: number;
  reserveAmmo: number;
  lang: VoiceLanguage;
  kodaPos?: { x: number; z: number } | null;
  nearestVehiclePos?: { x: number; z: number } | null;
}

export type VoiceCompanionIntent =
  | 'location'
  | 'objective'
  | 'koda'
  | 'vehicle'
  | 'health_ammo'
  | 'performance_controls'
  | 'fallback';

export interface VoiceCompanionResponse {
  intent: VoiceCompanionIntent;
  bnText: string;
  hiText: string;
  enText: string;
  displayText: string;
  waypoint?: { x: number; z: number; label: string };
  lockedZoneWarning?: string;
}

function pickLocalizedText(
  lang: VoiceLanguage,
  bnText: string,
  hiText: string,
  enText: string,
): string {
  return lang === 'bn' ? bnText : lang === 'hi' ? hiText : enText;
}

/**
 * Real-time game-state-aware conversational AI brain for 1-on-1 Hold-to-Talk interaction.
 * Understands Bengali, Banglish, Hindi, Hinglish, and English queries, computes exact
 * distances/compass bearings from live player coordinates, warns about locked zones,
 * and returns a 3D Gold Waypoint Beacon coordinate to auto-pin on the map & HUD.
 */
export function answerVoiceCompanionQuery(
  rawQuery: string,
  ctx: VoiceCompanionContext,
): VoiceCompanionResponse {
  const q = String(rawQuery ?? '').trim().toLowerCase();
  const activeMission = MISSIONS.find((m) => m.id === ctx.missionId) ?? MISSIONS[0];
  const activeBrief = MISSION_BN_BRIEFINGS[activeMission.id];
  const objNav = computeNavigationVector(
    ctx.playerX,
    ctx.playerZ,
    activeMission.targetPos.x,
    activeMission.targetPos.z,
    ctx.playerYaw,
  );

  // 1. Check landmark / location queries (all 9 canonical landmarks + Mistfall Bridge)
  let matchedLandmark: NavLandmarkMeta | null = null;
  let bestAliasLen = 0;
  for (const lm of NAV_LANDMARKS) {
    for (const alias of lm.aliases) {
      if (alias.length > bestAliasLen && q.includes(alias.toLowerCase())) {
        matchedLandmark = lm;
        bestAliasLen = alias.length;
      }
    }
  }

  if (matchedLandmark) {
    const nav = computeNavigationVector(
      ctx.playerX,
      ctx.playerZ,
      matchedLandmark.x,
      matchedLandmark.z,
      ctx.playerYaw,
    );
    let lockedZoneWarning: string | undefined;
    if (matchedLandmark.restrictedZoneId) {
      const rz = RESTRICTED_ZONES.find((z) => z.id === matchedLandmark.restrictedZoneId);
      if (rz && !rz.isUnlocked(ctx.missionId, ctx.completedMissions, ctx.campaignCompleted)) {
        lockedZoneWarning =
          ctx.lang === 'bn'
            ? `${rz.nameBn} এখন লক করা আছে—${rz.unlockConditionBn} এটি খুলবে।`
            : ctx.lang === 'hi'
              ? `${matchedLandmark.nameHi} अभी लॉक है—पहले वर्तमान मिशन पूरा करो।`
              : `${rz.name} is currently locked—${rz.unlockCondition} first.`;
      }
    }

    const bnText = lockedZoneWarning
      ? `${matchedLandmark.nameBn} এখন ${toBengaliDigits(nav.distanceMeters)} মিটার ${nav.cardinalBn} আছে। তবে সতর্ক থেকো: ${lockedZoneWarning} আগে বর্তমান মিশন শেষ করো।`
      : `${matchedLandmark.nameBn} এখান থেকে ${toBengaliDigits(nav.distanceMeters)} মিটার ${nav.cardinalBn}। ${matchedLandmark.safeRouteBn} আমি সোনালি বেকন পিন করে দিয়েছি—কম্পাসের তীর অনুসরণ করো।`;
    const hiText = lockedZoneWarning
      ? `${matchedLandmark.nameHi} यहाँ से ${nav.distanceMeters} मीटर ${nav.cardinalHi} है। ध्यान दो: ${lockedZoneWarning}`
      : `${matchedLandmark.nameHi} यहाँ से ${nav.distanceMeters} मीटर ${nav.cardinalHi} है। ${matchedLandmark.safeRouteHi} मैंने गोल्डन बीकन पिन कर दिया है।`;
    const enText = lockedZoneWarning
      ? `${matchedLandmark.nameEn} is ${nav.distanceMeters}m ${nav.cardinalEn}, but ${lockedZoneWarning}`
      : `${matchedLandmark.nameEn} is ${nav.distanceMeters}m ${nav.cardinalEn}. ${matchedLandmark.safeRouteEn} I pinned a 3D Gold Beacon on your compass.`;

    return {
      intent: 'location',
      bnText,
      hiText,
      enText,
      displayText: pickLocalizedText(ctx.lang, bnText, hiText, enText),
      waypoint: {
        x: Math.round(matchedLandmark.x),
        z: Math.round(matchedLandmark.z),
        label:
          ctx.lang === 'bn'
            ? matchedLandmark.nameBn
            : ctx.lang === 'hi'
              ? matchedLandmark.nameHi
              : matchedLandmark.nameEn,
      },
      lockedZoneWarning,
    };
  }

  // 2. Koda companion queries
  if (/(koda|কোডা|कोडा|dog|কুকুর|कुत्ता|companion|সঙ্গী|pet)/.test(q)) {
    if (ctx.kodaPos) {
      const nav = computeNavigationVector(
        ctx.playerX,
        ctx.playerZ,
        ctx.kodaPos.x,
        ctx.kodaPos.z,
        ctx.playerYaw,
      );
      const bnText = `কোডা এখন তোমার থেকে ${toBengaliDigits(nav.distanceMeters)} মিটার ${nav.cardinalBn} আছে। হাড-এর কোডা বাটন চেপে ওকে কাছে ডাকতে বা স্কাউট করাতে পারো।`;
      const hiText = `कोडा अभी तुमसे ${nav.distanceMeters} मीटर ${nav.cardinalHi} है। HUD के कोडा बटन से उसे पास बुला सकते हो।`;
      const enText = `Koda is ${nav.distanceMeters}m ${nav.cardinalEn}. Use the Koda HUD command to call him to your side or scout ahead.`;
      return {
        intent: 'koda',
        bnText,
        hiText,
        enText,
        displayText: pickLocalizedText(ctx.lang, bnText, hiText, enText),
        waypoint: { x: Math.round(ctx.kodaPos.x), z: Math.round(ctx.kodaPos.z), label: 'Koda' },
      };
    }
    const bnText = 'কোডা তোমার পাশেই আছে। ওকে কখনও গুলি কোরো না—হাড থেকে ওকে ফলো বা স্কাউট অর্ডার দাও।';
    const hiText = 'कोडा तुम्हारे साथ ही है। HUD से उसे फॉलो या स्काउट कमांड दो।';
    const enText = 'Koda is nearby at your side. Use HUD commands to set him to Follow or Scout.';
    return {
      intent: 'koda',
      bnText,
      hiText,
      enText,
      displayText: pickLocalizedText(ctx.lang, bnText, hiText, enText),
    };
  }

  // 3. Vehicle queries
  if (/(vehicle|car|jeep|truck|bike|gari|gaadi|গাড়ি|গাড়ী|गाड़ी|वाहन|drive)/.test(q)) {
    const vPos = ctx.nearestVehiclePos ?? { x: 10, z: 8 };
    const nav = computeNavigationVector(ctx.playerX, ctx.playerZ, vPos.x, vPos.z, ctx.playerYaw);
    const bnText = `সবচেয়ে কাছের গাড়িটি এখান থেকে ${toBengaliDigits(nav.distanceMeters)} মিটার ${nav.cardinalBn} আছে। আমি বেকন পিন করে দিলাম—কাছে গিয়ে ইন্টারঅ্যাক্ট চাপলে চালাতে পারবে।`;
    const hiText = `सबसे नज़दीकी गाड़ी यहाँ से ${nav.distanceMeters} मीटर ${nav.cardinalHi} है। मैंने बीकन पिन कर दिया है।`;
    const enText = `The nearest vehicle is ${nav.distanceMeters}m ${nav.cardinalEn}. I pinned its location—approach and press Interact to drive.`;
    return {
      intent: 'vehicle',
      bnText,
      hiText,
      enText,
      displayText: pickLocalizedText(ctx.lang, bnText, hiText, enText),
      waypoint: { x: Math.round(vPos.x), z: Math.round(vPos.z), label: 'Vehicle' },
    };
  }

  // 4. Health / Ammo / Combat survival problem
  if (/(health|hp|medkit|heal|die|died|dying|ammo|bullet|reload|gun|weapon|হেলথ|স্বাস্থ্য|গুলি|অস্ত্র|মেডকিট|हेल्थ|गोली|बंदूक)/.test(q)) {
    const lowHp = ctx.maxHp > 0 && ctx.hp / ctx.maxHp < 0.45;
    const lowAmmo = ctx.ammoInMag === 0 && ctx.reserveAmmo <= 12;
    const bnText = lowHp
      ? `তোমার হেলথ এখন ${toBengaliDigits(ctx.hp)}। দ্রুত কভারের পেছনে যাও এবং মেডকিট ব্যবহার করো অথবা অ্যাশেন ক্লিয়ারিং ক্যাম্পে ফিরে বিশ্রাম নাও।`
      : lowAmmo
        ? 'তোমার গুলি কমে গেছে! অন্য অস্ত্র বদলে নাও অথবা ক্যাম্প ও চেকপয়েন্টের সাপ্লাই ক্রেট থেকে গোলাবারুদ নাও।'
        : `তোমার হেলথ ${toBengaliDigits(ctx.hp)} এবং ম্যাগাজিনে ${toBengaliDigits(ctx.ammoInMag)} গুলি আছে। কভার ব্যবহার করে নিশানা নিয়ে গুলি চালাও।`;
    const hiText = lowHp
      ? `तुम्हारी हेल्थ ${Math.round(ctx.hp)} है। तुरंत कवर लो, मेडकिट इस्तेमाल करो या सेफ कैंप लौट जाओ।`
      : lowAmmo
        ? 'तुम्हारी गोलियाँ कम हैं! हथियार बदलो या कैंप सप्लाई क्रेट से एमो लो।'
        : `तुम्हारी हेल्थ ${Math.round(ctx.hp)} और मैगज़ीन में ${ctx.ammoInMag} गोलियाँ हैं। कवर लेकर निशाना लगाओ।`;
    const enText = lowHp
      ? `Your health is ${Math.round(ctx.hp)}. Take cover immediately, use a Medkit, or fall back to Ashen Clearing Safe Camp.`
      : lowAmmo
        ? 'You are low on ammunition. Switch weapons or resupply at a supply crate near camp.'
        : `Status nominal: ${Math.round(ctx.hp)} HP and ${ctx.ammoInMag} rounds loaded. Use cover and aim for headshots.`;
    return {
      intent: 'health_ammo',
      bnText,
      hiText,
      enText,
      displayText: pickLocalizedText(ctx.lang, bnText, hiText, enText),
      waypoint: lowHp ? { x: 0, z: 0, label: 'Ashen Clearing (Safe Camp)' } : undefined,
    };
  }

  // 5. Lag / FPS / Stuck / Controls / Technical problem
  if (/(lag|fps|slow|hang|freeze|stuck|control|touch|button|problem|issue|help|ল্যাগ|আটকে|সমস্যা|প্রবলেম|হেল্প|সাহায্য|लैग|अटक|प्रॉब्लम|मदद)/.test(q)) {
    const bnText = `কোনো সমস্যা নেই! যদি ল্যাগ হয়, সেটিংস থেকে গ্রাফিক্স প্রিসেট লো বা মিডিয়াম করে দাও। আর আটকে গেলে ট্যাকটিক্যাল ম্যাপ খুলে যেকোনো ল্যান্ডমার্কে ফাস্ট ট্রাভেল করো। তোমার বর্তমান লক্ষ্য ${toBengaliDigits(objNav.distanceMeters)} মিটার ${objNav.cardinalBn}।`;
    const hiText = `कोई बात नहीं! लैग होने पर सेटिंग्स में ग्राफिक्स लो या मीडियम करो। अटकने पर मैप खोलकर फास्ट ट्रैवल करो। तुम्हारा लक्ष्य ${objNav.distanceMeters} मीटर ${objNav.cardinalHi} है।`;
    const enText = `Got you covered. For smoother FPS, open Settings and choose Low or Medium graphics. If stuck on terrain, open the Map and Fast Travel to Ashen Clearing. Your active objective is ${objNav.distanceMeters}m ${objNav.cardinalEn}.`;
    return {
      intent: 'performance_controls',
      bnText,
      hiText,
      enText,
      displayText: pickLocalizedText(ctx.lang, bnText, hiText, enText),
      waypoint: {
        x: Math.round(activeMission.targetPos.x),
        z: Math.round(activeMission.targetPos.z),
        label: activeMission.title,
      },
    };
  }

  // 6. Objective / Mission / "What next?" (and smart fallback)
  const isObjectiveQuery = /(what|next|mission|objective|goal|do now|ki korbo|kya karu|kothay jabo|কী করব|কি করবো|মিশন|কোথায় যাব|লক্ষ্য|क्या करूँ|मिशन|लक्ष्य)/.test(q);
  const destBn = activeBrief?.destinationBn ?? activeMission.title;
  const destEn = activeBrief?.destinationEn ?? activeMission.title;
  const bnText = `${activeBrief?.guidanceBn ?? activeMission.objectiveText} লক্ষ্যবস্তু (${destBn}) এখান থেকে ${toBengaliDigits(objNav.distanceMeters)} মিটার ${objNav.cardinalBn}। আমি ৩ডি সোনালি বেকন পিন করে দিয়েছি।`;
  const hiText = `वर्तमान मिशन: ${activeMission.title}। लक्ष्य यहाँ से ${objNav.distanceMeters} मीटर ${objNav.cardinalHi} है। मैंने 3D गोल्डन बीकन पिन कर दिया है—कम्पास के तीर का पीछा करो।`;
  const enText = `${activeBrief?.guidanceEn ?? activeMission.objectiveText} Target (${destEn}) is ${objNav.distanceMeters}m ${objNav.cardinalEn}. I pinned the 3D Gold Beacon on your compass.`;

  return {
    intent: isObjectiveQuery ? 'objective' : 'fallback',
    bnText,
    hiText,
    enText,
    displayText: pickLocalizedText(ctx.lang, bnText, hiText, enText),
    waypoint: {
      x: Math.round(activeMission.targetPos.x),
      z: Math.round(activeMission.targetPos.z),
      label: ctx.lang === 'bn' ? destBn : destEn,
    },
  };
}

// ============================================================================
// NATIVE ANDROID STT + WEB SPEECH RECOGNITION SESSION CONTROLLER
// ============================================================================

export const ANDROID_NATIVE_STT_EVENT = 'android-native-stt';

export interface AndroidNativeSttBridge {
  isAvailable(): boolean;
  hasPermission(): boolean;
  isListening(): boolean;
  startListening(bcp47Locale: string): boolean;
  stopListening(): boolean;
  cancelListening(): boolean;
}

export interface AndroidNativeSttEventDetail {
  type: 'ready' | 'partial' | 'result' | 'speech_end' | 'error' | 'permission_denied' | 'end';
  text?: string;
  locale?: string;
  code?: string;
  message?: string;
}

export function getAndroidNativeSttBridge(): AndroidNativeSttBridge | null {
  if (typeof window === 'undefined') return null;
  const candidate = (window as unknown as { AndroidNativeSTT?: AndroidNativeSttBridge }).AndroidNativeSTT;
  if (
    candidate &&
    typeof candidate.startListening === 'function' &&
    typeof candidate.stopListening === 'function'
  ) {
    return candidate;
  }
  return null;
}

interface WebSpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onstart: (() => void) | null;
  onresult: ((ev: { results: ArrayLike<{ isFinal?: boolean; 0?: { transcript?: string } }> }) => void) | null;
  onerror: ((ev: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

function getWebSpeechRecognitionCtor(): (new () => WebSpeechRecognitionLike) | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: new () => WebSpeechRecognitionLike;
    webkitSpeechRecognition?: new () => WebSpeechRecognitionLike;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export function isVoiceRecognitionSupported(): boolean {
  const nativeBridge = getAndroidNativeSttBridge();
  if (nativeBridge) {
    try {
      return Boolean(nativeBridge.isAvailable());
    } catch {
      return false;
    }
  }
  return getWebSpeechRecognitionCtor() !== null;
}

export interface VoiceRecognitionCallbacks {
  onReady?: () => void;
  onPartial?: (text: string) => void;
  onFinal: (text: string) => void;
  onError?: (code: string, message: string) => void;
  onEnd?: () => void;
}

export interface VoiceRecognitionSessionHandle {
  stop: () => void;
  cancel: () => void;
}

export function languageToBcp47Locale(lang: VoiceLanguage): string {
  if (lang === 'bn') return 'bn-IN';
  if (lang === 'hi') return 'hi-IN';
  return 'en-US';
}

export function startVoiceCompanionRecognition(
  lang: VoiceLanguage,
  callbacks: VoiceRecognitionCallbacks,
): VoiceRecognitionSessionHandle {
  const bcp47 = languageToBcp47Locale(lang);
  const nativeBridge = getAndroidNativeSttBridge();
  let closed = false;
  let lastPartial = '';
  let deliveredFinal = false;

  // Immediately stop TTS and duck game audio so mic input is never drowned out by speaker bleed
  try {
    bengaliVoice.stopAll();
    window.speechSynthesis?.cancel();
  } catch {
    // ignore
  }
  const setGameAudioDuck = (ducked: boolean) => {
    if (typeof window === 'undefined' || typeof window.dispatchEvent !== 'function') return;
    try {
      window.dispatchEvent(new CustomEvent('toi-stt-duck', { detail: { ducked } }));
    } catch {
      // ignore
    }
  };
  setGameAudioDuck(true);

  if (nativeBridge) {
    let startDelayTimer: number | null = null;
    let retriedOnce = false;
    let listenerAttached = false;

    const invokeNativeStart = () => {
      if (closed) return;
      try {
        const ok = nativeBridge.startListening(bcp47);
        if (!ok) {
          cleanup();
          callbacks.onError?.('unavailable', 'Android speech recognition is unavailable.');
        }
      } catch {
        cleanup();
        callbacks.onError?.('bridge_error', 'Failed to invoke AndroidNativeSTT.');
      }
    };

    const scheduleRetryOrError = (code: string, message: string) => {
      if (!retriedOnce && !closed) {
        retriedOnce = true;
        if (startDelayTimer !== null) {
          window.clearTimeout(startDelayTimer);
        }
        startDelayTimer = window.setTimeout(() => {
          startDelayTimer = null;
          invokeNativeStart();
        }, 350);
        return;
      }
      cleanup();
      callbacks.onError?.(code, message);
    };

    const onNativeEvent = (ev: Event) => {
      if (closed) return;
      const detail = (ev as CustomEvent<AndroidNativeSttEventDetail | undefined>).detail;
      if (!detail || typeof detail.type !== 'string') return;
      if (detail.type === 'ready') {
        callbacks.onReady?.();
      } else if (detail.type === 'partial') {
        const t = String(detail.text ?? '').trim();
        if (t) {
          lastPartial = t;
          callbacks.onPartial?.(t);
        }
      } else if (detail.type === 'result') {
        const t = String(detail.text ?? lastPartial).trim() || lastPartial.trim();
        if (t) {
          cleanup();
          deliveredFinal = true;
          callbacks.onFinal(t);
        } else {
          scheduleRetryOrError('no_match', 'Could not hear speech clearly.');
        }
      } else if (detail.type === 'permission_denied') {
        cleanup();
        callbacks.onError?.('permission_denied', detail.message ?? 'Microphone permission denied.');
      } else if (detail.type === 'error') {
        const fallbackText = lastPartial.trim();
        const errCode = detail.code ?? 'stt_error';
        if (fallbackText && !deliveredFinal) {
          cleanup();
          deliveredFinal = true;
          callbacks.onFinal(fallbackText);
        } else if (errCode === 'ERROR_NO_MATCH' || errCode === 'ERROR_SPEECH_TIMEOUT' || errCode === 'no_match') {
          scheduleRetryOrError(errCode, detail.message ?? 'Could not hear speech clearly.');
        } else {
          cleanup();
          callbacks.onError?.(errCode, detail.message ?? 'Speech recognition failed.');
        }
      } else if (detail.type === 'end') {
        const fallbackText = lastPartial.trim();
        cleanup();
        if (fallbackText && !deliveredFinal) {
          deliveredFinal = true;
          callbacks.onFinal(fallbackText);
        } else {
          callbacks.onEnd?.();
        }
      }
    };

    const cleanup = () => {
      if (closed) return;
      closed = true;
      if (startDelayTimer !== null) {
        window.clearTimeout(startDelayTimer);
        startDelayTimer = null;
      }
      if (listenerAttached) {
        window.removeEventListener(ANDROID_NATIVE_STT_EVENT, onNativeEvent);
        listenerAttached = false;
      }
      setGameAudioDuck(false);
    };

    window.addEventListener(ANDROID_NATIVE_STT_EVENT, onNativeEvent);
    listenerAttached = true;
    // Wait 350ms after prompt TTS stops and releases AudioFocus before opening the microphone
    startDelayTimer = window.setTimeout(() => {
      startDelayTimer = null;
      invokeNativeStart();
    }, 350);

    return {
      stop: () => {
        if (closed) return;
        if (startDelayTimer !== null) {
          window.clearTimeout(startDelayTimer);
          startDelayTimer = null;
        }
        try {
          nativeBridge.stopListening();
        } catch {
          // ignore
        }
      },
      cancel: () => {
        if (closed) return;
        cleanup();
        try {
          nativeBridge.cancelListening();
        } catch {
          // ignore
        }
      },
    };
  }

  const WebCtor = getWebSpeechRecognitionCtor();
  if (!WebCtor) {
    setGameAudioDuck(false);
    callbacks.onError?.('unsupported', 'Live microphone recognition is unavailable on this browser—tap a quick question below.');
    return { stop: () => {}, cancel: () => {} };
  }

  let recognition: WebSpeechRecognitionLike | null = null;
  let webStartTimer: number | null = null;
  let recognitionStarted = false;
  try {
    recognition = new WebCtor();
    recognition.lang = bcp47;
    recognition.continuous = false;
    recognition.interimResults = true;
    recognition.maxAlternatives = 1;

    recognition.onstart = () => {
      if (!closed) callbacks.onReady?.();
    };
    recognition.onresult = (ev) => {
      if (closed) return;
      let interim = '';
      let finalText = '';
      for (let i = 0; i < ev.results.length; i++) {
        const r = ev.results[i];
        const transcript = String(r?.[0]?.transcript ?? '').trim();
        if (!transcript) continue;
        if (r?.isFinal) finalText += (finalText ? ' ' : '') + transcript;
        else interim += (interim ? ' ' : '') + transcript;
      }
      if (interim) {
        lastPartial = interim;
        callbacks.onPartial?.(interim);
      }
      if (finalText) {
        closed = true;
        setGameAudioDuck(false);
        deliveredFinal = true;
        callbacks.onFinal(finalText);
      }
    };
    recognition.onerror = (ev) => {
      if (closed) return;
      closed = true;
      setGameAudioDuck(false);
      if (lastPartial && !deliveredFinal) {
        deliveredFinal = true;
        callbacks.onFinal(lastPartial);
      } else {
        callbacks.onError?.(ev?.error ?? 'web_stt_error', 'Microphone error—try tapping a quick question.');
      }
    };
    recognition.onend = () => {
      if (!closed) {
        closed = true;
        setGameAudioDuck(false);
        if (lastPartial && !deliveredFinal) {
          deliveredFinal = true;
          callbacks.onFinal(lastPartial);
        } else {
          callbacks.onEnd?.();
        }
      }
    };
    // Wait 350ms after prompt TTS stops and speaker/AudioFocus settles before opening microphone
    webStartTimer = window.setTimeout(() => {
      webStartTimer = null;
      if (closed || !recognition) return;
      try {
        recognitionStarted = true;
        recognition.start();
      } catch {
        closed = true;
        setGameAudioDuck(false);
        callbacks.onError?.('web_stt_start_failed', 'Microphone could not start—tap a quick question.');
      }
    }, 350);
  } catch {
    closed = true;
    setGameAudioDuck(false);
    callbacks.onError?.('web_stt_start_failed', 'Microphone could not start—tap a quick question.');
  }

  return {
    stop: () => {
      if (closed) return;
      if (webStartTimer !== null) {
        window.clearTimeout(webStartTimer);
        webStartTimer = null;
        closed = true;
        setGameAudioDuck(false);
        callbacks.onEnd?.();
        return;
      }
      if (!recognition || !recognitionStarted) return;
      try {
        recognition.stop();
      } catch {
        // ignore
      }
    },
    cancel: () => {
      closed = true;
      if (webStartTimer !== null) {
        window.clearTimeout(webStartTimer);
        webStartTimer = null;
      }
      setGameAudioDuck(false);
      if (!recognition || !recognitionStarted) {
        recognition = null;
        return;
      }
      try {
        recognition.abort();
      } catch {
        // ignore
      }
      recognition = null;
    },
  };
}


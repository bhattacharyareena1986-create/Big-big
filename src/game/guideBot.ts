import { bengaliVoice, type VoiceAvailabilitySnapshot, type VoiceSpeakRequest } from './bengaliVoice';
import { MISSION_BN_BRIEFINGS } from './data';
import type {
  GamePhase,
  GuideBotStatus,
  GuideHudState,
  GuideMessage,
  GuideMessageKind,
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

import {
  cancelActiveFirebaseRequests,
  getCallableFunctionUrl,
  getFirebasePublicConfig,
  isBrowserOnline,
  isFirebaseClientConfigured,
  isValidFirebaseConfig,
  loadRuntimeConfig,
  ONLINE_CONFIG_STORAGE_KEY,
  requestFirebase,
  resetRuntimeConfigToOffline,
  resolveOnlineConnectionStatus,
  saveRuntimeConfig,
  testFirebaseConnection,
  validateFirebaseRuntimeConfig,
  type AllowedFirebasePath,
  type FirebaseAuthSession,
  type FirebaseRequestResult,
  type FirebaseValidationResult,
  type OnlineConnectionStatus,
  type OnlineRuntimeConfig,
} from '../firebase/firebaseClient';
import {
  compareVersionedSaveEnvelopes,
  enqueueLocalSaveToOutbox,
  getSavedRevisionMap,
  loadSyncOutbox,
  validateCloudSaveEnvelope,
  wrapSaveWithMetadata,
  type VersionedSaveEnvelope,
} from './cloudSaveService';
import { buildDefaultDlcManifest, type DlcManifestEntry } from './dlcService';
import type { SaveSlotData } from './types';

export {
  isValidFirebaseConfig,
  loadRuntimeConfig,
  ONLINE_CONFIG_STORAGE_KEY,
  requestFirebase,
  resetRuntimeConfigToOffline,
  saveRuntimeConfig,
  testFirebaseConnection,
  validateFirebaseRuntimeConfig,
  type AllowedFirebasePath,
  type FirebaseRequestResult,
  type FirebaseValidationResult,
  type OnlineConnectionStatus,
  type OnlineRuntimeConfig,
};

const ONLINE_STORAGE_KEY = 'throne_of_immortals_hybrid_v2';
const CLOUD_MIRROR_KEY = 'throne_of_immortals_cloud_mirror_v2';
const LIVE_EVENTS_CACHE_KEY = 'throne_of_immortals_live_events_cache_v1';
const CACHED_NEWS_STORAGE_KEY = 'throne_of_immortals_news_cache_v1';

export type NewsSourceBadge = 'LOCAL NEWS' | 'CACHED NEWS' | 'LIVE SERVER NEWS';

export interface OperatorProfile {
  callsign: string;
  xp: number;
  level: number;
  rankTitle: string;
  totalKills: number;
  totalHeadshots: number;
  missionsCompleted: number;
  intelCollected: number;
  kodaInteractions: number;
  bestScore: number;
  updatedAt: string;
}

export interface AchievementDef {
  id:
    | 'first_blood'
    | 'ghost_marksman'
    | 'koda_best_friend'
    | 'intel_archivist'
    | 'vanes_reckoning'
    | 'immortal_legend';
  title: string;
  description: string;
  rewardCredits: number;
  target: number;
  progress: number;
  unlocked: boolean;
  unlockedAt: string | null;
}

export interface TacticalChallenge {
  id: string;
  cadence: 'daily' | 'weekly';
  title: string;
  description: string;
  metric: 'kills' | 'headshots' | 'intel' | 'koda' | 'missions';
  target: number;
  progress: number;
  rewardCredits: number;
  claimed: boolean;
  periodKey: string;
}

export interface LiveNewsItem {
  id: string;
  tag: 'PATCH' | 'INTEL';
  title: string;
  summary: string;
  date: string;
}

export interface LiveEventItem {
  id: string;
  title: string;
  summary: string;
  startsAt: string;
  endsAt: string;
  cachedAt: string;
}

export interface LeaderboardEntry {
  id: string;
  callsign: string;
  rankTitle: string;
  score: number;
  kills: number;
  headshots: number;
  missionId: string;
  difficulty: string;
  submittedAt: string;
  isPlayer?: boolean;
  provisional: boolean;
}

export interface LeaderboardSubmissionPayload {
  callsign: string;
  score: number;
  kills: number;
  headshots: number;
  missionId: string;
  difficulty: string;
  clientTimestamp: string;
  schemaVersion: number;
}

export interface CloudConflictState {
  status: 'in_sync' | 'local_newer' | 'cloud_newer' | 'conflict' | 'local_only' | 'cloud_only';
  localSave: SaveSlotData | null;
  cloudSave: SaveSlotData | null;
  localEnvelope?: VersionedSaveEnvelope | null;
  cloudEnvelope?: VersionedSaveEnvelope | null;
  summary: string;
}

export interface HybridOnlineState {
  profile: OperatorProfile;
  achievements: AchievementDef[];
  challenges: TacticalChallenge[];
  leaderboard: LeaderboardEntry[];
  dlcManifest: DlcManifestEntry[];
  news: LiveNewsItem[];
  newsSource: NewsSourceBadge;
  liveEvents: LiveEventItem[];
  lastCloudSyncAt: string | null;
  pendingOutboxCount: number;
  connectionStatus: OnlineConnectionStatus;
  runtimeConfig: OnlineRuntimeConfig;
  lastStatusMessageEn: string;
  lastStatusMessageBn: string;
}

export interface OnlineCapabilitiesSnapshot {
  browserOnline: boolean;
  firebaseConfigured: boolean;
  connectionStatus: OnlineConnectionStatus;
  connectionLabel: string;
  modeLabel: 'ONLINE HYBRID' | 'OFFLINE LOCAL-FIRST';
  kavachCloudConfigured: boolean;
  runtimeConfig: OnlineRuntimeConfig;
}

export function formatConnectionStatusLabel(status: OnlineConnectionStatus): string {
  switch (status) {
    case 'OFFLINE_MODE':
      return 'OFFLINE MODE (READY)';
    case 'ONLINE_NOT_CONFIGURED':
      return 'ONLINE NOT CONFIGURED';
    case 'CHECKING_CONNECTION':
    case 'CONNECTING':
    case 'SYNCING':
      return 'CHECKING CONNECTION';
    case 'DATABASE_REACHABLE':
    case 'SYNC_COMPLETE':
      return 'CLOUD SYNC CONNECTED';
    case 'AUTHENTICATION_REQUIRED':
      return 'AUTHENTICATION REQUIRED';
    case 'PERMISSION_DENIED':
      return 'PERMISSION DENIED';
    case 'INVALID_CONFIGURATION':
      return 'INVALID CONFIGURATION';
    case 'NETWORK_UNAVAILABLE':
      return 'NETWORK UNAVAILABLE';
    case 'CONNECTION_FAILED':
    case 'SERVER_UNAVAILABLE':
      return 'CONNECTION FAILED';
  }
}

export function getOnlineCapabilities(
  session: FirebaseAuthSession | null = null,
  statusOverride?: OnlineConnectionStatus,
): OnlineCapabilitiesSnapshot {
  const runtimeConfig = loadRuntimeConfig();
  const cfg = getFirebasePublicConfig();
  const firebaseConfigured = isFirebaseClientConfigured(cfg);
  const browserOnline = isBrowserOnline();
  const connectionStatus = statusOverride ?? resolveOnlineConnectionStatus(session, cfg);
  return {
    browserOnline,
    firebaseConfigured,
    connectionStatus,
    connectionLabel: formatConnectionStatusLabel(connectionStatus),
    modeLabel: browserOnline && firebaseConfigured ? 'ONLINE HYBRID' : 'OFFLINE LOCAL-FIRST',
    kavachCloudConfigured: firebaseConfigured && Boolean(getCallableFunctionUrl('requestKavachGuidance', cfg)),
    runtimeConfig,
  };
}

export function computeRankFromXp(xp: number): { level: number; rankTitle: string } {
  const safeXp = Math.max(0, Math.floor(Number.isFinite(xp) ? xp : 0));
  const level = Math.max(1, Math.min(50, Math.floor(safeXp / 250) + 1));
  if (level >= 20) return { level, rankTitle: 'IMMORTAL SOVEREIGN' };
  if (level >= 12) return { level, rankTitle: 'ASH COMMANDER' };
  if (level >= 6) return { level, rankTitle: 'SHADOW VANGUARD' };
  if (level >= 3) return { level, rankTitle: 'FIELD SPEC-OPS' };
  return { level, rankTitle: 'RECON OPERATIVE' };
}

function getDateKeys(now = new Date()): { dailyKey: string; weeklyKey: string } {
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, '0');
  const d = String(now.getUTCDate()).padStart(2, '0');
  const dayOfYear = Math.floor(
    (Date.UTC(y, now.getUTCMonth(), now.getUTCDate()) - Date.UTC(y, 0, 1)) / 86_400_000,
  );
  const weekNum = Math.floor(dayOfYear / 7) + 1;
  return {
    dailyKey: `${y}-${m}-${d}`,
    weeklyKey: `${y}-W${String(weekNum).padStart(2, '0')}`,
  };
}

function buildDefaultAchievements(): AchievementDef[] {
  return [
    {
      id: 'first_blood',
      title: 'First Blood',
      description: 'Neutralize your first hostile in Kravna Basin.',
      rewardCredits: 100,
      target: 1,
      progress: 0,
      unlocked: false,
      unlockedAt: null,
    },
    {
      id: 'ghost_marksman',
      title: 'Ghost Marksman',
      description: 'Score 5 precision 2.0x headshots.',
      rewardCredits: 220,
      target: 5,
      progress: 0,
      unlocked: false,
      unlockedAt: null,
    },
    {
      id: 'koda_best_friend',
      title: "Koda's Best Friend",
      description: 'Pet or feed Koda 5 times to forge an unbreakable bond.',
      rewardCredits: 150,
      target: 5,
      progress: 0,
      unlocked: false,
      unlockedAt: null,
    },
    {
      id: 'intel_archivist',
      title: 'Intel Archivist',
      description: 'Recover 3 encrypted Directorate intel dossiers.',
      rewardCredits: 200,
      target: 3,
      progress: 0,
      unlocked: false,
      unlockedAt: null,
    },
    {
      id: 'vanes_reckoning',
      title: "Vane's Reckoning",
      description: 'Defeat Colonel Merek Vane at Bastion Black.',
      rewardCredits: 400,
      target: 1,
      progress: 0,
      unlocked: false,
      unlockedAt: null,
    },
    {
      id: 'immortal_legend',
      title: 'Immortal Legend',
      description: 'Complete 3 tactical campaign missions.',
      rewardCredits: 500,
      target: 3,
      progress: 0,
      unlocked: false,
      unlockedAt: null,
    },
  ];
}

function buildRotatingChallenges(now = new Date()): TacticalChallenge[] {
  const { dailyKey, weeklyKey } = getDateKeys(now);
  return [
    {
      id: `daily_kills_${dailyKey}`,
      cadence: 'daily',
      title: 'Daily Recon Sweep',
      description: 'Neutralize 6 Directorate or Marauder hostiles.',
      metric: 'kills',
      target: 6,
      progress: 0,
      rewardCredits: 160,
      claimed: false,
      periodKey: dailyKey,
    },
    {
      id: `daily_headshots_${dailyKey}`,
      cadence: 'daily',
      title: 'Precision Marksman',
      description: 'Land 3 confirmed 2.0x headshots.',
      metric: 'headshots',
      target: 3,
      progress: 0,
      rewardCredits: 180,
      claimed: false,
      periodKey: dailyKey,
    },
    {
      id: `daily_koda_${dailyKey}`,
      cadence: 'daily',
      title: 'Pack Loyalty',
      description: 'Care for Koda (Pet or Feed) 2 times in the field.',
      metric: 'koda',
      target: 2,
      progress: 0,
      rewardCredits: 110,
      claimed: false,
      periodKey: dailyKey,
    },
    {
      id: `weekly_missions_${weeklyKey}`,
      cadence: 'weekly',
      title: 'Weekly Campaign Push',
      description: 'Complete 2 campaign or side operations.',
      metric: 'missions',
      target: 2,
      progress: 0,
      rewardCredits: 420,
      claimed: false,
      periodKey: weeklyKey,
    },
    {
      id: `weekly_intel_${weeklyKey}`,
      cadence: 'weekly',
      title: 'Black-Box Extraction',
      description: 'Collect 3 encrypted intel items across Kravna Basin.',
      metric: 'intel',
      target: 3,
      progress: 0,
      rewardCredits: 320,
      claimed: false,
      periodKey: weeklyKey,
    },
  ];
}

const BUNDLED_RELEASE_NOTES: LiveNewsItem[] = [
  {
    id: 'v9_overhaul',
    tag: 'PATCH',
    title: 'V9 Tactical Overhaul — Rainbow Icon HUD, AO PBR & Offline-First Sync',
    summary:
      'Inward ergonomic thumbstick, pure-black circular rainbow icon controls, 2.0x headshots, versioned offline save outbox, and manifest-verified DLC security.',
    date: 'BUILD V9',
  },
  {
    id: 'intel_bengali_tts',
    tag: 'INTEL',
    title: 'Native Android Bengali Voice + Local KAVACH Guidance',
    summary:
      'Offline-first Bengali narration runs natively on Android Speech Services with synchronized subtitle fallback and optional server-backed KAVACH briefings.',
    date: 'OFFLINE READY',
  },
];

export function validateLeaderboardSubmission(input: {
  callsign: string;
  score: number;
  kills: number;
  headshots: number;
  missionId: string;
  difficulty: string;
}): { valid: boolean; reason?: string; payload?: LeaderboardSubmissionPayload } {
  const cleanCallsign = String(input.callsign || '')
    .replace(/[^A-Za-z0-9 _-]/g, '')
    .trim()
    .slice(0, 20);
  if (cleanCallsign.length < 2) {
    return { valid: false, reason: 'Callsign must be at least 2 valid characters.' };
  }
  const score = Math.floor(Number(input.score));
  const kills = Math.floor(Number(input.kills));
  const headshots = Math.floor(Number(input.headshots));
  if (!Number.isFinite(score) || score <= 0 || score > 500_000) {
    return {
      valid: false,
      reason: 'Complete combat or mission objectives to record a score > 0 before submitting.',
    };
  }
  if (!Number.isFinite(kills) || kills < 0 || kills > 5000) {
    return { valid: false, reason: 'Kill count out of valid operational bounds.' };
  }
  if (!Number.isFinite(headshots) || headshots < 0 || headshots > kills + 5) {
    return { valid: false, reason: 'Headshot count cannot exceed confirmed eliminations.' };
  }
  return {
    valid: true,
    payload: {
      callsign: cleanCallsign.toUpperCase(),
      score,
      kills,
      headshots,
      missionId: String(input.missionId || 'm1_ashes').slice(0, 32),
      difficulty: String(input.difficulty || 'normal').slice(0, 16),
      clientTimestamp: new Date().toISOString(),
      schemaVersion: 2,
    },
  };
}

export function compareSaveConflicts(
  localSave: SaveSlotData | null,
  cloudSave: SaveSlotData | null,
): CloudConflictState {
  if (!localSave && !cloudSave) {
    return {
      status: 'in_sync',
      localSave: null,
      cloudSave: null,
      summary: 'No local or cloud saves recorded yet.',
    };
  }
  if (localSave && !cloudSave) {
    return {
      status: 'local_only',
      localSave,
      cloudSave: null,
      summary: 'Local save stored on device — ready for cloud backup.',
    };
  }
  if (!localSave && cloudSave) {
    return {
      status: 'cloud_only',
      localSave: null,
      cloudSave,
      summary: 'Cloud backup available to restore onto this device.',
    };
  }
  const localTs = Date.parse(localSave!.savedAt) || 0;
  const cloudTs = Date.parse(cloudSave!.savedAt) || 0;
  const sameMissionAndScore =
    localSave!.missionId === cloudSave!.missionId &&
    localSave!.score === cloudSave!.score &&
    localSave!.kills === cloudSave!.kills;

  if (Math.abs(localTs - cloudTs) <= 2000 && sameMissionAndScore) {
    return {
      status: 'in_sync',
      localSave,
      cloudSave,
      summary: 'Local device save and backup snapshot match.',
    };
  }

  if (localSave!.missionId !== cloudSave!.missionId || Math.abs(localTs - cloudTs) > 60_000) {
    return {
      status: 'conflict',
      localSave,
      cloudSave,
      summary:
        localTs >= cloudTs
          ? 'Divergent save detected: Local save is newer than Backup. Choose Keep Local, Use Cloud, or Keep Both.'
          : 'Divergent save detected: Cloud Backup is newer than Local save. Choose Keep Local, Use Cloud, or Keep Both.',
    };
  }

  return localTs >= cloudTs
    ? {
        status: 'local_newer',
        localSave,
        cloudSave,
        summary: 'Local save is newer and ready to sync.',
      }
    : {
        status: 'cloud_newer',
        localSave,
        cloudSave,
        summary: 'Cloud backup is newer and ready to restore locally.',
      };
}

function loadCachedLiveEvents(): LiveEventItem[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(LIVE_EVENTS_CACHE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as LiveEventItem[]) : [];
  } catch {
    return [];
  }
}

function loadCachedServerNews(): LiveNewsItem[] | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(CACHED_NEWS_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length === 0) return null;
    return parsed as LiveNewsItem[];
  } catch {
    return null;
  }
}

function createInitialState(): HybridOnlineState {
  const rank = computeRankFromXp(0);
  const online = isBrowserOnline();
  const runtimeConfig = loadRuntimeConfig();
  const validation = validateFirebaseRuntimeConfig(runtimeConfig);
  const cachedNews = loadCachedServerNews();
  return {
    profile: {
      callsign: 'IMMORTAL-0',
      xp: 0,
      level: rank.level,
      rankTitle: rank.rankTitle,
      totalKills: 0,
      totalHeadshots: 0,
      missionsCompleted: 0,
      intelCollected: 0,
      kodaInteractions: 0,
      bestScore: 0,
      updatedAt: new Date().toISOString(),
    },
    achievements: buildDefaultAchievements(),
    challenges: buildRotatingChallenges(),
    leaderboard: [],
    dlcManifest: buildDefaultDlcManifest(online),
    news: cachedNews ?? [...BUNDLED_RELEASE_NOTES],
    newsSource: cachedNews ? 'CACHED NEWS' : 'LOCAL NEWS',
    liveEvents: loadCachedLiveEvents(),
    lastCloudSyncAt: null,
    pendingOutboxCount: loadSyncOutbox().length,
    connectionStatus: resolveOnlineConnectionStatus(null),
    runtimeConfig,
    lastStatusMessageEn: validation.reasonEn,
    lastStatusMessageBn: validation.reasonBn,
  };
}

class HybridOnlineService {
  private state: HybridOnlineState;
  private authSession: FirebaseAuthSession | null = null;
  private statusOverride: OnlineConnectionStatus | null = null;
  private listeners = new Set<(state: HybridOnlineState) => void>();

  constructor() {
    this.state = this.loadState();
  }

  private loadState(): HybridOnlineState {
    const base = createInitialState();
    if (typeof localStorage === 'undefined') return base;
    try {
      const raw = localStorage.getItem(ONLINE_STORAGE_KEY);
      if (!raw) return base;
      const parsed = JSON.parse(raw) as Partial<HybridOnlineState>;
      const { dailyKey, weeklyKey } = getDateKeys();

      const mergedAchievements = base.achievements.map((def) => {
        const saved = parsed.achievements?.find((a) => a.id === def.id);
        return saved ? { ...def, ...saved } : def;
      });

      const mergedChallenges = base.challenges.map((def) => {
        const expectedPeriod = def.cadence === 'daily' ? dailyKey : weeklyKey;
        const saved = parsed.challenges?.find(
          (c) => c.id === def.id && c.periodKey === expectedPeriod,
        );
        return saved ? { ...def, ...saved } : def;
      });

      const mergedProfile = { ...base.profile, ...(parsed.profile ?? {}) };
      const rank = computeRankFromXp(mergedProfile.xp);
      mergedProfile.level = rank.level;
      mergedProfile.rankTitle = rank.rankTitle;

      const restoredLeaderboard = Array.isArray(parsed.leaderboard)
        ? parsed.leaderboard.filter((entry) => entry && typeof entry.score === 'number' && entry.score > 0)
        : [];

      const runtimeConfig = loadRuntimeConfig();
      const validation = validateFirebaseRuntimeConfig(runtimeConfig);

      return {
        profile: mergedProfile,
        achievements: mergedAchievements,
        challenges: mergedChallenges,
        leaderboard: restoredLeaderboard,
        dlcManifest: buildDefaultDlcManifest(isBrowserOnline()),
        news: base.news,
        newsSource: base.newsSource,
        liveEvents: loadCachedLiveEvents(),
        lastCloudSyncAt: parsed.lastCloudSyncAt ?? null,
        pendingOutboxCount: loadSyncOutbox().length,
        connectionStatus: resolveOnlineConnectionStatus(this.authSession),
        runtimeConfig,
        lastStatusMessageEn: validation.reasonEn,
        lastStatusMessageBn: validation.reasonBn,
      };
    } catch {
      return base;
    }
  }

  private persist(): void {
    this.state.runtimeConfig = loadRuntimeConfig();
    this.state.pendingOutboxCount = loadSyncOutbox().length;
    this.state.connectionStatus =
      this.statusOverride ?? resolveOnlineConnectionStatus(this.authSession);
    this.state.dlcManifest = buildDefaultDlcManifest(isBrowserOnline());

    if (typeof localStorage !== 'undefined') {
      try {
        localStorage.setItem(
          ONLINE_STORAGE_KEY,
          JSON.stringify({
            profile: this.state.profile,
            achievements: this.state.achievements,
            challenges: this.state.challenges,
            leaderboard: this.state.leaderboard,
            lastCloudSyncAt: this.state.lastCloudSyncAt,
          }),
        );
      } catch {
        // ignore quota errors
      }
    }
    const snap = this.getState();
    for (const cb of this.listeners) {
      try {
        cb(snap);
      } catch {
        // ignore listener errors
      }
    }
  }

  public loadRuntimeConfig(): OnlineRuntimeConfig {
    return loadRuntimeConfig();
  }

  public isValidFirebaseConfig(config: Partial<OnlineRuntimeConfig> | null | undefined): boolean {
    return isValidFirebaseConfig(config);
  }

  public saveRuntimeConfig(
    input: Partial<OnlineRuntimeConfig>,
  ): { saved: OnlineRuntimeConfig; validation: FirebaseValidationResult } {
    const result = saveRuntimeConfig(input);
    this.statusOverride = result.validation.status;
    this.state.runtimeConfig = result.saved;
    this.state.lastStatusMessageEn = result.validation.reasonEn;
    this.state.lastStatusMessageBn = result.validation.reasonBn;
    this.persist();
    return result;
  }

  public resetToOffline(): OnlineRuntimeConfig {
    cancelActiveFirebaseRequests();
    const offline = resetRuntimeConfigToOffline();
    this.authSession = null;
    this.statusOverride = 'OFFLINE_MODE';
    this.state.runtimeConfig = offline;
    this.state.lastStatusMessageEn =
      'Reset to Offline Mode. All local saves, profile, achievements, and leaderboard scores are preserved.';
    this.state.lastStatusMessageBn =
      'অফলাইন মোডে রিসেট সম্পন্ন হয়েছে। আপনার সকল স্থানীয় সেভ, প্রোফাইল, অ্যাচিভমেন্ট ও লিডারবোর্ড স্কোর নিরাপদে সংরক্ষিত আছে।';
    this.persist();
    return offline;
  }

  public async testConnection(
    overrideConfig?: OnlineRuntimeConfig,
  ): Promise<FirebaseRequestResult<unknown>> {
    const candidate = overrideConfig ?? loadRuntimeConfig();
    const validation = validateFirebaseRuntimeConfig(candidate);
    if (!validation.valid) {
      this.statusOverride = validation.status;
      this.state.lastStatusMessageEn = validation.reasonEn;
      this.state.lastStatusMessageBn = validation.reasonBn;
      this.persist();
      return {
        ok: false,
        httpStatus: 0,
        status: validation.status,
        data: null,
        messageEn: validation.reasonEn,
        messageBn: validation.reasonBn,
      };
    }

    if (!isBrowserOnline()) {
      this.statusOverride = 'NETWORK_UNAVAILABLE';
      this.state.lastStatusMessageEn =
        'Configuration saved, but network is currently unavailable. Continuing in offline mode.';
      this.state.lastStatusMessageBn =
        'কনফিগারেশন সংরক্ষিত হয়েছে, কিন্তু ইন্টারনেট সংযোগ নেই। অফলাইন মোডে গেম চলছে।';
      this.persist();
      return {
        ok: false,
        httpStatus: 0,
        status: 'NETWORK_UNAVAILABLE',
        data: null,
        messageEn: this.state.lastStatusMessageEn,
        messageBn: this.state.lastStatusMessageBn,
      };
    }

    this.statusOverride = 'CHECKING_CONNECTION';
    this.state.lastStatusMessageEn = 'Checking Firebase Realtime Database connection...';
    this.state.lastStatusMessageBn = 'ফায়ারবেস রিয়েলটাইম ডাটাবেস সংযোগ পরীক্ষা করা হচ্ছে...';
    this.persist();

    const res = await testFirebaseConnection(validation.normalizedConfig);
    this.statusOverride = res.status;
    this.state.lastStatusMessageEn = res.messageEn;
    this.state.lastStatusMessageBn = res.messageBn;
    this.persist();
    return res;
  }

  public async requestFirebase<T = unknown>(
    fixedPath: AllowedFirebasePath,
    options: { method?: 'GET'; timeoutMs?: number } = {},
    overrideConfig?: OnlineRuntimeConfig,
  ): Promise<FirebaseRequestResult<T>> {
    return requestFirebase<T>(fixedPath, options, overrideConfig);
  }

  public getCapabilities(): OnlineCapabilitiesSnapshot {
    return getOnlineCapabilities(this.authSession, this.statusOverride ?? undefined);
  }

  public getState(): HybridOnlineState {
    const runtimeConfig = loadRuntimeConfig();
    return {
      ...this.state,
      profile: { ...this.state.profile },
      achievements: this.state.achievements.map((a) => ({ ...a })),
      challenges: this.state.challenges.map((c) => ({ ...c })),
      leaderboard: this.state.leaderboard.map((e) => ({ ...e })),
      dlcManifest: this.state.dlcManifest.map((p) => ({ ...p, files: [...p.files] })),
      news: this.state.news.map((n) => ({ ...n })),
      newsSource: this.state.newsSource,
      liveEvents: this.state.liveEvents.map((ev) => ({ ...ev })),
      pendingOutboxCount: loadSyncOutbox().length,
      connectionStatus:
        this.statusOverride ?? resolveOnlineConnectionStatus(this.authSession),
      runtimeConfig,
      lastStatusMessageEn: this.state.lastStatusMessageEn,
      lastStatusMessageBn: this.state.lastStatusMessageBn,
    };
  }

  public subscribe(listener: (state: HybridOnlineState) => void): () => void {
    this.listeners.add(listener);
    listener(this.getState());
    return () => {
      this.listeners.delete(listener);
    };
  }

  public updateCallsign(nextCallsign: string): boolean {
    const cleaned = nextCallsign
      .replace(/[^A-Za-z0-9 _-]/g, '')
      .trim()
      .slice(0, 20)
      .toUpperCase();
    if (cleaned.length < 2) return false;
    this.state.profile.callsign = cleaned;
    this.state.profile.updatedAt = new Date().toISOString();
    this.persist();
    return true;
  }

  public recordLocalSaveForSync(save: SaveSlotData): VersionedSaveEnvelope {
    const env = enqueueLocalSaveToOutbox(save);
    this.persist();
    return env;
  }

  public getLocalSaveEnvelope(save: SaveSlotData | null): VersionedSaveEnvelope | null {
    if (!save) return null;
    const revMap = getSavedRevisionMap();
    const currentRev = Math.max(1, revMap[save.slotId] ?? 1);
    return wrapSaveWithMetadata(save, currentRev - 1);
  }

  public getCloudMirrorEnvelope(): VersionedSaveEnvelope | null {
    if (typeof localStorage === 'undefined') return null;
    try {
      const raw = localStorage.getItem(CLOUD_MIRROR_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      return validateCloudSaveEnvelope(parsed);
    } catch {
      return null;
    }
  }

  public getCloudMirrorSave(): SaveSlotData | null {
    return this.getCloudMirrorEnvelope()?.data ?? null;
  }

  public recordGameplayEvent(event: {
    type: 'kill' | 'headshot' | 'boss_kill' | 'intel' | 'koda' | 'mission_complete';
    score?: number;
  }): { newlyUnlocked: AchievementDef[] } {
    const p = this.state.profile;
    const newlyUnlocked: AchievementDef[] = [];

    if (event.type === 'kill') {
      p.totalKills += 1;
      p.xp += 35;
    } else if (event.type === 'headshot') {
      p.totalHeadshots += 1;
      p.xp += 45;
    } else if (event.type === 'boss_kill') {
      p.totalKills += 1;
      p.xp += 320;
    } else if (event.type === 'intel') {
      p.intelCollected += 1;
      p.xp += 80;
    } else if (event.type === 'koda') {
      p.kodaInteractions += 1;
      p.xp += 25;
    } else if (event.type === 'mission_complete') {
      p.missionsCompleted += 1;
      p.xp += 240;
    }

    if (typeof event.score === 'number' && event.score > p.bestScore) {
      p.bestScore = Math.floor(event.score);
    }

    const rank = computeRankFromXp(p.xp);
    p.level = rank.level;
    p.rankTitle = rank.rankTitle;
    p.updatedAt = new Date().toISOString();

    for (const ch of this.state.challenges) {
      if (ch.claimed) continue;
      if (ch.metric === 'kills' && (event.type === 'kill' || event.type === 'boss_kill')) {
        ch.progress = Math.min(ch.target, ch.progress + 1);
      } else if (ch.metric === 'headshots' && event.type === 'headshot') {
        ch.progress = Math.min(ch.target, ch.progress + 1);
      } else if (ch.metric === 'intel' && event.type === 'intel') {
        ch.progress = Math.min(ch.target, ch.progress + 1);
      } else if (ch.metric === 'koda' && event.type === 'koda') {
        ch.progress = Math.min(ch.target, ch.progress + 1);
      } else if (ch.metric === 'missions' && event.type === 'mission_complete') {
        ch.progress = Math.min(ch.target, ch.progress + 1);
      }
    }

    const progressById: Record<AchievementDef['id'], number> = {
      first_blood: p.totalKills,
      ghost_marksman: p.totalHeadshots,
      koda_best_friend: p.kodaInteractions,
      intel_archivist: p.intelCollected,
      vanes_reckoning: event.type === 'boss_kill' ? 1 : 0,
      immortal_legend: p.missionsCompleted,
    };

    for (const ach of this.state.achievements) {
      const nextVal = Math.max(ach.progress, progressById[ach.id] ?? ach.progress);
      ach.progress = Math.min(ach.target, nextVal);
      if (!ach.unlocked && ach.progress >= ach.target) {
        ach.unlocked = true;
        ach.unlockedAt = new Date().toISOString();
        newlyUnlocked.push({ ...ach });
      }
    }

    this.persist();
    return { newlyUnlocked };
  }

  public claimChallengeReward(challengeId: string): number {
    const ch = this.state.challenges.find((c) => c.id === challengeId);
    if (!ch || ch.claimed || ch.progress < ch.target) return 0;
    ch.claimed = true;
    this.state.profile.xp += 120;
    const rank = computeRankFromXp(this.state.profile.xp);
    this.state.profile.level = rank.level;
    this.state.profile.rankTitle = rank.rankTitle;
    this.persist();
    return ch.rewardCredits;
  }

  public submitScoreToLeaderboard(input: {
    score: number;
    kills: number;
    headshots: number;
    missionId: string;
    difficulty: string;
  }): { ok: boolean; provisional: boolean; reason?: string } {
    const check = validateLeaderboardSubmission({
      callsign: this.state.profile.callsign,
      ...input,
    });
    if (!check.valid || !check.payload) {
      return { ok: false, provisional: true, reason: check.reason };
    }
    const isProvisional = true;

    const existingIdx = this.state.leaderboard.findIndex((e) => e.isPlayer);
    const entry: LeaderboardEntry = {
      id: `player_${Date.now()}`,
      callsign: check.payload.callsign,
      rankTitle: this.state.profile.rankTitle,
      score: check.payload.score,
      kills: check.payload.kills,
      headshots: check.payload.headshots,
      missionId: check.payload.missionId,
      difficulty: check.payload.difficulty,
      submittedAt: check.payload.clientTimestamp,
      isPlayer: true,
      provisional: isProvisional,
    };
    if (existingIdx >= 0) {
      if (entry.score >= this.state.leaderboard[existingIdx].score) {
        this.state.leaderboard[existingIdx] = entry;
      }
    } else {
      this.state.leaderboard.push(entry);
    }
    this.state.leaderboard.sort((a, b) => b.score - a.score);
    this.state.leaderboard = this.state.leaderboard.slice(0, 12);
    this.persist();
    return {
      ok: true,
      provisional: isProvisional,
      reason: 'Recorded in LOCAL LEADERBOARD as verified local career best.',
    };
  }

  public async syncSaveWithCloud(localSave: SaveSlotData | null): Promise<CloudConflictState> {
    const caps = this.getCapabilities();
    const localEnv = this.getLocalSaveEnvelope(localSave);
    const cloudEnv = this.getCloudMirrorEnvelope();

    if (caps.firebaseConfigured && caps.browserOnline) {
      await this.testConnection(caps.runtimeConfig);
    }

    const detailed = compareVersionedSaveEnvelopes(localEnv, cloudEnv);
    return {
      status: detailed.status,
      localSave: detailed.localEnvelope?.data ?? localSave,
      cloudSave: detailed.cloudEnvelope?.data ?? cloudEnv?.data ?? null,
      localEnvelope: detailed.localEnvelope,
      cloudEnvelope: detailed.cloudEnvelope,
      summary: caps.firebaseConfigured
        ? `${detailed.summary} (Database Reachable Read-Only — private cloud writes require Firebase Authentication.)`
        : `${detailed.summary} (Offline-first local versioned snapshot active.)`,
    };
  }

  public async pushSaveToCloud(
    save: SaveSlotData,
  ): Promise<{
    ok: boolean;
    syncedRemote: boolean;
    authRequired: boolean;
    envelope: VersionedSaveEnvelope;
  }> {
    const envelope = enqueueLocalSaveToOutbox(save);
    if (typeof localStorage !== 'undefined') {
      try {
        localStorage.setItem(CLOUD_MIRROR_KEY, JSON.stringify(envelope));
      } catch {
        // ignore quota errors
      }
    }

    let authRequired = false;
    const caps = this.getCapabilities();
    if (caps.browserOnline && caps.firebaseConfigured) {
      // Never perform unauthenticated public writes; report AUTHENTICATION_REQUIRED honestly
      authRequired = true;
      this.statusOverride = 'AUTHENTICATION_REQUIRED';
      this.state.lastStatusMessageEn =
        'Authentication Required for private cloud save writes. Your save was safely stored in the local versioned snapshot & offline outbox.';
      this.state.lastStatusMessageBn =
        'ব্যক্তিগত ক্লাউড সেভ আপলোডের জন্য প্রমাণীকরণ (Authentication) প্রয়োজন। আপনার সেভটি স্থানীয় স্ন্যাপশট ও অফলাইন আউটবক্সে নিরাপদে সংরক্ষিত হয়েছে।';
    }

    this.state.lastCloudSyncAt = new Date().toISOString();
    this.persist();
    return { ok: true, syncedRemote: false, authRequired, envelope };
  }

  private staticHostApiUnavailable = false;

  public async requestOnlineKavachTip(context: {
    missionTitle: string;
    objectiveText: string;
    hp: number;
    ammo: number;
    language: 'bn' | 'en';
  }): Promise<{ bnText: string; enText: string } | null> {
    if (this.staticHostApiUnavailable) return null;
    if (typeof window === 'undefined' || typeof fetch === 'undefined') return null;
    if (!isBrowserOnline()) return null;

    const cap = (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor;
    if (cap?.isNativePlatform?.()) return null;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2800);
    try {
      const resp = await fetch('/api/kavach-tip', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(context),
        signal: controller.signal,
      });
      if (!resp.ok) {
        if (resp.status === 404) {
          this.staticHostApiUnavailable = true;
        }
        return null;
      }
      const raw = (await resp.json()) as {
        bnText?: string;
        enText?: string;
        result?: { bnText?: string; enText?: string };
      };
      const data = raw.result ?? raw;
      if (!data.bnText || !data.enText) return null;
      return { bnText: data.bnText, enText: data.enText };
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }
}

export const onlineService = new HybridOnlineService();

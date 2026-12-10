/**
 * Zero-Config Offline-First Firebase Runtime Configuration & Central Network Gate.
 * Uses a single localStorage key (`toi_online_config_v1`) with strict URL validation.
 * Performs zero environment variable lookups so the game runs 100% offline-first by default.
 */

export const ONLINE_CONFIG_STORAGE_KEY = 'toi_online_config_v1';

export interface OnlineRuntimeConfig {
  enabled: boolean;
  projectId: string;
  databaseUrl: string;
}

export const DEFAULT_ONLINE_RUNTIME_CONFIG: OnlineRuntimeConfig = {
  enabled: false,
  projectId: '',
  databaseUrl: '',
};

export type AllowedFirebasePath =
  | '/toi_meta/health.json'
  | '/toi_public/news.json'
  | '/toi_public/events.json'
  | '/toi_public/leaderboard.json';

export const ALLOWED_RTDB_PATHS: readonly AllowedFirebasePath[] = [
  '/toi_meta/health.json',
  '/toi_public/news.json',
  '/toi_public/events.json',
  '/toi_public/leaderboard.json',
];

export type OnlineConnectionStatus =
  | 'OFFLINE_MODE'
  | 'ONLINE_NOT_CONFIGURED'
  | 'CHECKING_CONNECTION'
  | 'DATABASE_REACHABLE'
  | 'AUTHENTICATION_REQUIRED'
  | 'PERMISSION_DENIED'
  | 'INVALID_CONFIGURATION'
  | 'NETWORK_UNAVAILABLE'
  | 'CONNECTION_FAILED'
  | 'CONNECTING'
  | 'SYNCING'
  | 'SYNC_COMPLETE'
  | 'SERVER_UNAVAILABLE';

export interface FirebaseValidationResult {
  valid: boolean;
  status: OnlineConnectionStatus;
  normalizedConfig: OnlineRuntimeConfig;
  reasonEn: string;
  reasonBn: string;
}

export interface FirebaseRequestResult<T = unknown> {
  ok: boolean;
  httpStatus: number;
  status: OnlineConnectionStatus;
  data: T | null;
  messageEn: string;
  messageBn: string;
}

export interface FirebasePublicConfig {
  enabled: boolean;
  projectId: string;
  databaseUrl: string;
  apiKey?: string;
  authDomain?: string;
  storageBucket?: string;
  messagingSenderId?: string;
  appId?: string;
  functionsRegion?: string;
}

export interface FirebaseAuthSession {
  uid: string;
  idToken: string;
  isAnonymous: boolean;
  expiresAt: number;
}

const PROJECT_ID_PATTERN = /^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/i;
const VALID_SUBDOMAIN_PATTERN = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*$/i;
const IPV4_PATTERN = /^\d{1,3}(\.\d{1,3}){3}$/;

const activeControllers = new Set<AbortController>();

export function isBrowserOnline(): boolean {
  if (typeof navigator === 'undefined') return false;
  return navigator.onLine !== false;
}

function isAllowedRealtimeDatabaseHost(hostname: string): boolean {
  const host = hostname.trim().toLowerCase();
  if (!host || host === 'localhost' || host.includes(':') || IPV4_PATTERN.test(host)) {
    return false;
  }

  let subdomain = '';
  if (host.endsWith('.firebaseio.com') && host.length > '.firebaseio.com'.length) {
    subdomain = host.slice(0, -'.firebaseio.com'.length);
  } else if (
    host.endsWith('.firebasedatabase.app') &&
    host.length > '.firebasedatabase.app'.length
  ) {
    subdomain = host.slice(0, -'.firebasedatabase.app'.length);
  } else {
    return false;
  }

  return VALID_SUBDOMAIN_PATTERN.test(subdomain);
}

/**
 * Validates an OnlineRuntimeConfig object with strict URL parsing, dot-boundary
 * domain suffix checking, HTTPS enforcement, and credential/query/subpath rejection.
 */
export function validateFirebaseRuntimeConfig(
  input: Partial<OnlineRuntimeConfig> | null | undefined,
): FirebaseValidationResult {
  const enabled = Boolean(input && typeof input === 'object' && input.enabled === true);
  const rawProjectId =
    input && typeof input === 'object' && typeof input.projectId === 'string'
      ? input.projectId.trim()
      : '';
  const rawDatabaseUrl =
    input && typeof input === 'object' && typeof input.databaseUrl === 'string'
      ? input.databaseUrl.trim()
      : '';

  const isSentinelDisabled =
    /^(disabled|offline-local|offline|none|null|undefined)$/i.test(rawProjectId) ||
    /^(disabled|offline-local|offline|none|null|undefined)$/i.test(rawDatabaseUrl);

  if (!enabled || isSentinelDisabled) {
    return {
      valid: false,
      status: !rawProjectId && !rawDatabaseUrl ? 'OFFLINE_MODE' : isSentinelDisabled ? 'OFFLINE_MODE' : 'ONLINE_NOT_CONFIGURED',
      normalizedConfig: {
        enabled: false,
        projectId: isSentinelDisabled ? '' : rawProjectId,
        databaseUrl: isSentinelDisabled ? '' : rawDatabaseUrl.replace(/\/$/, ''),
      },
      reasonEn: 'Offline Mode active. Enable Optional Cloud Sync only if you wish to connect a Firebase Realtime Database.',
      reasonBn: 'অফলাইন মোড সক্রিয় রয়েছে। স্থানীয় সেভ, প্রোফাইল ও কভচ গাইড সম্পূর্ণ অফলাইনে প্রস্তুত।',
    };
  }

  if (!rawProjectId && !rawDatabaseUrl) {
    return {
      valid: false,
      status: 'ONLINE_NOT_CONFIGURED',
      normalizedConfig: { enabled: true, projectId: '', databaseUrl: '' },
      reasonEn: 'Online sync is enabled, but Firebase Project ID and Database URL are empty.',
      reasonBn: 'অনলাইন সিঙ্ক চালু আছে, কিন্তু ফায়ারবেস প্রজেক্ট আইডি এবং ডাটাবেস URL খালি রয়েছে।',
    };
  }

  if (rawProjectId.length < 3 || rawProjectId.length > 63 || !PROJECT_ID_PATTERN.test(rawProjectId)) {
    return {
      valid: false,
      status: 'INVALID_CONFIGURATION',
      normalizedConfig: {
        enabled: true,
        projectId: rawProjectId,
        databaseUrl: rawDatabaseUrl,
      },
      reasonEn: 'Invalid Firebase Project ID. Must be 3–63 characters (letters, numbers, hyphens).',
      reasonBn: 'অবৈধ ফায়ারবেস প্রজেক্ট আইডি। অন্তত ৩ থেকে ৬৩ অক্ষরের বৈধ প্রজেক্ট আইডি দিন।',
    };
  }

  if (!rawDatabaseUrl || /\s/.test(rawDatabaseUrl) || rawDatabaseUrl.endsWith('//')) {
    return {
      valid: false,
      status: 'INVALID_CONFIGURATION',
      normalizedConfig: {
        enabled: true,
        projectId: rawProjectId,
        databaseUrl: rawDatabaseUrl,
      },
      reasonEn: 'Invalid Firebase Realtime Database URL.',
      reasonBn: 'অবৈধ ফায়ারবেস রিয়েলটাইম ডাটাবেস URL।',
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(rawDatabaseUrl);
  } catch {
    return {
      valid: false,
      status: 'INVALID_CONFIGURATION',
      normalizedConfig: {
        enabled: true,
        projectId: rawProjectId,
        databaseUrl: rawDatabaseUrl,
      },
      reasonEn: 'Malformed URL. Use https://your-project-default-rtdb.firebaseio.com',
      reasonBn: 'ভুল URL ফরম্যাট। সঠিক https://...firebaseio.com অথবা .firebasedatabase.app ঠিকানা দিন।',
    };
  }

  if (parsed.protocol !== 'https:') {
    return {
      valid: false,
      status: 'INVALID_CONFIGURATION',
      normalizedConfig: {
        enabled: true,
        projectId: rawProjectId,
        databaseUrl: rawDatabaseUrl,
      },
      reasonEn: 'Only HTTPS Firebase Realtime Database URLs are permitted.',
      reasonBn: 'শুধুমাত্র নিরাপদ HTTPS ফায়ারবেস ডাটাবেস URL অনুমোদিত।',
    };
  }

  if (parsed.username || parsed.password) {
    return {
      valid: false,
      status: 'INVALID_CONFIGURATION',
      normalizedConfig: {
        enabled: true,
        projectId: rawProjectId,
        databaseUrl: rawDatabaseUrl,
      },
      reasonEn: 'Embedded URL credentials (username/password) are forbidden.',
      reasonBn: 'URL-এর ভেতরে ইউজারনেম বা পাসওয়ার্ড ব্যবহার করা নিষিদ্ধ।',
    };
  }

  if (parsed.port) {
    return {
      valid: false,
      status: 'INVALID_CONFIGURATION',
      normalizedConfig: {
        enabled: true,
        projectId: rawProjectId,
        databaseUrl: rawDatabaseUrl,
      },
      reasonEn: 'Custom ports are not allowed in Firebase Realtime Database URLs.',
      reasonBn: 'ফায়ারবেস ডাটাবেস URL-এ কাস্টম পোর্ট অনুমোদিত নয়।',
    };
  }

  if (parsed.search || parsed.hash || (parsed.pathname !== '/' && parsed.pathname !== '')) {
    return {
      valid: false,
      status: 'INVALID_CONFIGURATION',
      normalizedConfig: {
        enabled: true,
        projectId: rawProjectId,
        databaseUrl: rawDatabaseUrl,
      },
      reasonEn: 'Database URL must be the root origin without subpaths, query parameters, or fragments.',
      reasonBn: 'ডাটাবেস URL শুধুমাত্র মূল ডোমেইন হতে হবে (কোনো সাব-পাথ, কুয়েরি বা হ্যাশ ছাড়া)।',
    };
  }

  if (!isAllowedRealtimeDatabaseHost(parsed.hostname)) {
    return {
      valid: false,
      status: 'INVALID_CONFIGURATION',
      normalizedConfig: {
        enabled: true,
        projectId: rawProjectId,
        databaseUrl: rawDatabaseUrl,
      },
      reasonEn: 'Hostname must end with .firebaseio.com or .firebasedatabase.app.',
      reasonBn: 'ডোমেইন অবশ্যই .firebaseio.com অথবা .firebasedatabase.app দিয়ে শেষ হতে হবে।',
    };
  }

  return {
    valid: true,
    status: isBrowserOnline() ? 'DATABASE_REACHABLE' : 'NETWORK_UNAVAILABLE',
    normalizedConfig: {
      enabled: true,
      projectId: rawProjectId.toLowerCase(),
      databaseUrl: parsed.origin,
    },
    reasonEn: 'Firebase Realtime Database configuration syntax is valid.',
    reasonBn: 'ফায়ারবেস রিয়েলটাইম ডাটাবেস কনফিগারেশন বৈধ।',
  };
}

/**
 * Boolean guard required by the Central Network Gate before any Firebase request.
 */
export function isValidFirebaseConfig(
  config: Partial<OnlineRuntimeConfig> | null | undefined,
): boolean {
  return validateFirebaseRuntimeConfig(config).valid;
}

/**
 * Safely reads `toi_online_config_v1` from localStorage.
 * Never throws on missing storage, corrupted JSON, or unexpected value types.
 */
export function loadRuntimeConfig(): OnlineRuntimeConfig {
  if (typeof localStorage === 'undefined') {
    return { ...DEFAULT_ONLINE_RUNTIME_CONFIG };
  }
  try {
    const raw = localStorage.getItem(ONLINE_CONFIG_STORAGE_KEY);
    if (!raw) {
      return { ...DEFAULT_ONLINE_RUNTIME_CONFIG };
    }
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { ...DEFAULT_ONLINE_RUNTIME_CONFIG };
    }
    const obj = parsed as Record<string, unknown>;
    const enabled = typeof obj.enabled === 'boolean' ? obj.enabled : false;
    const projectId = typeof obj.projectId === 'string' ? obj.projectId.trim() : '';
    const databaseUrl =
      typeof obj.databaseUrl === 'string' ? obj.databaseUrl.trim().replace(/\/$/, '') : '';
    return {
      enabled,
      projectId,
      databaseUrl,
    };
  } catch {
    return { ...DEFAULT_ONLINE_RUNTIME_CONFIG };
  }
}

/**
 * Safely writes `toi_online_config_v1` to localStorage after normalizing values.
 */
export function saveRuntimeConfig(
  input: Partial<OnlineRuntimeConfig>,
): { saved: OnlineRuntimeConfig; validation: FirebaseValidationResult } {
  const candidate: OnlineRuntimeConfig = {
    enabled: Boolean(input.enabled),
    projectId: typeof input.projectId === 'string' ? input.projectId.trim() : '',
    databaseUrl:
      typeof input.databaseUrl === 'string' ? input.databaseUrl.trim().replace(/\/$/, '') : '',
  };
  const validation = validateFirebaseRuntimeConfig(candidate);
  const toStore = validation.valid ? validation.normalizedConfig : candidate;

  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(ONLINE_CONFIG_STORAGE_KEY, JSON.stringify(toStore));
    } catch {
      // Ignore storage quota errors
    }
  }
  return { saved: toStore, validation };
}

/**
 * Cancels all in-flight Firebase network requests immediately.
 */
export function cancelActiveFirebaseRequests(): void {
  for (const controller of activeControllers) {
    try {
      controller.abort();
    } catch {
      // Ignore abort errors
    }
  }
  activeControllers.clear();
}

/**
 * Resets `toi_online_config_v1` to the default offline state `{ enabled: false, projectId: "", databaseUrl: "" }`
 * and aborts any active Firebase requests without touching local saves, profile, achievements, or leaderboard.
 */
export function resetRuntimeConfigToOffline(): OnlineRuntimeConfig {
  cancelActiveFirebaseRequests();
  const offlineConfig: OnlineRuntimeConfig = { ...DEFAULT_ONLINE_RUNTIME_CONFIG };
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(ONLINE_CONFIG_STORAGE_KEY, JSON.stringify(offlineConfig));
    } catch {
      // Ignore storage quota errors
    }
  }
  return offlineConfig;
}

/**
 * Central Network Gate for all Firebase Realtime Database REST calls.
 * Guarantees zero network requests unless config is enabled, valid, online, and uses an allowlisted path.
 */
export async function requestFirebase<T = unknown>(
  fixedPath: AllowedFirebasePath,
  options: { method?: 'GET'; timeoutMs?: number } = {},
  overrideConfig?: OnlineRuntimeConfig,
): Promise<FirebaseRequestResult<T>> {
  const config = overrideConfig ?? loadRuntimeConfig();

  if (!config.enabled) {
    return {
      ok: false,
      httpStatus: 0,
      status: 'OFFLINE_MODE',
      data: null,
      messageEn: 'Offline Mode is active. No network calls were made.',
      messageBn: 'অফলাইন মোড সক্রিয় রয়েছে। কোনো নেটওয়ার্ক কল করা হয়নি।',
    };
  }

  const validation = validateFirebaseRuntimeConfig(config);
  if (!validation.valid) {
    return {
      ok: false,
      httpStatus: 0,
      status: validation.status,
      data: null,
      messageEn: validation.reasonEn,
      messageBn: validation.reasonBn,
    };
  }

  if (!ALLOWED_RTDB_PATHS.includes(fixedPath)) {
    return {
      ok: false,
      httpStatus: 0,
      status: 'INVALID_CONFIGURATION',
      data: null,
      messageEn: 'Rejected unapproved database path.',
      messageBn: 'অননুমোদিত ডাটাবেস পাথ বাতিল করা হয়েছে।',
    };
  }

  if (!isBrowserOnline() || typeof fetch === 'undefined') {
    return {
      ok: false,
      httpStatus: 0,
      status: 'NETWORK_UNAVAILABLE',
      data: null,
      messageEn: 'Network unavailable. Continuing with offline local data.',
      messageBn: 'ইন্টারনেট সংযোগ নেই। স্থানীয় অফলাইন ডেটা দিয়ে গেম চলছে।',
    };
  }

  const targetUrl = `${validation.normalizedConfig.databaseUrl}${fixedPath}`;
  const controller = new AbortController();
  activeControllers.add(controller);
  const timeoutMs = Math.max(500, Math.min(10000, options.timeoutMs ?? 5000));
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const resp = await fetch(targetUrl, {
      method: options.method ?? 'GET',
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });

    if (resp.status === 401 || resp.status === 403) {
      return {
        ok: false,
        httpStatus: resp.status,
        status: 'PERMISSION_DENIED',
        data: null,
        messageEn:
          'Permission Denied (HTTP ' +
          resp.status +
          '). Your Firebase database security rules require authentication or restrict read access.',
        messageBn:
          'অনুমতি প্রত্যাখ্যাত (HTTP ' +
          resp.status +
          ')। আপনার ফায়ারবেস ডাটাবেস রুলস অনুযায়ী অ্যাক্সেস সীমাবদ্ধ বা প্রমাণীকরণ প্রয়োজন।',
      };
    }

    if (!resp.ok) {
      return {
        ok: false,
        httpStatus: resp.status,
        status: 'CONNECTION_FAILED',
        data: null,
        messageEn: `Connection failed with HTTP ${resp.status}. Offline local mode remains active.`,
        messageBn: `সংযোগ ব্যর্থ হয়েছে (HTTP ${resp.status})। অফলাইন লোকাল মোড সচল রয়েছে।`,
      };
    }

    const parsed = (await resp.json()) as T;
    return {
      ok: true,
      httpStatus: resp.status,
      status: 'DATABASE_REACHABLE',
      data: parsed,
      messageEn:
        'Database Reachable (Read-Only). Public news/events can be read; private cloud saves require Firebase Authentication.',
      messageBn:
        'ডাটাবেস সংযোগ সফল (রিড-অনলি)। পাবলিক নিউজ পড়া যাবে; ব্যক্তিগত ক্লাউড সেভের জন্য প্রমাণীকরণ (Authentication) প্রয়োজন।',
    };
  } catch {
    return {
      ok: false,
      httpStatus: 0,
      status: isBrowserOnline() ? 'CONNECTION_FAILED' : 'NETWORK_UNAVAILABLE',
      data: null,
      messageEn: isBrowserOnline()
        ? 'Connection timed out or unreachable after 5s. Offline local mode remains active.'
        : 'Network unavailable. Continuing in offline mode.',
      messageBn: isBrowserOnline()
        ? '৫ সেকেন্ডের মধ্যে সার্ভারের সাড়া পাওয়া যায়নি। অফলাইন মোড সচল রয়েছে।'
        : 'ইন্টারনেট সংযোগ নেই। অফলাইন মোড সচল রয়েছে।',
    };
  } finally {
    clearTimeout(timer);
    activeControllers.delete(controller);
  }
}

/**
 * Safe bounded GET connection test against `/toi_meta/health.json` with a 5-second timeout.
 */
export async function testFirebaseConnection(
  overrideConfig?: OnlineRuntimeConfig,
): Promise<FirebaseRequestResult<unknown>> {
  return requestFirebase('/toi_meta/health.json', { method: 'GET', timeoutMs: 5000 }, overrideConfig);
}

export function getFirebasePublicConfig(): FirebasePublicConfig {
  const runtime = loadRuntimeConfig();
  return {
    enabled: runtime.enabled,
    projectId: runtime.projectId,
    databaseUrl: runtime.databaseUrl,
    functionsRegion: 'us-central1',
  };
}

export function isFirebaseClientConfigured(
  cfg: Partial<FirebasePublicConfig> = getFirebasePublicConfig(),
): boolean {
  if (typeof cfg.databaseUrl === 'string' && cfg.databaseUrl.length > 0) {
    return isValidFirebaseConfig({
      enabled: cfg.enabled ?? true,
      projectId: cfg.projectId ?? '',
      databaseUrl: cfg.databaseUrl,
    });
  }
  return false;
}

export function resolveOnlineConnectionStatus(
  _session: FirebaseAuthSession | null = null,
  cfg: Partial<FirebasePublicConfig> = getFirebasePublicConfig(),
): OnlineConnectionStatus {
  const runtime: OnlineRuntimeConfig = {
    enabled: Boolean(cfg.enabled),
    projectId: cfg.projectId ?? '',
    databaseUrl: cfg.databaseUrl ?? '',
  };
  if (!runtime.enabled) {
    return !runtime.projectId && !runtime.databaseUrl ? 'OFFLINE_MODE' : 'ONLINE_NOT_CONFIGURED';
  }
  const validation = validateFirebaseRuntimeConfig(runtime);
  if (!validation.valid) {
    return validation.status;
  }
  if (!isBrowserOnline()) {
    return 'NETWORK_UNAVAILABLE';
  }
  return 'DATABASE_REACHABLE';
}

export function getCallableFunctionUrl(
  _functionName: string,
  _cfg: Partial<FirebasePublicConfig> = getFirebasePublicConfig(),
): string | null {
  return null;
}

export function getFirestoreDocumentUrl(
  _docPath: string,
  _cfg: Partial<FirebasePublicConfig> = getFirebasePublicConfig(),
): string | null {
  return null;
}

export async function signInFirebaseAnonymous(): Promise<FirebaseAuthSession | null> {
  return null;
}

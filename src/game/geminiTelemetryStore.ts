/**
 * Throne of Immortals — Gemini Testing Live Telemetry Store
 * Zero-overhead when inactive; high-precision 300-frame ring buffer, lag spike timeline,
 * PerformanceObserver long-task monitor, global tap latency & dropped-tap tracker,
 * and runtime/WebGL error interceptor when enabled.
 */

export interface EngineTelemetrySnapshot {
  phase: string;
  fps: number;
  frameTimeMs: number;
  drawCalls: number;
  triangles: number;
  geometries: number;
  textures: number;
  pixelRatio: number;
  canvasWidth: number;
  canvasHeight: number;
  graphicsQuality: string;
  useComposerActive: boolean;
  isSoftwareGl: boolean;
  webglVersion: 'WebGL2' | 'WebGL1' | 'NONE';
  gpuRenderer: string;
  gpuVendor: string;
  maxTextureSize: number;
  bootDurationMs: number;
  activeEnemiesCount: number;
  renderPaused: boolean;
  webglContextLost: boolean;
  realGlbLoadedCount?: number;
  activePrimitiveBoxLeakCount?: number;
  hdriMode?: 'external-hdr' | 'procedural-pmrem';
  pbrSetsBoundCount?: number;
}

export interface QaControlProbeResult {
  passed: boolean;
  latencyMs: number;
  detail: string;
}

export type LagSpikeSeverity = 'MINOR_STUTTER' | 'MAJOR_LAG_SPIKE' | 'FREEZE_HANG';

export interface LagSpikeEvent {
  timestamp: string;
  elapsedMs: number;
  durationMs: number;
  severity: LagSpikeSeverity;
  phase: string;
  activeModal: string | null;
}

export interface ButtonTapEvent {
  timestamp: string;
  label: string;
  latencyMs: number;
  slow: boolean;
  dropped: boolean;
  x: number;
  y: number;
}

export interface RuntimeErrorRecord {
  timestamp: string;
  source: 'error' | 'rejection' | 'console.error' | 'webgl';
  message: string;
  stackSnippet: string;
}

export interface UserFlaggedMoment {
  timestamp: string;
  elapsedMs: number;
  fps: number;
  phase: string;
  drawCalls: number;
  lastButton: string;
  note: string;
}

export type GeminiTestStatus = 'PASS' | 'WARN' | 'SLOW' | 'FAIL' | 'UNSUPPORTED';
export type GeminiIssueSeverity = 'OK' | 'P0 CRITICAL' | 'P1 MAJOR' | 'P2 POLISH';

export interface GeminiTestStepResult {
  id: string;
  phase: string;
  module: string;
  target: string;
  status: GeminiTestStatus;
  latencyMs: number;
  detail: string;
  severity: GeminiIssueSeverity;
}

export interface GeminiConfirmedIssue {
  severity: 'P0 CRITICAL' | 'P1 MAJOR' | 'P2 POLISH';
  module: string;
  title: string;
  evidence: string;
  fixHint: string;
  timestamp: string;
}

export interface GeminiLiveTestReport {
  reportTitle: 'Gemini Live Test Report';
  fileName: 'Gemini Live Test Report.pdf';
  generatedAtIso: string;
  gameTitle: 'Throne of Immortals';
  mode: 'AUTO_SCREEN_TEST' | 'LIVE_VIDEO_SESSION';
  healthScore: number;
  durationSec: number;
  deviceAndWebGL: {
    userAgent: string;
    viewport: string;
    orientation: 'landscape' | 'portrait';
    devicePixelRatio: number;
    effectivePixelRatio: number;
    webglVersion: string;
    isSoftwareGl: boolean;
    gpuRenderer: string;
    gpuVendor: string;
    maxTextureSize: number;
    graphicsQuality: string;
    useComposerActive: boolean;
    touchCapable: boolean;
  };
  performanceSummary: {
    bootTimeMs: number;
    menuFps: number;
    gameplayAvgFps: number;
    gameplay1PctLowFps: number;
    minFps: number;
    avgFrameTimeMs: number;
    maxFrameTimeMs: number;
    jankPercent: number;
    lagSpikeCount: number;
    freezeCount: number;
    longTaskSupported: boolean;
    longTaskCount: number;
    maxLongTaskMs: number;
    totalBlockingTimeMs: number;
    drawCalls: number;
    triangles: number;
    geometries: number;
    textures: number;
    geometriesDelta: number;
    texturesDelta: number;
    memoryMb: number | 'UNSUPPORTED_ON_DEVICE';
    memoryLimitMb: number | 'UNSUPPORTED_ON_DEVICE';
    totalTaps: number;
    avgTapLatencyMs: number;
    maxTapLatencyMs: number;
    droppedTapSuspectsCount: number;
  };
  testSteps: GeminiTestStepResult[];
  confirmedIssues: GeminiConfirmedIssue[];
  lagSpikes: LagSpikeEvent[];
  tapEvents: ButtonTapEvent[];
  runtimeErrors: RuntimeErrorRecord[];
  userFlaggedMoments: UserFlaggedMoment[];
}

export interface GeminiLiveTelemetryState {
  active: boolean;
  elapsedSec: number;
  elapsedFormatted: string;
  currentFps: number;
  avgFps: number;
  minFps: number;
  onePercentLowFps: number;
  frameTimeMs: number;
  maxFrameTimeMs: number;
  jankPercent: number;
  recent24FrameMs: number[];
  minorStutterCount: number;
  majorLagSpikeCount: number;
  freezeCount: number;
  lagSpikes: LagSpikeEvent[];
  longTaskSupported: boolean;
  longTaskCount: number;
  maxLongTaskMs: number;
  totalBlockingTimeMs: number;
  memorySupported: boolean;
  memoryUsedMb: number | null;
  memoryLimitMb: number | null;
  totalTaps: number;
  avgTapLatencyMs: number;
  maxTapLatencyMs: number;
  lastTapLabel: string;
  lastTapLatencyMs: number;
  droppedTapSuspectsCount: number;
  slowButtonCount: number;
  recentTaps: ButtonTapEvent[];
  runtimeErrors: RuntimeErrorRecord[];
  userFlaggedMoments: UserFlaggedMoment[];
  engine: EngineTelemetrySnapshot;
}

const DEFAULT_ENGINE_SNAPSHOT: EngineTelemetrySnapshot = {
  phase: 'title',
  fps: 0,
  frameTimeMs: 0,
  drawCalls: 0,
  triangles: 0,
  geometries: 0,
  textures: 0,
  pixelRatio: 1,
  canvasWidth: 0,
  canvasHeight: 0,
  graphicsQuality: 'balanced',
  useComposerActive: false,
  isSoftwareGl: false,
  webglVersion: 'WebGL2',
  gpuRenderer: 'UNKNOWN',
  gpuVendor: 'UNKNOWN',
  maxTextureSize: 0,
  bootDurationMs: 0,
  activeEnemiesCount: 0,
  renderPaused: false,
  webglContextLost: false,
  realGlbLoadedCount: 0,
  activePrimitiveBoxLeakCount: 0,
  hdriMode: 'procedural-pmrem',
  pbrSetsBoundCount: 0,
};

export const OWNER_PASSCODE_SESSION_KEY = 'toi_gemini_owner_unlocked';

export function sanitizeOwnerInput(raw: string): string {
  return String(raw ?? '')
    .normalize('NFKC')
    .replace(/[\u00C0-\u024F\u1E00-\u1EFF]/g, (ch) => ch.normalize('NFD').replace(/[\u0300-\u036f]/g, ''))
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[\u200B-\u200F\u202A-\u202E\uFEFF\u00A0\u2060\r\n\t]/g, '')
    .trim();
}

export function validateOwnerPasscode(input: string): boolean {
  return sanitizeOwnerInput(input).toLowerCase() === 'sandeep';
}

export type VipCanonicalName = 'Sandeep' | 'Shreyan' | 'Kairabh';

export interface VipNameMatchResult {
  matched: boolean;
  canonicalName?: VipCanonicalName;
}

const VIP_BENGALI_VARIANTS: ReadonlyArray<{ canonical: VipCanonicalName; forms: ReadonlyArray<string> }> = [
  { canonical: 'Sandeep', forms: ['সন্দীপ', 'সন্দিপ'] },
  { canonical: 'Shreyan', forms: ['শ্রেয়ান', 'শ্রেয়ান', 'শ্রেয়ন', 'শ্রেয়ন'] },
  { canonical: 'Kairabh', forms: ['কৈরব', 'কৈরভ'] },
];

const VIP_ENGLISH_VARIANTS: ReadonlyArray<{
  canonical: VipCanonicalName;
  startChars: ReadonlyArray<string>;
  endChars: ReadonlyArray<string>;
  targets: ReadonlyArray<string>;
  variants: ReadonlyArray<string>;
}> = [
  {
    canonical: 'Sandeep',
    startChars: ['s'],
    endChars: ['p', 'b'],
    targets: ['sandeep', 'sandip'],
    variants: [
      'sandeep',
      'sandip',
      'sondeep',
      'sondip',
      'sandep',
      'sundip',
      'sundeep',
      'sandiep',
      'sandeeb',
      'sandib',
    ],
  },
  {
    canonical: 'Shreyan',
    startChars: ['s'],
    endChars: ['n'],
    targets: ['shreyan', 'shryan'],
    variants: [
      'shreyan',
      'shryan',
      'sreyan',
      'sryan',
      'shreyon',
      'shryon',
      'shreyaan',
      'shryaan',
      'shrean',
      'srean',
      'shriyan',
      'sriyan',
      'shreyen',
      'shrayan',
      'srayan',
    ],
  },
  {
    canonical: 'Kairabh',
    startChars: ['k', 'c'],
    endChars: ['b', 'v', 'h', 'a'],
    targets: ['kairabh', 'kairav', 'kairab', 'koirab'],
    variants: [
      'kairabh',
      'kairab',
      'kairav',
      'kairavh',
      'koirab',
      'koirav',
      'koirabh',
      'koyrab',
      'koyrav',
      'koyrabh',
      'kairava',
      'kairub',
      'kaerav',
      'kaerab',
      'kairb',
      'kairv',
      'kyrab',
      'kyrav',
    ],
  },
];

function normalizeEnglishToken(token: string): string {
  return token
    .toLowerCase()
    .replace(/[^a-z]/g, '')
    .replace(/(.)\1{2,}/g, '$1$1');
}

function phoneticNormalize(norm: string): string {
  return norm
    .replace(/ee/g, 'i')
    .replace(/ph/g, 'f')
    .replace(/bh/g, 'b')
    .replace(/v/g, 'b')
    .replace(/y/g, 'i')
    .replace(/sh/g, 's')
    .replace(/aa/g, 'a');
}

function damerauLevenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let val = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        val = Math.min(val, dp[i - 2][j - 2] + 1);
      }
      dp[i][j] = val;
    }
  }
  return dp[m][n];
}

export function isAuthorizedVipName(rawInput: string): VipNameMatchResult {
  const trimmed = sanitizeOwnerInput(rawInput);
  if (!trimmed) return { matched: false };

  const tokens = trimmed.split(/\s+/).filter(Boolean);
  const rawCandidates = tokens.length > 1 ? [tokens[0], trimmed] : [trimmed];

  // 1. Bengali Unicode exact match (NFC-normalized to handle composed/decomposed forms)
  for (const cand of rawCandidates) {
    const cleanBn = cand.normalize('NFC').replace(/[.,!?;:'"()\-_]/g, '').trim();
    if (!cleanBn) continue;
    for (const group of VIP_BENGALI_VARIANTS) {
      for (const form of group.forms) {
        if (cleanBn === form.normalize('NFC')) {
          return { matched: true, canonicalName: group.canonical };
        }
      }
    }
  }

  // Build normalized English candidates (first token prioritized, plus full trimmed string)
  const normCandidates = Array.from(
    new Set(rawCandidates.map(normalizeEnglishToken).filter((s) => s.length > 0)),
  );
  if (normCandidates.length === 0) return { matched: false };

  // 2. Exact variant match
  for (const cand of normCandidates) {
    for (const group of VIP_ENGLISH_VARIANTS) {
      if (group.variants.includes(cand)) {
        return { matched: true, canonicalName: group.canonical };
      }
    }
  }

  // 3. Exact phonetic-normalized match
  for (const cand of normCandidates) {
    const phCand = phoneticNormalize(cand);
    for (const group of VIP_ENGLISH_VARIANTS) {
      for (const v of group.variants) {
        if (phCand === phoneticNormalize(v)) {
          return { matched: true, canonicalName: group.canonical };
        }
      }
    }
  }

  // 4. Controlled typo / transposition tolerance with strict sound-group & length safety guards
  let bestCanonical: VipCanonicalName | undefined;
  let bestDist = Infinity;

  for (const cand of normCandidates) {
    if (cand.length < 4) continue;
    const firstChar = cand[0];
    const lastChar = cand[cand.length - 1];
    const phCand = phoneticNormalize(cand);

    for (const group of VIP_ENGLISH_VARIANTS) {
      if (!group.startChars.includes(firstChar)) continue;

      for (const target of group.targets) {
        if (Math.abs(cand.length - target.length) > 2) continue;

        const rawDist = damerauLevenshtein(cand, target);
        const phDist = damerauLevenshtein(phCand, phoneticNormalize(target));
        const endMatches = group.endChars.includes(lastChar);

        const passes =
          rawDist <= 1 ||
          phDist <= 1 ||
          (rawDist <= 2 && endMatches && cand.length >= 5);

        if (passes) {
          const score = Math.min(rawDist, phDist);
          if (score < bestDist) {
            bestDist = score;
            bestCanonical = group.canonical;
          }
        }
      }
    }
  }

  if (bestCanonical) {
    return { matched: true, canonicalName: bestCanonical };
  }
  return { matched: false };
}

export function formatElapsedTimestamp(elapsedMs: number): string {
  const safeMs = Math.max(0, Math.round(elapsedMs));
  const totalSec = Math.floor(safeMs / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  const tenths = Math.floor((safeMs % 1000) / 100);
  return `[${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${tenths}]`;
}

export function formatClockMMSS(elapsedSec: number): string {
  const safe = Math.max(0, Math.floor(elapsedSec));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function computePercentileLowFps(
  buffer: Float32Array,
  count: number,
  scratch: Float32Array,
): { avgFps: number; onePercentLowFps: number; avgFrameMs: number; jankPercent: number } {
  const n = Math.min(count, buffer.length);
  if (n <= 0) {
    return { avgFps: 0, onePercentLowFps: 0, avgFrameMs: 0, jankPercent: 0 };
  }
  let sumMs = 0;
  let jankCount = 0;
  for (let i = 0; i < n; i++) {
    const v = buffer[i];
    scratch[i] = v;
    sumMs += v;
    if (v > 33.33) jankCount++;
  }
  const view = scratch.subarray(0, n);
  view.sort(); // ascending
  const p99Index = Math.min(n - 1, Math.max(0, Math.floor((n - 1) * 0.99)));
  const p99Ms = Math.max(1, view[p99Index]);
  const avgFrameMs = sumMs / n;
  return {
    avgFps: Math.round(1000 / Math.max(1, avgFrameMs)),
    onePercentLowFps: Math.round(1000 / p99Ms),
    avgFrameMs: Math.round(avgFrameMs * 10) / 10,
    jankPercent: Math.round((jankCount / n) * 1000) / 10,
  };
}

export function computeHealthScore(issues: ReadonlyArray<{ severity: string }>): number {
  let score = 10.0;
  for (let i = 0; i < issues.length; i++) {
    const sev = issues[i].severity;
    if (sev === 'P0 CRITICAL') score -= 2.0;
    else if (sev === 'P1 MAJOR') score -= 0.7;
    else if (sev === 'P2 POLISH') score -= 0.2;
  }
  return Math.max(0, Math.min(10, Math.round(score * 10) / 10));
}

interface PendingTap {
  pointerId: number;
  target: HTMLElement;
  label: string;
  downMs: number;
  startX: number;
  startY: number;
  clicked: boolean;
  upHandled: boolean;
  checkTimer: number | null;
}

type TelemetryListener = (state: GeminiLiveTelemetryState) => void;

class GeminiTelemetryStore {
  private active = false;
  private consumers = new Set<string>();
  private listeners = new Set<TelemetryListener>();

  private engineProvider: (() => EngineTelemetrySnapshot | null) | null = null;
  private activeModalProvider: (() => string | null) | null = null;
  private canvasProvider: (() => HTMLCanvasElement | null) | null = null;

  // Pre-allocated zero-GC ring buffer (300 frames)
  private readonly frameRing = new Float32Array(300);
  private readonly sortScratch = new Float32Array(300);
  private frameCursor = 0;
  private frameCount = 0;
  private lastFrameMs = 0;
  private lastRafTime = 0;
  private minFps = 999;
  private maxFrameTimeMs = 0;

  private sessionStartMs = 0;
  private rafId: number | null = null;
  private lastNotifyMs = 0;

  private minorStutterCount = 0;
  private majorLagSpikeCount = 0;
  private freezeCount = 0;
  private lagSpikes: LagSpikeEvent[] = [];

  private longTaskObserver: PerformanceObserver | null = null;
  private longTaskSupported = false;
  private longTaskCount = 0;
  private maxLongTaskMs = 0;
  private totalBlockingTimeMs = 0;

  private pendingTaps = new Map<number, PendingTap>();
  private totalTaps = 0;
  private sumTapLatencyMs = 0;
  private maxTapLatencyMs = 0;
  private lastTapLabel = 'NONE';
  private lastTapLatencyMs = 0;
  private droppedTapSuspectsCount = 0;
  private slowButtonCount = 0;
  private recentTaps: ButtonTapEvent[] = [];

  private runtimeErrors: RuntimeErrorRecord[] = [];
  private userFlaggedMoments: UserFlaggedMoment[] = [];

  private origConsoleError: ((...args: unknown[]) => void) | null = null;
  private boundOnError: ((e: ErrorEvent) => void) | null = null;
  private boundOnRejection: ((e: PromiseRejectionEvent) => void) | null = null;
  private boundOnPointerDown: ((e: PointerEvent) => void) | null = null;
  private boundOnPointerUp: ((e: PointerEvent) => void) | null = null;
  private boundOnClick: ((e: MouseEvent) => void) | null = null;
  private boundCanvas: HTMLCanvasElement | null = null;
  private boundWebglLost: ((e: Event) => void) | null = null;
  private boundWebglRestored: ((e: Event) => void) | null = null;

  private baselineGeometries = 0;
  private baselineTextures = 0;
  private cachedState: GeminiLiveTelemetryState = this.buildSnapshot();

  public configureProviders(opts: {
    getEngineSnapshot: () => EngineTelemetrySnapshot | null;
    getActiveModal: () => string | null;
    getCanvas?: () => HTMLCanvasElement | null;
  }): void {
    this.engineProvider = opts.getEngineSnapshot;
    this.activeModalProvider = opts.getActiveModal;
    this.canvasProvider = opts.getCanvas ?? null;
  }

  public startSession(consumerId = 'live_overlay'): void {
    this.consumers.add(consumerId);
    if (this.active) {
      this.notify(true);
      return;
    }
    this.active = true;
    this.resetDataInternal(false);
    this.attachHooks();
    this.lastRafTime = performance.now();
    this.lastNotifyMs = this.lastRafTime;
    this.scheduleRaf();
    this.notify(true);
  }

  public stopSession(consumerId = 'live_overlay'): void {
    this.consumers.delete(consumerId);
    if (this.consumers.size > 0) return;
    if (!this.active) return;
    this.active = false;
    if (this.rafId !== null) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.detachHooks();
    this.notify(true);
  }

  public resetSession(): void {
    this.resetDataInternal(true);
    this.notify(true);
  }

  public isActive(): boolean {
    return this.active;
  }

  public getState(): GeminiLiveTelemetryState {
    if (this.active) {
      this.cachedState = this.buildSnapshot();
    }
    return this.cachedState;
  }

  public subscribe(listener: TelemetryListener): () => void {
    this.listeners.add(listener);
    listener(this.getState());
    return () => {
      this.listeners.delete(listener);
    };
  }

  public markBugMoment(note = 'Player flagged moment during live recording'): UserFlaggedMoment {
    const snap = this.getState();
    const elapsedMs = this.sessionStartMs > 0 ? performance.now() - this.sessionStartMs : 0;
    const entry: UserFlaggedMoment = {
      timestamp: formatElapsedTimestamp(elapsedMs),
      elapsedMs: Math.round(elapsedMs),
      fps: snap.currentFps,
      phase: snap.engine.phase,
      drawCalls: snap.engine.drawCalls,
      lastButton: snap.lastTapLabel,
      note,
    };
    this.userFlaggedMoments.push(entry);
    if (this.userFlaggedMoments.length > 50) {
      this.userFlaggedMoments.shift();
    }
    this.notify(true);
    return entry;
  }

  public recordExternalError(
    source: RuntimeErrorRecord['source'],
    message: string,
    stackSnippet = '',
  ): void {
    const elapsedMs = this.sessionStartMs > 0 ? performance.now() - this.sessionStartMs : 0;
    this.runtimeErrors.push({
      timestamp: formatElapsedTimestamp(elapsedMs),
      source,
      message: message.slice(0, 260),
      stackSnippet: stackSnippet.slice(0, 320),
    });
    if (this.runtimeErrors.length > 80) {
      this.runtimeErrors.shift();
    }
    this.notify(true);
  }

  public buildLiveSessionReport(): GeminiLiveTestReport {
    const state = this.getState();
    const eng = state.engine;
    const confirmedIssues: GeminiConfirmedIssue[] = [];
    const steps: GeminiTestStepResult[] = [];

    // WebGL & Environment Check
    steps.push({
      id: 'live_webgl',
      phase: 'LIVE SESSION',
      module: 'WebGL',
      target: `${eng.webglVersion} · ${eng.gpuRenderer}`,
      status: eng.isSoftwareGl || eng.webglContextLost ? 'FAIL' : 'PASS',
      latencyMs: eng.bootDurationMs,
      detail: `DPR ${eng.pixelRatio.toFixed(2)} | MaxTex ${eng.maxTextureSize} | Preset ${eng.graphicsQuality}`,
      severity: eng.isSoftwareGl || eng.webglContextLost ? 'P0 CRITICAL' : 'OK',
    });

    // 3D Real GLB / Zero-Box Leak / HDRI / Poly Haven PBR Diagnostic Proof
    const glbLoaded = eng.realGlbLoadedCount ?? 0;
    const boxLeaks = eng.activePrimitiveBoxLeakCount ?? 0;
    const hdriMode = eng.hdriMode ?? 'procedural-pmrem';
    const pbrSets = eng.pbrSetsBoundCount ?? 0;
    steps.push({
      id: 'live_3d_zerobox',
      phase: 'LIVE SESSION',
      module: '3D Assets',
      target: `GLB ${glbLoaded} · Leaks ${boxLeaks} · ${hdriMode} · PBR ${pbrSets}/4`,
      status: boxLeaks > 0 ? 'FAIL' : 'PASS',
      latencyMs: 0,
      detail: `realGlbLoadedCount=${glbLoaded} | activePrimitiveBoxLeakCount=${boxLeaks} | hdriMode=${hdriMode} | pbrSetsBoundCount=${pbrSets}`,
      severity: boxLeaks > 0 ? 'P0 CRITICAL' : 'OK',
    });

    if (boxLeaks > 0) {
      confirmedIssues.push({
        severity: 'P0 CRITICAL',
        module: '3D Assets',
        title: 'Procedural Primitive Box Leak Detected Inside Loaded GLB Root',
        evidence: `activePrimitiveBoxLeakCount=${boxLeaks} across ${glbLoaded} loaded GLB root(s)`,
        fixHint: 'Verify attachRealGlbAndPurgePrimitives hides and disposes all non-preserved procedural meshes.',
        timestamp: state.elapsedFormatted,
      });
    }

    if (eng.isSoftwareGl) {
      confirmedIssues.push({
        severity: 'P0 CRITICAL',
        module: 'WebGL',
        title: 'Software WebGL Renderer Active',
        evidence: `GPU Renderer reported as "${eng.gpuRenderer}"`,
        fixHint: 'Verify hardware GPU acceleration in Android WebView / browser flags.',
        timestamp: '[00:00.0]',
      });
    }

    // FPS Performance Summary Check
    const fpsStatus =
      state.avgFps === 0
        ? 'WARN'
        : state.avgFps >= 45
          ? 'PASS'
          : state.avgFps >= 30
            ? 'WARN'
            : 'FAIL';
    steps.push({
      id: 'live_fps',
      phase: 'LIVE SESSION',
      module: 'Performance',
      target: 'Live Session Frame Rate',
      status: fpsStatus,
      latencyMs: state.frameTimeMs,
      detail: `Avg ${state.avgFps} FPS | 1% Low ${state.onePercentLowFps} FPS | Min ${state.minFps} FPS | Jank ${state.jankPercent}%`,
      severity: fpsStatus === 'FAIL' ? 'P0 CRITICAL' : fpsStatus === 'WARN' ? 'P1 MAJOR' : 'OK',
    });

    if (state.avgFps > 0 && state.avgFps < 30) {
      confirmedIssues.push({
        severity: 'P0 CRITICAL',
        module: 'Performance',
        title: 'Sustained Low Frame Rate (<30 FPS)',
        evidence: `Avg ${state.avgFps} FPS, 1% Low ${state.onePercentLowFps} FPS, Draw Calls ${eng.drawCalls}`,
        fixHint: 'Lower graphics preset to Performance/Balanced or inspect shadow/foliage draw calls.',
        timestamp: state.elapsedFormatted,
      });
    } else if (state.onePercentLowFps > 0 && state.onePercentLowFps < 24) {
      confirmedIssues.push({
        severity: 'P1 MAJOR',
        module: 'Performance',
        title: '1% Low Frame Stuttering Detected',
        evidence: `1% Low ${state.onePercentLowFps} FPS with ${state.majorLagSpikeCount} major spikes`,
        fixHint: 'Check spike timestamps in timeline for shader compilation or GC hitches.',
        timestamp: state.elapsedFormatted,
      });
    }

    // Freezes & Spikes
    if (state.freezeCount > 0) {
      const worstFreeze = state.lagSpikes.reduce(
        (max, s) => (s.durationMs > max ? s.durationMs : max),
        0,
      );
      confirmedIssues.push({
        severity: 'P0 CRITICAL',
        module: 'Frame Pacing',
        title: `${state.freezeCount} Freeze Hang(s) >250ms Recorded`,
        evidence: `Worst freeze: ${Math.round(worstFreeze)}ms across ${state.elapsedSec}s session`,
        fixHint: 'Audit synchronous texture uploads, shader compiles, or modal mounts at spike timestamps.',
        timestamp: state.lagSpikes.find((s) => s.severity === 'FREEZE_HANG')?.timestamp ?? '[00:00.0]',
      });
    }

    steps.push({
      id: 'live_spikes',
      phase: 'LIVE SESSION',
      module: 'Frame Pacing',
      target: 'Lag Spikes & Freezes',
      status: state.freezeCount > 0 ? 'FAIL' : state.majorLagSpikeCount > 4 ? 'WARN' : 'PASS',
      latencyMs: state.maxFrameTimeMs,
      detail: `${state.minorStutterCount} minor (>36ms) | ${state.majorLagSpikeCount} major (>60ms) | ${state.freezeCount} freezes (>250ms)`,
      severity: state.freezeCount > 0 ? 'P0 CRITICAL' : state.majorLagSpikeCount > 4 ? 'P1 MAJOR' : 'OK',
    });

    // Tap Latency & Dropped Taps
    steps.push({
      id: 'live_taps',
      phase: 'LIVE SESSION',
      module: 'Input',
      target: 'Button Tap Latency & Dropped Taps',
      status:
        state.droppedTapSuspectsCount > 0
          ? 'FAIL'
          : state.slowButtonCount > 0
            ? 'SLOW'
            : 'PASS',
      latencyMs: state.avgTapLatencyMs,
      detail: `${state.totalTaps} taps | Avg ${state.avgTapLatencyMs}ms | Max ${state.maxTapLatencyMs}ms | Dropped suspects: ${state.droppedTapSuspectsCount}`,
      severity:
        state.droppedTapSuspectsCount > 0
          ? 'P1 MAJOR'
          : state.slowButtonCount > 0
            ? 'P2 POLISH'
            : 'OK',
    });

    if (state.droppedTapSuspectsCount > 0) {
      confirmedIssues.push({
        severity: 'P1 MAJOR',
        module: 'Input',
        title: `${state.droppedTapSuspectsCount} Potential Dropped/Swallowed Tap(s)`,
        evidence: state.recentTaps
          .filter((t) => t.dropped)
          .slice(0, 3)
          .map((t) => `${t.timestamp} ${t.label} @(${t.x},${t.y})`)
          .join('; '),
        fixHint: 'Inspect touch-action, scroll lockout thresholds, or overlaying pointer-events elements.',
        timestamp: state.recentTaps.find((t) => t.dropped)?.timestamp ?? '[00:00.0]',
      });
    }

    // Runtime Errors
    steps.push({
      id: 'live_errors',
      phase: 'LIVE SESSION',
      module: 'Stability',
      target: 'Runtime / Console / WebGL Errors',
      status: state.runtimeErrors.length > 0 ? 'FAIL' : 'PASS',
      latencyMs: 0,
      detail: `${state.runtimeErrors.length} error(s) captured during live session`,
      severity: state.runtimeErrors.length > 0 ? 'P0 CRITICAL' : 'OK',
    });

    for (const err of state.runtimeErrors.slice(0, 10)) {
      confirmedIssues.push({
        severity: 'P0 CRITICAL',
        module: `Runtime (${err.source})`,
        title: err.message.slice(0, 90),
        evidence: err.stackSnippet || err.message,
        fixHint: 'Inspect the source file and line in the captured stack snippet.',
        timestamp: err.timestamp,
      });
    }

    const touchCapable =
      typeof window !== 'undefined' &&
      ('ontouchstart' in window || navigator.maxTouchPoints > 0);
    const vw = typeof window !== 'undefined' ? window.innerWidth : 0;
    const vh = typeof window !== 'undefined' ? window.innerHeight : 0;

    return {
      reportTitle: 'Gemini Live Test Report',
      fileName: 'Gemini Live Test Report.pdf',
      generatedAtIso: new Date().toISOString(),
      gameTitle: 'Throne of Immortals',
      mode: 'LIVE_VIDEO_SESSION',
      healthScore: computeHealthScore(confirmedIssues),
      durationSec: state.elapsedSec,
      deviceAndWebGL: {
        userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : 'unknown',
        viewport: `${vw}x${vh}`,
        orientation: vw >= vh ? 'landscape' : 'portrait',
        devicePixelRatio: typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1,
        effectivePixelRatio: eng.pixelRatio,
        webglVersion: eng.webglVersion,
        isSoftwareGl: eng.isSoftwareGl,
        gpuRenderer: eng.gpuRenderer,
        gpuVendor: eng.gpuVendor,
        maxTextureSize: eng.maxTextureSize,
        graphicsQuality: eng.graphicsQuality,
        useComposerActive: eng.useComposerActive,
        touchCapable,
      },
      performanceSummary: {
        bootTimeMs: eng.bootDurationMs,
        menuFps: eng.phase === 'title' ? state.avgFps : state.currentFps,
        gameplayAvgFps: state.avgFps,
        gameplay1PctLowFps: state.onePercentLowFps,
        minFps: state.minFps,
        avgFrameTimeMs: state.frameTimeMs,
        maxFrameTimeMs: state.maxFrameTimeMs,
        jankPercent: state.jankPercent,
        lagSpikeCount: state.minorStutterCount + state.majorLagSpikeCount,
        freezeCount: state.freezeCount,
        longTaskSupported: state.longTaskSupported,
        longTaskCount: state.longTaskCount,
        maxLongTaskMs: state.maxLongTaskMs,
        totalBlockingTimeMs: state.totalBlockingTimeMs,
        drawCalls: eng.drawCalls,
        triangles: eng.triangles,
        geometries: eng.geometries,
        textures: eng.textures,
        geometriesDelta: eng.geometries - this.baselineGeometries,
        texturesDelta: eng.textures - this.baselineTextures,
        memoryMb: state.memorySupported && state.memoryUsedMb !== null ? state.memoryUsedMb : 'UNSUPPORTED_ON_DEVICE',
        memoryLimitMb: state.memorySupported && state.memoryLimitMb !== null ? state.memoryLimitMb : 'UNSUPPORTED_ON_DEVICE',
        totalTaps: state.totalTaps,
        avgTapLatencyMs: state.avgTapLatencyMs,
        maxTapLatencyMs: state.maxTapLatencyMs,
        droppedTapSuspectsCount: state.droppedTapSuspectsCount,
      },
      testSteps: steps,
      confirmedIssues,
      lagSpikes: [...state.lagSpikes],
      tapEvents: [...state.recentTaps],
      runtimeErrors: [...state.runtimeErrors],
      userFlaggedMoments: [...state.userFlaggedMoments],
    };
  }

  private resetDataInternal(keepStartNow: boolean): void {
    this.frameRing.fill(0);
    this.frameCursor = 0;
    this.frameCount = 0;
    this.lastFrameMs = 0;
    this.minFps = 999;
    this.maxFrameTimeMs = 0;
    this.sessionStartMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    this.minorStutterCount = 0;
    this.majorLagSpikeCount = 0;
    this.freezeCount = 0;
    this.lagSpikes = [];
    this.longTaskCount = 0;
    this.maxLongTaskMs = 0;
    this.totalBlockingTimeMs = 0;
    this.totalTaps = 0;
    this.sumTapLatencyMs = 0;
    this.maxTapLatencyMs = 0;
    this.lastTapLabel = 'NONE';
    this.lastTapLatencyMs = 0;
    this.droppedTapSuspectsCount = 0;
    this.slowButtonCount = 0;
    this.recentTaps = [];
    this.runtimeErrors = [];
    this.userFlaggedMoments = [];
    const eng = this.engineProvider?.() ?? DEFAULT_ENGINE_SNAPSHOT;
    this.baselineGeometries = eng.geometries;
    this.baselineTextures = eng.textures;
    if (keepStartNow) {
      this.lastRafTime = this.sessionStartMs;
    }
  }

  private scheduleRaf(): void {
    if (!this.active || typeof window === 'undefined') return;
    this.rafId = window.requestAnimationFrame(this.onFrame);
  }

  private onFrame = (now: number): void => {
    this.rafId = null;
    if (!this.active) return;

    const dtMs = Math.max(1, now - this.lastRafTime);
    this.lastRafTime = now;

    // Ignore document-hidden sleep gaps (>10s) so tab-switching doesn't look like a fake freeze
    if (!document.hidden && dtMs < 10000) {
      this.lastFrameMs = dtMs;
      this.frameRing[this.frameCursor] = dtMs;
      this.frameCursor = (this.frameCursor + 1) % this.frameRing.length;
      if (this.frameCount < this.frameRing.length) this.frameCount++;

      const instFps = Math.round(1000 / Math.max(1, dtMs));
      if (instFps > 0 && instFps < this.minFps) this.minFps = instFps;
      if (dtMs > this.maxFrameTimeMs) this.maxFrameTimeMs = Math.round(dtMs * 10) / 10;

      if (dtMs > 36) {
        const severity: LagSpikeSeverity =
          dtMs > 250 ? 'FREEZE_HANG' : dtMs > 60 ? 'MAJOR_LAG_SPIKE' : 'MINOR_STUTTER';
        if (severity === 'FREEZE_HANG') this.freezeCount++;
        else if (severity === 'MAJOR_LAG_SPIKE') this.majorLagSpikeCount++;
        else this.minorStutterCount++;

        const elapsedMs = now - this.sessionStartMs;
        const eng = this.engineProvider?.();
        this.lagSpikes.push({
          timestamp: formatElapsedTimestamp(elapsedMs),
          elapsedMs: Math.round(elapsedMs),
          durationMs: Math.round(dtMs),
          severity,
          phase: eng?.phase ?? 'unknown',
          activeModal: this.activeModalProvider?.() ?? null,
        });
        if (this.lagSpikes.length > 200) {
          this.lagSpikes.shift();
        }
      }
    }

    // Throttled 4Hz UI push (every 250ms) to keep React overhead < 0.3ms/frame
    if (now - this.lastNotifyMs >= 250) {
      this.lastNotifyMs = now;
      this.notify(false);
    }

    this.scheduleRaf();
  };

  private extractElementLabel(el: HTMLElement): string {
    const testId = el.getAttribute('data-testid');
    if (testId) return testId.slice(0, 40);
    const aria = el.getAttribute('aria-label');
    if (aria) return aria.trim().slice(0, 40);
    const txt = (el.textContent || '').replace(/\s+/g, ' ').trim();
    if (txt) return txt.slice(0, 40);
    return el.tagName.toLowerCase();
  }

  private findInteractiveElement(target: EventTarget | null): HTMLElement | null {
    if (!(target instanceof HTMLElement)) return null;
    return target.closest('button, [role="button"], input, a, [data-testid]');
  }

  private attachHooks(): void {
    if (typeof window === 'undefined') return;

    // 1. Long Task PerformanceObserver
    try {
      if (typeof PerformanceObserver !== 'undefined') {
        const supported = (PerformanceObserver as unknown as { supportedEntryTypes?: string[] })
          .supportedEntryTypes;
        if (!supported || supported.includes('longtask')) {
          const obs = new PerformanceObserver((list) => {
            const entries = list.getEntries();
            for (let i = 0; i < entries.length; i++) {
              const dur = entries[i].duration;
              this.longTaskCount++;
              if (dur > this.maxLongTaskMs) this.maxLongTaskMs = Math.round(dur);
              this.totalBlockingTimeMs += Math.round(Math.max(0, dur - 50));
            }
          });
          obs.observe({ entryTypes: ['longtask'] });
          this.longTaskObserver = obs;
          this.longTaskSupported = true;
        }
      }
    } catch {
      this.longTaskObserver = null;
      this.longTaskSupported = false;
    }

    // 2. Global tap latency & dropped-tap instrumentation
    this.boundOnPointerDown = (e: PointerEvent) => {
      const interactive = this.findInteractiveElement(e.target);
      if (!interactive) return;
      if (interactive instanceof HTMLButtonElement && interactive.disabled) return;
      // Do not instrument the telemetry overlay's own utility pills
      if (interactive.closest('[data-testid="gemini-live-telemetry-overlay"]')) return;

      const label = this.extractElementLabel(interactive);
      const existing = this.pendingTaps.get(e.pointerId);
      if (existing?.checkTimer !== null && existing?.checkTimer !== undefined) {
        window.clearTimeout(existing.checkTimer);
      }
      this.pendingTaps.set(e.pointerId, {
        pointerId: e.pointerId,
        target: interactive,
        label,
        downMs: performance.now(),
        startX: e.clientX,
        startY: e.clientY,
        clicked: false,
        upHandled: false,
        checkTimer: null,
      });
    };

    this.boundOnClick = (e: MouseEvent) => {
      const interactive = this.findInteractiveElement(e.target);
      if (!interactive) return;
      for (const tap of this.pendingTaps.values()) {
        if (tap.target === interactive || tap.target.contains(interactive)) {
          tap.clicked = true;
        }
      }
    };

    this.boundOnPointerUp = (e: PointerEvent) => {
      const tap = this.pendingTaps.get(e.pointerId);
      if (!tap || tap.upHandled) return;
      tap.upHandled = true;
      const moveDist = Math.hypot(e.clientX - tap.startX, e.clientY - tap.startY);
      const holdMs = performance.now() - tap.downMs;
      const isEnabledButton =
        tap.target.tagName === 'BUTTON' && !(tap.target as HTMLButtonElement).disabled;
      const beforeModal = this.activeModalProvider?.() ?? null;
      const beforePhase = this.engineProvider?.()?.phase ?? '';

      window.requestAnimationFrame(() => {
        const paintLatency = Math.max(1, Math.round(performance.now() - tap.downMs));
        const isSlow = paintLatency > 100;
        this.totalTaps++;
        this.sumTapLatencyMs += paintLatency;
        if (paintLatency > this.maxTapLatencyMs) this.maxTapLatencyMs = paintLatency;
        this.lastTapLabel = tap.label;
        this.lastTapLatencyMs = paintLatency;
        if (isSlow) this.slowButtonCount++;

        const elapsedMs = performance.now() - this.sessionStartMs;
        const ev: ButtonTapEvent = {
          timestamp: formatElapsedTimestamp(elapsedMs),
          label: tap.label,
          latencyMs: paintLatency,
          slow: isSlow,
          dropped: false,
          x: Math.round(e.clientX),
          y: Math.round(e.clientY),
        };
        this.recentTaps.push(ev);
        if (this.recentTaps.length > 20) this.recentTaps.shift();

        // Check for potential swallowed/dropped tap if short stationary tap on enabled button
        if (isEnabledButton && moveDist < 18 && holdMs < 400) {
          tap.checkTimer = window.setTimeout(() => {
            const afterModal = this.activeModalProvider?.() ?? null;
            const afterPhase = this.engineProvider?.()?.phase ?? '';
            const stateChanged =
              afterModal !== beforeModal ||
              afterPhase !== beforePhase ||
              !tap.target.isConnected;
            if (!tap.clicked && !stateChanged) {
              ev.dropped = true;
              this.droppedTapSuspectsCount++;
            }
            this.pendingTaps.delete(tap.pointerId);
          }, 150);
        } else {
          this.pendingTaps.delete(tap.pointerId);
        }
      });
    };

    window.addEventListener('pointerdown', this.boundOnPointerDown, { capture: true, passive: true });
    window.addEventListener('pointerup', this.boundOnPointerUp, { capture: true, passive: true });
    window.addEventListener('click', this.boundOnClick, { capture: true, passive: true });

    // 3. Runtime Error / Rejection / console.error / WebGL Context Loss interceptors
    this.boundOnError = (e: ErrorEvent) => {
      this.recordExternalError(
        'error',
        e.message || 'Window ErrorEvent',
        `${e.filename || ''}:${e.lineno || 0}:${e.colno || 0}`,
      );
    };
    this.boundOnRejection = (e: PromiseRejectionEvent) => {
      const reason =
        e.reason instanceof Error
          ? `${e.reason.message}`
          : typeof e.reason === 'string'
            ? e.reason
            : 'Unhandled Promise Rejection';
      const stack = e.reason instanceof Error && e.reason.stack ? e.reason.stack.split('\n').slice(0, 2).join(' | ') : '';
      this.recordExternalError('rejection', reason, stack);
    };
    window.addEventListener('error', this.boundOnError);
    window.addEventListener('unhandledrejection', this.boundOnRejection);

    this.origConsoleError = console.error;
    const origErr = this.origConsoleError;
    console.error = (...args: unknown[]) => {
      try {
        const msg = args
          .map((a) => (a instanceof Error ? a.message : typeof a === 'string' ? a : String(a)))
          .join(' ');
        // Ignore expected dev browser CORS logs from offline OTA checks
        if (!msg.includes('ota-manifest.json')) {
          this.recordExternalError('console.error', msg, '');
        }
      } catch {
        // ignore formatter error
      }
      origErr.apply(console, args);
    };

    const canvas = this.canvasProvider?.() ?? document.querySelector('canvas');
    if (canvas) {
      this.boundCanvas = canvas;
      this.boundWebglLost = () => {
        this.recordExternalError('webgl', 'WebGL context lost (webglcontextlost)', '');
      };
      this.boundWebglRestored = () => {
        // Context recovered; keep active log intact
        this.notify(true);
      };
      canvas.addEventListener('webglcontextlost', this.boundWebglLost, false);
      canvas.addEventListener('webglcontextrestored', this.boundWebglRestored, false);
    }
  }

  private detachHooks(): void {
    if (this.longTaskObserver) {
      try {
        this.longTaskObserver.disconnect();
      } catch {
        // ignore
      }
      this.longTaskObserver = null;
    }
    if (this.boundOnPointerDown) {
      window.removeEventListener('pointerdown', this.boundOnPointerDown, { capture: true });
      this.boundOnPointerDown = null;
    }
    if (this.boundOnPointerUp) {
      window.removeEventListener('pointerup', this.boundOnPointerUp, { capture: true });
      this.boundOnPointerUp = null;
    }
    if (this.boundOnClick) {
      window.removeEventListener('click', this.boundOnClick, { capture: true });
      this.boundOnClick = null;
    }
    for (const tap of this.pendingTaps.values()) {
      if (tap.checkTimer !== null) window.clearTimeout(tap.checkTimer);
    }
    this.pendingTaps.clear();

    if (this.boundOnError) {
      window.removeEventListener('error', this.boundOnError);
      this.boundOnError = null;
    }
    if (this.boundOnRejection) {
      window.removeEventListener('unhandledrejection', this.boundOnRejection);
      this.boundOnRejection = null;
    }
    if (this.origConsoleError) {
      console.error = this.origConsoleError;
      this.origConsoleError = null;
    }
    if (this.boundCanvas) {
      if (this.boundWebglLost) {
        this.boundCanvas.removeEventListener('webglcontextlost', this.boundWebglLost, false);
      }
      if (this.boundWebglRestored) {
        this.boundCanvas.removeEventListener('webglcontextrestored', this.boundWebglRestored, false);
      }
      this.boundCanvas = null;
      this.boundWebglLost = null;
      this.boundWebglRestored = null;
    }
  }

  private buildSnapshot(): GeminiLiveTelemetryState {
    const perfStats = computePercentileLowFps(this.frameRing, this.frameCount, this.sortScratch);
    const engine = this.engineProvider?.() ?? DEFAULT_ENGINE_SNAPSHOT;
    const elapsedMs =
      this.active && this.sessionStartMs > 0 ? Math.max(0, performance.now() - this.sessionStartMs) : 0;
    const elapsedSec = Math.floor(elapsedMs / 1000);

    // Recent 24 frame times for mini sparkline
    const sparkCount = Math.min(24, this.frameCount);
    const recent24FrameMs: number[] = new Array(sparkCount);
    for (let i = 0; i < sparkCount; i++) {
      const idx =
        (this.frameCursor - sparkCount + i + this.frameRing.length) % this.frameRing.length;
      recent24FrameMs[i] = Math.round(this.frameRing[idx] * 10) / 10;
    }

    const perfMem =
      typeof performance !== 'undefined'
        ? (performance as unknown as {
            memory?: { usedJSHeapSize: number; jsHeapSizeLimit: number };
          }).memory
        : undefined;
    const memorySupported = Boolean(perfMem && typeof perfMem.usedJSHeapSize === 'number');
    const memoryUsedMb = memorySupported
      ? Math.round((perfMem!.usedJSHeapSize / (1024 * 1024)) * 10) / 10
      : null;
    const memoryLimitMb = memorySupported
      ? Math.round((perfMem!.jsHeapSizeLimit / (1024 * 1024)) * 10) / 10
      : null;

    const currentFps =
      this.lastFrameMs > 0 ? Math.round(1000 / Math.max(1, this.lastFrameMs)) : Math.round(engine.fps);

    return {
      active: this.active,
      elapsedSec,
      elapsedFormatted: formatClockMMSS(elapsedSec),
      currentFps,
      avgFps: perfStats.avgFps,
      minFps: this.minFps === 999 ? currentFps : this.minFps,
      onePercentLowFps: perfStats.onePercentLowFps,
      frameTimeMs: perfStats.avgFrameMs,
      maxFrameTimeMs: this.maxFrameTimeMs,
      jankPercent: perfStats.jankPercent,
      recent24FrameMs,
      minorStutterCount: this.minorStutterCount,
      majorLagSpikeCount: this.majorLagSpikeCount,
      freezeCount: this.freezeCount,
      lagSpikes: [...this.lagSpikes],
      longTaskSupported: this.longTaskSupported,
      longTaskCount: this.longTaskCount,
      maxLongTaskMs: this.maxLongTaskMs,
      totalBlockingTimeMs: this.totalBlockingTimeMs,
      memorySupported,
      memoryUsedMb,
      memoryLimitMb,
      totalTaps: this.totalTaps,
      avgTapLatencyMs:
        this.totalTaps > 0 ? Math.round(this.sumTapLatencyMs / this.totalTaps) : 0,
      maxTapLatencyMs: this.maxTapLatencyMs,
      lastTapLabel: this.lastTapLabel,
      lastTapLatencyMs: this.lastTapLatencyMs,
      droppedTapSuspectsCount: this.droppedTapSuspectsCount,
      slowButtonCount: this.slowButtonCount,
      recentTaps: [...this.recentTaps],
      runtimeErrors: [...this.runtimeErrors],
      userFlaggedMoments: [...this.userFlaggedMoments],
      engine,
    };
  }

  private notify(force: boolean): void {
    if (!force && this.listeners.size === 0) return;
    this.cachedState = this.buildSnapshot();
    for (const cb of this.listeners) {
      cb(this.cachedState);
    }
  }
}

export const geminiTelemetryStore = new GeminiTelemetryStore();

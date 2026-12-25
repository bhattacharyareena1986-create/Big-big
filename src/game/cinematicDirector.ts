import * as THREE from 'three';

/**
 * Interactive Cinematics Engine for Throne of Immortals.
 *
 * Features:
 * - CatmullRomCurve3 sector arrival / Fast Travel crane flyovers (2.5s - 3.5s)
 * - Hero & Koda milestone / boss orbital reveal with brief timeScale dip
 * - Smooth time-of-day lighting preset interpolator
 * - MANDATORY ZERO-STUCK SAFETY CONTRACT:
 *   * Hard auto-exit watchdog (MAX_CINEMATIC_DURATION_MS = 4500)
 *   * Instant <16ms skip() restoring camera, timeScale = 1.0, and controls atomically
 *   * Exception-safe cleanup guaranteeing no permanently locked player controls
 *   * useSyncExternalStore-compatible snapshot subscription API
 */

export const MAX_CINEMATIC_DURATION_MS = 4500;
export const DEFAULT_FLYOVER_DURATION_MS = 3000;

export type CinematicKind = 'none' | 'sector_flyover' | 'milestone_reveal';

export type TimeOfDayPreset = 'dawn' | 'midday' | 'golden_hour' | 'twilight' | 'night';

export interface LightingMoodState {
  skyColor: THREE.Color;
  fogColor: THREE.Color;
  sunColor: THREE.Color;
  sunIntensity: number;
  ambientIntensity: number;
}

export interface CinematicSnapshot {
  active: boolean;
  kind: CinematicKind;
  title: string;
  subtitle: string;
  progress: number;
  timeScale: number;
  elapsedMs: number;
  durationMs: number;
}

interface ActiveCinematicState {
  kind: CinematicKind;
  title: string;
  subtitle: string;
  startedAtMs: number;
  elapsedMs: number;
  durationMs: number;
  positionCurve: THREE.CatmullRomCurve3;
  lookAtCurve: THREE.CatmullRomCurve3;
  baseTimeScale: number;
  onComplete?: () => void;
}

const TIME_OF_DAY_PRESETS: Record<
  TimeOfDayPreset,
  { sky: number; fog: number; sun: number; sunIntensity: number; ambientIntensity: number }
> = {
  dawn: { sky: 0xf4a261, fog: 0xd9a077, sun: 0xffd199, sunIntensity: 1.45, ambientIntensity: 0.45 },
  midday: { sky: 0x6ba8dc, fog: 0x9fc6e5, sun: 0xfff5e0, sunIntensity: 2.15, ambientIntensity: 0.65 },
  golden_hour: { sky: 0xd97736, fog: 0xc28a62, sun: 0xffc078, sunIntensity: 1.75, ambientIntensity: 0.5 },
  twilight: { sky: 0x3b3366, fog: 0x4b3f72, sun: 0xff9f68, sunIntensity: 0.85, ambientIntensity: 0.34 },
  night: { sky: 0x0f172a, fog: 0x1e293b, sun: 0x93c5fd, sunIntensity: 0.55, ambientIntensity: 0.24 },
};

const IDLE_SNAPSHOT: CinematicSnapshot = Object.freeze({
  active: false,
  kind: 'none',
  title: '',
  subtitle: '',
  progress: 0,
  timeScale: 1.0,
  elapsedMs: 0,
  durationMs: 0,
});

// Scratch vectors to avoid per-frame allocations
const _camPos = new THREE.Vector3();
const _camLook = new THREE.Vector3();

function clampDurationMs(durationMs: number): number {
  if (!Number.isFinite(durationMs) || durationMs <= 0) {
    return DEFAULT_FLYOVER_DURATION_MS;
  }
  return Math.max(800, Math.min(MAX_CINEMATIC_DURATION_MS, Math.round(durationMs)));
}

export class CinematicDirector {
  private active: ActiveCinematicState | null = null;
  private listeners = new Set<() => void>();
  private snapshot: CinematicSnapshot = IDLE_SNAPSHOT;
  private lastNotifyMs = 0;

  private currentMood: LightingMoodState;
  private startMood: LightingMoodState;
  private targetMood: LightingMoodState;
  private moodTransitionProgress = 1;
  private moodTransitionDurationSec = 1.2;

  constructor(initialPreset: TimeOfDayPreset = 'midday') {
    const p = TIME_OF_DAY_PRESETS[initialPreset];
    const makeMood = (): LightingMoodState => ({
      skyColor: new THREE.Color(p.sky),
      fogColor: new THREE.Color(p.fog),
      sunColor: new THREE.Color(p.sun),
      sunIntensity: p.sunIntensity,
      ambientIntensity: p.ambientIntensity,
    });
    this.currentMood = makeMood();
    this.startMood = makeMood();
    this.targetMood = makeMood();
  }

  public subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  public getSnapshot = (): CinematicSnapshot => {
    return this.snapshot;
  };

  public isActive(): boolean {
    return this.active !== null;
  }

  public getTimeScale(): number {
    if (!this.active) return 1.0;
    const progress = Math.max(0, Math.min(1, this.active.elapsedMs / this.active.durationMs));
    if (this.active.kind === 'milestone_reveal') {
      // Smooth slow-mo dip (0.35 -> 1.0)
      return 0.35 + 0.65 * Math.min(1, progress * 1.6);
    }
    return this.active.baseTimeScale;
  }

  private emit(force = false): void {
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (!force && now - this.lastNotifyMs < 50) return;
    this.lastNotifyMs = now;
    if (!this.active) {
      this.snapshot = IDLE_SNAPSHOT;
    } else {
      const progress = Math.max(0, Math.min(1, this.active.elapsedMs / this.active.durationMs));
      this.snapshot = {
        active: true,
        kind: this.active.kind,
        title: this.active.title,
        subtitle: this.active.subtitle,
        progress,
        timeScale: this.getTimeScale(),
        elapsedMs: this.active.elapsedMs,
        durationMs: this.active.durationMs,
      };
    }
    for (const listener of this.listeners) {
      try {
        listener();
      } catch {
        // Guard subscriber errors so cinematic cleanup always completes
      }
    }
  }

  public startSectorFlyover(
    targetX: number,
    targetY: number,
    targetZ: number,
    sectorTitle: string,
    options: { subtitle?: string; durationMs?: number; onComplete?: () => void } = {},
  ): void {
    const durationMs = clampDurationMs(options.durationMs ?? DEFAULT_FLYOVER_DURATION_MS);
    const positionCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(targetX - 18, targetY + 13, targetZ + 22),
      new THREE.Vector3(targetX - 6, targetY + 8.5, targetZ + 12),
      new THREE.Vector3(targetX + 5, targetY + 5.2, targetZ + 9.5),
      new THREE.Vector3(targetX, targetY + 3.0, targetZ + 6.5),
    ]);
    const lookAtCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(targetX, targetY + 1.8, targetZ - 2),
      new THREE.Vector3(targetX, targetY + 1.6, targetZ),
      new THREE.Vector3(targetX, targetY + 1.5, targetZ + 0.5),
      new THREE.Vector3(targetX, targetY + 1.45, targetZ),
    ]);

    this.active = {
      kind: 'sector_flyover',
      title: sectorTitle.toUpperCase(),
      subtitle: options.subtitle ?? 'SECTOR ARRIVAL',
      startedAtMs: typeof performance !== 'undefined' ? performance.now() : Date.now(),
      elapsedMs: 0,
      durationMs,
      positionCurve,
      lookAtCurve,
      baseTimeScale: 1.0,
      onComplete: options.onComplete,
    };
    this.emit(true);
  }

  public startMilestoneReveal(
    anchorX: number,
    anchorY: number,
    anchorZ: number,
    title: string,
    options: { subtitle?: string; durationMs?: number; onComplete?: () => void } = {},
  ): void {
    const durationMs = clampDurationMs(options.durationMs ?? 2800);
    const positionCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(anchorX + 6.5, anchorY + 2.8, anchorZ + 6.0),
      new THREE.Vector3(anchorX + 2.5, anchorY + 2.3, anchorZ + 5.6),
      new THREE.Vector3(anchorX - 3.6, anchorY + 2.6, anchorZ + 5.2),
      new THREE.Vector3(anchorX, anchorY + 2.7, anchorZ + 6.2),
    ]);
    const lookAtCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(anchorX, anchorY + 1.4, anchorZ),
      new THREE.Vector3(anchorX, anchorY + 1.5, anchorZ),
      new THREE.Vector3(anchorX, anchorY + 1.45, anchorZ),
    ]);

    this.active = {
      kind: 'milestone_reveal',
      title: title.toUpperCase(),
      subtitle: options.subtitle ?? 'HERO & KODA',
      startedAtMs: typeof performance !== 'undefined' ? performance.now() : Date.now(),
      elapsedMs: 0,
      durationMs,
      positionCurve,
      lookAtCurve,
      baseTimeScale: 0.35,
      onComplete: options.onComplete,
    };
    this.emit(true);
  }

  /**
   * Instant zero-latency skip restoring camera control & timeScale = 1.0 atomically.
   */
  public skip(): void {
    if (!this.active) return;
    const cb = this.active.onComplete;
    this.active = null;
    this.emit(true);
    try {
      cb?.();
    } catch {
      // Never leave cinematic locked if callback throws
    }
  }

  public setTimeOfDayTarget(preset: TimeOfDayPreset, durationSec = 2.0): void {
    const p = TIME_OF_DAY_PRESETS[preset];
    this.startMood.skyColor.copy(this.currentMood.skyColor);
    this.startMood.fogColor.copy(this.currentMood.fogColor);
    this.startMood.sunColor.copy(this.currentMood.sunColor);
    this.startMood.sunIntensity = this.currentMood.sunIntensity;
    this.startMood.ambientIntensity = this.currentMood.ambientIntensity;

    this.targetMood.skyColor.setHex(p.sky);
    this.targetMood.fogColor.setHex(p.fog);
    this.targetMood.sunColor.setHex(p.sun);
    this.targetMood.sunIntensity = p.sunIntensity;
    this.targetMood.ambientIntensity = p.ambientIntensity;

    this.moodTransitionProgress = 0;
    this.moodTransitionDurationSec = Math.max(0.25, durationSec);
  }

  public getCurrentLightingMood(): Readonly<LightingMoodState> {
    return this.currentMood;
  }

  /**
   * Advances active cinematic and time-of-day transition.
   * Returns true if the camera was driven by the cinematic director on this frame.
   */
  public update(rawDtSec: number, camera?: THREE.Camera, nowMs?: number): boolean {
    const dt = Math.max(0, Math.min(rawDtSec, 0.05));

    // Smooth time-of-day interpolation
    if (this.moodTransitionProgress < 1) {
      this.moodTransitionProgress = Math.min(
        1,
        this.moodTransitionProgress + dt / this.moodTransitionDurationSec,
      );
      const t = this.moodTransitionProgress;
      const smooth = t * t * (3 - 2 * t);
      this.currentMood.skyColor.copy(this.startMood.skyColor).lerp(this.targetMood.skyColor, smooth);
      this.currentMood.fogColor.copy(this.startMood.fogColor).lerp(this.targetMood.fogColor, smooth);
      this.currentMood.sunColor.copy(this.startMood.sunColor).lerp(this.targetMood.sunColor, smooth);
      this.currentMood.sunIntensity =
        this.startMood.sunIntensity +
        (this.targetMood.sunIntensity - this.startMood.sunIntensity) * smooth;
      this.currentMood.ambientIntensity =
        this.startMood.ambientIntensity +
        (this.targetMood.ambientIntensity - this.startMood.ambientIntensity) * smooth;
    }

    if (!this.active) return false;

    const currentNow =
      typeof nowMs === 'number'
        ? nowMs
        : typeof performance !== 'undefined'
          ? performance.now()
          : Date.now();
    const wallElapsed = Math.max(0, currentNow - this.active.startedAtMs);
    this.active.elapsedMs = Math.max(this.active.elapsedMs + dt * 1000, wallElapsed);

    // Hard watchdog guarantee: never stay stuck beyond MAX_CINEMATIC_DURATION_MS
    if (
      this.active.elapsedMs >= this.active.durationMs ||
      this.active.elapsedMs >= MAX_CINEMATIC_DURATION_MS
    ) {
      this.skip();
      return false;
    }

    const rawT = Math.max(0, Math.min(1, this.active.elapsedMs / this.active.durationMs));
    const easedT = rawT * rawT * (3 - 2 * rawT);

    try {
      if (camera) {
        this.active.positionCurve.getPoint(easedT, _camPos);
        this.active.lookAtCurve.getPoint(easedT, _camLook);
        camera.position.copy(_camPos);
        camera.lookAt(_camLook);
      }
      this.emit(false);
      return true;
    } catch {
      this.skip();
      return false;
    }
  }
}

export const sharedCinematicDirector = new CinematicDirector('midday');

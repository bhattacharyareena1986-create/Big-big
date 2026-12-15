/**
 * External zero-parent-re-render HUD telemetry store using React 19 `useSyncExternalStore`.
 *
 * Keeps high-frequency engine telemetry (FPS, HP, stamina, ammo, compass, minimap,
 * objective distance) strictly decoupled from `App.tsx`, `MainMenu`, `GameModals`, and `UpdateModal`.
 *
 * Frame pacing guarantees:
 * - Active gameplay: throttled to <= 10 Hz (100ms minimum notification cadence) unless
 *   a coarse/urgent transition (phase, weapon, hitmarker, dialogue, toast, pause) occurs.
 * - Modal / settings / pause / title overlay open: 0 Hz notifications (`suspended = true`),
 *   completely eliminating background React re-renders while the user interacts with UI.
 */

import { useSyncExternalStore } from 'react';
import type { HudSnapshot } from './types';

type Listener = () => void;

const GAMEPLAY_NOTIFY_INTERVAL_MS = 100; // <= 10 Hz cap

let currentSnapshot: HudSnapshot | null = null;
let lastNotifiedAtMs = 0;
let suspended = false;
let pendingWhileSuspended = false;
const listeners = new Set<Listener>();

function nowMs(): number {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

function notifyAll(): void {
  lastNotifiedAtMs = nowMs();
  pendingWhileSuspended = false;
  for (const listener of listeners) {
    listener();
  }
}

/**
 * Seed or initialize the store with a baseline HUD snapshot before the engine boots.
 */
export function initHudStore(initial: HudSnapshot): void {
  if (currentSnapshot === null) {
    currentSnapshot = initial;
  }
}

/**
 * Determine if a transition between two HUD snapshots affects coarse App-level shell
 * state (modals, phase overlays, dialogue, death/victory, mission switches, or audio/toast banners)
 * vs. high-frequency gameplay HUD telemetry that only `GameHUD` needs.
 */
export function hasCoarseHudTransition(prev: HudSnapshot, next: HudSnapshot): boolean {
  return (
    prev.phase !== next.phase ||
    prev.missionId !== next.missionId ||
    prev.lives !== next.lives ||
    prev.toastMessage !== next.toastMessage ||
    prev.trailerSceneCaption !== next.trailerSceneCaption ||
    prev.activeSubtitle?.text !== next.activeSubtitle?.text ||
    prev.squad.length !== next.squad.length ||
    prev.intelFound !== next.intelFound ||
    prev.qaMetrics?.contextState !== next.qaMetrics?.contextState
  );
}

/**
 * Publish a fresh HUD snapshot from `ThroneEngine`.
 * High-frequency telemetry notifications are capped at <= 10 Hz during gameplay
 * and completely suspended (0 Hz) while UI modals/menus are active.
 */
export function publishHudSnapshot(next: HudSnapshot, forceImmediate = false): void {
  const prev = currentSnapshot;
  currentSnapshot = next;

  if (suspended && !forceImmediate) {
    pendingWhileSuspended = true;
    return;
  }

  if (forceImmediate || !prev || prev.phase !== next.phase) {
    notifyAll();
    return;
  }

  const urgentCombatFeedback =
    prev.weaponId !== next.weaponId ||
    prev.reloading !== next.reloading ||
    prev.interactPrompt?.id !== next.interactPrompt?.id ||
    (next.hitmarkerTimer > 0 && prev.hitmarkerTimer <= 0) ||
    (next.headshotMarkerTimer > 0 && prev.headshotMarkerTimer <= 0) ||
    (next.damageFlash > 0.15 && prev.damageFlash <= 0.15);

  const elapsed = nowMs() - lastNotifiedAtMs;
  if (urgentCombatFeedback || elapsed >= GAMEPLAY_NOTIFY_INTERVAL_MS) {
    notifyAll();
  }
}

/**
 * Suspend or resume HUD subscriber notifications.
 * Set `true` whenever a modal, settings panel, pause menu, OTA dialog, or title screen
 * is covering the viewport so React commits 0 background HUD renders.
 */
export function setHudStoreSuspended(nextSuspended: boolean): void {
  if (suspended === nextSuspended) return;
  suspended = nextSuspended;
  if (!suspended && pendingWhileSuspended) {
    notifyAll();
  }
}

export function isHudStoreSuspended(): boolean {
  return suspended;
}

export function getLatestHudSnapshot(fallback: HudSnapshot): HudSnapshot {
  return currentSnapshot ?? fallback;
}

function subscribe(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * Subscribe to the live HUD snapshot inside `GameHUD` or `QaDiagnosticsOverlay` without
 * forcing `App.tsx` or sibling modals to re-render.
 */
export function useHudSnapshot(fallback: HudSnapshot): HudSnapshot {
  return useSyncExternalStore(
    subscribe,
    () => currentSnapshot ?? fallback,
    () => fallback,
  );
}

/**
 * Reset store state (used in unit tests).
 */
export function __resetHudStoreForTests(): void {
  currentSnapshot = null;
  lastNotifiedAtMs = 0;
  suspended = false;
  pendingWhileSuspended = false;
  listeners.clear();
}

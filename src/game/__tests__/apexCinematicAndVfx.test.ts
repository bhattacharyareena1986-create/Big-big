import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';

import {
  DEFAULT_NETWORK_TIMEOUT_MS,
  MAX_CONCURRENT_NETWORK_REQUESTS,
  NetworkBudgetQueue,
} from '../networkBudget';
import {
  HIT_STOP_MAX_MS,
  HIT_STOP_MIN_MS,
  HIT_STOP_TIME_SCALE,
  VfxSystem,
} from '../vfxSystem';
import {
  CinematicDirector,
  MAX_CINEMATIC_DURATION_MS,
} from '../cinematicDirector';

describe('NetworkBudgetQueue (max-2 concurrency, <=6s timeout, gameplay polling gate)', () => {
  it('enforces max 2 concurrent in-flight requests', async () => {
    const budget = new NetworkBudgetQueue(MAX_CONCURRENT_NETWORK_REQUESTS);
    let currentInFlight = 0;
    let peakInFlight = 0;

    const runOne = (id: number) =>
      budget.schedule(async () => {
        currentInFlight += 1;
        peakInFlight = Math.max(peakInFlight, currentInFlight);
        await new Promise((r) => setTimeout(r, 25));
        currentInFlight -= 1;
        return id;
      });

    const results = await Promise.all([runOne(1), runOne(2), runOne(3), runOne(4), runOne(5)]);
    assert.deepEqual(results, [1, 2, 3, 4, 5]);
    assert.ok(peakInFlight <= 2, `Expected peak <= 2, got ${peakInFlight}`);
    assert.equal(budget.getSnapshot().totalCompleted, 5);
    budget.dispose();
  });

  it('aborts hung requests via AbortController timeout', async () => {
    const budget = new NetworkBudgetQueue(2);
    assert.ok(DEFAULT_NETWORK_TIMEOUT_MS <= 6000);

    await assert.rejects(
      () =>
        budget.schedule(
          (signal) =>
            new Promise((_resolve, reject) => {
              signal.addEventListener('abort', () => {
                const err = new Error('Timed out');
                err.name = 'AbortError';
                reject(err);
              });
            }),
          { timeoutMs: 250, retries: 0 },
        ),
      (err: unknown) => err instanceof Error && err.name === 'AbortError',
    );
    assert.ok(budget.getSnapshot().totalAborted >= 1);
    budget.dispose();
  });

  it('blocks background polling while active gameplay is true and allows deferred startup tasks', async () => {
    const budget = new NetworkBudgetQueue(2);
    budget.setGameplayActive(true);
    assert.equal(budget.isGameplayPollingAllowed(), false);

    await assert.rejects(
      () => budget.schedule(async () => 'bg', { priority: 'background' }),
      (err: unknown) => err instanceof Error && err.name === 'AbortError',
    );

    budget.setGameplayActive(false);
    assert.equal(budget.isGameplayPollingAllowed(), true);
    const val = await budget.schedule(async () => 'ok', { priority: 'background' });
    assert.equal(val, 'ok');

    let deferredRan = false;
    budget.deferNonEssentialStartupTask(() => {
      deferredRan = true;
    }, 10);
    await new Promise((r) => setTimeout(r, 40));
    assert.equal(deferredRan, true);
    budget.dispose();
  });
});

describe('VfxSystem (pooled InstancedMesh VFX, micro hit-stop, dispose safety)', () => {
  it('clamps micro hit-stop to 35-55ms at timeScale = 0.08 and restores cleanly to 1.0', () => {
    const vfx = new VfxSystem({
      isMobile: true,
      isSoftwareGl: false,
      enableEmbers: true,
      enableSunShafts: false,
    });

    assert.equal(vfx.getTimeScale(), 1.0);
    assert.equal(vfx.triggerHitStop(10), HIT_STOP_MIN_MS);
    assert.equal(vfx.getTimeScale(), HIT_STOP_TIME_SCALE);
    assert.equal(vfx.triggerHitStop(120), HIT_STOP_MAX_MS);
    assert.equal(vfx.isHitStopActive(), true);

    vfx.update(0.05);
    vfx.update(0.05);
    assert.equal(vfx.isHitStopActive(), false);
    assert.equal(vfx.getTimeScale(), 1.0);

    vfx.dispose();
    assert.equal(vfx.getDiagnostics().disposed, true);
  });

  it('spawns sparks, terrain dust, water ripples, portal vortex, slash ribbon, and Medkit +50 CR pulse', () => {
    const vfx = new VfxSystem();
    vfx.spawnImpactSparks(0, 1, 0, 0xffd166, 10, true);
    vfx.spawnFootstepDust(1, 0, 1, 'sand', 4);
    vfx.spawnFootstepDust(2, 0, 2, 'water', 2);
    vfx.triggerSlashRibbon(0, 0, 0, 0.5);
    vfx.triggerFastTravelPortal(5, 0, 5);
    vfx.triggerMedkitHealPulse(0, 0, 0, '+50 CR');
    vfx.setVipAuraEnabled(true);

    const diag = vfx.getDiagnostics();
    assert.equal(diag.activeSparks, 44);
    assert.equal(diag.activeDust, 4);
    assert.ok(diag.activeRings >= 4);
    assert.equal(diag.portalActive, true);
    assert.equal(vfx.getActiveFeedbackEvents()[0]?.text, '+50 CR');

    vfx.update(0.03, 1, 0, 2);
    vfx.dispose();
    assert.equal(vfx.getActiveFeedbackEvents().length, 0);
  });
});

describe('CinematicDirector (CatmullRomCurve3 flyover, skip, 4500ms watchdog, time-of-day)', () => {
  it('drives camera along CatmullRomCurve3 and restores immediately on skip()', () => {
    const director = new CinematicDirector('midday');
    const cam = new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 500);
    let completed = 0;

    director.startSectorFlyover(10, 0, -5, 'Ashfort Citadel', {
      durationMs: 3000,
      onComplete: () => {
        completed += 1;
      },
    });
    assert.equal(director.isActive(), true);
    assert.equal(director.getSnapshot().title, 'ASHFORT CITADEL');

    const startNow = performance.now();
    const drove = director.update(0.016, cam, startNow + 800);
    assert.equal(drove, true);
    assert.ok(Number.isFinite(cam.position.x));

    director.skip();
    assert.equal(director.isActive(), false);
    assert.equal(director.getTimeScale(), 1.0);
    assert.equal(completed, 1);
  });

  it('auto-exits via hard 4500ms watchdog and interpolates time-of-day lighting smoothly', () => {
    const director = new CinematicDirector('midday');
    const cam = new THREE.PerspectiveCamera();
    let completed = 0;

    director.startMilestoneReveal(0, 0, 0, 'Koda Awakens', {
      durationMs: 99999,
      onComplete: () => {
        completed += 1;
      },
    });
    assert.equal(director.getSnapshot().durationMs, MAX_CINEMATIC_DURATION_MS);
    assert.ok(director.getTimeScale() < 1.0);

    const startNow = performance.now();
    director.update(0.016, cam, startNow + MAX_CINEMATIC_DURATION_MS + 100);
    assert.equal(director.isActive(), false);
    assert.equal(director.getTimeScale(), 1.0);
    assert.equal(completed, 1);

    const initialSun = director.getCurrentLightingMood().sunIntensity;
    director.setTimeOfDayTarget('night', 0.5);
    for (let i = 0; i < 15; i++) {
      director.update(0.05);
    }
    assert.ok(director.getCurrentLightingMood().sunIntensity < initialSun);
  });
});

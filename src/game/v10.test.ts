import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  evaluateMagneticAimAssist,
  readLatestSaveSync,
} from './rules';
import { SoundEngine } from './audio';
import type { SaveSlotData } from './types';

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.join(process.cwd(), relPath), 'utf8');
}

function makeSave(slotId: 'autosave' | 'slot1' | 'slot2' | 'slot3', savedAt: string): SaveSlotData {
  return {
    schemaVersion: 1,
    slotId,
    savedAt,
    missionId: 'm1_ashes',
    missionTitle: 'Ashes of Kravna',
    checkpointName: 'Safe Camp',
    playerX: 0,
    playerZ: 0,
    hp: 95,
    lives: 3,
    credits: 300,
    score: 1200,
    kills: 4,
    intelIds: ['intel_1'],
    completedMissions: [],
    storyFlags: [],
    dialogueChoices: {},
    squadTrust: { mira: 55, viper: 60, viktor: 45 },
    squadRecruited: { mira: true, viper: true, viktor: true },
    kodaBondXp: 65,
    kodaHunger: 80,
    customization: {
      outfitId: 'shadow_recon',
      weaponSkinId: 'matte_carbon',
      accessoryId: 'bone_respirator',
      unlockedOutfits: ['shadow_recon'],
      unlockedSkins: ['matte_carbon'],
      unlockedAccessories: ['bone_respirator'],
      squadOutfits: { mira: 0, viper: 0, viktor: 0 },
      presets: [
        { name: 'Alpha', outfitId: 'shadow_recon', weaponSkinId: 'matte_carbon', accessoryId: 'bone_respirator' },
        { name: 'Bravo', outfitId: 'shadow_recon', weaponSkinId: 'matte_carbon', accessoryId: 'bone_respirator' },
        { name: 'Night', outfitId: 'shadow_recon', weaponSkinId: 'matte_carbon', accessoryId: 'bone_respirator' },
      ],
      activePresetIndex: 0,
    },
    unlockedEndings: [],
    campaignCompleted: false,
    newGamePlus: false,
    timeOfDay: 7.5,
  };
}

test('V10: readLatestSaveSync reads newest valid slot synchronously across localStorage and memory', () => {
  const store = new Map<string, string>();
  const prevLS = (globalThis as { localStorage?: Storage }).localStorage;
  (globalThis as { localStorage: unknown }).localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      store.set(k, v);
    },
    removeItem: (k: string) => {
      store.delete(k);
    },
    clear: () => store.clear(),
  };

  try {
    assert.equal(readLatestSaveSync({}), null);

    store.set('throne_save_autosave', '{broken_json');
    store.set('throne_save_slot1', JSON.stringify(makeSave('slot1', '2026-12-19T01:00:00.000Z')));
    store.set('throne_save_slot2', JSON.stringify(makeSave('slot2', '2026-12-19T05:00:00.000Z')));

    const fromDisk = readLatestSaveSync({});
    assert.ok(fromDisk);
    assert.equal(fromDisk.slotId, 'slot2');
    assert.equal(fromDisk.savedAt, '2026-12-19T05:00:00.000Z');

    const newerInMem = makeSave('slot3', '2026-12-19T09:00:00.000Z');
    const picked = readLatestSaveSync({ slot3: newerInMem });
    assert.ok(picked);
    assert.equal(picked.slotId, 'slot3');
    assert.equal(picked.savedAt, '2026-12-19T09:00:00.000Z');
  } finally {
    if (prevLS === undefined) {
      delete (globalThis as { localStorage?: Storage }).localStorage;
    } else {
      (globalThis as { localStorage: Storage }).localStorage = prevLS;
    }
  }
});

test('V10: evaluateMagneticAimAssist returns 2-zone snap (<=4.5°) and outer slowdown zone', () => {
  // 2 deg target -> inner magnetic snap core
  const x2 = Math.sin((2 * Math.PI) / 180) * 24;
  const z2 = -Math.cos((2 * Math.PI) / 180) * 24;
  const snapLock = evaluateMagneticAimAssist({
    enabled: true,
    isMobile: true,
    originX: 0,
    originY: 1.6,
    originZ: 0,
    forwardX: 0,
    forwardY: 0,
    forwardZ: -1,
    maxRange: 80,
    previousTargetId: null,
    candidates: [{ id: 'snap_1', name: 'Target', x: x2, y: 1.6, z: z2, alive: true, isHostile: true }],
  });
  assert.ok(snapLock);
  assert.equal(snapLock.zone, 'snap');
  assert.equal(snapLock.slowdownFactor, 0.45);

  // 8 deg target -> outer slowdown cone
  const x8 = Math.sin((8 * Math.PI) / 180) * 24;
  const z8 = -Math.cos((8 * Math.PI) / 180) * 24;
  const slowLock = evaluateMagneticAimAssist({
    enabled: true,
    isMobile: false,
    originX: 0,
    originY: 1.6,
    originZ: 0,
    forwardX: 0,
    forwardY: 0,
    forwardZ: -1,
    maxRange: 80,
    previousTargetId: null,
    candidates: [{ id: 'slow_1', name: 'Flanker', x: x8, y: 1.6, z: z8, alive: true, isHostile: true }],
  });
  assert.ok(slowLock);
  assert.equal(slowLock.zone, 'slowdown');
  assert.equal(slowLock.slowdownFactor, 0.62);
});

test('V10: SoundEngine ducks SFX for stt_mic cleanly and restores after clearVoiceDucking', () => {
  const snd = new SoundEngine();
  try {
    const baseSfx = snd.getTargetSfxGain();
    assert.ok(baseSfx > 0);
    snd.setVoiceDuck('stt_mic', true);
    assert.equal(snd.isMusicDucked(), true);
    assert.equal(snd.isSttDucked(), true);
    assert.ok(snd.getTargetSfxGain() < baseSfx * 0.25, 'STT duck should strongly attenuate SFX');

    snd.clearVoiceDucking();
    assert.equal(snd.isMusicDucked(), false);
    assert.equal(snd.isSttDucked(), false);
    assert.equal(snd.getTargetSfxGain(), baseSfx);
  } finally {
    snd.dispose();
  }
});

test('V10: vercel.json restricts immutable cache to Vite-hashed assets and excludes audio from SPA rewrite', () => {
  const raw = readRepoFile('vercel.json');
  const parsed = JSON.parse(raw) as {
    headers?: Array<{ source: string; headers: Array<{ key: string; value: string }> }>;
    rewrites?: Array<{ source: string; destination: string }>;
  };
  assert.ok(Array.isArray(parsed.headers) && parsed.headers.length >= 4);
  const hashedRule = parsed.headers.find((h) => h.source.includes('[a-zA-Z0-9_-]{8,}'));
  assert.ok(hashedRule, 'Immutable header must match Vite-hashed assets only');
  assert.ok(
    hashedRule.headers.some((h) => h.value.includes('immutable')),
    'Hashed asset rule must set immutable',
  );

  const manifestRule = parsed.headers.find((h) => h.source === '/assets/hd/manifest.json');
  assert.ok(manifestRule);
  assert.ok(
    manifestRule.headers.some((h) => h.value.includes('must-revalidate')),
    'HD manifest must revalidate',
  );

  const spaRewrite = parsed.rewrites?.find((r) => r.destination === '/index.html');
  assert.ok(spaRewrite, 'SPA rewrite rule must exist');
  assert.ok(spaRewrite.source.includes('audio/'), 'SPA rewrite must exclude audio/');
});

test('V10: Engine DPR unlock, rolling 3s <28 FPS safety governor, and zero per-frame tick allocations', () => {
  const engineSrc = readRepoFile('src/game/engine.ts');
  assert.ok(engineSrc.includes('safetyGovernorDprDrop'), 'Engine must track safetyGovernorDprDrop');
  assert.ok(
    engineSrc.includes('this.drsFrameAccumMs >= 3000') && engineSrc.includes('if (avg3sFps < 28)'),
    'Engine must run rolling 3s <28 FPS safety governor',
  );
  assert.ok(engineSrc.includes('Math.min(0.15, maxDrop)'), 'Safety governor must step DPR down by 0.15');
  assert.ok(
    !engineSrc.includes('Math.max(dprFloor, Math.min(presetDprCap, maxMobileDpr))'),
    'Artificial 1.0..1.25x mobile DPR cap must stay removed',
  );
  assert.ok(engineSrc.includes('targetPixelRatio: targetPr'), 'emitHud must report targetPixelRatio');

  // Ensure tick() body has zero `new THREE.` allocations
  const tickStart = engineSrc.indexOf('private tick(): void {');
  const tickEnd = engineSrc.indexOf('private restoreFriendlyCameraHiddenMeshes(): void {');
  assert.ok(tickStart > 0 && tickEnd > tickStart, 'tick() slice must be locatable');
  const tickBody = engineSrc.slice(tickStart, tickEnd);
  assert.equal(/new THREE\./.test(tickBody), false, 'tick() must contain zero per-frame new THREE.* allocations');
});

test('V10: HUD declutter drawer, + BUY empty medkit pill, guideBot Web 350ms STT delay, and modal polish', () => {
  const hudSrc = readRepoFile('src/components/GameHUD.tsx');
  assert.ok(hudSrc.includes('tactical-drawer-toggle'), 'HUD must include collapsible tactical drawer toggle');
  assert.ok(hudSrc.includes('tactical-drawer-panel'), 'HUD must render tactical drawer panel when opened');
  assert.ok(hudSrc.includes("medkitCount === 0 ? '+ BUY' : '+'"), 'Empty medkit button must display + BUY');

  const guideSrc = readRepoFile('src/game/guideBot.ts');
  assert.ok(guideSrc.includes('webStartTimer = window.setTimeout'), 'Web STT must defer mic start via timer');
  assert.ok(guideSrc.includes('}, 350);'), 'Web STT must wait 350ms post-TTS release');

  const modalsSrc = readRepoFile('src/components/GameModals.tsx');
  assert.ok(modalsSrc.includes('TARGET / ACTIVE DPR (DEV)'), 'Diagnostics must show Target and Active DPR');
  assert.ok(modalsSrc.includes("id: 'ultra_legend'"), 'Settings must include 5th ultra_legend preset');

  const menuSrc = readRepoFile('src/components/MainMenu.tsx');
  assert.ok(menuSrc.includes('flex-wrap items-center justify-between'), 'Bottom status bar must wrap without truncation');
  assert.ok(!menuSrc.includes('menu-control-hint" className="hidden lg:inline-flex items-center gap-2 shrink-0 text-[10px] text-[#9aa5b1] tracking-wider uppercase truncate'), 'menu-control-hint must not truncate');

  const geminiSrc = readRepoFile('src/components/GeminiTestingModal.tsx');
  assert.ok(geminiSrc.includes('my-auto'), 'GeminiTestingModal card must use my-auto inside overflow-y-auto overlay');
  assert.ok(geminiSrc.includes('onClick={(e) => e.stopPropagation()}'), 'GeminiTestingModal backdrop must stop propagation');
});

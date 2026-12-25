#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

function readText(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

const checks = [];
let failed = false;

function record(name, pass, detail) {
  checks.push({ name, pass, detail });
  if (!pass) failed = true;
}

// 1. capacitor.config.json: resetWhenUpdate === true
try {
  const cap = JSON.parse(readText('capacitor.config.json'));
  const resetWhenUpdate = cap?.plugins?.CapacitorUpdater?.resetWhenUpdate;
  record(
    'capacitor.resetWhenUpdate',
    resetWhenUpdate === true,
    `resetWhenUpdate=${String(resetWhenUpdate)} (expected true)`,
  );
} catch (err) {
  record('capacitor.resetWhenUpdate', false, `parse error: ${err instanceof Error ? err.message : String(err)}`);
}

// 2. src/App.tsx: single CONTINUE IN SAFE UI MODE button
const appSrc = readText('src/App.tsx');
const safeUiMatches = appSrc.match(/CONTINUE IN SAFE UI MODE/g) ?? [];
record(
  'app.singleSafeUiButton',
  safeUiMatches.length === 1,
  `count=${safeUiMatches.length} (expected 1)`,
);

// 3. src/game/data.ts: zero missing ./assets/aistudio/*.webp references
const dataSrc = readText('src/game/data.ts');
const attachedBlockMatch = dataSrc.match(/export const ATTACHED_ASSETS = \{[\s\S]*?\} as const;/);
const attachedBlock = attachedBlockMatch ? attachedBlockMatch[0] : '';
const aistudioWebpMatches = [...attachedBlock.matchAll(/\.\/assets\/aistudio\/[A-Za-z0-9._-]+\.webp/g)].map((m) => m[0]);
const missingWebp = aistudioWebpMatches.filter((rel) => {
  const diskPath = path.join(ROOT, 'public', rel.replace(/^\.\//, ''));
  return !fs.existsSync(diskPath);
});
record(
  'data.noMissingAistudioWebp',
  Boolean(attachedBlock) && missingWebp.length === 0,
  `refs=${aistudioWebpMatches.length}, missing=${missingWebp.length}${missingWebp.length ? ` [${missingWebp.join(', ')}]` : ''}`,
);

// 4. src/game/terrain.ts: mobile segs <= 72
const terrainSrc = readText('src/game/terrain.ts');
const segsMatch = terrainSrc.match(/const segs\s*=\s*isSoftwareGl\s*\?\s*(\d+)\s*:\s*isMobile\s*\?\s*(\d+)\s*:\s*(\d+)/);
const mobileSegs = segsMatch ? Number(segsMatch[2]) : Number.NaN;
record(
  'terrain.mobileSegs',
  Number.isFinite(mobileSegs) && mobileSegs <= 72,
  `mobileSegs=${segsMatch ? mobileSegs : 'NOT_FOUND'} (max 72)`,
);

// 5. src/game/textures.ts: mobile baseDetailSize <= 256
const texturesSrc = readText('src/game/textures.ts');
const baseDetailMatch = texturesSrc.match(/const baseDetailSize\s*=\s*isMobileTex\s*\|\|\s*isSoftwareGl\s*\?\s*(\d+)\s*:\s*(\d+)/);
const mobileBaseDetail = baseDetailMatch ? Number(baseDetailMatch[1]) : Number.NaN;
record(
  'textures.mobileBaseDetailSize',
  Number.isFinite(mobileBaseDetail) && mobileBaseDetail <= 256,
  `mobileBaseDetailSize=${baseDetailMatch ? mobileBaseDetail : 'NOT_FOUND'} (max 256)`,
);

// 6. src/game/engine.ts: dprFloor >= 1.0
const engineSrc = readText('src/game/engine.ts');
const dprMatches = [...engineSrc.matchAll(/const dprFloor\s*=\s*([0-9.]+)/g)].map((m) => Number(m[1]));
const dprOk = dprMatches.length > 0 && dprMatches.every((v) => Number.isFinite(v) && v >= 1.0);
record(
  'engine.dprFloor',
  dprOk,
  `values=[${dprMatches.join(', ')}] (min 1.0)`,
);

// 7. src/index.css: will-change count <= 4 and Android 11 CSS hygiene
const cssSrc = readText('src/index.css');
const willChangeMatches = cssSrc.match(/will-change\s*:/g) ?? [];
record(
  'css.willChangeCount',
  willChangeMatches.length <= 4,
  `count=${willChangeMatches.length} (max 4)`,
);

// 8. src/index.css: ambient infinite animations paused under body.gameplay-active
const hasPausedBlock = cssSrc.includes('body.gameplay-active .ti-aura-pulse') && cssSrc.includes('animation-play-state: paused !important;');
record(
  'css.gameplayActivePaused',
  hasPausedBlock,
  hasPausedBlock ? 'body.gameplay-active pause block present' : 'missing body.gameplay-active pause block',
);

// 9. src/game/engine.ts: non-blocking constructor shader warmup & preset pause default
const hasSyncConstructorCompile = /if\s*\(!this\.isSoftwareGl\s*&&\s*!preBuilt\?\.skipSyncCompile\)\s*\{\s*this\.renderer\.compile\(/.test(engineSrc);
const hasNonBlockingPresetDefault = engineSrc.includes('const shouldPause = options?.suppressTransitionPause === false;');
record(
  'engine.asyncWarmupAndPresetDefault',
  !hasSyncConstructorCompile && hasNonBlockingPresetDefault,
  `syncConstructorCompile=${hasSyncConstructorCompile}, nonBlockingPresetDefault=${hasNonBlockingPresetDefault}`,
);

// 10. src/components/StartupLogoIntro.tsx: preload="metadata" & 3500ms watchdog
const introSrc = readText('src/components/StartupLogoIntro.tsx');
const hasMetadataPreload = introSrc.includes('preload="metadata"');
const has3500Watchdog = introSrc.includes('3500');
record(
  'startupIntro.metadataAndWatchdog',
  hasMetadataPreload && has3500Watchdog,
  `preloadMetadata=${hasMetadataPreload}, watchdog3500=${has3500Watchdog}`,
);

// 11. src/game/models.ts: exact telemetry metrics (new THREE.Mesh(, castShadow = true, applyMobileShadowPolicy)
const modelsSrc = readText('src/game/models.ts');
const newMeshCount = (modelsSrc.match(/new THREE\.Mesh\(/g) ?? []).length;
const castShadowTrueCount = (modelsSrc.match(/castShadow\s*=\s*true/g) ?? []).length;
const shadowPolicyCallCount = (modelsSrc.match(/applyMobileShadowPolicy\(/g) ?? []).length;
const hasMaxShadowBudget = modelsSrc.includes('MAX_MOBILE_SHADOW_CASTERS = 14');
record(
  'models.shadowPolicyAndBudget',
  shadowPolicyCallCount >= 2 && hasMaxShadowBudget,
  `newMesh=${newMeshCount}, castShadowTrue=${castShadowTrueCount}, applyMobileShadowPolicyCalls=${shadowPolicyCallCount}, MAX_MOBILE_SHADOW_CASTERS=14:${hasMaxShadowBudget}`,
);

console.log('=== THRONE OF IMMORTALS — PERFORMANCE GUARD AUDIT ===');
for (const c of checks) {
  console.log(`[${c.pass ? 'PASS' : 'FAIL'}] ${c.name}: ${c.detail}`);
}
console.log(`METRICS: MODELS_NEW_MESH=${newMeshCount} MODELS_CAST_SHADOW_TRUE=${castShadowTrueCount} CSS_WILL_CHANGE=${willChangeMatches.length}`);

if (failed) {
  console.error('RESULT: FAIL');
  process.exit(1);
}
console.log('RESULT: PASS');
process.exit(0);

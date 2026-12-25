#!/usr/bin/env node
/**
 * Automated Real Rigged .glb Asset Fetcher — Throne of Immortals
 *
 * Pure Node.js ESM (zero extra npm dependencies). Uses native fetch + fs.
 * - Downloads ONE shared skeletal-rigged military Soldier.glb -> public/models/characters/base_soldier.glb
 *   (deduplicated across hero, squad_voss, squad_mira, squad_tariq, enemy_grunt, enemy_heavy, boss_vane).
 * - Downloads ONE real skeletal-rigged animated quadruped Fox.glb -> public/models/characters/companion_koda.glb
 *   (re-skinned at runtime with German Shepherd double-coat PBR fur + spine-attached K9 harness/beacon).
 * - NEVER overwrites a custom user-supplied .glb file (size > 20KB with valid glTF magic 0x46546C67).
 * - Exits 0 with an [OFFLINE] warning when no network is available unless --strict is passed (CI).
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { detectCustomCharacterProtection } from './sync-game-assets.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');
const CHAR_DIR = path.join(REPO_ROOT, 'public', 'models', 'characters');
const INDEX_PATH = path.join(CHAR_DIR, 'index.json');
const META_PATH = path.join(CHAR_DIR, '.auto-fetched.json');

const MIN_VALID_GLB_BYTES = 20 * 1024;
const STRICT_MODE = process.argv.includes('--strict');

export const REMOTE_GLB_SOURCES = {
  base_soldier: {
    fileName: 'base_soldier.glb',
    url: 'https://raw.githubusercontent.com/mrdoob/three.js/dev/examples/models/gltf/Soldier.glb',
    license: 'MIT (Three.js official rigged military Soldier.glb)',
  },
  companion_koda: {
    fileName: 'companion_koda.glb',
    url: 'https://raw.githubusercontent.com/KhronosGroup/glTF-Sample-Assets/main/Models/Fox/glTF-Binary/Fox.glb',
    fallbackUrls: [
      'https://raw.githubusercontent.com/KhronosGroup/glTF-Sample-Models/master/2.0/Fox/glTF-Binary/Fox.glb',
    ],
    license: 'CC0 / MIT (KhronosGroup official rigged animated Fox.glb)',
  },
};

export const CHARACTER_SLOTS = [
  'hero',
  'companion_koda',
  'squad_voss',
  'squad_mira',
  'squad_tariq',
  'enemy_grunt',
  'enemy_heavy',
  'boss_vane',
];

export function hasValidGlbMagic(buf) {
  if (!buf || buf.length < 12) return false;
  // Little-endian ASCII "glTF" == 0x46546C67
  return buf.readUInt32LE(0) === 0x46546c67;
}

export function isValidExistingGlbFile(filePath) {
  if (!fs.existsSync(filePath)) return { valid: false, size: 0, sha256: '' };
  const buf = fs.readFileSync(filePath);
  const valid = buf.length > MIN_VALID_GLB_BYTES && hasValidGlbMagic(buf);
  const sha256 = valid ? crypto.createHash('sha256').update(buf).digest('hex') : '';
  return { valid, size: buf.length, sha256 };
}

function readAutoFetchMeta() {
  if (!fs.existsSync(META_PATH)) return {};
  try {
    const parsed = JSON.parse(fs.readFileSync(META_PATH, 'utf8'));
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeAutoFetchMeta(meta) {
  fs.writeFileSync(META_PATH, `${JSON.stringify(meta, null, 2)}\n`, 'utf8');
}

async function downloadWithRetry(url, destPath, maxAttempts = 3) {
  let lastErr = null;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 30000);
      const res = await fetch(url, {
        signal: controller.signal,
        headers: { 'User-Agent': 'ThroneOfImmortals-GlbFetcher/1.0' },
      });
      clearTimeout(timeoutId);
      if (!res.ok) {
        throw new Error(`HTTP ${res.status} ${res.statusText}`);
      }
      const ab = await res.arrayBuffer();
      const buf = Buffer.from(ab);
      if (buf.length <= MIN_VALID_GLB_BYTES) {
        throw new Error(`Downloaded payload too small (${buf.length} bytes)`);
      }
      if (!hasValidGlbMagic(buf)) {
        throw new Error('Downloaded file failed glTF binary magic header (0x46546C67)');
      }
      const tmpPath = `${destPath}.tmp`;
      fs.writeFileSync(tmpPath, buf);
      fs.renameSync(tmpPath, destPath);
      const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
      return { ok: true, size: buf.length, sha256 };
    } catch (err) {
      lastErr = err;
      if (attempt < maxAttempts) {
        const delayMs = 800 * attempt;
        console.warn(`[RETRY ${attempt}/${maxAttempts}] ${url} -> ${err?.message || err} (waiting ${delayMs}ms)`);
        await new Promise((r) => setTimeout(r, delayMs));
      }
    }
  }
  return { ok: false, size: 0, sha256: '', error: lastErr?.message || String(lastErr) };
}

function buildUpdatedIndex(availableFiles, autoMeta) {
  const models = {};
  const hasBaseSoldier = availableFiles.has('base_soldier.glb');
  const hasKoda = availableFiles.has('companion_koda.glb');

  for (const slot of CHARACTER_SLOTS) {
    const customFile = `${slot}.glb`;
    if (slot === 'companion_koda') {
      models[slot] = hasKoda ? `./models/characters/companion_koda.glb` : null;
    } else if (availableFiles.has(customFile)) {
      models[slot] = `./models/characters/${customFile}`;
    } else if (hasBaseSoldier) {
      models[slot] = `./models/characters/base_soldier.glb`;
    } else {
      models[slot] = null;
    }
  }

  // Also preserve any extra custom .glb/.gltf files dropped into public/models/characters/
  for (const fname of availableFiles) {
    const base = fname.replace(/\.(glb|gltf)$/i, '').toLowerCase();
    if (base === 'base_soldier') continue;
    if (!(base in models)) {
      models[base] = `./models/characters/${fname}`;
    }
  }

  return {
    version: 1,
    note: 'Real bundled .glb character & companion models for Throne of Immortals. Auto-fetched by scripts/fetch-real-glb-models.mjs and preserved by Vite.',
    autoFetchedHashes: Object.fromEntries(
      Object.entries(autoMeta).map(([k, v]) => [k, v?.sha256 || '']),
    ),
    models,
  };
}

async function main() {
  fs.mkdirSync(CHAR_DIR, { recursive: true });
  const protection = detectCustomCharacterProtection(CHAR_DIR);
  if (protection.isProtected && protection.hasAllEightCustom) {
    console.log(
      `[fetch-real-glb-models] Protected custom v${Math.max(2, protection.indexVersion)} character pack (8/8 valid custom GLBs). Skipping fallback downloads, .auto-fetched.json, and index.json rewrite.`,
    );
    return;
  }
  const meta = readAutoFetchMeta();
  const results = [];
  let offlineFailure = false;

  for (const [key, spec] of Object.entries(REMOTE_GLB_SOURCES)) {
    const filePath = path.join(CHAR_DIR, spec.fileName);
    const existing = isValidExistingGlbFile(filePath);
    if (existing.valid) {
      const isCustom = Boolean(meta[spec.fileName]?.sha256 && meta[spec.fileName].sha256 !== existing.sha256);
      results.push({
        file: spec.fileName,
        status: isCustom ? 'CUSTOM KEPT' : 'CACHED OK',
        sizeBytes: existing.size,
        magic: 'glTF PASS',
      });
      continue;
    }

    const candidateUrls = [spec.url, ...(Array.isArray(spec.fallbackUrls) ? spec.fallbackUrls : [])];
    let dl = { ok: false, size: 0, sha256: '', error: 'No candidate URLs' };
    let usedUrl = spec.url;
    for (const candidate of candidateUrls) {
      dl = await downloadWithRetry(candidate, filePath, 2);
      if (dl.ok) {
        usedUrl = candidate;
        break;
      }
    }
    if (dl.ok) {
      meta[spec.fileName] = {
        sha256: dl.sha256,
        sourceUrl: usedUrl,
        license: spec.license,
        fetchedAt: new Date().toISOString(),
      };
      results.push({
        file: spec.fileName,
        status: 'DOWNLOADED',
        sizeBytes: dl.size,
        magic: 'glTF PASS',
      });
    } else {
      offlineFailure = true;
      results.push({
        file: spec.fileName,
        status: `FAILED (${dl.error})`,
        sizeBytes: 0,
        magic: 'FAIL',
      });
    }
  }

  writeAutoFetchMeta(meta);

  const availableFiles = new Set(
    fs
      .readdirSync(CHAR_DIR)
      .filter((f) => /\.(glb|gltf)$/i.test(f))
      .filter((f) => isValidExistingGlbFile(path.join(CHAR_DIR, f)).valid),
  );

  if (protection.isProtected) {
    console.log(
      `[fetch-real-glb-models] Custom pack protection active (${protection.reason}); preserving existing index.json without downgrade.`,
    );
    return;
  }

  const nextIndex = buildUpdatedIndex(availableFiles, meta);
  fs.writeFileSync(INDEX_PATH, `${JSON.stringify(nextIndex, null, 2)}\n`, 'utf8');

  console.log('\n=== REAL RIGGED .GLB ASSET VERIFICATION TABLE ===');
  console.log('File                 | Status                       | Size (KB) | Magic');
  console.log('---------------------+------------------------------+-----------+-----------');
  for (const row of results) {
    console.log(
      `${row.file.padEnd(20)} | ${row.status.slice(0, 28).padEnd(28)} | ${(row.sizeBytes / 1024)
        .toFixed(1)
        .padStart(9)} | ${row.magic}`,
    );
  }
  console.log('\nUpdated public/models/characters/index.json:');
  for (const [slot, mapped] of Object.entries(nextIndex.models)) {
    console.log(`  ${slot.padEnd(16)} -> ${mapped ?? 'null'}`);
  }

  if (offlineFailure) {
    if (STRICT_MODE) {
      console.error('\n[FATAL] --strict mode enabled and one or more required .glb downloads failed.');
      process.exit(1);
    }
    console.warn('\n[OFFLINE] Skipped remote GLB download — will auto-fetch in GitHub Actions CI');
  }
}

const isDirectRun =
  typeof process !== 'undefined' &&
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(__filename);

if (isDirectRun) {
  main().catch((err) => {
    console.error('[FATAL] fetch-real-glb-models.mjs error:', err);
    process.exit(STRICT_MODE ? 1 : 0);
  });
}

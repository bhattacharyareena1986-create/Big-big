#!/usr/bin/env node
/**
 * Build-time Game Asset Normalizer & Sync Pipeline — Throne of Immortals
 *
 * 1. Scans `assets-raw/` and `public/models/` for custom user-supplied `.glb` / `.hdr` assets
 *    and normalizes filenames into canonical paths (`hero.glb`, `koda.glb`, `squad_mira.glb`,
 *    `squad_voss.glb`, `boss_vane.glb`, `rifle.glb`, `helicopter.glb`, `sky_sunset.hdr`).
 * 2. Ensures all 8 character slots exist in `public/models/characters/` (copying from verified
 *    cached `base_soldier.glb` / `companion_koda.glb` or downloading verified MIT/CC0 fallback
 *    models from official Three.js / Khronos repositories if missing).
 * 3. Updates `public/models/characters/index.json` (0 `null` slots) and `public/assets/hd/manifest.json`
 *    with accurate `bundled: true`, `expectedBytes`, and verified fallback `remoteUrl`s.
 *
 * Zero extra npm dependencies. Offline-safe unless `--strict` is passed.
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');

const RAW_DIR = path.join(REPO_ROOT, 'assets-raw');
const MODELS_DIR = path.join(REPO_ROOT, 'public', 'models');
const CHAR_DIR = path.join(MODELS_DIR, 'characters');
const WEAPONS_DIR = path.join(MODELS_DIR, 'weapons');
const VEHICLES_DIR = path.join(MODELS_DIR, 'vehicles');
const ENV_DIR = path.join(MODELS_DIR, 'env');
const INDEX_PATH = path.join(CHAR_DIR, 'index.json');
const META_PATH = path.join(CHAR_DIR, '.auto-fetched.json');
const HD_MANIFEST_PATH = path.join(REPO_ROOT, 'public', 'assets', 'hd', 'manifest.json');

const MIN_VALID_GLB_BYTES = 20 * 1024;
const STRICT_MODE = process.argv.includes('--strict');

const SOLDIER_FALLBACK_URL =
  'https://raw.githubusercontent.com/mrdoob/three.js/dev/examples/models/gltf/Soldier.glb';
const FOX_FALLBACK_URLS = [
  'https://raw.githubusercontent.com/KhronosGroup/glTF-Sample-Assets/main/Models/Fox/glTF-Binary/Fox.glb',
  'https://raw.githubusercontent.com/KhronosGroup/glTF-Sample-Models/master/2.0/Fox/glTF-Binary/Fox.glb',
];
const HDR_FALLBACK_URL =
  'https://raw.githubusercontent.com/mrdoob/three.js/dev/examples/textures/equirectangular/venice_sunset_1k.hdr';

const KNOWN_FALLBACK_SIZES = new Set([2160468, 162852]);
const KNOWN_FALLBACK_SHA256 = new Set([
  'dfb230fc1f942f259dd00281a1186953ad602fc5d69067ce63e24b2aa439736b', // Soldier.glb
  'd97044e701822bac5a62696459b27d7b375aada5de8574ed4362edbba94771f7', // Fox.glb
]);
const STALE_FALLBACK_CLUTTER = ['base_soldier.glb', 'koda.glb', '.auto-fetched.json'];

const CHARACTER_SLOT_TO_FILE = {
  hero: 'hero.glb',
  companion_koda: 'companion_koda.glb',
  squad_voss: 'squad_voss.glb',
  squad_mira: 'squad_mira.glb',
  squad_tariq: 'squad_tariq.glb',
  enemy_grunt: 'enemy_grunt.glb',
  enemy_heavy: 'enemy_heavy.glb',
  boss_vane: 'boss_vane.glb',
};

const NORMALIZE_RULES = [
  { pattern: /soldier.*\.glb$/i, destDir: CHAR_DIR, destName: 'hero.glb' },
  { pattern: /wolf.*\.glb$/i, destDir: CHAR_DIR, destName: 'koda.glb' },
  { pattern: /punk\s*girl.*\.glb$/i, destDir: CHAR_DIR, destName: 'squad_mira.glb' },
  { pattern: /business\s*man.*\.glb$/i, destDir: CHAR_DIR, destName: 'squad_voss.glb' },
  { pattern: /robocop.*\.glb$/i, destDir: CHAR_DIR, destName: 'boss_vane.glb' },
  { pattern: /rifle.*\.glb$/i, destDir: WEAPONS_DIR, destName: 'rifle.glb' },
  { pattern: /helicopter.*\.glb$/i, destDir: VEHICLES_DIR, destName: 'helicopter.glb' },
  { pattern: /qwantani.*\.hdr$/i, destDir: ENV_DIR, destName: 'sky_sunset.hdr' },
];

const MANIFEST_REMOTE_FALLBACKS = {
  kaelen_voss: { localFile: path.join(CHAR_DIR, 'hero.glb'), relPath: './models/characters/hero.glb', remoteUrl: SOLDIER_FALLBACK_URL },
  companion_koda_wolf: { localFile: path.join(CHAR_DIR, 'companion_koda.glb'), relPath: './models/characters/companion_koda.glb', remoteUrl: FOX_FALLBACK_URLS[0] },
  mira_vance: { localFile: path.join(CHAR_DIR, 'squad_mira.glb'), relPath: './models/characters/squad_mira.glb', remoteUrl: SOLDIER_FALLBACK_URL },
  devraj_viper_rao: { localFile: path.join(CHAR_DIR, 'squad_voss.glb'), relPath: './models/characters/squad_voss.glb', remoteUrl: SOLDIER_FALLBACK_URL },
  viktor_orlov: { localFile: path.join(CHAR_DIR, 'squad_tariq.glb'), relPath: './models/characters/squad_tariq.glb', remoteUrl: SOLDIER_FALLBACK_URL },
  iron_directorate_scout: { localFile: path.join(CHAR_DIR, 'enemy_grunt.glb'), relPath: './models/characters/enemy_grunt.glb', remoteUrl: SOLDIER_FALLBACK_URL },
  ash_marauders_trooper: { localFile: path.join(CHAR_DIR, 'enemy_grunt.glb'), relPath: './models/characters/enemy_grunt.glb', remoteUrl: SOLDIER_FALLBACK_URL },
  obsidian_syndicate_trooper: { localFile: path.join(CHAR_DIR, 'enemy_heavy.glb'), relPath: './models/characters/enemy_heavy.glb', remoteUrl: SOLDIER_FALLBACK_URL },
  boss_vane: { localFile: path.join(CHAR_DIR, 'boss_vane.glb'), relPath: './models/characters/boss_vane.glb', remoteUrl: SOLDIER_FALLBACK_URL },
  ridge_helicopter: { localFile: path.join(VEHICLES_DIR, 'helicopter.glb'), relPath: './models/vehicles/helicopter.glb', remoteUrl: '' },
  env_helicopter: { localFile: path.join(VEHICLES_DIR, 'helicopter.glb'), relPath: './models/vehicles/helicopter.glb', remoteUrl: '' },
  env_alpine_hdri: { localFile: path.join(ENV_DIR, 'sky_sunset.hdr'), relPath: './models/env/sky_sunset.hdr', remoteUrl: HDR_FALLBACK_URL },
};

function hasValidGlbMagic(buf) {
  return Boolean(buf && buf.length >= 12 && buf.readUInt32LE(0) === 0x46546c67);
}

function isValidGlb(filePath) {
  if (!fs.existsSync(filePath)) return { valid: false, size: 0, sha256: '' };
  const buf = fs.readFileSync(filePath);
  const valid =
    buf.length > MIN_VALID_GLB_BYTES &&
    hasValidGlbMagic(buf) &&
    buf.readUInt32LE(4) === 2 &&
    buf.readUInt32LE(8) === buf.length;
  return {
    valid,
    size: buf.length,
    sha256: valid ? crypto.createHash('sha256').update(buf).digest('hex') : '',
  };
}

function readJsonSafe(filePath) {
  if (!fs.existsSync(filePath)) return null;
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return null;
  }
}

export function detectCustomCharacterProtection(charDir = CHAR_DIR) {
  const indexPath = path.join(charDir, 'index.json');
  const metaPath = path.join(charDir, '.auto-fetched.json');
  const indexJson = readJsonSafe(indexPath);
  const metaJson = readJsonSafe(metaPath);

  const indexVersion = Number(indexJson?.version) || 0;
  const knownHashes = new Set(KNOWN_FALLBACK_SHA256);
  for (const src of [metaJson, indexJson?.autoFetchedHashes]) {
    if (!src || typeof src !== 'object') continue;
    for (const val of Object.values(src)) {
      const h = typeof val === 'string' ? val : val?.sha256;
      if (typeof h === 'string' && h.length === 64) knownHashes.add(h.toLowerCase());
    }
  }

  const baseSoldierInfo = isValidGlb(path.join(charDir, 'base_soldier.glb'));
  if (baseSoldierInfo.valid && baseSoldierInfo.sha256) {
    knownHashes.add(baseSoldierInfo.sha256.toLowerCase());
  }

  const customSlots = [];
  const validSlots = [];
  for (const [slot, fileName] of Object.entries(CHARACTER_SLOT_TO_FILE)) {
    const info = isValidGlb(path.join(charDir, fileName));
    if (!info.valid) continue;
    validSlots.push(slot);
    const isFallback =
      knownHashes.has(info.sha256.toLowerCase()) ||
      KNOWN_FALLBACK_SIZES.has(info.size);
    if (!isFallback) {
      customSlots.push(slot);
    }
  }

  const hasAllEightCustom = customSlots.length === Object.keys(CHARACTER_SLOT_TO_FILE).length;
  const isProtected = indexVersion >= 2 || customSlots.length > 0;
  return {
    isProtected,
    indexVersion,
    hasAllEightCustom,
    customSlots,
    validSlots,
    reason:
      indexVersion >= 2
        ? `index.json version=${indexVersion}`
        : customSlots.length > 0
          ? `custom binaries detected (${customSlots.join(', ')})`
          : 'fallback assets',
  };
}

export function cleanupStaleFallbackClutter(charDir = CHAR_DIR) {
  const protection = detectCustomCharacterProtection(charDir);
  if (!protection.hasAllEightCustom) return [];
  const removed = [];
  for (const clutterName of STALE_FALLBACK_CLUTTER) {
    const clutterPath = path.join(charDir, clutterName);
    if (fs.existsSync(clutterPath)) {
      fs.unlinkSync(clutterPath);
      removed.push(clutterName);
    }
  }
  return removed;
}

function isValidHdr(filePath) {
  if (!fs.existsSync(filePath)) return { valid: false, size: 0, sha256: '' };
  const buf = fs.readFileSync(filePath);
  const head = buf.subarray(0, 16).toString('ascii');
  const valid = buf.length > 8 * 1024 && head.startsWith('#?');
  return {
    valid,
    size: buf.length,
    sha256: valid ? crypto.createHash('sha256').update(buf).digest('hex') : '',
  };
}

async function downloadFile(url, destPath, isBinaryGlb) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 25000);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { 'User-Agent': 'ThroneOfImmortals-AssetSync/1.0' },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const buf = Buffer.from(await res.arrayBuffer());
    if (isBinaryGlb) {
      if (buf.length <= MIN_VALID_GLB_BYTES || !hasValidGlbMagic(buf)) {
        throw new Error(`Invalid GLB (${buf.length} bytes)`);
      }
    } else if (buf.length < 8 * 1024 || !buf.subarray(0, 16).toString('ascii').startsWith('#?')) {
      throw new Error(`Invalid HDR (${buf.length} bytes)`);
    }
    fs.mkdirSync(path.dirname(destPath), { recursive: true });
    const tmp = `${destPath}.tmp`;
    fs.writeFileSync(tmp, buf);
    fs.renameSync(tmp, destPath);
    return { ok: true, size: buf.length };
  } finally {
    clearTimeout(timeout);
  }
}

function normalizeDroppedAssets(protection) {
  if (protection?.isProtected) {
    console.log(`[sync] Custom binary protection active (${protection.reason}); skipping character normalization overwrites.`);
    return 0;
  }
  const scanRoots = [RAW_DIR, MODELS_DIR];
  let normalizedCount = 0;
  for (const root of scanRoots) {
    if (!fs.existsSync(root)) continue;
    const entries = fs.readdirSync(root, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isFile()) continue;
      for (const rule of NORMALIZE_RULES) {
        if (!rule.pattern.test(entry.name)) continue;
        // Never treat base_soldier.glb as a custom override
        if (/^base_soldier\.glb$/i.test(entry.name)) continue;
        const src = path.join(root, entry.name);
        const dest = path.join(rule.destDir, rule.destName);
        if (path.resolve(src) === path.resolve(dest)) continue;
        fs.mkdirSync(rule.destDir, { recursive: true });
        if (!fs.existsSync(dest) || fs.statSync(dest).size !== fs.statSync(src).size) {
          fs.copyFileSync(src, dest);
          normalizedCount += 1;
          console.log(`[sync] Normalized ${entry.name} -> ${path.relative(REPO_ROOT, dest)}`);
        }
      }
    }
  }
  return normalizedCount;
}

function readAutoMeta() {
  if (!fs.existsSync(META_PATH)) return {};
  try {
    return JSON.parse(fs.readFileSync(META_PATH, 'utf8')) ?? {};
  } catch {
    return {};
  }
}

async function ensureBaseAssets(protection) {
  fs.mkdirSync(CHAR_DIR, { recursive: true });
  fs.mkdirSync(WEAPONS_DIR, { recursive: true });
  fs.mkdirSync(VEHICLES_DIR, { recursive: true });
  fs.mkdirSync(ENV_DIR, { recursive: true });

  const meta = readAutoMeta();
  const baseSoldierPath = path.join(CHAR_DIR, 'base_soldier.glb');
  const baseKodaPath = path.join(CHAR_DIR, 'companion_koda.glb');
  const hdrPath = path.join(ENV_DIR, 'sky_sunset.hdr');

  let hadFailure = false;

  if (!protection?.isProtected) {
    if (!isValidGlb(baseSoldierPath).valid) {
      try {
        await downloadFile(SOLDIER_FALLBACK_URL, baseSoldierPath, true);
        meta['base_soldier.glb'] = {
          sha256: isValidGlb(baseSoldierPath).sha256,
          sourceUrl: SOLDIER_FALLBACK_URL,
          license: 'MIT (Three.js Soldier.glb)',
          fetchedAt: new Date().toISOString(),
        };
        console.log('[sync] Downloaded base_soldier.glb');
      } catch (err) {
        hadFailure = true;
        console.warn(`[sync] Offline/failed base_soldier.glb: ${err?.message ?? err}`);
      }
    }

    if (!isValidGlb(baseKodaPath).valid) {
      let ok = false;
      for (const url of FOX_FALLBACK_URLS) {
        try {
          await downloadFile(url, baseKodaPath, true);
          meta['companion_koda.glb'] = {
            sha256: isValidGlb(baseKodaPath).sha256,
            sourceUrl: url,
            license: 'CC0 / MIT (Khronos Fox.glb)',
            fetchedAt: new Date().toISOString(),
          };
          console.log('[sync] Downloaded companion_koda.glb');
          ok = true;
          break;
        } catch {
          // try fallback
        }
      }
      if (!ok) {
        hadFailure = true;
        console.warn('[sync] Offline/failed companion_koda.glb');
      }
    }

    // Ensure canonical per-slot files exist in public/models/characters/
    const soldierOk = isValidGlb(baseSoldierPath).valid;
    const kodaOk = isValidGlb(baseKodaPath).valid;
    for (const [slot, fileName] of Object.entries(CHARACTER_SLOT_TO_FILE)) {
      const dest = path.join(CHAR_DIR, fileName);
      if (isValidGlb(dest).valid) continue;
      if (slot === 'companion_koda' && kodaOk) {
        fs.copyFileSync(baseKodaPath, dest);
      } else if (slot !== 'companion_koda' && soldierOk) {
        fs.copyFileSync(baseSoldierPath, dest);
      }
    }

    fs.writeFileSync(META_PATH, `${JSON.stringify(meta, null, 2)}\n`, 'utf8');
  } else {
    console.log(`[sync] Protected custom character pack (${protection.reason}); skipping fallback downloads and .auto-fetched.json write.`);
  }

  // Optional HDRI sky dome for cinematic PBR IBL
  if (!isValidHdr(hdrPath).valid) {
    try {
      await downloadFile(HDR_FALLBACK_URL, hdrPath, false);
      console.log('[sync] Downloaded sky_sunset.hdr (1K CC0 sunset HDRI)');
    } catch (err) {
      console.warn(`[sync] HDRI download skipped (procedural sky fallback active): ${err?.message ?? err}`);
    }
  }

  return { meta, hadFailure };
}

export function writeCharacterIndexSafe(charDir = CHAR_DIR, meta = {}) {
  const indexPath = path.join(charDir, 'index.json');
  const existing = readJsonSafe(indexPath);
  const protection = detectCustomCharacterProtection(charDir);

  if (protection.isProtected && existing && typeof existing === 'object') {
    const nextModels = { ...(existing.models && typeof existing.models === 'object' ? existing.models : {}) };
    let changed = (Number(existing.version) || 0) < 2;
    for (const [slot, fileName] of Object.entries(CHARACTER_SLOT_TO_FILE)) {
      const candidate = path.join(charDir, fileName);
      if (isValidGlb(candidate).valid && !nextModels[slot]) {
        nextModels[slot] = `./models/characters/${fileName}`;
        changed = true;
      }
    }
    const preserved = {
      ...existing,
      version: Math.max(2, Number(existing.version) || 2),
      models: nextModels,
    };
    if (changed) {
      fs.writeFileSync(indexPath, `${JSON.stringify(preserved, null, 2)}\n`, 'utf8');
    }
    return preserved;
  }

  const models = {};
  for (const [slot, fileName] of Object.entries(CHARACTER_SLOT_TO_FILE)) {
    const full = path.join(charDir, fileName);
    models[slot] = isValidGlb(full).valid ? `./models/characters/${fileName}` : null;
  }
  const indexObj = {
    version: 1,
    note: 'Real bundled .glb character & companion models for Throne of Immortals. Maintained by scripts/sync-game-assets.mjs.',
    autoFetchedHashes: Object.fromEntries(
      Object.entries(meta).map(([k, v]) => [k, typeof v === 'string' ? v : v?.sha256 || '']),
    ),
    models,
  };
  fs.writeFileSync(indexPath, `${JSON.stringify(indexObj, null, 2)}\n`, 'utf8');
  return indexObj;
}

function writeCharacterIndex(meta) {
  return writeCharacterIndexSafe(CHAR_DIR, meta);
}

function updateHdManifest() {
  if (!fs.existsSync(HD_MANIFEST_PATH)) return 0;
  const manifest = JSON.parse(fs.readFileSync(HD_MANIFEST_PATH, 'utf8'));
  let bundledCount = 0;
  for (const entry of manifest.entries ?? []) {
    const mapping = MANIFEST_REMOTE_FALLBACKS[entry.id];
    if (!mapping) continue;
    const isHdr = mapping.localFile.endsWith('.hdr');
    const check = isHdr ? isValidHdr(mapping.localFile) : isValidGlb(mapping.localFile);
    if (mapping.remoteUrl) {
      entry.remoteUrl = mapping.remoteUrl;
    }
    if (check.valid) {
      entry.localPath = mapping.relPath;
      entry.bundled = true;
      entry.expectedBytes = check.size;
      entry.estimatedMb = Math.round((check.size / (1024 * 1024)) * 100) / 100;
      entry.sha256 = check.sha256;
      bundledCount += 1;
    }
  }
  fs.writeFileSync(HD_MANIFEST_PATH, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  return bundledCount;
}

async function main() {
  const protection = detectCustomCharacterProtection(CHAR_DIR);
  const normalized = normalizeDroppedAssets(protection);
  const { meta, hadFailure } = await ensureBaseAssets(protection);
  const removedClutter = cleanupStaleFallbackClutter(CHAR_DIR);
  if (removedClutter.length > 0) {
    console.log(`[sync] Cleaned stale fallback clutter: ${removedClutter.join(', ')}`);
  }
  const indexObj = writeCharacterIndex(meta);
  const bundledManifestCount = updateHdManifest();

  const glbCount = fs
    .readdirSync(CHAR_DIR)
    .filter((f) => f.endsWith('.glb') && isValidGlb(path.join(CHAR_DIR, f)).valid).length;
  const nullSlots = Object.values(indexObj.models ?? {}).filter((v) => v === null).length;

  console.log(
    `[sync-game-assets] Protected=${protection.isProtected} | Normalized=${normalized} | ValidCharGLBs=${glbCount} | NullSlots=${nullSlots} | ClutterRemoved=${removedClutter.length} | ManifestBundled=${bundledManifestCount} | HDR=${isValidHdr(path.join(ENV_DIR, 'sky_sunset.hdr')).valid}`,
  );
  if (hadFailure && STRICT_MODE) {
    console.error('[FATAL] --strict asset sync failed.');
    process.exit(1);
  }
}

const isDirectRun =
  typeof process !== 'undefined' &&
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(__filename);

if (isDirectRun) {
  main().catch((err) => {
    console.error('[FATAL] sync-game-assets.mjs error:', err);
    process.exit(STRICT_MODE ? 1 : 0);
  });
}

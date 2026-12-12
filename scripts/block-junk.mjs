#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';

const ROOT = process.cwd();

/**
 * Recursively read text files under a directory to collect referenced asset filenames.
 */
function collectReferencedText(targetPath, chunks) {
  if (!fs.existsSync(targetPath)) return;
  const stat = fs.statSync(targetPath);
  if (stat.isFile()) {
    if (/\.(ts|tsx|js|jsx|json|html|css|md)$/i.test(targetPath)) {
      try {
        chunks.push(fs.readFileSync(targetPath, 'utf8'));
      } catch {
        // ignore unreadable files
      }
    }
    return;
  }
  if (stat.isDirectory()) {
    for (const entry of fs.readdirSync(targetPath, { withFileTypes: true })) {
      if (
        entry.name === 'node_modules' ||
        entry.name === 'dist' ||
        entry.name === 'dev-dist' ||
        entry.name === '.git' ||
        entry.name === '.aistudio'
      ) {
        continue;
      }
      collectReferencedText(path.join(targetPath, entry.name), chunks);
    }
  }
}

function removePathSafe(targetPath, removedList) {
  if (!fs.existsSync(targetPath)) return;
  try {
    fs.rmSync(targetPath, { recursive: true, force: true });
    removedList.push(path.relative(ROOT, targetPath) || targetPath);
  } catch {
    // ignore locked platform mount files if any
  }
}

function main() {
  const removed = [];

  // 1. Remove AI Studio temporary artifact & media storage directories (.aistudio, .tempmediaStorage, .system_generated)
  const aistudioDir = path.join(ROOT, '.aistudio');
  if (fs.existsSync(aistudioDir)) {
    removePathSafe(aistudioDir, removed);
  }

  // If git repository exists, ensure .aistudio and dist are untracked from index
  if (fs.existsSync(path.join(ROOT, '.git'))) {
    try {
      execSync('git rm -rf --cached --ignore-unmatch .aistudio dist dev-dist *.apk *.aab *.log', {
        cwd: ROOT,
        stdio: 'ignore',
      });
    } catch {
      // ignore if git command is unavailable
    }
  }

  // 2. Scan active game references in src/, index.html, capacitor.config.*, and manifests
  const textChunks = [];
  collectReferencedText(path.join(ROOT, 'src'), textChunks);
  collectReferencedText(path.join(ROOT, 'index.html'), textChunks);
  collectReferencedText(path.join(ROOT, 'capacitor.config.json'), textChunks);
  collectReferencedText(path.join(ROOT, 'capacitor.config.ts'), textChunks);
  collectReferencedText(path.join(ROOT, 'public', 'assets', 'hd', 'manifest.json'), textChunks);
  collectReferencedText(path.join(ROOT, 'public', 'assets', 'portraits', 'manifest.json'), textChunks);
  const combinedSource = textChunks.join('\n');

  // 3. Clean unreferenced files inside public/assets/aistudio/
  const publicAistudioDir = path.join(ROOT, 'public', 'assets', 'aistudio');
  if (fs.existsSync(publicAistudioDir) && fs.statSync(publicAistudioDir).isDirectory()) {
    const entries = fs.readdirSync(publicAistudioDir);
    for (const fileName of entries) {
      const fullPath = path.join(publicAistudioDir, fileName);
      if (!combinedSource.includes(fileName)) {
        removePathSafe(fullPath, removed);
      }
    }
    const remaining = fs.existsSync(publicAistudioDir) ? fs.readdirSync(publicAistudioDir) : [];
    if (remaining.length === 0) {
      removePathSafe(publicAistudioDir, removed);
    }
  }

  // 4. Clean any nested .tempmediaStorage or .system_generated directories anywhere in workspace
  function cleanNestedJunkDirs(dir) {
    if (!fs.existsSync(dir)) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      if (entry.name === 'node_modules' || entry.name === '.git' || entry.name === 'dist') continue;
      const full = path.join(dir, entry.name);
      if (entry.name === '.tempmediaStorage' || entry.name === '.system_generated') {
        removePathSafe(full, removed);
      } else {
        cleanNestedJunkDirs(full);
      }
    }
  }
  cleanNestedJunkDirs(ROOT);

  // 5. Strict Prebuild Asset Manifest Integrity Check:
  // Every entry marked `present: true` in portraits/manifest.json or `bundled: true` in hd/manifest.json
  // MUST physically exist under `public/`. Fails prebuild with exact missing path(s) if absent.
  const missingManifestAssets = [];
  const resolvePublicAssetPath = (relPath) => {
    if (typeof relPath !== 'string' || !relPath.trim()) return null;
    const cleaned = relPath.trim().replace(/^\.\//, '').replace(/^\/+/, '');
    if (cleaned.startsWith('http://') || cleaned.startsWith('https://')) return null;
    return path.join(ROOT, 'public', cleaned);
  };

  const portraitsManifestPath = path.join(ROOT, 'public', 'assets', 'portraits', 'manifest.json');
  if (fs.existsSync(portraitsManifestPath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(portraitsManifestPath, 'utf8'));
      const list = Array.isArray(parsed?.portraits) ? parsed.portraits : [];
      for (const entry of list) {
        if (entry && entry.present === true) {
          const diskPath = resolvePublicAssetPath(entry.portraitPath);
          if (!diskPath || !fs.existsSync(diskPath)) {
            missingManifestAssets.push(
              `public/assets/portraits/manifest.json [${entry.characterId}]: missing ${entry.portraitPath || '(empty portraitPath)'}`,
            );
          }
        }
      }
    } catch (err) {
      console.error(`[block-junk] Failed to parse ${portraitsManifestPath}:`, err);
      process.exit(1);
    }
  }

  const hdManifestPath = path.join(ROOT, 'public', 'assets', 'hd', 'manifest.json');
  if (fs.existsSync(hdManifestPath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(hdManifestPath, 'utf8'));
      const list = Array.isArray(parsed?.entries) ? parsed.entries : [];
      for (const entry of list) {
        if (entry && entry.bundled === true) {
          const candidate = entry.localPath || entry.path;
          const diskPath = resolvePublicAssetPath(candidate);
          if (!diskPath || !fs.existsSync(diskPath)) {
            missingManifestAssets.push(
              `public/assets/hd/manifest.json [${entry.id}]: missing ${candidate || '(empty localPath)'}`,
            );
          }
        }
      }
    } catch (err) {
      console.error(`[block-junk] Failed to parse ${hdManifestPath}:`, err);
      process.exit(1);
    }
  }

  if (missingManifestAssets.length > 0) {
    console.error(
      `[block-junk] ERROR: Manifest integrity check failed! ${missingManifestAssets.length} asset(s) marked present/bundled are missing on disk:\n` +
        missingManifestAssets.map((m) => `  - ${m}`).join('\n'),
    );
    process.exit(1);
  }

  if (removed.length > 0) {
    console.log(`[block-junk] Removed ${removed.length} unreferenced artifact path(s): ${removed.join(', ')}`);
  } else {
    console.log('[block-junk] Workspace & asset manifests verified clean (0 unreferenced junk, 0 missing bundled assets).');
  }
}

main();

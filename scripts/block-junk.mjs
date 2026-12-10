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

  if (removed.length > 0) {
    console.log(`[block-junk] Removed ${removed.length} unreferenced artifact path(s): ${removed.join(', ')}`);
  } else {
    console.log('[block-junk] Workspace verified clean (0 unreferenced junk artifacts).');
  }
}

main();

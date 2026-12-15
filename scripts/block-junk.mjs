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

  const isStrictCiEnv =
    process.env.CI === 'true' ||
    process.env.GITHUB_ACTIONS === 'true' ||
    process.env.STRICT_HD_BUNDLES === '1';
  const missingOptionalSandboxAssets = [];

  const hdManifestPath = path.join(ROOT, 'public', 'assets', 'hd', 'manifest.json');
  if (fs.existsSync(hdManifestPath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(hdManifestPath, 'utf8'));
      const list = Array.isArray(parsed?.entries) ? parsed.entries : [];
      for (const entry of list) {
        if (entry && entry.bundled === true) {
          const candidate = entry.localPath || entry.path;
          const diskPath = resolvePublicAssetPath(candidate);
          if (
            !diskPath ||
            typeof candidate !== 'string' ||
            candidate.includes('..') ||
            (!candidate.startsWith('./assets/hd/') && !candidate.startsWith('./models/'))
          ) {
            missingManifestAssets.push(
              `public/assets/hd/manifest.json [${entry.id}]: invalid bundled localPath ${candidate || '(empty localPath)'}`,
            );
            continue;
          }
          if (!fs.existsSync(diskPath)) {
            if (isStrictCiEnv || entry.optional !== true) {
              missingManifestAssets.push(
                `public/assets/hd/manifest.json [${entry.id}]: missing ${candidate}`,
              );
            } else {
              missingOptionalSandboxAssets.push(`${entry.id} (${candidate})`);
            }
          }
        }
      }
    } catch (err) {
      console.error(`[block-junk] Failed to parse ${hdManifestPath}:`, err);
      process.exit(1);
    }
  }

  if (missingOptionalSandboxAssets.length > 0) {
    console.warn(
      `[block-junk] WARN (non-CI sandbox): ${missingOptionalSandboxAssets.length} optional bundled HD binary asset(s) absent locally; Tier-2 fallback active (strictly enforced in CI).`,
    );
  }

  if (missingManifestAssets.length > 0) {
    console.error(
      `[block-junk] ERROR: Manifest integrity check failed! ${missingManifestAssets.length} asset(s) marked present/bundled are missing on disk:\n` +
        missingManifestAssets.map((m) => `  - ${m}`).join('\n'),
    );
    process.exit(1);
  }

  // 6. Config Import Guard & Forbidden Folder / .gitignore Guard:
  // Prevents GitHub Actions / Git sync failures where a local config import is missing
  // or hidden by an unanchored ignore rule.
  const configGuardErrors = [];

  // 6a. Parse relative imports in vite.config.ts and verify every imported local file exists on disk
  const viteConfigPath = path.join(ROOT, 'vite.config.ts');
  if (fs.existsSync(viteConfigPath)) {
    const viteConfigSrc = fs.readFileSync(viteConfigPath, 'utf8');
    const relImportMatches = new Set();
    const staticImportRe = /(?:import|export)\s+(?:[\s\S]*?\s+from\s+)?['"](\.\.?\/[^'"]+)['"]/g;
    const dynamicImportRe = /import\(\s*['"](\.\.?\/[^'"]+)['"]\s*\)/g;
    let m;
    while ((m = staticImportRe.exec(viteConfigSrc)) !== null) {
      relImportMatches.add(m[1]);
    }
    while ((m = dynamicImportRe.exec(viteConfigSrc)) !== null) {
      relImportMatches.add(m[1]);
    }

    const resolveCandidates = (specifier) => {
      const cleanSpec = specifier.split('?')[0].split('#')[0];
      const base = path.resolve(ROOT, cleanSpec);
      return [
        base,
        `${base}.ts`,
        `${base}.mts`,
        `${base}.js`,
        `${base}.mjs`,
        path.join(base, 'index.ts'),
        path.join(base, 'index.js'),
      ];
    };

    for (const spec of relImportMatches) {
      const candidates = resolveCandidates(spec);
      const found = candidates.some((c) => fs.existsSync(c) && fs.statSync(c).isFile());
      if (!found) {
        configGuardErrors.push(
          `vite.config.ts imports '${spec}', but no matching local file exists on disk.`,
        );
      }
    }
  }

  // 6b. Fail if any file/folder exists inside forbidden src/ subfolders (build, dist)
  for (const forbiddenSub of ['build', 'dist']) {
    const forbiddenDir = path.join(ROOT, 'src', forbiddenSub);
    if (fs.existsSync(forbiddenDir)) {
      configGuardErrors.push(
        `Forbidden source directory '${path.join('src', forbiddenSub)}' exists on disk. Relocate files into 'src/compat/' or another non-ignored folder.`,
      );
    }
  }

  // 6c. Fail if .gitignore contains an unanchored bare 'build' or 'build/' rule
  const gitignorePath = path.join(ROOT, '.gitignore');
  if (fs.existsSync(gitignorePath)) {
    const lines = fs.readFileSync(gitignorePath, 'utf8').split(/\r?\n/);
    lines.forEach((rawLine, idx) => {
      const trimmed = rawLine.trim();
      if (!trimmed || trimmed.startsWith('#')) return;
      if (trimmed === 'build' || trimmed === 'build/' || trimmed === '**/build' || trimmed === '**/build/') {
        configGuardErrors.push(
          `.gitignore line ${idx + 1} contains unanchored '${trimmed}', which hides subfolders under src/ from Git/GitHub. Anchor it to '/build/' instead.`,
        );
      }
    });
  }

  // 6d. Fail if mixed-case GitHub repo slug (e.g. capital 'B'), non-lowercase owner/repo, or owner typo appears in any tracked file
  const forbiddenRepoSlug = ['Big', 'big'].join('-');
  const forbiddenOwnerTypo = ['bhattacharya', 'reema'].join('');
  const anyCaseRepoRe = /github\.com\/bhattacharyareena1986-create\/(big-big)/gi;
  const slugScanExts = /\.(ts|tsx|js|jsx|mjs|cjs|json|yml|yaml|sh|html|css|gradle|kts|xml|md)$/i;
  const scanForForbiddenRepoSlug = (target) => {
    if (!fs.existsSync(target)) return;
    const stat = fs.statSync(target);
    if (stat.isFile()) {
      if (!slugScanExts.test(target)) return;
      const rel = path.relative(ROOT, target).replace(/\\/g, '/');
      if (rel === 'scripts/block-junk.mjs') return;
      try {
        const content = fs.readFileSync(target, 'utf8');
        if (content.includes(forbiddenRepoSlug)) {
          configGuardErrors.push(
            `Mixed-case GitHub repo slug '${forbiddenRepoSlug}' found in '${rel}'. Use strictly lowercase 'big-big' everywhere.`,
          );
        }
        if (content.toLowerCase().includes(forbiddenOwnerTypo)) {
          configGuardErrors.push(
            `Wrong GitHub owner spelling '${forbiddenOwnerTypo}' found in '${rel}'. Use strictly 'bhattacharyareena1986-create' (reena with 'n').`,
          );
        }
        let repoMatch;
        anyCaseRepoRe.lastIndex = 0;
        while ((repoMatch = anyCaseRepoRe.exec(content)) !== null) {
          if (repoMatch[1] !== 'big-big') {
            configGuardErrors.push(
              `Non-lowercase GitHub repo slug '${repoMatch[1]}' found in '${rel}'. Use strictly lowercase 'big-big' everywhere.`,
            );
            break;
          }
        }
      } catch {
        // ignore unreadable files
      }
      return;
    }
    if (stat.isDirectory()) {
      for (const entry of fs.readdirSync(target, { withFileTypes: true })) {
        if (
          entry.name === 'node_modules' ||
          entry.name === 'dist' ||
          entry.name === 'dev-dist' ||
          entry.name === '.git' ||
          entry.name === '.aistudio' ||
          entry.name === '.playwright-cli'
        ) {
          continue;
        }
        scanForForbiddenRepoSlug(path.join(target, entry.name));
      }
    }
  };
  scanForForbiddenRepoSlug(ROOT);

  // 6e. Enforce CapacitorUpdater anti-rollback & manual OTA configuration in capacitor.config.json
  const capConfigPath = path.join(ROOT, 'capacitor.config.json');
  if (fs.existsSync(capConfigPath)) {
    try {
      const capCfg = JSON.parse(fs.readFileSync(capConfigPath, 'utf8'));
      const updaterCfg = capCfg?.plugins?.CapacitorUpdater;
      if (!updaterCfg || (updaterCfg.autoUpdate !== false && updaterCfg.autoUpdate !== 'off')) {
        configGuardErrors.push(
          `capacitor.config.json must explicitly set plugins.CapacitorUpdater.autoUpdate to false (or 'off').`,
        );
      }
      if (!updaterCfg || typeof updaterCfg.appReadyTimeout !== 'number' || updaterCfg.appReadyTimeout < 20000) {
        configGuardErrors.push(
          `capacitor.config.json must explicitly set plugins.CapacitorUpdater.appReadyTimeout >= 20000 (got ${updaterCfg?.appReadyTimeout}).`,
        );
      }
    } catch (err) {
      configGuardErrors.push(`capacitor.config.json could not be parsed: ${err instanceof Error ? err.message : String(err)}`);
    }
  } else {
    configGuardErrors.push('capacitor.config.json is missing from workspace root.');
  }

  // 6f. Ensure backup-snapshot.yml never hijacks GitHub /releases/latest from the OTA/APK release
  const backupWfPath = path.join(ROOT, '.github/workflows/backup-snapshot.yml');
  if (fs.existsSync(backupWfPath)) {
    const backupWf = fs.readFileSync(backupWfPath, 'utf8');
    if (backupWf.includes('gh release create') && !backupWf.includes('--latest=false')) {
      configGuardErrors.push(
        `.github/workflows/backup-snapshot.yml calls 'gh release create' without '--latest=false', which would hijack /releases/latest away from the OTA release.`,
      );
    }
  }

  if (configGuardErrors.length > 0) {
    console.error(
      `[block-junk] ERROR: Prebuild CI & Git-Sync Immunity Guard failed (${configGuardErrors.length} violation(s)):\n` +
        configGuardErrors.map((e) => `  - ${e}`).join('\n'),
    );
    process.exit(1);
  }

  if (removed.length > 0) {
    console.log(`[block-junk] Removed ${removed.length} unreferenced artifact path(s): ${removed.join(', ')}`);
  } else {
    console.log('[block-junk] Workspace, asset manifests, vite.config.ts imports, CapacitorUpdater config, repo casing & .gitignore verified clean.');
  }
}

main();

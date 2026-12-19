#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const FORBIDDEN_REPO_SLUG = ['Big', 'big'].join('-');
const FORBIDDEN_OWNER_TYPO = ['bhattacharya', 'reema'].join('');
const CANONICAL_OWNER = 'bhattacharyareena1986-create';
const CANONICAL_REPO = 'big-big';

const results = [];

function runCommandGate(name, command, args) {
  const start = Date.now();
  const proc = spawnSync(command, args, {
    cwd: ROOT,
    stdio: 'pipe',
    encoding: 'utf8',
    shell: false,
  });
  const ms = Date.now() - start;
  const code = proc.status ?? 1;
  const combined = `${proc.stdout || ''}\n${proc.stderr || ''}`.trim();
  const ok = code === 0;
  results.push({ name, ok, code, ms });
  if (!ok) {
    console.error(`\n[verify:all] FAIL (${name}) exit=${code} (${ms}ms)`);
    if (combined) {
      console.error(combined.slice(-3000));
    }
    process.exit(code || 1);
  }
  console.log(`[verify:all] PASS | ${name} (exit=0, ${ms}ms)`);
  return combined;
}

function walkFiles(dir, predicate, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (
      entry.name === '.git' ||
      entry.name === 'node_modules' ||
      entry.name === 'dist' ||
      entry.name === 'dev-dist' ||
      entry.name === '.aistudio' ||
      entry.name === '.playwright-cli'
    ) {
      continue;
    }
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkFiles(full, predicate, out);
    } else if (entry.isFile() && predicate(full)) {
      out.push(full);
    }
  }
  return out;
}

function checkRuntimeCssAndCanonicalNaming() {
  const start = Date.now();
  const badCssTokens = ['oklch(', 'oklab(', 'color-mix(', 'backdrop-blur'];
  const cssViolations = [];

  const srcFiles = walkFiles(path.join(ROOT, 'src'), (f) => /\.(ts|tsx|css)$/i.test(f));
  for (const file of srcFiles) {
    if (file.endsWith('.test.ts') || file.endsWith('.test.tsx')) continue;
    const content = fs.readFileSync(file, 'utf8');
    const rel = path.relative(ROOT, file).replace(/\\/g, '/');
    for (const token of badCssTokens) {
      if (content.includes(token)) {
        cssViolations.push(`${rel} contains forbidden CSS token '${token}'`);
      }
    }
  }

  const slugViolations = [];
  const textFiles = walkFiles(
    ROOT,
    (f) => /\.(ts|tsx|js|jsx|mjs|cjs|json|yml|yaml|sh|html|css|gradle|kts|xml|md)$/i.test(f),
  );
  for (const file of textFiles) {
    const rel = path.relative(ROOT, file).replace(/\\/g, '/');
    if (rel === 'scripts/block-junk.mjs' || rel === 'scripts/verify-all.mjs') continue;
    const content = fs.readFileSync(file, 'utf8');
    if (content.includes(FORBIDDEN_REPO_SLUG)) {
      slugViolations.push(`${rel} contains mixed-case repo slug`);
    }
    if (content.toLowerCase().includes(FORBIDDEN_OWNER_TYPO)) {
      slugViolations.push(`${rel} contains misspelled GitHub owner`);
    }
  }

  const ms = Date.now() - start;
  if (cssViolations.length > 0 || slugViolations.length > 0) {
    console.error('[verify:all] FAIL (CSS & Canonical Naming Hygiene):');
    for (const v of [...cssViolations, ...slugViolations]) {
      console.error(`  - ${v}`);
    }
    process.exit(1);
  }
  console.log(
    `[verify:all] PASS | CSS & Canonical Naming Hygiene (RUNTIME_CSS_BAD=0, BIG_BIG=0, REEMA=0, ${ms}ms)`,
  );
}

function checkLockedOtaAndProtocolInvariants() {
  const start = Date.now();
  const requiredChecks = [
    ['AI_STUDIO_PERMANENT_QA_PROTOCOL.md', [CANONICAL_OWNER, CANONICAL_REPO, 'verify:all']],
    ['scripts/verify-all.mjs', ['verify:all', 'block-junk.mjs']],
    ['src/main.tsx', ['notifyOtaAppReadyOnce', 'clearWebViewCachesOnNativeStartup', 'Capacitor.isNativePlatform']],
    ['src/game/otaVersion.ts', [CANONICAL_OWNER, CANONICAL_REPO, '__APP_WEB_VERSION__', '__APP_GIT_SHA__']],
    ['src/game/otaUpdateService.ts', ['CANONICAL_GITHUB_OWNER', 'CANONICAL_GITHUB_REPO', 'CapacitorUpdater']],
    ['src/components/UpdateModal.tsx', ['ota-update-modal', 'ota-rainbow-progress']],
    ['vite.config.ts', ["base: './'", '__APP_WEB_VERSION__', '__APP_OTA_VERSION__', '__APP_GIT_SHA__', '__APP_BUILD_NUMBER__', '__APP_BUILD_TIMESTAMP__', "apply: 'serve'", "apply: 'build'"]],
    ['capacitor.config.json', ['"autoUpdate": false', '"appReadyTimeout": 30000', '"responseTimeout": 60']],
    ['android/app/proguard-rules.pro', ['ee.forgr.capacitor_updater', 'com.getcapacitor']],
    ['android/app/src/main/java/com/throneofimmortals/game/MainActivity.java', ['BridgeActivity']],
    ['scripts/block-junk.mjs', ['--latest=false', 'forbiddenOwnerTypo']],
    ['scripts/ci-build-apk.sh', ['ota-manifest.json', 'scripts/package-ota-zip.py']],
    ['scripts/package-ota-zip.py', ['ZIP_DEFLATED', 'info.flag_bits & 0x08', 'cumulativeRollup', 'commitHistory', 'REQUIRED_MANIFEST_KEYS']],
    ['.github/workflows/build-apk.yml', ['make_latest', 'ota-manifest.json', 'fetch-depth: 0', 'scripts/package-ota-zip.py']],
    ['.github/workflows/backup-snapshot.yml', ['--latest=false']],
    ['src/game/models.ts', ['isBundledLocalAssetPresent']],
    ['src/compat/android11CssCompat.ts', ['transformCssForAndroid11']],
    ['.gitignore', ['/build/', '/dist/', '/android/app/build/']],
    ['package.json', ['geminiTesting.test.ts', 'otaUpdateService.test.ts', 'quickSourceZipExporter.test.ts', '"verify:all"']],
    ['src/dev/QuickSourceZipExporter.tsx', ['shouldShowPreviewZipExporter', 'dev-zip-progress-track', 'dev-zip-progress-fill', '/__dev_source_zip/manifest']],
    ['src/dev/devSourceZipMiddleware.ts', ['scanLiveSourceTree', 'resolveSafeDevSourceFile']],
    ['src/game/hudStore.ts', ['useSyncExternalStore', 'publishHudSnapshot', 'setHudStoreSuspended']],
    ['src/utils/safeStorage.ts', ['scheduleIdleStorageJson', 'flushPendingStorageWrites', 'safeDeepClone']],
    ['scripts/audit-performance-guard.py', ['check_rule_1_css_paint_storm', 'check_rule_3_java_lock_free_bridge', 'check_rule_6_threejs_guards']],
    ['android/app/src/main/AndroidManifest.xml', ['android:largeHeap="true"', 'android:hardwareAccelerated="true"', 'android:configChanges=']],
  ];

  const failures = [];
  for (const [rel, tokens] of requiredChecks) {
    const abs = path.join(ROOT, rel);
    if (!fs.existsSync(abs)) {
      failures.push(`Missing required file: ${rel}`);
      continue;
    }
    const text = fs.readFileSync(abs, 'utf8');
    for (const token of tokens) {
      if (!text.includes(token)) {
        failures.push(`${rel} is missing required invariant token: ${token}`);
      }
    }
  }

  const ms = Date.now() - start;
  if (failures.length > 0) {
    console.error('[verify:all] FAIL (18-Control OTA & Locked Baseline Invariants):');
    for (const f of failures) console.error(`  - ${f}`);
    process.exit(1);
  }
  console.log(
    `[verify:all] PASS | 18-Control OTA, CI & Permanent Protocol Invariants (${requiredChecks.length} files verified, ${ms}ms)`,
  );
}

function checkWorkflowYamlSyntax() {
  const start = Date.now();
  const workflowsDir = path.join(ROOT, '.github', 'workflows');
  const ymlFiles = fs.existsSync(workflowsDir)
    ? fs
        .readdirSync(workflowsDir)
        .filter((f) => /\.(ya?ml)$/i.test(f))
        .map((f) => path.join(workflowsDir, f))
    : [];

  if (ymlFiles.length === 0) {
    console.error('[verify:all] FAIL: No workflow YAML files found in .github/workflows');
    process.exit(1);
  }

  const pyCheck = spawnSync(
    'python3',
    [
      '-c',
      `
import sys, pathlib
try:
    import yaml
except ImportError:
    yaml = None
for p in sys.argv[1:]:
    txt = pathlib.Path(p).read_text(encoding='utf-8')
    assert txt.strip(), f"Empty YAML: {p}"
    if yaml is not None:
        doc = yaml.safe_load(txt)
        assert isinstance(doc, dict) and 'jobs' in doc, f"Invalid workflow structure: {p}"
    else:
        assert 'jobs:' in txt and 'name:' in txt, f"Invalid workflow headers: {p}"
print(f"YAML_OK={len(sys.argv)-1} parser={'pyyaml' if yaml else 'structural'}")
`,
      ...ymlFiles,
    ],
    { cwd: ROOT, encoding: 'utf8' },
  );

  const ms = Date.now() - start;
  if (pyCheck.status !== 0) {
    console.error(`[verify:all] FAIL (Workflow YAML check): ${pyCheck.stderr || pyCheck.stdout}`);
    process.exit(1);
  }
  console.log(`[verify:all] PASS | Workflow YAML Syntax (${pyCheck.stdout.trim()}, ${ms}ms)`);
}

function checkProductionDistIsolationAndAssets() {
  const start = Date.now();
  const distDir = path.join(ROOT, 'dist');
  if (!fs.existsSync(distDir)) {
    console.error('[verify:all] FAIL: dist/ directory missing after build.');
    process.exit(1);
  }

  const forbiddenProdRefs = [
    '__dev_source_zip',
    'QuickSourceZipExporter',
    'zipExporterUtils',
    'btn-dev-export-zip',
    'Throne-of-Immortals.zip',
  ];
  let devZipHits = 0;
  let absAssets = 0;
  let relAssets = 0;
  let rawAtLayerHits = 0;

  const walkDist = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walkDist(full);
      } else if (entry.isFile() && /\.(html|js|css|json|mjs|webmanifest)$/i.test(entry.name)) {
        const txt = fs.readFileSync(full, 'utf8');
        for (const pat of forbiddenProdRefs) {
          if (txt.includes(pat)) devZipHits += 1;
        }
        if (entry.name.endsWith('.css')) {
          const atLayerMatches = txt.match(/@layer\b/g);
          rawAtLayerHits += atLayerMatches ? atLayerMatches.length : 0;
        }
        if (entry.name === 'index.html') {
          const absMatches = txt.match(/(?:src|href)="\/assets\//g);
          const relMatches = txt.match(/(?:src|href)="\.\//g);
          absAssets += absMatches ? absMatches.length : 0;
          relAssets += relMatches ? relMatches.length : 0;
        }
      }
    }
  };
  walkDist(distDir);

  const ms = Date.now() - start;
  if (devZipHits > 0 || absAssets > 0 || relAssets === 0 || rawAtLayerHits > 0) {
    console.error(
      `[verify:all] FAIL (Production dist/ Audit): DIST_DEV_ZIP_REFS=${devZipHits}, ABS_ASSETS=${absAssets}, REL_ASSETS=${relAssets}, RAW_AT_LAYER=${rawAtLayerHits}`,
    );
    process.exit(1);
  }
  console.log(
    `[verify:all] PASS | Production dist/ Isolation & Assets (DIST_DEV_ZIP_REFS=0, ABS_ASSETS=0, RAW_AT_LAYER=0, REL_ASSETS=${relAssets}, ${ms}ms)`,
  );
}

function checkAttachedAssetsLocalDiskParity() {
  const start = Date.now();
  const dataTsPath = path.join(ROOT, 'src/game/data.ts');
  const dataTs = fs.readFileSync(dataTsPath, 'utf8');
  const attachedAssetsMatch = dataTs.match(/export const ATTACHED_ASSETS = (\{[\s\S]*?\n\} as const;)/);
  if (!attachedAssetsMatch) {
    console.error('[verify:all] FAIL: Could not locate ATTACHED_ASSETS block in src/game/data.ts');
    process.exit(1);
  }
  const block = attachedAssetsMatch[1];
  const assetRegex = /['"](\.\/assets\/[^'"]+)['"]/g;
  let match;
  const missing = [];
  while ((match = assetRegex.exec(block)) !== null) {
    const relAsset = match[1];
    const subPath = relAsset.replace(/^\.\//, '');
    const publicPath = path.join(ROOT, 'public', subPath);
    if (!fs.existsSync(publicPath)) {
      missing.push(`${relAsset} -> ${publicPath}`);
    }
  }
  const ms = Date.now() - start;
  if (missing.length > 0) {
    console.error('[verify:all] FAIL (ATTACHED_ASSETS missing on disk):');
    for (const m of missing) console.error(`  - ${m}`);
    process.exit(1);
  }
  console.log(`[verify:all] PASS | ATTACHED_ASSETS Physical File Verification (0 missing assets, ${ms}ms)`);
}

console.log('=== THRONE OF IMMORTALS — PERMANENT VERIFY:ALL SUITE ===');
runCommandGate('TypeScript Typecheck (tsc --noEmit)', 'npx', ['tsc', '--noEmit']);
runCommandGate('Prebuild Hygiene & Immunity Guard (block-junk.mjs)', 'node', ['scripts/block-junk.mjs']);
runCommandGate('Android CI Shell Syntax (bash -n ci-build-apk.sh)', 'bash', ['-n', 'scripts/ci-build-apk.sh']);
checkWorkflowYamlSyntax();
checkRuntimeCssAndCanonicalNaming();
checkLockedOtaAndProtocolInvariants();
checkAttachedAssetsLocalDiskParity();
runCommandGate('Anti-Freeze Performance Guard (audit-performance-guard.py)', 'python3', ['scripts/audit-performance-guard.py']);
runCommandGate('Full Automated Test Suite (npm test)', 'npm', ['test']);
runCommandGate('Production Bundle Build (npm run build)', 'npm', ['run', 'build']);
checkProductionDistIsolationAndAssets();

console.log('\n[verify:all] ALL VERIFICATION GATES PASSED (EXIT 0).');

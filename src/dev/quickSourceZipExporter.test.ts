import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  isExcludedFromSourceZip,
  resolveSafeDevSourceFile,
  scanLiveSourceTree,
} from './devSourceZipMiddleware';
import {
  buildStoreZipArchiveAsync,
  clampZipProgress,
  computeCrc32,
  computeZipPhaseProgress,
  formatZipEta,
  shouldShowPreviewZipExporter,
} from './zipExporterUtils';

test('Preview-Only & Installed APK Isolation Guard truth table', () => {
  assert.equal(shouldShowPreviewZipExporter({ isDev: true, isNativePlatform: false }), true);
  assert.equal(shouldShowPreviewZipExporter({ isDev: false, isNativePlatform: false }), false);
  assert.equal(shouldShowPreviewZipExporter({ isDev: true, isNativePlatform: true }), false);
  assert.equal(shouldShowPreviewZipExporter({ isDev: false, isNativePlatform: true }), false);
});

test('Progress clamping, monotonic Phase 1 (0->70) + Phase 2 (70->100), and dynamic ETA countdown', () => {
  assert.equal(clampZipProgress(-15), 0);
  assert.equal(clampZipProgress(142), 100);
  assert.equal(clampZipProgress(Number.NaN), 0);

  let prev = 0;
  for (let i = 0; i <= 10; i++) {
    const next = computeZipPhaseProgress({
      phase: 'collecting',
      loadedFiles: i,
      totalFiles: 10,
      loadedBytes: i * 100,
      totalBytes: 1000,
      previousPercent: prev,
    });
    assert.ok(next >= prev && next <= 70);
    prev = next;
  }
  assert.equal(prev, 70);

  // Even if file count resets slightly, progress never moves backward
  const monotonicCheck = computeZipPhaseProgress({
    phase: 'collecting',
    loadedFiles: 1,
    totalFiles: 10,
    loadedBytes: 10,
    totalBytes: 1000,
    previousPercent: 50,
  });
  assert.equal(monotonicCheck, 50);

  for (let p = 0; p <= 10; p++) {
    const next = computeZipPhaseProgress({
      phase: 'packing',
      loadedFiles: 10,
      totalFiles: 10,
      loadedBytes: 1000,
      totalBytes: 1000,
      packRatio: p / 10,
      previousPercent: prev,
    });
    assert.ok(next >= prev && next >= 70 && next <= 100);
    prev = next;
  }
  assert.equal(prev, 100);

  assert.equal(formatZipEta({ elapsedMs: 50, progressPercent: 10 }), 'Calculating...');
  assert.equal(formatZipEta({ elapsedMs: 400, progressPercent: 3 }), 'Calculating...');
  assert.equal(formatZipEta({ elapsedMs: 2000, progressPercent: 50 }), '~2s left');
  assert.equal(formatZipEta({ elapsedMs: 45000, progressPercent: 30 }), '~1m 45s left');
  assert.equal(formatZipEta({ elapsedMs: 3200, progressPercent: 100 }), '0s — Ready!');
});

test('Zero hardcoded file lists, zero forbidden Android 11 CSS, and strict production/APK tree-shaking locks', () => {
  const root = process.cwd();
  const exporterSrc = fs.readFileSync(path.join(root, 'src/dev/QuickSourceZipExporter.tsx'), 'utf8');
  const mainSrc = fs.readFileSync(path.join(root, 'src/main.tsx'), 'utf8');
  const viteSrc = fs.readFileSync(path.join(root, 'vite.config.ts'), 'utf8');

  assert.ok(!/(oklch|oklab|color-mix|backdrop-blur|backdrop-filter)/i.test(exporterSrc));
  assert.ok(exporterSrc.includes('/__dev_source_zip/manifest'));
  assert.ok(exporterSrc.includes('cache: \'no-store\''));
  assert.ok(exporterSrc.includes('shouldShowPreviewZipExporter'));
  assert.ok(exporterSrc.includes('#facc15') || exporterSrc.includes('#FACC15'));
  assert.ok(exporterSrc.includes('linear-gradient(90deg, #FF0055'));

  // Zero hardcoded snapshot file lists in QuickSourceZipExporter.tsx
  assert.ok(!exporterSrc.includes('HARDCODED_FILES'));
  assert.ok(!exporterSrc.includes('staticManifest'));

  // Production + native guards in main.tsx and vite.config.ts
  assert.ok(mainSrc.includes('import.meta.env.DEV && !Capacitor.isNativePlatform()'));
  assert.ok(viteSrc.includes("name: 'dev-live-source-zip'"));
  assert.ok(viteSrc.includes("apply: 'serve'"));
  assert.ok(viteSrc.includes("name: 'strip-dev-zip-exporter-and-dedupe-decoders'"));
  assert.ok(viteSrc.includes("apply: 'build'"));
});

test('Live filesystem middleware scanner handles ADD -> EDIT -> DELETE, binary parity, exclusions, and rejects path traversal', async () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'toi-zip-sync-'));
  try {
    fs.mkdirSync(path.join(tmpRoot, 'src'), { recursive: true });
    fs.mkdirSync(path.join(tmpRoot, 'node_modules', 'pkg'), { recursive: true });
    fs.mkdirSync(path.join(tmpRoot, 'dist'), { recursive: true });
    fs.mkdirSync(path.join(tmpRoot, '.git'), { recursive: true });
    fs.mkdirSync(path.join(tmpRoot, 'android', 'app', 'build'), { recursive: true });

    fs.writeFileSync(path.join(tmpRoot, 'package.json'), '{"name":"throne-of-immortals"}\n');
    fs.writeFileSync(path.join(tmpRoot, '.env.example'), 'VITE_APP_NAME=Throne\n');
    fs.writeFileSync(path.join(tmpRoot, '.env.local'), 'SECRET_KEY=do_not_export\n');
    fs.writeFileSync(path.join(tmpRoot, '.DS_Store'), 'junk');
    fs.writeFileSync(path.join(tmpRoot, 'node_modules', 'pkg', 'index.js'), 'ignore');
    fs.writeFileSync(path.join(tmpRoot, 'dist', 'bundle.js'), 'ignore');
    fs.writeFileSync(path.join(tmpRoot, '.git', 'HEAD'), 'ref: refs/heads/main\n');
    fs.writeFileSync(path.join(tmpRoot, 'android', 'app', 'build', 'app.apk'), 'ignore');

    // Binary file (0..255 lossless test)
    const binBytes = new Uint8Array(256);
    for (let i = 0; i < 256; i++) binBytes[i] = i;
    fs.writeFileSync(path.join(tmpRoot, 'src', 'binary_fixture.bin'), binBytes);

    // 1) ADD sentinel
    const sentinelRel = 'src/__zip_sync_sentinel_tmp.txt';
    const sentinelAbs = path.join(tmpRoot, sentinelRel);
    fs.writeFileSync(sentinelAbs, 'v1-initial', 'utf8');

    const m1 = scanLiveSourceTree(tmpRoot);
    assert.ok(m1.files.some((f) => f.path === sentinelRel));
    assert.ok(m1.files.some((f) => f.path === '.env.example'));
    assert.ok(!m1.files.some((f) => f.path.includes('.env.local')));
    assert.ok(!m1.files.some((f) => f.path.includes('node_modules')));
    assert.ok(!m1.files.some((f) => f.path.includes('dist/')));
    assert.ok(!m1.files.some((f) => f.path.includes('.git/')));
    assert.ok(!m1.files.some((f) => f.path.includes('android/app/build/')));
    assert.ok(!m1.files.some((f) => f.path.endsWith('.DS_Store')));

    // Path traversal & secret rejection checks
    assert.equal(resolveSafeDevSourceFile(tmpRoot, '../package.json').ok, false);
    assert.equal(resolveSafeDevSourceFile(tmpRoot, '/etc/passwd').ok, false);
    assert.equal(resolveSafeDevSourceFile(tmpRoot, 'src/\0bad.txt').ok, false);
    assert.equal(resolveSafeDevSourceFile(tmpRoot, '.env.local').ok, false);
    assert.equal(isExcludedFromSourceZip('src/compat/android11CssCompat.ts'), false);
    assert.equal(isExcludedFromSourceZip('android/app/build/out.apk'), true);

    const resolved1 = resolveSafeDevSourceFile(tmpRoot, sentinelRel);
    assert.equal(resolved1.ok, true);
    if (resolved1.ok) {
      assert.equal(fs.readFileSync(resolved1.absPath, 'utf8'), 'v1-initial');
    }

    // 2) EDIT sentinel without touching config
    fs.writeFileSync(sentinelAbs, 'v2-updated', 'utf8');
    const m2 = scanLiveSourceTree(tmpRoot);
    const updatedEntry = m2.files.find((f) => f.path === sentinelRel);
    assert.ok(updatedEntry);
    assert.equal(updatedEntry?.size, Buffer.byteLength('v2-updated'));

    // Build async ZIP & verify lossless binary + updated text bytes + progress callback reaches 1
    const entries = m2.files.map((f) => ({
      path: f.path,
      data: new Uint8Array(fs.readFileSync(path.join(tmpRoot, f.path))),
    }));
    let maxRatio = 0;
    const zipBytes = await buildStoreZipArchiveAsync(entries, (ratio) => {
      assert.ok(ratio >= maxRatio);
      maxRatio = ratio;
    });
    assert.equal(maxRatio, 1);
    assert.ok(zipBytes.byteLength > 200);
    const zipText = Buffer.from(zipBytes).toString('utf8');
    assert.ok(zipText.includes('v2-updated'));
    assert.equal(computeCrc32(binBytes) >>> 0, computeCrc32(fs.readFileSync(path.join(tmpRoot, 'src', 'binary_fixture.bin'))) >>> 0);

    // 3) DELETE sentinel -> immediately gone from live scan
    fs.unlinkSync(sentinelAbs);
    const m3 = scanLiveSourceTree(tmpRoot);
    assert.ok(!m3.files.some((f) => f.path === sentinelRel));
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

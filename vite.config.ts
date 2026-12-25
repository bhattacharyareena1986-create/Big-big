import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';
import {VitePWA} from 'vite-plugin-pwa';
import {transformCssForAndroid11} from './src/compat/android11CssCompat';
import {
  resolveSafeDevSourceFile,
  scanLiveSourceTree,
} from './src/dev/devSourceZipMiddleware';

function syncCharacterGlbManifest(rootDir: string): void {
  const charDir = path.resolve(rootDir, 'public', 'models', 'characters');
  if (!fs.existsSync(charDir)) return;
  const manifestPath = path.join(charDir, 'index.json');
  const existingKeys: Record<string, string | null> = {
    hero: null,
    companion_koda: null,
    squad_voss: null,
    squad_mira: null,
    squad_tariq: null,
    enemy_grunt: null,
    enemy_heavy: null,
    boss_vane: null,
  };
  let prevVersion = 1;
  let prevNote =
    'Real bundled .glb character & companion models for Throne of Immortals. Auto-fetched by scripts/fetch-real-glb-models.mjs and preserved by Vite.';
  let prevAutoFetchedHashes: Record<string, string> | undefined;

  const files = fs
    .readdirSync(charDir)
    .filter((f) => /\.(glb|gltf)$/i.test(f))
    .sort();
  const fileSet = new Set(files);

  if (fs.existsSync(manifestPath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as {
        version?: number;
        models?: Record<string, string | null>;
        note?: string;
        autoFetchedHashes?: Record<string, string>;
      };
      if (typeof parsed.version === 'number' && Number.isFinite(parsed.version)) {
        prevVersion = Math.max(1, Math.floor(parsed.version));
      }
      if (parsed.note) prevNote = parsed.note;
      if (parsed.autoFetchedHashes && typeof parsed.autoFetchedHashes === 'object') {
        prevAutoFetchedHashes = parsed.autoFetchedHashes;
      }
      // Preserve valid deduplicated mappings (such as ./models/characters/base_soldier.glb)
      if (parsed.models && typeof parsed.models === 'object') {
        for (const [k, v] of Object.entries(parsed.models)) {
          if (typeof v === 'string' && v.trim().length > 0) {
            const baseName = path.basename(v.trim());
            if (fileSet.has(baseName)) {
              existingKeys[k] = v.trim();
            }
          }
        }
      }
    } catch {
      // Regenerate clean JSON below
    }
  }

  for (const file of files) {
    const base = file.replace(/\.(glb|gltf)$/i, '').toLowerCase();
    if (base === 'base_soldier' || (base === 'koda' && fileSet.has('companion_koda.glb'))) continue;
    existingKeys[base] = `./models/characters/${file}`;
  }
  if (prevVersion < 2 && fileSet.has('base_soldier.glb')) {
    for (const slot of ['hero', 'squad_voss', 'squad_mira', 'squad_tariq', 'enemy_grunt', 'enemy_heavy', 'boss_vane']) {
      if (!existingKeys[slot]) {
        existingKeys[slot] = './models/characters/base_soldier.glb';
      }
    }
  }

  const payload: Record<string, unknown> = {
    version: prevVersion,
    note: prevNote,
  };
  if (prevAutoFetchedHashes && prevVersion < 2) {
    payload.autoFetchedHashes = prevAutoFetchedHashes;
  }
  payload.models = existingKeys;

  if (prevVersion >= 2) {
    const allSlotsPresent = [
      'hero',
      'companion_koda',
      'squad_voss',
      'squad_mira',
      'squad_tariq',
      'enemy_grunt',
      'enemy_heavy',
      'boss_vane',
    ].every((slot) => typeof existingKeys[slot] === 'string' && fileSet.has(path.basename(existingKeys[slot]!)));
    if (allSlotsPresent) return;
  }

  const nextJson = `${JSON.stringify(payload, null, 2)}\n`;
  const prevJson = fs.existsSync(manifestPath) ? fs.readFileSync(manifestPath, 'utf8') : '';
  if (prevJson !== nextJson) {
    fs.writeFileSync(manifestPath, nextJson, 'utf8');
  }
}

export default defineConfig(() => {
  const rawOtaVersion = (
    process.env.OTA_VERSION ||
    process.env.VITE_APP_VERSION ||
    process.env.VITE_APP_WEB_VERSION ||
    '1.0.0'
  )
    .trim()
    .replace(/^v(?=\d)/i, '');
  const rawGitSha = (process.env.GITHUB_SHA || process.env.VITE_APP_GIT_SHA || 'dev')
    .trim()
    .slice(0, 7) || 'dev';
  const parsedBuildNum = Number.parseInt(process.env.GITHUB_RUN_NUMBER || '0', 10);
  const buildNumber = Number.isFinite(parsedBuildNum) && parsedBuildNum >= 0 ? parsedBuildNum : 0;
  const buildTimestamp = (process.env.OTA_BUILT_AT || new Date().toISOString()).trim();
  const parsedNativeCode = Number.parseInt(process.env.APP_NATIVE_BUILD_CODE || '1', 10);
  const nativeBuildCode = Number.isFinite(parsedNativeCode) && parsedNativeCode >= 1 ? parsedNativeCode : 1;

  return {
    base: './',
    define: {
      __APP_WEB_VERSION__: JSON.stringify(rawOtaVersion),
      __APP_OTA_VERSION__: JSON.stringify(rawOtaVersion),
      __APP_GIT_SHA__: JSON.stringify(rawGitSha),
      __APP_BUILD_NUMBER__: JSON.stringify(buildNumber),
      __APP_BUILD_TIMESTAMP__: JSON.stringify(buildTimestamp),
      __APP_NATIVE_BUILD_CODE__: JSON.stringify(nativeBuildCode),
    },
    build: {
      target: 'es2020',
      cssTarget: 'chrome83',
      outDir: 'dist',
      chunkSizeWarningLimit: 950,
      rolldownOptions: {
        output: {
          codeSplitting: {
            groups: [
              {
                name: 'three-vendor',
                test: /node_modules[\\/]three([\\/]|$)/,
                priority: 30,
              },
              {
                name: 'react-vendor',
                test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/,
                priority: 25,
              },
              {
                name: 'ui-vendor',
                test: /node_modules[\\/](framer-motion|motion-|lucide-react)/,
                priority: 20,
              },
              {
                name: 'game-engine',
                test: /src[\\/]game[\\/]/,
                priority: 15,
              },
            ],
          },
        },
      },
    },
    plugins: [
      {
        name: 'auto-character-glb-manifest',
        buildStart() {
          syncCharacterGlbManifest(import.meta.dirname);
        },
        configureServer() {
          syncCharacterGlbManifest(import.meta.dirname);
        },
      },
      {
        name: 'dev-live-source-zip',
        apply: 'serve',
        configureServer(server) {
          const rootDir = import.meta.dirname;
          server.middlewares.use('/__dev_source_zip/manifest', (req, res, next) => {
            if (req.method !== 'GET') return next();
            try {
              const manifest = scanLiveSourceTree(rootDir);
              const payload = JSON.stringify(manifest);
              res.statusCode = 200;
              res.setHeader('Content-Type', 'application/json; charset=utf-8');
              res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
              res.end(payload);
            } catch (err) {
              res.statusCode = 500;
              res.setHeader('Content-Type', 'application/json; charset=utf-8');
              res.end(
                JSON.stringify({
                  error: err instanceof Error ? err.message : 'Failed to scan live workspace',
                }),
              );
            }
          });

          server.middlewares.use('/__dev_source_zip/file', (req, res, next) => {
            if (req.method !== 'GET') return next();
            try {
              const url = new URL(req.url || '/', 'http://localhost');
              const relPath = url.searchParams.get('path') || '';
              const resolved = resolveSafeDevSourceFile(rootDir, relPath);
              if (!resolved.ok) {
                res.statusCode = resolved.status;
                res.setHeader('Content-Type', 'application/json; charset=utf-8');
                res.setHeader('Cache-Control', 'no-store');
                res.end(JSON.stringify({ error: resolved.reason }));
                return;
              }
              const bytes = fs.readFileSync(resolved.absPath);
              res.statusCode = 200;
              res.setHeader('Content-Type', 'application/octet-stream');
              res.setHeader('Content-Length', String(bytes.byteLength));
              res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
              res.end(bytes);
            } catch (err) {
              res.statusCode = 500;
              res.setHeader('Content-Type', 'application/json; charset=utf-8');
              res.end(
                JSON.stringify({
                  error: err instanceof Error ? err.message : 'Failed to read workspace file',
                }),
              );
            }
          });
        },
      },
      {
        name: 'strip-dev-zip-exporter-and-dedupe-decoders',
        apply: 'build',
        enforce: 'pre',
        resolveId(source: string) {
          if (source.includes('QuickSourceZipExporter') || source.includes('zipExporterUtils')) {
            return '\0virtual:noop-dev-zip-exporter';
          }
          return null;
        },
        load(id: string) {
          if (id === '\0virtual:noop-dev-zip-exporter' || id.includes('QuickSourceZipExporter')) {
            return 'export function mountDevZipExporter() {}\nexport function shouldShowPreviewZipExporter() { return false; }\n';
          }
          return null;
        },
        transform(code: string, id: string) {
          if (id.includes('DRACOLoader.js')) {
            return code.replace(
              /new URL\(\s*'\.\.\/libs\/draco\/(?:gltf\/)?([^']+)'\s*,\s*import\.meta\.url\s*\)\.toString\(\)/g,
              "'./three/draco/$1'",
            );
          }
          if (id.includes('KTX2Loader.js')) {
            return code.replace(
              /new URL\(\s*'\.\.\/libs\/basis\/([^']+)'\s*,\s*import\.meta\.url\s*\)\.toString\(\)/g,
              "'./three/basis/$1'",
            );
          }
          return null;
        },
      },
      react(),
      tailwindcss(),
      {
        name: 'android11-css-compat',
        apply: 'build',
        enforce: 'post',
        generateBundle(_options, bundle) {
          for (const asset of Object.values(bundle)) {
            if (asset.type === 'asset' && asset.fileName.endsWith('.css')) {
              const rawCss =
                typeof asset.source === 'string'
                  ? asset.source
                  : Buffer.from(asset.source).toString('utf8');
              const { css } = transformCssForAndroid11(rawCss);
              asset.source = css;
            }
          }
        },
      },
      VitePWA({
        registerType: 'autoUpdate',
        injectRegister: false,
        includeAssets: [
          'icon.svg',
          'apple-touch-icon.png',
          'pwa-192x192.png',
          'pwa-512x512.png',
          'pwa-maskable-512x512.png',
          'assets/logo.webp',
        ],
        manifest: {
          id: '/',
          name: 'Throne of Immortals',
          short_name: 'Throne3D',
          description:
            'Cinematic 3D military survival and open-world tactical action game featuring Kaelen Voss and German Shepherd companion Koda.',
          theme_color: '#080b0e',
          background_color: '#080b0e',
          display: 'standalone',
          orientation: 'landscape',
          start_url: '/',
          scope: '/',
          icons: [
            {
              src: '/pwa-192x192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-maskable-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
        },
        workbox: {
          globPatterns: ['**/*.{js,css,html,ico,png,jpg,webp,svg,woff,woff2}'],
          maximumFileSizeToCacheInBytes: 10 * 1024 * 1024,
          runtimeCaching: [
            {
              urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'google-fonts-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'gstatic-fonts-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
          ],
        },
        devOptions: {
          enabled: true,
          type: 'module',
        },
      }),
    ],
    resolve: {
      alias: {
        '@': path.resolve(import.meta.dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});

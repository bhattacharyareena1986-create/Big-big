import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';
import {VitePWA} from 'vite-plugin-pwa';
import {transformCssForAndroid11} from './src/compat/android11CssCompat';

function syncCharacterGlbManifest(rootDir: string): void {
  const charDir = path.resolve(rootDir, 'public', 'models', 'characters');
  if (!fs.existsSync(charDir)) return;
  const manifestPath = path.join(charDir, 'index.json');
  const existingKeys: Record<string, string | null> = {
    hero: null,
    squad_voss: null,
    squad_mira: null,
    squad_tariq: null,
    enemy_grunt: null,
    enemy_heavy: null,
    boss_vane: null,
  };
  let prevNote =
    'Drop optional rigged .glb character meshes into public/models/characters/ (e.g. hero.glb, enemy_grunt.glb, boss_vane.glb). Vite auto-discovers files here during build/dev.';
  if (fs.existsSync(manifestPath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as {
        models?: Record<string, string | null>;
        note?: string;
      };
      if (parsed.note) prevNote = parsed.note;
    } catch {
      // Regenerate clean JSON below
    }
  }
  const files = fs
    .readdirSync(charDir)
    .filter((f) => /\.(glb|gltf)$/i.test(f))
    .sort();
  for (const file of files) {
    const base = file.replace(/\.(glb|gltf)$/i, '').toLowerCase();
    existingKeys[base] = `./models/characters/${file}`;
  }
  const nextJson = `${JSON.stringify(
    {
      version: 1,
      note: prevNote,
      models: existingKeys,
    },
    null,
    2,
  )}\n`;
  const prevJson = fs.existsSync(manifestPath) ? fs.readFileSync(manifestPath, 'utf8') : '';
  if (prevJson !== nextJson) {
    fs.writeFileSync(manifestPath, nextJson, 'utf8');
  }
}

export default defineConfig(() => {
  return {
    base: './',
    define: {
      __APP_WEB_VERSION__: JSON.stringify(
        process.env.VITE_APP_VERSION || process.env.VITE_APP_WEB_VERSION || '1.0.0',
      ),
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
        name: 'strip-dev-zip-exporter-and-dedupe-decoders',
        apply: 'build',
        enforce: 'pre',
        resolveId(source: string) {
          if (source.includes('QuickSourceZipExporter')) {
            return '\0virtual:noop-dev-zip-exporter';
          }
          return null;
        },
        load(id: string) {
          if (id === '\0virtual:noop-dev-zip-exporter' || id.includes('QuickSourceZipExporter')) {
            return 'export function mountDevZipExporter() {}\n';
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

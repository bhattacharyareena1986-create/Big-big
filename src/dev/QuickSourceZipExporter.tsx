import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';

const TEXT_LOADERS = import.meta.glob<string | Record<string, unknown>>(
  [
    '/src/**/*.{ts,tsx,js,jsx,mjs,cjs,css,scss,html,json,glsl,vert,frag,wgsl,svg,txt,md}',
    '/*.{json,ts,js,mjs,cjs,html,css,md,rules}',
    '/.gitignore',
    '/.github/**/*.{yml,yaml}',
    '/scripts/**/*.{js,mjs,cjs,ts,py}',
    '/functions/**/*.{ts,tsx,js,jsx,mjs,cjs,json,md}',
    '/android/app/**/*.{java,kt,xml,gradle,kts,pro,properties}',
    '/android-resources/**/*.{xml,txt}',
    '!**/node_modules/**',
    '!**/dist/**',
    '!**/dev-dist/**',
    '!**/android/app/build/**',
    '!**/android/.gradle/**',
    '!**/.aistudio/**',
    '!**/.playwright-cli/**',
  ],
  { query: '?raw', import: 'default' },
);

const BINARY_URL_LOADERS = import.meta.glob<string>(
  [
    '/src/**/*.{png,jpg,jpeg,webp,gif,ico,woff,woff2,ttf,otf,wasm,glb,gltf,bin,mp3,wav,ogg,mp4}',
    '/android-resources/**/*.{png,jpg,jpeg,webp,ico}',
    '/android/app/src/**/*.{png,webp,jpg}',
    '!**/node_modules/**',
    '!**/dist/**',
    '!**/dev-dist/**',
    '!**/android/app/build/**',
    '!**/android/.gradle/**',
    '!**/.aistudio/**',
    '!**/.playwright-cli/**',
  ],
  { query: '?url', import: 'default' },
);

// Public directory assets are served statically from `/` in Vite dev mode;
// glob keys only give Vite's discovered file list without importing `/public` modules.
const PUBLIC_ASSET_GLOB = import.meta.glob<unknown>(
  [
    '/public/**/*',
    '!**/public/assets/aistudio/**',
    '!**/.DS_Store',
  ],
  { query: '?url', import: 'default' },
);

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function computeCrc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function getDosDateTime(date = new Date()): { dosTime: number; dosDate: number } {
  const year = Math.max(1980, date.getFullYear());
  const month = date.getMonth() + 1;
  const day = date.getDate();
  const hours = date.getHours();
  const minutes = date.getMinutes();
  const seconds = Math.floor(date.getSeconds() / 2);

  const dosTime = ((hours & 0x1f) << 11) | ((minutes & 0x3f) << 5) | (seconds & 0x1f);
  const dosDate = (((year - 1980) & 0x7f) << 9) | ((month & 0x0f) << 5) | (day & 0x1f);
  return { dosTime, dosDate };
}

interface ZipEntryInput {
  path: string;
  data: Uint8Array;
}

function buildStoreZipArchive(entries: ZipEntryInput[]): Uint8Array {
  const encoder = new TextEncoder();
  const { dosTime, dosDate } = getDosDateTime();

  const localChunks: Uint8Array[] = [];
  const centralChunks: Uint8Array[] = [];
  let localOffset = 0;

  for (const entry of entries) {
    const cleanPath = entry.path.replace(/^\/+/, '');
    const nameBytes = encoder.encode(cleanPath);
    const dataBytes = entry.data;
    const crc = computeCrc32(dataBytes);
    const size = dataBytes.byteLength;

    // Local File Header (30 bytes + filename)
    const localHeader = new Uint8Array(30 + nameBytes.length);
    const lView = new DataView(localHeader.buffer);
    lView.setUint32(0, 0x04034b50, true); // signature
    lView.setUint16(4, 20, true); // version needed to extract (2.0)
    lView.setUint16(6, 0x0800, true); // bit 11 = UTF-8 filename
    lView.setUint16(8, 0, true); // compression method 0 = STORE
    lView.setUint16(10, dosTime, true);
    lView.setUint16(12, dosDate, true);
    lView.setUint32(14, crc, true);
    lView.setUint32(18, size, true);
    lView.setUint32(22, size, true);
    lView.setUint16(26, nameBytes.length, true);
    lView.setUint16(28, 0, true); // extra field length
    localHeader.set(nameBytes, 30);

    localChunks.push(localHeader, dataBytes);

    // Central Directory File Header (46 bytes + filename)
    const centralHeader = new Uint8Array(46 + nameBytes.length);
    const cView = new DataView(centralHeader.buffer);
    cView.setUint32(0, 0x02014b50, true); // signature
    cView.setUint16(4, 20, true); // version made by
    cView.setUint16(6, 20, true); // version needed
    cView.setUint16(8, 0x0800, true); // bit 11 = UTF-8
    cView.setUint16(10, 0, true); // STORE
    cView.setUint16(12, dosTime, true);
    cView.setUint16(14, dosDate, true);
    cView.setUint32(16, crc, true);
    cView.setUint32(20, size, true);
    cView.setUint32(24, size, true);
    cView.setUint16(28, nameBytes.length, true);
    cView.setUint16(30, 0, true); // extra length
    cView.setUint16(32, 0, true); // comment length
    cView.setUint16(34, 0, true); // disk number
    cView.setUint16(36, 0, true); // internal attrs
    cView.setUint32(38, 0, true); // external attrs
    cView.setUint32(42, localOffset, true);
    centralHeader.set(nameBytes, 46);

    centralChunks.push(centralHeader);
    localOffset += localHeader.byteLength + dataBytes.byteLength;
  }

  let centralSize = 0;
  for (const chunk of centralChunks) {
    centralSize += chunk.byteLength;
  }

  // End of Central Directory Record (22 bytes)
  const eocd = new Uint8Array(22);
  const eView = new DataView(eocd.buffer);
  eView.setUint32(0, 0x06054b50, true);
  eView.setUint16(4, 0, true);
  eView.setUint16(6, 0, true);
  eView.setUint16(8, entries.length, true);
  eView.setUint16(10, entries.length, true);
  eView.setUint32(12, centralSize, true);
  eView.setUint32(16, localOffset, true);
  eView.setUint16(20, 0, true);

  const totalSize = localOffset + centralSize + eocd.byteLength;
  const output = new Uint8Array(totalSize);
  let cursor = 0;
  for (const chunk of localChunks) {
    output.set(chunk, cursor);
    cursor += chunk.byteLength;
  }
  for (const chunk of centralChunks) {
    output.set(chunk, cursor);
    cursor += chunk.byteLength;
  }
  output.set(eocd, cursor);
  return output;
}

function resolveSmartZipFilename(packageJsonRaw: string | undefined): string {
  let pkgName = '';
  if (packageJsonRaw) {
    try {
      const parsed = JSON.parse(packageJsonRaw) as { name?: string };
      if (typeof parsed.name === 'string') {
        pkgName = parsed.name.trim();
      }
    } catch {
      // ignore malformed json
    }
  }

  const docTitle = (typeof document !== 'undefined' ? document.title : '') || '';
  const combined = `${pkgName} ${docTitle}`.toLowerCase();
  const isGenericPkg =
    !pkgName ||
    pkgName === 'react-example' ||
    pkgName === 'vite-react-ts' ||
    pkgName === 'react-app' ||
    pkgName === 'app';

  if (combined.includes('throne of immortals') || combined.includes('throne-of-immortals') || isGenericPkg) {
    return 'Throne-of-Immortals.zip';
  }

  const rawSource = !isGenericPkg ? pkgName : docTitle;
  const sanitized = rawSource
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);

  return `${sanitized || 'Throne-of-Immortals'}.zip`;
}

async function fetchSelfRawSource(selfCleanPath: string): Promise<string | null> {
  try {
    const res = await fetch(`/${selfCleanPath}?raw`, { cache: 'no-store' });
    if (!res.ok) return null;
    const moduleBody = await res.text();
    const match = moduleBody.match(/export\s+default\s+("(?:\\[\s\S]|[^"\\])*")\s*;?\s*(?:\/\/#[^\n]*)?$/);
    if (match) {
      return JSON.parse(match[1]) as string;
    }
  } catch {
    // ignore self fetch fallback failure
  }
  return null;
}

const QuickSourceZipExporter: React.FC = () => {
  const [busy, setBusy] = useState(false);
  const [badge, setBadge] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const handleExportZip = async () => {
    if (busy) return;
    setBusy(true);
    setBadge(null);

    try {
      const encoder = new TextEncoder();
      const entryMap = new Map<string, Uint8Array>();
      let packageJsonText: string | undefined;

      // 1. Collect all discovered text / source / config / rule files
      for (const rawPath of Object.keys(TEXT_LOADERS).sort()) {
        const loader = TEXT_LOADERS[rawPath];
        if (!loader) continue;
        try {
          const loaded = await loader();
          const text =
            typeof loaded === 'string'
              ? loaded
              : loaded !== null && typeof loaded === 'object'
                ? JSON.stringify(loaded, null, 2)
                : String(loaded ?? '');
          const cleanPath = rawPath.replace(/^\/+/, '');
          if (cleanPath === 'package.json') {
            packageJsonText = text;
          }
          entryMap.set(cleanPath, encoder.encode(text));
        } catch (err) {
          console.warn(`[QuickSourceZipExporter] Skipped unreadable file: ${rawPath}`, err);
        }
      }

      // 2. Include QuickSourceZipExporter itself (import.meta.glob skips the calling module)
      const selfPath = 'src/dev/QuickSourceZipExporter.tsx';
      if (!entryMap.has(selfPath)) {
        const selfSource = await fetchSelfRawSource(selfPath);
        if (selfSource) {
          entryMap.set(selfPath, encoder.encode(selfSource));
        }
      }

      // 3. Collect all discovered binary files outside /public/ (src/assets/*, android-resources/*.png, etc.)
      for (const rawPath of Object.keys(BINARY_URL_LOADERS).sort()) {
        const cleanPath = rawPath.replace(/^\/+/, '');
        if (entryMap.has(cleanPath)) continue;
        const loader = BINARY_URL_LOADERS[rawPath];
        if (!loader) continue;
        try {
          const assetUrl = await loader();
          const res = await fetch(assetUrl, { cache: 'no-store' });
          if (res.ok) {
            entryMap.set(cleanPath, new Uint8Array(await res.arrayBuffer()));
          }
        } catch (err) {
          console.warn(`[QuickSourceZipExporter] Skipped binary asset: ${rawPath}`, err);
        }
      }

      // 4. Collect all discovered /public/* static assets & video (served from `/` in Vite dev mode)
      for (const rawPath of Object.keys(PUBLIC_ASSET_GLOB).sort()) {
        const cleanPath = rawPath.replace(/^\/+/, '');
        if (entryMap.has(cleanPath)) continue;
        const publicUrl = `/${cleanPath.replace(/^public\//, '')}`;
        try {
          const res = await fetch(publicUrl, { cache: 'no-store' });
          if (res.ok) {
            entryMap.set(cleanPath, new Uint8Array(await res.arrayBuffer()));
          }
        } catch (err) {
          console.warn(`[QuickSourceZipExporter] Skipped public asset: ${rawPath}`, err);
        }
      }

      const entries: ZipEntryInput[] = Array.from(entryMap.entries())
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([path, data]) => ({ path, data }));

      const hasPackageJson = entryMap.has('package.json');
      const srcFilesCount = entries.filter((e) => e.path.startsWith('src/')).length;
      const zipBytes = buildStoreZipArchive(entries);

      if (!hasPackageJson || srcFilesCount < 3 || zipBytes.byteLength <= 5120) {
        const missing: string[] = [];
        if (!hasPackageJson) missing.push('package.json missing');
        if (srcFilesCount < 3) missing.push(`only ${srcFilesCount} src/ files found (need >= 3)`);
        if (zipBytes.byteLength <= 5120) missing.push(`zip size ${zipBytes.byteLength}B <= 5120B`);
        console.error('[QuickSourceZipExporter] Completeness guard failed:', missing.join('; '), entries);
        setBadge({
          kind: 'err',
          text: `⚠️ Incomplete: ${entries.length} files`,
        });
        setBusy(false);
        return;
      }

      const fileName = resolveSmartZipFilename(packageJsonText);
      const blob = new Blob([zipBytes.buffer as ArrayBuffer], { type: 'application/zip' });
      const url = URL.createObjectURL(blob);

      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = fileName;
      anchor.rel = 'noopener';
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();

      window.setTimeout(() => {
        URL.revokeObjectURL(url);
      }, 15000);

      const sizeKb = Math.max(1, Math.round(zipBytes.byteLength / 1024));
      setBadge({
        kind: 'ok',
        text: `✅ ${fileName} • ${entries.length} files • ${sizeKb} KB`,
      });
      window.setTimeout(() => {
        setBadge((prev) => (prev?.kind === 'ok' ? null : prev));
      }, 5000);
    } catch (err) {
      console.error('[QuickSourceZipExporter] Export failed:', err);
      setBadge({
        kind: 'err',
        text: '⚠️ Incomplete: 0 files',
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      data-testid="dev-quick-zip-exporter"
      className="fixed bottom-2 left-2 z-[999999] flex items-center gap-1.5 pointer-events-auto select-none"
    >
      <button
        type="button"
        data-testid="btn-dev-export-zip"
        disabled={busy}
        onClick={handleExportZip}
        title="Export clean source code ZIP (DEV only)"
        className="px-2 py-1 rounded bg-black/75 hover:bg-black/90 active:scale-95 text-[11px] font-mono font-semibold text-amber-200 border border-amber-500/40 shadow-md backdrop-blur-sm transition cursor-pointer touch-manipulation"
      >
        {busy ? '⏳ ZIP...' : '📦 ZIP'}
      </button>
      {badge && (
        <span
          data-testid="dev-zip-status-badge"
          className={`px-2 py-0.5 rounded text-[11px] font-mono font-medium border shadow backdrop-blur-sm ${
            badge.kind === 'ok'
              ? 'bg-emerald-950/90 text-emerald-200 border-emerald-500/50'
              : 'bg-rose-950/90 text-rose-200 border-rose-500/50'
          }`}
        >
          {badge.text}
        </span>
      )}
    </div>
  );
};

export function mountDevZipExporter(): void {
  if (typeof document === 'undefined') return;
  const existing = document.getElementById('dev-zip-exporter-root');
  if (existing) return;

  const container = document.createElement('div');
  container.id = 'dev-zip-exporter-root';
  document.body.appendChild(container);
  createRoot(container).render(<QuickSourceZipExporter />);
}

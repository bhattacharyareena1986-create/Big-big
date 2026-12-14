export interface PreviewZipEnv {
  isDev: boolean;
  isNativePlatform: boolean;
}

/**
 * Strictly allows the preview ZIP exporter (button + progress bar) ONLY in local/AI Studio dev preview,
 * never in production `vite build` bundles or installed Capacitor native Android/iOS APKs.
 */
export function shouldShowPreviewZipExporter(env: PreviewZipEnv): boolean {
  return env.isDev === true && env.isNativePlatform === false;
}

export function clampZipProgress(percent: number): number {
  if (!Number.isFinite(percent)) return 0;
  return Math.max(0, Math.min(100, percent));
}

export interface ZipProgressInput {
  phase: 'collecting' | 'packing';
  loadedFiles: number;
  totalFiles: number;
  loadedBytes: number;
  totalBytes: number;
  packRatio?: number;
  previousPercent?: number;
}

/**
 * Computes monotonic real progress across:
 * - Phase 1 ('collecting'): 0% -> 70% weighted primarily by bytes read (with file-count fallback)
 * - Phase 2 ('packing'): 70% -> 100% weighted by real ZIP chunk/archive assembly progress
 */
export function computeZipPhaseProgress(input: ZipProgressInput): number {
  let raw = 0;
  if (input.phase === 'collecting') {
    const byteRatio =
      input.totalBytes > 0 ? Math.min(1, Math.max(0, input.loadedBytes / input.totalBytes)) : 0;
    const fileRatio =
      input.totalFiles > 0 ? Math.min(1, Math.max(0, input.loadedFiles / input.totalFiles)) : 0;
    const ratio = input.totalBytes > 0 ? byteRatio * 0.85 + fileRatio * 0.15 : fileRatio;
    raw = ratio * 70;
  } else {
    const pack = Math.min(1, Math.max(0, input.packRatio ?? 0));
    raw = 70 + pack * 30;
  }
  const clamped = clampZipProgress(Math.round(raw));
  const prev = clampZipProgress(input.previousPercent ?? 0);
  return Math.max(prev, clamped);
}

/**
 * Formats dynamic ETA countdown from real elapsed milliseconds and current progress %.
 */
export function formatZipEta(opts: { elapsedMs: number; progressPercent: number }): string {
  const pct = clampZipProgress(opts.progressPercent);
  if (pct >= 100) return '0s — Ready!';
  if (pct < 5 || opts.elapsedMs < 120) return 'Calculating...';

  const rateMsPerPct = opts.elapsedMs / pct;
  const remainingMs = Math.max(0, rateMsPerPct * (100 - pct));
  const remainingSec = Math.max(1, Math.ceil(remainingMs / 1000));
  if (remainingSec >= 60) {
    const mins = Math.floor(remainingSec / 60);
    const secs = remainingSec % 60;
    return `~${mins}m ${secs}s left`;
  }
  return `~${remainingSec}s left`;
}

export function resolveSmartZipFilename(packageJsonRaw: string | undefined, documentTitle = ''): string {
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

  const combined = `${pkgName} ${documentTitle}`.toLowerCase();
  const isGenericPkg =
    !pkgName ||
    pkgName === 'react-example' ||
    pkgName === 'vite-react-ts' ||
    pkgName === 'react-app' ||
    pkgName === 'app';

  if (combined.includes('throne of immortals') || combined.includes('throne-of-immortals') || isGenericPkg) {
    return 'Throne-of-Immortals.zip';
  }

  const rawSource = !isGenericPkg ? pkgName : documentTitle;
  const sanitized = rawSource
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);

  return `${sanitized || 'Throne-of-Immortals'}.zip`;
}

export interface ZipEntryInput {
  path: string;
  data: Uint8Array;
}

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

export function computeCrc32(bytes: Uint8Array): number {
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

/**
 * Losslessly builds a UTF-8 STORE ZIP archive while emitting real entry-by-entry progress callbacks
 * and yielding periodically so browser progress UI + live ETA countdown animate smoothly.
 */
export async function buildStoreZipArchiveAsync(
  entries: ZipEntryInput[],
  onPackProgress?: (packRatio: number, processedCount: number, totalCount: number) => void,
): Promise<Uint8Array> {
  const encoder = new TextEncoder();
  const { dosTime, dosDate } = getDosDateTime();

  const localChunks: Uint8Array[] = [];
  const centralChunks: Uint8Array[] = [];
  let localOffset = 0;
  let processedBytes = 0;
  const totalBytes = Math.max(
    1,
    entries.reduce((sum, e) => sum + e.data.byteLength, 0),
  );
  let lastYieldAt = typeof performance !== 'undefined' ? performance.now() : Date.now();

  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    const cleanPath = entry.path.replace(/^\/+/, '');
    const nameBytes = encoder.encode(cleanPath);
    const dataBytes = entry.data;
    const crc = computeCrc32(dataBytes);
    const size = dataBytes.byteLength;

    const localHeader = new Uint8Array(30 + nameBytes.length);
    const lView = new DataView(localHeader.buffer);
    lView.setUint32(0, 0x04034b50, true);
    lView.setUint16(4, 20, true);
    lView.setUint16(6, 0x0800, true); // UTF-8 filename flag
    lView.setUint16(8, 0, true); // STORE
    lView.setUint16(10, dosTime, true);
    lView.setUint16(12, dosDate, true);
    lView.setUint32(14, crc, true);
    lView.setUint32(18, size, true);
    lView.setUint32(22, size, true);
    lView.setUint16(26, nameBytes.length, true);
    lView.setUint16(28, 0, true);
    localHeader.set(nameBytes, 30);

    localChunks.push(localHeader, dataBytes);

    const centralHeader = new Uint8Array(46 + nameBytes.length);
    const cView = new DataView(centralHeader.buffer);
    cView.setUint32(0, 0x02014b50, true);
    cView.setUint16(4, 20, true);
    cView.setUint16(6, 20, true);
    cView.setUint16(8, 0x0800, true);
    cView.setUint16(10, 0, true);
    cView.setUint16(12, dosTime, true);
    cView.setUint16(14, dosDate, true);
    cView.setUint32(16, crc, true);
    cView.setUint32(20, size, true);
    cView.setUint32(24, size, true);
    cView.setUint16(28, nameBytes.length, true);
    cView.setUint16(30, 0, true);
    cView.setUint16(32, 0, true);
    cView.setUint16(34, 0, true);
    cView.setUint16(36, 0, true);
    cView.setUint32(38, 0, true);
    cView.setUint32(42, localOffset, true);
    centralHeader.set(nameBytes, 46);

    centralChunks.push(centralHeader);
    localOffset += localHeader.byteLength + dataBytes.byteLength;
    processedBytes += size;

    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (i === entries.length - 1 || i % 10 === 0 || now - lastYieldAt >= 18) {
      const ratio = Math.min(0.95, ((i + 1) / Math.max(1, entries.length)) * 0.45 + (processedBytes / totalBytes) * 0.5);
      onPackProgress?.(ratio, i + 1, entries.length);
      lastYieldAt = now;
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
    }
  }

  let centralSize = 0;
  for (const chunk of centralChunks) {
    centralSize += chunk.byteLength;
  }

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

  onPackProgress?.(1, entries.length, entries.length);
  return output;
}

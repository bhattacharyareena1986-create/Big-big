import fs from 'node:fs';
import path from 'node:path';

export interface LiveSourceFileEntry {
  path: string;
  size: number;
}

export interface LiveSourceManifest {
  rootName: string;
  generatedAt: string;
  totalFiles: number;
  totalBytes: number;
  files: LiveSourceFileEntry[];
}

const EXCLUDED_DIR_NAMES = new Set([
  'node_modules',
  '.git',
  'dist',
  'dev-dist',
  '.vite',
  '.cache',
  'coverage',
  '.aistudio',
  '.playwright-cli',
  '.tempmediaStorage',
  '.system_generated',
  '.gradle',
]);

const EXCLUDED_FILE_NAMES = new Set([
  '.DS_Store',
  'Thumbs.db',
  'Throne-of-Immortals.zip',
]);

/**
 * Normalizes any project-relative path into POSIX forward-slash form with no leading slash.
 */
export function toPosixRelativePath(relPath: string): string {
  return relPath.replace(/\\/g, '/').replace(/^\/+/, '');
}

/**
 * Returns true when a project-relative POSIX path must be excluded from source ZIP exports
 * (build outputs, caches, VCS metadata, local secrets, logs, generated archives/artifacts).
 */
export function isExcludedFromSourceZip(relPosixPath: string): boolean {
  const clean = toPosixRelativePath(relPosixPath);
  if (!clean || clean === '.') return true;

  const segments = clean.split('/');
  const baseName = segments[segments.length - 1];

  if (EXCLUDED_FILE_NAMES.has(baseName)) return true;

  // Never include local secret .env files (strictly allow .env.example)
  if (baseName.startsWith('.env') && baseName !== '.env.example') {
    return true;
  }

  // Exclude root /build and /android/build or /android/app/build (never src/compat or nested code)
  if (segments[0] === 'build') return true;
  if (segments[0] === 'android' && segments[1] === 'build') return true;
  if (segments[0] === 'android' && segments[1] === 'app' && segments[2] === 'build') return true;

  for (let i = 0; i < segments.length - 1; i++) {
    if (EXCLUDED_DIR_NAMES.has(segments[i])) return true;
  }
  if (EXCLUDED_DIR_NAMES.has(baseName)) return true;

  if (/\.(log|apk|aab)$/i.test(baseName)) return true;
  if (/^Throne-of-Immortals.*\.zip$/i.test(baseName)) return true;

  return false;
}

/**
 * Walks the live workspace root on disk synchronously (zero stale cache) and returns all exportable files.
 */
export function scanLiveSourceTree(rootDir: string): LiveSourceManifest {
  const resolvedRoot = path.resolve(rootDir);
  const files: LiveSourceFileEntry[] = [];
  let totalBytes = 0;

  const walk = (absDir: string) => {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(absDir, { withFileTypes: true });
    } catch {
      return;
    }

    entries.sort((a, b) => a.name.localeCompare(b.name));

    for (const entry of entries) {
      if (entry.isSymbolicLink()) continue;

      const absChild = path.join(absDir, entry.name);
      const relPosix = toPosixRelativePath(path.relative(resolvedRoot, absChild));

      if (entry.isDirectory()) {
        if (EXCLUDED_DIR_NAMES.has(entry.name)) continue;
        if (relPosix === 'build' || relPosix === 'android/build' || relPosix === 'android/app/build') {
          continue;
        }
        walk(absChild);
      } else if (entry.isFile()) {
        if (isExcludedFromSourceZip(relPosix)) continue;
        try {
          const stat = fs.statSync(absChild);
          files.push({
            path: relPosix,
            size: stat.size,
          });
          totalBytes += stat.size;
        } catch {
          // Skip transient disappearing files
        }
      }
    }
  };

  walk(resolvedRoot);
  files.sort((a, b) => a.path.localeCompare(b.path));

  return {
    rootName: path.basename(resolvedRoot) || 'throne-of-immortals',
    generatedAt: new Date().toISOString(),
    totalFiles: files.length,
    totalBytes,
    files,
  };
}

/**
 * Safely resolves a client-requested relative path strictly inside rootDir.
 * Rejects empty paths, null bytes, absolute paths, `..` traversal escapes, symlinks escaping root,
 * and any excluded secret/build artifact with `null` (caller returns HTTP 403/404).
 */
export function resolveSafeDevSourceFile(
  rootDir: string,
  requestedRelPath: string,
): { ok: true; absPath: string; relPath: string } | { ok: false; status: 400 | 403 | 404; reason: string } {
  if (typeof requestedRelPath !== 'string' || !requestedRelPath.trim()) {
    return { ok: false, status: 400, reason: 'Missing file path.' };
  }
  if (requestedRelPath.includes('\0')) {
    return { ok: false, status: 403, reason: 'Invalid null byte in path.' };
  }
  if (path.isAbsolute(requestedRelPath) || /^[a-zA-Z]:/.test(requestedRelPath)) {
    return { ok: false, status: 403, reason: 'Absolute paths are forbidden.' };
  }

  const normalizedRel = toPosixRelativePath(requestedRelPath);
  const segments = normalizedRel.split('/');
  if (segments.some((seg) => seg === '..' || seg === '.')) {
    return { ok: false, status: 403, reason: 'Path traversal is forbidden.' };
  }

  const resolvedRoot = path.resolve(rootDir);
  const candidateAbs = path.resolve(resolvedRoot, normalizedRel);
  const rootPrefix = resolvedRoot.endsWith(path.sep) ? resolvedRoot : `${resolvedRoot}${path.sep}`;

  if (!candidateAbs.startsWith(rootPrefix)) {
    return { ok: false, status: 403, reason: 'Resolved path escapes workspace root.' };
  }

  if (isExcludedFromSourceZip(normalizedRel)) {
    return { ok: false, status: 403, reason: 'Access to excluded or secret file is forbidden.' };
  }

  if (!fs.existsSync(candidateAbs)) {
    return { ok: false, status: 404, reason: 'File not found on disk.' };
  }

  try {
    const lstat = fs.lstatSync(candidateAbs);
    if (lstat.isSymbolicLink() || !lstat.isFile()) {
      return { ok: false, status: 403, reason: 'Only regular workspace files can be read.' };
    }
    const realRoot = fs.realpathSync(resolvedRoot);
    const realTarget = fs.realpathSync(candidateAbs);
    const realPrefix = realRoot.endsWith(path.sep) ? realRoot : `${realRoot}${path.sep}`;
    if (!realTarget.startsWith(realPrefix)) {
      return { ok: false, status: 403, reason: 'Symlink target escapes workspace root.' };
    }
  } catch {
    return { ok: false, status: 404, reason: 'Unable to stat workspace file.' };
  }

  return { ok: true, absPath: candidateAbs, relPath: normalizedRel };
}

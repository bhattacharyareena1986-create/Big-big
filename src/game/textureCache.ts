import * as THREE from 'three';

export interface TextureCacheEntryMetadata {
  key: string;
  semanticType: string;
  width: number;
  height: number;
  colorSpace: string;
  anisotropy: number;
  wrapS: THREE.Wrapping;
  wrapT: THREE.Wrapping;
  refCount: number;
  createdAtMs: number;
}

export interface TextureCacheStats {
  entries: number;
  hits: number;
  misses: number;
  totalRefCount: number;
  disposedCount: number;
}

export interface TextureCacheDiagnostics extends TextureCacheStats {
  items: TextureCacheEntryMetadata[];
}

interface InternalCacheEntry {
  texture: THREE.Texture;
  semanticType: string;
  refCount: number;
  createdAtMs: number;
  disposed: boolean;
}

const sharedTextureCache = new Map<string, InternalCacheEntry>();
let textureCacheHits = 0;
let textureCacheMisses = 0;
let textureCacheDisposed = 0;

function extractImageDimensions(tex: THREE.Texture): { width: number; height: number } {
  const img = tex.image as { width?: number; height?: number } | undefined;
  return {
    width: typeof img?.width === 'number' ? img.width : 0,
    height: typeof img?.height === 'number' ? img.height : 0,
  };
}

function inferSemanticType(key: string): string {
  const colonIdx = key.indexOf(':');
  return colonIdx > 0 ? key.slice(0, colonIdx) : 'procedural';
}

/**
 * Acquires a shared texture from the centralized TextureCache, incrementing its
 * reference count. Prevents duplicate CanvasTexture generation across subsystems
 * and guarantees safe ownership when multiple materials share one texture.
 */
export function acquireCachedCanvasTexture<T extends THREE.Texture = THREE.CanvasTexture>(
  key: string,
  builder: () => T,
  semanticType?: string,
): T {
  const existing = sharedTextureCache.get(key);
  if (existing && !existing.disposed) {
    textureCacheHits += 1;
    existing.refCount += 1;
    return existing.texture as T;
  }
  textureCacheMisses += 1;
  const created = builder();
  sharedTextureCache.set(key, {
    texture: created,
    semanticType: semanticType ?? inferSemanticType(key),
    refCount: 1,
    createdAtMs: Date.now(),
    disposed: false,
  });
  return created;
}

/**
 * Releases a consumer's reference to a cached texture. Disposes the underlying
 * GPU texture ONLY when its reference count drops to 0 and `disposeOnZero` is true,
 * preventing premature disposal while other materials still reference it.
 */
export function releaseCachedCanvasTexture(key: string, disposeOnZero = false): boolean {
  const entry = sharedTextureCache.get(key);
  if (!entry || entry.disposed) return false;
  entry.refCount = Math.max(0, entry.refCount - 1);
  if (entry.refCount === 0 && disposeOnZero) {
    entry.disposed = true;
    try {
      entry.texture.dispose();
    } catch {
      // Safe double-dispose guard
    }
    sharedTextureCache.delete(key);
    textureCacheDisposed += 1;
    return true;
  }
  return false;
}

/**
 * Centralized shared TextureCache accessor (backwards-compatible alias for acquireCachedCanvasTexture).
 */
export function getCachedCanvasTexture<T extends THREE.Texture = THREE.CanvasTexture>(
  key: string,
  builder: () => T,
  semanticType?: string,
): T {
  return acquireCachedCanvasTexture(key, builder, semanticType);
}

export function getCachedTextureRefCount(key: string): number {
  return sharedTextureCache.get(key)?.refCount ?? 0;
}

export function recordTextureCacheHit(): void {
  textureCacheHits += 1;
}

export function recordTextureCacheMiss(): void {
  textureCacheMisses += 1;
}

export function getTextureCacheStats(): TextureCacheStats {
  let totalRefCount = 0;
  for (const entry of sharedTextureCache.values()) {
    totalRefCount += entry.refCount;
  }
  return {
    entries: sharedTextureCache.size,
    hits: textureCacheHits,
    misses: textureCacheMisses,
    totalRefCount,
    disposedCount: textureCacheDisposed,
  };
}

export function getTextureCacheDiagnostics(): TextureCacheDiagnostics {
  const items: TextureCacheEntryMetadata[] = [];
  for (const [key, entry] of sharedTextureCache.entries()) {
    const { width, height } = extractImageDimensions(entry.texture);
    items.push({
      key,
      semanticType: entry.semanticType,
      width,
      height,
      colorSpace: String(entry.texture.colorSpace ?? ''),
      anisotropy: entry.texture.anisotropy,
      wrapS: entry.texture.wrapS,
      wrapT: entry.texture.wrapT,
      refCount: entry.refCount,
      createdAtMs: entry.createdAtMs,
    });
  }
  return {
    ...getTextureCacheStats(),
    items,
  };
}

export function clearTextureCache(disposeTextures = false): void {
  if (disposeTextures) {
    for (const entry of sharedTextureCache.values()) {
      if (!entry.disposed) {
        entry.disposed = true;
        try {
          entry.texture.dispose();
        } catch {
          // Safe shutdown guard
        }
        textureCacheDisposed += 1;
      }
    }
  }
  sharedTextureCache.clear();
  textureCacheHits = 0;
  textureCacheMisses = 0;
  if (!disposeTextures) {
    textureCacheDisposed = 0;
  }
}

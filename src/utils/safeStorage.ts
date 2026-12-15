/**
 * Non-blocking storage persistence & fast deep-clone utilities for Android WebView.
 *
 * Debounces rapid consecutive writes (250ms) and schedules `localStorage.setItem` /
 * `JSON.stringify` inside `requestIdleCallback` (falling back to `setTimeout(..., 0)`)
 * so tapping buttons, sliders, settings, or save slots never blocks the input frame.
 * Flushes reliably on pagehide, beforeunload, and hidden visibility transitions.
 */

type PendingWrite =
  | { kind: 'raw'; value: string }
  | { kind: 'json'; value: unknown };

const STORAGE_DEBOUNCE_MS = 250;

const pendingWrites = new Map<string, PendingWrite>();
let debounceTimerId: number | null = null;
let scheduledHandle: number | null = null;
let scheduledViaIdle = false;
let lifecycleFlushBound = false;

function hasWindow(): boolean {
  return typeof window !== 'undefined';
}

function hasLocalStorage(): boolean {
  return typeof localStorage !== 'undefined';
}

function commitSingleWrite(key: string, entry: PendingWrite): void {
  if (!hasLocalStorage()) return;
  try {
    const serialized = entry.kind === 'raw' ? entry.value : JSON.stringify(entry.value);
    localStorage.setItem(key, serialized);
  } catch {
    // Ignore storage quota / private mode errors safely
  }
}

export function flushPendingStorageWrites(): void {
  if (debounceTimerId !== null && hasWindow()) {
    window.clearTimeout(debounceTimerId);
    debounceTimerId = null;
  }
  if (scheduledHandle !== null && hasWindow()) {
    const win = window as Window & { cancelIdleCallback?: (id: number) => void };
    if (scheduledViaIdle && typeof win.cancelIdleCallback === 'function') {
      win.cancelIdleCallback(scheduledHandle);
    } else {
      window.clearTimeout(scheduledHandle);
    }
    scheduledHandle = null;
    scheduledViaIdle = false;
  }

  if (pendingWrites.size === 0) return;
  const entries = Array.from(pendingWrites.entries());
  pendingWrites.clear();
  for (const [key, entry] of entries) {
    commitSingleWrite(key, entry);
  }
}

function bindLifecycleFlushOnce(): void {
  if (lifecycleFlushBound || !hasWindow()) return;
  lifecycleFlushBound = true;
  const onFlush = () => {
    flushPendingStorageWrites();
  };
  window.addEventListener('pagehide', onFlush);
  window.addEventListener('beforeunload', onFlush);
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        flushPendingStorageWrites();
      }
    });
  }
}

function scheduleIdleCommit(): void {
  if (scheduledHandle !== null) return;
  if (!hasWindow()) {
    flushPendingStorageWrites();
    return;
  }

  const win = window as Window & {
    requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
  };
  if (typeof win.requestIdleCallback === 'function') {
    scheduledViaIdle = true;
    scheduledHandle = win.requestIdleCallback(
      () => {
        scheduledHandle = null;
        scheduledViaIdle = false;
        flushPendingStorageWrites();
      },
      { timeout: 600 },
    );
  } else {
    scheduledViaIdle = false;
    scheduledHandle = window.setTimeout(() => {
      scheduledHandle = null;
      scheduledViaIdle = false;
      flushPendingStorageWrites();
    }, 0);
  }
}

function scheduleDrain(): void {
  bindLifecycleFlushOnce();

  if (!hasWindow()) {
    flushPendingStorageWrites();
    return;
  }

  if (debounceTimerId !== null) {
    window.clearTimeout(debounceTimerId);
  }
  debounceTimerId = window.setTimeout(() => {
    debounceTimerId = null;
    scheduleIdleCommit();
  }, STORAGE_DEBOUNCE_MS);
}

/**
 * Queue a raw string write to `localStorage` without blocking the current input frame.
 */
export function scheduleIdleStorageSet(key: string, value: string): void {
  pendingWrites.set(key, { kind: 'raw', value });
  scheduleDrain();
}

/**
 * Queue an object write to `localStorage`; `JSON.stringify` runs in the debounced idle callback
 * rather than on the user's touch/click event frame.
 */
export function scheduleIdleStorageJson(key: string, value: unknown): void {
  pendingWrites.set(key, { kind: 'json', value });
  scheduleDrain();
}

/**
 * Remove a key immediately (and discard any queued write for the same key).
 */
export function safeStorageRemove(key: string): void {
  pendingWrites.delete(key);
  if (!hasLocalStorage()) return;
  try {
    localStorage.removeItem(key);
  } catch {
    // Ignore storage errors
  }
}

/**
 * Fast structured deep-clone that avoids `JSON.parse(JSON.stringify(...))` overhead
 * on modern WebViews while maintaining full compatibility with older runtimes.
 */
export function safeDeepClone<T>(value: T): T {
  if (value === null || typeof value !== 'object') {
    return value;
  }
  if (typeof structuredClone === 'function') {
    try {
      return structuredClone(value);
    } catch {
      // Fallback for objects containing non-cloneable prototypes
    }
  }
  return JSON.parse(JSON.stringify(value)) as T;
}

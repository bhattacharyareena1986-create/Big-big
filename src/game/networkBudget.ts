/**
 * Zero-Freeze Network Traffic Shaper & Budget Queue for Throne of Immortals.
 *
 * Enforces:
 * - Global concurrency cap (MAX_CONCURRENT_NETWORK_REQUESTS = 2)
 * - Strict AbortController timeouts (DEFAULT_NETWORK_TIMEOUT_MS <= 6000ms)
 * - Bounded exponential backoff on transient failures
 * - Deferred non-essential startup tasks (never stalls initial 3D boot or first frame)
 * - Active gameplay polling gate (stops background chatter during live 3D play)
 * - Safe CacheStorage read/write helper with graceful fallback when unavailable
 */

export const MAX_CONCURRENT_NETWORK_REQUESTS = 2;
export const DEFAULT_NETWORK_TIMEOUT_MS = 6000;
export const MAX_NETWORK_TIMEOUT_MS = 6000;
export const MAX_RETRY_ATTEMPTS = 2;
export const BASE_BACKOFF_MS = 350;

export type NetworkRequestPriority = 'critical' | 'normal' | 'background';

export interface BudgetedFetchOptions {
  timeoutMs?: number;
  retries?: number;
  priority?: NetworkRequestPriority;
  bypassGameplayGate?: boolean;
  cacheName?: string;
  signal?: AbortSignal;
}

export interface NetworkBudgetSnapshot {
  activeCount: number;
  queuedCount: number;
  deferredTaskCount: number;
  gameplayActive: boolean;
  pollingAllowed: boolean;
  totalCompleted: number;
  totalFailed: number;
  totalAborted: number;
}

interface QueuedTask {
  priority: number;
  seq: number;
  cancelled: boolean;
  run: () => void;
  cancel: () => void;
}

const PRIORITY_RANK: Record<NetworkRequestPriority, number> = {
  critical: 0,
  normal: 1,
  background: 2,
};

function clampTimeoutMs(timeoutMs: number | undefined): number {
  if (typeof timeoutMs !== 'number' || !Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    return DEFAULT_NETWORK_TIMEOUT_MS;
  }
  return Math.max(250, Math.min(MAX_NETWORK_TIMEOUT_MS, Math.round(timeoutMs)));
}

function isAbortError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const name = (err as { name?: unknown }).name;
  return name === 'AbortError';
}

function waitMs(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise<void>((resolve, reject) => {
    if (signal?.aborted) {
      const abortErr = new Error('Network backoff aborted');
      abortErr.name = 'AbortError';
      reject(abortErr);
      return;
    }
    let timer: ReturnType<typeof setTimeout>;
    const onAbort = () => {
      globalThis.clearTimeout(timer);
      if (signal) {
        signal.removeEventListener('abort', onAbort);
      }
      const abortErr = new Error('Network backoff aborted');
      abortErr.name = 'AbortError';
      reject(abortErr);
    };
    timer = globalThis.setTimeout(() => {
      if (signal) {
        signal.removeEventListener('abort', onAbort);
      }
      resolve();
    }, ms);
    if (signal) {
      signal.addEventListener('abort', onAbort, { once: true });
    }
  });
}

export class NetworkBudgetQueue {
  private readonly maxConcurrent: number;
  private activeCount = 0;
  private queue: QueuedTask[] = [];
  private seqCounter = 0;
  private gameplayActive = false;
  private deferredTasks: Array<() => void> = [];
  private deferredFlushTimer: ReturnType<typeof setTimeout> | null = null;
  private inFlightControllers = new Set<AbortController>();
  private totalCompleted = 0;
  private totalFailed = 0;
  private totalAborted = 0;
  private disposed = false;

  constructor(maxConcurrent = MAX_CONCURRENT_NETWORK_REQUESTS) {
    this.maxConcurrent = Math.max(1, Math.min(MAX_CONCURRENT_NETWORK_REQUESTS, Math.floor(maxConcurrent)));
  }

  public setGameplayActive(active: boolean): void {
    this.gameplayActive = Boolean(active);
    if (!this.gameplayActive && !this.disposed) {
      this.pump();
    }
  }

  public isGameplayActive(): boolean {
    return this.gameplayActive;
  }

  public isGameplayPollingAllowed(): boolean {
    return !this.gameplayActive && !this.disposed;
  }

  public getSnapshot(): NetworkBudgetSnapshot {
    return {
      activeCount: this.activeCount,
      queuedCount: this.queue.length,
      deferredTaskCount: this.deferredTasks.length,
      gameplayActive: this.gameplayActive,
      pollingAllowed: this.isGameplayPollingAllowed(),
      totalCompleted: this.totalCompleted,
      totalFailed: this.totalFailed,
      totalAborted: this.totalAborted,
    };
  }

  /**
   * Queues a non-essential startup task so first-frame 3D rendering never stalls.
   * Tasks drain sequentially after a brief idle yield.
   */
  public deferNonEssentialStartupTask(task: () => void, delayMs = 180): void {
    if (this.disposed || typeof task !== 'function') return;
    this.deferredTasks.push(task);
    if (this.deferredFlushTimer !== null) return;
    const clampedDelay = Math.max(0, Math.min(5000, Math.round(delayMs)));
    this.deferredFlushTimer = globalThis.setTimeout(() => {
      this.deferredFlushTimer = null;
      this.flushNextDeferredTask();
    }, clampedDelay);
  }

  private flushNextDeferredTask(): void {
    if (this.disposed || this.deferredTasks.length === 0) return;
    const next = this.deferredTasks.shift();
    if (next) {
      try {
        next();
      } catch {
        // Non-essential startup work must never crash boot
      }
    }
    if (this.deferredTasks.length > 0 && !this.disposed) {
      this.deferredFlushTimer = globalThis.setTimeout(() => {
        this.deferredFlushTimer = null;
        this.flushNextDeferredTask();
      }, 60);
    }
  }

  public schedule<T>(
    executor: (signal: AbortSignal) => Promise<T>,
    options: BudgetedFetchOptions = {},
  ): Promise<T> {
    if (this.disposed) {
      const err = new Error('NetworkBudgetQueue disposed');
      err.name = 'AbortError';
      return Promise.reject(err);
    }

    const priority = options.priority ?? 'normal';
    if (
      priority === 'background' &&
      !options.bypassGameplayGate &&
      this.gameplayActive
    ) {
      this.totalAborted += 1;
      const err = new Error('Background polling paused during active gameplay');
      err.name = 'AbortError';
      return Promise.reject(err);
    }

    const timeoutMs = clampTimeoutMs(options.timeoutMs);
    const retries = Math.max(
      0,
      Math.min(MAX_RETRY_ATTEMPTS, Math.floor(options.retries ?? 0)),
    );

    return new Promise<T>((resolve, reject) => {
      const task: QueuedTask = {
        priority: PRIORITY_RANK[priority],
        seq: this.seqCounter++,
        cancelled: false,
        cancel: () => {
          if (task.cancelled) return;
          task.cancelled = true;
          this.totalAborted += 1;
          const err = new Error('Queued network request cancelled');
          err.name = 'AbortError';
          reject(err);
        },
        run: () => {
          if (task.cancelled || this.disposed) {
            this.activeCount = Math.max(0, this.activeCount - 1);
            this.pump();
            return;
          }

          void this.executeWithRetries(executor, timeoutMs, retries, options.signal)
            .then((result) => {
              this.totalCompleted += 1;
              resolve(result);
            })
            .catch((err) => {
              if (isAbortError(err)) {
                this.totalAborted += 1;
              } else {
                this.totalFailed += 1;
              }
              reject(err);
            })
            .finally(() => {
              this.activeCount = Math.max(0, this.activeCount - 1);
              this.pump();
            });
        },
      };

      if (options.signal) {
        if (options.signal.aborted) {
          task.cancel();
          return;
        }
        options.signal.addEventListener(
          'abort',
          () => {
            if (!task.cancelled) {
              const idx = this.queue.indexOf(task);
              if (idx >= 0) {
                this.queue.splice(idx, 1);
                task.cancel();
              }
            }
          },
          { once: true },
        );
      }

      this.queue.push(task);
      this.queue.sort((a, b) => a.priority - b.priority || a.seq - b.seq);
      this.pump();
    });
  }

  private pump(): void {
    while (!this.disposed && this.activeCount < this.maxConcurrent && this.queue.length > 0) {
      const next = this.queue.shift();
      if (!next || next.cancelled) continue;
      this.activeCount += 1;
      next.run();
    }
  }

  private async executeWithRetries<T>(
    executor: (signal: AbortSignal) => Promise<T>,
    timeoutMs: number,
    maxRetries: number,
    externalSignal?: AbortSignal,
  ): Promise<T> {
    let lastError: unknown;
    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      if (this.disposed || externalSignal?.aborted) {
        const abortErr = new Error('Network request aborted');
        abortErr.name = 'AbortError';
        throw abortErr;
      }

      const controller = new AbortController();
      this.inFlightControllers.add(controller);

      const onExternalAbort = () => controller.abort();
      if (externalSignal) {
        externalSignal.addEventListener('abort', onExternalAbort, { once: true });
      }

      const timer = globalThis.setTimeout(() => {
        controller.abort();
      }, timeoutMs);

      try {
        const value = await executor(controller.signal);
        return value;
      } catch (err) {
        lastError = err;
        const canRetry =
          attempt < maxRetries &&
          !this.disposed &&
          !externalSignal?.aborted &&
          (!isAbortError(err) || controller.signal.aborted);
        if (!canRetry) {
          throw err;
        }
        const backoffDelay = BASE_BACKOFF_MS * Math.pow(2, attempt);
        await waitMs(backoffDelay, externalSignal);
      } finally {
        globalThis.clearTimeout(timer);
        if (externalSignal) {
          externalSignal.removeEventListener('abort', onExternalAbort);
        }
        this.inFlightControllers.delete(controller);
      }
    }
    throw lastError instanceof Error ? lastError : new Error('Network request failed');
  }

  public async fetch(
    input: RequestInfo | URL,
    init: RequestInit = {},
    options: BudgetedFetchOptions = {},
  ): Promise<Response> {
    const cacheKey = options.cacheName;
    const isGet = (init.method ?? 'GET').toUpperCase() === 'GET';
    const requestUrl = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;

    const response = await this.schedule(
      (signal) =>
        globalThis.fetch(input, {
          ...init,
          signal,
        }),
      {
        ...options,
        signal: options.signal ?? init.signal ?? undefined,
      },
    );

    if (cacheKey && isGet && response.ok && typeof caches !== 'undefined') {
      try {
        const cache = await caches.open(cacheKey);
        await cache.put(requestUrl, response.clone());
      } catch {
        // CacheStorage is optional in private WebViews or non-HTTPS test runners
      }
    }
    return response;
  }

  public async readCachedResponse(cacheName: string, url: string): Promise<Response | null> {
    if (typeof caches === 'undefined') return null;
    try {
      const cache = await caches.open(cacheName);
      const match = await cache.match(url);
      return match ?? null;
    } catch {
      return null;
    }
  }

  public abortAll(): void {
    for (const controller of this.inFlightControllers) {
      try {
        controller.abort();
      } catch {
        // Ignore already-aborted controller
      }
    }
    this.inFlightControllers.clear();
    const pending = this.queue.splice(0, this.queue.length);
    for (const task of pending) {
      task.cancel();
    }
  }

  public dispose(): void {
    this.disposed = true;
    if (this.deferredFlushTimer !== null) {
      globalThis.clearTimeout(this.deferredFlushTimer);
      this.deferredFlushTimer = null;
    }
    this.deferredTasks.length = 0;
    this.abortAll();
  }
}

export const sharedNetworkBudget = new NetworkBudgetQueue(MAX_CONCURRENT_NETWORK_REQUESTS);

export function deferNonEssentialStartupTask(task: () => void, delayMs = 180): void {
  sharedNetworkBudget.deferNonEssentialStartupTask(task, delayMs);
}

export function isGameplayPollingAllowed(): boolean {
  return sharedNetworkBudget.isGameplayPollingAllowed();
}

export function setNetworkGameplayActive(active: boolean): void {
  sharedNetworkBudget.setGameplayActive(active);
}

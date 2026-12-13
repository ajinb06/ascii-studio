/**
 * Keeps file-loading results in order.
 *
 * Every file selection calls `begin()` and receives a request ID. A result is
 * only applied while its ID is the newest one. A newer selection, a clear or a
 * disposal makes older requests stale.
 */
export interface RequestGuard {
  /** Marks a new request as the latest one and returns its ID. */
  begin(): number;
  /** Makes every pending request stale. */
  invalidate(): void;
  /** True when this request is still the latest one and the guard is alive. */
  isCurrent(requestId: number): boolean;
  /** Makes every pending request stale and stops later requests. */
  dispose(): void;
  /**
   * Allows requests again after a disposal. React StrictMode runs effect
   * cleanup and then the effect again on mount, so the guard must revive.
   */
  resume(): void;
}

export function createRequestGuard(): RequestGuard {
  let latestId = 0;
  let disposed = false;

  return {
    begin() {
      latestId += 1;
      return latestId;
    },
    invalidate() {
      latestId += 1;
    },
    isCurrent(requestId) {
      return !disposed && requestId === latestId;
    },
    dispose() {
      disposed = true;
      latestId += 1;
    },
    resume() {
      disposed = false;
      latestId += 1;
    },
  };
}

export type GuardedLoadOutcome = 'applied' | 'stale';

export interface GuardedLoadOptions<T> {
  guard: RequestGuard;
  load: () => Promise<T>;
  onSuccess: (value: T) => void;
  onError: (message: string) => void;
  describeError: (error: unknown) => string;
  /** Releases a late result that is no longer wanted, such as a decoded file. */
  onDiscard?: (value: T) => void;
}

/**
 * Runs one guarded load. Only the latest request can report success or failure.
 * A late success is handed to `onDiscard` so its resources can be released.
 */
export async function runGuardedLoad<T>({
  guard,
  load,
  onSuccess,
  onError,
  describeError,
  onDiscard,
}: GuardedLoadOptions<T>): Promise<GuardedLoadOutcome> {
  const requestId = guard.begin();

  try {
    const value = await load();
    if (!guard.isCurrent(requestId)) {
      onDiscard?.(value);
      return 'stale';
    }
    onSuccess(value);
    return 'applied';
  } catch (error) {
    if (!guard.isCurrent(requestId)) return 'stale';
    onError(describeError(error));
    return 'applied';
  }
}

import { useEffect, useRef } from 'react';
import { createRequestGuard, RequestGuard } from '../engine/loadRequestGuard';

/**
 * Gives one workspace a stable request guard.
 * Disposal on unmount makes late file loads stale, so they cannot set state.
 */
export function useRequestGuard(): RequestGuard {
  const guardRef = useRef<RequestGuard | null>(null);

  if (guardRef.current === null) {
    guardRef.current = createRequestGuard();
  }

  const guard = guardRef.current;

  useEffect(() => {
    guard.resume();
    return () => {
      guard.dispose();
    };
  }, [guard]);

  return guard;
}

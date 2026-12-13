export interface AnimationTiming {
  startTimeMs: number;
  delayMs: number;
}

export interface PlaybackStepInput {
  elapsedMs: number;
  frameIndex: number;
  timings: AnimationTiming[];
  deltaMs: number;
  loop: boolean;
}

export interface PlaybackStepResult {
  elapsedMs: number;
  frameIndex: number;
  ended: boolean;
}

/**
 * Builds an equally spaced timeline, one entry per frame.
 */
export function buildUniformTimings(
  frameCount: number,
  delayMs: number,
): AnimationTiming[] {
  const safeCount = Math.max(0, Math.floor(frameCount));
  const safeDelay = Math.max(0, delayMs);
  return Array.from({ length: safeCount }, (_, index) => ({
    startTimeMs: index * safeDelay,
    delayMs: safeDelay,
  }));
}

export function getAnimationDuration(timings: AnimationTiming[]): number {
  if (timings.length === 0) return 0;
  const last = timings[timings.length - 1];
  return last.startTimeMs + last.delayMs;
}

/**
 * Returns the frame that is visible at a point in time. Times outside the
 * timeline are clamped to the first or last frame.
 */
export function frameIndexAtTime(
  timings: AnimationTiming[],
  elapsedMs: number,
): number {
  if (timings.length === 0) return 0;

  let index = 0;
  for (let next = 1; next < timings.length; next += 1) {
    if (elapsedMs < timings[next].startTimeMs) break;
    index = next;
  }
  return index;
}

/**
 * Advances playback by one time delta. Handles loop wrapping and the
 * stop-at-the-end behaviour used by both animation players.
 */
export function stepPlayback({
  elapsedMs,
  frameIndex,
  timings,
  deltaMs,
  loop,
}: PlaybackStepInput): PlaybackStepResult {
  if (timings.length === 0) {
    return { elapsedMs: 0, frameIndex: 0, ended: true };
  }

  const totalDuration = getAnimationDuration(timings);
  if (totalDuration <= 0) {
    return { elapsedMs: 0, frameIndex: timings.length - 1, ended: true };
  }

  let elapsed = Math.max(0, elapsedMs) + Math.max(0, deltaMs);
  const clampedIndex = Math.max(0, Math.min(timings.length - 1, frameIndex));

  if (elapsed >= totalDuration) {
    if (loop) {
      elapsed %= totalDuration;
      return {
        elapsedMs: elapsed,
        frameIndex: frameIndexAtTime(timings, elapsed),
        ended: false,
      };
    }
    return {
      elapsedMs: totalDuration,
      frameIndex: timings.length - 1,
      ended: true,
    };
  }

  return {
    elapsedMs: elapsed,
    frameIndex: Math.max(clampedIndex, frameIndexAtTime(timings, elapsed)),
    ended: false,
  };
}

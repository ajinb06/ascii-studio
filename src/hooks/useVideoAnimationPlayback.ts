import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  buildUniformTimings,
  getAnimationDuration,
  stepPlayback,
} from '../engine/animationTimeline';
import { paintAsciiFrame } from '../engine/asciiPainter';
import { AsciiAnimationData } from '../types/animation';
import { PlaybackSpeed } from '../types/ascii';

interface UseVideoAnimationPlaybackOptions {
  animation: AsciiAnimationData | null;
  isActive: boolean;
  preElementRef: React.RefObject<HTMLPreElement>;
}

export interface VideoAnimationPlaybackState {
  isPlaying: boolean;
  currentFrame: number;
  totalFrames: number;
  elapsedMs: number;
  totalDurationMs: number;
  playbackSpeed: PlaybackSpeed;
  loop: boolean;
  togglePlayPause: () => void;
  restart: () => void;
  seekToFrame: (frameIndex: number) => void;
  setSpeed: (speed: PlaybackSpeed) => void;
  toggleLoop: () => void;
}

/**
 * Playback for generated video ASCII animations. Painting is imperative, so
 * no React render happens for every frame.
 */
export function useVideoAnimationPlayback({
  animation,
  isActive,
  preElementRef,
}: UseVideoAnimationPlaybackOptions): VideoAnimationPlaybackState {
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentFrame, setCurrentFrame] = useState(0);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [playbackSpeed, setPlaybackSpeed] = useState<PlaybackSpeed>(1);
  const [loop, setLoop] = useState(true);

  const frames = animation?.frames ?? null;
  const timings = useMemo(
    () =>
      animation
        ? buildUniformTimings(animation.frames.length, animation.frameDelayMs)
        : [],
    [animation],
  );

  const indexRef = useRef(0);
  const elapsedRef = useRef(0);
  const playingRef = useRef(false);
  const speedRef = useRef<PlaybackSpeed>(playbackSpeed);
  const loopRef = useRef(loop);
  const rafIdRef = useRef<number | null>(null);
  const lastTickRef = useRef(0);
  const lastUiSyncRef = useRef(0);
  const timingsRef = useRef(timings);
  const framesRef = useRef(frames);
  // Frames are painted with the colour mode they were generated with, so a
  // settings change cannot blank or recolour them before regeneration.
  const colorModeRef = useRef(animation?.settings.colorMode ?? 'green-phosphor');

  timingsRef.current = timings;
  framesRef.current = frames;
  colorModeRef.current = animation?.settings.colorMode ?? 'green-phosphor';
  speedRef.current = playbackSpeed;
  loopRef.current = loop;

  const stopLoop = useCallback(() => {
    if (rafIdRef.current !== null) {
      cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }
  }, []);

  const paintIndex = useCallback(
    (frameIndex: number) => {
      const currentFrames = framesRef.current;
      const preElement = preElementRef.current;
      if (!currentFrames || currentFrames.length === 0 || !preElement) return;
      const index = Math.max(0, Math.min(currentFrames.length - 1, frameIndex));
      paintAsciiFrame(preElement, currentFrames[index], colorModeRef.current);
    },
    [preElementRef],
  );

  const startLoop = useCallback(() => {
    if (rafIdRef.current !== null) return;
    if (timingsRef.current.length === 0) return;

    playingRef.current = true;
    setIsPlaying(true);
    lastTickRef.current = performance.now();
    lastUiSyncRef.current = performance.now();

    const tick = (now: number) => {
      rafIdRef.current = null;
      if (!playingRef.current) return;

      const deltaMs =
        Math.max(0, Math.min(250, now - lastTickRef.current)) * speedRef.current;
      lastTickRef.current = now;

      const result = stepPlayback({
        elapsedMs: elapsedRef.current,
        frameIndex: indexRef.current,
        timings: timingsRef.current,
        deltaMs,
        loop: loopRef.current,
      });

      elapsedRef.current = result.elapsedMs;

      if (result.frameIndex !== indexRef.current) {
        indexRef.current = result.frameIndex;
        paintIndex(result.frameIndex);
        setCurrentFrame(result.frameIndex);
      }

      if (result.ended) {
        playingRef.current = false;
        setIsPlaying(false);
        setElapsedMs(result.elapsedMs);
        return;
      }

      if (now - lastUiSyncRef.current >= 100) {
        lastUiSyncRef.current = now;
        setElapsedMs(result.elapsedMs);
      }

      rafIdRef.current = requestAnimationFrame(tick);
    };

    rafIdRef.current = requestAnimationFrame(tick);
  }, [paintIndex]);

  const pause = useCallback(() => {
    stopLoop();
    playingRef.current = false;
    setIsPlaying(false);
  }, [stopLoop]);

  // Reset to frame 0 whenever a new animation is generated.
  useEffect(() => {
    stopLoop();
    playingRef.current = false;
    indexRef.current = 0;
    elapsedRef.current = 0;
    setCurrentFrame(0);
    setElapsedMs(0);
    setIsPlaying(false);
    paintIndex(0);
  }, [animation, paintIndex, stopLoop]);

  // Paint when the preview becomes visible, and stop when it is hidden.
  useEffect(() => {
    if (!isActive) {
      pause();
      return;
    }
    paintIndex(indexRef.current);
  }, [isActive, animation, paintIndex, pause]);

  useEffect(() => {
    return () => {
      stopLoop();
      playingRef.current = false;
    };
  }, [stopLoop]);

  const togglePlayPause = useCallback(() => {
    if (timingsRef.current.length === 0) return;

    if (playingRef.current) {
      pause();
      return;
    }

    const total = getAnimationDuration(timingsRef.current);
    if (elapsedRef.current >= total) {
      indexRef.current = 0;
      elapsedRef.current = 0;
      paintIndex(0);
      setCurrentFrame(0);
      setElapsedMs(0);
    }

    startLoop();
  }, [paintIndex, pause, startLoop]);

  const restart = useCallback(() => {
    if (timingsRef.current.length === 0) return;
    stopLoop();
    indexRef.current = 0;
    elapsedRef.current = 0;
    paintIndex(0);
    setCurrentFrame(0);
    setElapsedMs(0);
    startLoop();
  }, [paintIndex, startLoop, stopLoop]);

  const seekToFrame = useCallback(
    (frameIndex: number) => {
      if (timingsRef.current.length === 0) return;
      const index = Math.max(
        0,
        Math.min(timingsRef.current.length - 1, Math.round(frameIndex)),
      );
      const startTime = timingsRef.current[index].startTimeMs;

      indexRef.current = index;
      elapsedRef.current = startTime;
      paintIndex(index);
      setCurrentFrame(index);
      setElapsedMs(startTime);
      lastTickRef.current = performance.now();
    },
    [paintIndex],
  );

  const setSpeed = useCallback((speed: PlaybackSpeed) => {
    setPlaybackSpeed(speed);
    speedRef.current = speed;
  }, []);

  const toggleLoop = useCallback(() => {
    setLoop((previous) => {
      loopRef.current = !previous;
      return !previous;
    });
  }, []);

  return {
    isPlaying,
    currentFrame,
    totalFrames: frames?.length ?? 0,
    elapsedMs,
    totalDurationMs: getAnimationDuration(timings),
    playbackSpeed,
    loop,
    togglePlayPause,
    restart,
    seekToFrame,
    setSpeed,
    toggleLoop,
  };
}

import { useCallback, useEffect, useRef, useState } from 'react';
import { paintAsciiFrame } from '../engine/asciiPainter';
import {
  GifProcessingCancelledError,
  convertGifFrames,
} from '../engine/gif/gifFrameProcessor';
import { AsciiOutput, ConversionSettings, PlaybackSpeed } from '../types/ascii';
import {
  GifProcessingProgress,
  GifTelemetry,
  LoadedGif,
} from '../types/gif';

interface UseGifAnimationOptions {
  loadedGif: LoadedGif | null;
  settings: ConversionSettings;
  isActive: boolean;
  preElementRef: React.RefObject<HTMLPreElement>;
  onError: (message: string) => void;
}

export interface GifAnimationState {
  isPlaying: boolean;
  isProcessing: boolean;
  progress: GifProcessingProgress | null;
  currentFrame: number;
  totalFrames: number;
  elapsedMs: number;
  totalDurationMs: number;
  playbackSpeed: PlaybackSpeed;
  loop: boolean;
  telemetry: GifTelemetry | null;
  /** Converted frames, ready for the shared GIF export engine. */
  frames: AsciiOutput[] | null;
  pause: () => void;
  play: () => void;
  togglePlayPause: () => void;
  restart: () => void;
  seekToFrame: (frameIndex: number) => void;
  setSpeed: (speed: PlaybackSpeed) => void;
  toggleLoop: () => void;
}

interface ConversionJob {
  gif: LoadedGif;
  key: string;
}

export function useGifAnimation({
  loadedGif,
  settings,
  isActive,
  preElementRef,
  onError,
}: UseGifAnimationOptions): GifAnimationState {
  const [isPlaying, setIsPlaying] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [progress, setProgress] = useState<GifProcessingProgress | null>(null);
  const [currentFrame, setCurrentFrame] = useState(0);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [playbackSpeed, setPlaybackSpeed] = useState<PlaybackSpeed>(1);
  const [loop, setLoop] = useState(true);
  const [telemetry, setTelemetry] = useState<GifTelemetry | null>(null);
  const [asciiFrames, setAsciiFrames] = useState<AsciiOutput[] | null>(null);

  const asciiFramesRef = useRef<AsciiOutput[] | null>(null);
  const timingsRef = useRef<Array<{ startTimeMs: number; delayMs: number }>>([]);
  const jobRef = useRef<ConversionJob | null>(null);
  const jobTokenRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);

  const indexRef = useRef(0);
  const elapsedRef = useRef(0);
  const playingRef = useRef(false);
  const speedRef = useRef<PlaybackSpeed>(playbackSpeed);
  const loopRef = useRef(loop);
  const rafIdRef = useRef<number | null>(null);
  const lastTickRef = useRef(0);
  const lastUiSyncRef = useRef(0);
  const settingsRef = useRef(settings);

  settingsRef.current = settings;
  speedRef.current = playbackSpeed;
  loopRef.current = loop;

  const conversionKey = [
    settings.outputWidth,
    settings.charset,
    settings.brightness,
    settings.contrast,
    settings.colorMode,
    settings.monochromeColor,
  ].join('|');

  const stopLoop = useCallback(() => {
    if (rafIdRef.current !== null) {
      cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }
  }, []);

  const paintIndex = useCallback(
    (frameIndex: number) => {
      const frames = asciiFramesRef.current;
      const preElement = preElementRef.current;
      if (!frames || frames.length === 0 || !preElement) return;
      const ascii = frames[Math.max(0, Math.min(frames.length - 1, frameIndex))];
      if (!ascii) return;
      paintAsciiFrame(preElement, ascii, settingsRef.current.colorMode);
    },
    [preElementRef],
  );

  const startLoop = useCallback(() => {
    if (rafIdRef.current !== null) return;

    const frames = asciiFramesRef.current;
    if (!frames || frames.length === 0) return;

    playingRef.current = true;
    setIsPlaying(true);
    lastTickRef.current = performance.now();
    lastUiSyncRef.current = performance.now();

    const tick = (now: number) => {
      rafIdRef.current = null;

      const activeFrames = asciiFramesRef.current;
      const timings = timingsRef.current;
      if (
        !playingRef.current ||
        !activeFrames ||
        activeFrames.length === 0 ||
        timings.length === 0
      ) {
        return;
      }

      const deltaMs =
        Math.max(0, Math.min(250, now - lastTickRef.current)) * speedRef.current;
      lastTickRef.current = now;

      let elapsed = elapsedRef.current + deltaMs;
      const lastTiming = timings[timings.length - 1];
      const totalDuration = lastTiming.startTimeMs + lastTiming.delayMs;
      let baseIndex = indexRef.current;

      if (elapsed >= totalDuration) {
        if (loopRef.current) {
          elapsed = totalDuration > 0 ? elapsed % totalDuration : 0;
          baseIndex = 0;
        } else {
          elapsedRef.current = totalDuration;
          indexRef.current = activeFrames.length - 1;
          paintIndex(activeFrames.length - 1);
          setCurrentFrame(activeFrames.length - 1);
          setElapsedMs(totalDuration);
          playingRef.current = false;
          setIsPlaying(false);
          return;
        }
      }

      let nextIndex = baseIndex;
      while (
        nextIndex < activeFrames.length - 1 &&
        timings[nextIndex + 1] !== undefined &&
        elapsed >= timings[nextIndex + 1].startTimeMs
      ) {
        nextIndex += 1;
      }

      elapsedRef.current = elapsed;

      if (nextIndex !== indexRef.current) {
        indexRef.current = nextIndex;
        paintIndex(nextIndex);
        setCurrentFrame(nextIndex);
      }

      if (now - lastUiSyncRef.current >= 100) {
        lastUiSyncRef.current = now;
        setElapsedMs(elapsed);
      }

      rafIdRef.current = requestAnimationFrame(tick);
    };

    rafIdRef.current = requestAnimationFrame(tick);
  }, [paintIndex]);

  const pausePlayback = useCallback(() => {
    stopLoop();
    playingRef.current = false;
    setIsPlaying(false);
  }, [stopLoop]);

  const resetPlaybackState = useCallback(() => {
    stopLoop();
    playingRef.current = false;
    indexRef.current = 0;
    elapsedRef.current = 0;
    setCurrentFrame(0);
    setElapsedMs(0);
    setIsPlaying(false);
  }, [stopLoop]);

  // Process or reuse ASCII frames whenever the GIF or conversion settings change.
  useEffect(() => {
    if (!loadedGif) {
      asciiFramesRef.current = null;
      setAsciiFrames(null);
      timingsRef.current = [];
      jobRef.current = null;
      resetPlaybackState();
      setIsProcessing(false);
      setProgress(null);
      setTelemetry(null);
      return;
    }

    timingsRef.current = loadedGif.frames.map((frame) => ({
      startTimeMs: frame.startTimeMs,
      delayMs: frame.delayMs,
    }));

    if (jobRef.current?.gif !== loadedGif) {
      // A new GIF always starts on its first frame.
      setAsciiFrames(null);
      indexRef.current = 0;
      elapsedRef.current = 0;
      setCurrentFrame(0);
      setElapsedMs(0);
    }

    if (!isActive) {
      pausePlayback();
      return;
    }

    if (
      jobRef.current &&
      jobRef.current.gif === loadedGif &&
      jobRef.current.key === conversionKey &&
      asciiFramesRef.current
    ) {
      const frames = asciiFramesRef.current;
      const index = Math.min(indexRef.current, frames.length - 1);
      indexRef.current = index;
      paintIndex(index);
      setCurrentFrame(index);
      const ascii = frames[index];
      if (ascii) {
        setTelemetry({
          columns: ascii.columns,
          rows: ascii.rows,
          renderTimeMs: ascii.renderTimeMs,
        });
      }
      return;
    }

    const resumeAfterProcessing = playingRef.current;
    pausePlayback();
    // Old frames do not match the requested export settings.
    setAsciiFrames(null);
    setIsProcessing(true);
    setProgress({ current: 0, total: loadedGif.frames.length });

    const controller = new AbortController();
    abortRef.current = controller;
    const token = jobTokenRef.current + 1;
    jobTokenRef.current = token;

    convertGifFrames({
      gif: loadedGif,
      settings: settingsRef.current,
      signal: controller.signal,
      onProgress: (current, total) => {
        if (
          jobTokenRef.current === token &&
          (current === total || current % 4 === 0)
        ) {
          setProgress({ current, total });
        }
      },
    })
      .then((frames) => {
        if (jobTokenRef.current !== token) return;

        asciiFramesRef.current = frames;
        setAsciiFrames(frames);
        jobRef.current = { gif: loadedGif, key: conversionKey };

        const index = Math.min(indexRef.current, frames.length - 1);
        indexRef.current = index;
        const startTime = loadedGif.frames[index]?.startTimeMs ?? 0;
        elapsedRef.current = startTime;
        setCurrentFrame(index);
        setElapsedMs(startTime);
        paintIndex(index);

        const ascii = frames[index];
        if (ascii) {
          setTelemetry({
            columns: ascii.columns,
            rows: ascii.rows,
            renderTimeMs: ascii.renderTimeMs,
          });
        }

        setIsProcessing(false);
        setProgress(null);

        if (resumeAfterProcessing) {
          startLoop();
        }
      })
      .catch((error: unknown) => {
        if (
          jobTokenRef.current !== token ||
          error instanceof GifProcessingCancelledError ||
          controller.signal.aborted
        ) {
          return;
        }
        setIsProcessing(false);
        setProgress(null);
        onError(
          error instanceof Error
            ? error.message
            : 'Could not convert the GIF frames to ASCII.',
        );
      });

    return () => {
      controller.abort();
      jobTokenRef.current += 1;
    };
  }, [
    loadedGif,
    isActive,
    conversionKey,
    paintIndex,
    pausePlayback,
    resetPlaybackState,
    startLoop,
    onError,
  ]);

  // Clear arrays and stop the loop when the hook unmounts.
  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      jobTokenRef.current += 1;
      stopLoop();
      asciiFramesRef.current = null;
      jobRef.current = null;
    };
  }, [stopLoop]);

  const togglePlayPause = useCallback(() => {
    const frames = asciiFramesRef.current;
    if (!frames || frames.length === 0) return;

    if (playingRef.current) {
      pausePlayback();
      return;
    }

    const lastTiming = timingsRef.current[timingsRef.current.length - 1];
    const totalDuration = lastTiming
      ? lastTiming.startTimeMs + lastTiming.delayMs
      : 0;
    if (elapsedRef.current >= totalDuration) {
      elapsedRef.current = 0;
      indexRef.current = 0;
      paintIndex(0);
      setCurrentFrame(0);
      setElapsedMs(0);
    }

    startLoop();
  }, [paintIndex, pausePlayback, startLoop]);

  const restart = useCallback(() => {
    const frames = asciiFramesRef.current;
    if (!frames || frames.length === 0) return;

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
      if (!loadedGif) return;
      const frames = asciiFramesRef.current;
      const total = frames?.length ?? loadedGif.frames.length;
      const index = Math.max(0, Math.min(total - 1, Math.round(frameIndex)));
      const startTime = loadedGif.frames[index]?.startTimeMs ?? 0;

      indexRef.current = index;
      elapsedRef.current = startTime;
      paintIndex(index);
      setCurrentFrame(index);
      setElapsedMs(startTime);
      lastTickRef.current = performance.now();
    },
    [loadedGif, paintIndex],
  );

  const play = useCallback(() => {
    if (!playingRef.current) {
      togglePlayPause();
    }
  }, [togglePlayPause]);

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

  const totalDurationMs = loadedGif?.totalDurationMs ?? 0;

  return {
    isPlaying,
    isProcessing,
    progress,
    currentFrame,
    totalFrames: loadedGif?.frames.length ?? 0,
    elapsedMs,
    totalDurationMs,
    playbackSpeed,
    loop,
    telemetry,
    frames: asciiFrames,
    pause: pausePlayback,
    play,
    togglePlayPause,
    restart,
    seekToFrame,
    setSpeed,
    toggleLoop,
  };
}

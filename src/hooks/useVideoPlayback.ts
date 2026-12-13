import { useCallback, useEffect, useRef, useState } from 'react';
import { VideoFrameProcessor } from '../engine';
import {
  AsciiOutput,
  ColorMode,
  ConversionSettings,
  LoadedVideo,
  PlaybackSpeed,
  VideoTelemetry,
} from '../types/ascii';

interface UseVideoPlaybackOptions {
  loadedVideo: LoadedVideo | null;
  settings: ConversionSettings;
  isActive: boolean;
  preElementRef: React.RefObject<HTMLPreElement>;
  onPlaybackError: (message: string) => void;
}

interface UseVideoPlaybackResult {
  isPlaying: boolean;
  currentTime: number;
  playbackSpeed: PlaybackSpeed;
  telemetry: VideoTelemetry | null;
  togglePlayPause: () => void;
  pause: () => void;
  seekTo: (timeSeconds: number) => void;
  restart: () => void;
  setSpeed: (speed: PlaybackSpeed) => void;
  getCurrentFrameText: () => string;
}

function paintAsciiFrame(
  preElement: HTMLPreElement,
  ascii: AsciiOutput,
  colorMode: ColorMode,
): void {
  if (colorMode !== 'rgb') {
    preElement.textContent = ascii.plainText;
    return;
  }

  const fragment = document.createDocumentFragment();
  const totalRows = ascii.coloredLines.length;

  for (let rowIdx = 0; rowIdx < totalRows; rowIdx += 1) {
    const rowSpans = ascii.coloredLines[rowIdx];
    for (let spanIdx = 0; spanIdx < rowSpans.length; spanIdx += 1) {
      const spanData = rowSpans[spanIdx];
      const span = document.createElement('span');
      span.style.color = spanData.color;
      span.textContent = spanData.text;
      fragment.appendChild(span);
    }
    if (rowIdx < totalRows - 1) {
      fragment.appendChild(document.createTextNode('\n'));
    }
  }

  preElement.replaceChildren(fragment);
}

export function useVideoPlayback({
  loadedVideo,
  settings,
  isActive,
  preElementRef,
  onPlaybackError,
}: UseVideoPlaybackOptions): UseVideoPlaybackResult {
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [playbackSpeed, setPlaybackSpeed] = useState<PlaybackSpeed>(1);
  const [telemetry, setTelemetry] = useState<VideoTelemetry | null>(null);

  const processorRef = useRef<VideoFrameProcessor | null>(null);
  const rafIdRef = useRef<number | null>(null);
  const settingsRef = useRef(settings);
  const latestPlainTextRef = useRef('');
  const lastVideoTimeRef = useRef<number>(-1);
  const measuredFpsRef = useRef<number | null>(null);
  const playbackSpeedRef = useRef<PlaybackSpeed>(playbackSpeed);

  settingsRef.current = settings;
  playbackSpeedRef.current = playbackSpeed;

  const getProcessor = useCallback(() => {
    if (!processorRef.current) {
      processorRef.current = new VideoFrameProcessor();
    }
    return processorRef.current;
  }, []);

  const stopLoop = useCallback(() => {
    if (rafIdRef.current !== null) {
      cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }
  }, []);

  const renderSingleFrame = useCallback(
    (force = false): AsciiOutput | null => {
      if (!loadedVideo || !isActive) return null;
      const preEl = preElementRef.current;
      if (!preEl) return null;

      const videoEl = loadedVideo.element;
      if (!force && videoEl.currentTime === lastVideoTimeRef.current) {
        return null;
      }

      try {
        const ascii = getProcessor().processFrame(videoEl, settingsRef.current);
        if (!ascii) return null;

        lastVideoTimeRef.current = videoEl.currentTime;
        latestPlainTextRef.current = ascii.plainText;
        paintAsciiFrame(preEl, ascii, settingsRef.current.colorMode);
        return ascii;
      } catch (err) {
        const message =
          err instanceof Error ? err.message : 'Failed to process video frame.';
        onPlaybackError(message);
        return null;
      }
    },
    [getProcessor, isActive, loadedVideo, onPlaybackError, preElementRef],
  );

  // Dispose processor on unmount.
  useEffect(() => {
    return () => {
      stopLoop();
      processorRef.current?.dispose();
      processorRef.current = null;
    };
  }, [stopLoop]);

  // Reset playback state and render frame 0 when a new video loads or unloads.
  useEffect(() => {
    stopLoop();
    lastVideoTimeRef.current = -1;
    measuredFpsRef.current = null;
    latestPlainTextRef.current = '';

    if (!loadedVideo) {
      setIsPlaying(false);
      setCurrentTime(0);
      setTelemetry(null);
      return;
    }

    loadedVideo.element.playbackRate = playbackSpeed;
    setIsPlaying(!loadedVideo.element.paused);
    setCurrentTime(loadedVideo.element.currentTime);

    if (isActive) {
      const ascii = renderSingleFrame(true);
      if (ascii) {
        setTelemetry({
          columns: ascii.columns,
          rows: ascii.rows,
          renderTimeMs: ascii.renderTimeMs,
          fps: null,
        });
      }
    }
  }, [loadedVideo, isActive]); // eslint-disable-line react-hooks/exhaustive-deps

  // Re-render current paused/active frame immediately whenever conversion settings change.
  useEffect(() => {
    if (!loadedVideo || !isActive) return;

    const ascii = renderSingleFrame(true);
    if (ascii && loadedVideo.element.paused) {
      setTelemetry((prev) => ({
        columns: ascii.columns,
        rows: ascii.rows,
        renderTimeMs: ascii.renderTimeMs,
        fps: prev?.fps ?? measuredFpsRef.current,
      }));
    }
  }, [
    loadedVideo,
    isActive,
    settings.outputWidth,
    settings.charset,
    settings.brightness,
    settings.contrast,
    settings.colorMode,
    settings.monochromeColor,
    renderSingleFrame,
  ]);

  // Pause automatically if user switches away from Video mode.
  useEffect(() => {
    if (!isActive && loadedVideo && !loadedVideo.element.paused) {
      loadedVideo.element.pause();
      stopLoop();
      setIsPlaying(false);
    }
  }, [isActive, loadedVideo, stopLoop]);

  // Bind HTMLVideoElement lifecycle events and run requestAnimationFrame loop during playback.
  useEffect(() => {
    if (!loadedVideo || !isActive) {
      stopLoop();
      return;
    }

    const videoEl = loadedVideo.element;
    let lastUiSyncMs = performance.now();
    let fpsWindowStartMs = performance.now();
    let fpsSampleFrames = 0;
    let prevDecodedFrames =
      videoEl.getVideoPlaybackQuality?.().totalVideoFrames ?? 0;

    const startLoop = () => {
      stopLoop();

      const tick = (nowMs: number) => {
        if (videoEl.paused || videoEl.ended) {
          rafIdRef.current = null;
          return;
        }

        const ascii = renderSingleFrame(false);
        if (ascii) {
          fpsSampleFrames += 1;
        }

        // Measure FPS & throttle React UI state updates (~5 Hz) to avoid reconciliation overhead.
        const uiElapsed = nowMs - lastUiSyncMs;
        if (uiElapsed >= 180) {
          lastUiSyncMs = nowMs;
          setCurrentTime(videoEl.currentTime);

          const fpsElapsed = nowMs - fpsWindowStartMs;
          if (fpsElapsed >= 500) {
            const currentDecoded =
              videoEl.getVideoPlaybackQuality?.().totalVideoFrames;
            let computedFps: number;
            if (typeof currentDecoded === 'number') {
              const decodedDelta = Math.max(0, currentDecoded - prevDecodedFrames);
              prevDecodedFrames = currentDecoded;
              computedFps = Math.round(
                (decodedDelta / (fpsElapsed / 1000)) / playbackSpeedRef.current,
              );
            } else {
              computedFps = Math.round(
                (fpsSampleFrames / (fpsElapsed / 1000)) / playbackSpeedRef.current,
              );
            }
            if (computedFps > 0) {
              measuredFpsRef.current = computedFps;
            }
            fpsWindowStartMs = nowMs;
            fpsSampleFrames = 0;
          }

          if (ascii) {
            setTelemetry({
              columns: ascii.columns,
              rows: ascii.rows,
              renderTimeMs: ascii.renderTimeMs,
              fps: measuredFpsRef.current,
            });
          }
        }

        rafIdRef.current = requestAnimationFrame(tick);
      };

      rafIdRef.current = requestAnimationFrame(tick);
    };

    const handlePlay = () => {
      setIsPlaying(true);
      fpsWindowStartMs = performance.now();
      fpsSampleFrames = 0;
      prevDecodedFrames = videoEl.getVideoPlaybackQuality?.().totalVideoFrames ?? 0;
      startLoop();
    };

    const handlePause = () => {
      stopLoop();
      setIsPlaying(false);
      setCurrentTime(videoEl.currentTime);
      const ascii = renderSingleFrame(true);
      if (ascii) {
        setTelemetry({
          columns: ascii.columns,
          rows: ascii.rows,
          renderTimeMs: ascii.renderTimeMs,
          fps: measuredFpsRef.current,
        });
      }
    };

    const handleEnded = () => {
      stopLoop();
      setIsPlaying(false);
      setCurrentTime(videoEl.duration);
    };

    const handleSeeked = () => {
      setCurrentTime(videoEl.currentTime);
      const ascii = renderSingleFrame(true);
      if (ascii) {
        setTelemetry({
          columns: ascii.columns,
          rows: ascii.rows,
          renderTimeMs: ascii.renderTimeMs,
          fps: measuredFpsRef.current,
        });
      }
    };

    const handleError = () => {
      stopLoop();
      setIsPlaying(false);
      onPlaybackError('Video playback encountered a decoding error.');
    };

    videoEl.addEventListener('play', handlePlay);
    videoEl.addEventListener('pause', handlePause);
    videoEl.addEventListener('ended', handleEnded);
    videoEl.addEventListener('seeked', handleSeeked);
    videoEl.addEventListener('error', handleError);

    if (!videoEl.paused && !videoEl.ended) {
      startLoop();
    }

    return () => {
      stopLoop();
      videoEl.removeEventListener('play', handlePlay);
      videoEl.removeEventListener('pause', handlePause);
      videoEl.removeEventListener('ended', handleEnded);
      videoEl.removeEventListener('seeked', handleSeeked);
      videoEl.removeEventListener('error', handleError);
    };
  }, [isActive, loadedVideo, onPlaybackError, renderSingleFrame, stopLoop]);

  const togglePlayPause = useCallback(() => {
    if (!loadedVideo) return;
    const videoEl = loadedVideo.element;

    if (videoEl.paused || videoEl.ended) {
      if (videoEl.ended) {
        videoEl.currentTime = 0;
      }
      videoEl.play().catch((err) => {
        const message =
          err instanceof Error ? err.message : 'Unable to start video playback.';
        onPlaybackError(message);
      });
    } else {
      videoEl.pause();
    }
  }, [loadedVideo, onPlaybackError]);

  const pause = useCallback(() => {
    if (!loadedVideo) return;
    loadedVideo.element.pause();
  }, [loadedVideo]);

  const seekTo = useCallback(
    (timeSeconds: number) => {
      if (!loadedVideo) return;
      const clamped = Math.max(0, Math.min(loadedVideo.duration, timeSeconds));
      loadedVideo.element.currentTime = clamped;
      setCurrentTime(clamped);
    },
    [loadedVideo],
  );

  const restart = useCallback(() => {
    if (!loadedVideo) return;
    const videoEl = loadedVideo.element;
    videoEl.currentTime = 0;
    setCurrentTime(0);
    if (videoEl.paused) {
      videoEl.play().catch(() => {
        // If autoplay is blocked, frame 0 still renders via seeked event.
      });
    }
  }, [loadedVideo]);

  const setSpeed = useCallback(
    (speed: PlaybackSpeed) => {
      setPlaybackSpeed(speed);
      if (loadedVideo) {
        loadedVideo.element.playbackRate = speed;
      }
    },
    [loadedVideo],
  );

  const getCurrentFrameText = useCallback(() => latestPlainTextRef.current, []);

  return {
    isPlaying,
    currentTime,
    playbackSpeed,
    telemetry,
    togglePlayPause,
    pause,
    seekTo,
    restart,
    setSpeed,
    getCurrentFrameText,
  };
}

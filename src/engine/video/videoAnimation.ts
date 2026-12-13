import {
  AsciiAnimationColors,
  AsciiAnimationData,
  VideoAnimationFps,
} from '../../types/animation';
import { AsciiOutput, ConversionSettings } from '../../types/ascii';
import { resolveForegroundColor } from '../asciiConverter';

export const VIDEO_ANIMATION_FPS_OPTIONS: VideoAnimationFps[] = [5, 10, 15, 24];
export const DEFAULT_VIDEO_ANIMATION_FPS: VideoAnimationFps = 15;

export const VIDEO_ANIMATION_LIMITS = {
  maxDurationSeconds: 20,
  maxFrames: 480,
  minDurationSeconds: 0.1,
} as const;

export class VideoAnimationCancelledError extends Error {
  constructor() {
    super('Video animation generation was cancelled.');
    this.name = 'VideoAnimationCancelledError';
  }
}

export function isVideoAnimationFps(value: number): value is VideoAnimationFps {
  return (VIDEO_ANIMATION_FPS_OPTIONS as number[]).includes(value);
}

/**
 * Number of frames sampled from a clip at the chosen rate, capped by the
 * animation limits.
 */
export function getVideoAnimationFrameCount(
  durationSeconds: number,
  fps: VideoAnimationFps,
): number {
  if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) return 0;
  const requested = Math.floor(durationSeconds * fps + 1e-6);
  return Math.max(1, Math.min(VIDEO_ANIMATION_LIMITS.maxFrames, requested));
}

/**
 * Returns a clear limit error, or null when the clip can be converted.
 */
export function validateVideoAnimation(
  durationSeconds: number,
  fps: VideoAnimationFps,
): string | null {
  if (!isVideoAnimationFps(fps)) {
    return 'Choose an animation rate of 5, 10, 15 or 24 FPS.';
  }

  if (
    !Number.isFinite(durationSeconds) ||
    durationSeconds < VIDEO_ANIMATION_LIMITS.minDurationSeconds
  ) {
    return 'This video has no readable duration, so it cannot become an ASCII animation.';
  }

  if (durationSeconds > VIDEO_ANIMATION_LIMITS.maxDurationSeconds) {
    return `This video is ${durationSeconds.toFixed(1)} s long. ASCII animation is limited to ${VIDEO_ANIMATION_LIMITS.maxDurationSeconds} s. Use a shorter clip.`;
  }

  const frameCount = getVideoAnimationFrameCount(durationSeconds, fps);
  if (frameCount > VIDEO_ANIMATION_LIMITS.maxFrames) {
    return `This clip needs ${frameCount} frames. The limit is ${VIDEO_ANIMATION_LIMITS.maxFrames} frames. Lower the FPS or use a shorter clip.`;
  }

  return null;
}

export function createAnimationColors(
  settings: ConversionSettings,
): AsciiAnimationColors {
  return {
    colorMode: settings.colorMode,
    foregroundColor: resolveForegroundColor(
      settings.colorMode,
      settings.monochromeColor,
    ),
    monochromeColor: settings.monochromeColor,
    backgroundColor: settings.backgroundColor,
    transparentBackground: settings.transparentBackground,
  };
}

/** Stable key for detecting that conversion settings changed after a build. */
export function conversionSettingsKey(settings: ConversionSettings): string {
  return [
    settings.outputWidth,
    settings.charset,
    settings.brightness,
    settings.contrast,
    settings.colorMode,
    settings.monochromeColor,
    settings.backgroundColor,
    settings.transparentBackground ? '1' : '0',
  ].join('|');
}

interface CreateAnimationDataOptions {
  frames: AsciiOutput[];
  settings: ConversionSettings;
  fps: VideoAnimationFps;
  source: {
    fileName: string;
    width: number;
    height: number;
    durationSeconds: number;
  };
}

export function createAsciiAnimationData({
  frames,
  settings,
  fps,
  source,
}: CreateAnimationDataOptions): AsciiAnimationData {
  if (frames.length === 0) {
    throw new Error('No ASCII frames were produced from this video.');
  }

  const first = frames[0];
  const frameDelayMs = 1000 / fps;

  return {
    frames,
    columns: first.columns,
    rows: first.rows,
    frameDelayMs,
    totalDurationMs: frames.length * frameDelayMs,
    fps,
    colors: createAnimationColors(settings),
    settings: { ...settings },
    source: { ...source, fps },
  };
}

interface GenerateAsciiFramesOptions {
  durationSeconds: number;
  fps: VideoAnimationFps;
  settings: ConversionSettings;
  source: {
    fileName: string;
    width: number;
    height: number;
  };
  signal?: AbortSignal;
  onProgress?: (current: number, total: number) => void;
  /** Returns the ASCII frame at the requested time, or null if not ready. */
  captureFrame: (
    timeSeconds: number,
  ) => AsciiOutput | null | Promise<AsciiOutput | null>;
  prepare?: () => void;
  release?: () => void;
}

/**
 * Pure generation loop: validates limits, captures frames in order, yields
 * between short chunks and always releases temporary resources.
 */
export async function generateAsciiAnimationFrames({
  durationSeconds,
  fps,
  settings,
  source,
  signal,
  onProgress,
  captureFrame,
  prepare,
  release,
}: GenerateAsciiFramesOptions): Promise<AsciiAnimationData> {
  const limitError = validateVideoAnimation(durationSeconds, fps);
  if (limitError) {
    throw new Error(limitError);
  }

  const total = getVideoAnimationFrameCount(durationSeconds, fps);
  const frames: AsciiOutput[] = [];

  prepare?.();

  try {
    for (let index = 0; index < total; index += 1) {
      if (signal?.aborted) {
        throw new VideoAnimationCancelledError();
      }

      const timeSeconds = index / fps;
      const ascii = await captureFrame(timeSeconds);

      if (signal?.aborted) {
        throw new VideoAnimationCancelledError();
      }

      if (!ascii) {
        throw new Error(
          `The video frame at ${timeSeconds.toFixed(2)} s is not ready. Try the video again.`,
        );
      }

      frames.push(ascii);
      onProgress?.(index + 1, total);

      // Yield every few frames so the UI can repaint and respond to Cancel.
      if ((index + 1) % 2 === 0 && index + 1 < total) {
        await new Promise<void>((resolve) => {
          setTimeout(resolve, 0);
        });
      }
    }
  } finally {
    release?.();
  }

  return createAsciiAnimationData({
    frames,
    settings,
    fps,
    source: { ...source, durationSeconds },
  });
}

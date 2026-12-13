import { AsciiAnimationData, VideoAnimationFps } from '../../types/animation';
import { AsciiOutput, ConversionSettings, LoadedVideo } from '../../types/ascii';
import {
  VideoAnimationCancelledError,
  generateAsciiAnimationFrames,
} from './videoAnimation';
import { VideoFrameProcessor } from './videoProcessor';

const SEEK_TIMEOUT_MS = 8000;

function waitForAnimationFrame(): Promise<void> {
  return new Promise((resolve) => {
    if (typeof requestAnimationFrame === 'undefined') {
      setTimeout(resolve, 16);
      return;
    }
    requestAnimationFrame(() => resolve());
  });
}

/**
 * Sets the video to a time and resolves once the browser reports the seek as
 * complete. Rejects on timeout, media errors and abort.
 */
function seekVideo(
  video: HTMLVideoElement,
  timeSeconds: number,
  signal?: AbortSignal,
): Promise<void> {
  const lastFrameTime = Math.max(0, video.duration - 0.0005);
  const target = Math.max(0, Math.min(lastFrameTime, timeSeconds));

  if (
    Math.abs(video.currentTime - target) < 0.0005 &&
    video.readyState >= 2
  ) {
    return Promise.resolve();
  }

  return new Promise<void>((resolve, reject) => {
    let settled = false;
    let timer: number | null = null;

    const cleanup = () => {
      if (timer !== null) {
        window.clearTimeout(timer);
        timer = null;
      }
      video.removeEventListener('seeked', handleSeeked);
      video.removeEventListener('error', handleError);
      signal?.removeEventListener('abort', handleAbort);
    };

    const finish = (action: () => void) => {
      if (settled) return;
      settled = true;
      cleanup();
      action();
    };

    const handleSeeked = () => finish(resolve);
    const handleError = () =>
      finish(() =>
        reject(new Error('The video could not be seeked for animation generation.')),
      );
    const handleAbort = () =>
      finish(() => reject(new VideoAnimationCancelledError()));

    if (signal?.aborted) {
      finish(() => reject(new VideoAnimationCancelledError()));
      return;
    }

    video.addEventListener('seeked', handleSeeked, { once: true });
    video.addEventListener('error', handleError, { once: true });
    signal?.addEventListener('abort', handleAbort, { once: true });

    timer = window.setTimeout(() => {
      finish(() =>
        reject(
          new Error(
            'The video stopped responding while seeking. Try a shorter clip or reload the video.',
          ),
        ),
      );
    }, SEEK_TIMEOUT_MS);

    try {
      video.currentTime = target;
    } catch (error) {
      finish(() =>
        reject(
          error instanceof Error
            ? error
            : new Error('The video could not be seeked for animation generation.'),
        ),
      );
    }
  });
}

interface GenerateVideoAnimationOptions {
  video: LoadedVideo;
  settings: ConversionSettings;
  fps: VideoAnimationFps;
  signal?: AbortSignal;
  onProgress?: (current: number, total: number) => void;
}

/**
 * Samples the loaded video at a fixed rate and converts each sampled frame with
 * the existing VideoFrameProcessor. One Canvas pair is reused for all frames.
 */
export async function generateVideoAsciiAnimation({
  video,
  settings,
  fps,
  signal,
  onProgress,
}: GenerateVideoAnimationOptions): Promise<AsciiAnimationData> {
  const element = video.element;
  const restoreTime = element.currentTime;
  let processor: VideoFrameProcessor | null = null;

  return generateAsciiAnimationFrames({
    durationSeconds: video.duration,
    fps,
    settings,
    source: {
      fileName: video.fileName,
      width: video.width,
      height: video.height,
    },
    signal,
    onProgress,
    prepare: () => {
      element.pause();
      processor = new VideoFrameProcessor();
    },
    release: () => {
      processor?.dispose();
      processor = null;
      try {
        if (Number.isFinite(restoreTime)) {
          element.currentTime = Math.max(
            0,
            Math.min(video.duration - 0.0005, restoreTime),
          );
        }
      } catch {
        // Restoring the playhead is best-effort; the video element still works.
      }
    },
    captureFrame: async (timeSeconds): Promise<AsciiOutput | null> => {
      // Generation owns the playhead. A user press on Play must not race it.
      if (!element.paused) {
        element.pause();
      }
      await seekVideo(element, timeSeconds, signal);

      if (signal?.aborted) {
        throw new VideoAnimationCancelledError();
      }

      if (!processor) {
        throw new Error('The video processor is not ready.');
      }

      const ascii = processor.processFrame(element, settings);
      if (ascii) return ascii;

      // A decoded frame can be one paint behind the seek event.
      await waitForAnimationFrame();
      return processor.processFrame(element, settings);
    },
  });
}

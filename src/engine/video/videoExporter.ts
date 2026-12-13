import {
  AsciiOutput,
  ConversionSettings,
  LoadedVideo,
  VideoExportOptions,
  VideoExportProgress,
  VideoExportResult,
} from '../../types/ascii';
import {
  AsciiCanvasLayout,
  buildExportFilename,
  computeAsciiCanvasLayout,
  paintAsciiToCanvas,
} from '../exporters';
import { VideoFrameProcessor } from './videoProcessor';

/** WebM codec candidates, most preferred first. */
export const WEBM_MIME_CANDIDATES = [
  'video/webm;codecs=vp9',
  'video/webm;codecs=vp8',
  'video/webm',
] as const;

export const DEFAULT_VIDEO_EXPORT_FPS = 30;
export const MIN_VIDEO_EXPORT_FPS = 5;
export const MAX_VIDEO_EXPORT_FPS = 60;
export const DEFAULT_VIDEO_EXPORT_BITRATE = 4_000_000;
/** Hard cap that keeps MediaRecorder memory use bounded in the browser. */
export const MAX_VIDEO_EXPORT_DURATION_SECONDS = 300;
/** GUI progress callback throttle. */
const PROGRESS_INTERVAL_MS = 100;
const SEEK_TIMEOUT_MS = 5000;

export interface VideoExportEnvironment {
  hasMediaRecorder: boolean;
  hasCanvasCapture: boolean;
  supportedMimeType: string | null;
}

/**
 * Thrown when an export is aborted through the AbortSignal. `name` is
 * 'AbortError' so callers can branch on it.
 */
export class VideoExportCancelledError extends Error {
  constructor() {
    super('Video export was cancelled.');
    this.name = 'AbortError';
  }
}

/**
 * Picks the first WebM MIME type the browser reports as supported.
 * Returns null when MediaRecorder cannot report WebM support.
 */
export function getSupportedWebmMimeType(
  isTypeSupported?: (mimeType: string) => boolean,
): string | null {
  const check =
    isTypeSupported ??
    ((mimeType: string) => {
      if (typeof MediaRecorder === 'undefined') return false;
      if (typeof MediaRecorder.isTypeSupported !== 'function') return false;
      return MediaRecorder.isTypeSupported(mimeType);
    });

  for (const candidate of WEBM_MIME_CANDIDATES) {
    try {
      if (check(candidate)) return candidate;
    } catch {
      // A throwing capability probe means "not supported" for that candidate.
    }
  }

  return null;
}

/**
 * Reads the browser capabilities that the exporter depends on.
 */
export function detectVideoExportEnvironment(
  isTypeSupported?: (mimeType: string) => boolean,
): VideoExportEnvironment {
  const hasMediaRecorder = typeof MediaRecorder !== 'undefined';
  const hasCanvasCapture =
    typeof HTMLCanvasElement !== 'undefined' &&
    typeof HTMLCanvasElement.prototype.captureStream === 'function';

  return {
    hasMediaRecorder,
    hasCanvasCapture,
    supportedMimeType: hasMediaRecorder ? getSupportedWebmMimeType(isTypeSupported) : null,
  };
}

/**
 * Clamps a requested frame rate into the supported export range.
 */
export function normalizeExportFps(fps?: number): number {
  if (typeof fps !== 'number' || !Number.isFinite(fps)) {
    return DEFAULT_VIDEO_EXPORT_FPS;
  }
  return Math.min(MAX_VIDEO_EXPORT_FPS, Math.max(MIN_VIDEO_EXPORT_FPS, Math.round(fps)));
}

/**
 * Validates the video, settings and browser capabilities before any recording
 * starts. Returns a human-readable error, or null when the export can proceed.
 */
export function validateVideoExport(
  video: LoadedVideo | null,
  environment: VideoExportEnvironment = detectVideoExportEnvironment(),
): string | null {
  if (!video) {
    return 'Load a video before exporting.';
  }

  const { element } = video;
  if (
    !Number.isFinite(element.videoWidth) ||
    !Number.isFinite(element.videoHeight) ||
    element.videoWidth <= 0 ||
    element.videoHeight <= 0
  ) {
    return 'The video does not have a decoded frame yet. Wait for it to load, then try again.';
  }

  if (!Number.isFinite(video.duration) || video.duration <= 0) {
    return 'The video has an invalid duration and cannot be exported.';
  }

  if (video.duration > MAX_VIDEO_EXPORT_DURATION_SECONDS) {
    return `The video is too long to export. The limit is ${MAX_VIDEO_EXPORT_DURATION_SECONDS} seconds.`;
  }

  if (!environment.hasMediaRecorder || !environment.hasCanvasCapture) {
    return 'This browser cannot record Canvas video (MediaRecorder or captureStream is unavailable).';
  }

  if (!environment.supportedMimeType) {
    return 'This browser does not support WebM video recording.';
  }

  return null;
}

/**
 * Reusable Canvas surface for exported video frames. It keeps one Canvas, one
 * frame processor and one cached layout for the whole export.
 */
export class VideoExportSurface {
  private canvas: HTMLCanvasElement | null = null;
  private context: CanvasRenderingContext2D | null = null;
  private processor: VideoFrameProcessor | null = null;
  private layout: AsciiCanvasLayout | null = null;
  private layoutKey = '';

  getCanvas(): HTMLCanvasElement {
    if (!this.canvas) {
      this.canvas = document.createElement('canvas');
    }
    return this.canvas;
  }

  getContext(): CanvasRenderingContext2D {
    if (!this.context) {
      this.context = this.getCanvas().getContext('2d');
      if (!this.context) {
        throw new Error('Failed to acquire a 2D Canvas context for video export.');
      }
    }
    return this.context;
  }

  getLayout(): AsciiCanvasLayout | null {
    return this.layout;
  }

  /**
   * Converts the current video frame with the shared ASCII engine and paints it
   * onto the export Canvas. Returns null while the video has no decoded frame.
   */
  renderFrame(
    videoElement: HTMLVideoElement,
    settings: ConversionSettings,
  ): AsciiOutput | null {
    if (!this.processor) {
      this.processor = new VideoFrameProcessor();
    }

    const ascii = this.processor.processFrame(videoElement, settings);
    if (!ascii) return null;

    const context = this.getContext();
    const layoutKey = `${ascii.columns}x${ascii.rows}|${settings.letterSpacing}`;

    if (!this.layout || layoutKey !== this.layoutKey) {
      const layout = computeAsciiCanvasLayout(ascii.columns, ascii.rows, settings, context);
      const canvas = this.getCanvas();
      if (canvas.width !== layout.canvasWidth || canvas.height !== layout.canvasHeight) {
        canvas.width = layout.canvasWidth;
        canvas.height = layout.canvasHeight;
      }
      this.layout = layout;
      this.layoutKey = layoutKey;
    }

    paintAsciiToCanvas(context, ascii, settings, this.layout);
    return ascii;
  }

  dispose(): void {
    this.processor?.dispose();
    this.processor = null;

    if (this.canvas) {
      this.canvas.width = 0;
      this.canvas.height = 0;
    }

    this.canvas = null;
    this.context = null;
    this.layout = null;
    this.layoutKey = '';
  }
}

/**
 * Seeks an HTMLVideoElement and resolves when the new frame is decoded.
 */
function seekVideoTo(videoElement: HTMLVideoElement, timeSeconds: number): Promise<void> {
  const target = Math.max(0, timeSeconds);

  if (
    Math.abs(videoElement.currentTime - target) < 0.001 &&
    videoElement.readyState >= 2
  ) {
    return Promise.resolve();
  }

  return new Promise<void>((resolve, reject) => {
    let timeoutId: number | null = null;

    const cleanup = () => {
      if (timeoutId !== null) {
        clearTimeout(timeoutId);
        timeoutId = null;
      }
      videoElement.removeEventListener('seeked', handleSeeked);
      videoElement.removeEventListener('error', handleError);
    };

    const handleSeeked = () => {
      cleanup();
      resolve();
    };

    const handleError = () => {
      cleanup();
      reject(new Error('The browser failed to decode the requested video frame.'));
    };

    videoElement.addEventListener('seeked', handleSeeked);
    videoElement.addEventListener('error', handleError);
    timeoutId = setTimeout(() => {
      cleanup();
      reject(new Error('Timed out while seeking the video for export.'));
    }, SEEK_TIMEOUT_MS);

    try {
      videoElement.currentTime = target;
    } catch {
      cleanup();
      reject(new Error('The browser rejected the video seek request.'));
    }
  });
}

function reportProgress(
  onProgress: ((progress: VideoExportProgress) => void) | undefined,
  progress: VideoExportProgress,
): void {
  if (!onProgress) return;
  try {
    onProgress(progress);
  } catch {
    // A faulty progress listener must not interrupt the recording.
  }
}

interface RecordingResult {
  blob: Blob;
  frameCount: number;
}

interface RecordingInput {
  canvas: HTMLCanvasElement;
  videoElement: HTMLVideoElement;
  surface: VideoExportSurface;
  settings: ConversionSettings;
  fps: number;
  totalFrames: number;
  mimeType: string;
  videoBitsPerSecond: number;
  signal?: AbortSignal;
  startMs: number;
  onProgress?: (progress: VideoExportProgress) => void;
}

/**
 * Records the export Canvas at a controlled frame rate. The loop is paced by
 * timers at 1000/fps intervals, so display refresh rate does not set the rate.
 */
function recordCanvasToWebm(input: RecordingInput): Promise<RecordingResult> {
  const {
    canvas,
    videoElement,
    surface,
    settings,
    fps,
    totalFrames,
    mimeType,
    videoBitsPerSecond,
    signal,
    startMs,
    onProgress,
  } = input;

  return new Promise<RecordingResult>((resolve, reject) => {
    let stream: MediaStream | null = null;
    let recorder: MediaRecorder | null = null;
    let timerId: number | null = null;
    let frameCount = 0;
    let lastProgressMs = 0;
    let settled = false;
    let aborted = false;
    let failure: Error | null = null;
    const chunks: Blob[] = [];

    const stopTimers = () => {
      if (timerId !== null) {
        clearTimeout(timerId);
        timerId = null;
      }
    };

    const releaseStream = () => {
      if (!stream) return;
      stream.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {
          // Ignore track cleanup errors on already-stopped tracks.
        }
      });
      stream = null;
    };

    const cleanup = () => {
      stopTimers();
      signal?.removeEventListener('abort', handleAbort);
      releaseStream();
    };

    const finish = () => {
      if (settled) return;
      stopTimers();

      if (recorder && recorder.state !== 'inactive') {
        try {
          recorder.stop();
        } catch {
          // A recorder that refuses to stop must not leave the promise pending.
          settled = true;
          cleanup();
          reject(failure ?? new Error('The browser could not stop the WebM recorder.'));
          return;
        }

        // Guard against browsers that never fire the final 'stop' event.
        setTimeout(() => {
          if (settled) return;
          settled = true;
          cleanup();
          reject(failure ?? new Error('The browser did not finish the WebM recording.'));
        }, SEEK_TIMEOUT_MS);
      } else {
        settled = true;
        cleanup();
        reject(failure ?? new VideoExportCancelledError());
      }
    };

    const handleAbort = () => {
      aborted = true;
      finish();
    };

    const handleStop = () => {
      if (settled) return;
      settled = true;
      cleanup();

      if (failure) {
        reject(failure);
        return;
      }

      if (aborted) {
        reportProgress(onProgress, {
          currentFrame: frameCount,
          totalFrames,
          percentage: 0,
          elapsedMs: Math.round(performance.now() - startMs),
          stage: 'cancelled',
        });
        reject(new VideoExportCancelledError());
        return;
      }

      if (chunks.length === 0) {
        reject(new Error('The browser produced no video data. The export failed.'));
        return;
      }

      resolve({
        blob: new Blob(chunks, { type: mimeType }),
        frameCount,
      });
    };

    const fail = (error: Error) => {
      if (settled || failure) return;
      failure = error;
      finish();
    };

    try {
      stream = canvas.captureStream(fps);
    } catch {
      reject(new Error('The browser could not capture the export Canvas as a video stream.'));
      return;
    }

    if (!stream) {
      reject(new Error('The browser could not capture the export Canvas as a video stream.'));
      return;
    }

    try {
      recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond });
    } catch {
      releaseStream();
      reject(new Error(`The browser rejected the WebM recording settings (${mimeType}).`));
      return;
    }

    recorder.ondataavailable = (event: BlobEvent) => {
      if (event.data && event.data.size > 0) {
        chunks.push(event.data);
      }
    };
    recorder.onerror = () => {
      fail(new Error('The browser reported a recording error during video export.'));
    };
    recorder.onstop = handleStop;

    const tick = () => {
      timerId = null;
      if (settled) return;

      if (
        frameCount >= totalFrames ||
        videoElement.ended ||
        videoElement.currentTime >= videoElement.duration - 0.5 / fps
      ) {
        finish();
        return;
      }

      try {
        const ascii = surface.renderFrame(videoElement, settings);
        if (!ascii) {
          fail(new Error('The video stopped providing frames during export.'));
          return;
        }
      } catch (error) {
        fail(error instanceof Error ? error : new Error('Failed to render an export frame.'));
        return;
      }

      frameCount += 1;

      const nowMs = performance.now();
      if (nowMs - lastProgressMs >= PROGRESS_INTERVAL_MS || frameCount === totalFrames) {
        lastProgressMs = nowMs;
        reportProgress(onProgress, {
          currentFrame: frameCount,
          totalFrames,
          percentage: Math.min(100, Math.round((frameCount / totalFrames) * 100)),
          elapsedMs: Math.round(nowMs - startMs),
          stage: 'recording',
        });
      }

      if (settled) return;

      const nextTargetMs = startMs + (frameCount * 1000) / fps;
      timerId = setTimeout(tick, Math.max(0, Math.round(nextTargetMs - performance.now())));
    };

    if (signal?.aborted) {
      aborted = true;
      finish();
      return;
    }
    signal?.addEventListener('abort', handleAbort, { once: true });

    try {
      recorder.start(1000);
    } catch {
      fail(new Error('The browser could not start WebM recording.'));
      return;
    }

    videoElement.play().then(
      () => {
        if (settled) return;
        // Draw the first frame right away so the stream never starts empty.
        tick();
      },
      () => {
        fail(new Error('Unable to start video playback for export.'));
      },
    );
  });
}

/**
 * Exports the loaded video as an ASCII WebM file.
 *
 * Audio is not included: the recorded stream is a Canvas stream.
 * Playback position, play state, muted state and playback rate are restored.
 */
export async function exportAsciiVideo(
  video: LoadedVideo | null,
  settings: ConversionSettings,
  options: VideoExportOptions = {},
  environment: VideoExportEnvironment = detectVideoExportEnvironment(),
): Promise<VideoExportResult> {
  const validationError = validateVideoExport(video, environment);
  if (validationError) {
    throw new Error(validationError);
  }
  if (!video) {
    throw new Error('Load a video before exporting.');
  }

  const mimeType = environment.supportedMimeType as string;
  const fps = normalizeExportFps(options.fps);
  const totalFrames = Math.max(1, Math.round(video.duration * fps));
  const videoBitsPerSecond =
    typeof options.videoBitsPerSecond === 'number' && options.videoBitsPerSecond > 0
      ? Math.round(options.videoBitsPerSecond)
      : DEFAULT_VIDEO_EXPORT_BITRATE;

  const videoElement = video.element;
  const surface = new VideoExportSurface();
  const startMs = performance.now();
  const onProgress = options.onProgress;

  const savedPosition = videoElement.currentTime;
  const savedPaused = videoElement.paused;
  const savedRate = videoElement.playbackRate;
  const savedMuted = videoElement.muted;

  if (options.signal?.aborted) {
    throw new VideoExportCancelledError();
  }

  reportProgress(onProgress, {
    currentFrame: 0,
    totalFrames,
    percentage: 0,
    elapsedMs: 0,
    stage: 'preparing',
  });

  try {
    await seekVideoTo(videoElement, 0);
    if (options.signal?.aborted) {
      throw new VideoExportCancelledError();
    }

    const firstFrame = surface.renderFrame(videoElement, settings);
    if (!firstFrame) {
      throw new Error('The video does not have a decodable frame. Wait for it to load, then try again.');
    }

    // Export at normal speed so recorded duration matches the source timeline.
    videoElement.playbackRate = 1;
    videoElement.muted = true;

    const canvas = surface.getCanvas();
    const { blob, frameCount } = await recordCanvasToWebm({
      canvas,
      videoElement,
      surface,
      settings,
      fps,
      totalFrames,
      mimeType,
      videoBitsPerSecond,
      signal: options.signal,
      startMs,
      onProgress,
    });

    const layout = surface.getLayout();
    if (!layout) {
      throw new Error('The export Canvas layout was not created.');
    }

    reportProgress(onProgress, {
      currentFrame: frameCount,
      totalFrames,
      percentage: 100,
      elapsedMs: Math.round(performance.now() - startMs),
      stage: 'finalizing',
    });

    const result: VideoExportResult = {
      blob,
      fileName: buildExportFilename(video.fileName, 'webm', settings),
      mimeType,
      frameCount,
      fps,
      durationSeconds: frameCount > 0 ? frameCount / fps : 0,
      width: layout.canvasWidth,
      height: layout.canvasHeight,
    };

    reportProgress(onProgress, {
      currentFrame: frameCount,
      totalFrames,
      percentage: 100,
      elapsedMs: Math.round(performance.now() - startMs),
      stage: 'completed',
    });

    return result;
  } finally {
    surface.dispose();
    videoElement.pause();
    videoElement.playbackRate = savedRate;
    videoElement.muted = savedMuted;

    try {
      videoElement.currentTime = savedPosition;
    } catch {
      // Ignore restore errors on detached media elements.
    }

    if (!savedPaused) {
      videoElement.play().catch(() => {
        // Autoplay may be blocked after export; the restored position still stands.
      });
    }
  }
}


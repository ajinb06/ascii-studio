import {
  GifExportPlan,
  GifExportProgress,
  GifExportScheduleFrame,
  GifExportStage,
} from '../../types/gifExport';
import { GifEncoder } from './gifEncoder';

export class GifExportCancelledError extends Error {
  constructor() {
    super('GIF export was cancelled.');
    this.name = 'AbortError';
  }
}

export interface GifExportRunResult {
  blob: Blob;
  frameCount: number;
  elapsedMs: number;
}

interface RunGifExportOptions {
  plan: GifExportPlan;
  signal?: AbortSignal;
  onProgress?: (progress: GifExportProgress) => void;
  /** Renders one planned frame to RGBA pixels at the plan dimensions. */
  renderFrame: (
    frame: GifExportScheduleFrame,
    index: number,
  ) => Uint8ClampedArray | Promise<Uint8ClampedArray>;
  /** Yields to the browser between frames and encoding chunks. */
  yieldToUi?: () => Promise<void>;
  /** Test seam for shorter encoding chunks. */
  encodingChunkPixels?: number;
}

function defaultYield(): Promise<void> {
  if (typeof MessageChannel === 'undefined') {
    return new Promise((resolve) => {
      setTimeout(resolve, 0);
    });
  }

  return new Promise((resolve) => {
    const channel = new MessageChannel();
    channel.port1.onmessage = () => {
      channel.port1.close();
      channel.port2.close();
      resolve();
    };
    channel.port2.postMessage(null);
  });
}

function nowMs(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}

function report(
  onProgress: RunGifExportOptions['onProgress'],
  stage: GifExportStage,
  currentFrame: number,
  totalFrames: number,
  percentage: number,
  startMs: number,
): void {
  if (!onProgress) return;
  try {
    onProgress({
      stage,
      currentFrame,
      totalFrames,
      percentage: Math.max(0, Math.min(100, Math.round(percentage))),
      elapsedMs: Math.max(0, Math.round(nowMs() - startMs)),
    });
  } catch {
    // A faulty listener must not break the export.
  }
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw new GifExportCancelledError();
}

/**
 * Shared export loop: render one frame, add it to the streaming encoder,
 * yield, then move on. No full set of RGBA frames is kept in memory.
 */
export async function runGifExport({
  plan,
  signal,
  onProgress,
  renderFrame,
  yieldToUi = defaultYield,
  encodingChunkPixels,
}: RunGifExportOptions): Promise<GifExportRunResult> {
  const startMs = nowMs();
  const totalFrames = plan.frames.length;

  throwIfAborted(signal);
  report(onProgress, 'preparing', 0, totalFrames, 0, startMs);

  const encoder = new GifEncoder({
    width: plan.width,
    height: plan.height,
    loop: plan.loop,
    transparent: plan.transparent,
  });

  for (let index = 0; index < totalFrames; index += 1) {
    throwIfAborted(signal);

    let rgba: Uint8ClampedArray;
    try {
      rgba = await renderFrame(plan.frames[index], index);
    } catch (error) {
      if (signal?.aborted) throw new GifExportCancelledError();
      throw error;
    }

    throwIfAborted(signal);
    try {
      await encoder.addFrameAsync(rgba, plan.frames[index].delayMs, {
        signal,
        yieldToUi,
        chunkPixels: encodingChunkPixels,
      });
    } catch (error) {
      if (signal?.aborted) throw new GifExportCancelledError();
      throw error;
    }

    const percentage = ((index + 1) / totalFrames) * 90;
    report(onProgress, 'rendering', index + 1, totalFrames, percentage, startMs);

    // Let the browser repaint progress and process a Cancel click.
    await yieldToUi();
  }

  throwIfAborted(signal);
  report(onProgress, 'encoding', totalFrames, totalFrames, 94, startMs);
  const blob = encoder.finishBlob();

  throwIfAborted(signal);
  report(onProgress, 'finalizing', totalFrames, totalFrames, 98, startMs);

  return {
    blob,
    frameCount: encoder.framesEncoded,
    elapsedMs: Math.max(0, Math.round(nowMs() - startMs)),
  };
}

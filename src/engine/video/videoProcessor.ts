import { calculateOutputDimensions, convertPixelsToAscii } from '../index';
import { AsciiOutput, ConversionSettings, PixelSampleGrid } from '../../types/ascii';

/**
 * Stateful frame extractor that reuses a single offscreen Canvas element across
 * video playback frames to avoid per-frame allocations and GC pressure.
 */
export class VideoFrameProcessor {
  private canvas: HTMLCanvasElement | null = null;
  private context: CanvasRenderingContext2D | null = null;

  private ensureContext(columns: number, rows: number): CanvasRenderingContext2D {
    if (!this.canvas) {
      this.canvas = document.createElement('canvas');
      this.context = this.canvas.getContext('2d', { willReadFrequently: true });
    }

    if (!this.context) {
      throw new Error('Failed to initialize 2D Canvas context for video frame extraction.');
    }

    if (this.canvas.width !== columns || this.canvas.height !== rows) {
      this.canvas.width = columns;
      this.canvas.height = rows;
    }

    return this.context;
  }

  /**
   * Samples the current decoded video frame at aspect-ratio-preserving ASCII grid size.
   * Returns null if the video element does not yet have a decoded frame.
   */
  extractFrameGrid(
    videoElement: HTMLVideoElement,
    targetWidth: number,
  ): PixelSampleGrid | null {
    if (
      videoElement.readyState < 2 ||
      videoElement.videoWidth <= 0 ||
      videoElement.videoHeight <= 0
    ) {
      return null;
    }

    const { columns, rows } = calculateOutputDimensions(
      videoElement.videoWidth,
      videoElement.videoHeight,
      targetWidth,
    );

    const ctx = this.ensureContext(columns, rows);
    ctx.clearRect(0, 0, columns, rows);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'medium';
    ctx.drawImage(videoElement, 0, 0, columns, rows);

    const imageData = ctx.getImageData(0, 0, columns, rows);

    return {
      columns,
      rows,
      rgba: imageData.data,
    };
  }

  /**
   * Extracts the current video frame and converts it using the shared ASCII converter.
   */
  processFrame(
    videoElement: HTMLVideoElement,
    settings: ConversionSettings,
  ): AsciiOutput | null {
    const grid = this.extractFrameGrid(videoElement, settings.outputWidth);
    if (!grid) return null;

    return convertPixelsToAscii(grid, settings);
  }

  dispose(): void {
    this.context = null;
    if (this.canvas) {
      this.canvas.width = 0;
      this.canvas.height = 0;
      this.canvas = null;
    }
  }
}

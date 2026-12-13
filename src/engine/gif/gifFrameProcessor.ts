import { AsciiOutput, ConversionSettings } from '../../types/ascii';
import { calculateOutputDimensions } from '../pixelExtractor';
import { convertPixelsToAscii } from '../asciiConverter';
import { GifFrame, LoadedGif } from '../../types/gif';

/**
 * Converts composited GIF frames into ASCII output.
 *
 * One source Canvas and one target Canvas are reused for every frame, so
 * playback and reprocessing do not allocate Canvas elements.
 */
export class GifFrameProcessor {
  private sourceCanvas: HTMLCanvasElement | null = null;
  private sourceContext: CanvasRenderingContext2D | null = null;
  private sourceImage: ImageData | null = null;

  private targetCanvas: HTMLCanvasElement | null = null;
  private targetContext: CanvasRenderingContext2D | null = null;
  private targetWidth = 0;
  private targetHeight = 0;

  private ensureSource(width: number, height: number): CanvasRenderingContext2D {
    if (!this.sourceCanvas) {
      this.sourceCanvas = document.createElement('canvas');
      this.sourceContext = this.sourceCanvas.getContext('2d', {
        willReadFrequently: false,
      });
    }

    if (!this.sourceContext) {
      throw new Error('Failed to initialize the GIF decoding Canvas.');
    }

    if (this.sourceCanvas.width !== width || this.sourceCanvas.height !== height) {
      this.sourceCanvas.width = width;
      this.sourceCanvas.height = height;
      this.sourceImage = this.sourceContext.createImageData(width, height);
    }

    if (!this.sourceImage) {
      this.sourceImage = this.sourceContext.createImageData(width, height);
    }

    return this.sourceContext;
  }

  private ensureTarget(
    columns: number,
    rows: number,
  ): CanvasRenderingContext2D {
    if (!this.targetCanvas) {
      this.targetCanvas = document.createElement('canvas');
      this.targetContext = this.targetCanvas.getContext('2d', {
        willReadFrequently: true,
      });
    }

    if (!this.targetContext) {
      throw new Error('Failed to initialize the GIF ASCII Canvas.');
    }

    if (this.targetWidth !== columns || this.targetHeight !== rows) {
      this.targetCanvas.width = columns;
      this.targetCanvas.height = rows;
      this.targetWidth = columns;
      this.targetHeight = rows;
    }

    return this.targetContext;
  }

  /**
   * Down-samples one composited frame to the ASCII grid and converts it with
   * the shared conversion engine.
   */
  processFrame(
    frame: GifFrame,
    width: number,
    height: number,
    settings: ConversionSettings,
  ): AsciiOutput {
    const { columns, rows } = calculateOutputDimensions(
      width,
      height,
      settings.outputWidth,
    );

    const sourceContext = this.ensureSource(width, height);
    const sourceImage = this.sourceImage;
    if (!sourceImage) {
      throw new Error('GIF frame buffer is not ready.');
    }

    sourceImage.data.set(frame.rgba);
    sourceContext.putImageData(sourceImage, 0, 0);

    const targetContext = this.ensureTarget(columns, rows);

    targetContext.clearRect(0, 0, columns, rows);
    targetContext.imageSmoothingEnabled = true;
    targetContext.imageSmoothingQuality = 'high';
    targetContext.drawImage(this.sourceCanvas!, 0, 0, columns, rows);

    const imageData = targetContext.getImageData(0, 0, columns, rows);

    return convertPixelsToAscii(
      {
        columns,
        rows,
        rgba: imageData.data,
      },
      settings,
    );
  }

  dispose(): void {
    this.sourceContext = null;
    this.sourceImage = null;
    if (this.sourceCanvas) {
      this.sourceCanvas.width = 0;
      this.sourceCanvas.height = 0;
      this.sourceCanvas = null;
    }

    this.targetContext = null;
    if (this.targetCanvas) {
      this.targetCanvas.width = 0;
      this.targetCanvas.height = 0;
      this.targetCanvas = null;
    }
    this.targetWidth = 0;
    this.targetHeight = 0;
  }
}

export class GifProcessingCancelledError extends Error {
  constructor() {
    super('GIF processing was cancelled.');
    this.name = 'GifProcessingCancelledError';
  }
}

interface ConvertGifFramesOptions {
  gif: LoadedGif;
  settings: ConversionSettings;
  signal?: AbortSignal;
  onProgress?: (current: number, total: number) => void;
}

/**
 * Converts every GIF frame asynchronously. Work is split into short chunks so
 * the main thread can paint loading progress and stay responsive.
 */
export async function convertGifFrames({
  gif,
  settings,
  signal,
  onProgress,
}: ConvertGifFramesOptions): Promise<AsciiOutput[]> {
  const total = gif.frames.length;
  if (total === 0) return [];

  const processor = new GifFrameProcessor();
  const results: AsciiOutput[] = [];

  try {
    for (let index = 0; index < total; index += 1) {
      if (signal?.aborted) {
        throw new GifProcessingCancelledError();
      }

      results.push(
        processor.processFrame(gif.frames[index], gif.width, gif.height, settings),
      );

      if (onProgress) {
        onProgress(index + 1, total);
      }

      // Yield every few frames so input and rendering stay responsive.
      if ((index + 1) % 4 === 0 && index + 1 < total) {
        await new Promise<void>((resolve) => {
          window.setTimeout(resolve, 0);
        });
      }
    }
  } finally {
    processor.dispose();
  }

  return results;
}

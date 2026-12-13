import {
  OUTPUT_GRID_LIMITS,
  OUTPUT_WIDTH_LIMITS,
  TERMINAL_CHAR_ASPECT_RATIO,
} from '../constants/charsets';
import { LoadedImage, PixelSampleGrid } from '../types/ascii';

/**
 * Computes the ASCII grid dimensions (columns x rows) while preserving
 * the source image's aspect ratio adjusted for monospace character height.
 */
export function calculateOutputDimensions(
  imageWidth: number,
  imageHeight: number,
  targetWidth: number,
): { columns: number; rows: number } {
  if (
    !Number.isFinite(imageWidth) ||
    !Number.isFinite(imageHeight) ||
    imageWidth <= 0 ||
    imageHeight <= 0
  ) {
    throw new Error(
      'The source dimensions are invalid, so an ASCII grid cannot be created.',
    );
  }

  const safeColumns = Math.max(
    OUTPUT_WIDTH_LIMITS.min,
    Math.min(OUTPUT_WIDTH_LIMITS.max, Math.round(targetWidth)),
  );
  const aspectRatio = imageHeight / imageWidth;
  const rows = Math.max(1, Math.round(safeColumns * aspectRatio * TERMINAL_CHAR_ASPECT_RATIO));
  const totalPixels = safeColumns * rows;

  if (rows > OUTPUT_GRID_LIMITS.maxRows) {
    throw new Error(
      `This source is too tall for ${safeColumns} columns. It needs ${rows} ASCII rows, but the safe limit is ${OUTPUT_GRID_LIMITS.maxRows} rows. Lower Output Width or use a less tall source.`,
    );
  }

  if (totalPixels > OUTPUT_GRID_LIMITS.maxPixels) {
    throw new Error(
      `This output grid needs ${totalPixels} ASCII cells, but the safe limit is ${OUTPUT_GRID_LIMITS.maxPixels} cells. Lower Output Width or use a smaller source.`,
    );
  }

  return { columns: safeColumns, rows };
}

/**
 * Reuses one offscreen Canvas for repeated image conversions. The Canvas is
 * resized and cleared before each draw so old pixels cannot appear in a new
 * preview.
 */
export class ImageFrameProcessor {
  private canvas: HTMLCanvasElement | null = null;
  private context: CanvasRenderingContext2D | null = null;

  private ensureContext(columns: number, rows: number): CanvasRenderingContext2D {
    if (!this.canvas) {
      this.canvas = document.createElement('canvas');
      this.context = this.canvas.getContext('2d', { willReadFrequently: true });
    }

    if (!this.context) {
      throw new Error('Failed to initialize 2D Canvas context for pixel extraction.');
    }

    if (this.canvas.width !== columns || this.canvas.height !== rows) {
      this.canvas.width = columns;
      this.canvas.height = rows;
    }

    return this.context;
  }

  /**
   * Draws one loaded image at the target ASCII grid resolution and returns a
   * fresh RGBA buffer for this conversion only.
   */
  extractPixelGrid(image: LoadedImage, targetWidth: number): PixelSampleGrid {
    // Validate before creating or resizing the shared Canvas.
    const { columns, rows } = calculateOutputDimensions(
      image.width,
      image.height,
      targetWidth,
    );

    const context = this.ensureContext(columns, rows);

    context.clearRect(0, 0, columns, rows);
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = 'high';
    context.drawImage(image.element, 0, 0, columns, rows);

    const imageData = context.getImageData(0, 0, columns, rows);

    return {
      columns,
      rows,
      rgba: imageData.data,
    };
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

/**
 * One-shot compatibility wrapper. Repeat conversions should use an
 * ImageFrameProcessor so the Canvas can be reused.
 */
export function extractPixelGrid(
  image: LoadedImage,
  targetWidth: number,
): PixelSampleGrid {
  const processor = new ImageFrameProcessor();
  try {
    return processor.extractPixelGrid(image, targetWidth);
  } finally {
    processor.dispose();
  }
}

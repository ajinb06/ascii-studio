import { AsciiOutput, ConversionSettings } from '../types/ascii';

const EXPORT_FONT_FAMILY =
  "'Cascadia Mono', 'JetBrains Mono', 'Fira Code', 'Consolas', 'Courier New', monospace";
const MAX_CANVAS_EDGE_PX = 8192;

export interface AsciiCanvasLayout {
  fontSize: number;
  padding: number;
  charStepX: number;
  lineHeightPx: number;
  canvasWidth: number;
  canvasHeight: number;
}

/**
 * Generates a descriptive, filesystem-safe filename for TXT, PNG, or WebM downloads.
 */
export function buildExportFilename(
  sourceFileName: string,
  extension: 'png' | 'txt' | 'webm',
  settings: Pick<ConversionSettings, 'outputWidth' | 'colorMode' | 'transparentBackground'>,
): string {
  const baseRaw = sourceFileName.replace(/\.[^.]+$/, '');
  const sanitizedBase = baseRaw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-_]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'ascii-art';

  if (extension === 'txt') {
    return `${sanitizedBase}_ascii-${settings.outputWidth}w.txt`;
  }

  const bgTag = settings.transparentBackground ? '-transparent' : '';
  return `${sanitizedBase}_ascii-${settings.outputWidth}w-${settings.colorMode}${bgTag}.${extension}`;
}

export function triggerBlobDownload(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  // Delay revocation slightly so browsers complete reading the blob URL.
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Computes deterministic monospace grid metrics and Canvas dimensions for ASCII rendering.
 */
export function computeAsciiCanvasLayout(
  columns: number,
  rows: number,
  settings: Pick<ConversionSettings, 'letterSpacing'>,
  measureCtx: CanvasRenderingContext2D,
  options?: { fontSize?: number; padding?: number; maxEdgePx?: number },
): AsciiCanvasLayout {
  if (columns <= 0 || rows <= 0) {
    throw new Error('Cannot compute Canvas layout for empty ASCII grid dimensions.');
  }

  let fontSize = options?.fontSize ?? 16;
  const padding = options?.padding ?? 24;
  const maxEdgePx = options?.maxEdgePx ?? MAX_CANVAS_EDGE_PX;

  measureCtx.font = `${fontSize}px ${EXPORT_FONT_FAMILY}`;
  const baseCharWidth = Math.max(6, measureCtx.measureText('M').width);
  let charStepX = Math.max(2, baseCharWidth + settings.letterSpacing * fontSize);
  let lineHeightPx = Math.max(4, Math.round(fontSize * 1.1));

  let canvasWidth = Math.ceil(columns * charStepX + padding * 2);
  let canvasHeight = Math.ceil(rows * lineHeightPx + padding * 2);

  const maxEdge = Math.max(canvasWidth, canvasHeight);
  if (maxEdge > maxEdgePx) {
    const scaleFactor = maxEdgePx / maxEdge;
    fontSize = Math.max(6, Math.floor(fontSize * scaleFactor));
    measureCtx.font = `${fontSize}px ${EXPORT_FONT_FAMILY}`;
    const scaledCharWidth = Math.max(3, measureCtx.measureText('M').width);
    charStepX = Math.max(2, scaledCharWidth + settings.letterSpacing * fontSize);
    lineHeightPx = Math.max(4, Math.round(fontSize * 1.1));
    canvasWidth = Math.ceil(columns * charStepX + padding * 2);
    canvasHeight = Math.ceil(rows * lineHeightPx + padding * 2);
  }

  return {
    fontSize,
    padding,
    charStepX,
    lineHeightPx,
    canvasWidth,
    canvasHeight,
  };
}

/**
 * Paints an AsciiOutput frame onto an existing 2D Canvas context using a precomputed layout.
 * Reused by both PNG export and WebM video frame recording.
 */
export function paintAsciiToCanvas(
  ctx: CanvasRenderingContext2D,
  asciiOutput: AsciiOutput,
  settings: ConversionSettings,
  layout: AsciiCanvasLayout,
): void {
  const { lines, pixelColors, foregroundColor } = asciiOutput;
  const { fontSize, padding, charStepX, lineHeightPx, canvasWidth, canvasHeight } = layout;

  if (settings.transparentBackground) {
    ctx.clearRect(0, 0, canvasWidth, canvasHeight);
  } else {
    ctx.fillStyle = settings.backgroundColor || '#040805';
    ctx.fillRect(0, 0, canvasWidth, canvasHeight);
  }

  ctx.font = `${fontSize}px ${EXPORT_FONT_FAMILY}`;
  ctx.textBaseline = 'top';
  ctx.textAlign = 'left';

  const isRgb = settings.colorMode === 'rgb';
  const fallbackFg = foregroundColor ?? '#33ff66';

  for (let row = 0; row < lines.length; row += 1) {
    const rowChars = Array.from(lines[row]);
    const y = padding + row * lineHeightPx;

    if (!isRgb) {
      ctx.fillStyle = fallbackFg;
    }

    for (let col = 0; col < rowChars.length; col += 1) {
      const char = rowChars[col];
      if (char === ' ') continue;

      if (isRgb) {
        ctx.fillStyle = pixelColors[row]?.[col] ?? '#ffffff';
      }

      const x = padding + col * charStepX;
      ctx.fillText(char, x, y);
    }
  }
}

/**
 * Downloads the raw ASCII output as a UTF-8 plain-text file with preserved alignment.
 */
export function exportAsciiAsTxt(
  asciiOutput: AsciiOutput,
  sourceFileName: string,
  settings: Pick<ConversionSettings, 'outputWidth' | 'colorMode' | 'transparentBackground'>,
): string {
  if (!asciiOutput.plainText) {
    throw new Error('Cannot export empty ASCII output.');
  }

  const fileName = buildExportFilename(sourceFileName, 'txt', settings);
  const blob = new Blob([asciiOutput.plainText], { type: 'text/plain;charset=utf-8' });
  triggerBlobDownload(blob, fileName);
  return fileName;
}

/**
 * Renders the ASCII artwork onto an offscreen Canvas and downloads a PNG image.
 * Preserves character colors, spacing, custom backgrounds, and transparency.
 */
export function renderAsciiToCanvas(
  asciiOutput: AsciiOutput,
  settings: ConversionSettings,
): HTMLCanvasElement {
  const { columns, rows, lines } = asciiOutput;
  if (columns <= 0 || rows <= 0 || lines.length === 0) {
    throw new Error('No ASCII grid data available to render.');
  }

  const canvas = document.createElement('canvas');
  const measureCtx = canvas.getContext('2d');
  if (!measureCtx) {
    throw new Error('Failed to acquire 2D Canvas context for PNG export.');
  }

  const layout = computeAsciiCanvasLayout(columns, rows, settings, measureCtx);
  canvas.width = layout.canvasWidth;
  canvas.height = layout.canvasHeight;

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Failed to resize 2D Canvas context for PNG export.');
  }

  paintAsciiToCanvas(ctx, asciiOutput, settings, layout);
  return canvas;
}

export function exportAsciiAsPng(
  asciiOutput: AsciiOutput,
  sourceFileName: string,
  settings: ConversionSettings,
): Promise<string> {
  return new Promise((resolve, reject) => {
    try {
      const canvas = renderAsciiToCanvas(asciiOutput, settings);
      const fileName = buildExportFilename(sourceFileName, 'png', settings);

      canvas.toBlob((blob) => {
        if (!blob) {
          reject(new Error('Browser Canvas failed to encode PNG output.'));
          return;
        }
        triggerBlobDownload(blob, fileName);
        resolve(fileName);
      }, 'image/png');
    } catch (error) {
      reject(error instanceof Error ? error : new Error('Failed to export PNG image.'));
    }
  });
}

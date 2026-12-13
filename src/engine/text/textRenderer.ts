import { OUTPUT_GRID_LIMITS } from '../../constants/charsets';
import { convertPixelsToAscii } from '../asciiConverter';
import { AsciiOutput, ConversionSettings, PixelSampleGrid } from '../../types/ascii';
import {
  TextAlignment,
  TextFontFamily,
  TextTypographySettings,
} from '../../types/text';

export const TEXT_CHARACTER_LIMIT = 600;
export const DEFAULT_TEXT_CONTENT = 'ASCII\nSTUDIO';
export const TEXT_MEASUREMENT_CACHE_LIMIT = 4096;

/** Virtual pixels per ASCII cell. The 1:2 ratio matches monospace character cells. */
const CELL_WIDTH_PX = 10;
const CELL_HEIGHT_PX = 20;
const MIN_FIT_FONT_SIZE = 10;

export const TEXT_FONT_OPTIONS: Array<{ id: TextFontFamily; label: string }> = [
  { id: 'mono', label: 'Monospace' },
  { id: 'sans', label: 'Sans Serif' },
  { id: 'serif', label: 'Serif' },
];

const FONT_STACKS: Record<TextFontFamily, string> = {
  mono: "'Cascadia Mono', 'JetBrains Mono', 'Consolas', 'Courier New', monospace",
  sans: "'Inter', 'Segoe UI', Roboto, Helvetica, Arial, sans-serif",
  serif: "Georgia, 'Times New Roman', 'Times', serif",
};

export const TEXT_TYPOGRAPHY_LIMITS = {
  fontSize: { min: 18, max: 160, step: 2 },
  glyphSpacing: { min: -0.05, max: 0.4, step: 0.01 },
  lineSpacing: { min: 0.8, max: 2, step: 0.05 },
  outputWidth: { min: 24, max: 160, step: 2 },
  outputHeight: { min: 12, max: 120, step: 2 },
} as const;

export const DEFAULT_TEXT_TYPOGRAPHY: TextTypographySettings = {
  fontFamily: 'mono',
  fontSize: 96,
  bold: true,
  italic: false,
  glyphSpacing: 0.02,
  lineSpacing: 1.1,
  align: 'center',
  outputWidth: 90,
  outputHeight: 26,
};

function clamp(value: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}

/**
 * Clamps typography values into supported ranges and repairs invalid enums.
 */
export function normalizeTextTypography(
  typography: TextTypographySettings,
): TextTypographySettings {
  const fontFamily = TEXT_FONT_OPTIONS.some((option) => option.id === typography.fontFamily)
    ? typography.fontFamily
    : DEFAULT_TEXT_TYPOGRAPHY.fontFamily;
  const align =
    typography.align === 'left' || typography.align === 'center' || typography.align === 'right'
      ? typography.align
      : DEFAULT_TEXT_TYPOGRAPHY.align;

  return {
    fontFamily,
    fontSize: Math.round(
      clamp(
        typography.fontSize,
        TEXT_TYPOGRAPHY_LIMITS.fontSize.min,
        TEXT_TYPOGRAPHY_LIMITS.fontSize.max,
        DEFAULT_TEXT_TYPOGRAPHY.fontSize,
      ),
    ),
    bold: Boolean(typography.bold),
    italic: Boolean(typography.italic),
    glyphSpacing: Number(
      clamp(
        typography.glyphSpacing,
        TEXT_TYPOGRAPHY_LIMITS.glyphSpacing.min,
        TEXT_TYPOGRAPHY_LIMITS.glyphSpacing.max,
        DEFAULT_TEXT_TYPOGRAPHY.glyphSpacing,
      ).toFixed(2),
    ),
    lineSpacing: Number(
      clamp(
        typography.lineSpacing,
        TEXT_TYPOGRAPHY_LIMITS.lineSpacing.min,
        TEXT_TYPOGRAPHY_LIMITS.lineSpacing.max,
        DEFAULT_TEXT_TYPOGRAPHY.lineSpacing,
      ).toFixed(2),
    ),
    align,
    outputWidth: Math.round(
      clamp(
        typography.outputWidth,
        TEXT_TYPOGRAPHY_LIMITS.outputWidth.min,
        TEXT_TYPOGRAPHY_LIMITS.outputWidth.max,
        DEFAULT_TEXT_TYPOGRAPHY.outputWidth,
      ),
    ),
    outputHeight: Math.round(
      clamp(
        typography.outputHeight,
        TEXT_TYPOGRAPHY_LIMITS.outputHeight.min,
        TEXT_TYPOGRAPHY_LIMITS.outputHeight.max,
        DEFAULT_TEXT_TYPOGRAPHY.outputHeight,
      ),
    ),
  };
}

/**
 * Splits user text into render lines. Tabs become spaces and trailing blank
 * lines are removed. Empty or whitespace-only text returns an empty array.
 */
export function prepareTextLines(text: string): string[] {
  const normalized = text.replace(/\r\n?/g, '\n');
  if (!normalized.trim()) return [];

  const lines = normalized.split('\n').map((line) => line.replace(/\t/g, '  '));
  while (lines.length > 0 && lines[lines.length - 1].trim() === '') {
    lines.pop();
  }
  return lines;
}

export interface TextBlockMetrics {
  lineWidths: number[];
  lineHeight: number;
  width: number;
  height: number;
  spacing: number;
}

/**
 * Measures a block of text one code point at a time so glyph spacing and
 * alignment stay exact. The measure function keeps this testable without a Canvas.
 */
export function measureTextBlock(
  lines: string[],
  measureCharacter: (character: string) => number,
  fontSize: number,
  glyphSpacing: number,
  lineSpacing: number,
): TextBlockMetrics {
  const spacing = glyphSpacing * fontSize;
  const lineHeight = fontSize * lineSpacing;

  const lineWidths = lines.map((line) => {
    const characters = Array.from(line);
    return characters.reduce(
      (width, character, index) =>
        width + measureCharacter(character) + (index > 0 ? spacing : 0),
      0,
    );
  });

  const width = lineWidths.reduce((max, value) => Math.max(max, value), 0);
  const height = lines.length === 0 ? 0 : lineHeight * (lines.length - 1) + fontSize;

  return { lineWidths, lineHeight, width, height, spacing };
}

/**
 * Builds the CSS font string used for both measurement and drawing.
 */
export function buildTextFontString(
  size: number,
  typography: Pick<TextTypographySettings, 'fontFamily' | 'bold' | 'italic'>,
): string {
  const style = typography.italic ? 'italic ' : '';
  const weight = typography.bold ? '700 ' : '400 ';
  return `${style}${weight}${size}px ${FONT_STACKS[typography.fontFamily]}`;
}

/**
 * Horizontal start position for one aligned line, preserving the existing
 * left, centre and right layout.
 */
export function getAlignedLineX(
  align: TextAlignment,
  maxWidth: number,
  lineWidth: number,
  padding: number,
): number {
  if (align === 'center') {
    return padding + Math.max(0, (maxWidth - lineWidth) / 2);
  }
  if (align === 'right') {
    return padding + Math.max(0, maxWidth - lineWidth);
  }
  return padding;
}

/**
 * Rejects invalid text grids before any Canvas is created or resized.
 */
export function validateTextOutputDimensions(columns: number, rows: number): void {
  if (
    !Number.isInteger(columns) ||
    !Number.isInteger(rows) ||
    columns <= 0 ||
    rows <= 0
  ) {
    throw new Error('Text output dimensions must be positive whole numbers.');
  }

  if (
    columns > TEXT_TYPOGRAPHY_LIMITS.outputWidth.max ||
    rows > TEXT_TYPOGRAPHY_LIMITS.outputHeight.max
  ) {
    throw new Error(
      `Text output is limited to ${TEXT_TYPOGRAPHY_LIMITS.outputWidth.max} columns and ${TEXT_TYPOGRAPHY_LIMITS.outputHeight.max} rows.`,
    );
  }

  if (
    rows > OUTPUT_GRID_LIMITS.maxRows ||
    columns * rows > OUTPUT_GRID_LIMITS.maxPixels
  ) {
    throw new Error(
      `This text grid is too large. The safe limit is ${OUTPUT_GRID_LIMITS.maxPixels} ASCII cells. Lower the output grid size.`,
    );
  }
}

/**
 * Bounded per-font, per-character width cache. Old entries are removed in
 * insertion order when the limit is reached.
 */
export class TextMeasurementCache {
  private readonly entries = new Map<string, number>();
  private readonly limit: number;

  constructor(limit = TEXT_MEASUREMENT_CACHE_LIMIT) {
    if (!Number.isFinite(limit) || limit < 1) {
      throw new Error('Text measurement cache limit must be at least 1.');
    }
    this.limit = Math.floor(limit);
  }

  get size(): number {
    return this.entries.size;
  }

  getOrMeasure(
    font: string,
    character: string,
    measure: (character: string) => number,
  ): number {
    const key = `${font}\u0000${character}`;
    const cached = this.entries.get(key);
    if (cached !== undefined) return cached;

    const width = measure(character);
    if (this.entries.size >= this.limit) {
      const oldest = this.entries.keys().next().value;
      if (oldest !== undefined) this.entries.delete(oldest);
    }
    this.entries.set(key, width);
    return width;
  }

  clear(): void {
    this.entries.clear();
  }
}

/**
 * Builds a readable file name from the first line of the text.
 */
export function buildTextSourceFileName(text: string): string {
  const firstLine =
    prepareTextLines(text).find((line) => line.trim().length > 0) ?? '';
  const slug =
    firstLine
      .toLowerCase()
      .replace(/[^a-z0-9-_ ]+/g, ' ')
      .trim()
      .replace(/\s+/g, '-')
      .slice(0, 40) || 'text-art';

  return `${slug}.txt`;
}

/**
 * Reuses one source Canvas, one sampling Canvas and their contexts across Text
 * Studio renders. Measurements are cached by full font string and character.
 */
export class TextFrameRenderer {
  private sourceCanvas: HTMLCanvasElement | null = null;
  private sourceContext: CanvasRenderingContext2D | null = null;
  private sampledCanvas: HTMLCanvasElement | null = null;
  private sampledContext: CanvasRenderingContext2D | null = null;
  private readonly measurementCache: TextMeasurementCache;

  constructor(measurementCache = new TextMeasurementCache()) {
    this.measurementCache = measurementCache;
  }

  get measurementCacheSize(): number {
    return this.measurementCache.size;
  }

  private ensureSource(
    width: number,
    height: number,
  ): CanvasRenderingContext2D {
    if (!this.sourceCanvas) {
      this.sourceCanvas = document.createElement('canvas');
      this.sourceContext = this.sourceCanvas.getContext('2d');
    }

    if (!this.sourceContext) {
      throw new Error('Failed to initialize the text rendering Canvas.');
    }

    if (this.sourceCanvas.width !== width || this.sourceCanvas.height !== height) {
      this.sourceCanvas.width = width;
      this.sourceCanvas.height = height;
    }

    return this.sourceContext;
  }

  private ensureSampled(
    columns: number,
    rows: number,
  ): CanvasRenderingContext2D {
    if (!this.sampledCanvas) {
      this.sampledCanvas = document.createElement('canvas');
      this.sampledContext = this.sampledCanvas.getContext('2d', {
        willReadFrequently: true,
      });
    }

    if (!this.sampledContext) {
      throw new Error('Failed to initialize the ASCII sampling Canvas.');
    }

    if (this.sampledCanvas.width !== columns || this.sampledCanvas.height !== rows) {
      this.sampledCanvas.width = columns;
      this.sampledCanvas.height = rows;
    }

    return this.sampledContext;
  }

  private measureBlock(
    context: CanvasRenderingContext2D,
    font: string,
    lines: string[],
    fontSize: number,
    typography: TextTypographySettings,
  ): TextBlockMetrics {
    return measureTextBlock(
      lines,
      (character) =>
        this.measurementCache.getOrMeasure(
          font,
          character,
          (nextCharacter) => context.measureText(nextCharacter).width,
        ),
      fontSize,
      typography.glyphSpacing,
      typography.lineSpacing,
    );
  }

  render(
    text: string,
    typographyInput: TextTypographySettings,
    settings: ConversionSettings,
  ): AsciiOutput | null {
    const lines = prepareTextLines(text);
    if (lines.length === 0) return null;

    const typography = normalizeTextTypography(typographyInput);
    const columns = typography.outputWidth;
    const rows = typography.outputHeight;

    // Dimensions are safe before either Canvas is created or resized.
    validateTextOutputDimensions(columns, rows);

    const sourceWidth = columns * CELL_WIDTH_PX;
    const sourceHeight = rows * CELL_HEIGHT_PX;
    const context = this.ensureSource(sourceWidth, sourceHeight);

    if (settings.transparentBackground) {
      context.clearRect(0, 0, sourceWidth, sourceHeight);
    } else {
      context.fillStyle = settings.backgroundColor || '#040805';
      context.fillRect(0, 0, sourceWidth, sourceHeight);
    }

    context.textBaseline = 'top';
    context.textAlign = 'left';
    context.fillStyle = '#ffffff';

    const padding = Math.max(6, Math.round(sourceWidth * 0.04));
    const maxWidth = sourceWidth - padding * 2;
    const maxHeight = sourceHeight - padding * 2;

    let fontSize = typography.fontSize;
    let metrics: TextBlockMetrics | null = null;
    let metricsFont = '';

    // Shrink text until the whole block fits, so lines are never cut off.
    for (let attempt = 0; attempt < 80; attempt += 1) {
      const font = buildTextFontString(fontSize, typography);
      context.font = font;
      metrics = this.measureBlock(context, font, lines, fontSize, typography);
      metricsFont = font;

      if (
        (metrics.width <= maxWidth && metrics.height <= maxHeight) ||
        fontSize <= MIN_FIT_FONT_SIZE
      ) {
        break;
      }
      fontSize = Math.max(MIN_FIT_FONT_SIZE, Math.floor(fontSize * 0.94));
    }

    const finalFont = buildTextFontString(fontSize, typography);
    context.font = finalFont;
    if (!metrics || metricsFont !== finalFont) {
      metrics = this.measureBlock(context, finalFont, lines, fontSize, typography);
    }

    for (let lineIndex = 0; lineIndex < lines.length; lineIndex += 1) {
      const lineWidth = metrics.lineWidths[lineIndex];
      let x = getAlignedLineX(typography.align, maxWidth, lineWidth, padding);
      const y = padding + lineIndex * metrics.lineHeight;

      for (const character of Array.from(lines[lineIndex])) {
        if (character !== ' ') {
          context.fillText(character, x, y);
        }
        const characterWidth = this.measurementCache.getOrMeasure(
          finalFont,
          character,
          (nextCharacter) => context.measureText(nextCharacter).width,
        );
        x += characterWidth + metrics.spacing;
      }
    }

    const sampledContext = this.ensureSampled(columns, rows);
    sampledContext.imageSmoothingEnabled = true;
    sampledContext.imageSmoothingQuality = 'high';
    sampledContext.clearRect(0, 0, columns, rows);
    sampledContext.drawImage(this.sourceCanvas!, 0, 0, columns, rows);

    const imageData = sampledContext.getImageData(0, 0, columns, rows);
    const grid: PixelSampleGrid = {
      columns,
      rows,
      rgba: imageData.data,
    };

    return convertPixelsToAscii(grid, settings);
  }

  dispose(): void {
    this.sourceContext = null;
    if (this.sourceCanvas) {
      this.sourceCanvas.width = 0;
      this.sourceCanvas.height = 0;
      this.sourceCanvas = null;
    }

    this.sampledContext = null;
    if (this.sampledCanvas) {
      this.sampledCanvas.width = 0;
      this.sampledCanvas.height = 0;
      this.sampledCanvas = null;
    }
  }
}

/**
 * Compatibility wrapper for one-off callers. Text Studio should keep a
 * TextFrameRenderer so both Canvases and measurements are reused.
 */
export function textToAscii(
  text: string,
  typographyInput: TextTypographySettings,
  settings: ConversionSettings,
): AsciiOutput | null {
  const renderer = new TextFrameRenderer();
  try {
    return renderer.render(text, typographyInput, settings);
  } finally {
    renderer.dispose();
  }
}

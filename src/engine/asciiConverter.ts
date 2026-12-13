import { COLOR_MODE_OPTIONS } from '../constants/charsets';
import {
  AsciiColorSpan,
  AsciiOutput,
  CharsetValidationResult,
  ColorMode,
  ConversionSettings,
  PixelSampleGrid,
} from '../types/ascii';

function clampByte(value: number): number {
  if (value < 0) return 0;
  if (value > 255) return 255;
  return value;
}

/**
 * Validates a user-provided ASCII character ramp (Unicode codepoint safe).
 */
export function validateCharset(charset: string): CharsetValidationResult {
  const chars = Array.from(charset);

  if (chars.length === 0) {
    return {
      valid: false,
      error: 'Character ramp cannot be empty. Enter at least 2 characters.',
    };
  }

  if (chars.length < 2) {
    return {
      valid: false,
      error: 'Enter at least 2 characters (darkest to brightest).',
    };
  }

  if (new Set(chars).size < 2) {
    return {
      valid: false,
      error: 'Ramp must contain at least 2 distinct characters.',
    };
  }

  return { valid: true, error: null };
}

/**
 * Resolves the single foreground hex/CSS color for non-RGB colour modes.
 */
export function resolveForegroundColor(
  colorMode: ColorMode,
  monochromeColor: string,
): string | null {
  if (colorMode === 'rgb') return null;
  if (colorMode === 'monochrome') return monochromeColor;

  const option = COLOR_MODE_OPTIONS.find((item) => item.id === colorMode);
  return option?.fixedColor ?? '#33ff66';
}

/**
 * Applies brightness (-100..100) and contrast (-100..100) adjustments to an RGB channel.
 */
function adjustChannel(channel: number, brightnessOffset: number, contrastFactor: number): number {
  const contrasted = contrastFactor * (channel - 128) + 128;
  return clampByte(contrasted + brightnessOffset);
}

/**
 * Computes perceptual luminance (ITU-R BT.709) in the range 0..255.
 */
function computeLuminance(r: number, g: number, b: number): number {
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/**
 * Converts a sampled RGBA pixel grid into ASCII art across all 4 colour modes
 * using a single unified luminance + character mapping pipeline.
 */
export function convertPixelsToAscii(
  grid: PixelSampleGrid,
  settings: ConversionSettings,
): AsciiOutput {
  const startTime = performance.now();

  const validation = validateCharset(settings.charset);
  const chars = validation.valid ? Array.from(settings.charset) : Array.from(' .:-=+*#%@');
  const charMaxIndex = chars.length - 1;

  // Map brightness (-100..100) to pixel offset (-128..128)
  const brightnessOffset = (settings.brightness / 100) * 128;

  // Standard contrast curve mapped from -100..100
  const scaledContrast = (settings.contrast / 100) * 255;
  const contrastFactor =
    (259 * (scaledContrast + 255)) / (255 * (259 - scaledContrast));

  const lines: string[] = [];
  const coloredLines: AsciiColorSpan[][] = [];
  const pixelColors: string[][] = [];

  const { columns, rows, rgba } = grid;
  const isRgbMode = settings.colorMode === 'rgb';
  const foregroundColor = resolveForegroundColor(
    settings.colorMode,
    settings.monochromeColor,
  );

  for (let row = 0; row < rows; row += 1) {
    let rowChars = '';
    const rowSpans: AsciiColorSpan[] = [];
    const rowPixelColors: string[] = [];
    let currentColor = '';
    let currentRun = '';

    for (let col = 0; col < columns; col += 1) {
      const offset = (row * columns + col) * 4;
      const alpha = rgba[offset + 3] / 255;
      const r = adjustChannel(rgba[offset], brightnessOffset, contrastFactor);
      const g = adjustChannel(rgba[offset + 1], brightnessOffset, contrastFactor);
      const b = adjustChannel(rgba[offset + 2], brightnessOffset, contrastFactor);

      const luminance = computeLuminance(r, g, b) * alpha;
      const charIndex = Math.round((luminance / 255) * charMaxIndex);
      const char =
        alpha < 0.03
          ? ' '
          : chars[Math.max(0, Math.min(charMaxIndex, charIndex))];

      rowChars += char;

      if (isRgbMode) {
        const rr = Math.round(r * alpha);
        const gg = Math.round(g * alpha);
        const bb = Math.round(b * alpha);
        const color = `rgb(${rr},${gg},${bb})`;

        rowPixelColors.push(color);

        if (color === currentColor) {
          currentRun += char;
        } else {
          if (currentRun.length > 0) {
            rowSpans.push({ text: currentRun, color: currentColor });
          }
          currentColor = color;
          currentRun = char;
        }
      }
    }

    lines.push(rowChars);

    if (isRgbMode) {
      if (currentRun.length > 0) {
        rowSpans.push({ text: currentRun, color: currentColor });
      }
      coloredLines.push(rowSpans);
      pixelColors.push(rowPixelColors);
    }
  }

  const renderTimeMs = Math.max(0.1, Number((performance.now() - startTime).toFixed(1)));

  return {
    columns,
    rows,
    lines,
    plainText: lines.join('\n'),
    coloredLines,
    pixelColors,
    foregroundColor,
    renderTimeMs,
  };
}

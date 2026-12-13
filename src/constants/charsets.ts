import {
  CharacterPreset,
  ColorMode,
  ConversionSettings,
  PlaybackSpeed,
} from '../types/ascii';

export const APP_VERSION = 'v0.3.0';

export const SUPPORTED_IMAGE_MIME_TYPES = [
  'image/png',
  'image/jpeg',
  'image/webp',
] as const;

export const SUPPORTED_FORMAT_LABELS = ['PNG', 'JPG', 'JPEG', 'WEBP'] as const;

export const SUPPORTED_FILE_ACCEPT = '.png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp';

export const MAX_IMAGE_FILE_SIZE_BYTES = 25 * 1024 * 1024; // 25 MB safety limit

export const SUPPORTED_VIDEO_MIME_TYPES = ['video/mp4', 'video/webm'] as const;

export const SUPPORTED_VIDEO_FORMAT_LABELS = ['MP4', 'WEBM'] as const;

export const SUPPORTED_VIDEO_ACCEPT = '.mp4,.webm,video/mp4,video/webm';

export const MAX_VIDEO_FILE_SIZE_BYTES = 250 * 1024 * 1024; // 250 MB safety limit

export const VIDEO_PLAYBACK_SPEEDS: PlaybackSpeed[] = [0.5, 1, 1.5, 2];

export const OUTPUT_WIDTH_LIMITS = {
  min: 24,
  max: 180,
  step: 2,
} as const;

/**
 * Safe limits for the ASCII sample grid. Tall sources can otherwise request a
 * Canvas larger than the browser can allocate.
 */
export const OUTPUT_GRID_LIMITS = {
  maxRows: 2400,
  maxPixels: 360_000,
} as const;

export const BRIGHTNESS_LIMITS = {
  min: -100,
  max: 100,
  step: 1,
} as const;

export const CONTRAST_LIMITS = {
  min: -100,
  max: 100,
  step: 1,
} as const;

export const LETTER_SPACING_LIMITS = {
  min: -0.05,
  max: 0.4,
  step: 0.01,
} as const;

export const PREVIEW_SCALE_LIMITS = {
  min: 60,
  max: 180,
  step: 10,
} as const;

export const BASE_PREVIEW_FONT_SIZE_PX = 10;

/**
 * Monospace font cells are taller than they are wide (~1:2).
 * Multiplying the target row count by this factor keeps circular/square shapes proportional.
 */
export const TERMINAL_CHAR_ASPECT_RATIO = 0.5;

export const COLOR_MODE_OPTIONS: Array<{
  id: ColorMode;
  label: string;
  description: string;
  fixedColor: string | null;
}> = [
  {
    id: 'rgb',
    label: 'Full RGB',
    description: 'Preserve source pixel RGB colours per character',
    fixedColor: null,
  },
  {
    id: 'monochrome',
    label: 'Monochrome',
    description: 'Single customizable foreground colour',
    fixedColor: null,
  },
  {
    id: 'green-phosphor',
    label: 'Green Phosphor',
    description: 'Classic P1 green CRT terminal phosphor (#33FF66)',
    fixedColor: '#33ff66',
  },
  {
    id: 'amber-terminal',
    label: 'Amber Terminal',
    description: 'Warm P3 amber CRT terminal phosphor (#FFB000)',
    fixedColor: '#ffb000',
  },
];

export const MONOCHROME_SWATCHES = [
  '#e8f5ec',
  '#ffffff',
  '#8be9fd',
  '#ff79c6',
  '#ff5555',
] as const;

export const BACKGROUND_SWATCHES = [
  '#040805',
  '#000000',
  '#0d1117',
  '#140e06',
  '#f4f4f0',
] as const;

export const CHARACTER_PRESETS: CharacterPreset[] = [
  {
    id: 'standard',
    label: 'Standard CRT',
    description: 'Balanced 10-step ramp for crisp terminal detail',
    charset: ' .:-=+*#%@',
  },
  {
    id: 'dense',
    label: 'Dense Matrix',
    description: 'High-resolution 68-step tonal ramp for photography',
    charset: " .'`^\",:;Il!i><~+_-?][}{1)(|/tfjrxnuvczXYUJCLQ0OZmwqpdbkhao*#MW&8%B@$",
  },
  {
    id: 'blocks',
    label: 'Shade Blocks',
    description: 'DOS / ANSI half-tone block density characters',
    charset: ' ░▒▓█',
  },
  {
    id: 'minimal',
    label: 'Minimal Line',
    description: 'High-contrast sparse glyph ramp',
    charset: ' .:+*#',
  },
  {
    id: 'binary',
    label: 'Binary Stream',
    description: '2-tone high-contrast 0/1 telemetry style',
    charset: ' 01',
  },
  {
    id: 'retro-box',
    label: 'Technical Grid',
    description: 'Geometric ASCII drafting glyphs',
    charset: ' .,:;oxOX#',
  },
];

export const DEFAULT_CONVERSION_SETTINGS: ConversionSettings = {
  presetId: 'standard',
  charset: CHARACTER_PRESETS[0].charset,
  outputWidth: 96,
  brightness: 0,
  contrast: 0,
  colorMode: 'green-phosphor',
  monochromeColor: '#e8f5ec',
  backgroundColor: '#040805',
  transparentBackground: false,
  letterSpacing: 0,
  previewScale: 100,
};

export type WorkspaceMode = 'image' | 'video' | 'gif';

export type ColorMode =
  | 'rgb'
  | 'monochrome'
  | 'green-phosphor'
  | 'amber-terminal';

export type SystemStatus = 'idle' | 'loading' | 'processing' | 'ready' | 'error';

export type PlaybackSpeed = 0.5 | 1 | 1.5 | 2;

export type CharacterPresetId =
  | 'standard'
  | 'dense'
  | 'blocks'
  | 'minimal'
  | 'binary'
  | 'retro-box'
  | 'custom';

export interface CharacterPreset {
  id: Exclude<CharacterPresetId, 'custom'>;
  label: string;
  description: string;
  /** Ordered from darkest (low luminance) to brightest (high luminance). */
  charset: string;
}

export interface ConversionSettings {
  presetId: CharacterPresetId;
  charset: string;
  outputWidth: number;
  brightness: number;
  contrast: number;
  colorMode: ColorMode;
  monochromeColor: string;
  backgroundColor: string;
  transparentBackground: boolean;
  /** Extra spacing between monospace characters in em units (e.g. -0.05 to 0.4). */
  letterSpacing: number;
  /** Preview font scale percentage (60 to 180, where 100 = 10px base). */
  previewScale: number;
}

export interface LoadedImage {
  element: HTMLImageElement;
  fileName: string;
  fileSize: number;
  mimeType: string;
  width: number;
  height: number;
  objectUrl: string;
}

export interface LoadedVideo {
  element: HTMLVideoElement;
  fileName: string;
  fileSize: number;
  mimeType: string;
  width: number;
  height: number;
  duration: number;
  objectUrl: string;
}

export interface PixelSampleGrid {
  columns: number;
  rows: number;
  /** Flat RGBA buffer of length columns * rows * 4 */
  rgba: Uint8ClampedArray;
}

export interface AsciiColorSpan {
  text: string;
  color: string;
}

export interface AsciiOutput {
  columns: number;
  rows: number;
  lines: string[];
  plainText: string;
  /** Grouped color runs per line for RGB terminal rendering */
  coloredLines: AsciiColorSpan[][];
  /** Per-cell RGB CSS colors per row for exact Canvas PNG export in RGB mode */
  pixelColors: string[][];
  /** Resolved single foreground color when colorMode is not 'rgb' */
  foregroundColor: string | null;
  renderTimeMs: number;
}

export interface CharsetValidationResult {
  valid: boolean;
  error: string | null;
}

export interface VideoTelemetry {
  columns: number;
  rows: number;
  renderTimeMs: number;
  fps: number | null;
}

export type VideoExportStage =
  | 'preparing'
  | 'recording'
  | 'finalizing'
  | 'cancelled'
  | 'completed';

export interface VideoExportProgress {
  currentFrame: number;
  totalFrames: number;
  percentage: number;
  elapsedMs: number;
  stage: VideoExportStage;
}

export interface VideoExportOptions {
  fps?: number;
  videoBitsPerSecond?: number;
  signal?: AbortSignal;
  onProgress?: (progress: VideoExportProgress) => void;
}

export interface VideoExportResult {
  blob: Blob;
  fileName: string;
  mimeType: string;
  frameCount: number;
  fps: number;
  durationSeconds: number;
  width: number;
  height: number;
}

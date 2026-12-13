import { AsciiOutput, ColorMode, ConversionSettings } from './ascii';

export type VideoAnimationFps = 5 | 10 | 15 | 24;

/** Colour data needed to reproduce an animation in a later export. */
export interface AsciiAnimationColors {
  colorMode: ColorMode;
  foregroundColor: string | null;
  monochromeColor: string;
  backgroundColor: string;
  transparentBackground: boolean;
}

export interface AsciiAnimationSource {
  fileName: string;
  width: number;
  height: number;
  durationSeconds: number;
  fps: number;
  /** GIF loop count when the source was a GIF. 0 means loop forever. */
  loopCount?: number;
}

/**
 * Ordered ASCII frames plus everything Phase 6C.3 needs to export them.
 */
export interface AsciiAnimationData {
  frames: AsciiOutput[];
  columns: number;
  rows: number;
  frameDelayMs: number;
  /** Per-frame delays when the source timing is not uniform (GIF import). */
  frameDelaysMs?: number[];
  totalDurationMs: number;
  fps: number;
  colors: AsciiAnimationColors;
  settings: ConversionSettings;
  source: AsciiAnimationSource;
}

import { PlaybackSpeed } from './ascii';

/** One fully composited GIF frame, ready to be converted to ASCII. */
export interface GifFrame {
  /** RGBA pixels of the whole logical screen, top-left origin. */
  rgba: Uint8ClampedArray;
  /** How long this frame stays on screen, in milliseconds. */
  delayMs: number;
  /** Start time of this frame on the animation timeline, in milliseconds. */
  startTimeMs: number;
}

export interface DecodedGif {
  width: number;
  height: number;
  frames: GifFrame[];
  /** Number of full animation passes. 0 means loop forever. */
  loopCount: number;
  totalDurationMs: number;
}

export interface LoadedGif extends DecodedGif {
  fileName: string;
  fileSize: number;
  mimeType: string;
}

export interface GifProcessingProgress {
  current: number;
  total: number;
}

export type GifPlaybackSpeed = PlaybackSpeed;

export interface GifTelemetry {
  columns: number;
  rows: number;
  renderTimeMs: number;
}

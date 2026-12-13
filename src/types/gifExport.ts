export type GifExportFpsOption = 'original' | 5 | 10 | 15 | 24 | 30;

export type GifExportSizeOption = 'original' | 'small' | 'medium' | 'large' | 'custom';

export type GifExportColorOption =
  | 'original'
  | 'monochrome'
  | 'green-phosphor'
  | 'amber-terminal';

export type GifExportLoopOption = 'infinite' | 'once';

export type GifExportBackgroundOption = 'transparent' | 'current';

export type GifExportStage =
  | 'preparing'
  | 'rendering'
  | 'encoding'
  | 'finalizing'
  | 'completed'
  | 'cancelled';

export interface GifExportOptions {
  fps: GifExportFpsOption;
  size: GifExportSizeOption;
  customWidth?: number;
  customHeight?: number;
  color: GifExportColorOption;
  loop: GifExportLoopOption;
  background: GifExportBackgroundOption;
}

export interface GifExportProgress {
  stage: GifExportStage;
  currentFrame: number;
  totalFrames: number;
  percentage: number;
  elapsedMs: number;
}

export interface GifExportResult {
  blob: Blob;
  fileName: string;
  width: number;
  height: number;
  frameCount: number;
  fps: number;
  durationMs: number;
}

export interface GifExportScheduleFrame {
  /** Index into the source animation frames. */
  sourceFrameIndex: number;
  /** Screen time for this frame in milliseconds (GIF delay). */
  delayMs: number;
}

export interface GifExportPlan {
  width: number;
  height: number;
  frames: GifExportScheduleFrame[];
  fps: number;
  durationMs: number;
  loop: GifExportLoopOption;
  transparent: boolean;
}

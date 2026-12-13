import { AsciiAnimationData } from '../../types/animation';
import {
  GifExportColorOption,
  GifExportFpsOption,
  GifExportOptions,
  GifExportPlan,
  GifExportSizeOption,
  GifExportStage,
} from '../../types/gifExport';

export const GIF_EXPORT_FPS_OPTIONS: GifExportFpsOption[] = [
  'original',
  5,
  10,
  15,
  24,
  30,
];

export const GIF_EXPORT_SIZE_OPTIONS: Array<{
  value: Exclude<GifExportSizeOption, 'custom'>;
  label: string;
  scale: number;
}> = [
  { value: 'original', label: 'Original', scale: 1 },
  { value: 'small', label: 'Small', scale: 0.5 },
  { value: 'medium', label: 'Medium', scale: 0.75 },
  { value: 'large', label: 'Large', scale: 1.25 },
];

export const GIF_EXPORT_COLOR_OPTIONS: Array<{
  value: GifExportColorOption;
  label: string;
}> = [
  { value: 'original', label: 'Preserve original colours' },
  { value: 'monochrome', label: 'Monochrome' },
  { value: 'green-phosphor', label: 'Green Phosphor' },
  { value: 'amber-terminal', label: 'Amber Terminal' },
];

/**
 * GIF limits keep memory bounded during rendering and encoding. The total
 * pixel budget also keeps an exported GIF re-importable by the app's decoder.
 */
export const GIF_EXPORT_LIMITS = {
  maxFrames: 180,
  maxEdgePx: 1200,
  minEdgePx: 32,
  maxPixelsPerFrame: 1_440_000,
  maxTotalPixels: 24_000_000,
} as const;

interface ScheduleFrame {
  sourceFrameIndex: number;
  delayMs: number;
}

export interface GifExportSchedule {
  frames: ScheduleFrame[];
  fps: number;
  durationMs: number;
}

function sourceFrameDelays(animation: AsciiAnimationData): number[] {
  if (
    animation.frameDelaysMs &&
    animation.frameDelaysMs.length === animation.frames.length
  ) {
    return animation.frameDelaysMs.map((delay) =>
      Number.isFinite(delay) && delay > 0 ? delay : animation.frameDelayMs || 100,
    );
  }

  const fallback =
    Number.isFinite(animation.frameDelayMs) && animation.frameDelayMs > 0
      ? animation.frameDelayMs
      : 100;
  return animation.frames.map(() => fallback);
}

export function resolveGifExportDimensions(
  naturalWidth: number,
  naturalHeight: number,
  options: Pick<GifExportOptions, 'size' | 'customWidth' | 'customHeight'>,
): { width: number; height: number } {
  if (options.size === 'custom') {
    const width = Math.round(options.customWidth ?? naturalWidth);
    const height = Math.round(options.customHeight ?? naturalHeight);
    return { width, height };
  }

  const preset = GIF_EXPORT_SIZE_OPTIONS.find((item) => item.value === options.size);
  const scale = preset?.scale ?? 1;
  return {
    width: Math.max(1, Math.round(naturalWidth * scale)),
    height: Math.max(1, Math.round(naturalHeight * scale)),
  };
}

/**
 * Builds the ordered export frames. "Original" keeps every source frame and
 * its own delay. A numeric rate resamples the timeline evenly.
 */
export function buildGifExportSchedule(
  animation: AsciiAnimationData,
  fpsOption: GifExportFpsOption,
): GifExportSchedule {
  if (animation.frames.length === 0) {
    throw new Error('There are no ASCII frames to export.');
  }

  const delays = sourceFrameDelays(animation);
  const sourceDurationMs = delays.reduce((sum, delay) => sum + delay, 0);

  if (fpsOption === 'original') {
    if (animation.frames.length > GIF_EXPORT_LIMITS.maxFrames) {
      throw new Error(
        `This animation has ${animation.frames.length} frames. GIF export is limited to ${GIF_EXPORT_LIMITS.maxFrames} frames. Choose a lower frame rate.`,
      );
    }

    return {
      frames: delays.map((delayMs, index) => ({
        sourceFrameIndex: index,
        delayMs: Math.max(10, Math.round(delayMs)),
      })),
      fps: sourceDurationMs > 0
        ? (animation.frames.length * 1000) / sourceDurationMs
        : 10,
      durationMs: sourceDurationMs,
    };
  }

  const periodMs = 1000 / fpsOption;
  let frameCount = Math.max(1, Math.round(sourceDurationMs / periodMs));
  if (frameCount > GIF_EXPORT_LIMITS.maxFrames) {
    throw new Error(
      `At ${fpsOption} FPS this animation needs ${frameCount} frames. GIF export is limited to ${GIF_EXPORT_LIMITS.maxFrames} frames. Choose a lower frame rate.`,
    );
  }
  frameCount = Math.min(frameCount, GIF_EXPORT_LIMITS.maxFrames);

  const cumulative: number[] = [];
  let running = 0;
  for (const delay of delays) {
    cumulative.push(running);
    running += delay;
  }

  const frames: ScheduleFrame[] = [];
  let sourceIndex = 0;
  for (let frame = 0; frame < frameCount; frame += 1) {
    const timeMs = frame * periodMs;
    while (
      sourceIndex < delays.length - 1 &&
      timeMs >= cumulative[sourceIndex] + delays[sourceIndex]
    ) {
      sourceIndex += 1;
    }
    frames.push({
      sourceFrameIndex: sourceIndex,
      delayMs: Math.max(10, Math.round(periodMs)),
    });
  }

  const durationMs = frames.reduce((sum, frame) => sum + frame.delayMs, 0);
  return {
    frames,
    fps: durationMs > 0 ? (frames.length * 1000) / durationMs : fpsOption,
    durationMs,
  };
}

/**
 * Returns a user-readable blocking error, or null when the plan is safe.
 */
export function validateGifExportPlan(plan: GifExportPlan): string | null {
  const { width, height, frames } = plan;

  if (frames.length === 0) {
    return 'There are no frames to export.';
  }
  if (frames.length > GIF_EXPORT_LIMITS.maxFrames) {
    return `GIF export is limited to ${GIF_EXPORT_LIMITS.maxFrames} frames. Choose a lower frame rate.`;
  }
  if (!Number.isInteger(width) || !Number.isInteger(height)) {
    return 'Output width and height must be whole numbers.';
  }
  if (width < GIF_EXPORT_LIMITS.minEdgePx || height < GIF_EXPORT_LIMITS.minEdgePx) {
    return `Output size must be at least ${GIF_EXPORT_LIMITS.minEdgePx} × ${GIF_EXPORT_LIMITS.minEdgePx} px.`;
  }
  if (width > GIF_EXPORT_LIMITS.maxEdgePx || height > GIF_EXPORT_LIMITS.maxEdgePx) {
    return `Output size cannot exceed ${GIF_EXPORT_LIMITS.maxEdgePx} px on either edge. Choose a smaller size.`;
  }

  const pixelsPerFrame = width * height;
  if (pixelsPerFrame > GIF_EXPORT_LIMITS.maxPixelsPerFrame) {
    return `Each frame would have ${pixelsPerFrame.toLocaleString()} pixels. The limit is ${GIF_EXPORT_LIMITS.maxPixelsPerFrame.toLocaleString()} per frame.`;
  }

  const totalPixels = pixelsPerFrame * frames.length;
  if (totalPixels > GIF_EXPORT_LIMITS.maxTotalPixels) {
    return `This export needs ${(totalPixels / 1_000_000).toFixed(1)} million pixels. The memory limit is ${(GIF_EXPORT_LIMITS.maxTotalPixels / 1_000_000).toFixed(0)} million. Choose a smaller size or lower frame rate.`;
  }

  return null;
}

/**
 * Resolves timing and dimensions into one validated export plan.
 */
export function buildGifExportPlan(
  animation: AsciiAnimationData,
  options: GifExportOptions,
  naturalWidth: number,
  naturalHeight: number,
): GifExportPlan {
  if (!Number.isFinite(naturalWidth) || !Number.isFinite(naturalHeight)) {
    throw new Error('The ASCII output size is not available for GIF export.');
  }

  const schedule = buildGifExportSchedule(animation, options.fps);
  const dimensions = resolveGifExportDimensions(
    naturalWidth,
    naturalHeight,
    options,
  );
  const plan: GifExportPlan = {
    width: dimensions.width,
    height: dimensions.height,
    frames: schedule.frames,
    fps: schedule.fps,
    durationMs: schedule.durationMs,
    loop: options.loop,
    transparent: options.background === 'transparent',
  };

  const error = validateGifExportPlan(plan);
  if (error) throw new Error(error);
  return plan;
}

export function buildGifExportFilename(
  sourceFileName: string,
  plan: Pick<GifExportPlan, 'width' | 'height' | 'fps'>,
  color: GifExportColorOption,
): string {
  const base =
    sourceFileName
      .replace(/\.[^.]+$/, '')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9-_]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'ascii-art';
  const colorTag = color === 'original' ? 'source-colour' : color;
  const fps = Math.max(1, Math.round(plan.fps));
  return `${base}_ascii-gif-${plan.width}x${plan.height}-${fps}fps-${colorTag}.gif`;
}

export function getGifExportStageLabel(stage: GifExportStage): string {
  switch (stage) {
    case 'preparing':
      return 'Preparing';
    case 'rendering':
      return 'Rendering frames';
    case 'encoding':
      return 'Encoding GIF';
    case 'finalizing':
      return 'Finalizing';
    case 'completed':
      return 'Completed';
    case 'cancelled':
      return 'Cancelled';
    default:
      return 'Preparing';
  }
}

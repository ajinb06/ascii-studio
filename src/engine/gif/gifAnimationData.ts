import { AsciiAnimationData } from '../../types/animation';
import { AsciiOutput, ConversionSettings } from '../../types/ascii';
import { LoadedGif } from '../../types/gif';
import { createAnimationColors } from '../video/videoAnimation';

/**
 * Builds the shared animation structure from already converted GIF frames.
 * GIF frame delays can differ, so they are kept per frame as well as averaged
 * into `frameDelayMs` for the shared player.
 */
export function buildGifAnimationData(
  gif: LoadedGif,
  frames: AsciiOutput[],
  settings: ConversionSettings,
): AsciiAnimationData | null {
  if (frames.length === 0 || frames.length !== gif.frames.length) {
    return null;
  }

  const frameDelaysMs = gif.frames.map((frame) =>
    Number.isFinite(frame.delayMs) && frame.delayMs > 0 ? frame.delayMs : 100,
  );
  const totalDurationMs = frameDelaysMs.reduce((sum, delay) => sum + delay, 0);
  const first = frames[0];

  return {
    frames,
    columns: first.columns,
    rows: first.rows,
    frameDelayMs: Math.max(10, Math.round(totalDurationMs / frames.length)),
    frameDelaysMs,
    totalDurationMs,
    fps: totalDurationMs > 0 ? (frames.length * 1000) / totalDurationMs : 10,
    colors: createAnimationColors(settings),
    settings: { ...settings },
    source: {
      fileName: gif.fileName,
      width: gif.width,
      height: gif.height,
      durationSeconds: totalDurationMs / 1000,
      fps: totalDurationMs > 0 ? (frames.length * 1000) / totalDurationMs : 10,
      loopCount: gif.loopCount,
    },
  };
}

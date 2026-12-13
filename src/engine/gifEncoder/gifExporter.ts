import { AsciiAnimationData } from '../../types/animation';
import {
  AsciiOutput,
  ColorMode,
  ConversionSettings,
} from '../../types/ascii';
import {
  GifExportOptions,
  GifExportProgress,
  GifExportResult,
} from '../../types/gifExport';
import { resolveForegroundColor } from '../asciiConverter';
import {
  computeAsciiCanvasLayout,
  paintAsciiToCanvas,
} from '../exporters';
import {
  buildGifExportFilename,
  buildGifExportPlan,
} from './gifExportPlan';
import {
  GifExportCancelledError,
  runGifExport,
} from './gifExportRunner';

interface GifExportRuntimeOptions {
  signal?: AbortSignal;
  onProgress?: (progress: GifExportProgress) => void;
  /** Test seam: overrides the UI yield between frames. */
  yieldToUi?: () => Promise<void>;
}

interface RenderSettings {
  settings: ConversionSettings;
  foregroundOverride: string | null;
}

function resolveRenderSettings(
  animation: AsciiAnimationData,
  options: GifExportOptions,
): RenderSettings {
  const settings: ConversionSettings = { ...animation.settings };
  let foregroundOverride: string | null = null;

  let colorMode: ColorMode = settings.colorMode;
  if (options.color !== 'original') {
    colorMode = options.color;
    foregroundOverride =
      resolveForegroundColor(
        colorMode,
        animation.colors.monochromeColor || settings.monochromeColor,
      ) ?? null;
  }
  settings.colorMode = colorMode;
  if (colorMode === 'monochrome') {
    settings.monochromeColor =
      animation.colors.monochromeColor || settings.monochromeColor;
  }

  if (options.background === 'transparent') {
    settings.transparentBackground = true;
  } else {
    settings.transparentBackground = false;
    settings.backgroundColor =
      animation.colors.backgroundColor || settings.backgroundColor;
  }

  return { settings, foregroundOverride };
}

function withForeground(
  frame: AsciiOutput,
  foregroundOverride: string | null,
): AsciiOutput {
  if (!foregroundOverride || frame.foregroundColor === foregroundOverride) {
    return frame;
  }
  return { ...frame, foregroundColor: foregroundOverride };
}

/**
 * Exports any shared ASCII animation to a real animated GIF.
 *
 * The GIF is rendered from ASCII frames only. One source Canvas and one target
 * Canvas are reused, and the encoder streams frames so RGBA data is not kept
 * for the whole animation.
 */
export async function exportAsciiAnimationToGif(
  animation: AsciiAnimationData | null,
  options: GifExportOptions,
  runtime: GifExportRuntimeOptions = {},
): Promise<GifExportResult> {
  if (!animation || animation.frames.length === 0) {
    throw new Error('There is no ASCII animation to export.');
  }
  if (runtime.signal?.aborted) {
    throw new GifExportCancelledError();
  }

  const { settings, foregroundOverride } = resolveRenderSettings(animation, options);

  const measureCanvas = document.createElement('canvas');
  const measureContext = measureCanvas.getContext('2d');
  if (!measureContext) {
    throw new Error('This browser cannot create a Canvas for GIF export.');
  }

  const naturalLayout = computeAsciiCanvasLayout(
    animation.columns,
    animation.rows,
    settings,
    measureContext,
  );
  measureCanvas.width = 0;
  measureCanvas.height = 0;

  const plan = buildGifExportPlan(
    animation,
    options,
    naturalLayout.canvasWidth,
    naturalLayout.canvasHeight,
  );

  const startMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
  runtime.onProgress?.({
    stage: 'preparing',
    currentFrame: 0,
    totalFrames: plan.frames.length,
    percentage: 0,
    elapsedMs: 0,
  });

  const sourceCanvas = document.createElement('canvas');
  sourceCanvas.width = naturalLayout.canvasWidth;
  sourceCanvas.height = naturalLayout.canvasHeight;
  const sourceContext = sourceCanvas.getContext('2d');
  if (!sourceContext) {
    sourceCanvas.width = 0;
    sourceCanvas.height = 0;
    throw new Error('Could not prepare the Canvas for GIF frames.');
  }

  const targetCanvas = document.createElement('canvas');
  targetCanvas.width = plan.width;
  targetCanvas.height = plan.height;
  const targetContext = targetCanvas.getContext('2d', {
    willReadFrequently: true,
  });
  if (!targetContext) {
    sourceCanvas.width = 0;
    sourceCanvas.height = 0;
    targetCanvas.width = 0;
    targetCanvas.height = 0;
    throw new Error('Could not prepare the GIF output Canvas.');
  }

  try {
    const { blob, frameCount } = await runGifExport({
      plan,
      signal: runtime.signal,
      onProgress: runtime.onProgress,
      yieldToUi: runtime.yieldToUi,
      renderFrame: (scheduleFrame) => {
        const frame = animation.frames[scheduleFrame.sourceFrameIndex];
        if (!frame) {
          throw new Error('A GIF export frame is missing from the animation.');
        }

        paintAsciiToCanvas(
          sourceContext,
          withForeground(frame, foregroundOverride),
          settings,
          naturalLayout,
        );

        targetContext.clearRect(0, 0, plan.width, plan.height);
        targetContext.imageSmoothingEnabled = true;
        targetContext.imageSmoothingQuality = 'high';
        targetContext.drawImage(sourceCanvas, 0, 0, plan.width, plan.height);
        return targetContext.getImageData(0, 0, plan.width, plan.height).data;
      },
    });

    const result: GifExportResult = {
      blob,
      fileName: buildGifExportFilename(
        animation.source.fileName,
        plan,
        options.color,
      ),
      width: plan.width,
      height: plan.height,
      frameCount,
      fps: plan.fps,
      durationMs: plan.durationMs,
    };

    const elapsedMs = Math.max(
      0,
      Math.round(
        (typeof performance !== 'undefined' ? performance.now() : Date.now()) -
          startMs,
      ),
    );
    runtime.onProgress?.({
      stage: 'completed',
      currentFrame: frameCount,
      totalFrames: plan.frames.length,
      percentage: 100,
      elapsedMs,
    });

    return result;
  } finally {
    sourceCanvas.width = 0;
    sourceCanvas.height = 0;
    targetCanvas.width = 0;
    targetCanvas.height = 0;
  }
}

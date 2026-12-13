import { useEffect, useMemo, useRef, useState } from 'react';
import { computeAsciiCanvasLayout, exportAsciiAnimationToGif, triggerBlobDownload } from '../engine';
import {
  GIF_EXPORT_COLOR_OPTIONS,
  GIF_EXPORT_FPS_OPTIONS,
  GIF_EXPORT_LIMITS,
  GIF_EXPORT_SIZE_OPTIONS,
  buildGifExportPlan,
  getGifExportStageLabel,
} from '../engine/gifEncoder/gifExportPlan';
import { useDialogFocus } from '../hooks/useDialogFocus';
import { AsciiAnimationData } from '../types/animation';
import {
  GifExportBackgroundOption,
  GifExportColorOption,
  GifExportFpsOption,
  GifExportLoopOption,
  GifExportOptions,
  GifExportProgress,
  GifExportResult,
  GifExportSizeOption,
} from '../types/gifExport';
import { formatByteSize } from './videoExportUi';

type ExportStatus = 'idle' | 'working' | 'success' | 'error' | 'cancelled';

interface GifExportDialogProps {
  open: boolean;
  animation: AsciiAnimationData | null;
  onClose: () => void;
  /** Called when an export starts, so players can pause first. */
  onBeforeStart?: () => void;
}

function measureNaturalSize(
  animation: AsciiAnimationData,
): { width: number; height: number } | null {
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d');
  if (!context) return null;

  try {
    const layout = computeAsciiCanvasLayout(
      animation.columns,
      animation.rows,
      animation.settings,
      context,
    );
    return { width: layout.canvasWidth, height: layout.canvasHeight };
  } catch {
    return null;
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}

function formatElapsed(milliseconds: number): string {
  const seconds = Math.max(0, milliseconds) / 1000;
  if (seconds < 60) return `${seconds.toFixed(1)} s`;
  const minutes = Math.floor(seconds / 60);
  return `${minutes}m ${Math.round(seconds % 60)}s`;
}

export function GifExportDialog({
  open,
  animation,
  onClose,
  onBeforeStart,
}: GifExportDialogProps) {
  const [fps, setFps] = useState<GifExportFpsOption>('original');
  const [size, setSize] = useState<GifExportSizeOption>('original');
  const [customWidth, setCustomWidth] = useState(640);
  const [customHeight, setCustomHeight] = useState(360);
  const [color, setColor] = useState<GifExportColorOption>('original');
  const [loop, setLoop] = useState<GifExportLoopOption>('infinite');
  const [background, setBackground] =
    useState<GifExportBackgroundOption>('current');
  const [status, setStatus] = useState<ExportStatus>('idle');
  const [progress, setProgress] = useState<GifExportProgress | null>(null);
  const [result, setResult] = useState<GifExportResult | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);

  const abortRef = useRef<AbortController | null>(null);
  const previewUrlRef = useRef<string | null>(null);
  const startTimeRef = useRef(0);
  const panelRef = useRef<HTMLDivElement | null>(null);

  const isExporting = status === 'working';

  const naturalSize = useMemo(
    () => (animation && open ? measureNaturalSize(animation) : null),
    [animation, open],
  );

  const options: GifExportOptions = {
    fps,
    size,
    customWidth,
    customHeight,
    color,
    loop,
    background,
  };

  const estimate = useMemo(() => {
    if (!animation || !naturalSize) {
      return {
        plan: null,
        error: animation ? 'Could not measure the ASCII output.' : 'No animation is ready to export.',
      };
    }
    try {
      return {
        plan: buildGifExportPlan(
          animation,
          options,
          naturalSize.width,
          naturalSize.height,
        ),
        error: null as string | null,
      };
    } catch (err) {
      return {
        plan: null,
        error: err instanceof Error ? err.message : 'These export settings cannot be used.',
      };
    }
  }, [
    animation,
    naturalSize,
    fps,
    size,
    customWidth,
    customHeight,
    color,
    loop,
    background,
  ]);

  const clearPreview = () => {
    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = null;
    }
    setPreviewUrl(null);
  };

  // Reset the dialog whenever it opens for an animation.
  useEffect(() => {
    if (!open) {
      abortRef.current?.abort();
      abortRef.current = null;
      return;
    }

    setFps('original');
    setSize('original');
    setColor('original');
    setLoop(
      animation?.source.loopCount !== undefined && animation.source.loopCount !== 0
        ? 'once'
        : 'infinite',
    );
    setBackground('current');
    setStatus('idle');
    setProgress(null);
    setResult(null);
    setError(null);
    clearPreview();

    if (animation && naturalSize) {
      setCustomWidth(naturalSize.width);
      setCustomHeight(naturalSize.height);
    } else if (animation) {
      setCustomWidth(640);
      setCustomHeight(360);
    }
  }, [open, animation]);

  // Revoke the preview URL when the dialog unmounts.
  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      if (previewUrlRef.current) {
        URL.revokeObjectURL(previewUrlRef.current);
        previewUrlRef.current = null;
      }
    };
  }, []);

  useDialogFocus({
    open,
    panelRef,
    onEscape: onClose,
    escapeEnabled: !isExporting,
  });

  useEffect(() => {
    if (status !== 'working') return;
    const timer = window.setInterval(() => setTick((value) => value + 1), 250);
    return () => window.clearInterval(timer);
  }, [status]);

  if (!open) return null;

  const handleStart = async () => {
    if (!animation || !estimate.plan || isExporting) return;

    onBeforeStart?.();
    clearPreview();
    setResult(null);
    setError(null);
    setProgress(null);
    setStatus('working');
    startTimeRef.current = performance.now();

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const exportResult = await exportAsciiAnimationToGif(animation, options, {
        signal: controller.signal,
        onProgress: setProgress,
      });

      if (controller.signal.aborted) return;

      const url = URL.createObjectURL(exportResult.blob);
      previewUrlRef.current = url;
      setPreviewUrl(url);
      setResult(exportResult);
      setStatus('success');
    } catch (err) {
      if (
        controller.signal.aborted ||
        (err instanceof Error && err.name === 'AbortError')
      ) {
        setStatus('cancelled');
        setError(null);
      } else {
        setStatus('error');
        setError(
          err instanceof Error ? err.message : 'The GIF export failed unexpectedly.',
        );
      }
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
    }
  };

  const handleCancel = () => {
    abortRef.current?.abort();
  };

  const handleClose = () => {
    if (isExporting) return;
    onClose();
  };

  const handleDownload = () => {
    if (!result) return;
    triggerBlobDownload(result.blob, result.fileName);
  };

  const liveElapsed = isExporting
    ? Math.max(progress?.elapsedMs ?? 0, performance.now() - startTimeRef.current)
    : progress?.elapsedMs ?? 0;
  // `tick` intentionally refreshes the elapsed time while export runs.
  void tick;

  const percentage =
    status === 'success' ? 100 : progress?.percentage ?? 0;
  const stageLabel =
    status === 'success'
      ? 'Completed'
      : status === 'cancelled'
        ? 'Cancelled'
        : getGifExportStageLabel(progress?.stage ?? 'preparing');

  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) handleClose();
      }}
    >
      <div
        ref={panelRef}
        className="modal-panel gif-export-panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby="gif-export-title"
        aria-describedby="gif-export-note"
        tabIndex={-1}
      >
        <div className="modal-header">
          <div className="modal-heading">
            <h2 id="gif-export-title" className="modal-title">
              Export Animated GIF
            </h2>
            <p className="modal-subtitle" title={animation?.source.fileName}>
              {animation ? animation.source.fileName : 'No animation ready'}
            </p>
          </div>
          <button
            type="button"
            className="modal-close"
            onClick={handleClose}
            disabled={isExporting}
            aria-label="Close GIF export panel"
            title={isExporting ? 'Cancel the export before closing' : 'Close GIF export panel'}
          >
            ×
          </button>
        </div>

        <div className="modal-section">
          <div className="control-label-row">
            <span className="control-label">Frame rate</span>
            <span className="control-readout">
              {estimate.plan ? `${estimate.plan.frames.length} frames` : '—'}
            </span>
          </div>
          <div className="fps-group" role="group" aria-label="GIF export frame rate">
            {GIF_EXPORT_FPS_OPTIONS.map((option) => (
              <button
                key={String(option)}
                type="button"
                className={`fps-btn ${fps === option ? 'is-active' : ''}`}
                onClick={() => setFps(option)}
                disabled={isExporting}
                aria-pressed={fps === option}
                title={
                  option === 'original'
                    ? 'Use the source animation timing'
                    : `Resample at ${option} frames per second`
                }
              >
                {option === 'original' ? 'Original' : option}
              </button>
            ))}
          </div>
          <p className="field-hint">
            Original keeps GIF frame delays or the generated video timing.
          </p>
        </div>

        <div className="modal-section">
          <div className="control-label-row">
            <span className="control-label">Output size</span>
            <span className="control-readout">
              {estimate.plan
                ? `${estimate.plan.width} × ${estimate.plan.height} px`
                : '—'}
            </span>
          </div>
          <div className="gif-export-choices" role="group" aria-label="GIF output size">
            {GIF_EXPORT_SIZE_OPTIONS.map((option) => (
              <button
                key={option.value}
                type="button"
                className={`segment-btn ${size === option.value ? 'is-active' : ''}`}
                onClick={() => setSize(option.value)}
                disabled={isExporting}
                aria-pressed={size === option.value}
              >
                {option.label}
              </button>
            ))}
            <button
              type="button"
              className={`segment-btn ${size === 'custom' ? 'is-active' : ''}`}
              onClick={() => {
                if (naturalSize) {
                  setCustomWidth(naturalSize.width);
                  setCustomHeight(naturalSize.height);
                }
                setSize('custom');
              }}
              disabled={isExporting}
              aria-pressed={size === 'custom'}
            >
              Custom
            </button>
          </div>

          {size === 'custom' && (
            <div className="gif-export-custom">
              <label className="gif-export-field">
                <span>Width (px)</span>
                <input
                  type="number"
                  className="retro-input"
                  min={GIF_EXPORT_LIMITS.minEdgePx}
                  max={GIF_EXPORT_LIMITS.maxEdgePx}
                  value={customWidth}
                  onChange={(event) =>
                    setCustomWidth(Number(event.target.value) || 0)
                  }
                  disabled={isExporting}
                />
              </label>
              <label className="gif-export-field">
                <span>Height (px)</span>
                <input
                  type="number"
                  className="retro-input"
                  min={GIF_EXPORT_LIMITS.minEdgePx}
                  max={GIF_EXPORT_LIMITS.maxEdgePx}
                  value={customHeight}
                  onChange={(event) =>
                    setCustomHeight(Number(event.target.value) || 0)
                  }
                  disabled={isExporting}
                />
              </label>
            </div>
          )}
        </div>

        <div className="modal-section">
          <div className="control-label-row">
            <span className="control-label">Colour</span>
          </div>
          <div className="gif-export-choices" role="group" aria-label="GIF colours">
            {GIF_EXPORT_COLOR_OPTIONS.map((option) => (
              <button
                key={option.value}
                type="button"
                className={`segment-btn ${color === option.value ? 'is-active' : ''}`}
                onClick={() => setColor(option.value)}
                disabled={isExporting}
                aria-pressed={color === option.value}
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>

        <div className="modal-section">
          <div className="control-label-row">
            <span className="control-label">Looping</span>
          </div>
          <div className="gif-export-choices" role="group" aria-label="GIF looping">
            <button
              type="button"
              className={`segment-btn ${loop === 'infinite' ? 'is-active' : ''}`}
              onClick={() => setLoop('infinite')}
              disabled={isExporting}
              aria-pressed={loop === 'infinite'}
            >
              Infinite loop
            </button>
            <button
              type="button"
              className={`segment-btn ${loop === 'once' ? 'is-active' : ''}`}
              onClick={() => setLoop('once')}
              disabled={isExporting}
              aria-pressed={loop === 'once'}
            >
              Play once
            </button>
          </div>
        </div>

        <div className="modal-section">
          <div className="control-label-row">
            <span className="control-label">Background</span>
          </div>
          <div className="gif-export-choices" role="group" aria-label="GIF background">
            <button
              type="button"
              className={`segment-btn ${background === 'transparent' ? 'is-active' : ''}`}
              onClick={() => setBackground('transparent')}
              disabled={isExporting}
              aria-pressed={background === 'transparent'}
            >
              Transparent
            </button>
            <button
              type="button"
              className={`segment-btn ${background === 'current' ? 'is-active' : ''}`}
              onClick={() => setBackground('current')}
              disabled={isExporting}
              aria-pressed={background === 'current'}
            >
              Current background
            </button>
          </div>
        </div>

        {estimate.plan && !isExporting && status !== 'success' && (
          <p className="gif-export-summary" role="status">
            Estimated output: {estimate.plan.width} × {estimate.plan.height} px ·{' '}
            {estimate.plan.frames.length} frames ·{' '}
            {Math.round(estimate.plan.fps * 10) / 10} FPS ·{' '}
            {formatElapsed(estimate.plan.durationMs)}
          </p>
        )}

        {estimate.error && !estimate.plan && (
          <p className="field-error" role="alert">
            {estimate.error}
          </p>
        )}

        {error && (
          <p className="field-error" role="alert">
            {error}
          </p>
        )}

        {status === 'cancelled' && (
          <p className="export-notice" role="status">
            GIF export cancelled. No file was downloaded.
          </p>
        )}

        {(isExporting || status === 'success' || status === 'cancelled') && (
          <div className="export-progress-block" aria-live="polite">
            <div className="export-progress-head">
              <span className="export-progress-value">{percentage}%</span>
              <span className="export-progress-stage">{stageLabel}</span>
            </div>
            <div
              className="export-progress-track"
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={percentage}
              aria-label="GIF export progress"
            >
              <span
                className={`export-progress-fill ${isExporting ? 'is-active' : ''}`}
                style={{ width: `${percentage}%` }}
              />
            </div>
            <div className="range-bounds">
              <span>
                {progress
                  ? `${progress.currentFrame} / ${progress.totalFrames} frames`
                  : 'Preparing'}
              </span>
              <span>{formatElapsed(liveElapsed)} elapsed</span>
            </div>
          </div>
        )}

        {status === 'success' && result && (
          <div className="export-result" role="status">
            <div className="export-result-head">
              <span className="export-result-title">GIF ready</span>
              <span className="format-chip">{formatByteSize(result.blob.size)}</span>
            </div>

            {previewUrl && (
              <img
                className="gif-export-preview"
                src={previewUrl}
                alt="Preview of the exported animated GIF"
              />
            )}

            <dl className="meta-list">
              <div className="meta-row">
                <dt className="meta-label">File</dt>
                <dd className="meta-value" title={result.fileName}>
                  {result.fileName}
                </dd>
              </div>
              <div className="meta-row">
                <dt className="meta-label">Dimensions</dt>
                <dd className="meta-value">
                  {result.width} × {result.height} px
                </dd>
              </div>
              <div className="meta-row">
                <dt className="meta-label">Frames</dt>
                <dd className="meta-value">{result.frameCount}</dd>
              </div>
              <div className="meta-row">
                <dt className="meta-label">Frame rate</dt>
                <dd className="meta-value">
                  {Math.round(result.fps * 10) / 10} FPS
                </dd>
              </div>
              <div className="meta-row">
                <dt className="meta-label">Duration</dt>
                <dd className="meta-value">{formatElapsed(result.durationMs)}</dd>
              </div>
              <div className="meta-row">
                <dt className="meta-label">File size</dt>
                <dd className="meta-value">{formatByteSize(result.blob.size)}</dd>
              </div>
            </dl>
          </div>
        )}

        <div className="modal-actions">
          {isExporting ? (
            <button type="button" className="retro-btn is-secondary is-full" onClick={handleCancel}>
              Cancel Export
            </button>
          ) : status === 'success' && result ? (
            <>
              <button type="button" className="retro-btn is-primary" onClick={handleDownload}>
                Download GIF
              </button>
              <button type="button" className="retro-btn is-secondary" onClick={handleStart}>
                Export Again
              </button>
              <button type="button" className="retro-btn is-secondary" onClick={handleClose}>
                Close
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                className="retro-btn is-primary is-full"
                onClick={handleStart}
                disabled={!estimate.plan || !animation}
                title={
                  estimate.plan
                    ? 'Render the ASCII frames and encode an animated GIF'
                    : estimate.error ?? 'No animation ready'
                }
              >
                Export GIF
              </button>
              <button type="button" className="retro-btn is-secondary is-full" onClick={handleClose}>
                Close
              </button>
            </>
          )}
        </div>

        <p className="modal-footnote" id="gif-export-note">
          Exports the ASCII animation only, never the source GIF or video. Encoding
          runs locally in your browser. Maximum {GIF_EXPORT_LIMITS.maxFrames} frames,{' '}
          {GIF_EXPORT_LIMITS.maxEdgePx} px per edge.
        </p>
      </div>
    </div>
  );
}

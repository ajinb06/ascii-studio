import { useEffect, useMemo, useRef, useState } from 'react';
import {
  VideoExportCancelledError,
  detectVideoExportEnvironment,
  exportAsciiVideo,
  triggerBlobDownload,
} from '../engine';
import {
  ConversionSettings,
  LoadedVideo,
  VideoExportProgress,
  VideoExportResult,
} from '../types/ascii';
import { useDialogFocus } from '../hooks/useDialogFocus';
import { formatDuration } from './VideoPlayerControls';
import {
  VIDEO_EXPORT_FPS_OPTIONS,
  VIDEO_EXPORT_FORMAT_LABEL,
  VideoExportFps,
  describeExportSettings,
  formatByteSize,
  getVideoExportAvailability,
  getVideoExportStageLabel,
} from './videoExportUi';

type ExportStatus = 'idle' | 'working' | 'success' | 'error' | 'cancelled';

interface VideoExportDialogProps {
  open: boolean;
  video: LoadedVideo | null;
  settings: ConversionSettings;
  onClose: () => void;
}

export function VideoExportDialog({ open, video, settings, onClose }: VideoExportDialogProps) {
  const [fps, setFps] = useState<VideoExportFps>(30);
  const [status, setStatus] = useState<ExportStatus>('idle');
  const [progress, setProgress] = useState<VideoExportProgress | null>(null);
  const [result, setResult] = useState<VideoExportResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);

  const isExporting = status === 'working';

  // Recheck browser support each time the panel opens.
  const environment = useMemo(
    () => (open ? detectVideoExportEnvironment() : undefined),
    [open],
  );
  const availability = useMemo(
    () => getVideoExportAvailability(video, environment),
    [video, environment],
  );

  useEffect(() => {
    if (!open) {
      abortRef.current?.abort();
      abortRef.current = null;
      setStatus('idle');
      setProgress(null);
      setResult(null);
      setError(null);
      return;
    }
    setStatus('idle');
    setProgress(null);
    setResult(null);
    setError(null);
  }, [open]);

  // Lock page scrolling, trap focus and close on Escape while the panel is open.
  useDialogFocus({
    open,
    panelRef,
    onEscape: onClose,
    escapeEnabled: !isExporting,
  });

  // Never leave a recording running when the panel unmounts.
  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      abortRef.current = null;
    };
  }, []);

  if (!open) return null;

  const canStart = availability.canExport && video !== null && !isExporting;
  const percentage = progress?.percentage ?? 0;
  const stageLabel = getVideoExportStageLabel(
    isExporting ? progress?.stage ?? 'preparing' : status === 'success' ? 'completed' : null,
  );

  const handleStart = async () => {
    if (!video || isExporting || !availability.canExport) return;

    // Snapshot the settings so later edits cannot change this export.
    const settingsSnapshot: ConversionSettings = { ...settings };
    const controller = new AbortController();
    abortRef.current = controller;

    setStatus('working');
    setProgress(null);
    setResult(null);
    setError(null);

    try {
      const exportResult = await exportAsciiVideo(video, settingsSnapshot, {
        fps,
        signal: controller.signal,
        onProgress: setProgress,
      });
      setResult(exportResult);
      setStatus('success');
    } catch (err) {
      if (
        err instanceof VideoExportCancelledError ||
        (err instanceof Error && err.name === 'AbortError')
      ) {
        setStatus('cancelled');
        setError(null);
      } else {
        setStatus('error');
        setError(
          err instanceof Error ? err.message : 'The video export failed unexpectedly.',
        );
      }
    } finally {
      abortRef.current = null;
    }
  };

  const handleCancel = () => {
    abortRef.current?.abort();
  };

  const handleDownload = () => {
    if (!result) return;
    triggerBlobDownload(result.blob, result.fileName);
  };

  const handleClose = () => {
    if (isExporting) return;
    onClose();
  };

  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          handleClose();
        }
      }}
    >
      <div
        ref={panelRef}
        className="modal-panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby="video-export-title"
        aria-describedby="video-export-note"
        tabIndex={-1}
      >
        <div className="modal-header">
          <div className="modal-heading">
            <h2 id="video-export-title" className="modal-title">
              Export ASCII Video
            </h2>
            <p className="modal-subtitle" title={video?.fileName}>
              {video ? video.fileName : 'No video loaded'}
            </p>
          </div>
          <button
            type="button"
            className="modal-close"
            onClick={handleClose}
            disabled={isExporting}
            aria-label="Close export panel"
            title={isExporting ? 'Cancel the export before closing' : 'Close export panel'}
          >
            ×
          </button>
        </div>

        <div className="modal-section">
          <div className="control-label-row">
            <span className="control-label">Output format</span>
            <span className="format-chip">WEBM</span>
          </div>
          <p className="field-hint">
            {VIDEO_EXPORT_FORMAT_LABEL} video only. No audio track is recorded.
          </p>
        </div>

        <div className="modal-section">
          <div className="control-label-row">
            <span className="control-label">Frame rate</span>
            <span className="control-readout">{fps} FPS</span>
          </div>
          <div className="fps-group" role="group" aria-label="Export frame rate">
            {VIDEO_EXPORT_FPS_OPTIONS.map((option) => (
              <button
                key={option}
                type="button"
                className={`fps-btn ${fps === option ? 'is-active' : ''}`}
                onClick={() => setFps(option)}
                disabled={isExporting}
                aria-pressed={fps === option}
                title={`Record at ${option} frames per second`}
              >
                {option}
              </button>
            ))}
          </div>
        </div>

        <div className="modal-section">
          <div className="control-label-row">
            <span className="control-label">Current settings</span>
          </div>
          <p className="field-hint">{describeExportSettings(settings)}</p>
          <p className="field-hint">
            Settings are captured when the export starts. Audio is not recorded.
          </p>
        </div>

        {availability.message && (
          <p className="field-error" role="alert">
            {availability.message}
          </p>
        )}

        {error && (
          <p className="field-error" role="alert">
            {error}
          </p>
        )}

        {status === 'cancelled' && (
          <p className="export-notice" role="status">
            Export cancelled. Video playback was restored.
          </p>
        )}

        {(isExporting || progress) && (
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
              aria-label="Video export progress"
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
              <span>
                {progress ? `${formatDuration(progress.elapsedMs / 1000)} elapsed` : ''}
              </span>
            </div>
          </div>
        )}

        {status === 'success' && result && (
          <div className="export-result" role="status">
            <div className="export-result-head">
              <span className="export-result-title">Export ready</span>
              <span className="format-chip">{formatByteSize(result.blob.size)}</span>
            </div>
            <dl className="meta-list">
              <div className="meta-row">
                <dt className="meta-label">File</dt>
                <dd className="meta-value" title={result.fileName}>
                  {result.fileName}
                </dd>
              </div>
              <div className="meta-row">
                <dt className="meta-label">Resolution</dt>
                <dd className="meta-value">
                  {result.width} × {result.height} px
                </dd>
              </div>
              <div className="meta-row">
                <dt className="meta-label">Duration</dt>
                <dd className="meta-value">{result.durationSeconds.toFixed(2)} s</dd>
              </div>
              <div className="meta-row">
                <dt className="meta-label">Frame rate</dt>
                <dd className="meta-value">{result.fps} FPS</dd>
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
                Download WebM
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
                disabled={!canStart}
                title={
                  availability.canExport
                    ? 'Record the ASCII video output as WebM'
                    : availability.message ?? 'Load a video first'
                }
              >
                {video?.duration ? `Export ${formatDuration(video.duration)} Video` : 'Export Video'}
              </button>
              <button type="button" className="retro-btn is-secondary is-full" onClick={handleClose}>
                Close
              </button>
            </>
          )}
        </div>

        <p className="modal-footnote" id="video-export-note">
          Export plays the source video at normal speed. Your video file is not changed and
          playback state is restored afterwards.
        </p>
      </div>
    </div>
  );
}

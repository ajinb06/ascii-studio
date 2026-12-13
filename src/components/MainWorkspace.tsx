import { useEffect, useRef, useState } from 'react';
import {
  BASE_PREVIEW_FONT_SIZE_PX,
  PREVIEW_SCALE_LIMITS,
  SUPPORTED_FILE_ACCEPT,
  SUPPORTED_FORMAT_LABELS,
  SUPPORTED_VIDEO_ACCEPT,
  SUPPORTED_VIDEO_FORMAT_LABELS,
} from '../constants/charsets';
import { resolveForegroundColor } from '../engine';
import {
  AsciiOutput,
  ConversionSettings,
  LoadedImage,
  LoadedVideo,
  PlaybackSpeed,
  SystemStatus,
  VideoTelemetry,
  WorkspaceMode,
} from '../types/ascii';
import { VideoPlayerControls } from './VideoPlayerControls';

interface VideoPlaybackBindings {
  isPlaying: boolean;
  currentTime: number;
  playbackSpeed: PlaybackSpeed;
  telemetry: VideoTelemetry | null;
  onTogglePlayPause: () => void;
  onSeek: (timeSeconds: number) => void;
  onRestart: () => void;
  onChangeSpeed: (speed: PlaybackSpeed) => void;
  onUnloadVideo: () => void;
  getCurrentFrameText: () => string;
}

interface MainWorkspaceProps {
  activeMode: WorkspaceMode;
  loadedImage: LoadedImage | null;
  loadedVideo: LoadedVideo | null;
  asciiOutput: AsciiOutput | null;
  settings: ConversionSettings;
  status: SystemStatus;
  errorMessage: string | null;
  videoPreRef: React.RefObject<HTMLPreElement>;
  videoPlayback: VideoPlaybackBindings;
  onDismissError: () => void;
  onRequestUpload: (file: File) => void;
  onRequestVideoUpload: (file: File) => void;
  onChangePreviewScale: (nextScale: number) => void;
}

type CopyState = 'idle' | 'copied' | 'failed';

const EMPTY_BANNER = [
  '   ___   _____ __________   _____ ______ __  __ ____  ____ ____ ',
  '  / _ | / ___// ___/  _/  _/ ___//_  __// / / // __ \\\\/  _// __ \\\\',
  ' / __ |_\\\\__ \\\\/ /__ _/ /  _\\\\__ \\\\  / /  / /_/ // /_/ // / / /_/ /',
  '/_/ |_/____/\\\\___//___/  /____/ /_/   \\\\____//____//___/\\\\____/ ',
].join('\n');

export function MainWorkspace({
  activeMode,
  loadedImage,
  loadedVideo,
  asciiOutput,
  settings,
  status,
  errorMessage,
  videoPreRef,
  videoPlayback,
  onDismissError,
  onRequestUpload,
  onRequestVideoUpload,
  onChangePreviewScale,
}: MainWorkspaceProps) {
  const [copyState, setCopyState] = useState<CopyState>('idle');
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const dragDepthRef = useRef(0);
  const copyTimerRef = useRef<number | null>(null);
  const quickFileInputRef = useRef<HTMLInputElement | null>(null);

  const isVideoMode = activeMode === 'video';
  const isLoading = status === 'loading';
  const hasOutput = isVideoMode
    ? Boolean(loadedVideo)
    : Boolean(loadedImage && asciiOutput);

  const mediaLabel = isVideoMode ? 'video' : 'image';
  const bookmarkFormats = isVideoMode
    ? SUPPORTED_VIDEO_FORMAT_LABELS
    : SUPPORTED_FORMAT_LABELS;

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const showCopyState = (next: CopyState) => {
    setCopyState(next);
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
    }
    copyTimerRef.current = window.setTimeout(() => {
      setCopyState('idle');
      copyTimerRef.current = null;
    }, 1600);
  };

  const handleCopyAscii = async () => {
    const text = isVideoMode
      ? videoPlayback.getCurrentFrameText()
      : asciiOutput?.plainText ?? '';
    if (!text) return;

    try {
      await navigator.clipboard.writeText(text);
      showCopyState('copied');
    } catch {
      showCopyState('failed');
    }
  };

  const handleQuickFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) {
      if (isVideoMode) {
        onRequestVideoUpload(file);
      } else {
        onRequestUpload(file);
      }
    }
    event.target.value = '';
  };

  const handleFileDrop = (file: File | undefined | null) => {
    if (!file) return;
    if (isVideoMode) {
      onRequestVideoUpload(file);
    } else {
      onRequestUpload(file);
    }
  };

  const hasFiles = (event: React.DragEvent<HTMLElement>) =>
    Array.from(event.dataTransfer?.types ?? []).includes('Files');

  const handleDragEnter = (event: React.DragEvent<HTMLElement>) => {
    if (!hasFiles(event)) return;
    event.preventDefault();
    dragDepthRef.current += 1;
    setIsDraggingFile(true);
  };

  const handleDragOver = (event: React.DragEvent<HTMLElement>) => {
    if (!hasFiles(event)) return;
    event.preventDefault();
    if (event.dataTransfer) {
      event.dataTransfer.dropEffect = 'copy';
    }
  };

  const handleDragLeave = (event: React.DragEvent<HTMLElement>) => {
    if (!hasFiles(event)) return;
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) {
      setIsDraggingFile(false);
    }
  };

  const handleDrop = (event: React.DragEvent<HTMLElement>) => {
    if (!hasFiles(event)) return;
    event.preventDefault();
    dragDepthRef.current = 0;
    setIsDraggingFile(false);
    handleFileDrop(event.dataTransfer?.files?.[0]);
  };

  const stepScale = (delta: number) => {
    const clamped = Math.max(
      PREVIEW_SCALE_LIMITS.min,
      Math.min(PREVIEW_SCALE_LIMITS.max, settings.previewScale + delta),
    );
    onChangePreviewScale(clamped);
  };

  const fontSizePx = Number(
    ((settings.previewScale / 100) * BASE_PREVIEW_FONT_SIZE_PX).toFixed(1),
  );

  const isRgb = settings.colorMode === 'rgb';
  const resolvedFg =
    asciiOutput?.foregroundColor ??
    resolveForegroundColor(settings.colorMode, settings.monochromeColor) ??
    '#33ff66';

  const preStyle: React.CSSProperties = {
    fontSize: `${fontSizePx}px`,
    letterSpacing: `${settings.letterSpacing}em`,
    color: isRgb ? undefined : resolvedFg,
    backgroundColor: settings.transparentBackground
      ? 'transparent'
      : settings.backgroundColor,
  };

  const activeFileName = isVideoMode
    ? loadedVideo?.fileName ?? 'None'
    : loadedImage?.fileName ?? 'None';

  const activeDimensions = isVideoMode
    ? loadedVideo
      ? `${loadedVideo.width}×${loadedVideo.height} px`
      : '—'
    : loadedImage
      ? `${loadedImage.width}×${loadedImage.height} px`
      : '—';

  const activeGrid = isVideoMode
    ? videoPlayback.telemetry
      ? `${videoPlayback.telemetry.columns}×${videoPlayback.telemetry.rows} chars`
      : '—'
    : asciiOutput
      ? `${asciiOutput.columns}×${asciiOutput.rows} chars`
      : '—';

  const activeRenderText = isVideoMode
    ? videoPlayback.telemetry
      ? `${videoPlayback.telemetry.renderTimeMs} ms`
      : status
    : status === 'ready' && asciiOutput
      ? `${asciiOutput.renderTimeMs} ms`
      : status;

  const copyLabel =
    copyState === 'copied'
      ? 'Copied'
      : copyState === 'failed'
        ? 'Copy failed'
        : isVideoMode
          ? 'Copy Frame'
          : 'Copy Text';

  return (
    <main
      className={`main-workspace ${isDraggingFile ? 'is-dragging-file' : ''}`}
      aria-label="ASCII preview workspace"
      aria-busy={isLoading}
      onDragEnter={handleDragEnter}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      {isDraggingFile && (
        <div className="drop-overlay" aria-hidden="true">
          <span className="drop-overlay-icon">+</span>
          <span className="drop-overlay-title">
            {hasOutput ? `Replace ${mediaLabel}` : `Drop ${mediaLabel} to begin`}
          </span>
          <span className="drop-overlay-hint">
            {isVideoMode ? 'MP4 or WebM · max 250 MB' : 'PNG, JPG, JPEG or WebP · max 25 MB'}
          </span>
        </div>
      )}

      <div className="crt-frame">
        <div className="crt-topbar">
          <div className="crt-telemetry">
            <span className="telemetry-item">
              File: <strong>{activeFileName}</strong>
            </span>
            <span className="telemetry-item">
              Source: <strong>{activeDimensions}</strong>
            </span>
            <span className="telemetry-item">
              Grid: <strong>{activeGrid}</strong>
            </span>
            {isVideoMode && (
              <span className="telemetry-item">
                FPS:{' '}
                <strong>
                  {videoPlayback.telemetry?.fps !== null &&
                  videoPlayback.telemetry?.fps !== undefined
                    ? `${videoPlayback.telemetry.fps} fps`
                    : '—'}
                </strong>
              </span>
            )}
            <span className="telemetry-item is-amber">
              Render: <strong>{activeRenderText}</strong>
            </span>
          </div>

          <div className="crt-actions">
            <div className="zoom-group" role="group" aria-label="Preview scale controls">
              <button
                type="button"
                className="zoom-btn"
                onClick={() => stepScale(-10)}
                disabled={settings.previewScale <= PREVIEW_SCALE_LIMITS.min}
                title="Decrease preview scale"
                aria-label="Zoom out"
              >
                -
              </button>
              <button
                type="button"
                className="zoom-btn is-active"
                onClick={() => onChangePreviewScale(100)}
                title="Reset preview scale to 100%"
                aria-label={`Reset preview scale to 100 percent, currently ${settings.previewScale} percent`}
              >
                {settings.previewScale}%
              </button>
              <button
                type="button"
                className="zoom-btn"
                onClick={() => stepScale(10)}
                disabled={settings.previewScale >= PREVIEW_SCALE_LIMITS.max}
                title="Increase preview scale"
                aria-label="Zoom in"
              >
                +
              </button>
            </div>

            <button
              type="button"
              className="retro-btn is-secondary"
              disabled={!hasOutput}
              onClick={handleCopyAscii}
              title={
                isVideoMode
                  ? 'Copy current ASCII video frame to clipboard'
                  : 'Copy plain ASCII text to clipboard'
              }
            >
              {copyLabel}
            </button>
            <span className="sr-only" role="status">
              {copyState === 'copied'
                ? 'ASCII copied to clipboard.'
                : copyState === 'failed'
                  ? 'Copy failed. Your browser blocked clipboard access.'
                  : ''}
            </span>
          </div>
        </div>

        {errorMessage && (
          <div className="error-banner" role="alert">
            <span>{errorMessage}</span>
            <button
              type="button"
              className="retro-btn is-secondary"
              onClick={onDismissError}
            >
              Dismiss
            </button>
          </div>
        )}

        <div
          className={`crt-viewport ${hasOutput ? 'has-output' : ''} ${
            hasOutput && settings.transparentBackground ? 'is-transparent-grid' : ''
          }`}
          style={
            hasOutput && !settings.transparentBackground
              ? { backgroundColor: settings.backgroundColor }
              : undefined
          }
        >
          {isLoading && !hasOutput ? (
            <div className="terminal-loading" role="status">
              <span className="loading-spinner" aria-hidden="true" />
              <span>Loading {mediaLabel}…</span>
            </div>
          ) : !hasOutput ? (
            <div className="terminal-empty-state">
              <pre className="empty-ascii-logo" aria-hidden="true">
                {EMPTY_BANNER}
              </pre>
              <p className="empty-eyebrow">
                {isVideoMode ? 'Video Studio' : 'Image Studio'}
              </p>
              <h2 className="empty-title">
                {isVideoMode
                  ? 'Play videos as live ASCII art'
                  : 'Turn any image into ASCII art'}
              </h2>
              <p className="empty-desc">
                {isVideoMode
                  ? 'Load an MP4 or WebM. Watch it play as ASCII, tune the ramp and colours, then export a WebM video.'
                  : 'Load a PNG, JPG or WebP. Tune the ramp, tone and colours, then export a PNG or plain text.'}
              </p>
              <button
                type="button"
                className="retro-btn is-primary empty-cta"
                onClick={() => quickFileInputRef.current?.click()}
              >
                {isVideoMode ? 'Choose Video' : 'Choose Image'}
              </button>
              <input
                ref={quickFileInputRef}
                type="file"
                accept={isVideoMode ? SUPPORTED_VIDEO_ACCEPT : SUPPORTED_FILE_ACCEPT}
                onChange={handleQuickFileChange}
                className="hidden-file-input"
                tabIndex={-1}
                aria-hidden="true"
              />
              <p className="empty-drop-hint">or drop a file anywhere in this panel</p>
              <div className="format-chips is-centered" aria-label="Supported formats">
                {bookmarkFormats.map((fmt) => (
                  <span key={fmt} className="format-chip">
                    {fmt}
                  </span>
                ))}
              </div>
            </div>
          ) : isVideoMode ? (
            <pre
              ref={videoPreRef}
              className={`ascii-canvas-pre ${isRgb ? 'is-rgb' : ''}`}
              style={preStyle}
              aria-label="Video ASCII frame output"
            />
          ) : isRgb && asciiOutput ? (
            <pre
              className="ascii-canvas-pre is-rgb"
              style={preStyle}
              aria-label="Full RGB ASCII art output"
            >
              {asciiOutput.coloredLines.map((rowSpans, rowIdx) => (
                <span key={rowIdx}>
                  {rowSpans.map((span, spanIdx) => (
                    <span key={spanIdx} style={{ color: span.color }}>
                      {span.text}
                    </span>
                  ))}
                  {rowIdx < asciiOutput.coloredLines.length - 1 ? '\n' : null}
                </span>
              ))}
            </pre>
          ) : (
            <pre
              className="ascii-canvas-pre"
              style={preStyle}
              aria-label={`${settings.colorMode} ASCII art output`}
            >
              {asciiOutput?.plainText}
            </pre>
          )}

          {isLoading && hasOutput && (
            <div className="viewport-loading-badge" role="status">
              Loading new {mediaLabel}…
            </div>
          )}
        </div>

        {isVideoMode && loadedVideo && (
          <VideoPlayerControls
            isPlaying={videoPlayback.isPlaying}
            currentTime={videoPlayback.currentTime}
            duration={loadedVideo.duration}
            playbackSpeed={videoPlayback.playbackSpeed}
            onTogglePlayPause={videoPlayback.onTogglePlayPause}
            onSeek={videoPlayback.onSeek}
            onRestart={videoPlayback.onRestart}
            onChangeSpeed={videoPlayback.onChangeSpeed}
            onUnload={videoPlayback.onUnloadVideo}
          />
        )}
      </div>
    </main>
  );
}

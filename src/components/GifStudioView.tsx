import { useRef, useState } from 'react';
import { handleActivationKey } from '../a11y/keyboard';
import {
  BASE_PREVIEW_FONT_SIZE_PX,
  OUTPUT_WIDTH_LIMITS,
} from '../constants/charsets';
import {
  SUPPORTED_GIF_ACCEPT,
  SUPPORTED_GIF_FORMAT_LABELS,
} from '../engine/gif/gifLoader';
import { GIF_LIMITS } from '../engine/gif/gifDecoder';
import { resolveForegroundColor } from '../engine';
import { ConversionSettings, CharacterPresetId, SystemStatus } from '../types/ascii';
import { LoadedGif } from '../types/gif';
import { GifAnimationState } from '../hooks/useGifAnimation';
import { GifPlayerControls, formatGifTime } from './GifPlayerControls';
import { RightSettingsPanel } from './RightSettingsPanel';

interface GifStudioViewProps {
  settings: ConversionSettings;
  loadedGif: LoadedGif | null;
  status: SystemStatus;
  errorMessage: string | null;
  animation: GifAnimationState;
  sourceDimensions: { width: number; height: number } | null;
  preRef: React.RefObject<HTMLPreElement>;
  onSelectFile: (file: File) => void;
  onClearGif: () => void;
  onDismissError: () => void;
  onChangeCharsetPreset: (presetId: Exclude<CharacterPresetId, 'custom'>) => void;
  onChangeCustomCharset: (charset: string) => void;
  onRestoreDefaultRamp: () => void;
  onUpdateSetting: <K extends keyof ConversionSettings>(
    key: K,
    value: ConversionSettings[K],
  ) => void;
  onResetDefaults: () => void;
  onOpenGifExport: () => void;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function GifStudioView({
  settings,
  loadedGif,
  status,
  errorMessage,
  animation,
  sourceDimensions,
  preRef,
  onSelectFile,
  onClearGif,
  onDismissError,
  onChangeCharsetPreset,
  onChangeCustomCharset,
  onRestoreDefaultRamp,
  onUpdateSetting,
  onResetDefaults,
  onOpenGifExport,
}: GifStudioViewProps) {
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const dragDepthRef = useRef(0);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const emptyFileInputRef = useRef<HTMLInputElement | null>(null);

  const isLoading = status === 'loading';
  const hasOutput = Boolean(loadedGif);
  const isRgb = settings.colorMode === 'rgb';

  const fontSizePx = Number(
    ((settings.previewScale / 100) * BASE_PREVIEW_FONT_SIZE_PX).toFixed(1),
  );
  const resolvedFg =
    resolveForegroundColor(settings.colorMode, settings.monochromeColor) ?? '#33ff66';

  const preStyle: React.CSSProperties = {
    fontSize: `${fontSizePx}px`,
    letterSpacing: `${settings.letterSpacing}em`,
    color: isRgb ? undefined : resolvedFg,
    backgroundColor: settings.transparentBackground
      ? 'transparent'
      : settings.backgroundColor,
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
    const file = event.dataTransfer?.files?.[0];
    if (file) onSelectFile(file);
  };

  const handleLeftDrop = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    dragDepthRef.current = 0;
    setIsDraggingFile(false);
    const file = event.dataTransfer.files?.[0];
    if (file) onSelectFile(file);
  };

  const handleFileInputChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) onSelectFile(file);
    event.target.value = '';
  };

  const gridText = animation.telemetry
    ? `${animation.telemetry.columns}×${animation.telemetry.rows} chars`
    : '—';

  const loopLabel =
    loadedGif === null
      ? '—'
      : loadedGif.loopCount === 0
        ? 'Forever'
        : loadedGif.loopCount === 1
          ? 'Once'
          : `${loadedGif.loopCount}×`;

  return (
    <div className="workstation-grid gif-workstation">
      <aside className="panel-column panel-left" aria-label="GIF input and animation details">
        <section className="terminal-block">
          <div className="block-header">
            <h2 className="block-title">Source GIF</h2>
            <span className="block-code">Input</span>
          </div>

          <div
            className={`dropzone ${isDraggingFile ? 'is-dragging' : ''}`}
            role="button"
            tabIndex={0}
            onClick={() => fileInputRef.current?.click()}
            onKeyDown={(event) => {
              handleActivationKey(event, () => fileInputRef.current?.click());
            }}
            onDragOver={(event) => {
              event.preventDefault();
              setIsDraggingFile(true);
            }}
            onDragLeave={(event) => {
              event.preventDefault();
              setIsDraggingFile(false);
            }}
            onDrop={handleLeftDrop}
            aria-label="Upload GIF file"
            aria-describedby="gif-dropzone-hint"
          >
            <span className="dropzone-icon" aria-hidden="true">
              +
            </span>
            <span className="dropzone-title">
              {hasOutput ? 'Replace GIF' : 'Upload GIF'}
            </span>
            <span className="dropzone-hint" id="gif-dropzone-hint">
              Click to browse or drop a file
            </span>

            <input
              ref={fileInputRef}
              type="file"
              accept={SUPPORTED_GIF_ACCEPT}
              onChange={handleFileInputChange}
              className="hidden-file-input"
              tabIndex={-1}
              aria-hidden="true"
            />
          </div>

          <div className="format-chips" aria-label="Supported formats">
            {SUPPORTED_GIF_FORMAT_LABELS.map((format) => (
              <span key={format} className="format-chip">
                {format}
              </span>
            ))}
          </div>
          <p className="format-note">
            Animated GIFs · processed locally · max 20 MB
          </p>
        </section>

        {loadedGif && (
          <section className="terminal-block" aria-label="Loaded GIF details">
            <div className="block-header">
              <h2 className="block-title">GIF Details</h2>
              <span className="block-code">Info</span>
            </div>

            <dl className="meta-list">
              <div className="meta-row">
                <dt className="meta-label">File</dt>
                <dd className="meta-value" title={loadedGif.fileName}>
                  {loadedGif.fileName}
                </dd>
              </div>
              <div className="meta-row">
                <dt className="meta-label">Dimensions</dt>
                <dd className="meta-value">
                  {loadedGif.width} × {loadedGif.height} px
                </dd>
              </div>
              <div className="meta-row">
                <dt className="meta-label">Frames</dt>
                <dd className="meta-value">{loadedGif.frames.length}</dd>
              </div>
              <div className="meta-row">
                <dt className="meta-label">Duration</dt>
                <dd className="meta-value">
                  {formatGifTime(loadedGif.totalDurationMs)}
                </dd>
              </div>
              <div className="meta-row">
                <dt className="meta-label">GIF loops</dt>
                <dd className="meta-value">{loopLabel}</dd>
              </div>
              <div className="meta-row">
                <dt className="meta-label">Size</dt>
                <dd className="meta-value">{formatBytes(loadedGif.fileSize)}</dd>
              </div>
            </dl>

            <div style={{ marginTop: '10px' }}>
              <button
                type="button"
                className="retro-btn is-secondary is-full"
                onClick={onClearGif}
              >
                Remove GIF
              </button>
            </div>

            <p className="field-hint" style={{ marginTop: '10px' }}>
              Limits: {GIF_LIMITS.maxWidth}×{GIF_LIMITS.maxHeight} px,{' '}
              {GIF_LIMITS.maxFrames} frames, 20 MB.
            </p>
          </section>
        )}

        <section className="terminal-block" aria-label="GIF animation settings">
          <div className="block-header">
            <h2 className="block-title">Animation</h2>
            <span className="block-code">Playback</span>
          </div>

          <p className="field-hint" style={{ marginBottom: '10px' }}>
            Frame delays come from the GIF. Use the player to change speed or
            scrub frames. The ramp, tone and colour settings apply to every frame.
          </p>

          <dl className="meta-list">
            <div className="meta-row">
              <dt className="meta-label">ASCII columns</dt>
              <dd className="meta-value">{settings.outputWidth}</dd>
            </div>
            <div className="meta-row">
              <dt className="meta-label">Frame delay</dt>
              <dd className="meta-value">
                {loadedGif && loadedGif.frames.length > 0
                  ? `~${Math.round(
                      loadedGif.totalDurationMs / loadedGif.frames.length,
                    )} ms`
                  : '—'}
              </dd>
            </div>
            <div className="meta-row">
              <dt className="meta-label">Width limit</dt>
              <dd className="meta-value">
                {OUTPUT_WIDTH_LIMITS.min}–{OUTPUT_WIDTH_LIMITS.max} cols
              </dd>
            </div>
          </dl>
        </section>
      </aside>

      <main
        className={`main-workspace gif-studio-main ${
          isDraggingFile ? 'is-dragging-file' : ''
        }`}
        aria-label="GIF ASCII animation workspace"
        aria-busy={isLoading || animation.isProcessing}
        onDragEnter={handleDragEnter}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
      >
        {isDraggingFile && (
          <div className="drop-overlay" aria-hidden="true">
            <span className="drop-overlay-icon">+</span>
            <span className="drop-overlay-title">
              {hasOutput ? 'Replace GIF' : 'Drop a GIF to begin'}
            </span>
            <span className="drop-overlay-hint">GIF · max 20 MB</span>
          </div>
        )}

        <div className="crt-frame">
          <div className="crt-topbar">
            <div className="crt-telemetry">
              <span className="telemetry-item">
                File: <strong>{loadedGif?.fileName ?? 'None'}</strong>
              </span>
              <span className="telemetry-item">
                Source:{' '}
                <strong>
                  {loadedGif ? `${loadedGif.width}×${loadedGif.height} px` : '—'}
                </strong>
              </span>
              <span className="telemetry-item">
                Grid: <strong>{gridText}</strong>
              </span>
              <span className="telemetry-item">
                Frame:{' '}
                <strong>
                  {loadedGif ? `${animation.currentFrame + 1}/${animation.totalFrames}` : '—'}
                </strong>
              </span>
              <span className="telemetry-item is-amber">
                Render:{' '}
                <strong>
                  {animation.telemetry ? `${animation.telemetry.renderTimeMs} ms` : status}
                </strong>
              </span>
            </div>

            {hasOutput && (
              <div className="crt-actions">
                <button
                  type="button"
                  className="retro-btn is-primary"
                  onClick={onOpenGifExport}
                  disabled={animation.isProcessing || !animation.frames}
                  title="Export the converted ASCII animation as an animated GIF"
                >
                  Export GIF
                </button>
              </div>
            )}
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
                <span>Decoding GIF frames…</span>
                <span className="field-hint">Large GIFs take a few seconds.</span>
              </div>
            ) : !hasOutput ? (
              <div className="terminal-empty-state">
                <p className="empty-eyebrow">GIF Studio</p>
                <h2 className="empty-title">Play GIFs as ASCII animation</h2>
                <p className="empty-desc">
                  Load an animated GIF. Every frame is converted with the same
                  ramp, tone and colour settings, then played back with its own timing.
                </p>
                <button
                  type="button"
                  className="retro-btn is-primary empty-cta"
                  onClick={() => emptyFileInputRef.current?.click()}
                >
                  Choose GIF
                </button>
                <input
                  ref={emptyFileInputRef}
                  type="file"
                  accept={SUPPORTED_GIF_ACCEPT}
                  onChange={handleFileInputChange}
                  className="hidden-file-input"
                  tabIndex={-1}
                  aria-hidden="true"
                />
                <p className="empty-drop-hint">or drop a GIF anywhere in this panel</p>
                <div className="format-chips is-centered" aria-label="Supported formats">
                  <span className="format-chip">GIF</span>
                </div>
              </div>
            ) : (
              <pre
                ref={preRef}
                className={`ascii-canvas-pre ${isRgb ? 'is-rgb' : ''}`}
                style={preStyle}
                aria-label="GIF ASCII animation frame"
              />
            )}

            {hasOutput && animation.isProcessing && (
              <div className="viewport-loading-badge" role="status">
                Processing frame {animation.progress?.current ?? 0} /{' '}
                {animation.progress?.total ?? animation.totalFrames}
              </div>
            )}
          </div>

          {loadedGif && (
            <GifPlayerControls
              isPlaying={animation.isPlaying}
              isProcessing={animation.isProcessing}
              currentFrame={animation.currentFrame}
              totalFrames={animation.totalFrames}
              elapsedMs={animation.elapsedMs}
              totalDurationMs={animation.totalDurationMs}
              playbackSpeed={animation.playbackSpeed}
              loop={animation.loop}
              onTogglePlayPause={animation.togglePlayPause}
              onRestart={animation.restart}
              onSeekFrame={animation.seekToFrame}
              onChangeSpeed={animation.setSpeed}
              onToggleLoop={animation.toggleLoop}
              onUnload={onClearGif}
            />
          )}
        </div>
      </main>

      <RightSettingsPanel
        settings={settings}
        sourceDimensions={sourceDimensions}
        onChangeCharsetPreset={onChangeCharsetPreset}
        onChangeCustomCharset={onChangeCustomCharset}
        onRestoreDefaultRamp={onRestoreDefaultRamp}
        onUpdateSetting={onUpdateSetting}
        onResetDefaults={onResetDefaults}
      />
    </div>
  );
}

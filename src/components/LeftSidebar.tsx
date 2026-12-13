import React, { useRef, useState } from 'react';
import {
  CHARACTER_PRESETS,
  SUPPORTED_FILE_ACCEPT,
  SUPPORTED_FORMAT_LABELS,
  SUPPORTED_VIDEO_ACCEPT,
  SUPPORTED_VIDEO_FORMAT_LABELS,
} from '../constants/charsets';
import { handleActivationKey } from '../a11y/keyboard';
import { buildExportFilename } from '../engine';
import {
  VIDEO_ANIMATION_FPS_OPTIONS,
  VIDEO_ANIMATION_LIMITS,
} from '../engine/video/videoAnimation';
import { VideoAnimationFps } from '../types/animation';
import {
  AsciiOutput,
  CharacterPresetId,
  ConversionSettings,
  LoadedImage,
  LoadedVideo,
  WorkspaceMode,
} from '../types/ascii';
import { formatDuration } from './VideoPlayerControls';

interface LeftSidebarProps {
  activeMode: WorkspaceMode;
  loadedImage: LoadedImage | null;
  loadedVideo: LoadedVideo | null;
  videoFps: number | null;
  asciiOutput: AsciiOutput | null;
  settings: ConversionSettings;
  selectedPresetId: CharacterPresetId;
  isExportingPng: boolean;
  exportNotice: string | null;
  onSelectFile: (file: File) => void;
  onSelectVideoFile: (file: File) => void;
  onClearImage: () => void;
  onClearVideo: () => void;
  onSelectPreset: (presetId: Exclude<CharacterPresetId, 'custom'>) => void;
  onExportPng: () => void;
  onExportTxt: () => void;
  onOpenVideoExport: () => void;
  canSaveArtwork: boolean;
  onSaveToGallery: () => void;
  animationFps: VideoAnimationFps;
  onAnimationFpsChange: (fps: VideoAnimationFps) => void;
  isGeneratingAnimation: boolean;
  animationProgress: { current: number; total: number } | null;
  animationError: string | null;
  animationFrameCount: number;
  animationDurationMs: number;
  isAnimationPreview: boolean;
  isAnimationStale: boolean;
  onGenerateAnimation: () => void;
  onCancelAnimation: () => void;
  onOpenAnimation: () => void;
  onBackToVideo: () => void;
  onOpenGifExport: () => void;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function LeftSidebar({
  activeMode,
  loadedImage,
  loadedVideo,
  videoFps,
  asciiOutput,
  settings,
  selectedPresetId,
  isExportingPng,
  exportNotice,
  onSelectFile,
  onSelectVideoFile,
  onClearImage,
  onClearVideo,
  onSelectPreset,
  onExportPng,
  onExportTxt,
  onOpenVideoExport,
  canSaveArtwork,
  onSaveToGallery,
  animationFps,
  onAnimationFpsChange,
  isGeneratingAnimation,
  animationProgress,
  animationError,
  animationFrameCount,
  animationDurationMs,
  isAnimationPreview,
  isAnimationStale,
  onGenerateAnimation,
  onCancelAnimation,
  onOpenAnimation,
  onBackToVideo,
  onOpenGifExport,
}: LeftSidebarProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const isVideoMode = activeMode === 'video';
  const hasLoadedMedia = isVideoMode ? Boolean(loadedVideo) : Boolean(loadedImage);

  const openFilePicker = () => {
    fileInputRef.current?.click();
  };

  const handleSelectedFile = (file: File) => {
    if (isVideoMode) {
      onSelectVideoFile(file);
    } else {
      onSelectFile(file);
    }
  };

  const handleFileInputChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) {
      handleSelectedFile(file);
    }
    event.target.value = '';
  };

  const handleDragOver = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDragging(true);
  };

  const handleDragLeave = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDragging(false);
  };

  const handleDrop = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDragging(false);
    const file = event.dataTransfer.files?.[0];
    if (file) {
      handleSelectedFile(file);
    }
  };

  const handleDropzoneKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    handleActivationKey(event, openFilePicker);
  };

  const canExportImage = !isVideoMode && Boolean(loadedImage && asciiOutput);
  const selectedPreset =
    selectedPresetId === 'custom'
      ? null
      : CHARACTER_PRESETS.find((preset) => preset.id === selectedPresetId) ?? null;
  const pngFilenamePreview =
    !isVideoMode && loadedImage
      ? buildExportFilename(loadedImage.fileName, 'png', settings)
      : null;

  return (
    <aside className="panel-column panel-left" aria-label="Source input, export, and presets">
      <section className="terminal-block">
        <div className="block-header">
          <h2 className="block-title">{isVideoMode ? 'Source Video' : 'Source Image'}</h2>
          <span className="block-code">Input</span>
        </div>

        <div
          className={`dropzone ${isDragging ? 'is-dragging' : ''}`}
          role="button"
          tabIndex={0}
          onClick={openFilePicker}
          onKeyDown={handleDropzoneKeyDown}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
          aria-label={isVideoMode ? 'Upload video file' : 'Upload image file'}
          aria-describedby="source-dropzone-hint"
        >
          <span className="dropzone-icon" aria-hidden="true">
            +
          </span>
          <span className="dropzone-title">
            {hasLoadedMedia
              ? isVideoMode
                ? 'Replace Video'
                : 'Replace Image'
              : isVideoMode
                ? 'Upload Video'
                : 'Upload Image'}
          </span>
          <span className="dropzone-hint" id="source-dropzone-hint">
            Click to browse or drop a file
          </span>

          <input
            ref={fileInputRef}
            type="file"
            accept={isVideoMode ? SUPPORTED_VIDEO_ACCEPT : SUPPORTED_FILE_ACCEPT}
            onChange={handleFileInputChange}
            className="hidden-file-input"
            tabIndex={-1}
            aria-hidden="true"
          />
        </div>

        <div className="format-chips" aria-label="Supported formats">
          {(isVideoMode ? SUPPORTED_VIDEO_FORMAT_LABELS : SUPPORTED_FORMAT_LABELS).map(
            (fmt) => (
              <span key={fmt} className="format-chip">
                {fmt}
              </span>
            ),
          )}
        </div>
        <p className="format-note">
          {isVideoMode
            ? 'Processed locally in your browser · Max 250 MB'
            : 'Processed locally in your browser · Max 25 MB'}
        </p>
      </section>

      {!isVideoMode && loadedImage && (
        <section className="terminal-block" aria-label="Loaded image metadata">
          <div className="block-header">
            <h2 className="block-title">File Details</h2>
            <span className="block-code">Info</span>
          </div>

          <dl className="meta-list">
            <div className="meta-row">
              <dt className="meta-label">File</dt>
              <dd className="meta-value" title={loadedImage.fileName}>
                {loadedImage.fileName}
              </dd>
            </div>
            <div className="meta-row">
              <dt className="meta-label">Dimensions</dt>
              <dd className="meta-value">
                {loadedImage.width} × {loadedImage.height} px
              </dd>
            </div>
            <div className="meta-row">
              <dt className="meta-label">Size</dt>
              <dd className="meta-value">{formatBytes(loadedImage.fileSize)}</dd>
            </div>
          </dl>

          <div style={{ marginTop: '10px' }}>
            <button
              type="button"
              className="retro-btn is-secondary is-full"
              onClick={onClearImage}
            >
              Remove Image
            </button>
          </div>
        </section>
      )}

      {isVideoMode && loadedVideo && (
        <section className="terminal-block" aria-label="Loaded video metadata">
          <div className="block-header">
            <h2 className="block-title">Video Details</h2>
            <span className="block-code">Media</span>
          </div>

          <dl className="meta-list">
            <div className="meta-row">
              <dt className="meta-label">File</dt>
              <dd className="meta-value" title={loadedVideo.fileName}>
                {loadedVideo.fileName}
              </dd>
            </div>
            <div className="meta-row">
              <dt className="meta-label">Resolution</dt>
              <dd className="meta-value">
                {loadedVideo.width} × {loadedVideo.height} px
              </dd>
            </div>
            <div className="meta-row">
              <dt className="meta-label">Duration</dt>
              <dd className="meta-value">{formatDuration(loadedVideo.duration)}</dd>
            </div>
            <div className="meta-row">
              <dt className="meta-label">FPS</dt>
              <dd className="meta-value">
                {videoFps !== null ? `~${videoFps} fps` : 'Measures on play'}
              </dd>
            </div>
            <div className="meta-row">
              <dt className="meta-label">Size</dt>
              <dd className="meta-value">{formatBytes(loadedVideo.fileSize)}</dd>
            </div>
          </dl>

          <div style={{ marginTop: '10px' }}>
            <button
              type="button"
              className="retro-btn is-secondary is-full"
              onClick={onClearVideo}
            >
              Remove Video
            </button>
          </div>
        </section>
      )}

      {isVideoMode && loadedVideo && (
        <section className="terminal-block" aria-label="Generate ASCII animation">
          <div className="block-header">
            <h2 className="block-title">ASCII Animation</h2>
            <span className="block-code">Frames</span>
          </div>

          <p className="field-hint" style={{ marginBottom: '10px' }}>
            Convert this video into playable ASCII frames. Up to{' '}
            {VIDEO_ANIMATION_LIMITS.maxDurationSeconds} s and{' '}
            {VIDEO_ANIMATION_LIMITS.maxFrames} frames.
          </p>

          <div className="control-label-row" style={{ marginBottom: '6px' }}>
            <span className="control-label">Sampling rate</span>
            <span className="control-readout">{animationFps} FPS</span>
          </div>
          <div className="fps-group" role="group" aria-label="Animation sampling FPS">
            {VIDEO_ANIMATION_FPS_OPTIONS.map((fps) => (
              <button
                key={fps}
                type="button"
                className={`fps-btn ${animationFps === fps ? 'is-active' : ''}`}
                onClick={() => onAnimationFpsChange(fps)}
                disabled={isGeneratingAnimation}
                aria-pressed={animationFps === fps}
                title={`Sample ${fps} frames per second`}
              >
                {fps}
              </button>
            ))}
          </div>

          {isGeneratingAnimation ? (
            <>
              <div className="export-progress-block" style={{ marginTop: '10px' }}>
                <div className="export-progress-head">
                  <span className="export-progress-stage">Generating animation</span>
                  <span className="export-progress-value">
                    {animationProgress
                      ? Math.round(
                          (animationProgress.current /
                            Math.max(1, animationProgress.total)) *
                            100,
                        )
                      : 0}
                    %
                  </span>
                </div>
                <div className="export-progress-track">
                  <span
                    className="export-progress-fill is-active"
                    style={{
                      width: `${
                        animationProgress
                          ? Math.round(
                              (animationProgress.current /
                                Math.max(1, animationProgress.total)) *
                                100,
                            )
                          : 0
                      }%`,
                    }}
                  />
                </div>
                <span className="field-hint">
                  Frame {animationProgress?.current ?? 0} /{' '}
                  {animationProgress?.total ?? '—'}
                </span>
              </div>

              <button
                type="button"
                className="retro-btn is-secondary is-full"
                style={{ marginTop: '8px' }}
                onClick={onCancelAnimation}
              >
                Cancel Generation
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                className="retro-btn is-primary is-full"
                style={{ marginTop: '10px' }}
                onClick={onGenerateAnimation}
                title="Convert this video into a playable ASCII animation"
              >
                {animationFrameCount > 0
                  ? 'Regenerate Animation'
                  : 'Generate ASCII Animation'}
              </button>

              {animationFrameCount > 0 && !isAnimationPreview && (
                <button
                  type="button"
                  className="retro-btn is-secondary is-full"
                  style={{ marginTop: '8px' }}
                  onClick={onOpenAnimation}
                >
                  Open Animation
                </button>
              )}

              {isAnimationPreview && (
                <button
                  type="button"
                  className="retro-btn is-secondary is-full"
                  style={{ marginTop: '8px' }}
                  onClick={onBackToVideo}
                >
                  Back to Video
                </button>
              )}
            </>
          )}

          {animationFrameCount > 0 && !isGeneratingAnimation && (
            <>
              <p className="field-hint" style={{ marginTop: '8px' }}>
                Ready: {animationFrameCount} frames ·{' '}
                {(animationDurationMs / 1000).toFixed(1)} s at {animationFps} FPS.
              </p>
              <button
                type="button"
                className="retro-btn is-amber is-full"
                style={{ marginTop: '8px' }}
                onClick={onOpenGifExport}
                title="Export this ASCII animation as an animated GIF"
              >
                Export Animation GIF
              </button>
            </>
          )}

          {isAnimationStale && !isGeneratingAnimation && (
            <p className="field-hint" style={{ marginTop: '6px', color: 'var(--accent-amber)' }}>
              ASCII settings changed. Generate again to apply them.
            </p>
          )}

          {animationError && (
            <p className="field-error" style={{ marginTop: '8px' }} role="alert">
              {animationError}
            </p>
          )}
        </section>
      )}

      {!isVideoMode && (
        <section className="terminal-block" aria-label="Export ASCII artwork">
          <div className="block-header">
            <h2 className="block-title">Export</h2>
            <span className="block-code">PNG / TXT</span>
          </div>

          <div className="export-actions-stack">
            <button
              type="button"
              className="retro-btn is-primary is-full"
              disabled={!canExportImage || isExportingPng}
              onClick={onExportPng}
              title="Render ASCII output onto a Canvas and download as PNG"
            >
              {isExportingPng ? 'Rendering...' : 'Export PNG'}
            </button>

            <button
              type="button"
              className="retro-btn is-secondary is-full"
              disabled={!canExportImage}
              onClick={onExportTxt}
              title="Download raw ASCII characters with preserved alignment"
            >
              Export TXT
            </button>
          </div>

          <button
            type="button"
            className="retro-btn is-amber is-full"
            style={{ marginTop: '8px' }}
            disabled={!canSaveArtwork}
            onClick={onSaveToGallery}
            title="Save this ASCII artwork to the local gallery"
          >
            Save to Gallery
          </button>

          {pngFilenamePreview ? (
            <p className="field-hint" style={{ marginTop: '8px', wordBreak: 'break-all' }}>
              Output: <span style={{ fontFamily: 'var(--font-mono)' }}>{pngFilenamePreview}</span>
            </p>
          ) : (
            <p className="field-hint" style={{ marginTop: '8px' }}>
              Upload an image to enable PNG and TXT export.
            </p>
          )}

          {exportNotice && (
            <p className="export-notice" role="status">
              {exportNotice}
            </p>
          )}
        </section>
      )}

      {isVideoMode && (
        <section className="terminal-block" aria-label="Export ASCII video">
          <div className="block-header">
            <h2 className="block-title">Export</h2>
            <span className="block-code">WEBM</span>
          </div>

          <button
            type="button"
            className="retro-btn is-primary is-full"
            disabled={!loadedVideo}
            onClick={onOpenVideoExport}
            title="Open the video export panel and record the ASCII output"
          >
            Export WebM Video
          </button>

          <button
            type="button"
            className="retro-btn is-amber is-full"
            style={{ marginTop: '8px' }}
            disabled={!canSaveArtwork}
            onClick={onSaveToGallery}
            title="Save the current ASCII video frame to the local gallery"
          >
            Save Frame to Gallery
          </button>

          <p className="field-hint" style={{ marginTop: '8px' }}>
            Records the current ASCII output as WebM. Video only: no audio track.
            Playback is restored after export.
          </p>

          {exportNotice && (
            <p className="export-notice" role="status">
              {exportNotice}
            </p>
          )}
        </section>
      )}

      <section className="terminal-block" aria-label="Quick character presets">
        <div className="block-header">
          <h2 className="block-title">Presets</h2>
          <span className="block-code">Ramps</span>
        </div>

        <div className="preset-list" role="group" aria-label="Character presets">
          {CHARACTER_PRESETS.map((preset) => {
            const isSelected = selectedPresetId === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                aria-pressed={isSelected}
                className={`preset-item ${isSelected ? 'is-selected' : ''}`}
                onClick={() => onSelectPreset(preset.id)}
                title={preset.description}
              >
                <div className="preset-top">
                  <span>{preset.label}</span>
                  <span className="preset-state">{isSelected ? 'Active' : 'Use'}</span>
                </div>
                <span className="preset-sample">{preset.charset}</span>
              </button>
            );
          })}
        </div>

        {selectedPresetId === 'custom' ? (
          <p className="field-hint" style={{ marginTop: '8px', color: 'var(--accent-amber)' }}>
            Using a custom ramp from the Character Ramp editor.
          </p>
        ) : (
          selectedPreset && (
            <p className="field-hint" style={{ marginTop: '8px' }}>
              {selectedPreset.description}
            </p>
          )
        )}
      </section>
    </aside>
  );
}

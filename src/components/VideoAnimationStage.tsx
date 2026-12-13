import { useEffect, useRef } from 'react';
import { BASE_PREVIEW_FONT_SIZE_PX } from '../constants/charsets';
import { resolveForegroundColor } from '../engine';
import { useVideoAnimationPlayback } from '../hooks/useVideoAnimationPlayback';
import { AsciiAnimationData } from '../types/animation';
import { ConversionSettings } from '../types/ascii';
import { GifPlayerControls, formatGifTime } from './GifPlayerControls';

interface VideoAnimationStageProps {
  animation: AsciiAnimationData;
  settings: ConversionSettings;
  preRef: React.RefObject<HTMLPreElement>;
  isActive: boolean;
  onBackToVideo: () => void;
  onOpenGifExport: () => void;
  onPlayingChange?: (playing: boolean) => void;
  /** Increment to resume playback after a dialog closes. */
  resumeRequest?: number;
}

/**
 * Centre stage for a generated video ASCII animation. It replaces the normal
 * video preview only while the animation preview is open.
 */
export function VideoAnimationStage({
  animation,
  settings,
  preRef,
  isActive,
  onBackToVideo,
  onOpenGifExport,
  onPlayingChange,
  resumeRequest = 0,
}: VideoAnimationStageProps) {
  // The player lives here so frame updates re-render only this stage.
  const playback = useVideoAnimationPlayback({
    animation,
    isActive,
    preElementRef: preRef,
  });

  useEffect(() => {
    onPlayingChange?.(playback.isPlaying);
  }, [playback.isPlaying, onPlayingChange]);

  useEffect(() => {
    return () => onPlayingChange?.(false);
  }, [onPlayingChange]);

  const handledResumeRequest = useRef(0);
  useEffect(() => {
    if (
      resumeRequest > 0 &&
      resumeRequest !== handledResumeRequest.current &&
      !playback.isPlaying
    ) {
      handledResumeRequest.current = resumeRequest;
      playback.togglePlayPause();
    }
  }, [resumeRequest, playback.isPlaying, playback.togglePlayPause]);

  const frameColorMode = animation.settings.colorMode;
  const isRgb = frameColorMode === 'rgb';
  const fontSizePx = Number(
    ((settings.previewScale / 100) * BASE_PREVIEW_FONT_SIZE_PX).toFixed(1),
  );
  const resolvedFg =
    animation.colors.foregroundColor ??
    resolveForegroundColor(frameColorMode, settings.monochromeColor) ??
    '#33ff66';

  const preStyle: React.CSSProperties = {
    fontSize: `${fontSizePx}px`,
    letterSpacing: `${settings.letterSpacing}em`,
    color: isRgb ? undefined : resolvedFg,
    backgroundColor: settings.transparentBackground
      ? 'transparent'
      : settings.backgroundColor,
  };

  const currentRenderMs =
    animation.frames[playback.currentFrame]?.renderTimeMs ?? 0;

  return (
    <main className="main-workspace video-animation-stage" aria-label="Video ASCII animation preview">
      <div className="crt-frame">
        <div className="crt-topbar">
          <div className="crt-telemetry">
            <span className="telemetry-item">
              File: <strong>{animation.source.fileName}</strong>
            </span>
            <span className="telemetry-item">
              Grid: <strong>{animation.columns}×{animation.rows} chars</strong>
            </span>
            <span className="telemetry-item">
              Frames: <strong>{playback.totalFrames}</strong>
            </span>
            <span className="telemetry-item">
              Frame:{' '}
              <strong>
                {playback.currentFrame + 1}/{playback.totalFrames}
              </strong>
            </span>
            <span className="telemetry-item">
              Time:{' '}
              <strong>{formatGifTime(playback.elapsedMs)}</strong>
            </span>
            <span className="telemetry-item is-amber">
              Render: <strong>{currentRenderMs} ms</strong>
            </span>
            <span className="telemetry-item is-amber">
              ASCII animation
            </span>
          </div>

          <div className="crt-actions">
            <button
              type="button"
              className="retro-btn is-primary"
              onClick={onOpenGifExport}
              title="Export this generated ASCII animation as an animated GIF"
            >
              Export GIF
            </button>
            <button
              type="button"
              className="retro-btn is-secondary"
              onClick={onBackToVideo}
              title="Stop the animation preview and return to normal video playback"
            >
              Back to Video
            </button>
          </div>
        </div>

        <div
          className={`crt-viewport has-output ${
            settings.transparentBackground ? 'is-transparent-grid' : ''
          }`}
          style={
            settings.transparentBackground
              ? undefined
              : { backgroundColor: settings.backgroundColor }
          }
        >
          <pre
            ref={preRef}
            className={`ascii-canvas-pre ${isRgb ? 'is-rgb' : ''}`}
            style={preStyle}
            aria-label="Video ASCII animation frame"
          />
        </div>

        <GifPlayerControls
          isPlaying={playback.isPlaying}
          isProcessing={false}
          currentFrame={playback.currentFrame}
          totalFrames={playback.totalFrames}
          elapsedMs={playback.elapsedMs}
          totalDurationMs={playback.totalDurationMs}
          playbackSpeed={playback.playbackSpeed}
          loop={playback.loop}
          onTogglePlayPause={playback.togglePlayPause}
          onRestart={playback.restart}
          onSeekFrame={playback.seekToFrame}
          onChangeSpeed={playback.setSpeed}
          onToggleLoop={playback.toggleLoop}
          onUnload={onBackToVideo}
          scopeLabel="video"
          exitLabel="Back to Video"
        />
      </div>
    </main>
  );
}

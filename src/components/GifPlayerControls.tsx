import { VIDEO_PLAYBACK_SPEEDS } from '../constants/charsets';
import { PlaybackSpeed } from '../types/ascii';
import { formatDuration } from './VideoPlayerControls';

interface GifPlayerControlsProps {
  isPlaying: boolean;
  isProcessing: boolean;
  currentFrame: number;
  totalFrames: number;
  elapsedMs: number;
  totalDurationMs: number;
  playbackSpeed: PlaybackSpeed;
  loop: boolean;
  onTogglePlayPause: () => void;
  onRestart: () => void;
  onSeekFrame: (frameIndex: number) => void;
  onChangeSpeed: (speed: PlaybackSpeed) => void;
  onToggleLoop: () => void;
  onUnload: () => void;
  /** Used only in labels and tooltips; defaults to GIF. */
  scopeLabel?: string;
  exitLabel?: string;
}

export function formatGifTime(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '0.0s';
  const seconds = ms / 1000;
  if (seconds < 60) return `${seconds.toFixed(1)}s`;
  return formatDuration(seconds);
}

export function GifPlayerControls({
  isPlaying,
  isProcessing,
  currentFrame,
  totalFrames,
  elapsedMs,
  totalDurationMs,
  playbackSpeed,
  loop,
  onTogglePlayPause,
  onRestart,
  onSeekFrame,
  onChangeSpeed,
  onToggleLoop,
  onUnload,
  scopeLabel = 'GIF',
  exitLabel = 'Unload',
}: GifPlayerControlsProps) {
  const hasFrames = totalFrames > 0;
  const disabled = !hasFrames || isProcessing;
  const safeTotal = Math.max(totalFrames, 1);
  const frameNumber = hasFrames ? Math.min(currentFrame, totalFrames - 1) : 0;

  return (
    <div
      className="video-player-bar gif-player-bar"
      role="region"
      aria-label={`${scopeLabel} animation controls`}
    >
      <div className="video-transport-row">
        <div className="video-transport-left">
          <button
            type="button"
            className="retro-btn is-primary"
            onClick={onTogglePlayPause}
            disabled={disabled}
            title={
              isPlaying
                ? `Pause ${scopeLabel} ASCII animation`
                : `Play ${scopeLabel} ASCII animation`
            }
          >
            {isPlaying ? 'Pause' : 'Play'}
          </button>

          <button
            type="button"
            className="retro-btn is-secondary"
            onClick={onRestart}
            disabled={disabled}
            title={`Restart the ${scopeLabel} animation from the first frame`}
          >
            Restart
          </button>

          <span className="video-time-readout" aria-label="Current frame">
            Frame {hasFrames ? frameNumber + 1 : 0} / {totalFrames}
          </span>

          <span className="video-time-readout" aria-label="Playback time">
            {formatGifTime(elapsedMs)} / {formatGifTime(totalDurationMs)}
          </span>
        </div>

        <div className="video-transport-right">
          <button
            type="button"
            className={`zoom-btn loop-btn ${loop ? 'is-active' : ''}`}
            onClick={onToggleLoop}
            aria-pressed={loop}
            title={loop ? 'Looping on: click to play once' : 'Looping off: click to repeat'}
          >
            Loop {loop ? 'on' : 'off'}
          </button>

          <div className="speed-group" role="group" aria-label="Playback speed">
            {VIDEO_PLAYBACK_SPEEDS.map((speed) => (
              <button
                key={speed}
                type="button"
                className={`zoom-btn ${playbackSpeed === speed ? 'is-active' : ''}`}
                onClick={() => onChangeSpeed(speed)}
                title={`Set GIF playback speed to ${speed}x`}
                aria-pressed={playbackSpeed === speed}
              >
                {speed}x
              </button>
            ))}
          </div>

          <button
            type="button"
            className="retro-btn is-secondary"
            onClick={onUnload}
            title={`Exit ${scopeLabel} animation`}
          >
            {exitLabel}
          </button>
        </div>
      </div>

      <div className="video-seek-row">
        <input
          type="range"
          className="retro-range video-seek-slider"
          min={0}
          max={safeTotal - 1}
          step={1}
          value={hasFrames ? frameNumber : 0}
          disabled={disabled}
          onChange={(event) => onSeekFrame(Number(event.target.value))}
          aria-label={`Scrub ${scopeLabel} animation frames`}
          aria-valuetext={`Frame ${frameNumber + 1} of ${totalFrames}`}
          title={`Scrub through ${scopeLabel} animation frames`}
        />
      </div>
    </div>
  );
}

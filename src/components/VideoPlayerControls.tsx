import { VIDEO_PLAYBACK_SPEEDS } from '../constants/charsets';
import { PlaybackSpeed } from '../types/ascii';

interface VideoPlayerControlsProps {
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  playbackSpeed: PlaybackSpeed;
  onTogglePlayPause: () => void;
  onSeek: (timeSeconds: number) => void;
  onRestart: () => void;
  onChangeSpeed: (speed: PlaybackSpeed) => void;
  onUnload: () => void;
}

export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '00:00';
  const totalSeconds = Math.floor(seconds);
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function VideoPlayerControls({
  isPlaying,
  currentTime,
  duration,
  playbackSpeed,
  onTogglePlayPause,
  onSeek,
  onRestart,
  onChangeSpeed,
  onUnload,
}: VideoPlayerControlsProps) {
  const safeDuration = duration > 0 ? duration : 0;
  const clampedTime = Math.min(currentTime, safeDuration);

  return (
    <div className="video-player-bar" role="region" aria-label="Video playback controls">
      <div className="video-transport-row">
        <div className="video-transport-left">
          <button
            type="button"
            className="retro-btn is-primary"
            onClick={onTogglePlayPause}
            title={isPlaying ? 'Pause playback' : 'Play ASCII video'}
          >
            {isPlaying ? 'Pause' : 'Play'}
          </button>

          <button
            type="button"
            className="retro-btn is-secondary"
            onClick={onRestart}
            title="Restart video from 00:00"
          >
            Restart
          </button>

          <span className="video-time-readout" aria-label="Playback time">
            {formatDuration(clampedTime)} / {formatDuration(safeDuration)}
          </span>
        </div>

        <div className="video-transport-right">
          <div className="speed-group" role="group" aria-label="Playback speed">
            {VIDEO_PLAYBACK_SPEEDS.map((speed) => (
              <button
                key={speed}
                type="button"
                className={`zoom-btn ${playbackSpeed === speed ? 'is-active' : ''}`}
                onClick={() => onChangeSpeed(speed)}
                title={`Set playback speed to ${speed}x`}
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
            title="Unload current video"
          >
            Unload
          </button>
        </div>
      </div>

      <div className="video-seek-row">
        <input
          type="range"
          className="retro-range video-seek-slider"
          min={0}
          max={safeDuration || 1}
          step={0.05}
          value={clampedTime}
          disabled={safeDuration <= 0}
          onChange={(e) => onSeek(Number(e.target.value))}
          aria-label="Seek video timeline"
          aria-valuetext={`${formatDuration(clampedTime)} of ${formatDuration(safeDuration)}`}
        />
      </div>
    </div>
  );
}

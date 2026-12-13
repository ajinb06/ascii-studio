import { COLOR_MODE_OPTIONS } from '../constants/charsets';
import { detectVideoExportEnvironment, validateVideoExport } from '../engine';
import type { VideoExportEnvironment } from '../engine';
import {
  ConversionSettings,
  LoadedVideo,
  VideoExportStage,
} from '../types/ascii';

/** Frame rates offered by the export panel. */
export const VIDEO_EXPORT_FPS_OPTIONS = [15, 24, 30, 60] as const;

export type VideoExportFps = (typeof VIDEO_EXPORT_FPS_OPTIONS)[number];

export const VIDEO_EXPORT_FORMAT_LABEL = 'WebM';

export interface VideoExportAvailability {
  canExport: boolean;
  message: string | null;
}

/**
 * Checks whether this browser and video can start a WebM export.
 */
export function getVideoExportAvailability(
  video: LoadedVideo | null,
  environment: VideoExportEnvironment = detectVideoExportEnvironment(),
): VideoExportAvailability {
  const message = validateVideoExport(video, environment);
  return { canExport: message === null, message };
}

/**
 * Human-readable progress stage for the export dialog.
 */
export function getVideoExportStageLabel(stage: VideoExportStage | null): string {
  switch (stage) {
    case 'preparing':
      return 'Preparing export';
    case 'recording':
      return 'Recording frames';
    case 'finalizing':
      return 'Finalizing file';
    case 'completed':
      return 'Export complete';
    case 'cancelled':
      return 'Export cancelled';
    default:
      return 'Ready to export';
  }
}

/**
 * Compact file size for the success panel.
 */
export function formatByteSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '—';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

/**
 * Short summary of the ASCII settings that the export will use.
 */
export function describeExportSettings(settings: ConversionSettings): string {
  const modeLabel =
    COLOR_MODE_OPTIONS.find((option) => option.id === settings.colorMode)?.label ??
    settings.colorMode;
  const ramp = `${Array.from(settings.charset).length}-step ramp`;
  return `${settings.outputWidth} cols · ${modeLabel} · ${ramp}`;
}

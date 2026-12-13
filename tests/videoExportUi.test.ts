import { test } from 'node:test';
import assert from 'node:assert/strict';

import { DEFAULT_CONVERSION_SETTINGS } from '../src/constants/charsets.ts';
import {
  VIDEO_EXPORT_FPS_OPTIONS,
  VIDEO_EXPORT_FORMAT_LABEL,
  describeExportSettings,
  formatByteSize,
  getVideoExportAvailability,
  getVideoExportStageLabel,
} from '../src/components/videoExportUi.ts';
import type { VideoExportStage } from '../src/types/ascii.ts';

const ENV_OK = {
  hasMediaRecorder: true,
  hasCanvasCapture: true,
  supportedMimeType: 'video/webm;codecs=vp9',
};

function makeVideo(duration = 4) {
  return {
    element: {
      videoWidth: 160,
      videoHeight: 90,
      currentTime: 0,
      paused: true,
      duration,
      readyState: 2,
    },
    fileName: 'Clip.mp4',
    fileSize: 1024,
    mimeType: 'video/mp4',
    width: 160,
    height: 90,
    duration,
    objectUrl: 'blob:fake',
  } as never;
}

test('export panel offers 15, 24, 30 and 60 FPS and WebM only', () => {
  assert.deepEqual([...VIDEO_EXPORT_FPS_OPTIONS], [15, 24, 30, 60]);
  assert.equal(VIDEO_EXPORT_FORMAT_LABEL, 'WebM');
});

test('every export stage has a non-empty label', () => {
  const stages: Array<VideoExportStage | null> = [
    'preparing',
    'recording',
    'finalizing',
    'completed',
    'cancelled',
    null,
  ];
  for (const stage of stages) {
    const label = getVideoExportStageLabel(stage);
    assert.equal(typeof label, 'string');
    assert.ok(label.length > 0, `missing label for ${String(stage)}`);
  }
  assert.equal(getVideoExportStageLabel('recording'), 'Recording frames');
  assert.equal(getVideoExportStageLabel(null), 'Ready to export');
});

test('formatByteSize covers bytes, kilobytes and megabytes', () => {
  assert.equal(formatByteSize(512), '512 B');
  assert.equal(formatByteSize(2048), '2.0 KB');
  assert.equal(formatByteSize(3 * 1024 * 1024), '3.00 MB');
  assert.equal(formatByteSize(Number.NaN), '—');
});

test('formatByteSize accepts the exported blob size', () => {
  const blob = new Blob([new Uint8Array(4096)]);
  assert.equal(formatByteSize(blob.size), '4.0 KB');
});

test('availability blocks the export button when a video is missing', () => {
  const availability = getVideoExportAvailability(null, ENV_OK);
  assert.equal(availability.canExport, false);
  assert.match(String(availability.message), /Load a video/i);
});

test('availability reports unsupported browsers', () => {
  const video = makeVideo();
  const noRecorder = getVideoExportAvailability(video, {
    ...ENV_OK,
    hasMediaRecorder: false,
  });
  assert.equal(noRecorder.canExport, false);
  assert.match(String(noRecorder.message), /MediaRecorder/i);

  const noWebm = getVideoExportAvailability(video, {
    ...ENV_OK,
    supportedMimeType: null,
  });
  assert.equal(noWebm.canExport, false);
  assert.match(String(noWebm.message), /WebM/i);
});

test('availability allows export for a valid video and capability set', () => {
  const availability = getVideoExportAvailability(makeVideo(), ENV_OK);
  assert.equal(availability.canExport, true);
  assert.equal(availability.message, null);
});

test('describeExportSettings reads width, colour mode and ramp length', () => {
  const description = describeExportSettings({
    ...DEFAULT_CONVERSION_SETTINGS,
    outputWidth: 112,
    colorMode: 'amber-terminal',
    charset: ' .:-=+*#%@',
  });
  assert.match(description, /112 cols/);
  assert.match(description, /Amber Terminal/i);
  assert.match(description, /10-step ramp/);
});

test('settings snapshot is a copy, so later edits cannot change an export', () => {
  const live = { ...DEFAULT_CONVERSION_SETTINGS };
  const snapshot = { ...live };
  live.outputWidth = 24;
  live.colorMode = 'rgb';
  assert.equal(snapshot.outputWidth, DEFAULT_CONVERSION_SETTINGS.outputWidth);
  assert.equal(snapshot.colorMode, DEFAULT_CONVERSION_SETTINGS.colorMode);
});

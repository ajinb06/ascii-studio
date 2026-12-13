import { test } from 'node:test';
import assert from 'node:assert/strict';

import { DEFAULT_CONVERSION_SETTINGS } from '../src/constants/charsets.ts';
import {
  buildUniformTimings,
  frameIndexAtTime,
  getAnimationDuration,
  stepPlayback,
} from '../src/engine/animationTimeline.ts';
import {
  DEFAULT_VIDEO_ANIMATION_FPS,
  VIDEO_ANIMATION_FPS_OPTIONS,
  VIDEO_ANIMATION_LIMITS,
  VideoAnimationCancelledError,
  conversionSettingsKey,
  createAsciiAnimationData,
  generateAsciiAnimationFrames,
  getVideoAnimationFrameCount,
  validateVideoAnimation,
} from '../src/engine/video/videoAnimation.ts';
import type { AsciiOutput, ConversionSettings } from '../src/types/ascii.ts';

function makeFrame(value: number, columns = 4): AsciiOutput {
  const line = String(value % 1000).padStart(columns, '0');
  return {
    columns,
    rows: 1,
    lines: [line],
    plainText: line,
    coloredLines: [],
    pixelColors: [],
    foregroundColor: '#33ff66',
    renderTimeMs: 0.1,
  };
}

function settings(overrides: Partial<ConversionSettings> = {}): ConversionSettings {
  return { ...DEFAULT_CONVERSION_SETTINGS, ...overrides };
}

test('offers 5, 10, 15 and 24 FPS with 15 as the default', () => {
  assert.deepEqual(VIDEO_ANIMATION_FPS_OPTIONS, [5, 10, 15, 24]);
  assert.equal(DEFAULT_VIDEO_ANIMATION_FPS, 15);
  assert.equal(getVideoAnimationFrameCount(1, 5), 5);
  assert.equal(getVideoAnimationFrameCount(1, 10), 10);
  assert.equal(getVideoAnimationFrameCount(1, 15), 15);
  assert.equal(getVideoAnimationFrameCount(1, 24), 24);
  assert.equal(getVideoAnimationFrameCount(2, 15), 30);
});

test('rejects clips that exceed the animation limits', () => {
  assert.equal(validateVideoAnimation(1.5, 15), null);
  assert.match(validateVideoAnimation(0.05, 15) ?? '', /no readable duration/i);
  assert.match(
    validateVideoAnimation(VIDEO_ANIMATION_LIMITS.maxDurationSeconds + 5, 15) ?? '',
    /limited to 20 s/i,
  );
  assert.match(validateVideoAnimation(1, 12 as never) ?? '', /5, 10, 15 or 24/i);
});

test('creates animation data with frames, delays and colour settings', () => {
  const frames = [makeFrame(1), makeFrame(2), makeFrame(3)];
  const sourceSettings = settings({ colorMode: 'amber-terminal', outputWidth: 60 });

  const animation = createAsciiAnimationData({
    frames,
    settings: sourceSettings,
    fps: 10,
    source: {
      fileName: 'clip.mp4',
      width: 640,
      height: 360,
      durationSeconds: 0.3,
    },
  });

  assert.equal(animation.frames.length, 3);
  assert.equal(animation.columns, 4);
  assert.equal(animation.rows, 1);
  assert.equal(animation.frameDelayMs, 100);
  assert.equal(animation.totalDurationMs, 300);
  assert.equal(animation.fps, 10);
  assert.equal(animation.colors.colorMode, 'amber-terminal');
  assert.equal(animation.colors.foregroundColor, '#ffb000');
  assert.equal(animation.colors.backgroundColor, sourceSettings.backgroundColor);
  assert.equal(animation.settings.outputWidth, 60);
  assert.deepEqual(animation.source, {
    fileName: 'clip.mp4',
    width: 640,
    height: 360,
    durationSeconds: 0.3,
    fps: 10,
  });

  assert.notEqual(animation.settings, sourceSettings);
});

test('generates frames in order, reports progress and releases resources', async () => {
  const events: string[] = [];
  const capturedTimes: number[] = [];
  const progress: Array<[number, number]> = [];

  const animation = await generateAsciiAnimationFrames({
    durationSeconds: 0.8,
    fps: 10,
    settings: settings(),
    source: { fileName: 'clip.mp4', width: 640, height: 360 },
    prepare: () => events.push('prepare'),
    release: () => events.push('release'),
    onProgress: (current, total) => progress.push([current, total]),
    captureFrame: (timeSeconds) => {
      capturedTimes.push(timeSeconds);
      return makeFrame(capturedTimes.length);
    },
  });

  assert.equal(animation.frames.length, 8);
  assert.deepEqual(
    animation.frames.map((frame) => frame.plainText),
    ['0001', '0002', '0003', '0004', '0005', '0006', '0007', '0008'],
  );
  assert.deepEqual(
    capturedTimes.map((time) => Number(time.toFixed(3))),
    [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7],
  );
  assert.equal(progress.length, 8);
  assert.deepEqual(progress[0], [1, 8]);
  assert.deepEqual(progress[7], [8, 8]);
  assert.deepEqual(events, ['prepare', 'release']);
  assert.equal(animation.frameDelayMs, 100);
  assert.equal(animation.totalDurationMs, 800);
});

test('cancellation stops generation and releases resources', async () => {
  const controller = new AbortController();
  let released = false;
  let captured = 0;

  await assert.rejects(
    generateAsciiAnimationFrames({
      durationSeconds: 2,
      fps: 15,
      settings: settings(),
      source: { fileName: 'clip.mp4', width: 320, height: 180 },
      signal: controller.signal,
      release: () => {
        released = true;
      },
      captureFrame: () => {
        captured += 1;
        if (captured === 4) controller.abort();
        return makeFrame(captured);
      },
    }),
    (error: unknown) => error instanceof VideoAnimationCancelledError,
  );

  assert.equal(captured, 4);
  assert.equal(released, true);
});

test('limit errors stop before any frame is prepared', async () => {
  let prepared = false;
  let released = false;

  await assert.rejects(
    generateAsciiAnimationFrames({
      durationSeconds: 45,
      fps: 15,
      settings: settings(),
      source: { fileName: 'long.mp4', width: 320, height: 180 },
      prepare: () => {
        prepared = true;
      },
      release: () => {
        released = true;
      },
      captureFrame: () => makeFrame(1),
    }),
    /limited to 20 s/i,
  );

  assert.equal(prepared, false);
  assert.equal(released, false);
});

test('animation settings key detects conversion changes', () => {
  const base = settings();
  assert.equal(conversionSettingsKey(base), conversionSettingsKey({ ...base }));
  assert.notEqual(
    conversionSettingsKey(base),
    conversionSettingsKey({ ...base, colorMode: 'rgb' }),
  );
  assert.notEqual(
    conversionSettingsKey(base),
    conversionSettingsKey({ ...base, outputWidth: 120 }),
  );
});

test('uniform timelines and frame lookup use the GIF-style timing model', () => {
  const timings = buildUniformTimings(4, 100);

  assert.deepEqual(
    timings.map((timing) => timing.startTimeMs),
    [0, 100, 200, 300],
  );
  assert.equal(getAnimationDuration(timings), 400);
  assert.equal(getAnimationDuration([]), 0);

  assert.equal(frameIndexAtTime(timings, 0), 0);
  assert.equal(frameIndexAtTime(timings, 99), 0);
  assert.equal(frameIndexAtTime(timings, 100), 1);
  assert.equal(frameIndexAtTime(timings, 399), 3);
  assert.equal(frameIndexAtTime(timings, 5000), 3);
  assert.equal(frameIndexAtTime([], 100), 0);
});

test('playback advances, loops and stops at the end', () => {
  const timings = buildUniformTimings(4, 100);

  const advanced = stepPlayback({
    elapsedMs: 0,
    frameIndex: 0,
    timings,
    deltaMs: 250,
    loop: false,
  });
  assert.equal(advanced.elapsedMs, 250);
  assert.equal(advanced.frameIndex, 2);
  assert.equal(advanced.ended, false);

  const ended = stepPlayback({
    elapsedMs: 250,
    frameIndex: 2,
    timings,
    deltaMs: 200,
    loop: false,
  });
  assert.equal(ended.elapsedMs, 400);
  assert.equal(ended.frameIndex, 3);
  assert.equal(ended.ended, true);

  const wrapped = stepPlayback({
    elapsedMs: 350,
    frameIndex: 3,
    timings,
    deltaMs: 100,
    loop: true,
  });
  assert.equal(wrapped.elapsedMs, 50);
  assert.equal(wrapped.frameIndex, 0);
  assert.equal(wrapped.ended, false);

  const empty = stepPlayback({
    elapsedMs: 0,
    frameIndex: 0,
    timings: [],
    deltaMs: 100,
    loop: true,
  });
  assert.deepEqual(empty, { elapsedMs: 0, frameIndex: 0, ended: true });
});

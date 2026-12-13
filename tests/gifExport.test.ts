import { test } from 'node:test';
import assert from 'node:assert/strict';

import { DEFAULT_CONVERSION_SETTINGS } from '../src/constants/charsets.ts';
import { decodeGif } from '../src/engine/gif/gifDecoder.ts';
import {
  GifEncoder,
  encodeAnimatedGif,
  quantizeGifFrame,
} from '../src/engine/gifEncoder/gifEncoder.ts';
import {
  GIF_EXPORT_LIMITS,
  buildGifExportFilename,
  buildGifExportPlan,
  buildGifExportSchedule,
  validateGifExportPlan,
} from '../src/engine/gifEncoder/gifExportPlan.ts';
import {
  GifExportCancelledError,
  runGifExport,
} from '../src/engine/gifEncoder/gifExportRunner.ts';
import type { AsciiAnimationData } from '../src/types/animation.ts';
import type { AsciiOutput, ConversionSettings } from '../src/types/ascii.ts';
import type { GifExportOptions } from '../src/types/gifExport.ts';

function settings(overrides: Partial<ConversionSettings> = {}): ConversionSettings {
  return { ...DEFAULT_CONVERSION_SETTINGS, ...overrides };
}

function makeAscii(value: number): AsciiOutput {
  return {
    columns: 4,
    rows: 1,
    lines: [String(value).padStart(4, '0')],
    plainText: String(value).padStart(4, '0'),
    coloredLines: [],
    pixelColors: [],
    foregroundColor: '#33ff66',
    renderTimeMs: 0.1,
  };
}

function makeAnimation(
  count: number,
  delayMs = 100,
  delays?: number[],
): AsciiAnimationData {
  return {
    frames: Array.from({ length: count }, (_, index) => makeAscii(index + 1)),
    columns: 4,
    rows: 1,
    frameDelayMs: delayMs,
    frameDelaysMs: delays,
    totalDurationMs: delays
      ? delays.reduce((sum, delay) => sum + delay, 0)
      : count * delayMs,
    fps: 10,
    colors: {
      colorMode: 'green-phosphor',
      foregroundColor: '#33ff66',
      monochromeColor: '#e8f5ec',
      backgroundColor: '#040805',
      transparentBackground: false,
    },
    settings: settings(),
    source: {
      fileName: 'clip.mp4',
      width: 320,
      height: 180,
      durationSeconds: count / 10,
      fps: 10,
    },
  };
}

function defaultOptions(overrides: Partial<GifExportOptions> = {}): GifExportOptions {
  return {
    fps: 'original',
    size: 'original',
    color: 'original',
    loop: 'infinite',
    background: 'current',
    ...overrides,
  };
}

function solidRgba(
  width: number,
  height: number,
  color: [number, number, number],
  alpha = 255,
): Uint8ClampedArray {
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let offset = 0; offset < rgba.length; offset += 4) {
    rgba[offset] = color[0];
    rgba[offset + 1] = color[1];
    rgba[offset + 2] = color[2];
    rgba[offset + 3] = alpha;
  }
  return rgba;
}

function pixelAt(
  data: Uint8ClampedArray,
  width: number,
  x: number,
  y: number,
): number[] {
  const offset = (y * width + x) * 4;
  return Array.from(data.subarray(offset, offset + 4));
}

test('writes a valid GIF89a animation with ordered frames and delays', () => {
  const width = 8;
  const height = 6;
  const colors: Array<[number, number, number]> = [
    [255, 0, 0],
    [0, 255, 0],
    [0, 0, 255],
  ];
  const bytes = encodeAnimatedGif(
    colors.map((color, index) => ({
      rgba: solidRgba(width, height, color),
      delayMs: (index + 1) * 100,
    })),
    { width, height, loop: 'infinite', transparent: false },
  );

  assert.equal(String.fromCharCode(...bytes.subarray(0, 6)), 'GIF89a');

  const decoded = decodeGif(bytes);
  assert.equal(decoded.width, width);
  assert.equal(decoded.height, height);
  assert.equal(decoded.frames.length, 3);
  assert.equal(decoded.loopCount, 0);
  assert.deepEqual(
    decoded.frames.map((frame) => frame.delayMs),
    [100, 200, 300],
  );

  assert.deepEqual(pixelAt(decoded.frames[0].rgba, width, 4, 3), [255, 0, 0, 255]);
  assert.deepEqual(pixelAt(decoded.frames[1].rgba, width, 4, 3), [0, 255, 0, 255]);
  assert.deepEqual(pixelAt(decoded.frames[2].rgba, width, 4, 3), [0, 0, 255, 255]);
});

test('writes play-once GIFs without a loop extension', () => {
  const bytes = encodeAnimatedGif(
    [{ rgba: solidRgba(4, 4, [200, 120, 40]), delayMs: 120 }],
    { width: 4, height: 4, loop: 'once', transparent: false },
  );

  const decoded = decodeGif(bytes);
  assert.equal(decoded.loopCount, 1);
  const text = String.fromCharCode(...bytes);
  assert.equal(text.includes('NETSCAPE2.0'), false);
});

test('reduces many colours to a GIF palette and keeps approximate colours', () => {
  const width = 16;
  const height = 16;
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const offset = (y * width + x) * 4;
      rgba[offset] = x * 16;
      rgba[offset + 1] = y * 16;
      rgba[offset + 2] = 128;
      rgba[offset + 3] = 255;
    }
  }

  const quantized = quantizeGifFrame(rgba, width, height, false);
  assert.ok(quantized.palette.length > 1);
  assert.ok(quantized.palette.length <= 256);
  assert.equal(quantized.transparentIndex, null);

  const decoded = decodeGif(
    encodeAnimatedGif([{ rgba, delayMs: 100 }], {
      width,
      height,
      loop: 'once',
      transparent: false,
    }),
  );
  const pixel = pixelAt(decoded.frames[0].rgba, width, 9, 11);
  assert.ok(Math.abs(pixel[0] - 144) <= 12, `red was ${pixel[0]}`);
  assert.ok(Math.abs(pixel[1] - 176) <= 12, `green was ${pixel[1]}`);
  assert.ok(Math.abs(pixel[2] - 128) <= 12, `blue was ${pixel[2]}`);
});

test('preserves monochrome ink and background colours', () => {
  const width = 4;
  const height = 2;
  const rgba = solidRgba(width, height, [4, 8, 5]);
  const ink: [number, number, number] = [232, 245, 236];
  for (let x = 0; x < width; x += 1) {
    const offset = (0 * width + x) * 4;
    rgba[offset] = ink[0];
    rgba[offset + 1] = ink[1];
    rgba[offset + 2] = ink[2];
  }

  const decoded = decodeGif(
    encodeAnimatedGif([{ rgba, delayMs: 100 }], {
      width,
      height,
      loop: 'once',
      transparent: false,
    }),
  );

  assert.deepEqual(pixelAt(decoded.frames[0].rgba, width, 1, 0), [232, 245, 236, 255]);
  assert.deepEqual(pixelAt(decoded.frames[0].rgba, width, 1, 1), [4, 8, 5, 255]);
});

test('keeps transparent pixels transparent', () => {
  const width = 4;
  const height = 2;
  const rgba = solidRgba(width, height, [255, 80, 0], 0);
  for (let x = 0; x < 2; x += 1) {
    for (let y = 0; y < height; y += 1) {
      const offset = (y * width + x) * 4;
      rgba[offset + 3] = 255;
    }
  }

  const quantized = quantizeGifFrame(rgba, width, height, true);
  assert.equal(quantized.transparentIndex, 0);

  const decoded = decodeGif(
    encodeAnimatedGif([{ rgba, delayMs: 100 }], {
      width,
      height,
      loop: 'once',
      transparent: true,
    }),
  );

  assert.deepEqual(pixelAt(decoded.frames[0].rgba, width, 0, 0), [255, 80, 0, 255]);
  assert.deepEqual(pixelAt(decoded.frames[0].rgba, width, 3, 1), [0, 0, 0, 0]);
});

test('rejects invalid encoder input', () => {
  assert.throws(
    () => new GifEncoder({ width: 0, height: 4, loop: 'once', transparent: false }),
    /positive whole numbers/i,
  );
  assert.throws(() => new GifEncoder({
    width: 2,
    height: 2,
    loop: 'once',
    transparent: false,
  }).finish(), /at least one frame/i);

  const encoder = new GifEncoder({
    width: 2,
    height: 2,
    loop: 'once',
    transparent: false,
  });
  assert.throws(
    () => encoder.addFrame(new Uint8ClampedArray(8), 100),
    /does not match/i,
  );
  assert.throws(() => quantizeGifFrame(new Uint8ClampedArray(8), 2, 2, false));
});

test('resamples video-style timing and preserves original GIF timing', () => {
  const animation = makeAnimation(4, 100);

  const original = buildGifExportSchedule(animation, 'original');
  assert.deepEqual(
    original.frames.map((frame) => frame.sourceFrameIndex),
    [0, 1, 2, 3],
  );
  assert.deepEqual(
    original.frames.map((frame) => frame.delayMs),
    [100, 100, 100, 100],
  );
  assert.equal(original.durationMs, 400);
  assert.equal(original.fps, 10);

  const ten = buildGifExportSchedule(animation, 10);
  assert.deepEqual(
    ten.frames.map((frame) => frame.sourceFrameIndex),
    [0, 1, 2, 3],
  );

  const five = buildGifExportSchedule(animation, 5);
  assert.deepEqual(
    five.frames.map((frame) => frame.sourceFrameIndex),
    [0, 2],
  );
  assert.deepEqual(
    five.frames.map((frame) => frame.delayMs),
    [200, 200],
  );
  assert.equal(five.durationMs, 400);

  const uneven = makeAnimation(3, 100, [100, 300, 100]);
  const unevenOriginal = buildGifExportSchedule(uneven, 'original');
  assert.deepEqual(
    unevenOriginal.frames.map((frame) => frame.delayMs),
    [100, 300, 100],
  );
  assert.equal(unevenOriginal.durationMs, 500);
  assert.equal(Math.round(unevenOriginal.fps * 100) / 100, 6);
});

test('enforces frame, dimension and memory limits', () => {
  const huge = makeAnimation(GIF_EXPORT_LIMITS.maxFrames + 1);
  assert.throws(
    () => buildGifExportSchedule(huge, 'original'),
    /limited to 180 frames/i,
  );

  assert.throws(
    () => buildGifExportPlan(makeAnimation(4), defaultOptions({
      size: 'custom',
      customWidth: 2000,
      customHeight: 200,
    }), 400, 200),
    /cannot exceed 1200 px/i,
  );

  assert.throws(
    () => buildGifExportPlan(makeAnimation(30), defaultOptions({
      size: 'custom',
      customWidth: 1200,
      customHeight: 1200,
    }), 400, 200),
    /million pixels/i,
  );

  assert.throws(
    () => buildGifExportPlan(makeAnimation(60), defaultOptions(), 1000, 600),
    /million pixels/i,
  );

  const valid = buildGifExportPlan(makeAnimation(4), defaultOptions(), 400, 200);
  assert.equal(valid.width, 400);
  assert.equal(valid.height, 200);
  assert.equal(validateGifExportPlan(valid), null);
});

test('resolves size presets and builds a meaningful filename', () => {
  const animation = makeAnimation(4);
  const small = buildGifExportPlan(
    animation,
    defaultOptions({ size: 'small' }),
    400,
    200,
  );
  assert.deepEqual([small.width, small.height], [200, 100]);

  const custom = buildGifExportPlan(
    animation,
    defaultOptions({
      size: 'custom',
      customWidth: 320,
      customHeight: 180,
      fps: 15,
      color: 'amber-terminal',
    }),
    400,
    200,
  );
  assert.deepEqual([custom.width, custom.height], [320, 180]);
  assert.equal(custom.frames.length, 6);
  assert.match(
    buildGifExportFilename('My Clip.MP4', custom, 'amber-terminal'),
    /^my-clip_ascii-gif-320x180-15fps-amber-terminal\.gif$/,
  );
});

test('runs the export loop in order and reports every stage', async () => {
  const animation = makeAnimation(3);
  const plan = buildGifExportPlan(animation, defaultOptions(), 60, 40);
  const stages: string[] = [];
  const rendered: number[] = [];
  const renderingProgress: number[] = [];

  const result = await runGifExport({
    plan,
    yieldToUi: () => Promise.resolve(),
    onProgress: (progress) => {
      if (stages[stages.length - 1] !== progress.stage) {
        stages.push(progress.stage);
      }
      if (progress.stage === 'rendering') renderingProgress.push(progress.percentage);
    },
    renderFrame: (frame) => {
      rendered.push(frame.sourceFrameIndex);
      return solidRgba(plan.width, plan.height, [
        frame.sourceFrameIndex * 80,
        40,
        90,
      ]);
    },
  });

  assert.deepEqual(rendered, [0, 1, 2]);
  assert.equal(result.frameCount, 3);
  assert.equal(result.blob.type, 'image/gif');
  assert.deepEqual(stages, [
    'preparing',
    'rendering',
    'encoding',
    'finalizing',
  ]);
  assert.equal(renderingProgress.length, 3);
  assert.ok(renderingProgress[2] > renderingProgress[0]);
  const bytes = new Uint8Array(await result.blob.arrayBuffer());
  assert.equal(bytes[0], 'G'.charCodeAt(0));
  assert.equal(decodeGif(bytes).frames.length, 3);
});

test('cancellation stops before and during encoding', async () => {
  const animation = makeAnimation(4);
  const plan = buildGifExportPlan(animation, defaultOptions(), 60, 40);

  const before = new AbortController();
  before.abort();
  await assert.rejects(
    runGifExport({
      plan,
      signal: before.signal,
      renderFrame: () => solidRgba(60, 40, [1, 2, 3]),
    }),
    (error: unknown) => error instanceof GifExportCancelledError,
  );

  const during = new AbortController();
  let rendered = 0;
  await assert.rejects(
    runGifExport({
      plan,
      signal: during.signal,
      yieldToUi: () => Promise.resolve(),
      renderFrame: () => {
        rendered += 1;
        if (rendered === 2) during.abort();
        return solidRgba(60, 40, [1, 2, 3]);
      },
    }),
    (error: unknown) => error instanceof GifExportCancelledError,
  );
  assert.equal(rendered, 2);
});

test('cancellation works inside encoding chunks of one large frame', async () => {
  const plan = buildGifExportPlan(makeAnimation(1), defaultOptions(), 512, 512);
  const controller = new AbortController();
  const stages: string[] = [];
  let yields = 0;

  await assert.rejects(
    runGifExport({
      plan,
      signal: controller.signal,
      encodingChunkPixels: 1024,
      onProgress: (progress) => {
        if (stages[stages.length - 1] !== progress.stage) stages.push(progress.stage);
      },
      yieldToUi: () => {
        yields += 1;
        controller.abort();
        return Promise.resolve();
      },
      renderFrame: () => solidRgba(512, 512, [20, 40, 60]),
    }),
    (error: unknown) => error instanceof GifExportCancelledError,
  );

  assert.ok(yields > 0, 'the cancel signal was checked during encoding');
  assert.deepEqual(stages, ['preparing'], 'the frame never reached rendering progress');
});

test('async frame encoding matches the synchronous GIF bytes', async () => {
  const width = 32;
  const height = 24;
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const offset = (y * width + x) * 4;
      rgba[offset] = (x * 7 + y) % 256;
      rgba[offset + 1] = (y * 11 + x) % 256;
      rgba[offset + 2] = (x * 13 + y * 3) % 256;
      rgba[offset + 3] = (x + y) % 7 === 0 ? 0 : 255;
    }
  }
  const frames = [
    { rgba, delayMs: 80 },
    { rgba: solidRgba(width, height, [80, 120, 160], 255), delayMs: 120 },
  ];
  const options = { width, height, loop: 'infinite' as const, transparent: true };

  const syncBytes = encodeAnimatedGif(frames, options);
  const encoder = new GifEncoder(options);
  let yields = 0;
  for (const frame of frames) {
    await encoder.addFrameAsync(frame.rgba, frame.delayMs, {
      chunkPixels: 64,
      yieldToUi: () => {
        yields += 1;
        return Promise.resolve();
      },
    });
  }
  const asyncBytes = encoder.finish();

  assert.deepEqual(asyncBytes, syncBytes);
  assert.ok(yields > 10, 'encoding used multiple chunks');

  const decoded = decodeGif(asyncBytes);
  assert.equal(decoded.frames.length, 2);
  assert.equal(decoded.loopCount, 0);
  assert.deepEqual(
    decoded.frames.map((frame) => frame.delayMs),
    [80, 120],
  );
  assert.deepEqual(pixelAt(decoded.frames[0].rgba, width, 0, 0), [0, 0, 0, 0]);
});

test('large permitted frames yield between bounded chunks', async () => {
  const width = 1024;
  const height = 1024;
  const encoder = new GifEncoder({
    width,
    height,
    loop: 'once',
    transparent: false,
  });
  let yields = 0;

  await encoder.addFrameAsync(solidRgba(width, height, [30, 60, 90]), 100, {
    yieldToUi: () => {
      yields += 1;
      return Promise.resolve();
    },
  });

  const blob = encoder.finishBlob();
  assert.ok(yields >= 12, `only ${yields} yield points`);
  assert.equal(decodeGif(new Uint8Array(await blob.arrayBuffer())).frames.length, 1);
});

test('an encoder is single-use and cannot finish twice', () => {
  const encoder = new GifEncoder({
    width: 2,
    height: 2,
    loop: 'infinite',
    transparent: false,
  });
  encoder.addFrame(solidRgba(2, 2, [10, 20, 30]), 100);
  const bytes = encoder.finish();
  assert.ok(bytes.length > 20);
  assert.throws(() => encoder.finish(), /already been finished/i);
  assert.throws(
    () => encoder.addFrame(solidRgba(2, 2, [1, 2, 3]), 100),
    /after the GIF is finished/i,
  );
});

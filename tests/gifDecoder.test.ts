import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  GIF_LIMITS,
  decodeGif,
  isGifBytes,
  normalizeGifDelay,
} from '../src/engine/gif/gifDecoder.ts';
import { validateGifFile } from '../src/engine/gif/gifLoader.ts';
import type { DecodedGif } from '../src/types/gif.ts';

type Rgb = readonly [number, number, number];

interface FixtureFrame {
  left?: number;
  top?: number;
  width: number;
  height: number;
  /** Palette indices in the frame's stored (interlaced) row order. */
  pixels: number[];
  delay: number;
  disposal?: number;
  transparentIndex?: number | null;
  interlaced?: boolean;
}

interface FixtureOptions {
  width: number;
  height: number;
  palette: Rgb[];
  frames: FixtureFrame[];
  loopCount?: number | null;
  /** Logical screen background colour index. Defaults to 0. */
  backgroundIndex?: number;
}

function uint16(value: number): number[] {
  return [value & 0xff, (value >> 8) & 0xff];
}

function packCodes(codes: number[], codeSize: number): Uint8Array {
  const bytes: number[] = [];
  let buffer = 0;
  let bits = 0;

  for (const code of codes) {
    buffer |= code << bits;
    bits += codeSize;
    while (bits >= 8) {
      bytes.push(buffer & 0xff);
      buffer >>>= 8;
      bits -= 8;
    }
  }

  if (bits > 0) {
    bytes.push(buffer & 0xff);
  }

  return Uint8Array.from(bytes);
}

function encodeLzw(indices: number[], minCodeSize: number): Uint8Array {
  const clear = 1 << minCodeSize;
  const end = clear + 1;
  const codeSize = minCodeSize + 1;

  // Clear before each pixel keeps the code size constant. This is unusual but
  // valid LZW, and it makes the fixture writer small.
  const codes: number[] = [];
  for (const index of indices) {
    codes.push(clear, index);
  }
  codes.push(end);

  return packCodes(codes, codeSize);
}

function subBlocks(data: Uint8Array): number[] {
  const out: number[] = [];
  for (let offset = 0; offset < data.length; offset += 255) {
    const chunk = data.subarray(offset, offset + 255);
    out.push(chunk.length, ...chunk);
  }
  out.push(0);
  return out;
}

function buildGif(options: FixtureOptions): Uint8Array {
  const { width, height, palette, frames } = options;
  const tableSizeBits = Math.round(Math.log2(palette.length)) - 1;
  const bytes: number[] = [];

  for (const char of 'GIF89a') {
    bytes.push(char.charCodeAt(0));
  }

  bytes.push(...uint16(width), ...uint16(height));
  bytes.push(0x80 | 0x70 | tableSizeBits);
  bytes.push(options.backgroundIndex ?? 0, 0);

  for (const [r, g, b] of palette) {
    bytes.push(r, g, b);
  }

  if (options.loopCount !== null && options.loopCount !== undefined) {
    bytes.push(0x21, 0xff, 0x0b);
    for (const char of 'NETSCAPE2.0') {
      bytes.push(char.charCodeAt(0));
    }
    bytes.push(0x03, 0x01, ...uint16(options.loopCount), 0x00);
  }

  const minCodeSize = Math.max(2, Math.ceil(Math.log2(palette.length)));

  for (const frame of frames) {
    const transparent = frame.transparentIndex ?? null;
    const disposal = frame.disposal ?? 0;
    const controlPacked = (disposal << 2) | (transparent !== null ? 1 : 0);

    bytes.push(0x21, 0xf9, 0x04, controlPacked, ...uint16(frame.delay));
    bytes.push(transparent ?? 0, 0x00);

    bytes.push(0x2c);
    bytes.push(...uint16(frame.left ?? 0), ...uint16(frame.top ?? 0));
    bytes.push(...uint16(frame.width), ...uint16(frame.height));
    bytes.push(frame.interlaced ? 0x40 : 0x00);

    bytes.push(minCodeSize);
    bytes.push(...subBlocks(encodeLzw(frame.pixels, minCodeSize)));
  }

  bytes.push(0x3b);
  return Uint8Array.from(bytes);
}

function pixelAt(gif: DecodedGif, x: number, y: number): number[] {
  const offset = (y * gif.width + x) * 4;
  const frame = gif.frames[0];
  return Array.from(frame.rgba.subarray(offset, offset + 4));
}

function pixelInFrame(
  gif: DecodedGif,
  frameIndex: number,
  x: number,
  y: number,
): number[] {
  const offset = (y * gif.width + x) * 4;
  return Array.from(gif.frames[frameIndex].rgba.subarray(offset, offset + 4));
}

const RED: Rgb = [255, 0, 0];
const GREEN: Rgb = [0, 255, 0];
const BLUE: Rgb = [0, 0, 255];
const YELLOW: Rgb = [255, 255, 0];

test('decodes frames, pixels, delays and timeline start times', () => {
  const gif = decodeGif(
    buildGif({
      width: 2,
      height: 2,
      palette: [RED, GREEN, BLUE, YELLOW],
      frames: [
        { width: 2, height: 2, pixels: [0, 0, 0, 0], delay: 10 },
        { width: 2, height: 2, pixels: [1, 1, 1, 1], delay: 20 },
      ],
    }),
  );

  assert.equal(gif.width, 2);
  assert.equal(gif.height, 2);
  assert.equal(gif.frames.length, 2);
  assert.equal(gif.loopCount, 1);

  assert.deepEqual(pixelAt(gif, 0, 0), [255, 0, 0, 255]);
  assert.deepEqual(pixelInFrame(gif, 1, 1, 1), [0, 255, 0, 255]);

  assert.equal(gif.frames[0].delayMs, 100);
  assert.equal(gif.frames[1].delayMs, 200);
  assert.equal(gif.frames[0].startTimeMs, 0);
  assert.equal(gif.frames[1].startTimeMs, 100);
  assert.equal(gif.totalDurationMs, 300);
});

test('reads NETSCAPE loop counts', () => {
  const base = {
    width: 1,
    height: 1,
    palette: [RED, BLUE],
    frames: [{ width: 1, height: 1, pixels: [0], delay: 10 }],
  };

  assert.equal(decodeGif(buildGif({ ...base, loopCount: 0 })).loopCount, 0);
  assert.equal(decodeGif(buildGif({ ...base, loopCount: 3 })).loopCount, 3);
  assert.equal(decodeGif(buildGif(base)).loopCount, 1);
});

test('composes transparent pixels over the previous frame', () => {
  const gif = decodeGif(
    buildGif({
      width: 2,
      height: 2,
      palette: [RED, GREEN, BLUE, YELLOW],
      frames: [
        { width: 2, height: 2, pixels: [0, 0, 0, 0], delay: 10 },
        {
          width: 2,
          height: 2,
          pixels: [1, 1, 1, 0],
          delay: 10,
          transparentIndex: 0,
          disposal: 1,
        },
      ],
    }),
  );

  assert.equal(gif.frames.length, 2);
  assert.deepEqual(pixelInFrame(gif, 1, 0, 0), [0, 255, 0, 255]);
  assert.deepEqual(pixelInFrame(gif, 1, 1, 1), [255, 0, 0, 255]);
});

test('disposal 2 restores the opaque background colour', () => {
  const gif = decodeGif(
    buildGif({
      width: 2,
      height: 2,
      palette: [BLUE, RED, GREEN, YELLOW],
      backgroundIndex: 0,
      frames: [
        { width: 2, height: 2, pixels: [1, 1, 1, 1], delay: 10 },
        { width: 2, height: 2, pixels: [2, 2, 2, 2], delay: 10, disposal: 2 },
        { width: 1, height: 1, pixels: [2], delay: 10 },
      ],
    }),
  );

  assert.deepEqual(pixelInFrame(gif, 2, 0, 0), [0, 255, 0, 255]);
  assert.deepEqual(pixelInFrame(gif, 2, 1, 0), [0, 0, 255, 255]);
  assert.deepEqual(pixelInFrame(gif, 2, 0, 1), [0, 0, 255, 255]);
  assert.deepEqual(pixelInFrame(gif, 2, 1, 1), [0, 0, 255, 255]);
});

test('disposal 2 stays transparent when the background is the transparent index', () => {
  const gif = decodeGif(
    buildGif({
      width: 2,
      height: 2,
      palette: [BLUE, RED, GREEN, YELLOW],
      backgroundIndex: 0,
      frames: [
        {
          width: 2,
          height: 2,
          pixels: [1, 1, 1, 1],
          delay: 10,
          disposal: 2,
          transparentIndex: 0,
        },
        { width: 1, height: 1, pixels: [1], delay: 10 },
      ],
    }),
  );

  assert.deepEqual(pixelInFrame(gif, 1, 0, 0), [255, 0, 0, 255]);
  assert.deepEqual(pixelInFrame(gif, 1, 1, 0), [0, 0, 0, 0]);
  assert.deepEqual(pixelInFrame(gif, 1, 0, 1), [0, 0, 0, 0]);
});

test('disposal 2 only restores the frame rectangle', () => {
  const gif = decodeGif(
    buildGif({
      width: 2,
      height: 2,
      palette: [BLUE, RED, GREEN, YELLOW],
      backgroundIndex: 0,
      frames: [
        { width: 2, height: 2, pixels: [1, 1, 1, 1], delay: 10 },
        {
          left: 1,
          top: 1,
          width: 1,
          height: 1,
          pixels: [2],
          delay: 10,
          disposal: 2,
        },
        { left: 1, width: 1, height: 1, pixels: [3], delay: 10 },
      ],
    }),
  );

  assert.deepEqual(pixelInFrame(gif, 2, 1, 0), [255, 255, 0, 255]);
  assert.deepEqual(pixelInFrame(gif, 2, 1, 1), [0, 0, 255, 255]);
  assert.deepEqual(pixelInFrame(gif, 2, 0, 0), [255, 0, 0, 255]);
  assert.deepEqual(pixelInFrame(gif, 2, 0, 1), [255, 0, 0, 255]);
});

test('consecutive disposal 2 frames each restore the background', () => {
  const gif = decodeGif(
    buildGif({
      width: 2,
      height: 2,
      palette: [BLUE, RED, GREEN, YELLOW],
      backgroundIndex: 0,
      frames: [
        { width: 2, height: 2, pixels: [1, 1, 1, 1], delay: 10 },
        { width: 2, height: 2, pixels: [2, 2, 2, 2], delay: 10, disposal: 2 },
        { width: 2, height: 2, pixels: [3, 3, 3, 3], delay: 10, disposal: 2 },
        { width: 1, height: 1, pixels: [1], delay: 10 },
      ],
    }),
  );

  assert.deepEqual(pixelInFrame(gif, 3, 0, 0), [255, 0, 0, 255]);
  assert.deepEqual(pixelInFrame(gif, 3, 1, 0), [0, 0, 255, 255]);
  assert.deepEqual(pixelInFrame(gif, 3, 0, 1), [0, 0, 255, 255]);
  assert.deepEqual(pixelInFrame(gif, 3, 1, 1), [0, 0, 255, 255]);
});

test('disposal 3 restores the previous canvas', () => {
  const gif = decodeGif(
    buildGif({
      width: 2,
      height: 1,
      palette: [RED, GREEN, BLUE, YELLOW],
      frames: [
        { width: 1, height: 1, pixels: [0], delay: 5, disposal: 3 },
        { left: 1, width: 1, height: 1, pixels: [1], delay: 5 },
      ],
    }),
  );

  assert.deepEqual(pixelInFrame(gif, 0, 0, 0), [255, 0, 0, 255]);
  assert.deepEqual(pixelInFrame(gif, 1, 0, 0), [0, 0, 0, 0]);
  assert.deepEqual(pixelInFrame(gif, 1, 1, 0), [0, 255, 0, 255]);
});

test('de-interlaces four-row images into display order', () => {
  const palette: Rgb[] = Array.from({ length: 16 }, (_, index) => [
    index * 10,
    0,
    0,
  ]);
  const storedOrder = [0, 2, 1, 3];
  const pixels: number[] = [];

  for (let storedRow = 0; storedRow < 4; storedRow += 1) {
    for (let x = 0; x < 4; x += 1) {
      pixels.push(storedOrder[storedRow] * 4 + x);
    }
  }

  const gif = decodeGif(
    buildGif({
      width: 4,
      height: 4,
      palette,
      frames: [
        { width: 4, height: 4, pixels, delay: 10, interlaced: true },
      ],
    }),
  );

  for (let y = 0; y < 4; y += 1) {
    for (let x = 0; x < 4; x += 1) {
      const expected = (y * 4 + x) * 10;
      assert.equal(pixelInFrame(gif, 0, x, y)[0], expected, `row ${y}, col ${x}`);
    }
  }
});

test('normalizes delays the way browsers do', () => {
  assert.equal(normalizeGifDelay(0), 100);
  assert.equal(normalizeGifDelay(1), 100);
  assert.equal(normalizeGifDelay(2), 20);
  assert.equal(normalizeGifDelay(10), 100);
  assert.equal(normalizeGifDelay(5000), 10_000);
  assert.equal(normalizeGifDelay(Number.NaN), 100);
});

test('rejects invalid, empty, oversized and truncated files', () => {
  assert.throws(
    () => decodeGif(Uint8Array.from([1, 2, 3, 4, 5, 6, 7])),
    /not a valid GIF/i,
  );

  assert.throws(
    () =>
      decodeGif(
        buildGif({
          width: 1,
          height: 1,
          palette: [RED, BLUE],
          frames: [],
        }),
      ),
    /no image frames/i,
  );

  assert.throws(
    () =>
      decodeGif(
        buildGif({
          width: GIF_LIMITS.maxWidth + 1,
          height: 1,
          palette: [RED, BLUE],
          frames: [{ width: 1, height: 1, pixels: [0], delay: 10 }],
        }),
      ),
    /limit is/i,
  );

  const manyFrames = Array.from({ length: GIF_LIMITS.maxFrames + 1 }, () => ({
    width: 1,
    height: 1,
    pixels: [0],
    delay: 10,
  }));

  assert.throws(
    () =>
      decodeGif(
        buildGif({
          width: 1,
          height: 1,
          palette: [RED, BLUE],
          frames: manyFrames,
        }),
      ),
    /more than 180 frames/i,
  );

  const valid = buildGif({
    width: 2,
    height: 2,
    palette: [RED, BLUE],
    frames: [{ width: 2, height: 2, pixels: [0, 1, 1, 0], delay: 10 }],
  });

  assert.throws(() => decodeGif(valid.subarray(0, 18)), /truncated/i);
  assert.equal(isGifBytes(valid), true);
  assert.equal(isGifBytes(Uint8Array.from([0, 1, 2])), false);
});

test('validates GIF files by type, extension, size and emptiness', () => {
  assert.equal(validateGifFile({ name: 'loop.gif', size: 1000, type: 'image/gif' }), null);
  assert.equal(validateGifFile({ name: 'LOOP.GIF', size: 1000, type: '' }), null);

  assert.match(
    validateGifFile({ name: 'photo.png', size: 1000, type: 'image/png' }) ?? '',
    /Unsupported file format/i,
  );
  assert.match(
    validateGifFile({ name: 'empty.gif', size: 0, type: 'image/gif' }) ?? '',
    /empty/i,
  );
  assert.match(
    validateGifFile({
      name: 'huge.gif',
      size: 21 * 1024 * 1024,
      type: 'image/gif',
    }) ?? '',
    /20 MB/i,
  );
});

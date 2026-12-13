/**
 * Dependency-free animated GIF writer.
 *
 * Each frame gets its own local colour table. Colours are reduced with a
 * median-cut quantiser when a frame has more colours than GIF can store.
 * Pixels are LZW-compressed and wrapped in the GIF89a block structure.
 *
 * This module is separate from the decoder in `src/engine/gif/`.
 */

export type GifLoopMode = 'infinite' | 'once';

export interface GifEncoderOptions {
  width: number;
  height: number;
  loop: GifLoopMode;
  transparent: boolean;
}

export interface QuantizedGifFrame {
  indices: Uint8Array;
  /** RGB triples. When transparent, index 0 is the transparent entry. */
  palette: number[][];
  transparentIndex: number | null;
}

export interface GifFrameEncodeControls {
  signal?: AbortSignal;
  /** Yields one browser task so input and painting can run. */
  yieldToUi: () => Promise<void>;
  /** Work size between yields. Defaults to 65,536 pixels or LZW positions. */
  chunkPixels?: number;
}

export class GifEncodingCancelledError extends Error {
  constructor() {
    super('GIF encoding was cancelled.');
    this.name = 'AbortError';
  }
}

interface ColorEntry {
  r: number;
  g: number;
  b: number;
  count: number;
}

interface ColorBox {
  colors: ColorEntry[];
}

const GIF_MAX_COLORS = 256;
const LZW_MAX_CODE = 4096;
const DEFAULT_CHUNK_PIXELS = 65_536;

function nextPowerOfTwo(value: number): number {
  let result = 1;
  while (result < value) result *= 2;
  return result;
}

function tableExponent(colorCount: number): number {
  let exponent = 1;
  while (1 << exponent < colorCount && exponent < 8) {
    exponent += 1;
  }
  return exponent;
}

function colorDistanceSq(
  r: number,
  g: number,
  b: number,
  palette: number[],
): number {
  const dr = r - palette[0];
  const dg = g - palette[1];
  const db = b - palette[2];
  return dr * dr + dg * dg + db * db;
}

function nearestPaletteIndex(
  palette: number[][],
  r: number,
  g: number,
  b: number,
  startIndex: number,
): number {
  let best = startIndex;
  let bestDistance = Number.POSITIVE_INFINITY;

  for (let index = startIndex; index < palette.length; index += 1) {
    const distance = colorDistanceSq(r, g, b, palette[index]);
    if (distance < bestDistance) {
      bestDistance = distance;
      best = index;
    }
  }

  return best;
}

/**
 * Growable byte buffer. It replaces the old number[] plus Uint8Array.from
 * pair, which kept two large copies of the compressed frame.
 */
class ByteWriter {
  private buffer = new Uint8Array(1024);
  private length = 0;

  get size(): number {
    return this.length;
  }

  push(value: number): void {
    if (this.length === this.buffer.length) {
      const next = new Uint8Array(Math.max(1024, this.buffer.length * 2));
      next.set(this.buffer);
      this.buffer = next;
    }
    this.buffer[this.length] = value & 0xff;
    this.length += 1;
  }

  finish(): Uint8Array {
    return this.buffer.subarray(0, this.length);
  }
}

function medianCut(entries: ColorEntry[], maxColors: number): number[][] {
  const boxes: ColorBox[] = [{ colors: [...entries] }];

  while (boxes.length < maxColors) {
    let candidate = -1;
    let candidateCount = 0;

    for (let index = 0; index < boxes.length; index += 1) {
      const box = boxes[index];
      if (box.colors.length < 2) continue;
      const count = box.colors.reduce((sum, color) => sum + color.count, 0);
      if (count > candidateCount) {
        candidate = index;
        candidateCount = count;
      }
    }

    if (candidate < 0) break;

    const box = boxes[candidate];
    const channels: Array<'r' | 'g' | 'b'> = ['r', 'g', 'b'];
    let splitChannel: 'r' | 'g' | 'b' = 'r';
    let largestRange = -1;

    for (const channel of channels) {
      let min = 255;
      let max = 0;
      for (const color of box.colors) {
        min = Math.min(min, color[channel]);
        max = Math.max(max, color[channel]);
      }
      if (max - min > largestRange) {
        largestRange = max - min;
        splitChannel = channel;
      }
    }

    const sorted = [...box.colors].sort((a, b) => a[splitChannel] - b[splitChannel]);
    const total = sorted.reduce((sum, color) => sum + color.count, 0);
    let accumulated = 0;
    let splitIndex = 1;

    for (let index = 0; index < sorted.length - 1; index += 1) {
      accumulated += sorted[index].count;
      splitIndex = index + 1;
      if (accumulated >= total / 2) break;
    }

    splitIndex = Math.max(1, Math.min(sorted.length - 1, splitIndex));
    boxes.splice(candidate, 1, {
      colors: sorted.slice(0, splitIndex),
    });
    boxes.push({ colors: sorted.slice(splitIndex) });
  }

  return boxes.map((box) => {
    const count = box.colors.reduce((sum, color) => sum + color.count, 0);
    const r = Math.round(
      box.colors.reduce((sum, color) => sum + color.r * color.count, 0) / count,
    );
    const g = Math.round(
      box.colors.reduce((sum, color) => sum + color.g * color.count, 0) / count,
    );
    const b = Math.round(
      box.colors.reduce((sum, color) => sum + color.b * color.count, 0) / count,
    );
    return [r, g, b];
  });
}

async function medianCutAsync(
  entries: ColorEntry[],
  maxColors: number,
  checkpoint: () => Promise<void>,
): Promise<number[][]> {
  const boxes: ColorBox[] = [{ colors: [...entries] }];

  while (boxes.length < maxColors) {
    let candidate = -1;
    let candidateCount = 0;

    for (let index = 0; index < boxes.length; index += 1) {
      const box = boxes[index];
      if (box.colors.length < 2) continue;
      const count = box.colors.reduce((sum, color) => sum + color.count, 0);
      if (count > candidateCount) {
        candidate = index;
        candidateCount = count;
      }
    }

    if (candidate < 0) break;

    const box = boxes[candidate];
    const channels: Array<'r' | 'g' | 'b'> = ['r', 'g', 'b'];
    let splitChannel: 'r' | 'g' | 'b' = 'r';
    let largestRange = -1;

    for (const channel of channels) {
      let min = 255;
      let max = 0;
      for (const color of box.colors) {
        min = Math.min(min, color[channel]);
        max = Math.max(max, color[channel]);
      }
      if (max - min > largestRange) {
        largestRange = max - min;
        splitChannel = channel;
      }
    }

    const sorted = [...box.colors].sort((a, b) => a[splitChannel] - b[splitChannel]);
    const total = sorted.reduce((sum, color) => sum + color.count, 0);
    let accumulated = 0;
    let splitIndex = 1;

    for (let index = 0; index < sorted.length - 1; index += 1) {
      accumulated += sorted[index].count;
      splitIndex = index + 1;
      if (accumulated >= total / 2) break;
    }

    splitIndex = Math.max(1, Math.min(sorted.length - 1, splitIndex));
    boxes.splice(candidate, 1, {
      colors: sorted.slice(0, splitIndex),
    });
    boxes.push({ colors: sorted.slice(splitIndex) });

    await checkpoint();
  }

  return boxes.map((box) => {
    const count = box.colors.reduce((sum, color) => sum + color.count, 0);
    const r = Math.round(
      box.colors.reduce((sum, color) => sum + color.r * color.count, 0) / count,
    );
    const g = Math.round(
      box.colors.reduce((sum, color) => sum + color.g * color.count, 0) / count,
    );
    const b = Math.round(
      box.colors.reduce((sum, color) => sum + color.b * color.count, 0) / count,
    );
    return [r, g, b];
  });
}

/**
 * Reduces one RGBA frame to GIF palette indices.
 * Alpha below 128 becomes the transparent index when transparency is enabled.
 */
export function quantizeGifFrame(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  transparent: boolean,
): QuantizedGifFrame {
  const pixelCount = width * height;
  if (!Number.isFinite(pixelCount) || pixelCount <= 0) {
    throw new Error('GIF frames must have a positive width and height.');
  }
  if (rgba.length !== pixelCount * 4) {
    throw new Error('GIF frame pixel data does not match the output dimensions.');
  }

  const histogram = new Map<number, ColorEntry>();

  for (let offset = 0; offset < rgba.length; offset += 4) {
    if (transparent && rgba[offset + 3] < 128) continue;

    const r = rgba[offset];
    const g = rgba[offset + 1];
    const b = rgba[offset + 2];
    const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
    const entry = histogram.get(key);

    if (entry) {
      entry.r += r;
      entry.g += g;
      entry.b += b;
      entry.count += 1;
    } else {
      histogram.set(key, { r, g, b, count: 1 });
    }
  }

  const entries: ColorEntry[] = [];
  histogram.forEach((sums) => {
    entries.push({
      r: Math.round(sums.r / sums.count),
      g: Math.round(sums.g / sums.count),
      b: Math.round(sums.b / sums.count),
      count: sums.count,
    });
  });
  entries.sort((a, b) => b.count - a.count);

  const maxOpaqueColors = transparent ? GIF_MAX_COLORS - 1 : GIF_MAX_COLORS;
  const reduction =
    entries.length > maxOpaqueColors
      ? medianCut(entries, maxOpaqueColors)
      : entries.map((entry) => [entry.r, entry.g, entry.b]);

  const palette = transparent ? [[0, 0, 0], ...reduction] : reduction;
  while (palette.length < 2) palette.push([0, 0, 0]);

  const transparentIndex = transparent ? 0 : null;
  const firstOpaqueIndex = transparent ? 1 : 0;

  // Cache the nearest palette entry for every 5-bit RGB bucket that occurs.
  const lookup = new Uint16Array(32768).fill(65535);
  for (const key of histogram.keys()) {
    const r = ((key >> 10) & 31) << 3;
    const g = ((key >> 5) & 31) << 3;
    const b = (key & 31) << 3;
    lookup[key] = nearestPaletteIndex(
      palette,
      r | 4,
      g | 4,
      b | 4,
      firstOpaqueIndex,
    );
  }

  const indices = new Uint8Array(pixelCount);
  for (let pixel = 0; pixel < pixelCount; pixel += 1) {
    const offset = pixel * 4;
    if (transparent && rgba[offset + 3] < 128) {
      indices[pixel] = 0;
      continue;
    }

    const key =
      ((rgba[offset] >> 3) << 10) |
      ((rgba[offset + 1] >> 3) << 5) |
      (rgba[offset + 2] >> 3);
    let index = lookup[key];
    if (index === 65535) {
      index = nearestPaletteIndex(
        palette,
        rgba[offset],
        rgba[offset + 1],
        rgba[offset + 2],
        firstOpaqueIndex,
      );
      lookup[key] = index;
    }
    indices[pixel] = index;
  }

  return { indices, palette, transparentIndex };
}

/**
 * Chunked version of quantizeGifFrame. It yields at the same checkpoints as
 * the synchronous path and returns exactly the same palette and indices.
 */
export async function quantizeGifFrameAsync(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  transparent: boolean,
  checkpoint: () => Promise<void>,
  chunkPixels = DEFAULT_CHUNK_PIXELS,
): Promise<QuantizedGifFrame> {
  const pixelCount = width * height;
  if (!Number.isFinite(pixelCount) || pixelCount <= 0) {
    throw new Error('GIF frames must have a positive width and height.');
  }
  if (rgba.length !== pixelCount * 4) {
    throw new Error('GIF frame pixel data does not match the output dimensions.');
  }

  const chunk = Math.max(1, Math.floor(chunkPixels));
  const histogram = new Map<number, ColorEntry>();
  let processed = 0;

  for (let offset = 0; offset < rgba.length; offset += 4) {
    if (transparent && rgba[offset + 3] < 128) {
      processed += 1;
      if (processed % chunk === 0) await checkpoint();
      continue;
    }

    const r = rgba[offset];
    const g = rgba[offset + 1];
    const b = rgba[offset + 2];
    const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
    const entry = histogram.get(key);

    if (entry) {
      entry.r += r;
      entry.g += g;
      entry.b += b;
      entry.count += 1;
    } else {
      histogram.set(key, { r, g, b, count: 1 });
    }

    processed += 1;
    if (processed % chunk === 0) await checkpoint();
  }

  const entries: ColorEntry[] = [];
  histogram.forEach((sums) => {
    entries.push({
      r: Math.round(sums.r / sums.count),
      g: Math.round(sums.g / sums.count),
      b: Math.round(sums.b / sums.count),
      count: sums.count,
    });
  });
  entries.sort((a, b) => b.count - a.count);

  const maxOpaqueColors = transparent ? GIF_MAX_COLORS - 1 : GIF_MAX_COLORS;
  const reduction =
    entries.length > maxOpaqueColors
      ? await medianCutAsync(entries, maxOpaqueColors, checkpoint)
      : entries.map((entry) => [entry.r, entry.g, entry.b]);

  const palette = transparent ? [[0, 0, 0], ...reduction] : reduction;
  while (palette.length < 2) palette.push([0, 0, 0]);

  const transparentIndex = transparent ? 0 : null;
  const firstOpaqueIndex = transparent ? 1 : 0;

  const lookup = new Uint16Array(32768).fill(65535);
  processed = 0;
  for (const key of histogram.keys()) {
    const r = ((key >> 10) & 31) << 3;
    const g = ((key >> 5) & 31) << 3;
    const b = (key & 31) << 3;
    lookup[key] = nearestPaletteIndex(
      palette,
      r | 4,
      g | 4,
      b | 4,
      firstOpaqueIndex,
    );
    processed += 1;
    if (processed % chunk === 0) await checkpoint();
  }

  const indices = new Uint8Array(pixelCount);
  for (let pixel = 0; pixel < pixelCount; pixel += 1) {
    const offset = pixel * 4;
    if (transparent && rgba[offset + 3] < 128) {
      indices[pixel] = 0;
    } else {
      const key =
        ((rgba[offset] >> 3) << 10) |
        ((rgba[offset + 1] >> 3) << 5) |
        (rgba[offset + 2] >> 3);
      let index = lookup[key];
      if (index === 65535) {
        index = nearestPaletteIndex(
          palette,
          rgba[offset],
          rgba[offset + 1],
          rgba[offset + 2],
          firstOpaqueIndex,
        );
        lookup[key] = index;
      }
      indices[pixel] = index;
    }

    if ((pixel + 1) % chunk === 0) await checkpoint();
  }

  return { indices, palette, transparentIndex };
}

/**
 * Shared LZW state machine. The synchronous and chunked entry points use the
 * same state so their output is identical.
 */
class LzwCompressor {
  private readonly clearCode: number;
  private readonly endCode: number;
  private readonly writer = new ByteWriter();
  private readonly dictionary = new Map<number, number>();
  private codeSize: number;
  private nextCode: number;
  private bitBuffer = 0;
  private bitCount = 0;
  private prefix = 0;
  private hasPrefix = false;

  constructor(private readonly minCodeSize: number) {
    this.clearCode = 1 << minCodeSize;
    this.endCode = this.clearCode + 1;
    this.codeSize = minCodeSize + 1;
    this.nextCode = this.endCode + 1;
    this.writeCode(this.clearCode);
  }

  private writeCode(code: number): void {
    this.bitBuffer |= code << this.bitCount;
    this.bitCount += this.codeSize;
    while (this.bitCount >= 8) {
      this.writer.push(this.bitBuffer & 0xff);
      this.bitBuffer >>= 8;
      this.bitCount -= 8;
    }
  }

  push(value: number): void {
    if (!this.hasPrefix) {
      this.prefix = value;
      this.hasPrefix = true;
      return;
    }

    const key = this.prefix * 256 + value;
    const existing = this.dictionary.get(key);

    if (existing !== undefined) {
      this.prefix = existing;
      return;
    }

    this.writeCode(this.prefix);

    if (this.nextCode < LZW_MAX_CODE) {
      this.dictionary.set(key, this.nextCode);
      this.nextCode += 1;
      // The decoder adds this dictionary entry one code later (when it has
      // processed the code just written), so widen the writable code only
      // after that entry exists on both sides.
      if (this.nextCode > 1 << this.codeSize && this.codeSize < 12) {
        this.codeSize += 1;
      }
    } else {
      this.writeCode(this.clearCode);
      this.dictionary.clear();
      this.codeSize = this.minCodeSize + 1;
      this.nextCode = this.endCode + 1;
    }

    this.prefix = value;
  }

  finish(): Uint8Array {
    if (this.hasPrefix) this.writeCode(this.prefix);
    this.writeCode(this.endCode);
    if (this.bitCount > 0) {
      this.writer.push(this.bitBuffer & 0xff);
    }
    return this.writer.finish();
  }
}

/**
 * GIF LZW compression. Codes are packed least-significant-bit first inside
 * an 8-bit data sub-block stream.
 */
export function lzwEncode(indices: Uint8Array, minCodeSize: number): Uint8Array {
  const compressor = new LzwCompressor(minCodeSize);
  for (let position = 0; position < indices.length; position += 1) {
    compressor.push(indices[position]);
  }
  return compressor.finish();
}

/**
 * Chunked LZW compression. It yields every chunkPixels input positions.
 */
export async function lzwEncodeAsync(
  indices: Uint8Array,
  minCodeSize: number,
  checkpoint: () => Promise<void>,
  chunkPixels = DEFAULT_CHUNK_PIXELS,
): Promise<Uint8Array> {
  const chunk = Math.max(1, Math.floor(chunkPixels));
  const compressor = new LzwCompressor(minCodeSize);

  for (let position = 0; position < indices.length; position += 1) {
    compressor.push(indices[position]);
    if ((position + 1) % chunk === 0) await checkpoint();
  }

  return compressor.finish();
}

/**
 * Streaming GIF writer. One frame is quantised and compressed at a time, so
 * the encoder never keeps a duplicate copy of all rendered frames.
 */
export class GifEncoder {
  private readonly width: number;
  private readonly height: number;
  private readonly transparent: boolean;
  private readonly parts: Uint8Array[] = [];
  private frameCount = 0;
  private finished = false;

  constructor(options: GifEncoderOptions) {
    if (
      !Number.isInteger(options.width) ||
      !Number.isInteger(options.height) ||
      options.width <= 0 ||
      options.height <= 0
    ) {
      throw new Error('GIF output dimensions must be positive whole numbers.');
    }
    if (options.width > 65535 || options.height > 65535) {
      throw new Error('GIF dimensions cannot exceed 65535 pixels.');
    }

    this.width = options.width;
    this.height = options.height;
    this.transparent = options.transparent;

    this.pushAscii('GIF89a');
    this.pushUint16(options.width);
    this.pushUint16(options.height);
    // No global colour table; colour resolution is 8 bits per channel.
    this.parts.push(Uint8Array.from([0x70, 0x00, 0x00]));

    if (options.loop === 'infinite') {
      // Application extension: loop forever. No extension means play once.
      this.parts.push(Uint8Array.from([0x21, 0xff, 0x0b]));
      this.pushAscii('NETSCAPE2.0');
      this.parts.push(Uint8Array.from([0x03, 0x01, 0x00, 0x00, 0x00]));
    }
  }

  get framesEncoded(): number {
    return this.frameCount;
  }

  private pushAscii(text: string): void {
    this.parts.push(new TextEncoder().encode(text));
  }

  private pushUint16(value: number): void {
    this.parts.push(
      Uint8Array.from([value & 0xff, (value >> 8) & 0xff]),
    );
  }

  private pushByte(value: number): void {
    this.parts.push(Uint8Array.from([value & 0xff]));
  }

  private appendFrame(
    quantized: QuantizedGifFrame,
    compressed: Uint8Array,
    delayMs: number,
  ): void {
    const palette = quantized.palette;
    const exponent = tableExponent(palette.length);
    const tableSize = nextPowerOfTwo(palette.length);
    const hundredths = Math.min(
      65535,
      Math.max(2, Math.round((Number.isFinite(delayMs) ? delayMs : 100) / 10)),
    );
    const disposalMethod = this.transparent ? 2 : 1;
    const transparentFlag = quantized.transparentIndex !== null ? 1 : 0;

    // Graphic Control Extension.
    this.parts.push(
      Uint8Array.from([
        0x21,
        0xf9,
        0x04,
        (disposalMethod << 2) | transparentFlag,
        hundredths & 0xff,
        (hundredths >> 8) & 0xff,
        quantized.transparentIndex ?? 0,
        0x00,
      ]),
    );

    // Image descriptor with a local colour table.
    this.pushByte(0x2c);
    this.pushUint16(0);
    this.pushUint16(0);
    this.pushUint16(this.width);
    this.pushUint16(this.height);
    this.pushByte(0x80 | (exponent - 1));

    const table = new Uint8Array(tableSize * 3);
    for (let index = 0; index < palette.length; index += 1) {
      table[index * 3] = palette[index][0];
      table[index * 3 + 1] = palette[index][1];
      table[index * 3 + 2] = palette[index][2];
    }
    this.parts.push(table);

    const minCodeSize = Math.max(2, exponent);
    this.pushByte(minCodeSize);

    for (let offset = 0; offset < compressed.length; offset += 255) {
      const chunk = compressed.subarray(offset, Math.min(offset + 255, compressed.length));
      this.pushByte(chunk.length);
      this.parts.push(chunk);
    }
    this.pushByte(0x00);

    this.frameCount += 1;
  }

  addFrame(rgba: Uint8ClampedArray, delayMs: number): void {
    if (this.finished) {
      throw new Error('Cannot add a frame after the GIF is finished.');
    }

    const quantized = quantizeGifFrame(
      rgba,
      this.width,
      this.height,
      this.transparent,
    );
    const exponent = tableExponent(quantized.palette.length);
    const minCodeSize = Math.max(2, exponent);
    const compressed = lzwEncode(quantized.indices, minCodeSize);
    this.appendFrame(quantized, compressed, delayMs);
  }

  /**
   * Quantises and compresses one frame in bounded chunks. The event loop can
   * process a Cancel click between chunks.
   */
  async addFrameAsync(
    rgba: Uint8ClampedArray,
    delayMs: number,
    controls: GifFrameEncodeControls,
  ): Promise<void> {
    if (this.finished) {
      throw new Error('Cannot add a frame after the GIF is finished.');
    }
    if (controls.signal?.aborted) throw new GifEncodingCancelledError();

    const chunkPixels = Math.max(
      1,
      Math.floor(controls.chunkPixels ?? DEFAULT_CHUNK_PIXELS),
    );
    const checkpoint = async () => {
      if (controls.signal?.aborted) throw new GifEncodingCancelledError();
      await controls.yieldToUi();
      if (controls.signal?.aborted) throw new GifEncodingCancelledError();
    };

    const quantized = await quantizeGifFrameAsync(
      rgba,
      this.width,
      this.height,
      this.transparent,
      checkpoint,
      chunkPixels,
    );
    if (controls.signal?.aborted) throw new GifEncodingCancelledError();

    const exponent = tableExponent(quantized.palette.length);
    const minCodeSize = Math.max(2, exponent);
    const compressed = await lzwEncodeAsync(
      quantized.indices,
      minCodeSize,
      checkpoint,
      chunkPixels,
    );
    if (controls.signal?.aborted) throw new GifEncodingCancelledError();

    this.appendFrame(quantized, compressed, delayMs);
  }

  private finishParts(): Uint8Array[] {
    if (this.finished) {
      throw new Error('The GIF has already been finished.');
    }
    if (this.frameCount === 0) {
      throw new Error('An animated GIF needs at least one frame.');
    }

    this.finished = true;
    this.pushByte(0x3b);
    return this.parts;
  }

  /**
   * Builds a Blob from the compressed parts. The browser can assemble the
   * file without allocating a second full Uint8Array in JavaScript.
   */
  finishBlob(): Blob {
    const parts = this.finishParts();
    return new Blob(parts as BlobPart[], { type: 'image/gif' });
  }

  finish(): Uint8Array {
    const parts = this.finishParts();
    const totalLength = parts.reduce((sum, part) => sum + part.length, 0);
    const output = new Uint8Array(totalLength);
    let offset = 0;
    for (const part of parts) {
      output.set(part, offset);
      offset += part.length;
    }
    return output;
  }
}

/** Convenience wrapper used by tests and simple callers. */
export function encodeAnimatedGif(
  frames: Array<{ rgba: Uint8ClampedArray; delayMs: number }>,
  options: GifEncoderOptions,
): Uint8Array {
  const encoder = new GifEncoder(options);
  for (const frame of frames) {
    encoder.addFrame(frame.rgba, frame.delayMs);
  }
  return encoder.finish();
}

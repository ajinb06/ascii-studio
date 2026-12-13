import { DecodedGif, GifFrame } from '../../types/gif';

/**
 * Small, dependency-free animated GIF decoder.
 *
 * It runs in the browser and in Node (no DOM), and returns fully composited
 * frames so the rest of the app only deals with plain RGBA pixels.
 */

export const GIF_LIMITS = {
  maxFileSizeBytes: 20 * 1024 * 1024,
  maxWidth: 1200,
  maxHeight: 1200,
  maxPixelsPerFrame: 1_440_000,
  maxFrames: 180,
  maxTotalPixels: 24_000_000,
  maxCompressedFrameBytes: 16 * 1024 * 1024,
} as const;

export const GIF_DEFAULT_DELAY_MS = 100;
export const GIF_MAX_DELAY_MS = 10_000;

class GifParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'GifParseError';
  }
}

class ByteReader {
  private readonly bytes: Uint8Array;
  private readonly view: DataView;
  offset = 0;

  constructor(bytes: Uint8Array) {
    this.bytes = bytes;
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }

  get remaining(): number {
    return this.bytes.length - this.offset;
  }

  byte(): number {
    if (this.offset >= this.bytes.length) {
      throw new GifParseError('GIF is truncated: the file ends in the middle of a block.');
    }
    return this.bytes[this.offset++];
  }

  uint16(): number {
    if (this.offset + 2 > this.bytes.length) {
      throw new GifParseError('GIF is truncated: expected a 16-bit value.');
    }
    const value = this.view.getUint16(this.offset, true);
    this.offset += 2;
    return value;
  }

  bytesAt(length: number): Uint8Array {
    if (length < 0 || this.offset + length > this.bytes.length) {
      throw new GifParseError('GIF is truncated: expected more pixel or palette data.');
    }
    const slice = this.bytes.subarray(this.offset, this.offset + length);
    this.offset += length;
    return slice;
  }

  skip(length: number): void {
    if (length < 0 || this.offset + length > this.bytes.length) {
      throw new GifParseError('GIF is truncated: a block declares more data than the file has.');
    }
    this.offset += length;
  }
}

function readSubBlocks(reader: ByteReader): Uint8Array {
  const chunks: Uint8Array[] = [];
  let total = 0;

  while (true) {
    const size = reader.byte();
    if (size === 0) break;
    if (total + size > GIF_LIMITS.maxCompressedFrameBytes) {
      throw new GifParseError(
        'GIF contains a frame that is too large to decode safely. Use a smaller GIF.',
      );
    }
    chunks.push(reader.bytesAt(size));
    total += size;
  }

  const joined = new Uint8Array(total);
  let cursor = 0;
  for (const chunk of chunks) {
    joined.set(chunk, cursor);
    cursor += chunk.length;
  }
  return joined;
}

function skipSubBlocks(reader: ByteReader): void {
  while (true) {
    const size = reader.byte();
    if (size === 0) return;
    reader.skip(size);
  }
}

/**
 * True when the first six bytes are a GIF87a or GIF89a signature.
 */
export function isGifBytes(bytes: Uint8Array): boolean {
  if (bytes.length < 6) return false;
  const signature = String.fromCharCode(
    bytes[0],
    bytes[1],
    bytes[2],
    bytes[3],
    bytes[4],
    bytes[5],
  );
  return signature === 'GIF87a' || signature === 'GIF89a';
}

/**
 * GIF delays are stored in hundredths of a second. Browsers treat 0–1 as a
 * 100 ms hold, so the decoder follows that convention and clamps long holds.
 */
export function normalizeGifDelay(delayHundredths: number): number {
  if (!Number.isFinite(delayHundredths) || delayHundredths <= 0) {
    return GIF_DEFAULT_DELAY_MS;
  }
  if (delayHundredths < 2) {
    return GIF_DEFAULT_DELAY_MS;
  }
  return Math.min(GIF_MAX_DELAY_MS, Math.round(delayHundredths * 10));
}

interface GifPalette {
  colors: Uint8Array;
}

function readPalette(reader: ByteReader, entryCount: number): GifPalette {
  const colors = new Uint8Array(reader.bytesAt(entryCount * 3));
  return { colors };
}

interface PendingGraphicControl {
  disposal: number;
  transparentIndex: number | null;
  delayMs: number;
}

function decodeLzw(
  data: Uint8Array,
  minCodeSize: number,
  maxPixels: number,
): Uint8Array {
  if (minCodeSize < 2 || minCodeSize > 8) {
    throw new GifParseError(
      `GIF uses an invalid LZW code size (${minCodeSize}). It may be corrupted.`,
    );
  }

  const clearCode = 1 << minCodeSize;
  const endCode = clearCode + 1;
  const prefix = new Int32Array(4096).fill(-1);
  const suffix = new Uint8Array(4096);
  for (let i = 0; i < clearCode; i += 1) {
    suffix[i] = i;
  }

  const stack = new Uint8Array(4097);
  const output = new Uint8Array(maxPixels);
  let outputLength = 0;

  let codeSize = minCodeSize + 1;
  let codeMask = (1 << codeSize) - 1;
  let nextCode = endCode + 1;
  let bitBuffer = 0;
  let bitCount = 0;
  let dataOffset = 0;

  let previousCode = -1;
  let firstChar = 0;

  while (true) {
    while (bitCount < codeSize) {
      if (dataOffset >= data.length) {
        // A missing end code is common in truncated files. Return the pixels we have.
        return output.subarray(0, outputLength);
      }
      bitBuffer |= data[dataOffset] << bitCount;
      dataOffset += 1;
      bitCount += 8;
    }

    const code = bitBuffer & codeMask;
    bitBuffer >>>= codeSize;
    bitCount -= codeSize;

    if (code === clearCode) {
      codeSize = minCodeSize + 1;
      codeMask = (1 << codeSize) - 1;
      nextCode = endCode + 1;
      previousCode = -1;
      continue;
    }

    if (code === endCode) break;

    if (previousCode === -1) {
      if (code >= clearCode) {
        throw new GifParseError('GIF frame data is invalid: first LZW code is not a colour.');
      }
      if (outputLength < maxPixels) output[outputLength++] = code;
      previousCode = code;
      firstChar = code;
      continue;
    }

    let stackLength = 0;
    let currentCode = code;

    if (code > nextCode) {
      throw new GifParseError('GIF frame data is invalid: LZW dictionary code is out of range.');
    }

    if (code === nextCode) {
      stack[stackLength++] = firstChar;
      currentCode = previousCode;
    }

    let guard = 0;
    while (currentCode >= clearCode + 2) {
      stack[stackLength++] = suffix[currentCode];
      currentCode = prefix[currentCode];
      guard += 1;
      if (guard > 4096 || stackLength > 4096) {
        throw new GifParseError('GIF frame data is invalid: LZW dictionary loop.');
      }
    }

    if (currentCode < 0 || currentCode >= clearCode) {
      throw new GifParseError('GIF frame data is invalid: LZW dictionary is inconsistent.');
    }

    firstChar = currentCode;
    stack[stackLength++] = currentCode;

    if (nextCode < 4096) {
      prefix[nextCode] = previousCode;
      suffix[nextCode] = firstChar;
      nextCode += 1;
      if (nextCode === 1 << codeSize && codeSize < 12) {
        codeSize += 1;
        codeMask = (1 << codeSize) - 1;
      }
    }

    while (stackLength > 0 && outputLength < maxPixels) {
      output[outputLength++] = stack[--stackLength];
    }

    if (outputLength >= maxPixels) {
      return output;
    }

    previousCode = code;
  }

  return output.subarray(0, outputLength);
}

type RgbaColor = [number, number, number, number];

/**
 * Fills a clipped rectangle with one RGBA colour. Used by disposal method 2.
 */
function fillCanvasRect(
  canvas: Uint8ClampedArray,
  screenWidth: number,
  screenHeight: number,
  left: number,
  top: number,
  width: number,
  height: number,
  color: RgbaColor,
): void {
  const x0 = Math.max(0, Math.min(screenWidth, left));
  const y0 = Math.max(0, Math.min(screenHeight, top));
  const x1 = Math.max(x0, Math.min(screenWidth, left + width));
  const y1 = Math.max(y0, Math.min(screenHeight, top + height));
  if (x0 >= x1 || y0 >= y1) return;

  const [r, g, b, a] = color;
  const packed = ((a << 24) | (b << 16) | (g << 8) | r) >>> 0;
  const pixels = new Uint32Array(
    canvas.buffer,
    canvas.byteOffset,
    canvas.byteLength / 4,
  );

  for (let y = y0; y < y1; y += 1) {
    const rowStart = y * screenWidth;
    pixels.fill(packed, rowStart + x0, rowStart + x1);
  }
}

function buildInterlaceRowOrder(height: number): number[] {
  const order: number[] = [];
  const passes: Array<[number, number]> = [
    [0, 8],
    [4, 8],
    [2, 4],
    [1, 2],
  ];
  for (const [start, step] of passes) {
    for (let row = start; row < height; row += step) {
      order.push(row);
    }
  }
  for (let storedRow = 0; storedRow < height; storedRow += 1) {
    order[storedRow] = order[storedRow] ?? storedRow;
  }
  return order;
}

/**
 * Decodes every frame of an animated GIF into composited RGBA frames.
 * Throws GifParseError with a user-readable message on invalid input or limits.
 */
export function decodeGif(input: ArrayBuffer | Uint8Array): DecodedGif {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);

  if (!isGifBytes(bytes)) {
    throw new GifParseError(
      'This file is not a valid GIF. Choose a file that starts with a GIF87a or GIF89a header.',
    );
  }

  const reader = new ByteReader(bytes);
  reader.skip(6);

  const screenWidth = reader.uint16();
  const screenHeight = reader.uint16();
  const packed = reader.byte();
  const backgroundIndex = reader.byte();
  reader.byte(); // pixel aspect ratio

  if (screenWidth <= 0 || screenHeight <= 0) {
    throw new GifParseError(
      `GIF has invalid dimensions (${screenWidth}×${screenHeight}).`,
    );
  }

  if (screenWidth > GIF_LIMITS.maxWidth || screenHeight > GIF_LIMITS.maxHeight) {
    throw new GifParseError(
      `GIF is ${screenWidth}×${screenHeight} px. The limit is ${GIF_LIMITS.maxWidth}×${GIF_LIMITS.maxHeight} px.`,
    );
  }

  if (screenWidth * screenHeight > GIF_LIMITS.maxPixelsPerFrame) {
    throw new GifParseError(
      `GIF has ${screenWidth * screenHeight} pixels per frame. The limit is ${GIF_LIMITS.maxPixelsPerFrame}.`,
    );
  }

  const hasGlobalTable = (packed & 0x80) !== 0;
  const globalTableSize = hasGlobalTable ? 1 << ((packed & 0x07) + 1) : 0;
  const globalPalette = hasGlobalTable ? readPalette(reader, globalTableSize) : null;

  // Disposal method 2 restores the frame rectangle to the logical screen
  // background colour. That colour always comes from the global table; when
  // there is no usable entry, the background is transparent.
  const backgroundRgba: [number, number, number, number] | null =
    globalPalette && backgroundIndex * 3 + 2 < globalPalette.colors.length
      ? [
          globalPalette.colors[backgroundIndex * 3],
          globalPalette.colors[backgroundIndex * 3 + 1],
          globalPalette.colors[backgroundIndex * 3 + 2],
          255,
        ]
      : null;

  const framePixelTotal = screenWidth * screenHeight;
  const canvas = new Uint8ClampedArray(framePixelTotal * 4);
  const frames: GifFrame[] = [];
  let totalPixelsProcessed = 0;

  let pendingControl: PendingGraphicControl = {
    disposal: 0,
    transparentIndex: null,
    delayMs: GIF_DEFAULT_DELAY_MS,
  };
  let loopCount = 1;
  let sawLoopExtension = false;
  let elapsedMs = 0;
  let previousCanvas: Uint8ClampedArray | null = null;

  while (reader.remaining > 0) {
    const blockType = reader.byte();

    if (blockType === 0x3b) break; // trailer

    if (blockType === 0x21) {
      const label = reader.byte();

      if (label === 0xf9) {
        const size = reader.byte();
        if (size < 4) {
          throw new GifParseError('GIF graphic control block is invalid.');
        }
        const controlPacked = reader.byte();
        const delay = reader.uint16();
        const transparentIndex = reader.byte();
        reader.skip(size - 4);
        skipSubBlocks(reader);

        pendingControl = {
          disposal: (controlPacked >> 2) & 0x07,
          transparentIndex: (controlPacked & 0x01) !== 0 ? transparentIndex : null,
          delayMs: normalizeGifDelay(delay),
        };
        continue;
      }

      if (label === 0xff) {
        const size = reader.byte();
        const appData = reader.bytesAt(size);
        const appId = String.fromCharCode(...appData.subarray(0, 11));
        if (size === 11 && (appId === 'NETSCAPE2.0' || appId === 'ANIMEXTS1.0')) {
          sawLoopExtension = true;
          while (true) {
            const subSize = reader.byte();
            if (subSize === 0) break;
            const subData = reader.bytesAt(subSize);
            if (subData.length >= 3 && subData[0] === 1) {
              loopCount = subData[1] | (subData[2] << 8);
            }
          }
        } else {
          skipSubBlocks(reader);
        }
        continue;
      }

      // Comment (0xFE), plain text (0x01) and unknown extensions.
      skipSubBlocks(reader);
      continue;
    }

    if (blockType !== 0x2c) {
      // Ignore stray padding / garbage bytes rather than failing a usable GIF.
      continue;
    }

    if (frames.length >= GIF_LIMITS.maxFrames) {
      throw new GifParseError(
        `GIF has more than ${GIF_LIMITS.maxFrames} frames. Use a shorter animation and try again.`,
      );
    }

    const left = reader.uint16();
    const top = reader.uint16();
    const frameWidth = reader.uint16();
    const frameHeight = reader.uint16();
    const descriptorPacked = reader.byte();

    if (frameWidth <= 0 || frameHeight <= 0) {
      throw new GifParseError('GIF contains a frame with invalid dimensions.');
    }

    const hasLocalTable = (descriptorPacked & 0x80) !== 0;
    const interlaced = (descriptorPacked & 0x40) !== 0;
    const localTableSize = hasLocalTable ? 1 << ((descriptorPacked & 0x07) + 1) : 0;
    const localPalette = hasLocalTable ? readPalette(reader, localTableSize) : null;
    const palette = localPalette ?? globalPalette;

    if (!palette) {
      throw new GifParseError('GIF has no colour table, so its frames cannot be drawn.');
    }

    const minCodeSize = reader.byte();
    const compressed = readSubBlocks(reader);
    const pixelCount = frameWidth * frameHeight;

    totalPixelsProcessed += pixelCount;
    if (totalPixelsProcessed > GIF_LIMITS.maxTotalPixels) {
      throw new GifParseError(
        'GIF needs too much work to decode (frames × pixels is too large). Use a smaller or shorter GIF.',
      );
    }

    const indices = decodeLzw(compressed, minCodeSize, pixelCount);

    if (indices.length < pixelCount) {
      throw new GifParseError(
        'GIF frame data is incomplete. The file may be corrupted or truncated.',
      );
    }

    const rowOrder = interlaced ? buildInterlaceRowOrder(frameHeight) : null;

    if (pendingControl.disposal === 3) {
      previousCanvas = new Uint8ClampedArray(canvas);
    }

    const transparentIndex = pendingControl.transparentIndex;
    const colors = palette.colors;

    for (let storedRow = 0; storedRow < frameHeight; storedRow += 1) {
      const targetRow = rowOrder ? rowOrder[storedRow] : storedRow;
      const canvasY = top + targetRow;
      if (canvasY >= screenHeight) continue;

      for (let x = 0; x < frameWidth; x += 1) {
        const canvasX = left + x;
        if (canvasX >= screenWidth) continue;

        const colorIndex = indices[storedRow * frameWidth + x];
        if (transparentIndex !== null && colorIndex === transparentIndex) {
          continue;
        }

        const paletteOffset = colorIndex * 3;
        if (paletteOffset + 2 >= colors.length) {
          continue;
        }

        const targetOffset = (canvasY * screenWidth + canvasX) * 4;
        canvas[targetOffset] = colors[paletteOffset];
        canvas[targetOffset + 1] = colors[paletteOffset + 1];
        canvas[targetOffset + 2] = colors[paletteOffset + 2];
        canvas[targetOffset + 3] = 255;
      }
    }

    const rgba = new Uint8ClampedArray(canvas);
    const delayMs = pendingControl.delayMs;

    frames.push({
      rgba,
      delayMs,
      startTimeMs: elapsedMs,
    });
    elapsedMs += delayMs;

    // Apply the disposal method after the snapshot, ready for the next frame.
    if (pendingControl.disposal === 2) {
      // A background index that is also the frame's transparent index must
      // stay transparent, which is how transparent GIFs are drawn.
      const backgroundIsTransparent =
        backgroundRgba === null ||
        (transparentIndex !== null && transparentIndex === backgroundIndex);
      const fillColor: [number, number, number, number] = backgroundIsTransparent
        ? [0, 0, 0, 0]
        : backgroundRgba;

      fillCanvasRect(
        canvas,
        screenWidth,
        screenHeight,
        left,
        top,
        frameWidth,
        frameHeight,
        fillColor,
      );
    } else if (pendingControl.disposal === 3 && previousCanvas) {
      canvas.set(previousCanvas);
      previousCanvas = null;
    }

    pendingControl = {
      disposal: 0,
      transparentIndex: null,
      delayMs: GIF_DEFAULT_DELAY_MS,
    };
  }

  if (frames.length === 0) {
    throw new GifParseError('GIF contains no image frames.');
  }

  if (!sawLoopExtension) {
    loopCount = 1;
  }

  return {
    width: screenWidth,
    height: screenHeight,
    frames,
    loopCount,
    totalDurationMs: elapsedMs,
  };
}

export { GifParseError };

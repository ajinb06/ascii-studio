import { test } from 'node:test';
import assert from 'node:assert/strict';

import { DEFAULT_CONVERSION_SETTINGS } from '../src/constants/charsets.ts';
import { convertPixelsToAscii } from '../src/engine/asciiConverter.ts';
import { ImageFrameProcessor } from '../src/engine/pixelExtractor.ts';
import type { LoadedImage } from '../src/types/ascii.ts';

type Rgba = readonly [number, number, number, number];

class FakeCanvasContext {
  readonly canvas: FakeCanvas;
  imageSmoothingEnabled = false;
  imageSmoothingQuality: ImageSmoothingQuality = 'low';

  constructor(canvas: FakeCanvas) {
    this.canvas = canvas;
  }

  clearRect(): void {
    this.canvas.pixels.fill(0);
  }

  drawImage(image: unknown): void {
    const color = (image as { pixelColor?: Rgba }).pixelColor ?? [0, 0, 0, 0];
    const [r, g, b, a] = color;

    // Transparent drawing leaves the previous pixels unchanged, as a real
    // Canvas does. A missing clear therefore leaves visible stale data.
    if (a === 0) return;

    for (let offset = 0; offset < this.canvas.pixels.length; offset += 4) {
      this.canvas.pixels[offset] = r;
      this.canvas.pixels[offset + 1] = g;
      this.canvas.pixels[offset + 2] = b;
      this.canvas.pixels[offset + 3] = a;
    }
  }

  getImageData(_x: number, _y: number, width: number, height: number): ImageData {
    return {
      data: new Uint8ClampedArray(this.canvas.pixels),
      width,
      height,
    } as ImageData;
  }
}

class FakeCanvas {
  private _width = 300;
  private _height = 150;
  pixels = new Uint8ClampedArray(this._width * this._height * 4);
  context = new FakeCanvasContext(this);
  contextAttributes: CanvasRenderingContext2DSettings | undefined;

  constructor() {
    lastCanvas = this;
  }

  get width(): number {
    return this._width;
  }

  set width(value: number) {
    this._width = value;
    this.resetPixels();
  }

  get height(): number {
    return this._height;
  }

  set height(value: number) {
    this._height = value;
    this.resetPixels();
  }

  getContext(
    _type: '2d',
    attributes?: CanvasRenderingContext2DSettings,
  ): FakeCanvasContext {
    this.contextAttributes = attributes;
    return this.context;
  }

  private resetPixels(): void {
    this.pixels = new Uint8ClampedArray(this._width * this._height * 4);
  }
}

let lastCanvas: FakeCanvas | null = null;

function installFakeCanvasDocument() {
  const originalDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
  let canvasesCreated = 0;
  lastCanvas = null;

  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    writable: true,
    value: {
      createElement(tagName: string) {
        if (tagName !== 'canvas') {
          throw new Error(`Unexpected element: ${tagName}`);
        }
        canvasesCreated += 1;
        return new FakeCanvas();
      },
    },
  });

  return {
    get canvasesCreated() {
      return canvasesCreated;
    },
    get canvas() {
      return lastCanvas;
    },
    restore() {
      if (originalDocument) {
        Object.defineProperty(globalThis, 'document', originalDocument);
      } else {
        delete (globalThis as { document?: Document }).document;
      }
    },
  };
}

function makeImage(
  width: number,
  height: number,
  pixelColor: Rgba,
): LoadedImage {
  return {
    element: { pixelColor } as unknown as HTMLImageElement,
    fileName: 'test.png',
    fileSize: 1000,
    mimeType: 'image/png',
    width,
    height,
    objectUrl: 'blob:test',
  };
}

test('reuses one Canvas for repeated conversions with identical dimensions', () => {
  const dom = installFakeCanvasDocument();

  try {
    const processor = new ImageFrameProcessor();
    const white = makeImage(1920, 1080, [255, 255, 255, 255]);
    const first = processor.extractPixelGrid(white, 96);
    const second = processor.extractPixelGrid(white, 96);

    assert.equal(dom.canvasesCreated, 1);
    assert.equal(dom.canvas?.width, 96);
    assert.equal(dom.canvas?.height, 27);
    assert.deepEqual(first, second);
    assert.equal(first.columns, 96);
    assert.equal(first.rows, 27);
    assert.equal(first.rgba.length, 96 * 27 * 4);
    assert.equal(
      dom.canvas?.contextAttributes?.willReadFrequently,
      true,
      'pixel readback Canvas is created with the correct context option',
    );

    const ascii = convertPixelsToAscii(first, DEFAULT_CONVERSION_SETTINGS);
    assert.equal(ascii.columns, 96);
    assert.equal(ascii.rows, 27);
    assert.equal(ascii.lines.length, 27);
    assert.equal(ascii.lines[0], '@'.repeat(96));
  } finally {
    dom.restore();
  }
});

test('resizes the shared Canvas and clears old pixels after a smaller image', () => {
  const dom = installFakeCanvasDocument();

  try {
    const processor = new ImageFrameProcessor();
    const largeRed = makeImage(1920, 1080, [220, 30, 20, 255]);
    const smallerTransparent = makeImage(640, 360, [0, 0, 0, 0]);

    const first = processor.extractPixelGrid(largeRed, 120);
    assert.equal(first.columns, 120);
    assert.equal(first.rows, 34);
    assert.deepEqual(Array.from(first.rgba.subarray(0, 4)), [220, 30, 20, 255]);

    const second = processor.extractPixelGrid(smallerTransparent, 96);
    assert.equal(dom.canvasesCreated, 1);
    assert.equal(dom.canvas?.width, 96);
    assert.equal(dom.canvas?.height, 27);
    assert.equal(second.columns, 96);
    assert.equal(second.rows, 27);
    assert.equal(second.rgba.length, 96 * 27 * 4);
    assert.ok(
      second.rgba.every((value) => value === 0),
      'no pixels from the larger image remain',
    );

    const white = makeImage(640, 360, [255, 255, 255, 255]);
    const third = processor.extractPixelGrid(white, 96);
    assert.equal(dom.canvasesCreated, 1);
    assert.equal(third.columns, 96);
    assert.equal(third.rows, 27);
    assert.ok(third.rgba.every((value) => value === 255));

    const ascii = convertPixelsToAscii(third, DEFAULT_CONVERSION_SETTINGS);
    assert.equal(ascii.columns, 96);
    assert.equal(ascii.rows, 27);
    assert.equal(ascii.lines[0], '@'.repeat(96));
  } finally {
    dom.restore();
  }
});

test('rejects unsafe dimensions before creating a Canvas', () => {
  const dom = installFakeCanvasDocument();

  try {
    const processor = new ImageFrameProcessor();
    const extreme = makeImage(100, 20_000, [255, 255, 255, 255]);

    assert.throws(
      () => processor.extractPixelGrid(extreme, 96),
      /too tall/i,
    );
    assert.equal(dom.canvasesCreated, 0);
    assert.equal(dom.canvas, null);
  } finally {
    dom.restore();
  }
});

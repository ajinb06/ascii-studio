import { test } from 'node:test';
import assert from 'node:assert/strict';

import { DEFAULT_CONVERSION_SETTINGS } from '../src/constants/charsets.ts';
import {
  DEFAULT_TEXT_TYPOGRAPHY,
  TEXT_MEASUREMENT_CACHE_LIMIT,
  TextFrameRenderer,
  TextMeasurementCache,
  buildTextFontString,
  getAlignedLineX,
  measureTextBlock,
  textToAscii,
  validateTextOutputDimensions,
} from '../src/engine/text/textRenderer.ts';
import type { TextTypographySettings } from '../src/types/text.ts';

type Rgba = readonly [number, number, number, number];

function parseHexColor(style: string): Rgba {
  const match = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(style.trim());
  if (!match) return [255, 255, 255, 255];
  return [
    Number.parseInt(match[1], 16),
    Number.parseInt(match[2], 16),
    Number.parseInt(match[3], 16),
    255,
  ];
}

function parseFontSize(font: string): number {
  return Number(/(\d+(?:\.\d+)?)px/.exec(font)?.[1] ?? 10);
}

function measureCharacter(font: string, character: string): number {
  const size = parseFontSize(font);
  const family = font.includes('monospace') ? 0.6 : font.includes('Georgia') ? 0.58 : 0.55;
  const weight = font.includes('700 ') ? 1.06 : 1;
  const italic = font.startsWith('italic ') ? 1.02 : 1;
  const glyph =
    character === ' ' ? 0.35 : /[MW]/.test(character) ? 1.25 : /[il]/.test(character) ? 0.45 : 0.82;
  return size * family * weight * italic * glyph;
}

class FakeTextContext {
  readonly canvas: FakeCanvas;
  readonly measureCalls: Array<{ font: string; character: string }> = [];
  font = '10px sans-serif';
  fillStyle = '#000000';
  textBaseline: CanvasTextBaseline = 'alphabetic';
  textAlign: CanvasTextAlign = 'start';
  imageSmoothingEnabled = false;
  imageSmoothingQuality: ImageSmoothingQuality = 'low';

  constructor(canvas: FakeCanvas) {
    this.canvas = canvas;
  }

  measureText(character: string): TextMetrics {
    this.measureCalls.push({ font: this.font, character });
    return { width: measureCharacter(this.font, character) } as TextMetrics;
  }

  fillRect(x: number, y: number, width: number, height: number): void {
    this.paintRect(x, y, width, height, parseHexColor(this.fillStyle));
  }

  clearRect(x: number, y: number, width: number, height: number): void {
    this.paintRect(x, y, width, height, [0, 0, 0, 0]);
  }

  fillText(character: string, x: number, y: number): void {
    if (character === ' ') return;
    this.paintRect(
      x,
      y,
      measureCharacter(this.font, character),
      parseFontSize(this.font),
      [255, 255, 255, 255],
    );
  }

  drawImage(image: unknown, dx = 0, dy = 0, width = 1, height = 1): void {
    const source = image as FakeCanvas;
    if (!source?.pixels) return;

    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const sourceX = Math.min(
          source.width - 1,
          Math.max(0, Math.floor(((x + 0.5) * source.width) / width)),
        );
        const sourceY = Math.min(
          source.height - 1,
          Math.max(0, Math.floor(((y + 0.5) * source.height) / height)),
        );
        const sourceOffset = (sourceY * source.width + sourceX) * 4;
        const targetOffset =
          ((Math.floor(dy) + y) * this.canvas.width + Math.floor(dx) + x) * 4;
        if (targetOffset + 3 >= this.canvas.pixels.length) continue;
        this.canvas.pixels[targetOffset] = source.pixels[sourceOffset];
        this.canvas.pixels[targetOffset + 1] = source.pixels[sourceOffset + 1];
        this.canvas.pixels[targetOffset + 2] = source.pixels[sourceOffset + 2];
        this.canvas.pixels[targetOffset + 3] = source.pixels[sourceOffset + 3];
      }
    }
  }

  getImageData(
    x: number,
    y: number,
    width: number,
    height: number,
  ): ImageData {
    const data = new Uint8ClampedArray(width * height * 4);
    for (let row = 0; row < height; row += 1) {
      for (let column = 0; column < width; column += 1) {
        const sourceOffset =
          ((Math.floor(y) + row) * this.canvas.width + Math.floor(x) + column) * 4;
        const targetOffset = (row * width + column) * 4;
        data[targetOffset] = this.canvas.pixels[sourceOffset] ?? 0;
        data[targetOffset + 1] = this.canvas.pixels[sourceOffset + 1] ?? 0;
        data[targetOffset + 2] = this.canvas.pixels[sourceOffset + 2] ?? 0;
        data[targetOffset + 3] = this.canvas.pixels[sourceOffset + 3] ?? 0;
      }
    }
    return { data, width, height } as ImageData;
  }

  private paintRect(
    x: number,
    y: number,
    width: number,
    height: number,
    color: Rgba,
  ): void {
    const x0 = Math.max(0, Math.floor(x));
    const y0 = Math.max(0, Math.floor(y));
    const x1 = Math.min(this.canvas.width, Math.ceil(x + width));
    const y1 = Math.min(this.canvas.height, Math.ceil(y + height));

    for (let row = y0; row < y1; row += 1) {
      for (let column = x0; column < x1; column += 1) {
        const offset = (row * this.canvas.width + column) * 4;
        this.canvas.pixels[offset] = color[0];
        this.canvas.pixels[offset + 1] = color[1];
        this.canvas.pixels[offset + 2] = color[2];
        this.canvas.pixels[offset + 3] = color[3];
      }
    }
  }
}

class FakeCanvas {
  private _width = 300;
  private _height = 150;
  pixels = new Uint8ClampedArray(this._width * this._height * 4);
  context = new FakeTextContext(this);
  contextAttributes: CanvasRenderingContext2DSettings | undefined;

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
  ): FakeTextContext {
    this.contextAttributes = attributes;
    return this.context;
  }

  private resetPixels(): void {
    this.pixels = new Uint8ClampedArray(this._width * this._height * 4);
  }
}

function installFakeCanvasDocument() {
  const originalDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
  const canvases: FakeCanvas[] = [];

  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    writable: true,
    value: {
      createElement(tagName: string) {
        if (tagName !== 'canvas') {
          throw new Error(`Unexpected element: ${tagName}`);
        }
        const canvas = new FakeCanvas();
        canvases.push(canvas);
        return canvas;
      },
    },
  });

  return {
    canvases,
    get measureCallCount() {
      return canvases.reduce(
        (total, canvas) => total + canvas.context.measureCalls.length,
        0,
      );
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

function countCharacters(text: string, character: string): number {
  return Array.from(text).filter((value) => value === character).length;
}

test('reuses both Canvases and cached character measurements', () => {
  const dom = installFakeCanvasDocument();

  try {
    const renderer = new TextFrameRenderer();
    const first = renderer.render('ASCII', DEFAULT_TEXT_TYPOGRAPHY, DEFAULT_CONVERSION_SETTINGS);
    const callsAfterFirst = dom.measureCallCount;
    const second = renderer.render('ASCII', DEFAULT_TEXT_TYPOGRAPHY, DEFAULT_CONVERSION_SETTINGS);

    assert.ok(first);
    assert.ok(second);
    assert.equal(dom.canvases.length, 2, 'one source and one sampling Canvas');
    assert.equal(dom.canvases[0].width, 900);
    assert.equal(dom.canvases[0].height, 520);
    assert.equal(dom.canvases[1].width, 90);
    assert.equal(dom.canvases[1].height, 26);
    assert.equal(
      dom.canvases[1].contextAttributes?.willReadFrequently,
      true,
    );
    assert.equal(dom.measureCallCount, callsAfterFirst, 'second render uses cached widths');
    assert.equal(renderer.measurementCacheSize > 0, true);
    assert.equal(renderer.measurementCacheSize <= TEXT_MEASUREMENT_CACHE_LIMIT, true);
    assert.equal(first.columns, 90);
    assert.equal(first.rows, 26);
    assert.equal(first.plainText, second.plainText);
    assert.ok(first.plainText.trim().length > 0);
  } finally {
    dom.restore();
  }
});

test('different text does not keep stale pixels on the reused Canvases', () => {
  const dom = installFakeCanvasDocument();

  try {
    const renderer = new TextFrameRenderer();
    const wide = renderer.render('WWWWWW', DEFAULT_TEXT_TYPOGRAPHY, DEFAULT_CONVERSION_SETTINGS);
    const narrow = renderer.render('i', DEFAULT_TEXT_TYPOGRAPHY, DEFAULT_CONVERSION_SETTINGS);

    assert.ok(wide);
    assert.ok(narrow);
    assert.equal(dom.canvases.length, 2);
    assert.ok(
      countCharacters(narrow.plainText, '@') > 0,
      'the new glyph is visible',
    );
    assert.ok(
      countCharacters(narrow.plainText, '@') < countCharacters(wide.plainText, '@'),
      'old wide glyphs were cleared before the new text was drawn',
    );
  } finally {
    dom.restore();
  }
});

test('measurement cache keys include the font and character and stay bounded', () => {
  const cache = new TextMeasurementCache(2);
  const monospace = buildTextFontString(96, {
    ...DEFAULT_TEXT_TYPOGRAPHY,
    fontFamily: 'mono',
    bold: false,
    italic: false,
  });
  const boldSerif = buildTextFontString(96, {
    ...DEFAULT_TEXT_TYPOGRAPHY,
    fontFamily: 'serif',
    bold: true,
    italic: true,
  });
  let calls = 0;

  assert.equal(cache.getOrMeasure(monospace, 'A', () => (calls += 1) * 10), 10);
  assert.equal(cache.getOrMeasure(monospace, 'A', () => (calls += 1) * 10), 10);
  assert.equal(calls, 1);
  assert.equal(cache.getOrMeasure(boldSerif, 'A', () => (calls += 1) * 10), 20);
  assert.equal(cache.getOrMeasure(monospace, 'B', () => (calls += 1) * 10), 30);
  assert.equal(cache.size, 2);

  assert.equal(cache.getOrMeasure(monospace, 'A', () => (calls += 1) * 10), 40);
  assert.equal(calls, 4, 'evicted measurement is rebuilt');
  assert.equal(cache.size, 2);

  const normal = buildTextFontString(96, {
    ...DEFAULT_TEXT_TYPOGRAPHY,
    fontFamily: 'sans',
    bold: false,
    italic: false,
  });
  const italic = buildTextFontString(96, {
    ...DEFAULT_TEXT_TYPOGRAPHY,
    fontFamily: 'sans',
    bold: false,
    italic: true,
  });
  const bigger = buildTextFontString(120, {
    ...DEFAULT_TEXT_TYPOGRAPHY,
    fontFamily: 'sans',
    bold: false,
    italic: false,
  });
  assert.notEqual(normal, italic);
  assert.notEqual(normal, bigger);
  assert.match(boldSerif, /^italic 700 96px/);
});

test('alignment and spacing keep the existing layout', () => {
  const dom = installFakeCanvasDocument();

  try {
    const renderer = new TextFrameRenderer();
    const base: TextTypographySettings = {
      ...DEFAULT_TEXT_TYPOGRAPHY,
      outputWidth: 60,
      outputHeight: 20,
    };
    const left = renderer.render('A', { ...base, align: 'left' }, DEFAULT_CONVERSION_SETTINGS);
    const center = renderer.render('A', { ...base, align: 'center' }, DEFAULT_CONVERSION_SETTINGS);
    const right = renderer.render('A', { ...base, align: 'right' }, DEFAULT_CONVERSION_SETTINGS);

    assert.ok(left);
    assert.ok(center);
    assert.ok(right);

    const firstGlyphColumn = (text: string): number => {
      for (const line of text.split('\n')) {
        const index = line.indexOf('@');
        if (index >= 0) return index;
      }
      return -1;
    };

    const leftColumn = firstGlyphColumn(left.plainText);
    const centerColumn = firstGlyphColumn(center.plainText);
    const rightColumn = firstGlyphColumn(right.plainText);
    assert.ok(leftColumn >= 0);
    assert.ok(leftColumn < centerColumn);
    assert.ok(centerColumn < rightColumn);

    assert.equal(getAlignedLineX('left', 100, 20, 10), 10);
    assert.equal(getAlignedLineX('center', 100, 20, 10), 50);
    assert.equal(getAlignedLineX('right', 100, 20, 10), 90);

    const tight = measureTextBlock(['AB'], () => 10, 20, 0, 1);
    const spaced = measureTextBlock(['AB'], () => 10, 20, 0.4, 1);
    assert.ok(spaced.width > tight.width);
    assert.ok(getAlignedLineX('center', 100, spaced.width, 10) <
      getAlignedLineX('center', 100, tight.width, 10));
  } finally {
    dom.restore();
  }
});

test('unsafe text grids are rejected and the one-shot API stays consistent', () => {
  assert.doesNotThrow(() => validateTextOutputDimensions(160, 120));
  assert.throws(() => validateTextOutputDimensions(161, 120), /limited to 160/);
  assert.throws(() => validateTextOutputDimensions(160, 121), /limited to 160/);
  assert.throws(() => validateTextOutputDimensions(0, 20), /positive whole numbers/);

  const dom = installFakeCanvasDocument();
  try {
    const persistent = new TextFrameRenderer();
    const shared = persistent.render(
      'Same output',
      DEFAULT_TEXT_TYPOGRAPHY,
      DEFAULT_CONVERSION_SETTINGS,
    );
    const oneShot = textToAscii(
      'Same output',
      DEFAULT_TEXT_TYPOGRAPHY,
      DEFAULT_CONVERSION_SETTINGS,
    );

    assert.ok(shared);
    assert.ok(oneShot);

    // Render time is measured, so compare the ASCII content only.
    const { renderTimeMs: sharedTimeMs, ...sharedContent } = shared;
    const { renderTimeMs: oneShotTimeMs, ...oneShotContent } = oneShot;
    assert.deepEqual(sharedContent, oneShotContent);
    assert.ok(sharedTimeMs > 0);
    assert.ok(oneShotTimeMs > 0);
  } finally {
    dom.restore();
  }
});

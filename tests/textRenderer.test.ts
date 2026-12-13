import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  DEFAULT_TEXT_CONTENT,
  DEFAULT_TEXT_TYPOGRAPHY,
  TEXT_CHARACTER_LIMIT,
  TEXT_FONT_OPTIONS,
  TEXT_TYPOGRAPHY_LIMITS,
  buildTextSourceFileName,
  measureTextBlock,
  normalizeTextTypography,
  prepareTextLines,
} from '../src/engine/text/textRenderer.ts';
import { getSourceTypeLabel, filterAndSortArtworks } from '../src/gallery/artworkModel.ts';
import { DEFAULT_CONVERSION_SETTINGS } from '../src/constants/charsets.ts';
import type { GalleryArtwork } from '../src/types/gallery.ts';

test('text lines support multiline, punctuation, numbers and tabs', () => {
  assert.deepEqual(prepareTextLines('Hello, World!\nLine 2: 123'), [
    'Hello, World!',
    'Line 2: 123',
  ]);
  assert.deepEqual(prepareTextLines('A\r\nB\rC'), ['A', 'B', 'C']);
  assert.deepEqual(prepareTextLines('Tab\there'), ['Tab  here']);
  assert.deepEqual(prepareTextLines('Keep\n\n\n'), ['Keep']);
  assert.deepEqual(prepareTextLines(''), []);
  assert.deepEqual(prepareTextLines('   \n  '), []);
});

test('measureTextBlock measures line widths, spacing and height', () => {
  const measure = () => 10;

  const plain = measureTextBlock(['AB', 'ABCD'], measure, 20, 0, 1.2);
  assert.deepEqual(plain.lineWidths, [20, 40]);
  assert.equal(plain.width, 40);
  assert.equal(plain.lineHeight, 24);
  assert.equal(plain.height, 44);
  assert.equal(plain.spacing, 0);

  const spaced = measureTextBlock(['AB'], measure, 20, 0.5, 1);
  assert.equal(spaced.spacing, 10);
  assert.equal(spaced.lineWidths[0], 30);

  const empty = measureTextBlock([], measure, 20, 0, 1);
  assert.equal(empty.width, 0);
  assert.equal(empty.height, 0);
});

test('normalizeTextTypography clamps values and repairs invalid options', () => {
  const normalized = normalizeTextTypography({
    ...DEFAULT_TEXT_TYPOGRAPHY,
    fontFamily: 'comic' as never,
    fontSize: 9999,
    glyphSpacing: -5,
    lineSpacing: 0.01,
    align: 'middle' as never,
    outputWidth: 1,
    outputHeight: 5000,
  });

  assert.equal(normalized.fontFamily, DEFAULT_TEXT_TYPOGRAPHY.fontFamily);
  assert.equal(normalized.fontSize, TEXT_TYPOGRAPHY_LIMITS.fontSize.max);
  assert.equal(normalized.glyphSpacing, TEXT_TYPOGRAPHY_LIMITS.glyphSpacing.min);
  assert.equal(normalized.lineSpacing, TEXT_TYPOGRAPHY_LIMITS.lineSpacing.min);
  assert.equal(normalized.align, DEFAULT_TEXT_TYPOGRAPHY.align);
  assert.equal(normalized.outputWidth, TEXT_TYPOGRAPHY_LIMITS.outputWidth.min);
  assert.equal(normalized.outputHeight, TEXT_TYPOGRAPHY_LIMITS.outputHeight.max);
  assert.equal(normalized.bold, DEFAULT_TEXT_TYPOGRAPHY.bold);
});

test('normalizeTextTypography keeps valid values and rounds numbers', () => {
  const normalized = normalizeTextTypography({
    ...DEFAULT_TEXT_TYPOGRAPHY,
    fontSize: 63.7,
    glyphSpacing: 0.123,
    lineSpacing: 1.333,
    outputWidth: 88.8,
    outputHeight: 40.2,
  });

  assert.equal(normalized.fontSize, 64);
  assert.equal(normalized.glyphSpacing, 0.12);
  assert.equal(normalized.lineSpacing, 1.33);
  assert.equal(normalized.outputWidth, 89);
  assert.equal(normalized.outputHeight, 40);
});

test('text source file names are safe and specific', () => {
  assert.equal(buildTextSourceFileName('Hello, World! 123'), 'hello-world-123.txt');
  assert.equal(buildTextSourceFileName('  ASCII  '), 'ascii.txt');
  assert.equal(buildTextSourceFileName('\n\nSecond line'), 'second-line.txt');
  assert.equal(buildTextSourceFileName('   '), 'text-art.txt');
  assert.ok(buildTextSourceFileName('x'.repeat(200)).length <= 45);
});

test('text studio defaults are inside their limits', () => {
  assert.ok(DEFAULT_TEXT_TYPOGRAPHY.outputWidth >= TEXT_TYPOGRAPHY_LIMITS.outputWidth.min);
  assert.ok(DEFAULT_TEXT_TYPOGRAPHY.outputWidth <= TEXT_TYPOGRAPHY_LIMITS.outputWidth.max);
  assert.ok(DEFAULT_TEXT_TYPOGRAPHY.outputHeight >= TEXT_TYPOGRAPHY_LIMITS.outputHeight.min);
  assert.ok(DEFAULT_TEXT_TYPOGRAPHY.outputHeight <= TEXT_TYPOGRAPHY_LIMITS.outputHeight.max);
  assert.ok(DEFAULT_TEXT_TYPOGRAPHY.fontSize >= TEXT_TYPOGRAPHY_LIMITS.fontSize.min);
  assert.ok(TEXT_CHARACTER_LIMIT >= 100);
  assert.ok(DEFAULT_TEXT_CONTENT.trim().length > 0);
  assert.deepEqual(
    TEXT_FONT_OPTIONS.map((option) => option.id),
    ['mono', 'sans', 'serif'],
  );
});

test('gallery labels and filters support Text artwork', () => {
  assert.equal(getSourceTypeLabel('text'), 'Text');
  assert.equal(getSourceTypeLabel('image'), 'Image');
  assert.equal(getSourceTypeLabel('video-frame'), 'Video frame');

  const base = {
    id: 'a',
    name: 'Text piece',
    createdAt: 1,
    sourceType: 'text' as const,
    sourceFileName: 'text.txt',
    columns: 4,
    rows: 2,
    asciiText: 'ab\ncd',
    colorSpans: null,
    foregroundColor: '#33ff66',
    settings: { ...DEFAULT_CONVERSION_SETTINGS },
    thumbnailDataUrl: 'data:image/png;base64,AAAA',
  } satisfies GalleryArtwork;

  const artworks: GalleryArtwork[] = [
    base,
    { ...base, id: 'b', name: 'Image piece', sourceType: 'image' },
    { ...base, id: 'c', name: 'Video piece', sourceType: 'video-frame' },
  ];

  const textOnly = filterAndSortArtworks(artworks, {
    search: '',
    source: 'text',
    sort: 'newest',
  });
  assert.deepEqual(
    textOnly.map((artwork) => artwork.id),
    ['a'],
  );
});

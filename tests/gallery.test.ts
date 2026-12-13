import 'fake-indexeddb/auto';

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { DEFAULT_CONVERSION_SETTINGS } from '../src/constants/charsets.ts';
import {
  ARTWORK_NAME_MAX_LENGTH,
  asciiOutputFromArtwork,
  buildArtworkSummary,
  buildDefaultArtworkName,
  filterAndSortArtworks,
  formatArtworkDate,
  normalizeArtworkName,
} from '../src/gallery/artworkModel.ts';
import {
  GALLERY_SUMMARY_STORE_NAME,
  GalleryStorageError,
  clearGallery,
  createArtworkId,
  deleteArtwork,
  getArtwork,
  isGallerySupported,
  listArtworks,
  saveArtwork,
  toGalleryStorageError,
} from '../src/storage/artworkStore.ts';
import type { GalleryArtwork, GalleryArtworkDraft } from '../src/types/gallery.ts';

function makeDraft(overrides: Partial<GalleryArtworkDraft> = {}): GalleryArtworkDraft {
  return {
    name: 'Test artwork',
    sourceType: 'image',
    sourceFileName: 'photo.png',
    columns: 10,
    rows: 2,
    asciiText: ' .:-=+*#%@\n@#*+=-:. ',
    colorSpans: null,
    foregroundColor: '#33ff66',
    settings: { ...DEFAULT_CONVERSION_SETTINGS },
    thumbnailDataUrl: 'data:image/png;base64,AAAA',
    ...overrides,
  };
}

function makeStoredArtwork(overrides: Partial<GalleryArtwork>): GalleryArtwork {
  return {
    id: createArtworkId(),
    createdAt: 1_700_000_000_000,
    ...makeDraft(),
    ...overrides,
  };
}

test('gallery storage is available with IndexedDB and reports when it is not', () => {
  assert.equal(isGallerySupported(), true);

  const original = globalThis.indexedDB;
  delete (globalThis as { indexedDB?: IDBFactory }).indexedDB;
  try {
    assert.equal(isGallerySupported(), false);
  } finally {
    globalThis.indexedDB = original;
  }
});

test('saveArtwork, listArtworks, getArtwork and deleteArtwork persist records', async () => {
  await clearGallery();

  const first = await saveArtwork(makeDraft({ name: '  Sunset   Beach  ' }));
  const second = await saveArtwork(
    makeDraft({ name: 'Video frame', sourceType: 'video-frame', sourceFileName: 'clip.mp4' }),
  );

  assert.ok(first.id);
  assert.ok(second.id);
  assert.notEqual(first.id, second.id, 'each artwork gets a unique id');
  assert.equal(first.name, 'Sunset Beach', 'names are trimmed and collapsed');
  assert.ok(first.createdAt > 0);

  const listed = await listArtworks();
  assert.equal(listed.length, 2);
  assert.deepEqual(
    Object.keys(listed[0]).sort(),
    [
      'colorMode',
      'columns',
      'createdAt',
      'id',
      'name',
      'rows',
      'sourceType',
      'thumbnailDataUrl',
    ],
  );
  assert.equal('asciiText' in listed[0], false);
  assert.equal('colorSpans' in listed[0], false);
  assert.equal('settings' in listed[0], false);
  assert.equal('sourceFileName' in listed[0], false);

  const found = await getArtwork(first.id);
  assert.ok(found);
  assert.equal(found?.name, 'Sunset Beach');
  assert.equal(found?.settings.colorMode, DEFAULT_CONVERSION_SETTINGS.colorMode);
  assert.equal(found?.asciiText, first.asciiText);
  assert.equal(found?.colorSpans, null);

  await deleteArtwork(first.id);
  assert.equal(await getArtwork(first.id), null);
  assert.equal((await listArtworks()).length, 1);

  await deleteArtwork('does-not-exist');
  assert.equal((await listArtworks()).length, 1);
});

test('gallery listing reads only summary records', async () => {
  await clearGallery();
  await saveArtwork(makeDraft({ name: 'Summary only' }));

  const originalGetAll = IDBObjectStore.prototype.getAll;
  const storesRead: string[] = [];
  IDBObjectStore.prototype.getAll = function (this: IDBObjectStore) {
    storesRead.push(this.name);
    return originalGetAll.call(this);
  };

  try {
    const listed = await listArtworks();
    assert.equal(listed.length, 1);
    assert.equal(listed[0].name, 'Summary only');
  } finally {
    IDBObjectStore.prototype.getAll = originalGetAll;
  }

  assert.deepEqual(storesRead, [GALLERY_SUMMARY_STORE_NAME]);
});

test('artwork summaries keep card fields and drop render content', () => {
  const artwork = makeStoredArtwork({ name: 'Card data' });
  assert.deepEqual(buildArtworkSummary(artwork), {
    id: artwork.id,
    name: 'Card data',
    createdAt: artwork.createdAt,
    sourceType: artwork.sourceType,
    colorMode: artwork.settings.colorMode,
    columns: artwork.columns,
    rows: artwork.rows,
    thumbnailDataUrl: artwork.thumbnailDataUrl,
  });
});

test('saveArtwork rejects an empty name and keeps data after re-read', async () => {
  await clearGallery();

  await assert.rejects(
    saveArtwork(makeDraft({ name: '   ' })),
    (error) => {
      assert.ok(error instanceof GalleryStorageError);
      assert.match(error.message, /name/i);
      return true;
    },
  );

  const saved = await saveArtwork(makeDraft({ name: 'Keep me' }));
  const reRead = await getArtwork(saved.id);
  assert.equal(reRead?.thumbnailDataUrl, 'data:image/png;base64,AAAA');
});

test('storage errors are mapped to clear messages', () => {
  const quota = toGalleryStorageError(
    Object.assign(new Error('quota'), { name: 'QuotaExceededError' }),
  );
  assert.ok(quota instanceof GalleryStorageError);
  assert.match(quota.message, /storage is full/i);

  const unknown = toGalleryStorageError(null);
  assert.match(unknown.message, /unavailable/i);

  const original = new GalleryStorageError('Keep this message.');
  assert.equal(toGalleryStorageError(original), original);
});

test('gallery search, source filter and sort order work together', () => {
  const artworks = [
    makeStoredArtwork({ name: 'Amber Dunes', createdAt: 300, sourceType: 'image' }),
    makeStoredArtwork({ name: 'Blue Terminal', createdAt: 100, sourceType: 'video-frame' }),
    makeStoredArtwork({ name: 'green field', createdAt: 200, sourceType: 'image' }),
  ];

  const newest = filterAndSortArtworks(artworks, {
    search: '',
    source: 'all',
    sort: 'newest',
  });
  assert.deepEqual(
    newest.map((artwork) => artwork.name),
    ['Amber Dunes', 'green field', 'Blue Terminal'],
  );

  const oldest = filterAndSortArtworks(artworks, {
    search: '',
    source: 'all',
    sort: 'oldest',
  });
  assert.equal(oldest[0].name, 'Blue Terminal');

  const images = filterAndSortArtworks(artworks, {
    search: '',
    source: 'image',
    sort: 'newest',
  });
  assert.equal(images.length, 2);
  assert.ok(images.every((artwork) => artwork.sourceType === 'image'));

  const searched = filterAndSortArtworks(artworks, {
    search: 'BLUE',
    source: 'all',
    sort: 'newest',
  });
  assert.deepEqual(
    searched.map((artwork) => artwork.name),
    ['Blue Terminal'],
  );

  const noMatch = filterAndSortArtworks(artworks, {
    search: 'nothing here',
    source: 'all',
    sort: 'newest',
  });
  assert.equal(noMatch.length, 0);

  assert.equal(artworks[0].name, 'Amber Dunes', 'input array is not sorted in place');
});

test('asciiOutputFromArtwork rebuilds text and RGB colours', () => {
  const plain = asciiOutputFromArtwork(
    makeStoredArtwork({ settings: { ...DEFAULT_CONVERSION_SETTINGS, colorMode: 'monochrome' } }),
  );
  assert.deepEqual(plain.lines, [' .:-=+*#%@', '@#*+=-:. ']);
  assert.equal(plain.coloredLines.length, 0);
  assert.equal(plain.pixelColors.length, 0);
  assert.equal(plain.plainText, ' .:-=+*#%@\n@#*+=-:. ');

  const rgb = asciiOutputFromArtwork(
    makeStoredArtwork({
      settings: { ...DEFAULT_CONVERSION_SETTINGS, colorMode: 'rgb' },
      colorSpans: [
        [
          { text: 'ab', color: 'rgb(1,2,3)' },
          { text: 'c', color: 'rgb(4,5,6)' },
        ],
      ],
    }),
  );
  assert.equal(rgb.coloredLines.length, 1);
  assert.deepEqual(rgb.pixelColors[0], ['rgb(1,2,3)', 'rgb(1,2,3)', 'rgb(4,5,6)']);
});

test('artwork names and defaults are readable and bounded', () => {
  assert.equal(normalizeArtworkName('  My   Art  '), 'My Art');
  const longName = normalizeArtworkName('x'.repeat(ARTWORK_NAME_MAX_LENGTH + 20));
  assert.equal(longName.length, ARTWORK_NAME_MAX_LENGTH);

  assert.equal(buildDefaultArtworkName('sunset_beach.png'), 'sunset beach');
  assert.equal(buildDefaultArtworkName('my-clip.mp4', { timeSeconds: 75 }), 'my clip · 01:15');
  assert.equal(buildDefaultArtworkName('.png'), 'ASCII artwork');
  assert.equal(buildDefaultArtworkName('clip.mp4', { timeSeconds: 0 }), 'clip · 00:00');
});

test('formatArtworkDate handles valid and invalid timestamps', () => {
  assert.equal(formatArtworkDate(0), 'Unknown date');
  assert.equal(formatArtworkDate(Number.NaN), 'Unknown date');
  const formatted = formatArtworkDate(Date.UTC(2024, 5, 15, 12, 0, 0));
  assert.ok(formatted.includes('2024'));
  assert.ok(formatted.length > 4);
});

test('id generation produces distinct values', () => {
  const ids = new Set([createArtworkId(), createArtworkId(), createArtworkId()]);
  assert.equal(ids.size, 3);
});

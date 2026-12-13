import 'fake-indexeddb/auto';

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { DEFAULT_CONVERSION_SETTINGS } from '../src/constants/charsets.ts';
import {
  GALLERY_DB_NAME,
  GalleryStorageError,
  clearGallery,
  deleteArtwork,
  getArtwork,
  listArtworks,
  saveArtwork,
} from '../src/storage/artworkStore.ts';
import type { GalleryArtworkDraft } from '../src/types/gallery.ts';

const ARTWORK_STORE = 'artworks';
const SUMMARY_STORE = 'artworkSummaries';

function makeDraft(overrides: Partial<GalleryArtworkDraft> = {}): GalleryArtworkDraft {
  return {
    name: 'Reconnect artwork',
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

async function openRaw(): Promise<IDBDatabase> {
  const request = indexedDB.open(GALLERY_DB_NAME);
  return new Promise<IDBDatabase>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function readCounts(): Promise<{ artworks: number; summaries: number }> {
  const db = await openRaw();
  try {
    const transaction = db.transaction([ARTWORK_STORE, SUMMARY_STORE], 'readonly');
    const artworks = await new Promise<number>((resolve, reject) => {
      const request = transaction.objectStore(ARTWORK_STORE).count();
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const summaries = await new Promise<number>((resolve, reject) => {
      const request = transaction.objectStore(SUMMARY_STORE).count();
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    return { artworks, summaries };
  } finally {
    db.close();
  }
}

/**
 * Opens the same database at a higher version, as another tab would.
 * That sends `versionchange` to the cached connection and closes it.
 */
async function upgradeDatabase(version: number): Promise<IDBDatabase> {
  const request = indexedDB.open(GALLERY_DB_NAME, version);
  return new Promise<IDBDatabase>((resolve, reject) => {
    request.onupgradeneeded = () => {
      // Keep the existing stores and records; only the version changes.
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error('Upgrade was blocked by an open connection.'));
  });
}

// This test runs first, before any connection is cached.
test('a failed opening can be retried', async () => {
  const originalOpen = indexedDB.open.bind(indexedDB);
  let attempts = 0;

  indexedDB.open = ((...args: Parameters<IDBFactory['open']>) => {
    attempts += 1;
    throw new Error('Simulated open failure.');
  }) as IDBFactory['open'];

  try {
    await assert.rejects(listArtworks(), (error: unknown) => {
      assert.ok(error instanceof GalleryStorageError);
      assert.match(error.message, /simulated open failure/i);
      return true;
    });
    assert.equal(attempts, 1);
  } finally {
    indexedDB.open = originalOpen;
  }

  const listed = await listArtworks();
  assert.deepEqual(listed, [], 'the next call opens the database again');
});

test('versionchange closes the connection and the next call reopens it', async () => {
  await clearGallery();
  const first = await saveArtwork(makeDraft({ name: 'Before upgrade' }));
  const second = await saveArtwork(makeDraft({ name: 'Also before upgrade' }));

  // Another tab upgrades the database. Our connection must close, or this
  // upgrade request stays blocked.
  const upgraded = await upgradeDatabase(3);

  let openCalls = 0;
  const originalOpen = indexedDB.open.bind(indexedDB);
  indexedDB.open = ((...args: Parameters<IDBFactory['open']>) => {
    openCalls += 1;
    return originalOpen(...args);
  }) as IDBFactory['open'];

  try {
    const listed = await listArtworks();
    assert.equal(openCalls, 1, 'the stale connection was not reused');
    assert.deepEqual(
      listed.map((artwork) => artwork.name).sort(),
      ['Also before upgrade', 'Before upgrade'],
    );

    const reloaded = await getArtwork(first.id);
    assert.equal(reloaded?.name, 'Before upgrade');
    assert.equal(reloaded?.asciiText, first.asciiText);
    assert.equal(reloaded?.thumbnailDataUrl, first.thumbnailDataUrl);
    assert.equal((await getArtwork(second.id))?.name, 'Also before upgrade');
  } finally {
    indexedDB.open = originalOpen;
    upgraded.close();
  }

  // The reconnected database still has both stores and its version 2 data.
  assert.deepEqual(await readCounts(), { artworks: 2, summaries: 2 });
});

test('simultaneous operations share one opening operation', async () => {
  // Drop the cached connection by upgrading past it.
  const upgraded = await upgradeDatabase(4);

  const originalOpen = indexedDB.open.bind(indexedDB);
  let openCalls = 0;
  indexedDB.open = ((...args: Parameters<IDBFactory['open']>) => {
    openCalls += 1;
    return originalOpen(...args);
  }) as IDBFactory['open'];

  try {
    const [listed, saved] = await Promise.all([
      listArtworks(),
      saveArtwork(makeDraft({ name: 'Parallel save' })),
      getArtwork('missing-id'),
    ]);
    assert.equal(openCalls, 1, 'one opening operation served every call');
    assert.ok(listed.length >= 2);
    assert.equal(saved.name, 'Parallel save');
  } finally {
    indexedDB.open = originalOpen;
    upgraded.close();
  }
});

test('save, delete and clear update both stores after reconnection', async () => {
  const upgraded = await upgradeDatabase(5);

  try {
    await clearGallery();
    assert.deepEqual(await readCounts(), { artworks: 0, summaries: 0 });

    const saved = await saveArtwork(makeDraft({ name: 'After reconnect' }));
    assert.deepEqual(await readCounts(), { artworks: 1, summaries: 1 });

    const listed = await listArtworks();
    assert.equal(listed.length, 1);
    assert.equal(listed[0].name, 'After reconnect');

    await deleteArtwork(saved.id);
    assert.deepEqual(await readCounts(), { artworks: 0, summaries: 0 });
    assert.equal(await getArtwork(saved.id), null);

    await saveArtwork(makeDraft({ name: 'Clear me' }));
    await saveArtwork(makeDraft({ name: 'Clear me too' }));
    await clearGallery();
    assert.deepEqual(await readCounts(), { artworks: 0, summaries: 0 });
    assert.deepEqual(await listArtworks(), []);
  } finally {
    upgraded.close();
  }
});

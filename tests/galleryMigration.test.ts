import 'fake-indexeddb/auto';

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { DEFAULT_CONVERSION_SETTINGS } from '../src/constants/charsets.ts';
import type { GalleryArtwork } from '../src/types/gallery.ts';

const DB_NAME = 'ascii-studio-gallery';
const STORE_NAME = 'artworks';

const legacyArtwork: GalleryArtwork = {
  id: 'legacy-artwork',
  name: 'Old saved piece',
  createdAt: 1_700_000_000_000,
  sourceType: 'text',
  sourceFileName: 'legacy.txt',
  columns: 4,
  rows: 2,
  asciiText: 'ab\ncd',
  colorSpans: null,
  foregroundColor: '#33ff66',
  settings: { ...DEFAULT_CONVERSION_SETTINGS },
  thumbnailDataUrl: 'data:image/png;base64,LEGACY',
};

function openDatabase(version?: number): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request =
      version === undefined
        ? indexedDB.open(DB_NAME)
        : indexedDB.open(DB_NAME, version);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function seedVersionOne(): Promise<void> {
  const request = indexedDB.open(DB_NAME, 1);
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    request.onupgradeneeded = () => {
      const store = request.result.createObjectStore(STORE_NAME, { keyPath: 'id' });
      store.createIndex('createdAt', 'createdAt', { unique: false });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

  await new Promise<void>((resolve, reject) => {
    const transaction = db.transaction(STORE_NAME, 'readwrite');
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error);
    transaction.objectStore(STORE_NAME).put(legacyArtwork);
  });
  db.close();
}

await seedVersionOne();

// Import after the version 1 database exists, so its first open runs the upgrade.
const store = await import('../src/storage/artworkStore.ts');

test('version 1 artwork is migrated to a summary without changing the full record', async () => {
  const listed = await store.listArtworks();
  assert.equal(listed.length, 1);
  assert.equal(listed[0].id, legacyArtwork.id);
  assert.equal(listed[0].name, legacyArtwork.name);
  assert.equal(listed[0].colorMode, legacyArtwork.settings.colorMode);
  assert.equal('asciiText' in listed[0], false);
  assert.equal('settings' in listed[0], false);
  assert.equal('colorSpans' in listed[0], false);

  const full = await store.getArtwork(legacyArtwork.id);
  assert.ok(full);
  assert.equal(full.asciiText, legacyArtwork.asciiText);
  assert.equal(full.sourceFileName, legacyArtwork.sourceFileName);
  assert.deepEqual(full.settings, legacyArtwork.settings);

  const db = await openDatabase();
  assert.equal(db.version, 2);
  assert.equal(db.objectStoreNames.contains(STORE_NAME), true);
  assert.equal(db.objectStoreNames.contains(store.GALLERY_SUMMARY_STORE_NAME), true);
  db.close();
});

test('a missing full record returns null for a summary preview', async () => {
  const summaries = await store.listArtworks();
  assert.equal(summaries.length, 1);

  await store.deleteArtwork(legacyArtwork.id);
  assert.equal(await store.getArtwork(legacyArtwork.id), null);
  assert.deepEqual(await store.listArtworks(), []);
});

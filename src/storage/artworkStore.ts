import type {
  GalleryArtwork,
  GalleryArtworkDraft,
  GalleryArtworkSummary,
} from '../types/gallery';
import { buildArtworkSummary, normalizeArtworkName } from '../gallery/artworkModel';

export const GALLERY_DB_NAME = 'ascii-studio-gallery';
export const GALLERY_DB_VERSION = 2;
export const GALLERY_STORE_NAME = 'artworks';
export const GALLERY_SUMMARY_STORE_NAME = 'artworkSummaries';

/**
 * A storage problem with a message that is safe to show in the UI.
 */
export class GalleryStorageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'GalleryStorageError';
  }
}

/**
 * True when this browser exposes IndexedDB.
 */
export function isGallerySupported(): boolean {
  return typeof indexedDB !== 'undefined';
}

function isQuotaError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const name = (error as { name?: unknown }).name;
  return (
    name === 'QuotaExceededError' ||
    name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
    name === 'QuotaExceeded'
  );
}

/**
 * Converts any IndexedDB failure into a message that explains the next step.
 */
export function toGalleryStorageError(error: unknown): GalleryStorageError {
  if (error instanceof GalleryStorageError) return error;

  if (isQuotaError(error)) {
    return new GalleryStorageError(
      'Local storage is full. Delete older artworks, then try saving again.',
    );
  }

  if (error instanceof Error && error.message) {
    return new GalleryStorageError(`Gallery storage failed: ${error.message}`);
  }

  return new GalleryStorageError('Gallery storage is unavailable in this browser.');
}

let databasePromise: Promise<IDBDatabase> | null = null;
let activeDatabase: IDBDatabase | null = null;
// Set when another tab upgrades or deletes the database. The next open then uses
// the version that tab created instead of the version this app declares.
let reopenAtCurrentVersion = false;

function hasGalleryStores(db: IDBDatabase): boolean {
  return (
    db.objectStoreNames.contains(GALLERY_STORE_NAME) &&
    db.objectStoreNames.contains(GALLERY_SUMMARY_STORE_NAME)
  );
}

/**
 * Drops a connection from the cache. The next storage call opens a new one.
 * Saved artwork stays in IndexedDB; this only forgets the connection.
 */
function forgetDatabase(db: IDBDatabase): void {
  if (activeDatabase !== db) return;
  activeDatabase = null;
  databasePromise = null;
}

function handleVersionChange(db: IDBDatabase): void {
  reopenAtCurrentVersion = true;
  db.close();
  forgetDatabase(db);
}

function handleUnexpectedClose(db: IDBDatabase): void {
  forgetDatabase(db);
}

/**
 * Opens one IndexedDB connection. Pass no version to accept the version that is
 * already stored, or a version to create or upgrade the database.
 */
function openRequest(version?: number): Promise<IDBDatabase> {
  return new Promise<IDBDatabase>((resolve, reject) => {
    let settled = false;
    const fail = (error: unknown) => {
      if (settled) return;
      settled = true;
      reject(toGalleryStorageError(error));
    };

    let request: IDBOpenDBRequest;
    try {
      request =
        version === undefined
          ? indexedDB.open(GALLERY_DB_NAME)
          : indexedDB.open(GALLERY_DB_NAME, version);
    } catch (error) {
      fail(error);
      return;
    }

    request.onupgradeneeded = (event) => {
      const db = request.result;
      const transaction = request.transaction;
      if (!transaction) return;

      if (!db.objectStoreNames.contains(GALLERY_STORE_NAME)) {
        const store = db.createObjectStore(GALLERY_STORE_NAME, { keyPath: 'id' });
        store.createIndex('createdAt', 'createdAt', { unique: false });
      }

      let summaryStore: IDBObjectStore;
      if (!db.objectStoreNames.contains(GALLERY_SUMMARY_STORE_NAME)) {
        summaryStore = db.createObjectStore(GALLERY_SUMMARY_STORE_NAME, {
          keyPath: 'id',
        });
      } else {
        summaryStore = transaction.objectStore(GALLERY_SUMMARY_STORE_NAME);
      }

      // Version 1 stored only full records. Copy their card fields into the
      // summary store without changing or removing the original artwork.
      if (event.oldVersion > 0 && event.oldVersion < 2) {
        const cursorRequest = transaction.objectStore(GALLERY_STORE_NAME).openCursor();
        cursorRequest.onsuccess = () => {
          const cursor = cursorRequest.result;
          if (!cursor) return;
          summaryStore.put(buildArtworkSummary(cursor.value as GalleryArtwork));
          cursor.continue();
        };
      }
    };

    request.onsuccess = () => {
      const db = request.result;
      // A blocked or failed open may settle first; do not leak that connection.
      if (settled) {
        db.close();
        return;
      }
      settled = true;
      resolve(db);
    };

    request.onerror = () => fail(request.error);
    request.onblocked = () =>
      fail(
        new GalleryStorageError(
          'The gallery database is blocked by another tab. Close other tabs and try again.',
        ),
      );
  });
}

async function connectGalleryDatabase(): Promise<IDBDatabase> {
  const useCurrentVersion = reopenAtCurrentVersion;
  reopenAtCurrentVersion = false;

  let db = await openRequest(useCurrentVersion ? undefined : GALLERY_DB_VERSION);

  if (!hasGalleryStores(db)) {
    db.close();
    if (!useCurrentVersion) {
      throw new GalleryStorageError(
        'The gallery database is missing its stores. Reload the page and try again.',
      );
    }
    // Another tab left an older database behind. Our declared version can
    // upgrade it and create the missing stores without touching saved artwork.
    db = await openRequest(GALLERY_DB_VERSION);
  }

  activeDatabase = db;
  db.onversionchange = () => handleVersionChange(db);
  db.onclose = () => handleUnexpectedClose(db);
  return db;
}

function openGalleryDatabase(): Promise<IDBDatabase> {
  if (databasePromise) return databasePromise;

  const opening = connectGalleryDatabase();

  // Only clear the cache from this attempt, so a newer connection is not lost.
  const guarded = opening.catch((error: unknown) => {
    if (databasePromise === guarded) databasePromise = null;
    throw toGalleryStorageError(error);
  });

  databasePromise = guarded;
  return guarded;
}

function isClosedDatabaseError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const name = (error as { name?: unknown }).name;
  return name === 'InvalidStateError' || name === 'DatabaseClosedError';
}

/**
 * Opens the database for one operation and maps its failures. If the cached
 * connection turned out to be closed, it is dropped so the next call recovers.
 */
async function withGalleryDatabase<T>(
  work: (db: IDBDatabase) => Promise<T>,
): Promise<T> {
  const db = await openGalleryDatabase();

  try {
    return await work(db);
  } catch (error) {
    if (isClosedDatabaseError(error)) forgetDatabase(db);
    throw toGalleryStorageError(error);
  }
}

function requestToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(toGalleryStorageError(request.error));
  });
}

function transactionToPromise(transaction: IDBTransaction): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(toGalleryStorageError(transaction.error));
    transaction.onabort = () => reject(toGalleryStorageError(transaction.error));
  });
}

/**
 * Creates an identifier that is unique per saved artwork.
 */
export function createArtworkId(): string {
  const cryptoObject = globalThis.crypto;
  if (cryptoObject && typeof cryptoObject.randomUUID === 'function') {
    return cryptoObject.randomUUID();
  }
  return `art-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Stores one artwork and returns the saved record with its new id and date.
 */
export async function saveArtwork(draft: GalleryArtworkDraft): Promise<GalleryArtwork> {
  const name = normalizeArtworkName(draft.name);
  if (!name) {
    throw new GalleryStorageError('Enter a name for the artwork.');
  }

  const artwork: GalleryArtwork = {
    ...draft,
    name,
    id: createArtworkId(),
    createdAt: Date.now(),
  };

  await withGalleryDatabase(async (db) => {
    const transaction = db.transaction(
      [GALLERY_STORE_NAME, GALLERY_SUMMARY_STORE_NAME],
      'readwrite',
    );
    const done = transactionToPromise(transaction);
    transaction.objectStore(GALLERY_STORE_NAME).put(artwork);
    transaction.objectStore(GALLERY_SUMMARY_STORE_NAME).put(buildArtworkSummary(artwork));
    await done;
  });

  return artwork;
}

/**
 * Returns the light card data for every saved artwork. Full ASCII text,
 * colour spans and settings stay in the full-record store until preview.
 */
export async function listArtworks(): Promise<GalleryArtworkSummary[]> {
  return withGalleryDatabase(async (db) => {
    const transaction = db.transaction(GALLERY_SUMMARY_STORE_NAME, 'readonly');
    const done = transactionToPromise(transaction);
    const artworks = await requestToPromise<GalleryArtworkSummary[]>(
      transaction.objectStore(GALLERY_SUMMARY_STORE_NAME).getAll(),
    );
    await done;
    return artworks;
  });
}

/**
 * Reads one artwork by id, or null when it no longer exists.
 */
export async function getArtwork(id: string): Promise<GalleryArtwork | null> {
  return withGalleryDatabase(async (db) => {
    const transaction = db.transaction(GALLERY_STORE_NAME, 'readonly');
    const done = transactionToPromise(transaction);
    const artwork = await requestToPromise<GalleryArtwork | undefined>(
      transaction.objectStore(GALLERY_STORE_NAME).get(id),
    );
    await done;
    return artwork ?? null;
  });
}

/**
 * Deletes one artwork by id. Deleting a missing id succeeds.
 */
export async function deleteArtwork(id: string): Promise<void> {
  await withGalleryDatabase(async (db) => {
    const transaction = db.transaction(
      [GALLERY_STORE_NAME, GALLERY_SUMMARY_STORE_NAME],
      'readwrite',
    );
    const done = transactionToPromise(transaction);
    transaction.objectStore(GALLERY_STORE_NAME).delete(id);
    transaction.objectStore(GALLERY_SUMMARY_STORE_NAME).delete(id);
    await done;
  });
}

/**
 * Removes every artwork. Used by tests and by a full gallery reset.
 */
export async function clearGallery(): Promise<void> {
  await withGalleryDatabase(async (db) => {
    const transaction = db.transaction(
      [GALLERY_STORE_NAME, GALLERY_SUMMARY_STORE_NAME],
      'readwrite',
    );
    const done = transactionToPromise(transaction);
    transaction.objectStore(GALLERY_STORE_NAME).clear();
    transaction.objectStore(GALLERY_SUMMARY_STORE_NAME).clear();
    await done;
  });
}

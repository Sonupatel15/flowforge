/**
 * Recorded walkthroughs live only in this browser, in their own IndexedDB database
 * (media blobs are too large for the board store or the server).
 */
import type { Story } from '@flowforge/shared';

import type { TimelineEntry } from './timeline';

export interface WalkthroughRecord {
  id: string;
  boardId: string;
  storyId: string | null;
  /** The story as presented while recording (only its visible steps), so playback matches the audio. */
  story?: Story | null;
  name: string;
  createdAt: string;
  durationMs: number;
  mimeType: string;
  hasVideo: boolean;
  timeline: TimelineEntry[];
  blob: Blob;
}

export interface StorageEstimate {
  usage: number;
  quota: number;
}

const DB_NAME = 'flowforge-walkthroughs';
const DB_VERSION = 1;
const STORE_NAME = 'walkthroughs';
const BOARD_INDEX = 'boardId';

let cachedDb: IDBDatabase | null = null;

export function isWalkthroughStorageAvailable(): boolean {
  return typeof indexedDB !== 'undefined';
}

function openDb(): Promise<IDBDatabase> {
  if (cachedDb) {
    return Promise.resolve(cachedDb);
  }
  if (!isWalkthroughStorageAvailable()) {
    return Promise.reject(new Error('This browser cannot store recordings (IndexedDB is off).'));
  }
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        store.createIndex(BOARD_INDEX, 'boardId', { unique: false });
      }
    };
    request.onsuccess = () => {
      cachedDb = request.result;
      cachedDb.onclose = () => {
        cachedDb = null;
      };
      cachedDb.onversionchange = () => {
        cachedDb?.close();
        cachedDb = null;
      };
      resolve(cachedDb);
    };
    request.onerror = () =>
      reject(request.error ?? new Error('Could not open the recordings database.'));
    request.onblocked = () =>
      reject(new Error('The recordings database is busy in another tab. Close it and retry.'));
  });
}

/** Runs one request in its own transaction and resolves when the transaction commits. */
async function run<T>(
  mode: IDBTransactionMode,
  makeRequest: (store: IDBObjectStore) => IDBRequest,
): Promise<T> {
  const db = await openDb();
  return new Promise<T>((resolve, reject) => {
    const transaction = db.transaction(STORE_NAME, mode);
    const request = makeRequest(transaction.objectStore(STORE_NAME));
    transaction.oncomplete = () => resolve(request.result as T);
    transaction.onerror = () =>
      reject(transaction.error ?? request.error ?? new Error('Recording storage failed.'));
    transaction.onabort = () =>
      reject(transaction.error ?? new Error('Recording storage was interrupted.'));
  });
}

export async function saveWalkthrough(record: WalkthroughRecord): Promise<void> {
  await run<IDBValidKey>('readwrite', (store) => store.put(record));
}

/** Recordings of one sheet, newest first. */
export async function listWalkthroughs(boardId: string): Promise<WalkthroughRecord[]> {
  const records = await run<WalkthroughRecord[]>('readonly', (store) =>
    store.index(BOARD_INDEX).getAll(boardId),
  );
  return [...(records ?? [])].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function getWalkthrough(id: string): Promise<WalkthroughRecord | null> {
  const record = await run<WalkthroughRecord | undefined>('readonly', (store) => store.get(id));
  return record ?? null;
}

export async function renameWalkthrough(id: string, name: string): Promise<void> {
  const record = await getWalkthrough(id);
  if (!record) {
    throw new Error('That recording no longer exists.');
  }
  await saveWalkthrough({ ...record, name });
}

export async function deleteWalkthrough(id: string): Promise<void> {
  await run<undefined>('readwrite', (store) => store.delete(id));
}

/** Browser-wide storage use for this site, when the browser reports it. */
export async function getStorageEstimate(): Promise<StorageEstimate | null> {
  if (typeof navigator === 'undefined' || !navigator.storage?.estimate) {
    return null;
  }
  try {
    const estimate = await navigator.storage.estimate();
    return { usage: estimate.usage ?? 0, quota: estimate.quota ?? 0 };
  } catch (error) {
    console.warn('Could not read the storage estimate', error);
    return null;
  }
}

import { create } from 'zustand';

import { downloadText } from './download';

/**
 * Saving to a place the person chooses (Chrome / Edge File System Access API), with a plain
 * download as the fallback elsewhere, plus the "linked file" a sheet saves back to on Ctrl+S.
 */

interface FilePickerType {
  description: string;
  accept: Record<string, string[]>;
}

interface WritableFileStream {
  write: (data: string | Blob) => Promise<void>;
  close: () => Promise<void>;
}

type FilePermissionState = 'granted' | 'denied' | 'prompt';

export interface LocalFileHandle {
  name: string;
  getFile: () => Promise<File>;
  createWritable: () => Promise<WritableFileStream>;
  /** Present in browsers that persist handles; permission must be re-granted after a reload. */
  queryPermission?: (options: { mode: 'readwrite' }) => Promise<FilePermissionState>;
  requestPermission?: (options: { mode: 'readwrite' }) => Promise<FilePermissionState>;
}

interface FilePickerWindow {
  showSaveFilePicker?: (options: {
    suggestedName?: string;
    types?: FilePickerType[];
  }) => Promise<LocalFileHandle>;
  showOpenFilePicker?: (options: {
    multiple?: boolean;
    types?: FilePickerType[];
  }) => Promise<LocalFileHandle[]>;
}

const FLOWFORGE_FILE_TYPES: FilePickerType[] = [
  {
    description: 'FlowForge sheet or workbook',
    accept: { 'application/json': ['.json'] },
  },
];

function pickerWindow(): FilePickerWindow {
  return window as unknown as FilePickerWindow;
}

/** True when the browser can show a "Save As…" dialog and write back to the chosen file. */
export function canPickSaveLocation(): boolean {
  return typeof window !== 'undefined' && typeof pickerWindow().showSaveFilePicker === 'function';
}

export function canOpenLocalFiles(): boolean {
  return typeof window !== 'undefined' && typeof pickerWindow().showOpenFilePicker === 'function';
}

function isAbort(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'AbortError';
}

/**
 * Makes sure the page may write to `handle`. After a reload the browser forgets the grant, so
 * this asks again (it must run inside a user gesture such as Ctrl+S or a click).
 */
export async function ensureWritePermission(handle: LocalFileHandle): Promise<boolean> {
  if (!handle.queryPermission || !handle.requestPermission) {
    return true;
  }
  if ((await handle.queryPermission({ mode: 'readwrite' })) === 'granted') {
    return true;
  }
  return (await handle.requestPermission({ mode: 'readwrite' })) === 'granted';
}

export async function writeToHandle(handle: LocalFileHandle, text: string): Promise<void> {
  const writable = await handle.createWritable();
  await writable.write(text);
  await writable.close();
}

export interface SaveResult {
  /** File written through the picker; null after a plain download. */
  handle: LocalFileHandle | null;
  name: string;
}

/**
 * Saves `text`: with `pickLocation` and a supporting browser, asks where (returns null if the
 * person cancels); otherwise downloads to the browser's download folder.
 */
export async function saveTextFile(
  text: string,
  suggestedName: string,
  mimeType: string,
  pickLocation: boolean,
): Promise<SaveResult | null> {
  const showSaveFilePicker = pickerWindow().showSaveFilePicker;
  if (pickLocation && showSaveFilePicker) {
    try {
      const handle = await showSaveFilePicker({ suggestedName, types: FLOWFORGE_FILE_TYPES });
      await writeToHandle(handle, text);
      return { handle, name: handle.name };
    } catch (error) {
      if (isAbort(error)) {
        return null;
      }
      throw error;
    }
  }
  downloadText(text, suggestedName, mimeType);
  return { handle: null, name: suggestedName };
}

/** Lets the person pick a FlowForge JSON file; null when cancelled or unsupported. */
export async function openLocalFile(): Promise<{ handle: LocalFileHandle; file: File } | null> {
  const showOpenFilePicker = pickerWindow().showOpenFilePicker;
  if (!showOpenFilePicker) {
    return null;
  }
  try {
    const [handle] = await showOpenFilePicker({ multiple: false, types: FLOWFORGE_FILE_TYPES });
    if (!handle) return null;
    return { handle, file: await handle.getFile() };
  } catch (error) {
    if (isAbort(error)) {
      return null;
    }
    throw error;
  }
}

interface LinkedFileState {
  /** Sheet the file belongs to; Ctrl+S on that sheet writes back to the file. */
  boardId: string | null;
  handle: LocalFileHandle | null;
  /** A file opened before its sheet exists; it links to the next sheet that loads. */
  pendingHandle: LocalFileHandle | null;
  dirty: boolean;
  lastSavedAt: string | null;
  link: (boardId: string, handle: LocalFileHandle) => void;
  setPendingHandle: (handle: LocalFileHandle | null) => void;
  unlink: () => void;
  markDirty: () => void;
  markSaved: () => void;
}

/* ---------- Remembering the linked file across reloads ---------- */

// A separate small database, so the main local store's schema version is untouched.
const LINK_DB_NAME = 'flowforge-file-links';
const LINK_STORE = 'links';
const LINK_KEY = 'current';

interface StoredLink {
  boardId: string;
  handle: LocalFileHandle;
}

function canPersistHandles(): boolean {
  return typeof indexedDB !== 'undefined' && canPickSaveLocation();
}

function openLinkDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(LINK_DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(LINK_STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error ?? new Error('Could not open the file link store.'));
  });
}

async function withLinkStore<T>(
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const db = await openLinkDb();
  try {
    return await new Promise<T>((resolve, reject) => {
      const request = run(db.transaction(LINK_STORE, mode).objectStore(LINK_STORE));
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error ?? new Error('File link store request failed.'));
    });
  } finally {
    db.close();
  }
}

function persistLink(link: StoredLink | null): void {
  if (!canPersistHandles()) {
    return;
  }
  const write =
    link === null
      ? withLinkStore('readwrite', (store) => store.delete(LINK_KEY))
      : withLinkStore('readwrite', (store) => store.put(link, LINK_KEY));
  write.catch((error: unknown) => {
    // Remembering the link is a convenience; saving still works for this session.
    console.warn('FlowForge: could not remember the linked file.', error);
  });
}

/** Restores the file linked before the last reload (permission is asked again on first save). */
export async function restoreLinkedFile(): Promise<void> {
  if (!canPersistHandles()) {
    return;
  }
  try {
    const stored = await withLinkStore<StoredLink | undefined>('readonly', (store) =>
      store.get(LINK_KEY),
    );
    if (stored?.boardId && stored.handle && !useLinkedFileStore.getState().handle) {
      useLinkedFileStore.setState({ boardId: stored.boardId, handle: stored.handle, dirty: false });
    }
  } catch (error) {
    console.warn('FlowForge: could not restore the linked file.', error);
  }
}

export const useLinkedFileStore = create<LinkedFileState>()((set) => ({
  boardId: null,
  handle: null,
  pendingHandle: null,
  dirty: false,
  lastSavedAt: null,
  link: (boardId, handle) => {
    set({
      boardId,
      handle,
      pendingHandle: null,
      dirty: false,
      lastSavedAt: new Date().toISOString(),
    });
    persistLink({ boardId, handle });
  },
  setPendingHandle: (pendingHandle) => set({ pendingHandle }),
  unlink: () => {
    set({ boardId: null, handle: null, dirty: false, lastSavedAt: null });
    persistLink(null);
  },
  markDirty: () => set((state) => (state.dirty || !state.handle ? state : { dirty: true })),
  markSaved: () => set({ dirty: false, lastSavedAt: new Date().toISOString() }),
}));

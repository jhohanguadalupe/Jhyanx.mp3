import type { Track } from '../types/music';

const DB_NAME = 'jhyanx_music_library_v1';
const DB_VERSION = 1;
const TRACKS_STORE = 'tracks';
const META_STORE = 'meta';

export interface StoredTrackRecord {
  id: string;
  title: string;
  artist: string;
  album: string;
  duration: number;
  gradientColors: [string, string];
  addedAt: number;
  relativePath: string;
  audioBlob: Blob;
  artworkBlob?: Blob;
}

export interface DirectoryHandleLike {
  name: string;
  kind: 'directory';
  values?: () => AsyncIterable<FileSystemHandleLike>;
  entries?: () => AsyncIterable<[string, FileSystemHandleLike]>;
  queryPermission?: (desc?: { mode?: 'read' | 'readwrite' }) => Promise<PermissionState>;
  requestPermission?: (desc?: { mode?: 'read' | 'readwrite' }) => Promise<PermissionState>;
}

export interface FileHandleLike {
  name: string;
  kind: 'file';
  getFile: () => Promise<File>;
}

export type FileSystemHandleLike = DirectoryHandleLike | FileHandleLike;

export const AUDIO_FILE_REGEX = /\.(mp3|m4a|flac|wav|ogg|aac|opus|wma|webm)$/i;

export function isAudioFile(file: File): boolean {
  return file.type.startsWith('audio/') || AUDIO_FILE_REGEX.test(file.name);
}

function openLibraryDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB no disponible'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(TRACKS_STORE)) {
        db.createObjectStore(TRACKS_STORE, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(META_STORE)) {
        db.createObjectStore(META_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Error abriendo IndexedDB'));
  });
}

export function recordsToTracks(records: StoredTrackRecord[]): Track[] {
  return records
    .map((rec): Track => ({
      id: rec.id,
      title: rec.title,
      artist: rec.artist,
      album: rec.album,
      uri: URL.createObjectURL(rec.audioBlob),
      duration: rec.duration,
      artworkUri: rec.artworkBlob ? URL.createObjectURL(rec.artworkBlob) : undefined,
      gradientColors: rec.gradientColors,
      source: 'device',
      addedAt: rec.addedAt,
      relativePath: rec.relativePath,
    }))
    .sort((a, b) => b.addedAt - a.addedAt);
}

export async function loadRawStoredRecordsFromDb(): Promise<StoredTrackRecord[]> {
  try {
    const db = await openLibraryDb();
    const records = await new Promise<StoredTrackRecord[]>((resolve, reject) => {
      const tx = db.transaction(TRACKS_STORE, 'readonly');
      const store = tx.objectStore(TRACKS_STORE);
      const req = store.getAll();
      req.onsuccess = () => resolve((req.result as StoredTrackRecord[]) || []);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return records;
  } catch {
    return [];
  }
}

export async function loadStoredTracksFromDb(): Promise<Track[]> {
  const records = await loadRawStoredRecordsFromDb();
  return recordsToTracks(records);
}

export async function saveStoredTracksToDb(records: StoredTrackRecord[]): Promise<void> {
  if (records.length === 0) return;
  try {
    const db = await openLibraryDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(TRACKS_STORE, 'readwrite');
      const store = tx.objectStore(TRACKS_STORE);
      for (const rec of records) {
        store.put(rec);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Ignore storage quota or private-mode IndexedDB errors
  }
}

export async function replaceStoredTracksInDb(records: StoredTrackRecord[]): Promise<void> {
  try {
    const db = await openLibraryDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(TRACKS_STORE, 'readwrite');
      const store = tx.objectStore(TRACKS_STORE);
      store.clear();
      for (const rec of records) {
        store.put(rec);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Ignore errors
  }
}

export async function updateStoredTrackMetadataInDb(
  trackId: string,
  updates: { title: string; artist: string; album: string }
): Promise<void> {
  try {
    const db = await openLibraryDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(TRACKS_STORE, 'readwrite');
      const store = tx.objectStore(TRACKS_STORE);
      const getReq = store.get(trackId);
      getReq.onsuccess = () => {
        const rec = getReq.result as StoredTrackRecord | undefined;
        if (rec) {
          store.put({
            ...rec,
            title: updates.title,
            artist: updates.artist,
            album: updates.album,
          });
        }
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Ignore errors
  }
}

export async function updateStoredTrackDurationInDb(
  trackId: string,
  duration: number
): Promise<void> {
  if (!Number.isFinite(duration) || duration <= 0) return;
  try {
    const db = await openLibraryDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(TRACKS_STORE, 'readwrite');
      const store = tx.objectStore(TRACKS_STORE);
      const getReq = store.get(trackId);
      getReq.onsuccess = () => {
        const rec = getReq.result as StoredTrackRecord | undefined;
        if (rec) {
          store.put({
            ...rec,
            duration,
          });
        }
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Ignore errors
  }
}

export async function removeStoredTrackFromDb(trackId: string): Promise<void> {
  try {
    const db = await openLibraryDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(TRACKS_STORE, 'readwrite');
      tx.objectStore(TRACKS_STORE).delete(trackId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Ignore errors
  }
}

export async function clearStoredLibraryDb(): Promise<void> {
  try {
    const db = await openLibraryDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction([TRACKS_STORE, META_STORE], 'readwrite');
      tx.objectStore(TRACKS_STORE).clear();
      tx.objectStore(META_STORE).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Ignore errors
  }
}

export async function saveLibraryMeta<T>(key: string, value: T): Promise<void> {
  try {
    const db = await openLibraryDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(META_STORE, 'readwrite');
      tx.objectStore(META_STORE).put(value, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Handles or IndexedDB may fail in restricted contexts
  }
}

export async function loadLibraryMeta<T>(key: string): Promise<T | null> {
  try {
    const db = await openLibraryDb();
    const val = await new Promise<T | null>((resolve, reject) => {
      const tx = db.transaction(META_STORE, 'readonly');
      const req = tx.objectStore(META_STORE).get(key);
      req.onsuccess = () => resolve((req.result as T | undefined) ?? null);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return val;
  } catch {
    return null;
  }
}

export async function collectAudioFilesFromDirectory(
  dirHandle: DirectoryHandleLike,
  prefix = ''
): Promise<{ file: File; relativePath: string }[]> {
  const results: { file: File; relativePath: string }[] = [];
  const basePrefix = prefix || dirHandle.name || '';
  const iterator = dirHandle.values ? dirHandle.values() : null;
  if (!iterator) return results;

  for await (const entry of iterator) {
    if (entry.kind === 'file') {
      try {
        const file = await entry.getFile();
        if (isAudioFile(file)) {
          const relativePath = basePrefix ? `${basePrefix}/${file.name}` : file.name;
          results.push({ file, relativePath });
        }
      } catch {
        // Skip unreadable file entry
      }
    } else if (entry.kind === 'directory') {
      const subPrefix = basePrefix ? `${basePrefix}/${entry.name}` : entry.name;
      const subFiles = await collectAudioFilesFromDirectory(entry, subPrefix);
      results.push(...subFiles);
    }
  }
  return results;
}

interface WebkitFileSystemEntry {
  isFile: boolean;
  isDirectory: boolean;
  name: string;
  fullPath?: string;
  file?: (success: (file: File) => void, error?: (err: unknown) => void) => void;
  createReader?: () => {
    readEntries: (
      success: (entries: WebkitFileSystemEntry[]) => void,
      error?: (err: unknown) => void
    ) => void;
  };
}

async function readAllDirectoryEntries(
  reader: NonNullable<WebkitFileSystemEntry['createReader']> extends () => infer R ? R : never
): Promise<WebkitFileSystemEntry[]> {
  const all: WebkitFileSystemEntry[] = [];
  while (true) {
    const batch = await new Promise<WebkitFileSystemEntry[]>((resolve) => {
      reader.readEntries(
        (entries) => resolve(entries),
        () => resolve([])
      );
    });
    if (batch.length === 0) break;
    all.push(...batch);
  }
  return all;
}

async function traverseWebkitEntry(
  entry: WebkitFileSystemEntry,
  prefix = ''
): Promise<{ file: File; relativePath: string }[]> {
  if (entry.isFile && entry.file) {
    const file = await new Promise<File | null>((resolve) => {
      entry.file!(
        (f) => resolve(f),
        () => resolve(null)
      );
    });
    if (file && isAudioFile(file)) {
      const relativePath = prefix ? `${prefix}/${file.name}` : file.name;
      return [{ file, relativePath }];
    }
    return [];
  }

  if (entry.isDirectory && entry.createReader) {
    const reader = entry.createReader();
    const children = await readAllDirectoryEntries(reader);
    const nextPrefix = prefix ? `${prefix}/${entry.name}` : entry.name;
    const nested = await Promise.all(
      children.map((child) => traverseWebkitEntry(child, nextPrefix))
    );
    return nested.flat();
  }

  return [];
}

export async function extractAudioFilesFromDataTransfer(
  dataTransfer: DataTransfer
): Promise<{ file: File; relativePath?: string }[]> {
  const items = Array.from(dataTransfer.items || []);
  const rawEntries: (WebkitFileSystemEntry | null)[] = items.map((item) => {
    const withEntry = item as unknown as {
      webkitGetAsEntry?: () => WebkitFileSystemEntry | null;
    };
    return withEntry.webkitGetAsEntry ? withEntry.webkitGetAsEntry() : null;
  });
  const entries = rawEntries.filter((entry): entry is WebkitFileSystemEntry => Boolean(entry));

  if (entries.length > 0) {
    const nested = await Promise.all(entries.map((entry) => traverseWebkitEntry(entry)));
    return nested.flat();
  }

  return Array.from(dataTransfer.files || [])
    .filter(isAudioFile)
    .map((file) => ({ file }));
}

export interface ScanProgress {
  done: number;
  total: number;
}

export type ScannableAudioInput =
  | FileList
  | File[]
  | { file: File; relativePath?: string }[];

export function canUseNativeDirectoryPicker(): boolean {
  if (typeof window === 'undefined') return false;
  const hasPicker =
    typeof (window as unknown as { showDirectoryPicker?: unknown }).showDirectoryPicker ===
    'function';
  if (!hasPicker) return false;
  try {
    return window.self === window.top;
  } catch {
    return false;
  }
}

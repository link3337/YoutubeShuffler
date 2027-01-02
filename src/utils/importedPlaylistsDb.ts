import type {
  ImportedPlaylistRecord,
  ImportedPlaylistSource,
  ImportedPlaylistSummary,
  VideoItem
} from '../types';
import { collectVideoIds, findNewItems, type RemovedItem } from './queue';
import { isPrivateVideoTitle, sanitizeTitleForTextFile } from './playlist';

const DB_NAME = 'ytpl_media_db';
const DB_VERSION = 1;
const STORE_NAME = 'imported_playlists';

let openDbPromise: Promise<IDBDatabase> | null = null;

type SaveImportedPlaylistArgs = {
  name: string;
  source: ImportedPlaylistSource;
  items: VideoItem[];
  playlistId?: string;
};

function supportsIndexedDb(): boolean {
  return typeof window !== 'undefined' && typeof window.indexedDB !== 'undefined';
}

function requestToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('IndexedDB request failed.'));
  });
}

async function getDb(): Promise<IDBDatabase> {
  if (!supportsIndexedDb()) {
    throw new Error('IndexedDB is not available in this environment.');
  }

  if (!openDbPromise) {
    openDbPromise = new Promise((resolve, reject) => {
      const request = window.indexedDB.open(DB_NAME, DB_VERSION);

      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          const store = db.createObjectStore(STORE_NAME, { keyPath: 'id' });
          store.createIndex('importedAt', 'importedAt', { unique: false });
        }
      };

      request.onsuccess = () => {
        resolve(request.result);
      };

      request.onerror = () => {
        reject(request.error || new Error('Could not open IndexedDB.'));
      };
    });
  }

  return openDbPromise;
}

function toSummary(record: ImportedPlaylistRecord): ImportedPlaylistSummary {
  return {
    id: record.id,
    name: record.name,
    source: record.source,
    importedAt: record.importedAt,
    itemCount: record.itemCount,
    playlistId: record.playlistId
  };
}

function createRecordId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }

  return `${Date.now()}-${Math.floor(Math.random() * 1_000_000)}`;
}

export async function listImportedPlaylists(): Promise<ImportedPlaylistSummary[]> {
  const db = await getDb();
  const tx = db.transaction(STORE_NAME, 'readonly');
  const store = tx.objectStore(STORE_NAME);
  const all = await requestToPromise(store.getAll() as IDBRequest<ImportedPlaylistRecord[]>);

  return all.map(toSummary).sort((a, b) => Date.parse(b.importedAt) - Date.parse(a.importedAt));
}

export async function getImportedVideoTitles(videoIds: string[]): Promise<Map<string, string>> {
  const requestedIds = new Set(videoIds);
  const titles = new Map<string, string>();
  if (!requestedIds.size) {
    return titles;
  }

  const db = await getDb();
  const tx = db.transaction(STORE_NAME, 'readonly');
  const store = tx.objectStore(STORE_NAME);
  const playlists = await requestToPromise(store.getAll() as IDBRequest<ImportedPlaylistRecord[]>);

  for (const playlist of playlists) {
    for (const item of playlist.items) {
      const videoId = item.videoId || '';
      const title = sanitizeTitleForTextFile(item.title || '');
      if (
        !requestedIds.has(videoId) ||
        !title ||
        title === videoId ||
        isPrivateVideoTitle(title) ||
        titles.has(videoId)
      ) {
        continue;
      }
      titles.set(videoId, title);
    }
  }

  return titles;
}

export async function saveImportedPlaylist(
  args: SaveImportedPlaylistArgs
): Promise<ImportedPlaylistSummary> {
  const db = await getDb();
  const tx = db.transaction(STORE_NAME, 'readwrite');
  const store = tx.objectStore(STORE_NAME);

  const record: ImportedPlaylistRecord = {
    id: createRecordId(),
    name: args.name || 'Imported playlist',
    source: args.source,
    importedAt: new Date().toISOString(),
    itemCount: args.items.length,
    items: args.items,
    ...(args.playlistId && {
      playlistId: args.playlistId,
      syncedVideoIds: [...collectVideoIds(args.items)]
    })
  };

  await requestToPromise(store.put(record));
  return toSummary(record);
}

export async function getImportedPlaylist(id: string): Promise<ImportedPlaylistRecord | null> {
  const db = await getDb();
  const tx = db.transaction(STORE_NAME, 'readonly');
  const store = tx.objectStore(STORE_NAME);
  const record = await requestToPromise(
    store.get(id) as IDBRequest<ImportedPlaylistRecord | undefined>
  );
  return record || null;
}

export async function deleteImportedPlaylist(id: string): Promise<void> {
  const db = await getDb();
  const tx = db.transaction(STORE_NAME, 'readwrite');
  const store = tx.objectStore(STORE_NAME);
  await requestToPromise(store.delete(id));
}

/** Puts a deleted playlist back. */
export async function restoreImportedPlaylist(record: ImportedPlaylistRecord): Promise<void> {
  const db = await getDb();
  const store = db.transaction(STORE_NAME, 'readwrite').objectStore(STORE_NAME);
  await requestToPromise(store.put(record));
}

/** Adds to the end, or at `index`. */
export async function addItemsToImportedPlaylist(
  id: string,
  items: VideoItem[],
  index?: number
): Promise<{ summary: ImportedPlaylistSummary; added: number }> {
  const db = await getDb();
  const tx = db.transaction(STORE_NAME, 'readwrite');
  const store = tx.objectStore(STORE_NAME);

  const record = await requestToPromise(
    store.get(id) as IDBRequest<ImportedPlaylistRecord | undefined>
  );
  if (!record) {
    throw new Error('Saved playlist not found.');
  }

  const existingIds = new Set(record.items.map((item) => item.videoId));
  const fresh = items.filter((item) => item.videoId && !existingIds.has(item.videoId));
  record.items = record.items.toSpliced(index ?? record.items.length, 0, ...fresh);
  record.itemCount = record.items.length;
  await requestToPromise(store.put(record));
  return { summary: toSummary(record), added: fresh.length };
}

/** Adds what is new on YouTube. Songs removed there or here stay as they are. */
export async function syncImportedPlaylist(
  id: string,
  playlistId: string,
  fetched: VideoItem[]
): Promise<VideoItem[]> {
  const db = await getDb();
  const store = db.transaction(STORE_NAME, 'readwrite').objectStore(STORE_NAME);
  const record = await requestToPromise(
    store.get(id) as IDBRequest<ImportedPlaylistRecord | undefined>
  );
  if (!record) {
    throw new Error('Saved playlist not found.');
  }

  // Another link means another playlist, so what was synced before says nothing about it.
  const synced = record.playlistId === playlistId ? (record.syncedVideoIds ?? []) : [];
  const fresh = findNewItems(record.items, synced, fetched);
  record.items = [...record.items, ...fresh];
  record.itemCount = record.items.length;
  record.playlistId = playlistId;
  record.syncedVideoIds = [...collectVideoIds(fetched)];
  await requestToPromise(store.put(record));
  return fresh;
}

export async function removeItemFromImportedPlaylist(
  id: string,
  videoId: string
): Promise<{ summary: ImportedPlaylistSummary; removed: RemovedItem[] }> {
  const db = await getDb();
  const tx = db.transaction(STORE_NAME, 'readwrite');
  const store = tx.objectStore(STORE_NAME);

  const record = await requestToPromise(
    store.get(id) as IDBRequest<ImportedPlaylistRecord | undefined>
  );
  if (!record) {
    throw new Error('Saved playlist not found.');
  }

  const remaining = record.items.filter((item) => item.videoId !== videoId);
  const removed = record.items.flatMap((item, index) =>
    item.videoId === videoId ? [{ index, item }] : []
  );
  if (removed.length) {
    record.items = remaining;
    record.itemCount = remaining.length;
    await requestToPromise(store.put(record));
  }
  return { summary: toSummary(record), removed };
}

export async function renameImportedPlaylist(
  id: string,
  nextName: string
): Promise<ImportedPlaylistSummary> {
  const db = await getDb();
  const tx = db.transaction(STORE_NAME, 'readwrite');
  const store = tx.objectStore(STORE_NAME);

  const record = await requestToPromise(
    store.get(id) as IDBRequest<ImportedPlaylistRecord | undefined>
  );
  if (!record) {
    throw new Error('Saved playlist not found.');
  }

  const sanitizedName = nextName.trim();
  if (!sanitizedName) {
    throw new Error('Playlist name cannot be empty.');
  }

  record.name = sanitizedName;
  await requestToPromise(store.put(record));
  return toSummary(record);
}

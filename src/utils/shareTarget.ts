export const SHARE_TARGET_DB_NAME = 'sharea-share-target';
export const SHARE_TARGET_DB_VERSION = 1;
export const SHARE_TARGET_STORE_NAME = 'shared';
export const SHARE_TARGET_RECORD_ID = 'latest';

export interface StoredShareFileEntry {
  name?: string;
  type?: string;
  lastModified?: number;
  blob?: Blob;
}

export interface StoredShareTargetRecord {
  id?: string;
  files?: Array<StoredShareFileEntry | Blob>;
  title?: string;
  text?: string;
  url?: string;
  createdAt?: number;
}

export interface ConsumedShareTargetPayload {
  files: File[];
  text: string;
}

export function hasSharedQueryParam(search: string): boolean {
  if (!search) return false;
  const params = new URLSearchParams(search.startsWith('?') ? search : `?${search}`);
  return params.has('shared');
}

export function formatSharedTextPayload(input: {
  title?: string | null;
  text?: string | null;
  url?: string | null;
}): string {
  const title = typeof input.title === 'string' ? input.title.trim() : '';
  const text = typeof input.text === 'string' ? input.text.trim() : '';
  const url = typeof input.url === 'string' ? input.url.trim() : '';

  const parts: string[] = [];

  if (title && title !== text && title !== url) {
    parts.push(title);
  }
  if (text) {
    parts.push(text);
  }
  if (url && !text.includes(url)) {
    parts.push(url);
  }

  return parts.join('\n').trim();
}

export function normalizeSharedFiles(
  rawEntries: Array<StoredShareFileEntry | Blob> | null | undefined
): File[] {
  if (!Array.isArray(rawEntries) || rawEntries.length === 0) {
    return [];
  }

  const normalized: File[] = [];

  for (const entry of rawEntries) {
    if (!entry || typeof entry !== 'object') continue;

    if (typeof File !== 'undefined' && entry instanceof File) {
      if (entry.name.trim().length > 0 || entry.size > 0) {
        normalized.push(entry);
      }
      continue;
    }

    if (typeof Blob !== 'undefined' && entry instanceof Blob) {
      if (entry.size > 0) {
        normalized.push(
          new File([entry], 'sharea-file', {
            type: entry.type || 'application/octet-stream',
            lastModified: Date.now(),
          })
        );
      }
      continue;
    }

    const structured = entry as StoredShareFileEntry;
    if (structured.blob && typeof Blob !== 'undefined' && structured.blob instanceof Blob) {
      const name =
        typeof structured.name === 'string' && structured.name.trim().length > 0
          ? structured.name.trim()
          : 'sharea-file';
      if (name || structured.blob.size > 0) {
        const type =
          typeof structured.type === 'string' && structured.type
            ? structured.type
            : structured.blob.type || 'application/octet-stream';
        const lastModified =
          typeof structured.lastModified === 'number' && Number.isFinite(structured.lastModified)
            ? structured.lastModified
            : Date.now();
        normalized.push(
          new File([structured.blob], name, {
            type,
            lastModified,
          })
        );
      }
    }
  }

  return normalized;
}

function openShareTargetDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = window.indexedDB.open(SHARE_TARGET_DB_NAME, SHARE_TARGET_DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(SHARE_TARGET_STORE_NAME)) {
        db.createObjectStore(SHARE_TARGET_STORE_NAME, { keyPath: 'id' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB open error'));
  });
}

function readAndClearLatestShareRecord(db: IDBDatabase): Promise<StoredShareTargetRecord | null> {
  return new Promise((resolve, reject) => {
    if (!db.objectStoreNames.contains(SHARE_TARGET_STORE_NAME)) {
      resolve(null);
      return;
    }

    const tx = db.transaction(SHARE_TARGET_STORE_NAME, 'readwrite');
    const store = tx.objectStore(SHARE_TARGET_STORE_NAME);
    const getAllReq = store.getAll();
    let latestRecord: StoredShareTargetRecord | null = null;

    getAllReq.onsuccess = () => {
      const records = Array.isArray(getAllReq.result)
        ? (getAllReq.result as StoredShareTargetRecord[])
        : [];
      if (records.length > 0) {
        latestRecord = records[records.length - 1] ?? null;
        store.clear();
      }
    };

    tx.oncomplete = () => resolve(latestRecord);
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB read/clear error'));
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'));
  });
}

export async function consumePendingShareTarget(): Promise<ConsumedShareTargetPayload | null> {
  if (typeof window === 'undefined' || !('indexedDB' in window)) {
    return null;
  }

  let db: IDBDatabase | null = null;
  try {
    db = await openShareTargetDB();
    const record = await readAndClearLatestShareRecord(db);
    if (!record) return null;

    const files = normalizeSharedFiles(record.files);
    const text = formatSharedTextPayload({
      title: record.title,
      text: record.text,
      url: record.url,
    });

    if (files.length === 0 && text.length === 0) {
      return null;
    }

    return { files, text };
  } catch {
    return null;
  } finally {
    db?.close();
  }
}

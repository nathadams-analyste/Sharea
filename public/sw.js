const CACHE_NAME = 'sharea-v3';
const SHARE_TARGET_DB_NAME = 'sharea-share-target';
const SHARE_TARGET_DB_VERSION = 1;
const SHARE_TARGET_STORE_NAME = 'shared';
const SHARE_TARGET_RECORD_ID = 'latest';

self.addEventListener('install', (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

function openShareTargetDB() {
  return new Promise((resolve, reject) => {
    const request = self.indexedDB.open(SHARE_TARGET_DB_NAME, SHARE_TARGET_DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(SHARE_TARGET_STORE_NAME)) {
        db.createObjectStore(SHARE_TARGET_STORE_NAME, { keyPath: 'id' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('IndexedDB open error'));
  });
}

function putShareRecord(db, record) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(SHARE_TARGET_STORE_NAME, 'readwrite');
    const store = tx.objectStore(SHARE_TARGET_STORE_NAME);
    store.clear();
    store.put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('IndexedDB write error'));
    tx.onabort = () => reject(tx.error || new Error('IndexedDB write aborted'));
  });
}

async function materializeFallbackFiles(rawFiles) {
  const result = [];
  for (const item of rawFiles) {
    const buffer = await item.blob.arrayBuffer();
    result.push({
      name: item.name,
      type: item.type,
      lastModified: item.lastModified,
      blob: new Blob([buffer], { type: item.type }),
    });
  }
  return result;
}

async function handleShareTargetPost(request) {
  try {
    const formData = await request.formData();
    const rawFiles = formData.getAll('shared_files');
    const files = [];

    for (const entry of rawFiles) {
      if (
        entry &&
        typeof entry === 'object' &&
        typeof entry.arrayBuffer === 'function' &&
        ((typeof entry.name === 'string' && entry.name.trim().length > 0) || entry.size > 0)
      ) {
        files.push({
          name: typeof entry.name === 'string' && entry.name.trim() ? entry.name : 'sharea-file',
          type: typeof entry.type === 'string' && entry.type ? entry.type : 'application/octet-stream',
          lastModified: typeof entry.lastModified === 'number' ? entry.lastModified : Date.now(),
          blob: entry,
        });
      }
    }

    const titleRaw = formData.get('title');
    const textRaw = formData.get('text');
    const urlRaw = formData.get('url');

    const title = typeof titleRaw === 'string' ? titleRaw.trim() : '';
    const text = typeof textRaw === 'string' ? textRaw.trim() : '';
    const url = typeof urlRaw === 'string' ? urlRaw.trim() : '';

    if (files.length > 0 || title || text || url) {
      const db = await openShareTargetDB();
      try {
        try {
          await putShareRecord(db, {
            id: SHARE_TARGET_RECORD_ID,
            files,
            title,
            text,
            url,
            createdAt: Date.now(),
          });
        } catch {
          const fallbackFiles = await materializeFallbackFiles(files);
          await putShareRecord(db, {
            id: SHARE_TARGET_RECORD_ID,
            files: fallbackFiles,
            title,
            text,
            url,
            createdAt: Date.now(),
          });
        }
      } finally {
        db.close();
      }
    }
  } catch {
    // Always fall through to 303 redirect so Cloudflare Pages never sees a POST 405
  }

  return Response.redirect('/?shared=1', 303);
}

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;

  if (event.request.method === 'POST' && url.pathname === '/share-target') {
    event.respondWith(handleShareTargetPost(event.request));
    return;
  }

  if (event.request.method !== 'GET') return;
  if (url.pathname.startsWith('/api/')) return;
  if (event.request.mode === 'navigate') {
    event.respondWith(fetch(event.request));
  }
});

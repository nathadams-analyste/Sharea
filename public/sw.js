const CACHE_NAME = 'sharea-v4';
const SHARE_TARGET_DB_NAME = 'sharea-share-target';
const SHARE_TARGET_DB_VERSION = 1;
const SHARE_TARGET_STORE_NAME = 'shared';
const SHARE_TARGET_RECORD_ID = 'latest';

const CLOUD_STREAM_PATH_PREFIX = '/__sharea_cloud_download/';
const CLOUD_BROADCAST_CHANNEL = 'sharea-cloud-downloads';
const RD256_MAGIC = new Uint8Array([0x52, 0x44, 0x32, 0x35, 0x36, 0x01]);
const AES_GCM_IV_LENGTH = 12;
const SHA_CHUNK_SIZE = 65536;

/** @type {Map<string, any>} */
const pendingCloudStreams = new Map();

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

function broadcastCloudStreamEvent(message) {
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      const channel = new BroadcastChannel(CLOUD_BROADCAST_CHANNEL);
      channel.postMessage(message);
      channel.close();
    }
  } catch {
    // Ignore BroadcastChannel unavailability
  }

  self.clients
    .matchAll({ type: 'window', includeUncontrolled: true })
    .then((clients) => {
      for (const client of clients) {
        client.postMessage(message);
      }
    })
    .catch(() => {});
}

function base64UrlToBytesSW(base64Url) {
  const normalized = String(base64Url || '').trim().replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (normalized.length % 4)) % 4;
  const padded = normalized + '='.repeat(padLen);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function importAesKeySW(keyBase64Url) {
  const rawBytes = base64UrlToBytesSW(keyBase64Url);
  if (rawBytes.byteLength !== 32) {
    throw new Error('Clé AES-256 invalide.');
  }
  return self.crypto.subtle.importKey(
    'raw',
    rawBytes.buffer,
    { name: 'AES-GCM', length: 256 },
    false,
    ['decrypt']
  );
}

async function decryptRd256FrameSW(frameBytes, cryptoKey) {
  if (frameBytes.byteLength <= AES_GCM_IV_LENGTH) {
    throw new Error('Bloc chiffré invalide ou tronqué.');
  }
  const iv = frameBytes.slice(0, AES_GCM_IV_LENGTH);
  const ciphertext = frameBytes.slice(AES_GCM_IV_LENGTH);
  const plainBuffer = await self.crypto.subtle.decrypt(
    { name: 'AES-GCM', iv },
    cryptoKey,
    ciphertext
  );
  return new Uint8Array(plainBuffer);
}

function concatBytesSW(a, b) {
  if (a.byteLength === 0) return b;
  if (b.byteLength === 0) return a;
  const out = new Uint8Array(a.byteLength + b.byteLength);
  out.set(a, 0);
  out.set(b, a.byteLength);
  return out;
}

function buildAttachmentDispositionSW(fileName) {
  const cleanName = String(fileName || 'sharea-file').replace(/[\r\n"/\\]/g, '_').trim() || 'sharea-file';
  const asciiFallback = cleanName.replace(/[^\x20-\x7E]/g, '_') || 'sharea-file';
  const encoded = encodeURIComponent(cleanName);
  return `attachment; filename="${asciiFallback}"; filename*=UTF-8''${encoded}`;
}

function bytesToHexSW(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out;
}

class ChainSha256SW {
  constructor() {
    this.state = new Uint8Array(32);
  }

  async updateBytes(bytes) {
    for (let offset = 0; offset < bytes.byteLength; offset += SHA_CHUNK_SIZE) {
      const slice = bytes.subarray(offset, Math.min(offset + SHA_CHUNK_SIZE, bytes.byteLength));
      const combined = new Uint8Array(this.state.byteLength + slice.byteLength);
      combined.set(this.state, 0);
      combined.set(slice, this.state.byteLength);
      const digest = await self.crypto.subtle.digest('SHA-256', combined);
      this.state = new Uint8Array(digest);
    }
  }

  digestHex() {
    return bytesToHexSW(this.state);
  }
}

function createStreamingRd256ResponseStream(sourceStream, ticket, expectedTotalSize) {
  let stage = 'magic';
  let expectedFrameLength = 0;
  let pending = new Uint8Array(0);
  let passthroughRaw = false;
  let cryptoKey = null;
  let bytesDecrypted = 0;
  let lastReportAt = 0;
  const hasher = new ChainSha256SW();

  const reportProgress = (force) => {
    const now = Date.now();
    if (!force && now - lastReportAt < 150) return;
    lastReportAt = now;
    broadcastCloudStreamEvent({
      type: 'CLOUD_STREAM_PROGRESS',
      streamId: ticket.streamId,
      loadedBytes: bytesDecrypted,
      totalBytes: expectedTotalSize || bytesDecrypted,
    });
  };

  return sourceStream.pipeThrough(
    new TransformStream({
      async start() {
        if (ticket.keyBase64Url) {
          cryptoKey = await importAesKeySW(ticket.keyBase64Url);
        }
      },

      async transform(chunk, controller) {
        if (!chunk || chunk.byteLength === 0) return;
        const incoming = chunk instanceof Uint8Array ? chunk : new Uint8Array(chunk);

        if (passthroughRaw) {
          await hasher.updateBytes(incoming);
          bytesDecrypted += incoming.byteLength;
          controller.enqueue(incoming);
          reportProgress(false);
          return;
        }

        pending = concatBytesSW(pending, incoming);

        while (true) {
          if (stage === 'magic') {
            if (pending.byteLength < RD256_MAGIC.byteLength) return;

            let matchesMagic = true;
            for (let i = 0; i < RD256_MAGIC.byteLength; i++) {
              if (pending[i] !== RD256_MAGIC[i]) {
                matchesMagic = false;
                break;
              }
            }

            if (!matchesMagic) {
              passthroughRaw = true;
              const rawChunk = pending;
              pending = new Uint8Array(0);
              await hasher.updateBytes(rawChunk);
              bytesDecrypted += rawChunk.byteLength;
              controller.enqueue(rawChunk);
              reportProgress(false);
              return;
            }

            if (!cryptoKey) {
              throw new Error('Clé de déchiffrement AES-256 manquante (#key=) dans le lien Cloud.');
            }

            pending = pending.subarray(RD256_MAGIC.byteLength);
            stage = 'length';
            continue;
          }

          if (stage === 'length') {
            if (pending.byteLength < 4) return;
            const view = new DataView(pending.buffer, pending.byteOffset, 4);
            expectedFrameLength = view.getUint32(0, false);
            if (expectedFrameLength <= AES_GCM_IV_LENGTH) {
              throw new Error('Flux chiffré Cloud corrompu (longueur de bloc invalide).');
            }
            pending = pending.subarray(4);
            stage = 'frame';
            continue;
          }

          if (stage === 'frame') {
            if (pending.byteLength < expectedFrameLength) return;
            const frameBytes = pending.subarray(0, expectedFrameLength);
            pending = pending.subarray(expectedFrameLength);

            const plainBytes = await decryptRd256FrameSW(frameBytes, cryptoKey);
            await hasher.updateBytes(plainBytes);
            bytesDecrypted += plainBytes.byteLength;
            controller.enqueue(plainBytes);
            reportProgress(false);

            stage = 'length';
            expectedFrameLength = 0;
          }
        }
      },

      flush() {
        if (!passthroughRaw) {
          if (
            (stage === 'magic' && pending.byteLength > 0) ||
            (stage === 'length' && pending.byteLength > 0) ||
            stage === 'frame'
          ) {
            const msg = 'Flux chiffré Cloud tronqué ou incomplet.';
            broadcastCloudStreamEvent({
              type: 'CLOUD_STREAM_ERROR',
              streamId: ticket.streamId,
              message: msg,
            });
            throw new Error(msg);
          }
        }

        reportProgress(true);
        broadcastCloudStreamEvent({
          type: 'CLOUD_STREAM_COMPLETE',
          streamId: ticket.streamId,
          bytesDecrypted,
          sha256: hasher.digestHex(),
        });
      },
    })
  );
}

async function handleCloudStreamDownload(streamId) {
  const ticket = pendingCloudStreams.get(streamId);
  if (!ticket) {
    return new Response('Session de téléchargement Cloud expirée ou introuvable.', { status: 404 });
  }
  pendingCloudStreams.delete(streamId);

  try {
    let sourceStream = null;
    let resolvedMime = ticket.mimeType || 'application/octet-stream';
    let expectedTotalSize = typeof ticket.originalSize === 'number' && ticket.originalSize > 0
      ? ticket.originalSize
      : 0;

    if (ticket.mode === 'simulation' && ticket.encryptedBlob) {
      sourceStream = ticket.encryptedBlob.stream();
    } else if (ticket.mode === 'r2' && ticket.downloadUrl) {
      const upstream = await fetch(ticket.downloadUrl, { mode: 'cors' });
      if (!upstream.ok || !upstream.body) {
        const msg = `Échec du téléchargement depuis Cloudflare R2 (HTTP ${upstream.status}).`;
        broadcastCloudStreamEvent({
          type: 'CLOUD_STREAM_ERROR',
          streamId,
          message: msg,
        });
        return new Response(msg, { status: upstream.status || 502 });
      }
      sourceStream = upstream.body;
      const upstreamType = upstream.headers.get('content-type');
      if (resolvedMime === 'application/octet-stream' && upstreamType) {
        resolvedMime = upstreamType;
      }
    } else {
      const msg = 'Source de téléchargement Cloud invalide.';
      broadcastCloudStreamEvent({ type: 'CLOUD_STREAM_ERROR', streamId, message: msg });
      return new Response(msg, { status: 400 });
    }

    const decryptedStream = createStreamingRd256ResponseStream(
      sourceStream,
      ticket,
      expectedTotalSize
    );

    const headers = new Headers({
      'Content-Type': resolvedMime || 'application/octet-stream',
      'Content-Disposition': buildAttachmentDispositionSW(ticket.fileName),
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    });

    if (expectedTotalSize > 0) {
      headers.set('Content-Length', String(expectedTotalSize));
    }

    return new Response(decryptedStream, {
      status: 200,
      headers,
    });
  } catch (err) {
    const msg = err && err.message ? err.message : 'Erreur lors du streaming Cloud.';
    broadcastCloudStreamEvent({
      type: 'CLOUD_STREAM_ERROR',
      streamId,
      message: msg,
    });
    return new Response(msg, { status: 500 });
  }
}

self.addEventListener('message', (event) => {
  const data = event.data;
  if (!data || typeof data !== 'object') return;

  if (data.type === 'REGISTER_CLOUD_STREAM' && data.payload && data.payload.streamId) {
    const payload = data.payload;
    // Purge stale unconsumed tickets older than 10 minutes
    const now = Date.now();
    for (const [key, item] of pendingCloudStreams.entries()) {
      if (now - item.createdAt > 10 * 60 * 1000) {
        pendingCloudStreams.delete(key);
      }
    }

    pendingCloudStreams.set(payload.streamId, {
      ...payload,
      createdAt: now,
    });

    const streamUrl = `${CLOUD_STREAM_PATH_PREFIX}${encodeURIComponent(payload.streamId)}`;
    if (event.ports && event.ports[0]) {
      event.ports[0].postMessage({ ok: true, streamUrl });
    }
  }
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;

  if (event.request.method === 'POST' && url.pathname === '/share-target') {
    event.respondWith(handleShareTargetPost(event.request));
    return;
  }

  if (event.request.method === 'GET' && url.pathname.startsWith(CLOUD_STREAM_PATH_PREFIX)) {
    const streamId = decodeURIComponent(url.pathname.slice(CLOUD_STREAM_PATH_PREFIX.length));
    event.respondWith(handleCloudStreamDownload(streamId));
    return;
  }

  if (event.request.method !== 'GET') return;
  if (url.pathname.startsWith('/api/')) return;
  if (event.request.mode === 'navigate') {
    event.respondWith(fetch(event.request));
  }
});

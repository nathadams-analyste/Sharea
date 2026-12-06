import { bytesToHex } from './transferRules';
import { extractKeyFromHash } from './crypto';

export interface CloudLinkParams {
  fileId: string;
  fileName: string;
  size: number | null;
  mimeType: string;
  pinHash: string | null;
  selfDestruct: boolean;
  exifStripped: boolean;
  encryptionKey: string | null;
  sha256: string | null;
}

export type CloudUploadUrlResponse =
  | {
      mode: 'r2';
      uploadUrl: string;
      fileId: string;
      expiresInSeconds: number;
    }
  | {
      mode: 'simulation';
    };

export type CloudDownloadUrlResponse =
  | {
      mode: 'r2';
      downloadUrl: string;
      fileId: string;
      fileName: string;
      size: number | null;
      contentType: string;
      expiresInSeconds: number;
    }
  | {
      mode: 'simulation';
    };

export interface SimulatedCloudEntry {
  fileId: string;
  fileName: string;
  mimeType: string;
  originalSize: number;
  blob: Blob;
  sha256: string;
  selfDestruct: boolean;
  exifStripped: boolean;
  createdAtMs: number;
}

const simulatedCloudStore = new Map<string, SimulatedCloudEntry>();

export function saveSimulatedCloudPayload(entry: SimulatedCloudEntry): void {
  simulatedCloudStore.set(entry.fileId, entry);
}

export function getSimulatedCloudPayload(fileId: string): SimulatedCloudEntry | null {
  return simulatedCloudStore.get(fileId) ?? null;
}

export function deleteSimulatedCloudPayload(fileId: string): void {
  simulatedCloudStore.delete(fileId);
}

export function buildCloudShareUrl(
  origin: string,
  fileId: string,
  fileName: string,
  options?: {
    size?: number;
    mimeType?: string;
    encryptionKey?: string | null;
    pinHash?: string | null;
    selfDestruct?: boolean;
    exifStripped?: boolean;
    sha256?: string | null;
  }
): string {
  const cleanOrigin = origin.replace(/\/+$/, '');
  const params = new URLSearchParams();
  params.set('cloud', fileId.trim());
  params.set('name', fileName.trim() || 'sharea-file');

  if (typeof options?.size === 'number' && Number.isFinite(options.size) && options.size > 0) {
    params.set('size', String(Math.round(options.size)));
  }
  if (options?.mimeType && options.mimeType !== 'application/octet-stream') {
    params.set('mime', options.mimeType);
  }
  if (options?.pinHash) {
    params.set('pin', options.pinHash);
  }
  if (options?.selfDestruct) {
    params.set('sd', '1');
  }
  if (options?.exifStripped) {
    params.set('ex', '1');
  }
  if (options?.sha256) {
    params.set('h', options.sha256.slice(0, 16));
  }

  const base = `${cleanOrigin}/?${params.toString()}`;
  return options?.encryptionKey ? `${base}#key=${options.encryptionKey}` : base;
}

export function parseCloudShareParams(search: string, hash = ''): CloudLinkParams | null {
  const cleanSearch = search.startsWith('?') ? search : `?${search}`;
  const params = new URLSearchParams(cleanSearch);
  const rawCloudId = params.get('cloud')?.trim();
  if (!rawCloudId) return null;

  const rawName = params.get('name')?.trim();
  const rawSize = params.get('size');
  const parsedSize = rawSize ? Number(rawSize) : NaN;
  const rawMime = params.get('mime')?.trim();
  const rawPinHash = params.get('pin')?.trim();
  const rawHashPrefix = params.get('h')?.trim();

  return {
    fileId: rawCloudId,
    fileName: rawName && rawName.length > 0 ? rawName : 'sharea-file',
    size: Number.isFinite(parsedSize) && parsedSize > 0 ? parsedSize : null,
    mimeType: rawMime && rawMime.length > 0 ? rawMime : 'application/octet-stream',
    pinHash: rawPinHash && rawPinHash.length > 0 ? rawPinHash : null,
    selfDestruct: params.get('sd') === '1',
    exifStripped: params.get('ex') === '1',
    encryptionKey: extractKeyFromHash(hash),
    sha256: rawHashPrefix && rawHashPrefix.length > 0 ? rawHashPrefix : null,
  };
}

export function parseCloudUrlFromInput(rawInput: string): CloudLinkParams | null {
  const trimmed = rawInput.trim();
  if (!trimmed || !trimmed.includes('cloud=')) return null;

  const queryStart = trimmed.indexOf('?');
  const hashStart = trimmed.indexOf('#');
  const searchPart =
    queryStart >= 0
      ? trimmed.slice(queryStart, hashStart >= 0 && hashStart > queryStart ? hashStart : undefined)
      : trimmed;
  const hashPart = hashStart >= 0 ? trimmed.slice(hashStart) : '';

  return parseCloudShareParams(searchPart, hashPart);
}

export async function computeCloudPinCommitment(fileId: string, pin: string): Promise<string> {
  const payload = new TextEncoder().encode(`sharea-cloud-pin:${fileId.trim()}:${pin.trim()}`);
  const copy = new Uint8Array(payload.byteLength);
  copy.set(payload);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', copy.buffer);
  return bytesToHex(new Uint8Array(digest)).slice(0, 16);
}

function isSafeHttpUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export async function requestCloudUploadUrl(params: {
  fileName: string;
  fileSize: number;
  contentType: string;
}): Promise<CloudUploadUrlResponse> {
  let response: Response;
  try {
    response = await fetch('/api/cloud', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'get-upload-url',
        fileName: params.fileName,
        fileSize: params.fileSize,
        contentType: params.contentType,
      }),
    });
  } catch {
    // Offline or unreachable backend: let local simulation fallback handle preview smoothly
    return { mode: 'simulation' };
  }

  const contentTypeHeader = response.headers.get('content-type') || '';
  if (!contentTypeHeader.includes('application/json')) {
    // Vite dev SPA fallback returns HTML instead of JSON when Cloudflare Functions aren't mounted
    return { mode: 'simulation' };
  }

  let data: Record<string, unknown>;
  try {
    data = (await response.json()) as Record<string, unknown>;
  } catch {
    return { mode: 'simulation' };
  }

  if (
    response.status === 404 ||
    response.status === 405 ||
    response.status === 501 ||
    (response.status === 503 && data.simulationFallback === true)
  ) {
    return { mode: 'simulation' };
  }

  if (!response.ok) {
    throw new Error(
      typeof data.error === 'string'
        ? data.error
        : 'Impossible d’obtenir l’URL signée pour l’envoi Cloud.'
    );
  }

  if (
    typeof data.uploadUrl !== 'string' ||
    typeof data.fileId !== 'string' ||
    !isSafeHttpUrl(data.uploadUrl)
  ) {
    throw new Error('Réponse invalide du serveur Cloud R2.');
  }

  return {
    mode: 'r2',
    uploadUrl: data.uploadUrl,
    fileId: data.fileId,
    expiresInSeconds:
      typeof data.expiresInSeconds === 'number' ? data.expiresInSeconds : 900,
  };
}

export function uploadBlobWithProgress(
  uploadUrl: string,
  blob: Blob,
  _contentType: string,
  onProgress: (loadedBytes: number, totalBytes: number) => void,
  signal?: AbortSignal
): Promise<void> {
  if (!isSafeHttpUrl(uploadUrl)) {
    return Promise.reject(new Error('URL de destination R2 invalide.'));
  }

  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', uploadUrl, true);

    const handleAbort = () => {
      xhr.abort();
      reject(new Error('Envoi Cloud annulé.'));
    };

    if (signal) {
      if (signal.aborted) {
        reject(new Error('Envoi Cloud annulé.'));
        return;
      }
      signal.addEventListener('abort', handleAbort, { once: true });
    }

    const cleanup = () => {
      if (signal) {
        signal.removeEventListener('abort', handleAbort);
      }
    };

    xhr.upload.onprogress = (event) => {
      const total = event.lengthComputable && event.total > 0 ? event.total : blob.size;
      onProgress(event.loaded, total);
    };

    xhr.onload = () => {
      cleanup();
      if (xhr.status >= 200 && xhr.status < 300) {
        onProgress(blob.size, blob.size);
        resolve();
      } else {
        reject(
          new Error(
            `Échec de l’envoi vers Cloudflare R2 (HTTP ${xhr.status}). Vérifiez la configuration CORS du bucket.`
          )
        );
      }
    };

    xhr.onerror = () => {
      cleanup();
      reject(
        new Error(
          'Erreur réseau lors de l’upload vers Cloudflare R2 (vérifiez votre connexion et les règles CORS R2).'
        )
      );
    };

    xhr.onabort = () => {
      cleanup();
      reject(new Error('Envoi Cloud annulé.'));
    };

    xhr.send(blob);
  });
}

export async function requestCloudDownloadUrl(params: {
  fileId: string;
  fileName: string;
}): Promise<CloudDownloadUrlResponse> {
  let response: Response;
  try {
    response = await fetch('/api/cloud', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'get-download-url',
        fileId: params.fileId,
        fileName: params.fileName,
      }),
    });
  } catch {
    return { mode: 'simulation' };
  }

  const contentTypeHeader = response.headers.get('content-type') || '';
  if (!contentTypeHeader.includes('application/json')) {
    return { mode: 'simulation' };
  }

  let data: Record<string, unknown>;
  try {
    data = (await response.json()) as Record<string, unknown>;
  } catch {
    return { mode: 'simulation' };
  }

  if (
    response.status === 404 &&
    typeof data.error !== 'string'
  ) {
    return { mode: 'simulation' };
  }

  if (
    response.status === 405 ||
    response.status === 501 ||
    (response.status === 503 && data.simulationFallback === true)
  ) {
    return { mode: 'simulation' };
  }

  if (!response.ok) {
    throw new Error(
      typeof data.error === 'string'
        ? data.error
        : 'Impossible de récupérer le lien de téléchargement R2.'
    );
  }

  if (typeof data.downloadUrl !== 'string' || !isSafeHttpUrl(data.downloadUrl)) {
    throw new Error('URL de téléchargement R2 invalide.');
  }

  return {
    mode: 'r2',
    downloadUrl: data.downloadUrl,
    fileId: typeof data.fileId === 'string' ? data.fileId : params.fileId,
    fileName: typeof data.fileName === 'string' ? data.fileName : params.fileName,
    size: typeof data.size === 'number' ? data.size : null,
    contentType:
      typeof data.contentType === 'string' ? data.contentType : 'application/octet-stream',
    expiresInSeconds:
      typeof data.expiresInSeconds === 'number' ? data.expiresInSeconds : 3600,
  };
}

export function downloadCloudBlobWithProgress(
  downloadUrl: string,
  expectedTotalBytes: number | null,
  onProgress: (loadedBytes: number, totalBytes: number) => void,
  signal?: AbortSignal
): Promise<{ buffer: ArrayBuffer; contentType: string }> {
  if (!isSafeHttpUrl(downloadUrl)) {
    return Promise.reject(new Error('URL de téléchargement R2 invalide.'));
  }

  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('GET', downloadUrl, true);
    xhr.responseType = 'arraybuffer';

    const handleAbort = () => {
      xhr.abort();
      reject(new Error('Téléchargement Cloud annulé.'));
    };

    if (signal) {
      if (signal.aborted) {
        reject(new Error('Téléchargement Cloud annulé.'));
        return;
      }
      signal.addEventListener('abort', handleAbort, { once: true });
    }

    const cleanup = () => {
      if (signal) {
        signal.removeEventListener('abort', handleAbort);
      }
    };

    xhr.onprogress = (event) => {
      const total =
        event.lengthComputable && event.total > 0
          ? event.total
          : expectedTotalBytes ?? event.loaded;
      onProgress(event.loaded, total);
    };

    xhr.onload = () => {
      cleanup();
      if (xhr.status >= 200 && xhr.status < 300 && xhr.response instanceof ArrayBuffer) {
        const len = xhr.response.byteLength;
        onProgress(len, expectedTotalBytes ?? len);
        resolve({
          buffer: xhr.response,
          contentType: xhr.getResponseHeader('content-type') || 'application/octet-stream',
        });
      } else {
        reject(
          new Error(`Échec du téléchargement depuis Cloudflare R2 (HTTP ${xhr.status}).`)
        );
      }
    };

    xhr.onerror = () => {
      cleanup();
      reject(
        new Error('Erreur réseau lors du téléchargement depuis Cloudflare R2.')
      );
    };

    xhr.onabort = () => {
      cleanup();
      reject(new Error('Téléchargement Cloud annulé.'));
    };

    xhr.send();
  });
}

export const CLOUD_STREAM_BROADCAST_CHANNEL = 'sharea-cloud-downloads';

export interface CloudStreamTicketInput {
  streamId: string;
  mode: 'r2' | 'simulation';
  downloadUrl?: string;
  encryptedBlob?: Blob;
  fileName: string;
  mimeType: string;
  originalSize: number | null;
  keyBase64Url: string | null;
}

export type CloudStreamEvent =
  | {
      type: 'CLOUD_STREAM_PROGRESS';
      streamId: string;
      loadedBytes: number;
      totalBytes: number;
    }
  | {
      type: 'CLOUD_STREAM_COMPLETE';
      streamId: string;
      bytesDecrypted: number;
      sha256: string;
    }
  | {
      type: 'CLOUD_STREAM_ERROR';
      streamId: string;
      message: string;
    };

async function waitForControllingServiceWorker(timeoutMs = 2500): Promise<ServiceWorker | null> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
    return null;
  }

  if (navigator.serviceWorker.controller) {
    return navigator.serviceWorker.controller;
  }

  try {
    await navigator.serviceWorker.register('/sw.js').catch(() => undefined);

    const readyPromise = navigator.serviceWorker.ready.then((reg) => {
      if (navigator.serviceWorker.controller) {
        return navigator.serviceWorker.controller;
      }
      if (!reg.active) return null;

      return new Promise<ServiceWorker | null>((resolve) => {
        const onControllerChange = () => {
          navigator.serviceWorker.removeEventListener('controllerchange', onControllerChange);
          resolve(navigator.serviceWorker.controller || reg.active);
        };
        navigator.serviceWorker.addEventListener('controllerchange', onControllerChange);
        window.setTimeout(() => {
          navigator.serviceWorker.removeEventListener('controllerchange', onControllerChange);
          resolve(navigator.serviceWorker.controller);
        }, 600);
      });
    });

    const timeoutPromise = new Promise<null>((resolve) => {
      window.setTimeout(() => resolve(null), timeoutMs);
    });

    return await Promise.race([readyPromise, timeoutPromise]);
  } catch {
    return null;
  }
}

export async function registerCloudStreamDownload(
  ticket: CloudStreamTicketInput
): Promise<{ streamUrl: string } | null> {
  const sw = await waitForControllingServiceWorker();
  if (!sw) return null;

  return new Promise((resolve) => {
    const channel = new MessageChannel();
    const timer = window.setTimeout(() => {
      resolve(null);
    }, 2000);

    channel.port1.onmessage = (event) => {
      window.clearTimeout(timer);
      const data = event.data as { ok?: boolean; streamUrl?: string } | undefined;
      if (data?.ok && typeof data.streamUrl === 'string') {
        resolve({ streamUrl: data.streamUrl });
      } else {
        resolve(null);
      }
    };

    try {
      sw.postMessage(
        {
          type: 'REGISTER_CLOUD_STREAM',
          payload: ticket,
        },
        [channel.port2]
      );
    } catch {
      window.clearTimeout(timer);
      resolve(null);
    }
  });
}

export function subscribeCloudStreamEvents(
  streamId: string,
  handlers: {
    onProgress?: (loadedBytes: number, totalBytes: number) => void;
    onComplete?: (bytesDecrypted: number, sha256: string) => void;
    onError?: (message: string) => void;
  }
): () => void {
  let finished = false;
  let lastProgressBytes = -1;

  const dispatch = (data: unknown) => {
    if (!data || typeof data !== 'object') return;
    const msg = data as Partial<CloudStreamEvent>;
    if (msg.streamId !== streamId) return;

    if (msg.type === 'CLOUD_STREAM_PROGRESS' && !finished) {
      const loaded = typeof msg.loadedBytes === 'number' ? msg.loadedBytes : 0;
      const total = typeof msg.totalBytes === 'number' ? msg.totalBytes : 0;
      if (loaded > lastProgressBytes) {
        lastProgressBytes = loaded;
        handlers.onProgress?.(loaded, total);
      }
    } else if (msg.type === 'CLOUD_STREAM_COMPLETE' && !finished) {
      finished = true;
      handlers.onComplete?.(
        typeof msg.bytesDecrypted === 'number' ? msg.bytesDecrypted : 0,
        typeof msg.sha256 === 'string' ? msg.sha256 : ''
      );
    } else if (msg.type === 'CLOUD_STREAM_ERROR' && !finished) {
      finished = true;
      handlers.onError?.(
        typeof msg.message === 'string'
          ? msg.message
          : 'Erreur lors du streaming Cloud.'
      );
    }
  };

  let bc: BroadcastChannel | null = null;
  if (typeof BroadcastChannel !== 'undefined') {
    try {
      bc = new BroadcastChannel(CLOUD_STREAM_BROADCAST_CHANNEL);
      bc.onmessage = (event) => dispatch(event.data);
    } catch {
      bc = null;
    }
  }

  const onSwMessage = (event: MessageEvent) => {
    dispatch(event.data);
  };

  if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
    navigator.serviceWorker.addEventListener('message', onSwMessage);
  }

  return () => {
    if (bc) {
      bc.close();
      bc = null;
    }
    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      navigator.serviceWorker.removeEventListener('message', onSwMessage);
    }
  };
}


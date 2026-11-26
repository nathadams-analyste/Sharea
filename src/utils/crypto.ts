/**
 * Client-side Web Crypto API (AES-GCM 256-bit) encryption utilities.
 * Keys never leave the client or transit to any HTTP server (kept exclusively in #key= URL fragment).
 */

export const AES_GCM_IV_LENGTH = 12; // 96-bit standard NIST IV for AES-GCM

function getSubtleCrypto(): SubtleCrypto {
  if (typeof globalThis.crypto === 'undefined' || !globalThis.crypto.subtle) {
    throw new Error('Web Crypto API (SubtleCrypto) indisponible dans ce navigateur.');
  }
  return globalThis.crypto.subtle;
}

export function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  const base64 =
    typeof btoa === 'function'
      ? btoa(binary)
      : Buffer.from(bytes).toString('base64');
  return base64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export function base64UrlToBytes(base64Url: string): Uint8Array {
  const normalized = base64Url.trim().replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (normalized.length % 4)) % 4;
  const padded = normalized + '='.repeat(padLen);

  if (typeof atob === 'function') {
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  }
  return new Uint8Array(Buffer.from(padded, 'base64'));
}

export async function generateEncryptionKey(): Promise<{
  key: CryptoKey;
  keyBase64Url: string;
}> {
  const subtle = getSubtleCrypto();
  const key = await subtle.generateKey(
    { name: 'AES-GCM', length: 256 },
    true,
    ['encrypt', 'decrypt']
  );
  const rawBuffer = await subtle.exportKey('raw', key);
  const keyBase64Url = bytesToBase64Url(new Uint8Array(rawBuffer));
  return { key, keyBase64Url };
}

export async function importEncryptionKey(keyBase64Url: string): Promise<CryptoKey> {
  const rawBytes = base64UrlToBytes(keyBase64Url);
  if (rawBytes.byteLength !== 32) {
    throw new Error('Clé AES-256 invalide (longueur attendue : 32 octets).');
  }
  const subtle = getSubtleCrypto();
  // Pass clean ArrayBuffer copy to satisfy strict BufferSource typing across TS targets
  const rawCopy = new Uint8Array(32);
  rawCopy.set(rawBytes);
  return subtle.importKey(
    'raw',
    rawCopy.buffer,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

/**
 * Encrypts a binary chunk with AES-GCM 256-bit and a fresh random 12-byte IV.
 * Output frame layout: [12-byte IV][ciphertext + 16-byte GCM authentication tag].
 */
export async function encryptChunk(
  plainBuffer: ArrayBuffer,
  key: CryptoKey
): Promise<ArrayBuffer> {
  const subtle = getSubtleCrypto();
  const iv = new Uint8Array(AES_GCM_IV_LENGTH);
  globalThis.crypto.getRandomValues(iv);

  const encrypted = await subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    plainBuffer
  );

  const encryptedBytes = new Uint8Array(encrypted);
  const framed = new Uint8Array(AES_GCM_IV_LENGTH + encryptedBytes.byteLength);
  framed.set(iv, 0);
  framed.set(encryptedBytes, AES_GCM_IV_LENGTH);
  return framed.buffer;
}

/**
 * Decrypts a framed chunk ([12-byte IV][ciphertext + GCM tag]) back to exact original bytes.
 */
export async function decryptChunk(
  framedBuffer: ArrayBuffer,
  key: CryptoKey
): Promise<ArrayBuffer> {
  if (framedBuffer.byteLength <= AES_GCM_IV_LENGTH) {
    throw new Error('Bloc chiffré invalide ou tronqué.');
  }
  const subtle = getSubtleCrypto();
  const framedView = new Uint8Array(framedBuffer);
  const iv = new Uint8Array(AES_GCM_IV_LENGTH);
  iv.set(framedView.subarray(0, AES_GCM_IV_LENGTH));

  const ciphertext = new Uint8Array(framedView.byteLength - AES_GCM_IV_LENGTH);
  ciphertext.set(framedView.subarray(AES_GCM_IV_LENGTH));

  return subtle.decrypt(
    { name: 'AES-GCM', iv },
    key,
    ciphertext.buffer
  );
}

export async function encryptText(plainText: string, key: CryptoKey): Promise<string> {
  const utf8 = new TextEncoder().encode(plainText);
  const copy = new Uint8Array(utf8.byteLength);
  copy.set(utf8);
  const framed = await encryptChunk(copy.buffer, key);
  return bytesToBase64Url(new Uint8Array(framed));
}

export async function decryptText(encodedCipher: string, key: CryptoKey): Promise<string> {
  const framedBytes = base64UrlToBytes(encodedCipher);
  const copy = new Uint8Array(framedBytes.byteLength);
  copy.set(framedBytes);
  const plainBuffer = await decryptChunk(copy.buffer, key);
  return new TextDecoder().decode(plainBuffer);
}

export function attachKeyToFragment(url: string, keyBase64Url: string): string {
  const withoutHash = url.split('#')[0];
  return `${withoutHash}#key=${keyBase64Url}`;
}

export function extractKeyFromHash(hashOrUrl: string): string | null {
  const trimmed = hashOrUrl.trim();
  if (!trimmed) return null;
  const hashPart = trimmed.includes('#') ? trimmed.slice(trimmed.indexOf('#') + 1) : trimmed;
  const match = hashPart.match(/(?:^|&)key=([A-Za-z0-9_-]{32,64})(?:&|$)/);
  return match && match[1] ? match[1] : null;
}

export const CLOUD_CRYPTO_CHUNK_SIZE = 1024 * 1024; // 1 MiB chunk framing for Cloud E2EE
const CLOUD_MAGIC = new Uint8Array([0x52, 0x44, 0x32, 0x35, 0x36, 0x01]); // "RD256" + v1

export function isEncryptedCloudContainer(buffer: ArrayBuffer): boolean {
  if (buffer.byteLength < CLOUD_MAGIC.byteLength) return false;
  const view = new Uint8Array(buffer, 0, CLOUD_MAGIC.byteLength);
  for (let i = 0; i < CLOUD_MAGIC.byteLength; i++) {
    if (view[i] !== CLOUD_MAGIC[i]) return false;
  }
  return true;
}

/**
 * Encrypts a Blob into an RD256 framed AES-GCM-256 container in 1 MiB chunks.
 * Preserves exact original binary data with zero compression or loss.
 */
export async function encryptBlobForCloud(
  blob: Blob,
  key: CryptoKey,
  onProgress?: (bytesProcessed: number, totalBytes: number) => void
): Promise<Blob> {
  const parts: BlobPart[] = [new Uint8Array(CLOUD_MAGIC)];
  const totalBytes = blob.size;

  if (totalBytes === 0) {
    const emptyBuf = new ArrayBuffer(0);
    const framed = new Uint8Array(await encryptChunk(emptyBuf, key));
    const lenBuf = new ArrayBuffer(4);
    new DataView(lenBuf).setUint32(0, framed.byteLength, false);
    parts.push(new Uint8Array(lenBuf), framed);
    onProgress?.(0, 0);
    return new Blob(parts, { type: 'application/octet-stream' });
  }

  let offset = 0;
  while (offset < totalBytes) {
    const end = Math.min(offset + CLOUD_CRYPTO_CHUNK_SIZE, totalBytes);
    const plainChunk = await blob.slice(offset, end).arrayBuffer();
    const framed = new Uint8Array(await encryptChunk(plainChunk, key));

    const lenBuf = new ArrayBuffer(4);
    new DataView(lenBuf).setUint32(0, framed.byteLength, false);
    parts.push(new Uint8Array(lenBuf), framed);

    offset = end;
    onProgress?.(offset, totalBytes);
  }

  return new Blob(parts, { type: 'application/octet-stream' });
}

/**
 * Decrypts an RD256 framed AES-GCM-256 container back into the exact original Blob.
 */
export async function decryptCloudBuffer(
  encryptedBuffer: ArrayBuffer,
  key: CryptoKey,
  mimeType = 'application/octet-stream'
): Promise<Blob> {
  if (!isEncryptedCloudContainer(encryptedBuffer)) {
    throw new Error('Format de conteneur chiffré RD256 non reconnu.');
  }

  const totalLen = encryptedBuffer.byteLength;
  const view = new DataView(encryptedBuffer);
  const bytes = new Uint8Array(encryptedBuffer);
  const plainParts: ArrayBuffer[] = [];

  let cursor = CLOUD_MAGIC.byteLength;
  while (cursor < totalLen) {
    if (cursor + 4 > totalLen) {
      throw new Error('Flux chiffré Cloud tronqué (en-tête de bloc invalide).');
    }
    const frameLength = view.getUint32(cursor, false);
    cursor += 4;

    if (frameLength <= AES_GCM_IV_LENGTH || cursor + frameLength > totalLen) {
      throw new Error('Flux chiffré Cloud corrompu ou incomplet.');
    }

    const frameCopy = new Uint8Array(frameLength);
    frameCopy.set(bytes.subarray(cursor, cursor + frameLength));
    cursor += frameLength;

    const plainChunk = await decryptChunk(frameCopy.buffer, key);
    plainParts.push(plainChunk);
  }

  return new Blob(plainParts, { type: mimeType || 'application/octet-stream' });
}


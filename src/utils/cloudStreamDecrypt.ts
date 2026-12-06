import { AES_GCM_IV_LENGTH, decryptChunk } from './crypto';

const RD256_MAGIC = new Uint8Array([0x52, 0x44, 0x32, 0x35, 0x36, 0x01]);

export interface Rd256StreamCallbacks {
  onEncryptedChunkRead?: (encryptedBytesTotal: number) => void;
  onPlainChunkDecrypted?: (plainChunk: Uint8Array, plainBytesTotal: number) => void;
}

function concatUint8Arrays(a: Uint8Array, b: Uint8Array): Uint8Array {
  if (a.byteLength === 0) return b;
  if (b.byteLength === 0) return a;
  const out = new Uint8Array(a.byteLength + b.byteLength);
  out.set(a, 0);
  out.set(b, a.byteLength);
  return out;
}

function sliceExactArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

/**
 * Creates a streaming TransformStream that incrementally parses and decrypts
 * RD256 AES-GCM-256 framed ciphertext without buffering the full file in RAM.
 */
export function createRd256DecryptTransformStream(
  key: CryptoKey,
  callbacks?: Rd256StreamCallbacks
): TransformStream<Uint8Array, Uint8Array> {
  let stage: 'magic' | 'length' | 'frame' = 'magic';
  let expectedFrameLength = 0;
  let pending: Uint8Array = new Uint8Array(0);
  let encryptedBytesRead = 0;
  let plainBytesDecrypted = 0;

  return new TransformStream<Uint8Array, Uint8Array>({
    async transform(chunk, controller) {
      if (!chunk || chunk.byteLength === 0) return;

      encryptedBytesRead += chunk.byteLength;
      callbacks?.onEncryptedChunkRead?.(encryptedBytesRead);

      pending = concatUint8Arrays(pending, chunk);

      while (true) {
        if (stage === 'magic') {
          if (pending.byteLength < RD256_MAGIC.byteLength) {
            return;
          }
          for (let i = 0; i < RD256_MAGIC.byteLength; i++) {
            if (pending[i] !== RD256_MAGIC[i]) {
              throw new Error('Format de conteneur chiffré RD256 non reconnu.');
            }
          }
          pending = pending.subarray(RD256_MAGIC.byteLength);
          stage = 'length';
          continue;
        }

        if (stage === 'length') {
          if (pending.byteLength < 4) {
            return;
          }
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
          if (pending.byteLength < expectedFrameLength) {
            return;
          }
          const frameBytes = pending.subarray(0, expectedFrameLength);
          pending = pending.subarray(expectedFrameLength);

          const plainBuffer = await decryptChunk(sliceExactArrayBuffer(frameBytes), key);
          const plainBytes = new Uint8Array(plainBuffer);
          plainBytesDecrypted += plainBytes.byteLength;
          callbacks?.onPlainChunkDecrypted?.(plainBytes, plainBytesDecrypted);

          controller.enqueue(plainBytes);
          stage = 'length';
          expectedFrameLength = 0;
        }
      }
    },

    flush() {
      if (stage === 'magic' && pending.byteLength > 0) {
        throw new Error('Flux chiffré Cloud tronqué (en-tête RD256 incomplet).');
      }
      if (stage === 'length' && pending.byteLength > 0) {
        throw new Error('Flux chiffré Cloud tronqué (en-tête de bloc incomplet).');
      }
      if (stage === 'frame') {
        throw new Error('Flux chiffré Cloud tronqué (bloc AES-GCM incomplet).');
      }
    },
  });
}

export function buildAttachmentDisposition(fileName: string): string {
  const cleanName = (fileName || 'sharea-file').replace(/[\r\n"/\\]/g, '_').trim() || 'sharea-file';
  const asciiFallback = cleanName.replace(/[^\x20-\x7E]/g, '_') || 'sharea-file';
  const encoded = encodeURIComponent(cleanName);
  return `attachment; filename="${asciiFallback}"; filename*=UTF-8''${encoded}`;
}

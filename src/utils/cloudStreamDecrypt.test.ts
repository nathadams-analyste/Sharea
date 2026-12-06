import test from 'node:test';
import assert from 'node:assert/strict';
import { encryptBlobForCloud, generateEncryptionKey } from './crypto';
import {
  buildAttachmentDisposition,
  createRd256DecryptTransformStream,
} from './cloudStreamDecrypt';

test('createRd256DecryptTransformStream decrypts multi-chunk RD256 stream split across tiny arbitrary boundaries', async () => {
  const { key } = await generateEncryptionKey();
  // Create > 1 MiB payload (1.25 MiB) so multiple RD256 frames are produced
  const original = new Uint8Array(1024 * 1024 + 262_144);
  for (let i = 0; i < original.byteLength; i++) {
    original[i] = (i * 131 + 17) & 0xff;
  }

  const encryptedBlob = await encryptBlobForCloud(
    new Blob([original], { type: 'application/octet-stream' }),
    key
  );
  const encryptedBytes = new Uint8Array(await encryptedBlob.arrayBuffer());

  // Feed stream in awkward chunk sizes (7 bytes, 13 bytes, 4093 bytes, 16384 bytes...)
  const awkwardSizes = [7, 13, 3, 4093, 19, 16384, 65521];
  let cursor = 0;
  let sizeIdx = 0;

  const sourceStream = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (cursor >= encryptedBytes.byteLength) {
        controller.close();
        return;
      }
      const step = awkwardSizes[sizeIdx % awkwardSizes.length];
      sizeIdx += 1;
      const end = Math.min(cursor + step, encryptedBytes.byteLength);
      controller.enqueue(encryptedBytes.subarray(cursor, end));
      cursor = end;
    },
  });

  let lastPlainProgress = 0;
  const decryptedStream = sourceStream.pipeThrough(
    createRd256DecryptTransformStream(key, {
      onPlainChunkDecrypted: (_chunk, total) => {
        lastPlainProgress = total;
      },
    })
  );

  const reader = decryptedStream.getReader();
  const outChunks: Uint8Array[] = [];
  let totalOut = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    outChunks.push(value);
    totalOut += value.byteLength;
  }

  assert.equal(totalOut, original.byteLength);
  assert.equal(lastPlainProgress, original.byteLength);

  const reassembled = new Uint8Array(totalOut);
  let writeOffset = 0;
  for (const part of outChunks) {
    reassembled.set(part, writeOffset);
    writeOffset += part.byteLength;
  }
  assert.deepEqual(reassembled, original);
});

test('createRd256DecryptTransformStream decrypts empty RD256 file cleanly', async () => {
  const { key } = await generateEncryptionKey();
  const encryptedBlob = await encryptBlobForCloud(new Blob([]), key);
  const decryptedStream = encryptedBlob.stream().pipeThrough(createRd256DecryptTransformStream(key));
  const buffer = await new Response(decryptedStream).arrayBuffer();
  assert.equal(buffer.byteLength, 0);
});

test('buildAttachmentDisposition safely encodes UTF-8 filenames', () => {
  const header = buildAttachmentDisposition('Vidéo Été "4K".mov');
  assert.ok(header.startsWith('attachment; filename='));
  assert.ok(header.includes("filename*=UTF-8''"));
  assert.ok(!header.includes('\n'));
});

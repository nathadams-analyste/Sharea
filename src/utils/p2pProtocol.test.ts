import test from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import {
  assembleOriginalBlob,
  buildDemoCloudLink,
  createChunkRanges,
  decodeControlMessage,
  isControlMessage,
  sendControlMessage,
  shouldShowMobileP2PWarning,
  summarizeProofingReviews,
  toArrayBuffer,
} from './p2pProtocol';
import { CHUNK_SIZE } from './transferRules';
import { createUncompressedZip } from './zipBundler';

test('createChunkRanges splits binary files into exact 64 Ko chunks', () => {
  const fileSize = CHUNK_SIZE * 2 + 1234;
  const ranges = createChunkRanges(fileSize);
  assert.equal(ranges.length, 3);
  assert.deepEqual(ranges[0], { offset: 0, end: 65536 });
  assert.deepEqual(ranges[1], { offset: 65536, end: 131072 });
  assert.deepEqual(ranges[2], { offset: 131072, end: 132306 });
  assert.deepEqual(createChunkRanges(0), []);
});

test('isControlMessage distinguishes meta/eof/PIN/text/proofing messages from binary frames', () => {
  assert.equal(
    isControlMessage({ type: 'meta', name: 'IMG_1.HEIC', size: 1024, mimeType: 'image/heic' }),
    true
  );
  assert.equal(isControlMessage({ type: 'eof', batchSha256: 'def' }), true);
  assert.equal(isControlMessage({ type: 'receiver-hello', receiverOs: 'android' }), true);
  assert.equal(isControlMessage({ type: 'pin-verify', pin: '4829' }), true);
  assert.equal(isControlMessage({ type: 'text-payload', text: 'hello', sha256: 'abc', byteLength: 5 }), true);
  assert.equal(
    isControlMessage({
      type: 'proofing-update',
      reviews: [{ fileIndex: 0, fileName: 'A.JPG', approved: true, comment: 'Top' }],
    }),
    true
  );
  assert.equal(isControlMessage({ type: 'download-confirmed' }), true);
  assert.equal(isControlMessage(new ArrayBuffer(64)), false);
  assert.equal(isControlMessage(new Uint8Array([1, 2, 3])), false);
  assert.equal(isControlMessage(null), false);
});

test('summarizeProofingReviews counts approved files and builds sender notification label', () => {
  const empty = summarizeProofingReviews([{ fileIndex: 0, fileName: 'A.JPG', approved: false, comment: '' }]);
  assert.equal(empty.notificationLabel, null);

  const two = summarizeProofingReviews([
    { fileIndex: 0, fileName: 'A.JPG', approved: true, comment: 'Parfait' },
    { fileIndex: 1, fileName: 'B.MOV', approved: true, comment: '' },
  ]);
  assert.equal(two.approvedCount, 2);
  assert.equal(two.commentCount, 1);
  assert.equal(two.notificationLabel, 'Le destinataire a validé 2 fichiers');
});

test('toArrayBuffer and assembleOriginalBlob preserve raw bytes bit-for-bit', async () => {
  const originalBytes = new Uint8Array([0x00, 0x01, 0x45, 0x78, 0x69, 0x66, 0xff, 0xd8]);
  const chunk1 = toArrayBuffer(originalBytes.slice(0, 4));
  const chunk2 = toArrayBuffer(originalBytes.slice(4));
  assert.ok(chunk1 && chunk2);

  const blob = assembleOriginalBlob([chunk1, chunk2], 'image/heic');
  assert.equal(blob.type, 'image/heic');
  assert.equal(blob.size, originalBytes.byteLength);

  const reassembled = new Uint8Array(await blob.arrayBuffer());
  assert.deepEqual(Array.from(reassembled), Array.from(originalBytes));
});

test('createUncompressedZip bundles multiple files with 0% STORE compression', async () => {
  const bytesA = new Uint8Array([10, 20, 30, 40, 50]);
  const bytesB = new Uint8Array([99, 88, 77]);

  const { blob, filename } = await createUncompressedZip([
    { name: 'PHOTO.HEIC', blob: new Blob([bytesA], { type: 'image/heic' }) },
    { name: 'VIDEO.MOV', blob: new Blob([bytesB], { type: 'video/quicktime' }) },
  ]);

  assert.equal(filename, 'Sharea_Transfer.zip');
  const loaded = await JSZip.loadAsync(await blob.arrayBuffer());
  const extractedA = await loaded.file('PHOTO.HEIC')?.async('uint8array');
  const extractedB = await loaded.file('VIDEO.MOV')?.async('uint8array');

  assert.deepEqual(Array.from(extractedA ?? []), Array.from(bytesA));
  assert.deepEqual(Array.from(extractedB ?? []), Array.from(bytesB));
});

test('buildDemoCloudLink generates a 24h demo link with expiry and #key URL fragment', () => {
  const now = Date.UTC(2026, 10, 25, 10, 0, 0);
  const record = buildDemoCloudLink(
    'https://sharea.app',
    [{ name: 'A.MOV', size: 1024 }],
    now,
    'files',
    undefined,
    { encryptionKey: 'mockAes256KeyBase64UrlValueHere12345' }
  );
  assert.ok(record.url.startsWith('https://sharea.app/?cloud='));
  assert.ok(record.url.includes('#key=mockAes256KeyBase64UrlValueHere12345'));
  assert.equal(record.encrypted, true);
  assert.equal(record.totalBytes, 1024);
  assert.equal(record.fileCount, 1);
  assert.equal(record.expiresAtIso, '2026-11-26T10:00:00.000Z');
});

test('sendControlMessage and decodeControlMessage roundtrip meta and eof JSON payloads', () => {
  const sent: unknown[] = [];
  const rawConn = {
    open: true,
    serialization: 'raw',
    send(data: unknown) {
      sent.push(data);
    },
  };

  sendControlMessage(rawConn, {
    type: 'meta',
    name: 'CLIP.MOV',
    size: 204800,
    mimeType: 'video/quicktime',
  });
  sendControlMessage(rawConn, {
    type: 'eof',
    batchSha256: 'abc123',
  });

  assert.equal(typeof sent[0], 'string');
  assert.deepEqual(decodeControlMessage(sent[0]), {
    type: 'meta',
    name: 'CLIP.MOV',
    size: 204800,
    mimeType: 'video/quicktime',
  });
  assert.deepEqual(decodeControlMessage(sent[1]), {
    type: 'eof',
    batchSha256: 'abc123',
  });
  assert.equal(decodeControlMessage(new ArrayBuffer(16)), null);
});

test('shouldShowMobileP2PWarning stays hidden at 0 bytes or 0% and shows only above 0% on mobile', () => {
  assert.equal(
    shouldShowMobileP2PWarning({
      isMobile: true,
      status: 'receiving',
      bytesTransferred: 0,
      totalBytes: 100000,
    }),
    false
  );
  assert.equal(
    shouldShowMobileP2PWarning({
      isMobile: true,
      status: 'receiving',
      bytesTransferred: 65536,
      totalBytes: 100_000_000, // rounds to 0%
    }),
    false
  );
  assert.equal(
    shouldShowMobileP2PWarning({
      isMobile: true,
      status: 'connected',
      bytesTransferred: 65536,
      totalBytes: 100000,
    }),
    false
  );
  assert.equal(
    shouldShowMobileP2PWarning({
      isMobile: false,
      status: 'receiving',
      bytesTransferred: 65536,
      totalBytes: 100000,
    }),
    false
  );
  assert.equal(
    shouldShowMobileP2PWarning({
      isMobile: true,
      status: 'receiving',
      bytesTransferred: 65536,
      totalBytes: 100000,
    }),
    true
  );
  assert.equal(
    shouldShowMobileP2PWarning({
      isMobile: true,
      status: 'sending',
      bytesTransferred: 65536,
      totalBytes: 100000,
    }),
    true
  );
});

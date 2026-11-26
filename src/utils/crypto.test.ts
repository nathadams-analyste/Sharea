import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AES_GCM_IV_LENGTH,
  attachKeyToFragment,
  decryptChunk,
  decryptText,
  encryptChunk,
  encryptText,
  extractKeyFromHash,
  generateEncryptionKey,
  importEncryptionKey,
} from './crypto';

test('AES-GCM 256-bit encryptChunk and decryptChunk restore binary data bit-for-bit', async () => {
  const { key, keyBase64Url } = await generateEncryptionKey();
  const reimported = await importEncryptionKey(keyBase64Url);

  const original = new Uint8Array(1024);
  for (let i = 0; i < original.length; i++) {
    original[i] = (i * 31 + 7) % 256;
  }

  const encrypted = await encryptChunk(original.buffer, key);
  // 12-byte IV + 16-byte GCM auth tag + 1024-byte payload
  assert.equal(encrypted.byteLength, AES_GCM_IV_LENGTH + original.byteLength + 16);

  // Ciphertext must differ from plaintext
  const encryptedBytes = new Uint8Array(encrypted).slice(AES_GCM_IV_LENGTH);
  assert.notDeepEqual(encryptedBytes.slice(0, 64), original.slice(0, 64));

  const decrypted = await decryptChunk(encrypted, reimported);
  assert.deepEqual(new Uint8Array(decrypted), original);
});

test('encryptChunk generates unique 12-byte random IVs per invocation', async () => {
  const { key } = await generateEncryptionKey();
  const sample = new TextEncoder().encode('RawDrop-Zero-Compression-Media').buffer;

  const first = new Uint8Array(await encryptChunk(sample, key));
  const second = new Uint8Array(await encryptChunk(sample, key));

  assert.notDeepEqual(first.slice(0, AES_GCM_IV_LENGTH), second.slice(0, AES_GCM_IV_LENGTH));
});

test('decryptChunk rejects tampered ciphertext or wrong AES-256 key', async () => {
  const { key } = await generateEncryptionKey();
  const { key: wrongKey } = await generateEncryptionKey();
  const sample = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]).buffer;

  const encrypted = await encryptChunk(sample, key);
  await assert.rejects(() => decryptChunk(encrypted, wrongKey));

  const tampered = new Uint8Array(encrypted);
  tampered[AES_GCM_IV_LENGTH] ^= 0xff;
  await assert.rejects(() => decryptChunk(tampered.buffer, key));
});

test('encryptText and decryptText roundtrip UTF-8 strings accurately', async () => {
  const { key, keyBase64Url } = await generateEncryptionKey();
  const reimported = await importEncryptionKey(keyBase64Url);
  const message = 'Photos RAW prêtes — 0 % compression 🔐';

  const cipherText = await encryptText(message, key);
  const plainText = await decryptText(cipherText, reimported);
  assert.equal(plainText, message);
});

test('attachKeyToFragment and extractKeyFromHash handle #key= URL fragments cleanly', async () => {
  const { keyBase64Url } = await generateEncryptionKey();
  const url = attachKeyToFragment('https://rawdrop.app/?cloud=abcd1234', keyBase64Url);

  assert.ok(url.includes(`#key=${keyBase64Url}`));
  assert.equal(extractKeyFromHash(url), keyBase64Url);
  assert.equal(extractKeyFromHash(`#key=${keyBase64Url}`), keyBase64Url);
  assert.equal(extractKeyFromHash('https://rawdrop.app/?id=A7K9P2'), null);
});

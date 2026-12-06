import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CHUNK_SIZE,
  ChainSha256,
  GB,
  MB,
  P2P_BUFFERED_HIGH_WATER,
  P2P_BUFFERED_LOW_THRESHOLD,
  buildShareUrl,
  computeProgressMetrics,
  computeSha256Hex,
  detectDeviceOS,
  extractCodeFromInput,
  formatBytes,
  formatEtaDuration,
  formatShortHash,
  generatePinCode,
  generateShortCode,
  getDeviceLabel,
  getFileExtension,
  isValidPeerCode,
  isValidPinCode,
  toPeerId,
  validateFileBatch,
  validateModeSwitch,
} from './transferRules';

test('CHUNK_SIZE is strictly 64 Ko (65536 octets)', () => {
  assert.equal(CHUNK_SIZE, 65536);
});

test('detectDeviceOS accurately identifies iPhone, Android, Mac, and Windows', () => {
  assert.equal(detectDeviceOS('Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X)'), 'iphone');
  assert.equal(detectDeviceOS('Mozilla/5.0 (Linux; Android 14; Pixel 8)'), 'android');
  assert.equal(detectDeviceOS('Mozilla/5.0 (Macintosh; Intel Mac OS X 14_4)'), 'mac');
  assert.equal(detectDeviceOS('Mozilla/5.0 (Windows NT 10.0; Win64; x64)'), 'windows');
  assert.equal(getDeviceLabel('iphone'), 'iPhone');
  assert.equal(getDeviceLabel('windows'), 'PC');
});

test('generatePinCode creates valid 4-digit numeric PINs', () => {
  for (let i = 0; i < 20; i++) {
    const pin = generatePinCode();
    assert.equal(pin.length, 4);
    assert.equal(isValidPinCode(pin), true);
  }
  assert.equal(isValidPinCode('123'), false);
  assert.equal(isValidPinCode('12ab'), false);
});

test('ChainSha256 and computeSha256Hex produce identical deterministic hashes for identical chunks', async () => {
  const part1 = new Uint8Array([1, 2, 3, 4]).buffer;
  const part2 = new Uint8Array([5, 6, 7, 8]).buffer;

  const senderChain = new ChainSha256();
  await senderChain.update(part1);
  await senderChain.update(part2);
  const senderDigest = await senderChain.digestHex();

  const receiverChain = new ChainSha256();
  await receiverChain.update(part1);
  await receiverChain.update(part2);
  const receiverDigest = await receiverChain.digestHex();

  assert.equal(senderDigest.length, 64);
  assert.equal(senderDigest, receiverDigest);
  assert.ok(formatShortHash(senderDigest).includes('…'));

  const singleHash = await computeSha256Hex(part1);
  assert.equal(singleHash.length, 64);
});

test('formatBytes formats octets, Ko, Mo, and Go accurately', () => {
  assert.equal(formatBytes(0), '0 octet');
  assert.equal(formatBytes(512), '512 octets');
  assert.equal(formatBytes(1024), '1.0 Ko');
  assert.equal(formatBytes(25 * MB), '25.00 Mo');
  assert.equal(formatBytes(3.5 * GB), '3.50 Go');
});

test('getFileExtension preserves uppercase extension without altering original filename', () => {
  assert.equal(getFileExtension('IMG_4021.HEIC'), 'HEIC');
  assert.equal(getFileExtension('cinema_clip.mov'), 'MOV');
  assert.equal(getFileExtension('photo_raw.dng'), 'DNG');
  assert.equal(getFileExtension('no_extension'), 'RAW');
});

test('generateShortCode produces valid 6-character alphanumeric codes', () => {
  for (let i = 0; i < 20; i++) {
    const code = generateShortCode();
    assert.equal(code.length, 6);
    assert.equal(isValidPeerCode(code), true);
  }
});

test('extractCodeFromInput handles raw codes, lowercase, and full share URLs', () => {
  assert.equal(extractCodeFromInput(' a7k9p2 '), 'A7K9P2');
  assert.equal(extractCodeFromInput('https://sharea.app/?id=x9m4q2'), 'X9M4Q2');
  assert.equal(extractCodeFromInput('http://localhost:3000/?tab=receive&id=B3N7W8'), 'B3N7W8');
  assert.equal(toPeerId('a7k9p2'), 'sharea-A7K9P2');
  assert.equal(buildShareUrl('https://sharea.app/', 'a7k9p2'), 'https://sharea.app/?id=A7K9P2');
});

test('validateFileBatch enforces 5 Go limit in P2P mode and triggers mobile warning above 3 Go', () => {
  const existing = [{ name: 'clip1.mov', size: 2.5 * GB }];

  const okWithWarning = validateFileBatch(existing, [{ name: 'clip2.mov', size: 1 * GB }], 'p2p');
  assert.equal(okWithWarning.accepted, true);
  assert.equal(okWithWarning.error, null);
  assert.equal(okWithWarning.mobileWarning, true);

  const overP2P = validateFileBatch(existing, [{ name: 'clip3.mov', size: 3 * GB }], 'p2p');
  assert.equal(overP2P.accepted, false);
  assert.ok(overP2P.error && overP2P.error.includes('5 Go'));
});

test('validateFileBatch enforces strict 2 Go limit in Cloud 24h mode', () => {
  const existing = [{ name: 'raw_set.dng', size: 1.5 * GB }];
  const okCloud = validateFileBatch(existing, [{ name: 'extra.heic', size: 0.4 * GB }], 'cloud');
  assert.equal(okCloud.accepted, true);
  assert.equal(okCloud.mobileWarning, false);

  const overCloud = validateFileBatch(existing, [{ name: 'video.mp4', size: 0.6 * GB }], 'cloud');
  assert.equal(overCloud.accepted, false);
  assert.ok(overCloud.error && overCloud.error.includes('2 Go'));
});

test('validateModeSwitch blocks switching to Cloud 24h when existing selection exceeds 2 Go', () => {
  const files = [{ name: 'prores.mov', size: 2.4 * GB }];
  const res = validateModeSwitch(files, 'cloud');
  assert.equal(res.allowed, false);
  assert.ok(res.error && res.error.includes('2 Go'));

  const backToP2P = validateModeSwitch(files, 'p2p');
  assert.equal(backToP2P.allowed, true);
  assert.equal(backToP2P.mobileWarning, false);
});

test('P2P DataChannel buffer thresholds match 256 Ko low threshold and 1 Mo ceiling', () => {
  assert.equal(P2P_BUFFERED_LOW_THRESHOLD, 256 * 1024);
  assert.equal(P2P_BUFFERED_HIGH_WATER, 1024 * 1024);
});

test('computeProgressMetrics calculates percentage, transfer speed, and ETA', () => {
  const metrics = computeProgressMetrics(50 * MB, 100 * MB, 2000);
  assert.equal(metrics.percent, 50);
  assert.equal(metrics.formattedTransferred, '50.00 Mo');
  assert.equal(metrics.formattedTotal, '100.00 Mo');
  assert.equal(metrics.speedLabel, '25.0 Mo/s');
  assert.equal(metrics.etaSeconds, 2);
  assert.equal(metrics.etaLabel, '~2 s');

  assert.equal(formatEtaDuration(null), '—');
  assert.equal(formatEtaDuration(125), '~2 min 5 s');
  assert.equal(formatEtaDuration(3660), '~1 h 1 min');
});

test('ChainSha256 cloneState and restoreState resume deterministic hashing from checkpoint', async () => {
  const part1 = new Uint8Array([10, 20, 30, 40]).buffer;
  const part2 = new Uint8Array([50, 60, 70, 80]).buffer;
  const part3 = new Uint8Array([90, 100]).buffer;

  const fullChain = new ChainSha256();
  await fullChain.update(part1);
  const checkpoint = fullChain.cloneState();
  await fullChain.update(part2);
  await fullChain.update(part3);
  const expectedDigest = await fullChain.digestHex();

  const resumedChain = new ChainSha256();
  resumedChain.restoreState(checkpoint);
  await resumedChain.update(part2);
  await resumedChain.update(part3);
  assert.equal(await resumedChain.digestHex(), expectedDigest);
});


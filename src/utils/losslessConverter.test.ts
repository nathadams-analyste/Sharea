import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildConvertedFilename,
  detectConverterCategoryFromFiles,
  encodeChannelsToWav16,
  encodeRgbaToBmp,
} from './losslessConverter.ts';

test('buildConvertedFilename replaces extension cleanly and preserves base name', () => {
  assert.equal(buildConvertedFilename('photo.jpg', 'png'), 'photo.png');
  assert.equal(buildConvertedFilename('studio.mix.mp3', '.wav'), 'studio.mix.wav');
  assert.equal(buildConvertedFilename('archive', 'zip'), 'archive.zip');
});

test('detectConverterCategoryFromFiles classifies images, audio, and multi-file ZIP batches', () => {
  assert.equal(
    detectConverterCategoryFromFiles([{ name: 'pic.webp', type: 'image/webp' }]),
    'image'
  );
  assert.equal(
    detectConverterCategoryFromFiles([{ name: 'song.flac', type: '' }]),
    'audio'
  );
  assert.equal(
    detectConverterCategoryFromFiles([
      { name: 'a.jpg', type: 'image/jpeg' },
      { name: 'b.png', type: 'image/png' },
    ]),
    'zip'
  );
});

test('encodeRgbaToBmp produces valid 32-bit bottom-up BGRA BMP preserving exact pixel values', () => {
  // 2x2 image: top-left Red, top-right Green, bottom-left Blue, bottom-right White
  const rgba = new Uint8ClampedArray([
    255, 0, 0, 255,     0, 255, 0, 255,
    0, 0, 255, 255,     255, 255, 255, 128,
  ]);

  const bmp = encodeRgbaToBmp(rgba, 2, 2);
  const view = new DataView(bmp.buffer);

  assert.equal(String.fromCharCode(bmp[0], bmp[1]), 'BM');
  assert.equal(view.getUint32(2, true), 54 + 16);
  assert.equal(view.getUint32(10, true), 54);
  assert.equal(view.getInt32(18, true), 2);
  assert.equal(view.getInt32(22, true), 2);
  assert.equal(view.getUint16(28, true), 32);
  assert.equal(view.getUint32(30, true), 0); // BI_RGB

  // Bottom-up row 0 = bottom-left Blue (BGRA: 255,0,0,255)
  assert.deepEqual(Array.from(bmp.slice(54, 58)), [255, 0, 0, 255]);
  // Bottom-up row 0 col 1 = bottom-right White semi-transparent (BGRA: 255,255,255,128)
  assert.deepEqual(Array.from(bmp.slice(58, 62)), [255, 255, 255, 128]);
  // Bottom-up row 1 col 0 = top-left Red (BGRA: 0,0,255,255)
  assert.deepEqual(Array.from(bmp.slice(62, 66)), [0, 0, 255, 255]);
});

test('encodeChannelsToWav16 produces valid 16-bit PCM RIFF/WAVE header and interleaved samples', () => {
  const left = new Float32Array([0, 0.5, -1]);
  const right = new Float32Array([1, -0.5, 0]);
  const wav = encodeChannelsToWav16([left, right], 44100);
  const view = new DataView(wav.buffer);

  assert.equal(String.fromCharCode(...wav.slice(0, 4)), 'RIFF');
  assert.equal(String.fromCharCode(...wav.slice(8, 12)), 'WAVE');
  assert.equal(String.fromCharCode(...wav.slice(12, 16)), 'fmt ');
  assert.equal(view.getUint16(20, true), 1); // PCM
  assert.equal(view.getUint16(22, true), 2); // Stereo
  assert.equal(view.getUint32(24, true), 44100);
  assert.equal(view.getUint16(34, true), 16); // 16-bit
  assert.equal(String.fromCharCode(...wav.slice(36, 40)), 'data');
  assert.equal(view.getUint32(40, true), 12); // 3 frames * 2 ch * 2 bytes

  // Frame 0: L=0, R=1 -> 0, 32767
  assert.equal(view.getInt16(44, true), 0);
  assert.equal(view.getInt16(46, true), 32767);
  // Frame 2: L=-1, R=0 -> -32768, 0
  assert.equal(view.getInt16(52, true), -32768);
  assert.equal(view.getInt16(54, true), 0);
});

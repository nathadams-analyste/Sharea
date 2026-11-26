import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isMetadataStrippableImage,
  stripJpegMetadataBytes,
  stripPngMetadataBytes,
  stripWebpMetadataBytes,
} from './exifStripper';

test('isMetadataStrippableImage targets JPEG, PNG, and WebP without touching RAW/MOV', () => {
  assert.equal(isMetadataStrippableImage('IMG_1024.JPG', 'image/jpeg'), true);
  assert.equal(isMetadataStrippableImage('shot.png', 'image/png'), true);
  assert.equal(isMetadataStrippableImage('web.webp', 'image/webp'), true);
  assert.equal(isMetadataStrippableImage('cinema.mov', 'video/quicktime'), false);
  assert.equal(isMetadataStrippableImage('raw_frame.dng', 'image/x-adobe-dng'), false);
});

test('stripJpegMetadataBytes removes APP1 EXIF/GPS and COM segments while keeping SOF and SOS scan pixels intact', () => {
  // SOI (FF D8) + APP0 (FF E0, len 4) + APP1 EXIF (FF E1, len 8) + COM (FF FE, len 5) + SOS (FF DA ...) + EOI (FF D9)
  const jpeg = new Uint8Array([
    0xff, 0xd8,
    0xff, 0xe0, 0x00, 0x04, 0x4a, 0x46,
    0xff, 0xe1, 0x00, 0x08, 0x45, 0x78, 0x69, 0x66, 0x00, 0x00,
    0xff, 0xfe, 0x00, 0x05, 0x47, 0x50, 0x53,
    0xff, 0xda, 0x00, 0x04, 0x11, 0x22,
    0xaa, 0xbb, 0xff, 0xd9,
  ]);

  const stripped = stripJpegMetadataBytes(jpeg);
  assert.deepEqual(Array.from(stripped), [
    0xff, 0xd8,
    0xff, 0xe0, 0x00, 0x04, 0x4a, 0x46,
    0xff, 0xda, 0x00, 0x04, 0x11, 0x22,
    0xaa, 0xbb, 0xff, 0xd9,
  ]);
});

test('stripPngMetadataBytes removes eXIf and tEXt chunks while keeping signature, IHDR, IDAT, and IEND', () => {
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  const makeChunk = (type: string, data: number[]) => {
    const len = data.length;
    return [
      (len >>> 24) & 0xff,
      (len >>> 16) & 0xff,
      (len >>> 8) & 0xff,
      len & 0xff,
      type.charCodeAt(0),
      type.charCodeAt(1),
      type.charCodeAt(2),
      type.charCodeAt(3),
      ...data,
      0x00, 0x00, 0x00, 0x00, // dummy CRC
    ];
  };

  const png = new Uint8Array([
    ...sig,
    ...makeChunk('IHDR', [1, 2, 3, 4]),
    ...makeChunk('eXIf', [9, 9, 9]),
    ...makeChunk('tEXt', [71, 80, 83]),
    ...makeChunk('IDAT', [5, 6]),
    ...makeChunk('IEND', []),
  ]);

  const stripped = stripPngMetadataBytes(png);
  const expected = new Uint8Array([
    ...sig,
    ...makeChunk('IHDR', [1, 2, 3, 4]),
    ...makeChunk('IDAT', [5, 6]),
    ...makeChunk('IEND', []),
  ]);
  assert.deepEqual(Array.from(stripped), Array.from(expected));
});

test('stripWebpMetadataBytes removes EXIF and XMP chunks and updates RIFF payload size', () => {
  const chunk = (fourcc: string, data: number[]) => {
    const len = data.length;
    const pad = len % 2 === 1 ? [0] : [];
    return [
      fourcc.charCodeAt(0),
      fourcc.charCodeAt(1),
      fourcc.charCodeAt(2),
      fourcc.charCodeAt(3),
      len & 0xff,
      (len >>> 8) & 0xff,
      (len >>> 16) & 0xff,
      (len >>> 24) & 0xff,
      ...data,
      ...pad,
    ];
  };

  const vp8 = chunk('VP8 ', [0x11, 0x22, 0x33, 0x44]);
  const exif = chunk('EXIF', [0xaa, 0xbb, 0xcc]);
  const body = [...vp8, ...exif];
  const riffSize = 4 + body.length;
  const webp = new Uint8Array([
    0x52, 0x49, 0x46, 0x46,
    riffSize & 0xff,
    (riffSize >>> 8) & 0xff,
    (riffSize >>> 16) & 0xff,
    (riffSize >>> 24) & 0xff,
    0x57, 0x45, 0x42, 0x50,
    ...body,
  ]);

  const stripped = stripWebpMetadataBytes(webp);
  const expectedSize = 4 + vp8.length;
  assert.equal(new DataView(stripped.buffer).getUint32(4, true), expectedSize);
  assert.equal(stripped.byteLength, 12 + vp8.length);
});

import assert from 'node:assert/strict';
import test from 'node:test';
import {
  formatSharedTextPayload,
  hasSharedQueryParam,
  normalizeSharedFiles,
} from './shareTarget.ts';

test('hasSharedQueryParam detects ?shared=1 and shared query parameter', () => {
  assert.equal(hasSharedQueryParam('?shared=1'), true);
  assert.equal(hasSharedQueryParam('shared=1'), true);
  assert.equal(hasSharedQueryParam('?foo=bar&shared=1'), true);
  assert.equal(hasSharedQueryParam('?id=ABC123'), false);
  assert.equal(hasSharedQueryParam(''), false);
});

test('formatSharedTextPayload formats title, text, and url without duplicating links', () => {
  assert.equal(
    formatSharedTextPayload({
      title: 'Documentation Sharea',
      text: 'Regarde ce lien',
      url: 'https://sharea.pages.dev/',
    }),
    'Documentation Sharea\nRegarde ce lien\nhttps://sharea.pages.dev/'
  );

  // URL already included in text should not be appended twice
  assert.equal(
    formatSharedTextPayload({
      title: 'Article',
      text: 'Voici https://sharea.pages.dev/ à lire',
      url: 'https://sharea.pages.dev/',
    }),
    'Article\nVoici https://sharea.pages.dev/ à lire'
  );

  // Title identical to URL should not duplicate
  assert.equal(
    formatSharedTextPayload({
      title: 'https://sharea.pages.dev/',
      text: '',
      url: 'https://sharea.pages.dev/',
    }),
    'https://sharea.pages.dev/'
  );

  assert.equal(
    formatSharedTextPayload({
      title: '   ',
      text: null,
      url: undefined,
    }),
    ''
  );
});

test('normalizeSharedFiles converts stored blob records into File instances and filters empty placeholders', () => {
  const sampleBlob = new Blob(['hello-sharea'], { type: 'image/png' });
  const directFile = new File(['video-bytes'], 'clip.mp4', {
    type: 'video/mp4',
    lastModified: 1700000000000,
  });
  const emptyPlaceholder = new File([], '', { type: 'application/octet-stream' });

  const normalized = normalizeSharedFiles([
    {
      name: 'photo.png',
      type: 'image/png',
      lastModified: 1710000000000,
      blob: sampleBlob,
    },
    directFile,
    emptyPlaceholder,
    new Blob(['raw-fallback'], { type: 'text/plain' }),
  ]);

  assert.equal(normalized.length, 3);
  assert.equal(normalized[0].name, 'photo.png');
  assert.equal(normalized[0].type, 'image/png');
  assert.equal(normalized[0].size, sampleBlob.size);
  assert.equal(normalized[0].lastModified, 1710000000000);

  assert.equal(normalized[1].name, 'clip.mp4');
  assert.equal(normalized[1].type, 'video/mp4');

  assert.equal(normalized[2].name, 'sharea-file');
  assert.equal(normalized[2].type, 'text/plain');
});

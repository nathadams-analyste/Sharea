import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_TRANSFER_HISTORY_ITEMS,
  formatHistoryFileSummary,
  formatTransferHistoryDate,
  parseTransferHistory,
  prependTransferHistoryEntry,
} from './transferHistory';

test('parseTransferHistory handles empty, malformed, and valid entries safely', () => {
  assert.deepEqual(parseTransferHistory(null), []);
  assert.deepEqual(parseTransferHistory('not-json'), []);
  assert.deepEqual(parseTransferHistory('{"not":"an-array"}'), []);

  const validJson = JSON.stringify([
    {
      id: 'tx-1',
      timestampIso: '2026-11-27T09:30:00.000Z',
      direction: 'sent',
      mode: 'cloud',
      fileNames: ['IMG_2048.HEIC', 'CLIP_01.MOV'],
      totalBytes: 24500000,
    },
    {
      id: '', // invalid entry should be skipped
      timestampIso: 'invalid-date',
      direction: 'sent',
      mode: 'p2p',
      fileNames: [],
      totalBytes: 100,
    },
  ]);

  const parsed = parseTransferHistory(validJson);
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].id, 'tx-1');
  assert.deepEqual(parsed[0].fileNames, ['IMG_2048.HEIC', 'CLIP_01.MOV']);
  assert.equal(parsed[0].mode, 'cloud');
  assert.equal(parsed[0].direction, 'sent');
  assert.equal(parsed[0].totalBytes, 24500000);
});

test('prependTransferHistoryEntry places newest entry first, deduplicates IDs, and caps history length', () => {
  let list = prependTransferHistoryEntry([], {
    id: 'first',
    timestampIso: '2026-11-27T08:00:00.000Z',
    direction: 'sent',
    mode: 'p2p',
    fileNames: ['RAW_001.DNG'],
    totalBytes: 1200,
  });

  list = prependTransferHistoryEntry(list, {
    id: 'second',
    timestampIso: '2026-11-27T09:00:00.000Z',
    direction: 'received',
    mode: 'cloud',
    fileNames: ['Note_Sharea.txt'],
    totalBytes: 42,
  });

  assert.equal(list.length, 2);
  assert.equal(list[0].id, 'second');
  assert.equal(list[1].id, 'first');

  for (let i = 0; i < MAX_TRANSFER_HISTORY_ITEMS + 5; i++) {
    list = prependTransferHistoryEntry(list, {
      id: `item-${i}`,
      timestampIso: '2026-11-27T10:00:00.000Z',
      direction: 'sent',
      mode: 'p2p',
      fileNames: [`file_${i}.jpg`],
      totalBytes: 500,
    });
  }

  assert.equal(list.length, MAX_TRANSFER_HISTORY_ITEMS);
  assert.equal(list[0].id, `item-${MAX_TRANSFER_HISTORY_ITEMS + 4}`);
});

test('formatHistoryFileSummary and formatTransferHistoryDate render readable French summaries', () => {
  assert.equal(formatHistoryFileSummary(['Photo.heic']), 'Photo.heic');
  assert.equal(formatHistoryFileSummary(['A.jpg', 'B.mov']), 'A.jpg, B.mov');
  assert.equal(formatHistoryFileSummary(['A.jpg', 'B.mov', 'C.dng']), 'A.jpg (+2 autres)');

  const formatted = formatTransferHistoryDate('2026-11-27T09:42:00.000Z');
  assert.ok(formatted.includes('2026'));
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  P2P_BUFFERED_LIMIT,
  P2P_BUFFER_PAUSE_MS,
  configureDataChannelBinaryType,
  waitForDataChannelBuffer,
  type DataChannelBufferLike,
} from './p2pOptimization';

test('configureDataChannelBinaryType sets binaryType strictly to arraybuffer', () => {
  const dc: DataChannelBufferLike = {
    bufferedAmount: 0,
    binaryType: 'blob',
    readyState: 'open',
  };
  configureDataChannelBinaryType(dc);
  assert.equal(dc.binaryType, 'arraybuffer');
});

test('waitForDataChannelBuffer passes immediately <= 512 Ko and pauses 15 ms while bufferedAmount > 512 Ko', async () => {
  assert.equal(P2P_BUFFERED_LIMIT, 512 * 1024);
  assert.equal(P2P_BUFFER_PAUSE_MS, 15);

  const mockDc: DataChannelBufferLike = {
    bufferedAmount: P2P_BUFFERED_LIMIT,
    readyState: 'open',
  };

  // At or below 512 Ko: resolves immediately
  await waitForDataChannelBuffer(mockDc, () => false, () => true);

  // Above 512 Ko: waits in 15 ms steps until bufferedAmount drains <= 512 Ko
  mockDc.bufferedAmount = P2P_BUFFERED_LIMIT + 65536;
  let resolved = false;
  const pending = waitForDataChannelBuffer(mockDc, () => false, () => true, 15).then(() => {
    resolved = true;
  });

  await new Promise((r) => setTimeout(r, 8));
  assert.equal(resolved, false);

  mockDc.bufferedAmount = 128 * 1024;
  await pending;
  assert.equal(resolved, true);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildOptimalPeerRtcConfig,
  computeResumePosition,
  waitForBufferedAmountLow,
  type DataChannelLike,
} from './p2pOptimization';
import { P2P_BUFFERED_HIGH_WATER, P2P_BUFFERED_LOW_THRESHOLD } from './transferRules';

test('buildOptimalPeerRtcConfig enables all ICE candidates (host, srflx, relay) for Wi-Fi and 4G/5G', () => {
  const config = buildOptimalPeerRtcConfig();
  assert.equal(config.iceTransportPolicy, 'all');
  assert.ok(Array.isArray(config.iceServers));
  const allUrls = config.iceServers.flatMap((entry) =>
    Array.isArray(entry.urls) ? entry.urls : [entry.urls]
  );
  assert.ok(allUrls.some((u) => u.startsWith('stun:')));
  assert.ok(allUrls.some((u) => u.startsWith('turn:')));
});

test('waitForBufferedAmountLow resolves immediately below 1 Mo, wakes on bufferedamountlow, and uses setTimeout safety relay', async () => {
  const listeners = new Map<string, Set<() => void>>();
  const mockDc: DataChannelLike = {
    bufferedAmount: P2P_BUFFERED_HIGH_WATER - 1024,
    bufferedAmountLowThreshold: 0,
    readyState: 'open',
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type)!.add(fn);
    },
    removeEventListener(type, fn) {
      listeners.get(type)?.delete(fn);
    },
  };

  // Below 1 Mo: resolves immediately without waiting
  await waitForBufferedAmountLow(mockDc, () => false, () => true);
  assert.equal(mockDc.bufferedAmountLowThreshold, P2P_BUFFERED_LOW_THRESHOLD);

  // Above 1 Mo: pauses until bufferedAmount drops to <= 256 Ko and bufferedamountlow fires
  mockDc.bufferedAmount = P2P_BUFFERED_HIGH_WATER + 65536;
  let resolved = false;
  const pending = waitForBufferedAmountLow(mockDc, () => false, () => true, 200).then(() => {
    resolved = true;
  });

  await new Promise((r) => setTimeout(r, 15));
  assert.equal(resolved, false);

  mockDc.bufferedAmount = P2P_BUFFERED_LOW_THRESHOLD;
  for (const fn of listeners.get('bufferedamountlow') ?? []) {
    fn();
  }
  await pending;
  assert.equal(resolved, true);

  // Safety setTimeout relay: resolves cleanly even if bufferedamountlow never fires on mobile
  mockDc.bufferedAmount = P2P_BUFFERED_HIGH_WATER + 65536;
  let safetyResolved = false;
  await waitForBufferedAmountLow(mockDc, () => false, () => true, 30).then(() => {
    safetyResolved = true;
  });
  assert.equal(safetyResolved, true);
});

test('computeResumePosition clamps offsets and computes cumulative completed bytes accurately', () => {
  const sizes = [100_000, 250_000, 50_000];
  assert.deepEqual(computeResumePosition(sizes, null), {
    fileIndex: 0,
    byteOffset: 0,
    completedBytesBefore: 0,
  });

  assert.deepEqual(computeResumePosition(sizes, { fileIndex: 1, byteOffset: 65536 }), {
    fileIndex: 1,
    byteOffset: 65536,
    completedBytesBefore: 165536,
  });

  // Clamps out-of-bounds offset
  assert.deepEqual(computeResumePosition(sizes, { fileIndex: 2, byteOffset: 999_999 }), {
    fileIndex: 2,
    byteOffset: 50_000,
    completedBytesBefore: 400_000,
  });
});

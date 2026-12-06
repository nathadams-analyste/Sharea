import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildOptimalPeerRtcConfig,
  computeResumePosition,
  prioritizeLocalIceCandidatesInSdp,
  waitForBufferedAmountLow,
  type DataChannelLike,
} from './p2pOptimization';
import { P2P_BUFFERED_HIGH_WATER, P2P_BUFFERED_LOW_THRESHOLD } from './transferRules';

test('prioritizeLocalIceCandidatesInSdp places host candidates first with boosted priority', () => {
  const sdp = [
    'v=0',
    'm=application 9 UDP/DTLS/SCTP webrtc-datachannel',
    'a=candidate:1 1 udp 16777295 203.0.113.5 51000 typ relay raddr 192.168.1.10 rport 51000',
    'a=candidate:2 1 udp 1686052607 198.51.100.2 51001 typ srflx raddr 192.168.1.10 rport 51001',
    'a=candidate:3 1 udp 2122194687 192.168.1.10 51002 typ host generation 0',
    'a=end-of-candidates',
  ].join('\r\n');

  const transformed = prioritizeLocalIceCandidatesInSdp(sdp);
  const candidateLines = transformed.split('\r\n').filter((line) => line.startsWith('a=candidate:'));

  assert.equal(candidateLines.length, 3);
  assert.ok(candidateLines[0].includes(' typ host '));
  assert.ok(candidateLines[1].includes(' typ srflx '));
  assert.ok(candidateLines[2].includes(' typ relay '));
});

test('buildOptimalPeerRtcConfig enables all ICE transport policy for local LAN candidates', () => {
  const config = buildOptimalPeerRtcConfig();
  assert.equal(config.iceTransportPolicy, 'all');
  assert.ok(Array.isArray(config.iceServers) && config.iceServers.length >= 1);
});

test('waitForBufferedAmountLow resolves immediately below 1 Mo and waits for bufferedamountlow above 1 Mo', async () => {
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
  const pending = waitForBufferedAmountLow(mockDc, () => false, () => true).then(() => {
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

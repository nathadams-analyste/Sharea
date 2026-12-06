import {
  P2P_BUFFERED_HIGH_WATER,
  P2P_BUFFERED_LOW_THRESHOLD,
} from './transferRules';
import type { P2PResumeCursor } from './p2pProtocol';

export const PEER_ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  {
    urls: [
      'turn:eu-0.turn.peerjs.com:3478',
      'turn:us-0.turn.peerjs.com:3478',
    ],
    username: 'peerjs',
    credential: 'peerjsp',
  },
];

/**
 * Allows RTCPeerConnection to gather and negotiate all ICE candidates
 * (host on local Wi-Fi, srflx via STUN, and relay via TURN on 4G/5G).
 */
export function buildOptimalPeerRtcConfig(): RTCConfiguration {
  return {
    iceServers: PEER_ICE_SERVERS,
    iceTransportPolicy: 'all',
  };
}

export interface DataChannelLike {
  bufferedAmount: number;
  bufferedAmountLowThreshold: number;
  readyState?: string;
  addEventListener: (type: string, listener: () => void) => void;
  removeEventListener: (type: string, listener: () => void) => void;
}

const DEFAULT_BUFFER_POLL_MS = 25;
const DEFAULT_BUFFER_SAFETY_TIMEOUT_MS = 160;
const HARD_BUFFERED_CEILING = 4 * 1024 * 1024; // 4 Mo hard guard against browser OOM

/**
 * Continuous streaming flow control for WebRTC DataChannel:
 * - Sets bufferedAmountLowThreshold = 262144 (256 Ko).
 * - Sends continuously with zero wait whenever bufferedAmount < 1 Mo.
 * - Suspends when bufferedAmount >= 1 Mo and wakes immediately on bufferedamountlow,
 *   backed by a short setTimeout safety relay in case mobile WebRTC omits the event.
 */
export function waitForBufferedAmountLow(
  dc: DataChannelLike | undefined,
  isCancelled: () => boolean,
  isChannelOpen: () => boolean,
  safetyTimeoutMs = DEFAULT_BUFFER_SAFETY_TIMEOUT_MS
): Promise<void> {
  if (!dc) {
    return Promise.resolve();
  }

  try {
    dc.bufferedAmountLowThreshold = P2P_BUFFERED_LOW_THRESHOLD;
  } catch {
    // Ignore if channel already closed
  }

  if (
    isCancelled() ||
    !isChannelOpen() ||
    dc.bufferedAmount < P2P_BUFFERED_HIGH_WATER
  ) {
    return Promise.resolve();
  }

  return new Promise((resolve) => {
    let settled = false;
    let pollTimeout: ReturnType<typeof setTimeout> | null = null;
    let safetyRelayTimeout: ReturnType<typeof setTimeout> | null = null;

    const cleanup = () => {
      if (settled) return;
      settled = true;
      if (pollTimeout !== null) {
        clearTimeout(pollTimeout);
        pollTimeout = null;
      }
      if (safetyRelayTimeout !== null) {
        clearTimeout(safetyRelayTimeout);
        safetyRelayTimeout = null;
      }
      dc.removeEventListener('bufferedamountlow', onLow);
      dc.removeEventListener('close', onClose);
      resolve();
    };

    const schedulePoll = () => {
      if (settled) return;
      pollTimeout = setTimeout(() => {
        if (
          isCancelled() ||
          !isChannelOpen() ||
          dc.readyState === 'closed' ||
          dc.readyState === 'closing' ||
          dc.bufferedAmount <= P2P_BUFFERED_LOW_THRESHOLD ||
          dc.bufferedAmount < P2P_BUFFERED_HIGH_WATER
        ) {
          cleanup();
          return;
        }
        schedulePoll();
      }, DEFAULT_BUFFER_POLL_MS);
    };

    const onLow = () => {
      if (
        isCancelled() ||
        !isChannelOpen() ||
        dc.bufferedAmount <= P2P_BUFFERED_LOW_THRESHOLD
      ) {
        cleanup();
      }
    };

    const onClose = () => {
      cleanup();
    };

    dc.addEventListener('bufferedamountlow', onLow);
    dc.addEventListener('close', onClose);

    schedulePoll();

    // Short setTimeout safety relay when mobile WebRTC does not fire bufferedamountlow
    const scheduleSafetyRelay = () => {
      safetyRelayTimeout = setTimeout(() => {
        if (settled) return;
        if (
          isCancelled() ||
          !isChannelOpen() ||
          dc.readyState === 'closed' ||
          dc.readyState === 'closing' ||
          dc.bufferedAmount < HARD_BUFFERED_CEILING
        ) {
          cleanup();
          return;
        }
        scheduleSafetyRelay();
      }, safetyTimeoutMs);
    };
    scheduleSafetyRelay();
  });
}

export interface NormalizedResumePosition {
  fileIndex: number;
  byteOffset: number;
  completedBytesBefore: number;
}

export function computeResumePosition(
  fileSizes: readonly number[],
  resumeFrom?: P2PResumeCursor | null
): NormalizedResumePosition {
  if (!resumeFrom || fileSizes.length === 0) {
    return { fileIndex: 0, byteOffset: 0, completedBytesBefore: 0 };
  }

  const clampedIndex = Math.max(0, Math.min(Math.floor(resumeFrom.fileIndex), fileSizes.length));
  if (clampedIndex >= fileSizes.length) {
    const total = fileSizes.reduce((sum, size) => sum + Math.max(0, size), 0);
    return { fileIndex: fileSizes.length, byteOffset: 0, completedBytesBefore: total };
  }

  const currentFileSize = Math.max(0, fileSizes[clampedIndex]);
  const clampedOffset = Math.max(0, Math.min(Math.floor(resumeFrom.byteOffset), currentFileSize));

  let completedBytesBefore = clampedOffset;
  for (let i = 0; i < clampedIndex; i++) {
    completedBytesBefore += Math.max(0, fileSizes[i]);
  }

  return {
    fileIndex: clampedIndex,
    byteOffset: clampedOffset,
    completedBytesBefore,
  };
}

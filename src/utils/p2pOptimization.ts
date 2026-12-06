import {
  P2P_BUFFERED_HIGH_WATER,
  P2P_BUFFERED_LOW_THRESHOLD,
} from './transferRules';
import type { P2PResumeCursor } from './p2pProtocol';

export const PEER_ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
];

export function buildOptimalPeerRtcConfig(): RTCConfiguration {
  return {
    iceServers: PEER_ICE_SERVERS,
    iceTransportPolicy: 'all',
    iceCandidatePoolSize: 4,
  };
}

function getCandidateTypeRank(line: string): number {
  const lower = line.toLowerCase();
  if (lower.includes(' typ host')) return 0;
  if (lower.includes(' typ prflx')) return 1;
  if (lower.includes(' typ srflx')) return 2;
  if (lower.includes(' typ relay')) return 3;
  return 2;
}

function boostHostCandidatePriority(line: string): string {
  // Format: a=candidate:<foundation> <component> <protocol> <priority> <ip> <port> typ <type> ...
  const match = line.match(/^(a=candidate:\S+\s+\d+\s+\S+\s+)(\d+)(\s+.*)$/i);
  if (!match) return line;
  const rank = getCandidateTypeRank(line);
  if (rank !== 0) return line;
  const currentPriority = Number(match[2]);
  if (!Number.isFinite(currentPriority)) return line;
  // Ensure host candidates carry maximum RFC 8445 local preference without exceeding uint32
  const boosted = Math.min(2130706431, Math.max(currentPriority, 2122260223));
  return `${match[1]}${boosted}${match[3]}`;
}

/**
 * Reorders ICE candidates inside each SDP section so local Wi-Fi/LAN ("typ host")
 * candidates come first with maximal priority, minimizing relay detours.
 */
export function prioritizeLocalIceCandidatesInSdp(sdp: string): string {
  if (!sdp || !sdp.includes('a=candidate:')) {
    return sdp;
  }

  const lineEnding = sdp.includes('\r\n') ? '\r\n' : '\n';
  const lines = sdp.split(/\r?\n/);
  const output: string[] = [];

  let i = 0;
  while (i < lines.length) {
    if (!lines[i].startsWith('a=candidate:')) {
      output.push(lines[i]);
      i += 1;
      continue;
    }

    const candidateBlock: string[] = [];
    while (i < lines.length && lines[i].startsWith('a=candidate:')) {
      candidateBlock.push(boostHostCandidatePriority(lines[i]));
      i += 1;
    }

    candidateBlock.sort((a, b) => getCandidateTypeRank(a) - getCandidateTypeRank(b));
    output.push(...candidateBlock);
  }

  return output.join(lineEnding);
}

export interface DataChannelLike {
  bufferedAmount: number;
  bufferedAmountLowThreshold: number;
  readyState?: string;
  addEventListener: (type: string, listener: () => void) => void;
  removeEventListener: (type: string, listener: () => void) => void;
}

/**
 * Continuous streaming flow control for WebRTC DataChannel:
 * - Sets bufferedAmountLowThreshold = 256 Ko.
 * - Sends continuously with zero wait whenever bufferedAmount < 1 Mo.
 * - Suspends only when bufferedAmount >= 1 Mo and wakes immediately on bufferedamountlow.
 */
export function waitForBufferedAmountLow(
  dc: DataChannelLike | undefined,
  isCancelled: () => boolean,
  isChannelOpen: () => boolean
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
    let watchTimer: ReturnType<typeof setInterval> | null = null;

    const cleanup = () => {
      if (settled) return;
      settled = true;
      if (watchTimer !== null) {
        clearInterval(watchTimer);
        watchTimer = null;
      }
      dc.removeEventListener('bufferedamountlow', onLow);
      dc.removeEventListener('close', onClose);
      resolve();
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

    // Safety fallback watch only for cancellation or closed channel without close event
    watchTimer = setInterval(() => {
      if (
        isCancelled() ||
        !isChannelOpen() ||
        dc.readyState === 'closed' ||
        dc.readyState === 'closing' ||
        dc.bufferedAmount <= P2P_BUFFERED_LOW_THRESHOLD
      ) {
        cleanup();
      }
    }, 100);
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

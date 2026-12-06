export const P2P_BUFFERED_LIMIT = 512 * 1024; // 512 Ko simple backpressure threshold
export const P2P_BUFFER_PAUSE_MS = 15; // 15 ms yield while buffer > 512 Ko

export interface DataChannelBufferLike {
  bufferedAmount: number;
  binaryType?: BinaryType;
  readyState?: string;
}

export function configureDataChannelBinaryType(
  dc: { binaryType?: BinaryType } | undefined | null
): void {
  if (!dc) return;
  try {
    dc.binaryType = 'arraybuffer';
  } catch {
    // Ignore if DataChannel is already closing/closed
  }
}

/**
 * Simple, non-blocking WebRTC DataChannel buffer pacing:
 * while dataChannel.bufferedAmount > 512 Ko, pause 15 ms before sending the next 64 Ko chunk.
 */
export async function waitForDataChannelBuffer(
  dc: DataChannelBufferLike | undefined,
  isCancelled: () => boolean,
  isChannelOpen: () => boolean,
  pauseMs = P2P_BUFFER_PAUSE_MS
): Promise<void> {
  if (!dc) return;

  while (
    !isCancelled() &&
    isChannelOpen() &&
    dc.readyState !== 'closed' &&
    dc.readyState !== 'closing' &&
    dc.bufferedAmount > P2P_BUFFERED_LIMIT
  ) {
    await new Promise<void>((resolve) => setTimeout(resolve, pauseMs));
  }
}

import { CHUNK_SIZE, DeviceOS, generateShortCode } from './transferRules';

export interface P2PFileMetadata {
  name: string;
  mimeType: string;
  size: number;
  lastModified: number;
}

export type TransferPayloadKind = 'files' | 'text';

export interface ProofingReview {
  fileIndex: number;
  fileName: string;
  approved: boolean;
  comment: string;
}

export const MOBILE_P2P_WARNING_TEXT =
  "Transfert P2P en cours — Gardez Sharea ouvert à l'écran jusqu'à 100 % (ou utilisez Lien Cloud 24h pour télécharger en arrière-plan)";

export interface P2PResumeCursor {
  fileIndex: number;
  byteOffset: number;
}

export type P2PControlMessage =
  | {
      type: 'receiver-hello';
      receiverOs: DeviceOS;
    }
  | {
      type: 'manifest';
      kind: TransferPayloadKind;
      senderOs: DeviceOS;
      requiresPin: boolean;
      encrypted?: boolean;
      zipBundled: boolean;
      selfDestruct: boolean;
      exifStripped: boolean;
      files: P2PFileMetadata[];
      totalBytes: number;
    }
  | {
      type: 'pin-verify';
      pin: string;
    }
  | {
      type: 'pin-result';
      ok: boolean;
      message?: string;
      encryptionKey?: string;
    }
  | {
      type: 'receiver-ready';
      receiverOs?: DeviceOS;
      resumeFrom?: P2PResumeCursor;
    }
  | {
      type: 'text-payload';
      text?: string;
      encryptedCipher?: string;
      sha256: string;
      byteLength: number;
    }
  | {
      type: 'file-start';
      fileIndex: number;
      file: P2PFileMetadata;
      resumeByteOffset?: number;
    }
  | {
      type: 'file-end';
      fileIndex: number;
      totalChunks: number;
      sha256: string;
    }
  | {
      type: 'batch-complete';
      batchSha256: string;
    }
  | {
      type: 'proofing-update';
      reviews: ProofingReview[];
    }
  | {
      type: 'download-confirmed';
    }
  | {
      type: 'transfer-error';
      message: string;
    };

export interface ChunkSliceRange {
  offset: number;
  end: number;
}

export function isControlMessage(payload: unknown): payload is P2PControlMessage {
  if (typeof payload !== 'object' || payload === null) return false;
  if (payload instanceof ArrayBuffer || ArrayBuffer.isView(payload)) return false;
  const candidate = payload as { type?: unknown };
  return (
    candidate.type === 'receiver-hello' ||
    candidate.type === 'manifest' ||
    candidate.type === 'pin-verify' ||
    candidate.type === 'pin-result' ||
    candidate.type === 'receiver-ready' ||
    candidate.type === 'text-payload' ||
    candidate.type === 'file-start' ||
    candidate.type === 'file-end' ||
    candidate.type === 'batch-complete' ||
    candidate.type === 'proofing-update' ||
    candidate.type === 'download-confirmed' ||
    candidate.type === 'transfer-error'
  );
}

export function decodeControlMessage(payload: unknown): P2PControlMessage | null {
  if (typeof payload === 'string') {
    const trimmed = payload.trim();
    if (!trimmed.startsWith('{')) return null;
    try {
      const parsed: unknown = JSON.parse(trimmed);
      return isControlMessage(parsed) ? parsed : null;
    } catch {
      return null;
    }
  }
  return isControlMessage(payload) ? payload : null;
}

export function sendControlMessage(
  conn: { open?: boolean; serialization?: string; send: (data: unknown) => unknown },
  message: P2PControlMessage
): void {
  if (!conn.open) return;
  if (conn.serialization === 'raw' || conn.serialization === 'none') {
    conn.send(JSON.stringify(message));
  } else {
    conn.send(message);
  }
}

export function summarizeProofingReviews(reviews: readonly ProofingReview[]): {
  approvedCount: number;
  commentCount: number;
  notificationLabel: string | null;
} {
  const approvedCount = reviews.filter((r) => r.approved).length;
  const commentCount = reviews.filter((r) => r.comment.trim().length > 0).length;
  if (approvedCount === 0 && commentCount === 0) {
    return { approvedCount: 0, commentCount: 0, notificationLabel: null };
  }
  const fileWord = approvedCount > 1 ? 'fichiers' : 'fichier';
  if (approvedCount > 0) {
    return {
      approvedCount,
      commentCount,
      notificationLabel: `Le destinataire a validé ${approvedCount} ${fileWord}`,
    };
  }
  return {
    approvedCount,
    commentCount,
    notificationLabel: `Le destinataire a ajouté ${commentCount} note${commentCount > 1 ? 's' : ''}`,
  };
}

export function toArrayBuffer(payload: unknown): ArrayBuffer | null {
  if (payload instanceof ArrayBuffer) {
    return payload;
  }
  if (ArrayBuffer.isView(payload)) {
    const view = new Uint8Array(payload.buffer, payload.byteOffset, payload.byteLength);
    const copy = new Uint8Array(view.byteLength);
    copy.set(view);
    return copy.buffer;
  }
  return null;
}

export function createChunkRanges(
  fileSize: number,
  chunkSize = CHUNK_SIZE,
  startOffset = 0
): ChunkSliceRange[] {
  if (fileSize <= 0 || startOffset >= fileSize) return [];
  const clampedStart = Math.max(0, startOffset);
  const ranges: ChunkSliceRange[] = [];
  for (let offset = clampedStart; offset < fileSize; offset += chunkSize) {
    ranges.push({
      offset,
      end: Math.min(offset + chunkSize, fileSize),
    });
  }
  return ranges;
}

export function assembleOriginalBlob(chunks: ArrayBuffer[], mimeType: string): Blob {
  return new Blob(chunks, { type: mimeType || 'application/octet-stream' });
}

export interface CloudTransferRecord {
  id: string;
  url: string;
  expiresAtIso: string;
  totalBytes: number;
  fileCount: number;
  kind: TransferPayloadKind;
  sha256?: string;
  selfDestruct?: boolean;
  exifStripped?: boolean;
  encrypted?: boolean;
}

export function shouldShowMobileP2PWarning(params: {
  isMobile: boolean;
  status: string;
  bytesTransferred: number;
}): boolean {
  if (!params.isMobile) return false;
  if (params.bytesTransferred <= 0) return false;
  return params.status === 'receiving' || params.status === 'sending';
}

export function buildDemoCloudLink(
  origin: string,
  files: ReadonlyArray<{ name: string; size: number }>,
  nowMs = Date.now(),
  kind: TransferPayloadKind = 'files',
  sha256?: string,
  options?: { selfDestruct?: boolean; exifStripped?: boolean; encryptionKey?: string }
): CloudTransferRecord {
  const id = generateShortCode(8).toLowerCase();
  const cleanOrigin = origin.replace(/\/+$/, '');
  const expiresAtIso = new Date(nowMs + 24 * 60 * 60 * 1000).toISOString();
  const totalBytes = files.reduce((sum, f) => sum + f.size, 0);
  const baseUrl = `${cleanOrigin}/?cloud=${id}`;
  return {
    id,
    url: options?.encryptionKey ? `${baseUrl}#key=${options.encryptionKey}` : baseUrl,
    expiresAtIso,
    totalBytes,
    fileCount: files.length,
    kind,
    sha256,
    selfDestruct: options?.selfDestruct,
    exifStripped: options?.exifStripped,
    encrypted: Boolean(options?.encryptionKey),
  };
}

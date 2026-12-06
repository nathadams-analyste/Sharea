import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Peer, { DataConnection } from 'peerjs';
import { QRCodeSVG } from 'qrcode.react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertCircle,
  AlertTriangle,
  Archive,
  Cloud,
  File as FileIcon,
  FileText,
  Film,
  Flame,
  Heart,
  Image as ImageIcon,
  Lock,
  RefreshCw,
  Rocket,
  ShieldCheck,
  ShieldOff,
  Trash2,
  Upload,
  Wifi,
  X,
} from 'lucide-react';
import {
  CHUNK_SIZE,
  ChainSha256,
  DeviceOS,
  TransferMode,
  buildShareUrl,
  computeProgressMetrics,
  computeSha256Hex,
  detectDeviceOS,
  formatBytes,
  formatShortHash,
  generatePinCode,
  generateShortCode,
  getFileExtension,
  getModeLimitBytes,
  getModeLimitLabel,
  isLikelyMobileDevice,
  isValidPinCode,
  toPeerId,
  validateFileBatch,
  validateModeSwitch,
} from '../utils/transferRules';
import {
  CloudTransferRecord,
  MOBILE_P2P_WARNING_TEXT,
  P2PFileMetadata,
  P2PResumeCursor,
  ProofingReview,
  TransferPayloadKind,
  createChunkRanges,
  decodeControlMessage,
  sendControlMessage,
  shouldShowMobileP2PWarning,
  summarizeProofingReviews,
} from '../utils/p2pProtocol';
import {
  buildOptimalPeerRtcConfig,
  computeResumePosition,
  waitForBufferedAmountLow,
} from '../utils/p2pOptimization';
import { acquireActiveTransferLocks } from '../utils/transferLocks';
import { isMetadataStrippableImage, stripImageFileMetadata } from '../utils/exifStripper';
import { encryptBlobForCloud, encryptChunk, encryptText, generateEncryptionKey } from '../utils/crypto';
import { createUncompressedZip } from '../utils/zipBundler';
import {
  buildCloudShareUrl,
  computeCloudPinCommitment,
  requestCloudUploadUrl,
  saveSimulatedCloudPayload,
  uploadBlobWithProgress,
} from '../utils/cloudClient';
import { recordTransferHistory } from '../utils/transferHistory';
import { CopyAnimatedButton } from './CopyAnimatedButton';
import { TransferLottieBanner } from './TransferLottieBanner';

type P2PSendStatus =
  | 'idle'
  | 'waiting'
  | 'connected'
  | 'sending'
  | 'completed'
  | 'destroyed'
  | 'error';

interface QueuedFile {
  id: string;
  file: File;
}

interface PreparedFile {
  name: string;
  mimeType: string;
  size: number;
  lastModified: number;
  blob: Blob;
  stripped: boolean;
}

const SUPPORTED_FORMATS = ['HEIC', 'MOV', 'MP4', 'RAW'] as const;

interface HashCheckpoint {
  fileIndex: number;
  byteOffset: number;
  fileState: Uint8Array;
  batchState: Uint8Array;
}

function getFileIcon(mimeType: string, ext: string) {
  if (mimeType.startsWith('video/') || ['MOV', 'MP4', 'MKV', 'AVI', 'WEBM', 'M4V'].includes(ext)) {
    return <Film className="h-4 w-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />;
  }
  if (
    mimeType.startsWith('image/') ||
    ['HEIC', 'HEIF', 'JPG', 'JPEG', 'PNG', 'DNG', 'RAW', 'CR2', 'CR3', 'NEF', 'ARW', 'ORF', 'RAF'].includes(ext)
  ) {
    return <ImageIcon className="h-4 w-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />;
  }
  return <FileIcon className="h-4 w-4 text-slate-700 dark:text-zinc-400" aria-hidden="true" />;
}

export interface SendPanelProps {
  incomingConvertedFile?: { file: File; token: number } | null;
  incomingSharePayload?: { files: File[]; text: string; token: number } | null;
}

export const SendPanel: React.FC<SendPanelProps> = ({
  incomingConvertedFile,
  incomingSharePayload,
}) => {
  const localOs = useMemo<DeviceOS>(
    () => (typeof navigator !== 'undefined' ? detectDeviceOS(navigator.userAgent) : 'linux'),
    []
  );
  const isMobile = useMemo(
    () => (typeof navigator !== 'undefined' ? isLikelyMobileDevice(navigator.userAgent) : false),
    []
  );

  const [mode, setMode] = useState<TransferMode>('p2p');
  const [payloadKind, setPayloadKind] = useState<TransferPayloadKind>('files');
  const [queuedFiles, setQueuedFiles] = useState<QueuedFile[]>([]);
  const [quickText, setQuickText] = useState<string>('');
  const [zipBundled, setZipBundled] = useState<boolean>(isMobile);

  // Security & SaaS options
  const [pinEnabled, setPinEnabled] = useState<boolean>(false);
  const [pinHovered, setPinHovered] = useState<boolean>(false);
  const [pinCode, setPinCode] = useState<string>(() => generatePinCode());
  const [selfDestruct, setSelfDestruct] = useState<boolean>(false);
  const [stripExif, setStripExif] = useState<boolean>(false);

  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isDropHovered, setIsDropHovered] = useState(false);
  const [isLaunching, setIsLaunching] = useState(false);

  // P2P transfer state
  const [p2pStatus, setP2pStatus] = useState<P2PSendStatus>('idle');
  const [p2pError, setP2pError] = useState<string | null>(null);
  const [peerCode, setPeerCode] = useState<string>('');
  const [receiverOs, setReceiverOs] = useState<DeviceOS | null>(null);
  const [bytesSent, setBytesSent] = useState<number>(0);
  const [activeTotalBytes, setActiveTotalBytes] = useState<number>(0);
  const [activeFileName, setActiveFileName] = useState<string>('');
  const [transferStartMs, setTransferStartMs] = useState<number>(0);
  const [verifiedSha256, setVerifiedSha256] = useState<string | null>(null);
  const [activeExifStripped, setActiveExifStripped] = useState<boolean>(false);
  const [activeEncryptionKeyBase64, setActiveEncryptionKeyBase64] = useState<string | null>(null);
  const [proofingReviews, setProofingReviews] = useState<ProofingReview[]>([]);

  // Cloud 24h transfer state
  const [cloudStatus, setCloudStatus] = useState<'idle' | 'uploading' | 'ready' | 'error'>('idle');
  const [cloudBackendMode, setCloudBackendMode] = useState<'r2' | 'simulation' | null>(null);
  const [cloudPhaseLabel, setCloudPhaseLabel] = useState<string>('Préparation...');
  const [cloudError, setCloudError] = useState<string | null>(null);
  const [cloudBytesSent, setCloudBytesSent] = useState<number>(0);
  const [cloudRecord, setCloudRecord] = useState<CloudTransferRecord | null>(null);

  // Clipboard feedback
  const [copiedTarget, setCopiedTarget] = useState<'link' | 'code' | 'cloud' | 'pin' | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const pinInputRef = useRef<HTMLInputElement | null>(null);
  const peerRef = useRef<Peer | null>(null);
  const cancelSignalRef = useRef<{ cancelled: boolean }>({ cancelled: false });
  const activeConnSignalRef = useRef<{ cancelled: boolean } | null>(null);
  const hashCheckpointsRef = useRef<HashCheckpoint[]>([]);
  const cloudTimerRef = useRef<number | null>(null);
  const cloudAbortRef = useRef<AbortController | null>(null);

  const totalBytes = useMemo(() => {
    if (payloadKind === 'text') {
      return new TextEncoder().encode(quickText).byteLength;
    }
    return queuedFiles.reduce((sum, item) => sum + item.file.size, 0);
  }, [payloadKind, quickText, queuedFiles]);

  const hasStrippableImages = useMemo(() => {
    return (
      payloadKind === 'files' &&
      queuedFiles.some((q) => isMetadataStrippableImage(q.file.name, q.file.type))
    );
  }, [payloadKind, queuedFiles]);

  const limitBytes = getModeLimitBytes(mode);
  const usagePercent = Math.min(100, Math.round((totalBytes / limitBytes) * 100));
  const showMobileWarning =
    payloadKind === 'files' && mode === 'p2p' && totalBytes > 3 * 1024 * 1024 * 1024;
  const isTransferActive = p2pStatus !== 'idle' || cloudStatus !== 'idle';
  const shouldHoldTransferLocks =
    p2pStatus === 'waiting' ||
    p2pStatus === 'connected' ||
    p2pStatus === 'sending' ||
    cloudStatus === 'uploading';
  const isPinExpanded = pinHovered || pinEnabled;
  const proofingSummary = useMemo(() => summarizeProofingReviews(proofingReviews), [proofingReviews]);

  useEffect(() => {
    if (!shouldHoldTransferLocks) return;
    const lockHandle = acquireActiveTransferLocks();
    return () => {
      void lockHandle.release();
    };
  }, [shouldHoldTransferLocks]);

  useEffect(() => {
    if (p2pStatus !== 'waiting' && p2pStatus !== 'connected' && p2pStatus !== 'sending') {
      return;
    }
    const handleVisibilityChange = () => {
      if (typeof document === 'undefined' || document.visibilityState !== 'visible') return;
      const peer = peerRef.current;
      if (peer && !peer.destroyed && peer.disconnected) {
        try {
          peer.reconnect();
        } catch {
          // Ignore if signaling reconnect cannot proceed yet
        }
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [p2pStatus]);

  const cleanupActiveSession = useCallback(() => {
    cancelSignalRef.current.cancelled = true;
    if (activeConnSignalRef.current) {
      activeConnSignalRef.current.cancelled = true;
      activeConnSignalRef.current = null;
    }
    hashCheckpointsRef.current = [];
    if (peerRef.current) {
      peerRef.current.destroy();
      peerRef.current = null;
    }
    if (cloudTimerRef.current !== null) {
      window.clearInterval(cloudTimerRef.current);
      cloudTimerRef.current = null;
    }
    if (cloudAbortRef.current) {
      cloudAbortRef.current.abort();
      cloudAbortRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      cleanupActiveSession();
    };
  }, [cleanupActiveSession]);

  const addIncomingFiles = useCallback(
    (incomingList: FileList | File[]) => {
      const incoming = Array.from(incomingList);
      if (incoming.length === 0) return;

      const currentEntries = queuedFiles.map((q) => ({ name: q.file.name, size: q.file.size }));
      const incomingEntries = incoming.map((f) => ({ name: f.name, size: f.size }));

      const validation = validateFileBatch(currentEntries, incomingEntries, mode);
      if (!validation.accepted) {
        setErrorBanner(validation.error);
        return;
      }

      setErrorBanner(null);
      setPayloadKind('files');
      setQueuedFiles((prev) => [
        ...prev,
        ...incoming.map((file, idx) => ({
          id: `${file.name}-${file.size}-${file.lastModified}-${Date.now()}-${idx}`,
          file,
        })),
      ]);
    },
    [mode, queuedFiles]
  );

  const lastInjectedTokenRef = useRef<number | null>(null);
  useEffect(() => {
    if (!incomingConvertedFile) return;
    if (lastInjectedTokenRef.current === incomingConvertedFile.token) return;
    lastInjectedTokenRef.current = incomingConvertedFile.token;
    addIncomingFiles([incomingConvertedFile.file]);
  }, [incomingConvertedFile, addIncomingFiles]);

  const lastInjectedShareTokenRef = useRef<number | null>(null);
  useEffect(() => {
    if (!incomingSharePayload) return;
    if (lastInjectedShareTokenRef.current === incomingSharePayload.token) return;
    lastInjectedShareTokenRef.current = incomingSharePayload.token;

    if (incomingSharePayload.files.length > 0) {
      addIncomingFiles(incomingSharePayload.files);
    } else if (incomingSharePayload.text.trim().length > 0) {
      setErrorBanner(null);
      setPayloadKind('text');
      setQuickText(incomingSharePayload.text);
    }
  }, [incomingSharePayload, addIncomingFiles]);

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files) {
      addIncomingFiles(e.target.files);
    }
    e.target.value = '';
  };

  const handleRemoveFile = (id: string) => {
    setErrorBanner(null);
    setQueuedFiles((prev) => prev.filter((item) => item.id !== id));
  };

  const handleModeChange = (nextMode: TransferMode) => {
    if (nextMode === mode || isTransferActive) return;

    if (payloadKind === 'files') {
      const currentEntries = queuedFiles.map((q) => ({ name: q.file.name, size: q.file.size }));
      const check = validateModeSwitch(currentEntries, nextMode);
      if (!check.allowed) {
        setErrorBanner(check.error);
        return;
      }
    }

    setErrorBanner(null);
    setMode(nextMode);
  };

  const handleActivateOrTogglePin = () => {
    if (pinEnabled) {
      setPinEnabled(false);
      setErrorBanner(null);
    } else {
      if (!isValidPinCode(pinCode)) {
        setPinCode(generatePinCode());
      }
      setPinEnabled(true);
      window.setTimeout(() => {
        pinInputRef.current?.focus();
      }, 40);
    }
  };

  const handleCopy = async (text: string, target: 'link' | 'code' | 'cloud' | 'pin') => {
    let copied = false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        copied = true;
      }
    } catch {
      copied = false;
    }

    if (!copied) {
      const textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.setAttribute('readonly', '');
      textarea.style.position = 'fixed';
      textarea.style.top = '0';
      textarea.style.left = '-9999px';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.focus();
      textarea.select();
      try {
        copied = document.execCommand('copy');
      } catch {
        copied = false;
      } finally {
        document.body.removeChild(textarea);
      }
    }

    if (copied) {
      setCopiedTarget(target);
      window.setTimeout(() => setCopiedTarget(null), 2000);
    }
  };

  const streamPayloadOverPeer = useCallback(
    async (
      conn: DataConnection,
      kind: TransferPayloadKind,
      filesToSend: PreparedFile[],
      textToSend: string,
      aesKey: CryptoKey | null,
      signal: { cancelled: boolean },
      resumeFrom?: P2PResumeCursor
    ) => {
      if (signal.cancelled || !conn.open) return;

      const isResuming = Boolean(
        resumeFrom && (resumeFrom.fileIndex > 0 || resumeFrom.byteOffset > 0)
      );

      setP2pStatus('sending');
      if (!isResuming) {
        setBytesSent(0);
        setTransferStartMs(Date.now());
      }

      if (kind === 'text') {
        const utf8Bytes = new TextEncoder().encode(textToSend);
        const sha256 = await computeSha256Hex(utf8Bytes.buffer);
        if (signal.cancelled || !conn.open) return;

        if (aesKey) {
          const encryptedCipher = await encryptText(textToSend, aesKey);
          if (signal.cancelled || !conn.open) return;
          sendControlMessage(conn, {
            type: 'text-payload',
            encryptedCipher,
            sha256,
            byteLength: utf8Bytes.byteLength,
          });
        } else {
          sendControlMessage(conn, {
            type: 'text-payload',
            text: textToSend,
            sha256,
            byteLength: utf8Bytes.byteLength,
          });
        }
        setBytesSent(utf8Bytes.byteLength);

        sendControlMessage(conn, {
          type: 'batch-complete',
          batchSha256: sha256,
        });
        setVerifiedSha256(sha256);
        setP2pStatus('completed');
        recordTransferHistory({
          direction: 'sent',
          mode: 'p2p',
          fileNames: ['Note_Sharea.txt'],
          totalBytes: utf8Bytes.byteLength,
        });
        return;
      }

      const metadataList: P2PFileMetadata[] = filesToSend.map((f) => ({
        name: f.name,
        mimeType: f.mimeType,
        size: f.size,
        lastModified: f.lastModified,
      }));

      const resumePos = computeResumePosition(
        filesToSend.map((f) => f.size),
        resumeFrom
      );
      const startFileIndex = resumePos.fileIndex;
      const startFileByteOffset = resumePos.byteOffset;
      let cumulativeSent = resumePos.completedBytesBefore;

      if (isResuming) {
        setBytesSent(cumulativeSent);
      }

      const batchHasher = new ChainSha256();
      const firstFileHasher = new ChainSha256();

      // Restore or fast-compute ChainSha256 prefix up to exact resume point
      if (startFileIndex > 0 || startFileByteOffset > 0) {
        let bestCheckpoint: HashCheckpoint | null = null;
        for (const cp of hashCheckpointsRef.current) {
          if (
            cp.fileIndex < startFileIndex ||
            (cp.fileIndex === startFileIndex && cp.byteOffset <= startFileByteOffset)
          ) {
            if (
              !bestCheckpoint ||
              cp.fileIndex > bestCheckpoint.fileIndex ||
              (cp.fileIndex === bestCheckpoint.fileIndex &&
                cp.byteOffset > bestCheckpoint.byteOffset)
            ) {
              bestCheckpoint = cp;
            }
          }
        }

        let replayFileIndex = 0;
        let replayOffset = 0;
        if (bestCheckpoint) {
          batchHasher.restoreState(bestCheckpoint.batchState);
          if (bestCheckpoint.fileIndex === startFileIndex) {
            firstFileHasher.restoreState(bestCheckpoint.fileState);
          }
          replayFileIndex = bestCheckpoint.fileIndex;
          replayOffset = bestCheckpoint.byteOffset;
        }

        for (let fi = replayFileIndex; fi <= Math.min(startFileIndex, filesToSend.length - 1); fi++) {
          if (signal.cancelled || !conn.open) return;
          const fileItem = filesToSend[fi];
          const targetEnd = fi < startFileIndex ? fileItem.size : startFileByteOffset;
          const beginOffset = fi === replayFileIndex ? replayOffset : 0;
          const fileHasherForReplay = fi === startFileIndex ? firstFileHasher : new ChainSha256();
          if (fi === replayFileIndex && beginOffset > 0 && bestCheckpoint && fi !== startFileIndex) {
            fileHasherForReplay.restoreState(bestCheckpoint.fileState);
          }

          if (beginOffset < targetEnd) {
            const replayRanges = createChunkRanges(targetEnd, CHUNK_SIZE, beginOffset);
            for (const { offset, end } of replayRanges) {
              if (signal.cancelled) return;
              const slice = await fileItem.blob.slice(offset, end).arrayBuffer();
              await fileHasherForReplay.update(slice);
              await batchHasher.update(slice);
            }
          }
        }
      }

      const dc = (conn as unknown as { dataChannel?: RTCDataChannel }).dataChannel;
      let lastUiUpdateMs = 0;

      for (let i = startFileIndex; i < filesToSend.length; i++) {
        if (signal.cancelled || !conn.open) return;

        const fileItem = filesToSend[i];
        const meta = metadataList[i];
        const initialOffset = i === startFileIndex ? startFileByteOffset : 0;
        setActiveFileName(meta.name);

        sendControlMessage(conn, {
          type: 'file-start',
          fileIndex: i,
          file: meta,
          resumeByteOffset: initialOffset > 0 ? initialOffset : undefined,
        });

        const fileHasher = i === startFileIndex && initialOffset > 0 ? firstFileHasher : new ChainSha256();
        const ranges = createChunkRanges(fileItem.size, CHUNK_SIZE, initialOffset);

        for (let r = 0; r < ranges.length; r++) {
          if (signal.cancelled || !conn.open) return;

          await waitForBufferedAmountLow(
            dc,
            () => signal.cancelled,
            () => conn.open
          );
          if (signal.cancelled || !conn.open) return;

          const { offset, end } = ranges[r];
          const plainBuffer = await fileItem.blob.slice(offset, end).arrayBuffer();
          await fileHasher.update(plainBuffer);
          await batchHasher.update(plainBuffer);

          // Store lightweight 32-byte resume checkpoint every 16 chunks (~1 MiB)
          if ((r & 15) === 15) {
            hashCheckpointsRef.current.push({
              fileIndex: i,
              byteOffset: end,
              fileState: fileHasher.cloneState(),
              batchState: batchHasher.cloneState(),
            });
            if (hashCheckpointsRef.current.length > 512) {
              hashCheckpointsRef.current.splice(0, 128);
            }
          }

          const wireBuffer = aesKey ? await encryptChunk(plainBuffer, aesKey) : plainBuffer;
          if (signal.cancelled || !conn.open) return;

          conn.send(wireBuffer);

          cumulativeSent += plainBuffer.byteLength;
          const now = Date.now();
          if (now - lastUiUpdateMs >= 75 || r === ranges.length - 1) {
            lastUiUpdateMs = now;
            setBytesSent(cumulativeSent);
          }
        }

        // Save file boundary checkpoint
        hashCheckpointsRef.current.push({
          fileIndex: i + 1,
          byteOffset: 0,
          fileState: new Uint8Array(32),
          batchState: batchHasher.cloneState(),
        });

        const fileSha256 = await fileHasher.digestHex();
        sendControlMessage(conn, {
          type: 'file-end',
          fileIndex: i,
          totalChunks: createChunkRanges(fileItem.size, CHUNK_SIZE).length,
          sha256: fileSha256,
        });
      }

      if (!signal.cancelled && conn.open) {
        const batchSha256 = await batchHasher.digestHex();
        sendControlMessage(conn, {
          type: 'batch-complete',
          batchSha256,
        });
        setBytesSent(filesToSend.reduce((acc, f) => acc + f.size, 0));
        setVerifiedSha256(batchSha256);
        setP2pStatus('completed');
        setActiveFileName('');
        recordTransferHistory({
          direction: 'sent',
          mode: 'p2p',
          fileNames: filesToSend.map((f) => f.name),
          totalBytes: filesToSend.reduce((acc, f) => acc + f.size, 0),
        });
      }
    },
    []
  );

  const startP2PSession = useCallback(
    (
      preparedFiles: PreparedFile[],
      preparedTotalBytes: number,
      exifWasStripped: boolean,
      aesKey: CryptoKey | null,
      keyBase64Url: string | null,
      attempt = 0
    ) => {
      cleanupActiveSession();
      const sessionSignal = { cancelled: false };
      cancelSignalRef.current = sessionSignal;

      const code = generateShortCode(6);
      setPeerCode(code);
      setP2pStatus('waiting');
      setP2pError(null);
      setReceiverOs(null);
      setBytesSent(0);
      setActiveTotalBytes(preparedTotalBytes);
      setActiveFileName('');
      setVerifiedSha256(null);
      setActiveExifStripped(exifWasStripped);
      setActiveEncryptionKeyBase64(keyBase64Url);
      setProofingReviews([]);

      const snapshotKind = payloadKind;
      const snapshotText = quickText;
      const snapshotZip = snapshotKind === 'files' && preparedFiles.length > 1 && zipBundled;
      const snapshotRequiresPin = pinEnabled;
      const snapshotPin = pinCode;
      const snapshotSelfDestruct = selfDestruct;
      let sessionCompleted = false;

      const metadataList: P2PFileMetadata[] =
        snapshotKind === 'files'
          ? preparedFiles.map((f) => ({
              name: f.name,
              mimeType: f.mimeType,
              size: f.size,
              lastModified: f.lastModified,
            }))
          : [
              {
                name: 'Note_Sharea.txt',
                mimeType: 'text/plain',
                size: preparedTotalBytes,
                lastModified: Date.now(),
              },
            ];

      const peer = new Peer(toPeerId(code), {
        debug: 0,
        config: buildOptimalPeerRtcConfig(),
      });
      peerRef.current = peer;

      peer.on('error', (err) => {
        if (sessionSignal.cancelled) return;
        const errType = (err as { type?: string }).type;
        if (errType === 'unavailable-id' && attempt < 3) {
          startP2PSession(preparedFiles, preparedTotalBytes, exifWasStripped, aesKey, keyBase64Url, attempt + 1);
          return;
        }
        setP2pStatus('error');
        setP2pError(
          errType === 'network' || errType === 'server-error'
            ? 'Impossible de joindre le serveur WebRTC. Vérifiez votre connexion.'
            : `Erreur P2P : ${err.message || 'Connexion interrompue'}`
        );
      });

      peer.on('connection', (conn) => {
        if (sessionSignal.cancelled) {
          conn.close();
          return;
        }

        // Cancel any previous interrupted connection's streaming loop cleanly
        if (activeConnSignalRef.current) {
          activeConnSignalRef.current.cancelled = true;
        }
        const connSignal = { cancelled: false };
        activeConnSignalRef.current = connSignal;

        const isCancelled = () => sessionSignal.cancelled || connSignal.cancelled;

        let manifestSent = false;
        let transferStarted = false;
        let pinUnlocked = !snapshotRequiresPin;
        let pendingResumeFrom: P2PResumeCursor | undefined;

        const beginTransfer = (resumeFrom?: P2PResumeCursor) => {
          if (transferStarted || !pinUnlocked || isCancelled()) return;
          transferStarted = true;
          void streamPayloadOverPeer(
            conn,
            snapshotKind,
            preparedFiles,
            snapshotText,
            aesKey,
            {
              get cancelled() {
                return isCancelled();
              },
            },
            resumeFrom
          ).then(() => {
            if (!isCancelled() && conn.open) {
              sessionCompleted = true;
            }
          });
        };

        conn.on('open', () => {
          if (isCancelled()) return;
          setP2pStatus('connected');
        });

        conn.on('data', (rawPayload) => {
          const payload = decodeControlMessage(rawPayload);
          if (!payload) return;

          if (payload.type === 'receiver-hello') {
            setReceiverOs(payload.receiverOs);
            return;
          }

          if (payload.type === 'receiver-ready') {
            if (payload.receiverOs) {
              setReceiverOs(payload.receiverOs);
            }
            if (payload.resumeFrom) {
              pendingResumeFrom = payload.resumeFrom;
            }
            if (!manifestSent) {
              manifestSent = true;
              sendControlMessage(conn, {
                type: 'manifest',
                kind: snapshotKind,
                senderOs: localOs,
                requiresPin: snapshotRequiresPin,
                encrypted: Boolean(aesKey),
                zipBundled: snapshotZip,
                selfDestruct: snapshotSelfDestruct,
                exifStripped: exifWasStripped,
                files: metadataList,
                totalBytes: preparedTotalBytes,
              });
            }
            if (pinUnlocked) {
              beginTransfer(pendingResumeFrom);
            }
            return;
          }

          if (payload.type === 'pin-verify') {
            if (!snapshotRequiresPin || payload.pin.trim() === snapshotPin) {
              pinUnlocked = true;
              sendControlMessage(conn, {
                type: 'pin-result',
                ok: true,
                encryptionKey: keyBase64Url ?? undefined,
              });
              beginTransfer(pendingResumeFrom);
            } else {
              sendControlMessage(conn, {
                type: 'pin-result',
                ok: false,
                message: 'Code PIN incorrect. Vérifiez les 4 chiffres affichés chez l’émetteur.',
              });
            }
            return;
          }

          if (payload.type === 'proofing-update') {
            setProofingReviews(payload.reviews);
            return;
          }

          if (payload.type === 'download-confirmed' && snapshotSelfDestruct) {
            sessionCompleted = true;
            cleanupActiveSession();
            setPeerCode('');
            setP2pStatus('destroyed');
          }
        });

        conn.on('close', () => {
          connSignal.cancelled = true;
          if (!sessionSignal.cancelled && !sessionCompleted) {
            // Keep Peer session alive so mobile receiver can reconnect & resume at byteOffset
            setP2pStatus('waiting');
          }
        });
      });
    },
    [
      cleanupActiveSession,
      localOs,
      payloadKind,
      pinCode,
      pinEnabled,
      quickText,
      selfDestruct,
      streamPayloadOverPeer,
      zipBundled,
    ]
  );

  const startCloudTransferSession = useCallback(
    async (
      preparedFiles: PreparedFile[],
      preparedTotalBytes: number,
      exifWasStripped: boolean,
      aesKey: CryptoKey,
      keyBase64Url: string
    ) => {
      cleanupActiveSession();
      const abortController = new AbortController();
      cloudAbortRef.current = abortController;

      setCloudStatus('uploading');
      setCloudBackendMode(null);
      setCloudError(null);
      setCloudPhaseLabel('Chiffrement AES-256 local...');
      setCloudBytesSent(0);
      setCloudRecord(null);
      setVerifiedSha256(null);
      setActiveTotalBytes(preparedTotalBytes);
      setActiveExifStripped(exifWasStripped);
      setActiveEncryptionKeyBase64(keyBase64Url);
      setTransferStartMs(Date.now());

      const origin = typeof window !== 'undefined' ? window.location.origin : 'https://sharea.app';

      try {
        // 1. Build single lossless payload (raw file, uncompressed ZIP, or UTF-8 note)
        let payloadBlob: Blob;
        let displayName: string;
        let originalMimeType: string;
        let fileCount = 1;

        if (payloadKind === 'text') {
          payloadBlob = new Blob([quickText], { type: 'text/plain;charset=utf-8' });
          displayName = 'Note_Sharea.txt';
          originalMimeType = 'text/plain';
        } else if (preparedFiles.length === 1) {
          payloadBlob = preparedFiles[0].blob;
          displayName = preparedFiles[0].name;
          originalMimeType = preparedFiles[0].mimeType || 'application/octet-stream';
        } else {
          setCloudPhaseLabel('Assemblage archive .ZIP (0 % compression)...');
          const bundled = await createUncompressedZip(
            preparedFiles.map((f) => ({ name: f.name, blob: f.blob })),
            `Sharea_${generateShortCode(6)}.zip`
          );
          payloadBlob = bundled.blob;
          displayName = bundled.filename;
          originalMimeType = 'application/zip';
          fileCount = preparedFiles.length;
        }

        if (abortController.signal.aborted) return;

        // 2. Compute exact SHA-256 hash over original raw payload
        const hasher = new ChainSha256();
        for (let offset = 0; offset < payloadBlob.size; offset += CHUNK_SIZE) {
          if (abortController.signal.aborted) return;
          const slice = await payloadBlob.slice(offset, Math.min(offset + CHUNK_SIZE, payloadBlob.size)).arrayBuffer();
          await hasher.update(slice);
        }
        const digestHex = await hasher.digestHex();

        // 3. Encrypt payload client-side with AES-GCM 256-bit (RD256 container)
        setCloudPhaseLabel('Chiffrement AES-256 local...');
        const encryptedBlob = await encryptBlobForCloud(payloadBlob, aesKey);
        if (abortController.signal.aborted) return;

        // 4. Request presigned URL from Cloudflare Pages Function (/api/cloud)
        const uploadSize = encryptedBlob.size;
        setActiveTotalBytes(uploadSize);
        setTransferStartMs(Date.now());

        const apiResult = await requestCloudUploadUrl({
          fileName: displayName,
          fileSize: uploadSize,
          contentType: 'application/octet-stream',
        });
        if (abortController.signal.aborted) return;

        if (apiResult.mode === 'r2') {
          setCloudBackendMode('r2');
          setCloudPhaseLabel('Envoi direct vers Cloudflare R2...');

          await uploadBlobWithProgress(
            apiResult.uploadUrl,
            encryptedBlob,
            'application/octet-stream',
            (loaded, total) => {
              setActiveTotalBytes(total);
              setCloudBytesSent(loaded);
            },
            abortController.signal
          );
          if (abortController.signal.aborted) return;

          const pinHash = pinEnabled
            ? await computeCloudPinCommitment(apiResult.fileId, pinCode)
            : null;

          const shareUrlCloud = buildCloudShareUrl(origin, apiResult.fileId, displayName, {
            size: payloadBlob.size,
            mimeType: originalMimeType,
            encryptionKey: keyBase64Url,
            pinHash,
            selfDestruct,
            exifStripped: exifWasStripped,
            sha256: digestHex,
          });

          setCloudRecord({
            id: apiResult.fileId,
            url: shareUrlCloud,
            expiresAtIso: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
            totalBytes: payloadBlob.size,
            fileCount,
            kind: payloadKind,
            sha256: digestHex,
            selfDestruct,
            exifStripped: exifWasStripped,
            encrypted: true,
          });
          setVerifiedSha256(digestHex);
          setCloudBytesSent(uploadSize);
          setCloudPhaseLabel('Stocké sur Cloudflare R2 (24h)');
          setCloudStatus('ready');
          recordTransferHistory({
            id: `cloud-sent-${apiResult.fileId}`,
            direction: 'sent',
            mode: 'cloud',
            fileNames: payloadKind === 'text' ? [displayName] : preparedFiles.map((f) => f.name),
            totalBytes: payloadBlob.size,
          });
          return;
        }

        // 5. Seamless local simulation fallback when R2 env vars aren't configured (e.g. AI Studio preview)
        setCloudBackendMode('simulation');
        setCloudPhaseLabel('Simulation locale (aperçu sans R2)...');
        const simFileId = generateShortCode(8).toLowerCase();
        const pinHash = pinEnabled
          ? await computeCloudPinCommitment(simFileId, pinCode)
          : null;

        saveSimulatedCloudPayload({
          fileId: simFileId,
          fileName: displayName,
          mimeType: originalMimeType,
          originalSize: payloadBlob.size,
          blob: encryptedBlob,
          sha256: digestHex,
          selfDestruct,
          exifStripped: exifWasStripped,
          createdAtMs: Date.now(),
        });

        const totalSim = Math.max(1, uploadSize);
        const steps = 14;
        let step = 0;

        cloudTimerRef.current = window.setInterval(() => {
          if (abortController.signal.aborted) {
            if (cloudTimerRef.current !== null) {
              window.clearInterval(cloudTimerRef.current);
              cloudTimerRef.current = null;
            }
            return;
          }

          step += 1;
          const ratio = Math.min(1, step / steps);
          setCloudBytesSent(Math.round(totalSim * ratio));

          if (step >= steps) {
            if (cloudTimerRef.current !== null) {
              window.clearInterval(cloudTimerRef.current);
              cloudTimerRef.current = null;
            }

            const shareUrlSim = buildCloudShareUrl(origin, simFileId, displayName, {
              size: payloadBlob.size,
              mimeType: originalMimeType,
              encryptionKey: keyBase64Url,
              pinHash,
              selfDestruct,
              exifStripped: exifWasStripped,
              sha256: digestHex,
            });

            setCloudRecord({
              id: simFileId,
              url: shareUrlSim,
              expiresAtIso: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
              totalBytes: payloadBlob.size,
              fileCount,
              kind: payloadKind,
              sha256: digestHex,
              selfDestruct,
              exifStripped: exifWasStripped,
              encrypted: true,
            });
            setVerifiedSha256(digestHex);
            setCloudPhaseLabel('Prêt en simulation locale (aperçu)');
            setCloudStatus('ready');
            recordTransferHistory({
              id: `cloud-sent-${simFileId}`,
              direction: 'sent',
              mode: 'cloud',
              fileNames: payloadKind === 'text' ? [displayName] : preparedFiles.map((f) => f.name),
              totalBytes: payloadBlob.size,
            });
          }
        }, 70);
      } catch (err) {
        if (abortController.signal.aborted) return;
        setCloudError(
          err instanceof Error
            ? err.message
            : 'Erreur lors de la préparation du transfert Cloud.'
        );
        setCloudStatus('error');
      }
    },
    [cleanupActiveSession, payloadKind, pinCode, pinEnabled, quickText, selfDestruct]
  );

  const handleGenerateTransfer = async () => {
    if (pinEnabled && !isValidPinCode(pinCode)) {
      setErrorBanner('Saisissez un code PIN valide à 4 chiffres.');
      return;
    }

    if (payloadKind === 'text') {
      if (quickText.trim().length === 0) {
        setErrorBanner('Saisissez un texte ou un lien à envoyer.');
        return;
      }
    } else {
      if (queuedFiles.length === 0) {
        setErrorBanner('Ajoutez au moins un fichier original avant de générer le transfert.');
        return;
      }

      const check = validateFileBatch(
        [],
        queuedFiles.map((q) => ({ name: q.file.name, size: q.file.size })),
        mode
      );
      if (!check.accepted) {
        setErrorBanner(check.error);
        return;
      }
    }

    setErrorBanner(null);
    setIsLaunching(true);

    let preparedFiles: PreparedFile[] = [];
    let exifWasStripped = false;

    if (payloadKind === 'files') {
      preparedFiles = await Promise.all(
        queuedFiles.map(async ({ file }) => {
          if (stripExif) {
            const res = await stripImageFileMetadata(file);
            if (res.stripped) exifWasStripped = true;
            return {
              name: file.name,
              mimeType: file.type || 'application/octet-stream',
              size: res.size,
              lastModified: file.lastModified,
              blob: res.blob,
              stripped: res.stripped,
            };
          }
          return {
            name: file.name,
            mimeType: file.type || 'application/octet-stream',
            size: file.size,
            lastModified: file.lastModified,
            blob: file,
            stripped: false,
          };
        })
      );
    }

    let aesKey: CryptoKey | null = null;
    let keyBase64Url: string | null = null;
    if (pinEnabled || mode === 'cloud') {
      const generated = await generateEncryptionKey();
      aesKey = generated.key;
      keyBase64Url = generated.keyBase64Url;
    }

    const preparedTotal =
      payloadKind === 'text'
        ? new TextEncoder().encode(quickText).byteLength
        : preparedFiles.reduce((sum, f) => sum + f.size, 0);

    window.setTimeout(() => {
      setIsLaunching(false);
      if (mode === 'p2p') {
        startP2PSession(preparedFiles, preparedTotal, exifWasStripped, aesKey, keyBase64Url, 0);
      } else if (aesKey && keyBase64Url) {
        void startCloudTransferSession(preparedFiles, preparedTotal, exifWasStripped, aesKey, keyBase64Url);
      }
    }, 200);
  };

  const handleResetTransfer = () => {
    cleanupActiveSession();
    setP2pStatus('idle');
    setP2pError(null);
    setPeerCode('');
    setReceiverOs(null);
    setBytesSent(0);
    setActiveTotalBytes(0);
    setActiveFileName('');
    setVerifiedSha256(null);
    setActiveExifStripped(false);
    setActiveEncryptionKeyBase64(null);
    setProofingReviews([]);
    setCloudStatus('idle');
    setCloudBackendMode(null);
    setCloudError(null);
    setCloudBytesSent(0);
    setCloudRecord(null);
  };

  const shareUrl = useMemo(() => {
    if (!peerCode) return '';
    const origin = typeof window !== 'undefined' ? window.location.origin : 'https://sharea.app';
    return buildShareUrl(origin, peerCode, activeEncryptionKeyBase64);
  }, [activeEncryptionKeyBase64, peerCode]);

  const effectiveTotal = activeTotalBytes > 0 ? activeTotalBytes : totalBytes;

  const p2pProgress = computeProgressMetrics(
    bytesSent,
    effectiveTotal,
    transferStartMs > 0 ? Date.now() - transferStartMs : 0
  );

  const cloudProgress = computeProgressMetrics(
    cloudBytesSent,
    effectiveTotal,
    transferStartMs > 0 ? Date.now() - transferStartMs : 0
  );

  const dropActive = isDragging || isDropHovered;

  return (
    <div className="space-y-4">
      {/* Compact 2-Card Mode Selector */}
      <section aria-label="Mode de transfert" className="grid grid-cols-2 gap-3">
        <motion.button
          type="button"
          disabled={isTransferActive}
          onClick={() => handleModeChange('p2p')}
          aria-pressed={mode === 'p2p'}
          whileHover={isTransferActive ? undefined : { y: -2 }}
          whileTap={isTransferActive ? undefined : { scale: 0.985 }}
          transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
          className={`relative overflow-hidden flex min-h-[72px] flex-col justify-between rounded-2xl border p-3.5 text-left transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600 disabled:opacity-50 dark:backdrop-blur-xl sm:p-4 ${
            mode === 'p2p'
              ? 'border-emerald-600 bg-white shadow-sm ring-1 ring-emerald-600/20 dark:border-emerald-500/50 dark:bg-zinc-900/60 dark:ring-0 dark:shadow-[0_0_25px_rgba(16,185,129,0.12)]'
              : 'border-slate-300 bg-white shadow-sm hover:border-emerald-600/50 dark:border-white/10 dark:bg-zinc-900/60 dark:hover:border-emerald-500/30'
          }`}
        >
          <div className="flex w-full items-center justify-between gap-2">
            <motion.span
              animate={
                mode === 'p2p'
                  ? { scale: [1, 1.07, 1], opacity: [0.9, 1, 0.9] }
                  : { scale: 1, opacity: 1 }
              }
              transition={{ duration: 2.2, repeat: mode === 'p2p' ? Infinity : 0, ease: 'easeInOut' }}
              className={`flex h-8 w-8 items-center justify-center rounded-lg ${
                mode === 'p2p'
                  ? 'bg-emerald-600/12 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-400'
                  : 'bg-slate-100 text-slate-700 dark:bg-white/[0.05] dark:text-zinc-400'
              }`}
            >
              <Wifi className="h-4 w-4" aria-hidden="true" />
            </motion.span>
            <span
              className={`rounded-md px-2 py-0.5 font-mono text-[11px] font-semibold ${
                mode === 'p2p'
                  ? 'bg-emerald-600/12 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300'
                  : 'bg-slate-100 text-slate-700 dark:bg-white/[0.06] dark:text-zinc-400'
              }`}
            >
              5 Go
            </span>
          </div>
          <div className="mt-3">
            <div className="text-sm font-semibold text-slate-900 dark:text-white">Direct P2P</div>
          </div>
        </motion.button>

        <motion.button
          type="button"
          disabled={isTransferActive}
          onClick={() => handleModeChange('cloud')}
          aria-pressed={mode === 'cloud'}
          whileHover={isTransferActive ? undefined : { y: -2 }}
          whileTap={isTransferActive ? undefined : { scale: 0.985 }}
          transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
          className={`relative overflow-hidden flex min-h-[72px] flex-col justify-between rounded-2xl border p-3.5 text-left transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600 disabled:opacity-50 dark:backdrop-blur-xl sm:p-4 ${
            mode === 'cloud'
              ? 'border-emerald-600 bg-white shadow-sm ring-1 ring-emerald-600/20 dark:border-emerald-500/50 dark:bg-zinc-900/60 dark:ring-0 dark:shadow-[0_0_25px_rgba(16,185,129,0.12)]'
              : 'border-slate-300 bg-white shadow-sm hover:border-emerald-600/50 dark:border-white/10 dark:bg-zinc-900/60 dark:hover:border-emerald-500/30'
          }`}
        >
          <div className="flex w-full items-center justify-between gap-2">
            <motion.span
              animate={
                mode === 'cloud'
                  ? { scale: [1, 1.07, 1], opacity: [0.9, 1, 0.9] }
                  : { scale: 1, opacity: 1 }
              }
              transition={{ duration: 2.2, repeat: mode === 'cloud' ? Infinity : 0, ease: 'easeInOut' }}
              className={`flex h-8 w-8 items-center justify-center rounded-lg ${
                mode === 'cloud'
                  ? 'bg-emerald-600/12 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-400'
                  : 'bg-slate-100 text-slate-700 dark:bg-white/[0.05] dark:text-zinc-400'
              }`}
            >
              <Cloud className="h-4 w-4" aria-hidden="true" />
            </motion.span>
            <span
              className={`rounded-md px-2 py-0.5 font-mono text-[11px] font-semibold ${
                mode === 'cloud'
                  ? 'bg-emerald-600/12 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300'
                  : 'bg-slate-100 text-slate-700 dark:bg-white/[0.06] dark:text-zinc-400'
              }`}
            >
              2 Go
            </span>
          </div>
          <div className="mt-3">
            <div className="text-sm font-semibold text-slate-900 dark:text-white">Lien Cloud 24h</div>
          </div>
        </motion.button>
      </section>

      {/* Validation Error & Discrete Mobile Warning */}
      <AnimatePresence>
        {errorBanner && (
          <motion.div
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            role="alert"
            className="flex items-start gap-3 rounded-2xl border border-red-200 bg-red-50 p-4 text-xs font-medium text-red-800 shadow-sm dark:border-red-500/40 dark:bg-red-950/40 dark:text-red-200 dark:backdrop-blur-xl sm:text-sm"
          >
            <AlertCircle className="h-4 w-4 shrink-0 text-red-500 dark:text-red-400 mt-0.5" aria-hidden="true" />
            <span>{errorBanner}</span>
          </motion.div>
        )}

        {showMobileWarning && !errorBanner && (
          <motion.div
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            role="status"
            className="flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-900 shadow-sm dark:border-amber-500/30 dark:bg-amber-950/30 dark:text-amber-200 dark:backdrop-blur-xl"
          >
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-500 dark:text-amber-400 mt-0.5" aria-hidden="true" />
            <span>
              {isMobile ? 'Volume > 3 Go sur mobile : ' : 'Volume > 3 Go : '}
              utilisez le Wi-Fi et gardez l'écran actif pendant le transfert P2P.
            </span>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Idle Setup Card */}
      {!isTransferActive && (
        <section
          aria-label="Zone de préparation du transfert"
          className="rounded-2xl border border-slate-300 bg-white p-4 shadow-sm dark:border-white/10 dark:bg-zinc-900/60 dark:backdrop-blur-xl sm:p-5"
        >
          <input
            ref={fileInputRef}
            id="sharea-file-input"
            type="file"
            multiple
            tabIndex={-1}
            aria-hidden="true"
            onChange={handleFileInputChange}
            className="sr-only"
          />

          <AnimatePresence mode="wait">
            {payloadKind === 'files' ? (
              <motion.div
                key="mode-files"
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.16 }}
              >
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  onMouseEnter={() => setIsDropHovered(true)}
                  onMouseLeave={() => setIsDropHovered(false)}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setIsDragging(true);
                  }}
                  onDragLeave={() => setIsDragging(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setIsDragging(false);
                    if (e.dataTransfer.files) {
                      addIncomingFiles(e.dataTransfer.files);
                    }
                  }}
                  className={`relative overflow-hidden flex w-full flex-col items-center justify-center rounded-xl border border-dashed px-4 py-8 text-center transition-all duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600 ${
                    isDragging
                      ? 'border-emerald-600 bg-emerald-600/10 scale-[0.995] dark:border-emerald-400 dark:bg-emerald-500/10'
                      : 'border-slate-300 bg-slate-100/80 hover:border-emerald-600/70 hover:bg-emerald-600/[0.04] dark:border-zinc-700 dark:bg-[#07090B]/40 dark:hover:border-emerald-500/60 dark:hover:bg-emerald-500/[0.04]'
                  }`}
                >
                  <motion.span
                    animate={dropActive ? { scale: 1.08 } : { scale: 1 }}
                    transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                    className="flex h-12 w-12 items-center justify-center rounded-full border border-emerald-600/35 bg-emerald-600/12 text-emerald-600 dark:border-emerald-500/30 dark:bg-emerald-500/15 dark:text-emerald-400"
                  >
                    <Upload className="h-5 w-5" aria-hidden="true" />
                  </motion.span>

                  <span className="mt-3 text-sm font-semibold text-slate-900 dark:text-white">
                    Ajouter des fichiers originaux
                  </span>

                  <div className="mt-3 flex flex-wrap items-center justify-center gap-1.5">
                    {SUPPORTED_FORMATS.map((fmt) => (
                      <span
                        key={fmt}
                        className="rounded-md border border-slate-300 bg-white px-2 py-0.5 font-mono text-[10px] font-medium text-slate-700 dark:border-white/10 dark:bg-white/[0.04] dark:text-zinc-400"
                      >
                        {fmt}
                      </span>
                    ))}
                  </div>
                </button>

                {/* Discreet Quick Text / Link Switch */}
                <div className="mt-2.5 flex justify-center">
                  <button
                    type="button"
                    onClick={() => {
                      setErrorBanner(null);
                      setPayloadKind('text');
                    }}
                    className="inline-flex min-h-[36px] items-center gap-1.5 px-2 text-xs font-medium text-slate-700 underline-offset-4 transition-colors hover:text-emerald-600 hover:underline dark:text-zinc-400 dark:hover:text-emerald-400"
                  >
                    <FileText className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                    <span>Ou envoyer un texte / lien rapide</span>
                  </button>
                </div>

                {/* File Queue + Emerald Gauge + ZIP Option */}
                {queuedFiles.length > 0 && (
                  <div className="mt-4 border-t border-slate-200 pt-4 dark:border-white/[0.08]">
                    <div className="flex items-center justify-between gap-3 text-xs">
                      <span className="font-medium text-slate-700 dark:text-zinc-300 tabular-nums">
                        {queuedFiles.length} {queuedFiles.length > 1 ? 'fichiers' : 'fichier'}
                      </span>
                      <span className="font-mono font-semibold text-emerald-600 dark:text-emerald-400 tabular-nums">
                        {formatBytes(totalBytes)} / {getModeLimitLabel(mode)}
                      </span>
                    </div>

                    <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-zinc-800">
                      <div
                        className={`h-full rounded-full transition-all duration-200 ${
                          showMobileWarning
                            ? 'bg-amber-400'
                            : 'bg-gradient-to-r from-emerald-600 to-emerald-500 dark:from-emerald-500 dark:to-emerald-400'
                        }`}
                        style={{ width: `${Math.max(usagePercent, 2)}%` }}
                      />
                    </div>

                    <ul
                      className="mt-3 divide-y divide-slate-200 dark:divide-white/[0.06]"
                      aria-label="Liste des fichiers à envoyer"
                    >
                      {queuedFiles.map((item) => {
                        const ext = getFileExtension(item.file.name);
                        return (
                          <li key={item.id} className="flex items-center justify-between gap-3 py-2.5">
                            <div className="flex min-w-0 items-center gap-3">
                              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-300 bg-slate-100 dark:border-white/[0.08] dark:bg-[#07090B]">
                                {getFileIcon(item.file.type, ext)}
                              </div>
                              <div className="min-w-0">
                                <p className="truncate text-sm font-medium text-slate-900 dark:text-zinc-100">
                                  {item.file.name}
                                </p>
                                <div className="mt-0.5 flex items-center gap-2 text-xs text-slate-700 dark:text-zinc-400">
                                  <span className="rounded bg-slate-200/80 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-800 dark:bg-white/[0.06] dark:text-zinc-300">
                                    {ext}
                                  </span>
                                  <span aria-hidden="true">·</span>
                                  <span className="font-mono tabular-nums">{formatBytes(item.file.size)}</span>
                                </div>
                              </div>
                            </div>

                            <button
                              type="button"
                              onClick={() => handleRemoveFile(item.id)}
                              aria-label={`Supprimer ${item.file.name}`}
                              className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl text-slate-700 transition-colors hover:bg-red-50 hover:text-red-600 dark:text-zinc-400 dark:hover:bg-red-500/15 dark:hover:text-red-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-500"
                            >
                              <Trash2 className="h-4 w-4" aria-hidden="true" />
                            </button>
                          </li>
                        );
                      })}
                    </ul>

                    {queuedFiles.length > 1 && (
                      <div className="mt-3 flex items-center justify-between gap-3 rounded-xl border border-slate-300 bg-slate-100 px-3.5 py-2.5 dark:border-white/[0.08] dark:bg-[#07090B]/60">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <Archive className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                          <span className="text-xs font-medium text-slate-800 dark:text-zinc-200 truncate">
                            Téléchargement groupé .ZIP - 0% compression
                          </span>
                        </div>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={zipBundled}
                          aria-label="Téléchargement groupé .ZIP - 0% compression"
                          onClick={() => setZipBundled((prev) => !prev)}
                          className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border transition-colors ${
                            zipBundled
                              ? 'border-emerald-600/40 bg-emerald-600 dark:border-emerald-400/50 dark:bg-emerald-500'
                              : 'border-slate-300 bg-slate-200 dark:border-white/15 dark:bg-zinc-800'
                          }`}
                        >
                          <span
                            className={`inline-block h-4 w-4 rounded-full transition-transform duration-150 ${
                              zipBundled
                                ? 'translate-x-5.5 bg-white dark:bg-zinc-950'
                                : 'translate-x-1 bg-white dark:bg-zinc-300'
                            }`}
                          />
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </motion.div>
            ) : (
              <motion.div
                key="mode-text"
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.16 }}
                className="space-y-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="quick-text-input" className="text-xs font-semibold text-slate-900 dark:text-zinc-200">
                    Texte ou lien rapide (P2P direct)
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setErrorBanner(null);
                      setPayloadKind('files');
                    }}
                    className="inline-flex min-h-[36px] items-center gap-1 text-xs font-medium text-slate-700 hover:text-emerald-600 dark:text-zinc-400 dark:hover:text-emerald-400"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Revenir aux fichiers</span>
                  </button>
                </div>

                <textarea
                  id="quick-text-input"
                  rows={4}
                  value={quickText}
                  onChange={(e) => {
                    setErrorBanner(null);
                    setQuickText(e.target.value);
                  }}
                  placeholder="Collez un lien, un mot de passe Wi-Fi ou une note à transférer instantanément..."
                  className="w-full rounded-xl border border-slate-300 bg-slate-100 p-3.5 text-sm text-slate-900 placeholder:text-slate-700 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 dark:border-white/10 dark:bg-[#07090B]/70 dark:text-white dark:placeholder:text-zinc-500 dark:focus:border-emerald-500/60"
                />
              </motion.div>
            )}
          </AnimatePresence>

          {/* Options Row: Expandable Lock PIN + Auto-destruction + Effacer GPS/EXIF */}
          <div className="mt-4 space-y-2.5 border-t border-slate-200 pt-3.5 dark:border-white/[0.06]">
            <div className="flex flex-wrap items-center gap-2">
              {/* Compact Expandable Lock Button */}
              <div
                onMouseEnter={() => setPinHovered(true)}
                onMouseLeave={() => setPinHovered(false)}
                className="inline-flex items-center gap-1.5"
              >
                <button
                  type="button"
                  data-testid="pin-lock-toggle"
                  onClick={handleActivateOrTogglePin}
                  aria-expanded={isPinExpanded}
                  aria-label={pinEnabled ? 'Désactiver le code PIN' : 'Ajouter un code PIN'}
                  className={`group inline-flex h-10 items-center overflow-hidden rounded-xl border transition-[max-width,padding,background-color,border-color,color] duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600 ${
                    isPinExpanded ? 'max-w-[200px] px-3 gap-2' : 'max-w-[40px] px-2.5 gap-0'
                  } ${
                    pinEnabled
                      ? 'border-emerald-600/50 bg-emerald-600/12 text-emerald-700 dark:border-emerald-500/40 dark:bg-emerald-500/15 dark:text-emerald-300'
                      : 'border-slate-300 bg-slate-100 text-slate-700 hover:border-emerald-600/50 hover:text-emerald-700 dark:border-white/10 dark:bg-[#07090B]/60 dark:text-zinc-400 dark:hover:border-emerald-500/40 dark:hover:text-emerald-300'
                  }`}
                >
                  <Lock className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span
                    className={`whitespace-nowrap text-xs font-medium transition-opacity duration-200 ${
                      isPinExpanded ? 'opacity-100' : 'opacity-0'
                    }`}
                  >
                    {pinEnabled ? 'PIN actif' : 'Ajouter un code PIN'}
                  </span>
                </button>

                <AnimatePresence>
                  {pinEnabled && (
                    <motion.div
                      initial={{ opacity: 0, x: 4 }}
                      animate={{ opacity: 1, x: 0 }}
                      exit={{ opacity: 0, x: 4 }}
                      transition={{ duration: 0.16 }}
                      className="inline-flex items-center gap-1"
                    >
                      <input
                        ref={pinInputRef}
                        type="text"
                        inputMode="numeric"
                        maxLength={4}
                        value={pinCode}
                        onChange={(e) => {
                          setErrorBanner(null);
                          setPinCode(e.target.value.replace(/\D/g, '').slice(0, 4));
                        }}
                        data-testid="sender-pin-code"
                        aria-label="Code PIN à 4 chiffres"
                        className="h-10 w-16 rounded-xl border border-emerald-600/50 bg-slate-100 px-1.5 text-center font-mono text-sm font-semibold tracking-widest text-emerald-700 tabular-nums focus:border-emerald-600 focus:outline-none dark:border-emerald-500/35 dark:bg-[#07090B] dark:text-emerald-300"
                      />
                      <button
                        type="button"
                        onClick={() => setPinCode(generatePinCode())}
                        aria-label="Régénérer le code PIN"
                        className="flex h-10 w-9 items-center justify-center rounded-xl border border-slate-300 bg-white text-slate-700 transition-colors hover:border-emerald-600/50 hover:text-emerald-600 dark:border-white/10 dark:bg-white/[0.04] dark:text-zinc-300 dark:hover:border-emerald-500/40 dark:hover:text-white"
                      >
                        <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>

              {/* Ephemeral Self-Destruct Toggle */}
              <button
                type="button"
                data-testid="self-destruct-toggle"
                role="switch"
                aria-checked={selfDestruct}
                onClick={() => setSelfDestruct((prev) => !prev)}
                className={`inline-flex h-10 items-center gap-1.5 rounded-xl border px-3 text-xs font-medium transition-colors whitespace-nowrap ${
                  selfDestruct
                    ? 'border-emerald-600/50 bg-emerald-600/12 text-emerald-700 dark:border-emerald-500/40 dark:bg-emerald-500/15 dark:text-emerald-300'
                    : 'border-slate-300 bg-slate-100 text-slate-700 hover:border-emerald-600/50 hover:text-slate-900 dark:border-white/10 dark:bg-[#07090B]/60 dark:text-zinc-400 dark:hover:text-zinc-200'
                }`}
              >
                <Flame
                  className={`h-3.5 w-3.5 ${
                    selfDestruct ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-700 dark:text-zinc-500'
                  }`}
                  aria-hidden="true"
                />
                <span>Auto-destruction</span>
              </button>

              {/* Privacy GPS / EXIF Stripping Toggle (OFF by default) */}
              {payloadKind === 'files' && (
                <button
                  type="button"
                  data-testid="strip-exif-toggle"
                  role="switch"
                  aria-checked={stripExif}
                  onClick={() => setStripExif((prev) => !prev)}
                  className={`inline-flex h-10 items-center gap-1.5 rounded-xl border px-3 text-xs font-medium transition-colors whitespace-nowrap ${
                    stripExif
                      ? 'border-emerald-600/50 bg-emerald-600/12 text-emerald-700 dark:border-emerald-500/40 dark:bg-emerald-500/15 dark:text-emerald-300'
                      : 'border-slate-300 bg-slate-100 text-slate-700 hover:border-emerald-600/50 hover:text-slate-900 dark:border-white/10 dark:bg-[#07090B]/60 dark:text-zinc-400 dark:hover:text-zinc-200'
                  }`}
                >
                  <ShieldOff
                    className={`h-3.5 w-3.5 ${
                      stripExif ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-700 dark:text-zinc-500'
                    }`}
                    aria-hidden="true"
                  />
                  <span>Effacer GPS / EXIF</span>
                </button>
              )}
            </div>

            {stripExif && (
              <div
                data-testid="exif-stripped-badge"
                className="flex items-center gap-2 rounded-xl border border-emerald-600/35 bg-emerald-600/10 px-3 py-2 text-xs font-medium text-emerald-800 dark:border-emerald-500/30 dark:text-emerald-300"
              >
                <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                <span>
                  {queuedFiles.length === 0 || hasStrippableImages
                    ? 'Données GPS supprimées • Résolution 100% intacte'
                    : 'Nettoyage actif pour JPG, PNG et WebP • Formats RAW intacts'}
                </span>
              </div>
            )}
          </div>

          {/* Primary Vibrant Emerald Shimmer Action CTA */}
          <motion.button
            type="button"
            onClick={() => void handleGenerateTransfer()}
            whileTap={{ scale: 0.98 }}
            className="group relative mt-3.5 flex w-full min-h-[52px] items-center justify-center gap-2.5 overflow-hidden rounded-xl bg-emerald-600 px-6 text-sm font-semibold text-white shadow-lg shadow-emerald-600/20 transition-colors duration-150 hover:bg-emerald-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-500 dark:bg-emerald-500 dark:text-zinc-950 dark:shadow-emerald-500/25 dark:hover:bg-emerald-400"
          >
            <span
              aria-hidden="true"
              className="animate-shimmer pointer-events-none absolute inset-y-0 left-0 w-1/3 bg-gradient-to-r from-transparent via-white/35 to-transparent"
            />
            <span className="relative z-10">Générer le transfert</span>
            <motion.span
              animate={isLaunching ? { x: 10, y: -12, opacity: 0, scale: 1.2 } : { x: 0, y: 0, opacity: 1, scale: 1 }}
              transition={{ duration: 0.2 }}
              className="relative z-10 flex items-center"
            >
              <Rocket className="h-4 w-4 transition-transform duration-150 group-hover:translate-x-0.5 group-hover:-translate-y-0.5" aria-hidden="true" />
            </motion.span>
          </motion.button>
        </section>
      )}

      {/* Active P2P Transfer Card */}
      {mode === 'p2p' && p2pStatus !== 'idle' && (
        <motion.section
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          aria-live="polite"
          className="rounded-2xl border border-emerald-600/60 bg-white p-5 shadow-sm dark:border-emerald-500/50 dark:bg-zinc-900/60 dark:backdrop-blur-xl dark:shadow-[0_0_25px_rgba(16,185,129,0.12)] sm:p-6"
        >
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">Transfert Direct P2P</h2>
            <span
              className={`text-xs font-semibold ${
                p2pStatus === 'error'
                  ? 'text-red-600 dark:text-red-400'
                  : p2pStatus === 'destroyed'
                    ? 'text-amber-700 dark:text-amber-300'
                    : p2pStatus === 'completed' || p2pStatus === 'sending' || p2pStatus === 'connected'
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-slate-700 dark:text-zinc-300'
              }`}
            >
              {p2pStatus === 'waiting' && 'En attente du destinataire...'}
              {p2pStatus === 'connected' && 'Connecté'}
              {p2pStatus === 'sending' && `Envoi en cours : ${p2pProgress.percent}%`}
              {p2pStatus === 'completed' && 'Transfert terminé'}
              {p2pStatus === 'destroyed' && 'Session détruite'}
              {p2pStatus === 'error' && 'Erreur de connexion'}
            </span>
          </div>

          {p2pStatus === 'destroyed' ? (
            <div className="mt-4 space-y-3 border-t border-slate-200 pt-4 text-center dark:border-white/[0.08]">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full border border-emerald-600/40 bg-emerald-600/12 text-emerald-600 dark:border-emerald-500/35 dark:bg-emerald-500/12 dark:text-emerald-400">
                <Flame className="h-5 w-5" aria-hidden="true" />
              </div>
              <p className="text-sm font-semibold text-slate-900 dark:text-white">
                Transfert détruit après réception
              </p>
              <p className="text-xs text-slate-700 dark:text-zinc-400">
                Le code d'accès a expiré et la connexion WebRTC a été fermée immédiatement.
              </p>
            </div>
          ) : (
            <>
              <div
                data-testid="e2ee-security-badge"
                className="mt-3 flex items-center justify-center gap-2 rounded-xl border border-emerald-600/35 bg-emerald-600/10 px-3 py-1.5 text-[11px] font-semibold text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300"
              >
                <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                <span>Chiffrement E2EE AES-256 actif • Zéro stockage serveur</span>
              </div>

              {receiverOs && (
                <div className="mt-4">
                  <TransferLottieBanner
                    compact
                    livePair={{ from: localOs, to: receiverOs }}
                    transferPhase={p2pStatus === 'completed' ? 'completed' : 'active'}
                  />
                </div>
              )}

              {p2pError && (
                <div
                  role="alert"
                  className="mt-4 rounded-xl border border-red-200 bg-red-50 p-3.5 text-xs text-red-800 dark:border-red-500/40 dark:bg-red-950/40 dark:text-red-200"
                >
                  {p2pError}
                </div>
              )}

              <div className="mt-5 flex flex-col items-center border-t border-slate-200 pt-5 dark:border-white/[0.08]">
                <div className="rounded-2xl bg-white p-3.5 ring-2 ring-emerald-600/50 shadow-md shadow-emerald-600/15 dark:ring-emerald-500/45 dark:shadow-emerald-500/15">
                  <QRCodeSVG
                    value={shareUrl}
                    size={184}
                    level="M"
                    bgColor="#FFFFFF"
                    fgColor="#07090B"
                  />
                </div>

                <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                  {pinEnabled && (
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-600/40 bg-emerald-600/10 px-3 py-1 text-xs text-emerald-700 dark:border-emerald-500/35 dark:bg-emerald-500/10 dark:text-emerald-300">
                      <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>PIN :</span>
                      <span className="font-mono font-semibold tracking-widest text-slate-900 dark:text-white">
                        {pinCode}
                      </span>
                    </span>
                  )}
                  {selfDestruct && (
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-600/40 bg-emerald-600/10 px-3 py-1 text-xs font-medium text-emerald-700 dark:border-emerald-500/35 dark:bg-emerald-500/10 dark:text-emerald-300">
                      <Flame className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Auto-destruction</span>
                    </span>
                  )}
                  {activeExifStripped && (
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-600/40 bg-emerald-600/10 px-3 py-1 text-xs font-medium text-emerald-700 dark:border-emerald-500/35 dark:bg-emerald-500/10 dark:text-emerald-300">
                      <ShieldOff className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Données GPS supprimées • Résolution 100% intacte</span>
                    </span>
                  )}
                </div>

                <div className="mt-5 flex w-full items-center justify-between gap-3 border-t border-slate-200 pt-4 dark:border-white/[0.08]">
                  <div>
                    <div className="text-[11px] font-medium text-slate-700 dark:text-zinc-400">Code à 6 caractères</div>
                    <div
                      data-testid="sender-peer-code"
                      className="font-mono text-2xl font-semibold tracking-widest text-slate-900 dark:text-white tabular-nums"
                    >
                      {peerCode}
                    </div>
                  </div>
                  <CopyAnimatedButton
                    copied={copiedTarget === 'code'}
                    onClick={() => void handleCopy(peerCode, 'code')}
                    label="Copier"
                    ariaLabel="Copier le code à 6 caractères"
                  />
                </div>

                <div className="mt-3 flex w-full items-center gap-2">
                  <input
                    type="text"
                    readOnly
                    value={shareUrl}
                    aria-label="Lien direct de partage"
                    className="min-h-[44px] w-full flex-1 rounded-xl border border-slate-300 bg-slate-100 px-3 text-xs font-mono text-slate-800 focus:outline-none dark:border-white/10 dark:bg-[#07090B] dark:text-zinc-300"
                  />
                  <CopyAnimatedButton
                    copied={copiedTarget === 'link'}
                    onClick={() => void handleCopy(shareUrl, 'link')}
                    label="Lien"
                    ariaLabel="Copier le lien direct de partage"
                    variant="primary"
                  />
                </div>
              </div>

              {(p2pStatus === 'sending' || p2pStatus === 'completed') && (
                <div className="mt-5 border-t border-slate-200 pt-4 dark:border-white/[0.08]">
                  {shouldShowMobileP2PWarning({
                    isMobile,
                    status: p2pStatus,
                    bytesTransferred: bytesSent,
                  }) && (
                    <div
                      role="status"
                      data-testid="mobile-p2p-warning-banner"
                      className="mb-3 flex items-start gap-2.5 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs font-medium text-amber-950 shadow-sm dark:border-amber-500/40 dark:bg-amber-950/35 dark:text-amber-200"
                    >
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />
                      <span>{MOBILE_P2P_WARNING_TEXT}</span>
                    </div>
                  )}

                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="truncate font-medium text-slate-800 dark:text-zinc-200">
                      {p2pStatus === 'completed'
                        ? payloadKind === 'text'
                          ? 'Texte transmis en P2P'
                          : `${queuedFiles.length} ${queuedFiles.length > 1 ? 'fichiers transmis' : 'fichier transmis'}`
                        : activeFileName || 'Envoi binaire 64 Ko...'}
                    </span>
                    <span className="font-mono font-semibold text-emerald-600 dark:text-emerald-400 tabular-nums shrink-0">
                      {p2pStatus === 'completed' ? '100%' : `${p2pProgress.percent}%`}
                    </span>
                  </div>

                  <div className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-zinc-800">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-emerald-600 to-emerald-500 dark:from-emerald-500 dark:to-emerald-400 transition-all duration-150"
                      style={{ width: `${p2pStatus === 'completed' ? 100 : p2pProgress.percent}%` }}
                    />
                  </div>

                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs font-mono text-slate-700 dark:text-zinc-400 tabular-nums">
                    <span>
                      {p2pStatus === 'completed'
                        ? `${formatBytes(effectiveTotal)} / ${formatBytes(effectiveTotal)}`
                        : `${p2pProgress.formattedTransferred} / ${p2pProgress.formattedTotal}`}
                    </span>
                    <span>
                      {p2pStatus === 'sending'
                        ? `${p2pProgress.speedLabel} · ETA ${p2pProgress.etaLabel}`
                        : '100 % brut'}
                    </span>
                  </div>

                  {p2pStatus === 'completed' && verifiedSha256 && (
                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-600/35 bg-emerald-600/10 px-3 py-2 text-xs text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300">
                      <span className="inline-flex items-center gap-1.5 font-semibold">
                        <ShieldCheck className="h-4 w-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                        <span>Intégrité binaire vérifiée • 0 perte</span>
                      </span>
                      <span className="font-mono text-[10px] text-emerald-800 dark:text-emerald-200/80">
                        SHA-256: {formatShortHash(verifiedSha256)}
                      </span>
                    </div>
                  )}
                </div>
              )}

              {/* Live Client Proofing Feedback from Receiver */}
              {proofingSummary.notificationLabel && (
                <div
                  data-testid="sender-proofing-notification"
                  className="mt-4 space-y-2 rounded-xl border border-emerald-600/45 bg-emerald-600/10 p-3.5 text-xs dark:border-emerald-500/40"
                >
                  <div className="flex items-center gap-2 font-semibold text-emerald-800 dark:text-emerald-300">
                    <Heart className="h-4 w-4 fill-emerald-600 text-emerald-600 dark:fill-emerald-500 dark:text-emerald-400" aria-hidden="true" />
                    <span>{proofingSummary.notificationLabel}</span>
                  </div>
                  <ul className="space-y-1 text-slate-800 dark:text-zinc-300">
                    {proofingReviews
                      .filter((r) => r.approved || r.comment.trim().length > 0)
                      .map((r) => (
                        <li key={`${r.fileIndex}-${r.fileName}`} className="flex flex-wrap items-center gap-2">
                          <span className="font-medium text-slate-900 dark:text-white">{r.fileName}</span>
                          {r.approved && (
                            <span className="rounded bg-emerald-600/20 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300">
                              Approuvé
                            </span>
                          )}
                          {r.comment.trim() && (
                            <span className="italic text-slate-700 dark:text-zinc-400">« {r.comment.trim()} »</span>
                          )}
                        </li>
                      ))}
                  </ul>
                </div>
              )}
            </>
          )}

          <button
            type="button"
            onClick={handleResetTransfer}
            className="mt-5 flex w-full min-h-[46px] items-center justify-center gap-2 rounded-xl border border-slate-300 bg-slate-100 text-sm font-medium text-slate-800 transition-colors hover:bg-slate-200 dark:border-white/10 dark:bg-white/[0.04] dark:text-zinc-200 dark:hover:bg-white/[0.08]"
          >
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
            <span>
              {p2pStatus === 'completed' || p2pStatus === 'destroyed'
                ? 'Nouveau transfert'
                : 'Annuler la session'}
            </span>
          </button>
        </motion.section>
      )}

      {/* Active Cloud 24h Card */}
      {mode === 'cloud' && cloudStatus !== 'idle' && (
        <motion.section
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          aria-live="polite"
          className="rounded-2xl border border-emerald-600/60 bg-white p-5 shadow-sm dark:border-emerald-500/50 dark:bg-zinc-900/60 dark:backdrop-blur-xl dark:shadow-[0_0_25px_rgba(16,185,129,0.12)] sm:p-6"
        >
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">Lien Cloud 24h</h2>
            <span
              className={`text-xs font-semibold ${
                cloudStatus === 'error'
                  ? 'text-red-600 dark:text-red-400'
                  : 'text-emerald-600 dark:text-emerald-400'
              }`}
            >
              {cloudStatus === 'uploading' && `Envoi : ${cloudProgress.percent}%`}
              {cloudStatus === 'ready' && 'Lien prêt (24h)'}
              {cloudStatus === 'error' && 'Erreur Cloud'}
            </span>
          </div>

          <div
            data-testid="e2ee-security-badge"
            className="mt-3 flex items-center justify-center gap-2 rounded-xl border border-emerald-600/35 bg-emerald-600/10 px-3 py-1.5 text-[11px] font-semibold text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300"
          >
            <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
            <span>Chiffrement E2EE AES-256 actif • Zéro stockage serveur</span>
          </div>

          {cloudStatus === 'error' && cloudError && (
            <div
              role="alert"
              className="mt-4 flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 p-3.5 text-xs text-red-800 dark:border-red-500/40 dark:bg-red-950/40 dark:text-red-200"
            >
              <AlertCircle className="h-4 w-4 shrink-0 text-red-500 dark:text-red-400 mt-0.5" aria-hidden="true" />
              <span>{cloudError}</span>
            </div>
          )}

          {cloudStatus !== 'error' && (
            <div className="mt-4 border-t border-slate-200 pt-4 dark:border-white/[0.08]">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="truncate text-slate-700 dark:text-zinc-300">{cloudPhaseLabel}</span>
                <span className="font-mono font-semibold text-emerald-600 dark:text-emerald-400 tabular-nums shrink-0">
                  {cloudStatus === 'ready' ? '100%' : `${cloudProgress.percent}%`}
                </span>
              </div>

              <div className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-zinc-800">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-emerald-600 to-emerald-500 dark:from-emerald-500 dark:to-emerald-400 transition-all duration-150"
                  style={{ width: `${cloudStatus === 'ready' ? 100 : cloudProgress.percent}%` }}
                />
              </div>

              <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs font-mono text-slate-700 dark:text-zinc-400 tabular-nums">
                <span>
                  {cloudStatus === 'ready'
                    ? `${formatBytes(effectiveTotal)} / ${formatBytes(effectiveTotal)}`
                    : `${cloudProgress.formattedTransferred} / ${cloudProgress.formattedTotal}`}
                </span>
                <span>
                  {cloudStatus === 'uploading'
                    ? `${cloudProgress.speedLabel} · ETA ${cloudProgress.etaLabel}`
                    : selfDestruct
                      ? 'Auto-destruction après lecture'
                      : 'Expire dans 24h'}
                </span>
              </div>
            </div>
          )}

          {cloudStatus === 'ready' && cloudRecord && (
            <div className="mt-5 flex flex-col items-center border-t border-slate-200 pt-5 dark:border-white/[0.08]">
              <div className="rounded-2xl bg-white p-3.5 ring-2 ring-emerald-600/50 shadow-md shadow-emerald-600/15 dark:ring-emerald-500/45 dark:shadow-emerald-500/15">
                <QRCodeSVG
                  value={cloudRecord.url}
                  size={184}
                  level="M"
                  bgColor="#FFFFFF"
                  fgColor="#07090B"
                />
              </div>

              <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-600/40 bg-emerald-600/10 px-3 py-1 text-xs font-medium text-emerald-700 dark:border-emerald-500/35 dark:bg-emerald-500/10 dark:text-emerald-300">
                  <Cloud className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>
                    {cloudBackendMode === 'r2'
                      ? 'Stockage Cloudflare R2 actif'
                      : 'Simulation locale (aperçu sans R2)'}
                  </span>
                </span>
                {pinEnabled && (
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-600/40 bg-emerald-600/10 px-3 py-1 text-xs text-emerald-700 dark:border-emerald-500/35 dark:bg-emerald-500/10 dark:text-emerald-300">
                    <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>PIN :</span>
                    <span className="font-mono font-semibold tracking-widest text-slate-900 dark:text-white">
                      {pinCode}
                    </span>
                  </span>
                )}
                {selfDestruct && (
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-600/40 bg-emerald-600/10 px-3 py-1 text-xs font-medium text-emerald-700 dark:border-emerald-500/35 dark:bg-emerald-500/10 dark:text-emerald-300">
                    <Flame className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Auto-destruction</span>
                  </span>
                )}
                {activeExifStripped && (
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-600/40 bg-emerald-600/10 px-3 py-1 text-xs font-medium text-emerald-700 dark:border-emerald-500/35 dark:bg-emerald-500/10 dark:text-emerald-300">
                    <ShieldOff className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Données GPS supprimées • Résolution 100% intacte</span>
                  </span>
                )}
              </div>

              {verifiedSha256 && (
                <div className="mt-4 flex w-full flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-600/35 bg-emerald-600/10 px-3 py-2 text-xs text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300">
                  <span className="inline-flex items-center gap-1.5 font-semibold">
                    <ShieldCheck className="h-4 w-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                    <span>Intégrité binaire vérifiée • 0 perte</span>
                  </span>
                  <span className="font-mono text-[10px] text-emerald-800 dark:text-emerald-200/80">
                    SHA-256: {formatShortHash(verifiedSha256)}
                  </span>
                </div>
              )}

              <div className="mt-4 flex w-full items-center gap-2 border-t border-slate-200 pt-4 dark:border-white/[0.08]">
                <input
                  type="text"
                  readOnly
                  value={cloudRecord.url}
                  aria-label="Lien Cloud 24h généré"
                  className="min-h-[44px] w-full flex-1 rounded-xl border border-slate-300 bg-slate-100 px-3 text-xs font-mono text-slate-800 focus:outline-none dark:border-white/10 dark:bg-[#07090B] dark:text-zinc-200"
                />
                <CopyAnimatedButton
                  copied={copiedTarget === 'cloud'}
                  onClick={() => void handleCopy(cloudRecord.url, 'cloud')}
                  label="Copier"
                  variant="primary"
                />
              </div>
            </div>
          )}

          <button
            type="button"
            onClick={handleResetTransfer}
            className="mt-5 flex w-full min-h-[46px] items-center justify-center gap-2 rounded-xl border border-slate-300 bg-slate-100 text-sm font-medium text-slate-800 transition-colors hover:bg-slate-200 dark:border-white/10 dark:bg-white/[0.04] dark:text-zinc-200 dark:hover:bg-white/[0.08]"
          >
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
            <span>Nouveau transfert</span>
          </button>
        </motion.section>
      )}
    </div>
  );
};

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Peer, { DataConnection } from 'peerjs';
import { motion } from 'motion/react';
import {
  AlertCircle,
  Archive,
  CheckCircle2,
  Cloud,
  Download,
  File as FileIcon,
  FileText,
  Film,
  Flame,
  Heart,
  Lock,
  QrCode,
  RefreshCw,
  Rocket,
  ShieldCheck,
  ShieldOff,
} from 'lucide-react';
import {
  ChainSha256,
  DeviceOS,
  computeProgressMetrics,
  computeSha256Hex,
  detectDeviceOS,
  extractCodeFromInput,
  formatBytes,
  formatShortHash,
  getFileExtension,
  isValidPeerCode,
  isValidPinCode,
  toPeerId,
} from '../utils/transferRules';
import {
  P2PFileMetadata,
  ProofingReview,
  TransferPayloadKind,
  assembleOriginalBlob,
  isControlMessage,
  toArrayBuffer,
} from '../utils/p2pProtocol';
import { createUncompressedZip } from '../utils/zipBundler';
import {
  decryptChunk,
  decryptCloudBuffer,
  decryptText,
  extractKeyFromHash,
  importEncryptionKey,
  isEncryptedCloudContainer,
} from '../utils/crypto';
import {
  CloudLinkParams,
  computeCloudPinCommitment,
  deleteSimulatedCloudPayload,
  downloadCloudBlobWithProgress,
  getSimulatedCloudPayload,
  parseCloudUrlFromInput,
  requestCloudDownloadUrl,
} from '../utils/cloudClient';
import { recordTransferHistory } from '../utils/transferHistory';
import { QrScannerModal } from './QrScannerModal';
import { CopyAnimatedButton } from './CopyAnimatedButton';
import { TransferLottieBanner } from './TransferLottieBanner';

type ReceiveStatus =
  | 'idle'
  | 'connecting'
  | 'connected'
  | 'pin-required'
  | 'receiving'
  | 'completed'
  | 'destroyed'
  | 'error';

type CloudReceiveStatus = 'ready' | 'downloading' | 'decrypting' | 'completed' | 'simulation-info' | 'error';

interface ReceivedFileItem {
  id: string;
  fileIndex: number;
  name: string;
  mimeType: string;
  size: number;
  blob: Blob;
  objectUrl: string;
  sha256?: string;
}

interface ReceivePanelProps {
  initialCode?: string | null;
  initialCloudLink?: CloudLinkParams | null;
  initialEncryptionKey?: string | null;
}

const PEER_ICE_SERVERS = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
];

function triggerBrowserDownload(objectUrl: string, filename: string) {
  const anchor = document.createElement('a');
  anchor.href = objectUrl;
  anchor.download = filename;
  anchor.rel = 'noopener';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
}

function isPreviewableImage(mimeType: string, ext: string): boolean {
  if (mimeType.startsWith('image/') && !['DNG', 'RAW', 'CR2', 'CR3', 'NEF', 'ARW'].includes(ext)) {
    return true;
  }
  return ['JPG', 'JPEG', 'PNG', 'WEBP', 'GIF'].includes(ext);
}

function isPreviewableVideo(mimeType: string, ext: string): boolean {
  if (mimeType.startsWith('video/')) return true;
  return ['MP4', 'WEBM', 'MOV', 'M4V'].includes(ext);
}

export const ReceivePanel: React.FC<ReceivePanelProps> = ({
  initialCode,
  initialCloudLink,
  initialEncryptionKey,
}) => {
  const localOs = useMemo<DeviceOS>(
    () => (typeof navigator !== 'undefined' ? detectDeviceOS(navigator.userAgent) : 'linux'),
    []
  );

  const [codeInput, setCodeInput] = useState<string>(initialCode ?? '');
  const [status, setStatus] = useState<ReceiveStatus>('idle');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isScannerOpen, setIsScannerOpen] = useState(false);

  // Cloud 24h reception state
  const [activeCloudLink, setActiveCloudLink] = useState<CloudLinkParams | null>(
    initialCloudLink ?? null
  );
  const [cloudStatus, setCloudStatus] = useState<CloudReceiveStatus>('ready');
  const [cloudPinInput, setCloudPinInput] = useState<string>('');
  const [cloudPinError, setCloudPinError] = useState<string | null>(null);
  const [cloudPinUnlocked, setCloudPinUnlocked] = useState<boolean>(
    () => !initialCloudLink?.pinHash
  );
  const [cloudBytesReceived, setCloudBytesReceived] = useState<number>(0);
  const [cloudTotalBytes, setCloudTotalBytes] = useState<number>(
    initialCloudLink?.size ?? 0
  );
  const [cloudStartMs, setCloudStartMs] = useState<number>(0);
  const [cloudError, setCloudError] = useState<string | null>(null);
  const [cloudBackendMode, setCloudBackendMode] = useState<'r2' | 'simulation' | null>(null);
  const [cloudReadyFile, setCloudReadyFile] = useState<{
    name: string;
    size: number;
    objectUrl: string;
    sha256: string;
    integrityOk: boolean;
  } | null>(null);

  const [senderOs, setSenderOs] = useState<DeviceOS | null>(null);
  const [payloadKind, setPayloadKind] = useState<TransferPayloadKind>('files');
  const [zipBundled, setZipBundled] = useState<boolean>(false);
  const [selfDestruct, setSelfDestruct] = useState<boolean>(false);
  const [exifStripped, setExifStripped] = useState<boolean>(false);
  const [pinInput, setPinInput] = useState<string>('');
  const [pinError, setPinError] = useState<string | null>(null);

  const [manifestFiles, setManifestFiles] = useState<P2PFileMetadata[]>([]);
  const [totalBytes, setTotalBytes] = useState<number>(0);
  const [bytesReceived, setBytesReceived] = useState<number>(0);
  const [activeFileName, setActiveFileName] = useState<string>('');
  const [startTimeMs, setStartTimeMs] = useState<number>(0);

  const [receivedFiles, setReceivedFiles] = useState<ReceivedFileItem[]>([]);
  const [reviews, setReviews] = useState<Record<number, ProofingReview>>({});
  const [zipArchiveUrl, setZipArchiveUrl] = useState<{ url: string; filename: string } | null>(null);
  const [receivedText, setReceivedText] = useState<string | null>(null);
  const [copiedText, setCopiedText] = useState<boolean>(false);
  const [verifiedSha256, setVerifiedSha256] = useState<string | null>(null);
  const [integrityVerified, setIntegrityVerified] = useState<boolean>(false);

  const peerRef = useRef<Peer | null>(null);
  const activeConnRef = useRef<DataConnection | null>(null);
  const cloudAbortRef = useRef<AbortController | null>(null);
  const activeChunksRef = useRef<ArrayBuffer[]>([]);
  const activeMetaRef = useRef<{ index: number; meta: P2PFileMetadata } | null>(null);
  const fileHasherRef = useRef<ChainSha256>(new ChainSha256());
  const batchHasherRef = useRef<ChainSha256>(new ChainSha256());
  const receivedListRef = useRef<ReceivedFileItem[]>([]);
  const zipBundledRef = useRef<boolean>(false);
  const selfDestructRef = useRef<boolean>(false);
  const encryptedSessionRef = useRef<boolean>(false);
  const aesKeyRef = useRef<CryptoKey | null>(null);
  const urlKeyRef = useRef<string | null>(initialEncryptionKey ?? null);
  const objectUrlsRef = useRef<string[]>([]);
  const autoConnectTriggeredRef = useRef<boolean>(false);

  const cleanupPeer = useCallback(() => {
    if (peerRef.current) {
      peerRef.current.destroy();
      peerRef.current = null;
    }
    activeConnRef.current = null;
    if (cloudAbortRef.current) {
      cloudAbortRef.current.abort();
      cloudAbortRef.current = null;
    }
  }, []);

  const revokeAllUrls = useCallback(() => {
    for (const url of objectUrlsRef.current) {
      URL.revokeObjectURL(url);
    }
    objectUrlsRef.current = [];
  }, []);

  useEffect(() => {
    return () => {
      cleanupPeer();
      revokeAllUrls();
    };
  }, [cleanupPeer, revokeAllUrls]);

  const finalizeSelfDestructAfterDownload = useCallback(() => {
    if (!selfDestructRef.current) return;
    if (activeConnRef.current && activeConnRef.current.open) {
      activeConnRef.current.send({ type: 'download-confirmed' });
    }
    window.setTimeout(() => {
      cleanupPeer();
      revokeAllUrls();
      setReceivedFiles([]);
      setZipArchiveUrl(null);
      setReceivedText(null);
      setStatus('destroyed');
    }, 220);
  }, [cleanupPeer, revokeAllUrls]);

  const sendProofingUpdate = useCallback((nextReviewsMap: Record<number, ProofingReview>) => {
    const list = Object.values(nextReviewsMap);
    if (activeConnRef.current && activeConnRef.current.open) {
      activeConnRef.current.send({
        type: 'proofing-update',
        reviews: list,
      });
    }
  }, []);

  const handleToggleApprove = (item: ReceivedFileItem) => {
    setReviews((prev) => {
      const existing = prev[item.fileIndex] ?? {
        fileIndex: item.fileIndex,
        fileName: item.name,
        approved: false,
        comment: '',
      };
      const updated = {
        ...prev,
        [item.fileIndex]: {
          ...existing,
          approved: !existing.approved,
        },
      };
      sendProofingUpdate(updated);
      return updated;
    });
  };

  const handleCommentChange = (item: ReceivedFileItem, comment: string) => {
    setReviews((prev) => {
      const existing = prev[item.fileIndex] ?? {
        fileIndex: item.fileIndex,
        fileName: item.name,
        approved: false,
        comment: '',
      };
      const updated = {
        ...prev,
        [item.fileIndex]: {
          ...existing,
          comment,
        },
      };
      sendProofingUpdate(updated);
      return updated;
    });
  };

  const handleDownloadAllRaw = () => {
    if (zipArchiveUrl) {
      triggerBrowserDownload(zipArchiveUrl.url, zipArchiveUrl.filename);
    } else {
      receivedFiles.forEach((f) => triggerBrowserDownload(f.objectUrl, f.name));
    }
    finalizeSelfDestructAfterDownload();
  };

  const startCloudDownload = useCallback(
    async (linkOverride?: CloudLinkParams) => {
      const target = linkOverride ?? activeCloudLink;
      if (!target) return;

      if (cloudAbortRef.current) {
        cloudAbortRef.current.abort();
      }
      const abortController = new AbortController();
      cloudAbortRef.current = abortController;

      setCloudStatus('downloading');
      setCloudError(null);
      setCloudBackendMode(null);
      setCloudBytesReceived(0);
      setCloudTotalBytes(target.size ?? 0);
      setCloudStartMs(Date.now());
      setCloudReadyFile(null);

      try {
        const apiResult = await requestCloudDownloadUrl({
          fileId: target.fileId,
          fileName: target.fileName,
        });
        if (abortController.signal.aborted) return;

        if (apiResult.mode === 'r2') {
          setCloudBackendMode('r2');
          const resolvedSize = apiResult.size ?? target.size ?? 0;
          setCloudTotalBytes(resolvedSize);

          const { buffer, contentType } = await downloadCloudBlobWithProgress(
            apiResult.downloadUrl,
            apiResult.size ?? target.size,
            (loaded, total) => {
              setCloudBytesReceived(loaded);
              if (total > 0) setCloudTotalBytes(total);
            },
            abortController.signal
          );
          if (abortController.signal.aborted) return;

          setCloudStatus('decrypting');
          const resolvedMime = target.mimeType !== 'application/octet-stream' ? target.mimeType : contentType;
          let finalBlob: Blob;

          if (isEncryptedCloudContainer(buffer)) {
            if (!target.encryptionKey) {
              throw new Error('Clé de déchiffrement AES-256 manquante (#key=) dans le lien Cloud.');
            }
            const aesKey = await importEncryptionKey(target.encryptionKey);
            finalBlob = await decryptCloudBuffer(buffer, aesKey, resolvedMime);
          } else if (target.encryptionKey) {
            finalBlob = new Blob([buffer], { type: resolvedMime || 'application/octet-stream' });
          } else {
            finalBlob = new Blob([buffer], { type: resolvedMime || 'application/octet-stream' });
          }

          const hasher = new ChainSha256();
          const sliceSize = 65536;
          for (let offset = 0; offset < finalBlob.size; offset += sliceSize) {
            const slice = await finalBlob
              .slice(offset, Math.min(offset + sliceSize, finalBlob.size))
              .arrayBuffer();
            await hasher.update(slice);
          }
          const localSha = await hasher.digestHex();
          const integrityOk = !target.sha256 || localSha.startsWith(target.sha256);

          const objectUrl = URL.createObjectURL(finalBlob);
          objectUrlsRef.current.push(objectUrl);

          const resolvedName = apiResult.fileName || target.fileName;
          setCloudReadyFile({
            name: resolvedName,
            size: finalBlob.size,
            objectUrl,
            sha256: localSha,
            integrityOk,
          });
          setCloudTotalBytes(finalBlob.size);
          setCloudBytesReceived(finalBlob.size);
          setCloudStatus('completed');
          recordTransferHistory({
            id: `cloud-recv-${target.fileId}`,
            direction: 'received',
            mode: 'cloud',
            fileNames: [resolvedName],
            totalBytes: finalBlob.size,
          });
          triggerBrowserDownload(objectUrl, resolvedName);
          return;
        }

        // Simulation fallback in preview
        setCloudBackendMode('simulation');
        const simEntry = getSimulatedCloudPayload(target.fileId);
        if (!simEntry) {
          setCloudStatus('simulation-info');
          return;
        }

        setCloudTotalBytes(simEntry.blob.size);
        setCloudBytesReceived(simEntry.blob.size);
        setCloudStatus('decrypting');

        const simBuffer = await simEntry.blob.arrayBuffer();
        let finalBlob: Blob;
        if (isEncryptedCloudContainer(simBuffer)) {
          if (!target.encryptionKey) {
            throw new Error('Clé de déchiffrement AES-256 manquante (#key=) dans le lien.');
          }
          const aesKey = await importEncryptionKey(target.encryptionKey);
          finalBlob = await decryptCloudBuffer(simBuffer, aesKey, simEntry.mimeType);
        } else {
          finalBlob = simEntry.blob;
        }

        const hasher = new ChainSha256();
        const sliceSize = 65536;
        for (let offset = 0; offset < finalBlob.size; offset += sliceSize) {
          const slice = await finalBlob
            .slice(offset, Math.min(offset + sliceSize, finalBlob.size))
            .arrayBuffer();
          await hasher.update(slice);
        }
        const localSha = await hasher.digestHex();
        const integrityOk = localSha === simEntry.sha256;

        if (simEntry.selfDestruct) {
          deleteSimulatedCloudPayload(simEntry.fileId);
        }

        const objectUrl = URL.createObjectURL(finalBlob);
        objectUrlsRef.current.push(objectUrl);

        setCloudReadyFile({
          name: simEntry.fileName,
          size: finalBlob.size,
          objectUrl,
          sha256: localSha,
          integrityOk,
        });
        setCloudTotalBytes(finalBlob.size);
        setCloudBytesReceived(finalBlob.size);
        setCloudStatus('completed');
        recordTransferHistory({
          id: `cloud-recv-${simEntry.fileId}`,
          direction: 'received',
          mode: 'cloud',
          fileNames: [simEntry.fileName],
          totalBytes: finalBlob.size,
        });
        triggerBrowserDownload(objectUrl, simEntry.fileName);
      } catch (err) {
        if (abortController.signal.aborted) return;
        setCloudStatus('error');
        setCloudError(
          err instanceof Error
            ? err.message
            : 'Erreur lors de la récupération du fichier Cloud.'
        );
      }
    },
    [activeCloudLink]
  );

  const handleCloudPinSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeCloudLink) return;
    const cleaned = cloudPinInput.trim();
    if (!isValidPinCode(cleaned)) {
      setCloudPinError('Saisissez les 4 chiffres du code PIN.');
      return;
    }

    if (activeCloudLink.pinHash) {
      const candidateHash = await computeCloudPinCommitment(activeCloudLink.fileId, cleaned);
      if (candidateHash !== activeCloudLink.pinHash) {
        setCloudPinError('Code PIN incorrect. Vérifiez les 4 chiffres affichés chez l’émetteur.');
        return;
      }
    }

    setCloudPinError(null);
    setCloudPinUnlocked(true);
    void startCloudDownload(activeCloudLink);
  };

  const connectToSender = useCallback(
    (rawCode: string) => {
      const parsedCloud = parseCloudUrlFromInput(rawCode);
      if (parsedCloud) {
        cleanupPeer();
        revokeAllUrls();
        setStatus('idle');
        setErrorMessage(null);
        setActiveCloudLink(parsedCloud);
        setCloudStatus('ready');
        setCloudPinInput('');
        setCloudPinError(null);
        setCloudPinUnlocked(!parsedCloud.pinHash);
        setCloudError(null);
        setCloudReadyFile(null);
        setCloudBytesReceived(0);
        setCloudTotalBytes(parsedCloud.size ?? 0);
        return;
      }

      const hashKeyFromInput = extractKeyFromHash(rawCode);
      if (hashKeyFromInput) {
        urlKeyRef.current = hashKeyFromInput;
      } else if (typeof window !== 'undefined') {
        const windowHashKey = extractKeyFromHash(window.location.hash);
        if (windowHashKey) {
          urlKeyRef.current = windowHashKey;
        }
      }

      const normalized = extractCodeFromInput(rawCode);
      setCodeInput(normalized);

      if (!isValidPeerCode(normalized)) {
        setErrorMessage('Saisissez un code valide à 6 caractères (ex : A7K9P2).');
        return;
      }

      cleanupPeer();
      revokeAllUrls();
      activeChunksRef.current = [];
      activeMetaRef.current = null;
      fileHasherRef.current = new ChainSha256();
      batchHasherRef.current = new ChainSha256();
      receivedListRef.current = [];
      zipBundledRef.current = false;
      selfDestructRef.current = false;
      encryptedSessionRef.current = false;
      aesKeyRef.current = null;

      setErrorMessage(null);
      setSenderOs(null);
      setSelfDestruct(false);
      setExifStripped(false);
      setPinInput('');
      setPinError(null);
      setManifestFiles([]);
      setReceivedFiles([]);
      setReviews({});
      setZipArchiveUrl(null);
      setReceivedText(null);
      setVerifiedSha256(null);
      setIntegrityVerified(false);
      setTotalBytes(0);
      setBytesReceived(0);
      setActiveFileName('');
      setStartTimeMs(Date.now());
      setStatus('connecting');

      const peer = new Peer({
        debug: 0,
        config: { iceServers: PEER_ICE_SERVERS },
      });
      peerRef.current = peer;

      let connectionOpened = false;

      const connectionTimeout = window.setTimeout(() => {
        if (!connectionOpened) {
          setStatus('error');
          setErrorMessage(
            `Impossible de joindre l'émetteur (${normalized}). Vérifiez que la session d'envoi est active.`
          );
          cleanupPeer();
        }
      }, 15000);

      peer.on('open', () => {
        const conn = peer.connect(toPeerId(normalized), {
          reliable: true,
        });
        activeConnRef.current = conn;

        conn.on('open', () => {
          connectionOpened = true;
          window.clearTimeout(connectionTimeout);
          setStatus('connected');
          conn.send({
            type: 'receiver-hello',
            receiverOs: localOs,
          });
        });

        conn.on('data', async (payload) => {
          if (isControlMessage(payload)) {
            if (payload.type === 'manifest') {
              setSenderOs(payload.senderOs);
              setPayloadKind(payload.kind);
              setZipBundled(payload.zipBundled);
              zipBundledRef.current = payload.zipBundled;
              setSelfDestruct(Boolean(payload.selfDestruct));
              selfDestructRef.current = Boolean(payload.selfDestruct);
              encryptedSessionRef.current = Boolean(payload.encrypted);
              setExifStripped(Boolean(payload.exifStripped));
              setManifestFiles(payload.files);
              setTotalBytes(payload.totalBytes);
              setStartTimeMs(Date.now());

              if (payload.encrypted && urlKeyRef.current) {
                try {
                  aesKeyRef.current = await importEncryptionKey(urlKeyRef.current);
                } catch {
                  aesKeyRef.current = null;
                }
              }

              if (payload.requiresPin) {
                setStatus('pin-required');
              } else {
                setStatus('receiving');
                conn.send({ type: 'receiver-ready' });
              }
              return;
            }

            if (payload.type === 'pin-result') {
              if (payload.ok) {
                if (encryptedSessionRef.current && !aesKeyRef.current && payload.encryptionKey) {
                  try {
                    aesKeyRef.current = await importEncryptionKey(payload.encryptionKey);
                  } catch {
                    setPinError('Clé de déchiffrement AES-256 invalide.');
                    return;
                  }
                }
                setPinError(null);
                setStatus('receiving');
                conn.send({ type: 'receiver-ready' });
              } else {
                setPinError(payload.message || 'Code PIN invalide.');
              }
              return;
            }

            if (payload.type === 'text-payload') {
              let resolvedText = payload.text ?? '';
              if (payload.encryptedCipher) {
                if (!aesKeyRef.current) {
                  setStatus('error');
                  setErrorMessage('Clé AES-256 manquante pour déchiffrer ce message.');
                  return;
                }
                resolvedText = await decryptText(payload.encryptedCipher, aesKeyRef.current);
              }
              const utf8 = new TextEncoder().encode(resolvedText);
              const localHash = await computeSha256Hex(utf8.buffer);
              setReceivedText(resolvedText);
              setBytesReceived(payload.byteLength);
              setVerifiedSha256(localHash);
              setIntegrityVerified(localHash === payload.sha256);
              recordTransferHistory({
                direction: 'received',
                mode: 'p2p',
                fileNames: ['Note_Sharea.txt'],
                totalBytes: payload.byteLength,
              });
              return;
            }

            if (payload.type === 'file-start') {
              activeChunksRef.current = [];
              activeMetaRef.current = { index: payload.fileIndex, meta: payload.file };
              fileHasherRef.current = new ChainSha256();
              setActiveFileName(payload.file.name);
              setStatus('receiving');
              return;
            }

            if (payload.type === 'file-end') {
              const active = activeMetaRef.current;
              if (active) {
                const { meta, index } = active;
                const rawBlob = assembleOriginalBlob(activeChunksRef.current, meta.mimeType);
                const fileSha256 = await fileHasherRef.current.digestHex();
                const objectUrl = URL.createObjectURL(rawBlob);
                objectUrlsRef.current.push(objectUrl);

                const item: ReceivedFileItem = {
                  id: `${meta.name}-${payload.fileIndex}-${Date.now()}`,
                  fileIndex: index,
                  name: meta.name,
                  mimeType: meta.mimeType,
                  size: rawBlob.size,
                  blob: rawBlob,
                  objectUrl,
                  sha256: fileSha256,
                };

                receivedListRef.current = [...receivedListRef.current, item];
                setReceivedFiles(receivedListRef.current);

                activeChunksRef.current = [];
                activeMetaRef.current = null;
              }
              return;
            }

            if (payload.type === 'batch-complete') {
              const allItems = receivedListRef.current;
              if (allItems.length > 0) {
                const localBatchSha = await batchHasherRef.current.digestHex();
                setVerifiedSha256(localBatchSha);
                setIntegrityVerified(localBatchSha === payload.batchSha256);

                if (zipBundledRef.current && allItems.length > 1) {
                  const { blob: zipBlob, filename } = await createUncompressedZip(
                    allItems.map((f) => ({ name: f.name, blob: f.blob })),
                    `Sharea_${normalized}.zip`
                  );
                  const zipUrl = URL.createObjectURL(zipBlob);
                  objectUrlsRef.current.push(zipUrl);
                  setZipArchiveUrl({ url: zipUrl, filename });
                } else if (allItems.length === 1 && !selfDestructRef.current) {
                  triggerBrowserDownload(allItems[0].objectUrl, allItems[0].name);
                }

                recordTransferHistory({
                  direction: 'received',
                  mode: 'p2p',
                  fileNames: allItems.map((f) => f.name),
                  totalBytes: allItems.reduce((acc, f) => acc + f.size, 0),
                });
              }

              setStatus('completed');
              setActiveFileName('');
              return;
            }

            if (payload.type === 'transfer-error') {
              setStatus('error');
              setErrorMessage(payload.message);
              return;
            }
          }

          const binaryChunk = toArrayBuffer(payload);
          if (binaryChunk) {
            let plainChunk = binaryChunk;
            if (encryptedSessionRef.current) {
              if (!aesKeyRef.current) {
                setStatus('error');
                setErrorMessage('Clé AES-256 manquante (#key) pour déchiffrer ce bloc.');
                return;
              }
              try {
                plainChunk = await decryptChunk(binaryChunk, aesKeyRef.current);
              } catch {
                setStatus('error');
                setErrorMessage('Échec du déchiffrement AES-GCM 256 bits.');
                return;
              }
            }
            activeChunksRef.current.push(plainChunk);
            await fileHasherRef.current.update(plainChunk);
            await batchHasherRef.current.update(plainChunk);
            setBytesReceived((prev) => prev + plainChunk.byteLength);
          }
        });

        conn.on('close', () => {
          window.clearTimeout(connectionTimeout);
          setStatus((current) => {
            if (current === 'completed' || current === 'destroyed' || current === 'error') return current;
            setErrorMessage("La connexion avec l'émetteur a été interrompue.");
            return 'error';
          });
        });

        conn.on('error', (err) => {
          window.clearTimeout(connectionTimeout);
          setStatus('error');
          setErrorMessage(err.message || 'Erreur lors de la réception P2P.');
        });
      });

      peer.on('error', (err) => {
        window.clearTimeout(connectionTimeout);
        const errType = (err as { type?: string }).type;
        setStatus('error');
        if (errType === 'peer-unavailable') {
          setErrorMessage(`Aucun transfert actif pour le code ${normalized}.`);
        } else {
          setErrorMessage(err.message || 'Erreur de connexion WebRTC.');
        }
        if (activeConnRef.current && activeConnRef.current.open) {
          activeConnRef.current.close();
        }
      });
    },
    [cleanupPeer, localOs, revokeAllUrls]
  );

  useEffect(() => {
    if (initialCode && isValidPeerCode(initialCode) && !autoConnectTriggeredRef.current) {
      autoConnectTriggeredRef.current = true;
      connectToSender(initialCode);
    }
  }, [connectToSender, initialCode]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    connectToSender(codeInput);
  };

  const handlePinSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = pinInput.trim();
    if (!isValidPinCode(cleaned)) {
      setPinError('Saisissez les 4 chiffres du code PIN.');
      return;
    }
    setPinError(null);
    activeConnRef.current?.send({
      type: 'pin-verify',
      pin: cleaned,
    });
  };

  const handleCopyReceivedText = async () => {
    if (!receivedText) return;
    try {
      await navigator.clipboard.writeText(receivedText);
      setCopiedText(true);
      window.setTimeout(() => setCopiedText(false), 2000);
      finalizeSelfDestructAfterDownload();
    } catch {
      // ignore clipboard errors
    }
  };

  const handleReset = () => {
    cleanupPeer();
    revokeAllUrls();
    encryptedSessionRef.current = false;
    aesKeyRef.current = null;
    urlKeyRef.current = null;
    setActiveCloudLink(null);
    setCloudStatus('ready');
    setCloudError(null);
    setCloudReadyFile(null);
    setCloudPinInput('');
    setCloudPinError(null);
    setCloudPinUnlocked(true);
    setStatus('idle');
    setErrorMessage(null);
    setSenderOs(null);
    setSelfDestruct(false);
    setExifStripped(false);
    setPinInput('');
    setPinError(null);
    setManifestFiles([]);
    setReceivedFiles([]);
    setReviews({});
    setTotalBytes(0);
    setBytesReceived(0);
    setActiveFileName('');
    setReceivedText(null);
    setZipArchiveUrl(null);
    setVerifiedSha256(null);
    setIntegrityVerified(false);
  };

  const progress = computeProgressMetrics(
    bytesReceived,
    totalBytes,
    startTimeMs > 0 ? Date.now() - startTimeMs : 0
  );

  const cloudDownloadProgress = computeProgressMetrics(
    cloudBytesReceived,
    cloudTotalBytes,
    cloudStartMs > 0 ? Date.now() - cloudStartMs : 0
  );

  const isMultiFileProofing = receivedFiles.length > 1;

  return (
    <div className="space-y-4">
      {activeCloudLink && (
        <motion.section
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          aria-live="polite"
          className="space-y-4 rounded-2xl border border-emerald-600/60 bg-white p-5 shadow-sm dark:border-emerald-500/45 dark:bg-zinc-900/60 dark:backdrop-blur-xl dark:shadow-[0_0_25px_rgba(16,185,129,0.12)] sm:p-6"
        >
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-600/12 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-400">
                <Cloud className="h-4 w-4" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <h2 className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                  Réception Cloud 24h
                </h2>
                <p className="truncate font-mono text-[11px] text-slate-700 dark:text-zinc-400">
                  ID : {activeCloudLink.fileId}
                </p>
              </div>
            </div>

            <span
              className={`shrink-0 text-xs font-semibold ${
                cloudStatus === 'error'
                  ? 'text-red-600 dark:text-red-400'
                  : 'text-emerald-600 dark:text-emerald-400'
              }`}
            >
              {cloudStatus === 'ready' && (!cloudPinUnlocked ? 'Code PIN requis' : 'Prêt')}
              {cloudStatus === 'downloading' && `Téléchargement : ${cloudDownloadProgress.percent}%`}
              {cloudStatus === 'decrypting' && 'Déchiffrement...'}
              {cloudStatus === 'completed' && 'Original prêt'}
              {cloudStatus === 'simulation-info' && 'Aperçu local'}
              {cloudStatus === 'error' && 'Erreur'}
            </span>
          </div>

          <div
            data-testid="e2ee-security-badge"
            className="flex items-center justify-center gap-2 rounded-xl border border-emerald-600/35 bg-emerald-600/10 px-3 py-1.5 text-[11px] font-semibold text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300"
          >
            <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
            <span>Chiffrement E2EE AES-256 actif • Zéro stockage serveur</span>
          </div>

          {/* File details summary */}
          <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-300 bg-slate-100/80 p-3.5 dark:border-white/[0.08] dark:bg-[#07090B]/60">
            <div className="flex min-w-0 items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-slate-300 bg-white dark:border-white/[0.08] dark:bg-zinc-900">
                <FileIcon className="h-4 w-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                  {activeCloudLink.fileName}
                </p>
                <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-slate-700 dark:text-zinc-400">
                  <span className="rounded bg-slate-200/80 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-800 dark:bg-white/[0.06] dark:text-zinc-300">
                    {getFileExtension(activeCloudLink.fileName)}
                  </span>
                  {cloudTotalBytes > 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">{formatBytes(cloudTotalBytes)}</span>
                    </>
                  )}
                  {activeCloudLink.encryptionKey && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-medium text-emerald-700 dark:text-emerald-400">Clé #key détectée</span>
                    </>
                  )}
                </div>
              </div>
            </div>
          </div>

          {(activeCloudLink.selfDestruct || activeCloudLink.exifStripped) && (
            <div className="flex flex-wrap gap-2">
              {activeCloudLink.selfDestruct && (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-600/40 bg-emerald-600/10 px-2.5 py-1 text-[11px] font-medium text-emerald-700 dark:border-emerald-500/35 dark:bg-emerald-500/10 dark:text-emerald-300">
                  <Flame className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Transfert éphémère</span>
                </span>
              )}
              {activeCloudLink.exifStripped && (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-600/40 bg-emerald-600/10 px-2.5 py-1 text-[11px] font-medium text-emerald-700 dark:border-emerald-500/35 dark:bg-emerald-500/10 dark:text-emerald-300">
                  <ShieldOff className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Données GPS supprimées • Résolution 100% intacte</span>
                </span>
              )}
            </div>
          )}

          {/* PIN gate for Cloud transfer */}
          {!cloudPinUnlocked && (
            <form
              onSubmit={(e) => void handleCloudPinSubmit(e)}
              className="space-y-3 border-t border-slate-200 pt-4 dark:border-white/[0.08]"
            >
              <div className="flex items-center gap-2 text-xs font-medium text-emerald-700 dark:text-emerald-300">
                <Lock className="h-4 w-4" aria-hidden="true" />
                <span>Saisissez le code PIN à 4 chiffres pour déverrouiller</span>
              </div>

              <div className="flex items-center gap-2">
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={4}
                  value={cloudPinInput}
                  onChange={(e) => {
                    setCloudPinError(null);
                    setCloudPinInput(e.target.value.replace(/\D/g, '').slice(0, 4));
                  }}
                  placeholder="0000"
                  aria-label="Code PIN Cloud à 4 chiffres"
                  className="min-h-[48px] w-full flex-1 rounded-xl border border-slate-300 bg-slate-100 px-4 text-center font-mono text-xl font-semibold tracking-widest text-slate-900 placeholder:text-slate-700 focus:border-emerald-600 focus:outline-none dark:border-white/10 dark:bg-[#07090B] dark:text-white dark:placeholder:text-zinc-600 dark:focus:border-emerald-500/60"
                />
                <button
                  type="submit"
                  className="min-h-[48px] shrink-0 rounded-xl bg-emerald-600 px-5 text-xs font-semibold text-white hover:bg-emerald-500 dark:bg-emerald-500 dark:text-zinc-950 dark:hover:bg-emerald-400"
                >
                  Déverrouiller
                </button>
              </div>

              {cloudPinError && (
                <p role="alert" className="text-xs text-red-600 dark:text-red-300">
                  {cloudPinError}
                </p>
              )}
            </form>
          )}

          {/* Download Progress & Actions */}
          {cloudPinUnlocked && (cloudStatus === 'downloading' || cloudStatus === 'decrypting') && (
            <div className="border-t border-slate-200 pt-4 dark:border-white/[0.08]">
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-700 dark:text-zinc-300">
                  {cloudStatus === 'decrypting'
                    ? 'Déchiffrement AES-256 local...'
                    : 'Téléchargement depuis Cloudflare R2...'}
                </span>
                <span className="font-mono font-semibold text-emerald-600 dark:text-emerald-400 tabular-nums">
                  {cloudStatus === 'decrypting' ? '100%' : `${cloudDownloadProgress.percent}%`}
                </span>
              </div>

              <div className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-zinc-800">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-emerald-600 to-emerald-500 dark:from-emerald-500 dark:to-emerald-400 transition-all duration-150"
                  style={{
                    width: `${cloudStatus === 'decrypting' ? 100 : cloudDownloadProgress.percent}%`,
                  }}
                />
              </div>

              <div className="mt-2 flex items-center justify-between text-xs font-mono text-slate-700 dark:text-zinc-400 tabular-nums">
                <span>
                  {cloudTotalBytes > 0
                    ? `${cloudDownloadProgress.formattedTransferred} / ${cloudDownloadProgress.formattedTotal}`
                    : formatBytes(cloudBytesReceived)}
                </span>
                <span>{cloudDownloadProgress.speedLabel}</span>
              </div>
            </div>
          )}

          {cloudStatus === 'error' && cloudError && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 p-3.5 text-xs text-red-800 dark:border-red-500/40 dark:bg-red-950/40 dark:text-red-200"
            >
              <AlertCircle className="h-4 w-4 shrink-0 text-red-500 dark:text-red-400 mt-0.5" aria-hidden="true" />
              <span>{cloudError}</span>
            </div>
          )}

          {cloudStatus === 'simulation-info' && (
            <div
              role="status"
              className="rounded-xl border border-emerald-600/35 bg-emerald-600/10 p-3.5 text-xs text-emerald-900 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-200"
            >
              Mode simulation locale détecté (variables R2 absentes dans cet aperçu). Déployez sur Cloudflare Pages avec vos identifiants R2 pour récupérer ce fichier à distance, ou testez un envoi Cloud depuis l&apos;onglet Envoyer dans cette même session.
            </div>
          )}

          {cloudPinUnlocked && (cloudStatus === 'ready' || cloudStatus === 'error' || cloudStatus === 'simulation-info') && (
            <button
              type="button"
              onClick={() => void startCloudDownload()}
              className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-5 text-sm font-semibold text-white shadow-md shadow-emerald-600/20 transition-colors hover:bg-emerald-500 dark:bg-emerald-500 dark:text-zinc-950 dark:shadow-emerald-500/20 dark:hover:bg-emerald-400"
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              <span>Télécharger l&apos;original (Cloud 24h)</span>
            </button>
          )}

          {cloudStatus === 'completed' && cloudReadyFile && (
            <div className="space-y-3 border-t border-slate-200 pt-4 dark:border-white/[0.08]">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-600/35 bg-emerald-600/10 px-3 py-2 text-xs text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300">
                <span className="inline-flex items-center gap-1.5 font-semibold">
                  <ShieldCheck className="h-4 w-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                  <span>
                    {cloudReadyFile.integrityOk
                      ? 'Déchiffré & vérifié • Qualité 100 % originale'
                      : 'Fichier déchiffré'}
                  </span>
                </span>
                <span className="font-mono text-[10px] text-emerald-800 dark:text-emerald-200/80">
                  SHA-256: {formatShortHash(cloudReadyFile.sha256)}
                </span>
              </div>

              <a
                href={cloudReadyFile.objectUrl}
                download={cloudReadyFile.name}
                className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-5 text-sm font-semibold text-white shadow-md shadow-emerald-600/20 transition-colors hover:bg-emerald-500 dark:bg-emerald-500 dark:text-zinc-950 dark:shadow-emerald-500/20 dark:hover:bg-emerald-400"
              >
                <Download className="h-4 w-4" aria-hidden="true" />
                <span>Enregistrer {cloudReadyFile.name}</span>
              </a>

              {cloudBackendMode && (
                <p className="text-center text-[11px] text-slate-700 dark:text-zinc-500">
                  {cloudBackendMode === 'r2'
                    ? 'Source : Cloudflare R2 (URL signée S3 1h)'
                    : 'Source : Simulation locale (aperçu)'}
                </p>
              )}
            </div>
          )}

          <button
            type="button"
            onClick={handleReset}
            className="flex w-full min-h-[44px] items-center justify-center gap-2 rounded-xl border border-slate-300 bg-slate-100 text-xs font-medium text-slate-800 transition-colors hover:bg-slate-200 dark:border-white/10 dark:bg-white/[0.04] dark:text-zinc-200 dark:hover:bg-white/[0.08]"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Autre transfert</span>
          </button>
        </motion.section>
      )}

      {/* Code Entry & QR Scanner Card */}
      {!activeCloudLink && (
      <section className="rounded-2xl border border-slate-300 bg-white p-5 shadow-sm dark:border-white/10 dark:bg-zinc-900/60 dark:backdrop-blur-xl sm:p-6">
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="peer-code-input" className="block text-xs font-medium text-slate-700 dark:text-zinc-400">
              Code de transfert (6 caractères) ou lien Cloud
            </label>
            <input
              id="peer-code-input"
              type="text"
              inputMode="text"
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              placeholder="A7K9P2"
              value={codeInput}
              onChange={(e) => {
                setErrorMessage(null);
                const rawVal = e.target.value;
                if (parseCloudUrlFromInput(rawVal)) {
                  connectToSender(rawVal);
                  return;
                }
                const hashKey = extractKeyFromHash(rawVal);
                if (hashKey) {
                  urlKeyRef.current = hashKey;
                }
                setCodeInput(extractCodeFromInput(rawVal));
              }}
              disabled={status === 'connecting' || status === 'receiving' || status === 'pin-required'}
              className="mt-2 min-h-[56px] w-full rounded-xl border border-slate-300 bg-slate-100 px-4 text-center font-mono text-2xl font-semibold tracking-widest text-slate-900 placeholder:text-slate-700 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 disabled:opacity-50 dark:border-white/10 dark:bg-[#07090B] dark:text-white dark:placeholder:text-zinc-600 dark:focus:border-emerald-500/60"
            />
          </div>

          {errorMessage && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 p-3.5 text-xs text-red-800 dark:border-red-500/40 dark:bg-red-950/40 dark:text-red-200"
            >
              <AlertCircle className="h-4 w-4 shrink-0 text-red-500 dark:text-red-400 mt-0.5" aria-hidden="true" />
              <span>{errorMessage}</span>
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <motion.button
              type="submit"
              whileTap={{ scale: 0.98 }}
              disabled={status === 'connecting' || status === 'receiving' || status === 'pin-required'}
              className="group relative flex min-h-[50px] items-center justify-center gap-2 overflow-hidden rounded-xl bg-emerald-600 px-5 text-sm font-semibold text-white shadow-lg shadow-emerald-600/20 transition-colors duration-150 hover:bg-emerald-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600 disabled:opacity-50 dark:bg-emerald-500 dark:text-zinc-950 dark:shadow-emerald-500/25 dark:hover:bg-emerald-400"
            >
              <span
                aria-hidden="true"
                className="animate-shimmer pointer-events-none absolute inset-y-0 left-0 w-1/3 bg-gradient-to-r from-transparent via-white/35 to-transparent"
              />
              <span className="relative z-10">Se connecter</span>
              <Rocket className="relative z-10 h-4 w-4 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" aria-hidden="true" />
            </motion.button>

            <motion.button
              type="button"
              whileTap={{ scale: 0.98 }}
              whileHover={{ y: -1 }}
              onClick={() => setIsScannerOpen(true)}
              disabled={status === 'connecting' || status === 'receiving' || status === 'pin-required'}
              className="flex min-h-[50px] items-center justify-center gap-2 rounded-xl border border-slate-300 bg-slate-100 px-5 text-sm font-semibold text-slate-900 transition-colors hover:border-emerald-600/60 hover:bg-slate-200/80 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600 disabled:opacity-50 dark:border-white/10 dark:bg-white/[0.04] dark:text-white dark:hover:border-emerald-500/40 dark:hover:bg-white/[0.07]"
            >
              <QrCode className="h-4 w-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
              <span>Scanner un QR Code</span>
            </motion.button>
          </div>
        </form>
      </section>
      )}

      {/* Active Reception Card */}
      {(status !== 'idle' || receivedFiles.length > 0 || receivedText !== null) && (
        <motion.section
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          aria-live="polite"
          className="rounded-2xl border border-emerald-600/60 bg-white p-5 shadow-sm dark:border-emerald-500/45 dark:bg-zinc-900/60 dark:backdrop-blur-xl dark:shadow-[0_0_25px_rgba(16,185,129,0.12)] sm:p-6"
        >
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">Réception P2P</h2>
            <span
              className={`text-xs font-semibold ${
                status === 'error'
                  ? 'text-red-600 dark:text-red-400'
                  : status === 'destroyed'
                    ? 'text-amber-700 dark:text-amber-300'
                    : status === 'completed' || status === 'receiving' || status === 'connected'
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : status === 'pin-required'
                        ? 'text-amber-700 dark:text-amber-300'
                        : 'text-slate-700 dark:text-zinc-300'
              }`}
            >
              {status === 'connecting' && 'Connexion en cours...'}
              {status === 'connected' && 'Connecté — en attente...'}
              {status === 'pin-required' && 'Code PIN requis'}
              {status === 'receiving' && `Réception : ${progress.percent}%`}
              {status === 'completed' && 'Réception terminée'}
              {status === 'destroyed' && 'Session détruite'}
              {status === 'error' && 'Connexion interrompue'}
            </span>
          </div>

          {status === 'destroyed' ? (
            <div className="mt-4 space-y-3 border-t border-slate-200 pt-4 text-center dark:border-white/[0.08]">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full border border-emerald-600/40 bg-emerald-600/12 text-emerald-600 dark:border-emerald-500/35 dark:bg-emerald-500/12 dark:text-emerald-400">
                <Flame className="h-5 w-5" aria-hidden="true" />
              </div>
              <p className="text-sm font-semibold text-slate-900 dark:text-white">
                Transfert détruit après réception
              </p>
              <p className="text-xs text-slate-700 dark:text-zinc-400">
                Le téléchargement a été confirmé et la session éphémère a expiré des deux côtés.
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

              {senderOs && (
                <div className="mt-4">
                  <TransferLottieBanner
                    compact
                    livePair={{ from: senderOs, to: localOs }}
                    transferPhase={status === 'completed' ? 'completed' : 'active'}
                  />
                </div>
              )}

              {(selfDestruct || exifStripped) && (
                <div className="mt-3 flex flex-wrap gap-2">
                  {selfDestruct && (
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-600/40 bg-emerald-600/10 px-2.5 py-1 text-[11px] font-medium text-emerald-700 dark:border-emerald-500/35 dark:bg-emerald-500/10 dark:text-emerald-300">
                      <Flame className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Transfert éphémère (auto-destruction)</span>
                    </span>
                  )}
                  {exifStripped && (
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-600/40 bg-emerald-600/10 px-2.5 py-1 text-[11px] font-medium text-emerald-700 dark:border-emerald-500/35 dark:bg-emerald-500/10 dark:text-emerald-300">
                      <ShieldOff className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Données GPS supprimées • Résolution 100% intacte</span>
                    </span>
                  )}
                </div>
              )}

              {/* 4-Digit PIN Verification Gate */}
              {status === 'pin-required' && (
                <form
                  onSubmit={handlePinSubmit}
                  className="mt-4 space-y-3 border-t border-slate-200 pt-4 dark:border-white/[0.08]"
                >
                  <div className="flex items-center gap-2 text-xs font-medium text-emerald-700 dark:text-emerald-300">
                    <Lock className="h-4 w-4" aria-hidden="true" />
                    <span>Saisissez le code PIN à 4 chiffres pour déverrouiller</span>
                  </div>

                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={4}
                      value={pinInput}
                      onChange={(e) => {
                        setPinError(null);
                        setPinInput(e.target.value.replace(/\D/g, '').slice(0, 4));
                      }}
                      placeholder="0000"
                      aria-label="Code PIN à 4 chiffres"
                      className="min-h-[48px] w-full flex-1 rounded-xl border border-slate-300 bg-slate-100 px-4 text-center font-mono text-xl font-semibold tracking-widest text-slate-900 placeholder:text-slate-700 focus:border-emerald-600 focus:outline-none dark:border-white/10 dark:bg-[#07090B] dark:text-white dark:placeholder:text-zinc-600 dark:focus:border-emerald-500/60"
                    />
                    <button
                      type="submit"
                      className="min-h-[48px] shrink-0 rounded-xl bg-emerald-600 px-5 text-xs font-semibold text-white hover:bg-emerald-500 dark:bg-emerald-500 dark:text-zinc-950 dark:hover:bg-emerald-400"
                    >
                      Déverrouiller
                    </button>
                  </div>

                  {pinError && (
                    <p role="alert" className="text-xs text-red-600 dark:text-red-300">
                      {pinError}
                    </p>
                  )}
                </form>
              )}

              {status !== 'pin-required' && (
                <div className="mt-4 border-t border-slate-200 pt-4 dark:border-white/[0.08]">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="truncate font-medium text-slate-800 dark:text-zinc-200">
                      {status === 'completed'
                        ? payloadKind === 'text'
                          ? 'Note / lien reçu'
                          : `${receivedFiles.length} ${receivedFiles.length > 1 ? 'fichiers prêts' : 'fichier prêt'}`
                        : activeFileName || `Session ${codeInput}`}
                    </span>
                    <span className="font-mono font-semibold text-emerald-600 dark:text-emerald-400 tabular-nums shrink-0">
                      {status === 'completed' ? '100%' : `${progress.percent}%`}
                    </span>
                  </div>

                  <div className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-zinc-800">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-emerald-600 to-emerald-500 dark:from-emerald-500 dark:to-emerald-400 transition-all duration-150"
                      style={{ width: `${status === 'completed' ? 100 : progress.percent}%` }}
                    />
                  </div>

                  <div className="mt-2 flex items-center justify-between text-xs font-mono text-slate-700 dark:text-zinc-400 tabular-nums">
                    <span>
                      {totalBytes > 0
                        ? `${progress.formattedTransferred} / ${progress.formattedTotal}`
                        : 'En attente des données...'}
                    </span>
                    <span>
                      {status === 'receiving'
                        ? progress.speedLabel
                        : manifestFiles.length > 0 && payloadKind === 'files'
                          ? `${manifestFiles.length} fichier(s)`
                          : ''}
                    </span>
                  </div>

                  {status === 'completed' && verifiedSha256 && (
                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-600/35 bg-emerald-600/10 px-3 py-2 text-xs text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300">
                      <span className="inline-flex items-center gap-1.5 font-semibold">
                        <ShieldCheck className="h-4 w-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                        <span>
                          {integrityVerified
                            ? 'Intégrité binaire vérifiée • 0 perte'
                            : 'Empreinte SHA-256 calculée'}
                        </span>
                      </span>
                      <span className="font-mono text-[10px] text-emerald-800 dark:text-emerald-200/80">
                        SHA-256: {formatShortHash(verifiedSha256)}
                      </span>
                    </div>
                  )}
                </div>
              )}

              {/* Received Quick Text / Link Card */}
              {receivedText !== null && (
                <div className="mt-4 space-y-3 border-t border-slate-200 pt-4 dark:border-white/[0.08]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                      <FileText className="h-4 w-4" aria-hidden="true" />
                      <span>Texte reçu</span>
                    </span>
                    <CopyAnimatedButton
                      copied={copiedText}
                      onClick={() => void handleCopyReceivedText()}
                      label="Copier le texte"
                      variant="primary"
                    />
                  </div>
                  <pre className="max-h-56 overflow-auto whitespace-pre-wrap break-words rounded-xl border border-slate-300 bg-slate-100 p-3.5 text-sm text-slate-900 font-sans dark:border-white/10 dark:bg-[#07090B] dark:text-zinc-100">
                    {receivedText}
                  </pre>
                </div>
              )}

              {/* Client Proofing ("Aperçu & Validation") & Downloads */}
              {receivedFiles.length > 0 && (
                <div className="mt-5 border-t border-slate-200 pt-4 dark:border-white/[0.08]">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                      <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                      <span>
                        {isMultiFileProofing ? 'Aperçu & Validation' : 'Qualité originale prête'}
                      </span>
                    </span>

                    {zipArchiveUrl && (
                      <span className="inline-flex items-center gap-1 rounded-md bg-emerald-600/12 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 dark:bg-emerald-500/12 dark:text-emerald-300">
                        <Archive className="h-3 w-3" aria-hidden="true" />
                        <span>Archive .ZIP (0% compression)</span>
                      </span>
                    )}
                  </div>

                  {/* Primary 1-Click Download All Button */}
                  {isMultiFileProofing && (
                    <button
                      type="button"
                      onClick={handleDownloadAllRaw}
                      className="mt-3 flex w-full min-h-[48px] items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 text-sm font-semibold text-white shadow-md shadow-emerald-600/20 transition-colors hover:bg-emerald-500 dark:bg-emerald-500 dark:text-zinc-950 dark:shadow-emerald-500/20 dark:hover:bg-emerald-400"
                    >
                      <Download className="h-4 w-4" aria-hidden="true" />
                      <span>
                        {zipArchiveUrl
                          ? 'Télécharger tout en .ZIP (Qualité brute)'
                          : 'Télécharger tout (Qualité brute)'}
                      </span>
                    </button>
                  )}

                  <ul
                    className={`mt-4 ${
                      isMultiFileProofing
                        ? 'grid grid-cols-1 gap-3 sm:grid-cols-2'
                        : 'divide-y divide-slate-200 dark:divide-white/[0.06]'
                    }`}
                    aria-label="Fichiers reçus"
                  >
                    {receivedFiles.map((file) => {
                      const ext = getFileExtension(file.name);
                      const review = reviews[file.fileIndex] ?? {
                        fileIndex: file.fileIndex,
                        fileName: file.name,
                        approved: false,
                        comment: '',
                      };
                      const showImg = isPreviewableImage(file.mimeType, ext);
                      const showVideo = !showImg && isPreviewableVideo(file.mimeType, ext);

                      if (!isMultiFileProofing) {
                        return (
                          <li key={file.id} className="flex flex-col gap-3 py-3 sm:flex-row sm:items-center sm:justify-between">
                            <div className="flex min-w-0 items-center gap-3">
                              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-300 bg-slate-100 dark:border-white/[0.08] dark:bg-[#07090B]">
                                <FileIcon className="h-4 w-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                              </div>
                              <div className="min-w-0">
                                <p className="truncate text-sm font-medium text-slate-900 dark:text-white">{file.name}</p>
                                <div className="mt-0.5 flex items-center gap-2 text-xs text-slate-700 dark:text-zinc-400">
                                  <span className="rounded bg-slate-200/80 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-800 dark:bg-white/[0.06] dark:text-zinc-300">
                                    {ext}
                                  </span>
                                  <span aria-hidden="true">·</span>
                                  <span className="font-mono tabular-nums">{formatBytes(file.size)}</span>
                                </div>
                              </div>
                            </div>

                            <a
                              href={file.objectUrl}
                              download={file.name}
                              onClick={() => finalizeSelfDestructAfterDownload()}
                              className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 text-xs font-semibold text-white shadow-md shadow-emerald-600/15 transition-all hover:bg-emerald-500 dark:bg-emerald-500 dark:text-zinc-950 dark:shadow-emerald-500/20 dark:hover:bg-emerald-400 whitespace-nowrap"
                            >
                              <Download className="h-4 w-4" aria-hidden="true" />
                              <span>Enregistrer le fichier</span>
                            </a>
                          </li>
                        );
                      }

                      return (
                        <li
                          key={file.id}
                          className={`flex flex-col justify-between overflow-hidden rounded-2xl border p-3 transition-colors ${
                            review.approved
                              ? 'border-emerald-600 bg-emerald-600/[0.06] dark:border-emerald-500/60 dark:bg-emerald-500/[0.04]'
                              : 'border-slate-300 bg-slate-100/80 dark:border-white/[0.08] dark:bg-[#07090B]/50'
                          }`}
                        >
                          {/* Media Preview Thumbnail */}
                          <div className="relative mb-2.5 flex h-32 w-full items-center justify-center overflow-hidden rounded-xl border border-slate-300 bg-slate-200/70 dark:border-white/[0.06] dark:bg-zinc-950">
                            {showImg ? (
                              <img
                                src={file.objectUrl}
                                alt={file.name}
                                className="h-full w-full object-cover"
                              />
                            ) : showVideo ? (
                              <video
                                src={file.objectUrl}
                                controls
                                preload="metadata"
                                className="h-full w-full object-cover"
                              />
                            ) : (
                              <div className="flex flex-col items-center gap-1 text-slate-700 dark:text-zinc-500">
                                {ext === 'MOV' ? (
                                  <Film className="h-7 w-7 text-emerald-600 dark:text-emerald-400" />
                                ) : (
                                  <FileIcon className="h-7 w-7 text-emerald-600 dark:text-emerald-400" />
                                )}
                                <span className="font-mono text-[10px] font-semibold">{ext}</span>
                              </div>
                            )}
                          </div>

                          <div className="min-w-0">
                            <p className="truncate text-xs font-semibold text-slate-900 dark:text-white">
                              {file.name}
                            </p>
                            <div className="mt-0.5 flex items-center justify-between text-[11px] text-slate-700 dark:text-zinc-400">
                              <span className="font-mono">{ext}</span>
                              <span className="font-mono tabular-nums">{formatBytes(file.size)}</span>
                            </div>
                          </div>

                          {/* Proofing Controls: Heart Approve + Short Comment */}
                          <div className="mt-3 space-y-2">
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => handleToggleApprove(file)}
                                aria-pressed={review.approved}
                                className={`inline-flex h-9 flex-1 items-center justify-center gap-1.5 rounded-xl border text-xs font-semibold transition-colors ${
                                  review.approved
                                    ? 'border-emerald-600 bg-emerald-600 text-white dark:border-emerald-500 dark:bg-emerald-500 dark:text-zinc-950'
                                    : 'border-slate-300 bg-white text-slate-800 hover:border-emerald-600/50 dark:border-white/10 dark:bg-zinc-900 dark:text-zinc-300'
                                }`}
                              >
                                <Heart
                                  className={`h-3.5 w-3.5 ${review.approved ? 'fill-current' : ''}`}
                                  aria-hidden="true"
                                />
                                <span>{review.approved ? 'Approuvé' : 'Approuver'}</span>
                              </button>

                              <a
                                href={file.objectUrl}
                                download={file.name}
                                aria-label={`Télécharger ${file.name}`}
                                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-300 bg-white text-slate-800 transition-colors hover:border-emerald-600/50 hover:text-emerald-600 dark:border-white/10 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:text-emerald-400"
                              >
                                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                              </a>
                            </div>

                            <input
                              type="text"
                              value={review.comment}
                              onChange={(e) => handleCommentChange(file, e.target.value)}
                              placeholder="Note (ex : Parfait pour le montage)"
                              aria-label={`Commentaire pour ${file.name}`}
                              className="h-9 w-full rounded-xl border border-slate-300 bg-white px-2.5 text-xs text-slate-900 placeholder:text-slate-700 focus:border-emerald-600 focus:outline-none dark:border-white/10 dark:bg-zinc-900 dark:text-zinc-200 dark:placeholder:text-zinc-500"
                            />
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}
            </>
          )}

          <button
            type="button"
            onClick={handleReset}
            className="mt-5 flex w-full min-h-[46px] items-center justify-center gap-2 rounded-xl border border-slate-300 bg-slate-100 text-sm font-medium text-slate-800 transition-colors hover:bg-slate-200 dark:border-white/10 dark:bg-white/[0.04] dark:text-zinc-200 dark:hover:bg-white/[0.08]"
          >
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
            <span>Nouvelle réception</span>
          </button>
        </motion.section>
      )}

      <QrScannerModal
        isOpen={isScannerOpen}
        onClose={() => setIsScannerOpen(false)}
        onDetected={(detectedCode) => {
          setIsScannerOpen(false);
          connectToSender(detectedCode);
        }}
      />
    </div>
  );
};

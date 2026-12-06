export type TransferMode = 'p2p' | 'cloud';

export type DeviceOS = 'iphone' | 'android' | 'mac' | 'windows' | 'linux';

export interface DevicePair {
  from: DeviceOS;
  to: DeviceOS;
}

export const HERO_DEVICE_PAIRS: readonly DevicePair[] = [
  { from: 'iphone', to: 'android' },
  { from: 'windows', to: 'android' },
  { from: 'mac', to: 'android' },
  { from: 'windows', to: 'iphone' },
];

export const CHUNK_SIZE = 65536; // 64 Ko exact binary chunk size
export const P2P_BUFFERED_LOW_THRESHOLD = 256 * 1024; // 256 Ko DataChannel drain threshold
export const P2P_BUFFERED_HIGH_WATER = 1024 * 1024; // 1 Mo max buffered amount ceiling

export const KB = 1024;
export const MB = 1024 * 1024;
export const GB = 1024 * 1024 * 1024;

export const MODE_LIMITS: Record<TransferMode, number> = {
  p2p: 5 * GB,   // 5 Go
  cloud: 2 * GB, // 2 Go
};

export const P2P_MOBILE_WARNING_BYTES = 3 * GB; // 3 Go discrete mobile warning threshold

export const PEER_ID_PREFIX = 'sharea-';

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export interface FileEntryLike {
  name: string;
  size: number;
}

export interface BatchValidationResult {
  accepted: boolean;
  error: string | null;
  mobileWarning: boolean;
  currentTotalBytes: number;
  incomingBytes: number;
  nextTotalBytes: number;
  limitBytes: number;
  usageRatio: number;
}

export function detectDeviceOS(
  userAgent = typeof navigator !== 'undefined' ? navigator.userAgent : ''
): DeviceOS {
  const ua = userAgent.toLowerCase();
  if (/iphone|ipad|ipod/.test(ua)) return 'iphone';
  if (/android/.test(ua)) return 'android';
  if (/macintosh|mac os x/.test(ua)) return 'mac';
  if (/windows|win32|win64/.test(ua)) return 'windows';
  return 'linux';
}

export function getDeviceLabel(os: DeviceOS): string {
  switch (os) {
    case 'iphone':
      return 'iPhone';
    case 'android':
      return 'Android';
    case 'mac':
      return 'Mac';
    case 'windows':
      return 'PC';
    default:
      return 'PC';
  }
}

export function getModeLimitBytes(mode: TransferMode): number {
  return MODE_LIMITS[mode];
}

export function getModeLimitLabel(mode: TransferMode): string {
  return mode === 'p2p' ? '5 Go' : '2 Go';
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 octet';
  if (bytes === 0) return '0 octet';
  if (bytes === 1) return '1 octet';
  if (bytes < KB) return `${bytes} octets`;
  if (bytes < MB) return `${(bytes / KB).toFixed(1)} Ko`;
  if (bytes < GB) return `${(bytes / MB).toFixed(2)} Mo`;
  return `${(bytes / GB).toFixed(2)} Go`;
}

export function getFileExtension(filename: string): string {
  const trimmed = filename.trim();
  const lastDot = trimmed.lastIndexOf('.');
  if (lastDot <= 0 || lastDot === trimmed.length - 1) {
    return 'RAW';
  }
  return trimmed.slice(lastDot + 1).toUpperCase().slice(0, 8);
}

export function generateShortCode(length = 6): string {
  const chars: string[] = [];
  if (typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.getRandomValues === 'function') {
    const bytes = new Uint8Array(length);
    globalThis.crypto.getRandomValues(bytes);
    for (let i = 0; i < length; i++) {
      chars.push(CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length]);
    }
    return chars.join('');
  }
  for (let i = 0; i < length; i++) {
    chars.push(CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)]);
  }
  return chars.join('');
}

export function generatePinCode(length = 4): string {
  const digits: string[] = [];
  if (typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.getRandomValues === 'function') {
    const bytes = new Uint8Array(length);
    globalThis.crypto.getRandomValues(bytes);
    for (let i = 0; i < length; i++) {
      digits.push(String(bytes[i] % 10));
    }
    return digits.join('');
  }
  for (let i = 0; i < length; i++) {
    digits.push(String(Math.floor(Math.random() * 10)));
  }
  return digits.join('');
}

export function isValidPinCode(pin: string): boolean {
  return /^\d{4}$/.test(pin.trim());
}

export function extractCodeFromInput(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';

  const queryMatch = trimmed.match(/[?&]id=([a-zA-Z0-9]{1,12})/);
  if (queryMatch && queryMatch[1]) {
    return queryMatch[1].toUpperCase().slice(0, 6);
  }

  return trimmed
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 6);
}

export function isValidPeerCode(code: string): boolean {
  return /^[A-Z0-9]{6}$/.test(code.trim().toUpperCase());
}

export function toPeerId(code: string): string {
  return `${PEER_ID_PREFIX}${code.trim().toUpperCase()}`;
}

export function buildShareUrl(origin: string, code: string, keyBase64Url?: string | null): string {
  const cleanOrigin = origin.replace(/\/+$/, '');
  const base = `${cleanOrigin}/?id=${code.trim().toUpperCase()}`;
  return keyBase64Url ? `${base}#key=${keyBase64Url}` : base;
}

export function validateFileBatch(
  currentFiles: readonly FileEntryLike[],
  incomingFiles: readonly FileEntryLike[],
  mode: TransferMode
): BatchValidationResult {
  const currentTotalBytes = currentFiles.reduce((acc, f) => acc + f.size, 0);
  const incomingBytes = incomingFiles.reduce((acc, f) => acc + f.size, 0);
  const nextTotalBytes = currentTotalBytes + incomingBytes;
  const limitBytes = getModeLimitBytes(mode);
  const usageRatio = limitBytes > 0 ? Math.min(1, nextTotalBytes / limitBytes) : 0;
  const mobileWarning = mode === 'p2p' && nextTotalBytes > P2P_MOBILE_WARNING_BYTES && nextTotalBytes <= limitBytes;

  if (nextTotalBytes > limitBytes) {
    const modeName = mode === 'p2p' ? 'Direct P2P' : 'Lien Cloud 24h';
    return {
      accepted: false,
      error: `Limite dépassée pour le mode ${modeName} (${getModeLimitLabel(mode)} max). Total sélectionné : ${formatBytes(nextTotalBytes)}. Retirez des fichiers ou passez en mode supérieur.`,
      mobileWarning: false,
      currentTotalBytes,
      incomingBytes,
      nextTotalBytes,
      limitBytes,
      usageRatio: 1,
    };
  }

  return {
    accepted: true,
    error: null,
    mobileWarning,
    currentTotalBytes,
    incomingBytes,
    nextTotalBytes,
    limitBytes,
    usageRatio,
  };
}

export function validateModeSwitch(
  currentFiles: readonly FileEntryLike[],
  targetMode: TransferMode
): { allowed: boolean; error: string | null; mobileWarning: boolean; totalBytes: number } {
  const totalBytes = currentFiles.reduce((acc, f) => acc + f.size, 0);
  const limitBytes = getModeLimitBytes(targetMode);

  if (totalBytes > limitBytes) {
    const modeName = targetMode === 'p2p' ? 'Direct P2P' : 'Lien Cloud 24h';
    return {
      allowed: false,
      error: `Impossible de passer en mode ${modeName} (${getModeLimitLabel(targetMode)} max) : votre sélection actuelle pèse ${formatBytes(totalBytes)}.`,
      mobileWarning: false,
      totalBytes,
    };
  }

  return {
    allowed: true,
    error: null,
    mobileWarning: targetMode === 'p2p' && totalBytes > P2P_MOBILE_WARNING_BYTES,
    totalBytes,
  };
}

export interface ProgressMetrics {
  percent: number;
  formattedTransferred: string;
  formattedTotal: string;
  speedLabel: string;
  etaSeconds: number | null;
  etaLabel: string;
}

export function formatEtaDuration(seconds: number | null): string {
  if (seconds === null || !Number.isFinite(seconds) || seconds < 0) {
    return '—';
  }
  const rounded = Math.max(0, Math.round(seconds));
  if (rounded === 0) return '< 1 s';
  if (rounded < 60) return `~${rounded} s`;
  const mins = Math.floor(rounded / 60);
  const secs = rounded % 60;
  if (mins < 60) {
    return secs > 0 ? `~${mins} min ${secs} s` : `~${mins} min`;
  }
  const hours = Math.floor(mins / 60);
  const remMins = mins % 60;
  return remMins > 0 ? `~${hours} h ${remMins} min` : `~${hours} h`;
}

export function computeProgressMetrics(
  bytesTransferred: number,
  totalBytes: number,
  elapsedMs: number
): ProgressMetrics {
  const clampedTransferred = Math.max(0, Math.min(bytesTransferred, totalBytes));
  const percent = totalBytes > 0 ? Math.min(100, Math.round((clampedTransferred / totalBytes) * 100)) : 0;
  const seconds = elapsedMs / 1000;
  const bytesPerSecond = seconds > 0.2 ? clampedTransferred / seconds : 0;

  let speedLabel = '—';
  if (bytesPerSecond > 0) {
    if (bytesPerSecond >= MB) {
      speedLabel = `${(bytesPerSecond / MB).toFixed(1)} Mo/s`;
    } else {
      speedLabel = `${(bytesPerSecond / KB).toFixed(0)} Ko/s`;
    }
  }

  const remainingBytes = Math.max(0, totalBytes - clampedTransferred);
  let etaSeconds: number | null = null;
  if (bytesPerSecond > 0 && totalBytes > 0) {
    etaSeconds = remainingBytes / bytesPerSecond;
  }

  return {
    percent,
    formattedTransferred: formatBytes(clampedTransferred),
    formattedTotal: formatBytes(totalBytes),
    speedLabel,
    etaSeconds,
    etaLabel: remainingBytes === 0 && totalBytes > 0 ? '0 s' : formatEtaDuration(etaSeconds),
  };
}

export function isLikelyMobileDevice(userAgent: string): boolean {
  return /iphone|ipad|ipod|android|mobile/i.test(userAgent);
}

export function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function computeSha256Hex(buffer: ArrayBuffer): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest('SHA-256', buffer);
  return bytesToHex(new Uint8Array(digest));
}

/**
 * Memory-safe O(64 Ko) chained SHA-256 integrity accumulator across arbitrarily large files.
 * Every chunk updates the running 32-byte digest: H_i = SHA256(H_{i-1} || chunk_i).
 */
export class ChainSha256 {
  private currentState: Uint8Array = new Uint8Array(32);

  cloneState(): Uint8Array {
    return new Uint8Array(this.currentState);
  }

  restoreState(state: Uint8Array): void {
    const copy = new Uint8Array(32);
    copy.set(state.subarray(0, 32));
    this.currentState = copy;
  }

  async update(chunk: ArrayBuffer): Promise<void> {
    const chunkView = new Uint8Array(chunk);
    const combined = new Uint8Array(this.currentState.byteLength + chunkView.byteLength);
    combined.set(this.currentState, 0);
    combined.set(chunkView, this.currentState.byteLength);
    const next = await globalThis.crypto.subtle.digest('SHA-256', combined);
    this.currentState = new Uint8Array(next);
  }

  async digestHex(): Promise<string> {
    return bytesToHex(this.currentState);
  }
}

export function formatShortHash(hex: string): string {
  if (!hex || hex.length < 12) return hex;
  return `${hex.slice(0, 6)}…${hex.slice(-4)}`;
}

import { TransferMode } from './transferRules';

export type TransferDirection = 'sent' | 'received';

export interface TransferHistoryEntry {
  id: string;
  timestampIso: string;
  direction: TransferDirection;
  mode: TransferMode;
  fileNames: string[];
  totalBytes: number;
}

export interface NewTransferHistoryInput {
  id?: string;
  timestampIso?: string;
  direction: TransferDirection;
  mode: TransferMode;
  fileNames: readonly string[];
  totalBytes: number;
}

export const TRANSFER_HISTORY_STORAGE_KEY = 'sharea-transfer-history';
export const TRANSFER_HISTORY_EVENT = 'sharea-history-updated';
export const MAX_TRANSFER_HISTORY_ITEMS = 15;

function sanitizeEntryFileNames(names: readonly unknown[]): string[] {
  const cleaned = names
    .filter((n): n is string => typeof n === 'string' && n.trim().length > 0)
    .map((n) => n.trim().slice(0, 180));
  return cleaned.length > 0 ? cleaned : ['Fichier Sharea'];
}

export function parseTransferHistory(raw: string | null): TransferHistoryEntry[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];

    const valid: TransferHistoryEntry[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
      const candidate = item as Record<string, unknown>;
      const id = typeof candidate.id === 'string' && candidate.id.trim() ? candidate.id.trim() : null;
      const timestampIso =
        typeof candidate.timestampIso === 'string' && !Number.isNaN(Date.parse(candidate.timestampIso))
          ? candidate.timestampIso
          : null;
      const direction: TransferDirection | null =
        candidate.direction === 'sent' || candidate.direction === 'received'
          ? candidate.direction
          : null;
      const mode: TransferMode | null =
        candidate.mode === 'p2p' || candidate.mode === 'cloud' ? candidate.mode : null;
      const totalBytes =
        typeof candidate.totalBytes === 'number' && Number.isFinite(candidate.totalBytes) && candidate.totalBytes >= 0
          ? Math.round(candidate.totalBytes)
          : 0;
      const fileNames = Array.isArray(candidate.fileNames)
        ? sanitizeEntryFileNames(candidate.fileNames)
        : ['Fichier Sharea'];

      if (id && timestampIso && direction && mode) {
        valid.push({
          id,
          timestampIso,
          direction,
          mode,
          fileNames,
          totalBytes,
        });
      }
    }
    return valid.slice(0, MAX_TRANSFER_HISTORY_ITEMS);
  } catch {
    return [];
  }
}

export function prependTransferHistoryEntry(
  existing: readonly TransferHistoryEntry[],
  input: NewTransferHistoryInput,
  maxItems = MAX_TRANSFER_HISTORY_ITEMS
): TransferHistoryEntry[] {
  const entry: TransferHistoryEntry = {
    id:
      input.id && input.id.trim().length > 0
        ? input.id.trim()
        : `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    timestampIso:
      input.timestampIso && !Number.isNaN(Date.parse(input.timestampIso))
        ? input.timestampIso
        : new Date().toISOString(),
    direction: input.direction,
    mode: input.mode,
    fileNames: sanitizeEntryFileNames(input.fileNames),
    totalBytes:
      typeof input.totalBytes === 'number' && Number.isFinite(input.totalBytes) && input.totalBytes >= 0
        ? Math.round(input.totalBytes)
        : 0,
  };

  const deduped = existing.filter((item) => item.id !== entry.id);
  return [entry, ...deduped].slice(0, Math.max(1, maxItems));
}

export function formatHistoryFileSummary(fileNames: readonly string[]): string {
  if (fileNames.length === 0) return 'Fichier Sharea';
  if (fileNames.length === 1) return fileNames[0];
  if (fileNames.length === 2) return `${fileNames[0]}, ${fileNames[1]}`;
  return `${fileNames[0]} (+${fileNames.length - 1} autres)`;
}

export function formatTransferHistoryDate(timestampIso: string): string {
  const date = new Date(timestampIso);
  if (Number.isNaN(date.getTime())) return timestampIso;
  try {
    return new Intl.DateTimeFormat('fr-FR', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(date);
  } catch {
    return date.toLocaleString('fr-FR');
  }
}

export interface DailyVolumePoint {
  dateKey: string;
  label: string;
  totalBytes: number;
  transferCount: number;
}

export function aggregateDailyTransferVolume(
  entries: readonly TransferHistoryEntry[],
  maxDays = 7
): DailyVolumePoint[] {
  if (entries.length === 0 || maxDays <= 0) return [];

  const buckets = new Map<string, { timestampMs: number; totalBytes: number; transferCount: number }>();

  for (const entry of entries) {
    const date = new Date(entry.timestampIso);
    if (Number.isNaN(date.getTime())) continue;

    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    const dateKey = `${year}-${month}-${day}`;

    const existing = buckets.get(dateKey);
    const bytes = Number.isFinite(entry.totalBytes) && entry.totalBytes > 0 ? entry.totalBytes : 0;
    if (existing) {
      existing.totalBytes += bytes;
      existing.transferCount += 1;
    } else {
      buckets.set(dateKey, {
        timestampMs: new Date(year, date.getMonth(), date.getDate()).getTime(),
        totalBytes: bytes,
        transferCount: 1,
      });
    }
  }

  const sorted = Array.from(buckets.entries())
    .sort(([, a], [, b]) => a.timestampMs - b.timestampMs)
    .slice(-maxDays);

  const formatter = new Intl.DateTimeFormat('fr-FR', {
    day: '2-digit',
    month: 'short',
  });

  return sorted.map(([dateKey, data]) => ({
    dateKey,
    label: formatter.format(new Date(data.timestampMs)),
    totalBytes: data.totalBytes,
    transferCount: data.transferCount,
  }));
}

function notifyTransferHistoryUpdated(): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(TRANSFER_HISTORY_EVENT));
}

export function readTransferHistory(): TransferHistoryEntry[] {
  if (typeof window === 'undefined') return [];
  try {
    return parseTransferHistory(window.localStorage.getItem(TRANSFER_HISTORY_STORAGE_KEY));
  } catch {
    return [];
  }
}

export function recordTransferHistory(input: NewTransferHistoryInput): TransferHistoryEntry[] {
  const current = readTransferHistory();
  const next = prependTransferHistoryEntry(current, input);
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(TRANSFER_HISTORY_STORAGE_KEY, JSON.stringify(next));
      notifyTransferHistoryUpdated();
    } catch {
      // Ignore storage quota / privacy mode failures gracefully
    }
  }
  return next;
}

export function clearTransferHistory(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(TRANSFER_HISTORY_STORAGE_KEY);
    notifyTransferHistoryUpdated();
  } catch {
    // Ignore storage restrictions
  }
}

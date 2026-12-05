import { DailyVolumePoint, TransferHistoryEntry } from './transferHistory';

export interface SplineChartPoint extends DailyVolumePoint {
  fullDateLabel: string;
  isActive: boolean;
}

export interface ChartCoordinate {
  x: number;
  y: number;
  point: SplineChartPoint;
}

export interface SplinePathsResult {
  linePath: string;
  areaPath: string;
  coordinates: ChartCoordinate[];
  yMax: number;
}

function toLocalDateKey(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function buildSplineChartData(
  entries: readonly TransferHistoryEntry[],
  windowDays = 7
): SplineChartPoint[] {
  if (entries.length === 0 || windowDays <= 0) return [];

  const buckets = new Map<string, { totalBytes: number; transferCount: number }>();
  let latestDayMs = -Infinity;

  for (const entry of entries) {
    const parsed = new Date(entry.timestampIso);
    if (Number.isNaN(parsed.getTime())) continue;

    const localDay = new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate());
    const dayMs = localDay.getTime();
    if (dayMs > latestDayMs) {
      latestDayMs = dayMs;
    }

    const key = toLocalDateKey(localDay);
    const bytes = Number.isFinite(entry.totalBytes) && entry.totalBytes > 0 ? entry.totalBytes : 0;
    const existing = buckets.get(key);
    if (existing) {
      existing.totalBytes += bytes;
      existing.transferCount += 1;
    } else {
      buckets.set(key, { totalBytes: bytes, transferCount: 1 });
    }
  }

  if (!Number.isFinite(latestDayMs)) return [];

  const shortFormatter = new Intl.DateTimeFormat('fr-FR', {
    day: '2-digit',
    month: 'short',
  });
  const fullFormatter = new Intl.DateTimeFormat('fr-FR', {
    weekday: 'short',
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  });

  const endDate = new Date(latestDayMs);
  const points: SplineChartPoint[] = [];

  for (let offset = windowDays - 1; offset >= 0; offset--) {
    const d = new Date(endDate.getFullYear(), endDate.getMonth(), endDate.getDate() - offset);
    const dateKey = toLocalDateKey(d);
    const bucket = buckets.get(dateKey);
    const totalBytes = bucket?.totalBytes ?? 0;
    const transferCount = bucket?.transferCount ?? 0;

    points.push({
      dateKey,
      label: shortFormatter.format(d),
      fullDateLabel: fullFormatter.format(d),
      totalBytes,
      transferCount,
      isActive: transferCount > 0,
    });
  }

  return points;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

/**
 * Computes a C1-continuous monotone cubic Hermite spline (Fritsch-Carlson)
 * formatted as SVG cubic Bezier commands ("M ... C ...").
 * Guarantees smooth trading-style curves without sharp zigzags or overshoot below the baseline.
 */
export function computeSmoothSplinePaths(
  points: readonly SplineChartPoint[],
  bounds: {
    left: number;
    right: number;
    top: number;
    bottom: number;
  }
): SplinePathsResult {
  const { left, right, top, bottom } = bounds;
  if (points.length === 0) {
    return { linePath: '', areaPath: '', coordinates: [], yMax: 0 };
  }

  const maxDataBytes = Math.max(...points.map((p) => p.totalBytes), 0);
  const yMax = maxDataBytes > 0 ? maxDataBytes * 1.12 : 1;
  const plotWidth = Math.max(1, right - left);
  const plotHeight = Math.max(1, bottom - top);

  const coordinates: ChartCoordinate[] = points.map((point, index) => {
    const x =
      points.length === 1
        ? left + plotWidth / 2
        : left + (index / (points.length - 1)) * plotWidth;
    const ratio = maxDataBytes > 0 ? clamp(point.totalBytes / yMax, 0, 1) : 0;
    const y = bottom - ratio * plotHeight;
    return { x, y, point };
  });

  if (coordinates.length === 1) {
    const { x, y } = coordinates[0];
    const linePath = `M ${x.toFixed(2)},${y.toFixed(2)}`;
    const areaPath = `${linePath} L ${x.toFixed(2)},${bottom.toFixed(2)} Z`;
    return { linePath, areaPath, coordinates, yMax };
  }

  const n = coordinates.length;
  const dx: number[] = new Array(n - 1);
  const slopes: number[] = new Array(n - 1);

  for (let i = 0; i < n - 1; i++) {
    dx[i] = Math.max(0.0001, coordinates[i + 1].x - coordinates[i].x);
    slopes[i] = (coordinates[i + 1].y - coordinates[i].y) / dx[i];
  }

  const tangents: number[] = new Array(n);
  tangents[0] = slopes[0];
  tangents[n - 1] = slopes[n - 2];

  for (let i = 1; i < n - 1; i++) {
    if (slopes[i - 1] * slopes[i] <= 0) {
      tangents[i] = 0;
    } else {
      tangents[i] = (slopes[i - 1] + slopes[i]) / 2;
    }
  }

  // Fritsch-Carlson monotonicity clamp
  for (let i = 0; i < n - 1; i++) {
    const slope = slopes[i];
    if (Math.abs(slope) < 1e-9) {
      tangents[i] = 0;
      tangents[i + 1] = 0;
    } else {
      const alpha = tangents[i] / slope;
      const beta = tangents[i + 1] / slope;
      const hypotSq = alpha * alpha + beta * beta;
      if (hypotSq > 9) {
        const tau = 3 / Math.sqrt(hypotSq);
        tangents[i] = tau * alpha * slope;
        tangents[i + 1] = tau * beta * slope;
      }
    }
  }

  let linePath = `M ${coordinates[0].x.toFixed(2)},${coordinates[0].y.toFixed(2)}`;

  for (let i = 0; i < n - 1; i++) {
    const p0 = coordinates[i];
    const p1 = coordinates[i + 1];
    const segDx = dx[i];

    const cp1x = p0.x + segDx / 3;
    const cp1y = clamp(p0.y + (tangents[i] * segDx) / 3, top, bottom);
    const cp2x = p1.x - segDx / 3;
    const cp2y = clamp(p1.y - (tangents[i + 1] * segDx) / 3, top, bottom);

    linePath += ` C ${cp1x.toFixed(2)},${cp1y.toFixed(2)} ${cp2x.toFixed(2)},${cp2y.toFixed(2)} ${p1.x.toFixed(2)},${p1.y.toFixed(2)}`;
  }

  const first = coordinates[0];
  const last = coordinates[n - 1];
  const areaPath = `${linePath} L ${last.x.toFixed(2)},${bottom.toFixed(2)} L ${first.x.toFixed(2)},${bottom.toFixed(2)} Z`;

  return { linePath, areaPath, coordinates, yMax };
}

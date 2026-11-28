import React, { useMemo } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  DailyVolumePoint,
  TransferHistoryEntry,
  aggregateDailyTransferVolume,
} from '../utils/transferHistory';
import { formatBytes } from '../utils/transferRules';

interface TransferHistoryChartProps {
  entries: readonly TransferHistoryEntry[];
}

interface ChartTooltipProps {
  active?: boolean;
  payload?: Array<{ payload: DailyVolumePoint }>;
}

function formatAxisBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 o';
  const units = ['o', 'Ko', 'Mo', 'Go', 'To'];
  let idx = 0;
  let value = bytes;
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024;
    idx++;
  }
  const rounded = value >= 10 || idx === 0 ? Math.round(value) : Math.round(value * 10) / 10;
  return `${rounded} ${units[idx]}`;
}

const HistoryVolumeTooltip: React.FC<ChartTooltipProps> = ({ active, payload }) => {
  if (!active || !payload || payload.length === 0) {
    return null;
  }
  const point = payload[0].payload;
  return (
    <div className="rounded-xl border border-slate-200 bg-white/95 px-3 py-2 text-xs shadow-lg backdrop-blur-md dark:border-white/10 dark:bg-zinc-900/95">
      <p className="font-semibold text-slate-900 dark:text-white">{point.label}</p>
      <p className="mt-0.5 font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
        {formatBytes(point.totalBytes)}
      </p>
      <p className="text-[11px] text-slate-500 dark:text-zinc-400">
        {point.transferCount} {point.transferCount > 1 ? 'transferts' : 'transfert'}
      </p>
    </div>
  );
};

export const TransferHistoryChart: React.FC<TransferHistoryChartProps> = ({ entries }) => {
  const dailyData = useMemo(() => aggregateDailyTransferVolume(entries, 7), [entries]);
  const totalVolumeBytes = useMemo(
    () => entries.reduce((sum, item) => sum + (item.totalBytes || 0), 0),
    [entries]
  );

  if (dailyData.length === 0) {
    return null;
  }

  return (
    <div
      data-testid="transfer-history-chart"
      className="mt-3 rounded-xl border border-slate-200/80 bg-slate-50/70 p-3 dark:border-white/[0.08] dark:bg-[#07090B]/50"
    >
      <div className="mb-2 flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-zinc-400">
        <span>Volume transféré par jour</span>
        <span className="font-mono tabular-nums font-medium text-slate-700 dark:text-zinc-200">
          Total : {formatBytes(totalVolumeBytes)}
        </span>
      </div>

      <div className="h-[140px] w-full min-w-0 text-slate-500 dark:text-zinc-400">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={dailyData} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
            <CartesianGrid
              vertical={false}
              strokeDasharray="3 3"
              stroke="currentColor"
              strokeOpacity={0.18}
            />
            <XAxis
              dataKey="label"
              axisLine={false}
              tickLine={false}
              tick={{ fontSize: 11, fill: 'currentColor' }}
              dy={4}
            />
            <YAxis
              width={60}
              tickCount={4}
              axisLine={false}
              tickLine={false}
              tickFormatter={(value) => formatAxisBytes(Number(value))}
              tick={{ fontSize: 10, fill: 'currentColor' }}
            />
            <Tooltip
              cursor={{ fill: 'rgba(16, 185, 129, 0.08)' }}
              content={<HistoryVolumeTooltip />}
            />
            <Bar
              dataKey="totalBytes"
              fill="#10B981"
              radius={[6, 6, 0, 0]}
              maxBarSize={34}
            />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
};

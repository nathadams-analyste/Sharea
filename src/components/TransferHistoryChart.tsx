import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { TransferHistoryEntry } from '../utils/transferHistory';
import { computeSmoothSplinePaths, buildSplineChartData } from '../utils/splineChart';
import { formatBytes } from '../utils/transferRules';

interface TransferHistoryChartProps {
  entries: readonly TransferHistoryEntry[];
}

const DEFAULT_SVG_WIDTH = 520;
const SVG_HEIGHT = 156;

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

export const TransferHistoryChart: React.FC<TransferHistoryChartProps> = ({ entries }) => {
  const gradientId = useId().replace(/:/g, '');
  const containerRef = useRef<HTMLDivElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [chartWidth, setChartWidth] = useState<number>(DEFAULT_SVG_WIDTH);
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const updateWidth = () => {
      const w = Math.round(el.getBoundingClientRect().width);
      if (w > 120) {
        setChartWidth(w);
      }
    };

    updateWidth();

    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => updateWidth());
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const plotBounds = useMemo(
    () => ({
      left: chartWidth < 380 ? 44 : 54,
      right: Math.max(chartWidth < 380 ? 180 : 200, chartWidth - 16),
      top: 14,
      bottom: 124,
    }),
    [chartWidth]
  );

  const splineData = useMemo(() => buildSplineChartData(entries, 7), [entries]);
  const totalVolumeBytes = useMemo(
    () => entries.reduce((sum, item) => sum + (item.totalBytes || 0), 0),
    [entries]
  );

  const { linePath, areaPath, coordinates, yMax } = useMemo(
    () => computeSmoothSplinePaths(splineData, plotBounds),
    [plotBounds, splineData]
  );

  if (splineData.length === 0) {
    return null;
  }

  const gridLevels = [0, 0.333, 0.666, 1];
  const activeCoord =
    hoveredIndex !== null && coordinates[hoveredIndex] ? coordinates[hoveredIndex] : null;

  const updateHoveredFromClientX = (clientX: number) => {
    const svg = svgRef.current;
    if (!svg || coordinates.length === 0) return;
    const rect = svg.getBoundingClientRect();
    if (rect.width <= 0) return;

    const svgX = ((clientX - rect.left) / rect.width) * chartWidth;
    let closestIdx = 0;
    let minDistance = Infinity;
    for (let i = 0; i < coordinates.length; i++) {
      const dist = Math.abs(coordinates[i].x - svgX);
      if (dist < minDistance) {
        minDistance = dist;
        closestIdx = i;
      }
    }
    setHoveredIndex(closestIdx);
  };

  const tooltipLeftPercent = activeCoord
    ? Math.max(16, Math.min(84, (activeCoord.x / chartWidth) * 100))
    : 50;

  return (
    <div
      data-testid="transfer-history-chart"
      className="mt-3 rounded-xl border border-slate-300 bg-slate-100/80 p-3 dark:border-white/[0.08] dark:bg-[#07090B]/50"
    >
      <div className="mb-2 flex items-center justify-between gap-2 text-[11px] text-slate-700 dark:text-zinc-400">
        <span className="font-medium">Volume transféré par jour</span>
        <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-zinc-200">
          Total : {formatBytes(totalVolumeBytes)}
        </span>
      </div>

      <div ref={containerRef} className="relative h-[156px] w-full select-none">
        {activeCoord && (
          <div
            role="status"
            data-testid="chart-spline-tooltip"
            style={{ left: `${tooltipLeftPercent}%` }}
            className="pointer-events-none absolute top-1 z-20 -translate-x-1/2 rounded-xl border border-slate-300 bg-white/95 px-3 py-1.5 text-xs shadow-md backdrop-blur-md dark:border-white/15 dark:bg-zinc-900/95 dark:shadow-xl"
          >
            <p className="whitespace-nowrap font-semibold capitalize text-slate-900 dark:text-white">
              {activeCoord.point.fullDateLabel}
            </p>
            <div className="mt-0.5 flex items-center gap-2 whitespace-nowrap">
              <span className="font-mono font-semibold tabular-nums text-[#059669] dark:text-[#10B981]">
                {formatBytes(activeCoord.point.totalBytes)}
              </span>
              <span className="text-[11px] text-slate-700 dark:text-zinc-400">
                · {activeCoord.point.transferCount}{' '}
                {activeCoord.point.transferCount > 1 ? 'transferts' : 'transfert'}
              </span>
            </div>
          </div>
        )}

        <svg
          ref={svgRef}
          viewBox={`0 0 ${chartWidth} ${SVG_HEIGHT}`}
          role="img"
          aria-label="Graphique en courbe lissée du volume transféré par jour"
          data-testid="transfer-history-spline-svg"
          onMouseMove={(e) => updateHoveredFromClientX(e.clientX)}
          onMouseLeave={() => setHoveredIndex(null)}
          onTouchStart={(e) => {
            if (e.touches[0]) updateHoveredFromClientX(e.touches[0].clientX);
          }}
          onTouchMove={(e) => {
            if (e.touches[0]) updateHoveredFromClientX(e.touches[0].clientX);
          }}
          className="h-full w-full overflow-visible touch-pan-y"
        >
          <defs>
            <linearGradient id={`${gradientId}-light`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#059669" stopOpacity="0.25" />
              <stop offset="100%" stopColor="#059669" stopOpacity="0" />
            </linearGradient>
            <linearGradient id={`${gradientId}-dark`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#10B981" stopOpacity="0.25" />
              <stop offset="100%" stopColor="#10B981" stopOpacity="0" />
            </linearGradient>
          </defs>

          {/* Horizontal dashed gridlines & Y-axis labels */}
          {gridLevels.map((ratio) => {
            const y = plotBounds.bottom - ratio * (plotBounds.bottom - plotBounds.top);
            const axisValue = ratio === 0 ? 0 : yMax * ratio;
            return (
              <g key={ratio}>
                <line
                  x1={plotBounds.left}
                  x2={plotBounds.right}
                  y1={y}
                  y2={y}
                  stroke="currentColor"
                  strokeOpacity={0.22}
                  strokeDasharray="3 4"
                  strokeWidth={1}
                  className="text-slate-400 dark:text-zinc-600"
                />
                <text
                  x={plotBounds.left - 8}
                  y={y + 3.5}
                  textAnchor="end"
                  fontSize="10"
                  fontFamily="var(--font-mono)"
                  className="fill-slate-700 dark:fill-zinc-400"
                >
                  {formatAxisBytes(axisValue)}
                </text>
              </g>
            );
          })}

          {/* Area fill under the smooth curve */}
          {areaPath && (
            <>
              <path
                d={areaPath}
                fill={`url(#${gradientId}-light)`}
                className="dark:hidden"
              />
              <path
                d={areaPath}
                fill={`url(#${gradientId}-dark)`}
                className="hidden dark:inline"
              />
            </>
          )}

          {/* Smooth cubic Bezier curve stroke */}
          {linePath && (
            <path
              d={linePath}
              fill="none"
              strokeWidth={2.5}
              strokeLinecap="round"
              strokeLinejoin="round"
              data-testid="transfer-history-spline-path"
              className="stroke-[#059669] dark:stroke-[#10B981]"
            />
          )}

          {/* Active hover / touch guide line */}
          {activeCoord && (
            <line
              x1={activeCoord.x}
              x2={activeCoord.x}
              y1={plotBounds.top}
              y2={plotBounds.bottom}
              stroke="currentColor"
              strokeDasharray="3 3"
              strokeWidth={1.2}
              className="text-emerald-600/60 dark:text-emerald-400/50"
            />
          )}

          {/* Discrete points on each active day + interactive hit targets */}
          {coordinates.map((coord, idx) => {
            const isFocused = hoveredIndex === idx;
            return (
              <g key={coord.point.dateKey}>
                {coord.point.isActive && (
                  <circle
                    cx={coord.x}
                    cy={coord.y}
                    r={isFocused ? 5.2 : 3.4}
                    strokeWidth={isFocused ? 2.5 : 1.75}
                    data-testid="chart-active-dot"
                    className="fill-white stroke-[#059669] transition-all duration-150 dark:fill-[#07090B] dark:stroke-[#10B981]"
                  />
                )}
                {!coord.point.isActive && isFocused && (
                  <circle
                    cx={coord.x}
                    cy={coord.y}
                    r={4}
                    strokeWidth={2}
                    className="fill-white stroke-[#059669]/70 dark:fill-[#07090B] dark:stroke-[#10B981]/70"
                  />
                )}

                <text
                  x={coord.x}
                  y={SVG_HEIGHT - 8}
                  textAnchor="middle"
                  fontSize={chartWidth < 380 ? '9.5' : '10.5'}
                  fontWeight={isFocused || coord.point.isActive ? 600 : 400}
                  className={
                    isFocused
                      ? 'fill-[#059669] dark:fill-[#10B981]'
                      : 'fill-slate-700 dark:fill-zinc-400'
                  }
                >
                  {coord.point.label}
                </text>

                {/* Generous invisible hit area per day for mouse hover and finger touch */}
                <rect
                  x={coord.x - (plotBounds.right - plotBounds.left) / (coordinates.length * 2)}
                  y={plotBounds.top - 6}
                  width={(plotBounds.right - plotBounds.left) / coordinates.length}
                  height={plotBounds.bottom - plotBounds.top + 30}
                  fill="transparent"
                  className="cursor-pointer"
                  onMouseEnter={() => setHoveredIndex(idx)}
                  onClick={() => setHoveredIndex(idx)}
                />
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
};

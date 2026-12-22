import { useMemo } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { HistogramData } from '../../types/dies';

interface HistogramChartProps {
  title: string;
  histogram: HistogramData;
  mode?: 'gray' | 'rgb';
  height?: number;
}

export function HistogramChart({
  title,
  histogram,
  mode = 'rgb',
  height = 220,
}: HistogramChartProps) {
  // Downsample 256 bins to 128 grouped bins (2 values per point) for crisp chart readability while preserving exact sums
  const data = useMemo(() => {
    const out: { bin: number; gray: number; red: number; green: number; blue: number }[] = [];
    for (let i = 0; i < 256; i += 2) {
      out.push({
        bin: i,
        gray: (histogram?.gray?.[i] || 0) + (histogram?.gray?.[i + 1] || 0),
        red: (histogram?.red?.[i] || 0) + (histogram?.red?.[i + 1] || 0),
        green: (histogram?.green?.[i] || 0) + (histogram?.green?.[i + 1] || 0),
        blue: (histogram?.blue?.[i] || 0) + (histogram?.blue?.[i + 1] || 0),
      });
    }
    return out;
  }, [histogram]);

  const gStats = histogram?.stats?.gray || { mean: 0, stdDev: 0, min: 0, max: 0 };

  return (
    <div className="rounded-2xl border border-[#E2E5EB] bg-white p-4 dark:border-[#262B36] dark:bg-[#171A21]">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-[#14171F] dark:text-[#F1F3F7]">{title}</h3>
        <div className="flex items-center gap-3 text-xs text-[#5C6370] tabular-nums dark:text-[#9CA3AF]">
          <span>Mean {gStats.mean}</span>
          <span aria-hidden="true">·</span>
          <span>σ {gStats.stdDev}</span>
          <span aria-hidden="true">·</span>
          <span>
            Range {gStats.min}–{gStats.max}
          </span>
        </div>
      </div>
      <div style={{ height }}>
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={data} margin={{ top: 4, right: 6, left: -18, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.18)" />
            <XAxis
              dataKey="bin"
              tick={{ fontSize: 11, fill: '#64748B' }}
              tickCount={6}
              axisLine={false}
              tickLine={false}
            />
            <YAxis
              tick={{ fontSize: 10, fill: '#64748B' }}
              axisLine={false}
              tickLine={false}
              width={44}
            />
            <Tooltip
              contentStyle={{
                backgroundColor: '#171A21',
                border: '1px solid #262B36',
                borderRadius: '10px',
                fontSize: '12px',
                color: '#F1F3F7',
              }}
              labelFormatter={(l) => `Intensity ${l}–${Number(l) + 1}`}
            />
            {mode === 'gray' ? (
              <Area
                type="monotone"
                dataKey="gray"
                name="Luminance"
                stroke="#4F5CEB"
                fill="#4F5CEB"
                fillOpacity={0.22}
                strokeWidth={1.6}
                isAnimationActive={false}
              />
            ) : (
              <>
                <Area
                  type="monotone"
                  dataKey="red"
                  name="Red"
                  stroke="#DC2626"
                  fill="#DC2626"
                  fillOpacity={0.14}
                  strokeWidth={1.4}
                  isAnimationActive={false}
                />
                <Area
                  type="monotone"
                  dataKey="green"
                  name="Green"
                  stroke="#16A34A"
                  fill="#16A34A"
                  fillOpacity={0.14}
                  strokeWidth={1.4}
                  isAnimationActive={false}
                />
                <Area
                  type="monotone"
                  dataKey="blue"
                  name="Blue"
                  stroke="#2563EB"
                  fill="#2563EB"
                  fillOpacity={0.14}
                  strokeWidth={1.4}
                  isAnimationActive={false}
                />
              </>
            )}
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

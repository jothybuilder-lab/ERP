import React, { useState } from 'react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ReferenceLine,
} from 'recharts';

export interface CostTrendDataPoint {
  month: string;
  actualCost: number;
  baseline: number;
}

const DEFAULT_COST_TREND: CostTrendDataPoint[] = [
  { month: 'Jan', actualCost: 1600, baseline: 3700 },
  { month: 'Feb', actualCost: 1450, baseline: 4400 },
  { month: 'Mar', actualCost: 1700, baseline: 3900 },
  { month: 'Apr', actualCost: 2100, baseline: 4500 },
  { month: 'May', actualCost: 3400, baseline: 3200 },
  { month: 'Jun', actualCost: 4200, baseline: 4700 },
  { month: 'Jul', actualCost: 3900, baseline: 5100 },
  { month: 'Aug', actualCost: 2700, baseline: 4100 },
  { month: 'Sep', actualCost: 2600, baseline: 4400 },
  { month: 'Oct', actualCost: 3000, baseline: 5000 },
  { month: 'Nov', actualCost: 4200, baseline: 4800 },
  { month: 'Dec', actualCost: 3600, baseline: 4400 },
];

export const BuildIqCostTrendChart: React.FC<{ data?: CostTrendDataPoint[] }> = ({
  data = DEFAULT_COST_TREND,
}) => {
  const [activeMonth, setActiveMonth] = useState<string | null>(null);

  return (
    <div className="bg-white rounded-2xl p-5 shadow-[0_1px_3px_rgba(0,0,0,0.02)] border border-slate-200/70 flex flex-col justify-between h-full relative select-none">
      {/* Chart Header & Legend */}
      <div className="flex items-center justify-between pb-3">
        <h3 className="text-sm font-bold text-[#111111]">Cost Trend Analysis</h3>
        <div className="flex items-center gap-4 text-xs">
          <div className="flex items-center gap-1.5 text-slate-700 font-medium">
            <span className="w-2.5 h-2.5 rounded-full bg-[#3734D5]" />
            <span>Actual Cost</span>
          </div>
          <div className="flex items-center gap-1.5 text-slate-400 font-medium">
            <span className="w-2.5 h-2.5 rounded-full bg-[#CBD5E1]" />
            <span>Baseline</span>
          </div>
        </div>
      </div>

      {/* Recharts Area Canvas */}
      <div className="flex-1 min-h-[240px] relative">
        {/* Persistent Callout for May (matching the screenshot reference) */}
        {!activeMonth && (
          <div
            className="absolute z-10 pointer-events-none hidden sm:block"
            style={{ left: '33%', top: '32%' }}
          >
            <div className="bg-white px-3 py-2 rounded-xl shadow-[0_4px_16px_rgba(0,0,0,0.08)] border border-slate-100 text-[11px] space-y-1">
              <p className="font-bold text-[#111111] text-xs">May, 2025</p>
              <div className="flex items-center gap-1.5 text-slate-700">
                <span className="w-2 h-2 rounded-full bg-[#3734D5]" />
                <span className="font-medium text-slate-500">Actual Cost:</span>
                <span className="font-bold text-[#111111]">$340</span>
              </div>
              <div className="flex items-center gap-1.5 text-slate-500">
                <span className="w-2 h-2 rounded-full bg-[#CBD5E1]" />
                <span className="font-medium text-slate-500">Baseline:</span>
                <span className="font-semibold text-slate-700">$320</span>
              </div>
            </div>
          </div>
        )}

        <ResponsiveContainer width="100%" height={240}>
          <AreaChart
            data={data}
            margin={{ top: 15, right: 10, left: -15, bottom: 0 }}
            onMouseMove={(state) => {
              if (state && state.activeLabel) {
                setActiveMonth(state.activeLabel as string);
              }
            }}
            onMouseLeave={() => setActiveMonth(null)}
          >
            <defs>
              <linearGradient id="actualGradient" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#3734D5" stopOpacity={0.25} />
                <stop offset="90%" stopColor="#3734D5" stopOpacity={0.01} />
              </linearGradient>
              <linearGradient id="baselineGradient" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#E2E8F0" stopOpacity={0.4} />
                <stop offset="90%" stopColor="#F8FAFC" stopOpacity={0.05} />
              </linearGradient>
            </defs>

            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#F1F5F9" />

            <XAxis
              dataKey="month"
              tick={{ fill: '#777777', fontSize: 11 }}
              axisLine={false}
              tickLine={false}
            />
            <YAxis
              tick={{ fill: '#777777', fontSize: 11 }}
              axisLine={false}
              tickLine={false}
              tickFormatter={(v) => `$${v.toLocaleString()}`}
              ticks={[0, 1500, 3000, 4500, 6000, 7500]}
              domain={[0, 7500]}
            />

            {/* Vertical dashed guideline for May */}
            <ReferenceLine
              x="May"
              stroke="#94A3B8"
              strokeDasharray="3 3"
              strokeWidth={1.5}
            />

            <Tooltip
              content={({ active, payload, label }) => {
                if (active && payload && payload.length) {
                  return (
                    <div className="bg-white px-3 py-2 rounded-xl shadow-[0_4px_16px_rgba(0,0,0,0.1)] border border-slate-100 text-[11px] space-y-1">
                      <p className="font-bold text-[#111111] text-xs">{label}, 2025</p>
                      <div className="flex items-center gap-1.5 text-slate-700">
                        <span className="w-2 h-2 rounded-full bg-[#3734D5]" />
                        <span className="font-medium text-slate-500">Actual Cost:</span>
                        <span className="font-bold text-[#111111]">${payload[1]?.value || payload[0]?.value}</span>
                      </div>
                      <div className="flex items-center gap-1.5 text-slate-500">
                        <span className="w-2 h-2 rounded-full bg-[#CBD5E1]" />
                        <span className="font-medium text-slate-500">Baseline:</span>
                        <span className="font-semibold text-slate-700">${payload[0]?.value}</span>
                      </div>
                    </div>
                  );
                }
                return null;
              }}
            />

            {/* Baseline Area (soft grey) */}
            <Area
              type="monotone"
              dataKey="baseline"
              stroke="#CBD5E1"
              strokeWidth={1.5}
              fillOpacity={1}
              fill="url(#baselineGradient)"
            />

            {/* Actual Cost Area (deep blue/purple curve with gradient) */}
            <Area
              type="monotone"
              dataKey="actualCost"
              stroke="#3734D5"
              strokeWidth={2}
              fillOpacity={1}
              fill="url(#actualGradient)"
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
};

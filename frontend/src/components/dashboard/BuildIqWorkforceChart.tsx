import React from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
} from 'recharts';

export interface WorkforceAllocationItem {
  category: string;
  allocated: number;
  available: number;
}

const DEFAULT_WORKFORCE: WorkforceAllocationItem[] = [
  { category: 'Site Workers', allocated: 36, available: 52 },
  { category: 'Engineers', allocated: 28, available: 42 },
  { category: 'Supervisors', allocated: 14, available: 18 },
  { category: 'Admin', allocated: 24, available: 30 },
  { category: 'Safety', allocated: 15, available: 12 },
];

export const BuildIqWorkforceChart: React.FC<{ data?: WorkforceAllocationItem[] }> = ({
  data = DEFAULT_WORKFORCE,
}) => {
  return (
    <div className="bg-white rounded-2xl p-5 shadow-[0_1px_3px_rgba(0,0,0,0.02)] border border-slate-200/70 flex flex-col justify-between h-full select-none">
      {/* Header & Legend */}
      <div className="flex items-center justify-between pb-3">
        <h3 className="text-sm font-bold text-[#111111]">Workforce Allocation</h3>
        <div className="flex items-center gap-3.5 text-xs">
          <div className="flex items-center gap-1.5 text-slate-700 font-medium">
            <span className="w-2.5 h-2.5 rounded-full bg-[#3734D5]" />
            <span>Allocated</span>
          </div>
          <div className="flex items-center gap-1.5 text-slate-400 font-medium">
            <span className="w-2.5 h-2.5 rounded-full bg-[#CBD5E1]" />
            <span>Available</span>
          </div>
        </div>
      </div>

      {/* Grouped Bar Canvas with Authentic Diagonal Stripes */}
      <div className="flex-1 min-h-[220px]">
        <ResponsiveContainer width="100%" height={220}>
          <BarChart
            data={data}
            margin={{ top: 15, right: 10, left: -20, bottom: 0 }}
            barGap={6}
          >
            <defs>
              <pattern
                id="diagonalStripes"
                width="6"
                height="6"
                patternTransform="rotate(45)"
                patternUnits="userSpaceOnUse"
              >
                <rect width="6" height="6" fill="#F8FAFC" />
                <line
                  x1="0"
                  y1="0"
                  x2="0"
                  y2="6"
                  stroke="#CBD5E1"
                  strokeWidth="2"
                />
              </pattern>
            </defs>

            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#F1F5F9" />

            <XAxis
              dataKey="category"
              tick={{ fill: '#777777', fontSize: 11 }}
              axisLine={false}
              tickLine={false}
            />
            <YAxis
              tick={{ fill: '#777777', fontSize: 11 }}
              axisLine={false}
              tickLine={false}
              ticks={[0, 15, 30, 45, 60]}
              domain={[0, 60]}
            />
            <Tooltip
              content={({ active, payload, label }) => {
                if (active && payload && payload.length) {
                  return (
                    <div className="bg-white p-2.5 rounded-xl shadow-[0_4px_16px_rgba(0,0,0,0.08)] border border-slate-100 text-xs space-y-1">
                      <p className="font-bold text-[#111111]">{label}</p>
                      <p className="text-[#3734D5] font-semibold">
                        Allocated: {payload[0]?.value} Personnel
                      </p>
                      <p className="text-slate-500 font-medium">
                        Available: {payload[1]?.value} Personnel
                      </p>
                    </div>
                  );
                }
                return null;
              }}
            />
            {/* Allocated Bar: Deep Blue/Purple */}
            <Bar
              dataKey="allocated"
              fill="#3734D5"
              radius={[6, 6, 0, 0]}
              maxBarSize={28}
            />
            {/* Available Bar: Diagonal Stripes with subtle border */}
            <Bar
              dataKey="available"
              fill="url(#diagonalStripes)"
              stroke="#CBD5E1"
              strokeWidth={1}
              radius={[6, 6, 0, 0]}
              maxBarSize={28}
            />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
};

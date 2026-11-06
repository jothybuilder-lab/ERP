import React from 'react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
} from 'recharts';

export interface SchedulePerformancePoint {
  week: string;
  actualProgress: number;
  plannedProgress: number;
}

const DEFAULT_SCHEDULE: SchedulePerformancePoint[] = [
  { week: 'W1', actualProgress: 14, plannedProgress: 12 },
  { week: 'W2', actualProgress: 28, plannedProgress: 26 },
  { week: 'W3', actualProgress: 18, plannedProgress: 22 },
  { week: 'W4', actualProgress: 32, plannedProgress: 35 },
  { week: 'W5', actualProgress: 27, plannedProgress: 24 },
  { week: 'W6', actualProgress: 48, plannedProgress: 42 },
];

export const BuildIqScheduleChart: React.FC<{ data?: SchedulePerformancePoint[] }> = ({
  data = DEFAULT_SCHEDULE,
}) => {
  return (
    <div className="bg-white rounded-2xl p-5 shadow-[0_1px_3px_rgba(0,0,0,0.02)] border border-slate-200/70 flex flex-col justify-between h-full select-none">
      {/* Header & Legend */}
      <div className="flex items-center justify-between pb-3">
        <h3 className="text-sm font-bold text-[#111111]">Schedule Performance</h3>
        <div className="flex items-center gap-3.5 text-xs">
          <div className="flex items-center gap-1.5 text-slate-700 font-medium">
            <span className="w-2.5 h-2.5 rounded-full bg-[#4285F4]" />
            <span>Actual Progress</span>
          </div>
          <div className="flex items-center gap-1.5 text-slate-400 font-medium">
            <span className="w-2.5 h-2.5 rounded-full bg-[#CBD5E1]" />
            <span>Planned Progress</span>
          </div>
        </div>
      </div>

      {/* Smooth Area/Line Canvas */}
      <div className="flex-1 min-h-[220px]">
        <ResponsiveContainer width="100%" height={220}>
          <AreaChart
            data={data}
            margin={{ top: 15, right: 10, left: -20, bottom: 0 }}
          >
            <defs>
              <linearGradient id="schedulePlannedGradient" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#CBD5E1" stopOpacity={0.45} />
                <stop offset="90%" stopColor="#F1F5F9" stopOpacity={0.05} />
              </linearGradient>
            </defs>

            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#F1F5F9" />
            <XAxis
              dataKey="week"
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
                      <p className="font-bold text-[#111111]">Week {label}</p>
                      <p className="text-[#4285F4] font-semibold">
                        Actual: {payload[1]?.value || payload[0]?.value}%
                      </p>
                      <p className="text-slate-500 font-medium">
                        Planned: {payload[0]?.value}%
                      </p>
                    </div>
                  );
                }
                return null;
              }}
            />

            {/* Planned Progress Shaded Spline Area */}
            <Area
              type="monotone"
              dataKey="plannedProgress"
              stroke="#CBD5E1"
              strokeWidth={1.5}
              fill="url(#schedulePlannedGradient)"
            />

            {/* Actual Progress Line Curve */}
            <Line
              type="monotone"
              dataKey="actualProgress"
              stroke="#4285F4"
              strokeWidth={2.2}
              dot={false}
              activeDot={{ r: 4, fill: '#4285F4' }}
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
};

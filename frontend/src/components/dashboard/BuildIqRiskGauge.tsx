import React from 'react';

export interface BuildIqRiskGaugeProps {
  score?: number; // e.g. 80
  level?: 'Low' | 'Medium' | 'High' | 'Critical';
}

export const BuildIqRiskGauge: React.FC<BuildIqRiskGaugeProps> = ({
  score = 80,
  level = 'Medium',
}) => {
  return (
    <div className="bg-white rounded-2xl p-5 shadow-[0_1px_3px_rgba(0,0,0,0.02)] border border-slate-200/70 flex flex-col justify-between h-full select-none">
      {/* Title */}
      <h3 className="text-sm font-bold text-[#111111] pb-1">Risk Distribution</h3>

      {/* Semicircle Gauge SVG */}
      <div className="flex-1 flex flex-col items-center justify-center relative py-3">
        <div className="w-52 h-32 relative flex items-end justify-center">
          <svg viewBox="0 0 120 70" className="w-full h-full overflow-visible">
            {/* Background Track Arc */}
            <path
              d="M 15 62 A 45 45 0 0 1 105 62"
              fill="none"
              stroke="#F1F5F9"
              strokeWidth="9"
              strokeLinecap="round"
            />

            {/* Segment 1: Low (Green: #10B981) - 180 to 135 deg */}
            <path
              d="M 15 62 A 45 45 0 0 1 28.2 30.2"
              fill="none"
              stroke="#10B981"
              strokeWidth="9"
              strokeLinecap="round"
            />

            {/* Segment 2: Medium (Yellow: #FBBF24) - 135 to 90 deg */}
            <path
              d="M 32 26 A 45 45 0 0 1 60 17"
              fill="none"
              stroke="#FBBF24"
              strokeWidth="9"
            />

            {/* Segment 3: High (Orange: #F97316) - 90 to 45 deg */}
            <path
              d="M 64 17 A 45 45 0 0 1 91.8 30.2"
              fill="none"
              stroke="#F97316"
              strokeWidth="9"
            />

            {/* Segment 4: Critical (Red: #EF4444) - 45 to 0 deg */}
            <path
              d="M 92 31 A 45 45 0 0 1 105 62"
              fill="none"
              stroke="#EF4444"
              strokeWidth="9"
              strokeLinecap="round"
            />
          </svg>

          {/* Centered Score & Label */}
          <div className="absolute bottom-1 flex flex-col items-center justify-center">
            <span className="text-4xl font-black text-[#111111] leading-none font-sans tracking-tight">
              {score}
            </span>
            <span className="text-xs font-semibold text-[#777777] mt-1">
              {level}
            </span>
          </div>
        </div>
      </div>

      {/* Bottom Legend */}
      <div className="flex items-center justify-center gap-3.5 text-[11px] pt-3 border-t border-slate-100">
        <div className="flex items-center gap-1.5 text-slate-700 font-medium">
          <span className="w-2 h-2 rounded-full bg-[#10B981]" />
          <span>Low</span>
        </div>
        <div className="flex items-center gap-1.5 text-slate-700 font-medium">
          <span className="w-2 h-2 rounded-full bg-[#FBBF24]" />
          <span>Medium</span>
        </div>
        <div className="flex items-center gap-1.5 text-slate-700 font-medium">
          <span className="w-2 h-2 rounded-full bg-[#F97316]" />
          <span>High</span>
        </div>
        <div className="flex items-center gap-1.5 text-slate-700 font-medium">
          <span className="w-2 h-2 rounded-full bg-[#EF4444]" />
          <span>Critical</span>
        </div>
      </div>
    </div>
  );
};

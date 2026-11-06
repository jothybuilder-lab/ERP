import React from 'react';
import { ArrowUpRight } from 'lucide-react';

export interface BuildIqMetricCardProps {
  title: string;
  value: string;
  trend: string;
  trendPositive?: boolean;
  type: 'soundwave' | 'histogram' | 'pill' | 'gauge';
  onClick?: () => void;
}

export const BuildIqMetricCard: React.FC<BuildIqMetricCardProps> = ({
  title,
  value,
  trend,
  trendPositive = true,
  type,
  onClick,
}) => {
  return (
    <div
      onClick={onClick}
      className="bg-white rounded-2xl p-4 sm:p-5 shadow-[0_1px_3px_rgba(0,0,0,0.02)] border border-slate-200/70 flex flex-col justify-between hover:shadow-md transition-shadow cursor-pointer select-none"
    >
      {/* Top Header: Title & Arrow */}
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold text-[#111111]">{title}</span>
        <div className="w-6 h-6 rounded-full bg-slate-50 border border-slate-100 flex items-center justify-center text-slate-500 hover:text-slate-900 transition-colors">
          <ArrowUpRight className="w-3.5 h-3.5 stroke-[2.2]" />
        </div>
      </div>

      {/* Main Row: Big Value and Sparkline Graphic */}
      <div className="flex items-center justify-between pt-3 pb-1">
        <div>
          <h3 className="text-2xl sm:text-[26px] font-black text-[#111111] tracking-tight font-sans leading-none">
            {value}
          </h3>
          <p
            className={`text-[11px] font-semibold mt-1.5 ${
              trendPositive ? 'text-[#16A34A]' : 'text-[#F59E0B]'
            }`}
          >
            {trend}
          </p>
        </div>

        {/* Graphic Sparkline according to type */}
        <div className="flex items-center justify-end">
          {type === 'soundwave' && (
            <div className="flex items-center gap-[3px] h-9 w-20 justify-end">
              {[8, 14, 20, 26, 30, 24, 18, 28, 22, 16, 10, 6].map((h, i) => (
                <span
                  key={i}
                  className="w-[3px] rounded-full transition-all"
                  style={{
                    height: `${h}px`,
                    backgroundColor: i >= 8 ? '#CBD5E1' : '#3734D5',
                  }}
                />
              ))}
            </div>
          )}

          {type === 'histogram' && (
            <div className="flex items-end gap-[3.5px] h-9 w-20 justify-end">
              {[4, 6, 8, 12, 16, 22, 16, 26, 18, 10].map((h, i) => (
                <span
                  key={i}
                  className="w-[4px] rounded-t-sm"
                  style={{
                    height: `${h}px`,
                    backgroundColor: i < 3 ? '#FDE68A' : '#F59E0B',
                  }}
                />
              ))}
            </div>
          )}

          {type === 'pill' && (
            <div className="w-20 h-4 bg-slate-100 rounded-full overflow-hidden p-[2px] border border-slate-200">
              <div className="h-full bg-[#16A34A] rounded-full w-[65%]" />
            </div>
          )}

          {type === 'gauge' && (
            <div className="w-16 h-9 relative flex items-center justify-center">
              <svg viewBox="0 0 44 24" className="w-full h-full">
                <path
                  d="M 4 22 A 18 18 0 0 1 40 22"
                  fill="none"
                  stroke="#F1F5F9"
                  strokeWidth="4"
                  strokeLinecap="round"
                />
                <path
                  d="M 6 20 A 18 18 0 0 1 36 10"
                  fill="none"
                  stroke="#EF4444"
                  strokeWidth="4"
                  strokeLinecap="round"
                />
              </svg>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

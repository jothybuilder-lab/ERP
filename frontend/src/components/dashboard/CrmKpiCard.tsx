import React from 'react';
import { ArrowUpRight, TrendingUp, TrendingDown, Minus } from 'lucide-react';

export interface CrmKpiCardProps {
  id?: string;
  title: string;
  value: string;
  subtitle?: string;
  icon: React.ReactNode;
  iconBgColor?: string;
  accentBorderColor?: string;
  trend?: {
    text: string;
    type: 'positive' | 'negative' | 'neutral' | 'warning';
  };
  badge?: string;
  progressPercent?: number;
  onClick?: () => void;
  active?: boolean;
}

export const CrmKpiCard: React.FC<CrmKpiCardProps> = ({
  title,
  value,
  subtitle,
  icon,
  iconBgColor = 'bg-blue-50 text-[#184E9C]',
  accentBorderColor = 'hover:border-blue-400',
  trend,
  badge,
  progressPercent,
  onClick,
  active = false,
}) => {
  return (
    <div
      onClick={onClick}
      className={`relative overflow-hidden bg-white rounded-2xl p-4 sm:p-5 border transition-all duration-200 select-none cursor-pointer flex flex-col justify-between group ${
        active
          ? 'border-[#184E9C] ring-2 ring-[#184E9C]/25 shadow-md shadow-blue-900/10'
          : `border-slate-200/90 shadow-2xs hover:shadow-md hover:-translate-y-0.5 ${accentBorderColor}`
      }`}
    >
      {/* Top Construction Accent Strip */}
      <div
        className={`absolute top-0 left-0 right-0 h-1 transition-all ${
          active ? 'bg-[#184E9C]' : 'bg-transparent group-hover:bg-[#184E9C]/80'
        }`}
      />

      {/* Top Header: Icon, Label, and Action Arrow */}
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-3">
          <div
            className={`w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0 shadow-xs ring-1 ring-black/5 ${iconBgColor}`}
          >
            {icon}
          </div>
          <div className="min-w-0">
            <span className="text-xs font-extrabold text-slate-700 block leading-tight tracking-wide">{title}</span>
            {subtitle && (
              <span className="text-[10px] text-slate-400 font-medium block mt-0.5 truncate">{subtitle}</span>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1.5 flex-shrink-0">
          {badge && (
            <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 border border-slate-200/80 uppercase tracking-wider">
              {badge}
            </span>
          )}
          <div className="w-6 h-6 rounded-full bg-slate-50 border border-slate-100 flex items-center justify-center text-slate-400 group-hover:text-[#184E9C] group-hover:bg-blue-50 transition-colors">
            <ArrowUpRight className="w-3.5 h-3.5" />
          </div>
        </div>
      </div>

      {/* Main Content: Value */}
      <div className="mt-3.5 mb-1">
        <div className="text-2xl sm:text-[26px] font-black text-[#0B192C] tracking-tight font-sans leading-none">
          {value}
        </div>

        {/* Mini Progress Bar */}
        {progressPercent !== undefined && (
          <div className="mt-2.5 space-y-1">
            <div className="w-full bg-slate-100 h-1.5 rounded-full overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-300 ${
                  progressPercent > 100
                    ? 'bg-rose-600'
                    : progressPercent > 85
                    ? 'bg-[#F5BA18]'
                    : 'bg-[#184E9C]'
                }`}
                style={{ width: `${Math.min(progressPercent, 100)}%` }}
              />
            </div>
          </div>
        )}

        {/* Trend Indicator */}
        {trend && (
          <div className="flex items-center gap-1.5 mt-2 text-[11px] font-semibold">
            {trend.type === 'positive' && (
              <span className="text-emerald-700 flex items-center gap-1">
                <TrendingUp className="w-3 h-3 text-emerald-600" />
                <span className="truncate">{trend.text}</span>
              </span>
            )}
            {trend.type === 'negative' && (
              <span className="text-rose-700 flex items-center gap-1">
                <TrendingDown className="w-3 h-3 text-rose-600" />
                <span className="truncate">{trend.text}</span>
              </span>
            )}
            {trend.type === 'warning' && (
              <span className="text-amber-700 flex items-center gap-1">
                <TrendingUp className="w-3 h-3 text-[#F5BA18]" />
                <span className="truncate">{trend.text}</span>
              </span>
            )}
            {trend.type === 'neutral' && (
              <span className="text-slate-500 flex items-center gap-1">
                <Minus className="w-3 h-3 text-slate-400" />
                <span className="truncate">{trend.text}</span>
              </span>
            )}
          </div>
        )}
      </div>
    </div>
  );
};


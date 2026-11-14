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
  iconBgColor = 'bg-lavender-light text-purple-primary',
  accentBorderColor = 'hover:border-purple-primary/40',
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
          ? 'border-purple-primary ring-2 ring-purple-primary/20 shadow-card-purple'
          : `border-border-default shadow-card hover:shadow-elevated hover:-translate-y-0.5 ${accentBorderColor}`
      }`}
    >
      {/* Top Accent Strip */}
      <div
        className={`absolute top-0 left-0 right-0 h-0.5 transition-all ${
          active ? 'bg-purple-primary' : 'bg-transparent group-hover:bg-purple-secondary/60'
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
            <span className="text-xs font-bold text-content-secondary block leading-tight tracking-wide uppercase">{title}</span>
            {subtitle && (
              <span className="text-[10px] text-content-secondary font-medium block mt-0.5 truncate">{subtitle}</span>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1.5 flex-shrink-0">
          {badge && (
            <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-lavender-light text-purple-primary border border-purple-primary/15 uppercase tracking-wider">
              {badge}
            </span>
          )}
          <div className="w-6 h-6 rounded-full bg-surface-bg border border-border-default flex items-center justify-center text-content-secondary group-hover:text-purple-primary group-hover:bg-lavender-light transition-colors">
            <ArrowUpRight className="w-3.5 h-3.5" />
          </div>
        </div>
      </div>

      {/* Main Content: Value */}
      <div className="mt-3.5 mb-1">
        <div className="text-2xl sm:text-[26px] font-black text-content-primary tracking-tight font-sans leading-none">
          {value}
        </div>

        {/* Mini Progress Bar */}
        {progressPercent !== undefined && (
          <div className="mt-2.5 space-y-1">
            <div className="w-full bg-lavender-light h-1.5 rounded-full overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-300 ${
                  progressPercent > 100
                    ? 'bg-status-error'
                    : progressPercent > 85
                    ? 'bg-status-warning'
                    : 'bg-purple-primary'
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
              <span className="text-status-success flex items-center gap-1">
                <TrendingUp className="w-3 h-3" />
                <span className="truncate">{trend.text}</span>
              </span>
            )}
            {trend.type === 'negative' && (
              <span className="text-status-error flex items-center gap-1">
                <TrendingDown className="w-3 h-3" />
                <span className="truncate">{trend.text}</span>
              </span>
            )}
            {trend.type === 'warning' && (
              <span className="text-status-warning flex items-center gap-1">
                <TrendingUp className="w-3 h-3" />
                <span className="truncate">{trend.text}</span>
              </span>
            )}
            {trend.type === 'neutral' && (
              <span className="text-content-secondary flex items-center gap-1">
                <Minus className="w-3 h-3" />
                <span className="truncate">{trend.text}</span>
              </span>
            )}
          </div>
        )}
      </div>
    </div>
  );
};


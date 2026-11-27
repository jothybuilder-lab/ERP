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

const TREND_STYLES: Record<NonNullable<CrmKpiCardProps['trend']>['type'], { cls: string; Icon: React.FC<any> }> = {
  positive: { cls: 'text-status-success', Icon: TrendingUp },
  negative: { cls: 'text-status-error', Icon: TrendingDown },
  warning: { cls: 'text-status-warning', Icon: TrendingUp },
  neutral: { cls: 'text-content-secondary', Icon: Minus },
};

/**
 * KPI card. Layout rules that keep long ₹ values and badges inside the card at every width:
 * - every flex child that holds text has `min-w-0` so it can shrink instead of overflowing
 * - the badge sits under the title (its own line) instead of competing for horizontal space
 * - the value and trend text wrap (`overflow-wrap:anywhere`) rather than being clipped or hidden
 */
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
  const trendStyle = trend ? TREND_STYLES[trend.type] : null;

  return (
    <div
      onClick={onClick}
      className={`relative overflow-hidden bg-white rounded-2xl p-4 sm:p-5 border transition-all duration-200 select-none flex flex-col justify-between group min-w-0 ${
        onClick ? 'cursor-pointer' : ''
      } ${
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

      {/* Header: icon + title/subtitle/badge (shrinkable) + small arrow */}
      <div className="flex items-start gap-3 min-w-0">
        <div
          className={`w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0 shadow-xs ring-1 ring-black/5 ${iconBgColor}`}
        >
          {icon}
        </div>
        <div className="min-w-0 flex-1">
          <span className="text-xs font-bold text-content-secondary block leading-tight tracking-wide uppercase break-words">
            {title}
          </span>
          {subtitle && (
            <span className="text-[10px] text-content-secondary font-medium block mt-0.5 break-words">{subtitle}</span>
          )}
          {badge && (
            <span className="inline-block mt-1 max-w-full text-[10px] font-black px-2 py-0.5 rounded-full bg-lavender-light text-purple-primary border border-purple-primary/15 uppercase tracking-wider break-words">
              {badge}
            </span>
          )}
        </div>
        <div className="w-6 h-6 rounded-full bg-surface-bg border border-border-default flex items-center justify-center text-content-secondary group-hover:text-purple-primary group-hover:bg-lavender-light transition-colors flex-shrink-0">
          <ArrowUpRight className="w-3.5 h-3.5" />
        </div>
      </div>

      {/* Value */}
      <div className="mt-3.5 mb-1 min-w-0">
        <div className="text-xl sm:text-2xl font-black text-content-primary tracking-tight font-sans leading-tight break-words [overflow-wrap:anywhere]">
          {value}
        </div>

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

        {trend && trendStyle && (
          <div className={`flex items-start gap-1 mt-2 text-[11px] font-semibold min-w-0 ${trendStyle.cls}`}>
            <trendStyle.Icon className="w-3 h-3 flex-shrink-0 mt-0.5" />
            <span className="min-w-0 break-words [overflow-wrap:anywhere]">{trend.text}</span>
          </div>
        )}
      </div>
    </div>
  );
};

import React, { useState } from 'react';
import { ResponsiveContainer, PieChart, Pie, Cell, Tooltip } from 'recharts';
import { Inbox } from 'lucide-react';
import { formatIndianCurrency } from '../../utils/currencyFormatter';
import { CATEGORY_BUCKETS, SpendBreakdown } from '../../utils/financeLabels';

export interface CategoryBreakdownChartProps {
  breakdown: SpendBreakdown | null | undefined;
  /** Short context line, e.g. "Consolidated (original + 2 Extra Packages)" */
  scopeLabel?: string;
  height?: number;
}

export interface CategorySlice {
  key: string;
  category: string;
  color: string;
  amount: number;
  percentage: number;
  pctLabel: string;
}

/** Builds visible slice data and ensures tiny non-zero shares render clearly without reading 0%. */
export function buildCategorySlices(breakdown: SpendBreakdown | null | undefined): {
  total: number;
  slices: CategorySlice[];
  nonZero: CategorySlice[];
} {
  const total = breakdown?.total || 0;
  const slices: CategorySlice[] = CATEGORY_BUCKETS.map((b) => {
    const amount = Number((breakdown as any)?.[b.key] || 0);
    const rawPct = total > 0 ? (amount / total) * 100 : 0;
    const percentage = Number(rawPct.toFixed(1));
    const pctLabel =
      amount > 0 && rawPct > 0 && rawPct < 0.1
        ? '<0.1%'
        : `${percentage}%`;
    return {
      key: b.key,
      category: b.label,
      color: b.color,
      amount,
      percentage,
      pctLabel,
    };
  });
  return {
    total,
    slices,
    nonZero: slices.filter((s) => s.amount > 0),
  };
}

/**
 * Four-bucket expenditure donut: Materials, Labour, Expenses, Miscellaneous / Others.
 * Values come from the backend breakdown (each record counted in exactly one bucket);
 * small non-zero buckets stay visible via minAngle and hovering isolates that bucket's exact spend.
 */
export const CategoryBreakdownChart: React.FC<CategoryBreakdownChartProps> = ({ breakdown, scopeLabel, height = 208 }) => {
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);
  const { total, slices, nonZero } = buildCategorySlices(breakdown);
  const activeSlice = hoveredKey ? slices.find((s) => s.key === hoveredKey) || null : null;

  return (
    <div className="space-y-3">
      {scopeLabel && <p className="text-[11px] text-slate-500 font-medium break-words">{scopeLabel}</p>}

      {total <= 0 ? (
        <div className="flex flex-col items-center justify-center text-center p-6 border border-dashed border-slate-200 rounded-xl" style={{ minHeight: height }}>
          <Inbox className="w-8 h-8 text-slate-300 mb-1.5" />
          <p className="text-xs font-bold text-slate-700">No approved expenditure yet</p>
          <p className="text-[11px] text-slate-500 mt-0.5 max-w-xs">
            The category split appears once expenses are approved, materials verified or labour wages disbursed.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
          <div className="relative" style={{ height }}>
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={nonZero}
                  dataKey="amount"
                  nameKey="category"
                  cx="50%"
                  cy="50%"
                  innerRadius="58%"
                  outerRadius="88%"
                  minAngle={nonZero.length > 1 ? 8 : 0}
                  paddingAngle={nonZero.length > 1 ? 2 : 0}
                  stroke="#ffffff"
                  strokeWidth={2}
                  isAnimationActive={false}
                  onMouseEnter={(_entry: any, index: number) => {
                    const target = nonZero[index];
                    if (target) setHoveredKey(target.key);
                  }}
                  onMouseLeave={() => setHoveredKey(null)}
                >
                  {nonZero.map((s) => (
                    <Cell
                      key={s.key}
                      fill={s.color}
                      fillOpacity={hoveredKey && hoveredKey !== s.key ? 0.25 : 1}
                      className="cursor-pointer transition-opacity duration-150"
                    />
                  ))}
                </Pie>
                <Tooltip
                  wrapperStyle={{ zIndex: 30, pointerEvents: 'none' }}
                  content={({ active, payload }) => {
                    if (!active || !payload?.length) return null;
                    const d = payload[0].payload as CategorySlice;
                    return (
                      <div className="bg-white p-2.5 rounded-xl shadow-lg border border-slate-200 text-xs space-y-0.5">
                        <div className="flex items-center gap-1.5">
                          <span className="w-2 h-2 rounded-full flex-shrink-0" style={{ backgroundColor: d.color }} />
                          <p className="font-bold text-slate-900">{d.category}</p>
                        </div>
                        <p className="text-slate-900 font-extrabold font-mono">{formatIndianCurrency(d.amount)}</p>
                        <p className="text-slate-500">{d.pctLabel} of total spend</p>
                      </div>
                    );
                  }}
                />
              </PieChart>
            </ResponsiveContainer>
            <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none px-5 text-center">
              {activeSlice ? (
                <>
                  <span className="inline-flex items-center gap-1 text-[10px] font-bold text-slate-600 uppercase max-w-[96px] truncate">
                    <span className="w-2 h-2 rounded-full flex-shrink-0" style={{ backgroundColor: activeSlice.color }} />
                    <span className="truncate">{activeSlice.key === 'miscellaneous' ? 'Others' : activeSlice.category}</span>
                  </span>
                  <span className="text-[11px] sm:text-xs font-extrabold text-slate-900 leading-tight mt-0.5 font-mono">
                    {formatIndianCurrency(activeSlice.amount)}
                  </span>
                  <span className="text-[10px] font-semibold text-slate-500 mt-0.5">
                    {activeSlice.pctLabel}
                  </span>
                </>
              ) : (
                <>
                  <span className="text-[10px] font-semibold text-slate-500 uppercase">Total</span>
                  <span className="text-[11px] sm:text-xs font-extrabold text-slate-900 leading-tight mt-0.5 font-mono">
                    {formatIndianCurrency(total)}
                  </span>
                </>
              )}
            </div>
          </div>

          {/* Legend: every bucket is always listed; hovering isolates that category cleanly */}
          <ul className="space-y-1.5 text-xs min-w-0" onMouseLeave={() => setHoveredKey(null)}>
            {slices.map((s) => {
              const isHovered = hoveredKey === s.key;
              const isDimmed = hoveredKey !== null && !isHovered;
              return (
                <li
                  key={s.key}
                  onMouseEnter={() => setHoveredKey(s.key)}
                  className={`flex items-start justify-between gap-2 p-1.5 rounded-lg transition-all cursor-pointer min-w-0 ${
                    isHovered ? 'bg-slate-100 ring-1 ring-slate-300' : 'hover:bg-slate-50'
                  } ${isDimmed ? 'opacity-45' : 'opacity-100'}`}
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <span className="w-2.5 h-2.5 rounded-full flex-shrink-0" style={{ backgroundColor: s.color }} aria-hidden />
                    <span className="font-medium text-slate-700 break-words">{s.category}</span>
                  </span>
                  <span className="text-right flex-shrink-0">
                    <span className="block font-bold text-slate-900 font-mono">{formatIndianCurrency(s.amount)}</span>
                    <span className="block text-[10px] text-slate-500 font-semibold">{s.pctLabel}</span>
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
};

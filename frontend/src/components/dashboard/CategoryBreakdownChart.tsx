import React from 'react';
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

/**
 * Four-bucket expenditure donut: Materials, Labour, Expenses, Miscellaneous / Others.
 * Values come from the backend breakdown (each record counted in exactly one bucket);
 * percentages are computed here from those values — nothing is hard-coded.
 */
export const CategoryBreakdownChart: React.FC<CategoryBreakdownChartProps> = ({ breakdown, scopeLabel, height = 208 }) => {
  const total = breakdown?.total || 0;
  const slices = CATEGORY_BUCKETS.map((b) => {
    const amount = Number((breakdown as any)?.[b.key] || 0);
    return {
      key: b.key,
      category: b.label,
      color: b.color,
      amount,
      percentage: total > 0 ? Number(((amount / total) * 100).toFixed(1)) : 0,
    };
  });
  const nonZero = slices.filter((s) => s.amount > 0);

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
                  paddingAngle={nonZero.length > 1 ? 2 : 0}
                  stroke="#ffffff"
                  strokeWidth={2}
                  isAnimationActive={false}
                >
                  {nonZero.map((s) => (
                    <Cell key={s.key} fill={s.color} />
                  ))}
                </Pie>
                <Tooltip
                  content={({ active, payload }) => {
                    if (!active || !payload?.length) return null;
                    const d: any = payload[0].payload;
                    return (
                      <div className="bg-white p-2.5 rounded-xl shadow-lg border border-slate-200 text-xs space-y-0.5">
                        <p className="font-bold text-slate-900">{d.category}</p>
                        <p className="text-slate-700 font-semibold">{formatIndianCurrency(d.amount)}</p>
                        <p className="text-slate-500">{d.percentage}% of total spend</p>
                      </div>
                    );
                  }}
                />
              </PieChart>
            </ResponsiveContainer>
            <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none px-6 text-center">
              <span className="text-[10px] font-semibold text-slate-500 uppercase">Total</span>
              <span className="text-xs sm:text-sm font-extrabold text-slate-900 break-all leading-tight">
                {formatIndianCurrency(total)}
              </span>
            </div>
          </div>

          {/* Legend: every bucket is always listed (including ₹0) with amount and share */}
          <ul className="space-y-1.5 text-xs min-w-0">
            {slices.map((s) => (
              <li key={s.key} className="flex items-start justify-between gap-2 p-1.5 rounded-lg hover:bg-slate-50 min-w-0">
                <span className="flex items-center gap-2 min-w-0">
                  <span className="w-2.5 h-2.5 rounded-full flex-shrink-0" style={{ backgroundColor: s.color }} aria-hidden />
                  <span className="font-medium text-slate-700 break-words">{s.category}</span>
                </span>
                <span className="text-right flex-shrink-0">
                  <span className="block font-bold text-slate-900">{formatIndianCurrency(s.amount)}</span>
                  <span className="block text-[10px] text-slate-500 font-semibold">{s.percentage}%</span>
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
};

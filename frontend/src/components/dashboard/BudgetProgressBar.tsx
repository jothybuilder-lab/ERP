import React from 'react';
import { formatIndianCurrency } from '../../utils/currencyFormatter';

export interface BudgetProgressBarProps {
  allocated: number;
  spent: number;
  label?: string;
  showNumbers?: boolean;
}

export const BudgetProgressBar: React.FC<BudgetProgressBarProps> = ({
  allocated,
  spent,
  label = 'Budget Burn',
  showNumbers = true,
}) => {
  const percentage = allocated > 0 ? Math.min(Math.round((spent / allocated) * 100), 100) : 0;
  const isOver = allocated > 0 && spent > allocated;

  let barColor = 'bg-emerald-500';
  let badgeColor = 'text-emerald-700 bg-emerald-50';

  if (isOver || percentage >= 90) {
    barColor = 'bg-rose-500';
    badgeColor = 'text-rose-700 bg-rose-50';
  } else if (percentage >= 75) {
    barColor = 'bg-amber-500';
    badgeColor = 'text-amber-700 bg-amber-50';
  }

  const formatExact = (amt: number) => formatIndianCurrency(amt, { compact: false });

  return (
    <div className="w-full space-y-1.5">
      <div className="flex items-center justify-between text-xs font-medium">
        <span className="text-slate-600">{label}</span>
        <span className={`px-2 py-0.5 rounded-full font-bold ${badgeColor}`}>
          {percentage}% {isOver ? '(Overrun)' : 'Used'}
        </span>
      </div>

      <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden border border-slate-200">
        <div
          className={`h-full transition-all duration-500 rounded-full ${barColor}`}
          style={{ width: `${percentage}%` }}
        />
      </div>

      {showNumbers && (
        <div className="flex items-center justify-between text-[11px] text-slate-500 pt-0.5">
          <span>Spent: {formatExact(spent)}</span>
          <span>Budget: {formatExact(allocated)}</span>
        </div>
      )}
    </div>
  );
};


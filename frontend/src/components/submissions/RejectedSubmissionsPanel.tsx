import React from 'react';
import { Link } from 'react-router-dom';
import { AlertCircle, ArrowRight } from 'lucide-react';
import { formatIndianCurrency } from '../../utils/currencyFormatter';

const TYPE_LABEL: Record<string, string> = {
  EXPENSE: 'Expense',
  MATERIAL: 'Material Delivery',
  LABOUR: 'Labour Attendance',
};

const TYPE_TAB: Record<string, string> = {
  EXPENSE: 'expenses',
  MATERIAL: 'materials',
  LABOUR: 'labour',
};

function describe(item: any): string {
  const d = item.details || {};
  if (item.activityType === 'EXPENSE') return `${d.category || 'Expense'} · ${d.paidToVendor || ''}`.trim();
  if (item.activityType === 'MATERIAL') return `${d.quantity ?? ''} ${d.unit || ''} ${d.materialName || ''}`.trim();
  if (item.activityType === 'LABOUR') return `${d.workerCount || ''} × ${d.tradeType || 'Labour'}`;
  return '';
}

/**
 * Lists the engineer's rejected submissions with the exact reason, reviewer and rejection time
 * returned by the API (persisted in the database, not temporary UI state).
 */
export const RejectedSubmissionsPanel: React.FC<{ items: any[]; showViewAll?: boolean }> = ({ items, showViewAll = true }) => {
  if (!items || items.length === 0) return null;

  return (
    <section className="bg-white rounded-2xl border-2 border-rose-200 shadow-xs overflow-hidden" aria-labelledby="needs-correction-title">
      <div className="px-4 sm:px-5 py-3 bg-rose-50 border-b border-rose-200 flex flex-wrap items-center justify-between gap-2">
        <h2 id="needs-correction-title" className="text-sm font-extrabold text-rose-900 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 text-rose-600 flex-shrink-0" />
          Needs Correction — {items.length} rejected submission{items.length === 1 ? '' : 's'}
        </h2>
        {showViewAll && (
          <Link to="/my-submissions?status=REJECTED" className="text-xs font-bold text-rose-800 hover:underline inline-flex items-center gap-1">
            View all <ArrowRight className="w-3 h-3" />
          </Link>
        )}
      </div>
      <ul className="divide-y divide-rose-100">
        {items.map((item) => (
          <li key={`${item.activityType}-${item.id}`} className="px-4 sm:px-5 py-3 text-xs space-y-1.5">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <span className="px-1.5 py-0.5 rounded bg-rose-100 text-rose-800 text-[10px] font-extrabold uppercase">
                  {TYPE_LABEL[item.activityType] || item.activityType}
                </span>
                <p className="font-bold text-slate-900 mt-1 break-words">{describe(item)}</p>
                <p className="text-slate-500 break-words">
                  {item.projectName}
                  {item.packageName ? ` · ${item.packageName}` : ''} · {new Date(item.activityDate).toLocaleDateString('en-IN')}
                  {item.amount != null ? ` · ${formatIndianCurrency(item.amount)}` : ''}
                </p>
              </div>
              {TYPE_TAB[item.activityType] && item.projectId && (
                <Link
                  to={`/projects/${item.projectId}?tab=${TYPE_TAB[item.activityType]}`}
                  className="text-[11px] font-bold text-[#184E9C] hover:underline whitespace-nowrap"
                >
                  Open in project →
                </Link>
              )}
            </div>
            <div className="p-2.5 bg-rose-50/70 border border-rose-100 rounded-lg text-rose-900 break-words">
              <span className="font-bold">Reason from Admin: </span>
              {item.rejectionReason || 'No reason was recorded for this older rejection.'}
            </div>
            {(item.reviewedAt || item.reviewedByName) && (
              <p className="text-[11px] text-slate-500">
                Rejected{item.reviewedByName ? ` by ${item.reviewedByName}` : ''}
                {item.reviewedAt
                  ? ` on ${new Date(item.reviewedAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}`
                  : ''}
              </p>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
};

import React, { useState } from 'react';
import {
  HardHat,
  CheckCircle2,
  XCircle,
  Clock,
  ShieldCheck,
  Receipt,
  Package,
  Inbox,
  ChevronRight,
  Trash2,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { formatIndianCurrency } from '../../utils/currencyFormatter';
import { apiFetch } from '../../utils/apiClient';

export interface EngineerSubmissionItem {
  id: string;
  engineerName: string;
  projectName: string;
  projectCode: string;
  type: 'DAILY_EXPENSE' | 'MATERIAL_PURCHASE' | 'LABOUR_LOG';
  title: string;
  description: string;
  amount?: number;
  date: string;
  status: 'PENDING_REVIEW' | 'VERIFIED' | 'REJECTED';
}

export interface CrmEngineerSubmissionsProps {
  initialSubmissions?: EngineerSubmissionItem[];
  onSubmissionsUpdated?: () => void;
}

export const CrmEngineerSubmissions: React.FC<CrmEngineerSubmissionsProps> = ({
  initialSubmissions = [],
  onSubmissionsUpdated,
}) => {
  const [submissions, setSubmissions] = useState<EngineerSubmissionItem[]>(initialSubmissions);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [isProcessing, setIsProcessing] = useState<string | null>(null);

  React.useEffect(() => {
    setSubmissions(initialSubmissions);
  }, [initialSubmissions]);

  const handleAction = async (id: string, type: string, action: 'approve' | 'reject') => {
    setIsProcessing(id);

    try {
      let endpoint = '';
      if (type === 'DAILY_EXPENSE' || type === 'LABOUR_LOG') {
        endpoint = action === 'approve' ? `/api/expenses/${id}/approve` : `/api/expenses/${id}/reject`;
      } else {
        endpoint = action === 'approve' ? `/api/materials/${id}/verify` : `/api/materials/${id}/reject`;
      }

      const res = await apiFetch(endpoint, { method: 'POST' });

      if (res.success) {
        setSubmissions((prev) => prev.filter((item) => item.id !== id));
        setActionNotice(
          action === 'approve'
            ? 'Submission verified successfully! Deducted from project allocated budget.'
            : 'Submission rejected.'
        );
        if (onSubmissionsUpdated) onSubmissionsUpdated();
      } else {
        setActionNotice(res.message || 'Action failed.');
      }
    } catch {
      setActionNotice('Network error processing approval.');
    } finally {
      setIsProcessing(null);
      setTimeout(() => setActionNotice(null), 5000);
    }
  };

  const handleDelete = async (item: EngineerSubmissionItem) => {
    const confirmed = window.confirm(
      `Are you sure you want to delete this submission: "${item.title}" (${item.amount ? formatIndianCurrency(item.amount) : ''})? This action cannot be undone.`
    );
    if (!confirmed) return;

    setIsProcessing(item.id);
    try {
      const endpoint =
        item.type === 'DAILY_EXPENSE' || item.type === 'LABOUR_LOG'
          ? `/api/expenses/${item.id}`
          : `/api/materials/${item.id}`;
      const res = await apiFetch(endpoint, { method: 'DELETE' });
      if (res.success) {
        setSubmissions((prev) => prev.filter((s) => s.id !== item.id));
        setActionNotice('Submission deleted successfully.');
        if (onSubmissionsUpdated) onSubmissionsUpdated();
      } else {
        setActionNotice(res.message || 'Failed to delete submission.');
      }
    } catch {
      setActionNotice('Network error deleting submission.');
    } finally {
      setIsProcessing(null);
      setTimeout(() => setActionNotice(null), 5000);
    }
  };

  return (
    <div className="bg-white rounded-2xl border border-slate-200/90 shadow-xs p-5 select-none">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-100">
        <div>
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-blue-50 text-[#1E40AF] flex items-center justify-center font-bold">
              <HardHat className="w-4 h-4" />
            </div>
            <h3 className="text-base font-extrabold text-slate-900 tracking-tight">
              Site Engineer Submissions Review Queue
            </h3>
          </div>
          <p className="text-xs text-slate-500 mt-0.5">
            Pending field submissions. Only Admin-verified entries count toward expenditure and deduct from budget.
          </p>
        </div>

        <Link
          to="/daily-updates"
          className="text-xs font-bold text-[#1E40AF] hover:underline flex items-center gap-1"
        >
          <span>Manage Full Approvals Queue</span>
          <ChevronRight className="w-3.5 h-3.5" />
        </Link>
      </div>

      {/* Action Notice Alert */}
      {actionNotice && (
        <div className="mt-3 p-3 bg-blue-50 border border-blue-200 rounded-xl text-xs text-blue-900 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-[#1E40AF] flex-shrink-0" />
            <span className="font-semibold">{actionNotice}</span>
          </div>
          <button
            onClick={() => setActionNotice(null)}
            className="text-blue-500 hover:text-blue-800 font-bold"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* List or Clean Enterprise Empty State */}
      {submissions.length === 0 ? (
        <div className="py-8 px-4 text-center flex flex-col items-center justify-center">
          <div className="w-12 h-12 rounded-2xl bg-slate-50 text-slate-400 flex items-center justify-center mb-2">
            <CheckCircle2 className="w-6 h-6 text-emerald-600" />
          </div>
          <h4 className="text-sm font-extrabold text-slate-900">
            No Submissions Pending Review
          </h4>
          <p className="text-xs text-slate-500 max-w-md mt-1">
            All daily expenses, labour logs, and material delivery records submitted by Site Engineers have been reviewed.
          </p>
        </div>
      ) : (
        <div className="divide-y divide-slate-100 mt-2">
          {submissions.map((item) => (
            <div
              key={item.id}
              className="py-3 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 hover:bg-slate-50/60 px-2 rounded-xl transition-colors"
            >
              {/* Left details */}
              <div className="flex items-start gap-3 min-w-0">
                <div
                  className={`w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0 mt-0.5 ${
                    item.type === 'DAILY_EXPENSE'
                      ? 'bg-blue-50 text-[#1E40AF]'
                      : 'bg-amber-50 text-amber-600'
                  }`}
                >
                  {item.type === 'DAILY_EXPENSE' ? (
                    <Receipt className="w-4 h-4" />
                  ) : (
                    <Package className="w-4 h-4" />
                  )}
                </div>

                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-extrabold text-xs text-slate-900 truncate">
                      {item.title}
                    </span>
                    <span className="text-slate-300">•</span>
                    <span className="font-semibold text-xs text-[#1E40AF]">
                      {item.projectName}
                    </span>
                    {item.projectCode && (
                      <span className="text-[10px] text-slate-400 font-mono">
                        ({item.projectCode})
                      </span>
                    )}
                  </div>

                  <p className="text-xs text-slate-600 mt-0.5 line-clamp-1">
                    {item.description}
                  </p>

                  <div className="flex items-center gap-2 text-[11px] text-slate-400 mt-1">
                    <span className="font-medium text-slate-600">{item.engineerName}</span>
                    <span>•</span>
                    <span>{item.date}</span>
                  </div>
                </div>
              </div>

              {/* Right: Amount & Action Buttons */}
              <div className="flex items-center gap-3 w-full sm:w-auto justify-between sm:justify-end flex-shrink-0">
                {item.amount !== undefined && (
                  <div className="text-right">
                    <p className="text-sm font-black text-slate-900 font-sans">
                      {formatIndianCurrency(item.amount)}
                    </p>
                  </div>
                )}

                <div className="flex items-center gap-1.5">
                  <button
                    disabled={isProcessing === item.id}
                    onClick={() => handleAction(item.id, item.type, 'approve')}
                    className="px-3 py-1 bg-[#1E40AF] hover:bg-blue-800 disabled:opacity-50 text-white font-bold text-xs rounded-lg transition-colors shadow-xs"
                  >
                    Verify
                  </button>
                  <button
                    disabled={isProcessing === item.id}
                    onClick={() => handleAction(item.id, item.type, 'reject')}
                    className="px-2.5 py-1 bg-rose-50 hover:bg-rose-100 disabled:opacity-50 text-rose-700 font-semibold text-xs rounded-lg border border-rose-200 transition-colors"
                  >
                    Reject
                  </button>
                  <button
                    disabled={isProcessing === item.id}
                    onClick={() => handleDelete(item)}
                    className="p-1 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors"
                    title="Delete Submission"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

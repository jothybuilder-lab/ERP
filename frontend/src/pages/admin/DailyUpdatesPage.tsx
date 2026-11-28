import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { apiFetch } from '../../utils/apiClient';
import { useProjectsQuery, useEngineersQuery, invalidateCache } from '../../hooks/useQueries';
import { queryClient } from '../../lib/queryClient';
import { formatIndianCurrency } from '../../utils/currencyFormatter';
import { Card, CardHeader, CardTitle, CardContent } from '../../components/common/Card';
import { Button } from '../../components/common/Button';
import { Select } from '../../components/common/Select';
import { Input } from '../../components/common/Input';
import { RejectReasonModal } from '../../components/common/RejectReasonModal';
import {
  CalendarCheck,
  Receipt,
  Package,
  Users,
  FileText,
  Filter,
  CheckCircle2,
  XCircle,
  AlertCircle,
  RefreshCw,
  ArrowUpRight,
} from 'lucide-react';

const WORKSPACE_TAB_BY_TYPE: Record<string, string> = {
  EXPENSE: 'expenses',
  MATERIAL: 'materials',
  LABOUR: 'labour',
  PROGRESS_UPDATE: 'updates',
};

function getWorkspaceUrl(item: any): string {
  const tab = WORKSPACE_TAB_BY_TYPE[item.submissionType] || 'financial';
  const params = new URLSearchParams({ tab });
  if (item.workPackageId && ['EXPENSE', 'MATERIAL', 'LABOUR'].includes(item.submissionType)) {
    params.set('scope', item.workPackageId);
  }
  return `/projects/${item.projectId}?${params.toString()}`;
}

export const DailyUpdatesPage: React.FC = () => {
  const navigate = useNavigate();
  // Filters
  const [filterProject, setFilterProject] = useState('ALL');
  const [filterEngineer, setFilterEngineer] = useState('ALL');
  const [filterType, setFilterType] = useState('ALL');
  const [filterStatus, setFilterStatus] = useState('ALL');
  const [filterDate, setFilterDate] = useState('');

  // Toast
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 3500);
  };

  // TanStack Query: Load-Once & Smart Cache
  const { data: projects = [], isLoading: isProjectsLoading } = useProjectsQuery();
  const { data: engineers = [], isLoading: isEngineersLoading } = useEngineersQuery();
  const { data: submissions = [], isLoading: isSubmissionsLoading } = useQuery({
    queryKey: ['daily-updates', { filterProject, filterEngineer, filterType, filterStatus, filterDate }],
    queryFn: async () => {
      const params = new URLSearchParams();
      if (filterProject !== 'ALL') params.append('projectId', filterProject);
      if (filterEngineer !== 'ALL') params.append('engineerId', filterEngineer);
      if (filterType !== 'ALL') params.append('submissionType', filterType);
      if (filterStatus !== 'ALL') params.append('approvalStatus', filterStatus);
      if (filterDate) params.append('date', filterDate);

      const res = await apiFetch<any>(`/api/daily-updates?${params.toString()}`);
      if (!res.success) throw new Error(res.message);
      return res.data || [];
    },
    staleTime: 5 * 60 * 1000,
  });

  const loading = (isProjectsLoading || isEngineersLoading || isSubmissionsLoading) && submissions.length === 0;

  // Mandatory-reason rejection target (expenses, materials and labour)
  const [rejectItem, setRejectItem] = useState<any | null>(null);

  const refreshAfter = async (item: any) => {
    if (item.submissionType === 'EXPENSE') await invalidateCache.afterExpenseChange(item.projectId);
    else if (item.submissionType === 'MATERIAL') await invalidateCache.afterMaterialChange(item.projectId);
    else if (item.submissionType === 'LABOUR') await invalidateCache.afterLabourChange(item.projectId);
    queryClient.invalidateQueries({ queryKey: ['daily-updates'] });
  };

  // Approve: expenses are approved, materials verified, labour APPROVED (wages are NOT disbursed here)
  const handleApprove = async (item: any) => {
    const endpoint =
      item.submissionType === 'EXPENSE'
        ? `/api/expenses/${item.id}/approve`
        : item.submissionType === 'MATERIAL'
        ? `/api/materials/${item.id}/verify`
        : item.submissionType === 'LABOUR'
        ? `/api/labour/${item.id}/approve`
        : null;
    if (!endpoint) return;
    const res = await apiFetch<any>(endpoint, { method: 'POST' });
    if (!res.success) return alert(res.message || 'Approval failed.');
    showToast(
      item.submissionType === 'LABOUR'
        ? 'Labour record approved. Disburse wages separately once paid.'
        : item.submissionType === 'MATERIAL'
        ? 'Material delivery verified successfully.'
        : 'Expense approved successfully.'
    );
    await refreshAfter(item);
  };

  // Explicit, separate wage disbursement for an already-approved labour record
  const handleDisburse = async (item: any) => {
    if (!confirm('Confirm that the wages for this labour record have been paid out?')) return;
    const res = await apiFetch<any>(`/api/labour/${item.id}/disburse`, { method: 'POST' });
    if (!res.success) return alert(res.message || 'Failed to disburse labour wages.');
    showToast('Labour wages marked as disbursed.');
    await refreshAfter(item);
  };

  const submitRejection = async (reason: string) => {
    if (!rejectItem) return;
    const endpoint =
      rejectItem.submissionType === 'EXPENSE'
        ? `/api/expenses/${rejectItem.id}/reject`
        : rejectItem.submissionType === 'MATERIAL'
        ? `/api/materials/${rejectItem.id}/reject`
        : `/api/labour/${rejectItem.id}/reject`;
    const res = await apiFetch<any>(endpoint, {
      method: 'POST',
      body: JSON.stringify({ rejectionReason: reason, reason }),
    });
    if (!res.success) throw new Error(res.message || 'Failed to reject submission.');
    const item = rejectItem;
    setRejectItem(null);
    showToast('Submission rejected. The Site Engineer can now see the reason.');
    await refreshAfter(item);
  };

  return (
    <div className="space-y-6 pb-16">
      {/* Toast Notification */}
      {toastMsg && (
        <div className="fixed top-5 right-5 z-50 bg-slate-900 text-white px-5 py-3 rounded-xl shadow-xl flex items-center gap-3 border border-slate-700 text-sm font-semibold">
          <CheckCircle2 className="w-5 h-5 text-emerald-400" />
          <span>{toastMsg}</span>
        </div>
      )}

      {/* Header */}
      <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-black text-slate-900 flex items-center gap-2.5">
            <CalendarCheck className="w-6 h-6 text-indigo-600" />
            Central Site Submissions & Daily Updates
          </h1>
          <p className="text-xs text-slate-500 mt-1">
            Centralized admin console monitoring engineer logs, expenses, material deliveries, and daily site updates across all projects.
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={() => queryClient.invalidateQueries({ queryKey: ['daily-updates'] })}
          className="border-slate-200 text-slate-700"
        >
          <RefreshCw className="w-4 h-4 mr-1.5" /> Refresh Submissions
        </Button>
      </div>

      {/* Filter Toolbar */}
      <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 text-xs">
        <div>
          <label className="block text-slate-600 font-bold mb-1">Filter by Project</label>
          <Select value={filterProject} onChange={(e) => setFilterProject(e.target.value)}>
            <option value="ALL">All Projects</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.projectCode} - {p.projectName}
              </option>
            ))}
          </Select>
        </div>

        <div>
          <label className="block text-slate-600 font-bold mb-1">Filter by Engineer</label>
          <Select value={filterEngineer} onChange={(e) => setFilterEngineer(e.target.value)}>
            <option value="ALL">All Engineers</option>
            {engineers.map((e) => (
              <option key={e.id} value={e.id}>
                {e.fullName}
              </option>
            ))}
          </Select>
        </div>

        <div>
          <label className="block text-slate-600 font-bold mb-1">Submission Type</label>
          <Select value={filterType} onChange={(e) => setFilterType(e.target.value)}>
            <option value="ALL">All Submission Types</option>
            <option value="EXPENSE">Daily & Weekly Expenses</option>
            <option value="MATERIAL">Delivered Materials</option>
            <option value="LABOUR">Labour Attendance</option>
            <option value="PROGRESS_UPDATE">Daily Progress Log</option>
          </Select>
        </div>

        <div>
          <label className="block text-slate-600 font-bold mb-1">Approval Status</label>
          <Select value={filterStatus} onChange={(e) => setFilterStatus(e.target.value)}>
            <option value="ALL">All Statuses</option>
            <option value="PENDING">Pending Approval</option>
            <option value="APPROVED">Approved / Verified</option>
            <option value="DISBURSED">Labour Disbursed</option>
            <option value="REJECTED">Rejected</option>
          </Select>
        </div>

        <div>
          <label className="block text-slate-600 font-bold mb-1">Date</label>
          <Input
            type="date"
            value={filterDate}
            onChange={(e) => setFilterDate(e.target.value)}
          />
        </div>
      </div>

      {/* Submissions List */}
      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-xs">
        <div className="max-h-[60vh] lg:max-h-[calc(100vh-355px)] min-h-[260px] overflow-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead className="bg-slate-50 text-slate-600 uppercase font-extrabold text-[10px] tracking-wider border-b border-slate-200 sticky top-0 z-20">
              <tr>
                <th className="py-3 px-2.5 sm:px-3 whitespace-nowrap">Date</th>
                <th className="py-3 px-2.5 sm:px-3 whitespace-nowrap">Type</th>
                <th className="py-3 px-2.5 sm:px-3">Project</th>
                <th className="py-3 px-2.5 sm:px-3">Submitted By</th>
                <th className="py-3 px-2.5 sm:px-3">Item / Details</th>
                <th className="py-3 px-2.5 sm:px-3 text-right whitespace-nowrap">Amount (₹)</th>
                <th className="py-3 px-2.5 sm:px-3 text-center whitespace-nowrap">Status</th>
                <th className="py-3 px-2.5 sm:px-3 text-right whitespace-nowrap sticky right-0 z-30 bg-slate-50 shadow-[-6px_0_8px_-6px_rgba(15,23,42,0.12)]">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-slate-400">
                    <div className="w-6 h-6 border-2 border-indigo-600 border-t-transparent rounded-full animate-spin mx-auto mb-2" />
                    Loading site submissions...
                  </td>
                </tr>
              ) : submissions.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-slate-400">
                    No submissions found matching your filter criteria.
                  </td>
                </tr>
              ) : (
                submissions.map((item: any) => {
                  const targetUrl = getWorkspaceUrl(item);
                  return (
                  <tr
                    key={`${item.submissionType}-${item.id}`}
                    onClick={() => navigate(targetUrl)}
                    title="Click to open in Project Workspace"
                    className="group hover:bg-[#f4f6fb] transition-colors cursor-pointer"
                  >
                    <td className="py-3 px-2.5 sm:px-3 font-medium text-slate-700 whitespace-nowrap align-top">
                      {new Date(item.submissionDate).toLocaleDateString('en-IN')}
                    </td>
                    <td className="py-3 px-2.5 sm:px-3 whitespace-nowrap align-top">
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold ${
                          item.submissionType === 'EXPENSE'
                            ? 'bg-blue-100 text-blue-800'
                            : item.submissionType === 'MATERIAL'
                            ? 'bg-purple-100 text-purple-800'
                            : item.submissionType === 'LABOUR'
                            ? 'bg-amber-100 text-amber-800'
                            : 'bg-emerald-100 text-emerald-800'
                        }`}
                      >
                        {item.submissionType === 'EXPENSE' && <Receipt className="w-3 h-3" />}
                        {item.submissionType === 'MATERIAL' && <Package className="w-3 h-3" />}
                        {item.submissionType === 'LABOUR' && <Users className="w-3 h-3" />}
                        {item.submissionType === 'PROGRESS_UPDATE' && <FileText className="w-3 h-3" />}
                        {item.submissionType.replace('_', ' ')}
                      </span>
                    </td>
                    <td className="py-3 px-2.5 sm:px-3 min-w-[125px] max-w-[170px] align-top">
                      <span className="font-mono text-[10px] text-slate-400 block">{item.projectCode}</span>
                      <Link
                        to={targetUrl}
                        onClick={(e) => e.stopPropagation()}
                        className="font-bold text-slate-900 group-hover:text-indigo-700 hover:underline leading-snug break-words inline-flex items-center gap-1"
                      >
                        <span>{item.projectName}</span>
                        <ArrowUpRight className="w-3 h-3 opacity-0 group-hover:opacity-100 text-indigo-600 transition-opacity flex-shrink-0" />
                      </Link>
                    </td>
                    <td className="py-3 px-2.5 sm:px-3 text-slate-700 min-w-[100px] max-w-[135px] break-words leading-snug align-top">
                      {item.submittedByName}
                    </td>
                    <td className="py-3 px-2.5 sm:px-3 min-w-[150px] max-w-[220px] align-top">
                      <Link
                        to={targetUrl}
                        onClick={(e) => e.stopPropagation()}
                        className="font-bold text-slate-900 group-hover:text-indigo-700 hover:underline break-words leading-snug block"
                      >
                        {item.title}
                      </Link>
                      <p className="text-slate-500 text-[11px] line-clamp-2 break-words">{item.details}</p>
                      {item.invoiceNumber && (
                        <span className="text-[10px] text-slate-400 font-mono block">
                          Invoice: {item.invoiceNumber}
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-2.5 sm:px-3 text-right font-black font-mono text-slate-900 whitespace-nowrap align-top">
                      {item.amount !== undefined ? formatIndianCurrency(item.amount) : '—'}
                    </td>
                    <td className="py-3 px-2.5 sm:px-3 text-center max-w-[155px] align-top">
                      <span
                        className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-bold leading-tight ${
                          item.status === 'APPROVED' || item.status === 'VERIFIED' || item.status === 'DISBURSED'
                            ? 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                            : item.status === 'REJECTED'
                            ? 'bg-rose-100 text-rose-800 border border-rose-200'
                            : item.status === 'LOGGED'
                            ? 'bg-slate-100 text-slate-700'
                            : 'bg-amber-100 text-amber-800 border border-amber-200'
                        }`}
                      >
                        {item.submissionType === 'LABOUR' && item.status === 'APPROVED' ? 'APPROVED · AWAITING DISBURSAL' : item.status}
                      </span>
                      {item.status === 'REJECTED' && item.rejectionReason && (
                        <p className="mt-1 text-[10px] text-rose-700 whitespace-normal break-words text-left leading-snug" title={item.rejectionReason}>
                          Reason: {item.rejectionReason}
                        </p>
                      )}
                    </td>
                    <td
                      onClick={(e) => {
                        if (item.canApproveOrReject || item.canDisburse) e.stopPropagation();
                      }}
                      className="py-3 px-2.5 sm:px-3 text-right whitespace-nowrap align-top sticky right-0 z-10 bg-white group-hover:bg-[#f4f6fb] shadow-[-6px_0_8px_-6px_rgba(15,23,42,0.12)]"
                    >
                      {item.canApproveOrReject ? (
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              handleApprove(item);
                            }}
                            className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded text-[11px] font-bold transition-colors"
                          >
                            Approve
                          </button>
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              setRejectItem(item);
                            }}
                            className="px-2.5 py-1 bg-rose-600 hover:bg-rose-700 text-white rounded text-[11px] font-bold transition-colors"
                          >
                            Reject
                          </button>
                        </div>
                      ) : item.canDisburse ? (
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              handleDisburse(item);
                            }}
                            className="px-2.5 py-1 bg-blue-600 hover:bg-blue-700 text-white rounded text-[11px] font-bold transition-colors"
                          >
                            Disburse
                          </button>
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              setRejectItem(item);
                            }}
                            className="px-2.5 py-1 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded text-[11px] font-bold transition-colors"
                          >
                            Reject
                          </button>
                        </div>
                      ) : (
                        <span className="text-slate-400 text-[11px]">Reviewed</span>
                      )}
                    </td>
                  </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      <RejectReasonModal
        isOpen={Boolean(rejectItem)}
        title={
          rejectItem?.submissionType === 'MATERIAL'
            ? 'Reject Material Delivery'
            : rejectItem?.submissionType === 'LABOUR'
            ? 'Reject Labour Attendance'
            : 'Reject Expense Submission'
        }
        subjectLabel={
          rejectItem
            ? `${rejectItem.title} · ${rejectItem.projectName} · ${rejectItem.submittedByName}${
                rejectItem.amount !== undefined ? ` · ${formatIndianCurrency(rejectItem.amount)}` : ''
              }`
            : undefined
        }
        onClose={() => setRejectItem(null)}
        onSubmit={submitRejection}
      />
    </div>
  );
};


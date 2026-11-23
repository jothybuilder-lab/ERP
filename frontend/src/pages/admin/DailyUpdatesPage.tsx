import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { apiFetch } from '../../utils/apiClient';
import { useProjectsQuery, useEngineersQuery, invalidateCache } from '../../hooks/useQueries';
import { queryClient } from '../../lib/queryClient';
import { formatIndianCurrency } from '../../utils/currencyFormatter';
import { Card, CardHeader, CardTitle, CardContent } from '../../components/common/Card';
import { Button } from '../../components/common/Button';
import { Select } from '../../components/common/Select';
import { Input } from '../../components/common/Input';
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
} from 'lucide-react';

export const DailyUpdatesPage: React.FC = () => {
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

  // Handle Approve / Reject
  const handleApprove = async (item: any) => {
    try {
      if (item.submissionType === 'EXPENSE') {
        const res = await apiFetch<any>(`/api/expenses/${item.id}/approve`, {
          method: 'POST',
        });
        if (res.success) {
          showToast('Expense approved successfully.');
          await invalidateCache.afterExpenseChange(item.projectId);
          queryClient.invalidateQueries({ queryKey: ['daily-updates'] });
        } else {
          alert(res.message || 'Failed to approve expense.');
        }
      } else if (item.submissionType === 'MATERIAL') {
        const res = await apiFetch<any>(`/api/materials/${item.id}/verify`, {
          method: 'POST',
        });
        if (res.success) {
          showToast('Material delivery verified successfully.');
          await invalidateCache.afterMaterialChange(item.projectId);
          queryClient.invalidateQueries({ queryKey: ['daily-updates'] });
        } else {
          alert(res.message || 'Failed to verify material delivery.');
        }
      } else if (item.submissionType === 'LABOUR') {
        const res = await apiFetch<any>(`/api/labour/${item.id}/disburse`, {
          method: 'PATCH',
        });
        if (res.success) {
          showToast('Labour wage marked as disbursed.');
          await invalidateCache.afterLabourChange(item.projectId);
          queryClient.invalidateQueries({ queryKey: ['daily-updates'] });
        } else {
          alert(res.message || 'Failed to disburse labour wage.');
        }
      }
    } catch (err: any) {
      alert(err.message || 'Action failed.');
    }
  };

  const handleReject = async (item: any) => {
    const reason = prompt('Please specify rejection reason:');
    if (reason === null) return;

    try {
      if (item.submissionType === 'EXPENSE') {
        const res = await apiFetch<any>(`/api/expenses/${item.id}/reject`, {
          method: 'POST',
          body: JSON.stringify({ rejectionReason: reason }),
        });
        if (res.success) {
          showToast('Expense rejected.');
          await invalidateCache.afterExpenseChange(item.projectId);
          queryClient.invalidateQueries({ queryKey: ['daily-updates'] });
        } else {
          alert(res.message || 'Failed to reject expense.');
        }
      } else if (item.submissionType === 'MATERIAL') {
        const res = await apiFetch<any>(`/api/materials/${item.id}/reject`, {
          method: 'POST',
          body: JSON.stringify({ reason, rejectionReason: reason }),
        });
        if (res.success) {
          showToast('Material submission rejected.');
          await invalidateCache.afterMaterialChange(item.projectId);
          queryClient.invalidateQueries({ queryKey: ['daily-updates'] });
        } else {
          alert(res.message || 'Failed to reject material.');
        }
      }
    } catch (err: any) {
      alert(err.message || 'Action failed.');
    }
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
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-600 uppercase font-extrabold text-[10px] tracking-wider border-b border-slate-200">
              <tr>
                <th className="py-3 px-4">Date</th>
                <th className="py-3 px-4">Type</th>
                <th className="py-3 px-4">Project</th>
                <th className="py-3 px-4">Submitted By</th>
                <th className="py-3 px-4">Item / Details</th>
                <th className="py-3 px-4 text-right">Amount (₹)</th>
                <th className="py-3 px-4 text-center">Status</th>
                <th className="py-3 px-4 text-right">Actions</th>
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
                submissions.map((item: any) => (
                  <tr key={`${item.submissionType}-${item.id}`} className="hover:bg-slate-50/80 transition-colors">
                    <td className="py-3 px-4 font-medium text-slate-700 whitespace-nowrap">
                      {new Date(item.submissionDate).toLocaleDateString('en-IN')}
                    </td>
                    <td className="py-3 px-4">
                      <span
                        className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded text-[10px] font-bold ${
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
                    <td className="py-3 px-4 font-bold text-slate-900 whitespace-nowrap">
                      <span className="font-mono text-slate-400 mr-1.5">{item.projectCode}</span>
                      {item.projectName}
                    </td>
                    <td className="py-3 px-4 text-slate-700 whitespace-nowrap">
                      {item.submittedByName}
                    </td>
                    <td className="py-3 px-4 max-w-sm">
                      <p className="font-bold text-slate-900 truncate">{item.title}</p>
                      <p className="text-slate-500 text-[11px] truncate">{item.details}</p>
                      {item.invoiceNumber && (
                        <span className="text-[10px] text-slate-400 font-mono">
                          Invoice: {item.invoiceNumber}
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right font-black font-mono text-slate-900 whitespace-nowrap">
                      {item.amount !== undefined ? formatIndianCurrency(item.amount) : '—'}
                    </td>
                    <td className="py-3 px-4 text-center whitespace-nowrap">
                      <span
                        className={`px-2.5 py-1 rounded-full text-[10px] font-bold ${
                          item.status === 'APPROVED' || item.status === 'VERIFIED' || item.status === 'DISBURSED'
                            ? 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                            : item.status === 'REJECTED'
                            ? 'bg-rose-100 text-rose-800 border border-rose-200'
                            : item.status === 'LOGGED'
                            ? 'bg-slate-100 text-slate-700'
                            : 'bg-amber-100 text-amber-800 border border-amber-200'
                        }`}
                      >
                        {item.status}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      {item.canApproveOrReject ? (
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            onClick={() => handleApprove(item)}
                            className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded text-[11px] font-bold transition-colors"
                          >
                            Approve
                          </button>
                          <button
                            onClick={() => handleReject(item)}
                            className="px-2.5 py-1 bg-rose-600 hover:bg-rose-700 text-white rounded text-[11px] font-bold transition-colors"
                          >
                            Reject
                          </button>
                        </div>
                      ) : (
                        <span className="text-slate-400 text-[11px]">Reviewed</span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};


import React, { useState, useEffect, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import { apiFetch } from '../../utils/apiClient';
import { RejectedSubmissionsPanel } from '../../components/submissions/RejectedSubmissionsPanel';
import { useMySubmissionsQuery, useProjectsQuery, invalidateCache } from '../../hooks/useQueries';
import { queryClient } from '../../lib/queryClient';
import { Card, CardHeader, CardTitle, CardContent } from '../../components/common/Card';
import { Button } from '../../components/common/Button';
import { Modal } from '../../components/common/Modal';
import { ConfirmationDialog } from '../../components/common/ConfirmationDialog';
import { StatusBadge } from '../../components/common/Badge';
import { formatIndianCurrency } from '../../utils/currencyFormatter';
import {
  ClipboardList,
  Receipt,
  Package,
  HardHat,
  Clock,
  CheckCircle2,
  XCircle,
  Search,
  Filter,
  RefreshCw,
  Building2,
  Eye,
  Calendar,
  AlertCircle,
  FileText,
  Trash2,
} from 'lucide-react';

interface SubmissionItem {
  id: string;
  activityType: 'EXPENSE' | 'MATERIAL' | 'LABOUR' | 'PROGRESS_LOG';
  activityDate: string;
  projectId: string;
  projectCode: string;
  projectName: string;
  siteAddress: string;
  status: string;
  amount: number | null;
  paymentStatus?: string | null;
  rejectionReason?: string | null;
  reviewedAt?: string | null;
  reviewedByName?: string | null;
  packageName?: string | null;
  details: Record<string, any>;
  createdAt: string;
}

interface SubmissionStats {
  total: number;
  pending: number;
  approved: number;
  rejected: number;
}

export const MySubmissionsPage: React.FC = () => {
  // Filters
  const [searchParams] = useSearchParams();
  const [selectedType, setSelectedType] = useState<string>('ALL');
  // Supports deep links such as /my-submissions?status=REJECTED from the dashboard
  const [selectedStatus, setSelectedStatus] = useState<string>(
    ['PENDING', 'APPROVED', 'REJECTED'].includes(searchParams.get('status') || '') ? (searchParams.get('status') as string) : 'ALL'
  );
  // Rejected items (reason + date from the database) are always surfaced at the top
  const { data: rejectedData } = useMySubmissionsQuery({ status: 'REJECTED' });
  const rejectedItems = rejectedData?.submissions || [];
  const [selectedProject, setSelectedProject] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');

  // Selected Item Modal
  const [selectedItem, setSelectedItem] = useState<SubmissionItem | null>(null);

  // TanStack Query: Load-Once & Smart Cache
  const submissionFilters = useMemo(
    () => ({
      type: selectedType,
      status: selectedStatus,
      projectId: selectedProject,
      search: searchQuery.trim(),
    }),
    [selectedType, selectedStatus, selectedProject, searchQuery]
  );

  const { data: queryData, isLoading, error: queryError } = useMySubmissionsQuery(submissionFilters);
  const { data: rawProjects = [] } = useProjectsQuery();

  const submissions = queryData?.submissions || [];
  const stats = queryData?.stats || { total: 0, pending: 0, approved: 0, rejected: 0 };
  const loading = isLoading && submissions.length === 0;
  const error = queryError ? (queryError as any).message || 'Failed to retrieve site activity submissions.' : null;

  const projectsList = useMemo(() => {
    return rawProjects.map((p: any) => ({
      id: p.id,
      name: p.projectName,
      code: p.projectCode,
    }));
  }, [rawProjects]);

  // Delete confirmation dialog state (Site Engineer can only delete unapproved entries)
  const [deleteConfirm, setDeleteConfirm] = useState<{ isOpen: boolean; sub: SubmissionItem | null }>({
    isOpen: false,
    sub: null,
  });
  const [isDeleting, setIsDeleting] = useState(false);

  const handleConfirmDelete = async () => {
    if (!deleteConfirm.sub) return;
    setIsDeleting(true);
    try {
      let endpoint = '';
      if (deleteConfirm.sub.activityType === 'EXPENSE') {
        endpoint = `/api/expenses/${deleteConfirm.sub.id}`;
      } else if (deleteConfirm.sub.activityType === 'MATERIAL') {
        endpoint = `/api/materials/${deleteConfirm.sub.id}`;
      } else if (deleteConfirm.sub.activityType === 'LABOUR') {
        endpoint = `/api/labour/${deleteConfirm.sub.id}`;
      }

      if (endpoint) {
        const res = await apiFetch<any>(endpoint, { method: 'DELETE' });
        if (res.success) {
          if (deleteConfirm.sub.activityType === 'EXPENSE') {
            await invalidateCache.afterExpenseChange(deleteConfirm.sub.projectId);
          } else if (deleteConfirm.sub.activityType === 'MATERIAL') {
            await invalidateCache.afterMaterialChange(deleteConfirm.sub.projectId);
          }
          setDeleteConfirm({ isOpen: false, sub: null });
        } else {
          alert(res.message || 'Failed to delete submission entry.');
        }
      }
    } catch (err: any) {
      alert(err.message || 'Failed to delete submission entry.');
    } finally {
      setIsDeleting(false);
    }
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
  };

  const getActivityTypeMeta = (type: string) => {
    switch (type) {
      case 'EXPENSE':
        return {
          label: 'Daily Expense',
          icon: <Receipt className="w-4 h-4 text-amber-600" />,
          badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
        };
      case 'MATERIAL':
        return {
          label: 'Material Delivery',
          icon: <Package className="w-4 h-4 text-blue-600" />,
          badgeClass: 'bg-blue-50 text-blue-800 border-blue-200',
        };
      case 'LABOUR':
        return {
          label: 'Labour Attendance',
          icon: <HardHat className="w-4 h-4 text-emerald-600" />,
          badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-200',
        };
      case 'PROGRESS_LOG':
        return {
          label: 'Daily Site Update',
          icon: <ClipboardList className="w-4 h-4 text-purple-600" />,
          badgeClass: 'bg-purple-50 text-purple-800 border-purple-200',
        };
      default:
        return {
          label: type,
          icon: <FileText className="w-4 h-4 text-slate-600" />,
          badgeClass: 'bg-slate-50 text-slate-800 border-slate-200',
        };
    }
  };

  return (
    <div className="space-y-6 pb-16">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white p-6 rounded-2xl border border-slate-200 shadow-xs">
        <div>
          <h1 className="text-2xl font-black text-slate-900 tracking-tight">My Submissions</h1>
          <p className="text-xs text-slate-500 mt-1">
            Centralized field submission audit log for all your recorded expenses, materials, labour, and progress logs.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => queryClient.invalidateQueries({ queryKey: ['submissions'] })}
            className="border-slate-200 text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 mr-1.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh Log
          </Button>
        </div>
      </div>

      {/* Rejected submissions with the Admin's reason (what needs correction) */}
      <RejectedSubmissionsPanel items={rejectedItems} showViewAll={selectedStatus !== 'REJECTED'} />

      {/* KPI Cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <div className="bg-white p-4 rounded-2xl border border-slate-200/90 shadow-xs">
          <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider block">Total Submissions</span>
          <div className="flex items-baseline justify-between mt-1.5">
            <span className="text-2xl font-black text-slate-900 font-mono">{stats.total}</span>
            <div className="w-8 h-8 rounded-xl bg-slate-50 text-slate-600 flex items-center justify-center">
              <ClipboardList className="w-4 h-4" />
            </div>
          </div>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-amber-200 shadow-xs">
          <span className="text-[11px] font-bold text-amber-600 uppercase tracking-wider block">Pending Review</span>
          <div className="flex items-baseline justify-between mt-1.5">
            <span className="text-2xl font-black text-amber-900 font-mono">{stats.pending}</span>
            <div className="w-8 h-8 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center">
              <Clock className="w-4 h-4" />
            </div>
          </div>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-emerald-200 shadow-xs">
          <span className="text-[11px] font-bold text-emerald-600 uppercase tracking-wider block">Approved / Recorded</span>
          <div className="flex items-baseline justify-between mt-1.5">
            <span className="text-2xl font-black text-emerald-900 font-mono">{stats.approved}</span>
            <div className="w-8 h-8 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center">
              <CheckCircle2 className="w-4 h-4" />
            </div>
          </div>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-rose-200 shadow-xs">
          <span className="text-[11px] font-bold text-rose-600 uppercase tracking-wider block">Rejected</span>
          <div className="flex items-baseline justify-between mt-1.5">
            <span className="text-2xl font-black text-rose-900 font-mono">{stats.rejected}</span>
            <div className="w-8 h-8 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center">
              <XCircle className="w-4 h-4" />
            </div>
          </div>
        </div>
      </div>

      {/* Filter Tabs & Search Bar */}
      <Card>
        <CardContent className="p-4 space-y-4">
          {/* Activity Type Tabs */}
          <div className="flex flex-wrap items-center gap-1.5 border-b border-slate-100 pb-3">
            {[
              { id: 'ALL', label: 'All Activities' },
              { id: 'EXPENSE', label: 'Daily Expenses' },
              { id: 'MATERIAL', label: 'Material Deliveries' },
              { id: 'LABOUR', label: 'Labour Attendance' },
              { id: 'PROGRESS_LOG', label: 'Daily Site Updates' },
            ].map((tab) => (
              <button
                key={tab.id}
                onClick={() => setSelectedType(tab.id)}
                className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all ${
                  selectedType === tab.id
                    ? 'bg-indigo-900 text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {/* Sub Filters & Search */}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              {/* Project Filter */}
              <select
                value={selectedProject}
                onChange={(e) => setSelectedProject(e.target.value)}
                className="px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-200 bg-white text-slate-700 focus:outline-none focus:border-indigo-600"
              >
                <option value="ALL">All Construction Sites</option>
                {projectsList.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.code})
                  </option>
                ))}
              </select>

              {/* Status Filter */}
              <select
                value={selectedStatus}
                onChange={(e) => setSelectedStatus(e.target.value)}
                className="px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-200 bg-white text-slate-700 focus:outline-none focus:border-indigo-600"
              >
                <option value="ALL">All Statuses</option>
                <option value="PENDING">Pending Verification</option>
                <option value="APPROVED">Approved / Recorded</option>
                <option value="REJECTED">Rejected</option>
              </select>
            </div>

            {/* Keyword Search */}
            <form onSubmit={handleSearchSubmit} className="flex items-center gap-2">
              <div className="relative w-full sm:w-64">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
                <input
                  type="text"
                  placeholder="Search description, supplier, vendor..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full pl-9 pr-3 py-1.5 text-xs rounded-lg border border-slate-200 focus:outline-none focus:border-indigo-600"
                />
              </div>
              <Button variant="primary" size="sm" type="submit" className="text-xs px-3 bg-indigo-900 hover:bg-indigo-800">
                Filter
              </Button>
            </form>
          </div>
        </CardContent>
      </Card>

      {/* Submissions Table */}
      <Card>
        <CardHeader>
          <CardTitle>Field Activity Records ({submissions.length})</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          {loading ? (
            <div className="p-12 text-center text-xs text-slate-400">Loading your field submissions...</div>
          ) : error ? (
            <div className="p-8 text-center text-xs text-rose-500 font-semibold">{error}</div>
          ) : submissions.length === 0 ? (
            <div className="py-12 text-center flex flex-col items-center justify-center">
              <div className="w-12 h-12 rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center mb-2">
                <ClipboardList className="w-6 h-6" />
              </div>
              <p className="font-extrabold text-sm text-slate-900">No Submissions Found</p>
              <p className="text-xs text-slate-500 mt-1 max-w-sm">
                No activity logs match your current filter criteria. Use the quick action buttons to submit expenses, deliveries, or labour records.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                    <th className="py-3 px-4">Date & Site</th>
                    <th className="py-3 px-4">Activity Type</th>
                    <th className="py-3 px-4">Item Details</th>
                    <th className="py-3 px-4 text-right">Amount / Value</th>
                    <th className="py-3 px-4 text-center">Status</th>
                    <th className="py-3 px-4 text-center">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {submissions.map((sub) => {
                    const typeMeta = getActivityTypeMeta(sub.activityType);
                    return (
                      <tr key={`${sub.activityType}-${sub.id}`} className="hover:bg-slate-50/70 transition-colors">
                        {/* Date & Site */}
                        <td className="py-3 px-4">
                          <div className="font-semibold text-slate-900">
                            {new Date(sub.activityDate).toLocaleDateString('en-IN', {
                              day: 'numeric',
                              month: 'short',
                              year: 'numeric',
                            })}
                          </div>
                          <div className="flex items-center gap-1.5 mt-0.5 text-slate-600">
                            <Building2 className="w-3 h-3 text-indigo-600 flex-shrink-0" />
                            <span className="font-medium text-slate-800 line-clamp-1">{sub.projectName}</span>
                            <span className="text-[10px] font-mono text-slate-400 bg-slate-100 px-1 rounded">
                              {sub.projectCode}
                            </span>
                          </div>
                        </td>

                        {/* Activity Type */}
                        <td className="py-3 px-4">
                          <span
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-bold border ${typeMeta.badgeClass}`}
                          >
                            {typeMeta.icon}
                            <span>{typeMeta.label}</span>
                          </span>
                        </td>

                        {/* Item Details */}
                        <td className="py-3 px-4 max-w-xs">
                          {sub.activityType === 'EXPENSE' && (
                            <div>
                              <div className="font-bold text-slate-900">{sub.details.description || sub.details.category}</div>
                              <div className="text-[11px] text-slate-500">
                                Category: <span className="font-semibold text-slate-700">{sub.details.category}</span> • Paid to: {sub.details.paidToVendor}
                              </div>
                            </div>
                          )}

                          {sub.activityType === 'MATERIAL' && (
                            <div>
                              <div className="font-bold text-slate-900">{sub.details.materialName}</div>
                              <div className="text-[11px] text-slate-500 flex items-center gap-1.5 flex-wrap">
                                <span className="px-1.5 py-0.2 rounded bg-indigo-50 text-indigo-700 font-semibold text-[10px]">
                                  {sub.details.materialCategory}
                                </span>
                                <span>Qty: {sub.details.quantity} {sub.details.unit}</span>
                                <span>• Supplier: {sub.details.supplierName}</span>
                              </div>
                            </div>
                          )}

                          {sub.activityType === 'LABOUR' && (
                            <div>
                              <div className="font-bold text-slate-900">Trade: {sub.details.tradeType}</div>
                              <div className="text-[11px] text-slate-500">
                                {sub.details.workerCount} Workers • Rate: ₹{sub.details.wageRate}/day
                              </div>
                            </div>
                          )}

                          {sub.activityType === 'PROGRESS_LOG' && (
                            <div>
                              <div className="font-semibold text-slate-900 line-clamp-1">
                                {sub.details.workCompleted || 'Site execution update'}
                              </div>
                              {sub.details.workInProgress && (
                                <div className="text-[11px] text-slate-500 line-clamp-1">
                                  In progress: {sub.details.workInProgress}
                                </div>
                              )}
                            </div>
                          )}
                        </td>

                        {/* Value / Amount */}
                        <td className="py-3 px-4 text-right font-mono font-bold text-slate-900">
                          {sub.amount !== null && sub.amount !== undefined ? (
                            <span>{formatIndianCurrency(sub.amount, { compact: false })}</span>
                          ) : (
                            <span className="text-slate-400 font-normal">N/A</span>
                          )}
                        </td>

                        {/* Status Badge */}
                        <td className="py-3 px-4 text-center">
                          {sub.status === 'RECORDED' ? (
                            <span className="inline-block px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-700 border border-slate-200">
                              Recorded
                            </span>
                          ) : (
                            <div className="flex flex-col items-center gap-1">
                              <div className="flex items-center gap-1">
                                <span className="text-[9px] uppercase tracking-wide text-slate-400 font-bold">Approval</span>
                                <StatusBadge status={sub.status === 'VERIFIED' || sub.status === 'DISBURSED' ? 'APPROVED' : sub.status} />
                              </div>
                              {sub.status !== 'REJECTED' && sub.paymentStatus !== null && sub.paymentStatus !== undefined && (
                                <div className="flex items-center gap-1">
                                  <span className="text-[9px] uppercase tracking-wide text-slate-400 font-bold">Payment</span>
                                  <span
                                    className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                                      sub.paymentStatus === 'PAID' || sub.paymentStatus === 'DISBURSED'
                                        ? 'bg-blue-100 text-blue-800 border-blue-200'
                                        : 'bg-slate-100 text-slate-600 border-slate-200'
                                    }`}
                                  >
                                    {sub.paymentStatus === 'PAID' || sub.paymentStatus === 'DISBURSED' ? 'PAID' : 'UNPAID'}
                                  </span>
                                </div>
                              )}
                            </div>
                          )}
                          {sub.status === 'REJECTED' && (
                            <span className="block text-[10px] text-rose-700 font-semibold mt-1 max-w-[200px] mx-auto break-words text-left">
                              Reason: {sub.rejectionReason || 'No reason recorded'}
                              {sub.reviewedAt && (
                                <span className="block text-slate-500 font-medium">
                                  {new Date(sub.reviewedAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}
                                </span>
                              )}
                            </span>
                          )}
                        </td>

                        {/* Action - View Details & Delete (Pre-approval only) */}
                        <td className="py-3 px-4 text-center">
                          <div className="flex items-center justify-center gap-1.5">
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => setSelectedItem(sub)}
                              className="text-xs px-2.5 py-1 text-indigo-700 border-indigo-200 hover:bg-indigo-50 font-bold"
                            >
                              <Eye className="w-3.5 h-3.5 mr-1" />
                              Details
                            </Button>

                            {/* Delete button: Only allowed for unapproved records */}
                            {(sub.activityType === 'EXPENSE' || sub.activityType === 'MATERIAL' || sub.activityType === 'LABOUR') && (
                              (() => {
                                const isApproved = sub.status === 'APPROVED' || sub.status === 'VERIFIED' || sub.status === 'DISBURSED';
                                if (!isApproved) {
                                  return (
                                    <Button
                                      variant="outline"
                                      size="sm"
                                      onClick={() => setDeleteConfirm({ isOpen: true, sub })}
                                      className="text-xs px-2.5 py-1 text-rose-600 border-rose-200 hover:bg-rose-50 font-bold"
                                      title="Delete Unapproved Entry"
                                    >
                                      <Trash2 className="w-3.5 h-3.5 mr-1" />
                                      Delete
                                    </Button>
                                  );
                                }
                                return (
                                  <span className="text-[10px] text-slate-400 font-medium italic">
                                    Locked
                                  </span>
                                );
                              })()
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Item Detail Modal */}
      {selectedItem && (
        <Modal
          isOpen={!!selectedItem}
          onClose={() => setSelectedItem(null)}
          title={`Submission Detail: ${getActivityTypeMeta(selectedItem.activityType).label}`}
          maxWidth="lg"
        >
          <div className="space-y-4 text-xs">
            {/* Header Information */}
            <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <div>
                <span className="text-[10px] uppercase font-bold text-slate-400">Construction Site</span>
                <p className="font-bold text-sm text-slate-900 flex items-center gap-1.5 mt-0.5">
                  <Building2 className="w-4 h-4 text-indigo-600" />
                  {selectedItem.projectName} ({selectedItem.projectCode})
                </p>
                <p className="text-[11px] text-slate-500 mt-0.5">{selectedItem.siteAddress}</p>
              </div>
              <div className="text-right">
                <span className="text-[10px] uppercase font-bold text-slate-400 block">Status</span>
                <div className="mt-1">
                  <StatusBadge status={selectedItem.status} />
                </div>
              </div>
            </div>

            {/* Type Specific Fields */}
            {selectedItem.activityType === 'EXPENSE' && (
              <div className="grid grid-cols-2 gap-3 bg-white p-3 rounded-xl border border-slate-200">
                <div>
                  <span className="text-slate-400 font-semibold block text-[11px]">Expense Category</span>
                  <span className="font-bold text-slate-900">{selectedItem.details.category}</span>
                </div>
                <div>
                  <span className="text-slate-400 font-semibold block text-[11px]">Amount</span>
                  <span className="font-mono font-bold text-indigo-950 text-sm">
                    {formatIndianCurrency(selectedItem.amount || 0, { compact: false })}
                  </span>
                </div>
                <div>
                  <span className="text-slate-400 font-semibold block text-[11px]">Paid To (Vendor)</span>
                  <span className="font-bold text-slate-900">{selectedItem.details.paidToVendor}</span>
                </div>
                <div>
                  <span className="text-slate-400 font-semibold block text-[11px]">Payment Mode</span>
                  <span className="font-bold text-slate-900">{selectedItem.details.paymentMode}</span>
                </div>
                <div className="col-span-2">
                  <span className="text-slate-400 font-semibold block text-[11px]">Description</span>
                  <p className="font-medium text-slate-800">{selectedItem.details.description || 'N/A'}</p>
                </div>
              </div>
            )}

            {selectedItem.activityType === 'MATERIAL' && (
              <div className="grid grid-cols-2 gap-3 bg-white p-3 rounded-xl border border-slate-200">
                <div>
                  <span className="text-slate-400 font-semibold block text-[11px]">Material Name</span>
                  <span className="font-bold text-slate-900">{selectedItem.details.materialName}</span>
                </div>
                <div>
                  <span className="text-slate-400 font-semibold block text-[11px]">Material Category</span>
                  <span className="font-bold text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded border border-indigo-200">
                    {selectedItem.details.materialCategory}
                  </span>
                </div>
                <div>
                  <span className="text-slate-400 font-semibold block text-[11px]">Quantity & Unit</span>
                  <span className="font-bold text-slate-900">
                    {selectedItem.details.quantity} {selectedItem.details.unit}
                  </span>
                </div>
                <div>
                  <span className="text-slate-400 font-semibold block text-[11px]">Unit Price</span>
                  <span className="font-mono font-bold text-slate-900">
                    ₹{Number(selectedItem.details.unitPrice || 0).toLocaleString('en-IN')}
                  </span>
                </div>
                <div>
                  <span className="text-slate-400 font-semibold block text-[11px]">Total Cost</span>
                  <span className="font-mono font-bold text-indigo-950 text-sm">
                    {formatIndianCurrency(selectedItem.amount || 0, { compact: false })}
                  </span>
                </div>
                <div>
                  <span className="text-slate-400 font-semibold block text-[11px]">Supplier</span>
                  <span className="font-bold text-slate-900">
                    {selectedItem.details.supplierName} ({selectedItem.details.supplierContact || 'No contact'})
                  </span>
                </div>
                {selectedItem.details.invoiceNumber && (
                  <div className="col-span-2">
                    <span className="text-slate-400 font-semibold block text-[11px]">Invoice / DC Number</span>
                    <span className="font-mono font-bold text-slate-800">{selectedItem.details.invoiceNumber}</span>
                  </div>
                )}
              </div>
            )}

            {selectedItem.activityType === 'LABOUR' && (
              <div className="grid grid-cols-2 gap-3 bg-white p-3 rounded-xl border border-slate-200">
                <div>
                  <span className="text-slate-400 font-semibold block text-[11px]">Trade Type</span>
                  <span className="font-bold text-slate-900">{selectedItem.details.tradeType}</span>
                </div>
                <div>
                  <span className="text-slate-400 font-semibold block text-[11px]">Worker Count</span>
                  <span className="font-bold text-slate-900">{selectedItem.details.workerCount} workers</span>
                </div>
                <div>
                  <span className="text-slate-400 font-semibold block text-[11px]">Daily Wage Rate</span>
                  <span className="font-mono font-bold text-slate-900">₹{selectedItem.details.wageRate}/day</span>
                </div>
                <div>
                  <span className="text-slate-400 font-semibold block text-[11px]">Total Wages</span>
                  <span className="font-mono font-bold text-indigo-950 text-sm">
                    {formatIndianCurrency(selectedItem.amount || 0, { compact: false })}
                  </span>
                </div>
                {selectedItem.details.notes && (
                  <div className="col-span-2">
                    <span className="text-slate-400 font-semibold block text-[11px]">Shift Notes</span>
                    <p className="font-medium text-slate-800">{selectedItem.details.notes}</p>
                  </div>
                )}
              </div>
            )}

            {selectedItem.activityType === 'PROGRESS_LOG' && (
              <div className="space-y-2.5 bg-white p-3 rounded-xl border border-slate-200">
                <div>
                  <span className="text-slate-400 font-semibold block text-[11px]">Completed Works</span>
                  <p className="font-medium text-slate-900 mt-0.5">{selectedItem.details.workCompleted}</p>
                </div>
                {selectedItem.details.workInProgress && (
                  <div>
                    <span className="text-slate-400 font-semibold block text-[11px]">Works Currently In Progress</span>
                    <p className="font-medium text-slate-800 mt-0.5">{selectedItem.details.workInProgress}</p>
                  </div>
                )}
                {selectedItem.details.challenges && (
                  <div className="p-2 bg-amber-50 rounded-lg border border-amber-200">
                    <span className="text-amber-800 font-bold block text-[11px]">Site Bottlenecks / Challenges</span>
                    <p className="font-medium text-amber-900 mt-0.5">{selectedItem.details.challenges}</p>
                  </div>
                )}
                {selectedItem.details.notes && (
                  <div>
                    <span className="text-slate-400 font-semibold block text-[11px]">Additional Field Remarks</span>
                    <p className="font-medium text-slate-700 mt-0.5">{selectedItem.details.notes}</p>
                  </div>
                )}
              </div>
            )}

            {/* Rejection Alert if Rejected */}
            {selectedItem.rejectionReason && (
              <div className="p-3 bg-rose-50 rounded-xl border border-rose-200 flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 text-rose-600 flex-shrink-0 mt-0.5" />
                <div>
                  <span className="font-bold text-rose-900 block">Administrative Rejection Remark</span>
                  <p className="text-rose-800 mt-0.5 break-words">{selectedItem.rejectionReason}</p>
                  {(selectedItem.reviewedAt || selectedItem.reviewedByName) && (
                    <p className="text-[11px] text-rose-700 mt-1">
                      Rejected{selectedItem.reviewedByName ? ` by ${selectedItem.reviewedByName}` : ''}
                      {selectedItem.reviewedAt
                        ? ` on ${new Date(selectedItem.reviewedAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}`
                        : ''}
                    </p>
                  )}
                </div>
              </div>
            )}

            <div className="flex justify-end pt-2">
              <Button variant="primary" size="sm" onClick={() => setSelectedItem(null)} className="bg-indigo-900 hover:bg-indigo-800">
                Close Detail
              </Button>
            </div>
          </div>
        </Modal>
      )}

      {/* Delete Confirmation Dialog */}
      {deleteConfirm.isOpen && deleteConfirm.sub && (
        <ConfirmationDialog
          isOpen={deleteConfirm.isOpen}
          onClose={() => setDeleteConfirm({ isOpen: false, sub: null })}
          onConfirm={handleConfirmDelete}
          title={`Delete ${deleteConfirm.sub.activityType === 'EXPENSE' ? 'Expense' : deleteConfirm.sub.activityType === 'LABOUR' ? 'Labour' : 'Material'} Submission`}
          message={`Are you sure you want to delete this unapproved submission (${deleteConfirm.sub.projectName} - ${deleteConfirm.sub.amount ? formatIndianCurrency(deleteConfirm.sub.amount) : ''})? This action cannot be undone.`}
          confirmText="Yes, Delete Submission"
          cancelText="Cancel"
          variant="danger"
          isLoading={isDeleting}
        />
      )}
    </div>
  );
};

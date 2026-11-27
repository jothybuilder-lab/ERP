import React, { useState, useEffect, useMemo } from 'react';
import { apiFetch } from '../../utils/apiClient';
import { useExpensesQuery, useProjectsQuery, invalidateCache } from '../../hooks/useQueries';
import { ExpenseItem } from '../../types';
import { DataTable } from '../../components/common/DataTable';
import { StatusBadge } from '../../components/common/Badge';
import { Button } from '../../components/common/Button';
import { Input } from '../../components/common/Input';
import { Textarea } from '../../components/common/Textarea';
import { Modal } from '../../components/common/Modal';
import { ConfirmationDialog } from '../../components/common/ConfirmationDialog';
import { Card, CardHeader, CardTitle, CardDescription } from '../../components/common/Card';
import { amountToEnglishWords, formatInrCurrency } from '../../utils/numberToWords';
import { RejectReasonModal } from '../../components/common/RejectReasonModal';
import {
  Check,
  X,
  ShieldCheck,
  History,
  Edit3,
  AlertCircle,
  Clock,
  Calendar,
  Building2,
  Receipt,
  Filter,
  Trash2,
} from 'lucide-react';

interface ExpenseHistoryEntry {
  action: string;
  changedByName: string;
  changedByRole: string;
  date: string;
  remarks: string;
}

export const ExpenseApprovalsPage: React.FC = () => {
  // Smart cached queries: render immediately without full page spinner
  const { data: expensesQueryData, isLoading: isExpensesLoading } = useExpensesQuery();
  const { data: rawProjects = [] } = useProjectsQuery();

  const [selectedProjectId, setSelectedProjectId] = useState<string>('ALL');
  const [frequencyTab, setFrequencyTab] = useState<'ALL' | 'DAILY' | 'WEEKLY'>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'PENDING' | 'APPROVED' | 'REJECTED'>('ALL');

  // Memoized parsed expenses
  const expenses: ExpenseItem[] = useMemo(() => {
    const list = expensesQueryData?.expenses || [];
    return list.map((e: any) => ({
      id: e.id,
      projectId: e.projectId,
      projectName: e.project?.projectName || 'Project Site',
      projectCode: e.project?.projectCode || '',
      // Custom "Other" categories are shown by the name the user supplied
      category: (e.category === 'OTHER' && e.customCategory ? e.customCategory : e.category) as any,
      amount: Number(e.amount) || 0,
      date: e.expenseDate ? new Date(e.expenseDate).toISOString().split('T')[0] : '',
      submissionFrequency: (e.submissionFrequency || e.frequency || 'DAILY') as 'DAILY' | 'WEEKLY',
      paymentMode: e.paymentMode || 'CASH',
      vendorOrPerson: e.paidToVendor || e.vendorOrPerson || 'Site Vendor',
      invoiceNumber: e.billNumber || e.invoiceNumber || '',
      description: e.description || '',
      submittedBy: e.submittedBy?.fullName || 'Site Engineer',
      approvalStatus: (e.status || e.approvalStatus || 'PENDING') as 'PENDING' | 'APPROVED' | 'REJECTED',
      paymentVerified: e.paymentStatus === 'PAID',
      rejectionReason: e.rejectionReason || '',
    }));
  }, [expensesQueryData]);

  const projects = rawProjects;
  const loading = isExpensesLoading && !expensesQueryData;

  const [selectedExpense, setSelectedExpense] = useState<ExpenseItem | null>(null);
  const [actionType, setActionType] = useState<'approve' | 'reject' | 'verify' | 'delete' | null>(null);
  const [rejectionReason, setRejectionReason] = useState('');

  // Admin Post-Approval Edit Modal State
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [editAmount, setEditAmount] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [editReason, setEditReason] = useState('');

  // History Modal State
  const [isHistoryModalOpen, setIsHistoryModalOpen] = useState(false);
  const [historyList, setHistoryList] = useState<ExpenseHistoryEntry[]>([]);

  const loadData = async () => {
    await invalidateCache.afterExpenseChange();
  };

  // Filter expenses by selected project, frequency, and status
  const filteredExpenses = expenses.filter((e) => {
    if (selectedProjectId !== 'ALL' && e.projectId !== selectedProjectId) return false;
    if (frequencyTab !== 'ALL' && e.submissionFrequency !== frequencyTab) return false;
    if (statusFilter !== 'ALL' && e.approvalStatus !== statusFilter) return false;
    return true;
  });

  const activeProject =
    selectedProjectId !== 'ALL' ? projects.find((p) => p.id === selectedProjectId) : null;

  // Calculate queue indicators (for current project view)
  const countDailyPending = filteredExpenses.filter(
    (e) => e.submissionFrequency === 'DAILY' && e.approvalStatus === 'PENDING'
  ).length;

  const countWeeklyPending = filteredExpenses.filter(
    (e) => e.submissionFrequency === 'WEEKLY' && e.approvalStatus === 'PENDING'
  ).length;

  const countApprovedUnpaid = filteredExpenses.filter(
    (e) => e.approvalStatus === 'APPROVED' && !e.paymentVerified
  ).length;

  const totalFilteredAmount = filteredExpenses.reduce((sum, e) => sum + e.amount, 0);

  // Rejections always go through the mandatory-reason dialog
  const [rejectExpense, setRejectExpense] = useState<ExpenseItem | null>(null);

  const submitRejection = async (reason: string) => {
    if (!rejectExpense) return;
    const res = await apiFetch(`/api/expenses/${rejectExpense.id}/reject`, {
      method: 'PATCH',
      body: JSON.stringify({ rejectionReason: reason, reason }),
    });
    if (!res.success) throw new Error(res.message || 'Failed to reject expense.');
    const projectId = rejectExpense.projectId;
    setRejectExpense(null);
    await invalidateCache.afterExpenseChange(projectId);
  };

  const handleAction = (exp: ExpenseItem, type: 'approve' | 'reject' | 'verify' | 'delete') => {
    if (type === 'reject') {
      setRejectExpense(exp);
      return;
    }
    setSelectedExpense(exp);
    setActionType(type);
    setRejectionReason('');
  };

  const handleConfirmAction = async () => {
    if (!selectedExpense || !actionType) return;

    try {
      if (actionType === 'approve') {
        const res = await apiFetch(`/api/expenses/${selectedExpense.id}/approve`, {
          method: 'PATCH',
          body: JSON.stringify({ remarks: 'Verified by Admin' }),
        });
        if (res.success) {
          await invalidateCache.afterExpenseChange(selectedExpense.projectId);
        } else {
          alert(res.message || 'Failed to approve expense.');
        }
      } else if (actionType === 'reject') {
        const res = await apiFetch(`/api/expenses/${selectedExpense.id}/reject`, {
          method: 'PATCH',
          body: JSON.stringify({ reason: rejectionReason }),
        });
        if (res.success) {
          await invalidateCache.afterExpenseChange(selectedExpense.projectId);
        } else {
          alert(res.message || 'Failed to reject expense.');
        }
      } else if (actionType === 'verify') {
        const res = await apiFetch(`/api/expenses/${selectedExpense.id}/verify-payment`, {
          method: 'POST',
        });
        if (res.success) {
          await invalidateCache.afterExpenseChange(selectedExpense.projectId);
        } else {
          alert(res.message || 'Failed to verify payment.');
        }
      } else if (actionType === 'delete') {
        const res = await apiFetch(`/api/expenses/${selectedExpense.id}`, {
          method: 'DELETE',
        });
        if (res.success) {
          await invalidateCache.afterExpenseChange(selectedExpense.projectId);
        } else {
          alert(res.message || 'Failed to delete expense entry.');
        }
      }
    } catch (err) {
      console.error('Failed to update expense status on server:', err);
    }

    setActionType(null);
    setSelectedExpense(null);
  };

  const handleOpenEdit = (exp: ExpenseItem) => {
    setSelectedExpense(exp);
    setEditAmount(exp.amount.toString());
    setEditDescription(exp.description);
    setEditReason('');
    setIsEditModalOpen(true);
  };

  const handleSaveEdit = async () => {
    if (!selectedExpense) return;
    const nAmount = Number(editAmount);

    try {
      const res = await apiFetch(`/api/expenses/${selectedExpense.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          amount: nAmount,
          description: editDescription,
          reason: editReason,
        }),
      });

      if (res.success) {
        await invalidateCache.afterExpenseChange(selectedExpense.projectId);
      } else {
        alert(res.message || 'Failed to update expense.');
      }
    } catch (err) {
      console.error('Failed to update expense:', err);
    }

    setIsEditModalOpen(false);
    setSelectedExpense(null);
  };

  const handleViewHistory = async (exp: ExpenseItem) => {
    setSelectedExpense(exp);
    try {
      const res = await apiFetch<any>(`/api/expenses/${exp.id}/history`);
      if (res.success && res.data) {
        setHistoryList(
          res.data.map((h: any) => ({
            action: h.action,
            changedByName: h.changedBy?.fullName || 'Managing Director',
            changedByRole: h.changedBy?.role || 'ADMIN',
            date: new Date(h.createdAt).toLocaleDateString('en-IN', {
              day: '2-digit',
              month: 'short',
              year: 'numeric',
              hour: '2-digit',
              minute: '2-digit',
            }),
            remarks: h.remarks || 'No remarks recorded',
          }))
        );
      } else {
        setHistoryList([]);
      }
    } catch {
      setHistoryList([]);
    }
    setIsHistoryModalOpen(true);
  };

  const columns = [
    {
      key: 'project',
      header: 'Project / Site',
      render: (row: ExpenseItem) => (
        <div>
          <p className="font-bold text-slate-900 text-xs">{row.projectName}</p>
          <span className="font-mono text-[10px] text-slate-400 font-semibold">{row.projectCode}</span>
        </div>
      ),
    },
    {
      key: 'date',
      header: 'Date & Category',
      render: (row: ExpenseItem) => (
        <div>
          <p className="font-medium text-slate-900">{row.date}</p>
          <span className="inline-block mt-0.5 px-2 py-0.5 rounded text-[10px] font-bold bg-slate-100 text-slate-700">
            {row.category}
          </span>
        </div>
      ),
    },
    {
      key: 'amount',
      header: 'Amount (₹)',
      align: 'right' as const,
      render: (row: ExpenseItem) => (
        <div className="text-right">
          <p className="font-bold text-slate-900">{formatInrCurrency(row.amount)}</p>
          <p className="text-[11px] text-slate-500">{row.paymentMode}</p>
        </div>
      ),
    },
    {
      key: 'vendorOrPerson',
      header: 'Vendor & Description',
      render: (row: ExpenseItem) => (
        <div className="max-w-xs">
          <p className="font-medium text-slate-800 text-xs">{row.vendorOrPerson}</p>
          <p className="text-xs text-slate-500 truncate">{row.description}</p>
        </div>
      ),
    },
    {
      key: 'approvalStatus',
      header: 'Approval & Payment Status',
      render: (row: ExpenseItem) => (
        <div className="space-y-1">
          <StatusBadge status={row.approvalStatus} />
          {row.approvalStatus === 'APPROVED' && (
            <div className="text-[11px]">
              {row.paymentVerified ? (
                <span className="text-emerald-700 font-semibold flex items-center gap-1">
                  <ShieldCheck className="w-3.5 h-3.5" /> Paid & Settled
                </span>
              ) : (
                <span className="text-amber-600 font-medium">Unpaid (Awaiting Check)</span>
              )}
            </div>
          )}
        </div>
      ),
    },
    {
      key: 'actions',
      header: 'Admin Actions',
      align: 'right' as const,
      render: (row: ExpenseItem) => (
        <div className="flex items-center justify-end gap-1.5">
          <button
            onClick={() => handleViewHistory(row)}
            className="p-1.5 text-slate-400 hover:text-slate-700 rounded hover:bg-slate-100 transition-colors"
            title="View Audit History"
          >
            <History className="w-4 h-4" />
          </button>

          {row.approvalStatus === 'PENDING' && (
            <>
              <Button
                variant="primary"
                size="sm"
                onClick={() => handleAction(row, 'approve')}
                leftIcon={<Check className="w-3.5 h-3.5" />}
              >
                Approve
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => handleAction(row, 'reject')}
                leftIcon={<X className="w-3.5 h-3.5 text-rose-500" />}
              >
                Reject
              </Button>
            </>
          )}

          {row.approvalStatus === 'APPROVED' && (
            <>
              {!row.paymentVerified && (
                <Button
                  variant="accent"
                  size="sm"
                  onClick={() => handleAction(row, 'verify')}
                  leftIcon={<ShieldCheck className="w-3.5 h-3.5" />}
                >
                  Verify Payment
                </Button>
              )}
              <Button
                variant="outline"
                size="sm"
                onClick={() => handleOpenEdit(row)}
                leftIcon={<Edit3 className="w-3.5 h-3.5" />}
              >
                Edit
              </Button>
            </>
          )}

          <Button
            variant="outline"
            size="sm"
            onClick={() => handleAction(row, 'delete')}
            leftIcon={<Trash2 className="w-3.5 h-3.5 text-rose-500" />}
            className="hover:border-rose-300 hover:bg-rose-50 text-rose-600 font-bold"
            title="Delete Expense Entry"
          >
            Delete
          </Button>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      {/* 1. Top Header with Project Filter Dropdown */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 bg-white p-4 rounded-2xl border border-slate-200/90 shadow-xs">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 tracking-tight font-sans">
            Expense Management & Approval Queue
          </h1>
          <p className="text-xs sm:text-sm text-slate-500">
            {activeProject
              ? `Auditing site expenses for: ${activeProject.projectName}`
              : 'Audit daily and weekly field expenses across all construction sites'}
          </p>
        </div>

        {/* Project Selector */}
        <div className="flex items-center gap-2">
          <Building2 className="w-4 h-4 text-[#184E9C]" />
          <span className="text-xs font-bold text-slate-600 hidden md:inline">Project View:</span>
          <select
            value={selectedProjectId}
            onChange={(e) => setSelectedProjectId(e.target.value)}
            className="text-xs font-bold text-slate-800 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-xl px-3.5 py-2 focus:outline-none focus:ring-2 focus:ring-[#184E9C]/25 shadow-2xs cursor-pointer"
          >
            <option value="ALL">All Projects (Consolidated)</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.projectName} ({p.projectCode})
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Single Project Telemetry Banner (when filtered) */}
      {activeProject && (
        <div className="p-4 bg-gradient-to-r from-blue-50 via-white to-amber-50/40 rounded-2xl border border-blue-200/80 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <span className="font-mono text-[10px] font-bold bg-[#184E9C] text-white px-2 py-0.5 rounded">
              {activeProject.projectCode}
            </span>
            <h3 className="text-base font-extrabold text-slate-900">
              {activeProject.projectName}
            </h3>
            <p className="text-xs text-slate-600">
              Total Expenses Filtered:{' '}
              <strong className="text-slate-900">{formatInrCurrency(totalFilteredAmount)}</strong>{' '}
              ({amountToEnglishWords(totalFilteredAmount)})
            </p>
          </div>
          <div className="flex items-center gap-3">
            <div className="text-right">
              <span className="text-[10px] font-bold text-slate-400 uppercase">Allocated Cost Budget</span>
              <p className="text-sm font-extrabold text-[#184E9C]">
                {formatInrCurrency(activeProject.approvedAllocatedBudget || 0)}
              </p>
            </div>
            <button
              onClick={() => setSelectedProjectId('ALL')}
              className="text-xs font-bold text-slate-500 hover:text-slate-800 px-2.5 py-1 rounded-lg bg-white border border-slate-200 shadow-2xs"
            >
              Reset to All
            </button>
          </div>
        </div>
      )}

      {/* Queue Indicators Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="p-4 rounded-2xl border border-blue-200 bg-blue-50/50 flex items-center justify-between shadow-xs">
          <div>
            <p className="text-xs font-bold text-blue-900 uppercase">Daily Pending Queue</p>
            <h3 className="text-2xl font-extrabold text-[#184E9C]">{countDailyPending} Entries</h3>
            <p className="text-[11px] text-blue-700">Awaiting Admin sign-off</p>
          </div>
          <Clock className="w-8 h-8 text-[#184E9C]/30" />
        </div>

        <div className="p-4 rounded-2xl border border-purple-200 bg-purple-50/50 flex items-center justify-between shadow-xs">
          <div>
            <p className="text-xs font-bold text-purple-900 uppercase">Weekly Consolidated Queue</p>
            <h3 className="text-2xl font-extrabold text-purple-800">{countWeeklyPending} Reports</h3>
            <p className="text-[11px] text-purple-700">Separate weekly logs</p>
          </div>
          <Calendar className="w-8 h-8 text-purple-800/30" />
        </div>

        <div className="p-4 rounded-2xl border border-amber-200 bg-amber-50/50 flex items-center justify-between shadow-xs">
          <div>
            <p className="text-xs font-bold text-amber-900 uppercase">Approved Unpaid (To Disburse)</p>
            <h3 className="text-2xl font-extrabold text-amber-800">{countApprovedUnpaid} Expenses</h3>
            <p className="text-[11px] text-amber-700">Separate payment verification pending</p>
          </div>
          <ShieldCheck className="w-8 h-8 text-amber-800/30" />
        </div>
      </div>

      {/* Primary Frequency Tabs & Status Filters */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-slate-200 pb-3">
        <div className="flex items-center gap-2">
          <span className="text-xs font-bold text-slate-600 mr-1">Frequency:</span>
          {(['ALL', 'DAILY', 'WEEKLY'] as const).map((freq) => (
            <button
              key={freq}
              onClick={() => setFrequencyTab(freq)}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
                frequencyTab === freq
                  ? 'bg-[#184E9C] text-white shadow-xs'
                  : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
              }`}
            >
              {freq === 'ALL'
                ? 'All Frequencies'
                : freq === 'DAILY'
                ? `Daily (${countDailyPending})`
                : `Weekly (${countWeeklyPending})`}
            </button>
          ))}
        </div>

        {/* Status Filter */}
        <div className="flex items-center gap-1.5 text-xs">
          {(['ALL', 'PENDING', 'APPROVED', 'REJECTED'] as const).map((st) => (
            <button
              key={st}
              onClick={() => setStatusFilter(st)}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors ${
                statusFilter === st
                  ? 'bg-slate-800 text-white'
                  : 'text-slate-500 hover:bg-slate-100'
              }`}
            >
              {st}
            </button>
          ))}
        </div>
      </div>

      {/* Main Ledger Table */}
      <Card>
        <CardHeader>
          <CardTitle>
            {activeProject
              ? `Expenses Ledger: ${activeProject.projectName}`
              : 'Enterprise Construction Expenditure Ledger'}
          </CardTitle>
          <CardDescription>
            Audit trails, verification logs, and financial records
          </CardDescription>
        </CardHeader>
        <div className="p-0 sm:p-2">
          <DataTable<ExpenseItem>
            data={filteredExpenses}
            columns={columns}
            keyExtractor={(row) => row.id}
            isLoading={loading}
            emptyTitle={
              activeProject
                ? `No recorded expenses for ${activeProject.projectName}`
                : 'No expenses matching the selected criteria.'
            }
          />
        </div>
      </Card>

      {/* Confirmation Dialog for Approvals / Rejections / Payments */}
      <ConfirmationDialog
        isOpen={actionType !== null}
        onClose={() => {
          setActionType(null);
          setSelectedExpense(null);
        }}
        onConfirm={handleConfirmAction}
        title={
          actionType === 'approve'
            ? 'Authorize Expense Sign-off'
            : actionType === 'reject'
            ? 'Decline Expense Submission'
            : actionType === 'delete'
            ? 'Delete Duplicate / Incorrect Expense'
            : 'Confirm Outflow Settlement'
        }
        message={
          actionType === 'approve' ? (
            <div>
              <p>
                Are you sure you want to approve this expense of{' '}
                <strong>{formatInrCurrency(selectedExpense?.amount || 0)}</strong> (
                {amountToEnglishWords(selectedExpense?.amount || 0)}) for{' '}
                <strong>{selectedExpense?.projectName}</strong>?
              </p>
              <p className="mt-2 text-xs text-slate-500">
                Vendor: {selectedExpense?.vendorOrPerson} • Description: {selectedExpense?.description}
              </p>
            </div>
          ) : actionType === 'verify' ? (
            <div>
              <p>
                Mark expense of <strong>{formatInrCurrency(selectedExpense?.amount || 0)}</strong> as verified
                and paid?
              </p>
              <p className="mt-1 text-xs text-slate-500">
                This permanently updates the verified cash outflow for this site.
              </p>
            </div>
          ) : actionType === 'delete' ? (
            <div>
              <p className="text-slate-800 font-medium">
                Are you sure you want to delete this expense entry of{' '}
                <strong className="text-rose-700">{formatInrCurrency(selectedExpense?.amount || 0)}</strong> for{' '}
                <strong>{selectedExpense?.projectName}</strong>?
              </p>
              <p className="mt-2 text-xs text-slate-500">
                Vendor: {selectedExpense?.vendorOrPerson} • Category: {selectedExpense?.category} • Description: {selectedExpense?.description}
              </p>
              <p className="mt-2 text-xs text-rose-600 font-bold">
                This action is permanent and cannot be undone.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              <p>
                Please provide a formal rejection reason for the site engineer to rectify this entry:
              </p>
              <Textarea
                placeholder="Specify reason (e.g. Missing valid vendor tax invoice, unauthorized rate, incorrect work package)..."
                rows={3}
                required
                value={rejectionReason}
                onChange={(e) => setRejectionReason(e.target.value)}
              />
            </div>
          )
        }
        variant={actionType === 'reject' || actionType === 'delete' ? 'danger' : 'info'}
        confirmText={
          actionType === 'approve'
            ? 'Sign-off & Approve'
            : actionType === 'reject'
            ? 'Reject Expense'
            : actionType === 'delete'
            ? 'Yes, Delete Record'
            : 'Confirm Outflow Settled'
        }
      />

      {/* Mandatory rejection reason */}
      <RejectReasonModal
        isOpen={Boolean(rejectExpense)}
        title="Reject Expense Submission"
        subjectLabel={
          rejectExpense
            ? `${rejectExpense.category} · ${formatInrCurrency(rejectExpense.amount)} · ${rejectExpense.vendorOrPerson} · ${rejectExpense.projectName} · submitted by ${rejectExpense.submittedBy}`
            : undefined
        }
        onClose={() => setRejectExpense(null)}
        onSubmit={submitRejection}
      />

      {/* Admin Post-Approval Edit Modal */}
      <Modal
        isOpen={isEditModalOpen}
        onClose={() => setIsEditModalOpen(false)}
        title="Admin Rectification & Post-Approval Modification"
        description="Every modification requires mandatory business reason recorded in audit log."
        maxWidth="md"
      >
        <div className="space-y-4">
          <Input
            label="Corrected Amount (₹)"
            type="number"
            required
            showWords={true}
            value={editAmount}
            onChange={(e) => setEditAmount(e.target.value)}
          />

          <Input
            label="Updated Description"
            required
            value={editDescription}
            onChange={(e) => setEditDescription(e.target.value)}
          />

          <Textarea
            label="Mandatory Rectification Justification *"
            placeholder="Document why this approved entry is modified by Admin..."
            required
            rows={3}
            value={editReason}
            onChange={(e) => setEditReason(e.target.value)}
          />

          <div className="pt-3 border-t border-slate-100 flex items-center justify-end gap-3">
            <Button variant="outline" onClick={() => setIsEditModalOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              disabled={!editAmount || editReason.length < 5}
              onClick={handleSaveEdit}
            >
              Save Rectified Entry
            </Button>
          </div>
        </div>
      </Modal>

      {/* History Modal */}
      <Modal
        isOpen={isHistoryModalOpen}
        onClose={() => setIsHistoryModalOpen(false)}
        title="Audit Trail & Modification Ledger"
        description={`Full lifecycle chronology for expense ${selectedExpense?.invoiceNumber || selectedExpense?.id}`}
        maxWidth="lg"
      >
        <div className="space-y-4">
          {historyList.length === 0 ? (
            <p className="text-xs text-slate-500 py-6 text-center">
              No historical revisions or audit logs found for this expense item.
            </p>
          ) : (
            <div className="space-y-3">
              {historyList.map((h, i) => (
                <div key={i} className="p-3 bg-slate-50 rounded-xl border border-slate-200 text-xs space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-slate-800">{h.action}</span>
                    <span className="text-[11px] text-slate-400">{h.date}</span>
                  </div>
                  <p className="text-slate-600">{h.remarks}</p>
                  <p className="text-[10px] text-slate-400">
                    By: {h.changedByName} ({h.changedByRole})
                  </p>
                </div>
              ))}
            </div>
          )}
          <div className="pt-3 border-t border-slate-100 flex justify-end">
            <Button variant="outline" onClick={() => setIsHistoryModalOpen(false)}>
              Close
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
};

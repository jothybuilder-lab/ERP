import React, { useState, useEffect, useMemo } from 'react';
import { apiFetch } from '../../utils/apiClient';
import { useProjectsQuery, useExpensesQuery, invalidateCache } from '../../hooks/useQueries';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '../../components/common/Card';
import { Input } from '../../components/common/Input';
import { Select } from '../../components/common/Select';
import { Textarea } from '../../components/common/Textarea';
import { Button } from '../../components/common/Button';
import { AlertBanner } from '../../components/common/AlertBanner';
import { ConfirmationDialog } from '../../components/common/ConfirmationDialog';
import { formatIndianCurrency } from '../../utils/currencyFormatter';
import { Receipt, CheckCircle2, Clock, Calendar, AlertCircle, Trash2 } from 'lucide-react';

export const DailyExpenseEntryPage: React.FC = () => {
  const [projectId, setProjectId] = useState('');
  const [frequency, setFrequency] = useState<'DAILY' | 'WEEKLY'>('DAILY');
  const [reportingStart, setReportingStart] = useState('2026-10-26');
  const [reportingEnd, setReportingEnd] = useState('2026-10-31');
  const [category, setCategory] = useState('MATERIAL');
  const [expenseDate, setExpenseDate] = useState(new Date().toISOString().split('T')[0]);
  const [amount, setAmount] = useState('');
  const [paymentMode, setPaymentMode] = useState('CASH');
  const [vendor, setVendor] = useState('');
  const [invoiceNumber, setInvoiceNumber] = useState('');
  const [description, setDescription] = useState('');
  const [isSuccess, setIsSuccess] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // TanStack Query: Load-Once & Smart Cache
  const { data: projects = [] } = useProjectsQuery();
  const { data: expData } = useExpensesQuery(projectId ? { projectId } : undefined, { enabled: Boolean(projectId) });
  const recentExpenses = useMemo(() => (expData?.expenses || []).slice(0, 5), [expData]);

  // Recent project expense submissions (allows Site Engineer to verify & delete unapproved entries)
  const [deleteConfirm, setDeleteConfirm] = useState<{ isOpen: boolean; expense: any | null }>({
    isOpen: false,
    expense: null,
  });
  const [isDeleting, setIsDeleting] = useState(false);

  useEffect(() => {
    if (projects.length > 0 && !projectId) {
      setProjectId(projects[0].id);
    }
  }, [projects, projectId]);

  const handleProjectChange = (newId: string) => {
    setProjectId(newId);
  };

  const handleConfirmDelete = async () => {
    if (!deleteConfirm.expense) return;
    setIsDeleting(true);
    try {
      const res = await apiFetch<any>(`/api/expenses/${deleteConfirm.expense.id}`, { method: 'DELETE' });
      if (res.success) {
        await invalidateCache.afterExpenseChange(deleteConfirm.expense.projectId);
        setDeleteConfirm({ isOpen: false, expense: null });
      } else {
        alert(res.message || 'Failed to delete expense entry.');
      }
    } catch (err: any) {
      alert(err.message || 'Failed to delete expense entry.');
    } finally {
      setIsDeleting(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!projectId) {
      setErrorMessage('Please select a construction project site.');
      return;
    }

    setIsSubmitting(true);
    setErrorMessage(null);

    try {
      const res = await apiFetch('/api/expenses', {
        method: 'POST',
        body: JSON.stringify({
          projectId,
          submissionFrequency: frequency,
          frequency,
          category,
          amount: Number(amount) || 0,
          expenseDate,
          paymentMode,
          paidToVendor: vendor,
          invoiceNumber,
          billNumber: invoiceNumber,
          description,
        }),
      });

      if (res.success) {
        setIsSuccess(true);
        setAmount('');
        setVendor('');
        setInvoiceNumber('');
        setDescription('');
        await invalidateCache.afterExpenseChange(projectId);
      } else {
        setErrorMessage(res.message || 'Failed to record site expense.');
      }
    } catch (err: any) {
      setErrorMessage(err.message || 'Error communicating with ERP server.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const projectOptions = projects.map((p) => ({
    value: p.id,
    label: `${p.projectCode} — ${p.projectName}`,
  }));

  const categoryOptions = [
    { value: 'TRANSPORT', label: 'Transport & Freight Charges' },
    { value: 'FUEL', label: 'Fuel (Diesel / Petrol for Machines & Trucks)' },
    { value: 'FOOD', label: 'Food, Refreshments & Worker Tea' },
    { value: 'MISCELLANEOUS', label: 'Miscellaneous Site Petty Expenses' },
    { value: 'MATERIAL', label: 'Material Purchase (Direct/Local)' },
    { value: 'LABOUR', label: 'Labour Overtime & Ad-hoc Wages' },
    { value: 'EQUIPMENT', label: 'Equipment Rental & Tool Servicing' },
    { value: 'UTILITIES', label: 'Site Utilities (Electricity / Water Tanker)' },
    { value: 'OTHER', label: 'Other Construction Operational Expense' },
  ];

  const paymentModeOptions = [
    { value: 'CASH', label: 'Cash (Petty Cash)' },
    { value: 'UPI', label: 'UPI (GPay / PhonePe / Paytm)' },
    { value: 'BANK_TRANSFER', label: 'Direct Bank Transfer (NEFT/IMPS)' },
    { value: 'CHEQUE', label: 'Company Cheque' },
  ];

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <div>
        <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight font-sans">
          Site Expense Submission Form
        </h1>
        <p className="text-xs sm:text-sm text-slate-500">
          Submit daily or weekly site expenditures. You can modify submissions prior to Admin approval.
        </p>
      </div>

      {/* Structured data notice */}
      <AlertBanner
        type="info"
        title="Zero-Media Policy: Structured Text & Numerical Entries Only"
        message="Jothy Builder ERP maintains clean numerical and ledger records. No receipt photos, bills, or document uploads are required or stored."
      />

      {isSuccess && (
        <AlertBanner
          type="success"
          title="Expense Submitted Successfully!"
          message={`Your ${frequency.toLowerCase()} expense has been queued for Admin review. You can edit this entry anytime before it is approved.`}
          onDismiss={() => setIsSuccess(false)}
        />
      )}

      <Card>
        <CardHeader>
          <CardTitle>Field Expense Entry Details</CardTitle>
          <CardDescription>All fields marked with * are required for accounting audit</CardDescription>
        </CardHeader>

        <form onSubmit={handleSubmit}>
          <CardContent className="space-y-4">
            {/* Project Selection */}
            <Select
              label="Select Construction Project Site"
              required
              options={projectOptions}
              value={projectId}
              onChange={(e) => handleProjectChange(e.target.value)}
            />

            {/* Separate Daily vs Weekly Submission Toggle */}
            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-slate-700">
                Submission Frequency *
              </label>
              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => setFrequency('DAILY')}
                  className={`py-2.5 px-3 text-xs font-bold rounded-lg border text-center transition-all flex items-center justify-center gap-2 ${
                    frequency === 'DAILY'
                      ? 'border-[#184E9C] bg-blue-50 text-[#184E9C] ring-2 ring-[#184E9C]/30'
                      : 'border-slate-300 text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <Clock className="w-4 h-4" />
                  Daily Submission
                </button>
                <button
                  type="button"
                  onClick={() => setFrequency('WEEKLY')}
                  className={`py-2.5 px-3 text-xs font-bold rounded-lg border text-center transition-all flex items-center justify-center gap-2 ${
                    frequency === 'WEEKLY'
                      ? 'border-purple-600 bg-purple-50 text-purple-800 ring-2 ring-purple-600/30'
                      : 'border-slate-300 text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <Calendar className="w-4 h-4" />
                  Weekly Consolidated
                </button>
              </div>
            </div>

            {/* Weekly Reporting Period Date Range (if WEEKLY) */}
            {frequency === 'WEEKLY' && (
              <div className="p-3 bg-purple-50/60 rounded-lg border border-purple-200 grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Input
                  label="Reporting Period Start Date *"
                  type="date"
                  required
                  value={reportingStart}
                  onChange={(e) => setReportingStart(e.target.value)}
                />
                <Input
                  label="Reporting Period End Date *"
                  type="date"
                  required
                  value={reportingEnd}
                  onChange={(e) => setReportingEnd(e.target.value)}
                />
              </div>
            )}

            {/* Row: Category & Date */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Select
                label="Expense Category"
                required
                options={categoryOptions}
                value={category}
                onChange={(e) => setCategory(e.target.value)}
              />

              <Input
                label="Expense Incurred Date"
                type="date"
                required
                value={expenseDate}
                onChange={(e) => setExpenseDate(e.target.value)}
              />
            </div>

            {/* Row: Amount & Payment Mode */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Input
                label="Amount Incurred (₹)"
                type="number"
                placeholder="e.g. 3500"
                required
                min="1"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
              />

              <Select
                label="Payment Mode / Source"
                required
                options={paymentModeOptions}
                value={paymentMode}
                onChange={(e) => setPaymentMode(e.target.value)}
              />
            </div>

            {/* Row: Vendor & Invoice Number */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Input
                label="Paid To (Vendor, Person, or Contractor Name)"
                placeholder="e.g. HP Petrol Pump / Site Tea Stall"
                required
                value={vendor}
                onChange={(e) => setVendor(e.target.value)}
              />

              <Input
                label="Bill / Invoice Number (Optional)"
                placeholder="e.g. INV-9821 or Challan No."
                value={invoiceNumber}
                onChange={(e) => setInvoiceNumber(e.target.value)}
              />
            </div>

            {/* Description */}
            <Textarea
              label="Work Purpose & Description *"
              placeholder="State exactly why this expense was incurred and which task it supported..."
              required
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </CardContent>

          <div className="px-6 py-4 bg-slate-50 border-t border-slate-100 rounded-b-lg flex items-center justify-between">
            <span className="text-[11px] text-slate-500">
              * Editable before Admin approval. Locked once approved.
            </span>
            <Button
              type="submit"
              variant="accent"
              size="lg"
              isLoading={isSubmitting}
              leftIcon={<Receipt className="w-4 h-4" />}
            >
              Submit {frequency === 'DAILY' ? 'Daily' : 'Weekly'} Expense
            </Button>
          </div>
        </form>
      </Card>

      {/* Recent Submissions Table with Delete Capability for unapproved entries */}
      {recentExpenses.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-sm font-bold flex items-center gap-2">
              <Receipt className="w-4 h-4 text-indigo-600" />
              Recent Submissions for this Project
            </CardTitle>
            <CardDescription>
              Review your recorded expenses. Unapproved submissions can be deleted if duplicate or entered with errors.
            </CardDescription>
          </CardHeader>
          <CardContent className="p-0 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-500 font-bold uppercase text-[10px] border-b border-slate-200">
                <tr>
                  <th className="py-2.5 px-4">Date</th>
                  <th className="py-2.5 px-4">Category</th>
                  <th className="py-2.5 px-4">Vendor</th>
                  <th className="py-2.5 px-4">Description</th>
                  <th className="py-2.5 px-4 text-right">Amount</th>
                  <th className="py-2.5 px-4 text-center">Status</th>
                  <th className="py-2.5 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {recentExpenses.map((exp: any) => (
                  <tr key={exp.id} className="hover:bg-slate-50/70">
                    <td className="py-2.5 px-4 font-medium text-slate-700">
                      {new Date(exp.expenseDate).toLocaleDateString('en-IN')}
                    </td>
                    <td className="py-2.5 px-4 font-bold text-slate-900">{exp.category}</td>
                    <td className="py-2.5 px-4 text-slate-700">{exp.paidToVendor}</td>
                    <td className="py-2.5 px-4 text-slate-500 max-w-xs truncate">{exp.description}</td>
                    <td className="py-2.5 px-4 text-right font-mono font-bold text-slate-900">
                      {formatIndianCurrency(exp.amount)}
                    </td>
                    <td className="py-2.5 px-4 text-center">
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                          exp.status === 'APPROVED'
                            ? 'bg-emerald-100 text-emerald-800'
                            : exp.status === 'REJECTED'
                            ? 'bg-rose-100 text-rose-800'
                            : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        {exp.status}
                      </span>
                    </td>
                    <td className="py-2.5 px-4 text-right">
                      {exp.status !== 'APPROVED' ? (
                        <button
                          type="button"
                          onClick={() => setDeleteConfirm({ isOpen: true, expense: exp })}
                          className="px-2 py-1 text-rose-600 hover:bg-rose-50 border border-rose-200 rounded text-[10px] font-bold inline-flex items-center gap-1 transition-colors"
                          title="Delete Unapproved Entry"
                        >
                          <Trash2 className="w-3 h-3 text-rose-600" /> Delete
                        </button>
                      ) : (
                        <span className="text-[10px] text-slate-400 font-medium italic">
                          Locked (Approved)
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>
      )}

      {/* Delete Confirmation Dialog */}
      {deleteConfirm.isOpen && deleteConfirm.expense && (
        <ConfirmationDialog
          isOpen={deleteConfirm.isOpen}
          onClose={() => setDeleteConfirm({ isOpen: false, expense: null })}
          onConfirm={handleConfirmDelete}
          title="Delete Expense Submission"
          message={`Are you sure you want to delete this unapproved expense of ${formatIndianCurrency(deleteConfirm.expense.amount)} for "${deleteConfirm.expense.paidToVendor || deleteConfirm.expense.description}"? This action cannot be undone.`}
          confirmText="Yes, Delete Submission"
          cancelText="Cancel"
          variant="danger"
          isLoading={isDeleting}
        />
      )}
    </div>
  );
};

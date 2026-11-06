import React, { useState, useEffect } from 'react';
import { apiFetch } from '../../utils/apiClient';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '../../components/common/Card';
import { Input } from '../../components/common/Input';
import { Select } from '../../components/common/Select';
import { Textarea } from '../../components/common/Textarea';
import { Button } from '../../components/common/Button';
import { AlertBanner } from '../../components/common/AlertBanner';
import { Receipt, CheckCircle2, Clock, Calendar, AlertCircle } from 'lucide-react';

export const DailyExpenseEntryPage: React.FC = () => {
  const [projects, setProjects] = useState<any[]>([]);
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

  useEffect(() => {
    const fetchProjects = async () => {
      try {
        const res = await apiFetch<any>('/api/projects');
        if (res.success && res.data) {
          const list = Array.isArray(res.data) ? res.data : res.data.projects || [];
          setProjects(list);
          if (list.length > 0) {
            setProjectId(list[0].id);
          }
        }
      } catch (err) {
        console.error('Failed to load projects for expense entry:', err);
      }
    };
    fetchProjects();
  }, []);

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
        message="Jyothi Builders ERP maintains clean numerical and ledger records. No receipt photos, bills, or document uploads are required or stored."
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
              onChange={(e) => setProjectId(e.target.value)}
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
    </div>
  );
};

import React, { useEffect, useState } from 'react';
import { Modal } from './Modal';
import { Button } from './Button';
import { AlertCircle, BadgeCheck } from 'lucide-react';
import { formatIndianCurrency } from '../../utils/currencyFormatter';

export const PAYMENT_METHOD_OPTIONS: Array<{ value: string; label: string }> = [
  { value: 'CASH', label: 'Cash' },
  { value: 'UPI', label: 'UPI' },
  { value: 'BANK_TRANSFER', label: 'Bank Transfer' },
  { value: 'CHEQUE', label: 'Cheque' },
  { value: 'NEFT', label: 'NEFT' },
  { value: 'RTGS', label: 'RTGS' },
  { value: 'OTHER', label: 'Other' },
];

export const paymentMethodLabel = (v?: string | null) =>
  PAYMENT_METHOD_OPTIONS.find((o) => o.value === (v || '').toUpperCase())?.label || v || '—';

export interface MarkPaidPayload {
  confirmed: true;
  amountPaid: number;
  paymentDate: string;
  paymentMethod: string;
  referenceNumber: string | null;
  remarks: string | null;
}

export interface MarkPaidSubject {
  /** e.g. "Expense", "Material delivery", "Labour wages" */
  kind: string;
  title: string;
  projectName?: string;
  submittedBy?: string;
  /** Approved amount that is being paid. */
  amount: number;
  approvedBy?: string | null;
}

interface Props {
  isOpen: boolean;
  subject: MarkPaidSubject | null;
  onClose: () => void;
  /** Throw / reject to show the server error and keep the dialog open. */
  onSubmit: (payload: MarkPaidPayload) => Promise<void>;
}

const todayIso = () => new Date().toISOString().slice(0, 10);

/**
 * "Mark as Paid" dialog. Payment confirmation is a separate Admin action from approval: it shows what is being
 * paid, collects the payment details and requires an explicit tick that the money has actually been paid.
 * The backend re-validates everything (amount must equal the approved amount, no future date, only once).
 */
export const MarkPaidModal: React.FC<Props> = ({ isOpen, subject, onClose, onSubmit }) => {
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(todayIso());
  const [method, setMethod] = useState('CASH');
  const [reference, setReference] = useState('');
  const [remarks, setRemarks] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen && subject) {
      setAmount(String(subject.amount));
      setDate(todayIso());
      setMethod('CASH');
      setReference('');
      setRemarks('');
      setConfirmed(false);
      setSubmitting(false);
      setError(null);
    }
  }, [isOpen, subject]);

  if (!subject) return null;

  const amt = Number(amount);
  const amountOk = Number.isFinite(amt) && amt > 0 && Math.abs(amt - subject.amount) < 0.005;
  const dateOk = Boolean(date) && date <= todayIso();
  const canSubmit = amountOk && dateOk && confirmed && !submitting;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;
    setSubmitting(true);
    setError(null);
    try {
      await onSubmit({
        confirmed: true,
        amountPaid: amt,
        paymentDate: date,
        paymentMethod: method,
        referenceNumber: reference.trim() || null,
        remarks: remarks.trim() || null,
      });
    } catch (err: any) {
      setError(err?.message || 'Failed to confirm the payment.');
    } finally {
      setSubmitting(false);
    }
  };

  const input = 'w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-200';

  return (
    <Modal isOpen={isOpen} onClose={() => !submitting && onClose()} title="Confirm Payment — Mark as Paid" maxWidth="lg">
      <form onSubmit={submit} className="space-y-4 text-xs" noValidate>
        <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl space-y-1">
          <div className="text-[10px] font-bold uppercase tracking-wide text-slate-500">{subject.kind} · already approved</div>
          <div className="font-bold text-slate-900 text-sm break-words">{subject.title}</div>
          <div className="text-slate-600 break-words">
            {[subject.projectName, subject.submittedBy && `Submitted by ${subject.submittedBy}`, subject.approvedBy && `Approved by ${subject.approvedBy}`]
              .filter(Boolean)
              .join(' · ')}
          </div>
          <div className="text-slate-900 font-black text-base font-mono">{formatIndianCurrency(subject.amount)}</div>
        </div>

        <p className="text-slate-600">
          Approval and payment are separate steps. Only continue if this amount has <strong>actually been paid</strong> — the
          payment details below are saved permanently and cannot be changed afterwards.
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label htmlFor="mp-amount" className="block font-bold text-slate-700 mb-1">Amount paid (₹) <span className="text-rose-600">*</span></label>
            <input id="mp-amount" type="number" step="0.01" min="0" className={input} value={amount} onChange={(e) => setAmount(e.target.value)} />
            {!amountOk && amount !== '' && (
              <span className="text-rose-600 font-semibold">Must equal the approved amount ({formatIndianCurrency(subject.amount)}).</span>
            )}
          </div>
          <div>
            <label htmlFor="mp-date" className="block font-bold text-slate-700 mb-1">Payment date <span className="text-rose-600">*</span></label>
            <input id="mp-date" type="date" max={todayIso()} className={input} value={date} onChange={(e) => setDate(e.target.value)} />
            {!dateOk && <span className="text-rose-600 font-semibold">Choose a date that is not in the future.</span>}
          </div>
          <div>
            <label htmlFor="mp-method" className="block font-bold text-slate-700 mb-1">Payment method <span className="text-rose-600">*</span></label>
            <select id="mp-method" className={input} value={method} onChange={(e) => setMethod(e.target.value)}>
              {PAYMENT_METHOD_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>{o.label}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="mp-ref" className="block font-bold text-slate-700 mb-1">Transaction / reference no. <span className="text-slate-400 font-normal">(optional)</span></label>
            <input id="mp-ref" type="text" maxLength={500} className={input} value={reference} onChange={(e) => setReference(e.target.value)} placeholder="UTR / cheque no. / receipt no." />
          </div>
        </div>

        <div>
          <label htmlFor="mp-remarks" className="block font-bold text-slate-700 mb-1">Payment remarks <span className="text-slate-400 font-normal">(optional)</span></label>
          <textarea id="mp-remarks" rows={2} maxLength={500} className={input} value={remarks} onChange={(e) => setRemarks(e.target.value)} />
        </div>

        <label className="flex items-start gap-2 p-3 rounded-xl border border-amber-200 bg-amber-50 text-amber-900 cursor-pointer">
          <input type="checkbox" className="mt-0.5" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />
          <span className="font-semibold">
            I confirm that {formatIndianCurrency(subject.amount)} has actually been paid for this {subject.kind.toLowerCase()}.
          </span>
        </label>

        {error && (
          <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-rose-800 flex items-start gap-2" role="alert">
            <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
          <Button type="button" variant="outline" size="sm" onClick={onClose} disabled={submitting}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" size="sm" isLoading={submitting} disabled={!canSubmit} className="bg-emerald-600 hover:bg-emerald-700">
            <BadgeCheck className="w-4 h-4 mr-1.5" /> Confirm Payment
          </Button>
        </div>
      </form>
    </Modal>
  );
};

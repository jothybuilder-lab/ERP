import React, { useEffect, useState } from 'react';
import { Modal } from './Modal';
import { Button } from './Button';
import { AlertCircle } from 'lucide-react';

export interface RejectReasonModalProps {
  isOpen: boolean;
  /** e.g. "Reject Expense Submission" */
  title: string;
  /** Short description of the record being rejected, shown for context. */
  subjectLabel?: string;
  onClose: () => void;
  /** Called with the trimmed, non-empty reason. Throw / reject to show an error and keep the modal open. */
  onSubmit: (reason: string) => Promise<void>;
  /** Wording overrides (defaults describe a rejection). */
  fieldLabel?: string;
  requiredMessage?: string;
  helpText?: string;
  submitLabel?: string;
}

const MAX_LEN = 1000;

/**
 * Mandatory rejection reason dialog used by every Admin rejection workflow.
 * The submit button stays disabled until a non-whitespace reason is entered, and the backend
 * enforces the same rule, so a rejection can never be saved without a reason.
 */
export const RejectReasonModal: React.FC<RejectReasonModalProps> = ({
  isOpen,
  title,
  subjectLabel,
  onClose,
  onSubmit,
  fieldLabel = 'Rejection reason',
  requiredMessage = 'A rejection reason is required so the Site Engineer knows what to correct.',
  helpText = 'Visible to the Site Engineer in My Submissions.',
  submitLabel = 'Reject Submission',
}) => {
  const [reason, setReason] = useState('');
  const [touched, setTouched] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setReason('');
      setTouched(false);
      setServerError(null);
      setSubmitting(false);
    }
  }, [isOpen]);

  const trimmed = reason.trim();
  const validationError = !trimmed
    ? requiredMessage
    : trimmed.length > MAX_LEN
    ? `Please keep the reason under ${MAX_LEN} characters.`
    : null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setTouched(true);
    if (validationError) return;
    setSubmitting(true);
    setServerError(null);
    try {
      await onSubmit(trimmed);
    } catch (err: any) {
      setServerError(err?.message || 'Failed to reject the submission.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={() => !submitting && onClose()} title={title} maxWidth="md">
      <form onSubmit={handleSubmit} className="space-y-4 text-xs" noValidate>
        {subjectLabel && (
          <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl text-slate-700 break-words">{subjectLabel}</div>
        )}
        <div>
          <label htmlFor="reject-reason" className="block text-slate-700 font-bold mb-1">
            {fieldLabel} <span className="text-rose-600">*</span>
          </label>
          <textarea
            id="reject-reason"
            rows={4}
            autoFocus
            maxLength={MAX_LEN + 50}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            onBlur={() => setTouched(true)}
            aria-invalid={Boolean(touched && validationError)}
            aria-describedby="reject-reason-help"
            placeholder="e.g. Bill copy missing — please re-submit with the invoice number and correct amount."
            className={`w-full rounded-xl border px-3 py-2 text-sm focus:outline-none focus:ring-2 ${
              touched && validationError ? 'border-rose-400 focus:ring-rose-200' : 'border-slate-300 focus:ring-indigo-200'
            }`}
          />
          <div id="reject-reason-help" className="flex justify-between mt-1">
            <span className={touched && validationError ? 'text-rose-600 font-semibold' : 'text-slate-500'}>
              {touched && validationError ? validationError : helpText}
            </span>
            <span className="text-slate-400 font-mono">{trimmed.length}/{MAX_LEN}</span>
          </div>
        </div>

        {serverError && (
          <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-rose-800 flex items-start gap-2" role="alert">
            <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5" />
            <span>{serverError}</span>
          </div>
        )}

        <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
          <Button type="button" variant="outline" size="sm" onClick={onClose} disabled={submitting}>
            Cancel
          </Button>
          <Button
            type="submit"
            variant="primary"
            size="sm"
            isLoading={submitting}
            disabled={!trimmed || submitting}
            className="bg-rose-600 hover:bg-rose-700"
          >
            {submitLabel}
          </Button>
        </div>
      </form>
    </Modal>
  );
};

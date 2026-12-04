import React, { useEffect, useState } from 'react';
import { apiFetch } from '../../utils/apiClient';
import { formatIndianCurrency } from '../../utils/currencyFormatter';
import { Modal } from '../common/Modal';
import { Button } from '../common/Button';
import { Input } from '../common/Input';
import { Textarea } from '../common/Textarea';

/** Minimal shape of an Extra Work Package needed to edit it. */
export interface EditablePackage {
  id: string;
  packageCode: string | null;
  packageName: string;
  description: string | null;
  status: string;
  startDate: string | null;
  endDate: string | null;
  quotedValue: number;
  allocatedBudget: number;
}

export interface PackageFormModalProps {
  isOpen: boolean;
  projectId: string;
  projectName?: string;
  /** null = create a new Extra Work Package */
  editing: EditablePackage | null;
  onClose: () => void;
  /** Called with the saved package (API response `data`) after a successful create / update. */
  onSaved: (pkg: any, created: boolean) => void;
}

const toDateInput = (v: string | null) => (v ? new Date(v).toISOString().split('T')[0] : '');

const emptyForm = {
  packageName: '',
  packageCode: '',
  description: '',
  quotationAmount: '',
  allocatedBudget: '',
  status: 'Not Started',
  startDate: '',
  endDate: '',
  reason: '',
};

/**
 * Create / edit an Extra Work Package. A package is an independent financial workspace: its
 * quotation and budget are its own and never change the main project's figures.
 */
export const PackageFormModal: React.FC<PackageFormModalProps> = ({ isOpen, projectId, projectName, editing, onClose, onSaved }) => {
  const [form, setForm] = useState({ ...emptyForm });
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setFormError(null);
    setForm(
      editing
        ? {
            packageName: editing.packageName,
            packageCode: editing.packageCode || '',
            description: editing.description || '',
            quotationAmount: String(editing.quotedValue ?? ''),
            allocatedBudget: String(editing.allocatedBudget ?? ''),
            status: editing.status || 'Not Started',
            startDate: toDateInput(editing.startDate),
            endDate: toDateInput(editing.endDate),
            reason: '',
          }
        : { ...emptyForm }
    );
  }, [isOpen, editing]);

  const financialsChanged =
    Boolean(editing) &&
    (Number(form.quotationAmount) !== Number(editing?.quotedValue) || Number(form.allocatedBudget) !== Number(editing?.allocatedBudget));

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const quoted = Number(form.quotationAmount);
    const allocated = Number(form.allocatedBudget);
    if (form.packageName.trim().length < 3) return setFormError('Package name must be at least 3 characters.');
    if (form.quotationAmount === '' || isNaN(quoted) || quoted < 0) return setFormError('Enter a valid package quotation (₹0 or more).');
    if (form.allocatedBudget === '' || isNaN(allocated) || allocated < 0) return setFormError('Enter a valid allocated budget (₹0 or more).');
    if (form.startDate && form.endDate && form.endDate < form.startDate) return setFormError('Expected completion cannot be before the start date.');

    setSaving(true);
    setFormError(null);
    const payload = {
      packageName: form.packageName.trim(),
      ...(form.packageCode.trim() && { packageCode: form.packageCode.trim() }),
      description: form.description.trim() || null,
      quotationAmount: quoted,
      allocatedBudget: allocated,
      status: form.status,
      startDate: form.startDate || null,
      endDate: form.endDate || null,
      ...(editing && form.reason.trim() && { reason: form.reason.trim() }),
    };
    try {
      const res = editing
        ? await apiFetch<any>(`/api/projects/${projectId}/work-packages/${editing.id}`, { method: 'PATCH', body: JSON.stringify(payload) })
        : await apiFetch<any>(`/api/projects/${projectId}/work-packages`, { method: 'POST', body: JSON.stringify(payload) });
      if (!res.success) {
        setFormError(res.message || 'Failed to save the Extra Work Package.');
        return;
      }
      onSaved(res.data, !editing);
    } catch (err: any) {
      setFormError(err?.message || 'Failed to save the Extra Work Package.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={() => !saving && onClose()} title={editing ? 'Edit Extra Work Package' : 'Add Extra Work Package'} maxWidth="lg">
      <form onSubmit={handleSave} className="space-y-4 text-xs" noValidate>
        <div className="p-3 bg-teal-50 border border-teal-200 rounded-xl text-teal-900 leading-relaxed">
          {editing ? 'Changes apply to this package only.' : `A new independent workspace under ${projectName ? `"${projectName}"` : 'this project'} and the same client.`}{' '}
          Its quotation, budget, expenses and collections are kept separate and are <strong>never added to the main project</strong>.
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="sm:col-span-2">
            <label htmlFor="pkg-name" className="block text-slate-700 font-bold mb-1">Package Name *</label>
            <Input id="pkg-name" value={form.packageName} onChange={(e) => setForm({ ...form, packageName: e.target.value })} placeholder="e.g. Compound Wall" required />
          </div>
          <div>
            <label htmlFor="pkg-code" className="block text-slate-700 font-bold mb-1">Package Code</label>
            <Input id="pkg-code" value={form.packageCode} onChange={(e) => setForm({ ...form, packageCode: e.target.value })} placeholder="Auto (EP-01)" />
          </div>
        </div>
        <div>
          <label htmlFor="pkg-desc" className="block text-slate-700 font-bold mb-1">Description</label>
          <Textarea id="pkg-desc" rows={2} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="Scope of the extra work" />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label htmlFor="pkg-quote" className="block text-slate-700 font-bold mb-1">Package Quotation (₹) *</label>
            <Input id="pkg-quote" type="number" min="0" step="0.01" showWords value={form.quotationAmount} onChange={(e) => setForm({ ...form, quotationAmount: e.target.value })} className="font-mono" />
          </div>
          <div>
            <label htmlFor="pkg-budget" className="block text-slate-700 font-bold mb-1">Allocated Budget (₹) *</label>
            <Input id="pkg-budget" type="number" min="0" step="0.01" showWords value={form.allocatedBudget} onChange={(e) => setForm({ ...form, allocatedBudget: e.target.value })} className="font-mono" />
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label htmlFor="pkg-status" className="block text-slate-700 font-bold mb-1">Status</label>
            <select id="pkg-status" value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })} className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-sm">
              <option value="Not Started">Not Started</option>
              <option value="Ongoing">Ongoing</option>
              <option value="Completed">Completed</option>
            </select>
          </div>
          <div>
            <label htmlFor="pkg-start" className="block text-slate-700 font-bold mb-1">Start Date</label>
            <Input id="pkg-start" type="date" value={form.startDate} onChange={(e) => setForm({ ...form, startDate: e.target.value })} />
          </div>
          <div>
            <label htmlFor="pkg-end" className="block text-slate-700 font-bold mb-1">Expected Completion</label>
            <Input id="pkg-end" type="date" value={form.endDate} onChange={(e) => setForm({ ...form, endDate: e.target.value })} />
          </div>
        </div>
        {editing && financialsChanged && (
          <div>
            <label htmlFor="pkg-reason" className="block text-slate-700 font-bold mb-1">Reason for quotation / budget change</label>
            <Textarea id="pkg-reason" rows={2} maxLength={500} value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} placeholder="Recorded in this package's quotation & budget history" />
          </div>
        )}
        {form.quotationAmount !== '' && form.allocatedBudget !== '' && (
          <p className="text-[11px] text-slate-600">
            Expected profit for this package:{' '}
            <strong className="font-mono">{formatIndianCurrency(Number(form.quotationAmount) - Number(form.allocatedBudget))}</strong>
          </p>
        )}
        {formError && <div className="p-2.5 bg-rose-50 border border-rose-200 rounded-lg text-rose-800 font-semibold" role="alert">{formError}</div>}
        <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
          <Button type="button" variant="outline" size="sm" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button type="submit" variant="primary" size="sm" isLoading={saving} className="bg-indigo-900 hover:bg-indigo-800">
            {editing ? 'Save Changes' : 'Create Extra Work Package'}
          </Button>
        </div>
      </form>
    </Modal>
  );
};

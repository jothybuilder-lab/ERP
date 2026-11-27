import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { apiFetch } from '../../utils/apiClient';
import { invalidateCache } from '../../hooks/useQueries';
import { formatIndianCurrency } from '../../utils/currencyFormatter';
import { Modal } from '../common/Modal';
import { Button } from '../common/Button';
import { Input } from '../common/Input';
import { Textarea } from '../common/Textarea';
import { ConfirmationDialog } from '../common/ConfirmationDialog';
import {
  Layers,
  Plus,
  Pencil,
  Archive,
  RotateCcw,
  Trash2,
  Receipt,
  Package,
  Users,
  FileSpreadsheet,
  AlertTriangle,
} from 'lucide-react';

interface PackageFin {
  id: string;
  packageCode: string | null;
  packageName: string;
  description: string | null;
  status: string;
  isArchived: boolean;
  startDate: string | null;
  endDate: string | null;
  quotedValue: number;
  allocatedBudget: number;
  spend: { materials: number; labour: number; expenses: number; miscellaneous: number; total: number };
  remainingBudget: number;
  budgetUtilizationPercent: number;
  expectedProfit: number;
  linkedQuotationsTotal: number;
  linkedQuotationsCount: number;
}

export interface ExtraPackagesPanelProps {
  projectId: string;
  project: any; // Admin project detail payload
  onViewRecords: (packageId: string, tab: 'expenses' | 'materials' | 'labour') => void;
  onToast: (msg: string) => void;
}

const emptyForm = {
  packageName: '',
  packageCode: '',
  description: '',
  quotationAmount: '',
  allocatedBudget: '',
  status: 'Not Started',
  startDate: '',
  endDate: '',
};

const toDateInput = (v: string | null) => (v ? new Date(v).toISOString().split('T')[0] : '');

const Metric: React.FC<{ label: string; value: string; tone?: string }> = ({ label, value, tone = 'text-slate-900' }) => (
  <div className="p-2.5 bg-slate-50 rounded-xl min-w-0">
    <span className="text-[10px] font-bold text-slate-500 uppercase block leading-tight">{label}</span>
    <strong className={`font-mono block mt-0.5 text-xs sm:text-sm break-words ${tone}`}>{value}</strong>
  </div>
);

export const ExtraPackagesPanel: React.FC<ExtraPackagesPanelProps> = ({ projectId, project, onViewRecords, onToast }) => {
  const navigate = useNavigate();
  const packages: PackageFin[] = project.workPackages || [];
  const [showArchived, setShowArchived] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<PackageFin | null>(null);
  const [form, setForm] = useState({ ...emptyForm });
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirm, setConfirm] = useState<{ type: 'archive' | 'delete'; pkg: PackageFin } | null>(null);
  const [busy, setBusy] = useState(false);

  const visible = packages.filter((p) => showArchived || !p.isArchived);
  const archivedCount = packages.filter((p) => p.isArchived).length;

  const openCreate = () => {
    setEditing(null);
    setForm({ ...emptyForm });
    setFormError(null);
    setFormOpen(true);
  };

  const openEdit = (p: PackageFin) => {
    setEditing(p);
    setForm({
      packageName: p.packageName,
      packageCode: p.packageCode || '',
      description: p.description || '',
      quotationAmount: String(p.quotedValue ?? ''),
      allocatedBudget: String(p.allocatedBudget ?? ''),
      status: p.status || 'Not Started',
      startDate: toDateInput(p.startDate),
      endDate: toDateInput(p.endDate),
    });
    setFormError(null);
    setFormOpen(true);
  };

  const refresh = () => invalidateCache.afterProjectChange(projectId);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const quoted = Number(form.quotationAmount);
    const allocated = Number(form.allocatedBudget);
    if (form.packageName.trim().length < 3) return setFormError('Package name must be at least 3 characters.');
    if (form.quotationAmount === '' || isNaN(quoted) || quoted < 0) return setFormError('Enter a valid quoted budget (₹0 or more).');
    if (form.allocatedBudget === '' || isNaN(allocated) || allocated < 0) return setFormError('Enter a valid allocated budget (₹0 or more).');
    if (form.startDate && form.endDate && form.endDate < form.startDate) return setFormError('End date cannot be before the start date.');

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
    };
    const res = editing
      ? await apiFetch(`/api/projects/${projectId}/work-packages/${editing.id}`, { method: 'PATCH', body: JSON.stringify(payload) })
      : await apiFetch(`/api/projects/${projectId}/work-packages`, { method: 'POST', body: JSON.stringify(payload) });
    setSaving(false);
    if (!res.success) return setFormError(res.message || 'Failed to save Extra Package.');
    setFormOpen(false);
    onToast(editing ? 'Extra Package updated.' : `Extra Package "${payload.packageName}" created.`);
    await refresh();
  };

  const handleRestore = async (p: PackageFin) => {
    const res = await apiFetch(`/api/projects/${projectId}/work-packages/${p.id}/restore`, { method: 'POST' });
    if (!res.success) return alert(res.message || 'Failed to restore package.');
    onToast(`"${p.packageName}" restored.`);
    await refresh();
  };

  const handleConfirm = async () => {
    if (!confirm) return;
    setBusy(true);
    const { type, pkg } = confirm;
    const res =
      type === 'archive'
        ? await apiFetch(`/api/projects/${projectId}/work-packages/${pkg.id}/archive`, { method: 'POST' })
        : await apiFetch(`/api/projects/${projectId}/work-packages/${pkg.id}`, { method: 'DELETE' });
    setBusy(false);
    setConfirm(null);
    if (!res.success) return alert(res.message || `Failed to ${type} package.`);
    onToast(type === 'archive' ? `"${pkg.packageName}" archived. Its history stays in project totals.` : `"${pkg.packageName}" deleted.`);
    await refresh();
  };

  return (
    <div className="space-y-5">
      {/* Consolidated summary: Original + Packages = Total */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-4 sm:p-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
          <div className="min-w-0">
            <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <Layers className="w-4 h-4 text-indigo-700 flex-shrink-0" /> Extra Packages
            </h3>
            <p className="text-xs text-slate-500">
              Additional work packages inside this project, each with its own quote, budget and expenses.
            </p>
          </div>
          <Button variant="primary" size="sm" onClick={openCreate} className="bg-indigo-900 hover:bg-indigo-800 flex-shrink-0">
            <Plus className="w-4 h-4 mr-1.5" /> Create Extra Package
          </Button>
        </div>

        <div className="overflow-x-auto -mx-1 px-1">
          <table className="w-full text-xs min-w-[520px]">
            <thead>
              <tr className="text-slate-500 uppercase text-[10px] font-extrabold tracking-wider border-b border-slate-200">
                <th className="text-left py-2">Scope</th>
                <th className="text-right py-2">Quoted Value</th>
                <th className="text-right py-2">Allocated Budget</th>
                <th className="text-right py-2">Actual Expenses</th>
                <th className="text-right py-2">Expected Profit</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 font-mono">
              <tr>
                <td className="py-2 font-sans font-semibold text-slate-700">Original Project</td>
                <td className="py-2 text-right">{formatIndianCurrency(project.originalQuotedValue || 0)}</td>
                <td className="py-2 text-right">{formatIndianCurrency(project.originalAllocatedBudget || 0)}</td>
                <td className="py-2 text-right">{formatIndianCurrency(project.originalSpend?.total || 0)}</td>
                <td className="py-2 text-right">{formatIndianCurrency((project.originalQuotedValue || 0) - (project.originalAllocatedBudget || 0))}</td>
              </tr>
              {packages.map((p) => (
                <tr key={p.id} className={p.isArchived ? 'text-slate-400' : ''}>
                  <td className="py-2 font-sans font-semibold text-slate-700 break-words">
                    {p.packageName}
                    {p.isArchived && <span className="ml-1.5 text-[10px] font-bold text-slate-500">(archived)</span>}
                  </td>
                  <td className="py-2 text-right">{formatIndianCurrency(p.quotedValue)}</td>
                  <td className="py-2 text-right">{formatIndianCurrency(p.allocatedBudget)}</td>
                  <td className="py-2 text-right">{formatIndianCurrency(p.spend.total)}</td>
                  <td className={`py-2 text-right ${p.expectedProfit < 0 ? 'text-rose-600' : ''}`}>{formatIndianCurrency(p.expectedProfit)}</td>
                </tr>
              ))}
              <tr className="font-bold text-slate-900 border-t-2 border-slate-300">
                <td className="py-2 font-sans">Consolidated Total</td>
                <td className="py-2 text-right">{formatIndianCurrency(project.totalQuotedValue || 0)}</td>
                <td className="py-2 text-right">{formatIndianCurrency(project.allocatedBudget || 0)}</td>
                <td className="py-2 text-right">{formatIndianCurrency(project.actualExpenditure || 0)}</td>
                <td className={`py-2 text-right ${(project.expectedProfit || 0) < 0 ? 'text-rose-600' : 'text-emerald-700'}`}>
                  {formatIndianCurrency(project.expectedProfit || 0)}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <p className="text-[11px] text-slate-500 mt-2">
          Expected Profit = Quoted Value − Allocated Budget. Archived packages remain in the totals so historical spend is never lost.
        </p>
      </div>

      {archivedCount > 0 && (
        <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-600 cursor-pointer">
          <input type="checkbox" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} />
          Show archived packages ({archivedCount})
        </label>
      )}

      {visible.length === 0 ? (
        <div className="bg-white p-10 text-center rounded-2xl border border-dashed border-slate-300 text-slate-500">
          <Layers className="w-10 h-10 mx-auto mb-2 text-slate-300" />
          <p className="text-sm font-semibold text-slate-700">No Extra Packages yet</p>
          <p className="text-xs mt-1">Create a package for additional work such as a swimming pool or garden development.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {visible.map((p) => {
            const over = p.remainingBudget < 0;
            const util = Math.min(100, p.budgetUtilizationPercent || 0);
            return (
              <div key={p.id} className={`bg-white rounded-2xl border p-4 sm:p-5 shadow-xs space-y-4 min-w-0 ${p.isArchived ? 'border-slate-200 opacity-80' : 'border-slate-200'}`}>
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {p.packageCode && (
                        <span className="font-mono text-[10px] font-bold text-slate-500 bg-slate-100 px-2 py-0.5 rounded">{p.packageCode}</span>
                      )}
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-50 text-indigo-800 border border-indigo-200">{p.status}</span>
                      {p.isArchived && <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-200 text-slate-700">Archived</span>}
                    </div>
                    <h4 className="text-sm font-bold text-slate-900 mt-1 break-words">{p.packageName}</h4>
                    {p.description && <p className="text-xs text-slate-500 mt-0.5 break-words">{p.description}</p>}
                    {p.startDate && (
                      <p className="text-[11px] text-slate-400 mt-0.5">
                        Start {new Date(p.startDate).toLocaleDateString('en-IN')}
                        {p.endDate ? ` — End ${new Date(p.endDate).toLocaleDateString('en-IN')}` : ''}
                      </p>
                    )}
                  </div>
                  <div className="flex items-center gap-1 flex-shrink-0">
                    {!p.isArchived ? (
                      <>
                        <button onClick={() => openEdit(p)} className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-600" title="Edit package" aria-label={`Edit ${p.packageName}`}>
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button onClick={() => setConfirm({ type: 'archive', pkg: p })} className="p-1.5 rounded-lg hover:bg-amber-50 text-amber-700" title="Archive package" aria-label={`Archive ${p.packageName}`}>
                          <Archive className="w-3.5 h-3.5" />
                        </button>
                      </>
                    ) : (
                      <button onClick={() => handleRestore(p)} className="p-1.5 rounded-lg hover:bg-emerald-50 text-emerald-700" title="Restore package" aria-label={`Restore ${p.packageName}`}>
                        <RotateCcw className="w-3.5 h-3.5" />
                      </button>
                    )}
                    <button onClick={() => setConfirm({ type: 'delete', pkg: p })} className="p-1.5 rounded-lg hover:bg-rose-50 text-rose-600" title="Delete package (only if it has no records)" aria-label={`Delete ${p.packageName}`}>
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  <Metric label="Quoted Budget" value={formatIndianCurrency(p.quotedValue)} />
                  <Metric label="Allocated Budget" value={formatIndianCurrency(p.allocatedBudget)} />
                  <Metric label="Expected Profit" value={formatIndianCurrency(p.expectedProfit)} tone={p.expectedProfit < 0 ? 'text-rose-600' : 'text-emerald-700'} />
                  <Metric label="Material Expenses" value={formatIndianCurrency(p.spend.materials)} />
                  <Metric label="Labour Expenses" value={formatIndianCurrency(p.spend.labour)} />
                  <Metric label="Other Expenses" value={formatIndianCurrency(p.spend.expenses + p.spend.miscellaneous)} />
                  <Metric label="Total Expenses" value={formatIndianCurrency(p.spend.total)} />
                  <Metric label="Remaining Budget" value={formatIndianCurrency(p.remainingBudget)} tone={over ? 'text-rose-600' : 'text-emerald-700'} />
                  <Metric label="Budget Utilization" value={`${p.budgetUtilizationPercent}%`} tone={over ? 'text-rose-600' : 'text-slate-900'} />
                </div>

                <div className="w-full bg-slate-100 h-2 rounded-full overflow-hidden" role="progressbar" aria-valuenow={p.budgetUtilizationPercent} aria-valuemin={0} aria-valuemax={100} aria-label="Budget utilization">
                  <div className={`h-full ${over ? 'bg-rose-500' : util >= 85 ? 'bg-amber-500' : 'bg-indigo-600'}`} style={{ width: `${util}%` }} />
                </div>
                {over && (
                  <p className="text-[11px] font-semibold text-rose-700 flex items-center gap-1">
                    <AlertTriangle className="w-3.5 h-3.5" /> Over budget by {formatIndianCurrency(Math.abs(p.remainingBudget))}
                  </p>
                )}

                <div className="text-[11px] text-slate-500 flex items-start gap-1.5">
                  <FileSpreadsheet className="w-3.5 h-3.5 flex-shrink-0 mt-px" />
                  <span>
                    {p.linkedQuotationsCount > 0
                      ? `${p.linkedQuotationsCount} accepted quotation(s) linked · ${formatIndianCurrency(p.linkedQuotationsTotal)}`
                      : 'No quotation linked yet.'}
                    {p.linkedQuotationsCount > 0 && Math.abs(p.linkedQuotationsTotal - p.quotedValue) > 0.5 && (
                      <span className="block text-amber-700 font-semibold">Linked quotation total differs from the package's quoted budget.</span>
                    )}
                  </span>
                </div>

                <div className="flex flex-wrap gap-1.5 pt-2 border-t border-slate-100">
                  <button onClick={() => onViewRecords(p.id, 'expenses')} className="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-slate-100 hover:bg-slate-200 text-slate-700 inline-flex items-center gap-1">
                    <Receipt className="w-3 h-3" /> Expenses
                  </button>
                  <button onClick={() => onViewRecords(p.id, 'materials')} className="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-slate-100 hover:bg-slate-200 text-slate-700 inline-flex items-center gap-1">
                    <Package className="w-3 h-3" /> Materials
                  </button>
                  <button onClick={() => onViewRecords(p.id, 'labour')} className="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-slate-100 hover:bg-slate-200 text-slate-700 inline-flex items-center gap-1">
                    <Users className="w-3 h-3" /> Labour
                  </button>
                  {!p.isArchived && (
                    <button
                      onClick={() => navigate(`/quotations?projectId=${projectId}&workPackageId=${p.id}`)}
                      className="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-indigo-50 hover:bg-indigo-100 text-indigo-900 border border-indigo-200 inline-flex items-center gap-1"
                    >
                      <FileSpreadsheet className="w-3 h-3" /> Create Quotation
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Create / Edit modal */}
      <Modal isOpen={formOpen} onClose={() => !saving && setFormOpen(false)} title={editing ? 'Edit Extra Package' : 'Create Extra Package'} maxWidth="lg">
        <form onSubmit={handleSave} className="space-y-4 text-xs" noValidate>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-slate-700 font-bold mb-1">Package Name *</label>
              <Input value={form.packageName} onChange={(e) => setForm({ ...form, packageName: e.target.value })} placeholder="e.g. Swimming Pool" required />
            </div>
            <div>
              <label className="block text-slate-700 font-bold mb-1">Package Code</label>
              <Input value={form.packageCode} onChange={(e) => setForm({ ...form, packageCode: e.target.value })} placeholder="Auto (EP-01)" />
            </div>
          </div>
          <div>
            <label className="block text-slate-700 font-bold mb-1">Description</label>
            <Textarea rows={2} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="Scope of the additional work" />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-slate-700 font-bold mb-1">Quoted Budget (₹) *</label>
              <Input type="number" min="0" step="0.01" showWords value={form.quotationAmount} onChange={(e) => setForm({ ...form, quotationAmount: e.target.value })} className="font-mono" />
            </div>
            <div>
              <label className="block text-slate-700 font-bold mb-1">Allocated Budget (₹) *</label>
              <Input type="number" min="0" step="0.01" showWords value={form.allocatedBudget} onChange={(e) => setForm({ ...form, allocatedBudget: e.target.value })} className="font-mono" />
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-slate-700 font-bold mb-1">Status</label>
              <select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })} className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-sm">
                <option value="Not Started">Not Started</option>
                <option value="Ongoing">Ongoing</option>
                <option value="Completed">Completed</option>
              </select>
            </div>
            <div>
              <label className="block text-slate-700 font-bold mb-1">Start Date</label>
              <Input type="date" value={form.startDate} onChange={(e) => setForm({ ...form, startDate: e.target.value })} />
            </div>
            <div>
              <label className="block text-slate-700 font-bold mb-1">End Date</label>
              <Input type="date" value={form.endDate} onChange={(e) => setForm({ ...form, endDate: e.target.value })} />
            </div>
          </div>
          {form.quotationAmount !== '' && form.allocatedBudget !== '' && (
            <p className="text-[11px] text-slate-600">
              Expected profit for this package:{' '}
              <strong className="font-mono">{formatIndianCurrency(Number(form.quotationAmount) - Number(form.allocatedBudget))}</strong>
            </p>
          )}
          {formError && <div className="p-2.5 bg-rose-50 border border-rose-200 rounded-lg text-rose-800 font-semibold" role="alert">{formError}</div>}
          <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
            <Button type="button" variant="outline" size="sm" onClick={() => setFormOpen(false)} disabled={saving}>Cancel</Button>
            <Button type="submit" variant="primary" size="sm" isLoading={saving} className="bg-indigo-900 hover:bg-indigo-800">
              {editing ? 'Save Changes' : 'Create Package'}
            </Button>
          </div>
        </form>
      </Modal>

      {confirm && (
        <ConfirmationDialog
          isOpen={Boolean(confirm)}
          onClose={() => !busy && setConfirm(null)}
          onConfirm={handleConfirm}
          isLoading={busy}
          title={confirm.type === 'archive' ? 'Archive Extra Package' : 'Delete Extra Package'}
          message={
            confirm.type === 'archive'
              ? `Archive "${confirm.pkg.packageName}"? It becomes read-only and no new records can be added, but all of its expenses and budgets stay in the project's financial history and totals. You can restore it later.`
              : `Delete "${confirm.pkg.packageName}"? This is only possible when the package has no expenses, materials, labour records or quotations; otherwise archive it instead. This cannot be undone.`
          }
          confirmText={confirm.type === 'archive' ? 'Yes, Archive' : 'Yes, Delete'}
          variant={confirm.type === 'archive' ? 'warning' : 'danger'}
        />
      )}
    </div>
  );
};

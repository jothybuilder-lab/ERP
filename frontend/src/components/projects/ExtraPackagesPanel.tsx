import React, { useState } from 'react';
import { apiFetch } from '../../utils/apiClient';
import { invalidateCache } from '../../hooks/useQueries';
import { formatIndianCurrency } from '../../utils/currencyFormatter';
import { Button } from '../common/Button';
import { ConfirmationDialog } from '../common/ConfirmationDialog';
import { PackageFormModal, EditablePackage } from './PackageFormModal';
import { Layers, Plus, Pencil, Archive, RotateCcw, Trash2, FileSpreadsheet, AlertTriangle, ArrowRight } from 'lucide-react';

export interface PackageFin extends EditablePackage {
  isArchived: boolean;
  spend: { materials: number; labour: number; expenses: number; miscellaneous: number; total: number };
  actualExpenditure: number;
  remainingBudgetSigned: number;
  budgetUtilizationPercent: number;
  expectedProfit: number;
  clientPaymentsReceived: number;
  outstandingReceivable: number;
  linkedQuotationsTotal: number;
  linkedQuotationsCount: number;
}

export interface ExtraPackagesPanelProps {
  projectId: string;
  project: any; // Admin project detail payload
  /** Opens the package's dedicated workspace. */
  onOpenWorkspace: (packageId: string) => void;
  onCreateQuotation?: (packageId: string) => void;
  onToast: (msg: string) => void;
}

/**
 * Archive / restore / delete flow for an Extra Work Package, with a confirmation step before the
 * destructive actions. Shared by the "All Extra Work" list and the package's own Overview.
 */
export function usePackageLifecycle(projectId: string, onToast: (msg: string) => void, onDeleted?: (pkgId: string) => void) {
  const [confirm, setConfirm] = useState<{ type: 'archive' | 'delete'; pkg: { id: string; packageName: string } } | null>(null);
  const [busy, setBusy] = useState(false);

  const restore = async (pkg: { id: string; packageName: string }) => {
    const res = await apiFetch<any>(`/api/projects/${projectId}/work-packages/${pkg.id}/restore`, { method: 'POST' });
    if (!res.success) return alert(res.message || 'Failed to restore the package.');
    onToast(`"${pkg.packageName}" restored.`);
    await invalidateCache.afterProjectChange(projectId);
  };

  const run = async () => {
    if (!confirm) return;
    setBusy(true);
    const { type, pkg } = confirm;
    try {
      const res =
        type === 'archive'
          ? await apiFetch<any>(`/api/projects/${projectId}/work-packages/${pkg.id}/archive`, { method: 'POST' })
          : await apiFetch<any>(`/api/projects/${projectId}/work-packages/${pkg.id}`, { method: 'DELETE' });
      if (!res.success) return alert(res.message || `Failed to ${type} the package.`);
      onToast(type === 'archive' ? `"${pkg.packageName}" archived. Its records stay inside the package.` : `"${pkg.packageName}" deleted.`);
      if (type === 'delete') onDeleted?.(pkg.id);
      await invalidateCache.afterProjectChange(projectId);
    } finally {
      setBusy(false);
      setConfirm(null);
    }
  };

  const dialog = confirm ? (
    <ConfirmationDialog
      isOpen
      onClose={() => !busy && setConfirm(null)}
      onConfirm={run}
      isLoading={busy}
      title={confirm.type === 'archive' ? 'Archive Extra Work Package' : 'Delete Extra Work Package'}
      message={
        confirm.type === 'archive'
          ? `Archive "${confirm.pkg.packageName}"? It becomes read-only and no new records can be added. All of its records and figures are preserved inside the package (never moved into the main project). You can restore it later.`
          : `Delete "${confirm.pkg.packageName}"? This is only possible when the package has no expenses, materials, labour, payments, progress updates or quotations; otherwise archive it instead. This cannot be undone.`
      }
      confirmText={confirm.type === 'archive' ? 'Yes, Archive' : 'Yes, Delete'}
      variant={confirm.type === 'archive' ? 'warning' : 'danger'}
    />
  ) : null;

  return {
    requestArchive: (pkg: { id: string; packageName: string }) => setConfirm({ type: 'archive', pkg }),
    requestDelete: (pkg: { id: string; packageName: string }) => setConfirm({ type: 'delete', pkg }),
    restore,
    dialog,
  };
}

const Metric: React.FC<{ label: string; value: string; tone?: string }> = ({ label, value, tone = 'text-slate-900' }) => (
  <div className="p-2.5 bg-slate-50 rounded-xl min-w-0">
    <span className="text-[10px] font-bold text-slate-500 uppercase block leading-tight">{label}</span>
    <strong className={`font-mono block mt-0.5 text-xs sm:text-sm break-words ${tone}`}>{value}</strong>
  </div>
);

/** "All Extra Work" list (Admin, main workspace): every package with its OWN figures. Nothing is totalled. */
export const ExtraPackagesPanel: React.FC<ExtraPackagesPanelProps> = ({ projectId, project, onOpenWorkspace, onCreateQuotation, onToast }) => {
  const packages: PackageFin[] = project.workPackages || [];
  const main = project.workspaces?.main;
  const [showArchived, setShowArchived] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<PackageFin | null>(null);
  const lifecycle = usePackageLifecycle(projectId, onToast);

  const visible = packages.filter((p) => showArchived || !p.isArchived);
  const archivedCount = packages.filter((p) => p.isArchived).length;

  return (
    <div className="space-y-5">
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-4 sm:p-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
          <div className="min-w-0">
            <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <Layers className="w-4 h-4 text-teal-700 flex-shrink-0" /> All Extra Work Packages
            </h3>
            <p className="text-xs text-slate-500">
              Each package is an independent workspace with its own quotation, budget, records and profitability.
              Figures are shown side by side and are <strong>never added together</strong>.
            </p>
          </div>
          <Button variant="primary" size="sm" onClick={() => { setEditing(null); setFormOpen(true); }} className="bg-indigo-900 hover:bg-indigo-800 flex-shrink-0">
            <Plus className="w-4 h-4 mr-1.5" /> Add Extra Work
          </Button>
        </div>

        <div className="overflow-x-auto -mx-1 px-1">
          <table className="w-full text-xs min-w-[620px]">
            <caption className="sr-only">Independent workspace figures (not totalled)</caption>
            <thead>
              <tr className="text-slate-500 uppercase text-[10px] font-extrabold tracking-wider border-b border-slate-200">
                <th className="text-left py-2">Workspace</th>
                <th className="text-right py-2">Quotation</th>
                <th className="text-right py-2">Allocated Budget</th>
                <th className="text-right py-2">Expenditure</th>
                <th className="text-right py-2">Collected</th>
                <th className="text-right py-2">Expected Profit</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 font-mono">
              {main && (
                <tr className="bg-indigo-50/40">
                  <td className="py-2 font-sans font-bold text-indigo-900">Main Project</td>
                  <td className="py-2 text-right">{formatIndianCurrency(main.quotedValue)}</td>
                  <td className="py-2 text-right">{formatIndianCurrency(main.allocatedBudget)}</td>
                  <td className="py-2 text-right">{formatIndianCurrency(main.actualExpenditure)}</td>
                  <td className="py-2 text-right">{formatIndianCurrency(main.clientPaymentsReceived)}</td>
                  <td className={`py-2 text-right ${main.expectedProfit < 0 ? 'text-rose-600' : ''}`}>{formatIndianCurrency(main.expectedProfit)}</td>
                </tr>
              )}
              {packages.map((p) => (
                <tr key={p.id} className={p.isArchived ? 'text-slate-400' : ''}>
                  <td className="py-2 font-sans font-semibold text-slate-700 break-words">
                    <button type="button" onClick={() => onOpenWorkspace(p.id)} className="text-left hover:underline text-teal-800">
                      {p.packageCode ? `${p.packageCode} · ` : ''}{p.packageName}
                    </button>
                    {p.isArchived && <span className="ml-1.5 text-[10px] font-bold text-slate-500">(archived)</span>}
                  </td>
                  <td className="py-2 text-right">{formatIndianCurrency(p.quotedValue)}</td>
                  <td className="py-2 text-right">{formatIndianCurrency(p.allocatedBudget)}</td>
                  <td className="py-2 text-right">{formatIndianCurrency(p.actualExpenditure)}</td>
                  <td className="py-2 text-right">{formatIndianCurrency(p.clientPaymentsReceived)}</td>
                  <td className={`py-2 text-right ${p.expectedProfit < 0 ? 'text-rose-600' : ''}`}>{formatIndianCurrency(p.expectedProfit)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-[11px] text-slate-500 mt-2">
          Expected Profit = Quotation − Allocated Budget, per workspace. There is intentionally no combined total.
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
          <p className="text-sm font-semibold text-slate-700">No Extra Work Packages yet</p>
          <p className="text-xs mt-1">Add a package for additional work such as a compound wall or a swimming pool.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {visible.map((p) => {
            const over = p.remainingBudgetSigned < 0;
            const util = Math.min(100, p.budgetUtilizationPercent || 0);
            return (
              <div key={p.id} className={`bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 shadow-xs space-y-4 min-w-0 ${p.isArchived ? 'opacity-80' : ''}`}>
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {p.packageCode && <span className="font-mono text-[10px] font-bold text-slate-500 bg-slate-100 px-2 py-0.5 rounded">{p.packageCode}</span>}
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-teal-50 text-teal-800 border border-teal-200">{p.status}</span>
                      {p.isArchived && <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-200 text-slate-700">Archived</span>}
                    </div>
                    <h4 className="text-sm font-bold text-slate-900 mt-1 break-words">{p.packageName}</h4>
                    {p.description && <p className="text-xs text-slate-500 mt-0.5 break-words">{p.description}</p>}
                  </div>
                  <div className="flex items-center gap-1 flex-shrink-0">
                    {!p.isArchived ? (
                      <>
                        <button onClick={() => { setEditing(p); setFormOpen(true); }} className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-600" title="Edit package" aria-label={`Edit ${p.packageName}`}>
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button onClick={() => lifecycle.requestArchive(p)} className="p-1.5 rounded-lg hover:bg-amber-50 text-amber-700" title="Archive package" aria-label={`Archive ${p.packageName}`}>
                          <Archive className="w-3.5 h-3.5" />
                        </button>
                      </>
                    ) : (
                      <button onClick={() => lifecycle.restore(p)} className="p-1.5 rounded-lg hover:bg-emerald-50 text-emerald-700" title="Restore package" aria-label={`Restore ${p.packageName}`}>
                        <RotateCcw className="w-3.5 h-3.5" />
                      </button>
                    )}
                    <button onClick={() => lifecycle.requestDelete(p)} className="p-1.5 rounded-lg hover:bg-rose-50 text-rose-600" title="Delete package (only if it has no records)" aria-label={`Delete ${p.packageName}`}>
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  <Metric label="Quotation" value={formatIndianCurrency(p.quotedValue)} />
                  <Metric label="Allocated Budget" value={formatIndianCurrency(p.allocatedBudget)} />
                  <Metric label="Expenditure" value={formatIndianCurrency(p.actualExpenditure)} />
                  <Metric label="Remaining Budget" value={formatIndianCurrency(p.remainingBudgetSigned)} tone={over ? 'text-rose-600' : 'text-emerald-700'} />
                  <Metric label="Collected" value={formatIndianCurrency(p.clientPaymentsReceived)} />
                  <Metric label="Expected Profit" value={formatIndianCurrency(p.expectedProfit)} tone={p.expectedProfit < 0 ? 'text-rose-600' : 'text-emerald-700'} />
                </div>

                <div className="w-full bg-slate-100 h-2 rounded-full overflow-hidden" role="progressbar" aria-valuenow={p.budgetUtilizationPercent} aria-valuemin={0} aria-valuemax={100} aria-label={`${p.packageName} budget utilization`}>
                  <div className={`h-full ${over ? 'bg-rose-500' : util >= 85 ? 'bg-amber-500' : 'bg-teal-600'}`} style={{ width: `${util}%` }} />
                </div>
                {over && (
                  <p className="text-[11px] font-semibold text-rose-700 flex items-center gap-1">
                    <AlertTriangle className="w-3.5 h-3.5" /> Over its own budget by {formatIndianCurrency(Math.abs(p.remainingBudgetSigned))}
                  </p>
                )}

                <div className="text-[11px] text-slate-500 flex items-start gap-1.5">
                  <FileSpreadsheet className="w-3.5 h-3.5 flex-shrink-0 mt-px" />
                  <span>
                    {p.linkedQuotationsCount > 0
                      ? `${p.linkedQuotationsCount} accepted quotation document(s) · ${formatIndianCurrency(p.linkedQuotationsTotal)}`
                      : 'No quotation document yet.'}
                    {p.linkedQuotationsCount > 0 && Math.abs(p.linkedQuotationsTotal - p.quotedValue) > 0.5 && (
                      <span className="block text-amber-700 font-semibold">Quotation documents differ from the package quotation value.</span>
                    )}
                  </span>
                </div>

                <div className="flex flex-wrap gap-1.5 pt-2 border-t border-slate-100">
                  <button onClick={() => onOpenWorkspace(p.id)} className="px-3 py-1.5 rounded-lg text-[11px] font-bold bg-teal-700 hover:bg-teal-800 text-white inline-flex items-center gap-1">
                    Open Workspace <ArrowRight className="w-3 h-3" />
                  </button>
                  {!p.isArchived && onCreateQuotation && (
                    <button onClick={() => onCreateQuotation(p.id)} className="px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-indigo-50 hover:bg-indigo-100 text-indigo-900 border border-indigo-200 inline-flex items-center gap-1">
                      <FileSpreadsheet className="w-3 h-3" /> Create Quotation
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <PackageFormModal
        isOpen={formOpen}
        projectId={projectId}
        projectName={project.projectName}
        editing={editing}
        onClose={() => setFormOpen(false)}
        onSaved={async (saved, created) => {
          setFormOpen(false);
          onToast(created ? `Extra Work Package "${saved?.packageName}" created.` : 'Extra Work Package updated.');
          await invalidateCache.afterProjectChange(projectId);
        }}
      />
      {lifecycle.dialog}
    </div>
  );
};

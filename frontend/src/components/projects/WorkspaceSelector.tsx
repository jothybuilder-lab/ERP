import React from 'react';
import { Building2, Layers, Plus, Archive } from 'lucide-react';

export interface WorkspaceOption {
  id: string;
  packageCode?: string | null;
  packageName: string;
  status?: string;
  isArchived?: boolean;
}

export interface WorkspaceSelectorProps {
  /** null = Main Project */
  selectedId: string | null;
  packages: WorkspaceOption[];
  onSelect: (workPackageId: string | null) => void;
  /** Shown only when provided (Admin). */
  onAddExtraWork?: () => void;
}

/** Number of package pills shown before the selector also offers a "jump to" dropdown. */
const DROPDOWN_THRESHOLD = 5;

const pillLabel = (p: WorkspaceOption) => (p.packageCode ? `${p.packageCode} · ${p.packageName}` : p.packageName);

/**
 * Workspace switcher at the top of a project: [Main Project] [Extra Work 1] [Extra Work 2] … [+ Add Extra Work].
 * Packages are rendered in a horizontally scrollable row so any number of them fits without crowding;
 * from DROPDOWN_THRESHOLD packages on (or when some are archived) a dropdown lists every workspace too.
 */
export const WorkspaceSelector: React.FC<WorkspaceSelectorProps> = ({ selectedId, packages, onSelect, onAddExtraWork }) => {
  const active = packages.filter((p) => !p.isArchived);
  const archived = packages.filter((p) => p.isArchived);
  // A selected archived package still gets a pill so the current workspace is always visible.
  const pills = selectedId && archived.some((p) => p.id === selectedId) ? [...active, ...archived.filter((p) => p.id === selectedId)] : active;
  const showDropdown = packages.length >= DROPDOWN_THRESHOLD || archived.length > 0;

  const base = 'flex-shrink-0 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold border transition-colors max-w-[240px]';
  return (
    <nav aria-label="Project workspace" className="bg-white rounded-2xl border border-slate-200 shadow-xs p-2 flex flex-col lg:flex-row lg:items-center gap-2">
      <span className="text-[10px] font-extrabold text-slate-500 uppercase tracking-wider px-1.5 flex-shrink-0">Workspace</span>
      <div className="flex items-center gap-1.5 overflow-x-auto min-w-0 flex-1 pb-0.5 [scrollbar-width:thin]" role="tablist" aria-label="Main project and Extra Work Packages">
        <button
          type="button"
          role="tab"
          aria-selected={selectedId === null}
          onClick={() => onSelect(null)}
          className={`${base} ${selectedId === null ? 'bg-indigo-900 text-white border-indigo-900 shadow-sm' : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'}`}
        >
          <Building2 className="w-3.5 h-3.5 flex-shrink-0" /> Main Project
        </button>
        {pills.map((p) => {
          const isSel = selectedId === p.id;
          return (
            <button
              key={p.id}
              type="button"
              role="tab"
              aria-selected={isSel}
              onClick={() => onSelect(p.id)}
              title={`${pillLabel(p)}${p.isArchived ? ' (archived)' : ''}`}
              className={`${base} ${isSel ? 'bg-teal-700 text-white border-teal-700 shadow-sm' : 'bg-white text-slate-700 border-slate-200 hover:bg-teal-50 hover:border-teal-200'}`}
            >
              {p.isArchived ? <Archive className="w-3.5 h-3.5 flex-shrink-0" /> : <Layers className="w-3.5 h-3.5 flex-shrink-0" />}
              <span className="truncate">{pillLabel(p)}</span>
            </button>
          );
        })}
        {onAddExtraWork && (
          <button
            type="button"
            onClick={onAddExtraWork}
            className={`${base} border-dashed border-teal-300 text-teal-800 bg-teal-50/60 hover:bg-teal-50`}
          >
            <Plus className="w-3.5 h-3.5 flex-shrink-0" /> Add Extra Work
          </button>
        )}
      </div>
      {showDropdown && (
        <label className="flex items-center gap-1.5 flex-shrink-0">
          <span className="sr-only">Jump to workspace</span>
          <select
            value={selectedId || ''}
            onChange={(e) => onSelect(e.target.value || null)}
            className="text-xs font-semibold border border-slate-200 rounded-xl px-2.5 py-2 bg-white max-w-[260px]"
          >
            <option value="">Main Project</option>
            {active.length > 0 && (
              <optgroup label={`Extra Work Packages (${active.length})`}>
                {active.map((p) => (
                  <option key={p.id} value={p.id}>{pillLabel(p)}</option>
                ))}
              </optgroup>
            )}
            {archived.length > 0 && (
              <optgroup label={`Archived (${archived.length})`}>
                {archived.map((p) => (
                  <option key={p.id} value={p.id}>{pillLabel(p)} (archived)</option>
                ))}
              </optgroup>
            )}
          </select>
        </label>
      )}
    </nav>
  );
};

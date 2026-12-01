import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  Building2,
  CalendarDays,
  Download,
  FileSignature,
  Hash,
  Layers,
  Loader2,
  MapPin,
  Phone,
  Plus,
  Trash2,
  User,
  X,
} from 'lucide-react';
import { apiFetch } from '../../utils/apiClient';
import { amountToEnglishWords } from '../../utils/numberToWords';
import { COMPANY_PROFILE } from '../../config/company';

/**
 * Work Package & Additional Scope Quotation workspace (Admin only).
 *
 * Builds an additional-work quotation for a project (optionally linked to an
 * Extra Package), POSTs it to /api/quotations and immediately downloads the
 * generated PDF. Every line item is a lump-sum (LS × 1) entry, matching what
 * the backend and PDF renderer expect for `-ADD-` quotations.
 */

const DEFAULT_GST_RATE = 18;

type LineItem = { id: string; category: string; description: string; price: string };

const DEFAULT_ITEMS = (): LineItem[] => [
  { id: '1', category: 'Additional Ground Floor Work', description: 'Additional Ground Floor Work', price: '' },
];

const newItemId = () => `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

/** Same 2-decimal rounding the backend applies, so the screen matches the PDF. */
const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/** Full INR figure with Indian grouping and fixed 2 decimals, e.g. ₹1,50,000.00. */
const formatInr = (n: number) => {
  const value = Number.isFinite(n) ? n : 0;
  const formatted = Math.abs(value).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return `${value < 0 ? '-' : ''}₹${formatted}`;
};

const generateQuotationNumber = (projectCode: string) =>
  `QUO-${projectCode}-ADD-${Date.now().toString().slice(-4)}`;

export interface WorkPackageQuotationModalProps {
  isOpen: boolean;
  onClose: () => void;
  projectId: string;
  project: any;
  /** Non-archived Extra Packages that can receive new quotations. */
  activePackages: any[];
  /** Optional Extra Package pre-selected when opening from an Extra Package card. */
  initialPackageId?: string;
  /** Downloads the generated PDF; must throw on failure so the modal can report it. */
  downloadPdf: (quotationId: string, quotationNumber: string) => Promise<void>;
  /** Called once the quotation record exists (toast + cache refresh). */
  onCreated: (quotation: { id: string; quotationNumber: string }) => void | Promise<void>;
}

/* ------------------------------------------------------------------ */
/* Small building blocks                                               */
/* ------------------------------------------------------------------ */

const SectionHeading: React.FC<{ title: string; description?: string; action?: React.ReactNode }> = ({
  title,
  description,
  action,
}) => (
  <div className="flex flex-wrap items-end justify-between gap-3 mb-3">
    <div className="min-w-0">
      <h3 className="text-[11px] font-bold uppercase tracking-[0.08em] text-slate-700">{title}</h3>
      {description && <p className="text-xs text-slate-500 mt-0.5">{description}</p>}
    </div>
    {action}
  </div>
);

const InfoField: React.FC<{ label: string; children: React.ReactNode; mono?: boolean }> = ({
  label,
  children,
  mono,
}) => (
  <div className="min-w-0">
    <dt className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{label}</dt>
    <dd
      className={`mt-0.5 text-sm text-slate-900 break-words [overflow-wrap:anywhere] ${
        mono ? 'font-mono font-semibold text-[#1F2F5C]' : 'font-medium'
      }`}
    >
      {children}
    </dd>
  </div>
);

const InfoCard: React.FC<{ icon: React.ReactNode; title: string; className?: string; children: React.ReactNode }> = ({
  icon,
  title,
  className = '',
  children,
}) => (
  <section className={`rounded-xl border border-slate-200 bg-white p-4 ${className}`}>
    <div className="flex items-center gap-2 mb-3 pb-2.5 border-b border-slate-100">
      <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#EEF1F8] text-[#1F2F5C]" aria-hidden="true">
        {icon}
      </span>
      <h4 className="text-xs font-bold text-slate-800">{title}</h4>
    </div>
    <dl className="space-y-3">{children}</dl>
  </section>
);

/** Description field that grows with its content instead of clipping long text. */
const AutoGrowTextarea = React.forwardRef<
  HTMLTextAreaElement,
  React.TextareaHTMLAttributes<HTMLTextAreaElement>
>(({ value, className = '', ...props }, forwardedRef) => {
  const innerRef = useRef<HTMLTextAreaElement | null>(null);

  useLayoutEffect(() => {
    const el = innerRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight + 2}px`; // +2 for the 1px top/bottom border
  }, [value]);

  return (
    <textarea
      {...props}
      ref={(el) => {
        innerRef.current = el;
        if (typeof forwardedRef === 'function') forwardedRef(el);
        else if (forwardedRef) forwardedRef.current = el;
      }}
      value={value}
      rows={1}
      className={`block w-full resize-none overflow-hidden ${className}`}
    />
  );
});
AutoGrowTextarea.displayName = 'AutoGrowTextarea';

const fieldBase =
  'rounded-lg border border-slate-300 bg-white text-sm text-slate-900 placeholder:text-slate-400 ' +
  'transition-colors hover:border-slate-400 focus:border-purple-primary focus:outline-none ' +
  'focus:ring-[3px] focus:ring-purple-primary/20 disabled:bg-slate-50 disabled:text-slate-500 disabled:cursor-not-allowed';

/* ------------------------------------------------------------------ */
/* Main component                                                      */
/* ------------------------------------------------------------------ */

export const WorkPackageQuotationModal: React.FC<WorkPackageQuotationModalProps> = ({
  isOpen,
  onClose,
  projectId,
  project,
  activePackages,
  initialPackageId,
  downloadPdf,
  onCreated,
}) => {
  const [items, setItems] = useState<LineItem[]>(DEFAULT_ITEMS);
  const [gstApplicable, setGstApplicable] = useState(true);
  const [gstRate] = useState(DEFAULT_GST_RATE);
  const [packageId, setPackageId] = useState('');

  // Fixed per opening, so the number shown is exactly the number submitted.
  const [quotationNumber, setQuotationNumber] = useState('');
  const [quotationDate, setQuotationDate] = useState(() => new Date());

  const [stage, setStage] = useState<'idle' | 'saving' | 'downloading'>('idle');
  const [error, setError] = useState<string | null>(null);
  // Set when the record was saved but the PDF download failed — retry must not re-create it.
  const [savedQuote, setSavedQuote] = useState<{ id: string; quotationNumber: string } | null>(null);

  const submittingRef = useRef(false);
  const panelRef = useRef<HTMLDivElement>(null);
  const descriptionRefs = useRef(new Map<string, HTMLTextAreaElement>());
  const [focusItemId, setFocusItemId] = useState<string | null>(null);

  const busy = stage !== 'idle';
  const projectCode: string = project?.projectCode || '';

  // Per-open initialisation (draft line items are intentionally kept across Cancel).
  useEffect(() => {
    if (!isOpen) return;
    setQuotationNumber(generateQuotationNumber(projectCode));
    setQuotationDate(new Date());
    setPackageId(
      initialPackageId && activePackages.some((p: any) => p.id === initialPackageId) ? initialPackageId : ''
    );
    setError(null);
    setSavedQuote(null);
    setStage('idle');
  }, [isOpen, projectCode, initialPackageId, activePackages]);

  // Drop a stale package selection if that package was archived/removed meanwhile.
  useEffect(() => {
    if (packageId && !activePackages.some((p: any) => p.id === packageId)) setPackageId('');
  }, [activePackages, packageId]);

  const resetForm = () => {
    setItems(DEFAULT_ITEMS());
    setPackageId('');
    setGstApplicable(true);
    setSavedQuote(null);
    setError(null);
  };

  const requestClose = () => {
    if (busy) return;
    // A saved quotation whose PDF failed is already on record — start fresh next time.
    if (savedQuote) resetForm();
    onClose();
  };

  // Keep the keydown handler pointed at the latest close logic without re-binding.
  const requestCloseRef = useRef(requestClose);
  requestCloseRef.current = requestClose;

  // Scroll lock, Escape to close, focus trap, focus restore.
  useEffect(() => {
    if (!isOpen) return;
    const previouslyFocused = document.activeElement as HTMLElement | null;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const t = window.setTimeout(() => panelRef.current?.focus(), 0);

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        requestCloseRef.current();
        return;
      }
      if (e.key !== 'Tab' || !panelRef.current) return;
      const focusables = Array.from(
        panelRef.current.querySelectorAll<HTMLElement>(
          'button:not([disabled]), select:not([disabled]), textarea:not([disabled]), input:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])'
        )
      ).filter((el) => el.offsetParent !== null);
      if (focusables.length === 0) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = prevOverflow;
      previouslyFocused?.focus?.();
    };
  }, [isOpen]);

  // Focus the description of a freshly added row.
  useEffect(() => {
    if (!focusItemId) return;
    descriptionRefs.current.get(focusItemId)?.focus();
    setFocusItemId(null);
  }, [focusItemId, items]);

  /* ---------------- Calculations (mirror backend rounding) ---------------- */
  const totals = useMemo(() => {
    const subtotal = round2(items.reduce((acc, it) => acc + round2(parseFloat(it.price) || 0), 0));
    const gstAmount = gstApplicable ? round2((subtotal * gstRate) / 100) : 0;
    const grandTotal = round2(subtotal + gstAmount);
    return { subtotal, gstAmount, grandTotal };
  }, [items, gstApplicable, gstRate]);

  const grandTotalWords = totals.grandTotal > 0 ? amountToEnglishWords(totals.grandTotal) : '';
  const pricedItemCount = items.filter((it) => (parseFloat(it.price) || 0) > 0).length;
  const linkedPackage = activePackages.find((p: any) => p.id === packageId);

  /* ---------------- Line item handlers ---------------- */
  const addItem = () => {
    const id = newItemId();
    setItems((prev) => [...prev, { id, category: '', description: '', price: '' }]);
    setFocusItemId(id);
  };

  const removeItem = (id: string) => {
    setItems((prev) => (prev.length > 1 ? prev.filter((it) => it.id !== id) : prev));
  };

  const updateDescription = (id: string, value: string) => {
    // Description doubles as the category for lump-sum additional-work items.
    setItems((prev) => prev.map((it) => (it.id === id ? { ...it, description: value, category: value } : it)));
  };

  const updatePrice = (id: string, value: string) => {
    setItems((prev) => prev.map((it) => (it.id === id ? { ...it, price: value } : it)));
  };

  /* ---------------- Submit: create → download ---------------- */
  const runDownload = async (quote: { id: string; quotationNumber: string }) => {
    setStage('downloading');
    try {
      await downloadPdf(quote.id, quote.quotationNumber);
      // Fully successful — reset and close.
      resetForm();
      onClose();
    } catch (err: any) {
      setSavedQuote(quote);
      setError(
        `Quotation ${quote.quotationNumber} was saved, but the PDF could not be downloaded` +
          `${err?.message ? ` (${err.message})` : ''}. Retry the download, or get it later from the quotations list.`
      );
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingRef.current) return; // guard against double submission
    submittingRef.current = true;
    setError(null);

    try {
      if (savedQuote) {
        await runDownload(savedQuote);
        return;
      }

      const validItems = items.filter(
        (item) => (parseFloat(item.price) || 0) > 0 || item.description.trim().length > 0
      );
      if (validItems.length === 0) {
        setError('Please add at least one line item with a valid price.');
        return;
      }
      const invalidPrice = validItems.some(
        (item) => isNaN(parseFloat(item.price)) || parseFloat(item.price) <= 0
      );
      if (invalidPrice) {
        setError('Please enter a valid positive price for all quotation line items.');
        return;
      }

      setStage('saving');
      const payload = {
        projectId,
        workPackageId: packageId || null,
        quotationNumber: quotationNumber || generateQuotationNumber(projectCode),
        isAdditionalWork: true,
        isGstApplicable: gstApplicable,
        taxPercentage: gstApplicable ? gstRate : 0,
        items: validItems.map((item) => ({
          category: item.category.trim() || 'Additional Construction Work',
          itemDescription: item.description.trim() || item.category.trim() || 'Additional Work Item',
          unit: 'LS',
          quantity: 1,
          unitRate: parseFloat(item.price),
        })),
      };

      let res: any;
      try {
        res = await apiFetch<any>('/api/quotations', { method: 'POST', body: JSON.stringify(payload) });
      } catch (err: any) {
        setError(err?.message || 'Error generating quotation.');
        return;
      }
      if (!res?.success || !res.data) {
        setError(res?.message || 'Failed to create quotation.');
        return;
      }

      const created = { id: res.data.id as string, quotationNumber: res.data.quotationNumber as string };
      try {
        await onCreated(created);
      } catch {
        /* toast / cache refresh failures must not block the PDF */
      }
      await runDownload(created);
    } finally {
      setStage('idle');
      submittingRef.current = false;
    }
  };

  if (!isOpen) return null;

  const locationText = [project?.siteAddress, project?.city].filter(Boolean).join(', ') || 'Not specified';
  const clientContact = project?.client?.phone || project?.client?.email || 'Not provided';
  const formattedDate = quotationDate.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
  const formLocked = busy || Boolean(savedQuote);

  const submitLabelFull = savedQuote ? 'Retry PDF Download' : 'Save & Download Quotation PDF';
  const submitLabelShort = savedQuote ? 'Retry Download' : 'Save & Download PDF';
  const busyLabel = stage === 'saving' ? 'Saving quotation…' : 'Generating PDF…';

  // Portalled above the app shell (header, mobile nav and PWA banner all sit at z-50).
  return createPortal(
    <div className="fixed inset-0 z-[60] flex items-stretch sm:items-center justify-center sm:p-6">
      {/* Backdrop */}
      <div className="absolute inset-0 bg-slate-900/60 backdrop-blur-[2px]" onClick={requestClose} aria-hidden="true" />

      {/* Dialog panel */}
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="wpq-title"
        aria-describedby="wpq-subtitle"
        tabIndex={-1}
        className="relative flex outline-none w-full flex-col overflow-hidden bg-white shadow-[0_24px_64px_-12px_rgba(15,23,42,0.35)]
                   h-[100dvh] sm:h-auto sm:max-h-[90vh] sm:w-[min(60rem,calc(100vw-3rem))] sm:rounded-2xl sm:border sm:border-slate-200"
      >
        {/* ---------- Header ---------- */}
        <header className="flex shrink-0 items-start gap-3 sm:gap-4 border-b border-slate-200 px-4 py-4 sm:px-6 select-none">
          <span
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#14213D] text-white shadow-sm"
            aria-hidden="true"
          >
            <FileSignature className="h-5 w-5" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-[#C26A1A]">
              Jothy Builder · Quotations
            </p>
            <h2
              id="wpq-title"
              className="mt-0.5 text-base sm:text-lg font-bold leading-snug text-slate-900 [text-wrap:balance]"
            >
              Work Package &amp; Additional Scope Quotation
            </h2>
            <p id="wpq-subtitle" className="mt-0.5 text-xs sm:text-[13px] text-slate-500">
              Create and configure an additional work quotation for this project.
            </p>
          </div>
          <button
            type="button"
            onClick={requestClose}
            disabled={busy}
            aria-label="Close quotation generator"
            className="-mr-1 flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-slate-500 transition-colors
                       hover:bg-slate-100 hover:text-slate-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-purple-primary
                       disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <X className="h-5 w-5" />
          </button>
        </header>

        <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
          {/* ---------- Scrollable body ---------- */}
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain bg-[#F7F8FA]">
            <fieldset disabled={formLocked} className="space-y-5 px-4 py-5 sm:px-6 min-w-0">
              {/* Package linking */}
              <section className="rounded-xl border border-slate-200 bg-white p-4">
                {activePackages.length > 0 ? (
                  <div className="grid gap-x-6 gap-y-2 md:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] md:items-center">
                    <div className="min-w-0">
                      <label htmlFor="wpq-package" className="flex items-center gap-1.5 text-sm font-semibold text-slate-800">
                        <Layers className="h-4 w-4 text-purple-primary" aria-hidden="true" />
                        Link to Extra Package
                      </label>
                      <p id="wpq-package-help" className="mt-1 text-xs text-slate-500">
                        The quotation is linked to both this project and the selected package.
                      </p>
                    </div>
                    <select
                      id="wpq-package"
                      value={packageId}
                      onChange={(e) => setPackageId(e.target.value)}
                      aria-describedby="wpq-package-help"
                      className={`${fieldBase} h-10 w-full px-3 pr-8 cursor-pointer`}
                    >
                      <option value="">Not linked (general additional work)</option>
                      {activePackages.map((p: any) => (
                        <option key={p.id} value={p.id}>
                          {p.packageName}
                        </option>
                      ))}
                    </select>
                  </div>
                ) : (
                  <div className="flex items-start gap-2.5">
                    <Layers className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
                    <div>
                      <p className="text-sm font-semibold text-slate-800">Link to Extra Package</p>
                      <p className="mt-0.5 text-xs text-slate-500">
                        This project has no active Extra Packages, so the quotation will be recorded as general
                        additional work.
                      </p>
                    </div>
                  </div>
                )}
              </section>

              {/* Branding card */}
              <section
                aria-label="Quotation letterhead"
                className="rounded-xl bg-gradient-to-br from-[#14213D] to-[#292260] p-4 sm:p-5 text-white shadow-sm"
              >
                <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-4">
                  <div className="flex min-w-0 flex-1 items-center gap-3 sm:gap-4 basis-64">
                    <span className="flex h-12 w-12 sm:h-14 sm:w-14 shrink-0 items-center justify-center rounded-xl bg-white p-1.5">
                      <img src={COMPANY_PROFILE.logoMark} alt="" className="h-full w-full object-contain" />
                    </span>
                    <div className="min-w-0">
                      <p className="text-[10px] sm:text-[11px] font-bold uppercase tracking-[0.14em] text-[#F2B867]">
                        Official Work Package Quotation
                      </p>
                      <p className="mt-0.5 text-lg sm:text-xl font-extrabold tracking-wide">{COMPANY_PROFILE.name}</p>
                      <p className="mt-0.5 text-xs text-indigo-100/80">{COMPANY_PROFILE.certification}</p>
                    </div>
                  </div>
                  <div className="flex shrink-0 flex-row-reverse sm:flex-col items-center sm:items-end gap-2.5">
                    <span className="inline-flex items-center rounded-full bg-[#E8963A] px-3 py-1 text-[11px] font-bold uppercase tracking-wide text-[#2A1704] whitespace-nowrap">
                      Work Package / Scope
                    </span>
                    <span className="inline-flex items-center gap-1.5 text-xs text-indigo-100 whitespace-nowrap">
                      <CalendarDays className="h-3.5 w-3.5" aria-hidden="true" />
                      <span className="sr-only">Quotation date:</span>
                      {formattedDate}
                    </span>
                  </div>
                </div>
              </section>

              {/* Project & client information */}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <InfoCard icon={<Building2 className="h-4 w-4" />} title="Project Information">
                  <InfoField label="Project Name">{project?.projectName || '—'}</InfoField>
                  <InfoField label="Project ID" mono>
                    {projectCode || '—'}
                  </InfoField>
                  <InfoField label="Location">
                    <span className="inline-flex gap-1">
                      <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
                      <span>{locationText}</span>
                    </span>
                  </InfoField>
                </InfoCard>

                <InfoCard icon={<User className="h-4 w-4" />} title="Client Information">
                  <InfoField label="Client Name">{project?.client?.name || 'Valued Client'}</InfoField>
                  <InfoField label="Client Contact">
                    <span className="inline-flex gap-1">
                      <Phone className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
                      <span className="font-mono">{clientContact}</span>
                    </span>
                  </InfoField>
                </InfoCard>

                <InfoCard
                  icon={<Hash className="h-4 w-4" />}
                  title="Quotation Information"
                  className="sm:col-span-2 lg:col-span-1"
                >
                  <InfoField label="Quotation Number" mono>
                    {savedQuote?.quotationNumber || quotationNumber}
                  </InfoField>
                  <InfoField label="Linked Package">
                    {linkedPackage ? linkedPackage.packageName : 'General additional work'}
                  </InfoField>
                </InfoCard>
              </div>

              {/* Line items */}
              <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
                <SectionHeading
                  title="Quotation Line Items (Additional Scope)"
                  description="Enter a work description / category and lump-sum price for each item."
                  action={
                    <button
                      type="button"
                      onClick={addItem}
                      className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-purple-primary/30 bg-lavender-light px-3
                                 text-xs font-semibold text-[#3B2F8F] transition-colors hover:bg-lavender-muted
                                 focus:outline-none focus-visible:ring-2 focus-visible:ring-purple-primary focus-visible:ring-offset-1
                                 disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      <Plus className="h-4 w-4" aria-hidden="true" /> Add Work Item
                    </button>
                  }
                />

                <div role="table" aria-label="Quotation line items" className="overflow-hidden rounded-lg border border-slate-200">
                  <div role="rowgroup">
                    <div
                      role="row"
                      className="hidden sm:grid grid-cols-[3rem_minmax(0,1fr)_11rem_3.5rem] gap-3 border-b border-slate-200 bg-slate-50 px-3 py-2.5
                                 text-[11px] font-bold uppercase tracking-wide text-slate-600"
                    >
                      <span role="columnheader" className="text-center">S.No.</span>
                      <span role="columnheader">Work Description / Category</span>
                      <span role="columnheader" className="text-right pr-1">Price (₹)</span>
                      <span role="columnheader" className="text-center">Action</span>
                    </div>
                  </div>

                  <div role="rowgroup" className="divide-y divide-slate-100">
                    {items.map((item, idx) => {
                      const canRemove = items.length > 1;
                      const priceWords = amountToEnglishWords(item.price);
                      return (
                        <div
                          key={item.id}
                          role="row"
                          className="grid grid-cols-[2rem_minmax(0,1fr)_2.5rem] sm:grid-cols-[3rem_minmax(0,1fr)_11rem_3.5rem]
                                     gap-x-3 gap-y-2 px-3 py-3 items-start transition-colors hover:bg-slate-50/70"
                        >
                          <span
                            role="cell"
                            className="flex h-10 items-center justify-center text-sm font-semibold tabular-nums text-slate-500"
                          >
                            {idx + 1}
                          </span>

                          <div role="cell" className="min-w-0">
                            <label htmlFor={`wpq-desc-${item.id}`} className="sr-only">
                              Work description for item {idx + 1}
                            </label>
                            <AutoGrowTextarea
                              id={`wpq-desc-${item.id}`}
                              ref={(el) => {
                                if (el) descriptionRefs.current.set(item.id, el);
                                else descriptionRefs.current.delete(item.id);
                              }}
                              placeholder="e.g. Additional Ground Floor Work, Electrical Modifications…"
                              value={item.description}
                              onChange={(e) => updateDescription(item.id, e.target.value)}
                              required
                              className={`${fieldBase} min-h-10 px-3 py-[9px] leading-5`}
                            />
                          </div>

                          <div role="cell" className="col-start-2 row-start-2 sm:col-start-auto sm:row-start-auto">
                            <label htmlFor={`wpq-price-${item.id}`} className="sr-only">
                              Price in rupees for item {idx + 1}
                            </label>
                            <div className="relative">
                              <span
                                className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-sm font-medium text-slate-400"
                                aria-hidden="true"
                              >
                                ₹
                              </span>
                              <input
                                id={`wpq-price-${item.id}`}
                                type="number"
                                inputMode="decimal"
                                placeholder="0.00"
                                value={item.price}
                                onChange={(e) => updatePrice(item.id, e.target.value)}
                                onWheel={(e) => (e.target as HTMLInputElement).blur()}
                                required
                                min="0.01"
                                step="0.01"
                                title={priceWords || undefined}
                                className={`${fieldBase} h-10 w-full pl-7 pr-3 text-right font-mono font-semibold tabular-nums
                                            [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none`}
                              />
                            </div>
                          </div>

                          <div
                            role="cell"
                            className="col-start-3 row-start-1 flex h-10 items-center justify-center sm:col-start-auto sm:row-start-auto"
                          >
                            <button
                              type="button"
                              onClick={() => removeItem(item.id)}
                              disabled={!canRemove}
                              aria-label={`Remove item ${idx + 1}`}
                              title={canRemove ? 'Remove item' : 'At least one line item is required'}
                              className="flex h-10 w-10 items-center justify-center rounded-lg text-slate-400 transition-colors
                                         hover:bg-rose-50 hover:text-rose-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-400
                                         disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:text-slate-400 disabled:cursor-not-allowed"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                  <span>
                    {items.length} {items.length === 1 ? 'item' : 'items'}
                    {pricedItemCount !== items.length && ` · ${pricedItemCount} priced`}
                  </span>
                  <span>
                    Items subtotal:{' '}
                    <strong className="font-mono font-semibold text-slate-800 tabular-nums">{formatInr(totals.subtotal)}</strong>
                  </span>
                </div>
              </section>

              {/* Financial summary */}
              <section
                aria-labelledby="wpq-summary-title"
                className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5"
              >
                <h3 id="wpq-summary-title" className="mb-3 text-[11px] font-bold uppercase tracking-[0.08em] text-slate-700">
                  Financial Summary
                </h3>

                <dl className="divide-y divide-slate-100 text-sm">
                  <div className="flex items-center justify-between gap-4 py-2.5">
                    <dt className="text-slate-600">Subtotal (Items Total)</dt>
                    <dd className="font-mono font-semibold tabular-nums text-slate-900">{formatInr(totals.subtotal)}</dd>
                  </div>

                  <div className="flex items-center justify-between gap-4 py-2.5">
                    <dt>
                      <label className="inline-flex min-h-10 cursor-pointer items-center gap-2.5 select-none">
                        <input
                          type="checkbox"
                          checked={gstApplicable}
                          onChange={(e) => setGstApplicable(e.target.checked)}
                          className="h-4 w-4 cursor-pointer rounded border-slate-300 text-purple-primary
                                     focus:ring-2 focus:ring-purple-primary/40 focus:ring-offset-1"
                        />
                        <span className="text-slate-700 font-medium">Apply GST</span>
                        <span
                          className={`rounded-md px-1.5 py-0.5 text-[11px] font-semibold ${
                            gstApplicable ? 'bg-lavender-light text-[#3B2F8F]' : 'bg-slate-100 text-slate-500'
                          }`}
                        >
                          {gstRate}% statutory rate
                        </span>
                      </label>
                    </dt>
                    <dd
                      className={`font-mono font-semibold tabular-nums ${
                        gstApplicable ? 'text-slate-900' : 'text-slate-400'
                      }`}
                    >
                      {formatInr(totals.gstAmount)}
                    </dd>
                  </div>
                </dl>

                <div className="mt-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-lg bg-[#14213D] px-4 py-3.5 text-white">
                  <span className="text-sm font-semibold">
                    Grand Total
                    <span className="ml-1.5 text-xs font-normal text-indigo-200">
                      {gstApplicable ? `(incl. ${gstRate}% GST)` : '(GST not applied)'}
                    </span>
                  </span>
                  <span className="font-mono text-xl sm:text-2xl font-bold tabular-nums" aria-live="polite">
                    {formatInr(totals.grandTotal)}
                  </span>
                </div>

                <div
                  className={`mt-3 rounded-lg border px-4 py-3 ${
                    grandTotalWords ? 'border-emerald-200 bg-emerald-50' : 'border-slate-200 bg-slate-50'
                  }`}
                >
                  <p
                    className={`text-[11px] font-bold uppercase tracking-wide ${
                      grandTotalWords ? 'text-emerald-800' : 'text-slate-500'
                    }`}
                  >
                    Amount in Words
                  </p>
                  <p
                    className={`mt-0.5 text-sm ${
                      grandTotalWords ? 'font-semibold text-emerald-950' : 'text-slate-500'
                    }`}
                  >
                    {grandTotalWords || 'Enter item prices to see the grand total in words.'}
                  </p>
                </div>
              </section>
            </fieldset>
          </div>

          {/* ---------- Sticky footer ---------- */}
          <footer className="shrink-0 border-t border-slate-200 bg-white px-4 py-3 sm:px-6 sm:py-4 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
            {error && (
              <div
                role="alert"
                className="mb-3 flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs text-rose-800"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span className="min-w-0 break-words">{error}</span>
              </div>
            )}

            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-baseline justify-between gap-2 sm:block">
                <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 sm:block">Grand Total</span>
                <span className="font-mono text-base font-bold tabular-nums text-slate-900">{formatInr(totals.grandTotal)}</span>
              </div>

              <div className="flex gap-2 sm:gap-3">
                <button
                  type="button"
                  onClick={requestClose}
                  disabled={busy}
                  className="h-11 flex-1 sm:flex-none rounded-lg border border-slate-300 bg-white px-5 text-sm font-semibold text-slate-700
                             transition-colors hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-purple-primary focus-visible:ring-offset-1
                             disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  aria-busy={busy}
                  className="inline-flex h-11 flex-[2] sm:flex-none items-center justify-center gap-2 rounded-lg bg-[#14213D] px-5 text-sm font-semibold text-white
                             shadow-sm transition-colors hover:bg-[#1F3160] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#E8963A] focus-visible:ring-offset-2
                             disabled:cursor-wait disabled:opacity-80 whitespace-nowrap"
                >
                  {busy ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                      <span>{busyLabel}</span>
                    </>
                  ) : (
                    <>
                      <Download className="h-4 w-4" aria-hidden="true" />
                      <span className="sm:hidden">{submitLabelShort}</span>
                      <span className="hidden sm:inline">{submitLabelFull}</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </footer>
        </form>
      </div>
    </div>,
    document.body
  );
};

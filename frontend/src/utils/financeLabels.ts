/**
 * Shared, presentation-only helpers for financial labels and statuses.
 * Mirrors the backend rules in backend/src/services/projectFinance.ts.
 */

export const EXPENSE_CATEGORY_LABELS: Record<string, string> = {
  MATERIAL: 'Materials',
  LABOUR: 'Labour',
  TRANSPORT: 'Transport',
  FUEL: 'Fuel',
  FOOD: 'Food',
  EQUIPMENT: 'Equipment',
  UTILITIES: 'Utilities',
  TILES: 'Tiles',
  MISCELLANEOUS: 'Miscellaneous',
  OTHER: 'Other',
};

/** User-facing category: the custom name wins when "Other" was given one. */
export function expenseCategoryLabel(exp: { category?: string; customCategory?: string | null; displayCategory?: string }): string {
  if (exp.category === 'OTHER' && exp.customCategory && exp.customCategory.trim()) return exp.customCategory.trim();
  if (exp.displayCategory && exp.displayCategory !== exp.category) return exp.displayCategory;
  return EXPENSE_CATEGORY_LABELS[exp.category || ''] || exp.category || '—';
}

export type LabourStatus = 'PENDING' | 'APPROVED' | 'DISBURSED' | 'REJECTED';

/** Labour approval and disbursement are separate; this is the single combined display status. */
export function labourStatusOf(l: { displayStatus?: string; approvalStatus?: string | null; paymentStatus?: string | null }): LabourStatus {
  if (l.displayStatus && ['PENDING', 'APPROVED', 'DISBURSED', 'REJECTED'].includes(l.displayStatus)) {
    return l.displayStatus as LabourStatus;
  }
  if (l.paymentStatus === 'DISBURSED') return 'DISBURSED';
  if (l.paymentStatus === 'REJECTED' || l.approvalStatus === 'REJECTED') return 'REJECTED';
  if (l.approvalStatus === 'APPROVED') return 'APPROVED';
  return 'PENDING';
}

export const LABOUR_STATUS_LABELS: Record<LabourStatus, string> = {
  PENDING: 'Pending Review',
  APPROVED: 'Approved · Awaiting Disbursement',
  DISBURSED: 'Disbursed',
  REJECTED: 'Rejected',
};

export const LABOUR_STATUS_STYLES: Record<LabourStatus, string> = {
  PENDING: 'bg-amber-100 text-amber-800 border-amber-200',
  APPROVED: 'bg-blue-100 text-blue-800 border-blue-200',
  DISBURSED: 'bg-emerald-100 text-emerald-800 border-emerald-200',
  REJECTED: 'bg-rose-100 text-rose-800 border-rose-200',
};

/**
 * Fixed series colours so every chart uses the same colour for the same metric.
 * Validated with the dataviz palette checker (light surface): lightness band, chroma, CVD
 * separation (worst ΔE 11.1), normal-vision floor and ≥3:1 contrast all PASS. The previous
 * red/green pair for Actual vs Collections failed deuteranopia separation (ΔE 5.6).
 */
export const SERIES_COLORS = {
  quoted: '#5B21B6', // violet-800
  allocated: '#2563EB', // blue-600
  collections: '#0D9488', // teal-600
  actual: '#EA580C', // orange-600
  expectedProfit: '#0D9488', // teal-600 (only shown alongside quoted + allocated)
} as const;

export const CATEGORY_BUCKETS = [
  { key: 'materials', label: 'Materials', color: '#184E9C' },
  { key: 'labour', label: 'Labour', color: '#F37021' },
  { key: 'expenses', label: 'Expenses', color: '#0D9488' },
  { key: 'miscellaneous', label: 'Miscellaneous / Others', color: '#8B5CF6' },
] as const;

export interface SpendBreakdown {
  materials: number;
  labour: number;
  expenses: number;
  miscellaneous: number;
  total: number;
  disbursed?: number;
}

export const EMPTY_BREAKDOWN: SpendBreakdown = { materials: 0, labour: 0, expenses: 0, miscellaneous: 0, total: 0, disbursed: 0 };

export function sumBreakdowns(list: Array<SpendBreakdown | undefined | null>): SpendBreakdown {
  return list.reduce<SpendBreakdown>(
    (acc, b) =>
      b
        ? {
            materials: acc.materials + (b.materials || 0),
            labour: acc.labour + (b.labour || 0),
            expenses: acc.expenses + (b.expenses || 0),
            miscellaneous: acc.miscellaneous + (b.miscellaneous || 0),
            total: acc.total + (b.total || 0),
            disbursed: (acc.disbursed || 0) + (b.disbursed || 0),
          }
        : acc,
    { ...EMPTY_BREAKDOWN }
  );
}

/** Compact Indian-number axis label, e.g. ₹12.5L, ₹1.2Cr, ₹45K — works for negatives too. */
export function compactInr(value: number): string {
  const v = Number(value) || 0;
  const abs = Math.abs(v);
  const sign = v < 0 ? '−' : '';
  if (abs >= 1e7) return `${sign}₹${(abs / 1e7).toFixed(abs >= 1e8 ? 0 : 1)}Cr`;
  if (abs >= 1e5) return `${sign}₹${(abs / 1e5).toFixed(abs >= 1e6 ? 0 : 1)}L`;
  if (abs >= 1e3) return `${sign}₹${(abs / 1e3).toFixed(0)}K`;
  return `${sign}₹${abs.toFixed(0)}`;
}

/** Shortens a project name for dense chart X-axis ticks while keeping full names in tooltips. */
export function formatChartProjectName(name?: string | null, maxLen = 15): string {
  const clean = (name || '').trim();
  if (!clean) return '—';
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, maxLen - 1).trimEnd()}…`;
}

/** Shared Recharts XAxis props for project comparison bar charts so project names stay legible. */
export function getProjectXAxisProps(projectCount: number, tickColor = '#64748B') {
  const angled = projectCount > 3;
  return {
    dataKey: 'name' as const,
    interval: 0 as const,
    height: angled ? 72 : 34,
    angle: angled ? -35 : 0,
    textAnchor: (angled ? 'end' : 'middle') as 'end' | 'middle',
    tickMargin: angled ? 4 : 8,
    tickLine: false,
    tick: { fill: tickColor, fontSize: angled ? 10 : 11 },
    tickFormatter: (val: any) => formatChartProjectName(String(val ?? ''), angled ? 15 : 26),
  };
}

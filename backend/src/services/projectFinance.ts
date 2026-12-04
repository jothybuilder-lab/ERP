/**
 * Single source of truth for project financial calculations.
 *
 * Every screen (Admin Dashboard, Projects list, Project Workspace, Financial Overview,
 * Project Profitability, Extra Work Packages, reports) derives its numbers from
 * `computeProjectFinancials`, so figures can never drift between pages. Totals are always
 * computed from the underlying transaction records — nothing here is persisted.
 *
 * WORKSPACES (client requirement, 2026-12):
 *   A project has one MAIN workspace (records with workPackageId = NULL) and any number of
 *   EXTRA WORK PACKAGE workspaces (records with workPackageId = <package id>). Every workspace
 *   is an independent ledger with its own quotation, allocated budget, spend, client collections
 *   and profitability. Workspace figures are NEVER added together: there is deliberately no
 *   "consolidated" total. The project-level figures used by dashboards and lists are the MAIN
 *   workspace only.
 *
 * Spend recognition rules (unchanged from the existing business rules):
 *   - Expense         → counted when status = APPROVED
 *   - MaterialRecord  → counted when verificationStatus = VERIFIED and not linked to an expense
 *   - LabourRecord    → counted when paymentStatus = DISBURSED and not linked to an expense
 * Profit definitions (unchanged):
 *   - expectedProfit  = quoted − allocated budget          (planned margin)
 *   - currentProfit   = quoted − actual expenditure        ("current estimated profit / loss")
 *   - realizedProfit  = client collections − actual spend  (cash position)
 *
 * Money is accumulated in integer paise so long sums never pick up floating-point drift.
 */

export type ExpenseBucket = 'materials' | 'labour' | 'expenses' | 'miscellaneous';

export interface SpendBreakdown {
  materials: number;
  labour: number;
  expenses: number;
  miscellaneous: number;
  total: number;
  /** Portion of `total` that has actually been paid out (paid expenses/materials + disbursed labour). */
  disbursed: number;
}

/** Complete, independent financial position of ONE workspace (main project or one package). */
export interface WorkspaceFinancials {
  /** null = main project workspace */
  workPackageId: string | null;
  quotedValue: number;
  allocatedBudget: number;
  spend: SpendBreakdown;
  actualExpenditure: number;
  disbursedSpend: number;
  /** Allocated − actual, floored at 0 (legacy display semantics). */
  remainingBudget: number;
  /** Allocated − actual, negative when over budget. */
  remainingBudgetSigned: number;
  budgetUtilizationPercent: number;
  expectedProfit: number;
  expectedMarginPercent: number;
  currentProfit: number;
  clientPaymentsReceived: number;
  paymentsCount: number;
  outstandingReceivable: number;
  fundingGap: number;
  realizedProfit: number;
  isOverBudget: boolean;
  budgetOverrunAmount: number;
  hasFundingGap: boolean;
}

export interface MainWorkspaceFinancials extends WorkspaceFinancials {
  workPackageId: null;
  mainQuotationId: string | null;
}

export interface PackageFinancials extends WorkspaceFinancials {
  id: string;
  workPackageId: string;
  packageCode: string | null;
  packageName: string;
  description: string | null;
  status: string;
  isArchived: boolean;
  archivedAt: Date | null;
  startDate: Date | null;
  endDate: Date | null;
  createdAt: Date | null;
  linkedQuotationsTotal: number; // sum of ACCEPTED quotation documents linked to this package (reference only)
  linkedQuotationsCount: number;
}

export interface ProjectFinancials {
  /** The original project. Never includes any Extra Work Package figure. */
  main: MainWorkspaceFinancials;
  /** One independent ledger per Extra Work Package. */
  packages: PackageFinancials[];
}

// ---------------------------------------------------------------------------
// Category classification for the four-bucket expenditure chart
// ---------------------------------------------------------------------------
const GENERAL_EXPENSE_CATEGORIES = new Set(['TRANSPORT', 'FUEL', 'FOOD', 'EQUIPMENT', 'UTILITIES', 'TILES']);

/** Maps a stored Expense.category to exactly one chart bucket (no double counting). */
export function classifyExpenseCategory(category: string | null | undefined): ExpenseBucket {
  const c = (category || '').toUpperCase();
  if (c === 'MATERIAL') return 'materials';
  if (c === 'LABOUR') return 'labour';
  if (GENERAL_EXPENSE_CATEGORIES.has(c)) return 'expenses';
  return 'miscellaneous'; // MISCELLANEOUS, OTHER (incl. custom names) and any unknown legacy value
}

/** Human readable category: the custom name wins when the admin supplied one for OTHER. */
export function displayExpenseCategory(category: string, customCategory?: string | null): string {
  if ((category || '').toUpperCase() === 'OTHER' && customCategory && customCategory.trim()) {
    return customCategory.trim();
  }
  return category;
}

// ---------------------------------------------------------------------------
// Quotation helpers
// ---------------------------------------------------------------------------
export interface QuotationLike {
  id: string;
  quotationNumber: string;
  status: string;
  grandTotal: number;
  createdAt: Date;
  workPackageId?: string | null;
}

/** A quotation is part of the main contract when it is not tied to an Extra Package / additional work. */
export function isMainContractQuotation(q: Pick<QuotationLike, 'quotationNumber' | 'workPackageId'>): boolean {
  return !q.workPackageId && !(q.quotationNumber || '').includes('-ADD-');
}

/**
 * The project's main contract value: the newest ACCEPTED main-contract quotation.
 * Falls back to the newest non-rejected main quotation for legacy data.
 * Additional-work / package quotations never replace the main contract value.
 */
export function selectMainContractQuotation<T extends QuotationLike>(quotations: T[]): T | undefined {
  const main = quotations
    .filter(isMainContractQuotation)
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  return (
    main.find((q) => q.status === 'ACCEPTED') ||
    main.find((q) => q.status !== 'REJECTED' && q.status !== 'SUPERSEDED') ||
    main[0]
  );
}

// ---------------------------------------------------------------------------
// Labour approval helper (approval is separate from disbursement)
// ---------------------------------------------------------------------------
export function effectiveLabourApproval(l: { approvalStatus?: string | null; paymentStatus?: string | null }): 'PENDING' | 'APPROVED' | 'REJECTED' {
  // Legacy rows (before the approval column existed) are derived from paymentStatus.
  if (l.paymentStatus === 'DISBURSED') return 'APPROVED';
  if (l.paymentStatus === 'REJECTED') return 'REJECTED';
  const a = (l.approvalStatus || 'PENDING').toUpperCase();
  return a === 'APPROVED' || a === 'REJECTED' ? (a as any) : 'PENDING';
}

/** Single user-facing labour status shared by every screen. */
export function labourDisplayStatus(l: { approvalStatus?: string | null; paymentStatus?: string | null }): 'PENDING' | 'APPROVED' | 'DISBURSED' | 'REJECTED' {
  if (l.paymentStatus === 'DISBURSED') return 'DISBURSED';
  return effectiveLabourApproval(l);
}

// ---------------------------------------------------------------------------
// Core computation
// ---------------------------------------------------------------------------
export interface FinanceInput {
  quotations: QuotationLike[];
  budgetTotal: number;
  workPackages: Array<{
    id: string;
    packageCode: string | null;
    packageName: string;
    description: string | null;
    status: string;
    allocatedBudget: number;
    quotationAmount: number;
    isArchived?: boolean | null;
    archivedAt?: Date | null;
    startDate: Date | null;
    endDate: Date | null;
    createdAt?: Date | null;
  }>;
  expenses: Array<{ amount: number; status: string; category: string; paymentStatus?: string | null; workPackageId?: string | null }>;
  materials: Array<{ totalCost: number; verificationStatus: string; paymentStatus?: string | null; expenseId?: string | null; workPackageId?: string | null }>;
  labour: Array<{ totalWage: number; paymentStatus: string; expenseId?: string | null; workPackageId?: string | null }>;
  payments: Array<{ amountReceived: number; workPackageId?: string | null }>;
}

/** Rupees → integer paise (exact for any value with ≤ 2 decimals, which is all stored money). */
export const toPaise = (rupees: number | null | undefined): number => Math.round((Number(rupees) || 0) * 100);
/** Integer paise → rupees. */
export const fromPaise = (paise: number): number => paise / 100;

/** Spend accumulator in paise. */
interface PaiseBreakdown {
  materials: number;
  labour: number;
  expenses: number;
  miscellaneous: number;
  total: number;
  disbursed: number;
}

function emptyBreakdown(): PaiseBreakdown {
  return { materials: 0, labour: 0, expenses: 0, miscellaneous: 0, total: 0, disbursed: 0 };
}

function addTo(b: PaiseBreakdown, bucket: ExpenseBucket, amountRupees: number, paid: boolean) {
  const p = toPaise(amountRupees);
  b[bucket] += p;
  b.total += p;
  if (paid) b.disbursed += p;
}

function finalise(b: PaiseBreakdown): SpendBreakdown {
  return {
    materials: fromPaise(b.materials),
    labour: fromPaise(b.labour),
    expenses: fromPaise(b.expenses),
    miscellaneous: fromPaise(b.miscellaneous),
    total: fromPaise(b.total),
    disbursed: fromPaise(b.disbursed),
  };
}

const pct = (num: number, den: number) => (den > 0 ? Number(((num / den) * 100).toFixed(1)) : 0);

/** Normalises a workspace key: '' / null / undefined / 'MAIN' → null (main project). */
export function normaliseWorkspaceId(id: string | null | undefined): string | null {
  if (!id || id === 'MAIN' || id === 'ORIGINAL' || id === 'NONE') return null;
  return id;
}

/** Builds one workspace's figures purely from that workspace's own inputs. */
function buildWorkspace(
  workPackageId: string | null,
  quotedRupees: number,
  allocatedRupees: number,
  spendPaise: PaiseBreakdown,
  collectedPaise: number,
  paymentsCount: number
): WorkspaceFinancials {
  const quoted = toPaise(quotedRupees);
  const allocated = toPaise(allocatedRupees);
  const actual = spendPaise.total;
  const expected = quoted - allocated;
  return {
    workPackageId,
    quotedValue: fromPaise(quoted),
    allocatedBudget: fromPaise(allocated),
    spend: finalise(spendPaise),
    actualExpenditure: fromPaise(actual),
    disbursedSpend: fromPaise(spendPaise.disbursed),
    remainingBudget: fromPaise(Math.max(0, allocated - actual)),
    remainingBudgetSigned: fromPaise(allocated - actual),
    budgetUtilizationPercent: pct(actual, allocated),
    expectedProfit: fromPaise(expected),
    expectedMarginPercent: pct(expected, quoted),
    currentProfit: fromPaise(quoted - actual),
    clientPaymentsReceived: fromPaise(collectedPaise),
    paymentsCount,
    outstandingReceivable: fromPaise(Math.max(0, quoted - collectedPaise)),
    fundingGap: fromPaise(Math.max(0, actual - collectedPaise)),
    realizedProfit: fromPaise(collectedPaise - actual),
    isOverBudget: actual > allocated,
    budgetOverrunAmount: fromPaise(Math.max(0, actual - allocated)),
    hasFundingGap: actual > collectedPaise,
  };
}

export function computeProjectFinancials(input: FinanceInput): ProjectFinancials {
  // Every record lands in exactly ONE workspace ledger: null => main project, otherwise package id.
  const spend = new Map<string | null, PaiseBreakdown>();
  const collected = new Map<string | null, { paise: number; count: number }>();
  const ledger = (wpId?: string | null) => {
    const key = normaliseWorkspaceId(wpId);
    let b = spend.get(key);
    if (!b) {
      b = emptyBreakdown();
      spend.set(key, b);
    }
    return b;
  };

  for (const e of input.expenses) {
    if (e.status !== 'APPROVED') continue;
    addTo(ledger(e.workPackageId), classifyExpenseCategory(e.category), e.amount, e.paymentStatus === 'PAID');
  }
  for (const m of input.materials) {
    if (m.verificationStatus !== 'VERIFIED' || m.expenseId) continue;
    addTo(ledger(m.workPackageId), 'materials', m.totalCost, m.paymentStatus === 'PAID');
  }
  for (const l of input.labour) {
    if (l.paymentStatus !== 'DISBURSED' || l.expenseId) continue;
    addTo(ledger(l.workPackageId), 'labour', l.totalWage, true);
  }
  for (const p of input.payments) {
    const key = normaliseWorkspaceId(p.workPackageId);
    const c = collected.get(key) || { paise: 0, count: 0 };
    c.paise += toPaise(p.amountReceived);
    c.count += 1;
    collected.set(key, c);
  }

  // MAIN workspace: main-contract quotation + project budget + main-only records.
  const mainQuote = selectMainContractQuotation(input.quotations);
  const mainCollected = collected.get(null) || { paise: 0, count: 0 };
  const main: MainWorkspaceFinancials = {
    ...buildWorkspace(null, mainQuote?.grandTotal || 0, input.budgetTotal || 0, ledger(null), mainCollected.paise, mainCollected.count),
    workPackageId: null,
    mainQuotationId: mainQuote?.id || null,
  };

  // One independent ledger per Extra Work Package.
  const packages: PackageFinancials[] = input.workPackages.map((wp) => {
    const linked = input.quotations.filter((q) => q.workPackageId === wp.id && q.status === 'ACCEPTED');
    const c = collected.get(wp.id) || { paise: 0, count: 0 };
    return {
      ...buildWorkspace(wp.id, wp.quotationAmount || 0, wp.allocatedBudget || 0, ledger(wp.id), c.paise, c.count),
      id: wp.id,
      workPackageId: wp.id,
      packageCode: wp.packageCode,
      packageName: wp.packageName,
      description: wp.description,
      status: wp.status,
      isArchived: Boolean(wp.isArchived),
      archivedAt: wp.archivedAt || null,
      startDate: wp.startDate,
      endDate: wp.endDate,
      createdAt: wp.createdAt || null,
      linkedQuotationsTotal: fromPaise(linked.reduce((s, q) => s + toPaise(q.grandTotal), 0)),
      linkedQuotationsCount: linked.length,
    };
  });

  return { main, packages };
}

/** Returns the requested workspace (main when `workPackageId` is empty), or undefined if no such package. */
export function selectWorkspace(f: ProjectFinancials, workPackageId?: string | null): WorkspaceFinancials | undefined {
  const id = normaliseWorkspaceId(workPackageId);
  return id ? f.packages.find((p) => p.id === id) : f.main;
}

/** Monthly verified-spend trend for ONE workspace (records of other workspaces are ignored). */
export function computeMonthlyExpenditure(
  records: {
    expenses: Array<{ amount: number; status: string; expenseDate?: Date | string | null; workPackageId?: string | null }>;
    materials: Array<{ totalCost: number; verificationStatus: string; expenseId?: string | null; deliveryDate?: Date | string | null; purchaseDate?: Date | string | null; workPackageId?: string | null }>;
    labour: Array<{ totalWage: number; paymentStatus: string; expenseId?: string | null; workDate?: Date | string | null; workPackageId?: string | null }>;
  },
  workPackageId: string | null,
  now: Date = new Date()
) {
  const ws = normaliseWorkspaceId(workPackageId);
  const inWs = (r: { workPackageId?: string | null }) => normaliseWorkspaceId(r.workPackageId) === ws;
  const map = new Map<string, { monthKey: string; month: string; expenses: number; materials: number; labour: number; totalExpenditure: number }>();
  const add = (dateVal: Date | string | null | undefined, amount: number, type: 'expenses' | 'materials' | 'labour') => {
    if (!dateVal || !(amount > 0)) return;
    const d = new Date(dateVal);
    if (isNaN(d.getTime())) return;
    const monthKey = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    let e = map.get(monthKey);
    if (!e) {
      e = { monthKey, month: d.toLocaleDateString('en-IN', { month: 'short', year: 'numeric' }), expenses: 0, materials: 0, labour: 0, totalExpenditure: 0 };
      map.set(monthKey, e);
    }
    e[type] = fromPaise(toPaise(e[type]) + toPaise(amount));
    e.totalExpenditure = fromPaise(toPaise(e.totalExpenditure) + toPaise(amount));
  };
  records.expenses.filter((e) => e.status === 'APPROVED' && inWs(e)).forEach((e) => add(e.expenseDate, e.amount, 'expenses'));
  records.materials
    .filter((m) => m.verificationStatus === 'VERIFIED' && !m.expenseId && inWs(m))
    .forEach((m) => add(m.deliveryDate || m.purchaseDate, m.totalCost, 'materials'));
  records.labour
    .filter((l) => l.paymentStatus === 'DISBURSED' && !l.expenseId && inWs(l))
    .forEach((l) => add(l.workDate, l.totalWage, 'labour'));

  const out = Array.from(map.values()).sort((a, b) => a.monthKey.localeCompare(b.monthKey));
  if (out.length > 0) return out;
  return [{
    monthKey: `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`,
    month: now.toLocaleDateString('en-IN', { month: 'short', year: 'numeric' }),
    expenses: 0, materials: 0, labour: 0, totalExpenditure: 0,
  }];
}

/** Prisma `select` fragments shared by every loader so all screens compute from identical data. */
export const financeRecordSelects = {
  quotations: { select: { id: true, quotationNumber: true, status: true, grandTotal: true, createdAt: true, workPackageId: true } },
  workPackages: {
    select: {
      id: true, packageCode: true, packageName: true, description: true, status: true,
      allocatedBudget: true, quotationAmount: true, isArchived: true, archivedAt: true, startDate: true, endDate: true, createdAt: true,
    },
    orderBy: { createdAt: 'asc' as const },
  },
  expenses: { select: { amount: true, status: true, category: true, paymentStatus: true, workPackageId: true } },
  materialRecords: { select: { totalCost: true, verificationStatus: true, paymentStatus: true, expenseId: true, workPackageId: true } },
  labourRecords: { select: { totalWage: true, paymentStatus: true, expenseId: true, workPackageId: true } },
  clientPayments: { select: { amountReceived: true, workPackageId: true } },
  budgets: { select: { totalAllocatedBudget: true } },
};

/** Build the FinanceInput from a project loaded with `financeRecordSelects`. */
export function financeInputFromProject(p: any): FinanceInput {
  return {
    quotations: p.quotations || [],
    budgetTotal: p.budgets?.[0]?.totalAllocatedBudget || 0,
    workPackages: p.workPackages || [],
    expenses: p.expenses || [],
    materials: p.materialRecords || [],
    labour: p.labourRecords || [],
    payments: p.clientPayments || [],
  };
}

/**
 * Whitelisted, non-financial project view for Site Engineers.
 * Built by inclusion (not deletion) so new financial fields can never leak by accident.
 */
export function toEngineerProjectView(p: any) {
  return {
    id: p.id,
    projectCode: p.projectCode,
    projectName: p.projectName,
    description: p.description ?? null,
    siteAddress: p.siteAddress,
    city: p.city,
    projectType: p.projectType,
    status: p.status,
    plannedStartDate: p.plannedStartDate,
    plannedEndDate: p.plannedEndDate,
    actualEndDate: p.actualEndDate ?? null,
    createdAt: p.createdAt,
    updatedAt: p.updatedAt,
    client: p.client
      ? { id: p.client.id, name: p.client.name, phone: p.client.phone, alternatePhone: p.client.alternatePhone ?? null, billingAddress: p.client.billingAddress }
      : null,
    // Colleagues' e-mail / phone are not exposed to engineers (names only).
    assignedEngineers: (p.assignments || [])
      .map((a: any) => a.user)
      .filter(Boolean)
      .map((u: any) => ({ id: u.id, fullName: u.fullName })),
    workPackages: (p.workPackages || [])
      .filter((wp: any) => !wp.isArchived)
      .map((wp: any) => ({
        id: wp.id,
        packageCode: wp.packageCode,
        packageName: wp.packageName,
        description: wp.description,
        status: wp.status,
        startDate: wp.startDate,
        endDate: wp.endDate,
      })),
  };
}

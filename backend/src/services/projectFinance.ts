/**
 * Single source of truth for project financial calculations.
 *
 * Every screen (Admin Dashboard, Projects list, Project Workspace, Financial Overview,
 * Project Profitability, Extra Packages) derives its numbers from `computeProjectFinancials`
 * so figures can never drift between pages. Totals are always computed from the underlying
 * transaction records — nothing here is persisted.
 *
 * Spend recognition rules (unchanged from the existing business rules):
 *   - Expense         → counted when status = APPROVED
 *   - MaterialRecord  → counted when verificationStatus = VERIFIED and not linked to an expense
 *   - LabourRecord    → counted when paymentStatus = DISBURSED and not linked to an expense
 *
 * Extra Packages (WorkPackage rows) are mini-projects inside a project. Their records carry
 * the parent projectId *and* a workPackageId, so:
 *   - original scope   = records with workPackageId = null
 *   - package scope    = records with workPackageId = <package id>
 *   - consolidated     = all records of the project (original + packages, each counted once)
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

export interface PackageFinancials {
  id: string;
  packageCode: string | null;
  packageName: string;
  description: string | null;
  status: string;
  isArchived: boolean;
  archivedAt: Date | null;
  startDate: Date | null;
  endDate: Date | null;
  quotedValue: number;
  allocatedBudget: number;
  spend: SpendBreakdown;
  remainingBudget: number; // signed: negative when the package is over budget
  budgetUtilizationPercent: number;
  expectedProfit: number; // quoted − allocated
  linkedQuotationsTotal: number; // sum of ACCEPTED quotations linked to this package (reference only)
  linkedQuotationsCount: number;
}

export interface ProjectFinancials {
  original: {
    quotedValue: number;
    allocatedBudget: number;
    spend: SpendBreakdown;
    remainingBudget: number;
    expectedProfit: number;
    mainQuotationId: string | null;
  };
  packages: PackageFinancials[];
  consolidated: {
    quotedValue: number;
    allocatedBudget: number;
    actualExpenditure: number;
    disbursedSpend: number;
    breakdown: SpendBreakdown;
    remainingBudget: number; // floored at 0 (legacy semantics)
    remainingBudgetSigned: number; // negative when over budget
    budgetBurnPercent: number;
    expectedProfit: number; // quoted − allocated (NOT realised profit)
    expectedMarginPercent: number;
    clientPaymentsReceived: number;
    outstandingReceivable: number;
    fundingGap: number;
    realizedProfit: number; // collections − actual expenditure (clearly separate concept)
    isOverBudget: boolean;
    budgetOverrunAmount: number;
    hasFundingGap: boolean;
    packagesQuotedValue: number;
    packagesAllocatedBudget: number;
    packageCount: number;
  };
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
  }>;
  expenses: Array<{ amount: number; status: string; category: string; paymentStatus?: string | null; workPackageId?: string | null }>;
  materials: Array<{ totalCost: number; verificationStatus: string; paymentStatus?: string | null; expenseId?: string | null; workPackageId?: string | null }>;
  labour: Array<{ totalWage: number; paymentStatus: string; expenseId?: string | null; workPackageId?: string | null }>;
  payments: Array<{ amountReceived: number }>;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

function emptyBreakdown(): SpendBreakdown {
  return { materials: 0, labour: 0, expenses: 0, miscellaneous: 0, total: 0, disbursed: 0 };
}

function addTo(b: SpendBreakdown, bucket: ExpenseBucket, amount: number, paid: boolean) {
  b[bucket] += amount;
  b.total += amount;
  if (paid) b.disbursed += amount;
}

function finalise(b: SpendBreakdown): SpendBreakdown {
  return {
    materials: round2(b.materials),
    labour: round2(b.labour),
    expenses: round2(b.expenses),
    miscellaneous: round2(b.miscellaneous),
    total: round2(b.total),
    disbursed: round2(b.disbursed),
  };
}

const pct = (num: number, den: number) => (den > 0 ? Number(((num / den) * 100).toFixed(1)) : 0);

export function computeProjectFinancials(input: FinanceInput): ProjectFinancials {
  // Scope key: null => original project, otherwise package id
  const breakdowns = new Map<string | null, SpendBreakdown>();
  const scope = (wpId?: string | null) => {
    const key = wpId || null;
    let b = breakdowns.get(key);
    if (!b) {
      b = emptyBreakdown();
      breakdowns.set(key, b);
    }
    return b;
  };
  const consolidated = emptyBreakdown();

  for (const e of input.expenses) {
    if (e.status !== 'APPROVED') continue;
    const bucket = classifyExpenseCategory(e.category);
    const paid = e.paymentStatus === 'PAID';
    addTo(scope(e.workPackageId), bucket, e.amount, paid);
    addTo(consolidated, bucket, e.amount, paid);
  }
  for (const m of input.materials) {
    if (m.verificationStatus !== 'VERIFIED' || m.expenseId) continue;
    const paid = m.paymentStatus === 'PAID';
    addTo(scope(m.workPackageId), 'materials', m.totalCost, paid);
    addTo(consolidated, 'materials', m.totalCost, paid);
  }
  for (const l of input.labour) {
    if (l.paymentStatus !== 'DISBURSED' || l.expenseId) continue;
    addTo(scope(l.workPackageId), 'labour', l.totalWage, true);
    addTo(consolidated, 'labour', l.totalWage, true);
  }

  // Original scope
  const mainQuote = selectMainContractQuotation(input.quotations);
  const originalQuoted = mainQuote?.grandTotal || 0;
  const originalAllocated = input.budgetTotal || 0;
  const originalSpend = finalise(scope(null));

  // Packages
  const packages: PackageFinancials[] = input.workPackages.map((wp) => {
    const spend = finalise(scope(wp.id));
    const linked = input.quotations.filter((q) => q.workPackageId === wp.id && q.status === 'ACCEPTED');
    const allocated = wp.allocatedBudget || 0;
    const quoted = wp.quotationAmount || 0;
    return {
      id: wp.id,
      packageCode: wp.packageCode,
      packageName: wp.packageName,
      description: wp.description,
      status: wp.status,
      isArchived: Boolean(wp.isArchived),
      archivedAt: wp.archivedAt || null,
      startDate: wp.startDate,
      endDate: wp.endDate,
      quotedValue: quoted,
      allocatedBudget: allocated,
      spend,
      remainingBudget: round2(allocated - spend.total),
      budgetUtilizationPercent: pct(spend.total, allocated),
      expectedProfit: round2(quoted - allocated),
      linkedQuotationsTotal: round2(linked.reduce((s, q) => s + (q.grandTotal || 0), 0)),
      linkedQuotationsCount: linked.length,
    };
  });

  // Archived packages remain part of the consolidated totals: their spend is real history and
  // excluding their quote/budget would distort profit. Deleting is only allowed for empty packages.
  const packagesQuoted = packages.reduce((s, p) => s + p.quotedValue, 0);
  const packagesAllocated = packages.reduce((s, p) => s + p.allocatedBudget, 0);

  const quotedValue = round2(originalQuoted + packagesQuoted);
  const allocatedBudget = round2(originalAllocated + packagesAllocated);
  const finalBreakdown = finalise(consolidated);
  const actualExpenditure = finalBreakdown.total;
  const clientPaymentsReceived = round2(input.payments.reduce((s, p) => s + (p.amountReceived || 0), 0));
  const expectedProfit = round2(quotedValue - allocatedBudget);

  return {
    original: {
      quotedValue: originalQuoted,
      allocatedBudget: originalAllocated,
      spend: originalSpend,
      remainingBudget: round2(originalAllocated - originalSpend.total),
      expectedProfit: round2(originalQuoted - originalAllocated),
      mainQuotationId: mainQuote?.id || null,
    },
    packages,
    consolidated: {
      quotedValue,
      allocatedBudget,
      actualExpenditure,
      disbursedSpend: finalBreakdown.disbursed,
      breakdown: finalBreakdown,
      remainingBudget: Math.max(0, round2(allocatedBudget - actualExpenditure)),
      remainingBudgetSigned: round2(allocatedBudget - actualExpenditure),
      budgetBurnPercent: pct(actualExpenditure, allocatedBudget),
      expectedProfit,
      expectedMarginPercent: pct(expectedProfit, quotedValue),
      clientPaymentsReceived,
      outstandingReceivable: Math.max(0, round2(quotedValue - clientPaymentsReceived)),
      fundingGap: Math.max(0, round2(actualExpenditure - clientPaymentsReceived)),
      realizedProfit: round2(clientPaymentsReceived - actualExpenditure),
      isOverBudget: actualExpenditure > allocatedBudget,
      budgetOverrunAmount: Math.max(0, round2(actualExpenditure - allocatedBudget)),
      hasFundingGap: actualExpenditure > clientPaymentsReceived,
      packagesQuotedValue: round2(packagesQuoted),
      packagesAllocatedBudget: round2(packagesAllocated),
      packageCount: packages.length,
    },
  };
}

/** Prisma `select` fragments shared by every loader so all screens compute from identical data. */
export const financeRecordSelects = {
  quotations: { select: { id: true, quotationNumber: true, status: true, grandTotal: true, createdAt: true, workPackageId: true } },
  workPackages: {
    select: {
      id: true, packageCode: true, packageName: true, description: true, status: true,
      allocatedBudget: true, quotationAmount: true, isArchived: true, archivedAt: true, startDate: true, endDate: true,
    },
    orderBy: { createdAt: 'asc' as const },
  },
  expenses: { select: { amount: true, status: true, category: true, paymentStatus: true, workPackageId: true } },
  materialRecords: { select: { totalCost: true, verificationStatus: true, paymentStatus: true, expenseId: true, workPackageId: true } },
  labourRecords: { select: { totalWage: true, paymentStatus: true, expenseId: true, workPackageId: true } },
  clientPayments: { select: { amountReceived: true } },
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

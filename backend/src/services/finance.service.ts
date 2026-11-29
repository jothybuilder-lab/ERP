import { prisma } from '../lib/prisma';
import {
  computeProjectFinancials,
  financeInputFromProject,
  financeRecordSelects,
  effectiveLabourApproval,
  SpendBreakdown,
  PackageFinancials,
} from './projectFinance';

export interface ProjectFinancialSummary {
  id: string;
  projectCode: string;
  projectName: string;
  status: string;
  siteAddress: string;
  plannedStartDate: Date;
  plannedEndDate: Date;
  clientName: string;
  clientPhone: string;
  finalAcceptedQuotation: number; // Total Quoted Value (main contract + Extra Packages)
  allocatedBudget: number;        // Total Allocated Budget (main + Extra Packages)
  actualExpenditure: number;      // E_approved (all scopes, counted once)
  actualDisbursedSpend: number;   // E_paid
  clientPaymentsReceived: number; // C_received = Σ recorded ClientPayment.amountReceived
  outstandingReceivable: number;  // R_client
  budgetRemaining: number;        // B_remaining (floored at 0)
  budgetBurnPercent: number;      // Burn rate %
  fundingGap: number;             // Δ_funding
  projectedProfit: number;        // Expected Profit = Quoted − Allocated
  projectedMarginPercent: number; // Expected Margin %
  realizedProfit: number;         // Collections − Actual Expenditure (separate concept)
  isOverBudget: boolean;
  budgetOverrunAmount: number;
  hasFundingGap: boolean;
  isPaymentOverdue: boolean;
  daysOverdue: number;
  // Consolidation detail (original contract + Extra Packages)
  originalQuotedValue: number;
  originalAllocatedBudget: number;
  packagesQuotedValue: number;
  packagesAllocatedBudget: number;
  packageCount: number;
  expectedProfit: number; // == projectedProfit (Quoted − Allocated)
  budgetRemainingSigned: number; // Allocated − Actual (negative when over budget)
  categoryBreakdown: SpendBreakdown;
  packages: PackageFinancials[];
}

/** Approval vs payment split for all spend records (expenses + materials + labour). Amounts in INR. */
export interface PaymentOverview {
  totalSubmitted: number;
  totalApproved: number;
  totalRejected: number;
  totalPending: number;
  /** Approved but not yet confirmed as paid — NOT a completed payment. */
  totalApprovedUnpaid: number;
  totalPaid: number;
  counts: { submitted: number; approved: number; rejected: number; pending: number; approvedUnpaid: number; paid: number };
  bySource: Record<'expenses' | 'materials' | 'labour', { submitted: number; approved: number; rejected: number; approvedUnpaid: number; paid: number }>;
}

export interface AdminDashboardOverviewData {
  metrics: {
    totalProjects: number;
    notStartedProjects: number;
    ongoingProjects: number;
    completedProjects: number;
    totalAllocatedBudget: number;
    totalActualExpenditure: number;
    totalDisbursedSpend: number;
    totalClientPaymentsReceived: number;
    totalOutstandingClientReceivables: number;
    totalBudgetRemaining: number;
    totalCompanyFundingGap: number;
    totalProjectedProfit: number;
    totalRealizedProfit: number;
    overallBurnPercent: number;
  };
  alerts: {
    budgetExceeded: Array<{
      projectId: string;
      projectCode: string;
      projectName: string;
      allocatedBudget: number;
      actualExpenditure: number;
      overrunAmount: number;
      severity: 'CRITICAL';
    }>;
    fundingGap: Array<{
      projectId: string;
      projectCode: string;
      projectName: string;
      actualExpenditure: number;
      clientPaymentsReceived: number;
      fundingGapAmount: number;
      severity: 'WARNING';
    }>;
    paymentOverdue: Array<{
      projectId: string;
      projectCode: string;
      projectName: string;
      clientName: string;
      clientPhone: string;
      outstandingReceivable: number;
      plannedEndDate: string;
      daysOverdue: number;
      severity: 'WARNING';
    }>;
    pendingActionCounts: {
      pendingExpenses: number;
      pendingMaterials: number;
      unpaidExpenses: number;
      unpaidMaterials: number;
      totalPendingApprovals: number;
    };
  };
  projectBreakdown: ProjectFinancialSummary[];
  charts: {
    budgetVsActualVsCollection: Array<{
      projectCode: string;
      projectName: string;
      quoted: number;
      budget: number;
      expenditure: number;
      collection: number;
    }>;
    /** Exactly four buckets: Materials, Labour, Expenses, Miscellaneous / Others (portfolio-wide). */
    categoryBreakdown: Array<{ key: string; category: string; amount: number; percentage: number }>;
    expenseCategories: Array<{
      category: string;
      amount: number;
      count: number;
      percentage: number;
    }>;
    materialCategories: Array<{
      category: string;
      totalCost: number;
      totalQuantity: number;
      percentage: number;
      itemsCount: number;
    }>;
    labourCosts: Array<{
      tradeType: string;
      totalWage: number;
      workerCount: number;
      percentage: number;
    }>;
  };
}

export const CATEGORY_BUCKETS: Array<{ key: 'materials' | 'labour' | 'expenses' | 'miscellaneous'; label: string }> = [
  { key: 'materials', label: 'Materials' },
  { key: 'labour', label: 'Labour' },
  { key: 'expenses', label: 'Expenses' },
  { key: 'miscellaneous', label: 'Miscellaneous / Others' },
];

/** Converts a SpendBreakdown into the four-slice chart dataset with automatic percentages. */
export function toCategorySlices(b: SpendBreakdown) {
  return CATEGORY_BUCKETS.map(({ key, label }) => ({
    key,
    category: label,
    amount: b[key],
    percentage: b.total > 0 ? Number(((b[key] / b.total) * 100).toFixed(1)) : 0,
  }));
}

const projectFinanceInclude = {
  client: true,
  ...financeRecordSelects,
};

function buildSummary(project: any, now: Date): ProjectFinancialSummary {
  const f = computeProjectFinancials(financeInputFromProject(project));
  const c = f.consolidated;
  const isPastDue = new Date(project.plannedEndDate) < now;
  const isPaymentOverdue = isPastDue && c.outstandingReceivable > 0;
  const daysOverdue = isPaymentOverdue
    ? Math.floor((now.getTime() - new Date(project.plannedEndDate).getTime()) / (1000 * 60 * 60 * 24))
    : 0;

  return {
    id: project.id,
    projectCode: project.projectCode,
    projectName: project.projectName,
    status: project.status,
    siteAddress: project.siteAddress,
    plannedStartDate: project.plannedStartDate,
    plannedEndDate: project.plannedEndDate,
    clientName: project.client?.name || 'Unknown Client',
    clientPhone: project.client?.phone || 'N/A',
    finalAcceptedQuotation: c.quotedValue,
    allocatedBudget: c.allocatedBudget,
    actualExpenditure: c.actualExpenditure,
    actualDisbursedSpend: c.disbursedSpend,
    clientPaymentsReceived: c.clientPaymentsReceived,
    outstandingReceivable: c.outstandingReceivable,
    budgetRemaining: c.remainingBudget,
    budgetBurnPercent: c.budgetBurnPercent,
    fundingGap: c.fundingGap,
    projectedProfit: c.expectedProfit,
    projectedMarginPercent: c.expectedMarginPercent,
    realizedProfit: c.realizedProfit,
    isOverBudget: c.isOverBudget,
    budgetOverrunAmount: c.budgetOverrunAmount,
    hasFundingGap: c.hasFundingGap,
    isPaymentOverdue,
    daysOverdue,
    originalQuotedValue: f.original.quotedValue,
    originalAllocatedBudget: f.original.allocatedBudget,
    packagesQuotedValue: c.packagesQuotedValue,
    packagesAllocatedBudget: c.packagesAllocatedBudget,
    packageCount: c.packageCount,
    expectedProfit: c.expectedProfit,
    budgetRemainingSigned: c.remainingBudgetSigned,
    categoryBreakdown: c.breakdown,
    packages: f.packages,
  };
}

export class FinanceService {
  /**
   * Consolidated financial metrics for a single project (original contract + Extra Packages).
   * Client collections = sum of recorded ClientPayment rows (never the quotation amount).
   */
  static async calculateProjectFinancials(projectId: string): Promise<ProjectFinancialSummary | null> {
    const project = await prisma.project.findUnique({
      where: { id: projectId },
      include: projectFinanceInclude,
    });
    if (!project) return null;
    return buildSummary(project, new Date());
  }

  /**
   * Approval vs payment totals computed straight from the records (never from cached figures).
   * Materials / labour that were already converted into an Expense (expenseId set) are skipped so the
   * same money is not counted twice — the same rule the project financials use.
   */
  static async getPaymentOverview(projectId?: string): Promise<PaymentOverview> {
    const where: any = projectId ? { projectId } : {};
    const [expenses, materials, labour] = await Promise.all([
      prisma.expense.findMany({ where, select: { amount: true, status: true, paymentStatus: true } }),
      prisma.materialRecord.findMany({ where: { ...where, expenseId: null }, select: { totalCost: true, verificationStatus: true, paymentStatus: true } }),
      prisma.labourRecord.findMany({ where: { ...where, expenseId: null }, select: { totalWage: true, approvalStatus: true, paymentStatus: true } }),
    ]);

    type Row = { amount: number; approval: 'PENDING' | 'APPROVED' | 'REJECTED'; paid: boolean };
    const norm = (st: string): 'PENDING' | 'APPROVED' | 'REJECTED' => (st === 'APPROVED' ? 'APPROVED' : st === 'REJECTED' ? 'REJECTED' : 'PENDING');
    const sources: Record<'expenses' | 'materials' | 'labour', Row[]> = {
      expenses: expenses.map((e) => ({ amount: e.amount || 0, approval: norm(e.status), paid: e.paymentStatus === 'PAID' })),
      materials: materials.map((m) => ({ amount: m.totalCost || 0, approval: norm(m.verificationStatus === 'VERIFIED' ? 'APPROVED' : m.verificationStatus), paid: m.paymentStatus === 'PAID' })),
      labour: labour.map((l) => ({ amount: l.totalWage || 0, approval: effectiveLabourApproval(l), paid: l.paymentStatus === 'DISBURSED' })),
    };

    const round = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
    const out: PaymentOverview = {
      totalSubmitted: 0, totalApproved: 0, totalRejected: 0, totalPending: 0, totalApprovedUnpaid: 0, totalPaid: 0,
      counts: { submitted: 0, approved: 0, rejected: 0, pending: 0, approvedUnpaid: 0, paid: 0 },
      bySource: {
        expenses: { submitted: 0, approved: 0, rejected: 0, approvedUnpaid: 0, paid: 0 },
        materials: { submitted: 0, approved: 0, rejected: 0, approvedUnpaid: 0, paid: 0 },
        labour: { submitted: 0, approved: 0, rejected: 0, approvedUnpaid: 0, paid: 0 },
      },
    };
    (Object.keys(sources) as Array<keyof typeof sources>).forEach((key) => {
      for (const r of sources[key]) {
        const b = out.bySource[key];
        b.submitted += r.amount; out.totalSubmitted += r.amount; out.counts.submitted++;
        if (r.approval === 'APPROVED') {
          b.approved += r.amount; out.totalApproved += r.amount; out.counts.approved++;
          if (r.paid) { b.paid += r.amount; out.totalPaid += r.amount; out.counts.paid++; }
          else { b.approvedUnpaid += r.amount; out.totalApprovedUnpaid += r.amount; out.counts.approvedUnpaid++; }
        } else if (r.approval === 'REJECTED') {
          b.rejected += r.amount; out.totalRejected += r.amount; out.counts.rejected++;
        } else {
          out.totalPending += r.amount; out.counts.pending++;
        }
      }
    });
    out.totalSubmitted = round(out.totalSubmitted); out.totalApproved = round(out.totalApproved);
    out.totalRejected = round(out.totalRejected); out.totalPending = round(out.totalPending);
    out.totalApprovedUnpaid = round(out.totalApprovedUnpaid); out.totalPaid = round(out.totalPaid);
    (Object.keys(out.bySource) as Array<keyof typeof out.bySource>).forEach((k) => {
      const b = out.bySource[k];
      b.submitted = round(b.submitted); b.approved = round(b.approved); b.rejected = round(b.rejected);
      b.approvedUnpaid = round(b.approvedUnpaid); b.paid = round(b.paid);
    });
    return out;
  }

  /**
   * Generate complete Executive Overview for the Admin Dashboard / Financial Overview.
   */
  static async getAdminDashboardOverview(): Promise<AdminDashboardOverviewData> {
    const projects = await prisma.project.findMany({
      include: projectFinanceInclude,
      orderBy: { createdAt: 'desc' },
    });

    const now = new Date();
    const projectSummaries = projects.map((p) => buildSummary(p, now));

    const sum = (fn: (p: ProjectFinancialSummary) => number) => projectSummaries.reduce((s, p) => s + fn(p), 0);
    const totalAllocatedBudget = sum((p) => p.allocatedBudget);
    const totalActualExpenditure = sum((p) => p.actualExpenditure);
    const totalDisbursedSpend = sum((p) => p.actualDisbursedSpend);
    const totalClientPaymentsReceived = sum((p) => p.clientPaymentsReceived);
    const totalOutstandingClientReceivables = sum((p) => p.outstandingReceivable);
    const totalCompanyFundingGap = sum((p) => p.fundingGap);
    const totalProjectedProfit = sum((p) => p.projectedProfit);

    const budgetExceededAlerts: AdminDashboardOverviewData['alerts']['budgetExceeded'] = [];
    const fundingGapAlerts: AdminDashboardOverviewData['alerts']['fundingGap'] = [];
    const paymentOverdueAlerts: AdminDashboardOverviewData['alerts']['paymentOverdue'] = [];

    for (const p of projectSummaries) {
      if (p.isOverBudget) {
        budgetExceededAlerts.push({
          projectId: p.id,
          projectCode: p.projectCode,
          projectName: p.projectName,
          allocatedBudget: p.allocatedBudget,
          actualExpenditure: p.actualExpenditure,
          overrunAmount: p.budgetOverrunAmount,
          severity: 'CRITICAL',
        });
      }
      if (p.hasFundingGap) {
        fundingGapAlerts.push({
          projectId: p.id,
          projectCode: p.projectCode,
          projectName: p.projectName,
          actualExpenditure: p.actualExpenditure,
          clientPaymentsReceived: p.clientPaymentsReceived,
          fundingGapAmount: p.fundingGap,
          severity: 'WARNING',
        });
      }
      if (p.isPaymentOverdue) {
        paymentOverdueAlerts.push({
          projectId: p.id,
          projectCode: p.projectCode,
          projectName: p.projectName,
          clientName: p.clientName,
          clientPhone: p.clientPhone,
          outstandingReceivable: p.outstandingReceivable,
          plannedEndDate: new Date(p.plannedEndDate).toISOString(),
          daysOverdue: p.daysOverdue,
          severity: 'WARNING',
        });
      }
    }

    const [pendingExpensesCount, pendingMaterialsCount, unpaidExpensesCount, unpaidMaterialsCount] = await Promise.all([
      prisma.expense.count({ where: { status: 'PENDING' } }),
      prisma.materialRecord.count({ where: { verificationStatus: 'PENDING' } }),
      prisma.expense.count({ where: { status: 'APPROVED', paymentStatus: 'UNPAID' } }),
      prisma.materialRecord.count({ where: { verificationStatus: 'VERIFIED', paymentStatus: 'UNPAID' } }),
    ]);

    // Chart 1: Quoted vs Budget vs Actual vs Collection per project (consolidated incl. packages)
    const budgetVsActualVsCollection = projectSummaries.map((p) => ({
      projectCode: p.projectCode,
      projectName: p.projectName,
      quoted: p.finalAcceptedQuotation,
      budget: p.allocatedBudget,
      expenditure: p.actualExpenditure,
      collection: p.clientPaymentsReceived,
    }));

    // Chart 2: Four-bucket category breakdown (portfolio-wide).
    // Per-project buckets are available in projectBreakdown[].categoryBreakdown.
    const portfolioBreakdown: SpendBreakdown = projectSummaries.reduce(
      (acc, p) => ({
        materials: acc.materials + p.categoryBreakdown.materials,
        labour: acc.labour + p.categoryBreakdown.labour,
        expenses: acc.expenses + p.categoryBreakdown.expenses,
        miscellaneous: acc.miscellaneous + p.categoryBreakdown.miscellaneous,
        total: acc.total + p.categoryBreakdown.total,
        disbursed: acc.disbursed + p.categoryBreakdown.disbursed,
      }),
      { materials: 0, labour: 0, expenses: 0, miscellaneous: 0, total: 0, disbursed: 0 }
    );
    const categoryBreakdown = toCategorySlices(portfolioBreakdown);

    // Raw approved expense categories (kept for backward compatibility of the API contract)
    const approvedExpensesList = await prisma.expense.findMany({
      where: { status: 'APPROVED' },
      select: { category: true, amount: true },
    });
    const expenseCategoryMap: Record<string, { amount: number; count: number }> = {};
    for (const exp of approvedExpensesList) {
      const cat = exp.category || 'MISCELLANEOUS';
      if (!expenseCategoryMap[cat]) expenseCategoryMap[cat] = { amount: 0, count: 0 };
      expenseCategoryMap[cat].amount += exp.amount;
      expenseCategoryMap[cat].count += 1;
    }
    const totalApprovedExpenseAmount = approvedExpensesList.reduce((s, e) => s + e.amount, 0);
    const expenseCategories = Object.entries(expenseCategoryMap)
      .map(([category, val]) => ({
        category,
        amount: val.amount,
        count: val.count,
        percentage:
          totalApprovedExpenseAmount > 0 ? Number(((val.amount / totalApprovedExpenseAmount) * 100).toFixed(1)) : 0,
      }))
      .sort((a, b) => b.amount - a.amount);

    // Chart 3: Material category costs & quantities across verified materials
    const verifiedMaterialsList = await prisma.materialRecord.findMany({
      where: { verificationStatus: 'VERIFIED' },
      select: { materialCategory: true, totalCost: true, quantity: true },
    });

    const totalVerifiedMaterialCost = verifiedMaterialsList.reduce((acc, m) => acc + m.totalCost, 0);
    const materialCategoryMap: Record<string, { totalCost: number; totalQuantity: number; count: number }> = {
      Cement: { totalCost: 0, totalQuantity: 0, count: 0 },
      Sand: { totalCost: 0, totalQuantity: 0, count: 0 },
      Steel: { totalCost: 0, totalQuantity: 0, count: 0 },
      Bricks: { totalCost: 0, totalQuantity: 0, count: 0 },
      Electrical: { totalCost: 0, totalQuantity: 0, count: 0 },
      Plumbing: { totalCost: 0, totalQuantity: 0, count: 0 },
      Flooring: { totalCost: 0, totalQuantity: 0, count: 0 },
      Other: { totalCost: 0, totalQuantity: 0, count: 0 },
    };

    for (const m of verifiedMaterialsList) {
      const cat = m.materialCategory in materialCategoryMap ? m.materialCategory : 'Other';
      materialCategoryMap[cat].totalCost += m.totalCost;
      materialCategoryMap[cat].totalQuantity += m.quantity;
      materialCategoryMap[cat].count += 1;
    }

    const materialCategories = Object.entries(materialCategoryMap)
      .map(([category, data]) => ({
        category,
        totalCost: data.totalCost,
        totalQuantity: data.totalQuantity,
        percentage:
          totalVerifiedMaterialCost > 0 ? Number(((data.totalCost / totalVerifiedMaterialCost) * 100).toFixed(1)) : 0,
        itemsCount: data.count,
      }))
      .sort((a, b) => b.totalCost - a.totalCost);

    // Chart 4: Labour cost breakdown
    const labourRecords = await prisma.labourRecord.findMany({
      select: { tradeType: true, totalWage: true, workerCount: true },
    });

    const totalLabourWage = labourRecords.reduce((s, l) => s + l.totalWage, 0);
    const labourMap: Record<string, { totalWage: number; workerCount: number }> = {};
    for (const l of labourRecords) {
      const trade = l.tradeType || 'General Worker';
      if (!labourMap[trade]) {
        labourMap[trade] = { totalWage: 0, workerCount: 0 };
      }
      labourMap[trade].totalWage += l.totalWage;
      labourMap[trade].workerCount += l.workerCount;
    }

    const labourCosts = Object.entries(labourMap)
      .map(([tradeType, data]) => ({
        tradeType,
        totalWage: data.totalWage,
        workerCount: data.workerCount,
        percentage: totalLabourWage > 0 ? Number(((data.totalWage / totalLabourWage) * 100).toFixed(1)) : 0,
      }))
      .sort((a, b) => b.totalWage - a.totalWage);

    const totalBudgetRemaining = Math.max(0, totalAllocatedBudget - totalActualExpenditure);
    const overallBurnPercent =
      totalAllocatedBudget > 0 ? Number(((totalActualExpenditure / totalAllocatedBudget) * 100).toFixed(1)) : 0;
    const totalRealizedProfit = totalClientPaymentsReceived - totalActualExpenditure;

    return {
      metrics: {
        totalProjects: projects.length,
        notStartedProjects: projects.filter((p) => p.status === 'Not Started').length,
        ongoingProjects: projects.filter((p) => p.status === 'Ongoing').length,
        completedProjects: projects.filter((p) => p.status === 'Completed').length,
        totalAllocatedBudget,
        totalActualExpenditure,
        totalDisbursedSpend,
        totalClientPaymentsReceived,
        totalOutstandingClientReceivables,
        totalBudgetRemaining,
        totalCompanyFundingGap,
        totalProjectedProfit,
        totalRealizedProfit,
        overallBurnPercent,
      },
      alerts: {
        budgetExceeded: budgetExceededAlerts,
        fundingGap: fundingGapAlerts,
        paymentOverdue: paymentOverdueAlerts,
        pendingActionCounts: {
          pendingExpenses: pendingExpensesCount,
          pendingMaterials: pendingMaterialsCount,
          unpaidExpenses: unpaidExpensesCount,
          unpaidMaterials: unpaidMaterialsCount,
          totalPendingApprovals: pendingExpensesCount + pendingMaterialsCount,
        },
      },
      projectBreakdown: projectSummaries,
      charts: {
        budgetVsActualVsCollection,
        categoryBreakdown,
        expenseCategories,
        materialCategories,
        labourCosts,
      },
    };
  }

  /**
   * Get detailed records for a specific material category (e.g. Cement, Sand, Steel, Bricks)
   * for drilldown in the dashboard chart modal.
   */
  static async getMaterialCategoryDrilldown(category: string, projectId?: string) {
    const whereClause: any = {
      materialCategory: category,
      verificationStatus: 'VERIFIED',
    };

    if (projectId) {
      whereClause.projectId = projectId;
    }

    const records = await prisma.materialRecord.findMany({
      where: whereClause,
      include: {
        project: { select: { id: true, projectCode: true, projectName: true } },
        workPackage: { select: { id: true, packageCode: true, packageName: true } },
        recordedBy: { select: { id: true, fullName: true } },
        verifiedBy: { select: { id: true, fullName: true } },
      },
      orderBy: { deliveryDate: 'desc' },
    });

    const totalCost = records.reduce((s, r) => s + r.totalCost, 0);
    const totalQuantity = records.reduce((s, r) => s + r.quantity, 0);

    return {
      category,
      totalCost,
      totalQuantity,
      count: records.length,
      records,
    };
  }

  /**
   * Get detailed records for a specific expense category (e.g. TRANSPORT, FUEL, FOOD)
   * for drilldown in the dashboard chart modal.
   */
  static async getExpenseCategoryDrilldown(category: string, projectId?: string) {
    const whereClause: any = {
      category: category.toUpperCase(),
      status: 'APPROVED',
    };

    if (projectId) {
      whereClause.projectId = projectId;
    }

    const records = await prisma.expense.findMany({
      where: whereClause,
      include: {
        project: { select: { id: true, projectCode: true, projectName: true } },
        workPackage: { select: { id: true, packageCode: true, packageName: true } },
        submittedBy: { select: { id: true, fullName: true } },
        reviewedBy: { select: { id: true, fullName: true } },
      },
      orderBy: { expenseDate: 'desc' },
    });

    const totalAmount = records.reduce((s, r) => s + r.amount, 0);

    return {
      category: category.toUpperCase(),
      totalAmount,
      count: records.length,
      records,
    };
  }
}

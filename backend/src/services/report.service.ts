import { buildReportWorkbook } from './excelReport';
import { prisma } from '../lib/prisma';
import { FinanceService } from './finance.service';
import { amountToEnglishWords, formatInrCurrency } from '../utils/numberToWords';
import { renderReportPdf, sanitizeReportDataForSiteEngineer } from '../pdf/reportPdf';
import { effectiveLabourApproval, normaliseWorkspaceId } from './projectFinance';

export type ReportType =
  | 'COMPLETE_EXPENSE'
  | 'LABOUR'
  | 'MATERIALS'
  | 'CLIENT_PAYMENTS'
  | 'PROJECT_SUMMARY'
  // Legacy backward-compatibility
  | 'FINANCIAL_SUMMARY'
  | 'EXPENSES';

export type ReportPeriod = 'daily' | 'weekly' | 'monthly' | 'yearly' | 'all';

export interface ReportFilterOptions {
  projectId: string;
  reportType: ReportType;
  period?: ReportPeriod;
  date?: string; // YYYY-MM-DD for daily
  startDate?: string;
  endDate?: string;
  /** Workspace: omitted / 'MAIN' = main project only; otherwise one Extra Work Package of this project. */
  workPackageId?: string | null;
}

/** Thrown when the requested Extra Work Package is not part of the requested project (→ HTTP 404). */
export class ReportScopeError extends Error {
  statusCode = 404;
}

/** Rejected labour entries are not expenses: never listed or totalled in reports. */
const REJECTED_LABOUR_EXCLUDED = { NOT: [{ approvalStatus: 'REJECTED' }, { paymentStatus: 'REJECTED' }] };

type PaySplit = { approved: number; paid: number; approvedUnpaid: number; pending: number };
const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
function splitPay(rows: Array<{ amount: number; approved: boolean; paid: boolean }>): PaySplit {
  const out: PaySplit = { approved: 0, paid: 0, approvedUnpaid: 0, pending: 0 };
  for (const r of rows) {
    if (!r.approved) out.pending += r.amount;
    else if (r.paid) { out.approved += r.amount; out.paid += r.amount; }
    else { out.approved += r.amount; out.approvedUnpaid += r.amount; }
  }
  return { approved: r2(out.approved), paid: r2(out.paid), approvedUnpaid: r2(out.approvedUnpaid), pending: r2(out.pending) };
}
const labourPaySplit = (rows: any[]) =>
  splitPay(rows.map((l) => ({ amount: l.totalWage || 0, approved: effectiveLabourApproval(l) === 'APPROVED', paid: l.paymentStatus === 'DISBURSED' })));
const materialPaySplit = (rows: any[]) =>
  splitPay(rows.map((m) => ({ amount: m.totalCost || 0, approved: m.verificationStatus === 'VERIFIED', paid: m.paymentStatus === 'PAID' })));
const expensePaySplit = (rows: any[]) =>
  splitPay(rows.map((e) => ({ amount: e.amount || 0, approved: e.status === 'APPROVED', paid: e.paymentStatus === 'PAID' })));

export class ReportService {
  /**
   * Helper to resolve Date range for Daily, Weekly, Monthly, Yearly, or All-Time.
   */
  static resolveDateRange(period?: ReportPeriod, specificDate?: string, startDate?: string, endDate?: string) {
    if (startDate && endDate) {
      const start = new Date(startDate);
      start.setHours(0, 0, 0, 0);
      const end = new Date(endDate);
      end.setHours(23, 59, 59, 999);
      return { start, end };
    }

    const now = new Date();

    if (period === 'daily') {
      const d = specificDate ? new Date(specificDate) : now;
      const start = new Date(d);
      start.setHours(0, 0, 0, 0);
      const end = new Date(d);
      end.setHours(23, 59, 59, 999);
      return { start, end };
    }

    if (period === 'weekly') {
      const d = specificDate ? new Date(specificDate) : now;
      const day = d.getDay();
      const diffToMonday = d.getDate() - day + (day === 0 ? -6 : 1);
      const start = new Date(d.setDate(diffToMonday));
      start.setHours(0, 0, 0, 0);
      const end = new Date(start);
      end.setDate(start.getDate() + 6);
      end.setHours(23, 59, 59, 999);
      return { start, end };
    }

    if (period === 'monthly') {
      const d = specificDate ? new Date(specificDate) : now;
      const start = new Date(d.getFullYear(), d.getMonth(), 1);
      const end = new Date(d.getFullYear(), d.getMonth() + 1, 0, 23, 59, 59, 999);
      return { start, end };
    }

    if (period === 'yearly') {
      const d = specificDate ? new Date(specificDate) : now;
      const start = new Date(d.getFullYear(), 0, 1);
      const end = new Date(d.getFullYear(), 11, 31, 23, 59, 59, 999);
      return { start, end };
    }

    // Default 'all'
    return { start: new Date(1970, 0, 1), end: new Date(2099, 11, 31) };
  }

  /**
   * Retrieve structured data for any report type with strict role-based data stripping
   */
  static async getReportData(options: ReportFilterOptions, userRole: 'ADMIN' | 'SITE_ENGINEER') {
    const data = await this.buildReportData(options, userRole);
    // Single server-side gate: Site Engineers never receive quoted values, budgets, profit or client payments
    // (applies to JSON, PDF and Excel alike).
    return userRole === 'ADMIN' ? data : sanitizeReportDataForSiteEngineer(data);
  }

  private static async buildReportData(options: ReportFilterOptions, userRole: 'ADMIN' | 'SITE_ENGINEER') {
    const { projectId, period = 'all' } = options;
    const reportType = (options.reportType?.toUpperCase() || 'COMPLETE_EXPENSE') as ReportType;
    const { start, end } = this.resolveDateRange(period, options.date, options.startDate, options.endDate);

    const project = await prisma.project.findUnique({
      where: { id: projectId },
      include: {
        client: true,
        budgets: {
          include: {
            revisions: {
              orderBy: { createdAt: 'desc' },
              include: { changedBy: { select: { fullName: true } } },
            },
          },
        },
        workPackages: true,
      },
    });

    if (!project) {
      throw new ReportScopeError(`Project with ID ${projectId} not found.`);
    }

    // Workspace scope: every record query and every financial figure below is limited to ONE
    // workspace (main project or one Extra Work Package). Workspaces are never mixed in a report.
    const workPackageId = normaliseWorkspaceId(options.workPackageId);
    const selectedPackage = workPackageId ? project.workPackages.find((wp) => wp.id === workPackageId) : null;
    if (workPackageId && !selectedPackage) {
      throw new ReportScopeError('Extra Work Package not found in this project.');
    }
    const ws = { workPackageId };
    const workspace = selectedPackage
      ? {
          kind: 'PACKAGE' as const,
          workPackageId: selectedPackage.id,
          packageCode: selectedPackage.packageCode,
          packageName: selectedPackage.packageName,
          description: selectedPackage.description,
          status: selectedPackage.status,
          startDate: selectedPackage.startDate,
          endDate: selectedPackage.endDate,
          label: `Extra Work Package: ${selectedPackage.packageName}${selectedPackage.packageCode ? ` (${selectedPackage.packageCode})` : ''}`,
        }
      : { kind: 'MAIN' as const, workPackageId: null, packageCode: null, packageName: null, label: 'Main Project (original contract only)' };

    const rawFinancials = await FinanceService.calculateProjectFinancials(projectId, workPackageId);

    // Sanitize financials strictly based on user role (zero leak to Site Engineers)
    const financials = userRole === 'ADMIN'
      ? rawFinancials
      : rawFinancials
      ? {
          ...rawFinancials,
          finalAcceptedQuotation: undefined,
          clientPaymentsReceived: undefined,
          outstandingReceivable: undefined,
          fundingGap: undefined,
          projectedProfit: undefined,
          projectedMarginPercent: undefined,
          realizedProfit: undefined,
        }
      : null;

    // 1. COMPLETE_EXPENSE (Labour + Materials in separate tables, plus combined total)
    if (reportType === 'COMPLETE_EXPENSE') {
      const [labourRecords, materialRecords, generalExpenses] = await Promise.all([
        prisma.labourRecord.findMany({
          where: {
            projectId,
            ...ws,
            workDate: { gte: start, lte: end },
            ...REJECTED_LABOUR_EXCLUDED,
          },
          include: {
            workPackage: { select: { packageName: true, packageCode: true } },
            recordedBy: { select: { fullName: true } },
            reviewedBy: { select: { fullName: true } },
          },
          orderBy: { workDate: 'desc' },
        }),
        prisma.materialRecord.findMany({
          where: {
            projectId,
            ...ws,
            deliveryDate: { gte: start, lte: end },
            verificationStatus: { not: 'REJECTED' },
          },
          include: {
            workPackage: { select: { packageName: true, packageCode: true } },
            recordedBy: { select: { fullName: true } },
            verifiedBy: { select: { fullName: true } },
          },
          orderBy: { deliveryDate: 'desc' },
        }),
        prisma.expense.findMany({
          where: {
            projectId,
            ...ws,
            expenseDate: { gte: start, lte: end },
            status: 'APPROVED',
          },
          include: {
            workPackage: { select: { packageName: true, packageCode: true } },
            submittedBy: { select: { fullName: true } },
            reviewedBy: { select: { fullName: true } },
            paymentVerifiedBy: { select: { fullName: true } },
          },
          orderBy: { expenseDate: 'desc' },
        }),
      ]);

      const totalLabourWages = labourRecords.reduce((sum, l) => sum + (l.totalWage || 0), 0);
      const totalWorkers = labourRecords.reduce((sum, l) => sum + (l.workerCount || 0), 0);
      const totalMaterialCost = materialRecords.reduce((sum, m) => sum + (m.totalCost || 0), 0);
      const totalGeneralExpenses = generalExpenses.reduce((sum, e) => sum + (e.amount || 0), 0);
      const combinedTotalExpenses = totalLabourWages + totalMaterialCost + totalGeneralExpenses;

      return {
        reportType: 'COMPLETE_EXPENSE',
        period,
        project,
        workspace,
        financials,
        labourRecords,
        materialRecords,
        generalExpenses,
        summary: {
          totalLabourWages,
          totalWorkers,
          totalLabourEntries: labourRecords.length,
          totalMaterialCost,
          totalMaterialsCount: materialRecords.length,
          totalGeneralExpenses,
          combinedTotalExpenses,
          payment: {
            labour: labourPaySplit(labourRecords),
            materials: materialPaySplit(materialRecords),
            general: expensePaySplit(generalExpenses),
          },
        },
        dateRange: { start, end },
      };
    }

    // 2. LABOUR Expense Report
    if (reportType === 'LABOUR') {
      const labourRecords = await prisma.labourRecord.findMany({
        where: {
          projectId,
          ...ws,
          workDate: { gte: start, lte: end },
          ...REJECTED_LABOUR_EXCLUDED,
        },
        include: {
          workPackage: { select: { packageName: true, packageCode: true } },
          recordedBy: { select: { fullName: true } },
          reviewedBy: { select: { fullName: true } },
        },
        orderBy: { workDate: 'desc' },
      });

      const totalWages = labourRecords.reduce((sum, l) => sum + (l.totalWage || 0), 0);
      const totalWorkers = labourRecords.reduce((sum, l) => sum + (l.workerCount || 0), 0);

      const tradeMap: Record<string, { wages: number; workers: number }> = {};
      labourRecords.forEach((l) => {
        const t = l.tradeType || 'General Labour';
        if (!tradeMap[t]) tradeMap[t] = { wages: 0, workers: 0 };
        tradeMap[t].wages += l.totalWage || 0;
        tradeMap[t].workers += l.workerCount || 0;
      });

      return {
        reportType: 'LABOUR',
        period,
        project,
        workspace,
        financials,
        records: labourRecords,
        summary: {
          totalRecords: labourRecords.length,
          totalWages,
          totalWorkers,
          tradeBreakdown: tradeMap,
          payment: labourPaySplit(labourRecords),
        },
        dateRange: { start, end },
      };
    }

    // 3. MATERIAL Expense Report
    if (reportType === 'MATERIALS') {
      const materials = await prisma.materialRecord.findMany({
        where: {
          projectId,
          ...ws,
          deliveryDate: { gte: start, lte: end },
          verificationStatus: { not: 'REJECTED' },
        },
        include: {
          workPackage: { select: { packageName: true, packageCode: true } },
          recordedBy: { select: { fullName: true } },
          verifiedBy: { select: { fullName: true } },
        },
        orderBy: { deliveryDate: 'desc' },
      });

      const totalCost = materials.reduce((sum, m) => sum + (m.totalCost || 0), 0);
      const verifiedCost = materials.filter((m) => m.verificationStatus === 'VERIFIED').reduce((sum, m) => sum + (m.totalCost || 0), 0);
      const paidCost = materials.filter((m) => m.paymentStatus === 'PAID').reduce((sum, m) => sum + (m.totalCost || 0), 0);

      const categoryMap: Record<string, { cost: number; quantity: number }> = {};
      materials.forEach((m) => {
        const cat = m.materialCategory || 'Other';
        if (!categoryMap[cat]) categoryMap[cat] = { cost: 0, quantity: 0 };
        categoryMap[cat].cost += m.totalCost || 0;
        categoryMap[cat].quantity += m.quantity || 0;
      });

      return {
        reportType: 'MATERIALS',
        period,
        project,
        workspace,
        financials,
        records: materials,
        summary: {
          totalRecords: materials.length,
          totalCost,
          verifiedCost,
          paidCost,
          categoryBreakdown: categoryMap,
          payment: materialPaySplit(materials),
        },
        dateRange: { start, end },
      };
    }

    // 4. CLIENT_PAYMENTS Report
    if (reportType === 'CLIENT_PAYMENTS') {
      const payments = await prisma.clientPayment.findMany({
        where: {
          projectId,
          ...ws,
          paymentDate: { gte: start, lte: end },
        },
        orderBy: { paymentDate: 'desc' },
      });

      const totalReceived = payments.reduce((sum, p) => sum + (p.amountReceived || 0), 0);

      return {
        reportType: 'CLIENT_PAYMENTS',
        period,
        project,
        workspace,
        financials,
        records: payments,
        summary: {
          totalRecords: payments.length,
          periodCollections: totalReceived,
          totalReceived,
          // All-time position (independent of the report period). Quoted value is NOT money received.
          contractValue: financials?.finalAcceptedQuotation ?? null,
          totalReceivedToDate: financials?.clientPaymentsReceived ?? null,
          outstanding: financials?.outstandingReceivable ?? null,
        },
        dateRange: { start, end },
      };
    }

    // 5. PROJECT_SUMMARY (Comprehensive master project report)
    if (reportType === 'PROJECT_SUMMARY' || reportType === 'FINANCIAL_SUMMARY') {
      const [labourRecords, materialRecords, clientPayments, generalExpenses] = await Promise.all([
        prisma.labourRecord.findMany({
          where: { projectId, ...ws, workDate: { gte: start, lte: end }, ...REJECTED_LABOUR_EXCLUDED },
          include: { workPackage: { select: { packageName: true, packageCode: true } }, recordedBy: { select: { fullName: true } }, reviewedBy: { select: { fullName: true } } },
          orderBy: { workDate: 'desc' },
        }),
        prisma.materialRecord.findMany({
          where: { projectId, ...ws, deliveryDate: { gte: start, lte: end }, verificationStatus: { not: 'REJECTED' } },
          include: { workPackage: { select: { packageName: true, packageCode: true } }, recordedBy: { select: { fullName: true } }, verifiedBy: { select: { fullName: true } } },
          orderBy: { deliveryDate: 'desc' },
        }),
        prisma.clientPayment.findMany({
          where: { projectId, ...ws, paymentDate: { gte: start, lte: end } },
          orderBy: { paymentDate: 'desc' },
        }),
        prisma.expense.findMany({
          where: { projectId, ...ws, expenseDate: { gte: start, lte: end }, status: 'APPROVED' },
          include: {
            workPackage: { select: { packageName: true, packageCode: true } },
            submittedBy: { select: { fullName: true } },
            reviewedBy: { select: { fullName: true } },
            paymentVerifiedBy: { select: { fullName: true } },
          },
          orderBy: { expenseDate: 'desc' },
        }),
      ]);

      const totalLabourCost = labourRecords.reduce((sum, l) => sum + (l.totalWage || 0), 0);
      const totalWorkers = labourRecords.reduce((sum, l) => sum + (l.workerCount || 0), 0);
      const totalMaterialCost = materialRecords.reduce((sum, m) => sum + (m.totalCost || 0), 0);
      const totalGeneralExpenses = generalExpenses.reduce((sum, e) => sum + (e.amount || 0), 0);
      const totalProjectExpenses = totalLabourCost + totalMaterialCost + totalGeneralExpenses;
      const totalClientPaymentsReceived = clientPayments.reduce((sum, p) => sum + (p.amountReceived || 0), 0);

      // Allocated budget of THIS workspace (main project budget or the package's own budget)
      const allocatedBudget = rawFinancials?.allocatedBudget ?? 0;
      const remainingBudget = Math.max(0, allocatedBudget - totalProjectExpenses);
      const budgetBurnPercent = allocatedBudget > 0 ? Number(((totalProjectExpenses / allocatedBudget) * 100).toFixed(1)) : 0;

      return {
        reportType: 'PROJECT_SUMMARY',
        period,
        project,
        workspace,
        financials,
        labourRecords,
        materialRecords,
        clientPayments,
        generalExpenses,
        summary: {
          allocatedBudget,
          totalLabourCost,
          totalWorkers,
          totalMaterialCost,
          totalMaterialsCount: materialRecords.length,
          totalGeneralExpenses,
          totalProjectExpenses,
          totalClientPaymentsReceived,
          remainingBudget,
          budgetBurnPercent,
          payment: {
            labour: labourPaySplit(labourRecords),
            materials: materialPaySplit(materialRecords),
            general: expensePaySplit(generalExpenses),
          },
        },
        dateRange: { start, end },
      };
    }

    // 6. EXPENSES Legacy handler
    if (reportType === 'EXPENSES') {
      const expenses = await prisma.expense.findMany({
        where: { projectId, ...ws, expenseDate: { gte: start, lte: end } },
        include: {
          workPackage: { select: { packageName: true, packageCode: true } },
          submittedBy: { select: { fullName: true } },
          reviewedBy: { select: { fullName: true } },
          paymentVerifiedBy: { select: { fullName: true } },
        },
        orderBy: { expenseDate: 'desc' },
      });

      const totalAmount = expenses.reduce((sum, e) => sum + e.amount, 0);
      const approvedAmount = expenses.filter((e) => e.status === 'APPROVED').reduce((sum, e) => sum + e.amount, 0);
      const disbursedAmount = expenses.filter((e) => e.paymentStatus === 'PAID').reduce((sum, e) => sum + e.amount, 0);

      return {
        reportType: 'EXPENSES',
        period,
        project,
        workspace,
        financials,
        records: expenses,
        summary: {
          totalRecords: expenses.length,
          totalAmount,
          approvedAmount,
          disbursedAmount,
        },
        dateRange: { start, end },
      };
    }

    throw new Error(`Unsupported report type: ${reportType}`);
  }

  /**
   * Generate an official, executive-grade corporate PDF construction report.
   * Completely formatted with letterhead, executive summaries, perfectly aligned tables,
   * and English words for money values.
   */
  static async generatePdf(options: ReportFilterOptions, userRole: 'ADMIN' | 'SITE_ENGINEER'): Promise<Buffer> {
    const data = await this.getReportData(options, userRole);
    // Layout lives in the shared PDF design system (src/pdf). Data and calculations are unchanged.
    return renderReportPdf(data, userRole);
  }

  /**
   * Generate the formatted Excel workbook for any report type. Data comes from getReportData() (the same
   * role-sanitised object the PDF renders), layout lives in services/excelReport.ts + excelStyle.ts.
   */
  static async generateExcel(options: ReportFilterOptions, userRole: 'ADMIN' | 'SITE_ENGINEER'): Promise<Buffer> {
    const data = await this.getReportData(options, userRole);
    const workbook = buildReportWorkbook(data, userRole);
    const buffer = await workbook.xlsx.writeBuffer();
    return Buffer.from(buffer);
  }
}

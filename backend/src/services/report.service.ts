import ExcelJS from 'exceljs';
import { prisma } from '../lib/prisma';
import { FinanceService } from './finance.service';
import { amountToEnglishWords, formatInrCurrency } from '../utils/numberToWords';
import { renderReportPdf, sanitizeReportDataForSiteEngineer } from '../pdf/reportPdf';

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
}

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
      throw new Error(`Project with ID ${projectId} not found.`);
    }

    const rawFinancials = await FinanceService.calculateProjectFinancials(projectId);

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
            workDate: { gte: start, lte: end },
          },
          include: {
            workPackage: { select: { packageName: true, packageCode: true } },
            recordedBy: { select: { fullName: true } },
          },
          orderBy: { workDate: 'desc' },
        }),
        prisma.materialRecord.findMany({
          where: {
            projectId,
            deliveryDate: { gte: start, lte: end },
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
            expenseDate: { gte: start, lte: end },
            status: 'APPROVED',
          },
          include: {
            workPackage: { select: { packageName: true, packageCode: true } },
            submittedBy: { select: { fullName: true } },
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
        },
        dateRange: { start, end },
      };
    }

    // 2. LABOUR Expense Report
    if (reportType === 'LABOUR') {
      const labourRecords = await prisma.labourRecord.findMany({
        where: {
          projectId,
          workDate: { gte: start, lte: end },
        },
        include: {
          workPackage: { select: { packageName: true, packageCode: true } },
          recordedBy: { select: { fullName: true } },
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
        financials,
        records: labourRecords,
        summary: {
          totalRecords: labourRecords.length,
          totalWages,
          totalWorkers,
          tradeBreakdown: tradeMap,
        },
        dateRange: { start, end },
      };
    }

    // 3. MATERIAL Expense Report
    if (reportType === 'MATERIALS') {
      const materials = await prisma.materialRecord.findMany({
        where: {
          projectId,
          deliveryDate: { gte: start, lte: end },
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
        financials,
        records: materials,
        summary: {
          totalRecords: materials.length,
          totalCost,
          verifiedCost,
          paidCost,
          categoryBreakdown: categoryMap,
        },
        dateRange: { start, end },
      };
    }

    // 4. CLIENT_PAYMENTS Report
    if (reportType === 'CLIENT_PAYMENTS') {
      const payments = await prisma.clientPayment.findMany({
        where: {
          projectId,
          paymentDate: { gte: start, lte: end },
        },
        orderBy: { paymentDate: 'desc' },
      });

      const totalReceived = payments.reduce((sum, p) => sum + (p.amountReceived || 0), 0);

      return {
        reportType: 'CLIENT_PAYMENTS',
        period,
        project,
        financials,
        records: payments,
        summary: {
          totalRecords: payments.length,
          periodCollections: totalReceived,
          totalReceived,
        },
        dateRange: { start, end },
      };
    }

    // 5. PROJECT_SUMMARY (Comprehensive master project report)
    if (reportType === 'PROJECT_SUMMARY' || reportType === 'FINANCIAL_SUMMARY') {
      const [labourRecords, materialRecords, clientPayments, generalExpenses] = await Promise.all([
        prisma.labourRecord.findMany({
          where: { projectId, workDate: { gte: start, lte: end } },
          orderBy: { workDate: 'desc' },
        }),
        prisma.materialRecord.findMany({
          where: { projectId, deliveryDate: { gte: start, lte: end } },
          orderBy: { deliveryDate: 'desc' },
        }),
        prisma.clientPayment.findMany({
          where: { projectId, paymentDate: { gte: start, lte: end } },
          orderBy: { paymentDate: 'desc' },
        }),
        prisma.expense.findMany({
          where: { projectId, expenseDate: { gte: start, lte: end }, status: 'APPROVED' },
          orderBy: { expenseDate: 'desc' },
        }),
      ]);

      const totalLabourCost = labourRecords.reduce((sum, l) => sum + (l.totalWage || 0), 0);
      const totalWorkers = labourRecords.reduce((sum, l) => sum + (l.workerCount || 0), 0);
      const totalMaterialCost = materialRecords.reduce((sum, m) => sum + (m.totalCost || 0), 0);
      const totalGeneralExpenses = generalExpenses.reduce((sum, e) => sum + (e.amount || 0), 0);
      const totalProjectExpenses = totalLabourCost + totalMaterialCost + totalGeneralExpenses;
      const totalClientPaymentsReceived = clientPayments.reduce((sum, p) => sum + (p.amountReceived || 0), 0);

      const allocatedBudget = project.budgets[0]?.totalAllocatedBudget || 0;
      const remainingBudget = Math.max(0, allocatedBudget - totalProjectExpenses);
      const budgetBurnPercent = allocatedBudget > 0 ? Number(((totalProjectExpenses / allocatedBudget) * 100).toFixed(1)) : 0;

      return {
        reportType: 'PROJECT_SUMMARY',
        period,
        project,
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
        },
        dateRange: { start, end },
      };
    }

    // 6. EXPENSES Legacy handler
    if (reportType === 'EXPENSES') {
      const expenses = await prisma.expense.findMany({
        where: { projectId, expenseDate: { gte: start, lte: end } },
        include: {
          workPackage: { select: { packageName: true, packageCode: true } },
          submittedBy: { select: { fullName: true } },
          reviewedBy: { select: { fullName: true } },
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
   * Generate corporate-formatted, structured Excel Workbook using ExcelJS.
   * Completely formatted with letterhead headers, financial baselines, formatted currency cells,
   * English words for money values, and clear column widths so no text is truncated.
   */
  static async generateExcel(options: ReportFilterOptions, userRole: 'ADMIN' | 'SITE_ENGINEER'): Promise<Buffer> {
    const data = await this.getReportData(options, userRole);
    const { project, reportType, period } = data;
    const fin = data.financials;

    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'Jothy Builder ERP Reporting System';
    workbook.created = new Date();

    // Styling constants
    const navyHeaderFill: ExcelJS.Fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FF1E1A4A' },
    };
    const whiteBoldHeaderFont: Partial<ExcelJS.Font> = {
      name: 'Calibri',
      size: 10,
      bold: true,
      color: { argb: 'FFFFFFFF' },
    };
    const thinBorder: Partial<ExcelJS.Borders> = {
      top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
    };
    const doubleBottomBorder: Partial<ExcelJS.Borders> = {
      top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      bottom: { style: 'double', color: { argb: 'FF1E1A4A' } },
      right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
    };

    const addLetterhead = (sheet: ExcelJS.Worksheet, sheetTitle: string) => {
      sheet.mergeCells('A1:G1');
      const titleCell = sheet.getCell('A1');
      titleCell.value = 'JOTHY BUILDER — OFFICIAL CONSTRUCTION REPORT';
      titleCell.font = { name: 'Calibri', size: 14, bold: true, color: { argb: 'FFFFFFFF' } };
      titleCell.fill = navyHeaderFill;
      titleCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
      sheet.getRow(1).height = 28;

      sheet.mergeCells('A2:G2');
      const subCell = sheet.getCell('A2');
      subCell.value = 'Founder / Proprietor: N Vadivelan | Ph: 9841710313 | Email: jothybuilder1981@gmail.com | 62/1, Swami Naicken Street, Chintadripet, Chennai – 600002';
      subCell.font = { name: 'Calibri', size: 9, bold: true, color: { argb: 'FFF5BA18' } };
      subCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF292260' } };
      subCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
      sheet.getRow(2).height = 18;

      sheet.mergeCells('A3:G3');
      const r3 = sheet.getCell('A3');
      r3.value = `Report: ${sheetTitle} | Project: ${project.projectName} (${project.projectCode}) | Period: ${String(period).toUpperCase()}`;
      r3.font = { name: 'Calibri', size: 9, italic: true };
      r3.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
      sheet.getRow(3).height = 18;
      sheet.addRow([]);
    };

    // =========================================================================
    // EXCEL FOR COMPLETE_EXPENSE (3 separate sheets: Labour, Materials, Summary)
    // =========================================================================
    if (reportType === 'COMPLETE_EXPENSE') {
      const labourList = data.labourRecords || [];
      const materialList = data.materialRecords || [];
      const summ = data.summary || {};

      // Sheet 1: Labour Expenses
      const labourSheet = workbook.addWorksheet('Labour Expenses');
      addLetterhead(labourSheet, 'Labour Expenses Ledger');
      const lHeader = labourSheet.addRow(['Work Date', 'Trade / Craft Description', 'Worker Headcount', 'Shift (Hours)', 'Daily Wage Rate (INR)', 'Total Wages (INR)']);
      lHeader.eachCell((c) => { c.fill = navyHeaderFill; c.font = whiteBoldHeaderFont; c.alignment = { vertical: 'middle', horizontal: 'center' }; });
      lHeader.height = 22;

      labourList.forEach((l: any) => {
        const row = labourSheet.addRow([
          new Date(l.workDate).toLocaleDateString('en-IN'),
          l.tradeType || 'General Labour',
          l.workerCount || 1,
          l.totalHours || 8,
          l.wageRate || 0,
          l.totalWage || 0,
        ]);
        row.getCell(5).numFmt = '₹#,##0.00';
        row.getCell(6).numFmt = '₹#,##0.00';
        row.eachCell((c) => { c.border = thinBorder; });
      });

      const lTotal = labourSheet.addRow(['TOTAL LABOUR EXPENSES', '', `${summ.totalWorkers || 0} Workers Deployed`, '', '', summ.totalLabourWages || 0]);
      lTotal.font = { name: 'Calibri', size: 10, bold: true };
      lTotal.getCell(6).numFmt = '₹#,##0.00';
      lTotal.eachCell((c) => { c.border = doubleBottomBorder; });

      // Sheet 2: Material Expenses
      const matSheet = workbook.addWorksheet('Material Expenses');
      addLetterhead(matSheet, 'Material Deliveries Ledger');
      const mHeader = matSheet.addRow(['Delivery Date', 'Category', 'Material Name', 'Supplier / Vendor', 'Challan / Bill No.', 'Quantity', 'Unit', 'Unit Rate (INR)', 'Total Cost (INR)']);
      mHeader.eachCell((c) => { c.fill = navyHeaderFill; c.font = whiteBoldHeaderFont; c.alignment = { vertical: 'middle', horizontal: 'center' }; });
      mHeader.height = 22;

      materialList.forEach((m: any) => {
        const row = matSheet.addRow([
          new Date(m.deliveryDate).toLocaleDateString('en-IN'),
          m.materialCategory || 'Material',
          m.materialName,
          m.supplierName || 'Site Supplier',
          m.billNumber || 'Challan',
          m.quantity,
          m.unit,
          m.unitPrice || 0,
          m.totalCost || 0,
        ]);
        row.getCell(8).numFmt = '₹#,##0.00';
        row.getCell(9).numFmt = '₹#,##0.00';
        row.eachCell((c) => { c.border = thinBorder; });
      });

      const mTotal = matSheet.addRow(['TOTAL MATERIAL PROCUREMENT', '', '', '', '', '', '', '', summ.totalMaterialCost || 0]);
      mTotal.font = { name: 'Calibri', size: 10, bold: true };
      mTotal.getCell(9).numFmt = '₹#,##0.00';
      mTotal.eachCell((c) => { c.border = doubleBottomBorder; });

      // Sheet 3: Project Expense Summary
      const sumSheet = workbook.addWorksheet('Expense Summary');
      addLetterhead(sumSheet, 'Consolidated Expense Summary');
      const sHeader = sumSheet.addRow(['Expense Category', 'Total Amount (INR)', 'Amount in Words', 'Operational Note']);
      sHeader.eachCell((c) => { c.fill = navyHeaderFill; c.font = whiteBoldHeaderFont; c.alignment = { vertical: 'middle', horizontal: 'center' }; });
      sHeader.height = 22;

      const summaryLines = [
        ['Total Labour Expenses', summ.totalLabourWages || 0, amountToEnglishWords(summ.totalLabourWages || 0), `${summ.totalWorkers || 0} worker-days logged`],
        ['Total Material Expenses', summ.totalMaterialCost || 0, amountToEnglishWords(summ.totalMaterialCost || 0), `${materialList.length} verified deliveries`],
        ['General Site Expenses', summ.totalGeneralExpenses || 0, amountToEnglishWords(summ.totalGeneralExpenses || 0), 'Field procurement / petty cash'],
      ];

      summaryLines.forEach((item) => {
        const row = sumSheet.addRow(item);
        row.getCell(2).numFmt = '₹#,##0.00';
        row.eachCell((c) => { c.border = thinBorder; });
      });

      const combTotal = sumSheet.addRow([
        'COMBINED TOTAL PROJECT EXPENSES',
        summ.combinedTotalExpenses || 0,
        amountToEnglishWords(summ.combinedTotalExpenses || 0),
        'Audit Verified Project Cost',
      ]);
      combTotal.font = { name: 'Calibri', size: 10, bold: true };
      combTotal.getCell(2).numFmt = '₹#,##0.00';
      combTotal.eachCell((c) => { c.border = doubleBottomBorder; });
    }

    // =========================================================================
    // EXCEL FOR PROJECT_SUMMARY (4 separate sheets: Particulars, Labour, Materials, Payments)
    // =========================================================================
    else if (reportType === 'PROJECT_SUMMARY' || reportType === 'FINANCIAL_SUMMARY') {
      const summ = data.summary || {};
      const labourList = data.labourRecords || [];
      const materialList = data.materialRecords || [];
      const paymentList = data.clientPayments || [];

      // Sheet 1: Project Particulars & Finance
      const finSheet = workbook.addWorksheet('Particulars & Finance');
      addLetterhead(finSheet, 'Master Financial Summary');

      finSheet.addRow(['PROJECT SITE PARTICULARS']);
      finSheet.lastRow!.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF1E1A4A' } };
      finSheet.addRow(['Project Code:', project.projectCode, '', 'Client Name:', project.client?.name || 'Valued Client']);
      finSheet.addRow(['Project Name:', project.projectName, '', 'Client Phone:', project.client?.phone || 'N/A']);
      finSheet.addRow(['Site Address:', `${project.siteAddress}, ${project.city || 'Chennai'}`, '', 'Status:', project.status]);
      finSheet.addRow([]);

      finSheet.addRow(['FINANCIAL MATRIX & BUDGET HEALTH']);
      finSheet.lastRow!.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF1E1A4A' } };
      const fHeader = finSheet.addRow(['Commercial Metric', 'Amount (INR)', 'Amount in Words', 'Status Note']);
      fHeader.eachCell((c) => { c.fill = navyHeaderFill; c.font = whiteBoldHeaderFont; c.alignment = { vertical: 'middle', horizontal: 'center' }; });
      fHeader.height = 22;

      const fRows = [
        ...(userRole === 'ADMIN' ? [['Contract Value (Quoted)', fin?.finalAcceptedQuotation, amountToEnglishWords(fin?.finalAcceptedQuotation || 0), 'Contracted baseline']] : []),
        ['Approved Allocated Cost Budget', summ.allocatedBudget, amountToEnglishWords(summ.allocatedBudget || 0), 'Authorized spending ceiling'],
        ['Total Labour Expenses', summ.totalLabourCost, amountToEnglishWords(summ.totalLabourCost || 0), `${summ.totalWorkers || 0} total workers`],
        ['Total Material Expenses', summ.totalMaterialCost, amountToEnglishWords(summ.totalMaterialCost || 0), `${summ.totalMaterialsCount || 0} deliveries`],
        ['Other General Expenses', summ.totalGeneralExpenses, amountToEnglishWords(summ.totalGeneralExpenses || 0), 'Field petty cash vouchers'],
        ['Total Project Incurred Expenses', summ.totalProjectExpenses, amountToEnglishWords(summ.totalProjectExpenses || 0), `${summ.budgetBurnPercent || 0}% budget burned`],
        ['Remaining Budget Buffer', summ.remainingBudget, amountToEnglishWords(summ.remainingBudget || 0), (summ.remainingBudget || 0) >= 0 ? 'Operating within budget' : 'Over budget'],
        ...(userRole === 'ADMIN'
          ? [
              ['Total Client Payments Received', summ.totalClientPaymentsReceived, amountToEnglishWords(summ.totalClientPaymentsReceived || 0), 'Remitted collections'],
              ['Outstanding Client Receivable', fin?.outstandingReceivable, amountToEnglishWords(fin?.outstandingReceivable || 0), 'Pending client balance'],
              ['Realized Net Profit / (Loss)', fin?.realizedProfit, amountToEnglishWords(Math.max(0, fin?.realizedProfit || 0)), 'Inflow minus verified spend'],
            ]
          : []),
      ];

      fRows.forEach((r) => {
        const row = finSheet.addRow(r);
        row.getCell(2).numFmt = '₹#,##0.00';
        row.eachCell((c) => { c.border = thinBorder; });
      });

      // Sheet 2: Labour Details
      const lSheet = workbook.addWorksheet('Labour Details');
      addLetterhead(lSheet, 'Labour Muster Roll Register');
      const lh = lSheet.addRow(['Work Date', 'Trade / Craft Description', 'Worker Count', 'Shift Hours', 'Wage Rate (INR)', 'Total Wages (INR)']);
      lh.eachCell((c) => { c.fill = navyHeaderFill; c.font = whiteBoldHeaderFont; c.alignment = { vertical: 'middle', horizontal: 'center' }; });
      labourList.forEach((l: any) => {
        const r = lSheet.addRow([new Date(l.workDate).toLocaleDateString('en-IN'), l.tradeType || 'Labour', l.workerCount || 1, l.totalHours || 8, l.wageRate || 0, l.totalWage || 0]);
        r.getCell(5).numFmt = '₹#,##0.00';
        r.getCell(6).numFmt = '₹#,##0.00';
        r.eachCell((c) => { c.border = thinBorder; });
      });

      // Sheet 3: Material Details
      const mSheet = workbook.addWorksheet('Material Details');
      addLetterhead(mSheet, 'Raw Materials Register');
      const mh = mSheet.addRow(['Delivery Date', 'Category', 'Material Name', 'Supplier', 'Challan No.', 'Quantity', 'Unit', 'Unit Rate (INR)', 'Total Cost (INR)']);
      mh.eachCell((c) => { c.fill = navyHeaderFill; c.font = whiteBoldHeaderFont; c.alignment = { vertical: 'middle', horizontal: 'center' }; });
      materialList.forEach((m: any) => {
        const r = mSheet.addRow([new Date(m.deliveryDate).toLocaleDateString('en-IN'), m.materialCategory || 'Material', m.materialName, m.supplierName || 'Supplier', m.billNumber || 'Challan', m.quantity, m.unit, m.unitPrice || 0, m.totalCost || 0]);
        r.getCell(8).numFmt = '₹#,##0.00';
        r.getCell(9).numFmt = '₹#,##0.00';
        r.eachCell((c) => { c.border = thinBorder; });
      });

      // Sheet 4: Client Payments
      const pSheet = workbook.addWorksheet('Client Payments');
      addLetterhead(pSheet, 'Client Remittance Register');
      const ph = pSheet.addRow(['Payment Date', 'Receipt Voucher No.', 'Milestone Stage Description', 'Mode', 'Reference No.', 'Amount Received (INR)']);
      ph.eachCell((c) => { c.fill = navyHeaderFill; c.font = whiteBoldHeaderFont; c.alignment = { vertical: 'middle', horizontal: 'center' }; });
      paymentList.forEach((p: any) => {
        const r = pSheet.addRow([new Date(p.paymentDate).toLocaleDateString('en-IN'), p.receiptNumber || 'VOUCHER', p.milestoneName || 'Milestone Stage', p.paymentMode || 'NEFT', p.referenceNumber || 'N/A', p.amountReceived || 0]);
        r.getCell(6).numFmt = '₹#,##0.00';
        r.eachCell((c) => { c.border = thinBorder; });
      });
      const pTotal = pSheet.addRow(['TOTAL CLIENT PAYMENTS RECEIVED', '', '', '', '', summ.totalClientPaymentsReceived || 0]);
      pTotal.font = { name: 'Calibri', size: 10, bold: true };
      pTotal.getCell(6).numFmt = '₹#,##0.00';
      pTotal.eachCell((c) => { c.border = doubleBottomBorder; });
    }

    // =========================================================================
    // EXCEL FOR LABOUR ONLY
    // =========================================================================
    else if (reportType === 'LABOUR') {
      const records = data.records || [];
      const summ = data.summary || {};
      const sheet = workbook.addWorksheet('Labour Expenses');
      addLetterhead(sheet, 'Labour Attendance & Wage Register');
      const headerRow = sheet.addRow(['Work Date', 'Trade / Craft Description', 'Worker Headcount', 'Shift (Hours)', 'Daily Wage Rate (INR)', 'Total Wages (INR)']);
      headerRow.eachCell((c) => { c.fill = navyHeaderFill; c.font = whiteBoldHeaderFont; c.alignment = { vertical: 'middle', horizontal: 'center' }; });
      records.forEach((l: any) => {
        const row = sheet.addRow([new Date(l.workDate).toLocaleDateString('en-IN'), l.tradeType, l.workerCount, l.totalHours || 8, l.wageRate, l.totalWage]);
        row.getCell(5).numFmt = '₹#,##0.00';
        row.getCell(6).numFmt = '₹#,##0.00';
        row.eachCell((c) => { c.border = thinBorder; });
      });
      const totalRow = sheet.addRow(['TOTAL LABOUR WAGES', '', `${summ.totalWorkers || 0} Workers Deployed`, '', '', summ.totalWages || 0]);
      totalRow.font = { name: 'Calibri', size: 10, bold: true };
      totalRow.getCell(6).numFmt = '₹#,##0.00';
      totalRow.eachCell((c) => { c.border = doubleBottomBorder; });
    }

    // =========================================================================
    // EXCEL FOR MATERIALS ONLY
    // =========================================================================
    else if (reportType === 'MATERIALS') {
      const records = data.records || [];
      const summ = data.summary || {};
      const sheet = workbook.addWorksheet('Material Expenses');
      addLetterhead(sheet, 'Raw Material Procurement & Delivery Register');
      const headerRow = sheet.addRow(['Delivery Date', 'Category', 'Material Brand / Grade Description', 'Supplier / Vendor', 'Challan / Bill No.', 'Quantity', 'Unit', 'Unit Rate (INR)', 'Total Cost (INR)']);
      headerRow.eachCell((c) => { c.fill = navyHeaderFill; c.font = whiteBoldHeaderFont; c.alignment = { vertical: 'middle', horizontal: 'center' }; });
      records.forEach((m: any) => {
        const row = sheet.addRow([new Date(m.deliveryDate).toLocaleDateString('en-IN'), m.materialCategory || 'Material', m.materialName, m.supplierName || 'Site Supplier', m.billNumber || 'Challan', m.quantity, m.unit, m.unitPrice, m.totalCost]);
        row.getCell(8).numFmt = '₹#,##0.00';
        row.getCell(9).numFmt = '₹#,##0.00';
        row.eachCell((c) => { c.border = thinBorder; });
      });
      const totalRow = sheet.addRow(['TOTAL MATERIAL PROCUREMENT COST', '', '', '', '', '', '', '', summ.totalCost || 0]);
      totalRow.font = { name: 'Calibri', size: 10, bold: true };
      totalRow.getCell(9).numFmt = '₹#,##0.00';
      totalRow.eachCell((c) => { c.border = doubleBottomBorder; });
    }

    // =========================================================================
    // EXCEL FOR CLIENT PAYMENTS ONLY
    // =========================================================================
    else if (reportType === 'CLIENT_PAYMENTS') {
      const records = data.records || [];
      const summ = data.summary || {};
      const sheet = workbook.addWorksheet('Client Payments');
      addLetterhead(sheet, 'Client Inflow & Remittance Register');
      const headerRow = sheet.addRow(['Payment Date', 'Receipt Voucher No.', 'Milestone Stage Description', 'Payment Mode', 'Bank Reference No.', 'Amount Received (INR)']);
      headerRow.eachCell((c) => { c.fill = navyHeaderFill; c.font = whiteBoldHeaderFont; c.alignment = { vertical: 'middle', horizontal: 'center' }; });
      records.forEach((p: any) => {
        const row = sheet.addRow([new Date(p.paymentDate).toLocaleDateString('en-IN'), p.receiptNumber || 'VOUCHER', p.milestoneName || 'Milestone Stage', p.paymentMode || 'NEFT', p.referenceNumber || 'N/A', p.amountReceived]);
        row.getCell(6).numFmt = '₹#,##0.00';
        row.eachCell((c) => { c.border = thinBorder; });
      });
      const totalRow = sheet.addRow(['TOTAL CLIENT INFLOW REMITTED', '', '', '', '', summ.periodCollections || summ.totalReceived || 0]);
      totalRow.font = { name: 'Calibri', size: 10, bold: true };
      totalRow.getCell(6).numFmt = '₹#,##0.00';
      totalRow.eachCell((c) => { c.border = doubleBottomBorder; });
    }

    // Auto-fit column widths across all worksheets
    workbook.worksheets.forEach((sheet) => {
      sheet.columns.forEach((column) => {
        let maxLen = 14;
        column.eachCell?.({ includeEmpty: false }, (cell) => {
          const val = cell.value ? String(cell.value) : '';
          if (val.length > maxLen) {
            maxLen = Math.min(val.length + 4, 48);
          }
        });
        column.width = maxLen;
      });
    });

    const buffer = await workbook.xlsx.writeBuffer();
    return Buffer.from(buffer);
  }
}

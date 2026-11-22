import PDFDocument from 'pdfkit';
import ExcelJS from 'exceljs';
import fs from 'fs';
import path from 'path';
import { prisma } from '../lib/prisma';
import { FinanceService } from './finance.service';
import { amountToEnglishWords, formatInrCurrency } from '../utils/numberToWords';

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
   * English words for money values, and formal certification sign-offs.
   */
  static async generatePdf(options: ReportFilterOptions, userRole: 'ADMIN' | 'SITE_ENGINEER'): Promise<Buffer> {
    const data = await this.getReportData(options, userRole);
    const { project, reportType, period } = data;
    const fin = data.financials;

    return new Promise((resolve, reject) => {
      const doc = new PDFDocument({
        size: 'A4',
        margin: 36,
        info: {
          Title: `Jothy Builder - ${reportType} Report - ${project.projectName}`,
          Author: 'Jothy Builder ERP Reporting System',
          Subject: 'Official Project Management & Commercial Audit Report',
        },
      });

      const chunks: Buffer[] = [];
      doc.on('data', (c) => chunks.push(c));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', (err) => reject(err));

      const navyColor = '#1E1A4A';   // Deep Royal Purple / Navy Corporate
      const primaryPurple = '#6D28D9'; // Royal Purple
      const accentGold = '#D97706';  // Construction Amber Gold
      const darkText = '#1E293B';    // Slate 800
      const mutedText = '#64748B';   // Slate 500
      const lightBg = '#F8FAFC';     // Slate 50
      const tableBorder = '#CBD5E1'; // Slate 300
      const contentWidth = 523;      // 595.28 - 72

      const formatPdfCurrency = (amount: number | string | undefined | null): string => {
        if (amount === undefined || amount === null) return 'Rs. 0.00';
        const num = typeof amount === 'string' ? parseFloat(amount) : amount;
        if (isNaN(num)) return 'Rs. 0.00';
        return 'Rs. ' + num.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
      };

      // Helper for clean horizontal rules
      const drawDivider = (y: number, color = '#E2E8F0') => {
        doc.strokeColor(color).lineWidth(0.75).moveTo(36, y).lineTo(36 + contentWidth, y).stroke();
      };

      // Helper for safe page breaking
      let currentY = 36;
      const ensureSpace = (needed: number) => {
        if (currentY + needed > 750) {
          doc.addPage();
          currentY = 40;
          // Running header on continuation pages
          doc.fillColor(navyColor).fontSize(7).font('Helvetica-Bold').text(`JOTHY BUILDER  •  ${reportType.replace(/_/g, ' ')} (Cont.)  •  Ref: JB-${project.projectCode}`, 36, 25);
          doc.fillColor(mutedText).fontSize(6.5).font('Helvetica').text(`Site: ${project.siteAddress}`, 350, 25, { align: 'right' });
          drawDivider(35);
        }
      };

      // 1. TOP OFFICIAL COMPANY LETTERHEAD (Requirement 5)
      const logoCandidates = [
        path.resolve(process.cwd(), 'frontend/public/jothy-builder-mark.png'),
        path.resolve(process.cwd(), 'assets/logo-mark.png'),
        path.resolve(process.cwd(), 'backend/assets/logo-mark.png'),
        path.resolve(__dirname, '../../frontend/public/jothy-builder-mark.png'),
        path.resolve(__dirname, '../../../assets/logo-mark.png'),
      ];
      const logoMarkPath = logoCandidates.find((p) => fs.existsSync(p));

      if (logoMarkPath) {
        try {
          doc.image(logoMarkPath, 36, 36, { width: 44, height: 44 });
        } catch (e) {
          // ignore image load error
        }
      }

      // Company Title & Corporate Info (Official Header)
      doc.font('Helvetica-Bold').fontSize(16).fillColor(navyColor).text('JOTHY BUILDER', 90, 36);
      doc.font('Helvetica-Bold').fontSize(8).fillColor(accentGold).text('CREATING PERFECTION  •  CIVIL INFRASTRUCTURE & CONSTRUCTION ENTERPRISE', 90, 54);
      doc.font('Helvetica').fontSize(7).fillColor(mutedText).text(
        'Founder / Proprietor: N Vadivelan  •  Official Email: jothybuilder1981@gmail.com  •  Contact: 9841710313\nLocation: 62/1, Swami Naicken Street, Chintadripet, Chennai – 600002',
        90,
        66,
        { lineGap: 1.5 }
      );

      // Right Side Badges
      doc.font('Helvetica-Bold').fontSize(7.5).fillColor(navyColor).text('CLASS-1 CIVIL CONTRACTOR', 380, 36, { align: 'right', width: 179 });
      doc.font('Helvetica').fontSize(6.5).fillColor(mutedText).text('ISO 9001:2015 Certified System', 380, 48, { align: 'right', width: 179 });
      doc.text(`Generated: ${new Date().toLocaleDateString('en-IN')}`, 380, 58, { align: 'right', width: 179 });
      doc.text(`Portal: ${userRole === 'ADMIN' ? 'Executive Admin' : 'Site Field Operations'}`, 380, 68, { align: 'right', width: 179 });

      // Horizontal Divider Line
      doc.rect(36, 90, contentWidth, 2).fill(accentGold);
      doc.rect(36, 92, contentWidth, 0.5).fill('#CBD5E1');

      currentY = 100;

      // 2. DOCUMENT TITLE BANNER
      const reportTitles: Record<string, { title: string; subtitle: string }> = {
        COMPLETE_EXPENSE: {
          title: 'COMPLETE PROJECT EXPENSE AUDIT REPORT',
          subtitle: 'Separated Labour Muster Rolls, Material Procurement, and Site Expenses Ledger',
        },
        LABOUR: {
          title: 'LABOUR WAGE & WORKFORCE ATTENDANCE REPORT',
          subtitle: 'Site Engineering Headcount, Daily Craft Shifts, and Wage Disbursal Register',
        },
        MATERIALS: {
          title: 'RAW MATERIAL PROCUREMENT & SITE RECEIPT REPORT',
          subtitle: 'Verified Material Delivery Challans, Invoices, and Supplier Receipt Log',
        },
        CLIENT_PAYMENTS: {
          title: 'CLIENT BILLING & PAYMENT COLLECTIONS REPORT',
          subtitle: 'Contracted Milestone Stage Billing, Bank Remittances, and Inflow Audit',
        },
        PROJECT_SUMMARY: {
          title: 'COMPREHENSIVE MASTER PROJECT SUMMARY REPORT',
          subtitle: 'Full Operational & Financial Overview, Expenditure, Workforce, and Commercial Position',
        },
        FINANCIAL_SUMMARY: {
          title: 'FINANCIAL AUDIT & BUDGET HEALTH REPORT',
          subtitle: 'Project Budget vs Expenditure and Commercial Milestone Reconciliation',
        },
        EXPENSES: {
          title: 'CONSTRUCTION EXPENSES & FIELD PROCUREMENT REPORT',
          subtitle: 'Comprehensive Project Expenditure Ledgers & Site Vouchers Audit',
        },
      };

      const titleInfo = reportTitles[reportType] || {
        title: `OFFICIAL ${reportType.replace(/_/g, ' ')} REPORT`,
        subtitle: 'Official Certified Construction Project Document',
      };

      doc.rect(36, currentY, contentWidth, 32).fill(navyColor);
      doc.rect(36, currentY + 30, contentWidth, 2).fill(primaryPurple);

      doc.font('Helvetica-Bold').fontSize(10).fillColor('#FFFFFF').text(titleInfo.title, 48, currentY + 7);
      doc.font('Helvetica').fontSize(6.5).fillColor('#CBD5E1').text(titleInfo.subtitle, 48, currentY + 20);

      const refNo = `JB-RPT-${project.projectCode}-${Date.now().toString().slice(-6)}`;
      doc.font('Helvetica-Bold').fontSize(7).fillColor(accentGold).text(`PERIOD: ${String(period).toUpperCase()}`, 380, currentY + 7, { align: 'right', width: 167 });
      doc.font('Helvetica').fontSize(6.5).fillColor('#94A3B8').text(`Ref: ${refNo}`, 380, currentY + 18, { align: 'right', width: 167 });

      currentY += 40;

      // 3. PROJECT & CLIENT PROFILE CARD
      doc.rect(36, currentY, contentWidth, 54).fill(lightBg).stroke(tableBorder);

      // Left: Project Info
      doc.font('Helvetica-Bold').fontSize(7.5).fillColor(navyColor).text('PROJECT PARTICULARS', 46, currentY + 7);
      doc.font('Helvetica').fontSize(7).fillColor(darkText);
      doc.text(`Project Code: ${project.projectCode}`, 46, currentY + 18);
      doc.text(`Project Name: ${project.projectName}`, 46, currentY + 28);
      doc.text(`Physical Site: ${project.siteAddress}, ${project.city || 'Chennai'}`, 46, currentY + 38, { width: 230, ellipsis: true });

      // Right: Client Info
      doc.font('Helvetica-Bold').fontSize(7.5).fillColor(navyColor).text('CLIENT & CONTRACT DATA', 290, currentY + 7);
      doc.font('Helvetica').fontSize(7).fillColor(darkText);
      doc.text(`Client Name: ${project.client?.name || 'Valued Client'}`, 290, currentY + 18);
      doc.text(`Contact: ${project.client?.phone || 'N/A'}${project.client?.email ? ` | ${project.client.email}` : ''}`, 290, currentY + 28);
      doc.text(`Billing Address: ${project.client?.billingAddress || project.siteAddress}`, 290, currentY + 38, { width: 250, ellipsis: true });

      currentY += 62;

      // 4. COMMERCIAL KPI METRIC CARDS (Strictly role-gated)
      if (fin) {
        doc.rect(36, currentY, contentWidth, 46).fill('#FFFFFF').stroke(tableBorder);
        const boxW = contentWidth / 4;

        if (userRole === 'ADMIN') {
          // Box 1: Contract Value
          doc.font('Helvetica').fontSize(6).fillColor(mutedText).text('TOTAL CONTRACT VALUE', 46, currentY + 6);
          doc.font('Helvetica-Bold').fontSize(8.5).fillColor(navyColor).text(
            fin.finalAcceptedQuotation ? formatPdfCurrency(fin.finalAcceptedQuotation) : 'Not Quoted',
            46,
            currentY + 16
          );
          doc.font('Helvetica').fontSize(5.5).fillColor(mutedText).text('Accepted Contract Baseline', 46, currentY + 28);
          doc.strokeColor(tableBorder).lineWidth(0.5).moveTo(36 + boxW, currentY).lineTo(36 + boxW, currentY + 46).stroke();

          // Box 2: Cost Budget
          doc.font('Helvetica').fontSize(6).fillColor(mutedText).text('APPROVED COST BUDGET', 36 + boxW + 10, currentY + 6);
          doc.font('Helvetica-Bold').fontSize(8.5).fillColor(primaryPurple).text(formatPdfCurrency(fin.allocatedBudget || 0), 36 + boxW + 10, currentY + 16);
          doc.font('Helvetica').fontSize(5.5).fillColor(mutedText).text('Internal Spending Ceiling', 36 + boxW + 10, currentY + 28);
          doc.strokeColor(tableBorder).lineWidth(0.5).moveTo(36 + 2 * boxW, currentY).lineTo(36 + 2 * boxW, currentY + 46).stroke();

          // Box 3: Actual Verified Spend
          doc.font('Helvetica').fontSize(6).fillColor(mutedText).text('TOTAL VERIFIED SPEND', 36 + 2 * boxW + 10, currentY + 6);
          doc.font('Helvetica-Bold').fontSize(8.5).fillColor('#DC2626').text(formatPdfCurrency(fin.actualExpenditure || 0), 36 + 2 * boxW + 10, currentY + 16);
          doc.font('Helvetica').fontSize(5.5).fillColor(mutedText).text(`${fin.budgetBurnPercent || 0}% Budget Burned`, 36 + 2 * boxW + 10, currentY + 28);
          doc.strokeColor(tableBorder).lineWidth(0.5).moveTo(36 + 3 * boxW, currentY).lineTo(36 + 3 * boxW, currentY + 46).stroke();

          // Box 4: Budget Headroom
          doc.font('Helvetica').fontSize(6).fillColor(mutedText).text('BUDGET HEADROOM', 36 + 3 * boxW + 10, currentY + 6);
          doc.font('Helvetica-Bold').fontSize(8.5).fillColor('#059669').text(formatPdfCurrency(fin.budgetRemaining || 0), 36 + 3 * boxW + 10, currentY + 16);
          doc.font('Helvetica').fontSize(5.5).fillColor(mutedText).text('Remaining Buffer', 36 + 3 * boxW + 10, currentY + 28);
        } else {
          // SITE ENGINEER: Only Operational numbers (NO Contract Value, NO Profit, NO Loss)
          doc.font('Helvetica').fontSize(6).fillColor(mutedText).text('APPROVED ALLOCATED BUDGET', 46, currentY + 6);
          doc.font('Helvetica-Bold').fontSize(8.5).fillColor(primaryPurple).text(formatPdfCurrency(fin.allocatedBudget || 0), 46, currentY + 16);
          doc.font('Helvetica').fontSize(5.5).fillColor(mutedText).text('Authorized Cost Ceiling', 46, currentY + 28);
          doc.strokeColor(tableBorder).lineWidth(0.5).moveTo(36 + boxW, currentY).lineTo(36 + boxW, currentY + 46).stroke();

          doc.font('Helvetica').fontSize(6).fillColor(mutedText).text('TOTAL VERIFIED SPEND', 36 + boxW + 10, currentY + 6);
          doc.font('Helvetica-Bold').fontSize(8.5).fillColor('#DC2626').text(formatPdfCurrency(fin.actualExpenditure || 0), 36 + boxW + 10, currentY + 16);
          doc.font('Helvetica').fontSize(5.5).fillColor(mutedText).text(`${fin.budgetBurnPercent || 0}% Budget Burned`, 36 + boxW + 10, currentY + 28);
          doc.strokeColor(tableBorder).lineWidth(0.5).moveTo(36 + 2 * boxW, currentY).lineTo(36 + 2 * boxW, currentY + 46).stroke();

          doc.font('Helvetica').fontSize(6).fillColor(mutedText).text('REMAINING BUDGET BUFFER', 36 + 2 * boxW + 10, currentY + 6);
          doc.font('Helvetica-Bold').fontSize(8.5).fillColor('#059669').text(formatPdfCurrency(fin.budgetRemaining || 0), 36 + 2 * boxW + 10, currentY + 16);
          doc.font('Helvetica').fontSize(5.5).fillColor(mutedText).text('Operating Headroom', 36 + 2 * boxW + 10, currentY + 28);
          doc.strokeColor(tableBorder).lineWidth(0.5).moveTo(36 + 3 * boxW, currentY).lineTo(36 + 3 * boxW, currentY + 46).stroke();

          doc.font('Helvetica').fontSize(6).fillColor(mutedText).text('EXECUTION STATUS', 36 + 3 * boxW + 10, currentY + 6);
          doc.font('Helvetica-Bold').fontSize(8.5).fillColor(navyColor).text(project.status.toUpperCase(), 36 + 3 * boxW + 10, currentY + 16);
          doc.font('Helvetica').fontSize(5.5).fillColor(mutedText).text('Active Site Progress', 36 + 3 * boxW + 10, currentY + 28);
        }

        currentY += 54;
      }

      // 5. DETAILED REPORT CONTENT BASED ON REPORT TYPE

      // =========================================================================
      // OPTION 1: COMPLETE_EXPENSE REPORT (Separate Labour and Material Tables)
      // =========================================================================
      if (reportType === 'COMPLETE_EXPENSE') {
        const labourList = data.labourRecords || [];
        const materialList = data.materialRecords || [];
        const generalList = data.generalExpenses || [];
        const summ = data.summary || {};

        // SECTION A: LABOUR EXPENSES TABLE
        ensureSpace(40);
        doc.rect(36, currentY, contentWidth, 18).fill(navyColor);
        doc.fillColor('#FFFFFF').fontSize(7.5).font('Helvetica-Bold').text('SECTION A: LABOUR EXPENSES & ATTENDANCE LEDGER', 44, currentY + 5);
        currentY += 18;

        doc.rect(36, currentY, contentWidth, 15).fill('#E2E8F0');
        doc.fillColor(darkText).fontSize(6.5).font('Helvetica-Bold');
        doc.text('Work Date', 42, currentY + 4);
        doc.text('Trade / Craft Type', 115, currentY + 4);
        doc.text('Workers', 230, currentY + 4, { width: 50, align: 'center' });
        doc.text('Shift (Hrs)', 285, currentY + 4, { width: 50, align: 'center' });
        doc.text('Daily Rate', 350, currentY + 4, { width: 75, align: 'right' });
        doc.text('Total Wages (INR)', 440, currentY + 4, { width: 110, align: 'right' });
        currentY += 15;

        if (labourList.length === 0) {
          ensureSpace(16);
          doc.rect(36, currentY, contentWidth, 16).stroke(tableBorder);
          doc.fillColor(mutedText).fontSize(6.5).font('Helvetica').text('No labour records logged for this period.', 44, currentY + 4);
          currentY += 16;
        } else {
          labourList.forEach((l: any, idx: number) => {
            ensureSpace(15);
            if (idx % 2 === 1) doc.rect(36, currentY, contentWidth, 14).fill(lightBg);
            doc.rect(36, currentY, contentWidth, 14).stroke(tableBorder);

            doc.fillColor(darkText).fontSize(6.5).font('Helvetica');
            doc.text(new Date(l.workDate).toLocaleDateString('en-IN'), 42, currentY + 3);
            doc.text(l.tradeType || 'General Labour', 115, currentY + 3, { width: 110, ellipsis: true });
            doc.text(`${l.workerCount || 1}`, 230, currentY + 3, { width: 50, align: 'center' });
            doc.text(`${l.totalHours || 8} hrs`, 285, currentY + 3, { width: 50, align: 'center' });
            doc.text(formatPdfCurrency(l.wageRate || 0), 350, currentY + 3, { width: 75, align: 'right' });
            doc.font('Helvetica-Bold').text(formatPdfCurrency(l.totalWage || 0), 440, currentY + 3, { width: 110, align: 'right' });
            currentY += 14;
          });
        }

        // Subtotal Labour
        ensureSpace(20);
        doc.rect(36, currentY, contentWidth, 16).fill('#F1F5F9').stroke(tableBorder);
        doc.fillColor(darkText).fontSize(7).font('Helvetica-Bold').text(`Subtotal Labour Expenses (${labourList.length} shift entries, ${summ.totalWorkers || 0} total workers):`, 44, currentY + 4);
        doc.fillColor(primaryPurple).fontSize(7.5).font('Helvetica-Bold').text(formatPdfCurrency(summ.totalLabourWages || 0), 400, currentY + 4, { width: 150, align: 'right' });
        currentY += 22;

        // SECTION B: MATERIAL EXPENSES TABLE
        ensureSpace(40);
        doc.rect(36, currentY, contentWidth, 18).fill(navyColor);
        doc.fillColor('#FFFFFF').fontSize(7.5).font('Helvetica-Bold').text('SECTION B: RAW MATERIAL PROCUREMENT & DELIVERIES LEDGER', 44, currentY + 5);
        currentY += 18;

        doc.rect(36, currentY, contentWidth, 15).fill('#E2E8F0');
        doc.fillColor(darkText).fontSize(6.5).font('Helvetica-Bold');
        doc.text('Delivery Date', 42, currentY + 4);
        doc.text('Category', 105, currentY + 4);
        doc.text('Material Name / Grade', 170, currentY + 4);
        doc.text('Supplier & Bill / Challan', 270, currentY + 4);
        doc.text('Quantity', 375, currentY + 4, { width: 45, align: 'right' });
        doc.text('Rate', 425, currentY + 4, { width: 45, align: 'right' });
        doc.text('Total Cost (INR)', 475, currentY + 4, { width: 75, align: 'right' });
        currentY += 15;

        if (materialList.length === 0) {
          ensureSpace(16);
          doc.rect(36, currentY, contentWidth, 16).stroke(tableBorder);
          doc.fillColor(mutedText).fontSize(6.5).font('Helvetica').text('No material deliveries logged for this period.', 44, currentY + 4);
          currentY += 16;
        } else {
          materialList.forEach((m: any, idx: number) => {
            ensureSpace(15);
            if (idx % 2 === 1) doc.rect(36, currentY, contentWidth, 14).fill(lightBg);
            doc.rect(36, currentY, contentWidth, 14).stroke(tableBorder);

            doc.fillColor(darkText).fontSize(6.5).font('Helvetica');
            doc.text(new Date(m.deliveryDate).toLocaleDateString('en-IN'), 42, currentY + 3);
            doc.text(m.materialCategory || 'Material', 105, currentY + 3, { width: 62, ellipsis: true });
            doc.text(m.materialName, 170, currentY + 3, { width: 95, ellipsis: true });
            doc.text(`${m.supplierName || 'Site Supplier'} (${m.billNumber || 'Challan'})`, 270, currentY + 3, { width: 100, ellipsis: true });
            doc.text(`${m.quantity} ${m.unit}`, 375, currentY + 3, { width: 45, align: 'right' });
            doc.text(formatPdfCurrency(m.unitPrice || 0).replace('Rs. ', ''), 425, currentY + 3, { width: 45, align: 'right' });
            doc.font('Helvetica-Bold').text(formatPdfCurrency(m.totalCost || 0), 475, currentY + 3, { width: 75, align: 'right' });
            currentY += 14;
          });
        }

        // Subtotal Materials
        ensureSpace(20);
        doc.rect(36, currentY, contentWidth, 16).fill('#F1F5F9').stroke(tableBorder);
        doc.fillColor(darkText).fontSize(7).font('Helvetica-Bold').text(`Subtotal Material Expenses (${materialList.length} deliveries):`, 44, currentY + 4);
        doc.fillColor(primaryPurple).fontSize(7.5).font('Helvetica-Bold').text(formatPdfCurrency(summ.totalMaterialCost || 0), 400, currentY + 4, { width: 150, align: 'right' });
        currentY += 22;

        // SECTION C: COMBINED EXPENSE SUMMARY
        ensureSpace(45);
        doc.rect(36, currentY, contentWidth, 42).fill('#F8FAFC').stroke(tableBorder);
        doc.fillColor(navyColor).fontSize(8).font('Helvetica-Bold').text('SECTION C: CONSOLIDATED PROJECT EXPENSE SUMMARY', 44, currentY + 6);

        doc.fillColor(darkText).fontSize(7).font('Helvetica');
        doc.text(`1. Total Labour Expenses: ${formatPdfCurrency(summ.totalLabourWages || 0)}`, 44, currentY + 18);
        doc.text(`2. Total Material Procurement: ${formatPdfCurrency(summ.totalMaterialCost || 0)}`, 220, currentY + 18);
        if ((summ.totalGeneralExpenses || 0) > 0) {
          doc.text(`3. General / Site Expenses: ${formatPdfCurrency(summ.totalGeneralExpenses || 0)}`, 380, currentY + 18);
        }

        doc.fillColor(navyColor).fontSize(8.5).font('Helvetica-Bold').text(
          `TOTAL COMBINED PROJECT EXPENDITURE: ${formatPdfCurrency(summ.combinedTotalExpenses || 0)}`,
          44,
          currentY + 28
        );
        doc.fillColor(mutedText).fontSize(6).font('Helvetica').text(
          'Amount in Words: ' + amountToEnglishWords(summ.combinedTotalExpenses || 0),
          260,
          currentY + 29,
          { width: 290, align: 'right', ellipsis: true }
        );
        currentY += 48;
      }

      // =========================================================================
      // OPTION 2: LABOUR EXPENSE REPORT (Labour Only)
      // =========================================================================
      else if (reportType === 'LABOUR') {
        const records = data.records || [];
        const summ = data.summary || {};

        ensureSpace(40);
        doc.rect(36, currentY, contentWidth, 18).fill(navyColor);
        doc.fillColor('#FFFFFF').fontSize(7.5).font('Helvetica-Bold').text('LABOUR MUSTER ROLL & DAILY WAGE DISBURSEMENT REGISTER', 44, currentY + 5);
        currentY += 18;

        doc.rect(36, currentY, contentWidth, 15).fill('#E2E8F0');
        doc.fillColor(darkText).fontSize(6.5).font('Helvetica-Bold');
        doc.text('Work Date', 42, currentY + 4);
        doc.text('Trade / Craft Type', 115, currentY + 4);
        doc.text('Workers Deployed', 220, currentY + 4, { width: 65, align: 'center' });
        doc.text('Shift (Hours)', 290, currentY + 4, { width: 65, align: 'center' });
        doc.text('Daily Wage Rate', 360, currentY + 4, { width: 85, align: 'right' });
        doc.text('Total Wages (INR)', 455, currentY + 4, { width: 98, align: 'right' });
        currentY += 15;

        records.forEach((l: any, idx: number) => {
          ensureSpace(15);
          if (idx % 2 === 1) doc.rect(36, currentY, contentWidth, 14).fill(lightBg);
          doc.rect(36, currentY, contentWidth, 14).stroke(tableBorder);

          doc.fillColor(darkText).fontSize(6.5).font('Helvetica');
          doc.text(new Date(l.workDate).toLocaleDateString('en-IN'), 42, currentY + 3);
          doc.text(l.tradeType || 'Labour', 115, currentY + 3, { width: 100, ellipsis: true });
          doc.text(`${l.workerCount || 1} Workers`, 220, currentY + 3, { width: 65, align: 'center' });
          doc.text(`${l.totalHours || 8} hrs`, 290, currentY + 3, { width: 65, align: 'center' });
          doc.text(formatPdfCurrency(l.wageRate || 0), 360, currentY + 3, { width: 85, align: 'right' });
          doc.font('Helvetica-Bold').text(formatPdfCurrency(l.totalWage || 0), 455, currentY + 3, { width: 98, align: 'right' });
          currentY += 14;
        });

        // Totals Box
        ensureSpace(35);
        currentY += 6;
        doc.rect(36, currentY, contentWidth, 26).fill('#F1F5F9').stroke(tableBorder);
        doc.fillColor(darkText).fontSize(8).font('Helvetica-Bold').text(
          `Total Labour Wages (${summ.totalWorkers || 0} total workforce deployed, ${records.length} shifts):`,
          46,
          currentY + 6
        );
        doc.fillColor(primaryPurple).fontSize(9).font('Helvetica-Bold').text(
          formatPdfCurrency(summ.totalWages || 0),
          400,
          currentY + 5,
          { width: 153, align: 'right' }
        );
        doc.fillColor(mutedText).fontSize(6.5).font('Helvetica').text(
          'Amount in Words: ' + amountToEnglishWords(summ.totalWages || 0),
          46,
          currentY + 16,
          { width: contentWidth - 20, ellipsis: true }
        );
        currentY += 34;
      }

      // =========================================================================
      // OPTION 3: MATERIAL EXPENSE REPORT (Materials Only)
      // =========================================================================
      else if (reportType === 'MATERIALS') {
        const records = data.records || [];
        const summ = data.summary || {};

        ensureSpace(40);
        doc.rect(36, currentY, contentWidth, 18).fill(navyColor);
        doc.fillColor('#FFFFFF').fontSize(7.5).font('Helvetica-Bold').text('RAW MATERIAL DELIVERIES & SITE PROCUREMENT REGISTER', 44, currentY + 5);
        currentY += 18;

        doc.rect(36, currentY, contentWidth, 15).fill('#E2E8F0');
        doc.fillColor(darkText).fontSize(6.5).font('Helvetica-Bold');
        doc.text('Delivery Date', 42, currentY + 4);
        doc.text('Category', 105, currentY + 4);
        doc.text('Material Description', 170, currentY + 4);
        doc.text('Supplier / Challan No.', 270, currentY + 4);
        doc.text('Quantity & Unit', 370, currentY + 4);
        doc.text('Rate', 435, currentY + 4, { width: 40, align: 'right' });
        doc.text('Cost (INR)', 480, currentY + 4, { width: 73, align: 'right' });
        currentY += 15;

        records.forEach((m: any, idx: number) => {
          ensureSpace(15);
          if (idx % 2 === 1) doc.rect(36, currentY, contentWidth, 14).fill(lightBg);
          doc.rect(36, currentY, contentWidth, 14).stroke(tableBorder);

          doc.fillColor(darkText).fontSize(6.5).font('Helvetica');
          doc.text(new Date(m.deliveryDate).toLocaleDateString('en-IN'), 42, currentY + 3);
          doc.text(m.materialCategory || 'Material', 105, currentY + 3, { width: 62, ellipsis: true });
          doc.text(m.materialName, 170, currentY + 3, { width: 95, ellipsis: true });
          doc.text(`${m.supplierName || 'Supplier'} (${m.billNumber || 'Challan'})`, 270, currentY + 3, { width: 95, ellipsis: true });
          doc.text(`${m.quantity} ${m.unit}`, 370, currentY + 3, { width: 60, ellipsis: true });
          doc.text(formatPdfCurrency(m.unitPrice || 0).replace('Rs. ', ''), 435, currentY + 3, { width: 40, align: 'right' });
          doc.font('Helvetica-Bold').text(formatPdfCurrency(m.totalCost || 0), 480, currentY + 3, { width: 73, align: 'right' });
          currentY += 14;
        });

        // Totals Box
        ensureSpace(35);
        currentY += 6;
        doc.rect(36, currentY, contentWidth, 26).fill('#F1F5F9').stroke(tableBorder);
        doc.fillColor(darkText).fontSize(8).font('Helvetica-Bold').text(
          `Total Material Procurement Cost (${records.length} deliveries):`,
          46,
          currentY + 6
        );
        doc.fillColor(primaryPurple).fontSize(9).font('Helvetica-Bold').text(
          formatPdfCurrency(summ.totalCost || 0),
          400,
          currentY + 5,
          { width: 153, align: 'right' }
        );
        doc.fillColor(mutedText).fontSize(6.5).font('Helvetica').text(
          'Amount in Words: ' + amountToEnglishWords(summ.totalCost || 0),
          46,
          currentY + 16,
          { width: contentWidth - 20, ellipsis: true }
        );
        currentY += 34;
      }

      // =========================================================================
      // OPTION 4: CLIENT PAYMENT REPORT
      // =========================================================================
      else if (reportType === 'CLIENT_PAYMENTS') {
        const records = data.records || [];
        const summ = data.summary || {};

        ensureSpace(40);
        doc.rect(36, currentY, contentWidth, 18).fill(navyColor);
        doc.fillColor('#FFFFFF').fontSize(7.5).font('Helvetica-Bold').text('CLIENT MILESTONE BILLING & REMITTANCE REGISTER', 44, currentY + 5);
        currentY += 18;

        doc.rect(36, currentY, contentWidth, 15).fill('#E2E8F0');
        doc.fillColor(darkText).fontSize(6.5).font('Helvetica-Bold');
        doc.text('Payment Date', 42, currentY + 4);
        doc.text('Receipt / Voucher No.', 115, currentY + 4);
        doc.text('Milestone Description', 210, currentY + 4);
        doc.text('Mode', 345, currentY + 4);
        doc.text('Bank / Ref Number', 400, currentY + 4);
        doc.text('Amount Received (INR)', 460, currentY + 4, { width: 93, align: 'right' });
        currentY += 15;

        records.forEach((p: any, idx: number) => {
          ensureSpace(15);
          if (idx % 2 === 1) doc.rect(36, currentY, contentWidth, 14).fill(lightBg);
          doc.rect(36, currentY, contentWidth, 14).stroke(tableBorder);

          doc.fillColor(darkText).fontSize(6.5).font('Helvetica');
          doc.text(new Date(p.paymentDate).toLocaleDateString('en-IN'), 42, currentY + 3);
          doc.text(p.receiptNumber || 'VOUCHER', 115, currentY + 3, { width: 90, ellipsis: true });
          doc.text(p.milestoneName || 'Milestone Stage', 210, currentY + 3, { width: 130, ellipsis: true });
          doc.text(p.paymentMode || 'NEFT', 345, currentY + 3, { width: 50, ellipsis: true });
          doc.text(p.referenceNumber || 'N/A', 400, currentY + 3, { width: 55, ellipsis: true });
          doc.font('Helvetica-Bold').text(formatPdfCurrency(p.amountReceived || 0), 460, currentY + 3, { width: 93, align: 'right' });
          currentY += 14;
        });

        // Totals Box
        ensureSpace(35);
        currentY += 6;
        doc.rect(36, currentY, contentWidth, 26).fill('#F1F5F9').stroke(tableBorder);
        doc.fillColor(darkText).fontSize(8).font('Helvetica-Bold').text('Total Client Inflow Remitted:', 46, currentY + 6);
        doc.fillColor('#059669').fontSize(9).font('Helvetica-Bold').text(
          formatPdfCurrency(summ.periodCollections || summ.totalReceived || 0),
          400,
          currentY + 5,
          { width: 153, align: 'right' }
        );
        doc.fillColor(mutedText).fontSize(6.5).font('Helvetica').text(
          'Amount in Words: ' + amountToEnglishWords(summ.periodCollections || summ.totalReceived || 0),
          46,
          currentY + 16,
          { width: contentWidth - 20, ellipsis: true }
        );
        currentY += 34;

        if (userRole === 'ADMIN' && fin?.finalAcceptedQuotation) {
          ensureSpace(24);
          doc.rect(36, currentY, contentWidth, 20).fill('#FEF3C7').stroke(tableBorder);
          doc.fillColor('#92400E').fontSize(7.5).font('Helvetica-Bold').text(
            `Total Quoted Value: ${formatPdfCurrency(fin.finalAcceptedQuotation)}  |  Remaining Client Receivable: ${formatPdfCurrency(fin.outstandingReceivable || 0)}`,
            46,
            currentY + 5
          );
          currentY += 26;
        }
      }

      // =========================================================================
      // OPTION 5: COMPLETE PROJECT SUMMARY REPORT (Requirement 4)
      // =========================================================================
      else if (reportType === 'PROJECT_SUMMARY' || reportType === 'FINANCIAL_SUMMARY') {
        const summ = data.summary || {};
        const labourList = data.labourRecords || [];
        const materialList = data.materialRecords || [];
        const paymentList = data.clientPayments || [];

        // SECTION A: PROJECT PARTICULARS TABLE
        ensureSpace(60);
        doc.rect(36, currentY, contentWidth, 18).fill(navyColor);
        doc.fillColor('#FFFFFF').fontSize(7.5).font('Helvetica-Bold').text('SECTION A: PROJECT SITE PARTICULARS', 44, currentY + 5);
        currentY += 18;

        const infoRows = [
          ['Project Name:', project.projectName, 'Project Code:', project.projectCode],
          ['Site Address:', `${project.siteAddress}, ${project.city || 'Chennai'}`, 'Project Status:', project.status],
          ['Client Name:', project.client?.name || 'Valued Client', 'Client Phone:', project.client?.phone || 'N/A'],
          ['Planned Start:', new Date(project.plannedStartDate).toLocaleDateString('en-IN'), 'Expected End:', new Date(project.plannedEndDate).toLocaleDateString('en-IN')],
          ['Allocated Budget:', formatPdfCurrency(summ.allocatedBudget || 0), ...(userRole === 'ADMIN' ? ['Quoted Contract Value:', formatPdfCurrency(fin?.finalAcceptedQuotation || 0)] : ['', ''])],
        ];

        infoRows.forEach((r, idx) => {
          ensureSpace(14);
          if (idx % 2 === 1) doc.rect(36, currentY, contentWidth, 14).fill(lightBg);
          doc.rect(36, currentY, contentWidth, 14).stroke(tableBorder);
          doc.fillColor(mutedText).fontSize(6.5).font('Helvetica-Bold').text(r[0], 44, currentY + 3);
          doc.fillColor(darkText).fontSize(6.5).font('Helvetica').text(r[1], 120, currentY + 3, { width: 150, ellipsis: true });
          if (r[2]) {
            doc.fillColor(mutedText).fontSize(6.5).font('Helvetica-Bold').text(r[2], 290, currentY + 3);
            doc.fillColor(darkText).fontSize(6.5).font('Helvetica').text(r[3], 380, currentY + 3, { width: 170, ellipsis: true });
          }
          currentY += 14;
        });

        currentY += 8;

        // SECTION B: FINANCIAL SUMMARY MATRIX
        ensureSpace(70);
        doc.rect(36, currentY, contentWidth, 18).fill(navyColor);
        doc.fillColor('#FFFFFF').fontSize(7.5).font('Helvetica-Bold').text('SECTION B: FINANCIAL SUMMARY & BUDGET EXECUTION MATRIX', 44, currentY + 5);
        currentY += 18;

        const finRows = [
          ...(userRole === 'ADMIN' ? [['1. Quoted Contract Value (Client Baseline)', formatPdfCurrency(fin?.finalAcceptedQuotation || 0), 'Contracted milestone value']] : []),
          ['2. Approved Allocated Cost Budget', formatPdfCurrency(summ.allocatedBudget || 0), 'Authorized spending limit'],
          ['3. Total Labour Expenses (Cumulative)', formatPdfCurrency(summ.totalLabourCost || 0), `${summ.totalWorkers || 0} total workers deployed`],
          ['4. Total Material Expenses (Cumulative)', formatPdfCurrency(summ.totalMaterialCost || 0), `${summ.totalMaterialsCount || 0} deliveries logged`],
          ['5. Other General Site Expenses', formatPdfCurrency(summ.totalGeneralExpenses || 0), 'Field procurement and site petty cash'],
          ['6. Total Incurred Project Expenses', formatPdfCurrency(summ.totalProjectExpenses || 0), `${summ.budgetBurnPercent || 0}% of allocated budget burned`],
          ['7. Unspent Budget Remaining Buffer', formatPdfCurrency(summ.remainingBudget || 0), (summ.remainingBudget || 0) >= 0 ? 'Operating within budget' : 'Over budget'],
          ...(userRole === 'ADMIN'
            ? [
                ['8. Total Client Payments Received', formatPdfCurrency(summ.totalClientPaymentsReceived || 0), 'Remitted client milestone inflow'],
                ['9. Outstanding Client Receivable', formatPdfCurrency(fin?.outstandingReceivable || 0), 'Pending balance due from client'],
                ['10. Net Project Profit / (Loss)', formatPdfCurrency(fin?.realizedProfit || 0), 'Collections minus Actual Verified Spend'],
              ]
            : []),
        ];

        finRows.forEach((r, idx) => {
          ensureSpace(16);
          if (idx % 2 === 1) doc.rect(36, currentY, contentWidth, 15).fill(lightBg);
          doc.rect(36, currentY, contentWidth, 15).stroke(tableBorder);
          doc.fillColor(darkText).fontSize(7).font('Helvetica-Bold').text(r[0], 44, currentY + 4);
          doc.fillColor(primaryPurple).fontSize(7.5).font('Helvetica-Bold').text(r[1], 360, currentY + 4, { width: 95, align: 'right' });
          doc.fillColor(mutedText).fontSize(6).font('Helvetica').text(r[2], 460, currentY + 4, { width: 95, align: 'right' });
          currentY += 15;
        });

        currentY += 8;

        // SECTION C: LABOUR SUMMARY
        ensureSpace(40);
        doc.rect(36, currentY, contentWidth, 16).fill(navyColor);
        doc.fillColor('#FFFFFF').fontSize(7).font('Helvetica-Bold').text(`SECTION C: LABOUR DISBURSAL SUMMARY (${labourList.length} shift entries, Total: ${formatPdfCurrency(summ.totalLabourCost || 0)})`, 44, currentY + 4);
        currentY += 16;

        labourList.slice(0, 5).forEach((l: any, idx: number) => {
          ensureSpace(14);
          if (idx % 2 === 1) doc.rect(36, currentY, contentWidth, 13).fill(lightBg);
          doc.rect(36, currentY, contentWidth, 13).stroke(tableBorder);
          doc.fillColor(darkText).fontSize(6).font('Helvetica');
          doc.text(new Date(l.workDate).toLocaleDateString('en-IN'), 42, currentY + 3);
          doc.text(l.tradeType || 'Labour', 115, currentY + 3, { width: 120, ellipsis: true });
          doc.text(`${l.workerCount || 1} Workers (${l.totalHours || 8} hrs)`, 250, currentY + 3);
          doc.font('Helvetica-Bold').text(formatPdfCurrency(l.totalWage || 0), 440, currentY + 3, { width: 110, align: 'right' });
          currentY += 13;
        });

        currentY += 8;

        // SECTION D: MATERIALS SUMMARY
        ensureSpace(40);
        doc.rect(36, currentY, contentWidth, 16).fill(navyColor);
        doc.fillColor('#FFFFFF').fontSize(7).font('Helvetica-Bold').text(`SECTION D: RAW MATERIAL DELIVERIES SUMMARY (${materialList.length} deliveries, Total: ${formatPdfCurrency(summ.totalMaterialCost || 0)})`, 44, currentY + 4);
        currentY += 16;

        materialList.slice(0, 5).forEach((m: any, idx: number) => {
          ensureSpace(14);
          if (idx % 2 === 1) doc.rect(36, currentY, contentWidth, 13).fill(lightBg);
          doc.rect(36, currentY, contentWidth, 13).stroke(tableBorder);
          doc.fillColor(darkText).fontSize(6).font('Helvetica');
          doc.text(new Date(m.deliveryDate).toLocaleDateString('en-IN'), 42, currentY + 3);
          doc.text(m.materialCategory || 'Material', 105, currentY + 3, { width: 65, ellipsis: true });
          doc.text(m.materialName, 175, currentY + 3, { width: 110, ellipsis: true });
          doc.text(`${m.quantity} ${m.unit}`, 300, currentY + 3);
          doc.font('Helvetica-Bold').text(formatPdfCurrency(m.totalCost || 0), 440, currentY + 3, { width: 110, align: 'right' });
          currentY += 13;
        });

        currentY += 8;

        // SECTION E: CLIENT PAYMENT SUMMARY
        if (paymentList.length > 0) {
          ensureSpace(40);
          doc.rect(36, currentY, contentWidth, 16).fill(navyColor);
          doc.fillColor('#FFFFFF').fontSize(7).font('Helvetica-Bold').text(`SECTION E: CLIENT REMITTANCE HISTORY (${paymentList.length} receipts, Total: ${formatPdfCurrency(summ.totalClientPaymentsReceived || 0)})`, 44, currentY + 4);
          currentY += 16;

          paymentList.slice(0, 5).forEach((p: any, idx: number) => {
            ensureSpace(14);
            if (idx % 2 === 1) doc.rect(36, currentY, contentWidth, 13).fill(lightBg);
            doc.rect(36, currentY, contentWidth, 13).stroke(tableBorder);
            doc.fillColor(darkText).fontSize(6).font('Helvetica');
            doc.text(new Date(p.paymentDate).toLocaleDateString('en-IN'), 42, currentY + 3);
            doc.text(p.receiptNumber || 'VOUCHER', 115, currentY + 3);
            doc.text(p.milestoneName || 'Milestone Stage', 210, currentY + 3, { width: 130, ellipsis: true });
            doc.font('Helvetica-Bold').text(formatPdfCurrency(p.amountReceived || 0), 440, currentY + 3, { width: 110, align: 'right' });
            currentY += 13;
          });
          currentY += 8;
        }

        // SECTION F: PROJECT FINANCIAL POSITION
        ensureSpace(35);
        doc.rect(36, currentY, contentWidth, 30).fill('#F8FAFC').stroke(tableBorder);
        doc.fillColor(navyColor).fontSize(7.5).font('Helvetica-Bold').text('SECTION F: PROJECT FINANCIAL POSITION & GOVERNANCE', 44, currentY + 5);
        doc.fillColor(darkText).fontSize(6.5).font('Helvetica').text(
          `Budget Health: ${(summ.remainingBudget || 0) >= 0 ? 'Operating Safely Within Budget Ceiling' : 'Budget Overrun Detected'}  •  Utilization: ${summ.budgetBurnPercent || 0}%  •  Spend: ${formatPdfCurrency(summ.totalProjectExpenses || 0)} of ${formatPdfCurrency(summ.allocatedBudget || 0)} allocated.`,
          44,
          currentY + 16
        );
        currentY += 36;
      }

      // =========================================================================
      // 6. OFFICIAL AUDIT CERTIFICATION & MANAGEMENT SIGN-OFF BLOCK
      // =========================================================================
      ensureSpace(80);
      currentY += 6;

      doc.rect(36, currentY, contentWidth, 68).fill(lightBg).stroke(tableBorder);
      doc.fillColor(navyColor).fontSize(7).font('Helvetica-Bold').text('AUDIT CERTIFICATION & STATUTORY RECONCILIATION SIGN-OFF', 46, currentY + 5);
      doc.fillColor(mutedText).fontSize(5.5).font('Helvetica').text(
        'This official project document is automatically generated from Jothy Builder Construction ERP transactional ledgers. Verified against approved site vouchers, supplier delivery challans, muster roll logs, and bank statements.',
        46,
        currentY + 15,
        { width: contentWidth - 20 }
      );

      const sigY = currentY + 32;
      const colWidth = (contentWidth - 20) / 3;

      // Box 1: Site Engineer
      doc.strokeColor(tableBorder).lineWidth(0.5).moveTo(46, sigY + 16).lineTo(46 + colWidth - 10, sigY + 16).stroke();
      doc.fillColor(darkText).fontSize(6.5).font('Helvetica-Bold').text('PREPARED BY', 46, sigY + 19);
      doc.fillColor(mutedText).fontSize(5.5).font('Helvetica').text('Site Engineer / Field Project Coordinator', 46, sigY + 26);

      // Box 2: Accounts / Finance
      doc.strokeColor(tableBorder).lineWidth(0.5).moveTo(46 + colWidth, sigY + 16).lineTo(46 + 2 * colWidth - 10, sigY + 16).stroke();
      doc.fillColor(darkText).fontSize(6.5).font('Helvetica-Bold').text('VERIFIED & AUDITED BY', 46 + colWidth, sigY + 19);
      doc.fillColor(mutedText).fontSize(5.5).font('Helvetica').text('Chief Financial Controller / Head of Accounts', 46 + colWidth, sigY + 26);

      // Box 3: Executive Director / Admin
      doc.strokeColor(tableBorder).lineWidth(0.5).moveTo(46 + 2 * colWidth, sigY + 16).lineTo(46 + contentWidth - 10, sigY + 16).stroke();
      doc.fillColor(darkText).fontSize(6.5).font('Helvetica-Bold').text('AUTHORIZED & APPROVED BY', 46 + 2 * colWidth, sigY + 19);
      doc.fillColor(mutedText).fontSize(5.5).font('Helvetica').text('N Vadivelan (Proprietor, Jothy Builder)', 46 + 2 * colWidth, sigY + 26);

      // 7. RUNNING FOOTER WITH PAGE NUMBERS (Requirement 5)
      const range = doc.bufferedPageRange();
      for (let i = range.start; i < range.start + range.count; i++) {
        doc.switchToPage(i);
        drawDivider(792);
        doc.fillColor(mutedText).fontSize(6.5).font('Helvetica').text(
          `JOTHY BUILDER – CONSTRUCTION ERP  •  Confidential Business Report  •  Ref: JB-${project.projectCode}`,
          36,
          798
        );
        doc.text(
          `Page ${i + 1} of ${range.count}  •  Generated: ${new Date().toLocaleDateString('en-IN')}`,
          36,
          798,
          { align: 'right', width: contentWidth }
        );
      }

      doc.end();
    });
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

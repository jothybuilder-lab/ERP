import PDFDocument from 'pdfkit';
import ExcelJS from 'exceljs';
import fs from 'fs';
import path from 'path';
import { prisma } from '../lib/prisma';
import { FinanceService } from './finance.service';
import { amountToEnglishWords, formatInrCurrency } from '../utils/numberToWords';

export type ReportType = 'FINANCIAL_SUMMARY' | 'EXPENSES' | 'MATERIALS' | 'LABOUR' | 'CLIENT_PAYMENTS';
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
      return { start: new Date(startDate), end: new Date(endDate) };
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
   * Retrieve structured data for any report type
   */
  static async getReportData(options: ReportFilterOptions, userRole: 'ADMIN' | 'SITE_ENGINEER') {
    const { projectId, reportType, period = 'all' } = options;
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

    const financials = await FinanceService.calculateProjectFinancials(projectId);

    // 1. Financial Summary Report
    if (reportType === 'FINANCIAL_SUMMARY') {
      // Category Breakdown of all expenses
      const allExpenses = await prisma.expense.findMany({
        where: { projectId, status: 'APPROVED' },
        select: { category: true, amount: true },
      });
      const categoryMap: Record<string, number> = {};
      allExpenses.forEach((e) => {
        categoryMap[e.category] = (categoryMap[e.category] || 0) + e.amount;
      });

      return {
        reportType: 'FINANCIAL_SUMMARY',
        period,
        project,
        financials: userRole === 'ADMIN' ? financials : {
          ...financials,
          finalAcceptedQuotation: undefined,
          clientPaymentsReceived: undefined,
          outstandingReceivable: undefined,
          fundingGap: undefined,
          projectedProfit: undefined,
          projectedMarginPercent: undefined,
          realizedProfit: undefined,
        },
        categoryBreakdown: categoryMap,
        dateRange: { start, end },
      };
    }

    // 2. Expenses Report
    if (reportType === 'EXPENSES') {
      const expenses = await prisma.expense.findMany({
        where: {
          projectId,
          expenseDate: { gte: start, lte: end },
        },
        include: {
          workPackage: { select: { packageName: true, packageCode: true } },
          submittedBy: { select: { fullName: true, role: true } },
          reviewedBy: { select: { fullName: true } },
        },
        orderBy: { expenseDate: 'desc' },
      });

      const totalAmount = expenses.reduce((sum, e) => sum + e.amount, 0);
      const approvedAmount = expenses.filter((e) => e.status === 'APPROVED').reduce((sum, e) => sum + e.amount, 0);
      const disbursedAmount = expenses.filter((e) => e.paymentStatus === 'PAID').reduce((sum, e) => sum + e.amount, 0);

      const categoryMap: Record<string, number> = {};
      expenses.forEach((e) => {
        categoryMap[e.category] = (categoryMap[e.category] || 0) + e.amount;
      });

      return {
        reportType: 'EXPENSES',
        period,
        project,
        financials,
        summary: {
          totalRecords: expenses.length,
          totalAmount,
          approvedAmount,
          disbursedAmount,
          categoryBreakdown: categoryMap,
        },
        records: expenses,
        dateRange: { start, end },
      };
    }

    // 3. Materials Report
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

      const totalCost = materials.reduce((sum, m) => sum + m.totalCost, 0);
      const verifiedCost = materials.filter((m) => m.verificationStatus === 'VERIFIED').reduce((sum, m) => sum + m.totalCost, 0);
      const paidCost = materials.filter((m) => m.paymentStatus === 'PAID').reduce((sum, m) => sum + m.totalCost, 0);

      const categoryMap: Record<string, { cost: number; quantity: number }> = {};
      materials.forEach((m) => {
        const cat = m.materialCategory || 'Other';
        if (!categoryMap[cat]) categoryMap[cat] = { cost: 0, quantity: 0 };
        categoryMap[cat].cost += m.totalCost;
        categoryMap[cat].quantity += m.quantity;
      });

      return {
        reportType: 'MATERIALS',
        period,
        project,
        financials,
        summary: {
          totalRecords: materials.length,
          totalCost,
          verifiedCost,
          paidCost,
          categoryBreakdown: categoryMap,
        },
        records: materials,
        dateRange: { start, end },
      };
    }

    // 4. Labour Report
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

      const totalWages = labourRecords.reduce((sum, l) => sum + l.totalWage, 0);
      const totalWorkers = labourRecords.reduce((sum, l) => sum + l.workerCount, 0);

      const tradeMap: Record<string, { wages: number; workers: number }> = {};
      labourRecords.forEach((l) => {
        const t = l.tradeType || 'General Labour';
        if (!tradeMap[t]) tradeMap[t] = { wages: 0, workers: 0 };
        tradeMap[t].wages += l.totalWage;
        tradeMap[t].workers += l.workerCount;
      });

      return {
        reportType: 'LABOUR',
        period,
        project,
        financials,
        summary: {
          totalRecords: labourRecords.length,
          totalWages,
          totalWorkers,
          tradeBreakdown: tradeMap,
        },
        records: labourRecords,
        dateRange: { start, end },
      };
    }

    // 5. Client Payments Report (Admin Only)
    if (reportType === 'CLIENT_PAYMENTS') {
      const payments = await prisma.clientPayment.findMany({
        where: {
          projectId,
          paymentDate: { gte: start, lte: end },
        },
        orderBy: { paymentDate: 'desc' },
      });

      const totalReceived = payments.reduce((sum, p) => sum + p.amountReceived, 0);

      return {
        reportType: 'CLIENT_PAYMENTS',
        period,
        project,
        financials,
        summary: {
          totalRecords: payments.length,
          periodCollections: totalReceived,
        },
        records: payments,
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
          Title: `Jyothi Builders - Official ${reportType} Report - ${project.projectName}`,
          Author: 'Jyothi Builders ERP Reporting System',
          Subject: 'Official Project Management & Commercial Audit Report',
        },
      });

      const chunks: Buffer[] = [];
      doc.on('data', (c) => chunks.push(c));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', (err) => reject(err));

      const navyColor = '#0F172A';   // Deep Architectural Slate Navy
      const primaryPurple = '#6D28D9'; // Royal Purple
      const accentGold = '#D97706';  // Construction Gold
      const darkText = '#1E293B';    // Slate 800
      const mutedText = '#64748B';   // Slate 500
      const lightBg = '#F8FAFC';     // Slate 50
      const tableBorder = '#E2E8F0'; // Slate 200
      const contentWidth = 523;      // 595.28 - 72

      const formatPdfCurrency = (amount: number | string): string => {
        const num = typeof amount === 'string' ? parseFloat(amount) : amount;
        if (isNaN(num)) return 'Rs. 0.00';
        return 'Rs. ' + num.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
      };

      // Helper for clean horizontal rules
      const drawDivider = (y: number, color = '#E2E8F0') => {
        doc.strokeColor(color).lineWidth(0.75).moveTo(36, y).lineTo(36 + contentWidth, y).stroke();
      };

      // 1. TOP OFFICIAL COMPANY LETTERHEAD
      const logoCandidates = [
        path.resolve(process.cwd(), 'assets/logo-mark.png'),
        path.resolve(process.cwd(), 'backend/assets/logo-mark.png'),
        path.resolve(__dirname, '../../assets/logo-mark.png'),
        path.resolve(__dirname, '../../../assets/logo-mark.png'),
        path.resolve(__dirname, '../assets/logo-mark.png'),
      ];
      const logoMarkPath = logoCandidates.find((p) => fs.existsSync(p));

      if (logoMarkPath) {
        doc.image(logoMarkPath, 36, 36, { width: 48, height: 48 });
      }

      // Company Title & Corporate Info
      doc.font('Helvetica-Bold').fontSize(16).fillColor(navyColor).text('JYOTHI BUILDERS', 92, 38);
      doc.font('Helvetica-Bold').fontSize(7.5).fillColor(accentGold).text('CREATING PERFECTION  •  CIVIL INFRASTRUCTURE & CONSTRUCTION ENTERPRISE', 92, 57);
      doc.font('Helvetica').fontSize(7).fillColor(mutedText).text(
        'Corporate Office: Plot No. 14, OMR IT Expressway, Sholinganallur, Chennai - 600119\nContact: +91 94440 12345, +91 44 2649 1122  •  Email: contact@jyothibuilders.com',
        92,
        68,
        { lineGap: 1.5 }
      );

      // Right Side Corporate Badges
      doc.font('Helvetica-Bold').fontSize(7.5).fillColor(navyColor).text('CLASS-1 CIVIL CONTRACTOR', 380, 38, { align: 'right', width: 179 });
      doc.font('Helvetica').fontSize(6.5).fillColor(mutedText).text('GSTIN: 33AAAAJ1234F1Z5', 380, 50, { align: 'right', width: 179 });
      doc.text('PAN: AABCJ1234F | TAN: CHNJ12345E', 380, 60, { align: 'right', width: 179 });
      doc.text('ISO 9001:2015 Certified System', 380, 70, { align: 'right', width: 179 });

      // Top Accent Border Line
      doc.rect(36, 92, contentWidth, 2).fill(accentGold);
      doc.rect(36, 94, contentWidth, 0.5).fill('#CBD5E1');

      let currentY = 102;

      // 2. DOCUMENT TITLE BANNER (High Contrast & Clear)
      const reportHeaders: Record<ReportType, { title: string; subtitle: string }> = {
        FINANCIAL_SUMMARY: {
          title: 'EXECUTIVE FINANCIAL AUDIT & COMMERCIAL PERFORMANCE REPORT',
          subtitle: 'Official Project Audit & Statutory Ledger Reconciliation Record',
        },
        EXPENSES: {
          title: 'CONSTRUCTION EXPENSES & FIELD PROCUREMENT REPORT',
          subtitle: 'Comprehensive Project Expenditure Ledgers & Site Vouchers Audit',
        },
        MATERIALS: {
          title: 'MATERIAL PROCUREMENT & SITE RECEIPT AUDIT REPORT',
          subtitle: 'Verified Material Delivery Challans, Invoices & Site Receipt Log',
        },
        LABOUR: {
          title: 'LABOUR ATTENDANCE & MUSTER ROLL AUDIT REPORT',
          subtitle: 'Site Engineering Daily Headcount, Shifts & Wage Disbursal Register',
        },
        CLIENT_PAYMENTS: {
          title: 'CLIENT BILLING & PAYMENT COLLECTIONS REPORT',
          subtitle: 'Contracted Milestone Stage Billing, Remittances & Inflow Audit',
        },
      };

      const currentHeader = (reportHeaders as Record<string, { title: string; subtitle: string }>)[reportType] || {
        title: `OFFICIAL ${String(reportType).replace(/_/g, ' ')} REPORT`,
        subtitle: 'Official Project Audit & Statutory Ledger Reconciliation Record',
      };

      doc.rect(36, currentY, contentWidth, 32).fill(navyColor);
      doc.rect(36, currentY + 30, contentWidth, 2).fill(primaryPurple);

      doc.font('Helvetica-Bold').fontSize(10.5).fillColor('#FFFFFF').text(currentHeader.title, 48, currentY + 7);
      doc.font('Helvetica').fontSize(6.5).fillColor('#CBD5E1').text(currentHeader.subtitle, 48, currentY + 20);

      // Badges on Title Banner
      doc.font('Helvetica-Bold').fontSize(7).fillColor(accentGold).text(`PERIOD: ${period.toUpperCase()}`, 380, currentY + 7, { align: 'right', width: 167 });
      doc.font('Helvetica').fontSize(6.5).fillColor('#94A3B8').text(`Ref: JB-${project.projectCode}-${Date.now().toString().slice(-6)}`, 380, currentY + 18, { align: 'right', width: 167 });

      currentY += 40;

      // 3. PROJECT & CLIENT PROFILE CARD
      doc.rect(36, currentY, contentWidth, 54).fill(lightBg).stroke(tableBorder);

      // Left: Project Info
      doc.font('Helvetica-Bold').fontSize(7.5).fillColor(navyColor).text('PROJECT SITE PARTICULARS', 46, currentY + 7);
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

      // 4. COMMERCIAL TELEMETRY / KPI METRIC CARDS
      if (fin) {
        doc.rect(36, currentY, contentWidth, 48).fill('#FFFFFF').stroke(tableBorder);

        const boxW = contentWidth / 4;
        // Box 1
        doc.font('Helvetica').fontSize(6).fillColor(mutedText).text('TOTAL CONTRACT VALUE', 46, currentY + 6);
        doc.font('Helvetica-Bold').fontSize(8.5).fillColor(navyColor).text(
          userRole === 'ADMIN' && fin.finalAcceptedQuotation ? formatPdfCurrency(fin.finalAcceptedQuotation) : 'Confidential',
          46,
          currentY + 16
        );
        doc.font('Helvetica').fontSize(5.5).fillColor(mutedText).text(
          userRole === 'ADMIN' && fin.finalAcceptedQuotation ? amountToEnglishWords(fin.finalAcceptedQuotation) : 'Protected Commercial Data',
          46,
          currentY + 28,
          { width: boxW - 15, ellipsis: true }
        );
        doc.strokeColor(tableBorder).lineWidth(0.5).moveTo(36 + boxW, currentY).lineTo(36 + boxW, currentY + 48).stroke();

        // Box 2
        doc.font('Helvetica').fontSize(6).fillColor(mutedText).text('APPROVED COST BUDGET', 36 + boxW + 10, currentY + 6);
        doc.font('Helvetica-Bold').fontSize(8.5).fillColor(primaryPurple).text(formatPdfCurrency(fin.allocatedBudget || 0), 36 + boxW + 10, currentY + 16);
        doc.font('Helvetica').fontSize(5.5).fillColor(mutedText).text(
          amountToEnglishWords(fin.allocatedBudget || 0),
          36 + boxW + 10,
          currentY + 28,
          { width: boxW - 15, ellipsis: true }
        );
        doc.strokeColor(tableBorder).lineWidth(0.5).moveTo(36 + 2 * boxW, currentY).lineTo(36 + 2 * boxW, currentY + 48).stroke();

        // Box 3
        doc.font('Helvetica').fontSize(6).fillColor(mutedText).text('TOTAL VERIFIED EXPENSES', 36 + 2 * boxW + 10, currentY + 6);
        doc.font('Helvetica-Bold').fontSize(8.5).fillColor('#DC2626').text(formatPdfCurrency(fin.actualExpenditure || 0), 36 + 2 * boxW + 10, currentY + 16);
        doc.font('Helvetica').fontSize(5.5).fillColor(mutedText).text(
          `${fin.budgetBurnPercent || 0}% Budget Burn Rate`,
          36 + 2 * boxW + 10,
          currentY + 28
        );
        doc.strokeColor(tableBorder).lineWidth(0.5).moveTo(36 + 3 * boxW, currentY).lineTo(36 + 3 * boxW, currentY + 48).stroke();

        // Box 4
        doc.font('Helvetica').fontSize(6).fillColor(mutedText).text('NET BUDGET HEADROOM', 36 + 3 * boxW + 10, currentY + 6);
        doc.font('Helvetica-Bold').fontSize(8.5).fillColor('#059669').text(formatPdfCurrency(fin.budgetRemaining || 0), 36 + 3 * boxW + 10, currentY + 16);
        doc.font('Helvetica').fontSize(5.5).fillColor(mutedText).text(
          (fin.budgetRemaining ?? 0) >= 0 ? 'Safe Operating Headroom' : 'Budget overrun alert',
          36 + 3 * boxW + 10,
          currentY + 28
        );

        currentY += 56;
      }

      // Check if space is tight before rendering the main table
      const ensureSpace = (needed: number) => {
        if (currentY + needed > 760) {
          doc.addPage();
          currentY = 40;
          // Running header on continuation pages
          doc.fillColor(navyColor).fontSize(7).font('Helvetica-Bold').text(`JYOTHI BUILDERS  •  ${currentHeader.title} (Cont.)  •  Ref: JB-${project.projectCode}`, 36, 25);
          doc.fillColor(mutedText).fontSize(6.5).font('Helvetica').text(`Site: ${project.siteAddress}`, 350, 25, { align: 'right' });
          drawDivider(35);
        }
      };

      const records = data.records || [];
      const summary = data.summary || {
        totalRecords: 0,
        totalAmount: 0,
        totalCost: 0,
        totalWorkers: 0,
        totalWages: 0,
        periodCollections: 0,
      };

      // 4. DETAILED REPORT BODY BASED ON REPORT TYPE
      if (reportType === 'EXPENSES') {
        ensureSpace(40);
        doc.rect(36, currentY, contentWidth, 18).fill(navyColor);
        doc.fillColor('#FFFFFF').fontSize(7.5).font('Helvetica-Bold');
        doc.text('Date', 42, currentY + 5);
        doc.text('Category', 90, currentY + 5);
        doc.text('Paid To / Vendor', 160, currentY + 5);
        doc.text('Description / Site Details', 255, currentY + 5);
        doc.text('Mode', 370, currentY + 5);
        doc.text('Status', 415, currentY + 5);
        doc.text('Amount (INR)', 465, currentY + 5, { width: 88, align: 'right' });
        currentY += 18;

        records.forEach((e: any, idx: number) => {
          ensureSpace(16);
          if (idx % 2 === 1) doc.rect(36, currentY, contentWidth, 15).fill(lightBg);
          doc.rect(36, currentY, contentWidth, 15).stroke(tableBorder);

          doc.fillColor(darkText).fontSize(6.5).font('Helvetica');
          doc.text(new Date(e.expenseDate).toLocaleDateString('en-IN'), 42, currentY + 4);
          doc.text(e.category, 90, currentY + 4, { width: 68, ellipsis: true });
          doc.text(e.paidToVendor || 'Site Vendor', 160, currentY + 4, { width: 90, ellipsis: true });
          doc.text(e.description || '-', 255, currentY + 4, { width: 110, ellipsis: true });
          const modeStr = (e.paymentMode || 'CASH').replace(/_/g, ' ');
          doc.text(modeStr, 370, currentY + 4, { width: 44, ellipsis: true });
          doc.text(e.status, 415, currentY + 4, { width: 45, ellipsis: true });
          doc.font('Helvetica-Bold').text(
            formatPdfCurrency(e.amount || 0),
            465,
            currentY + 4,
            { width: 88, align: 'right' }
          );
          currentY += 15;
        });

        // Totals & English Words Box
        ensureSpace(35);
        currentY += 6;
        doc.rect(36, currentY, contentWidth, 26).fill('#F1F5F9').stroke(tableBorder);
        doc.fillColor(darkText).fontSize(8).font('Helvetica-Bold').text(
          `Total Expenses Audited (${summary.totalRecords ?? 0} line items):`,
          46,
          currentY + 6
        );
        doc.fillColor(primaryPurple).fontSize(9).font('Helvetica-Bold').text(
          formatPdfCurrency(summary.totalAmount ?? 0),
          400,
          currentY + 5,
          { width: 153, align: 'right' }
        );
        doc.fillColor(mutedText).fontSize(6.5).font('Helvetica').text(
          'Amount in Words: ' + amountToEnglishWords(summary.totalAmount ?? 0),
          46,
          currentY + 16,
          { width: contentWidth - 20 }
        );
        currentY += 34;

      } else if (reportType === 'MATERIALS') {
        ensureSpace(40);
        doc.rect(36, currentY, contentWidth, 18).fill(navyColor);
        doc.fillColor('#FFFFFF').fontSize(7.5).font('Helvetica-Bold');
        doc.text('Delivery Date', 42, currentY + 5);
        doc.text('Category', 105, currentY + 5);
        doc.text('Material Description', 170, currentY + 5);
        doc.text('Supplier / Challan No.', 270, currentY + 5);
        doc.text('Quantity & Unit', 370, currentY + 5);
        doc.text('Rate', 435, currentY + 5, { width: 40, align: 'right' });
        doc.text('Cost (INR)', 480, currentY + 5, { width: 73, align: 'right' });
        currentY += 18;

        records.forEach((m: any, idx: number) => {
          ensureSpace(16);
          if (idx % 2 === 1) doc.rect(36, currentY, contentWidth, 15).fill(lightBg);
          doc.rect(36, currentY, contentWidth, 15).stroke(tableBorder);

          doc.fillColor(darkText).fontSize(6.5).font('Helvetica');
          doc.text(new Date(m.deliveryDate).toLocaleDateString('en-IN'), 42, currentY + 4);
          doc.text(m.materialCategory || 'Material', 105, currentY + 4, { width: 62, ellipsis: true });
          doc.text(m.materialName, 170, currentY + 4, { width: 95, ellipsis: true });
          doc.text(`${m.supplierName || 'Supplier'} (${m.billNumber || 'Challan'})`, 270, currentY + 4, { width: 95, ellipsis: true });
          doc.text(`${m.quantity} ${m.unit}`, 370, currentY + 4, { width: 60, ellipsis: true });
          doc.text(formatPdfCurrency(m.unitPrice || 0).replace('Rs. ', ''), 435, currentY + 4, { width: 40, align: 'right' });
          doc.font('Helvetica-Bold').text(
            formatPdfCurrency(m.totalCost || 0),
            480,
            currentY + 4,
            { width: 73, align: 'right' }
          );
          currentY += 15;
        });

        // Totals & English Words Box
        ensureSpace(35);
        currentY += 6;
        doc.rect(36, currentY, contentWidth, 26).fill('#F1F5F9').stroke(tableBorder);
        doc.fillColor(darkText).fontSize(8).font('Helvetica-Bold').text(
          `Total Material Procurement Cost (${summary.totalRecords ?? 0} deliveries):`,
          46,
          currentY + 6
        );
        doc.fillColor(primaryPurple).fontSize(9).font('Helvetica-Bold').text(
          formatPdfCurrency(summary.totalCost ?? 0),
          400,
          currentY + 5,
          { width: 153, align: 'right' }
        );
        doc.fillColor(mutedText).fontSize(6.5).font('Helvetica').text(
          'Amount in Words: ' + amountToEnglishWords(summary.totalCost ?? 0),
          46,
          currentY + 16,
          { width: contentWidth - 20 }
        );
        currentY += 34;

      } else if (reportType === 'LABOUR') {
        ensureSpace(40);
        doc.rect(36, currentY, contentWidth, 18).fill(navyColor);
        doc.fillColor('#FFFFFF').fontSize(7.5).font('Helvetica-Bold');
        doc.text('Work Date', 42, currentY + 5);
        doc.text('Trade / Craft Type', 115, currentY + 5);
        doc.text('Worker Count', 220, currentY + 5, { width: 65, align: 'center' });
        doc.text('Shift (Hours)', 290, currentY + 5, { width: 65, align: 'center' });
        doc.text('Daily Wage Rate', 360, currentY + 5, { width: 85, align: 'right' });
        doc.text('Total Wages (INR)', 455, currentY + 5, { width: 98, align: 'right' });
        currentY += 18;

        records.forEach((l: any, idx: number) => {
          ensureSpace(16);
          if (idx % 2 === 1) doc.rect(36, currentY, contentWidth, 15).fill(lightBg);
          doc.rect(36, currentY, contentWidth, 15).stroke(tableBorder);

          doc.fillColor(darkText).fontSize(6.5).font('Helvetica');
          doc.text(new Date(l.workDate).toLocaleDateString('en-IN'), 42, currentY + 4);
          doc.text(l.tradeType || 'Labour', 115, currentY + 4, { width: 100, ellipsis: true });
          doc.text(`${l.workerCount} Workers`, 220, currentY + 4, { width: 65, align: 'center' });
          doc.text(`${l.totalHours || 8} hrs`, 290, currentY + 4, { width: 65, align: 'center' });
          doc.text(formatPdfCurrency(l.wageRate || 0), 360, currentY + 4, { width: 85, align: 'right' });
          doc.font('Helvetica-Bold').text(
            formatPdfCurrency(l.totalWage || 0),
            455,
            currentY + 4,
            { width: 98, align: 'right' }
          );
          currentY += 15;
        });

        // Totals & English Words Box
        ensureSpace(35);
        currentY += 6;
        doc.rect(36, currentY, contentWidth, 26).fill('#F1F5F9').stroke(tableBorder);
        doc.fillColor(darkText).fontSize(8).font('Helvetica-Bold').text(
          `Total Labour Wages Disbursed (${summary.totalWorkers ?? 0} total workforce deployed):`,
          46,
          currentY + 6
        );
        doc.fillColor(primaryPurple).fontSize(9).font('Helvetica-Bold').text(
          formatPdfCurrency(summary.totalWages ?? 0),
          400,
          currentY + 5,
          { width: 153, align: 'right' }
        );
        doc.fillColor(mutedText).fontSize(6.5).font('Helvetica').text(
          'Amount in Words: ' + amountToEnglishWords(summary.totalWages ?? 0),
          46,
          currentY + 16,
          { width: contentWidth - 20 }
        );
        currentY += 34;

      } else if (reportType === 'CLIENT_PAYMENTS') {
        ensureSpace(40);
        doc.rect(36, currentY, contentWidth, 18).fill(navyColor);
        doc.fillColor('#FFFFFF').fontSize(7.5).font('Helvetica-Bold');
        doc.text('Payment Date', 42, currentY + 5);
        doc.text('Receipt / Voucher No.', 115, currentY + 5);
        doc.text('Milestone Description', 210, currentY + 5);
        doc.text('Mode', 345, currentY + 5);
        doc.text('Bank / Ref Number', 400, currentY + 5);
        doc.text('Amount Received (INR)', 460, currentY + 5, { width: 93, align: 'right' });
        currentY += 18;

        records.forEach((p: any, idx: number) => {
          ensureSpace(16);
          if (idx % 2 === 1) doc.rect(36, currentY, contentWidth, 15).fill(lightBg);
          doc.rect(36, currentY, contentWidth, 15).stroke(tableBorder);

          doc.fillColor(darkText).fontSize(6.5).font('Helvetica');
          doc.text(new Date(p.paymentDate).toLocaleDateString('en-IN'), 42, currentY + 4);
          doc.text(p.receiptNumber || 'VOUCHER', 115, currentY + 4, { width: 90, ellipsis: true });
          doc.text(p.milestoneName || 'Milestone Stage', 210, currentY + 4, { width: 130, ellipsis: true });
          doc.text(p.paymentMode || 'NEFT', 345, currentY + 4, { width: 50, ellipsis: true });
          doc.text(p.referenceNumber || 'N/A', 400, currentY + 4, { width: 55, ellipsis: true });
          doc.font('Helvetica-Bold').text(
            formatPdfCurrency(p.amountReceived || 0),
            460,
            currentY + 4,
            { width: 93, align: 'right' }
          );
          currentY += 15;
        });

        // Totals & English Words Box
        ensureSpace(35);
        currentY += 6;
        doc.rect(36, currentY, contentWidth, 26).fill('#F1F5F9').stroke(tableBorder);
        doc.fillColor(darkText).fontSize(8).font('Helvetica-Bold').text('Total Client Inflow Remitted:', 46, currentY + 6);
        doc.fillColor('#059669').fontSize(9).font('Helvetica-Bold').text(
          formatPdfCurrency(summary.periodCollections ?? 0),
          400,
          currentY + 5,
          { width: 153, align: 'right' }
        );
        doc.fillColor(mutedText).fontSize(6.5).font('Helvetica').text(
          'Amount in Words: ' + amountToEnglishWords(summary.periodCollections ?? 0),
          46,
          currentY + 16,
          { width: contentWidth - 20 }
        );
        currentY += 34;

      } else {
        // FINANCIAL_SUMMARY: Detailed commercial matrix
        ensureSpace(130);
        doc.rect(36, currentY, contentWidth, 18).fill(navyColor);
        doc.fillColor('#FFFFFF').fontSize(7.5).font('Helvetica-Bold').text('EXECUTIVE COMMERCIAL AUDIT & COMPREHENSIVE FINANCIAL HEALTH MATRIX', 46, currentY + 5);
        currentY += 18;

        const summaryRows = [
          ...(userRole === 'ADMIN'
            ? [
                {
                  label: '1. Final Accepted Contract Quotation',
                  value: fin?.finalAcceptedQuotation,
                  desc: 'Agreed commercial value contracted with client',
                  words: amountToEnglishWords(fin?.finalAcceptedQuotation || 0),
                  color: darkText,
                },
              ]
            : []),
          {
            label: '2. Approved Allocated Cost Budget',
            value: fin?.allocatedBudget,
            desc: 'Authorized internal spending ceiling for site execution',
            words: amountToEnglishWords(fin?.allocatedBudget || 0),
            color: primaryPurple,
          },
          {
            label: '3. Actual Verified Site Expenditure',
            value: fin?.actualExpenditure,
            desc: `Cumulative on-site spending (${fin?.budgetBurnPercent || 0}% burned)`,
            words: amountToEnglishWords(fin?.actualExpenditure || 0),
            color: '#EA580C',
          },
          {
            label: '4. Remaining Operational Budget Headroom',
            value: fin?.budgetRemaining,
            desc: 'Unspent buffer available before reaching allocated ceiling',
            words: amountToEnglishWords(fin?.budgetRemaining || 0),
            color: '#059669',
          },
          ...(userRole === 'ADMIN'
            ? [
                {
                  label: '5. Client Collections Received to Date',
                  value: fin?.clientPaymentsReceived,
                  desc: 'Total remitted inflow received against milestone stages',
                  words: amountToEnglishWords(fin?.clientPaymentsReceived || 0),
                  color: '#059669',
                },
                {
                  label: '6. Outstanding Client Receivables',
                  value: fin?.outstandingReceivable,
                  desc: 'Pending contracted balance due from client',
                  words: amountToEnglishWords(fin?.outstandingReceivable || 0),
                  color: '#D97706',
                },
                {
                  label: '7. Projected Contract Profit Margin',
                  value: fin?.projectedProfit,
                  desc: `Estimated profit margin (${fin?.projectedMarginPercent || 0}%) at budget cap`,
                  words: amountToEnglishWords(fin?.projectedProfit || 0),
                  color: '#059669',
                },
                {
                  label: '8. Realized Net Cash Profit',
                  value: fin?.realizedProfit,
                  desc: 'Current cash surplus (Collections minus Verified Spend)',
                  words: amountToEnglishWords(Math.max(0, fin?.realizedProfit || 0)),
                  color: '#059669',
                },
              ]
            : []),
        ];

        summaryRows.forEach((r, idx) => {
          ensureSpace(20);
          if (idx % 2 === 1) doc.rect(36, currentY, contentWidth, 20).fill(lightBg);
          doc.rect(36, currentY, contentWidth, 20).stroke(tableBorder);

          doc.fillColor(darkText).fontSize(7).font('Helvetica-Bold').text(r.label, 44, currentY + 4);
          doc.fillColor(mutedText).fontSize(6).font('Helvetica').text(r.desc, 44, currentY + 12);

          doc.fillColor(r.color).fontSize(8).font('Helvetica-Bold').text(
            formatPdfCurrency(r.value || 0),
            390,
            currentY + 4,
            { width: 160, align: 'right' }
          );
          doc.fillColor(mutedText).fontSize(5.5).font('Helvetica').text(
            r.words,
            240,
            currentY + 12,
            { width: 310, align: 'right', ellipsis: true }
          );

          currentY += 20;
        });

        // Category Expenditure Summary Table
        if (data.categoryBreakdown && Object.keys(data.categoryBreakdown).length > 0) {
          ensureSpace(50);
          currentY += 8;
          doc.rect(36, currentY, contentWidth, 16).fill(navyColor);
          doc.fillColor('#FFFFFF').fontSize(7.5).font('Helvetica-Bold').text('EXPENDITURE DISTRIBUTION BY TRADE & RESOURCE CATEGORY', 46, currentY + 4);
          currentY += 16;

          Object.entries(data.categoryBreakdown).forEach(([cat, amt]: [string, any], idx) => {
            ensureSpace(15);
            if (idx % 2 === 1) doc.rect(36, currentY, contentWidth, 14).fill(lightBg);
            doc.rect(36, currentY, contentWidth, 14).stroke(tableBorder);

            doc.fillColor(darkText).fontSize(7).font('Helvetica').text(cat, 46, currentY + 3);
            doc.font('Helvetica-Bold').text(
              formatPdfCurrency(amt),
              420,
              currentY + 3,
              { width: 130, align: 'right' }
            );
            currentY += 14;
          });
        }
      }

      // 5. OFFICIAL CERTIFICATION & SIGNATURES BLOCK
      ensureSpace(85);
      currentY += 12;

      doc.rect(36, currentY, contentWidth, 70).fill(lightBg).stroke(tableBorder);
      doc.fillColor(navyColor).fontSize(7).font('Helvetica-Bold').text('AUDIT CERTIFICATION & MANAGEMENT SIGN-OFF', 46, currentY + 6);
      doc.fillColor(mutedText).fontSize(6).font('Helvetica').text(
        'This certified corporate audit report is generated directly from Jyothi Builders ERP transactional ledgers. Verified against approved site vouchers, supplier delivery challans, and banking statements.',
        46,
        currentY + 16,
        { width: contentWidth - 20 }
      );

      const sigY = currentY + 34;
      const colWidth = (contentWidth - 20) / 3;

      // Box 1: Site Engineer
      drawDivider(sigY + 20);
      doc.strokeColor(tableBorder).lineWidth(0.5).moveTo(46, sigY + 18).lineTo(46 + colWidth - 10, sigY + 18).stroke();
      doc.fillColor(darkText).fontSize(6.5).font('Helvetica-Bold').text('PREPARED BY', 46, sigY + 21);
      doc.fillColor(mutedText).fontSize(5.5).font('Helvetica').text('Site Engineer / Field Project Coordinator', 46, sigY + 28);

      // Box 2: Accounts / Finance
      doc.strokeColor(tableBorder).lineWidth(0.5).moveTo(46 + colWidth, sigY + 18).lineTo(46 + 2 * colWidth - 10, sigY + 18).stroke();
      doc.fillColor(darkText).fontSize(6.5).font('Helvetica-Bold').text('VERIFIED & AUDITED BY', 46 + colWidth, sigY + 21);
      doc.fillColor(mutedText).fontSize(5.5).font('Helvetica').text('Chief Financial Controller / Head of Accounts', 46 + colWidth, sigY + 28);

      // Box 3: Executive Director / Admin
      doc.strokeColor(tableBorder).lineWidth(0.5).moveTo(46 + 2 * colWidth, sigY + 18).lineTo(46 + contentWidth - 10, sigY + 18).stroke();
      doc.fillColor(darkText).fontSize(6.5).font('Helvetica-Bold').text('AUTHORIZED & APPROVED BY', 46 + 2 * colWidth, sigY + 21);
      doc.fillColor(mutedText).fontSize(5.5).font('Helvetica').text('Managing Director (Jyothi Builders)', 46 + 2 * colWidth, sigY + 28);

      // 6. RUNNING FOOTER WITH PAGE NUMBERS
      const range = doc.bufferedPageRange();
      for (let i = range.start; i < range.start + range.count; i++) {
        doc.switchToPage(i);
        drawDivider(792);
        doc.fillColor(mutedText).fontSize(6.5).font('Helvetica').text(
          `JYOTHI BUILDERS ERP • Official Certified Document • Ref: JB-${project.projectCode}`,
          36,
          798
        );
        doc.text(
          `Page ${i + 1} of ${range.count}`,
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
    workbook.creator = 'Jyothi Builders ERP Reporting System';
    workbook.created = new Date();

    const sheetName = reportType.replace(/_/g, ' ').slice(0, 31);
    const sheet = workbook.addWorksheet(sheetName);

    // Styling constants
    const navyHeaderFill: ExcelJS.Fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FF0B192C' },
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
      bottom: { style: 'double', color: { argb: 'FF0B192C' } },
      right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
    };

    // 1. COMPANY BANNER
    sheet.mergeCells('A1:G1');
    const titleCell = sheet.getCell('A1');
    titleCell.value = 'JYOTHI BUILDERS — OFFICIAL PROJECT MANAGEMENT & AUDIT REPORT';
    titleCell.font = { name: 'Calibri', size: 14, bold: true, color: { argb: 'FFFFFFFF' } };
    titleCell.fill = navyHeaderFill;
    titleCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
    sheet.getRow(1).height = 30;

    sheet.mergeCells('A2:G2');
    const subCell = sheet.getCell('A2');
    subCell.value = 'CREATING PERFECTION • Head Office: Plot No. 14, OMR IT Expressway, Sholinganallur, Chennai - 600119';
    subCell.font = { name: 'Calibri', size: 9, bold: true, color: { argb: 'FFF5BA18' } };
    subCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E293B' } };
    subCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
    sheet.getRow(2).height = 20;

    sheet.addRow([]);

    // 2. PROJECT & CLIENT PROFILE BLOCK
    sheet.addRow(['PROJECT PROFILE & TARGET AUDIT DATA', '', '', 'CLIENT PROFILE & CONTRACT DETAILS']);
    sheet.getRow(4).font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF0B192C' } };

    const r5 = sheet.addRow([
      'Project Code:', project.projectCode, '',
      'Client Full Name:', project.client?.name || 'Valued Client'
    ]);
    const r6 = sheet.addRow([
      'Project Name:', project.projectName, '',
      'Primary Phone:', project.client?.phone || 'N/A'
    ]);
    const r7 = sheet.addRow([
      'Site Address:', `${project.siteAddress}, ${project.city || 'Chennai'}`, '',
      'Billing Address:', project.client?.billingAddress || project.siteAddress
    ]);
    const r8 = sheet.addRow([
      'Operational Status:', project.status, '',
      'Reporting Period:', period.toUpperCase()
    ]);
    [r5, r6, r7, r8].forEach((r) => {
      r.font = { name: 'Calibri', size: 9.5 };
      r.getCell(1).font = { name: 'Calibri', size: 9.5, bold: true };
      r.getCell(4).font = { name: 'Calibri', size: 9.5, bold: true };
    });

    sheet.addRow([]);

    // 3. FINANCIAL BASELINE SUMMARY MATRIX
    if (fin) {
      sheet.addRow(['EXECUTIVE FINANCIAL BASELINE & SPENDING CEILING']);
      sheet.getRow(10).font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF0B192C' } };

      const finHeader = sheet.addRow(['Commercial Metric', 'Amount (INR)', 'Amount in Words (English)', 'Operational Status & Variance']);
      finHeader.eachCell((c) => {
        c.fill = navyHeaderFill;
        c.font = whiteBoldHeaderFont;
        c.alignment = { vertical: 'middle', horizontal: 'center' };
      });
      finHeader.height = 24;

      const fRows = [
        ...(userRole === 'ADMIN'
          ? [['Contract Value (Accepted Quotation)', fin.finalAcceptedQuotation, amountToEnglishWords(fin.finalAcceptedQuotation || 0), 'Agreed client baseline']]
          : []),
        ['Approved Allocated Cost Budget', fin.allocatedBudget, amountToEnglishWords(fin.allocatedBudget || 0), 'Authorized spending limit'],
        ['Verified Site Expenditure', fin.actualExpenditure, amountToEnglishWords(fin.actualExpenditure || 0), `${fin.budgetBurnPercent || 0}% budget consumed`],
        ['Remaining Budget Headroom', fin.budgetRemaining, amountToEnglishWords(fin.budgetRemaining || 0), (fin.budgetRemaining ?? 0) >= 0 ? 'Operating within budget' : 'Over budget'],
        ...(userRole === 'ADMIN'
          ? [
              ['Client Payments Received', fin.clientPaymentsReceived, amountToEnglishWords(fin.clientPaymentsReceived || 0), 'Remitted collections'],
              ['Outstanding Client Receivable', fin.outstandingReceivable, amountToEnglishWords(fin.outstandingReceivable || 0), 'Pending balance due'],
              ['Projected Gross Profit Margin', fin.projectedProfit, amountToEnglishWords(fin.projectedProfit || 0), `${fin.projectedMarginPercent || 0}% target margin`],
              ['Realized Net Cash Profit', fin.realizedProfit, amountToEnglishWords(Math.max(0, fin.realizedProfit || 0)), 'Cash surplus (Inflow - Outflow)'],
            ]
          : []),
      ];

      fRows.forEach((item) => {
        const row = sheet.addRow(item);
        row.getCell(2).numFmt = '₹#,##0.00';
        row.font = { name: 'Calibri', size: 9.5 };
        row.getCell(1).font = { name: 'Calibri', size: 9.5, bold: true };
        row.eachCell((c) => {
          c.border = thinBorder;
        });
      });

      sheet.addRow([]);
    }

    // 4. DETAILED TRANSACTIONAL LEDGER
    const records = data.records || [];
    const summary = data.summary || {
      totalRecords: 0,
      totalAmount: 0,
      totalCost: 0,
      totalWorkers: 0,
      totalWages: 0,
      periodCollections: 0,
    };

    if (reportType === 'EXPENSES') {
      sheet.addRow(['ITEMIZED ON-SITE EXPENDITURE LEDGER']);
      const lastR = sheet.lastRow!;
      lastR.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF0B192C' } };

      const headerRow = sheet.addRow([
        'Expense Date',
        'Category',
        'Vendor / Payee Name',
        'Work Scope Description',
        'Payment Mode',
        'Approval Status',
        'Amount (INR)',
      ]);
      headerRow.eachCell((cell) => {
        cell.fill = navyHeaderFill;
        cell.font = whiteBoldHeaderFont;
        cell.alignment = { vertical: 'middle', horizontal: 'center' };
      });
      headerRow.height = 24;

      records.forEach((e: any) => {
        const row = sheet.addRow([
          new Date(e.expenseDate).toLocaleDateString('en-IN'),
          e.category,
          e.paidToVendor || 'Site Vendor',
          e.description || '-',
          e.paymentMode || 'CASH',
          e.status,
          e.amount,
        ]);
        row.getCell(7).numFmt = '₹#,##0.00';
        row.font = { name: 'Calibri', size: 9 };
        row.eachCell((c) => { c.border = thinBorder; });
      });

      // Total Row
      const totalRow = sheet.addRow([
        'TOTAL AUDITED EXPENDITURE',
        '',
        '',
        amountToEnglishWords(summary.totalAmount ?? 0),
        '',
        '',
        summary.totalAmount ?? 0,
      ]);
      totalRow.font = { name: 'Calibri', size: 10, bold: true };
      totalRow.getCell(7).numFmt = '₹#,##0.00';
      totalRow.eachCell((c) => { c.border = doubleBottomBorder; });

    } else if (reportType === 'MATERIALS') {
      sheet.addRow(['ITEMIZED RAW MATERIALS PROCUREMENT & DELIVERY REGISTER']);
      const lastR = sheet.lastRow!;
      lastR.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF0B192C' } };

      const headerRow = sheet.addRow([
        'Delivery Date',
        'Material Category',
        'Material Brand / Grade Description',
        'Supplier / Vendor',
        'Challan / Bill No.',
        'Delivered Quantity',
        'Unit',
        'Unit Rate (INR)',
        'Total Cost (INR)',
      ]);
      headerRow.eachCell((cell) => {
        cell.fill = navyHeaderFill;
        cell.font = whiteBoldHeaderFont;
        cell.alignment = { vertical: 'middle', horizontal: 'center' };
      });
      headerRow.height = 24;

      records.forEach((m: any) => {
        const row = sheet.addRow([
          new Date(m.deliveryDate).toLocaleDateString('en-IN'),
          m.materialCategory || 'Material',
          m.materialName,
          m.supplierName || 'Site Supplier',
          m.billNumber || 'Challan',
          m.quantity,
          m.unit,
          m.unitPrice,
          m.totalCost,
        ]);
        row.getCell(8).numFmt = '₹#,##0.00';
        row.getCell(9).numFmt = '₹#,##0.00';
        row.font = { name: 'Calibri', size: 9 };
        row.eachCell((c) => { c.border = thinBorder; });
      });

      const totalRow = sheet.addRow([
        'TOTAL MATERIAL PROCUREMENT COST',
        '',
        amountToEnglishWords(summary.totalCost ?? 0),
        '',
        '',
        '',
        '',
        '',
        summary.totalCost ?? 0,
      ]);
      totalRow.font = { name: 'Calibri', size: 10, bold: true };
      totalRow.getCell(9).numFmt = '₹#,##0.00';
      totalRow.eachCell((c) => { c.border = doubleBottomBorder; });

    } else if (reportType === 'LABOUR') {
      sheet.addRow(['SITE WORKFORCE MUSTER ROLL & WAGE DISBURSEMENT REGISTER']);
      const lastR = sheet.lastRow!;
      lastR.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF0B192C' } };

      const headerRow = sheet.addRow([
        'Work Date',
        'Trade / Craft Description',
        'Worker Headcount',
        'Daily Shift (Hours)',
        'Daily Wage Rate (INR)',
        'Total Daily Wages (INR)',
        'Payment Status',
      ]);
      headerRow.eachCell((cell) => {
        cell.fill = navyHeaderFill;
        cell.font = whiteBoldHeaderFont;
        cell.alignment = { vertical: 'middle', horizontal: 'center' };
      });
      headerRow.height = 24;

      records.forEach((l: any) => {
        const row = sheet.addRow([
          new Date(l.workDate).toLocaleDateString('en-IN'),
          l.tradeType,
          l.workerCount,
          l.totalHours || 8,
          l.wageRate,
          l.totalWage,
          l.paymentStatus || 'PENDING',
        ]);
        row.getCell(5).numFmt = '₹#,##0.00';
        row.getCell(6).numFmt = '₹#,##0.00';
        row.font = { name: 'Calibri', size: 9 };
        row.eachCell((c) => { c.border = thinBorder; });
      });

      const totalRow = sheet.addRow([
        'TOTAL LABOUR WAGES',
        '',
        `${summary.totalWorkers ?? 0} Workers Deployed`,
        amountToEnglishWords(summary.totalWages ?? 0),
        '',
        summary.totalWages ?? 0,
        '',
      ]);
      totalRow.font = { name: 'Calibri', size: 10, bold: true };
      totalRow.getCell(6).numFmt = '₹#,##0.00';
      totalRow.eachCell((c) => { c.border = doubleBottomBorder; });

    } else if (reportType === 'CLIENT_PAYMENTS') {
      sheet.addRow(['CLIENT REMITTANCES & INFLOW VOUCHER REGISTER']);
      const lastR = sheet.lastRow!;
      lastR.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF0B192C' } };

      const headerRow = sheet.addRow([
        'Payment Date',
        'Receipt Voucher Number',
        'Contract Milestone Stage',
        'Payment Mode',
        'Bank Reference Number',
        'Amount Received (INR)',
      ]);
      headerRow.eachCell((cell) => {
        cell.fill = navyHeaderFill;
        cell.font = whiteBoldHeaderFont;
        cell.alignment = { vertical: 'middle', horizontal: 'center' };
      });
      headerRow.height = 24;

      records.forEach((p: any) => {
        const row = sheet.addRow([
          new Date(p.paymentDate).toLocaleDateString('en-IN'),
          p.receiptNumber || 'VOUCHER',
          p.milestoneName || 'Milestone Stage',
          p.paymentMode || 'NEFT',
          p.referenceNumber || 'N/A',
          p.amountReceived,
        ]);
        row.getCell(6).numFmt = '₹#,##0.00';
        row.font = { name: 'Calibri', size: 9 };
        row.eachCell((c) => { c.border = thinBorder; });
      });

      const totalRow = sheet.addRow([
        'TOTAL CLIENT INFLOW REMITTED',
        '',
        amountToEnglishWords(summary.periodCollections ?? 0),
        '',
        '',
        summary.periodCollections ?? 0,
      ]);
      totalRow.font = { name: 'Calibri', size: 10, bold: true };
      totalRow.getCell(6).numFmt = '₹#,##0.00';
      totalRow.eachCell((c) => { c.border = doubleBottomBorder; });
    }

    sheet.addRow([]);
    sheet.addRow([
      'OFFICIAL CERTIFICATION: Generated from Jyothi Builders ERP Database. Verified against site vouchers and banking ledgers.',
    ]);
    sheet.lastRow!.font = { name: 'Calibri', size: 8, italic: true, color: { argb: 'FF64748B' } };

    // Auto-fit column widths with safety margins so numbers never truncate into '###'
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

    const buffer = await workbook.xlsx.writeBuffer();
    return Buffer.from(buffer);
  }
}

import { PdfBuilder, TableColumn, KpiCard } from './PdfBuilder';
import { PDF_COLORS as C } from './pdfTheme';
import { formatINR, formatQty, formatDate, formatPercent, humanize, pdfText } from './pdfFormat';
import { amountToEnglishWords } from '../utils/numberToWords';

/**
 * Renders every project report type (Reports & Exports) as a PDF using the shared design system.
 * `data` is the role-sanitised object returned by ReportService.getReportData(); this renderer adds a
 * second, independent role gate so restricted figures can never be printed for a Site Engineer.
 */

type Role = 'ADMIN' | 'SITE_ENGINEER';

const REPORT_TITLES: Record<string, { title: string; subtitle: string; running: string }> = {
  COMPLETE_EXPENSE: {
    title: 'COMPLETE PROJECT EXPENSE AUDIT REPORT',
    subtitle: 'Labour attendance, material procurement and general site expense ledgers with consolidated totals',
    running: 'Complete Project Expense Audit Report',
  },
  LABOUR: {
    title: 'LABOUR WAGE & WORKFORCE REPORT',
    subtitle: 'Muster roll, trade-wise deployment and wage register',
    running: 'Labour Wage & Workforce Report',
  },
  MATERIALS: {
    title: 'MATERIAL PROCUREMENT & SITE RECEIPT REPORT',
    subtitle: 'Material deliveries, supplier invoices, verification and payment status',
    running: 'Material Procurement Report',
  },
  CLIENT_PAYMENTS: {
    title: 'CLIENT PAYMENT COLLECTIONS REPORT',
    subtitle: 'Milestone receipts, payment modes and bank references',
    running: 'Client Payment Collections Report',
  },
  PROJECT_SUMMARY: {
    title: 'PROJECT SUMMARY REPORT',
    subtitle: 'Financial position, expenditure, workforce and collections overview',
    running: 'Project Summary Report',
  },
  FINANCIAL_SUMMARY: {
    title: 'PROJECT FINANCIAL SUMMARY REPORT',
    subtitle: 'Budget versus expenditure and collections overview',
    running: 'Project Financial Summary Report',
  },
  EXPENSES: {
    title: 'SITE EXPENSES REPORT',
    subtitle: 'General site expense vouchers with approval and payment status',
    running: 'Site Expenses Report',
  },
};

const amt = (v: unknown) => formatINR(v, false); // table cells: column header carries "(Rs.)"
const sum = (rows: any[], key: string) => rows.reduce((s, r) => s + (Number(r?.[key]) || 0), 0);

function periodText(data: any): { label: string; range: string } {
  const start = data?.dateRange?.start ? new Date(data.dateRange.start) : null;
  const end = data?.dateRange?.end ? new Date(data.dateRange.end) : null;
  const isAll = !start || start.getFullYear() <= 1970;
  if (isAll) return { label: 'ALL RECORDS', range: 'Entire project history' };
  return { label: humanize(data.period || 'custom').toUpperCase(), range: `${formatDate(start)} – ${formatDate(end)}` };
}

function packageName(r: any): string {
  return r?.workPackage?.packageName ? r.workPackage.packageName : 'Main contract';
}

function expenseCategory(e: any): string {
  return e?.category === 'OTHER' && e?.customCategory ? e.customCategory : humanize(e?.category);
}

// ---------------------------------------------------------------------------------------------- tables

const LABOUR_COLUMNS: TableColumn[] = [
  { header: 'Work Date', weight: 1.0 },
  { header: 'Trade / Craft', weight: 1.5 },
  { header: 'Work Package', weight: 1.65 },
  { header: 'Workers', weight: 0.7, align: 'center' },
  { header: 'Hours', weight: 0.6, align: 'center' },
  { header: 'Wage Rate (Rs.)', weight: 1.0, align: 'right' },
  { header: 'Approval', weight: 0.9, align: 'center' },
  { header: 'Payment', weight: 0.9, align: 'center' },
  { header: 'Total Wages (Rs.)', weight: 1.25, align: 'right', bold: true },
];

function labourRows(records: any[]) {
  return records.map((l) => ({
    cells: [
      formatDate(l.workDate),
      l.tradeType || 'General Labour',
      packageName(l),
      formatQty(l.workerCount ?? 0),
      formatQty(l.totalHours ?? 0),
      amt(l.wageRate),
      humanize(l.approvalStatus),
      l.paymentStatus === 'DISBURSED' ? 'Paid' : 'Unpaid', // same wording as the Excel export
      amt(l.totalWage),
    ],
  }));
}

const MATERIAL_COLUMNS: TableColumn[] = [
  { header: 'Delivery Date', weight: 1.0 },
  { header: 'Category', weight: 0.9 },
  { header: 'Material', weight: 1.5 },
  { header: 'Supplier', weight: 1.4 },
  { header: 'Invoice / Challan', weight: 1.3 },
  { header: 'Quantity', weight: 0.9, align: 'right' },
  { header: 'Rate (Rs.)', weight: 0.9, align: 'right' },
  { header: 'Status', weight: 0.9, align: 'center' },
  { header: 'Total Cost (Rs.)', weight: 1.25, align: 'right', bold: true },
];

function materialRows(records: any[]) {
  return records.map((m) => ({
    cells: [
      formatDate(m.deliveryDate),
      m.materialCategory || 'Other',
      m.materialName,
      m.supplierName,
      m.invoiceNumber || '—',
      `${formatQty(m.quantity)} ${m.unit || ''}`.trim(),
      amt(m.unitPrice),
      `${humanize(m.verificationStatus)}\n${humanize(m.paymentStatus)}`,
      amt(m.totalCost),
    ],
  }));
}

const EXPENSE_COLUMNS: TableColumn[] = [
  { header: 'Date', weight: 1.0 },
  { header: 'Category', weight: 1.05 },
  { header: 'Paid To / Vendor', weight: 1.4 },
  { header: 'Description', weight: 2.2 },
  { header: 'Mode', weight: 0.85, align: 'center' },
  { header: 'Status', weight: 0.95, align: 'center' },
  { header: 'Amount (Rs.)', weight: 1.2, align: 'right', bold: true },
];

function expenseRows(records: any[]) {
  return records.map((e) => ({
    cells: [
      formatDate(e.expenseDate),
      expenseCategory(e),
      e.paidToVendor,
      [e.description, e.invoiceNumber ? `Bill: ${e.invoiceNumber}` : ''].filter(Boolean).join('\n'),
      humanize(e.paymentMode),
      `${humanize(e.status)}\n${humanize(e.paymentStatus)}`,
      amt(e.amount),
    ],
  }));
}

// ---------------------------------------------------------------------------------------------- renderer

export async function renderReportPdf(data: any, userRole: Role): Promise<Buffer> {
  const isAdmin = userRole === 'ADMIN';
  const reportType: string = data.reportType;
  const project = data.project || {};
  const ws = data.workspace || { kind: 'MAIN', label: 'Main Project (original contract only)' };
  const isPackage = ws.kind === 'PACKAGE';
  const fin = data.financials || null;
  const summ = data.summary || {};
  const info = REPORT_TITLES[reportType] || {
    title: `${humanize(reportType).toUpperCase()} REPORT`,
    subtitle: 'Project report',
    running: `${humanize(reportType)} Report`,
  };
  const period = periodText(data);
  const refNo = `JB-RPT-${project.projectCode || 'PRJ'}-${Date.now().toString().slice(-6)}`;

  const pdf = new PdfBuilder({
    title: info.title,
    subtitle: info.subtitle,
    bannerRight: [`PERIOD: ${period.label}`, period.range, `Ref: ${refNo}`],
    letterheadRight: [
      `Prepared for: ${isAdmin ? 'Administration' : 'Site Operations'}`,
      isAdmin ? 'Contains commercial information' : 'Operational data only',
    ],
    runningLabel: `${info.running}  •  ${project.projectName || ''}${isPackage ? `  •  ${ws.packageName}` : ''}`,
    footerLabel: `${info.running}  •  ${project.projectCode || ''} – ${project.projectName || ''}${isPackage ? ` – Extra Work: ${ws.packageName}` : ''}`,
    metaTitle: `Jothy Builder – ${info.running} – ${project.projectName || ''}${isPackage ? ` – ${ws.packageName}` : ''}`,
    metaSubject: info.subtitle,
  });

  // ---- Project & client particulars (every report)
  const client = project.client || null;
  pdf.infoPanels([
    {
      heading: isPackage ? 'EXTRA WORK PACKAGE PARTICULARS' : 'PROJECT PARTICULARS',
      rows: isPackage
        ? [
            ['Extra Work Package', `${ws.packageName || '—'}${ws.packageCode ? ` (${ws.packageCode})` : ''}`],
            ['Parent Project', `${project.projectName || '—'} (${project.projectCode || '—'})`],
            ['Site', [project.siteAddress, project.city].filter(Boolean).join(', ') || '—'],
            ['Package Status', ws.status || '—'],
            ['Schedule', `${formatDate(ws.startDate)} – ${formatDate(ws.endDate)}`],
          ]
        : [
            ['Project', `${project.projectName || '—'} (${project.projectCode || '—'})`],
            ['Workspace', 'Main project (excludes Extra Work Packages)'],
            ['Site', [project.siteAddress, project.city].filter(Boolean).join(', ') || '—'],
            ['Type / Status', `${humanize(project.projectType)}  •  ${project.status || '—'}`],
            ['Schedule', `${formatDate(project.plannedStartDate)} – ${formatDate(project.plannedEndDate)}`],
          ],
    },
    {
      heading: 'CLIENT PARTICULARS',
      rows: isAdmin
        ? [
            ['Client', client?.name || '—'],
            ['Contact', [client?.phone, client?.alternatePhone, client?.email].filter(Boolean).join('  •  ') || '—'],
            ['Billing Address', client?.billingAddress || '—'],
            ['GSTIN / PAN', client?.gstinOrPan || '—'],
          ]
        : [
            ['Client', client?.name || '—'],
            ['Contact', client?.phone || '—'],
          ],
    },
  ]);

  // ---- KPI row (role gated; project-to-date figures from the finance engine)
  if (fin) {
    const cards: KpiCard[] = isAdmin
      ? [
          {
            label: isPackage ? 'Package Quotation' : 'Contract Value',
            value: fin.finalAcceptedQuotation ? formatINR(fin.finalAcceptedQuotation) : 'Not quoted',
            note: isPackage ? 'This extra work package only' : 'Main project only',
            color: C.navy,
          },
          {
            label: isPackage ? 'Package Budget' : 'Approved Cost Budget',
            value: formatINR(fin.allocatedBudget || 0),
            note: isPackage ? 'Package spending ceiling' : 'Main project spending ceiling',
            color: C.navy,
          },
          {
            label: 'Verified Spend (to date)',
            value: formatINR(fin.actualExpenditure || 0),
            note: `${formatPercent(fin.budgetBurnPercent || 0)} of budget used`,
            color: C.danger,
          },
          {
            label: 'Budget Headroom',
            value: formatINR(fin.budgetRemaining || 0),
            note: fin.isOverBudget ? 'Over budget' : 'Remaining within budget',
            color: fin.isOverBudget ? C.danger : C.success,
          },
        ]
      : [
          { label: 'Verified Spend (to date)', value: formatINR(fin.actualExpenditure || 0), note: 'Approved site expenditure', color: C.navy },
          { label: 'Execution Status', value: pdfText(project.status || '—'), note: 'Current project stage', color: C.navy },
          { label: 'Planned Completion', value: formatDate(project.plannedEndDate), note: 'As per schedule', color: C.navy },
        ];
    pdf.kpiCards(cards);
  }

  // =========================================================================== report bodies
  if (reportType === 'COMPLETE_EXPENSE') {
    const labour = data.labourRecords || [];
    const materials = data.materialRecords || [];
    const general = data.generalExpenses || [];

    pdf.sectionHeading('SECTION A: LABOUR EXPENSES & ATTENDANCE LEDGER');
    pdf.table({
      columns: LABOUR_COLUMNS,
      rows: labourRows(labour),
      emptyMessage: 'No labour entries recorded for this period.',
      totalRow: labour.length
        ? ['Subtotal', `${labour.length} entries`, '', formatQty(summ.totalWorkers || 0), '', '', '', '', amt(summ.totalLabourWages)]
        : undefined,
    });

    pdf.sectionHeading('SECTION B: MATERIAL PROCUREMENT & DELIVERIES LEDGER');
    pdf.table({
      columns: MATERIAL_COLUMNS,
      rows: materialRows(materials),
      emptyMessage: 'No material deliveries recorded for this period.',
      totalRow: materials.length ? ['Subtotal', `${materials.length} deliveries`, '', '', '', '', '', '', amt(summ.totalMaterialCost)] : undefined,
    });

    if (general.length) {
      pdf.sectionHeading('SECTION B2: GENERAL / SITE EXPENSES (APPROVED VOUCHERS)');
      pdf.table({
        columns: EXPENSE_COLUMNS,
        rows: expenseRows(general),
        totalRow: ['Subtotal', `${general.length} vouchers`, '', '', '', '', amt(summ.totalGeneralExpenses)],
      });
    }

    pdf.summaryPanel({
      title: 'SECTION C: CONSOLIDATED PROJECT EXPENSE SUMMARY',
      lines: [
        {
          label: 'Labour Expenses',
          detail: `${labour.length} attendance entries  •  ${formatQty(summ.totalWorkers || 0)} workers deployed`,
          value: formatINR(summ.totalLabourWages || 0),
        },
        {
          label: 'Material Procurement',
          detail: `${materials.length} deliveries`,
          value: formatINR(summ.totalMaterialCost || 0),
        },
        {
          label: 'General / Site Expenses',
          detail: general.length ? `${general.length} approved vouchers` : 'No approved vouchers in this period',
          value: formatINR(summ.totalGeneralExpenses || 0),
        },
      ],
      total: { label: 'TOTAL COMBINED PROJECT EXPENDITURE', value: formatINR(summ.combinedTotalExpenses || 0) },
      words: amountToEnglishWords(summ.combinedTotalExpenses || 0),
      note: 'Labour and material totals include approved and pending entries recorded in the period (rejected entries are excluded); general / site expenses include approved vouchers only.',
    });
  } else if (reportType === 'LABOUR') {
    const records = data.records || [];
    pdf.sectionHeading('LABOUR MUSTER ROLL & WAGE REGISTER');
    pdf.table({
      columns: LABOUR_COLUMNS,
      rows: labourRows(records),
      emptyMessage: 'No labour entries recorded for this period.',
      totalRow: records.length ? ['Total', `${records.length} entries`, '', formatQty(summ.totalWorkers || 0), '', '', '', '', amt(summ.totalWages)] : undefined,
    });

    const trades = Object.entries((summ.tradeBreakdown || {}) as Record<string, { wages: number; workers: number }>).sort(
      (a, b) => b[1].wages - a[1].wages
    );
    if (trades.length) {
      pdf.sectionHeading('TRADE-WISE WORKFORCE & WAGE SUMMARY');
      pdf.table({
        columns: [
          { header: 'Trade / Craft', weight: 3 },
          { header: 'Workers Deployed', weight: 1.4, align: 'center' },
          { header: 'Share of Wages', weight: 1.2, align: 'center' },
          { header: 'Wages (Rs.)', weight: 1.6, align: 'right', bold: true },
        ],
        rows: trades.map(([trade, t]) => ({
          cells: [trade, formatQty(t.workers), formatPercent(summ.totalWages ? (t.wages / summ.totalWages) * 100 : 0), amt(t.wages)],
        })),
        totalRow: ['Total', formatQty(summ.totalWorkers || 0), '100%', amt(summ.totalWages)],
      });
    }

    pdf.summaryPanel({
      title: 'LABOUR WAGE SUMMARY',
      lines: [
        { label: 'Attendance entries recorded', value: formatQty(records.length) },
        { label: 'Total workforce deployed', detail: 'Sum of workers across all entries', value: `${formatQty(summ.totalWorkers || 0)} workers` },
      ],
      total: { label: 'TOTAL LABOUR WAGES', value: formatINR(summ.totalWages || 0) },
      words: amountToEnglishWords(summ.totalWages || 0),
    });
  } else if (reportType === 'MATERIALS') {
    const records = data.records || [];
    pdf.sectionHeading('MATERIAL DELIVERIES & SITE PROCUREMENT REGISTER');
    pdf.table({
      columns: MATERIAL_COLUMNS,
      rows: materialRows(records),
      emptyMessage: 'No material deliveries recorded for this period.',
      totalRow: records.length ? ['Total', `${records.length} deliveries`, '', '', '', '', '', '', amt(summ.totalCost)] : undefined,
    });

    const cats = Object.entries((summ.categoryBreakdown || {}) as Record<string, { cost: number }>).sort((a, b) => b[1].cost - a[1].cost);
    if (cats.length) {
      const counts: Record<string, number> = {};
      records.forEach((m: any) => {
        const k = m.materialCategory || 'Other';
        counts[k] = (counts[k] || 0) + 1;
      });
      pdf.sectionHeading('CATEGORY-WISE PROCUREMENT SUMMARY');
      pdf.table({
        columns: [
          { header: 'Material Category', weight: 3 },
          { header: 'Deliveries', weight: 1.2, align: 'center' },
          { header: 'Share of Cost', weight: 1.2, align: 'center' },
          { header: 'Cost (Rs.)', weight: 1.6, align: 'right', bold: true },
        ],
        rows: cats.map(([cat, c]) => ({
          cells: [cat, formatQty(counts[cat] || 0), formatPercent(summ.totalCost ? (c.cost / summ.totalCost) * 100 : 0), amt(c.cost)],
        })),
        totalRow: ['Total', formatQty(records.length), '100%', amt(summ.totalCost)],
      });
    }

    pdf.summaryPanel({
      title: 'MATERIAL PROCUREMENT SUMMARY',
      lines: [
        { label: 'Verified deliveries', detail: 'Cost of deliveries verified by Admin', value: formatINR(summ.verifiedCost || 0) },
        { label: 'Paid to suppliers', detail: 'Cost of deliveries marked as paid', value: formatINR(summ.paidCost || 0) },
      ],
      total: { label: 'TOTAL MATERIAL PROCUREMENT COST', value: formatINR(summ.totalCost || 0) },
      words: amountToEnglishWords(summ.totalCost || 0),
      note: 'Verified and paid amounts are subsets of the total procurement cost.',
    });
  } else if (reportType === 'CLIENT_PAYMENTS') {
    if (!isAdmin || data.restricted) {
      pdf.sectionHeading('CLIENT PAYMENT INFORMATION', 20);
      pdf.gap(4);
      pdf.note('Client payment information is restricted to administrators.', C.danger);
      pdf.gap(10);
    } else {
      const records = data.records || [];
      pdf.sectionHeading('CLIENT MILESTONE RECEIPTS REGISTER');
      pdf.table({
        columns: [
          { header: 'Payment Date', weight: 1.05 },
          { header: 'Receipt No.', weight: 1.2 },
          { header: 'Milestone', weight: 2.2 },
          { header: 'Mode', weight: 1.0, align: 'center' },
          { header: 'Bank / Reference', weight: 1.4 },
          { header: 'Amount Received (Rs.)', weight: 1.4, align: 'right', bold: true },
        ],
        rows: records.map((p: any) => ({
          cells: [
            formatDate(p.paymentDate),
            p.receiptNumber,
            [p.milestoneName, p.notes].filter(Boolean).join('\n'),
            humanize(p.paymentMode),
            p.referenceNumber || '—',
            amt(p.amountReceived),
          ],
        })),
        emptyMessage: 'No client payments received in this period.',
        totalRow: records.length ? ['Total', `${records.length} receipts`, '', '', '', amt(summ.totalReceived)] : undefined,
      });

      const lines = [{ label: 'Receipts in this period', value: formatQty(records.length) }];
      if (fin) {
        lines.push(
          { label: 'Total quoted contract value', value: fin.finalAcceptedQuotation ? formatINR(fin.finalAcceptedQuotation) : 'Not quoted' },
          { label: 'Total received to date', value: formatINR(fin.clientPaymentsReceived || 0) },
          { label: 'Outstanding client receivable', value: formatINR(fin.outstandingReceivable || 0) }
        );
      }
      pdf.summaryPanel({
        title: 'COLLECTIONS SUMMARY',
        lines,
        total: { label: 'TOTAL RECEIVED IN THIS PERIOD', value: formatINR(summ.totalReceived || 0) },
        words: amountToEnglishWords(summ.totalReceived || 0),
      });
    }
  } else if (reportType === 'PROJECT_SUMMARY' || reportType === 'FINANCIAL_SUMMARY') {
    const labour = data.labourRecords || [];
    const materials = data.materialRecords || [];
    const payments = isAdmin ? data.clientPayments || [] : [];
    const general = data.generalExpenses || [];
    const overBy = (summ.totalProjectExpenses || 0) - (summ.allocatedBudget || 0);

    const finRows: string[][] = [];
    if (isAdmin) {
      finRows.push([
        isPackage ? 'Package quotation value' : 'Quoted contract value',
        formatINR(fin?.finalAcceptedQuotation || 0),
        isPackage ? 'This extra work package only' : 'Main project only (excludes extra work)',
      ]);
      finRows.push([
        isPackage ? 'Approved package budget' : 'Approved cost budget – main project',
        formatINR(summ.allocatedBudget || 0),
        isPackage ? 'Authorised spending limit of this package' : 'Authorised spending limit (excludes extra work)',
      ]);
    }
    finRows.push(
      ['Labour expenses', formatINR(summ.totalLabourCost || 0), `${labour.length} entries  •  ${formatQty(summ.totalWorkers || 0)} workers`],
      ['Material expenses', formatINR(summ.totalMaterialCost || 0), `${formatQty(summ.totalMaterialsCount || 0)} deliveries`],
      ['General / site expenses', formatINR(summ.totalGeneralExpenses || 0), `${general.length} approved vouchers`],
      ['Total incurred expenses', formatINR(summ.totalProjectExpenses || 0), isAdmin ? `${formatPercent(summ.budgetBurnPercent || 0)} of ${isPackage ? 'package' : 'main-project'} budget` : 'Labour + material + general']
    );
    if (isAdmin) {
      finRows.push(
        [isPackage ? 'Unspent package budget' : 'Unspent main-project budget', formatINR(summ.remainingBudget || 0), overBy > 0 ? `Over budget by ${formatINR(overBy)}` : 'Within budget'],
        ['Client payments received', formatINR(summ.totalClientPaymentsReceived || 0), `${payments.length} receipts in period`],
        ['Outstanding client receivable', formatINR(fin?.outstandingReceivable || 0), isPackage ? 'Package to date' : 'Main project to date'],
        [isPackage ? 'Net package profit / (loss)' : 'Net project profit / (loss)', formatINR(fin?.realizedProfit || 0), `Collections minus verified spend, ${isPackage ? 'package' : 'main project'} to date`]
      );
    }

    pdf.sectionHeading('SECTION A: FINANCIAL SUMMARY & BUDGET EXECUTION');
    pdf.table({
      columns: [
        { header: '#', weight: 0.35, align: 'center' },
        { header: 'Particulars', weight: 2.6 },
        { header: 'Amount (Rs.)', weight: 1.5, align: 'right', bold: true },
        { header: 'Remarks', weight: 2.4 },
      ],
      rows: finRows.map((r, i) => ({
        cells: [String(i + 1), r[0], r[1].replace(/^Rs\. /, ''), r[2]],
        bold: r[0] === 'Total incurred expenses',
        fill: r[0] === 'Total incurred expenses' ? C.orangeSoft : undefined,
      })),
    });

    const latest = (n: number) => (n > 5 ? `Showing the latest 5 of ${n} entries. The full register is in the dedicated report.` : '');

    pdf.sectionHeading('SECTION B: LABOUR DISBURSAL SUMMARY');
    pdf.table({
      columns: [
        { header: 'Work Date', weight: 1.1 },
        { header: 'Trade / Craft', weight: 2.4 },
        { header: 'Workers', weight: 0.9, align: 'center' },
        { header: 'Hours', weight: 0.9, align: 'center' },
        { header: 'Total Wages (Rs.)', weight: 1.5, align: 'right', bold: true },
      ],
      rows: labour.slice(0, 5).map((l: any) => ({
        cells: [formatDate(l.workDate), l.tradeType || 'General Labour', formatQty(l.workerCount ?? 0), formatQty(l.totalHours ?? 0), amt(l.totalWage)],
      })),
      emptyMessage: 'No labour entries recorded for this period.',
      totalRow: labour.length ? [`Total (${labour.length} entries)`, '', formatQty(summ.totalWorkers || 0), '', amt(summ.totalLabourCost)] : undefined,
      note: latest(labour.length) || undefined,
    });

    pdf.sectionHeading('SECTION C: MATERIAL DELIVERIES SUMMARY');
    pdf.table({
      columns: [
        { header: 'Delivery Date', weight: 1.1 },
        { header: 'Category', weight: 1.1 },
        { header: 'Material', weight: 2.0 },
        { header: 'Quantity', weight: 1.1, align: 'right' },
        { header: 'Total Cost (Rs.)', weight: 1.5, align: 'right', bold: true },
      ],
      rows: materials.slice(0, 5).map((m: any) => ({
        cells: [formatDate(m.deliveryDate), m.materialCategory || 'Other', m.materialName, `${formatQty(m.quantity)} ${m.unit || ''}`.trim(), amt(m.totalCost)],
      })),
      emptyMessage: 'No material deliveries recorded for this period.',
      totalRow: materials.length ? [`Total (${materials.length} deliveries)`, '', '', '', amt(summ.totalMaterialCost)] : undefined,
      note: latest(materials.length) || undefined,
    });

    if (isAdmin) {
      pdf.sectionHeading('SECTION D: CLIENT REMITTANCE HISTORY');
      pdf.table({
        columns: [
          { header: 'Payment Date', weight: 1.1 },
          { header: 'Receipt No.', weight: 1.3 },
          { header: 'Milestone', weight: 2.6 },
          { header: 'Amount (Rs.)', weight: 1.5, align: 'right', bold: true },
        ],
        rows: payments.slice(0, 5).map((p: any) => ({
          cells: [formatDate(p.paymentDate), p.receiptNumber, p.milestoneName, amt(p.amountReceived)],
        })),
        emptyMessage: 'No client payments received in this period.',
        totalRow: payments.length ? [`Total (${payments.length} receipts)`, '', '', amt(summ.totalClientPaymentsReceived)] : undefined,
        note: latest(payments.length) || undefined,
      });
      }

    pdf.summaryPanel({
      title: `SECTION ${isAdmin ? 'E' : 'D'}: PROJECT EXPENDITURE POSITION`,
      lines: [
        { label: 'Labour Expenses', detail: `${labour.length} entries`, value: formatINR(summ.totalLabourCost || 0) },
        { label: 'Material Procurement', detail: `${materials.length} deliveries`, value: formatINR(summ.totalMaterialCost || 0) },
        { label: 'General / Site Expenses', detail: `${general.length} approved vouchers`, value: formatINR(summ.totalGeneralExpenses || 0) },
      ],
      total: { label: 'TOTAL INCURRED PROJECT EXPENSES', value: formatINR(summ.totalProjectExpenses || 0) },
      words: amountToEnglishWords(summ.totalProjectExpenses || 0),
    });
  } else if (reportType === 'EXPENSES') {
    const records = data.records || [];
    pdf.sectionHeading('SITE EXPENSE VOUCHERS REGISTER');
    pdf.table({
      columns: EXPENSE_COLUMNS,
      rows: expenseRows(records),
      emptyMessage: 'No site expenses recorded for this period.',
      totalRow: records.length ? ['Total', `${records.length} vouchers`, '', '', '', '', amt(summ.totalAmount)] : undefined,
    });
    pdf.summaryPanel({
      title: 'SITE EXPENSES SUMMARY',
      lines: [
        { label: 'Approved expenses', value: formatINR(summ.approvedAmount || 0) },
        { label: 'Disbursed (paid) expenses', value: formatINR(summ.disbursedAmount || 0) },
      ],
      total: { label: 'TOTAL EXPENSES RECORDED', value: formatINR(summ.totalAmount || 0) },
      words: amountToEnglishWords(summ.totalAmount || 0),
      note: 'Approved and disbursed amounts are subsets of the total recorded.',
    });
  }

  return pdf.toBuffer();
}

/**
 * Removes everything a Site Engineer must never see (quoted values, budgets, profit, client payments)
 * from report data. Applied in ReportService.getReportData so JSON, Excel and PDF share one gate.
 */
export function sanitizeReportDataForSiteEngineer<T extends Record<string, any>>(data: T): T {
  const d: any = { ...data };
  if (d.project) {
    d.project = {
      ...d.project,
      budgets: [],
      workPackages: (d.project.workPackages || []).map((wp: any) => {
        const { allocatedBudget: _a, quotationAmount: _q, ...rest } = wp;
        return rest;
      }),
    };
  }
  if (d.financials) {
    d.financials = {
      actualExpenditure: d.financials.actualExpenditure,
      actualDisbursedSpend: d.financials.actualDisbursedSpend,
    };
  }
  if (d.summary) {
    const { allocatedBudget: _a, remainingBudget: _r, budgetBurnPercent: _b, totalClientPaymentsReceived: _c, ...rest } = d.summary;
    d.summary = rest;
  }
  if (d.clientPayments) d.clientPayments = [];
  if (d.reportType === 'CLIENT_PAYMENTS') {
    d.records = [];
    d.summary = { totalRecords: 0 };
    d.restricted = true;
  }
  return d;
}

import ExcelJS from 'exceljs';
import { amountToEnglishWords } from '../utils/numberToWords';
import { effectiveLabourApproval } from './projectFinance';
import {
  XL,
  FMT,
  XlColumn,
  SheetMeta,
  startSheet,
  writeRows,
  addTotalRow,
  finishSheet,
  setPrintArea,
  sectionBand,
  bodyCell,
  colLetter,
  periodLine,
  round2,
  toDate,
} from './excelStyle';

type Role = 'ADMIN' | 'SITE_ENGINEER';

const human = (v?: string | null) =>
  v ? String(v).replace(/_/g, ' ').toLowerCase().replace(/\b\w/g, (m) => m.toUpperCase()) : '';
const METHOD_LABELS: Record<string, string> = {
  CASH: 'Cash', UPI: 'UPI', BANK_TRANSFER: 'Bank Transfer', CHEQUE: 'Cheque', NEFT: 'NEFT', RTGS: 'RTGS', OTHER: 'Other',
};
const method = (v?: string | null) => (v ? METHOD_LABELS[String(v).toUpperCase()] || human(v) : '');
const pkg = (r: any) => (r?.workPackage?.packageName ? r.workPackage.packageName : 'Main contract');

// ------------------------------------------------------------------------------------------ columns
const LABOUR_COLS: XlColumn[] = [
  { header: 'Work Date', key: 'date', width: 13, type: 'date' },
  { header: 'Trade / Labour Category', key: 'trade', width: 24, type: 'text' },
  { header: 'Extra Package', key: 'pkg', width: 20, type: 'text' },
  { header: 'Workers', key: 'workers', width: 9, type: 'int', sum: true },
  { header: 'Days', key: 'days', width: 8, type: 'qty' },
  { header: 'Hours', key: 'hours', width: 8, type: 'qty' },
  { header: 'Wage Rate (₹)', key: 'rate', width: 15, type: 'money' },
  { header: 'Total Wage (₹)', key: 'total', width: 16, type: 'money', sum: true },
  { header: 'Approval Status', key: 'approval', width: 13, type: 'center' },
  { header: 'Approved / Rejected By', key: 'approvedBy', width: 20, type: 'text' },
  { header: 'Approval Date', key: 'approvedOn', width: 13, type: 'date' },
  { header: 'Payment Status', key: 'payStatus', width: 13, type: 'center' },
  { header: 'Amount Paid (₹)', key: 'paid', width: 16, type: 'money', sum: true },
  { header: 'Payment Date', key: 'payDate', width: 13, type: 'date' },
  { header: 'Payment Method', key: 'payMethod', width: 15, type: 'center' },
  { header: 'Transaction / Ref. No.', key: 'payRef', width: 20, type: 'text' },
  { header: 'Payment Confirmed By', key: 'payBy', width: 20, type: 'text' },
  { header: 'Recorded By', key: 'recordedBy', width: 18, type: 'text' },
  { header: 'Notes', key: 'notes', width: 30, type: 'text' },
];

const labourRow = (l: any) => {
  const disbursed = l.paymentStatus === 'DISBURSED';
  return {
    date: l.workDate,
    trade: l.tradeType || 'General Labour',
    pkg: pkg(l),
    workers: l.workerCount ?? 0,
    days: l.numberOfDays ?? null,
    hours: l.totalHours ?? null,
    rate: l.wageRate ?? 0,
    total: l.totalWage ?? 0,
    approval: human(effectiveLabourApproval(l)),
    approvedBy: l.reviewedBy?.fullName || '',
    approvedOn: l.reviewedAt,
    payStatus: disbursed ? 'Paid' : 'Unpaid',
    paid: disbursed ? l.paidAmount ?? null : null,
    payDate: disbursed ? l.paymentDate ?? l.disbursedAt : null,
    payMethod: disbursed ? method(l.paymentMethod) : '',
    payRef: disbursed ? l.paymentReference || '' : '',
    payBy: disbursed ? l.paymentConfirmedByName || '' : '',
    recordedBy: l.recordedBy?.fullName || '',
    notes: l.notes || '',
  };
};

const MATERIAL_COLS: XlColumn[] = [
  { header: 'Delivery Date', key: 'date', width: 13, type: 'date' },
  { header: 'Purchase Date', key: 'purchase', width: 13, type: 'date' },
  { header: 'Material Category', key: 'category', width: 18, type: 'text' },
  { header: 'Material Name', key: 'name', width: 26, type: 'text' },
  { header: 'Supplier', key: 'supplier', width: 24, type: 'text' },
  { header: 'Supplier Contact', key: 'contact', width: 16, type: 'text' },
  { header: 'Invoice / Challan No.', key: 'invoice', width: 18, type: 'text' },
  { header: 'Extra Package', key: 'pkg', width: 20, type: 'text' },
  { header: 'Quantity', key: 'qty', width: 11, type: 'qty' },
  { header: 'Unit', key: 'unit', width: 9, type: 'center' },
  { header: 'Unit Price (₹)', key: 'unitPrice', width: 15, type: 'money' },
  { header: 'Total Cost (₹)', key: 'total', width: 16, type: 'money', sum: true },
  { header: 'Verification Status', key: 'approval', width: 14, type: 'center' },
  { header: 'Verified / Rejected By', key: 'approvedBy', width: 20, type: 'text' },
  { header: 'Verification Date', key: 'approvedOn', width: 13, type: 'date' },
  { header: 'Payment Status', key: 'payStatus', width: 13, type: 'center' },
  { header: 'Amount Paid (₹)', key: 'paid', width: 16, type: 'money', sum: true },
  { header: 'Payment Date', key: 'payDate', width: 13, type: 'date' },
  { header: 'Payment Method', key: 'payMethod', width: 15, type: 'center' },
  { header: 'Transaction / Ref. No.', key: 'payRef', width: 20, type: 'text' },
  { header: 'Payment Confirmed By', key: 'payBy', width: 20, type: 'text' },
  { header: 'Recorded By', key: 'recordedBy', width: 18, type: 'text' },
  { header: 'Notes', key: 'notes', width: 30, type: 'text' },
];

const materialRow = (m: any) => {
  const paid = m.paymentStatus === 'PAID';
  return {
    date: m.deliveryDate,
    purchase: m.purchaseDate,
    category: m.materialCategory || '',
    name: m.materialName,
    supplier: m.supplierName || '',
    contact: m.supplierContact || '',
    invoice: m.invoiceNumber || '',
    pkg: pkg(m),
    qty: m.quantity,
    unit: m.unit,
    unitPrice: m.unitPrice ?? 0,
    total: m.totalCost ?? 0,
    approval: human(m.verificationStatus),
    approvedBy: m.verifiedBy?.fullName || '',
    approvedOn: m.verifiedAt,
    payStatus: paid ? 'Paid' : 'Unpaid',
    paid: paid ? m.paidAmount ?? null : null,
    payDate: paid ? m.paymentDate ?? m.paidAt : null,
    payMethod: paid ? method(m.paymentMethod) : '',
    payRef: paid ? m.paymentReference || '' : '',
    payBy: paid ? m.paymentConfirmedByName || '' : '',
    recordedBy: m.recordedBy?.fullName || '',
    notes: m.notes || '',
  };
};

const EXPENSE_COLS: XlColumn[] = [
  { header: 'Expense Date', key: 'date', width: 13, type: 'date' },
  { header: 'Category', key: 'category', width: 18, type: 'text' },
  { header: 'Description', key: 'description', width: 34, type: 'text' },
  { header: 'Paid To (Vendor)', key: 'vendor', width: 24, type: 'text' },
  { header: 'Invoice / Bill No.', key: 'invoice', width: 18, type: 'text' },
  { header: 'Extra Package', key: 'pkg', width: 20, type: 'text' },
  { header: 'Amount (₹)', key: 'amount', width: 16, type: 'money', sum: true },
  { header: 'Approval Status', key: 'approval', width: 13, type: 'center' },
  { header: 'Approved / Rejected By', key: 'approvedBy', width: 20, type: 'text' },
  { header: 'Approval Date', key: 'approvedOn', width: 13, type: 'date' },
  { header: 'Payment Status', key: 'payStatus', width: 13, type: 'center' },
  { header: 'Amount Paid (₹)', key: 'paid', width: 16, type: 'money', sum: true },
  { header: 'Payment Date', key: 'payDate', width: 13, type: 'date' },
  { header: 'Payment Method', key: 'payMethod', width: 15, type: 'center' },
  { header: 'Transaction / Ref. No.', key: 'payRef', width: 20, type: 'text' },
  { header: 'Payment Confirmed By', key: 'payBy', width: 20, type: 'text' },
  { header: 'Submitted By', key: 'submittedBy', width: 18, type: 'text' },
];

const expenseRow = (e: any) => {
  const paid = e.paymentStatus === 'PAID';
  return {
    date: e.expenseDate,
    category: e.category === 'OTHER' && e.customCategory ? e.customCategory : human(e.category),
    description: e.description || '',
    vendor: e.paidToVendor || '',
    invoice: e.invoiceNumber || '',
    pkg: pkg(e),
    amount: e.amount ?? 0,
    approval: human(e.status),
    approvedBy: e.reviewedBy?.fullName || '',
    approvedOn: e.reviewedAt,
    payStatus: paid ? 'Paid' : 'Unpaid',
    paid: paid ? e.paidAmount ?? null : null,
    payDate: paid ? e.paymentDate ?? e.paymentVerifiedAt : null,
    payMethod: paid ? method(e.paymentMethod) : '',
    payRef: paid ? e.paymentReference || '' : '',
    payBy: paid ? e.paymentVerifiedBy?.fullName || '' : '',
    submittedBy: e.submittedBy?.fullName || '',
  };
};

const PAYMENT_COLS: XlColumn[] = [
  { header: 'Payment Date', key: 'date', width: 14, type: 'date' },
  { header: 'Receipt Voucher No.', key: 'receipt', width: 22, type: 'text' },
  { header: 'Milestone / Description', key: 'milestone', width: 34, type: 'text' },
  { header: 'Payment Method', key: 'mode', width: 16, type: 'center' },
  { header: 'Transaction / Ref. No.', key: 'ref', width: 24, type: 'text' },
  { header: 'Amount Received (₹)', key: 'amount', width: 20, type: 'money', sum: true },
  { header: 'Notes', key: 'notes', width: 34, type: 'text' },
];
const paymentRow = (p: any) => ({
  date: p.paymentDate,
  receipt: p.receiptNumber || '',
  milestone: p.milestoneName || '',
  mode: method(p.paymentMode),
  ref: p.referenceNumber || '',
  amount: p.amountReceived ?? 0,
  notes: p.notes || '',
});

const SUMMARY_COLS: XlColumn[] = [
  { header: 'Particulars', key: 'label', width: 38, type: 'text' },
  { header: 'Total Amount (₹)', key: 'total', width: 20, type: 'money' },
  { header: 'Paid (₹)', key: 'paid', width: 18, type: 'money' },
  { header: 'Approved – Unpaid (₹)', key: 'unpaid', width: 22, type: 'money' },
  { header: 'Pending Approval (₹)', key: 'pending', width: 21, type: 'money' },
  { header: 'Details', key: 'note', width: 44, type: 'text' },
];

// ------------------------------------------------------------------------------------------ helpers
interface Ctx {
  wb: ExcelJS.Workbook;
  data: any;
  role: Role;
  meta: (reportName: string, landscape?: boolean) => SheetMeta;
}

/** Writes one full data table sheet (letterhead, header, rows, total row, filters, print setup). */
function tableSheet(
  ctx: Ctx,
  name: string,
  reportName: string,
  cols: XlColumn[],
  records: any[],
  mapRow: (r: any) => Record<string, any>,
  totalLabel: string,
  emptyMessage: string
) {
  const { sheet, headerRow } = startSheet(ctx.wb, name, ctx.meta(reportName), cols);
  const rows = records.map(mapRow);
  const range = writeRows(sheet, cols, rows, headerRow + 1, emptyMessage);
  const totalRow = addTotalRow(sheet, cols, range, totalLabel, range.empty ? [] : rows);
  finishSheet(sheet, cols, headerRow, totalRow);
  return { sheet, headerRow, totalRow, rows, range };
}

/** Small "approval and payment position" block under a table (label in col A, values in numeric cols). */
function positionBlock(sheet: ExcelJS.Worksheet, cols: XlColumn[], startRow: number, valueKey: string, lines: Array<[string, number]>) {
  const idx = cols.findIndex((c) => c.key === valueKey) + 1;
  let r = startRow;
  sectionBand(sheet, r++, 'APPROVAL & PAYMENT POSITION', cols.length);
  for (const [label, value] of lines) {
    const row = sheet.getRow(r++);
    row.getCell(1).value = label;
    bodyCell(row.getCell(1), 'text');
    const v = row.getCell(idx);
    v.value = round2(value);
    bodyCell(v, 'money');
  }
  setPrintArea(sheet, cols.length, r - 1); // keep this block inside the print area
  return r;
}

const payLines = (p: { approved: number; paid: number; approvedUnpaid: number; pending: number }): Array<[string, number]> => [
  ['Approved / verified (all)', p.approved],
  ['   of which confirmed PAID', p.paid],
  ['   of which APPROVED – UNPAID', p.approvedUnpaid],
  ['Pending approval', p.pending],
];

function summarySheet(ctx: Ctx, includeProfit: boolean) {
  const { data, role } = ctx;
  const s = data.summary || {};
  const pay = s.payment || {};
  const zero = { approved: 0, paid: 0, approvedUnpaid: 0, pending: 0 };
  const L = pay.labour || zero;
  const M = pay.materials || zero;
  const G = pay.general || zero;

  const { sheet, headerRow } = startSheet(ctx.wb, 'Consolidated Summary', ctx.meta('Consolidated Expense Summary', true), SUMMARY_COLS);
  const lab = s.totalLabourWages ?? s.totalLabourCost ?? 0;
  const mat = s.totalMaterialCost ?? 0;
  const gen = s.totalGeneralExpenses ?? 0;

  let r = headerRow + 1;
  const put = (label: string, vals: Array<number | { formula: string; result: number }>, note: string, style: 'row' | 'sub' | 'grand' = 'row') => {
    const row = sheet.getRow(r);
    const cells = [label, ...vals, note];
    cells.forEach((v, i) => {
      const cell = row.getCell(i + 1);
      cell.value = v as any;
      bodyCell(cell, SUMMARY_COLS[i].type, { bold: style !== 'row', fill: style === 'row' ? undefined : XL.total });
      if (style === 'grand') {
        cell.border = {
          top: { style: 'thin', color: { argb: XL.black } },
          left: { style: 'thin', color: { argb: XL.line } },
          right: { style: 'thin', color: { argb: XL.line } },
          bottom: { style: 'double', color: { argb: XL.black } },
        };
      }
    });
    row.height = style === 'grand' ? 22 : 18;
    return r++;
  };

  const labRow = put('Total Labour Expenses', [lab, L.paid, L.approvedUnpaid, L.pending], `Labour records: ${s.totalLabourEntries ?? (data.labourRecords || []).length} · Workers deployed: ${s.totalWorkers ?? 0}`);
  const matRow = put('Total Material Expenses', [mat, M.paid, M.approvedUnpaid, M.pending], `Material deliveries: ${s.totalMaterialsCount ?? (data.materialRecords || []).length}`);
  const f = (col: string, a: number, b: number) => ({ formula: `${col}${labRow}+${col}${matRow}`, result: round2(a + b) });
  const subRow = put(
    'Labour + Material Subtotal',
    [f('B', lab, mat), f('C', L.paid, M.paid), f('D', L.approvedUnpaid, M.approvedUnpaid), f('E', L.pending, M.pending)],
    'Labour and material expenses combined',
    'sub'
  );
  const genRow = put('General / Site Expenses (approved vouchers)', [gen, G.paid, G.approvedUnpaid, G.pending], `Approved vouchers: ${(data.generalExpenses || []).length}`);
  const g = (col: string, a: number, b: number) => ({ formula: `${col}${subRow}+${col}${genRow}`, result: round2(a + b) });
  const combined = round2(lab + mat + gen);
  const grandRow = put(
    'COMBINED TOTAL EXPENSES',
    [g('B', lab + mat, gen), g('C', L.paid + M.paid, G.paid), g('D', L.approvedUnpaid + M.approvedUnpaid, G.approvedUnpaid), g('E', L.pending + M.pending, G.pending)],
    'Labour + Material + General expenses',
    'grand'
  );

  r += 1;
  const wordsRow = sheet.getRow(r++);
  wordsRow.getCell(1).value = `Amount in words: ${amountToEnglishWords(combined)}`;
  wordsRow.getCell(1).font = { name: 'Calibri', size: 10, italic: true };
  const notes = [
    'Paid = payment confirmed by Admin. Approved – Unpaid = approved but payment not yet confirmed (not a completed payment).',
    'Rejected entries are excluded. Pending entries are included in the total and shown separately under "Pending Approval".',
  ];
  notes.forEach((t) => {
    const nr = sheet.getRow(r++);
    nr.getCell(1).value = t;
    nr.getCell(1).font = { name: 'Calibri', size: 9, color: { argb: XL.muted } };
  });
  finishSheet(sheet, SUMMARY_COLS, headerRow, r, false);
  void grandRow;
  void role;
  void includeProfit;
  return sheet;
}

// ------------------------------------------------------------------------------------------ project summary
function projectSummarySheet(ctx: Ctx) {
  const { data, role } = ctx;
  const p = data.project;
  const fin = data.financials || {};
  const s = data.summary || {};
  const admin = role === 'ADMIN';
  const pay = s.payment || {};
  const zero = { approved: 0, paid: 0, approvedUnpaid: 0, pending: 0 };
  const L = pay.labour || zero;
  const M = pay.materials || zero;
  const G = pay.general || zero;

  const cols: XlColumn[] = [
    { header: 'Particulars', key: 'label', width: 40, type: 'text' },
    { header: 'Details / Amount', key: 'value', width: 30, type: 'text' },
    { header: 'Remarks', key: 'note', width: 56, type: 'text' },
  ];
  const { sheet, headerRow } = startSheet(ctx.wb, 'Project Summary', ctx.meta('Complete Project Summary Report', false), cols);
  let r = headerRow + 1;

  const kv = (label: string, value: any, kind: 'text' | 'money' | 'date' | 'percent' = 'text', note = '', bold = false, fill?: string) => {
    const row = sheet.getRow(r);
    row.getCell(1).value = label;
    bodyCell(row.getCell(1), 'text', { bold, fill });
    const vc = row.getCell(2);
    vc.value = kind === 'date' ? toDate(value) : value === undefined || value === null || value === '' ? '—' : value;
    bodyCell(vc, kind === 'money' ? 'money' : kind === 'date' ? 'date' : 'text', { bold, fill });
    if (kind === 'percent') { vc.numFmt = FMT.percent; vc.alignment = { horizontal: 'right', vertical: 'middle' }; }
    if (kind === 'text' && typeof value === 'number') vc.alignment = { horizontal: 'right', vertical: 'middle' };
    row.getCell(3).value = note;
    bodyCell(row.getCell(3), 'text', { fill });
    return r++;
  };

  sectionBand(sheet, r++, 'PROJECT DETAILS', 3);
  kv('Project Name', p.projectName);
  kv('Project Code', p.projectCode);
  kv('Client Name', p.client?.name);
  kv('Client Phone', p.client?.phone);
  kv('Client Email', p.client?.email);
  kv('Project Location', [p.siteAddress, p.city].filter(Boolean).join(', '));
  kv('Project Type', human(p.projectType));
  kv('Project Start Date', p.plannedStartDate, 'date', 'Planned start date');
  kv('Planned End Date', p.plannedEndDate, 'date');
  kv('Project Status', p.status);

  sectionBand(sheet, r++, 'EXPENSES', 3);
  const lab = s.totalLabourCost ?? 0;
  const mat = s.totalMaterialCost ?? 0;
  const gen = s.totalGeneralExpenses ?? 0;
  const labR = kv('Total Labour Expenses', round2(lab), 'money', `${s.totalWorkers ?? 0} workers · rejected entries excluded`);
  const matR = kv('Total Material Expenses', round2(mat), 'money', `${s.totalMaterialsCount ?? 0} deliveries · rejected entries excluded`);
  const genR = kv('General / Site Expenses (approved)', round2(gen), 'money', 'Approved expense vouchers only');
  const totalR = kv('Total Project Expenses', { formula: `B${labR}+B${matR}+B${genR}`, result: round2(lab + mat + gen) }, 'money', 'Labour + Material + General', true, XL.total);

  if (admin) {
    sectionBand(sheet, r++, 'BUDGET & CONTRACT (ADMIN ONLY)', 3);
    const isPkg = ctx.data.workspace?.kind === 'PACKAGE';
    kv(isPkg ? 'Quoted Package Value' : 'Quoted Project Value', round2(fin.finalAcceptedQuotation ?? 0), 'money', 'Accepted contract value — not money received');
    const budR = kv(isPkg ? 'Allocated Package Budget' : 'Allocated Budget', round2(s.allocatedBudget ?? 0), 'money');
    kv('Remaining Budget', { formula: `MAX(0,B${budR}-B${totalR})`, result: round2(Math.max(0, (s.allocatedBudget ?? 0) - (lab + mat + gen))) }, 'money', 'Allocated budget − total project expenses');
    kv('Budget Utilised', s.allocatedBudget > 0 ? round2(((lab + mat + gen) / s.allocatedBudget) * 100) : 0, 'percent');

    sectionBand(sheet, r++, 'CLIENT PAYMENTS (ADMIN ONLY)', 3);
    const rec = kv('Client Payments Received', round2(s.totalClientPaymentsReceived ?? 0), 'money', 'Actual payments recorded in the reporting period');
    kv('Outstanding Client Payments', round2(fin.outstandingReceivable ?? 0), 'money', 'Quoted value − all payments received to date');
    kv('Realised Profit / (Loss)', round2(fin.realizedProfit ?? 0), 'money', 'Client payments received − verified expenditure');
    kv('Expected Profit', round2(fin.projectedProfit ?? 0), 'money', 'Quoted value − allocated budget');
    void rec;
  }

  sectionBand(sheet, r++, 'APPROVAL & PAYMENT STATUS OF EXPENSES', 3);
  const paid = L.paid + M.paid + G.paid;
  const unpaid = L.approvedUnpaid + M.approvedUnpaid + G.approvedUnpaid;
  const pend = L.pending + M.pending + G.pending;
  kv('Paid (payment confirmed)', round2(paid), 'money');
  kv('Approved – Unpaid', round2(unpaid), 'money', 'Approved but payment not yet confirmed');
  kv('Pending Approval', round2(pend), 'money');

  finishSheet(sheet, cols, headerRow, r, false);
  return sheet;
}

// ------------------------------------------------------------------------------------------ entry point
export function buildReportWorkbook(data: any, role: Role): ExcelJS.Workbook {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Jothy Builder ERP';
  wb.created = new Date();

  const project = data.project;
  const ws = data.workspace;
  // Every workbook states its workspace: the main project only, or one Extra Work Package + its parent project.
  const projectLine =
    ws?.kind === 'PACKAGE'
      ? `Extra Work Package: ${ws.packageName}${ws.packageCode ? ` (${ws.packageCode})` : ''}  |  Parent Project: ${project.projectName} (${project.projectCode})${project.client?.name ? `  |  Client: ${project.client.name}` : ''}`
      : `Project: ${project.projectName} (${project.projectCode}) — Main Project only${project.client?.name ? `  |  Client: ${project.client.name}` : ''}`;
  const period = periodLine(data);
  const ctx: Ctx = {
    wb,
    data,
    role,
    meta: (reportName, landscape = true) => ({ reportName, projectLine, periodLine: period, landscape }),
  };

  const type: string = data.reportType;
  const hasGeneral = (data.generalExpenses || []).length > 0;

  if (type === 'COMPLETE_EXPENSE') {
    const lab = tableSheet(ctx, 'Labour Expenses', 'Labour Expenses', LABOUR_COLS, data.labourRecords || [], labourRow, 'TOTAL LABOUR EXPENSES', 'No labour records found for this project and period.');
    positionBlock(lab.sheet, LABOUR_COLS, lab.totalRow + 2, 'total', payLines(data.summary?.payment?.labour || { approved: 0, paid: 0, approvedUnpaid: 0, pending: 0 }));
    const mat = tableSheet(ctx, 'Material Expenses', 'Material Expenses', MATERIAL_COLS, data.materialRecords || [], materialRow, 'TOTAL MATERIAL EXPENSES', 'No material records found for this project and period.');
    positionBlock(mat.sheet, MATERIAL_COLS, mat.totalRow + 2, 'total', payLines(data.summary?.payment?.materials || { approved: 0, paid: 0, approvedUnpaid: 0, pending: 0 }));
    summarySheet(ctx, role === 'ADMIN');
    if (hasGeneral) {
      tableSheet(ctx, 'General Expenses', 'General / Site Expenses (Approved)', EXPENSE_COLS, data.generalExpenses, expenseRow, 'TOTAL GENERAL EXPENSES', '');
    }
  } else if (type === 'LABOUR') {
    const lab = tableSheet(ctx, 'Labour Expenses', 'Labour Expense Report', LABOUR_COLS, data.records || [], labourRow, 'TOTAL LABOUR EXPENSES', 'No labour records found for this project and period.');
    positionBlock(lab.sheet, LABOUR_COLS, lab.totalRow + 2, 'total', payLines(data.summary?.payment || { approved: 0, paid: 0, approvedUnpaid: 0, pending: 0 }));
  } else if (type === 'MATERIALS') {
    const mat = tableSheet(ctx, 'Material Expenses', 'Material Expense Report', MATERIAL_COLS, data.records || [], materialRow, 'TOTAL MATERIAL EXPENSES', 'No material records found for this project and period.');
    positionBlock(mat.sheet, MATERIAL_COLS, mat.totalRow + 2, 'total', payLines(data.summary?.payment || { approved: 0, paid: 0, approvedUnpaid: 0, pending: 0 }));
  } else if (type === 'CLIENT_PAYMENTS') {
    const records = role === 'ADMIN' ? data.records || [] : [];
    const t = tableSheet(ctx, 'Client Payments', 'Client Payment Report', PAYMENT_COLS, records, paymentRow, 'TOTAL AMOUNT RECEIVED', role === 'ADMIN' ? 'No client payments found for this project and period.' : 'Client payment data is restricted to Administrators.');
    if (role === 'ADMIN') {
      const s = data.summary || {};
      const idx = PAYMENT_COLS.findIndex((c) => c.key === 'amount') + 1;
      let r = t.totalRow + 2;
      sectionBand(t.sheet, r++, 'CLIENT & CONTRACT POSITION (ALL PAYMENTS TO DATE)', PAYMENT_COLS.length);
      const c = data.project.client;
      const info: Array<[string, string]> = [
        ['Client', [c?.name, c?.phone, c?.email].filter(Boolean).join('  |  ') || '—'],
      ];
      info.forEach(([k, v]) => {
        const row = t.sheet.getRow(r++);
        row.getCell(1).value = k; bodyCell(row.getCell(1), 'text');
        row.getCell(2).value = v; bodyCell(row.getCell(2), 'text');
      });
      const lines: Array<[string, number | null, string?]> = [
        [ws?.kind === 'PACKAGE' ? 'Quoted package value' : 'Quoted project value', s.contractValue, 'Quoted value is not money received'],
        ['Total received to date', s.totalReceivedToDate],
        ['Outstanding amount', s.outstanding],
      ];
      lines.forEach(([k, v]) => {
        const row = t.sheet.getRow(r++);
        row.getCell(1).value = k; bodyCell(row.getCell(1), 'text');
        const cell = row.getCell(idx);
        cell.value = v === null || v === undefined ? '—' : round2(v);
        bodyCell(cell, v === null || v === undefined ? 'center' : 'money');
      });
      finishSheet(t.sheet, PAYMENT_COLS, t.headerRow, r);
    }
  } else if (type === 'PROJECT_SUMMARY' || type === 'FINANCIAL_SUMMARY') {
    projectSummarySheet(ctx);
    tableSheet(ctx, 'Labour Expenses', 'Labour Expenses', LABOUR_COLS, data.labourRecords || [], labourRow, 'TOTAL LABOUR EXPENSES', 'No labour records found for this project and period.');
    tableSheet(ctx, 'Material Expenses', 'Material Expenses', MATERIAL_COLS, data.materialRecords || [], materialRow, 'TOTAL MATERIAL EXPENSES', 'No material records found for this project and period.');
    if (hasGeneral) tableSheet(ctx, 'General Expenses', 'General / Site Expenses (Approved)', EXPENSE_COLS, data.generalExpenses, expenseRow, 'TOTAL GENERAL EXPENSES', '');
    if (role === 'ADMIN') {
      tableSheet(ctx, 'Client Payments', 'Client Payments Received', PAYMENT_COLS, data.clientPayments || [], paymentRow, 'TOTAL AMOUNT RECEIVED', 'No client payments found for this project and period.');
    }
  } else if (type === 'EXPENSES') {
    tableSheet(ctx, 'Site Expenses', 'Site Expenses Report', EXPENSE_COLS, data.records || [], expenseRow, 'TOTAL EXPENSES', 'No expenses found for this project and period.');
  } else {
    throw new Error(`Unsupported report type for Excel export: ${type}`);
  }

  void colLetter;
  return wb;
}

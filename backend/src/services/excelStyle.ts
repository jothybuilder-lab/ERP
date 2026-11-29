import ExcelJS from 'exceljs';
import { COMPANY } from '../pdf/pdfTheme';

/**
 * Shared Excel design system for every Jothy Builder workbook (Reports + Export All Data).
 * Black-and-white corporate look: black header row, white text, light-grey zebra rows, grey totals.
 *
 *  - no merged cells (title text simply overflows into the empty cells to its right)
 *  - dates are real Excel dates (dd-mmm-yyyy), money is numeric with an INR number format
 *  - total rows use SUBTOTAL(109, …) formulas (cached results are written too, so every viewer shows numbers)
 *  - header row frozen, auto-filter on, print titles repeat, A4 + fit-to-width
 */

export const XL = {
  black: 'FF000000',
  white: 'FFFFFFFF',
  zebra: 'FFF2F2F2',
  total: 'FFD9D9D9',
  section: 'FFE7E6E6',
  line: 'FF808080',
  text: 'FF1A1A1A',
  muted: 'FF595959',
};

export const FMT = {
  date: 'dd-mmm-yyyy',
  dateTime: 'dd-mmm-yyyy hh:mm',
  money: '"₹"#,##0.00;-"₹"#,##0.00',
  int: '#,##0',
  qty: 'General',
  percent: '0.0"%"',
} as const;

export type ColType = 'text' | 'center' | 'date' | 'int' | 'qty' | 'money';

export interface XlColumn {
  header: string;
  key: string;
  width: number;
  type: ColType;
  /** Put a SUBTOTAL formula in the total row for this column. */
  sum?: boolean;
  /** Wrap long text inside the cell (keeps columns narrow without truncating). */
  wrap?: boolean;
}

export interface SheetMeta {
  reportName: string;
  projectLine?: string; // e.g. "Project: Villa A (JB-001)  |  Client: Mr. X"
  periodLine: string; // e.g. "Reporting period: 01-Nov-2026 to 30-Nov-2026"
  landscape?: boolean;
}

const thin = (argb = XL.line): Partial<ExcelJS.Borders> => ({
  top: { style: 'thin', color: { argb } },
  left: { style: 'thin', color: { argb } },
  bottom: { style: 'thin', color: { argb } },
  right: { style: 'thin', color: { argb } },
});

export const colLetter = (n: number): string => {
  let s = '';
  while (n > 0) {
    const m = (n - 1) % 26;
    s = String.fromCharCode(65 + m) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
};

const alignFor = (t: ColType): Partial<ExcelJS.Alignment> => {
  switch (t) {
    case 'money':
    case 'int':
    case 'qty':
      return { horizontal: 'right', vertical: 'middle' };
    case 'center':
    case 'date':
      return { horizontal: 'center', vertical: 'middle' };
    default:
      return { horizontal: 'left', vertical: 'middle' };
  }
};

const numFmtFor = (t: ColType): string | undefined =>
  t === 'money' ? FMT.money : t === 'date' ? FMT.date : t === 'int' ? FMT.int : t === 'qty' ? FMT.qty : undefined;

/** Dates must be real Dates; anything unparsable becomes an empty cell rather than "Invalid Date". */
export function toDate(v: unknown): Date | null {
  if (!v) return null;
  const d = v instanceof Date ? v : new Date(v as any);
  return isNaN(d.getTime()) ? null : d;
}

export function periodLine(data: { dateRange?: { start?: any; end?: any }; period?: string }): string {
  const start = toDate(data.dateRange?.start);
  const end = toDate(data.dateRange?.end);
  const fmt = (d: Date) => d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }).replace(/ /g, '-');
  if (!start || start.getFullYear() <= 1970) return 'Reporting period: All records (entire project history)';
  return `Reporting period: ${fmt(start)} to ${fmt(end || start)} (${String(data.period || 'custom').toUpperCase()})`;
}

/** Creates a worksheet with the company letterhead block and the styled column-header row. */
export function startSheet(
  wb: ExcelJS.Workbook,
  name: string,
  meta: SheetMeta,
  cols: XlColumn[]
): { sheet: ExcelJS.Worksheet; headerRow: number } {
  const sheet = wb.addWorksheet(name.slice(0, 31), {
    views: [{ state: 'frozen', ySplit: 6, showGridLines: false }],
    properties: { defaultRowHeight: 18 },
  });
  sheet.columns = cols.map((c) => ({ key: c.key, width: c.width }));

  const put = (row: number, text: string, font: Partial<ExcelJS.Font>, height?: number) => {
    const cell = sheet.getCell(row, 1);
    cell.value = text;
    cell.font = { name: 'Calibri', color: { argb: XL.text }, ...font };
    cell.alignment = { vertical: 'middle', horizontal: 'left', wrapText: false };
    if (height) sheet.getRow(row).height = height;
  };

  put(1, `${COMPANY.name}   |   ${COMPANY.tagline}`, { size: 16, bold: true }, 26);
  put(2, `Proprietor: ${COMPANY.proprietor}  |  Ph: ${COMPANY.phone}  |  ${COMPANY.email}  |  ${COMPANY.address}`, { size: 9, color: { argb: XL.muted } }, 16);
  put(3, meta.reportName.toUpperCase(), { size: 12, bold: true }, 22);
  put(4, [meta.projectLine, meta.periodLine].filter(Boolean).join('   |   '), { size: 9 }, 16);
  put(5, `Generated: ${new Date().toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }).replace(/ /g, '-').replace(',-', ' ')}`, { size: 9, italic: true, color: { argb: XL.muted } }, 16);
  // thin black rule under the letterhead
  for (let c = 1; c <= cols.length; c++) {
    sheet.getCell(5, c).border = { bottom: { style: 'medium', color: { argb: XL.black } } };
  }

  const headerRow = 6;
  const hr = sheet.getRow(headerRow);
  cols.forEach((c, i) => {
    const cell = hr.getCell(i + 1);
    cell.value = c.header;
    cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: XL.white } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: XL.black } };
    cell.border = thin(XL.black);
    cell.alignment = {
      vertical: 'middle',
      horizontal: ['money', 'int', 'qty'].includes(c.type) ? 'right' : c.type === 'text' ? 'left' : 'center',
      wrapText: true,
    };
  });
  hr.height = 30;

  sheet.pageSetup = {
    paperSize: 9, // A4
    orientation: meta.landscape === false ? 'portrait' : 'landscape',
    fitToPage: true,
    fitToWidth: 1,
    fitToHeight: 0, // as many pages tall as needed
    margins: { left: 0.4, right: 0.4, top: 0.6, bottom: 0.6, header: 0.3, footer: 0.3 },
    printTitlesRow: `${headerRow}:${headerRow}`,
    horizontalCentered: true,
  } as any;
  sheet.headerFooter.oddFooter = `&L&8${COMPANY.name} — ${meta.reportName}&C&8Page &P of &N&R&8Printed &D`;
  return { sheet, headerRow };
}

/** Writes data rows (objects keyed by column key) with zebra shading, borders and per-type alignment. */
export function writeRows(
  sheet: ExcelJS.Worksheet,
  cols: XlColumn[],
  rows: Array<Record<string, any>>,
  firstRow: number,
  emptyMessage = 'No records found for this selection.'
): { first: number; last: number; empty: boolean } {
  if (rows.length === 0) {
    const r = sheet.getRow(firstRow);
    cols.forEach((_, i) => {
      const cell = r.getCell(i + 1);
      cell.border = thin();
      cell.font = { name: 'Calibri', size: 10, italic: true, color: { argb: XL.muted } };
    });
    r.getCell(1).value = emptyMessage;
    r.getCell(1).alignment = { horizontal: 'left', vertical: 'middle' };
    return { first: firstRow, last: firstRow, empty: true };
  }

  rows.forEach((data, idx) => {
    const r = sheet.getRow(firstRow + idx);
    cols.forEach((c, i) => {
      const cell = r.getCell(i + 1);
      let v = data[c.key];
      if (c.type === 'date') v = toDate(v);
      if (v === undefined || v === null || v === '') v = null;
      cell.value = v;
      cell.font = { name: 'Calibri', size: 10, color: { argb: XL.text } };
      cell.alignment = { ...alignFor(c.type), wrapText: c.wrap ?? c.type === 'text' };
      const nf = numFmtFor(c.type);
      if (nf) cell.numFmt = nf;
      cell.border = thin();
      if (idx % 2 === 1) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: XL.zebra } };
    });
  });
  return { first: firstRow, last: firstRow + rows.length - 1, empty: false };
}

/** Adds the bold total row with SUBTOTAL formulas (cached results included) and a double bottom border. */
export function addTotalRow(
  sheet: ExcelJS.Worksheet,
  cols: XlColumn[],
  range: { first: number; last: number },
  label: string,
  rows: Array<Record<string, any>>,
  extra: Record<string, string | number> = {}
): number {
  const rowNo = range.last + 1;
  const r = sheet.getRow(rowNo);
  cols.forEach((c, i) => {
    const cell = r.getCell(i + 1);
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: XL.total } };
    cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: XL.black } };
    cell.border = {
      top: { style: 'thin', color: { argb: XL.black } },
      left: { style: 'thin', color: { argb: XL.line } },
      right: { style: 'thin', color: { argb: XL.line } },
      bottom: { style: 'double', color: { argb: XL.black } },
    };
    cell.alignment = alignFor(c.type);
    const nf = numFmtFor(c.type);
    if (nf) cell.numFmt = nf;
    if (c.sum && rows.length === 0) {
      cell.value = 0; // nothing to add up (a cached result of 0 is dropped by the writer)
    } else if (c.sum) {
      const L = colLetter(i + 1);
      const result = rows.reduce((s, row) => s + (Number(row[c.key]) || 0), 0);
      cell.value = { formula: `SUBTOTAL(109,${L}${range.first}:${L}${range.last})`, result: Math.round((result + Number.EPSILON) * 100) / 100 };
    } else if (extra[c.key] !== undefined) {
      cell.value = extra[c.key];
    }
  });
  r.getCell(1).value = label;
  r.getCell(1).alignment = { horizontal: 'left', vertical: 'middle' };
  r.height = 22;
  return rowNo;
}

/**
 * ExcelJS prefixes each end of the range with '$', so rows must carry their own '$' to end up as the
 * fully-absolute reference Excel expects ($A$1:$S$14) instead of a malformed mixed one ($A1:$S14).
 */
export function setPrintArea(sheet: ExcelJS.Worksheet, colCount: number, lastRow: number): void {
  (sheet.pageSetup as any).printArea = `A$1:${colLetter(colCount)}$${lastRow}`;
}

/** Turns on filters over the data table, sets the print area. Call once the table is complete. */
export function finishSheet(sheet: ExcelJS.Worksheet, cols: XlColumn[], headerRow: number, lastRow: number, filter = true): void {
  if (filter) {
    sheet.autoFilter = { from: { row: headerRow, column: 1 }, to: { row: headerRow, column: cols.length } };
  }
  setPrintArea(sheet, cols.length, Math.max(lastRow, headerRow + 1));
}

/** Bold grey section band used inside key/value style sheets. */
export function sectionBand(sheet: ExcelJS.Worksheet, rowNo: number, text: string, colCount: number): void {
  const r = sheet.getRow(rowNo);
  for (let c = 1; c <= colCount; c++) {
    const cell = r.getCell(c);
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: XL.section } };
    cell.border = thin();
    cell.font = { name: 'Calibri', size: 10, bold: true };
  }
  r.getCell(1).value = text;
  r.getCell(1).alignment = { horizontal: 'left', vertical: 'middle' };
}

/** Styles a single already-populated cell as a body cell. */
export function bodyCell(cell: ExcelJS.Cell, type: ColType, opts: { bold?: boolean; fill?: string } = {}): void {
  cell.font = { name: 'Calibri', size: 10, bold: opts.bold, color: { argb: XL.text } };
  cell.alignment = { ...alignFor(type), wrapText: type === 'text' };
  const nf = numFmtFor(type);
  if (nf) cell.numFmt = nf;
  cell.border = thin();
  if (opts.fill) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: opts.fill } };
}

export const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

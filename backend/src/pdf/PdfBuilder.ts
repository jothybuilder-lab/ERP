import PDFDocument from 'pdfkit';
import { PDF_COLORS as C, PDF_FONTS as F, PDF_SIZES as S, PDF_PAGE as P, COMPANY, resolveLogoPath } from './pdfTheme';
import { formatDateTime, pdfText } from './pdfFormat';

/**
 * PdfBuilder — the shared layout engine behind every Jothy Builder PDF.
 *
 * Design rules it enforces (so individual reports cannot get them wrong):
 *  - A flowing vertical cursor (`y`) instead of fixed coordinates; every block measures its own height
 *    with the same font/size/width it is drawn with before drawing.
 *  - Content never enters the reserved footer zone: `ensureSpace()` starts a new page first.
 *  - Tables compute column widths from relative weights, wrap long text, size each row to its tallest
 *    cell, keep each row on one page, and repeat the header row on continuation pages.
 *  - Section headings are kept together with the first part of the block they introduce.
 *  - Summary panels, KPI rows and signature blocks are kept together as a unit.
 *  - Footers ("Page X of Y") are stamped after layout, when the page count is known.
 */

export type Align = 'left' | 'center' | 'right';

export interface TableColumn {
  header: string;
  /** Relative width weight; widths are scaled to the full content width. */
  weight: number;
  align?: Align;
  /** Render the column in bold (e.g. amount columns). */
  bold?: boolean;
}

export type TableRow =
  | { cells: string[]; bold?: boolean; fill?: string; color?: string }
  | { group: string };

export interface TableOptions {
  columns: TableColumn[];
  rows: TableRow[];
  emptyMessage?: string;
  /** Rendered after the data rows as a highlighted total line (same column layout). */
  totalRow?: string[];
  fontSize?: number;
  /** Safety cap so one pathological cell cannot exceed a page (text is ellipsised beyond it). */
  maxRowHeight?: number;
  /** Footnote printed directly under the table (e.g. "Showing the latest 5 of 42 entries"). */
  note?: string;
}

export interface SummaryLine {
  label: string;
  detail?: string;
  value: string;
  color?: string;
}

export interface SummaryPanelOptions {
  title: string;
  lines: SummaryLine[];
  total?: { label: string; value: string };
  words?: string;
  note?: string;
}

export interface KpiCard {
  label: string;
  value: string;
  note?: string;
  color?: string;
}

export interface DocumentHeader {
  /** Big title in the navy banner. */
  title: string;
  subtitle?: string;
  /** Lines shown right-aligned inside the banner (period, reference…). */
  bannerRight?: string[];
  /** Lines shown right-aligned in the letterhead (generated date, document type…). */
  letterheadRight?: string[];
  /** Short label for the running header on continuation pages. */
  runningLabel: string;
  /** Left side of the footer on every page. */
  footerLabel: string;
  metaTitle: string;
  metaSubject: string;
}

const PAD = 4;
const LINE_GAP = 1;

export class PdfBuilder {
  readonly doc: PDFKit.PDFDocument;
  readonly left = P.margin;
  readonly width = P.width - 2 * P.margin;
  readonly right = P.width - P.margin;
  readonly top = P.margin;
  /** Lowest y any content may reach; the footer zone lies below it. */
  readonly bottom = P.height - P.margin - P.footerHeight;
  y: number = P.margin;

  private readonly chunks: Buffer[] = [];
  private readonly done: Promise<Buffer>;
  private readonly generatedAt = new Date();

  constructor(private readonly header: DocumentHeader) {
    this.doc = new PDFDocument({
      size: 'A4',
      margins: { top: P.margin, bottom: P.margin, left: P.margin, right: P.margin },
      bufferPages: true, // required to stamp "Page X of Y" after layout
      info: {
        Title: pdfText(header.metaTitle, ''),
        Author: 'Jothy Builder',
        Subject: pdfText(header.metaSubject, ''),
        Creator: 'Jothy Builder ERP',
        Producer: 'Jothy Builder ERP',
      },
    });
    this.done = new Promise((resolve, reject) => {
      this.doc.on('data', (c: Buffer) => this.chunks.push(c));
      this.doc.on('end', () => resolve(Buffer.concat(this.chunks)));
      this.doc.on('error', reject);
    });
    this.drawLetterhead();
    this.drawTitleBanner();
  }

  // ------------------------------------------------------------------ measurement helpers

  private font(name: string, size: number) {
    this.doc.font(name).fontSize(size);
    return this.doc;
  }

  measure(text: string, width: number, font: string = F.regular, size: number = S.body, lineGap = LINE_GAP): number {
    this.font(font, size);
    return this.doc.heightOfString(text, { width, lineGap });
  }

  /** Returns `text` shortened with an ellipsis so that it fits within `maxHeight`. */
  private clamp(text: string, width: number, font: string, size: number, maxHeight: number): string {
    if (this.measure(text, width, font, size) <= maxHeight) return text;
    let lo = 0;
    let hi = text.length;
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2);
      if (this.measure(`${text.slice(0, mid)}…`, width, font, size) <= maxHeight) lo = mid;
      else hi = mid - 1;
    }
    return `${text.slice(0, lo).trimEnd()}…`;
  }

  /** Shortens `text` with an ellipsis so it occupies exactly one line at `width`. */
  private oneLine(text: string, width: number, font: string, size: number): string {
    return this.clamp(text, width, font, size, this.measure('Xg', width, font, size) + 0.5);
  }

  private write(text: string, x: number, y: number, width: number, opts: { font?: string; size?: number; color?: string; align?: Align } = {}) {
    this.font(opts.font || F.regular, opts.size || S.body)
      .fillColor(opts.color || C.text)
      .text(text, x, y, { width, align: opts.align || 'left', lineGap: LINE_GAP });
  }

  // ------------------------------------------------------------------ pagination

  get remaining(): number {
    return this.bottom - this.y;
  }

  /** Starts a new page when `height` does not fit. Returns true if a page break happened. */
  ensureSpace(height: number): boolean {
    if (this.y + height <= this.bottom) return false;
    this.newPage();
    return true;
  }

  newPage() {
    this.doc.addPage();
    this.y = this.top;
    // Running header on continuation pages
    const label = this.oneLine(pdfText(`${COMPANY.name}  •  ${this.header.runningLabel}`), this.width * 0.62 - 6, F.bold, S.micro);
    this.write(label, this.left, this.y, this.width * 0.62 - 6, { font: F.bold, size: S.micro, color: C.navy });
    const ref = this.header.bannerRight?.[this.header.bannerRight.length - 1] || '';
    const refText = this.oneLine(pdfText(`${ref} (continued)`), this.width * 0.38, F.regular, S.micro);
    this.write(refText, this.left + this.width * 0.62, this.y, this.width * 0.38, {
      size: S.micro,
      color: C.muted,
      align: 'right',
    });
    const lineY = this.y + 11;
    this.doc.rect(this.left, lineY, this.width, 1.2).fill(C.orange);
    this.y = this.top + P.runningHeaderHeight;
  }

  gap(h = 8) {
    // A gap never forces a page break; it is simply dropped at the bottom of a page.
    this.y = Math.min(this.y + h, this.bottom);
  }

  // ------------------------------------------------------------------ fixed document furniture

  private drawLetterhead() {
    const logo = resolveLogoPath();
    const logoSize = 46;
    let textX = this.left;
    if (logo) {
      try {
        this.doc.image(logo, this.left, this.top, { width: logoSize, height: logoSize });
        textX = this.left + logoSize + 10;
      } catch {
        // missing/corrupt image: fall back to text-only letterhead
      }
    }
    const rightW = 175;
    const textW = this.right - rightW - 10 - textX;

    let ty = this.top + 2;
    this.write(COMPANY.name, textX, ty, textW, { font: F.bold, size: S.company, color: C.navy });
    ty += this.measure(COMPANY.name, textW, F.bold, S.company) + 1;
    this.write(COMPANY.tagline, textX, ty, textW, { font: F.bold, size: S.small, color: C.orange });
    ty += this.measure(COMPANY.tagline, textW, F.bold, S.small) + 2;
    const contact = pdfText(`Proprietor: ${COMPANY.proprietor}  •  Ph: ${COMPANY.phone}  •  ${COMPANY.email}\n${COMPANY.address}`);
    this.write(contact, textX, ty, textW, { size: S.micro, color: C.muted });
    ty += this.measure(contact, textW, F.regular, S.micro);

    let ry = this.top + 2;
    const rightLines = [`Generated: ${formatDateTime(this.generatedAt)}`, ...(this.header.letterheadRight || [])];
    rightLines.forEach((line, i) => {
      const t = pdfText(line);
      const font = i === 0 ? F.bold : F.regular;
      this.write(t, this.right - rightW, ry, rightW, { font, size: S.micro, color: i === 0 ? C.navy : C.muted, align: 'right' });
      ry += this.measure(t, rightW, font, S.micro) + 1.5;
    });

    const blockBottom = Math.max(this.top + logoSize, ty, ry) + 6;
    this.doc.rect(this.left, blockBottom, this.width, 2).fill(C.orange);
    this.doc.rect(this.left, blockBottom + 2, this.width, 0.6).fill(C.navy);
    this.y = blockBottom + 10;
  }

  private drawTitleBanner() {
    const { title, subtitle, bannerRight = [] } = this.header;
    const leftW = this.width * 0.64 - 2 * 10;
    const rightW = this.width * 0.36 - 10;
    const t = pdfText(title);
    const st = subtitle ? pdfText(subtitle) : '';
    const leftH = this.measure(t, leftW, F.bold, S.title) + (st ? 2 + this.measure(st, leftW, F.regular, S.small) : 0);
    const rightLines = bannerRight.map((l) => pdfText(l));
    const rightH = rightLines.reduce((h, l, i) => h + this.measure(l, rightW, i === 0 ? F.bold : F.regular, S.small) + 1.5, 0);
    const h = Math.max(leftH, rightH) + 16;

    this.doc.rect(this.left, this.y, this.width, h).fill(C.navyDark);
    this.doc.rect(this.left, this.y + h, this.width, 2).fill(C.orange);

    let ly = this.y + 8;
    this.write(t, this.left + 10, ly, leftW, { font: F.bold, size: S.title, color: C.white });
    ly += this.measure(t, leftW, F.bold, S.title) + 2;
    if (st) this.write(st, this.left + 10, ly, leftW, { size: S.small, color: '#C7D2E3' });

    let ry = this.y + 8;
    rightLines.forEach((l, i) => {
      const font = i === 0 ? F.bold : F.regular;
      this.write(l, this.right - rightW - 10, ry, rightW, {
        font,
        size: S.small,
        color: i === 0 ? '#F9B54C' : '#C7D2E3',
        align: 'right',
      });
      ry += this.measure(l, rightW, font, S.small) + 1.5;
    });
    this.y += h + 2 + 10;
  }

  // ------------------------------------------------------------------ content blocks

  /** Navy section heading, kept together with at least `keepWithNext` points of following content. */
  sectionHeading(text: string, keepWithNext = 48) {
    const t = pdfText(text);
    const h = this.measure(t, this.width - 20, F.bold, S.label) + 10;
    this.ensureSpace(h + keepWithNext);
    this.doc.rect(this.left, this.y, this.width, h).fill(C.navy);
    this.doc.rect(this.left, this.y, 3, h).fill(C.orange);
    this.write(t, this.left + 10, this.y + 5, this.width - 20, { font: F.bold, size: S.label, color: C.white });
    this.y += h;
  }

  /** Small explanatory note (muted, italic), e.g. "Showing latest 5 of 42 entries". */
  note(text: string, color: string = C.muted) {
    const t = pdfText(text);
    const h = this.measure(t, this.width, F.italic, S.micro) + 4;
    this.ensureSpace(h);
    this.write(t, this.left, this.y + 2, this.width, { font: F.italic, size: S.micro, color });
    this.y += h;
  }

  /** Side-by-side labelled panels (e.g. Project particulars | Client particulars). Heights adapt to content. */
  infoPanels(panels: Array<{ heading: string; rows: Array<[string, string]> }>) {
    const gapX = 8;
    const panelW = (this.width - gapX * (panels.length - 1)) / panels.length;
    const labelW = Math.min(82, panelW * 0.36);
    const valueW = panelW - labelW - 3 * PAD;

    const measured = panels.map((p) => {
      const heading = pdfText(p.heading);
      const rows = p.rows.map(([l, v]) => {
        const label = pdfText(l);
        const value = pdfText(v);
        const h = Math.max(this.measure(label, labelW, F.bold, S.small), this.measure(value, valueW, F.regular, S.small)) + 3;
        return { label, value, h };
      });
      const h = PAD + this.measure(heading, panelW - 2 * PAD, F.bold, S.small) + 4 + rows.reduce((s, r) => s + r.h, 0) + PAD;
      return { heading, rows, h };
    });
    const height = Math.max(...measured.map((m) => m.h));
    this.ensureSpace(height);

    measured.forEach((m, i) => {
      const x = this.left + i * (panelW + gapX);
      this.doc.rect(x, this.y, panelW, height).lineWidth(0.6).fillAndStroke(C.panel, C.border);
      this.doc.rect(x, this.y, panelW, 2).fill(C.orange);
      let ry = this.y + PAD + 1;
      this.write(m.heading, x + PAD, ry, panelW - 2 * PAD, { font: F.bold, size: S.small, color: C.navy });
      ry += this.measure(m.heading, panelW - 2 * PAD, F.bold, S.small) + 4;
      m.rows.forEach((r) => {
        this.write(r.label, x + PAD, ry, labelW, { font: F.bold, size: S.small, color: C.muted });
        this.write(r.value, x + PAD + labelW + PAD, ry, valueW, { size: S.small, color: C.text });
        ry += r.h;
      });
    });
    this.y += height + 10;
  }

  /** Row of KPI cards, equal width, height adapts to the tallest card. Kept together. */
  kpiCards(cards: KpiCard[]) {
    if (cards.length === 0) return;
    const gapX = 6;
    const cardW = (this.width - gapX * (cards.length - 1)) / cards.length;
    const innerW = cardW - 2 * 7;
    const measured = cards.map((c) => {
      const label = pdfText(c.label).toUpperCase();
      const value = pdfText(c.value);
      const note = c.note ? pdfText(c.note) : '';
      const h =
        7 +
        this.measure(label, innerW, F.bold, S.micro) +
        3 +
        this.measure(value, innerW, F.bold, 10) +
        (note ? 2 + this.measure(note, innerW, F.regular, S.micro) : 0) +
        7;
      return { ...c, label, value, note, h };
    });
    const height = Math.max(...measured.map((m) => m.h));
    this.ensureSpace(height);
    measured.forEach((m, i) => {
      const x = this.left + i * (cardW + gapX);
      this.doc.rect(x, this.y, cardW, height).lineWidth(0.6).fillAndStroke(C.white, C.border);
      this.doc.rect(x, this.y, cardW, 2.5).fill(m.color || C.navy);
      let cy = this.y + 7;
      this.write(m.label, x + 7, cy, innerW, { font: F.bold, size: S.micro, color: C.muted });
      cy += this.measure(m.label, innerW, F.bold, S.micro) + 3;
      this.write(m.value, x + 7, cy, innerW, { font: F.bold, size: 10, color: m.color || C.navy });
      cy += this.measure(m.value, innerW, F.bold, 10) + 2;
      if (m.note) this.write(m.note, x + 7, cy, innerW, { size: S.micro, color: C.muted });
    });
    this.y += height + 10;
  }

  /**
   * Data table with wrapped cells, auto row heights, repeated header on every page, rows never split,
   * optional group rows (kept with the next row) and an optional highlighted total row.
   */
  table(opts: TableOptions) {
    const size = opts.fontSize || S.small;
    const totalWeight = opts.columns.reduce((s, c) => s + c.weight, 0);
    const widths = opts.columns.map((c) => (c.weight / totalWeight) * this.width);
    const xs: number[] = [];
    widths.reduce((x, w) => {
      xs.push(x);
      return x + w;
    }, this.left);
    const maxRowH = Math.min(opts.maxRowHeight || 220, this.bottom - this.top - P.runningHeaderHeight - 60);

    const headerCells = opts.columns.map((c) => pdfText(c.header));
    const headerH =
      Math.max(...headerCells.map((t, i) => this.measure(t, widths[i] - 2 * PAD, F.bold, size))) + 2 * PAD + 1;

    const drawHeader = () => {
      this.doc.rect(this.left, this.y, this.width, headerH).fill(C.headerFill);
      this.doc.rect(this.left, this.y + headerH - 1, this.width, 1).fill(C.navy);
      headerCells.forEach((t, i) => {
        this.write(t, xs[i] + PAD, this.y + PAD, widths[i] - 2 * PAD, {
          font: F.bold,
          size,
          color: C.navy,
          align: opts.columns[i].align || 'left',
        });
      });
      this.y += headerH;
    };

    type Prepared =
      | { kind: 'row'; cells: string[]; heights: number[]; h: number; bold?: boolean; fill?: string; color?: string }
      | { kind: 'group'; text: string; h: number };

    // `blank` = text used for empty cells: an em dash for data rows, nothing for total rows.
    const prepRow = (cells: string[], forceBold?: boolean, blank = '—'): { cells: string[]; heights: number[]; h: number } => {
      const fontOf = (i: number) => (forceBold || opts.columns[i].bold ? F.bold : F.regular);
      const texts = opts.columns.map((_, i) => this.clamp(pdfText(cells[i] ?? '', blank), widths[i] - 2 * PAD, fontOf(i), size, maxRowH - 2 * PAD));
      const heights = texts.map((t, i) => (t ? this.measure(t, widths[i] - 2 * PAD, fontOf(i), size) : 0));
      const h = Math.max(Math.max(...heights) + 2 * PAD + 1, size + 2 * PAD + 2);
      return { cells: texts, heights, h };
    };

    // Cell text is vertically centred in its row (multi-line neighbours make rows taller).
    const cellY = (rowH: number, textH: number) => this.y + Math.max(PAD, (rowH - textH) / 2);

    const prepared: Prepared[] = opts.rows.map((r) => {
      if ('group' in r) {
        const text = pdfText(r.group);
        return { kind: 'group', text, h: this.measure(text, this.width - 2 * PAD - 6, F.bold, size) + 2 * PAD };
      }
      const p = prepRow(r.cells, r.bold);
      return { kind: 'row', ...p, bold: r.bold, fill: r.fill, color: r.color };
    });

    const firstH = prepared.length ? prepared[0].h + (prepared[0].kind === 'group' && prepared[1] ? prepared[1].h : 0) : 22;
    this.ensureSpace(headerH + firstH);
    drawHeader();

    if (prepared.length === 0) {
      const msg = pdfText(opts.emptyMessage || 'No records for the selected period.');
      const h = this.measure(msg, this.width - 2 * PAD, F.italic, size) + 2 * PAD + 4;
      this.doc.rect(this.left, this.y, this.width, h).stroke(C.border);
      this.write(msg, this.left + PAD, this.y + PAD + 2, this.width - 2 * PAD, { font: F.italic, size, color: C.muted, align: 'center' });
      this.y += h;
    }

    let dataIndex = 0;
    prepared.forEach((row, idx) => {
      const keep = row.kind === 'group' && prepared[idx + 1] ? prepared[idx + 1].h : 0;
      if (this.y + row.h + keep > this.bottom) {
        this.newPage();
        drawHeader();
      }
      if (row.kind === 'group') {
        this.doc.rect(this.left, this.y, this.width, row.h).fill(C.orangeSoft);
        this.doc.rect(this.left, this.y, 2.5, row.h).fill(C.orange);
        this.write(row.text, this.left + PAD + 6, this.y + PAD, this.width - 2 * PAD - 6, { font: F.bold, size, color: C.navy });
        // (group rows are a single measured block, padded evenly)
        this.y += row.h;
        dataIndex = 0;
        return;
      }
      if (row.fill) this.doc.rect(this.left, this.y, this.width, row.h).fill(row.fill);
      else if (dataIndex % 2 === 1) this.doc.rect(this.left, this.y, this.width, row.h).fill(C.zebra);
      this.drawRowGrid(xs, widths, row.h);
      row.cells.forEach((t, i) => {
        if (!t) return;
        this.write(t, xs[i] + PAD, cellY(row.h, row.heights[i]), widths[i] - 2 * PAD, {
          font: row.bold || opts.columns[i].bold ? F.bold : F.regular,
          size,
          color: row.color || C.text,
          align: opts.columns[i].align || 'left',
        });
      });
      this.y += row.h;
      dataIndex++;
    });

    if (opts.totalRow) {
      const t = prepRow(opts.totalRow, true, '');
      if (this.y + t.h > this.bottom) {
        this.newPage();
        drawHeader();
      }
      this.doc.rect(this.left, this.y, this.width, t.h).fill(C.orangeSoft);
      this.doc.rect(this.left, this.y, this.width, 1).fill(C.navy);
      this.drawRowGrid(xs, widths, t.h);
      t.cells.forEach((cell, i) => {
        if (!cell) return;
        this.write(cell, xs[i] + PAD, cellY(t.h, t.heights[i]), widths[i] - 2 * PAD, {
          font: F.bold,
          size,
          color: C.navy,
          align: opts.columns[i].align || 'left',
        });
      });
      this.y += t.h;
    }
    if (opts.note) {
      const note = pdfText(opts.note);
      const h = this.measure(note, this.width, F.italic, S.micro) + 4;
      this.ensureSpace(h);
      this.write(note, this.left, this.y + 3, this.width, { font: F.italic, size: S.micro, color: C.muted });
      this.y += h + 2;
    }
    this.y += 10;
  }

  private drawRowGrid(xs: number[], widths: number[], h: number) {
    const d = this.doc;
    d.lineWidth(0.5).strokeColor(C.borderLight);
    d.rect(this.left, this.y, this.width, h).stroke();
    for (let i = 1; i < xs.length; i++) {
      d.moveTo(xs[i], this.y).lineTo(xs[i], this.y + h).stroke();
    }
  }

  /**
   * Structured summary: one line per component (label + optional detail on the left, amount right-aligned
   * in a fixed amount column), then a prominent total band and the amount in words. Kept together.
   */
  summaryPanel(opts: SummaryPanelOptions) {
    const amountW = 150;
    const labelW = this.width - amountW - 4 * PAD;
    const title = pdfText(opts.title);
    const titleH = this.measure(title, this.width - 20, F.bold, S.label) + 10;

    const lines = opts.lines.map((l) => {
      const label = pdfText(l.label);
      const detail = l.detail ? pdfText(l.detail) : '';
      const value = pdfText(l.value);
      const leftH = this.measure(label, labelW, F.bold, S.body) + (detail ? 1 + this.measure(detail, labelW, F.regular, S.micro) : 0);
      const h = Math.max(leftH, this.measure(value, amountW, F.bold, S.label)) + 2 * PAD + 2;
      return { label, detail, value, color: l.color, h };
    });
    const totalLabel = opts.total ? pdfText(opts.total.label) : '';
    const totalValue = opts.total ? pdfText(opts.total.value) : '';
    const totalH = opts.total
      ? Math.max(this.measure(totalLabel, labelW, F.bold, S.heading), this.measure(totalValue, amountW, F.bold, 11)) + 2 * PAD + 6
      : 0;
    const words = opts.words ? pdfText(`Amount in words: ${opts.words}`) : '';
    const wordsH = words ? this.measure(words, this.width - 2 * PAD - 4, F.italic, S.small) + 2 * PAD + 2 : 0;
    const note = opts.note ? pdfText(opts.note) : '';
    const noteH = note ? this.measure(note, this.width, F.italic, S.micro) + 4 : 0;

    const total = titleH + lines.reduce((s, l) => s + l.h, 0) + totalH + wordsH + noteH;
    this.ensureSpace(total);

    this.doc.rect(this.left, this.y, this.width, titleH).fill(C.navy);
    this.doc.rect(this.left, this.y, 3, titleH).fill(C.orange);
    this.write(title, this.left + 10, this.y + 5, this.width - 20, { font: F.bold, size: S.label, color: C.white });
    this.y += titleH;

    lines.forEach((l, i) => {
      if (i % 2 === 1) this.doc.rect(this.left, this.y, this.width, l.h).fill(C.zebra);
      this.doc.lineWidth(0.5).strokeColor(C.borderLight).rect(this.left, this.y, this.width, l.h).stroke();
      let ly = this.y + PAD + 1;
      this.write(l.label, this.left + 2 * PAD, ly, labelW, { font: F.bold, size: S.body, color: C.text });
      if (l.detail) {
        ly += this.measure(l.label, labelW, F.bold, S.body) + 1;
        this.write(l.detail, this.left + 2 * PAD, ly, labelW, { size: S.micro, color: C.muted });
      }
      this.write(l.value, this.right - amountW - 2 * PAD, this.y + PAD + 1, amountW, {
        font: F.bold,
        size: S.label,
        color: l.color || C.navy,
        align: 'right',
      });
      this.y += l.h;
    });

    if (opts.total) {
      this.doc.rect(this.left, this.y, this.width, totalH).fill(C.navyDark);
      this.doc.rect(this.left, this.y, 3, totalH).fill(C.orange);
      this.write(totalLabel, this.left + 2 * PAD + 2, this.y + PAD + 4, labelW, { font: F.bold, size: S.heading, color: C.white });
      this.write(totalValue, this.right - amountW - 2 * PAD, this.y + PAD + 2, amountW, {
        font: F.bold,
        size: 11,
        color: '#F9B54C',
        align: 'right',
      });
      this.y += totalH;
    }
    if (words) {
      this.doc.rect(this.left, this.y, this.width, wordsH).lineWidth(0.5).fillAndStroke(C.orangeSoft, C.borderLight);
      this.write(words, this.left + PAD + 2, this.y + PAD + 1, this.width - 2 * PAD - 4, { font: F.italic, size: S.small, color: C.text });
      this.y += wordsH;
    }
    if (note) {
      this.write(note, this.left, this.y + 2, this.width, { font: F.italic, size: S.micro, color: C.muted });
      this.y += noteH;
    }
    this.y += 10;
  }

  /** Long free text (e.g. terms & conditions) that flows across pages line by line. */
  paragraph(text: string, opts: { size?: number; color?: string; font?: string } = {}) {
    const size = opts.size || S.small;
    const font = opts.font || F.regular;
    const lines = pdfText(text, '').split('\n');
    for (const raw of lines) {
      const line = raw.length ? raw : ' ';
      this.flowLine(line, font, size, opts.color || C.text);
    }
    this.y += 6;
  }

  private flowLine(line: string, font: string, size: number, color: string) {
    const h = this.measure(line, this.width, font, size) + 1;
    if (h > this.bottom - this.top - P.runningHeaderHeight) {
      // A single enormous paragraph: split it in half by words and flow each half.
      const words = line.split(' ');
      const mid = Math.max(1, Math.floor(words.length / 2));
      this.flowLine(words.slice(0, mid).join(' '), font, size, color);
      this.flowLine(words.slice(mid).join(' '), font, size, color);
      return;
    }
    this.ensureSpace(h);
    this.write(line, this.left, this.y, this.width, { font, size, color });
    this.y += h;
  }

  /** Signature / certification block, kept together on one page. */
  signatureBlock(statement: string, boxes: Array<{ title: string; subtitle: string }>) {
    const st = pdfText(statement);
    const stH = this.measure(st, this.width - 2 * PAD - 8, F.regular, S.micro);
    const colW = (this.width - 2 * PAD - 8 - 12 * (boxes.length - 1)) / boxes.length;
    const subH = Math.max(...boxes.map((b) => this.measure(pdfText(b.subtitle), colW, F.regular, S.micro)));
    const height = 8 + 10 + stH + 30 + 12 + subH + 8;
    this.ensureSpace(height);
    this.doc.rect(this.left, this.y, this.width, height).lineWidth(0.6).fillAndStroke(C.panel, C.border);
    let y = this.y + 8;
    this.write('CERTIFICATION & SIGN-OFF', this.left + PAD + 4, y, this.width - 2 * PAD - 8, { font: F.bold, size: S.small, color: C.navy });
    y += 10;
    this.write(st, this.left + PAD + 4, y, this.width - 2 * PAD - 8, { size: S.micro, color: C.muted });
    y += stH + 30;
    boxes.forEach((b, i) => {
      const x = this.left + PAD + 4 + i * (colW + 12);
      this.doc.lineWidth(0.6).strokeColor(C.muted).moveTo(x, y).lineTo(x + colW, y).stroke();
      this.write(pdfText(b.title), x, y + 3, colW, { font: F.bold, size: S.small, color: C.text });
      this.write(pdfText(b.subtitle), x, y + 12, colW, { size: S.micro, color: C.muted });
    });
    this.y += height + 8;
  }

  /** Two boxes side by side for signatures on client documents (e.g. quotations). */
  dualSignature(left: { caption: string; signatory: string }, right: { caption: string; signatory: string }) {
    const height = 58;
    this.ensureSpace(height);
    const w = (this.width - 12) / 2;
    [left, right].forEach((b, i) => {
      const x = this.left + i * (w + 12);
      this.doc.rect(x, this.y, w, height).lineWidth(0.6).fillAndStroke(C.panel, C.border);
      this.write(pdfText(b.caption), x + 8, this.y + 7, w - 16, { font: F.bold, size: S.micro, color: C.muted });
      this.doc.lineWidth(0.6).strokeColor(C.muted).moveTo(x + 8, this.y + height - 18).lineTo(x + w - 8, this.y + height - 18).stroke();
      this.write(pdfText(b.signatory), x + 8, this.y + height - 14, w - 16, { font: F.bold, size: S.small, color: C.text });
    });
    this.y += height + 8;
  }

  // ------------------------------------------------------------------ output

  /** Stamps the footer (with final page numbers) on every page and returns the PDF bytes. */
  async toBuffer(): Promise<Buffer> {
    const range = this.doc.bufferedPageRange();
    const total = range.count;
    const footerTop = P.height - P.margin - P.footerHeight + 10;
    for (let i = range.start; i < range.start + total; i++) {
      this.doc.switchToPage(i);
      // Writing inside the bottom margin would make PDFKit add a page; lift the margin while stamping.
      const savedBottom = this.doc.page.margins.bottom;
      this.doc.page.margins.bottom = 0;
      this.doc.lineWidth(0.6).strokeColor(C.border).moveTo(this.left, footerTop).lineTo(this.right, footerTop).stroke();
      const leftW = this.width * 0.7;
      const label = this.oneLine(pdfText(this.header.footerLabel), leftW - 6, F.regular, S.micro);
      this.write(label, this.left, footerTop + 5, leftW - 6, { size: S.micro, color: C.muted });
      this.write(`Page ${i - range.start + 1} of ${total}`, this.left + leftW, footerTop + 5, this.width - leftW, {
        font: F.bold,
        size: S.micro,
        color: C.navy,
        align: 'right',
      });
      this.write(
        pdfText(`Confidential  •  Generated ${formatDateTime(this.generatedAt)} from Jothy Builder ERP records`),
        this.left,
        footerTop + 14,
        this.width,
        { size: 6, color: '#94A3B8' }
      );
      this.doc.page.margins.bottom = savedBottom;
    }
    this.doc.end();
    return this.done;
  }
}

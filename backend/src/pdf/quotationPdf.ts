import { PdfBuilder } from './PdfBuilder';
import { formatINR, formatQty, formatDate } from './pdfFormat';

/**
 * Quotation / Additional Works (Extra Package) quotation PDF on the shared design system.
 * Amounts are printed exactly as stored on the quotation — nothing is recalculated here except the
 * per-milestone split of the grand total, which is the same formula the previous generator used.
 */

export interface QuotationPdfInput {
  quotation: any; // Quotation with items, project (incl. client)
  paymentSchedule: Array<{ stageName: string; percentage: number }>;
  termsText: string;
  amountInWords: string;
}

export async function renderQuotationPdf({ quotation, paymentSchedule, termsText, amountInWords }: QuotationPdfInput): Promise<Buffer> {
  const project = quotation.project || {};
  const client = project.client || null;
  const isAdditionalWork = String(quotation.quotationNumber || '').includes('-ADD-');
  const docName = isAdditionalWork ? 'Additional Works Quotation' : 'Construction Quotation';

  const pdf = new PdfBuilder({
    title: isAdditionalWork ? 'ADDITIONAL WORKS ESTIMATE & QUOTATION' : 'CONSTRUCTION WORK ESTIMATE & QUOTATION',
    subtitle: isAdditionalWork
      ? 'Itemised scope and commercial quotation for additional / extra package works'
      : 'Itemised rate analysis, payment schedule and terms of work',
    bannerRight: [
      isAdditionalWork ? 'EXTRA PACKAGE' : `VERSION ${quotation.version || 1}`,
      `Status: ${String(quotation.status || '').toUpperCase()}`,
      `Quote No: ${quotation.quotationNumber}`,
    ],
    letterheadRight: [`Quotation date: ${formatDate(quotation.createdAt)}`],
    runningLabel: `${docName}  •  ${quotation.quotationNumber}`,
    footerLabel: `${docName}  •  ${quotation.quotationNumber}  •  ${project.projectName || ''}`,
    metaTitle: `Quotation ${quotation.quotationNumber} – ${project.projectName || ''}`,
    metaSubject: docName,
  });

  pdf.infoPanels([
    {
      heading: 'CLIENT & SITE PARTICULARS',
      rows: [
        ['Client', client?.name || '—'],
        ['Contact', [client?.phone, client?.email].filter(Boolean).join('  •  ') || '—'],
        ['Site Address', [project.siteAddress, project.city].filter(Boolean).join(', ') || '—'],
        ...(client?.gstinOrPan ? ([['GSTIN / PAN', client.gstinOrPan]] as Array<[string, string]>) : []),
      ],
    },
    {
      heading: 'QUOTATION PARTICULARS',
      rows: [
        ['Quotation No.', quotation.quotationNumber],
        ['Project', `${project.projectName || '—'} (${project.projectCode || '—'})`],
        ...(quotation.workPackage?.packageName ? ([['Work Package', quotation.workPackage.packageName]] as Array<[string, string]>) : []),
        ['Quotation Date', formatDate(quotation.createdAt)],
        ['Validity', `${quotation.validityDays ?? '—'} days${quotation.validUntil ? ` (until ${formatDate(quotation.validUntil)})` : ''}`],
      ],
    },
  ]);

  // ---- Itemised works, grouped by category in the stored display order
  const items: any[] = quotation.items || [];
  const rows: any[] = [];
  let currentCategory: string | null = null;
  items.forEach((item, idx) => {
    if (item.category && item.category !== currentCategory) {
      currentCategory = item.category;
      rows.push({ group: String(item.category).toUpperCase() });
    }
    rows.push({
      cells: [
        String(idx + 1),
        item.itemDescription,
        formatQty(item.quantity),
        item.unit,
        formatINR(item.unitRate, false),
        formatINR(item.totalAmount, false),
      ],
    });
  });

  pdf.sectionHeading('SCHEDULE OF WORKS & RATES');
  pdf.table({
    columns: [
      { header: '#', weight: 0.4, align: 'center' },
      { header: 'Item Description', weight: 4.2 },
      { header: 'Qty', weight: 0.9, align: 'right' },
      { header: 'Unit', weight: 0.8, align: 'center' },
      { header: 'Rate (Rs.)', weight: 1.25, align: 'right' },
      { header: 'Amount (Rs.)', weight: 1.45, align: 'right', bold: true },
    ],
    rows,
    emptyMessage: 'No line items on this quotation.',
    totalRow: items.length ? ['', `Subtotal of works (${items.length} items)`, '', '', '', formatINR(quotation.totalQuotationAmount, false)] : undefined,
  });

  // ---- Commercial summary (values exactly as stored on the quotation)
  const lines: Array<{ label: string; detail?: string; value: string; color?: string }> = [
    { label: 'Subtotal of works', value: formatINR(quotation.totalQuotationAmount) },
  ];
  if ((quotation.discountAmount || 0) > 0) {
    lines.push({
      label: 'Commercial discount',
      detail: quotation.discountPercentage > 0 ? `${quotation.discountPercentage}% on subtotal` : 'Lump sum',
      value: `- ${formatINR(quotation.discountAmount)}`,
      color: '#B91C1C',
    });
  }
  if (quotation.isGstApplicable) {
    const taxable = (quotation.totalQuotationAmount || 0) - (quotation.discountAmount || 0);
    const halfRate = (quotation.taxPercentage || 0) / 2;
    lines.push({ label: 'Taxable value', value: formatINR(taxable) });
    lines.push({ label: `CGST @ ${halfRate}%`, value: formatINR((quotation.taxAmount || 0) / 2) });
    lines.push({ label: `SGST @ ${halfRate}%`, value: formatINR((quotation.taxAmount || 0) / 2) });
  } else {
    lines.push({ label: 'GST', detail: 'Not applicable on this quotation', value: formatINR(0) });
  }
  pdf.summaryPanel({
    title: 'QUOTATION SUMMARY',
    lines,
    total: { label: 'FINAL QUOTATION TOTAL', value: formatINR(quotation.grandTotal) },
    words: amountInWords,
  });

  // Extra Package quotations historically omit the schedule, terms and signature blocks — preserved.
  if (!isAdditionalWork) {
    if (paymentSchedule.length) {
      pdf.sectionHeading('PAYMENT SCHEDULE');
      pdf.table({
        columns: [
          { header: '#', weight: 0.4, align: 'center' },
          { header: 'Milestone Stage', weight: 4.4 },
          { header: 'Share', weight: 1.0, align: 'center' },
          { header: 'Amount (Rs.)', weight: 1.6, align: 'right', bold: true },
        ],
        rows: paymentSchedule.map((ms, i) => ({
          cells: [
            String(i + 1),
            ms.stageName,
            `${ms.percentage}%`,
            formatINR(Number((((quotation.grandTotal || 0) * (Number(ms.percentage) || 0)) / 100).toFixed(2)), false),
          ],
        })),
      });
    }

    if (termsText && termsText.trim()) {
      pdf.sectionHeading('TERMS & CONDITIONS', 40);
      pdf.gap(4);
      pdf.paragraph(termsText);
    }

    pdf.dualSignature(
      { caption: 'FOR JOTHY BUILDER', signatory: 'Authorised Signatory (Proprietor)' },
      { caption: 'CLIENT ACCEPTANCE', signatory: 'Client Signature & Date' }
    );
  }

  return pdf.toBuffer();
}


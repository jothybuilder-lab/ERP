import { describe, it, expect } from 'vitest';
import { formatINR, formatQty, formatDate, pdfText, humanize } from '../src/pdf/pdfFormat';
import { renderReportPdf, sanitizeReportDataForSiteEngineer } from '../src/pdf/reportPdf';
import { renderQuotationPdf } from '../src/pdf/quotationPdf';

const pageCount = (buf: Buffer) => (buf.toString('latin1').match(/\/Type \/Page\b/g) || []).length;

const project = {
  projectCode: 'JB-T1',
  projectName: 'Test Villa',
  siteAddress: '1 Test Street',
  city: 'Chennai',
  projectType: 'RESIDENTIAL',
  status: 'Ongoing',
  plannedStartDate: new Date('2026-01-01'),
  plannedEndDate: new Date('2026-12-31'),
  client: { name: 'Client', phone: '9000000000', billingAddress: 'Addr', email: 'c@example.com' },
  budgets: [{ totalAllocatedBudget: 2500000, targetProfitMargin: 400000 }],
  workPackages: [{ packageName: 'Extra', allocatedBudget: 100000, quotationAmount: 150000 }],
};
const financials = {
  finalAcceptedQuotation: 3000000,
  allocatedBudget: 2500000,
  actualExpenditure: 120000,
  actualDisbursedSpend: 90000,
  clientPaymentsReceived: 500000,
  outstandingReceivable: 2500000,
  budgetRemaining: 2380000,
  budgetBurnPercent: 4.8,
  realizedProfit: 380000,
  projectedProfit: 900000,
  packagesQuotedValue: 0,
  packagesAllocatedBudget: 0,
};
const labour = (n: number) =>
  Array.from({ length: n }, (_, i) => ({
    workDate: new Date(2026, 10, 1 + (i % 28)),
    tradeType: i % 3 ? 'Mason' : 'Shuttering & Centering Specialist Gang (Contract) with a very long trade name',
    workerCount: 4,
    totalHours: 8,
    wageRate: 800,
    totalWage: 3200,
    approvalStatus: 'APPROVED',
    paymentStatus: 'PENDING',
  }));

describe('PDF design system — formatting', () => {
  it('formats INR with Indian digit grouping, negatives and large values', () => {
    expect(formatINR(0)).toBe('Rs. 0.00');
    expect(formatINR(1234567.891)).toBe('Rs. 12,34,567.89');
    expect(formatINR(123456789012.5)).toBe('Rs. 1,23,45,67,89,012.50');
    expect(formatINR(-5000)).toBe('-Rs. 5,000.00');
    expect(formatINR('abc')).toBe('Rs. 0.00');
    expect(formatINR(999.5, false)).toBe('999.50');
  });

  it('formats quantities, dates (IST) and enum labels consistently', () => {
    expect(formatQty(1500)).toBe('1,500');
    expect(formatQty(12.5)).toBe('12.5');
    expect(formatDate(new Date('2026-01-04T18:30:00Z'))).toBe('05 Jan 2026'); // midnight IST
    expect(formatDate(null)).toBe('—');
    expect(humanize('BANK_TRANSFER')).toBe('Bank Transfer');
    expect(humanize('UPI')).toBe('UPI');
  });

  it('makes text safe for the built-in PDF fonts', () => {
    expect(pdfText('₹500 paid')).toBe('Rs. 500 paid');
    expect(pdfText('தமிழ்')).toBe('?????');
    expect(pdfText('')).toBe('—');
    expect(pdfText('a\u0007b')).toBe('ab');
  });
});

describe('PDF design system — role security', () => {
  it('strips quoted values, budgets, profit and client payments for Site Engineers', () => {
    const data = sanitizeReportDataForSiteEngineer({
      reportType: 'PROJECT_SUMMARY',
      project,
      financials,
      clientPayments: [{ amountReceived: 1 }],
      summary: { allocatedBudget: 1, remainingBudget: 1, budgetBurnPercent: 1, totalClientPaymentsReceived: 1, totalLabourCost: 5 },
    });
    expect(data.financials).toEqual({ actualExpenditure: 120000, actualDisbursedSpend: 90000 });
    expect(data.project.budgets).toEqual([]);
    expect(data.project.workPackages[0]).not.toHaveProperty('quotationAmount');
    expect(data.project.workPackages[0]).not.toHaveProperty('allocatedBudget');
    expect(data.clientPayments).toEqual([]);
    expect(data.summary).toEqual({ totalLabourCost: 5 });
    const json = JSON.stringify(data);
    for (const leak of ['finalAcceptedQuotation', 'realizedProfit', 'targetProfitMargin', 'outstandingReceivable', '3000000']) {
      expect(json).not.toContain(leak);
    }
  });

  it('removes client payment records entirely from the Site Engineer payments report', () => {
    const data = sanitizeReportDataForSiteEngineer({
      reportType: 'CLIENT_PAYMENTS',
      project,
      financials,
      records: [{ amountReceived: 99 }],
      summary: { totalReceived: 99 },
    });
    expect(data.records).toEqual([]);
    expect(data.summary).toEqual({ totalRecords: 0 });
    expect(data.restricted).toBe(true);
  });
});

describe('PDF design system — rendering', () => {
  const types = ['COMPLETE_EXPENSE', 'LABOUR', 'MATERIALS', 'CLIENT_PAYMENTS', 'PROJECT_SUMMARY', 'FINANCIAL_SUMMARY', 'EXPENSES'];

  it.each(types)('renders %s for both roles with empty data', async (reportType) => {
    for (const role of ['ADMIN', 'SITE_ENGINEER'] as const) {
      const raw = { reportType, period: 'all', project, financials, records: [], labourRecords: [], materialRecords: [], generalExpenses: [], clientPayments: [], summary: {}, dateRange: {} };
      const data = role === 'ADMIN' ? raw : sanitizeReportDataForSiteEngineer(raw);
      const buf = await renderReportPdf(data, role);
      expect(buf.subarray(0, 5).toString()).toBe('%PDF-');
      expect(pageCount(buf)).toBeGreaterThanOrEqual(1);
    }
  });

  it('paginates large datasets onto many pages instead of overflowing one', async () => {
    const records = labour(600);
    const buf = await renderReportPdf(
      {
        reportType: 'LABOUR',
        period: 'all',
        project,
        financials,
        records,
        summary: { totalRecords: 600, totalWages: 600 * 3200, totalWorkers: 2400, tradeBreakdown: { Mason: { wages: 1, workers: 1 } } },
        dateRange: {},
      },
      'ADMIN'
    );
    expect(pageCount(buf)).toBeGreaterThan(10);
  });

  it('renders main and additional-works quotations (additional works omit schedule/terms/signatures)', async () => {
    const quotation = {
      quotationNumber: 'QUO-T-V1',
      version: 1,
      status: 'ACCEPTED',
      createdAt: new Date(),
      validityDays: 30,
      totalQuotationAmount: 100000,
      discountAmount: 0,
      discountPercentage: 0,
      isGstApplicable: true,
      taxPercentage: 18,
      taxAmount: 18000,
      grandTotal: 118000,
      project,
      items: Array.from({ length: 80 }, (_, i) => ({
        category: i < 40 ? 'Foundation' : 'Finishing',
        itemDescription: `Item ${i} `.repeat(i % 7 ? 2 : 25),
        quantity: 10,
        unit: 'Sq.ft',
        unitRate: 125,
        totalAmount: 1250,
      })),
    };
    const main = await renderQuotationPdf({
      quotation,
      paymentSchedule: [{ stageName: 'Advance', percentage: 100 }],
      termsText: 'Term 1\nTerm 2',
      amountInWords: 'One Lakh Eighteen Thousand Rupees Only',
    });
    const extra = await renderQuotationPdf({
      quotation: { ...quotation, quotationNumber: 'QUO-T-ADD-01', items: quotation.items.slice(0, 3) },
      paymentSchedule: [{ stageName: 'Advance', percentage: 100 }],
      termsText: 'Term 1',
      amountInWords: 'x',
    });
    expect(pageCount(main)).toBeGreaterThan(2);
    expect(pageCount(extra)).toBe(1);
  });
});

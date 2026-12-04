import ExcelJS from 'exceljs';
import { Writable } from 'stream';
import { prisma } from '../lib/prisma';
import { COMPANY } from '../pdf/pdfTheme';

/**
 * Admin "Export All Data" workbook.
 *
 * - Streams straight to the HTTP response with ExcelJS' streaming WorkbookWriter: nothing is written to
 *   disk (no temp files to clean up, no public URL) and memory stays bounded however large the tables are.
 * - Every table is read in keyset-paginated batches (EXPORT_BATCH_SIZE rows at a time).
 * - Only business columns are selected explicitly. User.passwordHash, Session.token (JWTs) and other
 *   credentials are never queried, so they cannot leak by accident when the schema grows.
 * - Columns map 1:1 to real Prisma fields; the "Export Info" sheet lists what was and was not included.
 */

const batchSize = () => Number(process.env.EXPORT_BATCH_SIZE) || 1000;

type ColType = 'text' | 'date' | 'datetime' | 'inr' | 'number' | 'percent' | 'bool';

interface Col {
  header: string;
  width: number;
  type?: ColType;
  value: (row: any) => unknown;
}

interface SheetSpec {
  name: string;
  columns: Col[];
  /** Returns one page of rows after `cursorId` (undefined for the first page). */
  fetchPage: (cursorId: string | undefined, take: number) => Promise<any[]>;
}

// ---- Styling (matches the existing report workbooks) -------------------------------------------------
const NAVY = 'FF000000'; // black header (house style is black-and-white)
const NAVY_DARK = 'FF262626';
const GOLD = 'FFD9D9D9';
const BORDER = 'FF808080';
const INR_FORMAT = '[>=10000000]"₹"##\\,##\\,##\\,##0.00;[>=100000]"₹"##\\,##\\,##0.00;"₹"##,##0.00';
const DATE_FORMAT = 'dd-mmm-yyyy';
const DATETIME_FORMAT = 'dd-mmm-yyyy hh:mm';
const BRAND_LINE = `Founder / Proprietor: ${COMPANY.proprietor} | Ph: ${COMPANY.phone} | Email: ${COMPANY.email} | ${COMPANY.address}`;

const thin = { style: 'thin' as const, color: { argb: BORDER } };
const cellBorder: Partial<ExcelJS.Borders> = { top: thin, left: thin, bottom: thin, right: thin };

const fmtFor = (t?: ColType): string | undefined =>
  t === 'inr' ? INR_FORMAT : t === 'date' ? DATE_FORMAT : t === 'datetime' ? DATETIME_FORMAT : t === 'percent' ? '0.00"%"' : t === 'number' ? 'General' : undefined;

function cellValue(raw: unknown, type?: ColType): ExcelJS.CellValue {
  if (raw === null || raw === undefined || raw === '') return null;
  if (type === 'bool') return raw ? 'Yes' : 'No';
  if (raw instanceof Date) return raw;
  if (typeof raw === 'number' || typeof raw === 'string') return raw;
  if (typeof raw === 'boolean') return raw ? 'Yes' : 'No';
  return String(raw);
}

const D = (d?: Date | null) => d ?? null;

// ---- Sheet definitions (only real schema fields) ------------------------------------------------------
const pageArgs = (cursorId: string | undefined, take: number) => ({
  take,
  ...(cursorId ? { skip: 1, cursor: { id: cursorId } } : {}),
});

const projectRef: Col[] = [
  { header: 'Project ID', width: 38, value: (r) => r.project?.id },
  { header: 'Project Code', width: 14, value: (r) => r.project?.projectCode },
  { header: 'Project Name', width: 30, value: (r) => r.project?.projectName },
];
const projectSelect = { select: { id: true, projectCode: true, projectName: true } };

function buildSheets(): SheetSpec[] {
  const sheets: SheetSpec[] = [
    {
      name: 'Projects',
      columns: [
        { header: 'Project Code', width: 14, value: (r) => r.projectCode },
        { header: 'Project Name', width: 32, value: (r) => r.projectName },
        { header: 'Description', width: 36, value: (r) => r.description },
        { header: 'Site Address', width: 36, value: (r) => r.siteAddress },
        { header: 'City', width: 14, value: (r) => r.city },
        { header: 'Project Type', width: 16, value: (r) => r.projectType },
        { header: 'Status', width: 13, value: (r) => r.status },
        { header: 'Planned Start', width: 14, type: 'date', value: (r) => D(r.plannedStartDate) },
        { header: 'Planned End', width: 14, type: 'date', value: (r) => D(r.plannedEndDate) },
        { header: 'Actual End', width: 14, type: 'date', value: (r) => D(r.actualEndDate) },
        { header: 'Created By', width: 22, value: (r) => r.createdBy?.fullName },
        { header: 'Created At', width: 17, type: 'datetime', value: (r) => D(r.createdAt) },
      ],
      fetchPage: (c, take) =>
        (prisma.project as any).findMany({
          ...pageArgs(c, take),
          orderBy: { id: 'asc' },
          include: { createdBy: { select: { fullName: true } } },
        }),
    },
    {
      name: 'Clients',
      columns: [
        ...projectRef,
        { header: 'Client Name', width: 26, value: (r) => r.name },
        { header: 'Phone', width: 16, value: (r) => r.phone },
        { header: 'Alternate Phone', width: 16, value: (r) => r.alternatePhone },
        { header: 'Email', width: 28, value: (r) => r.email },
        { header: 'Billing Address', width: 36, value: (r) => r.billingAddress },
        { header: 'GSTIN / PAN', width: 18, value: (r) => r.gstinOrPan },
        { header: 'Notes', width: 30, value: (r) => r.notes },
        { header: 'Created At', width: 17, type: 'datetime', value: (r) => D(r.createdAt) },
      ],
      fetchPage: (c, take) =>
        (prisma.client as any).findMany({ ...pageArgs(c, take), orderBy: { id: 'asc' }, include: { project: projectSelect } }),
    },
    {
      name: 'Quotations',
      columns: [
        ...projectRef,
        { header: 'Quotation No.', width: 18, value: (r) => r.quotationNumber },
        { header: 'Version', width: 9, type: 'number', value: (r) => r.version },
        { header: 'Extra Package', width: 26, value: (r) => r.workPackage?.packageName },
        { header: 'Status', width: 13, value: (r) => r.status },
        { header: 'Subtotal', width: 16, type: 'inr', value: (r) => r.totalQuotationAmount },
        { header: 'Discount %', width: 11, type: 'percent', value: (r) => r.discountPercentage },
        { header: 'Discount Amount', width: 16, type: 'inr', value: (r) => r.discountAmount },
        { header: 'GST Applicable', width: 13, type: 'bool', value: (r) => r.isGstApplicable },
        { header: 'Tax %', width: 9, type: 'percent', value: (r) => r.taxPercentage },
        { header: 'Tax Amount', width: 16, type: 'inr', value: (r) => r.taxAmount },
        { header: 'Grand Total (Quoted Value)', width: 20, type: 'inr', value: (r) => r.grandTotal },
        { header: 'Validity (days)', width: 13, type: 'number', value: (r) => r.validityDays },
        { header: 'Valid Until', width: 14, type: 'date', value: (r) => D(r.validUntil) },
        { header: 'Accepted At', width: 17, type: 'datetime', value: (r) => D(r.acceptedAt) },
        { header: 'Payment Schedule', width: 36, value: (r) => r.paymentSchedule },
        { header: 'Terms & Conditions', width: 36, value: (r) => r.termsAndConditions },
        { header: 'Notes', width: 30, value: (r) => r.notes },
        { header: 'Created At', width: 17, type: 'datetime', value: (r) => D(r.createdAt) },
      ],
      fetchPage: (c, take) =>
        (prisma.quotation as any).findMany({
          ...pageArgs(c, take),
          orderBy: { id: 'asc' },
          include: { project: projectSelect, workPackage: { select: { packageName: true } } },
        }),
    },
    {
      name: 'Quotation Items',
      columns: [
        { header: 'Quotation No.', width: 18, value: (r) => r.quotation?.quotationNumber },
        { header: 'Project Code', width: 14, value: (r) => r.quotation?.project?.projectCode },
        { header: 'Order', width: 8, type: 'number', value: (r) => r.displayOrder },
        { header: 'Category', width: 16, value: (r) => r.category },
        { header: 'Item Description', width: 44, value: (r) => r.itemDescription },
        { header: 'Unit', width: 9, value: (r) => r.unit },
        { header: 'Quantity', width: 11, type: 'number', value: (r) => r.quantity },
        { header: 'Unit Rate', width: 14, type: 'inr', value: (r) => r.unitRate },
        { header: 'Total Amount', width: 16, type: 'inr', value: (r) => r.totalAmount },
      ],
      fetchPage: (c, take) =>
        (prisma.quotationItem as any).findMany({
          ...pageArgs(c, take),
          orderBy: { id: 'asc' },
          include: { quotation: { select: { quotationNumber: true, project: { select: { projectCode: true } } } } },
        }),
    },
    {
      name: 'Allocated Budgets',
      columns: [
        ...projectRef,
        { header: 'Quotation No.', width: 18, value: (r) => r.quotation?.quotationNumber },
        { header: 'Materials Budget', width: 17, type: 'inr', value: (r) => r.allocatedMaterialsBudget },
        { header: 'Labour Budget', width: 17, type: 'inr', value: (r) => r.allocatedLabourBudget },
        { header: 'Equipment Budget', width: 17, type: 'inr', value: (r) => r.allocatedEquipmentBudget },
        { header: 'Subcontract Budget', width: 18, type: 'inr', value: (r) => r.allocatedSubcontractBudget },
        { header: 'Overhead Budget', width: 17, type: 'inr', value: (r) => r.allocatedOverheadBudget },
        { header: 'Contingency Buffer', width: 18, type: 'inr', value: (r) => r.contingencyBuffer },
        { header: 'Total Allocated Budget', width: 20, type: 'inr', value: (r) => r.totalAllocatedBudget },
        { header: 'Target Profit Margin', width: 18, type: 'inr', value: (r) => r.targetProfitMargin },
        { header: 'Created At', width: 17, type: 'datetime', value: (r) => D(r.createdAt) },
        { header: 'Updated At', width: 17, type: 'datetime', value: (r) => D(r.updatedAt) },
      ],
      fetchPage: (c, take) =>
        (prisma.budget as any).findMany({
          ...pageArgs(c, take),
          orderBy: { id: 'asc' },
          include: { project: projectSelect, quotation: { select: { quotationNumber: true } } },
        }),
    },
    {
      name: 'Budget Revisions',
      columns: [
        { header: 'Project Code', width: 14, value: (r) => r.budget?.project?.projectCode },
        { header: 'Project Name', width: 30, value: (r) => r.budget?.project?.projectName },
        { header: 'Previous Budget', width: 17, type: 'inr', value: (r) => r.previousBudget },
        { header: 'New Budget', width: 17, type: 'inr', value: (r) => r.newBudget },
        { header: 'Increase', width: 16, type: 'inr', value: (r) => r.increaseAmount },
        { header: 'Reason', width: 40, value: (r) => r.reason },
        { header: 'Changed By', width: 22, value: (r) => r.changedBy?.fullName },
        { header: 'Date', width: 17, type: 'datetime', value: (r) => D(r.createdAt) },
      ],
      fetchPage: (c, take) =>
        (prisma.budgetRevision as any).findMany({
          ...pageArgs(c, take),
          orderBy: { id: 'asc' },
          include: {
            budget: { select: { project: projectSelect } },
            changedBy: { select: { fullName: true } },
          },
        }),
    },
    {
      name: 'Extra Packages',
      columns: [
        ...projectRef,
        { header: 'Package Code', width: 14, value: (r) => r.packageCode },
        { header: 'Package Name', width: 32, value: (r) => r.packageName },
        { header: 'Description', width: 36, value: (r) => r.description },
        { header: 'Status', width: 13, value: (r) => r.status },
        { header: 'Allocated Budget', width: 17, type: 'inr', value: (r) => r.allocatedBudget },
        { header: 'Quotation Amount', width: 17, type: 'inr', value: (r) => r.quotationAmount },
        { header: 'Start Date', width: 14, type: 'date', value: (r) => D(r.startDate) },
        { header: 'End Date', width: 14, type: 'date', value: (r) => D(r.endDate) },
        { header: 'Archived', width: 10, type: 'bool', value: (r) => r.isArchived },
        { header: 'Archived At', width: 17, type: 'datetime', value: (r) => D(r.archivedAt) },
        { header: 'Created At', width: 17, type: 'datetime', value: (r) => D(r.createdAt) },
      ],
      fetchPage: (c, take) =>
        (prisma.workPackage as any).findMany({ ...pageArgs(c, take), orderBy: { id: 'asc' }, include: { project: projectSelect } }),
    },
    {
      name: 'Client Payments',
      columns: [
        ...projectRef,
        { header: 'Receipt No.', width: 18, value: (r) => r.receiptNumber },
        { header: 'Payment Date', width: 14, type: 'date', value: (r) => D(r.paymentDate) },
        { header: 'Amount Received', width: 17, type: 'inr', value: (r) => r.amountReceived },
        { header: 'Payment Mode', width: 15, value: (r) => r.paymentMode },
        { header: 'Reference No.', width: 20, value: (r) => r.referenceNumber },
        { header: 'Milestone', width: 26, value: (r) => r.milestoneName },
        { header: 'Extra Package', width: 24, value: (r) => r.workPackage?.packageName },
        { header: 'Quotation No.', width: 18, value: (r) => r.quotation?.quotationNumber },
        { header: 'Recorded By', width: 22, value: (r) => r.recordedBy?.fullName },
        { header: 'Notes', width: 30, value: (r) => r.notes },
        { header: 'Created At', width: 17, type: 'datetime', value: (r) => D(r.createdAt) },
      ],
      fetchPage: (c, take) =>
        (prisma.clientPayment as any).findMany({
          ...pageArgs(c, take),
          orderBy: { id: 'asc' },
          include: {
            project: projectSelect,
            workPackage: { select: { packageName: true } },
            quotation: { select: { quotationNumber: true } },
            recordedBy: { select: { fullName: true } },
          },
        }),
    },
    {
      name: 'Expenses',
      columns: [
        ...projectRef,
        { header: 'Extra Package', width: 24, value: (r) => r.workPackage?.packageName },
        { header: 'Expense Date', width: 14, type: 'date', value: (r) => D(r.expenseDate) },
        { header: 'Category', width: 15, value: (r) => r.category },
        { header: 'Custom Category', width: 18, value: (r) => r.customCategory },
        { header: 'Amount', width: 15, type: 'inr', value: (r) => r.amount },
        { header: 'Payment Mode', width: 14, value: (r) => r.paymentMode },
        { header: 'Paid To / Vendor', width: 24, value: (r) => r.paidToVendor },
        { header: 'Description', width: 36, value: (r) => r.description },
        { header: 'Invoice No.', width: 16, value: (r) => r.invoiceNumber },
        { header: 'Submission', width: 13, value: (r) => r.submissionFrequency },
        { header: 'Submission Status', width: 16, value: (r) => r.submissionStatus },
        { header: 'Approval Status', width: 15, value: (r) => r.status },
        { header: 'Payment Status', width: 14, value: (r) => r.paymentStatus },
        { header: 'Submitted By', width: 22, value: (r) => r.submittedBy?.fullName },
        { header: 'Reviewed By', width: 22, value: (r) => r.reviewedBy?.fullName },
        { header: 'Reviewed At', width: 17, type: 'datetime', value: (r) => D(r.reviewedAt) },
        { header: 'Rejection Reason', width: 30, value: (r) => r.rejectionReason },
        { header: 'Payment Verified', width: 15, type: 'bool', value: (r) => r.paymentVerified },
        { header: 'Payment Verified At', width: 17, type: 'datetime', value: (r) => D(r.paymentVerifiedAt) },
        { header: 'Payment Confirmed By', width: 22, value: (r) => r.paymentVerifiedBy?.fullName },
        { header: 'Amount Paid', width: 15, type: 'inr', value: (r) => r.paidAmount },
        { header: 'Payment Date', width: 14, type: 'date', value: (r) => D(r.paymentDate) },
        { header: 'Payment Method', width: 15, value: (r) => r.paymentMethod },
        { header: 'Transaction / Ref. No.', width: 22, value: (r) => r.paymentReference },
        { header: 'Payment Remarks', width: 30, value: (r) => r.paymentRemarks },
        { header: 'Created At', width: 17, type: 'datetime', value: (r) => D(r.createdAt) },
      ],
      fetchPage: (c, take) =>
        (prisma.expense as any).findMany({
          ...pageArgs(c, take),
          orderBy: { id: 'asc' },
          include: {
            project: projectSelect,
            workPackage: { select: { packageName: true } },
            submittedBy: { select: { fullName: true } },
            reviewedBy: { select: { fullName: true } },
            paymentVerifiedBy: { select: { fullName: true } },
          },
        }),
    },
    {
      name: 'Labour Expenses',
      columns: [
        ...projectRef,
        { header: 'Extra Package', width: 24, value: (r) => r.workPackage?.packageName },
        { header: 'Work Date', width: 14, type: 'date', value: (r) => D(r.workDate) },
        { header: 'Trade', width: 16, value: (r) => r.tradeType },
        { header: 'Method', width: 12, value: (r) => r.calculationMethod },
        { header: 'Workers', width: 9, type: 'number', value: (r) => r.workerCount },
        { header: 'Days', width: 8, type: 'number', value: (r) => r.numberOfDays },
        { header: 'Total Hours', width: 11, type: 'number', value: (r) => r.totalHours },
        { header: 'Wage Rate', width: 13, type: 'inr', value: (r) => r.wageRate },
        { header: 'Total Wage', width: 15, type: 'inr', value: (r) => r.totalWage },
        { header: 'Approval Status', width: 15, value: (r) => r.approvalStatus },
        { header: 'Disbursement Status', width: 18, value: (r) => r.paymentStatus },
        { header: 'Reviewed By', width: 22, value: (r) => r.reviewedBy?.fullName },
        { header: 'Reviewed At', width: 17, type: 'datetime', value: (r) => D(r.reviewedAt) },
        { header: 'Rejection Reason', width: 30, value: (r) => r.rejectionReason },
        { header: 'Disbursed At', width: 17, type: 'datetime', value: (r) => D(r.disbursedAt) },
        { header: 'Payment Confirmed By', width: 22, value: (r) => r.paymentConfirmedByName },
        { header: 'Amount Paid', width: 15, type: 'inr', value: (r) => r.paidAmount },
        { header: 'Payment Date', width: 14, type: 'date', value: (r) => D(r.paymentDate) },
        { header: 'Payment Method', width: 15, value: (r) => r.paymentMethod },
        { header: 'Transaction / Ref. No.', width: 22, value: (r) => r.paymentReference },
        { header: 'Payment Remarks', width: 30, value: (r) => r.paymentRemarks },
        { header: 'Recorded By', width: 22, value: (r) => r.recordedBy?.fullName },
        { header: 'Notes', width: 30, value: (r) => r.notes },
        { header: 'Created At', width: 17, type: 'datetime', value: (r) => D(r.createdAt) },
      ],
      fetchPage: (c, take) =>
        (prisma.labourRecord as any).findMany({
          ...pageArgs(c, take),
          orderBy: { id: 'asc' },
          include: {
            project: projectSelect,
            workPackage: { select: { packageName: true } },
            recordedBy: { select: { fullName: true } },
            reviewedBy: { select: { fullName: true } },
          },
        }),
    },
    {
      name: 'Material Expenses',
      columns: [
        ...projectRef,
        { header: 'Extra Package', width: 24, value: (r) => r.workPackage?.packageName },
        { header: 'Category', width: 15, value: (r) => r.materialCategory },
        { header: 'Material', width: 26, value: (r) => r.materialName },
        { header: 'Supplier', width: 24, value: (r) => r.supplierName },
        { header: 'Supplier Contact', width: 16, value: (r) => r.supplierContact },
        { header: 'Quantity', width: 11, type: 'number', value: (r) => r.quantity },
        { header: 'Unit', width: 9, value: (r) => r.unit },
        { header: 'Unit Price', width: 14, type: 'inr', value: (r) => r.unitPrice },
        { header: 'Total Cost', width: 15, type: 'inr', value: (r) => r.totalCost },
        { header: 'Invoice No.', width: 16, value: (r) => r.invoiceNumber },
        { header: 'Purchase Date', width: 14, type: 'date', value: (r) => D(r.purchaseDate) },
        { header: 'Delivery Date', width: 14, type: 'date', value: (r) => D(r.deliveryDate) },
        { header: 'Verification Status', width: 17, value: (r) => r.verificationStatus },
        { header: 'Verified By', width: 22, value: (r) => r.verifiedBy?.fullName },
        { header: 'Verified At', width: 17, type: 'datetime', value: (r) => D(r.verifiedAt) },
        { header: 'Rejection Reason', width: 30, value: (r) => r.rejectionReason },
        { header: 'Payment Status', width: 14, value: (r) => r.paymentStatus },
        { header: 'Paid At', width: 17, type: 'datetime', value: (r) => D(r.paidAt) },
        { header: 'Payment Confirmed By', width: 22, value: (r) => r.paymentConfirmedByName },
        { header: 'Amount Paid', width: 15, type: 'inr', value: (r) => r.paidAmount },
        { header: 'Payment Date', width: 14, type: 'date', value: (r) => D(r.paymentDate) },
        { header: 'Payment Method', width: 15, value: (r) => r.paymentMethod },
        { header: 'Transaction / Ref. No.', width: 22, value: (r) => r.paymentReference },
        { header: 'Payment Remarks', width: 30, value: (r) => r.paymentRemarks },
        { header: 'Recorded By', width: 22, value: (r) => r.recordedBy?.fullName },
        { header: 'Notes', width: 30, value: (r) => r.notes },
        { header: 'Created At', width: 17, type: 'datetime', value: (r) => D(r.createdAt) },
      ],
      fetchPage: (c, take) =>
        (prisma.materialRecord as any).findMany({
          ...pageArgs(c, take),
          orderBy: { id: 'asc' },
          include: {
            project: projectSelect,
            workPackage: { select: { packageName: true } },
            recordedBy: { select: { fullName: true } },
            verifiedBy: { select: { fullName: true } },
          },
        }),
    },
    {
      name: 'Site Engineers',
      columns: [
        { header: 'Full Name', width: 26, value: (r) => r.fullName },
        { header: 'Email', width: 32, value: (r) => r.email },
        { header: 'Phone', width: 16, value: (r) => r.phone },
        { header: 'Active', width: 9, type: 'bool', value: (r) => r.isActive },
        { header: 'Assigned Projects', width: 40, value: (r) => (r.assignments || []).map((a: any) => a.project?.projectCode).filter(Boolean).join(', ') },
        { header: 'Created At', width: 17, type: 'datetime', value: (r) => D(r.createdAt) },
      ],
      // Explicit select: passwordHash / passwordChangedAt are never read.
      fetchPage: (c, take) =>
        (prisma.user as any).findMany({
          ...pageArgs(c, take),
          where: { role: 'SITE_ENGINEER' },
          orderBy: { id: 'asc' },
          select: {
            id: true,
            fullName: true,
            email: true,
            phone: true,
            isActive: true,
            createdAt: true,
            assignments: { select: { project: { select: { projectCode: true } } } },
          },
        }),
    },
    {
      name: 'Daily Site Updates',
      columns: [
        ...projectRef,
        { header: 'Update Date', width: 14, type: 'date', value: (r) => D(r.updateDate) },
        { header: 'Submitted By', width: 22, value: (r) => r.submittedBy?.fullName },
        { header: 'Extra Package', width: 24, value: (r) => r.workPackage?.packageName },
        { header: 'Work Completed', width: 44, value: (r) => r.workCompleted },
        { header: 'Work In Progress', width: 44, value: (r) => r.workInProgress },
        { header: 'Challenges', width: 36, value: (r) => r.challenges },
        { header: 'Notes', width: 30, value: (r) => r.notes },
        { header: 'Created At', width: 17, type: 'datetime', value: (r) => D(r.createdAt) },
      ],
      fetchPage: (c, take) =>
        (prisma.projectUpdate as any).findMany({
          ...pageArgs(c, take),
          orderBy: { id: 'asc' },
          include: { project: projectSelect, workPackage: { select: { packageName: true } }, submittedBy: { select: { fullName: true } } },
        }),
    },
  ];
  // Every row carries its own database ID so relationships (Project ID, Quotation No., ...) can be joined in Excel.
  return sheets.map((sp) => ({
    ...sp,
    columns: [{ header: 'Record ID', width: 38, value: (r: any) => r.id } as Col, ...sp.columns],
  }));
}

export const EXPORT_ALL_SHEET_NAMES = ['Export Info', ...buildSheets().map((s) => s.name)];

export interface ExportAllResult {
  sheets: Record<string, number>;
  totalRows: number;
}

export class ExportAllService {
  /**
   * Streams the workbook into `output` (the HTTP response). Resolves when the workbook is fully written.
   * Row counts are returned for the audit log (never the data itself).
   */
  static async streamWorkbook(output: Writable, generatedBy: string): Promise<ExportAllResult> {
    const workbook = new ExcelJS.stream.xlsx.WorkbookWriter({ stream: output, useStyles: true, useSharedStrings: false });
    workbook.creator = 'Jothy Builder ERP';
    workbook.created = new Date();

    const counts: Record<string, number> = {};

    // Streaming writers emit worksheets in creation order, so the summary 'Export Info' sheet (which needs
    // the final row counts) is the last tab.
    for (const spec of buildSheets()) {
      counts[spec.name] = await ExportAllService.writeSheet(workbook, spec);
    }

    const total = Object.values(counts).reduce((a, b) => a + b, 0);
    ExportAllService.writeInfoSheet(workbook, generatedBy, counts);
    await workbook.commit();
    return { sheets: counts, totalRows: total };
  }

  private static async writeSheet(workbook: ExcelJS.stream.xlsx.WorkbookWriter, spec: SheetSpec): Promise<number> {
    const colCount = spec.columns.length;
    const sheet = workbook.addWorksheet(spec.name, {
      views: [{ state: 'frozen', ySplit: 4, xSplit: 0 }],
      properties: { tabColor: { argb: NAVY } },
      pageSetup: { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
    });
    sheet.autoFilter = { from: { row: 4, column: 1 }, to: { row: 4, column: colCount } };
    spec.columns.forEach((c, i) => {
      sheet.getColumn(i + 1).width = c.width;
    });

    const lastCol = colCount;
    sheet.mergeCells(1, 1, 1, lastCol);
    const title = sheet.getCell(1, 1);
    title.value = `JOTHY BUILDER — ${spec.name.toUpperCase()}`;
    title.font = { name: 'Calibri', size: 14, bold: true, color: { argb: 'FFFFFFFF' } };
    title.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: NAVY } };
    title.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
    sheet.getRow(1).height = 28;
    sheet.getRow(1).commit();

    sheet.mergeCells(2, 1, 2, lastCol);
    const brand = sheet.getCell(2, 1);
    brand.value = BRAND_LINE;
    brand.font = { name: 'Calibri', size: 9, bold: true, color: { argb: GOLD } };
    brand.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: NAVY_DARK } };
    brand.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
    sheet.getRow(2).height = 18;
    sheet.getRow(2).commit();

    sheet.mergeCells(3, 1, 3, lastCol);
    const meta = sheet.getCell(3, 1);
    meta.value = 'CONFIDENTIAL — contains commercial and financial information. Amounts in INR (₹).';
    meta.font = { name: 'Calibri', size: 9, italic: true };
    meta.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
    sheet.getRow(3).commit();

    const header = sheet.getRow(4);
    spec.columns.forEach((c, i) => {
      const cell = header.getCell(i + 1);
      cell.value = c.header;
      cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: NAVY } };
      cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
      cell.border = cellBorder;
    });
    header.height = 24;
    header.commit();

    const BATCH_SIZE = batchSize();
    let written = 0;
    let cursor: string | undefined;
    // Keyset pagination: bounded memory regardless of table size.
    for (;;) {
      const page = await spec.fetchPage(cursor, BATCH_SIZE);
      if (page.length === 0) break;
      for (const row of page) {
        const excelRow = sheet.addRow([]);
        spec.columns.forEach((c, i) => {
          const cell = excelRow.getCell(i + 1);
          cell.value = cellValue(c.value(row), c.type);
          const nf = fmtFor(c.type);
          if (nf) cell.numFmt = nf;
          cell.font = { name: 'Calibri', size: 10 };
          cell.border = cellBorder;
          if (c.type === 'inr' || c.type === 'number' || c.type === 'percent') cell.alignment = { horizontal: 'right' };
          else if (c.type === 'date' || c.type === 'datetime') cell.alignment = { horizontal: 'center' };
          if (written % 2 === 1) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF2F2F2' } };
        });
        excelRow.commit();
        written++;
      }
      cursor = page[page.length - 1].id;
      if (page.length < BATCH_SIZE) break;
    }

    sheet.commit();
    return written;
  }

  private static writeInfoSheet(workbook: ExcelJS.stream.xlsx.WorkbookWriter, generatedBy: string, counts: Record<string, number>) {
    const sheet = workbook.addWorksheet('Export Info', { properties: { tabColor: { argb: GOLD } } });
    sheet.getColumn(1).width = 34;
    sheet.getColumn(2).width = 90;

    sheet.mergeCells(1, 1, 1, 2);
    const t = sheet.getCell(1, 1);
    t.value = 'JOTHY BUILDER — FULL DATA EXPORT';
    t.font = { name: 'Calibri', size: 14, bold: true, color: { argb: 'FFFFFFFF' } };
    t.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: NAVY } };
    t.alignment = { vertical: 'middle', indent: 1 };
    sheet.getRow(1).height = 28;
    sheet.getRow(1).commit();

    const lines: Array<[string, string | number]> = [
      ['Generated at', new Date().toISOString().replace('T', ' ').slice(0, 19) + ' UTC'],
      ['Generated by (Admin)', generatedBy],
      ['Nature of file', 'Business-data snapshot for reporting. This is NOT a PostgreSQL database backup and cannot be restored into the system.'],
      ['Excluded for security', 'Passwords and password hashes, JWTs / session tokens, API keys, secrets, audit-log IP addresses and user agents.'],
      ['Handling', 'Contains confidential client and financial data. Store in access-controlled storage and do not share with Site Engineers.'],
    ];
    let rowNo = 3;
    for (const [k, v] of lines) {
      const r = sheet.getRow(rowNo++);
      r.getCell(1).value = k;
      r.getCell(1).font = { name: 'Calibri', size: 10, bold: true };
      r.getCell(2).value = v;
      r.getCell(2).font = { name: 'Calibri', size: 10 };
      r.getCell(2).alignment = { wrapText: true, vertical: 'top' };
      r.commit();
    }
    rowNo++;
    const head = sheet.getRow(rowNo++);
    ['Worksheet', 'Rows exported'].forEach((h, i) => {
      const c = head.getCell(i + 1);
      c.value = h;
      c.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
      c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: NAVY } };
    });
    head.commit();
    for (const [name, n] of Object.entries(counts)) {
      const r = sheet.getRow(rowNo++);
      r.getCell(1).value = name;
      r.getCell(2).value = n;
      r.getCell(2).alignment = { horizontal: 'left' };
      r.commit();
    }
    sheet.commit();
  }
}

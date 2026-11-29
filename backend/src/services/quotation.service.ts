import { prisma } from '../lib/prisma';
import { renderQuotationPdf } from '../pdf/quotationPdf';
import { AuditService } from './audit.service';
import { nextSequence } from './sequence.service';

export interface QuotationItemInput {
  category?: string;
  itemDescription: string;
  unit: string;
  quantity: number;
  unitRate: number;
}

/** Thrown for invalid business input so controllers can answer 400 instead of 500. */
export class QuotationValidationError extends Error {}

export interface MilestoneStageInput {
  stageName: string;
  percentage: number;
}

export interface CreateQuotationInput {
  projectId: string;
  /** When set, the quotation belongs to this Extra Package (must belong to projectId). */
  workPackageId?: string | null;
  quotationNumber?: string;
  isAdditionalWork?: boolean;
  validityDays?: number; // 15, 30, 45, 60 (defaults to 30)
  isGstApplicable?: boolean; // defaults to true
  taxPercentage?: number; // defaults to 18.0
  discountPercentage?: number; // optional %
  discountAmount?: number; // optional lumpsum ₹
  items: QuotationItemInput[];
  paymentSchedule?: MilestoneStageInput[];
  termsAndConditions?: string | null;
  notes?: string;
  createdByAdminId: string;
}

export const DEFAULT_TERMS_AND_CONDITIONS = `1. Water and 3-phase electricity supply required for construction work must be provided free of cost at the site by the Client.
2. Building plan sanctions, municipal permits, and regulatory clearances shall be obtained by and remain the responsibility of the Client.
3. The rates quoted herein are valid for the specified validity period. Any statutory taxes or extreme market price escalations (>5%) in TMT steel or cement beyond the validity date shall be adjusted at actuals with prior notice.
4. Any architectural modifications, alterations, or additional works beyond this quotation scope shall be measured and billed separately as extra work.
5. Milestone payments must be disbursed within 7 working days upon completion of each respective construction milestone stage.`;

export const DEFAULT_PAYMENT_SCHEDULE: MilestoneStageInput[] = [
  { stageName: 'Mobilization & Initial Advance', percentage: 10 },
  { stageName: 'Foundation & Plinth Beam Completion', percentage: 25 },
  { stageName: 'RCC Roof Slab Casting & Superstructure', percentage: 25 },
  { stageName: 'Brick Masonry, Concealed Conduits & Plastering', percentage: 25 },
  { stageName: 'Flooring, Painting, Fixtures & Final Handover', percentage: 15 },
];

export class QuotationService {
  /**
   * Helper to format numbers as Indian Currency strings (e.g. ₹ 12,50,000.00)
   */
  static formatCurrency(amount: number): string {
    return `₹${amount.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }

  /**
   * Helper to convert numbers to words (Indian numbering system)
   */
  static numberToIndianWords(num: number): string {
    const a = [
      '', 'One ', 'Two ', 'Three ', 'Four ', 'Five ', 'Six ', 'Seven ', 'Eight ', 'Nine ', 'Ten ',
      'Eleven ', 'Twelve ', 'Thirteen ', 'Fourteen ', 'Fifteen ', 'Sixteen ', 'Seventeen ', 'Eighteen ', 'Nineteen ',
    ];
    const b = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

    const inWords = (n: number): string => {
      let str = '';
      if (n > 99) {
        str += `${a[Math.floor(n / 100)]}Hundred `;
        n %= 100;
      }
      if (n > 19) {
        str += `${b[Math.floor(n / 10)]} ${a[n % 10]}`;
      } else {
        str += a[n];
      }
      return str;
    };

    if (num === 0) return 'Zero Rupees Only';
    const integerPart = Math.floor(num);
    const crores = Math.floor(integerPart / 10000000);
    const lakhs = Math.floor((integerPart % 10000000) / 100000);
    const thousands = Math.floor((integerPart % 100000) / 1000);
    const remainder = integerPart % 1000;

    let res = '';
    if (crores > 0) res += `${inWords(crores)}Crore `;
    if (lakhs > 0) res += `${inWords(lakhs)}Lakh `;
    if (thousands > 0) res += `${inWords(thousands)}Thousand `;
    if (remainder > 0) res += inWords(remainder);

    return `${res.trim()} Rupees Only`;
  }

  /**
   * Create a new formal construction quotation for a project with full calculation engine,
   * versioning, and history preservation.
   */
  static async createQuotation(input: CreateQuotationInput) {
    const project = await prisma.project.findUnique({
      where: { id: input.projectId },
      include: {
        quotations: { orderBy: { version: 'desc' } },
        client: true,
      },
    });

    if (!project) {
      throw new Error(`Project with ID ${input.projectId} does not exist.`);
    }

    // Extra Package association must belong to the same project
    let workPackageId: string | null = null;
    if (input.workPackageId) {
      const wp = await prisma.workPackage.findUnique({ where: { id: input.workPackageId } });
      if (!wp || wp.projectId !== project.id) {
        throw new QuotationValidationError('The selected Extra Package does not belong to this project.');
      }
      if (wp.isArchived) {
        throw new QuotationValidationError(`Extra Package "${wp.packageName}" is archived. Restore it before adding quotations.`);
      }
      workPackageId = wp.id;
    }

    // 1. Calculate items and subtotal
    let subtotal = 0;
    const processedItems = input.items.map((item, index) => {
      const lineTotal = Number((item.quantity * item.unitRate).toFixed(2));
      subtotal += lineTotal;
      return {
        category: item.category || 'General Civil Work',
        itemDescription: item.itemDescription,
        unit: item.unit,
        quantity: item.quantity,
        unitRate: item.unitRate,
        totalAmount: lineTotal,
        displayOrder: index + 1,
      };
    });

    subtotal = Number(subtotal.toFixed(2));

    // 2. Commercial Discount Calculation (Lumpsum or Percentage)
    let discountAmount = 0;
    const discountPercentage = input.discountPercentage ? Number(input.discountPercentage) : 0;
    if (discountPercentage > 0) {
      discountAmount = Number(((subtotal * discountPercentage) / 100).toFixed(2));
    } else if (input.discountAmount && input.discountAmount > 0) {
      discountAmount = Number(input.discountAmount.toFixed(2));
    }

    // Net Taxable Amount
    const taxableAmount = Math.max(0, Number((subtotal - discountAmount).toFixed(2)));

    // 3. GST Calculation (Standard 18% or 0% toggle)
    const isGstApplicable = input.isGstApplicable !== undefined ? input.isGstApplicable : true;
    const taxPercentage = isGstApplicable ? (input.taxPercentage !== undefined ? input.taxPercentage : 18.0) : 0.0;
    const taxAmount = isGstApplicable ? Number(((taxableAmount * taxPercentage) / 100).toFixed(2)) : 0.0;

    // 4. Grand Final Quotation Total
    const grandTotal = Number((taxableAmount + taxAmount).toFixed(2));

    const isAdditional = Boolean(
      workPackageId ||
      input.isAdditionalWork ||
      (input.quotationNumber && input.quotationNumber.includes('-ADD-'))
    );

    // 5. Version History Management:
    // Determine new version. If previous accepted quotation exists, increment version.
    const latestQuotation = project.quotations[0];
    // The version / number comes from an atomic per-project counter, so concurrent requests and deleted
    // quotations can never produce the same quotation number twice.
    const newVersion = await nextSequence(`QUOVER:${project.id}`, () =>
      Promise.resolve(project.quotations.reduce((m, q) => Math.max(m, q.version), 0) + 1)
    );
    const quotationNumber = input.quotationNumber
      ? input.quotationNumber
      : isAdditional
      ? `QUO-${project.projectCode}-ADD-${newVersion}`
      : `QUO-${project.projectCode}-V${newVersion}`;

    // Mark previous active/accepted quotations as SUPERSEDED only for main contract revisions, NOT for additional work
    // Scoped strictly to main-contract quotations so Extra Package / additional-work quotations survive.

    // 6. Validity Date
    const validityDays = input.validityDays || 30;
    const validUntil = new Date();
    validUntil.setDate(validUntil.getDate() + validityDays);

    // 7. Payment Milestone Schedule (Omitted for Work Package / Additional quotations)
    const paymentSchedule = input.paymentSchedule && input.paymentSchedule.length > 0
      ? input.paymentSchedule
      : isAdditional
      ? []
      : DEFAULT_PAYMENT_SCHEDULE;

    // 8. Terms and Conditions (Omitted for Work Package / Additional quotations unless explicitly provided)
    const termsAndConditions = input.termsAndConditions !== undefined
      ? input.termsAndConditions
      : isAdditional
      ? null
      : DEFAULT_TERMS_AND_CONDITIONS;

    // Create the Quotation record with its items in database
    // Superseding the previous contract quotation and creating the new one succeed or fail together.
    const createdQuotation = await prisma.$transaction(async (tx) => {
      if (latestQuotation && !isAdditional) {
        await tx.quotation.updateMany({
          where: {
            projectId: project.id,
            status: 'ACCEPTED',
            workPackageId: null,
            NOT: { quotationNumber: { contains: '-ADD-' } },
          },
          data: { status: 'SUPERSEDED' },
        });
      }
      return tx.quotation.create({
      data: {
        projectId: project.id,
        workPackageId,
        quotationNumber,
        version: newVersion,
        totalQuotationAmount: subtotal,
        discountPercentage,
        discountAmount,
        isGstApplicable,
        taxPercentage,
        taxAmount,
        grandTotal,
        status: 'ACCEPTED',
        validityDays,
        validUntil,
        paymentSchedule: JSON.stringify(paymentSchedule),
        termsAndConditions,
        notes: input.notes,
        acceptedAt: new Date(),
        items: {
          create: processedItems,
        },
      },
      include: {
        items: { orderBy: { displayOrder: 'asc' } },
        project: { include: { client: true } },
      },
    });
    });

    // Record Audit Log
    await AuditService.record({
      action: 'QUOTATION_GENERATE',
      entityType: 'QUOTATION',
      entityId: createdQuotation.id,
      userId: input.createdByAdminId,
      userRole: 'ADMIN',
      details: `Generated formal construction quotation ${quotationNumber} for ${project.projectName} with total ₹${grandTotal.toLocaleString('en-IN')}`,
    });

    return createdQuotation;
  }

  /**
   * Retrieve all quotation revisions for a project
   */
  static async getQuotationsByProject(projectId: string) {
    return await prisma.quotation.findMany({
      where: { projectId },
      include: {
        items: { orderBy: { displayOrder: 'asc' } },
        project: { include: { client: true } },
        workPackage: { select: { id: true, packageCode: true, packageName: true, isArchived: true } },
      },
      orderBy: { version: 'desc' },
    });
  }

  /**
   * Associate an existing quotation with an Extra Package of the same project (or detach it with
   * `workPackageId = null`). Detaching a legacy "-ADD-" quotation keeps it as additional work, so
   * it can never displace the main contract value.
   */
  static async linkQuotationToPackage(quotationId: string, workPackageId: string | null, adminId: string) {
    const quotation = await prisma.quotation.findUnique({ where: { id: quotationId } });
    if (!quotation) {
      throw new QuotationValidationError('Quotation not found.');
    }

    if (workPackageId) {
      const wp = await prisma.workPackage.findUnique({ where: { id: workPackageId } });
      if (!wp || wp.projectId !== quotation.projectId) {
        throw new QuotationValidationError('The selected Extra Package does not belong to this quotation\'s project.');
      }
      if (wp.isArchived) {
        throw new QuotationValidationError(`Extra Package "${wp.packageName}" is archived.`);
      }
      const isMain = !quotation.workPackageId && !quotation.quotationNumber.includes('-ADD-');
      if (isMain) {
        throw new QuotationValidationError(
          'This is the main contract quotation. Only additional-work quotations can be linked to an Extra Package.'
        );
      }
    }

    const updated = await prisma.quotation.update({
      where: { id: quotationId },
      data: { workPackageId },
      include: { workPackage: { select: { id: true, packageCode: true, packageName: true } } },
    });

    await AuditService.record({
      action: 'QUOTATION_PACKAGE_LINK',
      entityType: 'QUOTATION',
      entityId: quotationId,
      userId: adminId,
      userRole: 'ADMIN',
      details: workPackageId
        ? `Quotation ${quotation.quotationNumber} linked to Extra Package "${updated.workPackage?.packageName}".`
        : `Quotation ${quotation.quotationNumber} detached from its Extra Package.`,
      previousValues: { workPackageId: quotation.workPackageId },
      newValues: { workPackageId },
    });

    return updated;
  }

  /**
   * Retrieve single quotation with items and project details
   */
  static async getQuotationById(quotationId: string) {
    return await prisma.quotation.findUnique({
      where: { id: quotationId },
      include: {
        items: { orderBy: { displayOrder: 'asc' } },
        project: { include: { client: true } },
      },
    });
  }

  /**
   * Mark a quotation as ACCEPTED by Client.
   * - Sets this quotation's status to 'ACCEPTED' and sets acceptedAt.
   * - Marks any previous ACCEPTED quotation for this project as 'SUPERSEDED'.
   * - Updates project's active budget quotationId.
   * - Records audit log.
   */
  static async acceptQuotation(quotationId: string, adminId: string) {
    const quotation = await prisma.quotation.findUnique({
      where: { id: quotationId },
      include: { project: true },
    });

    if (!quotation) {
      throw new Error(`Quotation with ID ${quotationId} not found.`);
    }

    const isMainContract = !quotation.workPackageId && !quotation.quotationNumber.includes('-ADD-');

    // Supersede only quotations in the same scope: the main contract supersedes main-contract
    // quotations; a package quotation supersedes earlier quotations of that same package.
    // Legacy unlinked additional-work quotations are independent and never superseded here.
    const supersedeScope = isMainContract
      ? { workPackageId: null, NOT: { quotationNumber: { contains: '-ADD-' } } }
      : quotation.workPackageId
      ? { workPackageId: quotation.workPackageId }
      : { id: '__none__' };

    const ops: any[] = [
      // 1. Mark this quotation ACCEPTED
      prisma.quotation.update({
        where: { id: quotationId },
        data: {
          status: 'ACCEPTED',
          acceptedAt: new Date(),
        },
      }),
      // 2. Supersede other ACCEPTED quotations in the same scope only
      prisma.quotation.updateMany({
        where: {
          projectId: quotation.projectId,
          id: { not: quotationId },
          status: 'ACCEPTED',
          ...supersedeScope,
        },
        data: {
          status: 'SUPERSEDED',
        },
      }),
    ];
    // 3. Only a main-contract quotation becomes the project budget's linked quotation
    if (isMainContract) {
      ops.push(
        prisma.budget.updateMany({
          where: { projectId: quotation.projectId },
          data: { quotationId },
        })
      );
    }
    const [accepted] = await prisma.$transaction(ops);

    await AuditService.record({
      action: 'QUOTATION_ACCEPT',
      entityType: 'QUOTATION',
      entityId: quotationId,
      userId: adminId,
      userRole: 'ADMIN',
      details: `Quotation ${quotation.quotationNumber} (₹${quotation.grandTotal}) marked as ACCEPTED for project "${quotation.project.projectName}".`,
    });

    return accepted;
  }

  /**
   * Generate the quotation PDF (shared Jothy Builder PDF design system, src/pdf/quotationPdf.ts)
   */
  static async generateQuotationPdfBuffer(quotationId: string): Promise<Buffer> {
    const quotation = await this.getQuotationById(quotationId);
    if (!quotation) {
      throw new Error(`Quotation with ID ${quotationId} not found.`);
    }

    let paymentSchedule: MilestoneStageInput[] = [];
    try {
      if (quotation.paymentSchedule) {
        paymentSchedule = JSON.parse(quotation.paymentSchedule);
      }
    } catch {
      paymentSchedule = DEFAULT_PAYMENT_SCHEDULE;
    }

    // Layout lives in the shared PDF design system (src/pdf). Stored quotation amounts are printed as-is.
    return renderQuotationPdf({
      quotation,
      paymentSchedule: paymentSchedule || [],
      termsText: quotation.termsAndConditions || DEFAULT_TERMS_AND_CONDITIONS,
      amountInWords: this.numberToIndianWords(quotation.grandTotal),
    });
  }
}


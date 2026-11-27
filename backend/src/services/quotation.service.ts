import PDFDocument from 'pdfkit';
import fs from 'fs';
import path from 'path';
import { prisma } from '../lib/prisma';
import { AuditService } from './audit.service';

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
    const newVersion = latestQuotation ? latestQuotation.version + 1 : 1;
    const quotationNumber = input.quotationNumber
      ? input.quotationNumber
      : isAdditional
      ? `QUO-${project.projectCode}-ADD-${newVersion}`
      : `QUO-${project.projectCode}-V${newVersion}`;

    // Mark previous active/accepted quotations as SUPERSEDED only for main contract revisions, NOT for additional work
    // Scoped strictly to main-contract quotations so Extra Package / additional-work quotations survive.
    if (latestQuotation && !isAdditional) {
      await prisma.quotation.updateMany({
        where: {
          projectId: project.id,
          status: 'ACCEPTED',
          workPackageId: null,
          NOT: { quotationNumber: { contains: '-ADD-' } },
        },
        data: { status: 'SUPERSEDED' },
      });
    }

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
    const createdQuotation = await prisma.quotation.create({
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
   * Generate high-fidelity, professional construction quotation PDF using PDFKit
   */
  static async generateQuotationPdfBuffer(quotationId: string): Promise<Buffer> {
    const quotation = await this.getQuotationById(quotationId);
    if (!quotation) {
      throw new Error(`Quotation with ID ${quotationId} not found.`);
    }

    const { project } = quotation;
    const client = project.client;
    let paymentSchedule: MilestoneStageInput[] = [];
    try {
      if (quotation.paymentSchedule) {
        paymentSchedule = JSON.parse(quotation.paymentSchedule);
      }
    } catch {
      paymentSchedule = DEFAULT_PAYMENT_SCHEDULE;
    }

    return new Promise((resolve, reject) => {
      const doc = new PDFDocument({
        size: 'A4',
        margin: 36, // 0.5 inch margins
        info: {
          Title: `Quotation ${quotation.quotationNumber} - ${project.projectName}`,
          Author: 'Jothy Builder',
          Subject: 'Construction Quotation & Cost Estimate',
        },
      });

      const chunks: Buffer[] = [];
      doc.on('data', (chunk) => chunks.push(chunk));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', (err) => reject(err));

      const navyColor = '#0F172A';     // Deep Slate Navy
      const primaryPurple = '#6D28D9'; // Royal Purple
      const accentGold = '#D97706';    // Architectural Gold
      const darkText = '#1E293B';      // Slate 800
      const mutedText = '#64748B';     // Slate 500
      const tableBorder = '#E2E8F0';   // Slate 200
      const lightBg = '#F8FAFC';       // Slate 50
      const contentWidth = 523;

      const formatPdfCurrency = (amount: number | string): string => {
        const num = typeof amount === 'string' ? parseFloat(amount) : amount;
        if (isNaN(num)) return 'Rs. 0.00';
        return 'Rs. ' + num.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
      };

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
      doc.font('Helvetica-Bold').fontSize(16).fillColor(navyColor).text('JOTHY BUILDER', 92, 38);
      doc.font('Helvetica-Bold').fontSize(7.5).fillColor(accentGold).text('CREATING PERFECTION  •  CIVIL INFRASTRUCTURE & CONSTRUCTION ENTERPRISE', 92, 57);
      doc.font('Helvetica').fontSize(7).fillColor(mutedText).text(
        'Corporate Office: Plot No. 14, OMR IT Expressway, Sholinganallur, Chennai - 600119\nContact: +91 94440 12345, +91 44 2649 1122  •  Email: contact@jothybuilder.com',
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
      doc.rect(36, currentY, contentWidth, 32).fill(navyColor);
      doc.rect(36, currentY + 30, contentWidth, 2).fill(primaryPurple);

      const isAdditionalWork = quotation.quotationNumber.includes('-ADD-');

      doc.font('Helvetica-Bold').fontSize(10.5).fillColor('#FFFFFF').text(
        isAdditionalWork
          ? 'WORK PACKAGE ESTIMATE & COMMERCIAL QUOTATION'
          : 'CONSTRUCTION WORK ESTIMATE & OFFICIAL QUOTATION',
        48,
        currentY + 7
      );
      doc.font('Helvetica').fontSize(6.5).fillColor('#CBD5E1').text(
        isAdditionalWork
          ? 'Itemized Work Package Scope Analysis & Commercial Quotation'
          : 'Itemized Rate Analysis, Milestone Disbursement Schedule & Scope of Work',
        48,
        currentY + 20
      );

      // Badges on Title Banner
      doc.font('Helvetica-Bold').fontSize(7).fillColor(accentGold).text(
        isAdditionalWork ? 'WORK PACKAGE' : `VERSION: ${quotation.version || '1.0'}`,
        380,
        currentY + 7,
        { align: 'right', width: 167 }
      );
      doc.font('Helvetica').fontSize(6.5).fillColor('#94A3B8').text(`Quote No: ${quotation.quotationNumber}`, 380, currentY + 18, { align: 'right', width: 167 });

      currentY += 40;

      // 3. METADATA: CLIENT & QUOTATION DETAILS
      doc.rect(36, currentY, 255, 75).fill(lightBg).stroke(tableBorder);
      doc.rect(299, currentY, 260, 75).fill(lightBg).stroke(tableBorder);

      // Client Box (Left)
      doc.font('Helvetica-Bold').fontSize(7.5).fillColor(navyColor).text('CLIENT & SITE PARTICULARS', 46, currentY + 8);
      doc.font('Helvetica').fontSize(7).fillColor(darkText);
      doc.text(`Client Name: ${client?.name || 'Valued Client'}`, 46, currentY + 22);
      doc.text(`Contact: ${client?.phone || 'N/A'}${client?.email ? ` | ${client.email}` : ''}`, 46, currentY + 34);
      doc.text(`Site Address: ${project.siteAddress}`, 46, currentY + 46, { width: 235, height: 24, ellipsis: true });

      // Quotation Meta Box (Right)
      doc.font('Helvetica-Bold').fontSize(7.5).fillColor(navyColor).text('QUOTATION PARTICULARS', 307, currentY + 8);
      doc.font('Helvetica').fontSize(7).fillColor(darkText);
      doc.text(`Quotation No: ${quotation.quotationNumber}`, 307, currentY + 22);
      doc.text(`Quotation Date: ${new Date(quotation.createdAt).toLocaleDateString('en-IN')}`, 307, currentY + 34);
      doc.text(`Validity Period: ${quotation.validityDays} Days (Valid until ${quotation.validUntil ? new Date(quotation.validUntil).toLocaleDateString('en-IN') : 'N/A'})`, 307, currentY + 46);
      doc.text(`Project Code: ${project.projectCode} (${project.projectName})`, 307, currentY + 58);

      currentY += 85;

      // 4. ITEMIZED CONSTRUCTION WORKS TABLE
      doc.rect(36, currentY, contentWidth, 18).fill(navyColor);
      doc.font('Helvetica-Bold').fontSize(7.5).fillColor('#FFFFFF');
      doc.text('#', 42, currentY + 5);
      doc.text('Work Category & Item Description', 62, currentY + 5);
      doc.text('Qty', 315, currentY + 5, { width: 45, align: 'right' });
      doc.text('Unit', 365, currentY + 5, { width: 45, align: 'center' });
      doc.text('Rate (INR)', 415, currentY + 5, { width: 65, align: 'right' });
      doc.text('Amount (INR)', 485, currentY + 5, { width: 68, align: 'right' });

      currentY += 18;

      let currentCategory = '';
      quotation.items.forEach((item, idx) => {
        // Page break check
        if (currentY > 680) {
          doc.addPage();
          currentY = 40;
          doc.rect(36, currentY, contentWidth, 18).fill(navyColor);
          doc.font('Helvetica-Bold').fontSize(7.5).fillColor('#FFFFFF');
          doc.text('#', 42, currentY + 5);
          doc.text('Work Category & Item Description (Continued)', 62, currentY + 5);
          doc.text('Qty', 315, currentY + 5, { width: 45, align: 'right' });
          doc.text('Unit', 365, currentY + 5, { width: 45, align: 'center' });
          doc.text('Rate (INR)', 415, currentY + 5, { width: 65, align: 'right' });
          doc.text('Amount (INR)', 485, currentY + 5, { width: 68, align: 'right' });
          currentY += 18;
        }

        // Subcategory header if changed
        if (item.category && item.category !== currentCategory) {
          currentCategory = item.category;
          doc.rect(36, currentY, contentWidth, 15).fill('#F1F5F9');
          doc.font('Helvetica-Bold').fontSize(7.5).fillColor(primaryPurple).text(`• ${currentCategory.toUpperCase()}`, 44, currentY + 4);
          currentY += 15;
        }

        const isAlt = idx % 2 === 1;
        if (isAlt) {
          doc.rect(36, currentY, contentWidth, 16).fill(lightBg);
        }
        doc.rect(36, currentY, contentWidth, 16).stroke(tableBorder);

        doc.font('Helvetica').fontSize(6.5).fillColor(darkText);
        doc.text(String(idx + 1), 42, currentY + 4);
        doc.text(item.itemDescription, 62, currentY + 4, { width: 250, height: 14, ellipsis: true });
        doc.text(item.quantity.toLocaleString('en-IN'), 315, currentY + 4, { width: 45, align: 'right' });
        doc.text(item.unit, 365, currentY + 4, { width: 45, align: 'center' });
        doc.text(formatPdfCurrency(item.unitRate).replace('Rs. ', ''), 415, currentY + 4, { width: 65, align: 'right' });
        doc.font('Helvetica-Bold').text(formatPdfCurrency(item.totalAmount).replace('Rs. ', ''), 485, currentY + 4, { width: 68, align: 'right' });

        currentY += 16;
      });

      // 5. FINANCIAL SUMMARY BOX
      if (currentY > 640) {
        doc.addPage();
        currentY = 40;
      }

      const summaryY = currentY + 8;
      const summaryBoxHeight = quotation.isGstApplicable ? 94 : 74;
      doc.rect(290, summaryY, 269, summaryBoxHeight).fill('#FFFFFF').stroke(tableBorder);

      doc.font('Helvetica').fontSize(7.5).fillColor(darkText);
      doc.text('Subtotal of Works:', 300, summaryY + 8);
      doc.font('Helvetica-Bold').text(formatPdfCurrency(quotation.totalQuotationAmount), 440, summaryY + 8, { width: 110, align: 'right' });

      let currentSumY = summaryY + 20;

      if (quotation.discountAmount > 0) {
        doc.font('Helvetica').fillColor('#DC2626').text(`Commercial Discount (${quotation.discountPercentage > 0 ? `${quotation.discountPercentage}%` : 'Lumpsum'}):`, 300, currentSumY);
        doc.font('Helvetica-Bold').text(`- ${formatPdfCurrency(quotation.discountAmount)}`, 440, currentSumY, { width: 110, align: 'right' });
        currentSumY += 14;
      }

      if (quotation.isGstApplicable) {
        const taxable = quotation.totalQuotationAmount - quotation.discountAmount;
        doc.font('Helvetica').fillColor(darkText).text('Taxable Base Value:', 300, currentSumY);
        doc.text(formatPdfCurrency(taxable), 440, currentSumY, { width: 110, align: 'right' });
        currentSumY += 14;

        const halfTax = quotation.taxAmount / 2;
        doc.text('CGST (9.0%):', 300, currentSumY);
        doc.text(formatPdfCurrency(halfTax), 440, currentSumY, { width: 110, align: 'right' });
        currentSumY += 14;

        doc.text('SGST (9.0%):', 300, currentSumY);
        doc.text(formatPdfCurrency(halfTax), 440, currentSumY, { width: 110, align: 'right' });
        currentSumY += 14;
      }

      // Grand Total Highlight
      doc.rect(290, currentSumY, 269, 22).fill(navyColor);
      doc.font('Helvetica-Bold').fontSize(9).fillColor('#FFFFFF');
      doc.text('FINAL QUOTATION TOTAL:', 300, currentSumY + 6);
      doc.text(formatPdfCurrency(quotation.grandTotal), 420, currentSumY + 6, { width: 130, align: 'right' });

      // Amount in words box
      doc.rect(36, summaryY, 245, currentSumY - summaryY + 22).fill(lightBg).stroke(tableBorder);
      doc.font('Helvetica-Bold').fontSize(7.5).fillColor(navyColor).text('AMOUNT IN FORMAL WORDS', 44, summaryY + 8);
      doc.font('Helvetica-Oblique').fontSize(7.5).fillColor(darkText).text(
        this.numberToIndianWords(quotation.grandTotal),
        44,
        summaryY + 22,
        { width: 228, lineGap: 1.5 }
      );

      // 6. PAYMENT MILESTONE SCHEDULE & 7. TERMS & CONDITIONS & 8. SIGNATURES SECTION
      // (For Work Package / Additional Work Quotations, exclude Milestones, Terms & Conditions, and Signatures completely)
      if (!isAdditionalWork) {
        let milestoneY = currentSumY + 30;
        if (milestoneY > 660) {
          doc.addPage();
          milestoneY = 40;
        }

        if (paymentSchedule && paymentSchedule.length > 0) {
          doc.font('Helvetica-Bold').fontSize(8).fillColor(navyColor).text('APPROVED PAYMENT DISBURSEMENT SCHEDULE', 36, milestoneY);
          milestoneY += 12;

          doc.rect(36, milestoneY, contentWidth, 16).fill(navyColor);
          doc.font('Helvetica-Bold').fontSize(7).fillColor('#FFFFFF');
          doc.text('Milestone Stage', 42, milestoneY + 4);
          doc.text('Percentage', 380, milestoneY + 4, { width: 60, align: 'center' });
          doc.text('Disbursement Amount (INR)', 445, milestoneY + 4, { width: 105, align: 'right' });
          milestoneY += 16;

          paymentSchedule.forEach((ms, i) => {
            const msAmount = Number(((quotation.grandTotal * ms.percentage) / 100).toFixed(2));
            doc.rect(36, milestoneY, contentWidth, 14).stroke(tableBorder);
            doc.font('Helvetica').fontSize(6.5).fillColor(darkText);
            doc.text(`${i + 1}. ${ms.stageName}`, 42, milestoneY + 3);
            doc.text(`${ms.percentage}%`, 380, milestoneY + 3, { width: 60, align: 'center' });
            doc.font('Helvetica-Bold').text(formatPdfCurrency(msAmount), 445, milestoneY + 3, { width: 105, align: 'right' });
            milestoneY += 14;
          });
        }

        // 7. TERMS & CONDITIONS
        let termsY = milestoneY + 12;
        if (termsY > 660) {
          doc.addPage();
          termsY = 40;
        }

        const termsText = quotation.termsAndConditions || DEFAULT_TERMS_AND_CONDITIONS;
        if (termsText && termsText.trim().length > 0) {
          doc.font('Helvetica-Bold').fontSize(7.5).fillColor(navyColor).text('TERMS & CONDITIONS', 36, termsY);
          termsY += 10;
          doc.font('Helvetica').fontSize(6).fillColor(darkText).text(
            termsText,
            36,
            termsY,
            { width: contentWidth, lineGap: 1.5 }
          );
        }

        // 8. SIGNATURES SECTION
        let sigY = termsY + 60;
        if (sigY > 730) {
          doc.addPage();
          sigY = 50;
        }

        // Company Signature
        doc.rect(36, sigY, 240, 50).fill(lightBg).stroke(tableBorder);
        doc.font('Helvetica').fontSize(6.5).fillColor(mutedText).text('For JOTHY BUILDER', 44, sigY + 6);
        doc.font('Helvetica-Bold').fontSize(7).fillColor(darkText).text('Authorized Signatory (Managing Director)', 44, sigY + 36);

        // Client Acceptance
        doc.rect(319, sigY, 240, 50).fill(lightBg).stroke(tableBorder);
        doc.font('Helvetica').fontSize(6.5).fillColor(mutedText).text('CLIENT ACCEPTANCE & CONFIRMATION', 327, sigY + 6);
        doc.font('Helvetica-Bold').fontSize(7).fillColor(darkText).text('Client Signature & Date of Acceptance', 327, sigY + 36);
      }

      // 9. RUNNING FOOTER WITH PAGE NUMBERS
      const range = doc.bufferedPageRange();
      for (let i = range.start; i < range.start + range.count; i++) {
        doc.switchToPage(i);
        drawDivider(792);
        doc.font('Helvetica').fontSize(6.5).fillColor(mutedText).text(
          isAdditionalWork
            ? `JOTHY BUILDER ERP • Work Package Quotation • Ref: ${quotation.quotationNumber}`
            : `JOTHY BUILDER ERP • Official Construction Quotation • Ref: ${quotation.quotationNumber}`,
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
}


import PDFDocument from 'pdfkit';
import { prisma } from '../lib/prisma';
import { AuditService } from './audit.service';

export interface QuotationItemInput {
  category?: string;
  itemDescription: string;
  unit: string;
  quantity: number;
  unitRate: number;
}

export interface MilestoneStageInput {
  stageName: string;
  percentage: number;
}

export interface CreateQuotationInput {
  projectId: string;
  validityDays?: number; // 15, 30, 45, 60 (defaults to 30)
  isGstApplicable?: boolean; // defaults to true
  taxPercentage?: number; // defaults to 18.0
  discountPercentage?: number; // optional %
  discountAmount?: number; // optional lumpsum ₹
  items: QuotationItemInput[];
  paymentSchedule?: MilestoneStageInput[];
  termsAndConditions?: string;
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

    // 5. Version History Management:
    // Determine new version. If previous accepted quotation exists, increment version and mark previous as SUPERSEDED.
    const latestQuotation = project.quotations[0];
    const newVersion = latestQuotation ? latestQuotation.version + 1 : 1;
    const quotationNumber = `QUO-${project.projectCode}-V${newVersion}`;

    // Mark previous active/accepted quotations as SUPERSEDED so history is strictly preserved
    if (latestQuotation) {
      await prisma.quotation.updateMany({
        where: { projectId: project.id, status: 'ACCEPTED' },
        data: { status: 'SUPERSEDED' },
      });
    }

    // 6. Validity Date
    const validityDays = input.validityDays || 30;
    const validUntil = new Date();
    validUntil.setDate(validUntil.getDate() + validityDays);

    // 7. Payment Milestone Schedule
    const paymentSchedule = input.paymentSchedule && input.paymentSchedule.length > 0
      ? input.paymentSchedule
      : DEFAULT_PAYMENT_SCHEDULE;

    // 8. Terms and Conditions
    const termsAndConditions = input.termsAndConditions || DEFAULT_TERMS_AND_CONDITIONS;

    // Create the Quotation record with its items in database
    const createdQuotation = await prisma.quotation.create({
      data: {
        projectId: project.id,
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
      },
      orderBy: { version: 'desc' },
    });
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

    const [accepted] = await prisma.$transaction([
      // 1. Mark this quotation ACCEPTED
      prisma.quotation.update({
        where: { id: quotationId },
        data: {
          status: 'ACCEPTED',
          acceptedAt: new Date(),
        },
      }),
      // 2. Mark any other ACCEPTED quotations for this project as SUPERSEDED
      prisma.quotation.updateMany({
        where: {
          projectId: quotation.projectId,
          id: { not: quotationId },
          status: 'ACCEPTED',
        },
        data: {
          status: 'SUPERSEDED',
        },
      }),
      // 3. Link to active project budget
      prisma.budget.updateMany({
        where: { projectId: quotation.projectId },
        data: { quotationId },
      }),
    ]);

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
          Author: 'Jyothi Builders',
          Subject: 'Construction Quotation & Cost Estimate',
        },
      });

      const chunks: Buffer[] = [];
      doc.on('data', (chunk) => chunks.push(chunk));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', (err) => reject(err));

      const primaryColor = '#184E9C';   // Jyothi Builders Navy
      const accentColor = '#F37021';    // Jyothi Builders Safety Orange
      const darkText = '#1E293B';       // Slate 800
      const mutedText = '#64748B';      // Slate 500
      const tableBorder = '#CBD5E1';    // Slate 300
      const lightBg = '#F8FAFC';        // Slate 50

      // ==========================================
      // 1. COMPANY HEADER & LETTERHEAD
      // ==========================================
      doc.rect(36, 36, 523, 72).fill(lightBg);
      doc.rect(36, 36, 6, 72).fill(primaryColor);

      doc.fillColor(primaryColor).fontSize(18).font('Helvetica-Bold').text('JYOTHI BUILDERS', 52, 46);
      doc.fillColor(accentColor).fontSize(8).font('Helvetica-Bold').text('CIVIL ENGINEERING CONTRACTORS & INFRASTRUCTURE DEVELOPERS', 52, 68);
      doc.fillColor(darkText).fontSize(7.5).font('Helvetica').text(
        'No. 14, Trunk Road, Poonamallee, Chennai - 600056 | GSTIN: 33AABCJ1234F1Z5\nPhone: +91 94440 12345, +91 44 2649 1122 | Email: contact@jyothibuilders.com',
        52,
        80
      );

      // Title Banner
      doc.rect(36, 116, 523, 22).fill(primaryColor);
      doc.fillColor('#FFFFFF').fontSize(10).font('Helvetica-Bold').text('CONSTRUCTION WORK ESTIMATE & OFFICIAL QUOTATION', 44, 122);
      doc.text(`VERSION ${quotation.version}`, 480, 122, { align: 'right' });

      // ==========================================
      // 2. METADATA: CLIENT & QUOTATION DETAILS
      // ==========================================
      const metaY = 146;
      doc.rect(36, metaY, 255, 75).stroke(tableBorder);
      doc.rect(299, metaY, 260, 75).stroke(tableBorder);

      // Client Box (Left)
      doc.fillColor(primaryColor).fontSize(8.5).font('Helvetica-Bold').text('CLIENT & SITE DETAILS', 44, metaY + 8);
      doc.fillColor(darkText).fontSize(8).font('Helvetica');
      doc.text(`Client Name: ${client?.name || 'Valued Client'}`, 44, metaY + 22);
      doc.text(`Contact: ${client?.phone || 'N/A'}${client?.email ? ` | ${client.email}` : ''}`, 44, metaY + 34);
      doc.text(`Site Address: ${project.siteAddress}`, 44, metaY + 46, { width: 240, height: 24 });

      // Quotation Meta Box (Right)
      doc.fillColor(primaryColor).fontSize(8.5).font('Helvetica-Bold').text('QUOTATION PARTICULARS', 307, metaY + 8);
      doc.fillColor(darkText).fontSize(8).font('Helvetica');
      doc.text(`Quotation No: ${quotation.quotationNumber}`, 307, metaY + 22);
      doc.text(`Quotation Date: ${new Date(quotation.createdAt).toLocaleDateString('en-IN')}`, 307, metaY + 34);
      doc.text(`Validity Period: ${quotation.validityDays} Days (Valid until ${quotation.validUntil ? new Date(quotation.validUntil).toLocaleDateString('en-IN') : 'N/A'})`, 307, metaY + 46);
      doc.text(`Project Code: ${project.projectCode} (${project.projectName})`, 307, metaY + 58);

      // ==========================================
      // 3. ITEMIZED CONSTRUCTION WORKS TABLE
      // ==========================================
      let tableY = 230;
      doc.rect(36, tableY, 523, 20).fill(primaryColor);
      doc.fillColor('#FFFFFF').fontSize(8).font('Helvetica-Bold');
      doc.text('#', 42, tableY + 6);
      doc.text('Work Category & Item Description', 62, tableY + 6);
      doc.text('Qty', 330, tableY + 6, { width: 45, align: 'right' });
      doc.text('Unit', 380, tableY + 6, { width: 45, align: 'center' });
      doc.text('Rate (₹)', 430, tableY + 6, { width: 55, align: 'right' });
      doc.text('Amount (₹)', 490, tableY + 6, { width: 62, align: 'right' });

      tableY += 20;

      let currentCategory = '';
      quotation.items.forEach((item, idx) => {
        // Page break check
        if (tableY > 680) {
          doc.addPage();
          tableY = 40;
          doc.rect(36, tableY, 523, 18).fill(primaryColor);
          doc.fillColor('#FFFFFF').fontSize(7.5).font('Helvetica-Bold');
          doc.text('#', 42, tableY + 5);
          doc.text('Work Category & Item Description (Continued)', 62, tableY + 5);
          doc.text('Qty', 330, tableY + 5, { width: 45, align: 'right' });
          doc.text('Unit', 380, tableY + 5, { width: 45, align: 'center' });
          doc.text('Rate (₹)', 430, tableY + 5, { width: 55, align: 'right' });
          doc.text('Amount (₹)', 490, tableY + 5, { width: 62, align: 'right' });
          tableY += 18;
        }

        // Subcategory header if changed
        if (item.category && item.category !== currentCategory) {
          currentCategory = item.category;
          doc.rect(36, tableY, 523, 15).fill('#F1F5F9');
          doc.fillColor(primaryColor).fontSize(7.5).font('Helvetica-Bold').text(`• ${currentCategory.toUpperCase()}`, 44, tableY + 4);
          tableY += 15;
        }

        const isAlt = idx % 2 === 1;
        if (isAlt) {
          doc.rect(36, tableY, 523, 18).fill('#FCFDFE');
        }
        doc.rect(36, tableY, 523, 18).stroke('#E2E8F0');

        doc.fillColor(darkText).fontSize(7.5).font('Helvetica');
        doc.text(String(idx + 1), 42, tableY + 5);
        doc.text(item.itemDescription, 62, tableY + 5, { width: 260, height: 14, ellipsis: true });
        doc.text(item.quantity.toLocaleString('en-IN'), 330, tableY + 5, { width: 45, align: 'right' });
        doc.text(item.unit, 380, tableY + 5, { width: 45, align: 'center' });
        doc.text(item.unitRate.toLocaleString('en-IN', { minimumFractionDigits: 2 }), 430, tableY + 5, { width: 55, align: 'right' });
        doc.font('Helvetica-Bold').text(item.totalAmount.toLocaleString('en-IN', { minimumFractionDigits: 2 }), 490, tableY + 5, { width: 62, align: 'right' });

        tableY += 18;
      });

      // ==========================================
      // 4. FINANCIAL SUMMARY BOX
      // ==========================================
      if (tableY > 640) {
        doc.addPage();
        tableY = 40;
      }

      const summaryY = tableY + 8;
      doc.rect(290, summaryY, 269, quotation.isGstApplicable ? 90 : 70).stroke(tableBorder);

      doc.fillColor(darkText).fontSize(8).font('Helvetica');
      doc.text('Subtotal of Items:', 300, summaryY + 8);
      doc.font('Helvetica-Bold').text(`₹${quotation.totalQuotationAmount.toLocaleString('en-IN', { minimumFractionDigits: 2 })}`, 450, summaryY + 8, { width: 100, align: 'right' });

      let currentSumY = summaryY + 20;

      if (quotation.discountAmount > 0) {
        doc.font('Helvetica').fillColor('#DC2626').text(`Commercial Discount (${quotation.discountPercentage > 0 ? `${quotation.discountPercentage}%` : 'Lumpsum'}):`, 300, currentSumY);
        doc.font('Helvetica-Bold').text(`- ₹${quotation.discountAmount.toLocaleString('en-IN', { minimumFractionDigits: 2 })}`, 450, currentSumY, { width: 100, align: 'right' });
        currentSumY += 14;
      }

      if (quotation.isGstApplicable) {
        const taxable = quotation.totalQuotationAmount - quotation.discountAmount;
        doc.font('Helvetica').fillColor(darkText).text(`Taxable Value:`, 300, currentSumY);
        doc.text(`₹${taxable.toLocaleString('en-IN', { minimumFractionDigits: 2 })}`, 450, currentSumY, { width: 100, align: 'right' });
        currentSumY += 14;

        const halfTax = quotation.taxAmount / 2;
        doc.text(`CGST (9.0%):`, 300, currentSumY);
        doc.text(`₹${halfTax.toLocaleString('en-IN', { minimumFractionDigits: 2 })}`, 450, currentSumY, { width: 100, align: 'right' });
        currentSumY += 14;

        doc.text(`SGST (9.0%):`, 300, currentSumY);
        doc.text(`₹${halfTax.toLocaleString('en-IN', { minimumFractionDigits: 2 })}`, 450, currentSumY, { width: 100, align: 'right' });
        currentSumY += 14;
      }

      // Grand Total Highlight
      doc.rect(290, currentSumY, 269, 22).fill(primaryColor);
      doc.fillColor('#FFFFFF').fontSize(9.5).font('Helvetica-Bold');
      doc.text('FINAL QUOTATION TOTAL:', 300, currentSumY + 6);
      doc.text(`₹${quotation.grandTotal.toLocaleString('en-IN', { minimumFractionDigits: 2 })}`, 430, currentSumY + 6, { width: 120, align: 'right' });

      // Amount in words box
      doc.rect(36, summaryY, 245, currentSumY - summaryY + 22).fill(lightBg).stroke(tableBorder);
      doc.fillColor(primaryColor).fontSize(8).font('Helvetica-Bold').text('AMOUNT IN WORDS', 44, summaryY + 8);
      doc.fillColor(darkText).fontSize(8).font('Helvetica-Oblique').text(
        this.numberToIndianWords(quotation.grandTotal),
        44,
        summaryY + 22,
        { width: 228 }
      );

      // ==========================================
      // 5. PAYMENT MILESTONE SCHEDULE
      // ==========================================
      let milestoneY = currentSumY + 30;
      if (milestoneY > 660) {
        doc.addPage();
        milestoneY = 40;
      }

      doc.fillColor(primaryColor).fontSize(8.5).font('Helvetica-Bold').text('APPROVED PAYMENT DISBURSEMENT SCHEDULE', 36, milestoneY);
      milestoneY += 12;

      doc.rect(36, milestoneY, 523, 16).fill('#E2E8F0');
      doc.fillColor(darkText).fontSize(7.5).font('Helvetica-Bold');
      doc.text('Milestone Stage', 42, milestoneY + 4);
      doc.text('Percentage', 380, milestoneY + 4, { width: 60, align: 'center' });
      doc.text('Disbursement Amount (₹)', 450, milestoneY + 4, { width: 100, align: 'right' });
      milestoneY += 16;

      paymentSchedule.forEach((ms, i) => {
        const msAmount = Number(((quotation.grandTotal * ms.percentage) / 100).toFixed(2));
        doc.rect(36, milestoneY, 523, 14).stroke('#E2E8F0');
        doc.fillColor(darkText).fontSize(7).font('Helvetica');
        doc.text(`${i + 1}. ${ms.stageName}`, 42, milestoneY + 3);
        doc.text(`${ms.percentage}%`, 380, milestoneY + 3, { width: 60, align: 'center' });
        doc.font('Helvetica-Bold').text(`₹${msAmount.toLocaleString('en-IN', { minimumFractionDigits: 2 })}`, 450, milestoneY + 3, { width: 100, align: 'right' });
        milestoneY += 14;
      });

      // ==========================================
      // 6. TERMS & SIGNATURES SECTION
      // ==========================================
      let termsY = milestoneY + 12;
      if (termsY > 660) {
        doc.addPage();
        termsY = 40;
      }

      doc.fillColor(primaryColor).fontSize(8).font('Helvetica-Bold').text('TERMS & CONDITIONS', 36, termsY);
      termsY += 10;
      doc.fillColor(darkText).fontSize(6.5).font('Helvetica').text(
        quotation.termsAndConditions || DEFAULT_TERMS_AND_CONDITIONS,
        36,
        termsY,
        { width: 523, lineGap: 1.5 }
      );

      // Signature Block
      let sigY = termsY + 60;
      if (sigY > 740) {
        doc.addPage();
        sigY = 60;
      }

      // Company Signature
      doc.rect(36, sigY, 240, 50).stroke(tableBorder);
      doc.fillColor(mutedText).fontSize(6.5).font('Helvetica').text('For JYOTHI BUILDERS', 44, sigY + 6);
      doc.fillColor(darkText).fontSize(7.5).font('Helvetica-Bold').text('Authorized Signatory', 44, sigY + 36);

      // Client Acceptance
      doc.rect(319, sigY, 240, 50).stroke(tableBorder);
      doc.fillColor(mutedText).fontSize(6.5).font('Helvetica').text('CLIENT ACCEPTANCE & CONFIRMATION', 327, sigY + 6);
      doc.fillColor(darkText).fontSize(7.5).font('Helvetica-Bold').text('Signature & Date of Acceptance', 327, sigY + 36);

      doc.end();
    });
  }
}


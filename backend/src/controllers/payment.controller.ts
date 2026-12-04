import { Request, Response } from 'express';
import { prisma } from '../lib/prisma';
import { AuditService } from '../services/audit.service';
import { selectMainContractQuotation } from '../services/projectFinance';
import { resolveWorkPackageForProject, workPackageFilter } from '../utils/workflowValidation';
import { istDayRange, istYear } from '../utils/businessDate';
import { isUniqueViolation, maxSuffix, nextSequence } from '../services/sequence.service';
import { z } from 'zod';

/** Next client receipt number, e.g. RCP-2026-0007. Year = Indian calendar year; numbers are never reused. */
export async function nextReceiptNumber(now: Date = new Date()): Promise<string> {
  const year = istYear(now);
  const prefix = `RCP-${year}-`;
  const n = await nextSequence(`RCP:${year}`, async () => {
    const rows = await prisma.clientPayment.findMany({ where: { receiptNumber: { startsWith: prefix } }, select: { receiptNumber: true } });
    return maxSuffix(rows.map((r) => r.receiptNumber), prefix) + 1;
  });
  return `${prefix}${String(n).padStart(4, '0')}`;
}

const createPaymentSchema = z.object({
  projectId: z.string().min(1, 'Project ID is required.'),
  // Workspace the collection belongs to: null/omitted = main project, otherwise an Extra Work Package of the SAME project
  workPackageId: z.string().optional().nullable(),
  quotationId: z.string().optional().nullable(),
  amountReceived: z.number().positive('Payment amount must be greater than zero.'),
  paymentDate: z.string().optional(),
  paymentMode: z.enum(['BANK_TRANSFER', 'CHEQUE', 'NEFT', 'RTGS', 'UPI', 'CASH']).default('BANK_TRANSFER'),
  referenceNumber: z.string().optional().nullable(),
  milestoneName: z.string().min(2, 'Milestone name is required (e.g. Foundation Completion).'),
  receiptNumber: z.string().optional(),
  notes: z.string().optional().nullable(),
});

export class PaymentController {
  /**
   * Get all client payments with optional project filtering.
   * Admin: sees all payments.
   * Site Engineer: sees payments only for allocated projects.
   */
  static async getPayments(req: Request, res: Response): Promise<void> {
    try {
      const user = req.user!;
      const { projectId } = req.query;

      const whereClause: any = {};

      if (projectId && typeof projectId === 'string' && projectId !== 'ALL') {
        whereClause.projectId = projectId;
      }
      // Optional workspace scope: ?workPackageId=<id> | MAIN (main project only)
      Object.assign(whereClause, workPackageFilter(req.query.workPackageId));

      const payments = await prisma.clientPayment.findMany({
        where: whereClause,
        include: {
          project: {
            select: {
              id: true,
              projectCode: true,
              projectName: true,
              client: true,
            },
          },
          workPackage: { select: { id: true, packageCode: true, packageName: true } },
          quotation: {
            select: {
              id: true,
              quotationNumber: true,
              grandTotal: true,
            },
          },
          recordedBy: {
            select: {
              id: true,
              fullName: true,
              role: true,
            },
          },
        },
        orderBy: { paymentDate: 'desc' },
      });

      const totalReceived = payments.reduce((sum, p) => sum + p.amountReceived, 0);

      res.status(200).json({
        success: true,
        count: payments.length,
        totalReceived,
        data: payments,
      });
    } catch (error: any) {
      console.error('Error fetching client payments:', error);
      res.status(500).json({
        success: false,
        error: 'InternalServerError',
        message: 'Failed to retrieve client payments.',
      });
    }
  }

  /**
   * Record a new Client Payment Inflow (Strictly Admin).
   * Automatically assigns sequential receipt voucher number if omitted.
   */
  static async createPayment(req: Request, res: Response): Promise<void> {
    try {
      const user = req.user!;
      const validation = createPaymentSchema.safeParse(req.body);

      if (!validation.success) {
        res.status(400).json({
          success: false,
          error: 'BadRequest',
          message: 'Invalid payment inflow payload.',
          details: validation.error.format(),
        });
        return;
      }

      const data = validation.data;

      const project = await prisma.project.findUnique({
        where: { id: data.projectId },
        include: { client: true, quotations: { where: { status: 'ACCEPTED' } } },
      });

      if (!project) {
        res.status(404).json({
          success: false,
          error: 'NotFound',
          message: `Project with ID ${data.projectId} does not exist.`,
        });
        return;
      }

      // Workspace: the package (if any) must belong to this project and be active.
      const wpCheck = await resolveWorkPackageForProject(data.projectId, data.workPackageId);
      if (!wpCheck.ok) {
        res.status(wpCheck.status).json({ success: false, error: 'BadRequest', message: wpCheck.message });
        return;
      }
      const workPackageId = wpCheck.workPackageId;

      // Optional quotation link: it must exist, belong to the SAME project and to the SAME workspace.
      if (data.quotationId) {
        const quotation = await prisma.quotation.findUnique({ where: { id: data.quotationId }, select: { id: true, projectId: true, workPackageId: true, quotationNumber: true } });
        if (!quotation) {
          res.status(404).json({ success: false, error: 'NotFound', message: 'The selected quotation does not exist.' });
          return;
        }
        if (quotation.projectId !== data.projectId) {
          res.status(400).json({ success: false, error: 'BadRequest', message: 'The selected quotation does not belong to this project.' });
          return;
        }
        const quotationIsMain = !quotation.workPackageId && !quotation.quotationNumber.includes('-ADD-');
        if (workPackageId ? quotation.workPackageId !== workPackageId : !quotationIsMain) {
          res.status(400).json({ success: false, error: 'BadRequest', message: 'The selected quotation belongs to a different workspace (main project / Extra Work Package).' });
          return;
        }
      }

      const paymentDate = data.paymentDate ? new Date(data.paymentDate) : new Date();
      if (Number.isNaN(paymentDate.getTime())) {
        res.status(400).json({ success: false, error: 'BadRequest', message: 'Invalid payment date.' });
        return;
      }

      // Duplicate protection: the same amount for the same project on the same INDIAN calendar day with the same
      // bank reference (or, without a reference, the same milestone) is treated as a double entry.
      // This stops a double-click / re-submit from being counted twice in Client Funding.
      const { start: dayStart, end: dayEnd } = istDayRange(paymentDate);
      const reference = data.referenceNumber?.trim() || null;
      const duplicate = await prisma.clientPayment.findFirst({
        where: {
          projectId: data.projectId,
          workPackageId,
          amountReceived: data.amountReceived,
          paymentDate: { gte: dayStart, lt: dayEnd },
          ...(reference
            ? { referenceNumber: reference }
            : { milestoneName: { equals: data.milestoneName.trim(), mode: 'insensitive' as const } }),
        },
      });
      if (duplicate) {
        res.status(409).json({
          success: false,
          error: 'Conflict',
          message: `Duplicate payment detected: receipt ${duplicate.receiptNumber} already records ₹${data.amountReceived.toLocaleString('en-IN')} for this project on the same date${reference ? ` with reference "${reference}"` : ` for milestone "${duplicate.milestoneName}"`}.`,
        });
        return;
      }

      const suppliedReceipt = data.receiptNumber?.trim() || null;
      if (suppliedReceipt && (await prisma.clientPayment.findUnique({ where: { receiptNumber: suppliedReceipt } }))) {
        res.status(409).json({ success: false, error: 'Conflict', message: `Receipt number ${suppliedReceipt} is already in use.` });
        return;
      }

      // Default quotation link follows the workspace: main contract for the main project,
      // the package's newest ACCEPTED quotation for an Extra Work Package (never cross-linked).
      const quotationId =
        data.quotationId ||
        (workPackageId
          ? project.quotations
              .filter((q) => q.workPackageId === workPackageId)
              .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0]?.id || null
          : selectMainContractQuotation(project.quotations)?.id || null);
      let payment;
      let receiptNumber = suppliedReceipt || '';
      // Auto numbers come from a monotonic counter (never reused, even after a payment is reversed). The loop only
      // exists to skip a number that a manually typed receipt number may already occupy.
      for (let attempt = 0; attempt < 5 && !payment; attempt++) {
        if (!suppliedReceipt) receiptNumber = await nextReceiptNumber();
        try {
          payment = await prisma.clientPayment.create({
            data: {
              projectId: data.projectId,
              workPackageId,
              quotationId,
              paymentDate,
              amountReceived: data.amountReceived,
              paymentMode: data.paymentMode,
              referenceNumber: reference,
              milestoneName: data.milestoneName.trim(),
              receiptNumber,
              recordedById: user.id,
              notes: data.notes || null,
            },
            include: {
              project: { select: { id: true, projectCode: true, projectName: true, client: true } },
              workPackage: { select: { id: true, packageCode: true, packageName: true } },
              recordedBy: { select: { id: true, fullName: true } },
            },
          });
        } catch (err) {
          if (!isUniqueViolation(err, 'receiptNumber')) throw err;
          if (suppliedReceipt) {
            res.status(409).json({ success: false, error: 'Conflict', message: `Receipt number ${suppliedReceipt} is already in use.` });
            return;
          }
        }
      }
      if (!payment) {
        res.status(503).json({ success: false, error: 'ServiceUnavailable', message: 'Could not allocate a receipt number. Please try again.' });
        return;
      }

      await AuditService.record({
        action: 'PAYMENT_RECORD',
        entityType: 'PAYMENT',
        entityId: payment.id,
        userId: user.id,
        userEmail: user.email,
        userRole: user.role,
        details: `Recorded client remittance receipt ${receiptNumber} of ₹${data.amountReceived} for milestone "${data.milestoneName}" on project "${project.projectName}"${
          payment.workPackage ? ` — Extra Work Package "${payment.workPackage.packageName}"` : ' — main project'
        }.`,
      });

      res.status(201).json({
        success: true,
        message: `Client payment voucher ${receiptNumber} successfully recorded.`,
        data: payment,
      });
    } catch (error: any) {
      console.error('[PaymentController.createPayment]', error instanceof Error ? error.message : 'unknown error');
      res.status(500).json({
        success: false,
        error: 'InternalServerError',
        message: 'Failed to record the client payment. Please try again; if it keeps failing contact support.',
      });
    }
  }

  /**
   * Delete / Reverse a client payment voucher (Admin only with audit reason).
   */
  static async deletePayment(req: Request, res: Response): Promise<void> {
    try {
      const user = req.user!;
      const { id } = req.params;
      const reasonParsed = z.string().trim().min(1).max(500).safeParse((req.body || {}).reason);
      if (!reasonParsed.success) {
        res.status(400).json({ success: false, error: 'BadRequest', message: 'A reason is required to reverse a payment (max 500 characters).' });
        return;
      }
      const reason = reasonParsed.data;

      const payment = await prisma.clientPayment.findUnique({
        where: { id },
        include: { project: true },
      });

      if (!payment) {
        res.status(404).json({ success: false, error: 'Payment record not found.' });
        return;
      }

      // The reversal and its audit entry (with the full voucher snapshot and the reason) succeed or fail together.
      await prisma.$transaction([
        prisma.clientPayment.delete({ where: { id } }),
        prisma.auditLog.create({
          data: {
            action: 'PAYMENT_REVERSE',
            entityType: 'PAYMENT',
            entityId: id,
            userId: user.id,
            userEmail: user.email,
            userRole: user.role,
            reason,
            previousValues: JSON.stringify({
              receiptNumber: payment.receiptNumber,
              amountReceived: payment.amountReceived,
              paymentDate: payment.paymentDate,
              paymentMode: payment.paymentMode,
              referenceNumber: payment.referenceNumber,
              milestoneName: payment.milestoneName,
              projectId: payment.projectId,
              workPackageId: payment.workPackageId,
            }),
            details: `Reversed payment voucher ${payment.receiptNumber} of ₹${payment.amountReceived} for project "${payment.project.projectName}". Reason: ${reason}`,
          },
        }),
      ]);

      res.status(200).json({
        success: true,
        message: `Payment voucher ${payment.receiptNumber} reversed successfully.`,
      });
    } catch (error: any) {
      console.error('Error reversing client payment:', error);
      res.status(500).json({
        success: false,
        error: 'InternalServerError',
        message: 'Failed to reverse payment record.',
      });
    }
  }
}


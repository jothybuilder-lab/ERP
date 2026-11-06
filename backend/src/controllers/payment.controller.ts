import { Request, Response } from 'express';
import { prisma } from '../lib/prisma';
import { AuditService } from '../services/audit.service';
import { z } from 'zod';

const createPaymentSchema = z.object({
  projectId: z.string().min(1, 'Project ID is required.'),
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

      if (user.role === 'SITE_ENGINEER') {
        whereClause.project = {
          assignments: {
            some: { userId: user.id },
          },
        };
      }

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
        include: { client: true, quotations: { where: { status: 'ACCEPTED' }, take: 1 } },
      });

      if (!project) {
        res.status(404).json({
          success: false,
          error: 'NotFound',
          message: `Project with ID ${data.projectId} does not exist.`,
        });
        return;
      }

      // Generate receipt number if not provided: RCP-YYYY-XXXX
      let receiptNumber = data.receiptNumber?.trim();
      if (!receiptNumber) {
        const currentYear = new Date().getFullYear();
        const count = await prisma.clientPayment.count();
        receiptNumber = `RCP-${currentYear}-${(count + 1).toString().padStart(4, '0')}`;
      }

      // Check unique receipt number
      const existingReceipt = await prisma.clientPayment.findUnique({
        where: { receiptNumber },
      });

      if (existingReceipt) {
        receiptNumber = `${receiptNumber}-${Date.now().toString().slice(-4)}`;
      }

      const paymentDate = data.paymentDate ? new Date(data.paymentDate) : new Date();

      const payment = await prisma.clientPayment.create({
        data: {
          projectId: data.projectId,
          quotationId: data.quotationId || project.quotations[0]?.id || null,
          paymentDate,
          amountReceived: data.amountReceived,
          paymentMode: data.paymentMode,
          referenceNumber: data.referenceNumber || null,
          milestoneName: data.milestoneName,
          receiptNumber,
          recordedById: user.id,
          notes: data.notes || null,
        },
        include: {
          project: {
            select: { id: true, projectCode: true, projectName: true, client: true },
          },
          recordedBy: {
            select: { id: true, fullName: true },
          },
        },
      });

      await AuditService.record({
        action: 'PAYMENT_RECORD',
        entityType: 'PAYMENT',
        entityId: payment.id,
        userId: user.id,
        userEmail: user.email,
        userRole: user.role,
        details: `Recorded client remittance receipt ${receiptNumber} of ₹${data.amountReceived} for milestone "${data.milestoneName}" on project "${project.projectName}".`,
      });

      res.status(201).json({
        success: true,
        message: `Client payment voucher ${receiptNumber} successfully recorded.`,
        data: payment,
      });
    } catch (error: any) {
      console.error('Error recording client payment:', error);
      res.status(500).json({
        success: false,
        error: 'InternalServerError',
        message: error.message || 'Failed to record client payment.',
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
      const { reason } = req.body;

      const payment = await prisma.clientPayment.findUnique({
        where: { id },
        include: { project: true },
      });

      if (!payment) {
        res.status(404).json({ success: false, error: 'Payment record not found.' });
        return;
      }

      await prisma.clientPayment.delete({ where: { id } });

      await AuditService.record({
        action: 'PAYMENT_REVERSE',
        entityType: 'PAYMENT',
        entityId: id,
        userId: user.id,
        userEmail: user.email,
        userRole: user.role,
        details: `Reversed payment voucher ${payment.receiptNumber} of ₹${payment.amountReceived} for project "${payment.project.projectName}". Reason: ${reason || 'Administrative reversal'}`,
      });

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


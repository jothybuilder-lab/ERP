import { Request, Response } from 'express';
import { prisma } from '../lib/prisma';
import { AuditService } from '../services/audit.service';
import { displayExpenseCategory } from '../services/projectFinance';
import { requireRejectionReason, resolveWorkPackageForProject, workPackageFilter } from '../utils/workflowValidation';
import { parseMarkPaidRequest, stateConflict } from '../utils/paymentWorkflow';
import { checkProjectAccess } from '../middleware/projectAuth';
import { z } from 'zod';

const EXPENSE_CATEGORIES = [
  'TRANSPORT',
  'FUEL',
  'FOOD',
  'MISCELLANEOUS',
  'MATERIAL',
  'LABOUR',
  'EQUIPMENT',
  'UTILITIES',
  'TILES',
  'OTHER',
] as const;

const createExpenseSchema = z.object({
  projectId: z.string().min(1),
  workPackageId: z.string().nullable().optional(),
  submissionFrequency: z.enum(['DAILY', 'WEEKLY']).optional().default('DAILY'),
  frequency: z.enum(['DAILY', 'WEEKLY']).optional(),
  reportingPeriodStartDate: z.string().nullable().optional(),
  reportingPeriodEndDate: z.string().nullable().optional(),
  category: z.enum(EXPENSE_CATEGORIES),
  customCategory: z.string().max(100, 'Custom category must be 100 characters or fewer.').nullable().optional(),
  expenseDate: z.string(),
  amount: z.coerce.number().positive('Expense amount must be greater than zero.'),
  paymentMode: z.enum(['CASH', 'UPI', 'BANK_TRANSFER', 'CHEQUE']).default('CASH'),
  paidToVendor: z.string().min(1, 'Vendor or recipient name is required.'),
  description: z.string().min(1, 'Detailed description is required.'),
  invoiceNumber: z.string().nullable().optional(),
  billNumber: z.string().nullable().optional(),
}).superRefine((data, ctx) => {
  if (data.category === 'OTHER' && !(data.customCategory || '').trim()) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['customCategory'],
      message: 'Please enter a custom category name when "Other" is selected.',
    });
  }
});

const updateExpenseSchema = z.object({
  amount: z.coerce.number().positive().optional(),
  category: z.enum(EXPENSE_CATEGORIES).optional(),
  customCategory: z.string().max(100).nullable().optional(),
  description: z.string().min(1).optional(),
  paidToVendor: z.string().min(1).optional(),
  paymentMode: z.enum(['CASH', 'UPI', 'BANK_TRANSFER', 'CHEQUE']).optional(),
  invoiceNumber: z.string().nullable().optional(),
  reason: z.string().optional(), // Required for Admin post-approval edits
});

/** Normalises the custom category: kept only for OTHER, trimmed, never an empty string. */
function normaliseCustomCategory(category: string, customCategory?: string | null): string | null {
  if (category !== 'OTHER') return null;
  const v = (customCategory || '').trim();
  return v || null;
}

/** Adds a user-facing `displayCategory` (custom name when supplied) to an expense row. */
function withDisplayCategory<T extends { category: string; customCategory?: string | null }>(e: T) {
  return { ...e, displayCategory: displayExpenseCategory(e.category, e.customCategory) };
}

export class ExpenseController {
  /**
   * Get all expenses
   * Supports filtering by: projectId, status, frequency (DAILY / WEEKLY), paymentStatus
   * Returns queue indicators: countDailyPending, countWeeklyPending, countApproved, countUnpaid
   */
  static async getExpenses(req: Request, res: Response): Promise<void> {
    try {
      const user = req.user!;
      const { projectId, status, frequency, paymentStatus } = req.query;

      let whereClause: any = {};

      if (projectId && typeof projectId === 'string') {
        whereClause.projectId = projectId;
      }

      if (status && typeof status === 'string') {
        whereClause.status = status;
      }

      if (frequency && typeof frequency === 'string') {
        whereClause.submissionFrequency = frequency.toUpperCase();
      }

      if (paymentStatus && typeof paymentStatus === 'string') {
        whereClause.paymentStatus = paymentStatus.toUpperCase();
      }

      const { submittedById } = req.query;
      if (submittedById && typeof submittedById === 'string') {
        whereClause.submittedById = submittedById;
      }

      // Optional Extra Package scope: ?workPackageId=<id> | ORIGINAL
      Object.assign(whereClause, workPackageFilter(req.query.workPackageId));

      const [expenses, dailyPending, weeklyPending, totalApproved, totalUnpaid] = await Promise.all([
        prisma.expense.findMany({
          where: whereClause,
          include: {
            project: { select: { id: true, projectCode: true, projectName: true } },
            workPackage: { select: { id: true, packageCode: true, packageName: true } },
            submittedBy: { select: { id: true, fullName: true, role: true } },
            reviewedBy: { select: { id: true, fullName: true } },
            paymentVerifiedBy: { select: { id: true, fullName: true } },
            history: {
              orderBy: { createdAt: 'desc' },
              take: 5,
            },
          },
          orderBy: { expenseDate: 'desc' },
        }),
        // Queue counter: Daily pending
        prisma.expense.count({
          where: {
            status: 'PENDING',
            submissionFrequency: 'DAILY',
            ...(whereClause.projectId && { projectId: whereClause.projectId }),
          },
        }),
        // Queue counter: Weekly pending
        prisma.expense.count({
          where: {
            status: 'PENDING',
            submissionFrequency: 'WEEKLY',
            ...(whereClause.projectId && { projectId: whereClause.projectId }),
          },
        }),
        // Approved count
        prisma.expense.count({
          where: {
            status: 'APPROVED',
            ...(whereClause.projectId && { projectId: whereClause.projectId }),
          },
        }),
        // Unpaid count
        prisma.expense.count({
          where: {
            status: 'APPROVED',
            paymentStatus: 'UNPAID',
            ...(whereClause.projectId && { projectId: whereClause.projectId }),
          },
        }),
      ]);

      res.status(200).json({
        success: true,
        count: expenses.length,
        indicators: {
          countDailyPending: dailyPending,
          countWeeklyPending: weeklyPending,
          countTotalPending: dailyPending + weeklyPending,
          countApproved: totalApproved,
          countApprovedUnpaid: totalUnpaid,
        },
        data: expenses.map((e) => ({
          ...withDisplayCategory(e),
          approvalStatus: e.status,
        })),
      });
    } catch (error) {
      res.status(500).json({
        success: false,
        error: 'InternalServerError',
        message: 'Failed to retrieve expenses.',
      });
    }
  }

  /**
   * Submit Expense (Admin or Site Engineer)
   * Prevents duplicates on same project, date/period, category, amount, and vendor/invoice.
   */
  static async submitExpense(req: Request, res: Response): Promise<void> {
    try {
      const user = req.user!;
      const normalizedPayload = {
        ...req.body,
        invoiceNumber: req.body.invoiceNumber || req.body.billNumber || null,
        billNumber: req.body.billNumber || req.body.invoiceNumber || null,
      };
      const validation = createExpenseSchema.safeParse(normalizedPayload);

      if (!validation.success) {
        res.status(400).json({
          success: false,
          error: 'BadRequest',
          message: 'Invalid expense payload.',
          details: validation.error.format(),
        });
        return;
      }

      const data = validation.data;

      // Verify project exists in database
      const project = await prisma.project.findUnique({
        where: { id: data.projectId },
        select: { id: true, projectName: true, status: true },
      });

      if (!project) {
        res.status(404).json({
          success: false,
          error: 'NotFound',
          message: 'Referenced construction project does not exist.',
        });
        return;
      }

      const wpCheck = await resolveWorkPackageForProject(data.projectId, data.workPackageId);
      if (!wpCheck.ok) {
        res.status(wpCheck.status).json({ success: false, error: 'BadRequest', message: wpCheck.message });
        return;
      }

      const targetExpenseDate = new Date(data.expenseDate);
      const effectiveFrequency = data.frequency || data.submissionFrequency || 'DAILY';
      const effectiveInvoice = data.invoiceNumber || data.billNumber || null;
      const customCategory = normaliseCustomCategory(data.category, data.customCategory);

      // Duplicate handling.
      //  * HARD block only on a reliable identifier: the same invoice/bill number from the same vendor on the
      //    same project (rejected entries do not count). Two genuine purchases that merely share amount, category,
      //    vendor and date are legitimate and are allowed.
      //  * Without an invoice number there is no reliable identifier, so a look-alike only produces a warning.
      // The check + insert run in one transaction guarded by an advisory lock on the invoice identity, so two
      // concurrent submissions of the same invoice cannot both succeed.
      const vendorKey = data.paidToVendor.trim();
      const submitted = await prisma.$transaction(async (tx) => {
        if (effectiveInvoice) {
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`expense-invoice|${data.projectId}|${vendorKey.toLowerCase()}|${effectiveInvoice.trim().toLowerCase()}`}, 0))`;
          const duplicateInvoice = await tx.expense.findFirst({
            where: {
              projectId: data.projectId,
              status: { not: 'REJECTED' },
              invoiceNumber: { equals: effectiveInvoice.trim(), mode: 'insensitive' },
              paidToVendor: { equals: vendorKey, mode: 'insensitive' },
            },
            select: { id: true, status: true, amount: true, expenseDate: true },
          });
          if (duplicateInvoice) return { duplicateInvoice, created: null, lookAlike: null };
        }

        const lookAlike = effectiveInvoice
          ? null
          : await tx.expense.findFirst({
              where: {
                projectId: data.projectId,
                amount: data.amount,
                category: data.category,
                expenseDate: targetExpenseDate,
                status: { not: 'REJECTED' },
                paidToVendor: { equals: vendorKey, mode: 'insensitive' },
              },
              select: { id: true, status: true },
            });

        const created = await tx.expense.create({
        data: {
          projectId: data.projectId,
          workPackageId: wpCheck.workPackageId,
          submittedById: user.id,
          submissionFrequency: effectiveFrequency,
          reportingPeriodStartDate: data.reportingPeriodStartDate
            ? new Date(data.reportingPeriodStartDate)
            : null,
          reportingPeriodEndDate: data.reportingPeriodEndDate
            ? new Date(data.reportingPeriodEndDate)
            : null,
          category: data.category,
          customCategory,
          expenseDate: targetExpenseDate,
          amount: data.amount,
          paymentMode: data.paymentMode,
          paidToVendor: data.paidToVendor,
          description: data.description,
          invoiceNumber: effectiveInvoice,
          submissionStatus: 'SUBMITTED',
          status: 'PENDING',
          paymentStatus: 'UNPAID', // Separate from approval
          history: {
            create: {
              action: 'SUBMITTED',
              changedById: user.id,
              changedByName: user.fullName,
              changedByRole: user.role,
              remarks: `Submitted ${effectiveFrequency} expense entry.`,
              newValues: JSON.stringify({
                amount: data.amount,
                category: data.category,
                customCategory,
                vendor: data.paidToVendor,
              }),
            },
          },
        },
        include: {
          history: true,
        },
      });
        return { duplicateInvoice: null, created, lookAlike };
      });

      if (submitted.duplicateInvoice || !submitted.created) {
        const d = submitted.duplicateInvoice!;
        res.status(409).json({
          success: false,
          error: 'Conflict',
          message: `Duplicate invoice: invoice "${effectiveInvoice}" from "${data.paidToVendor}" is already recorded for this project (₹${d.amount}, Status: ${d.status}). Check the existing entry, or use a different invoice number if this is a separate bill.`,
        });
        return;
      }
      const { created: expense, lookAlike } = submitted;
      const warnings: string[] = lookAlike
        ? [`A similar expense (same vendor, category, amount and date, status ${lookAlike.status}) already exists for this project. Saved as a separate entry - please confirm it is not a double entry.`]
        : [];

      await AuditService.record({
        action: 'EXPENSE_SUBMIT',
        entityType: 'EXPENSE',
        entityId: expense.id,
        userId: user.id,
        userEmail: user.email,
        userRole: user.role,
        details: `${effectiveFrequency} expense of ₹${data.amount} for "${data.paidToVendor}" (${displayExpenseCategory(data.category, customCategory)}) submitted by ${user.fullName}.`,
      });

      res.status(201).json({
        success: true,
        message: 'Expense submitted successfully and queued for Admin review.',
        data: withDisplayCategory(expense),
        ...(warnings.length ? { warnings } : {}),
      });
    } catch (error) {
      res.status(500).json({
        success: false,
        error: 'InternalServerError',
        message: 'Failed to submit expense.',
      });
    }
  }

  /**
   * Edit Expense
   * - Site Engineer: Can edit only before approval (`status === 'PENDING'`). Cannot edit after approval.
   * - Admin: Can edit anytime (pre or post approval) with audit tracking and reason.
   */
  static async updateExpense(req: Request, res: Response): Promise<void> {
    try {
      const user = req.user!;
      const { expenseId } = req.params;

      const existing = await prisma.expense.findUnique({
        where: { id: expenseId },
      });

      if (!existing) {
        res.status(404).json({ success: false, error: 'Expense not found.' });
        return;
      }

      // Security rule: Engineer cannot edit approved expenses
      if (existing.status === 'APPROVED' && user.role !== 'ADMIN') {
        res.status(403).json({
          success: false,
          error: 'Forbidden',
          message: 'Approved expenses are locked and cannot be edited by Site Engineers.',
        });
        return;
      }

      // Site Engineer can only edit their own submissions
      if (user.role === 'SITE_ENGINEER' && existing.submittedById !== user.id) {
        res.status(403).json({
          success: false,
          error: 'Forbidden',
          message: 'You can only edit expenses submitted by yourself.',
        });
        return;
      }

      const validation = updateExpenseSchema.safeParse(req.body);
      if (!validation.success) {
        res.status(400).json({
          success: false,
          error: 'BadRequest',
          details: validation.error.format(),
        });
        return;
      }

      const data = validation.data;

      // The amount is locked once payment is confirmed: it must always equal the amount recorded as paid.
      if (existing.paymentStatus === 'PAID' && data.amount !== undefined && data.amount !== existing.amount) {
        res.status(409).json({
          success: false,
          error: 'InvalidStateTransition',
          message: 'The amount of a paid expense cannot be changed. Payment details are locked once confirmed.',
        });
        return;
      }
      const isPostApprovalAdminEdit = existing.status === 'APPROVED' && user.role === 'ADMIN';

      // Custom category must stay consistent with the (possibly changed) category
      const nextCategory = data.category || existing.category;
      const categoryTouched = data.category !== undefined || data.customCategory !== undefined;
      const nextCustomCategory = normaliseCustomCategory(
        nextCategory,
        data.customCategory !== undefined ? data.customCategory : existing.customCategory
      );
      if (categoryTouched && nextCategory === 'OTHER' && !nextCustomCategory) {
        res.status(400).json({
          success: false,
          error: 'BadRequest',
          message: 'Please enter a custom category name when "Other" is selected.',
        });
        return;
      }

      const previousValues = {
        amount: existing.amount,
        category: existing.category,
        customCategory: existing.customCategory,
        description: existing.description,
        paidToVendor: existing.paidToVendor,
      };

      const updated = await prisma.expense.update({
        where: { id: expenseId },
        data: {
          ...(data.amount && { amount: data.amount }),
          ...(data.category && { category: data.category }),
          ...(categoryTouched && { customCategory: nextCustomCategory }),
          ...(data.description && { description: data.description }),
          ...(data.paidToVendor && { paidToVendor: data.paidToVendor }),
          ...(data.paymentMode && { paymentMode: data.paymentMode }),
          ...(data.invoiceNumber !== undefined && { invoiceNumber: data.invoiceNumber }),
          history: {
            create: {
              action: isPostApprovalAdminEdit ? 'EDITED_POST_APPROVAL' : 'EDITED_PRE_APPROVAL',
              changedById: user.id,
              changedByName: user.fullName,
              changedByRole: user.role,
              previousValues: JSON.stringify(previousValues),
              newValues: JSON.stringify(data),
              remarks: data.reason || (isPostApprovalAdminEdit ? 'Admin post-approval revision' : 'Pre-approval revision'),
            },
          },
        },
        include: {
          history: { orderBy: { createdAt: 'desc' } },
        },
      });

      await AuditService.record({
        action: isPostApprovalAdminEdit ? 'EXPENSE_POST_APPROVAL_EDIT' : 'EXPENSE_EDIT',
        entityType: 'EXPENSE',
        entityId: expenseId,
        userId: user.id,
        userEmail: user.email,
        userRole: user.role,
        details: `Expense ${expenseId} edited by ${user.role} ${user.fullName}. ${data.reason ? `Reason: ${data.reason}` : ''}`,
        previousValues,
        newValues: data,
      });

      res.status(200).json({
        success: true,
        message: 'Expense updated successfully.',
        data: withDisplayCategory(updated),
      });
    } catch (error) {
      res.status(500).json({
        success: false,
        error: 'InternalServerError',
        message: 'Failed to update expense.',
      });
    }
  }

  /**
   * Approve Expense (Strictly Admin)
   * Engineer CANNOT approve their own submissions.
   * Separate from payment confirmation: does NOT automatically mark as paid.
   */
  static async approveExpense(req: Request, res: Response): Promise<void> {
    try {
      const user = req.user!;
      const { expenseId } = req.params;

      const expense = await prisma.expense.findUnique({
        where: { id: expenseId },
      });

      if (!expense) {
        res.status(404).json({ success: false, error: 'Expense not found.' });
        return;
      }

      // Check: Site Engineer cannot approve their own submissions
      if (user.role !== 'ADMIN') {
        res.status(403).json({
          success: false,
          error: 'Forbidden',
          message: 'Only Administrators can approve expense submissions.',
        });
        return;
      }

      // Strict transition: only a PENDING expense can be approved. Approving never touches payment fields,
      // and a repeated / concurrent request cannot create a second approval history row.
      if (expense.status !== 'PENDING') {
        stateConflict(
          res,
          expense.status === 'APPROVED'
            ? `This expense is already approved${expense.paymentStatus === 'PAID' ? ' and paid' : ''}. No change was made.`
            : 'A rejected expense cannot be approved. Ask the Site Engineer to submit a corrected entry.'
        );
        return;
      }

      const updated = await prisma.$transaction(async (tx) => {
        const moved = await tx.expense.updateMany({
          where: { id: expenseId, status: 'PENDING' },
          data: {
            status: 'APPROVED',
            reviewedById: user.id,
            reviewedAt: new Date(),
            rejectionReason: null,
          },
        });
        if (moved.count === 0) return null; // lost a race with another request
        await tx.expenseHistory.create({
          data: {
            expenseId,
            action: 'APPROVED',
            changedById: user.id,
            changedByName: user.fullName,
            changedByRole: user.role,
            remarks: 'Approved by Administrator. Payment is confirmed separately once the amount is actually paid.',
          },
        });
        return tx.expense.findUnique({ where: { id: expenseId }, include: { history: { orderBy: { createdAt: 'desc' } } } });
      });

      if (!updated) {
        stateConflict(res, 'This expense was already actioned by another request. No change was made.');
        return;
      }

      await AuditService.record({
        action: 'EXPENSE_APPROVE',
        entityType: 'EXPENSE',
        entityId: expenseId,
        userId: user.id,
        userEmail: user.email,
        userRole: user.role,
        details: `Expense of ₹${expense.amount} for "${expense.description}" approved by Admin ${user.fullName}.`,
      });

      res.status(200).json({
        success: true,
        message: 'Expense approved. Payment status is unchanged; confirm payment separately once it is paid.',
        data: updated,
      });
    } catch (error) {
      res.status(500).json({
        success: false,
        error: 'InternalServerError',
        message: 'Failed to approve expense.',
      });
    }
  }

  /**
   * Reject Expense (Strictly Admin)
   */
  static async rejectExpense(req: Request, res: Response): Promise<void> {
    try {
      const user = req.user!;
      const { expenseId } = req.params;

      // Mandatory, non-whitespace rejection reason (accepts `rejectionReason` or `reason`)
      const reason = requireRejectionReason(req.body, res);
      if (reason === null) return;

      const expense = await prisma.expense.findUnique({
        where: { id: expenseId },
      });

      if (!expense) {
        res.status(404).json({ success: false, error: 'Expense not found.' });
        return;
      }

      if (user.role !== 'ADMIN') {
        res.status(403).json({
          success: false,
          error: 'Forbidden',
          message: 'Only Administrators can reject expense submissions.',
        });
        return;
      }

      // Strict transition: only a PENDING expense can be rejected. Approved or paid expenses are locked
      // (a PAID expense can never become REJECTED + PAID).
      if (expense.status !== 'PENDING') {
        stateConflict(
          res,
          expense.paymentStatus === 'PAID'
            ? 'This expense has already been paid and cannot be rejected.'
            : expense.status === 'APPROVED'
            ? 'This expense is already approved and can no longer be rejected.'
            : 'This expense is already rejected. No change was made.'
        );
        return;
      }

      const updated = await prisma.$transaction(async (tx) => {
        const moved = await tx.expense.updateMany({
          where: { id: expenseId, status: 'PENDING', paymentStatus: { not: 'PAID' } },
          data: {
            status: 'REJECTED',
            reviewedById: user.id,
            reviewedAt: new Date(),
            rejectionReason: reason,
          },
        });
        if (moved.count === 0) return null;
        await tx.expenseHistory.create({
          data: {
            expenseId,
            action: 'REJECTED',
            changedById: user.id,
            changedByName: user.fullName,
            changedByRole: user.role,
            remarks: `Rejected by Admin: "${reason}"`,
          },
        });
        return tx.expense.findUnique({ where: { id: expenseId }, include: { history: { orderBy: { createdAt: 'desc' } } } });
      });

      if (!updated) {
        stateConflict(res, 'This expense was already actioned by another request. No change was made.');
        return;
      }

      await AuditService.record({
        action: 'EXPENSE_REJECT',
        entityType: 'EXPENSE',
        entityId: expenseId,
        userId: user.id,
        userEmail: user.email,
        userRole: user.role,
        details: `Expense of ₹${expense.amount} rejected by Admin ${user.fullName}. Reason: ${reason}`,
      });

      res.status(200).json({
        success: true,
        message: 'Expense rejected.',
        data: updated,
      });
    } catch (error) {
      res.status(500).json({
        success: false,
        error: 'InternalServerError',
        message: 'Failed to reject expense.',
      });
    }
  }

  /**
   * Update Expense Status (Unified endpoint for status changes: APPROVED or REJECTED)
   */
  static async updateExpenseStatus(req: Request, res: Response): Promise<void> {
    const { status } = req.body;
    if (status === 'APPROVED') {
      return ExpenseController.approveExpense(req, res);
    } else if (status === 'REJECTED') {
      return ExpenseController.rejectExpense(req, res);
    } else {
      res.status(400).json({
        success: false,
        error: 'BadRequest',
        message: 'Invalid status. Status must be either APPROVED or REJECTED.',
      });
    }
  }

  /**
   * Payment Confirmation ("Mark as Paid") — Strictly Admin, independent of approval.
   * Only an APPROVED + UNPAID expense can be marked PAID, exactly once. Approval fields are never modified.
   */
  static async verifyPayment(req: Request, res: Response): Promise<void> {
    try {
      const user = req.user!;
      const { expenseId } = req.params;

      if (user.role !== 'ADMIN') {
        res.status(403).json({ success: false, error: 'Forbidden', message: 'Only Administrators can confirm payments.' });
        return;
      }

      const expense = await prisma.expense.findUnique({ where: { id: expenseId } });
      if (!expense) {
        res.status(404).json({ success: false, error: 'Expense not found.' });
        return;
      }

      if (expense.paymentStatus === 'PAID') {
        stateConflict(res, 'Payment for this expense has already been confirmed. It cannot be marked as paid again.');
        return;
      }
      if (expense.status !== 'APPROVED') {
        res.status(400).json({
          success: false,
          error: 'BadRequest',
          message:
            expense.status === 'REJECTED'
              ? 'Expense must be approved by Admin before payment confirmation can be posted. A rejected expense cannot be marked as paid.'
              : 'Expense must be approved by Admin before payment confirmation can be posted.',
        });
        return;
      }

      const payment = parseMarkPaidRequest(req.body, expense.amount, res);
      if (!payment) return;

      const now = new Date();
      const updated = await prisma.$transaction(async (tx) => {
        // Compare-and-set: succeeds for exactly one of any number of concurrent / repeated requests.
        const moved = await tx.expense.updateMany({
          where: { id: expenseId, status: 'APPROVED', paymentStatus: 'UNPAID' },
          data: {
            paymentStatus: 'PAID',
            paymentVerified: true,
            paymentVerifiedById: user.id,
            paymentVerifiedAt: now,
            paidAmount: payment.amountPaid,
            paymentDate: payment.paymentDate,
            paymentMethod: payment.paymentMethod,
            paymentReference: payment.referenceNumber,
            paymentRemarks: payment.remarks,
          },
        });
        if (moved.count === 0) return null;
        await tx.expenseHistory.create({
          data: {
            expenseId,
            action: 'PAYMENT_VERIFIED',
            changedById: user.id,
            changedByName: user.fullName,
            changedByRole: user.role,
            newValues: JSON.stringify({
              paymentStatus: 'PAID',
              amountPaid: payment.amountPaid,
              paymentDate: payment.paymentDate.toISOString(),
              paymentMethod: payment.paymentMethod,
              referenceNumber: payment.referenceNumber,
            }),
            remarks: payment.remarks
              ? `Payment confirmed by Admin: ${payment.remarks}`
              : 'Payment confirmed by Admin as actually paid.',
          },
        });
        return tx.expense.findUnique({ where: { id: expenseId }, include: { history: { orderBy: { createdAt: 'desc' } } } });
      });

      if (!updated) {
        stateConflict(res, 'Payment for this expense was already confirmed by another request. No change was made.');
        return;
      }

      await AuditService.record({
        action: 'PAYMENT_VERIFIED',
        entityType: 'EXPENSE',
        entityId: expenseId,
        userId: user.id,
        userEmail: user.email,
        userRole: user.role,
        details: `Payment of ₹${payment.amountPaid} (${payment.paymentMethod}${payment.referenceNumber ? `, ref ${payment.referenceNumber}` : ''}) confirmed as paid by Admin ${user.fullName}.`,
      });

      res.status(200).json({
        success: true,
        message: 'Payment confirmed. The expense is now marked as PAID.',
        data: updated,
      });
    } catch (error) {
      console.error('[ExpenseController.verifyPayment]', error);
      res.status(500).json({
        success: false,
        error: 'InternalServerError',
        message: 'Failed to confirm payment.',
      });
    }
  }

  /**
   * Get Full Lifecycle History of an Expense
   */
  static async getExpenseHistory(req: Request, res: Response): Promise<void> {
    try {
      const { expenseId } = req.params;

      // The history is only visible to someone who may access the expense's project (and 404s for unknown ids).
      const owner = await prisma.expense.findUnique({ where: { id: expenseId }, select: { projectId: true } });
      if (!owner || (await checkProjectAccess(req.user!, owner.projectId)) !== 'ALLOWED') {
        res.status(404).json({ success: false, error: 'NotFound', message: 'Expense entry not found.' });
        return;
      }

      const history = await prisma.expenseHistory.findMany({
        where: { expenseId },
        orderBy: { createdAt: 'desc' },
      });

      // `data` keeps the full chronological log (backwards compatible); the two views are independent.
      const PAYMENT_ACTIONS = ['PAYMENT_VERIFIED'];
      res.status(200).json({
        success: true,
        count: history.length,
        data: history,
        approvalHistory: history.filter((h) => !PAYMENT_ACTIONS.includes(h.action)),
        paymentHistory: history.filter((h) => PAYMENT_ACTIONS.includes(h.action)),
      });
    } catch (error) {
      res.status(500).json({
        success: false,
        error: 'InternalServerError',
        message: 'Failed to retrieve expense history.',
      });
    }
  }

  /**
   * Delete Expense Record
   * - Admin: Can delete any expense record (PENDING, APPROVED, REJECTED)
   * - Site Engineer: Can ONLY delete entries that are not approved by Admin (PENDING, REJECTED)
   */
  static async deleteExpense(req: Request, res: Response): Promise<void> {
    try {
      const user = req.user!;
      const { expenseId } = req.params;

      const expense = await prisma.expense.findUnique({
        where: { id: expenseId },
        include: {
          project: { select: { id: true, projectName: true, projectCode: true } },
        },
      });

      if (!expense) {
        res.status(404).json({
          success: false,
          error: 'NotFound',
          message: 'Expense entry not found.',
        });
        return;
      }

      // Authorization check: Site Engineer cannot delete approved records
      if (user.role !== 'ADMIN') {
        if (expense.status === 'APPROVED') {
          res.status(403).json({
            success: false,
            error: 'Forbidden',
            message: 'Access denied: Approved expenses are locked and cannot be deleted by Site Engineers. Contact Administrator to remove approved records.',
          });
          return;
        }

        if (expense.submittedById && expense.submittedById !== user.id) {
          res.status(403).json({
            success: false,
            error: 'Forbidden',
            message: 'You can only delete expense entries submitted by yourself.',
          });
          return;
        }
      }

      // History rows and the expense are removed together or not at all. The permanent record of the
      // deletion (who, what, when) is kept in the audit log below.
      await prisma.$transaction([
        prisma.expenseHistory.deleteMany({ where: { expenseId } }),
        prisma.expense.delete({ where: { id: expenseId } }),
      ]);

      // Record audit event
      await AuditService.record({
        action: 'EXPENSE_DELETE',
        entityType: 'EXPENSE',
        entityId: expenseId,
        userId: user.id,
        userEmail: user.email,
        userRole: user.role,
        previousValues: { amount: expense.amount, status: expense.status, paymentStatus: expense.paymentStatus, paidAmount: expense.paidAmount, paymentDate: expense.paymentDate, paymentMethod: expense.paymentMethod, paymentReference: expense.paymentReference },
        details: `Expense of ₹${expense.amount} for "${expense.description}" (${expense.category}, Vendor: ${expense.paidToVendor}, Project: ${expense.project?.projectName || expense.projectId}) deleted by ${user.role} ${user.fullName}.`,
      });

      res.status(200).json({
        success: true,
        message: 'Expense entry deleted successfully.',
      });
    } catch (error) {
      console.error('[ExpenseController.deleteExpense error]:', error);
      res.status(500).json({
        success: false,
        error: 'InternalServerError',
        message: 'Failed to delete expense entry.',
      });
    }
  }
}

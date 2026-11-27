import { Request, Response } from 'express';
import { prisma } from '../lib/prisma';
import { AuditService } from '../services/audit.service';
import { displayExpenseCategory } from '../services/projectFinance';
import { requireRejectionReason, resolveWorkPackageForProject, workPackageFilter } from '../utils/workflowValidation';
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

      // Duplicate Prevention Check
      const potentialDuplicate = await prisma.expense.findFirst({
        where: {
          projectId: data.projectId,
          amount: data.amount,
          category: data.category,
          expenseDate: targetExpenseDate,
          status: { not: 'REJECTED' }, // Existing pending or approved entry
          OR: [
            { paidToVendor: { equals: data.paidToVendor } },
            ...(effectiveInvoice ? [{ invoiceNumber: { equals: effectiveInvoice } }] : []),
          ],
        },
      });

      if (potentialDuplicate) {
        res.status(409).json({
          success: false,
          error: 'Conflict',
          message: `Duplicate expense detected: An entry of ₹${data.amount} on ${data.expenseDate} for "${data.paidToVendor}" already exists for this project (Status: ${potentialDuplicate.status}).`,
        });
        return;
      }

      const expense = await prisma.expense.create({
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
              remarks: `Submitted ${data.submissionFrequency} expense entry.`,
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

      await AuditService.record({
        action: 'EXPENSE_SUBMIT',
        entityType: 'EXPENSE',
        entityId: expense.id,
        userId: user.id,
        userEmail: user.email,
        userRole: user.role,
        details: `${data.submissionFrequency} expense of ₹${data.amount} for "${data.paidToVendor}" (${displayExpenseCategory(data.category, customCategory)}) submitted by ${user.fullName}.`,
      });

      res.status(201).json({
        success: true,
        message: 'Expense submitted successfully and queued for Admin review.',
        data: withDisplayCategory(expense),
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

      const updated = await prisma.expense.update({
        where: { id: expenseId },
        data: {
          status: 'APPROVED',
          paymentStatus: 'UNPAID', // Stays UNPAID until separate payment verification
          reviewedById: user.id,
          reviewedAt: new Date(),
          rejectionReason: null,
          history: {
            create: {
              action: 'APPROVED',
              changedById: user.id,
              changedByName: user.fullName,
              changedByRole: user.role,
              remarks: 'Approved by Administrator. Budget burn activated; awaiting payment disbursement.',
            },
          },
        },
        include: {
          history: { orderBy: { createdAt: 'desc' } },
        },
      });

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
        message: 'Expense approved successfully. It will now count towards project budget burn.',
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

      const updated = await prisma.expense.update({
        where: { id: expenseId },
        data: {
          status: 'REJECTED',
          reviewedById: user.id,
          reviewedAt: new Date(),
          rejectionReason: reason,
          history: {
            create: {
              action: 'REJECTED',
              changedById: user.id,
              changedByName: user.fullName,
              changedByRole: user.role,
              remarks: `Rejected by Admin: "${reason}"`,
            },
          },
        },
        include: {
          history: { orderBy: { createdAt: 'desc' } },
        },
      });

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
   * Payment Verification / Confirmation (Strictly Admin)
   * Separate action from approval. Sets paymentStatus = 'PAID' and paymentVerified = true.
   */
  static async verifyPayment(req: Request, res: Response): Promise<void> {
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

      // Check: must be approved before payment can be confirmed
      if (expense.status !== 'APPROVED') {
        res.status(400).json({
          success: false,
          error: 'BadRequest',
          message: 'Expense must be approved by Admin before payment confirmation can be posted.',
        });
        return;
      }

      const updated = await prisma.expense.update({
        where: { id: expenseId },
        data: {
          paymentStatus: 'PAID',
          paymentVerified: true,
          paymentVerifiedById: user.id,
          paymentVerifiedAt: new Date(),
          history: {
            create: {
              action: 'PAYMENT_VERIFIED',
              changedById: user.id,
              changedByName: user.fullName,
              changedByRole: user.role,
              remarks: 'Payment verified and confirmed as disbursed to vendor.',
            },
          },
        },
        include: {
          history: { orderBy: { createdAt: 'desc' } },
        },
      });

      await AuditService.record({
        action: 'PAYMENT_VERIFIED',
        entityType: 'EXPENSE',
        entityId: expenseId,
        userId: user.id,
        userEmail: user.email,
        userRole: user.role,
        details: `Payment of ₹${expense.amount} confirmed as disbursed by Admin ${user.fullName}.`,
      });

      res.status(200).json({
        success: true,
        message: 'Payment confirmed and verified in project ledger.',
        data: updated,
      });
    } catch (error) {
      res.status(500).json({
        success: false,
        error: 'InternalServerError',
        message: 'Failed to verify payment.',
      });
    }
  }

  /**
   * Get Full Lifecycle History of an Expense
   */
  static async getExpenseHistory(req: Request, res: Response): Promise<void> {
    try {
      const { expenseId } = req.params;

      const history = await prisma.expenseHistory.findMany({
        where: { expenseId },
        orderBy: { createdAt: 'desc' },
      });

      res.status(200).json({
        success: true,
        count: history.length,
        data: history,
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

      // Delete associated history log entries first
      await prisma.expenseHistory.deleteMany({
        where: { expenseId },
      });

      // Delete the expense entry
      await prisma.expense.delete({
        where: { id: expenseId },
      });

      // Record audit event
      await AuditService.record({
        action: 'EXPENSE_DELETE',
        entityType: 'EXPENSE',
        entityId: expenseId,
        userId: user.id,
        userEmail: user.email,
        userRole: user.role,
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

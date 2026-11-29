import { Request, Response } from 'express';
import { prisma } from '../lib/prisma';
import { z } from 'zod';
import { AuditService } from '../services/audit.service';
import { effectiveLabourApproval, labourDisplayStatus } from '../services/projectFinance';
import { requireRejectionReason, resolveWorkPackageForProject, workPackageFilter } from '../utils/workflowValidation';
import { parseMarkPaidRequest, stateConflict } from '../utils/paymentWorkflow';

/**
 * Labour attendance workflow (Admin-controlled):
 *
 *   Site Engineer submits  →  approvalStatus = PENDING,  paymentStatus = PENDING
 *   Admin approves         →  approvalStatus = APPROVED  (wages NOT yet disbursed)
 *   Admin disburses        →  paymentStatus  = DISBURSED (only after approval; counted as project spend)
 *   Admin rejects          →  approvalStatus = REJECTED  (+ mandatory reason, visible to the engineer)
 *
 * Approval and disbursement are two explicit Admin actions; nothing changes status implicitly.
 * Site Engineers can never approve, disburse or change status (enforced by routes + controller).
 */

const createLabourSchema = z.object({
  projectId: z.string().min(1, 'Project is required'),
  workPackageId: z.string().nullable().optional(),
  tradeType: z.string().min(1, 'Trade type is required'),
  calculationMethod: z.enum(['AUTOMATIC', 'MANUAL']).optional().default('AUTOMATIC'),
  workerCount: z.number().int().positive().optional().default(1),
  numberOfDays: z.number().positive().optional().default(1.0),
  totalHours: z.number().positive().optional().default(8.0),
  wageRate: z.number().nonnegative().optional().default(0.0),
  totalWage: z.number().positive('Total labour wage must be greater than zero.').optional(),
  workDate: z.string().optional(),
  notes: z.string().optional().nullable(),
});

// NOTE: status fields are intentionally NOT editable here — status changes only happen through the
// explicit approve / disburse / reject endpoints so an edit can never silently approve a record.
const updateLabourSchema = z.object({
  tradeType: z.string().min(1).optional(),
  calculationMethod: z.enum(['AUTOMATIC', 'MANUAL']).optional(),
  workerCount: z.number().int().positive().optional(),
  numberOfDays: z.number().positive().optional(),
  wageRate: z.number().nonnegative().optional(),
  totalWage: z.number().positive().optional(),
  workDate: z.string().optional(),
  notes: z.string().optional().nullable(),
});

const recordInclude = {
  project: { select: { id: true, projectCode: true, projectName: true } },
  workPackage: { select: { id: true, packageCode: true, packageName: true } },
  recordedBy: { select: { id: true, fullName: true } },
  reviewedBy: { select: { id: true, fullName: true } },
};

/** Adds normalised, user-facing status fields to a labour row. */
function present<T extends { approvalStatus?: string | null; paymentStatus: string }>(r: T) {
  return {
    ...r,
    approvalStatus: effectiveLabourApproval(r),
    displayStatus: labourDisplayStatus(r),
  };
}

function forbidNonAdmin(req: Request, res: Response): boolean {
  if (req.user?.role !== 'ADMIN') {
    res.status(403).json({
      success: false,
      error: 'Forbidden',
      message: 'Only Administrators can approve, disburse or reject labour records.',
    });
    return true;
  }
  return false;
}

export class LabourController {
  static async getLabourRecords(req: Request, res: Response): Promise<void> {
    try {
      const { projectId, recordedById } = req.query;
      const where: any = {};
      if (projectId && typeof projectId === 'string' && projectId !== 'ALL') {
        where.projectId = projectId;
      }
      if (recordedById && typeof recordedById === 'string') {
        where.recordedById = recordedById;
      }
      Object.assign(where, workPackageFilter(req.query.workPackageId));

      const records = await prisma.labourRecord.findMany({
        where,
        include: recordInclude,
        orderBy: { workDate: 'desc' },
      });

      res.json({
        success: true,
        data: records.map(present),
      });
    } catch (error: any) {
      res.status(500).json({
        success: false,
        error: 'Failed to retrieve labour records',
        message: error.message,
      });
    }
  }

  static async createLabourRecord(req: Request, res: Response): Promise<void> {
    try {
      const user = req.user!;
      const validation = createLabourSchema.safeParse(req.body);

      if (!validation.success) {
        res.status(400).json({
          success: false,
          error: 'BadRequest',
          message: 'Invalid labour record payload',
          details: validation.error.format(),
        });
        return;
      }

      const data = validation.data;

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

      // Calculate total wage based on method
      const method = data.calculationMethod || 'AUTOMATIC';
      const days = data.numberOfDays || 1.0;
      const workers = data.workerCount || 1;
      const wage = data.wageRate || 0.0;
      const calculatedTotal = method === 'AUTOMATIC' ? workers * wage * days : data.totalWage || workers * wage * days;

      if (!(calculatedTotal > 0)) {
        res.status(400).json({
          success: false,
          error: 'BadRequest',
          message: 'Total labour wage must be greater than zero.',
        });
        return;
      }

      const dateVal = data.workDate ? new Date(data.workDate) : new Date();

      const newRecord = await prisma.labourRecord.create({
        data: {
          projectId: data.projectId,
          workPackageId: wpCheck.workPackageId,
          recordedById: user.id,
          workDate: dateVal,
          tradeType: data.tradeType,
          calculationMethod: method,
          workerCount: workers,
          numberOfDays: days,
          totalHours: data.totalHours || 8.0,
          wageRate: wage,
          totalWage: calculatedTotal,
          // Every new record — including ones logged by an Admin — starts unapproved.
          approvalStatus: 'PENDING',
          paymentStatus: 'PENDING',
          notes: data.notes || null,
        },
        include: recordInclude,
      });

      await AuditService.record({
        action: 'LABOUR_RECORD_CREATE',
        entityType: 'LABOUR',
        entityId: newRecord.id,
        userId: user.id,
        userEmail: user.email,
        userRole: user.role,
        details: `Recorded attendance for ${workers} ${data.tradeType}s (${method} mode: ₹${calculatedTotal}) on project "${newRecord.project.projectName}".`,
      });

      res.status(201).json({
        success: true,
        message: 'Labour attendance recorded successfully and queued for Admin approval.',
        data: present(newRecord),
      });
    } catch (error: any) {
      res.status(500).json({
        success: false,
        error: 'Failed to record labour attendance',
        message: error.message,
      });
    }
  }

  static async updateLabourRecord(req: Request, res: Response): Promise<void> {
    try {
      const user = req.user!;
      const { id } = req.params;

      const existing = await prisma.labourRecord.findUnique({
        where: { id },
        include: { project: true },
      });

      if (!existing) {
        res.status(404).json({ success: false, error: 'Labour record not found.' });
        return;
      }

      if (user.role !== 'ADMIN') {
        res.status(403).json({
          success: false,
          error: 'Forbidden',
          message: 'Only Admin can modify or correct labour records.',
        });
        return;
      }

      const validation = updateLabourSchema.safeParse(req.body);
      if (!validation.success) {
        res.status(400).json({
          success: false,
          error: 'BadRequest',
          details: validation.error.format(),
        });
        return;
      }

      const data = validation.data;
      const method = data.calculationMethod || existing.calculationMethod;
      const workers = data.workerCount !== undefined ? data.workerCount : existing.workerCount;
      const days = data.numberOfDays !== undefined ? data.numberOfDays : existing.numberOfDays;
      const wage = data.wageRate !== undefined ? data.wageRate : existing.wageRate;

      let calculatedTotal = existing.totalWage;
      if (data.totalWage !== undefined) {
        calculatedTotal = data.totalWage;
      } else if (method === 'AUTOMATIC') {
        calculatedTotal = workers * wage * days;
      }

      // Wages are locked once disbursed: the amount must keep matching what was recorded as paid.
      if (existing.paymentStatus === 'DISBURSED' && Math.abs(calculatedTotal - existing.totalWage) > 0.005) {
        res.status(409).json({
          success: false,
          error: 'InvalidStateTransition',
          message: 'The wage total of a disbursed labour record cannot be changed.',
        });
        return;
      }

      const updated = await prisma.labourRecord.update({
        where: { id },
        data: {
          ...(data.tradeType && { tradeType: data.tradeType }),
          calculationMethod: method,
          workerCount: workers,
          numberOfDays: days,
          wageRate: wage,
          totalWage: calculatedTotal,
          ...(data.workDate && { workDate: new Date(data.workDate) }),
          ...(data.notes !== undefined && { notes: data.notes }),
        },
        include: recordInclude,
      });

      await AuditService.record({
        action: 'LABOUR_RECORD_UPDATE',
        entityType: 'LABOUR',
        entityId: id,
        userId: user.id,
        userEmail: user.email,
        userRole: user.role,
        details: `Admin ${user.fullName} corrected labour record #${id} on project "${existing.project.projectName}" (New Wage: ₹${calculatedTotal}).`,
      });

      res.status(200).json({
        success: true,
        message: 'Labour record updated successfully.',
        data: present(updated),
      });
    } catch (error: any) {
      res.status(500).json({
        success: false,
        error: 'Failed to update labour record',
        message: error.message,
      });
    }
  }

  static async deleteLabourRecord(req: Request, res: Response): Promise<void> {
    try {
      const user = req.user!;
      const { id } = req.params;

      const existing = await prisma.labourRecord.findUnique({
        where: { id },
        include: { project: true },
      });

      if (!existing) {
        res.status(404).json({ success: false, error: 'Labour record not found.' });
        return;
      }

      if (user.role !== 'ADMIN') {
        const approval = effectiveLabourApproval(existing);
        if (existing.paymentStatus === 'DISBURSED' || approval === 'APPROVED') {
          res.status(403).json({
            success: false,
            error: 'Forbidden',
            message:
              'Access denied: Approved or disbursed labour records are locked and cannot be deleted by Site Engineers. Contact the Administrator.',
          });
          return;
        }

        if (existing.recordedById && existing.recordedById !== user.id) {
          res.status(403).json({
            success: false,
            error: 'Forbidden',
            message: 'You can only delete labour records submitted by yourself.',
          });
          return;
        }
      }

      await prisma.labourRecord.delete({ where: { id } });

      await AuditService.record({
        action: 'LABOUR_RECORD_DELETE',
        entityType: 'LABOUR',
        entityId: id,
        userId: user.id,
        userEmail: user.email,
        userRole: user.role,
        details: `${user.role} ${user.fullName} deleted labour record for ${existing.tradeType} on project "${existing.project.projectName}".`,
      });

      res.status(200).json({
        success: true,
        message: 'Labour record removed successfully.',
      });
    } catch (error: any) {
      res.status(500).json({
        success: false,
        error: 'Failed to delete labour record',
        message: error.message,
      });
    }
  }

  /** Admin approves a labour record. Does NOT disburse wages. */
  static async approveLabourRecord(req: Request, res: Response): Promise<void> {
    try {
      if (forbidNonAdmin(req, res)) return;
      const user = req.user!;
      const { id } = req.params;

      const record = await prisma.labourRecord.findUnique({ where: { id }, include: { project: true } });
      if (!record) {
        res.status(404).json({ success: false, error: 'Labour record not found.' });
        return;
      }

      if (record.paymentStatus === 'DISBURSED') {
        res.status(400).json({
          success: false,
          error: 'BadRequest',
          message: 'This labour record has already been approved and disbursed.',
        });
        return;
      }
      if (effectiveLabourApproval(record) === 'APPROVED') {
        res.status(400).json({ success: false, error: 'BadRequest', message: 'This labour record is already approved.' });
        return;
      }

      const updated = await prisma.labourRecord.update({
        where: { id },
        data: {
          approvalStatus: 'APPROVED',
          // A previously rejected record re-enters the payable queue only through this explicit approval.
          paymentStatus: 'PENDING',
          reviewedById: user.id,
          reviewedAt: new Date(),
          rejectionReason: null,
        },
        include: recordInclude,
      });

      await AuditService.record({
        action: 'LABOUR_RECORD_APPROVE',
        entityType: 'LABOUR',
        entityId: id,
        userId: user.id,
        userEmail: user.email,
        userRole: user.role,
        details: `Admin ${user.fullName} approved labour record (₹${record.totalWage}, ${record.workerCount} ${record.tradeType}s) on project "${record.project.projectName}". Wages not yet disbursed.`,
      });

      res.status(200).json({
        success: true,
        message: 'Labour record approved. Wages can now be disbursed separately.',
        data: present(updated),
      });
    } catch (error: any) {
      res.status(500).json({ success: false, error: 'Failed to approve labour record', message: error.message });
    }
  }

  /** Admin disburses wages for an APPROVED labour record. */
  static async disburseLabourPayment(req: Request, res: Response): Promise<void> {
    try {
      if (forbidNonAdmin(req, res)) return;
      const user = req.user!;
      const { id } = req.params;

      const record = await prisma.labourRecord.findUnique({ where: { id }, include: { project: true } });
      if (!record) {
        res.status(404).json({ success: false, error: 'Labour record not found.' });
        return;
      }

      if (record.paymentStatus === 'DISBURSED') {
        res.status(400).json({ success: false, error: 'BadRequest', message: 'Wages for this record are already disbursed.' });
        return;
      }
      if (effectiveLabourApproval(record) !== 'APPROVED') {
        res.status(400).json({
          success: false,
          error: 'BadRequest',
          message: 'Labour record must be approved by an Administrator before wages can be disbursed.',
        });
        return;
      }

      const payment = parseMarkPaidRequest(req.body, record.totalWage, res);
      if (!payment) return;

      // Compare-and-set so a repeated / concurrent request can only disburse once.
      const moved = await prisma.labourRecord.updateMany({
        where: { id, approvalStatus: 'APPROVED', paymentStatus: { not: 'DISBURSED' } },
        data: {
          paymentStatus: 'DISBURSED',
          disbursedAt: new Date(),
          paidAmount: payment.amountPaid,
          paymentDate: payment.paymentDate,
          paymentMethod: payment.paymentMethod,
          paymentReference: payment.referenceNumber,
          paymentRemarks: payment.remarks,
          paymentConfirmedById: user.id,
          paymentConfirmedByName: user.fullName,
        },
      });
      if (moved.count === 0) {
        stateConflict(res, 'Wages for this record were already disbursed or are not approved. No change was made.');
        return;
      }
      const updated = await prisma.labourRecord.findUniqueOrThrow({ where: { id }, include: recordInclude });

      await AuditService.record({
        action: 'LABOUR_WAGE_DISBURSE',
        entityType: 'LABOUR',
        entityId: id,
        userId: user.id,
        userEmail: user.email,
        userRole: user.role,
        details: `Disbursed wage payout of ₹${payment.amountPaid} (${payment.paymentMethod}${payment.referenceNumber ? `, ref ${payment.referenceNumber}` : ''}) for ${record.workerCount} ${record.tradeType}s on project "${record.project.projectName}".`,
      });

      res.status(200).json({
        success: true,
        message: 'Labour wages marked as disbursed.',
        data: present(updated),
      });
    } catch (error: any) {
      res.status(500).json({
        success: false,
        error: 'Failed to update wage disbursement status',
        message: error.message,
      });
    }
  }

  static async rejectLabourRecord(req: Request, res: Response): Promise<void> {
    try {
      if (forbidNonAdmin(req, res)) return;
      const user = req.user!;
      const { id } = req.params;

      const reason = requireRejectionReason(req.body, res);
      if (reason === null) return;

      const record = await prisma.labourRecord.findUnique({ where: { id }, include: { project: true } });
      if (!record) {
        res.status(404).json({ success: false, error: 'Labour record not found.' });
        return;
      }

      if (record.paymentStatus === 'DISBURSED') {
        res.status(400).json({
          success: false,
          error: 'BadRequest',
          message: 'Wages for this record have already been disbursed; it can no longer be rejected.',
        });
        return;
      }

      const updated = await prisma.labourRecord.update({
        where: { id },
        data: {
          approvalStatus: 'REJECTED',
          paymentStatus: 'REJECTED', // kept for backward compatibility with existing reports/filters
          reviewedById: user.id,
          reviewedAt: new Date(),
          rejectionReason: reason,
        },
        include: recordInclude,
      });

      await AuditService.record({
        action: 'LABOUR_RECORD_REJECT',
        entityType: 'LABOUR',
        entityId: id,
        userId: user.id,
        userEmail: user.email,
        userRole: user.role,
        details: `Admin ${user.fullName} rejected labour record for ${record.workerCount} ${record.tradeType}s on project "${record.project.projectName}". Reason: ${reason}`,
      });

      res.status(200).json({
        success: true,
        message: 'Labour attendance record marked as rejected.',
        data: present(updated),
      });
    } catch (error: any) {
      res.status(500).json({
        success: false,
        error: 'Failed to reject labour record',
        message: error.message,
      });
    }
  }

  /** Unified status endpoint: APPROVED → approve, DISBURSED → disburse, REJECTED → reject (reason required). */
  static async updateLabourStatus(req: Request, res: Response): Promise<void> {
    const status = String(req.body?.status || '').toUpperCase();
    if (status === 'APPROVED') return LabourController.approveLabourRecord(req, res);
    if (status === 'DISBURSED') return LabourController.disburseLabourPayment(req, res);
    if (status === 'REJECTED') return LabourController.rejectLabourRecord(req, res);
    res.status(400).json({
      success: false,
      error: 'BadRequest',
      message: 'Invalid status. Must be APPROVED, DISBURSED or REJECTED.',
    });
  }
}

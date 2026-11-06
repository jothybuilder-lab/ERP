import { Request, Response } from 'express';
import { prisma } from '../lib/prisma';
import { z } from 'zod';
import { AuditService } from '../services/audit.service';

const createLabourSchema = z.object({
  projectId: z.string().min(1, 'Project is required'),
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

const updateLabourSchema = z.object({
  tradeType: z.string().min(1).optional(),
  calculationMethod: z.enum(['AUTOMATIC', 'MANUAL']).optional(),
  workerCount: z.number().int().positive().optional(),
  numberOfDays: z.number().positive().optional(),
  wageRate: z.number().nonnegative().optional(),
  totalWage: z.number().positive().optional(),
  workDate: z.string().optional(),
  paymentStatus: z.enum(['PENDING', 'DISBURSED']).optional(),
  notes: z.string().optional().nullable(),
});

export class LabourController {
  static async getLabourRecords(req: Request, res: Response): Promise<void> {
    try {
      const user = req.user!;
      const { projectId } = req.query;
      const where: any = {};
      if (projectId && typeof projectId === 'string' && projectId !== 'ALL') {
        where.projectId = projectId;
      }

      if (user.role === 'SITE_ENGINEER') {
        where.project = {
          assignments: {
            some: { userId: user.id },
          },
        };
      }

      const records = await prisma.labourRecord.findMany({
        where,
        include: {
          project: {
            select: { id: true, projectCode: true, projectName: true },
          },
          recordedBy: {
            select: { id: true, fullName: true },
          },
        },
        orderBy: { workDate: 'desc' },
      });

      res.json({
        success: true,
        data: records,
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

      // Site Engineer allocation check
      if (user.role === 'SITE_ENGINEER') {
        const assignment = await prisma.projectAssignment.findUnique({
          where: {
            projectId_userId: {
              projectId: data.projectId,
              userId: user.id,
            },
          },
        });

        if (!assignment) {
          res.status(403).json({
            success: false,
            error: 'Forbidden',
            message: 'You can only record labour attendance for projects allocated to you.',
          });
          return;
        }
      }

      // Calculate total wage based on method
      let calculatedTotal = 0;
      const method = data.calculationMethod || 'AUTOMATIC';
      const days = data.numberOfDays || 1.0;
      const workers = data.workerCount || 1;
      const wage = data.wageRate || 0.0;

      if (method === 'AUTOMATIC') {
        calculatedTotal = workers * wage * days;
      } else {
        calculatedTotal = data.totalWage || (workers * wage * days);
      }

      const dateVal = data.workDate ? new Date(data.workDate) : new Date();

      const newRecord = await prisma.labourRecord.create({
        data: {
          projectId: data.projectId,
          recordedById: user.id,
          workDate: dateVal,
          tradeType: data.tradeType,
          calculationMethod: method,
          workerCount: workers,
          numberOfDays: days,
          totalHours: data.totalHours || 8.0,
          wageRate: wage,
          totalWage: calculatedTotal,
          paymentStatus: 'PENDING',
          notes: data.notes || null,
        },
        include: {
          project: {
            select: { id: true, projectCode: true, projectName: true },
          },
          recordedBy: {
            select: { id: true, fullName: true },
          },
        },
      });

      await AuditService.record({
        action: 'LABOUR_RECORD_CREATE',
        entityType: 'LABOUR',
        entityId: newRecord.id,
        userId: user.id,
        userEmail: user.email,
        userRole: user.role,
        details: `Recorded attendance for ${workers} ${data.tradeType}s (${method} mode: â‚¹${calculatedTotal}) on project "${newRecord.project.projectName}".`,
      });

      res.status(201).json({
        success: true,
        message: 'Labour attendance recorded successfully.',
        data: newRecord,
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

      // Only Admin can correct labour records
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
          ...(data.paymentStatus && { paymentStatus: data.paymentStatus }),
          ...(data.notes !== undefined && { notes: data.notes }),
        },
        include: {
          project: { select: { id: true, projectCode: true, projectName: true } },
          recordedBy: { select: { id: true, fullName: true } },
        },
      });

      await AuditService.record({
        action: 'LABOUR_RECORD_UPDATE',
        entityType: 'LABOUR',
        entityId: id,
        userId: user.id,
        userEmail: user.email,
        userRole: user.role,
        details: `Admin ${user.fullName} corrected labour record #${id} on project "${existing.project.projectName}" (New Wage: â‚¹${calculatedTotal}).`,
      });

      res.status(200).json({
        success: true,
        message: 'Labour record updated successfully.',
        data: updated,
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
        res.status(403).json({ success: false, error: 'Forbidden: Only Admin can delete labour records.' });
        return;
      }

      await prisma.labourRecord.delete({ where: { id } });

      await AuditService.record({
        action: 'LABOUR_RECORD_DELETE',
        entityType: 'LABOUR',
        entityId: id,
        userId: user.id,
        userEmail: user.email,
        userRole: user.role,
        details: `Admin ${user.fullName} deleted labour record for ${existing.tradeType} on project "${existing.project.projectName}".`,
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

  static async disburseLabourPayment(req: Request, res: Response): Promise<void> {
    try {
      const user = req.user!;
      const { id } = req.params;

      const record = await prisma.labourRecord.findUnique({
        where: { id },
        include: { project: true },
      });

      if (!record) {
        res.status(404).json({ success: false, error: 'Labour record not found.' });
        return;
      }

      const updated = await prisma.labourRecord.update({
        where: { id },
        data: {
          paymentStatus: 'DISBURSED',
        },
      });

      await AuditService.record({
        action: 'LABOUR_WAGE_DISBURSE',
        entityType: 'LABOUR',
        entityId: id,
        userId: user.id,
        userEmail: user.email,
        userRole: user.role,
        details: `Disbursed wage payout of â‚¹${record.totalWage} for ${record.workerCount} ${record.tradeType}s on project "${record.project.projectName}".`,
      });

      res.status(200).json({
        success: true,
        message: 'Labour wage payout marked as disbursed.',
        data: updated,
      });
    } catch (error: any) {
      res.status(500).json({
        success: false,
        error: 'Failed to update wage disbursement status',
        message: error.message,
      });
    }
  }
}

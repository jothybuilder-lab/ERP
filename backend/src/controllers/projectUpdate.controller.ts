import { Request, Response } from 'express';
import { prisma } from '../lib/prisma';
import { AuditService } from '../services/audit.service';
import { checkProjectAccess } from '../middleware/projectAuth';
import { resolveWorkPackageForProject, workPackageFilter } from '../utils/workflowValidation';
import { z } from 'zod';

const createUpdateSchema = z.object({
  projectId: z.string().min(1, 'Project ID is required.'),
  // Workspace: null/omitted = main project, otherwise an Extra Work Package of the SAME project
  workPackageId: z.string().optional().nullable(),
  updateDate: z.string().optional(),
  workCompleted: z.string().min(3, 'Description of work completed is required.'),
  workInProgress: z.string().min(3, 'Description of work in progress is required.'),
  challenges: z.string().optional().nullable(),
  notes: z.string().optional().nullable(),
});

export class ProjectUpdateController {
  /**
   * List project updates with optional filtering by projectId, date, or submittedBy
   */
  static async getUpdates(req: Request, res: Response): Promise<void> {
    try {
      const user = req.user!;
      const { projectId, startDate, endDate, submittedById } = req.query;

      const whereClause: any = {};

      if (projectId && typeof projectId === 'string' && projectId !== 'ALL') {
        if ((await checkProjectAccess(user, projectId)) !== 'ALLOWED') {
          res.status(404).json({ success: false, error: 'NotFound', message: 'Referenced construction project does not exist.' });
          return;
        }
        whereClause.projectId = projectId;
      }

      Object.assign(whereClause, workPackageFilter(req.query.workPackageId));

      if (submittedById && typeof submittedById === 'string') {
        whereClause.submittedById = submittedById;
      }

      if (startDate || endDate) {
        whereClause.updateDate = {};
        if (startDate) whereClause.updateDate.gte = new Date(startDate as string);
        if (endDate) whereClause.updateDate.lte = new Date(endDate as string);
      }

      const updates = await prisma.projectUpdate.findMany({
        where: whereClause,
        include: {
          project: {
            select: { id: true, projectCode: true, projectName: true, siteAddress: true },
          },
          workPackage: { select: { id: true, packageCode: true, packageName: true } },
          submittedBy: {
            // Contact details (e-mail) are Admin-only; engineers only see who wrote an update.
            select: user.role === 'ADMIN'
              ? { id: true, fullName: true, role: true, email: true }
              : { id: true, fullName: true, role: true },
          },
        },
        orderBy: { updateDate: 'desc' },
      });

      res.status(200).json({
        success: true,
        count: updates.length,
        data: updates,
      });
    } catch (error: any) {
      res.status(500).json({
        success: false,
        error: 'InternalServerError',
        message: 'Failed to retrieve project updates.',
      });
    }
  }

  /**
   * Submit a daily progress update
   */
  static async createUpdate(req: Request, res: Response): Promise<void> {
    try {
      const user = req.user!;
      const validation = createUpdateSchema.safeParse(req.body);

      if (!validation.success) {
        res.status(400).json({
          success: false,
          error: 'BadRequest',
          message: 'Invalid progress update payload.',
          details: validation.error.format(),
        });
        return;
      }

      const { projectId, workPackageId: requestedPackageId, updateDate, workCompleted, workInProgress, challenges, notes } = validation.data;

      // Project access is validated before anything is written.
      if ((await checkProjectAccess(user, projectId)) !== 'ALLOWED') {
        res.status(404).json({
          success: false,
          error: 'NotFound',
          message: 'Referenced construction project does not exist.',
        });
        return;
      }

      const wpCheck = await resolveWorkPackageForProject(projectId, requestedPackageId);
      if (!wpCheck.ok) {
        res.status(wpCheck.status).json({ success: false, error: 'BadRequest', message: wpCheck.message });
        return;
      }

      const recordDate = updateDate ? new Date(updateDate) : new Date();
      if (Number.isNaN(recordDate.getTime())) {
        res.status(400).json({ success: false, error: 'BadRequest', message: 'Invalid update date.' });
        return;
      }

      const newUpdate = await prisma.projectUpdate.create({
        data: {
          projectId,
          workPackageId: wpCheck.workPackageId,
          submittedById: user.id,
          updateDate: recordDate,
          workCompleted: workCompleted.trim(),
          workInProgress: workInProgress.trim(),
          challenges: challenges?.trim() || null,
          notes: notes?.trim() || null,
        },
        include: {
          project: {
            select: { id: true, projectCode: true, projectName: true },
          },
          workPackage: { select: { id: true, packageCode: true, packageName: true } },
          submittedBy: {
            select: { id: true, fullName: true, role: true },
          },
        },
      });

      await AuditService.record({
        action: 'PROJECT_UPDATE_SUBMIT',
        entityType: 'PROJECT',
        entityId: projectId,
        userId: user.id,
        userEmail: user.email,
        userRole: user.role,
        details: `${user.fullName} logged daily progress update for project "${newUpdate.project.projectName}"${
          newUpdate.workPackage ? ` (Extra Work Package "${newUpdate.workPackage.packageName}")` : ''
        }.`,
      });

      res.status(201).json({
        success: true,
        message: 'Daily progress update recorded successfully.',
        data: newUpdate,
      });
    } catch (error: any) {
      res.status(500).json({
        success: false,
        error: 'InternalServerError',
        message: 'Failed to record daily progress update.',
      });
    }
  }

  /**
   * Get project update history for an individual project
   */
  static async getProjectHistory(req: Request, res: Response): Promise<void> {
    try {
      const user = req.user!;
      const { projectId } = req.params;

      if ((await checkProjectAccess(user, projectId)) !== 'ALLOWED') {
        res.status(404).json({ success: false, error: 'NotFound', message: 'Referenced construction project does not exist.' });
        return;
      }

      const updates = await prisma.projectUpdate.findMany({
        // Optional workspace scope: ?workPackageId=<id> | MAIN
        where: { projectId, ...workPackageFilter(req.query.workPackageId) },
        include: {
          workPackage: { select: { id: true, packageCode: true, packageName: true } },
          submittedBy: {
            select: { id: true, fullName: true, role: true },
          },
        },
        orderBy: { updateDate: 'desc' },
      });

      res.status(200).json({
        success: true,
        data: updates,
      });
    } catch (error: any) {
      res.status(500).json({
        success: false,
        error: 'InternalServerError',
        message: 'Failed to retrieve project update history.',
      });
    }
  }
}


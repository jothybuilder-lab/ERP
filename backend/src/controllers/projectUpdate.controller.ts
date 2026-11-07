import { Request, Response } from 'express';
import { prisma } from '../lib/prisma';
import { AuditService } from '../services/audit.service';
import { z } from 'zod';

const createUpdateSchema = z.object({
  projectId: z.string().min(1, 'Project ID is required.'),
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
        whereClause.projectId = projectId;
      }

      if (submittedById && typeof submittedById === 'string') {
        whereClause.submittedById = submittedById;
      }

      if (startDate || endDate) {
        whereClause.updateDate = {};
        if (startDate) whereClause.updateDate.gte = new Date(startDate as string);
        if (endDate) whereClause.updateDate.lte = new Date(endDate as string);
      }

      // Restrict Site Engineer to assigned projects
      if (user.role === 'SITE_ENGINEER') {
        whereClause.project = {
          assignments: {
            some: { userId: user.id },
          },
        };
      }

      const updates = await prisma.projectUpdate.findMany({
        where: whereClause,
        include: {
          project: {
            select: { id: true, projectCode: true, projectName: true, siteAddress: true },
          },
          submittedBy: {
            select: { id: true, fullName: true, role: true, email: true },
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

      const { projectId, updateDate, workCompleted, workInProgress, challenges, notes } = validation.data;

      // Site Engineer allocation check
      if (user.role === 'SITE_ENGINEER') {
        const assignment = await prisma.projectAssignment.findUnique({
          where: {
            projectId_userId: {
              projectId,
              userId: user.id,
            },
          },
        });

        if (!assignment) {
          res.status(403).json({
            success: false,
            error: 'Forbidden',
            message: 'You can only submit progress updates for projects allocated to you.',
          });
          return;
        }
      }

      const recordDate = updateDate ? new Date(updateDate) : new Date();

      const newUpdate = await prisma.projectUpdate.create({
        data: {
          projectId,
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
        details: `${user.fullName} logged daily progress update for project "${newUpdate.project.projectName}".`,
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

      if (user.role === 'SITE_ENGINEER') {
        const assignment = await prisma.projectAssignment.findUnique({
          where: {
            projectId_userId: {
              projectId,
              userId: user.id,
            },
          },
        });

        if (!assignment) {
          res.status(403).json({
            success: false,
            error: 'Forbidden',
            message: 'Access denied: You are not assigned to this project.',
          });
          return;
        }
      }

      const updates = await prisma.projectUpdate.findMany({
        where: { projectId },
        include: {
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


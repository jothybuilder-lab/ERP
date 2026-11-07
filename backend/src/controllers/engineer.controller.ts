import { Request, Response } from 'express';
import { prisma } from '../lib/prisma';
import { hashPassword } from '../utils/crypto';
import { AuditService } from '../services/audit.service';
import { z } from 'zod';

const createEngineerSchema = z.object({
  fullName: z.string().min(2, 'Full name is required (min 2 characters)'),
  email: z.string().email('Valid email is required'),
  phone: z.string().optional().nullable(),
  password: z.string().min(6, 'Password must be at least 6 characters'),
  assignedProjectIds: z.array(z.string()).optional().default([]),
});

const updateEngineerSchema = z.object({
  fullName: z.string().min(2).optional(),
  email: z.string().email().optional(),
  phone: z.string().optional().nullable(),
  password: z.string().min(6).optional(),
  assignedProjectIds: z.array(z.string()).optional(),
});

export class EngineerController {
  /**
   * List all Site Engineers with assigned projects and status
   */
  static async getEngineers(req: Request, res: Response): Promise<void> {
    try {
      const engineers = await prisma.user.findMany({
        where: { role: 'SITE_ENGINEER' },
        select: {
          id: true,
          fullName: true,
          email: true,
          phone: true,
          isActive: true,
          createdAt: true,
          updatedAt: true,
          assignments: {
            include: {
              project: {
                select: {
                  id: true,
                  projectCode: true,
                  projectName: true,
                  status: true,
                },
              },
            },
          },
        },
        orderBy: { fullName: 'asc' },
      });

      const formatted = engineers.map((eng) => ({
        id: eng.id,
        fullName: eng.fullName,
        email: eng.email,
        phone: eng.phone,
        isActive: eng.isActive,
        createdAt: eng.createdAt,
        updatedAt: eng.updatedAt,
        assignedProjects: eng.assignments.map((a) => a.project),
        assignmentsCount: eng.assignments.length,
      }));

      res.status(200).json({
        success: true,
        data: formatted,
      });
    } catch (error: any) {
      res.status(500).json({
        success: false,
        error: 'InternalServerError',
        message: 'Failed to retrieve site engineers.',
      });
    }
  }

  /**
   * Create a new Site Engineer account
   */
  static async createEngineer(req: Request, res: Response): Promise<void> {
    try {
      const user = req.user!;
      const validation = createEngineerSchema.safeParse(req.body);

      if (!validation.success) {
        res.status(400).json({
          success: false,
          error: 'BadRequest',
          message: 'Invalid engineer profile data.',
          details: validation.error.format(),
        });
        return;
      }

      const { fullName, email, phone, password, assignedProjectIds } = validation.data;

      // Check duplicate email
      const existing = await prisma.user.findUnique({
        where: { email: email.trim().toLowerCase() },
      });

      if (existing) {
        res.status(409).json({
          success: false,
          error: 'Conflict',
          message: `An account with email "${email}" already exists.`,
        });
        return;
      }

      const passwordHash = await hashPassword(password);

      const newEngineer = await prisma.user.create({
        data: {
          fullName: fullName.trim(),
          email: email.trim().toLowerCase(),
          phone: phone?.trim() || null,
          passwordHash,
          role: 'SITE_ENGINEER',
          isActive: true,
          assignments: {
            create: assignedProjectIds.map((projectId) => ({
              projectId,
            })),
          },
        },
        include: {
          assignments: {
            include: {
              project: {
                select: { id: true, projectCode: true, projectName: true },
              },
            },
          },
        },
      });

      await AuditService.record({
        action: 'ENGINEER_CREATE',
        entityType: 'USER',
        entityId: newEngineer.id,
        userId: user.id,
        userEmail: user.email,
        userRole: user.role,
        details: `Admin ${user.fullName} provisioned new Site Engineer account for ${newEngineer.fullName} (${newEngineer.email}) with ${assignedProjectIds.length} initial project assignment(s).`,
      });

      res.status(201).json({
        success: true,
        message: `Site Engineer ${newEngineer.fullName} registered successfully.`,
        data: {
          id: newEngineer.id,
          fullName: newEngineer.fullName,
          email: newEngineer.email,
          phone: newEngineer.phone,
          isActive: newEngineer.isActive,
          assignedProjects: newEngineer.assignments.map((a) => a.project),
        },
      });
    } catch (error: any) {
      console.error('[EngineerController.createEngineer error]:', error);
      res.status(500).json({
        success: false,
        error: 'InternalServerError',
        message: 'Failed to create site engineer account.',
      });
    }
  }

  /**
   * Update Site Engineer account details
   */
  static async updateEngineer(req: Request, res: Response): Promise<void> {
    try {
      const user = req.user!;
      const { id } = req.params;

      const existing = await prisma.user.findUnique({
        where: { id },
      });

      if (!existing || existing.role !== 'SITE_ENGINEER') {
        res.status(404).json({ success: false, error: 'Site Engineer not found.' });
        return;
      }

      const validation = updateEngineerSchema.safeParse(req.body);
      if (!validation.success) {
        res.status(400).json({
          success: false,
          error: 'BadRequest',
          details: validation.error.format(),
        });
        return;
      }

      const { fullName, email, phone, password, assignedProjectIds } = validation.data;

      const updateData: any = {};
      if (fullName) updateData.fullName = fullName.trim();
      if (phone !== undefined) updateData.phone = phone?.trim() || null;
      if (email) {
        const emailLower = email.trim().toLowerCase();
        if (emailLower !== existing.email) {
          const emailCheck = await prisma.user.findUnique({ where: { email: emailLower } });
          if (emailCheck) {
            res.status(409).json({ success: false, error: 'Email already in use by another user.' });
            return;
          }
          updateData.email = emailLower;
        }
      }
      if (password) {
        updateData.passwordHash = await hashPassword(password);
      }

      // Update assignments if provided
      if (assignedProjectIds !== undefined) {
        // Clear and re-create assignments
        await prisma.projectAssignment.deleteMany({
          where: { userId: id },
        });

        if (assignedProjectIds.length > 0) {
          await prisma.projectAssignment.createMany({
            data: assignedProjectIds.map((projectId) => ({
              userId: id,
              projectId,
            })),
          });
        }
      }

      const updated = await prisma.user.update({
        where: { id },
        data: updateData,
        include: {
          assignments: {
            include: {
              project: { select: { id: true, projectCode: true, projectName: true } },
            },
          },
        },
      });

      await AuditService.record({
        action: 'ENGINEER_UPDATE',
        entityType: 'USER',
        entityId: id,
        userId: user.id,
        userEmail: user.email,
        userRole: user.role,
        details: `Admin ${user.fullName} updated Site Engineer profile for ${updated.fullName}.`,
      });

      res.status(200).json({
        success: true,
        message: 'Site Engineer profile updated successfully.',
        data: {
          id: updated.id,
          fullName: updated.fullName,
          email: updated.email,
          phone: updated.phone,
          isActive: updated.isActive,
          assignedProjects: updated.assignments.map((a) => a.project),
        },
      });
    } catch (error: any) {
      res.status(500).json({
        success: false,
        error: 'InternalServerError',
        message: 'Failed to update engineer profile.',
      });
    }
  }

  /**
   * Toggle Site Engineer active status
   */
  static async toggleStatus(req: Request, res: Response): Promise<void> {
    try {
      const user = req.user!;
      const { id } = req.params;

      const existing = await prisma.user.findUnique({
        where: { id },
      });

      if (!existing || existing.role !== 'SITE_ENGINEER') {
        res.status(404).json({ success: false, error: 'Site Engineer not found.' });
        return;
      }

      const updated = await prisma.user.update({
        where: { id },
        data: { isActive: !existing.isActive },
      });

      await AuditService.record({
        action: 'ENGINEER_STATUS_TOGGLE',
        entityType: 'USER',
        entityId: id,
        userId: user.id,
        userEmail: user.email,
        userRole: user.role,
        details: `Admin ${user.fullName} changed Site Engineer ${updated.fullName} status to ${
          updated.isActive ? 'ACTIVE' : 'DEACTIVATED'
        }.`,
      });

      res.status(200).json({
        success: true,
        message: `Engineer account is now ${updated.isActive ? 'Active' : 'Deactivated'}.`,
        data: {
          id: updated.id,
          isActive: updated.isActive,
        },
      });
    } catch (error: any) {
      res.status(500).json({
        success: false,
        error: 'InternalServerError',
        message: 'Failed to toggle engineer active status.',
      });
    }
  }

  /**
   * Assign or update project assignments for an engineer
   */
  static async assignProjects(req: Request, res: Response): Promise<void> {
    try {
      const user = req.user!;
      const { id } = req.params;
      const { projectIds } = req.body;

      if (!Array.isArray(projectIds)) {
        res.status(400).json({ success: false, error: 'projectIds must be an array of project IDs.' });
        return;
      }

      const engineer = await prisma.user.findUnique({
        where: { id },
      });

      if (!engineer || engineer.role !== 'SITE_ENGINEER') {
        res.status(404).json({ success: false, error: 'Site Engineer not found.' });
        return;
      }

      // Replace assignments
      await prisma.projectAssignment.deleteMany({
        where: { userId: id },
      });

      if (projectIds.length > 0) {
        await prisma.projectAssignment.createMany({
          data: projectIds.map((projectId: string) => ({
            userId: id,
            projectId,
          })),
        });
      }

      const updated = await prisma.user.findUnique({
        where: { id },
        include: {
          assignments: {
            include: {
              project: { select: { id: true, projectCode: true, projectName: true } },
            },
          },
        },
      });

      await AuditService.record({
        action: 'ENGINEER_ASSIGNMENT_UPDATE',
        entityType: 'USER',
        entityId: id,
        userId: user.id,
        userEmail: user.email,
        userRole: user.role,
        details: `Updated project allocations for ${engineer.fullName}: assigned to ${projectIds.length} projects.`,
      });

      res.status(200).json({
        success: true,
        message: 'Project allocations updated successfully.',
        data: {
          id: updated?.id,
          assignedProjects: updated?.assignments.map((a) => a.project) || [],
        },
      });
    } catch (error: any) {
      res.status(500).json({
        success: false,
        error: 'InternalServerError',
        message: 'Failed to update engineer project assignments.',
      });
    }
  }
}


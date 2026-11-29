import { Request, Response } from 'express';
import { prisma } from '../lib/prisma';
import { hashPassword, verifyPassword } from '../utils/crypto';
import { validatePasswordPolicy } from '../utils/passwordPolicy';
import { AuditService } from '../services/audit.service';
import { z } from 'zod';

const createEngineerSchema = z.object({
  fullName: z.string().min(2, 'Full name is required (min 2 characters)'),
  email: z.string().email('Valid email is required'),
  // Optional exact-match login handle (in addition to the e-mail)
  username: z.string().trim().regex(/^[A-Za-z0-9._-]{3,40}$/, 'Username must be 3-40 letters, digits, dot, dash or underscore.').optional(),
  phone: z.string().optional().nullable(),
  password: z.string().min(12, 'Password must be at least 12 characters'),
  assignedProjectIds: z.array(z.string()).optional().default([]),
});

const updateEngineerSchema = z.object({
  fullName: z.string().min(2).optional(),
  email: z.string().email().optional(),
  phone: z.string().optional().nullable(),
  password: z.string().min(12, 'Password must be at least 12 characters').optional(),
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
      const username = validation.data.username?.toLowerCase();

      // A username must not collide with another user's username OR e-mail (login accepts either, exactly)
      if (username) {
        const clash = await prisma.user.findFirst({
          where: { OR: [{ username: { equals: username, mode: 'insensitive' } }, { email: { equals: username, mode: 'insensitive' } }] },
          select: { id: true },
        });
        if (clash) {
          res.status(409).json({ success: false, error: 'Conflict', message: `The username "${username}" is already taken.` });
          return;
        }
      }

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

      const policyError = validatePasswordPolicy(password, { email, fullName });
      if (policyError) {
        res.status(400).json({ success: false, error: 'WeakPassword', message: policyError });
        return;
      }

      const passwordHash = await hashPassword(password);

      const newEngineer = await prisma.user.create({
        data: {
          fullName: fullName.trim(),
          email: email.trim().toLowerCase(),
          username: username ?? null,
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
        const policyError = validatePasswordPolicy(password, { email: updateData.email || existing.email });
        if (policyError) {
          res.status(400).json({ success: false, error: 'WeakPassword', message: policyError });
          return;
        }
        updateData.passwordHash = await hashPassword(password);
        updateData.passwordChangedAt = new Date();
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

  /**
   * Admin resets a Site Engineer's password.
   * The target comes from the URL and must be a SITE_ENGINEER; no role is accepted from the client, and
   * the existing password is never read back. Revokes the engineer's existing sessions.
   */
  static async resetPassword(req: Request, res: Response): Promise<void> {
    try {
      const admin = req.user!;
      const { id } = req.params;
      const { newPassword, confirmPassword } = req.body || {};

      if (typeof newPassword !== 'string' || typeof confirmPassword !== 'string') {
        res.status(400).json({ success: false, error: 'BadRequest', message: 'New password and confirmation are required.' });
        return;
      }
      if (newPassword !== confirmPassword) {
        res.status(400).json({ success: false, error: 'BadRequest', message: 'New password and confirmation do not match.' });
        return;
      }

      const target = await prisma.user.findUnique({ where: { id } });
      if (!target || target.role !== 'SITE_ENGINEER') {
        res.status(404).json({ success: false, error: 'NotFound', message: 'Site Engineer not found.' });
        return;
      }

      const policyError = validatePasswordPolicy(newPassword, { email: target.email, fullName: target.fullName });
      if (policyError) {
        res.status(400).json({ success: false, error: 'WeakPassword', message: policyError });
        return;
      }
      if (await verifyPassword(target.passwordHash, newPassword)) {
        res.status(400).json({ success: false, error: 'WeakPassword', message: 'New password must be different from the current password.' });
        return;
      }

      const passwordHash = await hashPassword(newPassword);
      await prisma.user.update({
        where: { id: target.id },
        data: { passwordHash, passwordChangedAt: new Date() },
      });

      await AuditService.record({
        action: 'PASSWORD_RESET_BY_ADMIN',
        entityType: 'USER',
        entityId: target.id,
        userId: admin.id,
        userEmail: admin.email,
        userRole: admin.role,
        ipAddress: req.ip,
        userAgent: req.headers['user-agent'],
        details: `Admin ${admin.fullName} reset the password of Site Engineer ${target.fullName} (${target.email}).`,
      });

      res.status(200).json({
        success: true,
        message: `Password updated for ${target.fullName}. They must sign in again.`,
        data: { id: target.id },
      });
    } catch (error) {
      console.error('[EngineerController.resetPassword error]');
      res.status(500).json({ success: false, error: 'InternalServerError', message: 'Failed to reset password.' });
    }
  }
}

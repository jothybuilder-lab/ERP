import { Request, Response } from 'express';
import { prisma } from '../lib/prisma';
import { verifyPassword, generateToken, hashPassword } from '../utils/crypto';
import { AuditService } from '../services/audit.service';
import { z } from 'zod';

const loginSchema = z.object({
  email: z.string().min(1).optional(),
  username: z.string().min(1).optional(),
  password: z.string().min(1),
}).refine(data => data.email || data.username, {
  message: 'Username or email is required.',
});

// Helper to auto-ensure default users exist in DB if wiped
async function ensureDefaultUsersExist() {
  const count = await prisma.user.count();
  if (count === 0) {
    const passwordHash = await hashPassword('SecurePass123!');
    await prisma.user.createMany({
      data: [
        {
          fullName: 'Managing Director (Admin)',
          email: 'admin@jyothibuilders.com',
          passwordHash,
          role: 'ADMIN',
          phone: '+91 94440 00001',
          isActive: true,
        },
        {
          fullName: 'R. Rajesh (Lead Site Engineer)',
          email: 'rajesh.site@jyothibuilders.com',
          passwordHash,
          role: 'SITE_ENGINEER',
          phone: '+91 98401 22334',
          isActive: true,
        },
      ],
    });
  }
}

export class AuthController {
  static async login(req: Request, res: Response): Promise<void> {
    try {
      await ensureDefaultUsersExist();

      const validation = loginSchema.safeParse(req.body);
      if (!validation.success) {
        res.status(400).json({
          success: false,
          error: 'BadRequest',
          message: 'Username / Email and password are required.',
          details: validation.error.format(),
        });
        return;
      }

      const rawIdentifier = (validation.data.email || validation.data.username || '').trim().toLowerCase();
      const baseName = rawIdentifier.replace(/@(jyothibuilders\.com|jothybuilder\.com)$/, '');
      const { password } = validation.data;

      // Resolve user by exact email, alias, or username shorthand
      let user = await prisma.user.findFirst({
        where: {
          OR: [
            { email: rawIdentifier },
            { email: `${baseName}@jothybuilder.com` },
            { email: `${baseName}@jyothibuilders.com` },
            ...(rawIdentifier.includes('rajesh')
              ? [
                  { email: 'rajesh.site@jyothibuilders.com' },
                  { email: 'rajesh@jyothibuilders.com' },
                  { email: 'rajesh.site@jothybuilder.com' },
                  { email: 'rajesh@jothybuilder.com' },
                ]
              : []),
            ...(rawIdentifier.includes('anand')
              ? [
                  { email: 'anand.site@jyothibuilders.com' },
                  { email: 'anand@jyothibuilders.com' },
                  { email: 'anand.site@jothybuilder.com' },
                  { email: 'anand@jothybuilder.com' },
                ]
              : []),
            ...(rawIdentifier === 'admin' || rawIdentifier.includes('admin')
              ? [
                  { email: 'admin@jyothibuilders.com' },
                  { email: 'admin@jothybuilder.com' },
                ]
              : []),
          ],
        },
      });

      // Fallback search if not found
      if (!user) {
        user = await prisma.user.findFirst({
          where: {
            email: { contains: rawIdentifier },
          },
        });
      }

      if (!user || !user.isActive) {
        res.status(401).json({
          success: false,
          error: 'Unauthorized',
          message: 'Invalid credentials or inactive account.',
        });
        return;
      }

      const isValid = await verifyPassword(user.passwordHash, password);
      if (!isValid) {
        res.status(401).json({
          success: false,
          error: 'Unauthorized',
          message: 'Invalid credentials.',
        });
        return;
      }

      const token = generateToken({
        userId: user.id,
        email: user.email,
        fullName: user.fullName,
        role: user.role as 'ADMIN' | 'SITE_ENGINEER',
      });

      // Set secure HTTP-only cookie
      res.cookie('token', token, {
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'lax',
        maxAge: 24 * 3600 * 1000, // 24 hours
      });

      // Record audit log
      await AuditService.record({
        action: 'LOGIN',
        entityType: 'USER',
        entityId: user.id,
        userId: user.id,
        userEmail: user.email,
        userRole: user.role,
        ipAddress: req.ip,
        userAgent: req.headers['user-agent'],
        details: `User ${user.fullName} logged in successfully as ${user.role}.`,
      });

      res.status(200).json({
        success: true,
        data: {
          user: {
            id: user.id,
            email: user.email,
            fullName: user.fullName,
            role: user.role,
            phone: user.phone,
          },
          token,
        },
      });
    } catch (error) {
      console.error('[AuthController.login error]:', error);
      res.status(500).json({
        success: false,
        error: 'InternalServerError',
        message: 'Authentication processing error.',
      });
    }
  }


  static async me(req: Request, res: Response): Promise<void> {
    if (!req.user) {
      res.status(401).json({ success: false, error: 'Unauthorized' });
      return;
    }

    const user = await prisma.user.findUnique({
      where: { id: req.user.id },
      select: { id: true, email: true, fullName: true, role: true, phone: true },
    });

    res.status(200).json({
      success: true,
      data: { user },
    });
  }

  static async logout(req: Request, res: Response): Promise<void> {
    if (req.user) {
      await AuditService.record({
        action: 'LOGOUT',
        entityType: 'USER',
        entityId: req.user.id,
        userId: req.user.id,
        userEmail: req.user.email,
        userRole: req.user.role,
        ipAddress: req.ip,
        userAgent: req.headers['user-agent'],
        details: `User ${req.user.fullName} signed out.`,
      });
    }

    res.clearCookie('token');
    res.status(200).json({
      success: true,
      message: 'Logged out successfully.',
    });
  }
}


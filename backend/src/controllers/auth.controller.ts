import { Request, Response } from 'express';
import { prisma, withRetry, isTransientConnectionError } from '../lib/prisma';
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

/**
 * Seeds default admin + site engineer accounts if the users table is empty.
 * Called once at server startup (server.ts), NOT on every login request.
 * Wrapped in withRetry so it survives Neon cold-start wake-up.
 */
export async function ensureDefaultUsersExist(): Promise<void> {
  try {
    const count = await withRetry(() => prisma.user.count());
    if (count === 0) {
      const passwordHash = await hashPassword('SecurePass123!');
      await withRetry(() =>
        prisma.user.createMany({
          data: [
            {
              fullName: 'Managing Director (Admin)',
              email: 'admin@jothybuilder.com',
              passwordHash,
              role: 'ADMIN',
              phone: '+91 94440 00001',
              isActive: true,
            },
            {
              fullName: 'R. Rajesh (Lead Site Engineer)',
              email: 'rajesh.site@jothybuilder.com',
              passwordHash,
              role: 'SITE_ENGINEER',
              phone: '+91 98401 22334',
              isActive: true,
            },
          ],
        })
      );
      console.log('[Auth] Default users seeded successfully.');
    }
  } catch (err) {
    // Non-fatal: log and continue — users may already exist or DB is unreachable
    console.error('[Auth] ensureDefaultUsersExist failed (non-fatal):', err);
  }
}

export class AuthController {
  static async login(req: Request, res: Response): Promise<void> {
    try {
      // NOTE: ensureDefaultUsersExist() is called at server startup (server.ts).
      // We do NOT call it here on every login — that caused the cold-start crash.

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
      const baseName = rawIdentifier.replace(/@(jothybuilders\.com|jothybuilder\.com)$/, '');
      const { password } = validation.data;

      // Resolve user by exact email, alias, or username shorthand
      // withRetry handles Neon cold-start: retries up to 5× with backoff
      let user = await withRetry(() =>
        prisma.user.findFirst({
          where: {
            OR: [
              { email: rawIdentifier },
              { email: `${baseName}@jothybuilder.com` },
              { email: `${baseName}@jothybuilders.com` },
              ...(rawIdentifier.includes('rajesh')
                ? [
                    { email: 'rajesh.site@jothybuilder.com' },
                    { email: 'rajesh@jothybuilder.com' },
                    { email: 'rajesh.site@jothybuilders.com' },
                    { email: 'rajesh@jothybuilders.com' },
                  ]
                : []),
              ...(rawIdentifier.includes('anand')
                ? [
                    { email: 'anand.site@jothybuilder.com' },
                    { email: 'anand@jothybuilder.com' },
                    { email: 'anand.site@jothybuilders.com' },
                    { email: 'anand@jothybuilders.com' },
                  ]
                : []),
              ...(rawIdentifier === 'admin' || rawIdentifier.includes('admin')
                ? [
                    { email: 'admin@jothybuilder.com' },
                    { email: 'admin@jothybuilders.com' },
                  ]
                : []),
            ],
          },
        })
      );

      // Fallback search if not found by alias
      if (!user) {
        user = await withRetry(() =>
          prisma.user.findFirst({
            where: {
              email: { contains: rawIdentifier },
            },
          })
        );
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

      // Record audit log (best-effort — do not block login response)
      AuditService.record({
        action: 'LOGIN',
        entityType: 'USER',
        entityId: user.id,
        userId: user.id,
        userEmail: user.email,
        userRole: user.role,
        ipAddress: req.ip,
        userAgent: req.headers['user-agent'],
        details: `User ${user.fullName} logged in successfully as ${user.role}.`,
      }).catch((err) => console.warn('[AuditService] Login audit failed:', err));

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

      // Surface a user-friendly 503 on transient DB connection errors (e.g. Neon still waking)
      if (isTransientConnectionError(error)) {
        res.status(503).json({
          success: false,
          error: 'ServiceUnavailable',
          message: 'Database is warming up. Please wait a moment and try again.',
        });
        return;
      }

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

    const user = await withRetry(() =>
      prisma.user.findUnique({
        where: { id: req.user!.id },
        select: { id: true, email: true, fullName: true, role: true, phone: true },
      })
    );

    res.status(200).json({
      success: true,
      data: { user },
    });
  }

  static async logout(req: Request, res: Response): Promise<void> {
    if (req.user) {
      AuditService.record({
        action: 'LOGOUT',
        entityType: 'USER',
        entityId: req.user.id,
        userId: req.user.id,
        userEmail: req.user.email,
        userRole: req.user.role,
        ipAddress: req.ip,
        userAgent: req.headers['user-agent'],
        details: `User ${req.user.fullName} signed out.`,
      }).catch((err) => console.warn('[AuditService] Logout audit failed:', err));
    }

    res.clearCookie('token');
    res.status(200).json({
      success: true,
      message: 'Logged out successfully.',
    });
  }
}

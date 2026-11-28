import { Request, Response } from 'express';
import { prisma, withRetry, isTransientConnectionError } from '../lib/prisma';
import { verifyPassword, generateToken, hashPassword } from '../utils/crypto';
import { validatePasswordPolicy } from '../utils/passwordPolicy';
import { lockoutRemainingSeconds, recordLoginFailure, clearLoginFailures } from '../utils/loginThrottle';
import { AuditService } from '../services/audit.service';
import { z } from 'zod';

const loginSchema = z.object({
  email: z.string().min(1).optional(),
  username: z.string().min(1).optional(),
  password: z.string().min(1),
}).refine(data => data.email || data.username, {
  message: 'Username or email is required.',
});

const changeOwnPasswordSchema = z.object({
  currentPassword: z.string().min(1).max(256),
  newPassword: z.string().min(1).max(256),
  confirmPassword: z.string().min(1).max(256),
});

export class AuthController {
  static async login(req: Request, res: Response): Promise<void> {
    try {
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
        // Partial-match shorthand (e.g. "rajesh") is only honoured when it identifies exactly ONE account,
        // so a short/ambiguous string can never be used to target an arbitrary user.
        if (rawIdentifier.length >= 3) {
          const matches = await withRetry(() =>
            prisma.user.findMany({ where: { email: { contains: rawIdentifier } }, take: 2 })
          );
          if (matches.length === 1) user = matches[0];
        }
      }

      if (!user || !user.isActive) {
        res.status(401).json({
          success: false,
          error: 'Unauthorized',
          message: 'Invalid credentials or inactive account.',
        });
        return;
      }

      const lockedFor = lockoutRemainingSeconds(user.id);
      if (lockedFor > 0) {
        res.setHeader('Retry-After', String(lockedFor));
        res.status(429).json({
          success: false,
          error: 'TooManyRequests',
          message: `Too many failed sign-in attempts for this account. Try again in ${Math.ceil(lockedFor / 60)} minute(s).`,
        });
        return;
      }

      const isValid = await verifyPassword(user.passwordHash, password);
      if (!isValid) {
        recordLoginFailure(user.id);
        res.status(401).json({
          success: false,
          error: 'Unauthorized',
          message: 'Invalid credentials.',
        });
        return;
      }

      clearLoginFailures(user.id);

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

  /**
   * Admin changes THEIR OWN password. The target is always the authenticated user (no id in the request).
   * Requires the current password; revokes all of this user's earlier tokens.
   */
  static async changeOwnPassword(req: Request, res: Response): Promise<void> {
    try {
      const parsed = changeOwnPasswordSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ success: false, error: 'BadRequest', message: 'Current password, new password and confirmation are required.' });
        return;
      }
      const { currentPassword, newPassword, confirmPassword } = parsed.data;

      if (newPassword !== confirmPassword) {
        res.status(400).json({ success: false, error: 'BadRequest', message: 'New password and confirmation do not match.' });
        return;
      }

      const user = await withRetry(() => prisma.user.findUnique({ where: { id: req.user!.id } }));
      if (!user || !user.isActive || user.role !== 'ADMIN') {
        res.status(403).json({ success: false, error: 'Forbidden', message: 'Access denied: Administrative privileges required.' });
        return;
      }

      // 400 (not 401) so the SPA does not mistake a wrong current password for an expired session.
      if (!(await verifyPassword(user.passwordHash, currentPassword))) {
        res.status(400).json({ success: false, error: 'BadRequest', message: 'Current password is incorrect.' });
        return;
      }

      const policyError = validatePasswordPolicy(newPassword, { email: user.email, fullName: user.fullName });
      if (policyError) {
        res.status(400).json({ success: false, error: 'WeakPassword', message: policyError });
        return;
      }
      if (await verifyPassword(user.passwordHash, newPassword)) {
        res.status(400).json({ success: false, error: 'WeakPassword', message: 'New password must be different from the current password.' });
        return;
      }

      const passwordHash = await hashPassword(newPassword);
      await withRetry(() =>
        prisma.user.update({ where: { id: user.id }, data: { passwordHash, passwordChangedAt: new Date() } })
      );

      await AuditService.record({
        action: 'PASSWORD_CHANGE_SELF',
        entityType: 'USER',
        entityId: user.id,
        userId: user.id,
        userEmail: user.email,
        userRole: user.role,
        ipAddress: req.ip,
        userAgent: req.headers['user-agent'],
        details: `Admin ${user.fullName} changed their own password.`,
      });

      res.clearCookie('token');
      res.status(200).json({
        success: true,
        message: 'Password changed successfully. Please sign in again with your new password.',
        data: { requiresReauth: true },
      });
    } catch (error) {
      console.error('[AuthController.changeOwnPassword error]');
      res.status(500).json({ success: false, error: 'InternalServerError', message: 'Failed to change password.' });
    }
  }
}

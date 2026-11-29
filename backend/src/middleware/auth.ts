import { Request, Response, NextFunction } from 'express';
import { verifyToken } from '../utils/crypto';
import { prisma } from '../lib/prisma';

export interface AuthenticatedUser {
  id: string;
  email: string;
  fullName: string;
  role: 'ADMIN' | 'SITE_ENGINEER';
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthenticatedUser;
    }
  }
}

/** Tokens are accepted ONLY from the Authorization header or the HTTP-only cookie - never from the URL. */
function extractToken(req: Request): string | undefined {
  if (req.headers.authorization) {
    const parts = req.headers.authorization.split(' ');
    if (parts.length === 2 && parts[0] === 'Bearer' && parts[1]) return parts[1];
  }
  return req.cookies?.token || undefined;
}

type Resolved = { ok: true; user: AuthenticatedUser } | { ok: false; message: string; missing?: boolean };

async function resolveUser(req: Request): Promise<Resolved> {
  const token = extractToken(req);
  if (!token) return { ok: false, missing: true, message: 'Authentication token is required to access this resource.' };

  const payload = verifyToken(token);
  if (!payload) return { ok: false, message: 'Invalid or expired session token. Please sign in again.' };

  // Verify user is still active in database (lookup by id, fallback to email if reseeded)
  const select = { id: true, email: true, fullName: true, role: true, isActive: true, passwordChangedAt: true } as const;
  let user = await prisma.user.findUnique({ where: { id: payload.userId }, select });
  if (!user && payload.email) user = await prisma.user.findUnique({ where: { email: payload.email }, select });

  if (!user || !user.isActive) return { ok: false, message: 'User account is deactivated or no longer exists.' };

  // Per-user session revocation: a token issued before the user's last password change is no longer valid.
  // Legacy tokens without `iat` are rejected too once the password has changed.
  if (user.passwordChangedAt) {
    const changedAtSec = Math.floor(user.passwordChangedAt.getTime() / 1000);
    if (!payload.iat || payload.iat < changedAtSec) {
      return { ok: false, message: 'Your password was changed. Please sign in again.' };
    }
  }

  const effectiveRole = (user.role?.toUpperCase() || payload.role?.toUpperCase() || 'SITE_ENGINEER') as 'ADMIN' | 'SITE_ENGINEER';
  return { ok: true, user: { id: user.id, email: user.email, fullName: user.fullName, role: effectiveRole } };
}

export async function authenticate(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const r = await resolveUser(req);
    if (!r.ok) {
      res.status(401).json({ success: false, error: 'Unauthorized', message: r.message });
      return;
    }
    req.user = r.user;
    next();
  } catch (error) {
    res.status(500).json({
      success: false,
      error: 'InternalServerError',
      message: 'Failed to authenticate user.',
    });
  }
}

/**
 * Identifies the caller when a valid credential is present but never rejects the request
 * (used by logout: it must always clear the cookie, yet should still attribute the audit entry).
 */
export async function authenticateOptional(req: Request, _res: Response, next: NextFunction): Promise<void> {
  try {
    const r = await resolveUser(req);
    if (r.ok) req.user = r.user;
  } catch {
    // identification is best-effort
  }
  next();
}

/**
 * Enforces strictly ADMIN authority.
 */
export function requireAdmin(req: Request, res: Response, next: NextFunction): void {
  if (!req.user) {
    res.status(401).json({
      success: false,
      error: 'Unauthorized',
      message: 'Authentication required.',
    });
    return;
  }

  if (req.user.role?.toUpperCase() !== 'ADMIN') {
    res.status(403).json({
      success: false,
      error: 'Forbidden',
      message: 'Access denied: Administrative privileges required.',
    });
    return;
  }

  next();
}

/**
 * Allows Site Engineer or Admin (since Admin can perform all operations available to Site Engineers).
 */
export function requireSiteEngineerOrAdmin(req: Request, res: Response, next: NextFunction): void {
  if (!req.user) {
    res.status(401).json({
      success: false,
      error: 'Unauthorized',
      message: 'Authentication required.',
    });
    return;
  }

  const role = req.user.role?.toUpperCase();
  if (role !== 'SITE_ENGINEER' && role !== 'ADMIN') {
    res.status(403).json({
      success: false,
      error: 'Forbidden',
      message: 'Access denied: Site Engineer or Admin authority required.',
    });
    return;
  }

  next();
}


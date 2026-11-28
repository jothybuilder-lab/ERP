import { Request, Response, NextFunction } from 'express';
import { verifyToken, TokenPayload } from '../utils/crypto';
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

export async function authenticate(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    let token: string | undefined;

    // Explicit Authorization header takes highest precedence over cookies
    if (req.headers.authorization) {
      const parts = req.headers.authorization.split(' ');
      if (parts.length === 2 && parts[0] === 'Bearer') {
        token = parts[1];
      }
    }

    if (!token && req.cookies?.token) {
      token = req.cookies.token;
    }

    if (!token && typeof req.query.token === 'string') {
      token = req.query.token;
    }

    if (!token) {
      res.status(401).json({
        success: false,
        error: 'Unauthorized',
        message: 'Authentication token is required to access this resource.',
      });
      return;
    }

    const payload = verifyToken(token);
    if (!payload) {
      res.status(401).json({
        success: false,
        error: 'Unauthorized',
        message: 'Invalid or expired session token. Please sign in again.',
      });
      return;
    }

    // Verify user is still active in database (lookup by id, fallback to email if reseeded)
    let user = await prisma.user.findUnique({
      where: { id: payload.userId },
      select: { id: true, email: true, fullName: true, role: true, isActive: true, passwordChangedAt: true },
    });

    if (!user && payload.email) {
      user = await prisma.user.findUnique({
        where: { email: payload.email },
        select: { id: true, email: true, fullName: true, role: true, isActive: true, passwordChangedAt: true },
      });
    }

    if (!user || !user.isActive) {
      res.status(401).json({
        success: false,
        error: 'Unauthorized',
        message: 'User account is deactivated or no longer exists.',
      });
      return;
    }

    // Per-user session revocation: a token issued before the user's last password change is no longer valid.
    // Legacy tokens without `iat` are rejected too once the password has changed.
    if (user.passwordChangedAt) {
      const changedAtSec = Math.floor(user.passwordChangedAt.getTime() / 1000);
      if (!payload.iat || payload.iat < changedAtSec) {
        res.status(401).json({
          success: false,
          error: 'Unauthorized',
          message: 'Your password was changed. Please sign in again.',
        });
        return;
      }
    }

    const effectiveRole = (user.role?.toUpperCase() || payload.role?.toUpperCase() || 'SITE_ENGINEER') as 'ADMIN' | 'SITE_ENGINEER';

    req.user = {
      id: user.id,
      email: user.email,
      fullName: user.fullName,
      role: effectiveRole,
    };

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


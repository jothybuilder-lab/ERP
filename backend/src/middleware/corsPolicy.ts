import { Request, Response, NextFunction, RequestHandler } from 'express';
import cors from 'cors';

/**
 * Strict CORS allowlist.
 *  - Allowed origins come from CORS_ORIGIN (comma-separated, exact match, trailing slash ignored).
 *  - http://localhost:5173 / :3000 (and 127.0.0.1) are added only when NODE_ENV !== 'production'.
 *  - Wildcards are never honoured, so credentials are never combined with `*`.
 *  - Requests with no Origin header (curl, health checks, server-to-server, same-origin GET) pass:
 *    CORS is a browser control, and those requests still need a valid token for protected routes.
 *  - A request carrying a non-allowlisted Origin is rejected with 403 before any route runs.
 */
const DEV_ORIGINS = [
  'http://localhost:5173',
  'http://localhost:3000',
  'http://127.0.0.1:5173',
  'http://127.0.0.1:3000',
];

function normalize(origin: string): string {
  return origin.trim().replace(/\/+$/, '').toLowerCase();
}

export function getAllowedOrigins(env: NodeJS.ProcessEnv = process.env): Set<string> {
  const configured = (env.CORS_ORIGIN || '')
    .split(',')
    .map(normalize)
    .filter((o) => o && o !== '*');
  const allowed = new Set(configured);
  if (env.NODE_ENV !== 'production') DEV_ORIGINS.forEach((o) => allowed.add(o));
  return allowed;
}

export function isOriginAllowed(origin: string | undefined, env: NodeJS.ProcessEnv = process.env): boolean {
  if (!origin) return true;
  return getAllowedOrigins(env).has(normalize(origin));
}

export function buildCorsMiddleware(): RequestHandler[] {
  const guard = (req: Request, res: Response, next: NextFunction) => {
    const origin = req.headers.origin;
    if (origin && !isOriginAllowed(origin)) {
      res.status(403).json({
        success: false,
        error: 'Forbidden',
        message: 'Origin not allowed by CORS policy.',
      });
      return;
    }
    next();
  };

  const handler = cors({
    // Evaluated per request so the allowlist reflects the current environment.
    origin: (origin, callback) => callback(null, isOriginAllowed(origin ?? undefined)),
    credentials: true,
  });

  return [guard, handler];
}

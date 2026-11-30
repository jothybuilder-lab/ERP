import rateLimit from 'express-rate-limit';
import { Request } from 'express';

/**
 * Rate limiters. Test suites skip them unless ENABLE_RATE_LIMIT_IN_TESTS=1 (used by the limiter tests).
 *
 * The client IP is req.ip, which Express derives from X-Forwarded-For only for the number of proxy hops
 * configured via `trust proxy` in app.ts (default 1 = Render's load balancer). Spoofed forwarded
 * headers beyond that hop count are ignored.
 */
const skipInTests = () => process.env.NODE_ENV === 'test' && process.env.ENABLE_RATE_LIMIT_IN_TESTS !== '1';

const body = (message: string) => ({ success: false, error: 'TooManyRequests', message });

/** Login brute-force guard per IP. Only FAILED attempts count, and the ceiling is generous so one shared
 *  site-office IP with many engineers is not locked out. Per-account protection lives in loginThrottle. */
export const loginIpLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: Number(process.env.LOGIN_MAX_FAILURES_PER_IP) || 40,
  skipSuccessfulRequests: true,
  standardHeaders: true,
  legacyHeaders: false,
  message: body('Too many failed sign-in attempts from this network. Please try again in 15 minutes.'),
  skip: skipInTests,
});

const perUser = (req: Request) => req.user?.id || req.ip || 'anonymous';

/** Admin changing their OWN password: verifies the current password, so keep guesses tightly bounded. */
export const selfPasswordChangeLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: Number(process.env.PASSWORD_CHANGE_MAX_ATTEMPTS) || 5,
  keyGenerator: perUser,
  standardHeaders: true,
  legacyHeaders: false,
  message: body('Too many password change attempts. Please wait 15 minutes and try again.'),
  skip: skipInTests,
});

/** Admin resetting Site Engineer passwords. */
export const engineerPasswordResetLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: Number(process.env.PASSWORD_RESET_MAX_PER_HOUR) || 30,
  keyGenerator: perUser,
  standardHeaders: true,
  legacyHeaders: false,
  message: body('Too many password reset requests. Please try again later.'),
  skip: skipInTests,
});

/** Full-data export is heavy: a handful per hour is plenty. */
export const exportAllLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: Number(process.env.EXPORT_ALL_MAX_PER_HOUR) || 10,
  keyGenerator: perUser,
  standardHeaders: true,
  legacyHeaders: false,
  message: body('Too many full-data exports. Please try again later.'),
  skip: skipInTests,
});

/** Google Drive OAuth initiation / callback / verification guard. */
export const googleOAuthLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: body('Too many Google Drive OAuth requests. Please try again in 15 minutes.'),
  skip: skipInTests,
});

export const googleBackupActionLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  keyGenerator: perUser,
  standardHeaders: true,
  legacyHeaders: false,
  message: body('Too many Google Drive configuration requests. Please wait a few minutes.'),
  skip: skipInTests,
});

/** GitHub Actions automation endpoints (continue calls loop for up to ~1 hour). */
export const backupAutomationLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 400,
  standardHeaders: true,
  legacyHeaders: false,
  message: body('Too many backup automation requests.'),
  skip: skipInTests,
});

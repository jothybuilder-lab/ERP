import { Router } from 'express';
import { AuthController } from '../controllers/auth.controller';
import { authenticate, requireAdmin } from '../middleware/auth';
import { loginIpLimiter, selfPasswordChangeLimiter } from '../middleware/rateLimiters';

const router = Router();

router.post('/login', loginIpLimiter, AuthController.login);
// Admin-only, applies to the authenticated account only (no target id accepted).
router.post('/change-password', authenticate, requireAdmin, selfPasswordChangeLimiter, AuthController.changeOwnPassword);
router.get('/me', authenticate, AuthController.me);
router.post('/logout', (req, res) => AuthController.logout(req, res));

export default router;


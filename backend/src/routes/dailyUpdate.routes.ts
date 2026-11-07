import { Router } from 'express';
import { DailyUpdateController } from '../controllers/dailyUpdate.controller';
import { authenticate, requireAdmin } from '../middleware/auth';

const router = Router();

router.use(authenticate);
router.use(requireAdmin);

router.get('/', DailyUpdateController.getSubmissions);

export default router;


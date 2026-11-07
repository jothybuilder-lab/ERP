import { Router } from 'express';
import { NotificationController } from '../controllers/notification.controller';
import { authenticate, requireAdmin } from '../middleware/auth';

const router = Router();

router.use(authenticate);
router.use(requireAdmin);

router.get('/', NotificationController.getNotifications);
router.post('/:id/dismiss', NotificationController.dismissNotification);

export default router;


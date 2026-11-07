import { Router } from 'express';
import { ProjectUpdateController } from '../controllers/projectUpdate.controller';
import { authenticate } from '../middleware/auth';

const router = Router();

router.use(authenticate);

router.get('/', ProjectUpdateController.getUpdates);
router.post('/', ProjectUpdateController.createUpdate);
router.get('/:projectId', ProjectUpdateController.getProjectHistory);

export default router;


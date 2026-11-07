import { Router } from 'express';
import { EngineerController } from '../controllers/engineer.controller';
import { authenticate, requireAdmin } from '../middleware/auth';

const router = Router();

// All Site Engineer management endpoints strictly require ADMIN privileges
router.use(authenticate);
router.use(requireAdmin);

router.get('/', EngineerController.getEngineers);
router.post('/', EngineerController.createEngineer);
router.put('/:id', EngineerController.updateEngineer);
router.patch('/:id/status', EngineerController.toggleStatus);
router.post('/:id/assign', EngineerController.assignProjects);

export default router;


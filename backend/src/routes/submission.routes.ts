import { Router } from 'express';
import { authenticate } from '../middleware/auth';
import { SubmissionController } from '../controllers/submission.controller';

const router = Router();

// GET /api/submissions/my - Unified activity history for authenticated user
router.get('/my', authenticate, SubmissionController.getMySubmissions);

export default router;

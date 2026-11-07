import { Router } from 'express';
import { LabourController } from '../controllers/labour.controller';
import { authenticate, requireAdmin } from '../middleware/auth';

const router = Router();

router.use(authenticate);

// Get labour records (Admin: all, Site Engineer: assigned projects)
router.get('/', LabourController.getLabourRecords);

// Create labour record (Admin or assigned Site Engineer)
router.post('/', LabourController.createLabourRecord);

// Update/correct labour record: Strictly Admin
router.put('/:id', requireAdmin, LabourController.updateLabourRecord);

// Delete labour record: Strictly Admin
router.delete('/:id', requireAdmin, LabourController.deleteLabourRecord);

// Disburse labour wage payout: Strictly Admin
router.patch('/:id/disburse', requireAdmin, LabourController.disburseLabourPayment);
router.post('/:id/disburse', requireAdmin, LabourController.disburseLabourPayment);

export default router;

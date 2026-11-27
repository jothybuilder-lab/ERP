import { Router } from 'express';
import { LabourController } from '../controllers/labour.controller';
import { authenticate, requireAdmin, requireSiteEngineerOrAdmin } from '../middleware/auth';

const router = Router();

router.use(authenticate);

// Get labour records (Admin: all, Site Engineer: assigned projects)
router.get('/', LabourController.getLabourRecords);

// Create labour record (Admin or Site Engineer) — always starts PENDING approval
router.post('/', requireSiteEngineerOrAdmin, LabourController.createLabourRecord);

// Update/correct labour record: Strictly Admin (cannot change approval/payment status)
router.put('/:id', requireAdmin, LabourController.updateLabourRecord);

// Delete labour record: Admin, or Site Engineer for their own unapproved records
router.delete('/:id', requireSiteEngineerOrAdmin, LabourController.deleteLabourRecord);

// Approve labour record (does NOT disburse): Strictly Admin
router.patch('/:id/approve', requireAdmin, LabourController.approveLabourRecord);
router.post('/:id/approve', requireAdmin, LabourController.approveLabourRecord);

// Disburse wages for an APPROVED record: Strictly Admin
router.patch('/:id/disburse', requireAdmin, LabourController.disburseLabourPayment);
router.post('/:id/disburse', requireAdmin, LabourController.disburseLabourPayment);

// Reject labour record: Strictly Admin
router.patch('/:id/reject', requireAdmin, LabourController.rejectLabourRecord);
router.post('/:id/reject', requireAdmin, LabourController.rejectLabourRecord);

// Update status (Approve/Reject/Disburse): Strictly Admin
router.patch('/:id/status', requireAdmin, LabourController.updateLabourStatus);
router.post('/:id/status', requireAdmin, LabourController.updateLabourStatus);

export default router;

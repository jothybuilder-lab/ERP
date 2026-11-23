import { Router } from 'express';
import { MaterialController } from '../controllers/material.controller';
import { authenticate, requireAdmin, requireSiteEngineerOrAdmin } from '../middleware/auth';

const router = Router();

// List materials (with filters by project, category, verification, payment)
router.get('/', authenticate, MaterialController.getMaterials);

// Category Analytics
router.get('/analytics', authenticate, MaterialController.getCategoryAnalytics);

// Create material record: Admin or Site Engineer
router.post('/', authenticate, requireSiteEngineerOrAdmin, MaterialController.createMaterial);

// Get lifecycle history
router.get('/:materialId/history', authenticate, MaterialController.getMaterialHistory);

// Delete material record: Site Engineer pre-verification only; Admin any status
router.delete('/:materialId', authenticate, MaterialController.deleteMaterial);

// Verify material delivery: Strictly Admin
router.post('/:materialId/verify', authenticate, requireAdmin, MaterialController.verifyMaterial);
router.patch('/:materialId/verify', authenticate, requireAdmin, MaterialController.verifyMaterial);

// Reject material delivery: Strictly Admin
router.post('/:materialId/reject', authenticate, requireAdmin, MaterialController.rejectMaterial);
router.patch('/:materialId/reject', authenticate, requireAdmin, MaterialController.rejectMaterial);

// Status route: Strictly Admin (handles both VERIFIED and REJECTED via PATCH or POST)
router.patch('/:materialId/status', authenticate, requireAdmin, MaterialController.updateMaterialStatus);
router.post('/:materialId/status', authenticate, requireAdmin, MaterialController.updateMaterialStatus);

// Confirm payment to supplier: Strictly Admin (separate from verification)
router.post('/:materialId/confirm-payment', authenticate, requireAdmin, MaterialController.confirmPayment);
router.post('/:materialId/payment', authenticate, requireAdmin, MaterialController.confirmPayment);
router.patch('/:materialId/payment', authenticate, requireAdmin, MaterialController.confirmPayment);

export default router;


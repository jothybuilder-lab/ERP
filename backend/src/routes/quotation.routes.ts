import { Router } from 'express';
import { QuotationController } from '../controllers/quotation.controller';
import { authenticate, requireAdmin } from '../middleware/auth';

const router = Router();

// Strictly ADMIN only: Site Engineers must NEVER access quotation generator or amounts
router.use(authenticate);
router.use(requireAdmin);

// Create new quotation
router.post('/', QuotationController.createQuotation);

// List quotations by project
router.get('/', QuotationController.getQuotations);

// Get single quotation details
router.get('/:id', QuotationController.getQuotationById);

// Download PDF as attachment
router.get('/:id/pdf', QuotationController.downloadPdf);

// Stream inline PDF for preview
router.get('/:id/preview', QuotationController.previewPdf);

// Accept quotation: Strictly Admin
router.post('/:id/accept', QuotationController.acceptQuotation);

// Link / unlink a quotation to an Extra Package of the same project: Strictly Admin
router.patch('/:id/package', QuotationController.linkToPackage);

export default router;


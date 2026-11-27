import { Router } from 'express';
import { ReportController } from '../controllers/report.controller';
import { authenticate, requireAdmin } from '../middleware/auth';

const router = Router();

// Reports & Exports are Admin-only: Site Engineers are blocked at the API level, not just in the UI.
// (PDF / Excel generation itself is unchanged.)
router.use(authenticate);
router.use(requireAdmin);

// Get structured JSON report data
router.get('/data', ReportController.getReportData);

// Download PDF report
router.get('/pdf', ReportController.downloadPdf);

// Stream inline PDF report for preview
router.get('/preview', ReportController.previewPdf);

// Download Excel (.xlsx) report
router.get('/excel', ReportController.downloadExcel);

export default router;


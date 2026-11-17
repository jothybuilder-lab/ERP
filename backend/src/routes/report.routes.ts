import { Router } from 'express';
import { ReportController } from '../controllers/report.controller';
import { authenticate, requireAdmin } from '../middleware/auth';

const router = Router();

// Strictly ADMIN only: Site Engineers must NEVER access corporate reports & exports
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


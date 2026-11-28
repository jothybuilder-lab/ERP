import { Router } from 'express';
import { ReportController } from '../controllers/report.controller';
import { ExportAllController } from '../controllers/exportAll.controller';
import { authenticate, requireAdmin } from '../middleware/auth';
import { exportAllLimiter } from '../middleware/rateLimiters';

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

// Admin-only, multi-sheet export of all business data (streamed; not a database backup)
router.get('/export-all', exportAllLimiter, ExportAllController.download);

export default router;


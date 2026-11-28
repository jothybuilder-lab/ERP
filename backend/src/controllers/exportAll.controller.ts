import { Request, Response } from 'express';
import { ExportAllService } from '../services/exportAll.service';
import { AuditService } from '../services/audit.service';

export class ExportAllController {
  /**
   * GET /api/reports/export-all  (router enforces authenticate + requireAdmin; re-checked here defensively)
   * Streams one multi-sheet .xlsx. Nothing is written to disk and no download URL is created.
   */
  static async download(req: Request, res: Response): Promise<void> {
    const user = req.user;
    if (!user || user.role !== 'ADMIN') {
      res.status(403).json({ success: false, error: 'Forbidden', message: 'Access denied: Administrative privileges required.' });
      return;
    }

    const stamp = new Date().toISOString().slice(0, 10);
    const filename = `JothyBuilder-Full-Data-Export-${stamp}.xlsx`;
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('Cache-Control', 'no-store, private');
    res.setHeader('X-Content-Type-Options', 'nosniff');

    try {
      const result = await ExportAllService.streamWorkbook(res, user.fullName);
      // Counts only — never the exported content.
      await AuditService.record({
        action: 'EXPORT_ALL_DATA',
        entityType: 'EXPORT',
        userId: user.id,
        userEmail: user.email,
        userRole: user.role,
        ipAddress: req.ip,
        userAgent: req.headers['user-agent'],
        details: `Admin ${user.fullName} exported all business data (${result.totalRows} rows across ${Object.keys(result.sheets).length} worksheets).`,
      });
      console.log(`[Export] Full data export by admin ${user.id}: ${result.totalRows} rows.`);
    } catch (error: any) {
      console.error('[Export] Full data export failed:', error?.message);
      if (!res.headersSent) {
        res.removeHeader('Content-Disposition');
        res.status(500).json({ success: false, error: 'InternalServerError', message: 'Failed to generate the export.' });
      } else {
        // Headers/partial body already sent: abort the connection so the client sees a failed download
        // rather than a silently truncated workbook.
        res.destroy(error);
      }
    }
  }
}

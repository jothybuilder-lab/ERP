import { Request, Response } from 'express';
import { ReportService, ReportType, ReportPeriod } from '../services/report.service';
import { prisma } from '../lib/prisma';

export class ReportController {
  /**
   * Helper to verify Site Engineer project assignment and report permissions
   */
  private static async verifyAccess(
    userId: string,
    userRole: 'ADMIN' | 'SITE_ENGINEER',
    projectId: string,
    reportType: ReportType
  ): Promise<boolean> {
    if (userRole === 'ADMIN') return true;

    // Site Engineers cannot access commercial client billing report
    if (reportType === 'CLIENT_PAYMENTS') return false;

    // Verify assigned to project
    const assignment = await prisma.projectAssignment.findUnique({
      where: {
        projectId_userId: { projectId, userId },
      },
    });

    return !!assignment;
  }

  /**
   * Get structured report data in JSON format for preview & charts
   */
  static async getReportData(req: Request, res: Response): Promise<void> {
    try {
      const user = req.user!;
      const { projectId, reportType, period, date, startDate, endDate } = req.query;

      if (!projectId || typeof projectId !== 'string') {
        res.status(400).json({ success: false, error: 'BadRequest', message: 'projectId is required.' });
        return;
      }

      if (!reportType || typeof reportType !== 'string') {
        res.status(400).json({ success: false, error: 'BadRequest', message: 'reportType is required.' });
        return;
      }

      const hasAccess = await ReportController.verifyAccess(
        user.id,
        user.role,
        projectId,
        reportType.toUpperCase() as ReportType
      );

      if (!hasAccess) {
        res.status(403).json({
          success: false,
          error: 'Forbidden',
          message: 'Access denied: You do not have permission to view this project report.',
        });
        return;
      }

      const data = await ReportService.getReportData(
        {
          projectId,
          reportType: reportType.toUpperCase() as ReportType,
          period: (period as ReportPeriod) || 'all',
          date: typeof date === 'string' ? date : undefined,
          startDate: typeof startDate === 'string' ? startDate : undefined,
          endDate: typeof endDate === 'string' ? endDate : undefined,
        },
        user.role
      );

      res.status(200).json({
        success: true,
        data,
      });
    } catch (error: any) {
      console.error('Error fetching report data:', error);
      res.status(500).json({
        success: false,
        error: 'InternalServerError',
        message: error.message || 'Failed to generate report.',
      });
    }
  }

  /**
   * Download official formatted PDF Report
   */
  static async downloadPdf(req: Request, res: Response): Promise<void> {
    try {
      const user = req.user!;
      const { projectId, reportType, period, date, startDate, endDate } = req.query;

      if (!projectId || typeof projectId !== 'string' || !reportType || typeof reportType !== 'string') {
        res.status(400).json({ success: false, error: 'BadRequest', message: 'projectId and reportType are required.' });
        return;
      }

      const hasAccess = await ReportController.verifyAccess(
        user.id,
        user.role,
        projectId,
        reportType.toUpperCase() as ReportType
      );

      if (!hasAccess) {
        res.status(403).json({ success: false, error: 'Forbidden', message: 'Access denied.' });
        return;
      }

      const buffer = await ReportService.generatePdf(
        {
          projectId,
          reportType: reportType.toUpperCase() as ReportType,
          period: (period as ReportPeriod) || 'all',
          date: typeof date === 'string' ? date : undefined,
          startDate: typeof startDate === 'string' ? startDate : undefined,
          endDate: typeof endDate === 'string' ? endDate : undefined,
        },
        user.role
      );

      const filename = `JyothiBuilders-${reportType}-${period || 'all'}-${Date.now()}.pdf`;
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.setHeader('Content-Length', buffer.length);
      res.end(buffer);
    } catch (error: any) {
      console.error('Error generating PDF report:', error);
      res.status(500).json({ success: false, error: 'InternalServerError', message: error.message });
    }
  }

  /**
   * Preview inline PDF Report
   */
  static async previewPdf(req: Request, res: Response): Promise<void> {
    try {
      const user = req.user!;
      const { projectId, reportType, period, date, startDate, endDate } = req.query;

      if (!projectId || typeof projectId !== 'string' || !reportType || typeof reportType !== 'string') {
        res.status(400).json({ success: false, error: 'BadRequest', message: 'projectId and reportType are required.' });
        return;
      }

      const hasAccess = await ReportController.verifyAccess(
        user.id,
        user.role,
        projectId,
        reportType.toUpperCase() as ReportType
      );

      if (!hasAccess) {
        res.status(403).json({ success: false, error: 'Forbidden', message: 'Access denied.' });
        return;
      }

      const buffer = await ReportService.generatePdf(
        {
          projectId,
          reportType: reportType.toUpperCase() as ReportType,
          period: (period as ReportPeriod) || 'all',
          date: typeof date === 'string' ? date : undefined,
          startDate: typeof startDate === 'string' ? startDate : undefined,
          endDate: typeof endDate === 'string' ? endDate : undefined,
        },
        user.role
      );

      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `inline; filename="Preview-${reportType}.pdf"`);
      res.setHeader('Content-Length', buffer.length);
      res.end(buffer);
    } catch (error: any) {
      console.error('Error previewing PDF report:', error);
      res.status(500).json({ success: false, error: 'InternalServerError', message: error.message });
    }
  }

  /**
   * Download official formatted Excel (.xlsx) Report
   */
  static async downloadExcel(req: Request, res: Response): Promise<void> {
    try {
      const user = req.user!;
      const { projectId, reportType, period, date, startDate, endDate } = req.query;

      if (!projectId || typeof projectId !== 'string' || !reportType || typeof reportType !== 'string') {
        res.status(400).json({ success: false, error: 'BadRequest', message: 'projectId and reportType are required.' });
        return;
      }

      const hasAccess = await ReportController.verifyAccess(
        user.id,
        user.role,
        projectId,
        reportType.toUpperCase() as ReportType
      );

      if (!hasAccess) {
        res.status(403).json({ success: false, error: 'Forbidden', message: 'Access denied.' });
        return;
      }

      const buffer = await ReportService.generateExcel(
        {
          projectId,
          reportType: reportType.toUpperCase() as ReportType,
          period: (period as ReportPeriod) || 'all',
          date: typeof date === 'string' ? date : undefined,
          startDate: typeof startDate === 'string' ? startDate : undefined,
          endDate: typeof endDate === 'string' ? endDate : undefined,
        },
        user.role
      );

      const filename = `JyothiBuilders-${reportType}-${period || 'all'}-${Date.now()}.xlsx`;
      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      );
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.setHeader('Content-Length', buffer.length);
      res.end(buffer);
    } catch (error: any) {
      console.error('Error generating Excel report:', error);
      res.status(500).json({ success: false, error: 'InternalServerError', message: error.message });
    }
  }
}


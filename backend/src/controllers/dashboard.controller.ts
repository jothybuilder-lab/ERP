import { Request, Response } from 'express';
import { FinanceService } from '../services/finance.service';
import { isSchemaDriftError, SCHEMA_DRIFT_MESSAGE } from '../lib/schemaDrift';

export class DashboardController {
  /**
   * Get complete executive overview for Admin Dashboard.
   * Access: Strictly ADMIN only.
   */
  static async getOverview(req: Request, res: Response): Promise<void> {
    try {
      const [overview, paymentOverview] = await Promise.all([
        FinanceService.getAdminDashboardOverview(),
        FinanceService.getPaymentOverview(),
      ]);
      res.status(200).json({
        success: true,
        data: { ...overview, paymentOverview },
      });
    } catch (error) {
      console.error('Error fetching dashboard overview:', error);
      if (isSchemaDriftError(error)) {
        // Code is newer than the database: report exactly what is missing instead of a generic failure.
        res.status(503).json({
          success: false,
          error: 'DatabaseSchemaOutdated',
          message: SCHEMA_DRIFT_MESSAGE,
        });
        return;
      }
      res.status(500).json({
        success: false,
        error: 'InternalServerError',
        message: 'Failed to generate dashboard overview.',
      });
    }
  }

  /**
   * Get detailed drilldown records for a specific material category (e.g. Cement, Sand, Steel, Bricks)
   * Triggered when Admin clicks a material category slice or list item in the dashboard.
   */
  static async getMaterialDrilldown(req: Request, res: Response): Promise<void> {
    try {
      const { category, projectId } = req.query;

      if (!category || typeof category !== 'string') {
        res.status(400).json({
          success: false,
          error: 'BadRequest',
          message: 'Category parameter is required.',
        });
        return;
      }

      const drilldown = await FinanceService.getMaterialCategoryDrilldown(
        category,
        typeof projectId === 'string' ? projectId : undefined,
        typeof req.query.workPackageId === 'string' ? req.query.workPackageId : null
      );

      res.status(200).json({
        success: true,
        data: drilldown,
      });
    } catch (error) {
      console.error('Error in material drilldown:', error);
      res.status(500).json({
        success: false,
        error: 'InternalServerError',
        message: 'Failed to fetch material category drilldown.',
      });
    }
  }

  /**
   * Get detailed drilldown records for a specific expense category (e.g. TRANSPORT, FUEL, FOOD)
   */
  static async getExpenseDrilldown(req: Request, res: Response): Promise<void> {
    try {
      const { category, projectId } = req.query;

      if (!category || typeof category !== 'string') {
        res.status(400).json({
          success: false,
          error: 'BadRequest',
          message: 'Category parameter is required.',
        });
        return;
      }

      const drilldown = await FinanceService.getExpenseCategoryDrilldown(
        category,
        typeof projectId === 'string' ? projectId : undefined,
        typeof req.query.workPackageId === 'string' ? req.query.workPackageId : null
      );

      res.status(200).json({
        success: true,
        data: drilldown,
      });
    } catch (error) {
      console.error('Error in expense drilldown:', error);
      res.status(500).json({
        success: false,
        error: 'InternalServerError',
        message: 'Failed to fetch expense category drilldown.',
      });
    }
  }

  /**
   * Financial details of one workspace of a project: the main project (default) or
   * ?workPackageId=<id> for one Extra Work Package (must belong to this project).
   */
  static async getProjectFinancials(req: Request, res: Response): Promise<void> {
    try {
      const { projectId } = req.params;
      const workPackageId = typeof req.query.workPackageId === 'string' ? req.query.workPackageId : null;

      const summary = await FinanceService.calculateProjectFinancials(projectId, workPackageId);
      if (!summary) {
        res.status(404).json({
          success: false,
          error: 'NotFound',
          message: workPackageId ? 'Extra Work Package not found in this project.' : 'Project not found.',
        });
        return;
      }

      const paymentOverview = await FinanceService.getPaymentOverview(projectId, summary.workspace.workPackageId);
      res.status(200).json({
        success: true,
        data: { ...summary, paymentOverview },
      });
    } catch (error) {
      console.error('Error fetching project financials:', error);
      res.status(500).json({
        success: false,
        error: 'InternalServerError',
        message: 'Failed to fetch project financials.',
      });
    }
  }
}


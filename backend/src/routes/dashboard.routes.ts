import { Router } from 'express';
import { DashboardController } from '../controllers/dashboard.controller';
import { authenticate, requireAdmin } from '../middleware/auth';

const router = Router();

// All dashboard endpoints require authentication and ADMIN role
router.use(authenticate);
router.use(requireAdmin);

// Executive overview with metrics, alerts, project breakdowns, and chart datasets
router.get('/overview', DashboardController.getOverview);

// Drilldown endpoints for interactive charts
router.get('/drilldown/materials', DashboardController.getMaterialDrilldown);
router.get('/drilldown/expenses', DashboardController.getExpenseDrilldown);

// Single project financial summary
router.get('/project/:projectId', DashboardController.getProjectFinancials);

export default router;


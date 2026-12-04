import { Router } from 'express';
import { ProjectController } from '../controllers/project.controller';
import { authenticate, requireAdmin } from '../middleware/auth';
import { authorizeProjectAccess } from '../middleware/projectAuth';

const router = Router();

// List projects: Admin gets all; Site Engineer gets only assigned projects
router.get('/', authenticate, ProjectController.getProjects);

// List available Site Engineers for project allocation (MUST be before /:projectId)
router.get('/engineers/list', authenticate, requireAdmin, ProjectController.getSiteEngineers);

// Get single project details (enforces project assignment for Site Engineers)
router.get(
  '/:projectId',
  authenticate,
  authorizeProjectAccess('projectId'),
  ProjectController.getProjectById
);

// Create project with embedded client and financial baseline: Strictly Admin
router.post('/', authenticate, requireAdmin, ProjectController.createProject);

// Update project status ("Not Started", "Ongoing", "Completed"): Strictly Admin
router.patch(
  '/:projectId/status',
  authenticate,
  requireAdmin,
  ProjectController.updateProjectStatus
);

// Update project accepted contract amount: Strictly Admin
router.patch(
  '/:projectId/contract-amount',
  authenticate,
  requireAdmin,
  ProjectController.updateContractAmount
);

// Increase allocated budget with audit trail & reason: Strictly Admin
router.post(
  '/:projectId/budget/increase',
  authenticate,
  requireAdmin,
  ProjectController.increaseAllocatedBudget
);

// Assign Site Engineer to project: Strictly Admin
router.post(
  '/:projectId/assign',
  authenticate,
  requireAdmin,
  ProjectController.assignEngineer
);

// ---------------------------------------------------------------------------
// Extra Work Packages (WorkPackage) — independent financial workspaces; all financial operations are strictly Admin
// ---------------------------------------------------------------------------
router.get('/:projectId/work-packages', authenticate, requireAdmin, ProjectController.listWorkPackages);
router.post('/:projectId/work-packages', authenticate, requireAdmin, ProjectController.createWorkPackage);
router.get('/:projectId/work-packages/:workPackageId', authenticate, requireAdmin, ProjectController.getWorkPackage);
router.patch('/:projectId/work-packages/:workPackageId', authenticate, requireAdmin, ProjectController.updateWorkPackage);
router.post('/:projectId/work-packages/:workPackageId/archive', authenticate, requireAdmin, ProjectController.archiveWorkPackage);
router.post('/:projectId/work-packages/:workPackageId/restore', authenticate, requireAdmin, ProjectController.restoreWorkPackage);
router.delete('/:projectId/work-packages/:workPackageId', authenticate, requireAdmin, ProjectController.deleteWorkPackage);

// Financial report for an Extra Package contains quoted value / budget: Admin only
router.get(
  '/:projectId/work-packages/:workPackageId/report',
  authenticate,
  requireAdmin,
  ProjectController.getWorkPackageReport
);

export default router;

import { Router } from 'express';
import { GoogleDriveBackupController } from '../controllers/googleDriveBackup.controller';
import { BackupSystemController as B, requireAutomationToken } from '../controllers/backupSystem.controller';
import { authenticate, requireAdmin } from '../middleware/auth';
import { backupAutomationLimiter, googleBackupActionLimiter, googleOAuthLimiter } from '../middleware/rateLimiters';

const router = Router();

// Google redirects the browser directly here; authentication relies on single-use DB cryptographic state.
router.get('/google/callback', googleOAuthLimiter, GoogleDriveBackupController.callback);

// GitHub Actions automation: secret-token auth, status-only responses (no business data).
router.post('/automation/nightly', backupAutomationLimiter, requireAutomationToken, B.automationNightly);
router.post('/automation/runs/:runId/continue', backupAutomationLimiter, requireAutomationToken, B.automationContinue);
router.get('/automation/runs/:runId', backupAutomationLimiter, requireAutomationToken, B.automationStatus);

// Every other backup route strictly requires an active Administrator session.
router.use(authenticate, requireAdmin);

router.get('/google/connect', googleOAuthLimiter, GoogleDriveBackupController.connect);
router.get('/google/status', GoogleDriveBackupController.status);
router.post('/google/verify-folder', googleBackupActionLimiter, GoogleDriveBackupController.verifyFolder);
router.get('/google/picker-config', GoogleDriveBackupController.pickerConfig);
router.post('/google/folder', googleBackupActionLimiter, GoogleDriveBackupController.selectFolder);
router.post('/google/disconnect', googleBackupActionLimiter, GoogleDriveBackupController.disconnect);

// Backup system (Stage 2-4)
router.get('/system/dashboard', B.dashboard);
router.get('/system/runs', B.runs);
router.get('/system/runs/:runId', B.runDetail);
router.get('/system/files', B.files);
router.get('/system/anomalies', B.anomalies);
router.post('/system/runs', googleBackupActionLimiter, B.runNow);
router.post('/system/runs/:runId/retry', googleBackupActionLimiter, B.retry);
router.post('/system/runs/:runId/resume', googleBackupActionLimiter, B.resume);
router.post('/system/runs/:runId/abandon', googleBackupActionLimiter, B.abandon);
router.post('/system/anomalies/:anomalyId/resolve', googleBackupActionLimiter, B.resolve);
router.post('/system/scan-unknown', googleBackupActionLimiter, B.scanUnknown);
router.post('/system/enable', googleBackupActionLimiter, B.enable);
router.post('/system/disable', googleBackupActionLimiter, B.disable);
router.post('/system/incarnation/rotate', googleBackupActionLimiter, B.rotate);

export default router;

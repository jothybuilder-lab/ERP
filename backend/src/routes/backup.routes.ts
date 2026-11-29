import { Router } from 'express';
import { GoogleDriveBackupController } from '../controllers/googleDriveBackup.controller';
import { authenticate, requireAdmin } from '../middleware/auth';
import { googleBackupActionLimiter, googleOAuthLimiter } from '../middleware/rateLimiters';

const router = Router();

// Google redirects the browser directly here; authentication relies on single-use DB cryptographic state.
router.get('/google/callback', googleOAuthLimiter, GoogleDriveBackupController.callback);

// Every other backup connection route strictly requires an active Administrator session.
router.use(authenticate, requireAdmin);

router.get('/google/connect', googleOAuthLimiter, GoogleDriveBackupController.connect);
router.get('/google/status', GoogleDriveBackupController.status);
router.post('/google/verify-folder', googleBackupActionLimiter, GoogleDriveBackupController.verifyFolder);
router.get('/google/picker-config', GoogleDriveBackupController.pickerConfig);
router.post('/google/folder', googleBackupActionLimiter, GoogleDriveBackupController.selectFolder);
router.post('/google/disconnect', googleBackupActionLimiter, GoogleDriveBackupController.disconnect);

export default router;

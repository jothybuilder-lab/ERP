import { Request, Response } from 'express';
import { z } from 'zod';
import {
  AuditActorContext,
  GoogleDriveAuthService,
  GoogleOAuthError,
} from '../services/googleDriveAuth.service';

const connectQuerySchema = z.object({
  response: z.enum(['redirect', 'json']).optional(),
  returnOrigin: z.string().trim().max(255).optional(),
});

const folderBodySchema = z.object({
  folderId: z
    .string()
    .trim()
    .regex(/^[a-zA-Z0-9_-]{5,128}$/, 'Invalid Google Drive folder ID.'),
});

function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function wantsJsonResponse(req: Request): boolean {
  if (req.query.format === 'json') return true;
  const accept = String(req.headers.accept || '').toLowerCase();
  return accept.includes('application/json') && !accept.includes('text/html');
}

function getActor(req: Request): AuditActorContext {
  const u = req.user!;
  return {
    userId: u.id,
    userEmail: u.email,
    userRole: u.role,
    ipAddress: req.ip,
    userAgent: req.headers['user-agent'],
  };
}

function assertAdmin(req: Request, res: Response): boolean {
  if (!req.user) {
    res.status(401).json({ success: false, error: 'Unauthorized', message: 'Authentication required.' });
    return false;
  }
  if (req.user.role?.toUpperCase() !== 'ADMIN') {
    res.status(403).json({
      success: false,
      error: 'Forbidden',
      message: 'Access denied: Administrative privileges required.',
    });
    return false;
  }
  return true;
}

function handleError(res: Response, err: unknown, fallbackMsg: string): void {
  if (err instanceof GoogleOAuthError) {
    res.status(err.statusCode).json({
      success: false,
      error: err.code,
      message: err.message,
    });
    return;
  }
  console.error(`[GoogleDriveBackup] ${fallbackMsg}:`, err instanceof Error ? err.message : 'Unexpected error');
  res.status(500).json({
    success: false,
    error: 'InternalServerError',
    message: fallbackMsg,
  });
}

function renderCallbackHtml(opts: {
  ok: boolean;
  title: string;
  message: string;
  details?: Array<[string, string]>;
}): string {
  const rows = (opts.details || [])
    .map(
      ([k, v]) =>
        `<tr><th style="text-align:left;padding:6px 10px;color:#475569;font-size:12px;">${escapeHtml(k)}</th>` +
        `<td style="padding:6px 10px;color:#0f172a;font-size:12px;font-weight:600;">${escapeHtml(v)}</td></tr>`
    )
    .join('');

  const accent = opts.ok ? '#059669' : '#dc2626';
  const bg = opts.ok ? '#ecfdf5' : '#fef2f2';

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>Jothy Builder ERP — Google Drive Connection</title>
</head>
<body style="font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:#f8fafc;margin:0;padding:32px;color:#0f172a;">
  <main style="max-width:560px;margin:24px auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:16px;padding:24px;box-shadow:0 4px 16px rgba(15,23,42,0.06);">
    <div style="display:inline-block;padding:4px 10px;border-radius:999px;background:${bg};color:${accent};font-size:11px;font-weight:700;letter-spacing:0.04em;text-transform:uppercase;">
      ${opts.ok ? 'Connection Complete' : 'Connection Error'}
    </div>
    <h1 style="margin:12px 0 6px;font-size:20px;">${escapeHtml(opts.title)}</h1>
    <p style="margin:0 0 16px;font-size:13px;line-height:1.5;color:#475569;">${escapeHtml(opts.message)}</p>
    ${rows ? `<table style="width:100%;border-collapse:collapse;background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;margin-bottom:16px;">${rows}</table>` : ''}
    <p style="margin:0;font-size:12px;color:#64748b;">You can close this window and return to Jothy Builder ERP.</p>
  </main>
</body>
</html>`;
}

export class GoogleDriveBackupController {
  /** GET /api/backup/google/connect */
  static async connect(req: Request, res: Response): Promise<void> {
    if (!assertAdmin(req, res)) return;
    res.setHeader('Cache-Control', 'no-store, private');

    const parsed = connectQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      res.status(400).json({
        success: false,
        error: 'BadRequest',
        message: 'Invalid OAuth connect parameters.',
      });
      return;
    }

    try {
      const { authorizationUrl } = await GoogleDriveAuthService.createAuthorizationUrl({
        admin: getActor(req),
        returnOrigin: parsed.data.returnOrigin || (typeof req.headers.origin === 'string' ? req.headers.origin : null),
      });

      if (parsed.data.response === 'json') {
        res.status(200).json({
          success: true,
          data: { authorizationUrl },
        });
        return;
      }

      res.redirect(302, authorizationUrl);
    } catch (err) {
      handleError(res, err, 'Failed to initiate Google Drive OAuth flow.');
    }
  }

  /** GET /api/backup/google/callback */
  static async callback(req: Request, res: Response): Promise<void> {
    res.setHeader('Cache-Control', 'no-store, private');
    const jsonMode = wantsJsonResponse(req);

    try {
      const result = await GoogleDriveAuthService.handleOAuthCallback({
        code: typeof req.query.code === 'string' ? req.query.code : undefined,
        state: typeof req.query.state === 'string' ? req.query.state : undefined,
        error: typeof req.query.error === 'string' ? req.query.error : undefined,
        errorDescription: typeof req.query.error_description === 'string' ? req.query.error_description : undefined,
        ipAddress: req.ip,
        userAgent: req.headers['user-agent'],
      });

      if (result.returnOrigin && !jsonMode) {
        const target = new URL('/reports', result.returnOrigin);
        target.searchParams.set('google_drive', 'connected');
        target.searchParams.set('folder_status', result.status.folderAccessStatus);
        res.redirect(302, target.toString());
        return;
      }

      if (jsonMode) {
        res.status(200).json({
          success: true,
          message: 'Google Drive connected successfully.',
          data: result.status,
        });
        return;
      }

      const folderLine =
        result.status.folderAccessStatus === 'VERIFIED'
          ? `Verified (${result.status.rootFolderName || result.status.rootFolderId})`
          : result.status.folderAccessStatus === 'NEEDS_PICKER'
          ? 'Connected — existing folder needs selection via Google Picker in Reports'
          : result.status.folderAccessStatus;

      res
        .status(200)
        .type('html')
        .send(
          renderCallbackHtml({
            ok: true,
            title: 'Google Drive Connected',
            message:
              result.status.folderAccessStatus === 'VERIFIED'
                ? 'Your Google Drive account and root backup folder are verified.'
                : 'Your Google Drive account is connected. Please verify or pick the target root folder inside Reports & Exports.',
            details: [
              ['Google Account', result.status.googleEmail || 'Connected'],
              ['Status', result.status.status],
              ['Root Folder Access', folderLine],
            ],
          })
        );
    } catch (err) {
      if (jsonMode) {
        handleError(res, err, 'Google Drive OAuth callback failed.');
        return;
      }
      const status = err instanceof GoogleOAuthError ? err.statusCode : 500;
      const msg = err instanceof GoogleOAuthError ? err.message : 'Unable to complete Google Drive authorization.';

      if (err instanceof GoogleOAuthError && err.returnOrigin) {
        const target = new URL('/reports', err.returnOrigin);
        target.searchParams.set('google_drive', 'error');
        target.searchParams.set('error_message', msg.slice(0, 240));
        res.redirect(302, target.toString());
        return;
      }

      res
        .status(status)
        .type('html')
        .send(
          renderCallbackHtml({
            ok: false,
            title: 'Google Drive Authorization Failed',
            message: msg,
          })
        );
    }
  }

  /** GET /api/backup/google/status */
  static async status(req: Request, res: Response): Promise<void> {
    if (!assertAdmin(req, res)) return;
    res.setHeader('Cache-Control', 'no-store, private');
    try {
      const data = await GoogleDriveAuthService.getStatus();
      res.status(200).json({ success: true, data });
    } catch (err) {
      handleError(res, err, 'Failed to load Google Drive connection status.');
    }
  }

  /** POST /api/backup/google/verify-folder */
  static async verifyFolder(req: Request, res: Response): Promise<void> {
    if (!assertAdmin(req, res)) return;
    res.setHeader('Cache-Control', 'no-store, private');
    try {
      const data = await GoogleDriveAuthService.verifyFolderAccess({
        actor: getActor(req),
      });
      res.status(200).json({ success: true, data });
    } catch (err) {
      handleError(res, err, 'Failed to verify Google Drive folder access.');
    }
  }

  /** GET /api/backup/google/picker-config */
  static async pickerConfig(req: Request, res: Response): Promise<void> {
    if (!assertAdmin(req, res)) return;
    res.setHeader('Cache-Control', 'no-store, private');
    try {
      const data = await GoogleDriveAuthService.getPickerConfig();
      res.status(200).json({ success: true, data });
    } catch (err) {
      handleError(res, err, 'Failed to read Google Picker configuration.');
    }
  }

  /** POST /api/backup/google/folder */
  static async selectFolder(req: Request, res: Response): Promise<void> {
    if (!assertAdmin(req, res)) return;
    res.setHeader('Cache-Control', 'no-store, private');

    const validation = folderBodySchema.safeParse(req.body);
    if (!validation.success) {
      res.status(400).json({
        success: false,
        error: 'BadRequest',
        message: 'A valid Google Drive folderId is required.',
      });
      return;
    }

    try {
      const data = await GoogleDriveAuthService.verifyFolderAccess({
        folderId: validation.data.folderId,
        selectAndSave: true,
        actor: getActor(req),
      });
      res.status(200).json({
        success: true,
        message: `Google Drive folder "${data.rootFolderName || data.rootFolderId}" verified.`,
        data,
      });
    } catch (err) {
      handleError(res, err, 'Failed to verify and store selected Google Drive folder.');
    }
  }

  /** POST /api/backup/google/disconnect */
  static async disconnect(req: Request, res: Response): Promise<void> {
    if (!assertAdmin(req, res)) return;
    res.setHeader('Cache-Control', 'no-store, private');
    try {
      const data = await GoogleDriveAuthService.disconnect(getActor(req));
      res.status(200).json({
        success: true,
        message: 'Google Drive disconnected. Existing Google Drive files and folders remain untouched.',
        data,
      });
    } catch (err) {
      handleError(res, err, 'Failed to disconnect Google Drive.');
    }
  }
}

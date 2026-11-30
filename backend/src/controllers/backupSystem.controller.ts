import crypto from 'crypto';
import { NextFunction, Request, Response } from 'express';
import { z } from 'zod';
import {
  abandonRun, Actor, BackupError, disableBackups, driveRun, enableBackups, nightly, resolveAnomaly, resumeRun, retryRun,
  ROTATION_PHRASE, rotateIncarnation, runNow, scanUnknownFiles,
} from '../backup/engine';
import { BackupStateMissingError } from '../backup/identity';
import { getDashboard, getRunDetail, listAnomalies, listFiles, listRuns } from '../backup/health';

const uuid = z.string().uuid();

function actor(req: Request): Actor {
  const u = req.user!;
  return { userId: u.id, userEmail: u.email, userRole: u.role, ipAddress: req.ip, userAgent: req.headers['user-agent'] };
}

function fail(res: Response, err: unknown, fallback: string) {
  if (err instanceof BackupError) {
    res.status(err.httpStatus).json({ success: false, error: err.code, message: err.message });
    return;
  }
  if (err instanceof BackupStateMissingError) {
    res.status(503).json({ success: false, error: 'BackupNotInstalled', message: err.message });
    return;
  }
  console.error(`[Backup] ${fallback}:`, err instanceof Error ? err.message : err);
  res.status(500).json({ success: false, error: 'InternalServerError', message: fallback });
}

function noStore(res: Response) {
  res.setHeader('Cache-Control', 'no-store, private');
}

/**
 * Automation auth for GitHub Actions: `X-Backup-Automation-Token` must equal BACKUP_AUTOMATION_TOKEN (>= 32 chars).
 * Compared as SHA-256 digests in constant time. Disabled (503) when the variable is not configured.
 */
export function requireAutomationToken(req: Request, res: Response, next: NextFunction): void {
  noStore(res);
  const expected = (process.env.BACKUP_AUTOMATION_TOKEN || '').trim();
  if (expected.length < 32) {
    res.status(503).json({ success: false, error: 'AutomationDisabled', message: 'Backup automation is not configured.' });
    return;
  }
  const given = String(req.headers['x-backup-automation-token'] || '');
  const a = crypto.createHash('sha256').update(expected).digest();
  const b = crypto.createHash('sha256').update(given).digest();
  if (!given || !crypto.timingSafeEqual(a, b)) {
    res.status(401).json({ success: false, error: 'Unauthorized', message: 'Invalid automation token.' });
    return;
  }
  next();
}

export class BackupSystemController {
  // ---- Automation (status only, never business data) ----
  static async automationNightly(_req: Request, res: Response) {
    try {
      const r = await nightly();
      res.status(200).json({ success: true, data: r });
    } catch (err) {
      fail(res, err, 'Nightly backup could not start.');
    }
  }

  static async automationContinue(req: Request, res: Response) {
    const id = uuid.safeParse(req.params.runId);
    if (!id.success) return void res.status(400).json({ success: false, error: 'BadRequest', message: 'Invalid run id.' });
    try {
      const r = await driveRun(id.data, { owner: 'github-actions', budgetMs: 45_000 });
      res.status(200).json({ success: true, data: r });
    } catch (err) {
      fail(res, err, 'Backup continuation failed.');
    }
  }

  static async automationStatus(req: Request, res: Response) {
    const id = uuid.safeParse(req.params.runId);
    if (!id.success) return void res.status(400).json({ success: false, error: 'BadRequest', message: 'Invalid run id.' });
    try {
      const d = await getRunDetail(id.data);
      if (!d) return void res.status(404).json({ success: false, error: 'NotFound', message: 'Run not found.' });
      const counts: Record<string, number> = {};
      for (const i of d.items) counts[i.status] = (counts[i.status] || 0) + 1;
      res.status(200).json({ success: true, data: { run: d.run, itemCounts: counts, openAnomalies: d.anomalies.filter((a) => a.status === 'OPEN').length } });
    } catch (err) {
      fail(res, err, 'Failed to read run status.');
    }
  }

  // ---- Admin ----
  static async dashboard(req: Request, res: Response) {
    noStore(res);
    try {
      res.status(200).json({ success: true, data: await getDashboard({ includeDriveChecks: req.query.refresh === '1' }) });
    } catch (err) {
      fail(res, err, 'Failed to load backup dashboard.');
    }
  }

  static async runs(req: Request, res: Response) {
    noStore(res);
    try {
      res.status(200).json({ success: true, data: await listRuns(Number(req.query.limit) || 30) });
    } catch (err) {
      fail(res, err, 'Failed to load backup history.');
    }
  }

  static async runDetail(req: Request, res: Response) {
    noStore(res);
    const id = uuid.safeParse(req.params.runId);
    if (!id.success) return void res.status(400).json({ success: false, error: 'BadRequest', message: 'Invalid run id.' });
    try {
      const d = await getRunDetail(id.data);
      if (!d) return void res.status(404).json({ success: false, error: 'NotFound', message: 'Run not found.' });
      res.status(200).json({ success: true, data: d });
    } catch (err) {
      fail(res, err, 'Failed to load backup run.');
    }
  }

  static async files(req: Request, res: Response) {
    noStore(res);
    const pid = typeof req.query.projectId === 'string' ? req.query.projectId : undefined;
    try {
      res.status(200).json({ success: true, data: await listFiles({ projectId: pid, limit: Number(req.query.limit) || 100 }) });
    } catch (err) {
      fail(res, err, 'Failed to load backup file history.');
    }
  }

  static async anomalies(req: Request, res: Response) {
    noStore(res);
    try {
      res.status(200).json({ success: true, data: await listAnomalies(req.query.status === 'ALL' ? 'ALL' : 'OPEN') });
    } catch (err) {
      fail(res, err, 'Failed to load backup review items.');
    }
  }

  static async runNow(req: Request, res: Response) {
    noStore(res);
    try {
      const r = await runNow(actor(req));
      res.status(r.status === 'FAILED' ? 409 : 202).json({ success: r.status !== 'FAILED', data: r, message: r.message, error: r.errorCode });
    } catch (err) {
      fail(res, err, 'Failed to start backup.');
    }
  }

  static async retry(req: Request, res: Response) {
    noStore(res);
    const id = uuid.safeParse(req.params.runId);
    if (!id.success) return void res.status(400).json({ success: false, error: 'BadRequest', message: 'Invalid run id.' });
    try {
      res.status(202).json({ success: true, data: await retryRun(id.data, actor(req)) });
    } catch (err) {
      fail(res, err, 'Failed to retry backup run.');
    }
  }

  static async resume(req: Request, res: Response) {
    noStore(res);
    const id = uuid.safeParse(req.params.runId);
    if (!id.success) return void res.status(400).json({ success: false, error: 'BadRequest', message: 'Invalid run id.' });
    try {
      res.status(202).json({ success: true, data: await resumeRun(id.data, actor(req)) });
    } catch (err) {
      fail(res, err, 'Failed to resume backup run.');
    }
  }

  static async abandon(req: Request, res: Response) {
    noStore(res);
    const id = uuid.safeParse(req.params.runId);
    const body = z.object({ reason: z.string().trim().min(5).max(500) }).safeParse(req.body);
    if (!id.success || !body.success) return void res.status(400).json({ success: false, error: 'BadRequest', message: 'A run id and a reason (5-500 characters) are required.' });
    try {
      await abandonRun(id.data, actor(req), body.data.reason);
      res.status(200).json({ success: true, message: 'Run abandoned. Nothing on Google Drive was changed.' });
    } catch (err) {
      fail(res, err, 'Failed to abandon backup run.');
    }
  }

  static async resolve(req: Request, res: Response) {
    noStore(res);
    const id = uuid.safeParse(req.params.anomalyId);
    const body = z.object({ decision: z.string().trim().min(3).max(40), note: z.string().max(1000).optional() }).safeParse(req.body);
    if (!id.success || !body.success) return void res.status(400).json({ success: false, error: 'BadRequest', message: 'Invalid decision.' });
    try {
      await resolveAnomaly(id.data, body.data.decision, body.data.note || '', actor(req));
      res.status(200).json({ success: true, message: 'Decision recorded.' });
    } catch (err) {
      fail(res, err, 'Failed to record decision.');
    }
  }

  static async scanUnknown(req: Request, res: Response) {
    noStore(res);
    try {
      res.status(200).json({ success: true, data: await scanUnknownFiles(actor(req)) });
    } catch (err) {
      fail(res, err, 'Failed to scan backup folders.');
    }
  }

  static async enable(req: Request, res: Response) {
    noStore(res);
    try {
      await enableBackups(actor(req));
      res.status(200).json({ success: true, message: 'Backups enabled.' });
    } catch (err) {
      fail(res, err, 'Failed to enable backups.');
    }
  }

  static async disable(req: Request, res: Response) {
    noStore(res);
    try {
      await disableBackups(actor(req));
      res.status(200).json({ success: true, message: 'Backups disabled. Existing Drive files are untouched.' });
    } catch (err) {
      fail(res, err, 'Failed to disable backups.');
    }
  }

  static async rotate(req: Request, res: Response) {
    noStore(res);
    const body = z.object({ reason: z.string().trim().min(10).max(900), confirm: z.string() }).safeParse(req.body);
    if (!body.success) return void res.status(400).json({ success: false, error: 'BadRequest', message: `Provide a reason (10+ characters) and type "${ROTATION_PHRASE}".` });
    try {
      res.status(200).json({ success: true, data: await rotateIncarnation(actor(req), body.data.reason, body.data.confirm) });
    } catch (err) {
      fail(res, err, 'Failed to rotate incarnation.');
    }
  }
}
